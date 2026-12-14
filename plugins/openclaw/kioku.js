// OpenClaw 的记忆插件：占记忆槽位（OpenClaw 自带的记忆工具随之停用），把每轮输入、每轮结束转发给 Kioku 的
// 生命周期端点，并把 Kioku 的工具登记成 OpenClaw 的工具。提示词和格式逻辑都由服务端决定。
// 只在本机入口来的运行里生效：外部渠道（Telegram 这类）来的消息里不注入、不上报、不给工具，认不出来的一律不生效。
// 任何失败都不挡这一轮、不往对话里写错误，只在日志里说一次。
// 服务地址与访问密钥来自 kioku setup openclaw 写下的文件，不放进 OpenClaw 的配置

import { failureText, KiokuFailure } from './lib/http.mjs'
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
import { readProfile } from './lib/profile.mjs'

const PLATFORM = 'openclaw'

// 登记的工具名，要和 openclaw.plugin.json 的 contracts.tools 一致：OpenClaw 只认清单里声明过的
export const TOOL_NAMES = [
  'kioku_boot',
  'kioku_search',
  'kioku_get',
  'kioku_history',
  'kioku_browse',
  'kioku_create',
  'kioku_update',
  'kioku_delete',
  'kioku_list_credentials',
  'kioku_save_credential',
  'kioku_reveal_credential',
]

// OpenClaw 自己的入口（命令行、终端界面、控制界面、网关的 HTTP 接口）用的内部通道名，过了网关鉴权的才到得了
const INTERNAL_CHANNEL = 'webchat'
// 子 agent、定时任务这类不是用户在对话的会话
const RESERVED_SESSION = /(^|:)(subagent|cron|acp|hook)(:|$)/
// 请求失败之后这么久之内，输入前不再发请求：服务端挂住时不让每一轮都等满时限
const BACKOFF = 60_000
// 启动加载按会话记着，每一轮都放进系统提示（系统提示每轮重建）；隔这么久重新取一次
const BOOT_TTL = 60 * 60_000
// 工具清单隔这么久重新取一次
const TOOLS_TTL = 60 * 60_000
// 工具被服务端拒收（未注册或已停用）后触发清单自愈刷新的最小冷却间隔
const TOOL_HEAL_COOLDOWN = 30_000
const STALE_TOOL_RE =
  /tool\s+kioku_[a-z0-9_]+\s+(?:not\s+found|disabled|unavailable)|unknown\s+tool|credentials_disabled|托管凭据.*停用|託管憑證.*停用/i

function isStaleToolRejection(text) {
  return typeof text === 'string' && STALE_TOOL_RE.test(text)
}
// 隔这么久重读一次配置文件
const PROFILE_RETRY = 60_000
// 记着的会话与运行的个数上限
const MAX_TRACKED = 200
// 没有正常说完的助手消息：出错、被中止的那一段不算回复
const UNFINISHED = new Set(['error', 'aborted'])

const internal = (value) => value === undefined || value === null || value === INTERNAL_CHANNEL
const absent = (value) => value === undefined || value === null || value === ''
const userSession = (key) => typeof key === 'string' && key && !RESERVED_SESSION.test(key)

// 这次运行是不是用户从本机入口发起的。按白名单认：通道的几个字段要么没有、要么是内部通道，没有发送者，
// 是用户触发的（心跳、定时任务不算）
export function localRun(ctx) {
  if (ctx?.trigger !== 'user') return false
  if (![ctx.messageProvider, ctx.channel, ctx.channelId, ctx.chatId].every(internal)) return false
  if (!absent(ctx.senderId)) return false
  return userSession(ctx.sessionKey)
}

// 给不给这次运行工具：通道、发送者、会话的规则和上面一样。工具上下文里没有触发方式，
// 心跳这类不是用户触发的运行在调用时挡（见 createKioku 里的 approved）
export function localTools(ctx) {
  if (!ctx || !internal(ctx.messageChannel) || !internal(ctx.deliveryContext?.channel)) return false
  if (!absent(ctx.requesterSenderId)) return false
  return userSession(ctx.sessionKey)
}

