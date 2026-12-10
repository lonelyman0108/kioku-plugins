// Antigravity (agy) 插件钩子：转发 SessionStart、PreInvocation、Stop 给 Kioku。
// 状态文件同时记录本轮召回签名与最近一次上报签名，避免同一轮多次工具调用重复召回，
// 也避免唤醒或等待循环重复触发 Stop 时重放同一条回复；异常终止的 Stop 直接忽略。
// 任何失败都保持退出码 0、输出合法 JSON {}，不阻断会话，错误写 stderr（不带访问密钥）。

import { createHash, randomUUID } from 'node:crypto'
import {
  chmod,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { failureText, KiokuFailure } from '../lib/http.mjs'
import { detectLocale, tCore } from '../lib/i18n.mjs'
import {
  clip,
  contextOf,
  deviceKeyOf,
  MAX_PROMPT,
  MAX_REPLY,
  MAX_SESSION_ID,
  Misconfigured,
  postEvent,
  projectOf,
  TIMEOUTS,
} from '../lib/lifecycle.mjs'
import { profileDir, readProfile } from '../lib/profile.mjs'

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
const STATE_PREFIX = 'turn.'
const STATE_MAX_AGE = 24 * 60 * 60 * 1000
const TRANSCRIPT_TAIL_BYTES = 2 * 1024 * 1024
const SKIP_STOP_REASONS = new Set(['ERROR', 'USER_CANCELED', 'TERMINAL_CUSTOM_HOOK'])
const EMPTY_TRANSCRIPT = Object.freeze({ userStep: null, replyStep: null, reply: '' })
const T3_INSTRUCTIONS_START = '<t3_code_instructions>'
const T3_INSTRUCTIONS_END = '</t3_code_instructions>'
const USER_REQUEST_START = '<user_request>'
const USER_REQUEST_END = '</user_request>'
const RUNTIME_INFO_START = '<runtime_info>'
const RUNTIME_INFO_END = '</runtime_info>'
const OUTER_USER_REQUEST_START = '<USER_REQUEST>'
const OUTER_USER_REQUEST_END = '</USER_REQUEST>'
const OUTER_TRAILING_TAGS = [
  ['<ADDITIONAL_METADATA>', '</ADDITIONAL_METADATA>'],
  ['<USER_SETTINGS_CHANGE>', '</USER_SETTINGS_CHANGE>'],
]
const CONTEXT_HANDOFF_PREFIX = 'Context handoff ('
const HANDOFF_USER_MESSAGE_RE = /\r?\nUser message:[ \t]*(?:\r?\n|$)/g

function stripTrailingBlock(text, openTag, closeTag) {
  if (!text.endsWith(closeTag)) return null
  const start = text.lastIndexOf(openTag)
  if (start === -1) return null
  return text.slice(0, start).trimEnd()
}

function peelOuterAntigravityEnvelope(text) {
  if (!text.startsWith(OUTER_USER_REQUEST_START)) return text
  let cur = text
  while (true) {
    let stripped = null
    for (const [openTag, closeTag] of OUTER_TRAILING_TAGS) {
      stripped = stripTrailingBlock(cur, openTag, closeTag)
      if (stripped !== null) break
    }
    if (stripped === null) break
    cur = stripped
  }
  if (
    !cur.endsWith(OUTER_USER_REQUEST_END) ||
    cur.length < OUTER_USER_REQUEST_START.length + OUTER_USER_REQUEST_END.length
  ) {
    return text
  }
  return cur.slice(OUTER_USER_REQUEST_START.length, -OUTER_USER_REQUEST_END.length).trim()
}

function unwrapContextHandoff(text) {
  if (!text.startsWith(CONTEXT_HANDOFF_PREFIX)) return text
  let lastEnd = -1
  for (const match of text.matchAll(HANDOFF_USER_MESSAGE_RE)) {
    if (match.index !== undefined) lastEnd = match.index + match[0].length
  }
  if (lastEnd === -1) return text
  return text.slice(lastEnd).trim()
}

// 解包 T3 Code 外层指令模板与运行信息；仅在起始与结尾边界匹配，避免误伤普通提问中引用的同名标签
export function extractUserPrompt(raw) {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (!trimmed) return ''

  const inner = peelOuterAntigravityEnvelope(trimmed)
  let text = trimmed
  let unwrappedT3 = false

  if (inner.startsWith(T3_INSTRUCTIONS_START)) {
    const instEnd = inner.indexOf(T3_INSTRUCTIONS_END, T3_INSTRUCTIONS_START.length)
    if (instEnd !== -1) {
      let after = peelOuterAntigravityEnvelope(
        inner.slice(instEnd + T3_INSTRUCTIONS_END.length).trim(),
      )
      const withoutInfo = stripTrailingBlock(after, RUNTIME_INFO_START, RUNTIME_INFO_END)
      if (withoutInfo !== null) after = withoutInfo.trim()
      if (
        after.startsWith(USER_REQUEST_START) &&
        after.endsWith(USER_REQUEST_END) &&
        after.length >= USER_REQUEST_START.length + USER_REQUEST_END.length
      ) {
        text = after.slice(USER_REQUEST_START.length, -USER_REQUEST_END.length).trim()
      } else {
        text = after
      }
      unwrappedT3 = true
    }
  } else if (inner.startsWith(USER_REQUEST_START) && inner.endsWith(RUNTIME_INFO_END)) {
    const withoutInfo = stripTrailingBlock(inner, RUNTIME_INFO_START, RUNTIME_INFO_END)
    if (withoutInfo !== null) {
      const candidate = withoutInfo.trim()
      if (
        candidate.startsWith(USER_REQUEST_START) &&
        candidate.endsWith(USER_REQUEST_END) &&
        candidate.length >= USER_REQUEST_START.length + USER_REQUEST_END.length
      ) {
        text = candidate.slice(USER_REQUEST_START.length, -USER_REQUEST_END.length).trim()
        unwrappedT3 = true
      }
    }
  }

  return unwrappedT3 ? unwrapContextHandoff(text) : text
}

function setupHint(locale) {
  return tCore('plugin.setupHint', { platform: 'agy' }, locale)
}

async function readStdin() {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  return Buffer.concat(chunks).toString('utf8')
}

function stateDir(env) {
  return join(env.PLUGIN_DATA || join(profileDir(env), 'agy-state'), 'turns')
}

function stateFile(env, sessionId) {
  if (!ID.test(sessionId ?? '')) return null
  return join(stateDir(env), `${STATE_PREFIX}${sessionId}.json`)
}

async function readState(env, sessionId) {
  const file = stateFile(env, sessionId)
  if (!file) return null
  try {
    const raw = JSON.parse(await readFile(file, 'utf8'))
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    const recalledSig =
      typeof raw.recalledSig === 'string'
        ? raw.recalledSig
        : raw.recalledSig === undefined && typeof raw.sig === 'string'
          ? raw.sig
          : null
    return {
      recalledSig,
      reportedSig: typeof raw.reportedSig === 'string' ? raw.reportedSig : null,
      prompt: typeof raw.prompt === 'string' ? raw.prompt : '',
      project:
        raw.project && typeof raw.project === 'object' && !Array.isArray(raw.project)
          ? raw.project
          : undefined,
    }
  } catch {
    return null
  }
}

async function writeState(env, sessionId, data) {
  const file = stateFile(env, sessionId)
  if (!file) return
  await mkdir(stateDir(env), { recursive: true, mode: 0o700 })
  const temp = `${file}.${randomUUID()}.tmp`
  try {
    await writeFile(temp, JSON.stringify(data), { mode: 0o600, flag: 'wx' })
    await chmod(temp, 0o600)
    await rename(temp, file)
  } catch (err) {
    await rm(temp, { force: true }).catch(() => {})
    throw err
  }
}

async function sweepState(env) {
  const dir = stateDir(env)
  const names = await readdir(dir).catch(() => [])
  for (const name of names) {
    if (!name.startsWith(STATE_PREFIX)) continue
    const file = join(dir, name)
    const age = Date.now() - ((await stat(file).catch(() => null))?.mtimeMs ?? Date.now())
    if (age > STATE_MAX_AGE) await rm(file, { force: true }).catch(() => {})
  }
}

// 只读 transcript 末尾一段 JSONL，提取最新用户步骤序号、本轮最新助手回复步骤序号与文本
async function readTranscriptTail(path) {
  if (typeof path !== 'string' || !path) return EMPTY_TRANSCRIPT
  let handle
  try {
    handle = await open(path, 'r')
    const info = await handle.stat()
    const size = info.size
    const start = Math.max(0, size - TRANSCRIPT_TAIL_BYTES)
    const len = size - start
    if (len <= 0) return EMPTY_TRANSCRIPT
    const buf = Buffer.alloc(len)
    const { bytesRead } = await handle.read(buf, 0, len, start)
    if (bytesRead <= 0) return EMPTY_TRANSCRIPT
    let text = buf.subarray(0, bytesRead).toString('utf8')
    if (start > 0) {
      const nl = text.indexOf('\n')
      text = nl >= 0 ? text.slice(nl + 1) : ''
    }
    let userStep = null
    let replyStep = null
    let reply = ''
    for (const line of text.split('\n')) {
      if (!line.trim()) continue
      try {
        const entry = JSON.parse(line)
        if (entry?.type === 'USER_INPUT') {
          userStep = entry.step_index != null ? String(entry.step_index) : null
          replyStep = null
          reply = ''
        } else if (
          entry?.type === 'PLANNER_RESPONSE' &&
          typeof entry.content === 'string' &&
          entry.content.trim()
        ) {
          reply = entry.content
          replyStep = entry.step_index != null ? String(entry.step_index) : null
        }
      } catch {
        // 忽略截断或不完整行
      }
    }
    return { userStep, replyStep, reply }
  } catch {
    return EMPTY_TRANSCRIPT
  } finally {
    await handle?.close().catch(() => {})
  }
}

function turnSignature(prompt, userStep) {
  const hash = createHash('sha256').update(prompt).digest('hex').slice(0, 16)
  return `${userStep ?? 'none'}:${hash}`
}

function reportSignature(userStep, replyStep, user, reply) {
  return createHash('sha256')
    .update(JSON.stringify([userStep ?? 'none', replyStep ?? 'none', user, reply]))
    .digest('hex')
}

function buildInjectResult(text) {
  if (typeof text !== 'string' || !text) return {}
  return { injectSteps: [{ systemMessage: { systemMessage: text } }] }
}

export async function forwardAgyEvent(event, rawStdin, env = process.env) {
  const locale = detectLocale(env)
  const timeout = TIMEOUTS[event]
  if (!timeout) throw new KiokuFailure(tCore('plugin.unknownEvent', { event }, locale))
  let input = {}
  try {
    input = JSON.parse(rawStdin || '{}')
  } catch {
    // 非 JSON 时按空输入处理，避免阻断模型执行
  }
  if (event !== 'turn.end') await sweepState(env)

  let profile
  try {
    profile = await readProfile('agy', env, locale)
  } catch (err) {
    throw err instanceof KiokuFailure ? new Misconfigured(err.message, 'profile') : err
  }
  if (!profile) {
    if (event === 'session.start') {
      return buildInjectResult(tCore('plugin.notConfigured', { hint: setupHint(locale) }, locale))
    }
    return {}
  }

  const { url: base, key } = profile
  const sessionId =
    typeof input.conversationId === 'string' && input.conversationId
      ? clip(input.conversationId, MAX_SESSION_ID)
      : undefined
  const explicitCwd =
    (typeof input.cwd === 'string' && input.cwd) ||
    (Array.isArray(input.workspacePaths) &&
      typeof input.workspacePaths[0] === 'string' &&
      input.workspacePaths[0]) ||
    ''
  const detectedProject = projectOf(explicitCwd || process.cwd())
  const deviceKey = deviceKeyOf(env)
  const body = {
    event,
    ...(sessionId ? { sessionId } : {}),
    ...(deviceKey ? { deviceKey } : {}),
  }

  if (event === 'session.start') {
    if (Object.keys(detectedProject).length) body.project = detectedProject
    const res = await postEvent(base, key, body, timeout, undefined, locale)
    const { hostOutput } = await res.json()
    return buildInjectResult(contextOf(hostOutput))
  }

  if (event === 'prompt.submit') {
    const prompt = extractUserPrompt(input.lastUserInput)
    if (!prompt) return {}
    const { userStep } = await readTranscriptTail(input.transcriptPath)
    const sig = turnSignature(prompt, userStep)
    if (sessionId) {
      const prev = await readState(env, sessionId)
      if (prev?.recalledSig === sig) return {}
      await writeState(env, sessionId, {
        recalledSig: sig,
        reportedSig: prev?.reportedSig ?? null,
        prompt: clip(prompt, MAX_PROMPT),
        ...(Object.keys(detectedProject).length ? { project: detectedProject } : {}),
      }).catch(() => {})
    }
    if (Object.keys(detectedProject).length) body.project = detectedProject
    body.prompt = clip(prompt, MAX_PROMPT)
    const res = await postEvent(base, key, body, timeout, undefined, locale)
    const { hostOutput } = await res.json()
    return buildInjectResult(contextOf(hostOutput))
  }

  if (event === 'turn.end') {
    if (input.continuationActive === true || SKIP_STOP_REASONS.has(input.terminationReason)) {
      return {}
    }
    if (!sessionId) return {}
    const prev = await readState(env, sessionId)
    const rawInput = typeof input.lastUserInput === 'string' ? input.lastUserInput.trim() : ''
    const user = rawInput ? extractUserPrompt(rawInput) : (prev?.prompt ?? '')
    if (!user) return {}
    const { userStep, replyStep, reply } = await readTranscriptTail(input.transcriptPath)
    const trimmedReply = reply.trim()
    const clippedUser = clip(user, MAX_PROMPT)
    const project = explicitCwd ? detectedProject : (prev?.project ?? detectedProject)
    const projectField = Object.keys(project).length ? { project } : {}
    if (!trimmedReply) {
      if (userStep === null && prev?.recalledSig) {
        await writeState(env, sessionId, {
          recalledSig: null,
          reportedSig: prev.reportedSig,
          prompt: clippedUser,
          ...projectField,
        }).catch(() => {})
      }
      return {}
    }
    const clippedReply = clip(trimmedReply, MAX_REPLY)
    const reportSig = reportSignature(userStep, replyStep, clippedUser, clippedReply)
    if (prev?.reportedSig === reportSig) {
      if (userStep === null && prev.recalledSig) {
        await writeState(env, sessionId, {
          recalledSig: null,
          reportedSig: prev.reportedSig,
          prompt: clippedUser,
          ...projectField,
        }).catch(() => {})
      }
      return {}
    }
    if (Object.keys(project).length) body.project = project
    body.user = clippedUser
    body.reply = clippedReply
    await postEvent(base, key, body, timeout, undefined, locale)
    await writeState(env, sessionId, {
      recalledSig: userStep !== null ? (prev?.recalledSig ?? null) : null,
      reportedSig: reportSig,
      prompt: clippedUser,
      ...projectField,
    }).catch(() => {})
    return {}
  }

  return {}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const event = process.argv[2]
  const locale = detectLocale(process.env)
  readStdin()
    .then((raw) => forwardAgyEvent(event, raw, process.env))
    .then((output) => {
      process.stdout.write(JSON.stringify(output ?? {}))
    })
    .catch((err) => {
      if (event === 'session.start' && err instanceof Misconfigured) {
        const text = tCore(
          'plugin.misconfigured',
          { reason: err.message, hint: setupHint(locale) },
          locale,
        )
        process.stdout.write(JSON.stringify(buildInjectResult(text)))
      } else {
        process.stdout.write('{}')
      }
      process.stderr.write(
        `${tCore('plugin.hookInactive', { event: event ?? '', reason: failureText(err, locale) }, locale)}\n`,
      )
    })
}
