// ZCode 这个平台的 kioku setup 与 kioku doctor。
// 插件通过 ZCode 插件市场安装并自带 stdio MCP 桥接与生命周期钩子，地址与访问密钥统一读本机配置文件
// （~/.config/kioku/zcode.json），不把访问密钥写进插件清单或命令行参数。

import { existsSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { plain, profileDir, profileFile, readProfile, removeProfile, writeProfile } from './core.ts'
import { userHomeOf } from './detection.ts'
import { hasInlineSecret, type JsonSettings, readSettings, safeWrite, serialize } from './files.ts'
import { resolveCliLocale, tFor } from './i18n/index.ts'
import { clearDefaultPlatformIf } from './identity.ts'
import { clearPlatformSetupState } from './setupState.ts'
import { resolveTarget } from './target.ts'
import type { Env, InspectCallbacks, PlatformStatus, SetupIo, SetupOptions } from './types.ts'

export function zcodeHome(env: Env): string {
  if (env.ZCODE_HOME) return env.ZCODE_HOME
  if (env.ZCODE_DATA_BASE_DIR) return env.ZCODE_DATA_BASE_DIR
  return join(userHomeOf(env), '.zcode')
}

export function zcodeConfigFile(env: Env): string {
  return join(zcodeHome(env), 'cli', 'config.json')
}

export function zcodeDesktopConfigFile(env: Env): string {
  return join(zcodeHome(env), 'v2', 'config.json') // lint-comments: allow
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

export function bundledZcodeDir(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const packaged = resolve(here, '..', 'assets', 'plugins', 'zcode')
  if (existsSync(packaged)) return packaged
  return resolve(here, '..', '..', '..', 'plugins', 'zcode')
}

function enabledMapsOf(settings: JsonSettings | undefined): Record<string, unknown>[] {
  const maps: Record<string, unknown>[] = []
  const nested = (settings?.plugins as { enabledPlugins?: unknown } | undefined)?.enabledPlugins
  if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
    maps.push(nested as Record<string, unknown>)
  }
  const top = settings?.enabledPlugins
  if (top && typeof top === 'object' && !Array.isArray(top)) {
    maps.push(top as Record<string, unknown>)
  }
  return maps
}

function hasEnabledInstalledEntry(installed: JsonSettings | undefined): boolean {
  if (!installed || typeof installed !== 'object') return false
  const container =
    installed.plugins && typeof installed.plugins === 'object' && !Array.isArray(installed.plugins)
      ? (installed.plugins as Record<string, unknown>)
      : installed
  return Object.entries(container).some(([id, value]) => {
    if (!id.toLowerCase().startsWith('kioku@')) return false
    const items = Array.isArray(value) ? value : [value]
    return items.some((item) => {
      if (!item || typeof item !== 'object') return true
      return (item as { enabled?: unknown }).enabled !== false
    })
  })
}

export async function zcodePluginActive(env: Env): Promise<boolean> {
  const cfgFiles = [zcodeConfigFile(env), zcodeDesktopConfigFile(env)]
  const allMaps: Record<string, unknown>[] = []
  for (const cfgFile of cfgFiles) {
    const { settings } = await readSettings(cfgFile).catch(() => ({
      settings: undefined,
    }))
    allMaps.push(...enabledMapsOf(settings))
  }
  if (allMaps.length) {
    const entries = allMaps.flatMap((map) =>
      Object.entries(map).filter(([id]) => id.toLowerCase().startsWith('kioku@')),
    )
    if (entries.length) return entries.some(([, on]) => on === true)
    // config.json 已显式维护 enabledPlugins 映射但未包含 kioku@* 时，不能仅凭安装记录判定已启用
    return false
  }
  const installedFile = join(zcodeHome(env), 'cli', 'plugins', 'installed_plugins.json')
  const { settings: installed } = await readSettings(installedFile).catch(() => ({
    settings: undefined,
  }))
  return hasEnabledInstalledEntry(installed)
}

export async function listZcodeKiokuPluginIds(env: Env): Promise<string[]> {
  const ids = new Map<string, string>()
  for (const cfgFile of [zcodeConfigFile(env), zcodeDesktopConfigFile(env)]) {
    const { settings } = await readSettings(cfgFile).catch(() => ({ settings: undefined }))
    for (const map of enabledMapsOf(settings)) {
      for (const id of Object.keys(map)) {
        const lower = id.toLowerCase()
        if (lower.startsWith('kioku@') && !ids.has(lower)) ids.set(lower, id)
      }
    }
  }
  const installedFile = join(zcodeHome(env), 'cli', 'plugins', 'installed_plugins.json')
  const { settings: installed } = await readSettings(installedFile).catch(() => ({
    settings: undefined,
  }))
  if (installed && typeof installed === 'object') {
    const container = isPlainObject(installed.plugins) ? installed.plugins : installed
    for (const id of Object.keys(container)) {
      const lower = id.toLowerCase()
      if (lower.startsWith('kioku@') && !ids.has(lower)) ids.set(lower, id)
    }
  }
  return [...ids.values()]
}

export async function removeZcodePluginFromConfigs(env: Env): Promise<boolean> {
  let anyChanged = false
  const stripKioku = (
    obj: Record<string, unknown>,
  ): { next: Record<string, unknown>; changed: boolean } => {
    const copy = { ...obj }
    let changed = false
    for (const key of Object.keys(copy)) {
      if (key.toLowerCase().startsWith('kioku@')) {
        delete copy[key]
        changed = true
      }
    }
    return { next: copy, changed }
  }
  for (const cfgFile of [zcodeConfigFile(env), zcodeDesktopConfigFile(env)]) {
    const loaded = await readSettings(cfgFile).catch(() => null)
    if (!loaded || loaded.text === null) continue
    const next = { ...loaded.settings }
    let changed = false
    if (isPlainObject(next.plugins) && isPlainObject(next.plugins.enabledPlugins)) {
      const stripped = stripKioku(next.plugins.enabledPlugins)
      if (stripped.changed) {
        const nextPlugins = { ...next.plugins }
        if (Object.keys(stripped.next).length) nextPlugins.enabledPlugins = stripped.next
        else delete nextPlugins.enabledPlugins
        if (Object.keys(nextPlugins).length) next.plugins = nextPlugins
        else delete next.plugins
        changed = true
      }
    }
    if (isPlainObject(next.enabledPlugins)) {
      const stripped = stripKioku(next.enabledPlugins)
      if (stripped.changed) {
        if (Object.keys(stripped.next).length) next.enabledPlugins = stripped.next
        else delete next.enabledPlugins
        changed = true
      }
    }
    if (changed) {
      await safeWrite(cfgFile, serialize(next, loaded.text), loaded.text, {
        backup: !hasInlineSecret(loaded.text),
      })
      anyChanged = true
    }
  }
  const installedFile = join(zcodeHome(env), 'cli', 'plugins', 'installed_plugins.json')
  const installed = await readSettings(installedFile).catch(() => null)
  if (installed && installed.text !== null) {
    const nested = isPlainObject(installed.settings.plugins)
    const container = nested
      ? (installed.settings.plugins as Record<string, unknown>)
      : installed.settings
    const stripped = stripKioku(container)
    if (stripped.changed) {
      const next = nested ? { ...installed.settings, plugins: stripped.next } : stripped.next
      await safeWrite(installedFile, serialize(next, installed.text), installed.text, {
        backup: !hasInlineSecret(installed.text),
      })
      anyChanged = true
    }
  }
  return anyChanged
}

export async function removeManagedZcodeBundleIfUnused(env: Env): Promise<boolean> {
  if (await zcodePluginActive(env)) return false
  const targetDir = join(profileDir(env), 'plugins', 'zcode')
  try {
    const raw = await readFile(join(targetDir, '.kioku-managed.json'), 'utf8')
    const parsed = JSON.parse(raw) as { managedBy?: unknown } | null
    if (parsed?.managedBy !== '@kioku-memory/cli') return false
  } catch {
    return false
  }
  await rm(targetDir, { recursive: true, force: true })
  return true
}

function zcodeInstallHint(env: Env, t: ReturnType<typeof tFor>): string {
  const persistent = join(profileDir(env), 'plugins', 'zcode')
  if (existsSync(join(persistent, 'marketplace.json'))) {
    const quoted = /\s/.test(persistent) ? `"${persistent}"` : persistent
    return t('adapters.zcode.installHintLocal', {
      path: plain(persistent),
      quotedPath: plain(quoted),
    })
  }
  return t('adapters.zcode.installHintGeneric')
}

export async function setupZcode(options: SetupOptions, io: SetupIo): Promise<number> {
  const { env, out } = io
  const t = tFor(resolveCliLocale(env))
  const profile = profileFile('zcode', env)

  if (options.undo) {
    if (options.dryRun) {
      out.write(
        `${t('adapters.common.profileDelete', { profile })}\n${t('adapters.common.dryRunNoWrite')}\n`,
      )
      return 0
    }
    if (await removeProfile('zcode', env)) {
      out.write(`${t('adapters.common.profileDeleted', { profile })}\n`)
    } else out.write(`${t('adapters.common.profileAlreadyAbsent', { profile })}\n`)
    await rm(join(profileDir(env), 'zcode-state'), { recursive: true, force: true }).catch(() => {})
    await clearPlatformSetupState('zcode', env).catch(() => {})
    await clearDefaultPlatformIf('zcode', env).catch(() => {})
    if (await zcodePluginActive(env)) {
      out.write(`${t('adapters.zcode.undoUninstallHint')}\n`)
    } else if (await removeManagedZcodeBundleIfUnused(env)) {
      out.write(
        `${t('adapters.zcode.undoCleanedCache', { dir: join(profileDir(env), 'plugins', 'zcode') })}\n`,
      )
    }
    return 0
  }

  const { url, key, saved } = await resolveTarget({ id: 'zcode', name: 'ZCode' }, options, io)
  const same = Boolean(saved && saved.url === url && saved.key === key)
  if (same) out.write(`${t('adapters.common.fileNoChange', { file: profile })}\n`)
  else out.write(`${t('adapters.common.profileWrite', { profile })}\n`)
  if (options.dryRun) {
    out.write(`${t('adapters.common.dryRunNoWrite')}\n`)
    return 0
  }
  if (!same) await writeProfile('zcode', { url, key }, env)
  out.write(`${t('adapters.zcode.setupDone')}\n`)
  if (!(await zcodePluginActive(env)) && io.hints !== false) {
    out.write(`${t('adapters.zcode.installPluginHint', { hint: zcodeInstallHint(env, t) })}\n`)
  }
  return 0
}

export async function inspectZcode(
  { env }: { env: Env },
  { ok, warn, note }: InspectCallbacks,
): Promise<void> {
  const t = tFor(resolveCliLocale(env))
  const profile = await readProfile('zcode', env).catch(() => null)
  if (!profile) {
    warn(t('adapters.zcode.inspect.missingProfile'))
  }
  if (await zcodePluginActive(env)) {
    ok(t('adapters.zcode.inspect.pluginOk'))
  } else {
    warn(t('adapters.zcode.inspect.pluginMissing', { hint: zcodeInstallHint(env, t) }))
  }
  note(t('adapters.zcode.inspect.workspaceMemoryNote'))
}

export async function statusZcode({ env }: { env: Env }): Promise<PlatformStatus> {
  return { plugin: await zcodePluginActive(env), memory: 'none' }
}