function textsIn(content) {
  if (typeof content === 'string') return [content]
  if (!Array.isArray(content)) return []
  return content
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
}

const finished = (message) => message?.role === 'assistant' && !UNFINISHED.has(message.stopReason)

// 这一轮说了什么：{ users, reply }。start 是这一轮开始之前会话里已有的消息数，从它往后都是这一轮的：
// 开头那条用户消息之后排进来的用户消息进 users，助手正常说完的文字都进 reply。
// 不知道 start、或者消息比 start 还少（中途压缩过）时，只取最后一条用户消息之后的回复
export function turnOf(messages, start) {
  if (!Array.isArray(messages)) return { users: [], reply: '' }
  const known = Number.isInteger(start) && start >= 0 && start < messages.length
  const from = known ? start : messages.findLastIndex((message) => message?.role === 'user')
  const turn = messages.slice(Math.max(from, 0))
  const first = turn.findIndex((message) => message?.role === 'user')
  const rest = turn.slice(first + 1)
  return {
    users: rest
      .filter((message) => message?.role === 'user')
      .flatMap((message) => textsIn(message.content)),
    reply: rest
      .filter(finished)
      .flatMap((message) => textsIn(message.content))
      .join('\n')
      .trim(),
  }
}

// 超出上限时丢掉最早记下的
function remember(map, key, value) {
  map.delete(key)
  map.set(key, value)
  if (map.size > MAX_TRACKED) map.delete(map.keys().next().value)
}

