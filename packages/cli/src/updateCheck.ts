// CLI 与插件版本远端检查：单请求拉取 npm dist-tags（同时取 latest 与 edge），带本地 TTL 缓存与离线退避

import { chmod, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { isRedirect, plain, serverUrlProblem } from './core.ts'
import { readText, safeWrite } from './files.ts'
import { cliConfigDir } from './target.ts'
import type { Env } from './types.ts'
import { parseSemver } from './version.ts'

export const DEFAULT_NPM_REGISTRY = 'https://registry.npmjs.org'
export const CLI_PACKAGE_NAME = '@kioku-memory/cli'
export const UPDATE_CACHE_FILENAME = 'update-check.json'
export const UPDATE_CACHE_TTL_MS = 12 * 60 * 60 * 1000
export const UPDATE_FAILURE_TTL_MS = 60 * 60 * 1000
export const AUTO_CHECK_TIMEOUT_MS = 4000
export const MANUAL_CHECK_TIMEOUT_MS = 8000

const TRUTHY_RE = /^(1|true|yes|on)$/i
const FALSY_RE = /^(0|false)$/i

export type UpdateCheckErrorCode =
  'timeout' | 'aborted' | 'network' | 'redirect' | 'http' | 'invalid-response' | 'invalid-registry'

const VALID_ERROR_CODES: ReadonlySet<string> = new Set<UpdateCheckErrorCode>([
  'timeout',
  'aborted',
  'network',
  'redirect',
  'http',
  'invalid-response',
  'invalid-registry',
])

export interface UpdateCheckError {
  at: string
  code: UpdateCheckErrorCode
  status?: number
  registry?: string
}

export interface UpdateCheckCache {
  schemaVersion: 1
  checkedAt: string | null
  registry: string
  latest?: string
  edge?: string
  lastError?: UpdateCheckError
}

export interface UpdateCheckResult {
  ok: boolean
  source: 'cache' | 'network' | 'stale-cache' | 'none'
  registry: string
  checkedAt: string | null
  latest: string | null
  edge: string | null
  error?: UpdateCheckError
}

export interface CheckUpdatesOptions {
  env?: Env
  force?: boolean
  timeoutMs?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
  now?: () => number
}

export type ResolvedNpmRegistry = { ok: true; url: string } | { ok: false; raw: string }

function validIsoTime(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || /[\p{Cc}\u2028\u2029]/u.test(trimmed)) return null
  const ms = Date.parse(trimmed)
  return Number.isNaN(ms) ? null : trimmed
}

