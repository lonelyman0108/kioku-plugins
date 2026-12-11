// 零配置命令身份解析（kioku search / get / ls / add 等日常命令共用）：
// --platform 指定客户端 → 环境变量 KIOKU_SERVER_URL/KIOKU_API_KEY → ~/.config/kioku/cli.json 默认身份
// → 本机仅有一个已配置客户端时自动选用 → 多个客户端时在终端交互选择（非终端提示用 --platform）。

import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { KiokuFailure, UsageError, loadConfig, serverUrlProblem, shownUrl } from './core.ts'
import { readText, safeWrite } from './files.ts'
import { resolveCliLocale, tFor, type Locale } from './i18n/index.ts'
import { detectPlatform, PLATFORMS } from './platforms.ts'
import { isCancel, loadPrompts } from './prompts.ts'
import { cliConfigDir } from './target.ts'
import type { Env, Reader, SavedProfile, TargetConfig, Writer } from './types.ts'

export { cliConfigDir }

export interface CliPreferences {
  defaultPlatform?: string
  serverUrl?: string
}

export interface ResolvedIdentity {
  config: TargetConfig
  source: string
  platform?: string
}

export function isInteractiveTty(stdin?: Reader, out?: Writer & { isTTY?: boolean }): boolean {
  return Boolean(stdin?.isTTY && out?.isTTY && typeof stdin?.setRawMode === 'function')
}

export function cliPreferencesFile(env: Env = process.env): string | null {
  const dir = cliConfigDir(env)
  return dir ? join(dir, 'cli.json') : null
}

export async function readCliPreferences(env: Env = process.env): Promise<CliPreferences> {
  const file = cliPreferencesFile(env)
  if (!file) return {}
  const raw = await readText(file).catch(() => null)
  if (!raw || !raw.trim()) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const obj = parsed as Record<string, unknown>
    const prefs: CliPreferences = {}
    if (typeof obj.defaultPlatform === 'string' && obj.defaultPlatform) {
      prefs.defaultPlatform = obj.defaultPlatform
    }
    if (typeof obj.serverUrl === 'string') {
      const clean = obj.serverUrl.trim().replace(/\/+$/, '')
      if (clean && !serverUrlProblem(clean)) prefs.serverUrl = clean
    }
    return prefs
  } catch {
    return {}
  }
}

export async function writeCliPreferences(
  prefs: CliPreferences,
  env: Env = process.env,
): Promise<void> {
  const dir = cliConfigDir(env)
  if (!dir) return
  const file = join(dir, 'cli.json')
  const existing = await readText(file).catch(() => null)
  const body = `${JSON.stringify(prefs, null, 2)}\n`
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await safeWrite(file, body, existing, { backup: false })
}

export async function rememberServerUrl(url: string, env: Env = process.env): Promise<void> {
  if (!cliConfigDir(env)) return
  const clean = url.trim().replace(/\/+$/, '')
  if (!clean || serverUrlProblem(clean)) return
  const current = await readCliPreferences(env)
  if (current.serverUrl === clean) return
  await writeCliPreferences({ ...current, serverUrl: clean }, env)
}

export async function clearDefaultPlatformIf(
  platformId: string,
  env: Env = process.env,
): Promise<boolean> {
  const file = cliPreferencesFile(env)
  if (!file) return false
  const current = await readCliPreferences(env)
  if (current.defaultPlatform !== platformId) return false
  const next: CliPreferences = { ...current }
  delete next.defaultPlatform
  if (!Object.keys(next).length) {
    await rm(file, { force: true }).catch(() => {})
    return true
  }
  await writeCliPreferences(next, env)
  return true
}

function supportedPlatformList(locale: Locale): string {
  return Object.entries(PLATFORMS)
    .filter(([, p]) => Boolean(p.readConfig))
    .map(([id]) => id)
    .join(tFor(locale)('common.listSeparator'))
}

async function listConfiguredPlatformIds(env: Env): Promise<string[]> {
  const ids: string[] = []
  for (const [id, desc] of Object.entries(PLATFORMS)) {
    if (!desc.readConfig) continue
    const cfg = await desc.readConfig(env).catch(() => null)
    if (cfg) ids.push(id)
  }
  return ids
}