// env 与 now 可以换掉，给用例用
export function createKioku({ env = process.env, now = Date.now } = {}) {
  // 地址与访问密钥；problem 是配置用不了的原因
  let profile = null
  let problem = null
  let loading = null
  let retryAt = 0
  let locale = detectLocale(env)
  // 工具清单：先用本机留的那一份（缺少 keyHash 的历史旧缓存不信任），取到新的再换
  const rawCached = readToolCacheSync(PLATFORM, env)
  const cached = rawCached?.keyHash ? rawCached : null
  let tools = cached?.tools ?? []
  let toolsUrl = cached?.url ?? null
  let toolsKeyHash = cached?.keyHash ?? null
  let toolsLocale = cached?.locale ?? null
  // 冷启动阶段先同步使用本机有效缓存（0ms 注册），同时将内存刷新时间置 0 以便后台静默核对服务端最新清单
  let toolsAt = 0
  let toolsNextRetryAt = 0
  let lastHealAt = 0
  let refreshing = null
  let logger = null
  // 已经说过的问题，同一个不说第二遍
  const told = new Set()
  // 这个时刻之前，输入前不发请求
  let quietUntil = 0
  // 会话的启动加载：会话 id → { text, at }
  const boots = new Map()
  // 进行中的运行：运行 id → { sessionId, prompt, start, project }
  const runs = new Map()
  // 项目的目录名与仓库名，按目录记着
  const projects = new Map()
  // 正在跑用户从本机入口发起的一轮的会话：会话键 → 运行 id。工具只在这样的运行里调得动
  const approved = new Map()
  // 在后台跑、谁也不等的事：工具工厂里读配置，取工具清单并写回本机
  const background = new Set()

  function detach(promise) {
    const tracked = promise.then(
      () => background.delete(tracked),
      () => background.delete(tracked),
    )
    background.add(tracked)
  }

  // 等后台的事都落定，包括做的过程中又起的。给用例用：不等的话用例结束、删掉临时目录时
  // 清单可能还在往里写，请求也会落进下一个用例
  async function idle() {
    while (background.size) await Promise.all(background)
  }

  const setupHint = () => tCore('plugin.setupHint', { platform: PLATFORM }, locale)

  function tell(text) {
    if (told.has(text)) return
    told.add(text)
    try {
      logger?.warn?.(text)
    } catch {
      // 日志写不出来也不影响这一轮
    }
  }

  function configNotice() {
    return problem
      ? tCore('plugin.misconfiguredBare', { reason: problem, hint: setupHint() }, locale)
      : tCore('plugin.notConfiguredBare', { hint: setupHint() }, locale)
  }

  function projectFor(cwd) {
    if (!projects.has(cwd)) projects.set(cwd, projectOfAsync(cwd))
    return projects.get(cwd)
  }

  async function load() {
    // 读完之前不再起第二次
    retryAt = Infinity
    const prevLocale = locale
    locale = detectLocale(env)
    const before = profile
    try {
      profile = await readProfile(PLATFORM, env, locale)
      problem = null
    } catch (err) {
      profile = null
      problem = err instanceof KiokuFailure ? err.message : failureText(err, locale)
    }
    // 换了地址或访问密钥：之前的失败不算数了，按会话记着的启动加载也是给上一个访问密钥的
    if (before && (before.url !== profile?.url || before.key !== profile?.key)) {
      quietUntil = 0
      toolsNextRetryAt = 0
      lastHealAt = 0
      boots.clear()
      told.clear()
    } else if (prevLocale !== locale) {
      // 语言变更时清理按会话缓存的启动加载与旧语言去重提示
      toolsNextRetryAt = 0
      boots.clear()
      told.clear()
    }
    // 本机留的清单是别的地址、旧访问密钥或缺 keyHash 的历史旧缓存、或者现在没有配置：不用它
    const currentHash = profile ? keyHashOf(profile.key) : null
    if (
      !profile ||
      toolsUrl !== profile.url ||
      toolsKeyHash !== currentHash ||
      (before && before.key !== profile.key)
    ) {
      tools = []
      toolsUrl = null
      toolsKeyHash = null
      toolsLocale = null
      toolsAt = 0
    } else if (toolsLocale !== locale) {
      // 语言变更时保留手头工具清单同步可用，但立即标为过期以便后台按新语言刷新工具描述
      toolsAt = 0
    }
    retryAt = now() + PROFILE_RETRY
  }

  // 等配置读完。隔一阵重读一次文件：网关一直开着，中途配好了、换了访问密钥不用重启也认得到
  function ready() {
    if (!loading || now() >= retryAt) loading = load()
    return loading
  }

  // 取一次工具清单，不等它：取到了换掉内存里的并写回本机。取不到时沿用手上的
  function refreshTools() {
    const ts = now()
    if (
      refreshing ||
      !profile ||
      (toolsNextRetryAt && ts < toolsNextRetryAt) ||
      (toolsAt && ts - toolsAt < TOOLS_TTL)
    ) {
      return
    }
    const target = profile
    const targetLocale = locale
    refreshing = listTools(target, undefined, targetLocale)
      .then(async (list) => {
        if (profile?.url !== target.url || profile?.key !== target.key || locale !== targetLocale) {
          return
        }
        // 一个工具都没有的回答不当真：手上那份接着用，隔一阵再取
        if (!list.length)
          throw new KiokuFailure(tCore('core.http.invalidResponse', undefined, targetLocale))
        const keyHash = keyHashOf(target.key)
        tools = list
        toolsUrl = target.url
        toolsKeyHash = keyHash
        toolsLocale = targetLocale
        toolsAt = now()
        toolsNextRetryAt = 0
        await writeToolCache(
          PLATFORM,
          { url: target.url, keyHash, locale: targetLocale, tools: list, at: toolsAt },
          env,
        )
      })
      .catch((err) => {
        if (profile?.url !== target.url || profile?.key !== target.key || locale !== targetLocale) {
          return
        }
        // 隔一阵再试，不每一轮都试
        toolsNextRetryAt = now() + BACKOFF
        tell(
          tCore(
            'plugin.tools.listFailed',
            { reason: failureText(err, targetLocale) },
            targetLocale,
          ),
        )
      })
      .finally(() => {
        refreshing = null
        if (
          profile &&
          (profile.url !== target.url || profile.key !== target.key || locale !== targetLocale)
        ) {
          refreshTools()
        }
      })
    detach(refreshing)
  }

  const deviceKey = deviceKeyOf(env)
  // 把一个事件交给服务端，返回要注入的文本（没有时为空字符串）；失败时说一次原因，返回 undefined
  async function forward(event, body) {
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
        // 响应不用看，但要读掉，连接才还得回去
        await res.body?.cancel().catch(() => {})
        return ''
      }
      return contextOf((await res.json()).hostOutput) ?? ''
    } catch (err) {
      // 上报失败不拦之后的召回：它不在输入前等着，慢一点不碍事
      if (event !== 'turn.end') quietUntil = now() + BACKOFF
      // 服务地址返回跳转多半是地址写错了，说明怎么改；也可能只是一时的（维护页），所以照样隔一阵再试
      if (err instanceof Misconfigured) {
        tell(tCore('plugin.turnMisconfigured', { reason: err.message, hint: setupHint() }, locale))
      } else tell(tCore('plugin.turnFailed', { reason: failureText(err, locale) }, locale))
      return undefined
    }
  }

  async function beforePrompt(event, ctx) {
    const sessionKey = typeof ctx?.sessionKey === 'string' ? ctx.sessionKey : undefined
    if (!localRun(ctx)) {
      // 同一个会话接着跑的不是本机入口来的一轮（心跳、外部渠道并进主会话的私聊）：工具收回
      if (sessionKey) approved.delete(sessionKey)
      return undefined
    }
    remember(approved, sessionKey, typeof ctx.runId === 'string' ? ctx.runId : '')
    await ready()
    if (!profile || problem) {
      tell(configNotice())
      return undefined
    }
    refreshTools()
    const cwd =
      (typeof ctx?.workspaceDir === 'string' && ctx.workspaceDir) ||
      (typeof ctx?.cwd === 'string' && ctx.cwd) ||
      process.cwd()
    const project = await projectFor(cwd)
    const prompt = typeof event?.prompt === 'string' ? event.prompt.trim() : ''
    const sessionId =
      typeof ctx.sessionId === 'string' && ctx.sessionId
        ? clip(ctx.sessionId, MAX_SESSION_ID)
        : undefined
    if (sessionId && typeof ctx.runId === 'string' && ctx.runId) {
      const start = Array.isArray(event?.messages) ? event.messages.length : undefined
      remember(runs, ctx.runId, { sessionId, prompt, start, project })
    }
    const known = sessionId ? boots.get(sessionId) : undefined
    // 刚失败过：这次不等，手上有启动加载就照旧给
    if (now() < quietUntil) return known?.text ? { prependSystemContext: known.text } : undefined

    const wantBoot = !known || now() - known.at >= BOOT_TTL
    const session = {
      ...(sessionId ? { sessionId } : {}),
      ...(Object.keys(project).length ? { project } : {}),
    }
    // 两个请求一起发：都在这一轮开始之前等着
    const [boot, recall] = await Promise.all([
      wantBoot ? forward('session.start', session) : undefined,
      prompt
        ? forward('prompt.submit', { ...session, prompt: clip(prompt, MAX_PROMPT) })
        : undefined,
    ])
    // 取到了（哪怕是空的）就记下；没取到时沿用上一次的，下一轮再取
    if (sessionId && typeof boot === 'string') remember(boots, sessionId, { text: boot, at: now() })
    const bootText = typeof boot === 'string' ? boot : known?.text
    // 只交上下文文本：启动加载放系统提示的前面，召回放这一轮输入的前面
    const result = {}
    if (bootText) result.prependSystemContext = bootText
    if (recall) result.prependContext = recall
    return Object.keys(result).length ? result : undefined
  }

  // 一轮结束：把这一轮交给服务端写会话摘要。等它发完（各有时限）：一次性的运行里进程接着就退出了。
  // 没成功的、没有回复的一轮不报：没有可以写进摘要的内容
  async function agentEnd(event, ctx) {
    const runId = typeof ctx?.runId === 'string' ? ctx.runId : undefined
    if (typeof ctx?.sessionKey === 'string' && approved.get(ctx.sessionKey) === (runId ?? '')) {
      approved.delete(ctx.sessionKey)
    }
    const run = runId ? runs.get(runId) : undefined
    if (!run) return
    runs.delete(runId)
    if (!profile || problem || event?.success === false) return
    const { users, reply } = turnOf(event?.messages, run.start)
    // 开头的输入用钩子里拿到的那份，运行中排进来的接在后面
    const user = [run.prompt, ...users].join('\n').trim()
    if (!reply || !user) return
    await forward('turn.end', {
      sessionId: run.sessionId,
      ...(Object.keys(run.project ?? {}).length ? { project: run.project } : {}),
      user: clip(user, MAX_PROMPT),
      reply: clip(reply, MAX_REPLY),
    })
  }

  function healStaleTools() {
    if (!profile || refreshing) return
    const ts = now()
    if (toolsNextRetryAt && ts < toolsNextRetryAt) return
    if (lastHealAt && ts - lastHealAt < TOOL_HEAL_COOLDOWN) return
    lastHealAt = ts
    toolsAt = 0
    refreshTools()
  }

  function toTool({ name, description, inputSchema }, sessionKey) {
    return {
      name,
      label: name,
      description,
      parameters: inputSchema,
      async execute(_callId, params, signal) {
        const say = (text, isError = false) => ({
          content: [{ type: 'text', text }],
          ...(isError ? { isError: true } : {}),
        })
        // 这个会话现在跑的不是用户从本机入口发起的一轮（心跳这类）：不调
        if (!approved.has(sessionKey)) {
          return say(tCore('plugin.tools.disallowed', undefined, locale))
        }
        await ready()
        if (!profile || problem) return say(configNotice())
        if (toolsAt > 0 && !tools.some((tool) => tool.name === name)) {
          return say(tCore('plugin.tools.disallowed', undefined, locale), true)
        }
        try {
          const { text, isError } = await callTool(profile, name, params, signal, locale)
          if (isError && isStaleToolRejection(text)) healStaleTools()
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
            healStaleTools()
          }
          return say(tCore('plugin.tools.callFailedWithReason', { reason }, locale), true)
        }
      },
    }
  }

  // 工具工厂是同步的：只能给手上已经有的清单
  function toolsFor(ctx) {
    if (!localTools(ctx)) return null
    // 顺便把配置读上、看清单要不要重新取；都不等
    detach(ready().then(refreshTools, () => {}))
    const list = tools.filter((tool) => TOOL_NAMES.includes(tool.name))
    return list.length ? list.map((tool) => toTool(tool, ctx.sessionKey)) : null
  }

  // OpenClaw 每装载一次插件注册表就调一次，同一个进程里会调很多次，openclaw 的每个命令也调：
  // 状态都在外面，这里只挂钩子，不读文件、不发请求
  function register(api) {
    logger = api.logger ?? logger
    try {
      // 占住记忆槽位，自带的记忆插件随之停用；提示段不在这里给，由钩子按会话决定
      api.registerMemoryCapability({})
    } catch {
      // 没被选进记忆槽位时不让登记：钩子与工具照常
    }
    const guarded = (handler) => async (event, ctx) => {
      try {
        return await handler(event, ctx)
      } catch (err) {
        tell(tCore('plugin.errorTurnInactive', { reason: failureText(err, locale) }, locale))
        return undefined
      }
    }
    api.on('before_prompt_build', guarded(beforePrompt))
    api.on('agent_end', guarded(agentEnd))
    api.registerTool(
      (ctx) => {
        try {
          return toolsFor(ctx)
        } catch {
          return null
        }
      },
      { names: TOOL_NAMES },
    )
  }

  return { register, beforePrompt, agentEnd, toolsFor, ready, idle }
}
