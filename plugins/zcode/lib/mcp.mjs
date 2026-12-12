// 向 Kioku 的 MCP 端点发一次调用（取工具清单、调用工具）。给没有自己的 MCP 客户端、
// 要把 Kioku 的工具登记成平台自己的工具的平台用。端点是无状态的，一次请求一个回答，不用先握手

import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { chmod, mkdir, rename, rm, writeFile } from 'node:fs/promises'

import {
  fetchFailure,
  isRedirect,
  jsonOrNull,
  KiokuFailure,
  redirectError,
  rejectionOf,
} from './http.mjs'
import { acceptLanguageHeader, getLocale, normalizeLocale, tCore } from './i18n.mjs'
import { profileDir, profileFile } from './profile.mjs'
import { plain } from './text.mjs'

export const TOOLS_TIMEOUT = 8000
export const TOOL_CALL_TIMEOUT = 30_000

// 回答可能是一段事件流：合并同一事件里的多行 data，取最后一条非空载荷
function payloadOf(text, contentType) {
  if (!contentType.includes('text/event-stream')) return text
  const events = []
  let current = []
  for (const rawLine of text.split(/\r?\n/)) {
    if (rawLine === '') {
      if (current.length) {
        events.push(current.join('\n'))
        current = []
      }
      continue
    }
    if (rawLine.startsWith('data:')) current.push(rawLine.slice(5).trimStart())
  }
  if (current.length) events.push(current.join('\n'))
  return (
    events
      .map((chunk) => chunk.trim())
      .filter((chunk) => chunk && chunk !== '[DONE]')
      .at(-1) ?? ''
  )
}

// 一次 JSON-RPC 调用，返回 result。连不上、超时、取消、跳转、访问密钥无效、响应不对、服务端报错都以 KiokuFailure 抛出
export async function mcpCall(
  { url, key, locale: targetLocale = undefined },
  method,
  params,
  timeout,
  signal = undefined,
  locale = undefined,
) {
  const loc = normalizeLocale(locale ?? targetLocale) ?? getLocale()
  let res
  let text
  try {
    res = await fetch(`${url}/v1/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${key}`,
        ...acceptLanguageHeader(loc),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      // 不跟着跳转走：访问密钥只发给配置的地址
      redirect: 'manual',
      signal: signal
        ? AbortSignal.any([AbortSignal.timeout(timeout), signal])
        : AbortSignal.timeout(timeout),
    })
    text = await res.text()
  } catch (err) {
    if (signal?.aborted) throw new KiokuFailure(tCore('core.http.cancelled', undefined, loc))
    throw new KiokuFailure(fetchFailure(err, timeout, loc))
  }
  if (isRedirect(res.status)) {
    throw new KiokuFailure(redirectError(res.status, res.headers.get('location'), url, loc))
  }
  // 401 与数据库不可用的 503 带着错误码，优先用这边的清晰提示
  const rejected = res.ok ? null : rejectionOf(res.status, jsonOrNull(text), loc)
  if (rejected) throw rejected
  if (!res.ok) throw new KiokuFailure(tCore('core.http.httpStatus', { status: res.status }, loc))
  let data
  try {
    data = JSON.parse(payloadOf(text, res.headers.get('content-type') ?? ''))
  } catch {
    data = null
  }
  if (data === null || typeof data !== 'object') {
    throw new KiokuFailure(tCore('core.http.invalidResponse', undefined, loc))
  }
  if (data.error) {
    // 服务端写的原因压成一行再给
    const reason = plain(data.error.message)
    throw new KiokuFailure(
      reason
        ? tCore('core.mcp.rejectedWithReason', { reason }, loc)
        : tCore('core.mcp.rejected', undefined, loc),
    )
  }
  return data.result
}

// 清单里能用的工具：名字、说明、参数的 schema 都在的
export function toolsOf(result) {
  const tools = Array.isArray(result?.tools) ? result.tools : []
  return tools
    .filter(
      (tool) =>
        typeof tool?.name === 'string' &&
        tool.name &&
        typeof tool.description === 'string' &&
        tool.inputSchema !== null &&
        typeof tool.inputSchema === 'object' &&
        !Array.isArray(tool.inputSchema),
    )
    .map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))
}

