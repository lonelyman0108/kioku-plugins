// kioku 命令向 Kioku 发的核对请求：服务端的接口代际（健康检查），以及访问密钥对应的客户端（whoami）

import {
  DATABASE_UNAVAILABLE_CODE,
  KeyRejected,
  KiokuFailure,
  errorCodeOf,
  failureText,
  fetchFailure,
  isRedirect,
  listTools,
  mcpCall,
  plain,
  redirectError,
} from './core.ts'
import { acceptLanguageHeader, getLocale, tFor, type Locale } from './i18n/index.ts'
import type { TargetConfig, WhoamiResponse } from './types.ts'

const COMMIT_SHA_RE = /^[0-9a-f]{7,40}$/i
const ISO_TIME_RE =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i
const RFC2822_TIME_RE =
  /^[A-Za-z]{3},\s+\d{1,2}\s+[A-Za-z]{3}\s+\d{4}\s+\d{2}:\d{2}:\d{2}\s+(?:GMT|UTC|[+-]\d{4})$/

export function callMcp(
  target: TargetConfig,
  method: string,
  params: Record<string, unknown>,
  timeout: number,
  signal?: AbortSignal,
  locale: Locale = getLocale(),
): Promise<unknown> {
  return (
    mcpCall as unknown as (
      t: TargetConfig,
      m: string,
      p: Record<string, unknown>,
      ms: number,
      s?: AbortSignal,
      l?: Locale,
    ) => Promise<unknown>
  )(target, method, params, timeout, signal, locale)
}

export function fetchMcpTools(
  target: TargetConfig,
  signal?: AbortSignal,
  locale: Locale = getLocale(),
): Promise<Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>> {
  return (
    listTools as unknown as (
      t: TargetConfig,
      s?: AbortSignal,
      l?: Locale,
    ) => Promise<
      Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>
    >
  )(target, signal, locale)
}

export { KeyRejected }

const TIMEOUT = 8000
const PROBE_TIMEOUT = 5000

// 这个命令行能接的服务端接口代际：扁平架构换了一代，与旧代服务端接口不兼容
export const SUPPORTED_API = 3

// 服务端的现状：
// - generation：接口代际，健康检查里没有 api 字段的旧服务端按 1 算；连不上、认不出是 Kioku 时为 null
// - state：ok 正常；unavailable 数据库暂时连不上或检查未通过（database 为 failed）；unreachable 连不上、返回跳转或者不像 Kioku（原因在 problem）
export interface ServerProbe {
  generation: number | null
  state: 'ok' | 'unavailable' | 'unreachable'
  version: string | null
  commit?: string | null
  builtAt?: string | null
  database?: 'failed'
  problem?: string
}

function parseHealthCommit(value: unknown): string | null | undefined {
  if (value === null) return null
  if (typeof value !== 'string') return undefined
  const raw = value.trim()
  if (!raw || /[\p{Cc}\u2028\u2029]/u.test(raw)) return undefined
  const cleaned = plain(raw).trim()
  return COMMIT_SHA_RE.test(cleaned) ? cleaned.toLowerCase() : undefined
}

function parseHealthBuiltAt(value: unknown): string | null | undefined {
  if (value === null) return null
  if (typeof value !== 'string') return undefined
  const raw = value.trim()
  if (!raw || raw.length > 64 || /[\p{Cc}\u2028\u2029]/u.test(raw)) return undefined
  const cleaned = plain(raw).trim()
  if (!ISO_TIME_RE.test(cleaned) && !RFC2822_TIME_RE.test(cleaned)) return undefined
  return Number.isNaN(Date.parse(cleaned)) ? undefined : cleaned
}

async function readHealth(
  url: string,
  locale: Locale = getLocale(),
): Promise<{ status: number; data: Record<string, unknown> | null }> {
  let res: Response
  let data: Record<string, unknown> | null
  try {
    res = await fetch(`${url}/v1/health`, {
      headers: { ...acceptLanguageHeader(locale) },
      redirect: 'manual',
      signal: AbortSignal.timeout(PROBE_TIMEOUT),
    })
    data = (await res.json().catch(() => null)) as Record<string, unknown> | null
  } catch (err) {
    throw new KiokuFailure(fetchFailure(err, PROBE_TIMEOUT, locale))
  }
  if (isRedirect(res.status)) {
    throw new KiokuFailure(redirectError(res.status, res.headers.get('location'), url, locale))
  }
  return { status: res.status, data: data && typeof data === 'object' ? data : null }
}