function validSemver(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const parsed = parseSemver(plain(value).trim())
  return parsed ? parsed.normalized : null
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function parseErrorRecord(value: unknown): UpdateCheckError | undefined {
  if (!isPlainObject(value)) return undefined
  const at = validIsoTime(value.at)
  const code =
    typeof value.code === 'string' && VALID_ERROR_CODES.has(value.code)
      ? (value.code as UpdateCheckErrorCode)
      : null
  if (!at || !code) return undefined
  const status =
    typeof value.status === 'number' && Number.isInteger(value.status) && value.status > 0
      ? value.status
      : undefined
  const rawReg = typeof value.registry === 'string' ? value.registry.trim().replace(/\/+$/, '') : ''
  const registry = rawReg && serverUrlProblem(rawReg) === null ? rawReg : undefined
  return {
    at,
    code,
    ...(status !== undefined ? { status } : {}),
    ...(registry !== undefined ? { registry } : {}),
  }
}

// 解析 npm 镜像源：KIOKU_NPM_REGISTRY → npm_config_registry → 默认官方源；严格校验 http(s) 且不含账密/查询串
export function resolveNpmRegistry(env: Env = process.env): ResolvedNpmRegistry {
  const raw =
    (env.KIOKU_NPM_REGISTRY ?? '').trim() ||
    (env.npm_config_registry ?? '').trim() ||
    (env.NPM_CONFIG_REGISTRY ?? '').trim()
  if (!raw) return { ok: true, url: DEFAULT_NPM_REGISTRY }
  const normalized = raw.replace(/\/+$/, '')
  if (!normalized || serverUrlProblem(normalized) !== null) {
    return { ok: false, raw }
  }
  return { ok: true, url: normalized }
}

export function distTagsUrl(registry: string): string {
  return `${registry.replace(/\/+$/, '')}/-/package/${CLI_PACKAGE_NAME}/dist-tags`
}

// 禁用自动联网检查的场景：显式关闭 KIOKU_NO_UPDATE_CHECK、CI 或 Vitest 测试环境
export function shouldAutoCheckUpdates(env: Env = process.env): boolean {
  const optOut = (env.KIOKU_NO_UPDATE_CHECK ?? '').trim()
  if (optOut && TRUTHY_RE.test(optOut)) return false
  const ci = (env.CI ?? '').trim()
  if (ci && !FALSY_RE.test(ci)) return false
  const vitest = (env.VITEST ?? '').trim()
  if (vitest && !FALSY_RE.test(vitest)) return false
  return true
}

export function updateCacheFile(env: Env = process.env): string | null {
  const dir = cliConfigDir(env)
  return dir ? join(dir, UPDATE_CACHE_FILENAME) : null
}

export async function readUpdateCache(env: Env = process.env): Promise<UpdateCheckCache | null> {
  const file = updateCacheFile(env)
  if (!file) return null
  const raw = await readText(file).catch(() => null)
  if (!raw || !raw.trim()) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as unknown
  } catch {
    return null
  }
  if (!isPlainObject(parsed) || parsed.schemaVersion !== 1) return null
  if (typeof parsed.registry !== 'string') return null
  const registry = parsed.registry.trim().replace(/\/+$/, '')
  if (!registry || serverUrlProblem(registry) !== null) return null

  const checkedAt = parsed.checkedAt === null ? null : validIsoTime(parsed.checkedAt)
  if (parsed.checkedAt !== null && checkedAt === null) return null

  const latest = validSemver(parsed.latest)
  const edge = validSemver(parsed.edge)
  const lastError = parseErrorRecord(parsed.lastError)
  return {
    schemaVersion: 1,
    checkedAt,
    registry,
    ...(latest ? { latest } : {}),
    ...(edge ? { edge } : {}),
    ...(lastError ? { lastError } : {}),
  }
}

async function writeUpdateCache(cache: UpdateCheckCache, env: Env): Promise<void> {
  const dir = cliConfigDir(env)
  if (!dir) return
  const file = join(dir, UPDATE_CACHE_FILENAME)
  const existing = await readText(file).catch(() => null)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await safeWrite(file, `${JSON.stringify(cache, null, 2)}\n`, existing, { backup: false })
  await chmod(file, 0o600).catch(() => {})
}

function hasCachedVersions(cache: UpdateCheckCache | null): boolean {
  return Boolean(cache && (cache.latest || cache.edge))
}

function classifyFetchError(
  err: unknown,
  callerSignal: AbortSignal | undefined,
  timeoutSignal: AbortSignal,
): UpdateCheckErrorCode {
  if (callerSignal?.aborted) return 'aborted'
  if (timeoutSignal.aborted) return 'timeout'
  const name = err && typeof err === 'object' ? (err as { name?: unknown }).name : undefined
  if (name === 'TimeoutError') return 'timeout'
  if (name === 'AbortError') return callerSignal?.aborted ? 'aborted' : 'timeout'
  return 'network'
}