export async function listTools(target, signal = undefined, locale = undefined) {
  return toolsOf(await mcpCall(target, 'tools/list', {}, TOOLS_TIMEOUT, signal, locale))
}

// 调用一个工具，返回 { text, isError }：结果里的文字块连成一段
export async function callTool(
  target,
  name,
  args = undefined,
  signal = undefined,
  locale = undefined,
) {
  const result = await mcpCall(
    target,
    'tools/call',
    { name, arguments: args ?? {} },
    TOOL_CALL_TIMEOUT,
    signal,
    locale,
  )
  const blocks = Array.isArray(result?.content) ? result.content : []
  const text = blocks
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n')
  return { text, isError: result?.isError === true }
}

// 工具清单在本机留一份：平台要求登记工具时当场给出清单、等不了一次请求的（OpenClaw 的工具工厂是同步的），
// 先用这一份，取到新的再换。和地址、访问密钥放在同一个目录，记着是哪个地址的清单
export function toolCacheFile(platform, env) {
  return profileFile(platform, env).replace(/\.json$/, '-tools.json')
}

// 同步读这一份；没有、读不懂时为 null。at 是取到这份清单的时刻（毫秒），没记时为 0
export function readToolCacheSync(platform, env) {
  try {
    const data = JSON.parse(readFileSync(toolCacheFile(platform, env), 'utf8'))
    if (typeof data?.url !== 'string') return null
    const at = Number.isFinite(data.at) && data.at > 0 ? data.at : 0
    const keyHash = typeof data.keyHash === 'string' && data.keyHash ? data.keyHash : undefined
    const locale = typeof data.locale === 'string' ? normalizeLocale(data.locale) : null
    return {
      url: data.url,
      ...(keyHash ? { keyHash } : {}),
      ...(locale ? { locale } : {}),
      at,
      tools: toolsOf(data),
    }
  } catch {
    return null
  }
}

// 计算访问密钥的短指纹，用来区分工具清单缓存是否属于当前访问密钥（绝不落盘明文密钥）
/**
 * @param {string} key
 * @returns {string}
 */
export function keyHashOf(key) {
  return createHash('sha256').update(key).digest('hex').slice(0, 12)
}

// 写不进去不算失败：下次再取
/**
 * @param {string} platform
 * @param {{
 *   url: string
 *   key?: string
 *   keyHash?: string
 *   locale?: string
 *   tools: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>
 *   at?: number
 * }} cache
 * @param {Record<string, string | undefined>} [env]
 * @returns {Promise<boolean>}
 */
export async function writeToolCache(
  platform,
  { url, key = undefined, keyHash = undefined, locale = undefined, tools, at = Date.now() },
  env,
) {
  const file = toolCacheFile(platform, env)
  const temp = `${file}.${randomUUID()}.tmp`
  const resolvedHash =
    typeof keyHash === 'string' && keyHash
      ? keyHash
      : typeof key === 'string' && key
        ? keyHashOf(key)
        : undefined
  const resolvedLocale = typeof locale === 'string' ? normalizeLocale(locale) : null
  try {
    await mkdir(profileDir(env), { recursive: true, mode: 0o700 })
    const body = {
      url,
      ...(resolvedHash ? { keyHash: resolvedHash } : {}),
      ...(resolvedLocale ? { locale: resolvedLocale } : {}),
      at,
      tools,
    }
    await writeFile(temp, `${JSON.stringify(body)}\n`, { mode: 0o600, flag: 'wx' })
    await chmod(temp, 0o600)
    await rename(temp, file)
    return true
  } catch {
    await rm(temp, { force: true }).catch(() => {})
    return false
  }
}

export async function removeToolCache(platform, env) {
  await rm(toolCacheFile(platform, env), { force: true }).catch(() => {})
}