// 读健康检查，判断服务端的代际与现状。不要访问密钥，不抛错：连不上时 state 为 unreachable
export async function probeServer(url: string, locale: Locale = getLocale()): Promise<ServerProbe> {
  const tr = tFor(locale)
  let answer
  try {
    answer = await readHealth(url, locale)
  } catch (err) {
    return {
      generation: null,
      state: 'unreachable',
      version: null,
      problem: failureText(err, locale),
    }
  }
  const { status, data } = answer
  const version = typeof data?.version === 'string' && data.version ? plain(data.version) : null
  const commit = parseHealthCommit(data?.commit)
  const builtAt = parseHealthBuiltAt(data?.builtAt)
  const buildMeta = {
    ...(commit !== undefined ? { commit } : {}),
    ...(builtAt !== undefined ? { builtAt } : {}),
  }
  const api = data?.api
  const generation = typeof api === 'number' && Number.isInteger(api) && api > 0 ? api : 1
  if (status === 200 && data?.status === 'ok') {
    return { generation, state: 'ok', version, ...buildMeta }
  }
  if (status === 503 && data) {
    const code = errorCodeOf(data)
    if (data.database === 'failed') {
      return { generation, state: 'unavailable', version, ...buildMeta, database: 'failed' }
    }
    const isKiokuUnavailable =
      data.status === 'unavailable' ||
      data.database === 'unavailable' ||
      code === DATABASE_UNAVAILABLE_CODE
    if (isKiokuUnavailable) {
      return { generation, state: 'unavailable', version, ...buildMeta }
    }
  }
  return {
    generation: null,
    state: 'unreachable',
    version: null,
    problem: tr('common.api.notKioku', { status }),
  }
}

export function olderServerText(version: string | null, locale: Locale = getLocale()): string {
  const tr = tFor(locale)
  return tr('common.api.olderServer', { version: version ?? tr('common.api.unknownVersion') })
}

export function newerServerText(generation: number, locale: Locale = getLocale()): string {
  return tFor(locale)('common.api.newerServer', { generation })
}

export function databaseFailedText(locale: Locale = getLocale()): string {
  return tFor(locale)('common.api.databaseFailed')
}

export function unavailableText(
  locale: Locale = getLocale(),
  database?: ServerProbe['database'],
): string {
  return database === 'failed' ? databaseFailedText(locale) : tFor(locale)('common.api.unavailable')
}

export const UNAVAILABLE_TEXT = unavailableText('zh-CN')

// 这个服务端不能直接接的原因（代际不对）；能接、或者连不上（由后面的请求报）时为 null
export function generationProblem(probe: ServerProbe, locale: Locale = getLocale()): string | null {
  if (probe.state === 'unreachable' || probe.generation === null) return null
  if (probe.generation < SUPPORTED_API) return olderServerText(probe.version, locale)
  if (probe.generation > SUPPORTED_API) return newerServerText(probe.generation, locale)
  return null
}

// 服务端的代际或现状不对：报错里写清下一步，不报成「响应格式不对」或「HTTP 503」
export class ServerMismatch extends KiokuFailure {
  probe: ServerProbe
  constructor(message: string, probe: ServerProbe) {
    super(message)
    this.probe = probe
  }
}

// 走服务端的入口先调它：代际不对、数据库连不上时抛 ServerMismatch；连不上的交给后面的请求去报
export async function assertServerSupported(
  url: string,
  locale: Locale = getLocale(),
): Promise<ServerProbe> {
  const probe = await probeServer(url, locale)
  const problem = generationProblem(probe, locale)
  if (problem) throw new ServerMismatch(problem, probe)
  if (probe.state === 'unavailable') {
    throw new ServerMismatch(unavailableText(locale, probe.database), probe)
  }
  return probe
}

// 请求失败之后再看一眼健康检查：是代际或库的问题就换成那个说法，否则用原来的失败
export async function explained(
  url: string,
  fallback: KiokuFailure,
  locale: Locale = getLocale(),
): Promise<KiokuFailure> {
  const probe = await probeServer(url, locale)
  const problem = generationProblem(probe, locale)
  if (problem) return new ServerMismatch(problem, probe)
  if (probe.state === 'unavailable') {
    return new ServerMismatch(unavailableText(locale, probe.database), probe)
  }
  return fallback
}

