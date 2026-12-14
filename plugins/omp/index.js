// Oh My Pi (omp) 的扩展：把主会话的启动加载、每轮召回、每轮结束转发给 Kioku 的生命周期端点，
// 并经 pi.registerTool 桥接 Kioku 的工具（按缓存同步注册、后台异步刷新、子代理隐藏写工具）。
// 扩展里不放提示词和格式逻辑，都由服务端决定。
// 任何失败都不挡输入、不往对话里写错误：记忆服务出问题不能打断会话。出了问题只告诉用户一次：
// 有界面时用 omp 的提示，没有界面时写到标准错误。
// 服务地址与访问密钥来自 kioku setup omp 写下的文件，不写入宿主配置。

import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

import { errorKind, failureText, keyFormatError, KiokuFailure } from './lib/http.mjs'
import { detectLocale, tCore } from './lib/i18n.mjs'
import {
  clip,
  contextOf,
  deviceKeyOf,
  MAX_PROMPT,
  MAX_REPLY,
  MAX_SESSION_ID,
  Misconfigured,
  postEvent,
  projectOfAsync,
  TIMEOUTS,
} from './lib/lifecycle.mjs'
import { callTool, keyHashOf, listTools, readToolCacheSync, writeToolCache } from './lib/mcp.mjs'
import { profileFile, readProfile, serverUrlProblem } from './lib/profile.mjs'

const PLATFORM = 'omp'
const RUNTIME = 'omp'
const MESSAGE_TYPE = 'kioku'
const SINGLETON_KEY = Symbol.for('kioku.omp')

// 请求失败之后这么久之内，输入前不再取启动加载与召回：服务端挂住时不让每次回车都等满时限
const BACKOFF = 60_000
// 工具清单隔这么久重新向服务端拉取一次
const TOOLS_TTL = 60 * 60_000
// 工具被服务端拒收（未注册或已停用）后触发清单自愈刷新的最小冷却间隔
const TOOL_HEAL_COOLDOWN = 30_000
const STALE_TOOL_RE =
  /tool\s+kioku_[a-z0-9_]+\s+(?:not\s+found|disabled|unavailable)|unknown\s+tool|credentials_disabled|托管凭据.*停用|託管憑證.*停用/i

function isStaleToolRejection(text) {
  return typeof text === 'string' && STALE_TOOL_RE.test(text)
}
// before_agent_start 重入幂等缓存的有效窗口（毫秒）
const PREP_CACHE_TTL = 15_000
// session_shutdown 在 omp 里有 2 秒并发上限，留出余量封顶等待
const SHUTDOWN_TIMEOUT = 1_800
// 已处理消息指纹的上限，避免超长会话无限增长
const SEEN_MESSAGES_MAX = 2_000
// 允许消息时间戳略早于 before_agent_start 的容差（毫秒），用于过滤被去重集合淘汰的早期历史消息
const TURN_TIMESTAMP_SKEW_MS = 2_000
// 没有正常说完的助手消息：出错、被中止的那一段不算回复
const UNFINISHED = new Set(['error', 'aborted'])

// 顶层常驻工具：每次请求都发送完整 schema
export const ESSENTIAL_TOOLS = new Set([
  'kioku_search',
  'kioku_get',
  'kioku_create',
  'kioku_update',
])

// 只读与写工具的审批层级划分
export const READ_TOOLS = new Set([
  'kioku_boot',
  'kioku_search',
  'kioku_get',
  'kioku_history',
  'kioku_browse',
  'kioku_list_credentials',
])

export const WRITE_TOOLS = new Set([
  'kioku_create',
  'kioku_update',
  'kioku_delete',
  'kioku_save_credential',
  'kioku_reveal_credential',
])

// 进程内按 url + keyHash + locale 共享的工具清单状态，避免并发生成的多个子代理重复请求 tools/list
const defaultSharedTools = new Map()