export async function checkUpdates({
  env = process.env,
  force = false,
  timeoutMs = force ? MANUAL_CHECK_TIMEOUT_MS : AUTO_CHECK_TIMEOUT_MS,
  signal,
  fetchImpl = fetch,
  now = () => Date.now(),
}: CheckUpdatesOptions = {}): Promise<UpdateCheckResult> {
  const nowMs = now()
  const nowIso = new Date(nowMs).toISOString()
  const existing = await readUpdateCache(env)

  const resolved = resolveNpmRegistry(env)
  if (!resolved.ok) {
    const error: UpdateCheckError = { at: nowIso, code: 'invalid-registry' }
    return {
      ok: false,
      source: hasCachedVersions(existing) ? 'stale-cache' : 'none',
      registry: existing?.registry ?? '',
      checkedAt: existing?.checkedAt ?? null,
      latest: existing?.latest ?? null,
      edge: existing?.edge ?? null,
      error,
    }
  }

  const registry = resolved.url
  const sameRegistry = existing?.registry === registry

  if (!force && existing) {
    if (sameRegistry && existing.checkedAt) {
      const age = nowMs - Date.parse(existing.checkedAt)
      if (age >= 0 && age < UPDATE_CACHE_TTL_MS) {
        return {
          ok: true,
          source: 'cache',
          registry,
          checkedAt: existing.checkedAt,
          latest: existing.latest ?? null,
          edge: existing.edge ?? null,
        }
      }
    }
    const lastErrorRegistry = existing.lastError?.registry ?? existing.registry
    if (existing.lastError && lastErrorRegistry === registry) {
      const errAge = nowMs - Date.parse(existing.lastError.at)
      if (errAge >= 0 && errAge < UPDATE_FAILURE_TTL_MS) {
        const useCached = sameRegistry && hasCachedVersions(existing)
        return {
          ok: false,
          source: useCached ? 'stale-cache' : 'none',
          registry,
          checkedAt: sameRegistry ? existing.checkedAt : null,
          latest: sameRegistry ? (existing.latest ?? null) : null,
          edge: sameRegistry ? (existing.edge ?? null) : null,
          error: existing.lastError,
        }
      }
    }
  }

  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal

  const persistFailure = async (error: UpdateCheckError): Promise<UpdateCheckResult> => {
    const taggedError: UpdateCheckError =
      existing && !sameRegistry && hasCachedVersions(existing) ? { ...error, registry } : error
    if (error.code !== 'aborted') {
      // 失败绝不抹掉缓存里已有的 latest / edge；切换新源失败时在 lastError.registry 记录退避归属
      if (existing && (sameRegistry || hasCachedVersions(existing))) {
        await writeUpdateCache({ ...existing, lastError: taggedError }, env).catch(() => {})
      } else {
        await writeUpdateCache(
          { schemaVersion: 1, checkedAt: null, registry, lastError: error },
          env,
        ).catch(() => {})
      }
    }
    const useCached = sameRegistry && hasCachedVersions(existing)
    return {
      ok: false,
      source: useCached ? 'stale-cache' : 'none',
      registry,
      checkedAt: sameRegistry ? (existing?.checkedAt ?? null) : null,
      latest: sameRegistry ? (existing?.latest ?? null) : null,
      edge: sameRegistry ? (existing?.edge ?? null) : null,
      error: taggedError,
    }
  }

  let res: Response
  let data: unknown
  try {
    // 绝不携带 Authorization 请求头，且不自动跟随跨站跳转
    res = await fetchImpl(distTagsUrl(registry), {
      method: 'GET',
      headers: { accept: 'application/json' },
      redirect: 'manual',
      signal: combinedSignal,
    })
    if (isRedirect(res.status)) {
      return await persistFailure({ at: nowIso, code: 'redirect', status: res.status })
    }
    if (!res.ok) {
      return await persistFailure({ at: nowIso, code: 'http', status: res.status })
    }
    data = await res.json()
  } catch (err) {
    if (err instanceof SyntaxError) {
      return await persistFailure({ at: nowIso, code: 'invalid-response' })
    }
    const code = classifyFetchError(err, signal, timeoutSignal)
    return await persistFailure({ at: nowIso, code })
  }

  if (!isPlainObject(data)) {
    return await persistFailure({ at: nowIso, code: 'invalid-response' })
  }
  const latest = validSemver(data.latest)
  const edge = validSemver(data.edge)
  if (!latest && !edge) {
    return await persistFailure({ at: nowIso, code: 'invalid-response' })
  }

  const next: UpdateCheckCache = {
    schemaVersion: 1,
    checkedAt: nowIso,
    registry,
    ...(latest ? { latest } : {}),
    ...(edge ? { edge } : {}),
  }
  await writeUpdateCache(next, env).catch(() => {})
  return {
    ok: true,
    source: 'network',
    registry,
    checkedAt: nowIso,
    latest,
    edge,
  }
}