// 这个访问密钥对应的账号、客户端与权限范围；连不上、跳转、访问密钥无效、响应不对都以 KiokuFailure 抛出。
export async function whoami(
  { url, key }: TargetConfig,
  locale: Locale = getLocale(),
): Promise<WhoamiResponse> {
  const tr = tFor(locale)
  let res: Response
  let data: unknown
  try {
    res = await fetch(`${url}/v1/whoami`, {
      headers: { authorization: `Bearer ${key}`, ...acceptLanguageHeader(locale) },
      // 不跟着跳转走：访问密钥只发给配置的地址
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT),
    })
    data = await res.json().catch(() => null)
  } catch (err) {
    throw new KiokuFailure(fetchFailure(err, TIMEOUT, locale))
  }
  if (isRedirect(res.status)) {
    throw new KiokuFailure(redirectError(res.status, res.headers.get('location'), url, locale))
  }
  if (res.status === 401) throw new KeyRejected(locale)
  if (res.status === 503 && errorCodeOf(data) === DATABASE_UNAVAILABLE_CODE) {
    throw await explained(
      url,
      new ServerMismatch(unavailableText(locale), {
        generation: SUPPORTED_API,
        state: 'unavailable',
        version: null,
      }),
      locale,
    )
  }
  if (!res.ok) {
    throw await explained(
      url,
      new KiokuFailure(tr('common.api.httpStatus', { status: res.status })),
      locale,
    )
  }
  const record = data as Partial<WhoamiResponse> | null
  const keyInfo = record?.key
  const clientInfo = record?.client
  const realmsValid =
    keyInfo?.allowedRealms === null ||
    (Array.isArray(keyInfo?.allowedRealms) &&
      keyInfo.allowedRealms.every((item) => typeof item === 'string'))
  if (
    typeof record?.accountName !== 'string' ||
    !keyInfo ||
    typeof keyInfo !== 'object' ||
    typeof keyInfo.id !== 'string' ||
    typeof keyInfo.name !== 'string' ||
    typeof keyInfo.prefix !== 'string' ||
    typeof keyInfo.runtimeFamily !== 'string' ||
    !Array.isArray(keyInfo.envs) ||
    keyInfo.envs.some((item) => typeof item !== 'string') ||
    !realmsValid ||
    typeof keyInfo.canWrite !== 'boolean' ||
    typeof keyInfo.canResolveCredentials !== 'boolean' ||
    (keyInfo.canRevealCredentials !== undefined &&
      typeof keyInfo.canRevealCredentials !== 'boolean') ||
    typeof clientInfo?.runtimeFamily !== 'string' ||
    typeof clientInfo?.slug !== 'string' ||
    typeof clientInfo?.name !== 'string'
  ) {
    throw await explained(url, new KiokuFailure(tr('common.api.invalidResponse')), locale)
  }
  const circle = record.primaryCircle
  const validCircle =
    circle &&
    typeof circle === 'object' &&
    typeof circle.slug === 'string' &&
    typeof circle.name === 'string' &&
    circle.kind === 'personal'
      ? { slug: circle.slug, name: circle.name, kind: 'personal' as const }
      : undefined
  const focusRealms =
    Array.isArray(keyInfo.focusRealms) &&
    keyInfo.focusRealms.every((item) => typeof item === 'string')
      ? keyInfo.focusRealms
      : undefined
  const pendingDreamCount =
    typeof record.pendingDreamCount === 'number' &&
    Number.isInteger(record.pendingDreamCount) &&
    record.pendingDreamCount >= 0
      ? record.pendingDreamCount
      : undefined
  const cleanLocale = typeof record.locale === 'string' ? plain(record.locale).trim() : ''
  const responseLocale = cleanLocale || undefined
  const rawFeatures = record.features as { credentials?: unknown } | null | undefined
  const features =
    rawFeatures && typeof rawFeatures === 'object' && typeof rawFeatures.credentials === 'boolean'
      ? { credentials: rawFeatures.credentials }
      : undefined
  return {
    accountName: record.accountName,
    key: {
      id: keyInfo.id,
      name: keyInfo.name,
      prefix: keyInfo.prefix,
      runtimeFamily: keyInfo.runtimeFamily,
      envs: keyInfo.envs,
      allowedRealms: keyInfo.allowedRealms,
      ...(focusRealms !== undefined ? { focusRealms } : {}),
      canWrite: keyInfo.canWrite,
      canResolveCredentials: keyInfo.canResolveCredentials,
      canRevealCredentials: keyInfo.canResolveCredentials && keyInfo.canRevealCredentials === true,
    },
    client: {
      slug: clientInfo.slug,
      name: clientInfo.name,
      runtimeFamily: clientInfo.runtimeFamily,
    },
    ...(pendingDreamCount !== undefined ? { pendingDreamCount } : {}),
    ...(responseLocale !== undefined ? { locale: responseLocale } : {}),
    ...(features !== undefined ? { features } : {}),
    ...(validCircle ? { primaryCircle: validCircle } : {}),
  }
}