export async function resolveIdentity({
  platform,
  env = process.env,
  stdin = process.stdin,
  out = process.stdout,
}: {
  platform?: string
  env?: Env
  stdin?: Reader
  out?: Writer & { isTTY?: boolean; columns?: number }
} = {}): Promise<ResolvedIdentity> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')

  if (platform !== undefined) {
    if (!Object.hasOwn(PLATFORMS, platform) || !PLATFORMS[platform].readConfig) {
      const configuredIds = await listConfiguredPlatformIds(env)
      throw new UsageError(
        configuredIds.length
          ? tr('common.identity.platformOptionInvalidWithConfigured', {
              configured: configuredIds.join(sep),
              supported: supportedPlatformList(locale),
            })
          : tr('common.identity.platformOptionInvalid', {
              supported: supportedPlatformList(locale),
            }),
      )
    }
    const cfg = await PLATFORMS[platform].readConfig(env)
    if (!cfg) {
      throw new KiokuFailure(tr('common.identity.platformNotConfigured', { platform }))
    }
    return {
      config: { url: cfg.url, key: cfg.key },
      source: `platform:${platform}`,
      platform,
    }
  }

  if (
    (env.KIOKU_SERVER_URL ?? '').trim() &&
    ((env.KIOKU_API_KEY ?? '').trim() || (env.KIOKU_API_KEY_FILE ?? '').trim())
  ) {
    const cfg = await loadConfig(env)
    return { config: cfg, source: 'env' }
  }

  const envPlatform = (env.KIOKU_PLATFORM ?? '').trim()
  if (envPlatform) {
    if (!Object.hasOwn(PLATFORMS, envPlatform) || !PLATFORMS[envPlatform]?.readConfig) {
      const configuredIds = await listConfiguredPlatformIds(env)
      throw new KiokuFailure(
        configuredIds.length
          ? tr('common.identity.envPlatformInvalidWithConfigured', {
              platform: envPlatform,
              configured: configuredIds.join(sep),
              supported: supportedPlatformList(locale),
            })
          : tr('common.identity.envPlatformInvalid', {
              platform: envPlatform,
              supported: supportedPlatformList(locale),
            }),
      )
    }
    const cfg = await PLATFORMS[envPlatform].readConfig!(env)
    if (!cfg) {
      throw new KiokuFailure(tr('common.identity.platformNotConfigured', { platform: envPlatform }))
    }
    return {
      config: { url: cfg.url, key: cfg.key },
      source: `env-platform:${envPlatform}`,
      platform: envPlatform,
    }
  }

  const prefs = await readCliPreferences(env)
  if (prefs.defaultPlatform && PLATFORMS[prefs.defaultPlatform]?.readConfig) {
    const cfg = await PLATFORMS[prefs.defaultPlatform].readConfig!(env)
    if (cfg) {
      return {
        config: { url: cfg.url, key: cfg.key },
        source: `default:${prefs.defaultPlatform}`,
        platform: prefs.defaultPlatform,
      }
    }
  }

  const detected = detectPlatform(env)
  if (detected && PLATFORMS[detected]?.readConfig) {
    const cfg = await PLATFORMS[detected].readConfig!(env).catch(() => null)
    if (cfg) {
      return {
        config: { url: cfg.url, key: cfg.key },
        source: `detected:${detected}`,
        platform: detected,
      }
    }
  }

  const configured: Array<{ id: string; name: string; config: SavedProfile }> = []
  for (const [id, desc] of Object.entries(PLATFORMS)) {
    if (!desc.readConfig) continue
    const cfg = await desc.readConfig(env).catch(() => null)
    if (cfg) configured.push({ id, name: desc.name, config: cfg })
  }

  if (!configured.length) {
    const rawEnvUrl = (env.KIOKU_SERVER_URL ?? '').trim().replace(/\/+$/, '')
    const validEnvUrl = rawEnvUrl && !serverUrlProblem(rawEnvUrl, locale) ? rawEnvUrl : undefined
    const knownUrl = prefs.serverUrl ?? validEnvUrl
    if (knownUrl) {
      throw new KiokuFailure(tr('common.identity.serverSetNoClient', { url: shownUrl(knownUrl) }))
    }
    throw new KiokuFailure(tr('common.identity.notConfigured'))
  }

  if (configured.length === 1) {
    const only = configured[0]
    return {
      config: { url: only.config.url, key: only.config.key },
      source: `auto:${only.id}`,
      platform: only.id,
    }
  }

  const clientsList = configured.map((c) => c.id).join(sep)
  if (!isInteractiveTty(stdin, out)) {
    throw new KiokuFailure(tr('common.identity.multipleClients', { clients: clientsList }))
  }

  const ui = await loadPrompts({ input: stdin, output: out, env })
  if (!ui) {
    throw new KiokuFailure(tr('common.identity.multipleClients', { clients: clientsList }))
  }

  const chosen = await ui.select({
    message: tr('common.identity.selectPrompt'),
    options: configured.map((item) => ({
      value: item.id,
      label: item.name,
      hint: item.id,
    })),
  })
  if (isCancel(chosen) || typeof chosen !== 'string') {
    throw new KiokuFailure(tr('common.cancelled'))
  }

  const matched = configured.find((c) => c.id === chosen)
  if (!matched) {
    throw new KiokuFailure(tr('common.identity.platformConfigMissing', { platform: chosen }))
  }

  // 记住本次选定的默认身份，后续无需重复选择
  await writeCliPreferences({ ...prefs, defaultPlatform: chosen }, env).catch(() => {})
  return {
    config: { url: matched.config.url, key: matched.config.key },
    source: `selected:${chosen}`,
    platform: chosen,
  }
}