function canonicalModuleUrl(url) {
  return String(url ?? '').split(/[?#]/, 1)[0]
}

// 宿主识别：omp 的所有上下文都带 agent 身份，上游 pi 不带；用于避免共用 PI_CODING_AGENT_DIR 时串台
function isOmpContext(ctx) {
  const kind = ctx?.agent?.kind
  return kind === 'main' || kind === 'sub'
}

function isMainAgent(ctx) {
  return ctx?.agent?.kind === 'main'
}

function isSubAgent(ctx) {
  return ctx?.agent?.kind === 'sub'
}

function isLoopActive(ctx) {
  return ctx?.sessionModes?.getState?.()?.loop?.status === 'active'
}

function isHeadlessMode(ctx) {
  return ctx?.mode === 'print' || ctx?.mode === 'json'
}

function textsIn(content) {
  if (typeof content === 'string') return [content]
  if (!Array.isArray(content)) return []
  return content
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
}

function textDigest(text) {
  return createHash('sha256').update(text).digest('hex').slice(0, 16)
}

function hasStableMessageKey(message) {
  if (!message || typeof message !== 'object') return false
  if (typeof message.id === 'string' && message.id) return true
  return typeof message.timestamp === 'number' && Number.isFinite(message.timestamp)
}

// 同步读取本机 profile，供工厂同步校验本地工具缓存用；规则与 readProfile 一致，绝不抛错
function readProfileSync(env, locale) {
  let file
  try {
    file = profileFile(PLATFORM, env, locale)
  } catch (err) {
    return {
      profile: null,
      problem: err instanceof KiokuFailure ? err.message : failureText(err, locale),
    }
  }
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (err) {
    if (err?.code === 'ENOENT') return { profile: null, problem: null }
    return {
      profile: null,
      problem: tCore('core.profile.readFailed', { file, kind: errorKind(err, locale) }, locale),
    }
  }
  let data
  try {
    data = JSON.parse(text)
  } catch {
    data = null
  }
  const url = typeof data?.serverUrl === 'string' ? data.serverUrl.trim().replace(/\/+$/, '') : ''
  const key = typeof data?.apiKey === 'string' ? data.apiKey.trim() : ''
  if (!url || !key) {
    return {
      profile: null,
      problem: tCore('core.profile.missingFields', { file }, locale),
    }
  }
  const bad = serverUrlProblem(url, locale) ?? keyFormatError(key, locale)
  if (bad) {
    return {
      profile: null,
      problem: tCore('core.profile.invalidFile', { file, problem: bad }, locale),
    }
  }
  return { profile: { url, key, file }, problem: null }
}

export function toolApprovalOf(tool) {
  if (READ_TOOLS.has(tool.name)) return 'read'
  if (WRITE_TOOLS.has(tool.name)) return 'write'
  return tool?.annotations?.readOnlyHint === true ? 'read' : 'write'
}

function toolLoadModeOf(name) {
  return ESSENTIAL_TOOLS.has(name) ? 'essential' : 'discoverable'
}

// env、stderr、now、registry、moduleUrl、sharedTools、shutdownTimeoutMs 与 seenMessagesLimit 可以换掉，给用例用
export function createKioku(
  pi,
  {
    env = process.env,
    stderr = () => {},
    now = Date.now,
    registry = globalThis,
    moduleUrl = import.meta.url,
    sharedTools = defaultSharedTools,
    shutdownTimeoutMs = SHUTDOWN_TIMEOUT,
    seenMessagesLimit = SEEN_MESSAGES_MAX,
  } = {},
) {
  // 单例守卫：不同安装路径的重复副本静默退出；同路径的 /reload（?mtime= 变化）与子代理重绑照常放行
  const canonicalUrl = canonicalModuleUrl(moduleUrl)
  if (registry[SINGLETON_KEY] && registry[SINGLETON_KEY] !== canonicalUrl) {
    return { isOwner: false, idle: async () => {} }
  }
  registry[SINGLETON_KEY] = canonicalUrl

  let locale = detectLocale(env)
  const setupHint = () => tCore('plugin.setupHint', { platform: PLATFORM }, locale)
  const deviceKey = deviceKeyOf(env)

  // 地址与访问密钥，工厂加载时同步读一次以校验缓存；session_start 与工具调用时可按需重读
  const initial = readProfileSync(env, locale)
  let profile = initial.profile
  let problem = initial.problem
  let lifecycleBlocked = Boolean(problem)
  // 记录因 3xx 重定向被停用的目标，避免重读同一份未改动的 profile 文件后误解除停用
  let blockedTarget = null
  let profileLoading = null

  // 会话级状态全部留在工厂闭包里，父子会话各自独立
  const told = new Set()
  let bootPending = false
  // 记录待确认落地的启动加载：带消息的等 customType==='kioku' 出现，空响应的等该轮启动
  let pendingBoot = null
  // before_agent_start 重入幂等缓存：{ key, result, at }
  let pendingPrep = null
  // 当前进行中的一轮：{ sessionId, cwd, user, users, replies, reported, inLoop }
  let turn = null
  // 这个时刻之前，输入前不发请求
  let quietUntil = 0
  // 已处理过的消息指纹集合（按插入顺序淘汰最旧项）
  const seenMessages = new Set()
  // 还没发完的上报与后台任务
  const pending = new Set()
  const background = new Set()
  // 项目的目录名与仓库名，按目录记着
  const projects = new Map()
  // 本会话已注册过的 Kioku 工具名、当前有效清单与因服务端下线而被本扩展隐藏的工具名
  const registeredToolNames = new Set()
  const activeToolsByName = new Map()
  const decommissionedHidden = new Set()

  function detach(promise) {
    const tracked = promise.then(
      () => background.delete(tracked),
      () => background.delete(tracked),
    )
    background.add(tracked)
    return tracked
  }

  async function idle() {
    while (background.size || pending.size) {
      await Promise.allSettled([...background, ...pending])
    }
  }

  function rememberSeen(key) {
    if (seenMessages.has(key)) return false
    seenMessages.add(key)
    if (seenMessages.size > seenMessagesLimit) {
      seenMessages.delete(seenMessages.values().next().value)
    }
    return true
  }

  // 告诉用户一次：有界面时用 omp 的提示，没有时写标准错误。都不进对话
  function tell(ctx, text, level = 'warning') {
    if (told.has(text)) return
    told.add(text)
    try {
      if (ctx?.hasUI) ctx.ui.notify(text, level)
      else stderr(text)
    } catch {
      // 提示不出来也不影响会话
    }
  }

  function configNotice() {
    return problem
      ? tCore('plugin.misconfiguredBare', { reason: problem, hint: setupHint() }, locale)
      : tCore('plugin.notConfiguredBare', { hint: setupHint() }, locale)
  }

  const sessionIdOf = (ctx) => {
    const id = ctx?.sessionManager?.getSessionId?.()
    return typeof id === 'string' && id ? clip(id, MAX_SESSION_ID) : undefined
  }

  function projectFor(cwd) {
    if (!projects.has(cwd)) projects.set(cwd, projectOfAsync(cwd))
    return projects.get(cwd)
  }

  function sharedKeyOf(target, targetLocale = locale) {
    return `${target.url}\0${keyHashOf(target.key)}\0${targetLocale}`
  }

  function getOrCreateSharedEntry(target, targetLocale = locale) {
    const key = sharedKeyOf(target, targetLocale)
    let entry = sharedTools.get(key)
    if (!entry) {
      entry = { tools: [], refreshedAt: 0, refreshing: null, nextRetryAt: 0, lastHealAt: 0 }
      sharedTools.set(key, entry)
    }
    return entry
  }

  function seedToolsFromCache(target, targetLocale = locale) {
    const entry = getOrCreateSharedEntry(target, targetLocale)
    if (!entry.tools.length) {
      const keyHash = keyHashOf(target.key)
      const cached = readToolCacheSync(PLATFORM, env)
      if (
        cached &&
        cached.url === target.url &&
        cached.keyHash &&
        cached.keyHash === keyHash &&
        cached.tools.length > 0
      ) {
        entry.tools = cached.tools
      }
    }
    return entry
  }

  function healStaleTools(ctx) {
    if (!profile || problem) return
    const entry = getOrCreateSharedEntry(profile, locale)
    if (entry.refreshing) return
    const ts = now()
    if (entry.nextRetryAt > 0 && ts < entry.nextRetryAt) return
    if (entry.lastHealAt > 0 && ts - entry.lastHealAt < TOOL_HEAL_COOLDOWN) return
    entry.lastHealAt = ts
    entry.refreshedAt = 0
    scheduleToolRefresh(ctx)
  }

  function buildToolDefinition(tool) {
    const name = tool.name
    const loadMode = toolLoadModeOf(name)
    const approval = toolApprovalOf(tool)
    return {
      name,
      label: name,
      description: tool.description,
      parameters: tool.inputSchema,
      loadMode,
      approval,
      async execute(_toolCallId, params, signal, _onUpdate, ctx) {
        const say = (text, isError = false) => ({
          content: [{ type: 'text', text }],
          details: { tool: name, isError },
          ...(isError ? { isError: true } : {}),
        })
        if (!isOmpContext(ctx)) {
          return say(tCore('plugin.tools.disallowed', undefined, locale), true)
        }
        if (!activeToolsByName.has(name)) {
          return say(tCore('plugin.tools.disallowed', undefined, locale), true)
        }
        if (isSubAgent(ctx) && WRITE_TOOLS.has(name)) {
          return say(tCore('plugin.tools.disallowed', undefined, locale), true)
        }
        await ensureProfile()
        if (!profile || problem) return say(configNotice(), true)
        try {
          const { text, isError } = await callTool(profile, name, params, signal, locale)
          if (isError && isStaleToolRejection(text)) healStaleTools(ctx)
          return say(
            text ||
              (isError
                ? tCore('plugin.tools.callFailed', undefined, locale)
                : tCore('plugin.tools.emptyResult', undefined, locale)),
            isError,
          )
        } catch (err) {
          const reason = failureText(err, locale)
          if (
            isStaleToolRejection(err instanceof Error ? err.message : '') ||
            isStaleToolRejection(reason)
          ) {
            healStaleTools(ctx)
          }
          return say(tCore('plugin.tools.callFailedWithReason', { reason }, locale), true)
        }
      },
    }
  }

  // 把工具清单登记进当前会话的扩展注册表；子代理刷新时跳过尚未注册的写工具，避免竞态激活
  function registerToolList(list, { subagent = false } = {}) {
    activeToolsByName.clear()
    for (const tool of list) {
      activeToolsByName.set(tool.name, tool)
      if (subagent && WRITE_TOOLS.has(tool.name) && !registeredToolNames.has(tool.name)) continue
      registeredToolNames.add(tool.name)
      pi.registerTool?.(buildToolDefinition(tool))
    }
  }

  // 根据当前有效清单与主/子代理身份裁剪激活工具集：只隐藏不允许项，绝不主动激活受限会话未放行的工具
  async function pruneActiveTools(ctx) {
    if (typeof pi.getActiveTools !== 'function' || typeof pi.setActiveTools !== 'function') return
    let current
    try {
      current = pi.getActiveTools()
    } catch {
      return
    }
    if (!Array.isArray(current)) return
    const sub = isSubAgent(ctx)
    const hidden = new Set()
    for (const name of registeredToolNames) {
      if (!activeToolsByName.has(name)) hidden.add(name)
      if (sub && WRITE_TOOLS.has(name)) hidden.add(name)
    }
    const next = current.filter((name) => !hidden.has(name))
    for (const name of current) {
      if (registeredToolNames.has(name) && !activeToolsByName.has(name)) {
        decommissionedHidden.add(name)
      }
    }
    // 仅回补此前因下线被本扩展自己隐藏、现已恢复且本会话允许的工具
    for (const name of [...decommissionedHidden]) {
      if (activeToolsByName.has(name) && !(sub && WRITE_TOOLS.has(name))) {
        if (!next.includes(name)) next.push(name)
        decommissionedHidden.delete(name)
      }
    }
    const changed =
      next.length !== current.length || next.some((name, idx) => name !== current[idx])
    if (changed) {
      try {
        await pi.setActiveTools(next)
      } catch {
        // 运行时未就绪或受限会话拒绝调整工具时静默忽略
      }
    }
  }

  // 工厂初始化阶段：按 url + keyHash 校验并同步注册本地缓存中的工具（不硬编码 schema 兜底）
  if (profile) {
    const entry = seedToolsFromCache(profile)
    if (entry.tools.length > 0) registerToolList(entry.tools)
  }

  // 重新读取 profile；每次进入先同步当前语言偏好，地址或密钥变了则重置失败状态并清理旧工具状态
  async function ensureProfile({ force = false } = {}) {
    locale = detectLocale(env)
    if (!force && profile && !problem) return
    if (profileLoading) return profileLoading
    profileLoading = (async () => {
      locale = detectLocale(env)
      const before = profile
      const prevProblem = problem
      try {
        profile = await readProfile(PLATFORM, env, locale)
        if (
          blockedTarget &&
          profile &&
          blockedTarget.url === profile.url &&
          blockedTarget.key === profile.key
        ) {
          problem = prevProblem
          lifecycleBlocked = true
        } else {
          problem = null
          lifecycleBlocked = false
          blockedTarget = null
        }
      } catch (err) {
        profile = null
        problem = err instanceof KiokuFailure ? err.message : failureText(err, locale)
        lifecycleBlocked = true
        blockedTarget = null
      }
      if (before && (before.url !== profile?.url || before.key !== profile?.key)) {
        quietUntil = 0
        told.clear()
        pendingPrep = null
        activeToolsByName.clear()
      }
      if (profile && !activeToolsByName.size) {
        const entry = seedToolsFromCache(profile)
        if (entry.tools.length > 0) registerToolList(entry.tools)
      }
    })().finally(() => {
      profileLoading = null
    })
    return profileLoading
  }

  // 异步刷新工具清单：同一 url + keyHash + locale 在进程内复用同一进行中请求，完成后更新缓存与激活工具集
  function scheduleToolRefresh(ctx) {
    if (!profile || problem) return
    const target = profile
    const targetLocale = locale
    const entry = getOrCreateSharedEntry(target, targetLocale)
    const fresh = entry.refreshedAt > 0 && now() - entry.refreshedAt < TOOLS_TTL
    const inBackoff = entry.nextRetryAt > 0 && now() < entry.nextRetryAt

    const syncAfter = async () => {
      if (
        !entry.tools.length ||
        profile?.url !== target.url ||
        profile?.key !== target.key ||
        locale !== targetLocale
      ) {
        return
      }
      registerToolList(entry.tools, { subagent: isSubAgent(ctx) })
      await pruneActiveTools(ctx)
    }

    if (entry.refreshing) {
      detach(
        entry.refreshing.then(
          (ok) => (ok ? syncAfter() : undefined),
          () => {},
        ),
      )
      return
    }
    if (fresh || inBackoff) {
      if (entry.tools.length > 0) detach(syncAfter())
      return
    }

    const keyHash = keyHashOf(target.key)
    const request = listTools(target, undefined, targetLocale)
      .then(async (list) => {
        if (!list.length) {
          throw new KiokuFailure(tCore('core.http.invalidResponse', undefined, targetLocale))
        }
        entry.tools = list
        entry.refreshedAt = now()
        entry.nextRetryAt = 0
        if (profile?.url === target.url && profile?.key === target.key && locale === targetLocale) {
          await writeToolCache(
            PLATFORM,
            { url: target.url, keyHash, locale: targetLocale, tools: list, at: entry.refreshedAt },
            env,
          )
        }
        return true
      })
      .catch((err) => {
        entry.nextRetryAt = now() + BACKOFF
        if (
          isMainAgent(ctx) &&
          profile?.url === target.url &&
          profile?.key === target.key &&
          locale === targetLocale
        ) {
          tell(
            ctx,
            tCore(
              'plugin.tools.listFailed',
              { reason: failureText(err, targetLocale) },
              targetLocale,
            ),
            'info',
          )
        }
        return false
      })
      .finally(() => {
        entry.refreshing = null
      })

    entry.refreshing = request
    detach(
      request.then(
        (ok) => (ok ? syncAfter() : undefined),
        () => {},
      ),
    )
  }

  function confirmBootDelivered(message) {
    if (!pendingBoot) return
    if (pendingBoot.mode === 'message') {
      if (
        message?.customType === MESSAGE_TYPE &&
        message?.details?.bootNonce === pendingBoot.nonce
      ) {
        bootPending = false
        pendingBoot = null
      }
      return
    }
    if (pendingBoot.mode === 'turn') {
      bootPending = false
      pendingBoot = null
    }
  }

  function messageFingerprint(message, fallbackCounts) {
    if (typeof message.id === 'string' && message.id) return `id:${message.id}`
    const texts = textsIn(message.content)
    const digest = textDigest(texts.join('\n'))
    if (typeof message.timestamp === 'number' && Number.isFinite(message.timestamp)) {
      return `ts:${message.role}:${message.timestamp}:${digest}`
    }
    const base = `${message.role}:${digest}`
    const count = (fallbackCounts.get(base) ?? 0) + 1
    fallbackCounts.set(base, count)
    return `fp:${base}:${count}`
  }

  // 把给定消息列表中未处理过的最终消息记入 seenMessages；有 target 时同步收集本轮的 user/reply 文本
  function collectMessages(messages, target = null) {
    if (!Array.isArray(messages)) return
    const fallbackCounts = new Map()
    for (const message of messages) {
      if (!message || typeof message !== 'object') continue
      if (message.customType === MESSAGE_TYPE) {
        confirmBootDelivered(message)
        continue
      }
      const role = message.role
      if (role !== 'user' && role !== 'assistant') continue
      if (role === 'assistant' && UNFINISHED.has(message.stopReason)) continue
      // 长会话里 seenMessages 达到上限淘汰旧指纹时，用本轮起始时间戳拦住早期历史消息
      if (
        target &&
        Number.isFinite(target.startedAt) &&
        typeof message.timestamp === 'number' &&
        Number.isFinite(message.timestamp) &&
        message.timestamp < target.startedAt - TURN_TIMESTAMP_SKEW_MS
      ) {
        continue
      }
      const key = messageFingerprint(message, fallbackCounts)
      if (!rememberSeen(key)) continue
      if (!target) continue
      const texts = textsIn(message.content)
      if (!texts.length) continue
      if (role === 'user') target.users.push(...texts)
      else target.replies.push(...texts)
    }
  }

  // 会话恢复、切换或分支跳转时，把分支上已有历史消息先记入去重集合，防止首轮把旧历史重复上报
  function seedSeenFromBranch(ctx) {
    seenMessages.clear()
    const branch = ctx?.sessionManager?.getBranch?.()
    if (!Array.isArray(branch)) return
    const historical = []
    for (const entry of branch) {
      if (entry?.type === 'message' && entry.message) historical.push(entry.message)
    }
    collectMessages(historical, null)
  }

  function resetContext(ctx, { clearTurn = true } = {}) {
    bootPending = true
    pendingBoot = null
    pendingPrep = null
    if (clearTurn) {
      turn = null
      seedSeenFromBranch(ctx)
    }
  }

  // 把一个事件交给服务端，返回要注入的文本（没有时为空字符串）；失败时告诉用户一次原因，返回 undefined
  async function forward(ctx, event, body) {
    try {
      const payload = { event, ...(deviceKey ? { deviceKey } : {}), ...body }
      const res = await postEvent(
        profile.url,
        profile.key,
        payload,
        TIMEOUTS[event],
        undefined,
        locale,
      )
      if (event === 'turn.end') {
        await res.body?.cancel().catch(() => {})
        return ''
      }
      return contextOf((await res.json()).hostOutput) ?? ''
    } catch (err) {
      if (err instanceof Misconfigured) {
        problem = err.message
        lifecycleBlocked = true
        blockedTarget = profile ? { url: profile.url, key: profile.key } : null
        tell(ctx, configNotice())
      } else {
        // 上报失败不拦之后的召回，避免异步上报抖动影响输入前体验
        if (event !== 'turn.end') quietUntil = now() + BACKOFF
        const key = event === 'turn.end' ? 'plugin.reportFailed' : 'plugin.turnFailed'
        tell(ctx, tCore(key, { reason: failureText(err, locale) }, locale), 'info')
      }
      return undefined
    }
  }

  // 把已完成的一轮上报给服务端；通过 done.reported 保证最多只发一次
  function dispatchTurnReport(ctx, done) {
    if (!done || done.reported) return null
    if (!profile || lifecycleBlocked) return null
    if (done.inLoop || isLoopActive(ctx)) return null
    const reply = done.replies.join('\n').trim()
    const user = done.users.join('\n').trim() || done.user
    if (!reply || !user) return null
    done.reported = true
    const sent = (async () => {
      const project = done.cwd ? await projectFor(done.cwd) : {}
      await forward(ctx, 'turn.end', {
        sessionId: done.sessionId,
        ...(Object.keys(project).length ? { project } : {}),
        user: clip(user, MAX_PROMPT),
        reply: clip(reply, MAX_REPLY),
      })
    })().finally(() => pending.delete(sent))
    pending.add(sent)
    return sent
  }

  pi.on('session_start', async (_event, ctx) => {
    if (!isOmpContext(ctx)) return
    await ensureProfile({ force: !profile || Boolean(problem) })
    if (isSubAgent(ctx)) {
      await pruneActiveTools(ctx)
      scheduleToolRefresh(ctx)
      return
    }
    resetContext(ctx, { clearTurn: true })
    if (!profile || problem) {
      tell(ctx, configNotice())
      return
    }
    await pruneActiveTools(ctx)
    scheduleToolRefresh(ctx)
  })

  for (const eventName of ['session_switch', 'session_clear', 'session_branch', 'session_tree']) {
    pi.on(eventName, async (_event, ctx) => {
      if (!isMainAgent(ctx)) return
      resetContext(ctx, { clearTurn: true })
    })
  }

  pi.on('session_compact', async (_event, ctx) => {
    if (!isMainAgent(ctx)) return
    resetContext(ctx, { clearTurn: false })
  })

  pi.on('before_agent_start', async (event, ctx) => {
    if (!isMainAgent(ctx)) return undefined
    if (event?.reason !== 'prompt') return undefined
    if (lifecycleBlocked) return undefined
    await ensureProfile()
    if (!profile || lifecycleBlocked) return undefined

    const rawPrompt = typeof event.prompt === 'string' ? event.prompt : ''
    const prompt = rawPrompt.trim()
    const sessionId = sessionIdOf(ctx)
    const cwd = typeof ctx.cwd === 'string' && ctx.cwd ? ctx.cwd : process.cwd()
    const prepKey = `${sessionId ?? ''}\0${rawPrompt}`

    // omp 在其他扩展改动 base systemPrompt 时最多重入 3 次 before_agent_start，按 (sessionId, prompt) 幂等返回
    if (pendingPrep && pendingPrep.key === prepKey && now() - pendingPrep.at < PREP_CACHE_TTL) {
      return pendingPrep.result
    }

    // 每次新的 prompt 边界（含排队出队批次）开始前，若上一轮已有回复先上报
    if (turn && !turn.reported && turn.replies.length > 0) {
      dispatchTurnReport(ctx, turn)
    }

    pendingPrep = null
    turn = sessionId
      ? {
          sessionId,
          cwd,
          startedAt: now(),
          user: clip(prompt, MAX_PROMPT),
          users: [],
          replies: [],
          reported: false,
          inLoop: isLoopActive(ctx),
        }
      : null

    if (now() < quietUntil) return undefined

    const wantBoot = bootPending
    const project = await projectFor(cwd)
    const baseBody = {
      runtime: RUNTIME,
      ...(sessionId ? { sessionId } : {}),
      ...(Object.keys(project).length ? { project } : {}),
    }

    const [boot, recall] = await Promise.all([
      wantBoot ? forward(ctx, 'session.start', baseBody) : undefined,
      prompt
        ? forward(ctx, 'prompt.submit', { ...baseBody, prompt: clip(prompt, MAX_PROMPT) })
        : undefined,
    ])

    const parts = [boot, recall].filter((text) => typeof text === 'string' && text)
    const needsBootNonce = wantBoot && boot !== undefined && parts.length > 0
    const bootNonce = needsBootNonce ? randomUUID() : undefined
    const result = parts.length
      ? {
          message: {
            customType: MESSAGE_TYPE,
            content: parts.join('\n\n'),
            display: false,
            ...(bootNonce ? { details: { bootNonce } } : {}),
          },
        }
      : undefined

    // 启动加载不在 handler 内提前清零，等对应 nonce 的消息实际落地后再清，防止取消或旧召回误判
    if (wantBoot && boot !== undefined) {
      pendingBoot = bootNonce ? { mode: 'message', nonce: bootNonce } : { mode: 'turn' }
    }
    pendingPrep = { key: prepKey, result, at: now() }
    return result
  })

  pi.on('message_start', async (event, ctx) => {
    if (!isMainAgent(ctx)) return
    pendingPrep = null
    confirmBootDelivered(event?.message)
  })

  pi.on('message_end', async (event, ctx) => {
    if (!isMainAgent(ctx)) return
    pendingPrep = null
    const message = event?.message
    confirmBootDelivered(message)
    if (turn && hasStableMessageKey(message)) {
      collectMessages([message], turn)
    }
  })

  pi.on('session_stop', async (event, ctx) => {
    if (!isMainAgent(ctx)) return undefined
    pendingPrep = null
    if (Array.isArray(event?.messages)) {
      collectMessages(event.messages, turn)
    } else if (event?.last_assistant_message) {
      collectMessages([event.last_assistant_message], turn)
    }
    confirmBootDelivered(undefined)
    // print / json 无头模式下 session_stop 会被宿主等待，优先在此送出并标记已报，防进程退出丢上报
    if (isHeadlessMode(ctx) && turn && !turn.reported) {
      const sent = dispatchTurnReport(ctx, turn)
      if (sent) await sent
    }
    return undefined
  })

  pi.on('agent_end', async (event, ctx) => {
    if (!isMainAgent(ctx)) return
    pendingPrep = null
    if (Array.isArray(event?.messages)) {
      collectMessages(event.messages, turn)
    }
    confirmBootDelivered(undefined)
    if (event?.willContinue) return
    const done = turn
    turn = null
    if (done && !done.reported) {
      dispatchTurnReport(ctx, done)
    }
  })

  pi.on('session_shutdown', async (_event, ctx) => {
    if (!isOmpContext(ctx)) return
    if (!pending.size) return
    let timer
    try {
      await Promise.race([
        Promise.allSettled([...pending]),
        new Promise((resolve) => {
          timer = setTimeout(resolve, shutdownTimeoutMs)
          timer.unref?.()
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  })

  return { isOwner: true, idle }
}

export default function kioku(pi) {
  // 标准输出属于 omp（-p、--mode json 等都会使用），无界面时提示只写标准错误
  const stderr = (text) => process.stderr.write(`${text}\n`)
  createKioku(pi, { stderr })
}
