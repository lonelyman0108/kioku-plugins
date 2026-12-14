// 插件自动安装、版本升级、安全卸载与连通性握手（whoami + MCP tools/list）

import { cp, lstat, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import {
  agyHome,
  bundledAgyDir,
  clearAgyPluginConfig,
  ensureAgyPluginEnabled,
  pruneT3AgyPluginLinks,
  syncT3AgyPluginLinks,
} from './agy.ts'
import { fetchMcpTools, whoami } from './api.ts'
import { claudeHome } from './claudeCode.ts'
import { bracketDelta, codexHome, headerOf } from './codex.ts'
import {
  removeOpenclawPluginFromJson,
  uninstallClaudePluginCli,
  uninstallCodexPluginCli,
  uninstallDshPluginCli,
  uninstallGeminiExtensionCli,
  uninstallHermesPluginCli,
  uninstallOpenclawPluginCli,
  uninstallPiPackageCli,
  uninstallZcodePluginCli,
} from './conflicts.ts'
import { capture, failureText, hasCommand, plain, profileDir, writeToolCache } from './core.ts'
import {
  detectPlatformPresence,
  formatPlatformCmd,
  hasExplicitOrHostHome,
  resolvePlatformCommand,
  resolvePlatformCommandDetailed,
  userHomeOf,
} from './detection.ts'
import { existingDshProfiles, installedProfiles } from './dsh.ts'
import { hasInlineSecret, readSettings, safeWrite, serialize } from './files.ts'
import { bundledGeminiDir, geminiHome, removeManagedGeminiBundleIfUnused } from './gemini.ts'
import { hermesHome } from './hermes.ts'
import { getLocale, resolveCliLocale, tFor, type Locale } from './i18n/index.ts'
import { bundledOmpDir, resolveOmpHome } from './omp.ts'
import { openclawHome, readOpenclawRestoreSlot } from './openclaw.ts'
import {
  OPENCODE_PLUGIN,
  opencodeCachePkgDir,
  opencodeHome,
  removeOpenCodePluginFromConfigs,
} from './opencode.ts'
import { piHome } from './pi.ts'
import { getPlatformInstallGuide, PLATFORMS } from './platforms.ts'
import { readPlatformSetupState } from './setupState.ts'
import type { Env, TargetConfig, WhoamiResponse } from './types.ts'
import { stripAnsi } from './ui/width.ts'
import { CLI_VERSION } from './version.ts'
import {
  bundledZcodeDir,
  listZcodeKiokuPluginIds,
  removeManagedZcodeBundleIfUnused,
  removeZcodePluginFromConfigs,
  zcodePluginActive,
} from './zcode.ts'

export { CLI_VERSION }
const MANAGED_MARKER = '.kioku-managed.json'
const EXCLUDE_ASSETS = new Set(['node_modules', '__tests__', '.vitest', '.DS_Store', 'coverage'])

export interface PluginInstallResult {
  id: string
  status: 'installed' | 'upgraded' | 'already' | 'manual' | 'failed'
  message: string
  commands?: string[]
  after?: string
}

export interface PluginUninstallResult {
  id: string
  status: 'uninstalled' | 'absent' | 'manual' | 'failed'
  message: string
  commands?: string[]
  after?: string
  notes?: string[]
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function sameResolvedPath(a: string, b: string): boolean {
  const ra = resolve(a)
  const rb = resolve(b)
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb
}

async function readJsonObject(file: string): Promise<Record<string, unknown> | null> {
  try {
    const raw = await readFile(file, 'utf8')
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as unknown
    return isPlainObject(parsed) ? parsed : null
  } catch {
    return null
  }
}

function addKiokuMapIds(target: Map<string, string>, obj: unknown): void {
  if (!isPlainObject(obj)) return
  for (const key of Object.keys(obj)) {
    const lower = key.toLowerCase()
    if (lower.startsWith('kioku@') && !target.has(lower)) target.set(lower, key)
  }
}

function marketplaceValueTargetsKioku(value: unknown): boolean {
  if (!value) return false
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  return text.toLowerCase().includes('lonelyman0108/kioku')
}

function collectMarketplacesFromJson(
  data: Record<string, unknown> | null,
  pluginIds: string[],
): string[] {
  const out = new Set<string>()
  for (const id of pluginIds) {
    const at = id.indexOf('@')
    if (at > 0 && at < id.length - 1) {
      const mp = id.slice(at + 1)
      if (
        mp.toLowerCase() === 'kioku' ||
        (data && Object.hasOwn(data, mp) && marketplaceValueTargetsKioku(data[mp]))
      ) {
        out.add(mp)
      }
    }
  }
  if (data) {
    for (const [name, value] of Object.entries(data)) {
      if (name.toLowerCase() === 'kioku' || marketplaceValueTargetsKioku(value)) {
        out.add(name)
      }
    }
  }
  return [...out]
}

async function collectClaudePluginState(
  env: Env,
): Promise<{ pluginIds: string[]; marketplaces: string[] }> {
  const home = claudeHome(env)
  const [settings, installed, markets] = await Promise.all([
    readJsonObject(join(home, 'settings.json')),
    readJsonObject(join(home, 'plugins', 'installed_plugins.json')),
    readJsonObject(join(home, 'plugins', 'known_marketplaces.json')),
  ])
  const ids = new Map<string, string>()
  addKiokuMapIds(ids, settings?.enabledPlugins)
  const container = isPlainObject(installed?.plugins) ? installed.plugins : installed
  addKiokuMapIds(ids, container)
  const pluginIds = [...ids.values()]
  return { pluginIds, marketplaces: collectMarketplacesFromJson(markets, pluginIds) }
}

async function collectCodexPluginState(
  env: Env,
): Promise<{ pluginIds: string[]; marketplaces: string[] }> {
  const home = codexHome(env)
  const [tomlText, installed, markets] = await Promise.all([
    readFile(join(home, 'config.toml'), 'utf8').catch(() => null),
    readJsonObject(join(home, 'plugins', 'installed_plugins.json')),
    readJsonObject(join(home, 'plugins', 'known_marketplaces.json')),
  ])
  const ids = new Map<string, string>()
  const mpSet = new Set<string>()
  if (tomlText) {
    let depth = 0
    for (const line of tomlText.split(/\r?\n/)) {
      const header = depth === 0 ? headerOf(line) : null
      if (header !== null) {
        if (header.startsWith('plugins.')) {
          const name = header.slice('plugins.'.length).replace(/^["']|["']$/g, '')
          const lower = name.toLowerCase()
          if (lower.startsWith('kioku@') && !ids.has(lower)) ids.set(lower, name)
        } else if (header.startsWith('marketplaces.')) {
          const name = header.slice('marketplaces.'.length).replace(/^["']|["']$/g, '')
          if (name.toLowerCase() === 'kioku') mpSet.add(name)
        }
        continue
      }
      depth = Math.max(0, depth + bracketDelta(line))
    }
  }
  const container = isPlainObject(installed?.plugins) ? installed.plugins : installed
  addKiokuMapIds(ids, container)
  const pluginIds = [...ids.values()]
  for (const mp of collectMarketplacesFromJson(markets, pluginIds)) mpSet.add(mp)
  return { pluginIds, marketplaces: [...mpSet] }
}

async function collectPiKiokuSources(file: string): Promise<string[]> {
  const settings = await readJsonObject(file)
  const list = Array.isArray(settings?.packages) ? settings.packages : []
  const sources: string[] = []
  for (const entry of list) {
    const src =
      typeof entry === 'string'
        ? entry
        : isPlainObject(entry) && typeof entry.source === 'string'
          ? entry.source
          : null
    if (src && src.includes('kioku-plugins') && !sources.includes(src)) sources.push(src)
  }
  return sources
}

async function readManagedMarker(
  dir: string,
): Promise<{ version?: string; managedBy?: string } | null> {
  try {
    const raw = await readFile(join(dir, MANAGED_MARKER), 'utf8')
    const parsed = JSON.parse(raw) as { version?: string; managedBy?: string } | null
    if (parsed && parsed.managedBy === '@kioku-memory/cli') return parsed
    return null
  } catch {
    return null
  }
}

async function copyManagedBundle({
  srcDir,
  targetDir,
  label,
  id,
  upgrade = false,
  keepManual = false,
  locale,
}: {
  srcDir: string
  targetDir: string
  label: string
  id: string
  upgrade?: boolean
  keepManual?: boolean
  locale: Locale
}): Promise<PluginInstallResult> {
  const tr = tFor(locale)
  const st = await lstat(targetDir).catch(() => null)
  const marker = st?.isDirectory() ? await readManagedMarker(targetDir) : null

  if (st && !marker && keepManual) {
    return {
      id,
      status: 'already',
      message: tr('common.installer.manualDirExists', { label, dir: plain(targetDir) }),
    }
  }
  if (marker && !upgrade) {
    return {
      id,
      status: 'already',
      message: tr('common.installer.alreadyInstalledVersion', {
        label,
        version: plain(marker.version ?? CLI_VERSION),
      }),
    }
  }

  await rm(targetDir, { recursive: true, force: true })
  await mkdir(targetDir, { recursive: true })
  await cp(srcDir, targetDir, {
    recursive: true,
    filter: (src) => !EXCLUDE_ASSETS.has(src.split(/[/\\]/).pop() ?? ''),
  })
  await writeFile(
    join(targetDir, MANAGED_MARKER),
    `${JSON.stringify({ name: 'kioku', managedBy: '@kioku-memory/cli', version: CLI_VERSION, updatedAt: new Date().toISOString() }, null, 2)}\n`,
  )
  return {
    id,
    status: marker ? 'upgraded' : 'installed',
    message: marker
      ? tr('common.installer.bundleUpgraded', { label, dir: plain(targetDir) })
      : tr('common.installer.bundleInstalled', { label, dir: plain(targetDir) }),
  }
}

async function copyBundledAgy({
  env,
  upgrade = false,
}: {
  env: Env
  upgrade?: boolean
}): Promise<PluginInstallResult> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const res = await copyManagedBundle({
    srcDir: bundledAgyDir(),
    targetDir: join(agyHome(env), 'plugins', 'kioku'),
    label: tr('common.installer.labelAgy'),
    id: 'agy',
    upgrade,
    keepManual: true,
    locale,
  })
  const reenabled = await ensureAgyPluginEnabled(env).catch(() => false)
  const t3Sync = await syncT3AgyPluginLinks({ env }).catch(() => null)
  const t3Linked = t3Sync?.linked ?? 0
  let result = res
  if (reenabled) {
    result =
      result.status === 'already'
        ? {
            id: 'agy',
            status: upgrade ? 'upgraded' : 'installed',
            message: tr('common.installer.agyReenabled'),
          }
        : {
            ...result,
            message: tr('common.installer.agyEnabledSuffix', { message: result.message }),
          }
  }
  if (t3Linked > 0) {
    result =
      result.status === 'already'
        ? {
            id: 'agy',
            status: upgrade ? 'upgraded' : 'installed',
            message: tr('common.installer.agyT3Synced', { count: t3Linked }),
          }
        : {
            ...result,
            message: tr('common.installer.agyT3SyncedSuffix', {
              message: result.message,
              count: t3Linked,
            }),
          }
  }
  return result
}

async function copyBundledOmp({
  env,
  cwd,
  upgrade = false,
}: {
  env: Env
  cwd?: string
  upgrade?: boolean
}): Promise<PluginInstallResult> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const home = await resolveOmpHome(env, cwd)
  return copyManagedBundle({
    srcDir: bundledOmpDir(),
    targetDir: join(home, 'extensions', 'kioku'),
    label: tr('common.installer.labelOmp'),
    id: 'omp',
    upgrade,
    keepManual: true,
    locale,
  })
}

export async function removeManagedOmpPlugin({
  env,
  cwd,
}: {
  env: Env
  cwd?: string
}): Promise<boolean> {
  const home = await resolveOmpHome(env, cwd)
  const targetDir = join(home, 'extensions', 'kioku')
  const marker = await readManagedMarker(targetDir)
  if (!marker) return false
  await rm(targetDir, { recursive: true, force: true })
  return true
}

export async function persistentGeminiDir(env: Env): Promise<string> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const targetDir = join(profileDir(env), 'plugins', 'gemini')
  await copyManagedBundle({
    srcDir: bundledGeminiDir(),
    targetDir,
    label: tr('common.installer.labelGemini'),
    id: 'gemini',
    upgrade: true,
    locale,
  })
  return targetDir
}

export async function persistentZcodeDir(env: Env): Promise<string> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const targetDir = join(profileDir(env), 'plugins', 'zcode')
  await copyManagedBundle({
    srcDir: bundledZcodeDir(),
    targetDir,
    label: tr('common.installer.labelZcode'),
    id: 'zcode',
    upgrade: true,
    locale,
  })
  return targetDir
}

export async function removeManagedAgyPlugin({ env }: { env: Env }): Promise<boolean> {
  const targetDir = join(agyHome(env), 'plugins', 'kioku')
  const marker = await readManagedMarker(targetDir)
  if (!marker) return false
  await rm(targetDir, { recursive: true, force: true })
  await pruneT3AgyPluginLinks({ env }).catch(() => 0)
  const state = await readPlatformSetupState('agy', env).catch(() => ({ files: {}, values: {} }))
  if (!Object.hasOwn(state.values, 'plugins.kioku.enabled')) {
    await clearAgyPluginConfig(env).catch(() => {})
  }
  return true
}

async function isGeminiLinkedTo(env: Env, targetDir: string): Promise<boolean> {
  try {
    const [linkedReal, targetReal] = await Promise.all([
      realpath(join(geminiHome(env), 'extensions', 'kioku')),
      realpath(targetDir),
    ])
    return process.platform === 'win32'
      ? linkedReal.toLowerCase() === targetReal.toLowerCase()
      : linkedReal === targetReal
  } catch {
    return false
  }
}

async function runCliSteps(
  bin: string,
  steps: string[][],
  env: Env,
  timeout = 60_000,
): Promise<{ ok: boolean; found: boolean }> {
  if (!hasCommand(bin, env)) return { ok: false, found: false }
  for (const args of steps) {
    const res = await capture(bin, args, env, { timeout })
    if (!res.found) return { ok: false, found: false }
    if (!res.ok) return { ok: false, found: true }
  }
  return { ok: true, found: true }
}

export async function installPlugin(
  id: string,
  { env, cwd = process.cwd(), upgrade = false }: { env: Env; cwd?: string; upgrade?: boolean },
): Promise<PluginInstallResult> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const platform = PLATFORMS[id]
  if (!platform) {
    return { id, status: 'failed', message: tr('common.installer.unknownPlatform', { id }) }
  }
  const guide = getPlatformInstallGuide(id, locale)

  const currentStatus = await platform.status({ env, cwd }).catch(() => ({ plugin: null }))
  if (currentStatus.plugin === true && !upgrade && id !== 'agy' && id !== 'omp' && id !== 'dsh') {
    return {
      id,
      status: 'already',
      message: tr('common.installer.alreadyInstalled', { name: platform.name }),
    }
  }

  if (id === 'agy') {
    return copyBundledAgy({ env, upgrade })
  }

  if (id === 'omp') {
    return copyBundledOmp({ env, cwd, upgrade })
  }

  if (id === 'opencode') {
    if (upgrade) {
      let upgradedFiles = 0
      for (const file of [join(opencodeHome(env), 'opencode.json'), join(cwd, 'opencode.json')]) {
        const loaded = await readSettings(file, locale).catch(() => null)
        if (!loaded || loaded.text === null || !Array.isArray(loaded.settings.plugin)) continue
        let changed = false
        const replaced = loaded.settings.plugin.map((entry) => {
          if (typeof entry === 'string' && /^@kioku-memory\/plugin-opencode@/.test(entry.trim())) {
            changed = true
            return OPENCODE_PLUGIN
          }
          return entry
        })
        if (!changed) continue
        const deduped = [...new Set(replaced)]
        await safeWrite(
          file,
          serialize({ ...loaded.settings, plugin: deduped }, loaded.text),
          loaded.text,
          { backup: !hasInlineSecret(loaded.text), locale },
        )
        upgradedFiles++
      }
      // 清理 OpenCode 本地旧版 npm 插件缓存，确保桌面端与 CLI 重启后拉取最新版本
      let clearedCache = false
      const cacheBase =
        env.XDG_CACHE_HOME || (hasExplicitOrHostHome(env) ? join(userHomeOf(env), '.cache') : null)
      if (cacheBase) {
        const cachePkgDir = join(
          cacheBase,
          'opencode',
          'node_modules',
          '@kioku-memory',
          'plugin-opencode',
        )
        const cacheStat = await lstat(cachePkgDir).catch(() => null)
        if (cacheStat?.isDirectory()) {
          const cachedLifecycle = await readFile(
            join(cachePkgDir, 'lib', 'lifecycle.mjs'),
            'utf8',
          ).catch(() => null)
          const cachedPkg = await readFile(join(cachePkgDir, 'package.json'), 'utf8')
            .then((raw) => JSON.parse(raw) as { version?: unknown })
            .catch(() => null)
          const isOld =
            (cachedLifecycle !== null && !cachedLifecycle.includes('deviceKeyOf')) ||
            (typeof cachedPkg?.version === 'string' && cachedPkg.version !== CLI_VERSION)
          if (upgradedFiles > 0 || isOld) {
            await rm(cachePkgDir, { recursive: true, force: true }).catch(() => {})
            clearedCache = true
          }
        }
      }
      if (upgradedFiles > 0) {
        return {
          id,
          status: 'upgraded',
          message: clearedCache
            ? tr('common.installer.opencodeUpgradedWithCache', {
                count: upgradedFiles,
                plugin: OPENCODE_PLUGIN,
              })
            : tr('common.installer.opencodeUpgraded', {
                count: upgradedFiles,
                plugin: OPENCODE_PLUGIN,
              }),
        }
      }
      if (clearedCache) {
        return {
          id,
          status: 'upgraded',
          message: tr('common.installer.opencodeCacheCleared'),
        }
      }
    }
    const commands = guide.commands.filter((cmd) => cmd !== 'opencode')
    return {
      id,
      status: currentStatus.plugin ? 'already' : 'manual',
      message: currentStatus.plugin
        ? tr('common.installer.opencodeRegistered')
        : tr('common.installer.opencodeRunConnect'),
      ...(commands.length ? { commands } : {}),
      after: guide.after,
    }
  }

  if (id === 'claude-code') {
    const detailed = resolvePlatformCommandDetailed(id, env)
    const bin = detailed?.cmd ?? platform.command(env)
    const steps = upgrade
      ? [
          ['plugin', 'marketplace', 'update'],
          ['plugin', 'update', 'kioku@kioku'],
        ]
      : [
          ['plugin', 'marketplace', 'add', 'lonelyman0108/kioku-plugins'],
          ['plugin', 'install', 'kioku@kioku'],
        ]
    const res = await runCliSteps(bin, steps, env)
    if (res.ok) {
      return {
        id,
        status: upgrade ? 'upgraded' : 'installed',
        message: upgrade
          ? tr('common.installer.claudeUpgraded')
          : tr('common.installer.claudeInstalled'),
      }
    }
    const presence = await detectPlatformPresence(id, env)
    const isAppOrIde = presence.surfaces.includes('desktop') || presence.surfaces.includes('ide')
    const commands = upgrade
      ? ['/plugin marketplace update', '/plugin update kioku@kioku']
      : guide.commands
    return {
      id,
      status: 'manual',
      message: res.found
        ? upgrade
          ? tr('common.installer.claudeAutoUpgradeFailed')
          : tr('common.installer.claudeAutoInstallFailed')
        : isAppOrIde
          ? tr('common.installer.claudeNoCmdApp')
          : tr('common.installer.claudeNoCmd'),
      commands,
      after: guide.after,
    }
  }

  if (id === 'codex') {
    const detailed = resolvePlatformCommandDetailed(id, env)
    const bin = detailed?.cmd ?? platform.command(env)
    const displayCmd = formatPlatformCmd(id, env)
    let ok = false
    let found = false
    if (hasCommand(bin, env)) {
      found = true
      if (upgrade) {
        const upNamed = await capture(bin, ['plugin', 'marketplace', 'upgrade', 'kioku'], env, {
          timeout: 60_000,
        })
        if (!upNamed.found) {
          found = false
        } else {
          let mpOk = upNamed.ok
          if (!mpOk) {
            const upAll = await capture(bin, ['plugin', 'marketplace', 'upgrade'], env, {
              timeout: 60_000,
            })
            mpOk = upAll.ok
          }
          if (mpOk) {
            const added = await capture(bin, ['plugin', 'add', 'kioku@kioku'], env, {
              timeout: 60_000,
            })
            ok = added.ok
          }
        }
      } else {
        const mpAdd = await capture(
          bin,
          ['plugin', 'marketplace', 'add', 'lonelyman0108/kioku-plugins'],
          env,
          { timeout: 60_000 },
        )
        if (!mpAdd.found) {
          found = false
        } else {
          // 市场已存在时 marketplace add 可能返回非 0，继续尝试 plugin add
          const added = await capture(bin, ['plugin', 'add', 'kioku@kioku'], env, {
            timeout: 60_000,
          })
          ok = added.ok
        }
      }
    }
    if (ok) {
      return {
        id,
        status: upgrade ? 'upgraded' : 'installed',
        message: upgrade
          ? tr('common.installer.codexUpgraded')
          : tr('common.installer.codexInstalled'),
        after: guide.after,
      }
    }
    const presence = await detectPlatformPresence(id, env)
    const commands = upgrade
      ? [`${displayCmd} plugin marketplace upgrade kioku`, `${displayCmd} plugin add kioku@kioku`]
      : [
          `${displayCmd} plugin marketplace add lonelyman0108/kioku-plugins`,
          `${displayCmd} plugin add kioku@kioku`,
        ]
    const message = found
      ? detailed?.source === 'embedded'
        ? detailed.embeddedSurface === 'ide'
          ? upgrade
            ? tr('common.installer.codexEmbeddedIdeUpgradeFailed')
            : tr('common.installer.codexEmbeddedIdeInstallFailed')
          : upgrade
            ? tr('common.installer.codexEmbeddedDesktopUpgradeFailed')
            : tr('common.installer.codexEmbeddedDesktopInstallFailed')
        : upgrade
          ? tr('common.installer.codexAutoUpgradeFailed')
          : tr('common.installer.codexAutoInstallFailed')
      : presence.surfaces.includes('desktop')
        ? tr('common.installer.codexNoCmdDesktop')
        : presence.surfaces.includes('ide')
          ? tr('common.installer.codexNoCmdIde')
          : tr('common.installer.codexNoCmd')
    return {
      id,
      status: 'manual',
      message,
      commands,
      after: guide.after,
    }
  }

  if (id === 'gemini') {
    const bin = resolvePlatformCommand(id, env) ?? platform.command(env)
    const targetDir = await persistentGeminiDir(env)
    const res = await runCliSteps(bin, [['extensions', 'link', targetDir]], env)
    if (res.ok) {
      return {
        id,
        status: upgrade ? 'upgraded' : 'installed',
        message: upgrade
          ? tr('common.installer.geminiRelinked', { dir: plain(targetDir) })
          : tr('common.installer.geminiLinked', { dir: plain(targetDir) }),
      }
    }
    if (upgrade && (await isGeminiLinkedTo(env, targetDir))) {
      return {
        id,
        status: 'upgraded',
        message: tr('common.installer.geminiInPlaceUpgraded', { dir: plain(targetDir) }),
      }
    }
    const quotedTarget = /\s/.test(targetDir) ? `"${targetDir}"` : targetDir
    const after =
      process.platform === 'win32'
        ? tr('common.installer.geminiWinAfter', { after: guide.after })
        : guide.after
    return {
      id,
      status: 'manual',
      message: res.found
        ? tr('common.installer.geminiLinkFailed')
        : tr('common.installer.geminiNoCmd'),
      commands: [`gemini extensions link ${quotedTarget}`],
      after,
    }
  }

  if (id === 'pi') {
    const bin = resolvePlatformCommand(id, env) ?? platform.command(env)
    const step = upgrade
      ? ['update', 'git:github.com/lonelyman0108/kioku-plugins']
      : ['install', 'git:github.com/lonelyman0108/kioku-plugins']
    const res = await runCliSteps(bin, [step], env)
    if (res.ok) {
      return {
        id,
        status: upgrade ? 'upgraded' : 'installed',
        message: upgrade ? tr('common.installer.piUpgraded') : tr('common.installer.piInstalled'),
      }
    }
    return {
      id,
      status: 'manual',
      message: res.found ? tr('common.installer.piInstallFailed') : tr('common.installer.piNoCmd'),
      commands: guide.commands,
      after: guide.after,
    }
  }

  if (id === 'hermes') {
    const bin = resolvePlatformCommand(id, env) ?? platform.command(env)
    const res = await runCliSteps(
      bin,
      [['plugins', 'install', 'lonelyman0108/kioku-plugins/plugins/hermes', '--enable']],
      env,
      120_000,
    )
    if (res.ok) {
      return {
        id,
        status: upgrade ? 'upgraded' : 'installed',
        message: upgrade
          ? tr('common.installer.hermesUpgraded')
          : tr('common.installer.hermesInstalled'),
      }
    }
    const presence = await detectPlatformPresence(id, env)
    return {
      id,
      status: 'manual',
      message: res.found
        ? tr('common.installer.hermesInstallFailed')
        : presence.surfaces.includes('desktop')
          ? tr('common.installer.hermesNoCmdDesktop')
          : tr('common.installer.hermesNoCmd'),
      commands: guide.commands,
      after: guide.after,
    }
  }

  if (id === 'openclaw') {
    const bin = resolvePlatformCommand(id, env) ?? platform.command(env)
    const installRes = upgrade
      ? await (async () => {
          const updated = await runCliSteps(bin, [['plugins', 'update', 'kioku']], env, 120_000)
          if (updated.ok) return updated
          return runCliSteps(
            bin,
            [['plugins', 'install', 'npm:@kioku-memory/openclaw']],
            env,
            120_000,
          )
        })()
      : await runCliSteps(bin, [['plugins', 'install', 'npm:@kioku-memory/openclaw']], env, 120_000)
    if (installRes.ok) {
      const restartRes = await capture(bin, ['gateway', 'restart'], env, { timeout: 30_000 })
      const note = restartRes.ok
        ? tr('common.installer.openclawRestarted')
        : tr('common.installer.openclawRestartHint')
      return {
        id,
        status: upgrade ? 'upgraded' : 'installed',
        message: upgrade
          ? tr('common.installer.openclawUpgraded', { note })
          : tr('common.installer.openclawInstalled', { note }),
      }
    }
    const presence = await detectPlatformPresence(id, env)
    return {
      id,
      status: 'manual',
      message: installRes.found
        ? tr('common.installer.openclawInstallFailed')
        : presence.surfaces.includes('desktop')
          ? tr('common.installer.openclawNoCmdDesktop')
          : tr('common.installer.openclawNoCmd'),
      commands: guide.commands,
      after: guide.after,
    }
  }

  if (id === 'zcode') {
    const bin = resolvePlatformCommand(id, env) ?? platform.command(env)
    const targetDir = await persistentZcodeDir(env)
    const safeTarget = plain(targetDir)
    const quotedTarget = /\s/.test(safeTarget) ? `"${safeTarget}"` : safeTarget
    const manualCommands = [
      `zcode plugins marketplace add ${quotedTarget}`,
      'zcode plugins install kioku@kioku',
      'zcode plugins enable kioku@kioku',
    ]
    if (!hasCommand(bin, env)) {
      const presence = await detectPlatformPresence(id, env)
      const isDesktop = presence.surfaces.includes('desktop')
      return {
        id,
        status: 'manual',
        message: isDesktop
          ? tr('common.installer.zcodeNoCmdDesktop', { dir: safeTarget })
          : tr('common.installer.zcodeNoCmd'),
        commands: manualCommands,
        after: isDesktop
          ? tr('common.installer.zcodeAfterDesktop', { dir: safeTarget, after: guide.after })
          : tr('common.installer.zcodeAfterCli', { dir: safeTarget, after: guide.after }),
      }
    }
    await capture(bin, ['plugins', 'marketplace', 'remove', 'kioku'], env, { timeout: 30_000 })
    const added = await capture(bin, ['plugins', 'marketplace', 'add', targetDir], env, {
      timeout: 60_000,
    })
    if (!added.ok) {
      return {
        id,
        status: 'manual',
        message: tr('common.installer.zcodeMarketFailed'),
        commands: manualCommands,
        after: guide.after,
      }
    }
    const listed = await capture(bin, ['plugins', 'list'], env, { timeout: 30_000 })
    const alreadyListed = listed.ok && /\bkioku@kioku\b/.test(stripAnsi(listed.stdout))
    let installedOk = true
    if (alreadyListed) {
      const updated = await capture(bin, ['plugins', 'update', 'kioku@kioku'], env, {
        timeout: 60_000,
      })
      if (!updated.ok) {
        await capture(bin, ['plugins', 'uninstall', 'kioku@kioku'], env, { timeout: 30_000 })
        const reinstalled = await capture(bin, ['plugins', 'install', 'kioku@kioku'], env, {
          timeout: 60_000,
        })
        installedOk = reinstalled.ok
      }
    } else {
      const installed = await capture(bin, ['plugins', 'install', 'kioku@kioku'], env, {
        timeout: 60_000,
      })
      installedOk = installed.ok
    }
    const enabled = installedOk
      ? await capture(bin, ['plugins', 'enable', 'kioku@kioku'], env, { timeout: 30_000 })
      : { ok: false }
    if (installedOk && enabled.ok) {
      return {
        id,
        status: upgrade ? 'upgraded' : 'installed',
        message: upgrade
          ? tr('common.installer.zcodeUpgraded', { dir: plain(targetDir) })
          : tr('common.installer.zcodeInstalled', { dir: plain(targetDir) }),
      }
    }
    return {
      id,
      status: 'manual',
      message: tr('common.installer.zcodeInstallFailed'),
      commands: manualCommands,
      after: guide.after,
    }
  }

  // DeepSeek Harness 按 profile 隔离：优先自动适配已存在的 profile 与桌面端 desktop profile
  const [existing, installed, presence] = await Promise.all([
    existingDshProfiles(env),
    installedProfiles(env),
    detectPlatformPresence(id, env),
  ])
  const hasDesktop = presence.surfaces.includes('desktop') || existing.includes('desktop')
  const desired = [...new Set([...existing, ...(hasDesktop ? ['desktop'] : [])])]
  const targets = upgrade
    ? installed.length
      ? installed
      : desired
    : desired.filter((name) => !installed.includes(name))

  if (!upgrade && desired.length > 0 && targets.length === 0) {
    return {
      id,
      status: 'already',
      message: tr('common.installer.dshAlready', { profiles: installed.map(plain).join(sep) }),
    }
  }

  const bin = resolvePlatformCommand(id, env)
  const commandsFor = (profiles: string[]) =>
    profiles.length
      ? profiles.map(
          (p) => `dsh plugin --profile ${plain(p)} add github:lonelyman0108/kioku-plugins`,
        )
      : guide.commands

  if (bin && targets.length && hasCommand(bin, env)) {
    const succeeded: string[] = []
    const failed: string[] = []
    for (const profileName of targets) {
      const res = await capture(
        bin,
        ['plugin', '--profile', profileName, 'add', 'github:lonelyman0108/kioku-plugins'],
        env,
        { timeout: 120_000 },
      )
      if (res.ok) succeeded.push(profileName)
      else failed.push(profileName)
    }
    if (!failed.length) {
      return {
        id,
        status: upgrade ? 'upgraded' : 'installed',
        message: upgrade
          ? tr('common.installer.dshUpgraded', { profiles: succeeded.map(plain).join(sep) })
          : tr('common.installer.dshInstalled', { profiles: succeeded.map(plain).join(sep) }),
      }
    }
    const desktopFailed = failed.includes('desktop')
    const doneNote = succeeded.length
      ? tr('common.installer.dshDoneNote', { profiles: succeeded.map(plain).join(sep) })
      : ''
    const lockHint = desktopFailed ? tr('common.installer.dshLockHint') : ''
    return {
      id,
      status: 'manual',
      message: upgrade
        ? tr('common.installer.dshAutoUpgradeFailed', {
            profiles: failed.map(plain).join(sep),
            doneNote,
            lockHint,
          })
        : tr('common.installer.dshAutoInstallFailed', {
            profiles: failed.map(plain).join(sep),
            doneNote,
            lockHint,
          }),
      commands: commandsFor(failed),
      after: desktopFailed ? tr('common.installer.dshDesktopAfter') : guide.after,
    }
  }

  if (!bin && hasDesktop) {
    return {
      id,
      status: 'manual',
      message: tr('common.installer.dshNoCmdDesktop'),
      commands: commandsFor(targets.length ? targets : ['desktop']),
      after: tr('common.installer.dshNoCmdDesktopAfter'),
    }
  }

  return {
    id,
    status: 'manual',
    message: !bin ? tr('common.installer.dshNoCmd') : tr('common.installer.dshPerProfile'),
    commands: commandsFor(targets),
    after: guide.after,
  }
}

export async function uninstallPlugin(
  id: string,
  {
    env,
    cwd = process.cwd(),
    removeMarketplace = true,
  }: { env: Env; cwd?: string; removeMarketplace?: boolean },
): Promise<PluginUninstallResult> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const platform = PLATFORMS[id]
  if (!platform) {
    return { id, status: 'failed', message: tr('common.installer.unknownPlatform', { id }) }
  }
  const guide = getPlatformInstallGuide(id, locale)
  const absent = (): PluginUninstallResult => ({
    id,
    status: 'absent',
    message: tr('commands.uninstall.pluginAbsent', { name: platform.name }),
  })

  if (id === 'agy') {
    if (await removeManagedAgyPlugin({ env })) {
      return { id, status: 'uninstalled', message: tr('commands.uninstall.agyRemoved') }
    }
    const globalDir = join(agyHome(env), 'plugins', 'kioku')
    if (await lstat(globalDir).catch(() => null)) {
      return {
        id,
        status: 'manual',
        message: tr('commands.uninstall.agyManualDir', { dir: plain(globalDir) }),
        after: guide.after,
      }
    }
    const prunedT3 = await pruneT3AgyPluginLinks({ env }).catch(() => 0)
    const workspaceDir = join(cwd, '.agents', 'plugins', 'kioku')
    if (await lstat(workspaceDir).catch(() => null)) {
      return {
        id,
        status: 'manual',
        message: tr('commands.uninstall.agyManualDir', { dir: plain(workspaceDir) }),
        after: guide.after,
      }
    }
    if (await clearAgyPluginConfig(env).catch(() => false)) {
      return { id, status: 'uninstalled', message: tr('commands.uninstall.agyConfigCleared') }
    }
    if (prunedT3 > 0) {
      return {
        id,
        status: 'uninstalled',
        message: tr('commands.uninstall.agyT3LinksCleared', { count: prunedT3 }),
      }
    }
    return absent()
  }

  if (id === 'omp') {
    if (await removeManagedOmpPlugin({ env, cwd })) {
      return { id, status: 'uninstalled', message: tr('commands.uninstall.ompRemoved') }
    }
    const home = await resolveOmpHome(env, cwd)
    const candidates = [join(home, 'extensions', 'kioku'), join(cwd, '.omp', 'extensions', 'kioku')]
    for (const dir of candidates) {
      if (await lstat(dir).catch(() => null)) {
        return {
          id,
          status: 'manual',
          message: tr('commands.uninstall.ompManualDir', { dir: plain(dir) }),
          after: guide.after,
        }
      }
    }
    return absent()
  }

  if (id === 'opencode') {
    const touched = await removeOpenCodePluginFromConfigs({ env, cwd })
    const cacheDir = opencodeCachePkgDir(env)
    let cacheRemoved = false
    if (cacheDir && (await lstat(cacheDir).catch(() => null))?.isDirectory()) {
      await rm(cacheDir, { recursive: true, force: true })
      cacheRemoved = true
    }
    if (!touched.length && !cacheRemoved) return absent()
    const notes = touched.some((entry) => entry.jsonc)
      ? [tr('commands.uninstall.opencodeJsoncNote')]
      : []
    const message = touched.length
      ? cacheRemoved
        ? tr('commands.uninstall.opencodeRemovedWithCache', { count: touched.length })
        : tr('commands.uninstall.opencodeRemoved', { count: touched.length })
      : tr('commands.uninstall.opencodeCacheRemoved')
    return { id, status: 'uninstalled', message, ...(notes.length ? { notes } : {}) }
  }

  const currentStatus = await platform.status({ env, cwd }).catch(() => ({ plugin: null }))

  if (id === 'claude-code') {
    const { pluginIds, marketplaces } = await collectClaudePluginState(env)
    const targetIds = pluginIds.length
      ? pluginIds
      : currentStatus.plugin === true
        ? ['kioku@kioku']
        : []
    const targetMarkets = removeMarketplace ? marketplaces : []
    if (!targetIds.length && !targetMarkets.length) return absent()

    let anyFound = false
    const failedIds: string[] = []
    const failedMarkets: string[] = []
    const bin = resolvePlatformCommand(id, env)
    if (targetIds.length) {
      for (let i = 0; i < targetIds.length; i++) {
        const pid = targetIds[i]!
        const mp =
          i === targetIds.length - 1 && !failedIds.length ? (targetMarkets[0] ?? null) : null
        const res = await uninstallClaudePluginCli(pid, env, mp)
        if (res.found) anyFound = true
        if (!res.ok) failedIds.push(pid)
        else if (mp && !res.marketplaceRemoved) failedMarkets.push(mp)
      }
      if (anyFound && !failedIds.length && bin && targetMarkets.length > 1) {
        for (const mp of targetMarkets.slice(1)) {
          const mpRes = await capture(bin, ['plugin', 'marketplace', 'remove', mp], env, {
            timeout: 20_000,
          })
          if (!mpRes.ok) failedMarkets.push(mp)
        }
      }
    } else if (bin) {
      for (const mp of targetMarkets) {
        const res = await capture(bin, ['plugin', 'marketplace', 'remove', mp], env, {
          timeout: 20_000,
        })
        if (res.found) anyFound = true
        if (!res.ok) failedMarkets.push(mp)
      }
    } else {
      failedMarkets.push(...targetMarkets)
    }

    if (anyFound && !failedIds.length && (targetIds.length > 0 || !failedMarkets.length)) {
      const notes = failedMarkets.map((mp) =>
        tr('adapters.common.undoMarketplaceRemoveHint', {
          cmd: `/plugin marketplace remove ${plain(mp)}`,
        }),
      )
      return {
        id,
        status: 'uninstalled',
        message: tr('commands.uninstall.claudeDone'),
        ...(notes.length ? { notes } : {}),
      }
    }
    const presence = await detectPlatformPresence(id, env)
    const isAppOrIde = presence.surfaces.includes('desktop') || presence.surfaces.includes('ide')
    const commands = [
      ...failedIds.map((pid) => `/plugin uninstall ${plain(pid)}`),
      ...(failedIds.length ? targetMarkets : failedMarkets).map(
        (mp) => `/plugin marketplace remove ${plain(mp)}`,
      ),
    ]
    return {
      id,
      status: 'manual',
      message: anyFound
        ? tr('commands.uninstall.claudeFailed')
        : isAppOrIde
          ? tr('commands.uninstall.claudeNoCmdApp')
          : tr('commands.uninstall.claudeNoCmd'),
      commands,
      after: guide.after,
    }
  }

  if (id === 'codex') {
    const { pluginIds, marketplaces } = await collectCodexPluginState(env)
    const targetIds = pluginIds.length
      ? pluginIds
      : currentStatus.plugin === true
        ? ['kioku@kioku']
        : []
    const targetMarkets = removeMarketplace ? marketplaces : []
    if (!targetIds.length && !targetMarkets.length) return absent()

    let anyFound = false
    const failedIds: string[] = []
    const failedMarkets: string[] = []
    const bin = resolvePlatformCommand(id, env)
    if (targetIds.length) {
      for (let i = 0; i < targetIds.length; i++) {
        const pid = targetIds[i]!
        const mp =
          i === targetIds.length - 1 && !failedIds.length ? (targetMarkets[0] ?? null) : null
        const res = await uninstallCodexPluginCli(pid, env, mp)
        if (res.found) anyFound = true
        if (!res.ok) failedIds.push(pid)
        else if (mp && !res.marketplaceRemoved) failedMarkets.push(mp)
      }
      if (anyFound && !failedIds.length && bin && targetMarkets.length > 1) {
        for (const mp of targetMarkets.slice(1)) {
          const mpRes = await capture(bin, ['plugin', 'marketplace', 'remove', mp], env, {
            timeout: 15_000,
          })
          if (!mpRes.ok) failedMarkets.push(mp)
        }
      }
    } else if (bin) {
      for (const mp of targetMarkets) {
        const res = await capture(bin, ['plugin', 'marketplace', 'remove', mp], env, {
          timeout: 15_000,
        })
        if (res.found) anyFound = true
        if (!res.ok) failedMarkets.push(mp)
      }
    } else {
      failedMarkets.push(...targetMarkets)
    }

    const displayCmd = formatPlatformCmd(id, env)
    if (anyFound && !failedIds.length && (targetIds.length > 0 || !failedMarkets.length)) {
      const notes = failedMarkets.map((mp) =>
        tr('adapters.common.undoMarketplaceRemoveHint', {
          cmd: `${displayCmd} plugin marketplace remove ${plain(mp)}`,
        }),
      )
      return {
        id,
        status: 'uninstalled',
        message: tr('commands.uninstall.codexDone'),
        ...(notes.length ? { notes } : {}),
      }
    }
    const commands = [
      ...failedIds.map((pid) => `${displayCmd} plugin remove ${plain(pid)}`),
      ...(failedIds.length ? targetMarkets : failedMarkets).map(
        (mp) => `${displayCmd} plugin marketplace remove ${plain(mp)}`,
      ),
    ]
    return {
      id,
      status: 'manual',
      message: anyFound
        ? tr('commands.uninstall.codexFailed')
        : tr('commands.uninstall.codexNoCmd'),
      commands,
      after: guide.after,
    }
  }

  if (id === 'gemini') {
    const userExtDir = join(geminiHome(env), 'extensions', 'kioku')
    const projectExtDir = join(cwd, '.gemini', 'extensions', 'kioku')
    const managedDir = join(profileDir(env), 'plugins', 'gemini')
    const userExtStat = await lstat(userExtDir).catch(() => null)
    const projectExtExists =
      !sameResolvedPath(userExtDir, projectExtDir) &&
      Boolean(await lstat(projectExtDir).catch(() => null))
    const hasManaged = Boolean(await readManagedMarker(managedDir))
    if (!userExtStat && !projectExtExists && !hasManaged) return absent()

    const notes = projectExtExists
      ? [tr('commands.uninstall.geminiProjectNote', { dir: plain(projectExtDir) })]
      : []
    let userRemoved = false
    if (userExtStat) {
      const cliRes = await uninstallGeminiExtensionCli('kioku', env)
      const stillUser = await lstat(userExtDir).catch(() => null)
      if (cliRes.ok) {
        userRemoved = true
      } else if (
        !cliRes.found &&
        stillUser?.isSymbolicLink() &&
        (await isGeminiLinkedTo(env, managedDir))
      ) {
        await rm(userExtDir, { force: true })
        userRemoved = true
      } else {
        return {
          id,
          status: 'manual',
          message: cliRes.found
            ? tr('commands.uninstall.geminiFailed')
            : tr('commands.uninstall.geminiNoCmd'),
          commands: ['gemini extensions uninstall kioku'],
          after: guide.after,
          ...(notes.length ? { notes } : {}),
        }
      }
    }

    const cacheRemoved = await removeManagedGeminiBundleIfUnused(env, cwd)
    if (!userRemoved && !cacheRemoved && projectExtExists) {
      return {
        id,
        status: 'manual',
        message: tr('commands.uninstall.geminiProjectNote', { dir: plain(projectExtDir) }),
        after: guide.after,
      }
    }
    const message = userRemoved
      ? cacheRemoved
        ? tr('commands.uninstall.geminiDoneWithCache', { dir: plain(managedDir) })
        : tr('commands.uninstall.geminiDone')
      : tr('commands.uninstall.geminiCacheOnly', { dir: plain(managedDir) })
    return { id, status: 'uninstalled', message, ...(notes.length ? { notes } : {}) }
  }

  if (id === 'zcode') {
    const managedDir = join(profileDir(env), 'plugins', 'zcode')
    const [active, ids, marker] = await Promise.all([
      zcodePluginActive(env),
      listZcodeKiokuPluginIds(env),
      readManagedMarker(managedDir),
    ])
    const hasManaged = Boolean(marker)
    if (!active && !ids.length && !hasManaged) return absent()

    const targets = ids.length ? ids : active ? ['kioku@kioku'] : []
    const manualCommands = [
      ...targets.map((pid) => `zcode plugins uninstall ${plain(pid)}`),
      ...(removeMarketplace ? ['zcode plugins marketplace remove kioku'] : []),
    ]
    const bin = resolvePlatformCommand(id, env)
    if (bin && targets.length) {
      let anyFound = false
      let allOk = true
      for (let i = 0; i < targets.length; i++) {
        const mp = removeMarketplace && i === targets.length - 1 ? 'kioku' : null
        const res = await uninstallZcodePluginCli(targets[i]!, env, mp)
        if (res.found) anyFound = true
        if (!res.ok) allOk = false
      }
      if (anyFound) {
        if (!allOk) {
          return {
            id,
            status: 'manual',
            message: tr('commands.uninstall.zcodeFailed'),
            commands: manualCommands,
            after: guide.after,
          }
        }
        await removeZcodePluginFromConfigs(env).catch(() => false)
        const cacheRemoved = await removeManagedZcodeBundleIfUnused(env)
        return {
          id,
          status: 'uninstalled',
          message: cacheRemoved
            ? tr('commands.uninstall.zcodeDoneWithCache', { dir: plain(managedDir) })
            : tr('commands.uninstall.zcodeDone'),
        }
      }
    }

    if (targets.length) {
      const cfgRemoved = await removeZcodePluginFromConfigs(env).catch(() => false)
      const cacheRemoved = await removeManagedZcodeBundleIfUnused(env)
      if (cfgRemoved) {
        return {
          id,
          status: 'uninstalled',
          message: cacheRemoved
            ? tr('commands.uninstall.zcodeDesktopDoneWithCache', { dir: plain(managedDir) })
            : tr('commands.uninstall.zcodeDesktopDone'),
        }
      }
      if (cacheRemoved) {
        return {
          id,
          status: 'uninstalled',
          message: tr('commands.uninstall.zcodeCacheOnly', { dir: plain(managedDir) }),
        }
      }
      return {
        id,
        status: 'manual',
        message: tr('commands.uninstall.zcodeFailed'),
        commands: manualCommands,
        after: guide.after,
      }
    }

    if (await removeManagedZcodeBundleIfUnused(env)) {
      return {
        id,
        status: 'uninstalled',
        message: tr('commands.uninstall.zcodeCacheOnly', { dir: plain(managedDir) }),
      }
    }
    return absent()
  }

  if (id === 'openclaw') {
    const cfgPath = join(openclawHome(env), 'openclaw.json')
    const extDir = join(openclawHome(env), 'extensions', 'kioku')
    const [cfg, extStat] = await Promise.all([
      readJsonObject(cfgPath),
      lstat(extDir).catch(() => null),
    ])
    const pluginsObj = isPlainObject(cfg?.plugins) ? cfg.plugins : null
    const hasJsonEntry = Boolean(
      (isPlainObject(pluginsObj?.entries) && Object.hasOwn(pluginsObj.entries, 'kioku')) ||
      (isPlainObject(pluginsObj?.installs) && Object.hasOwn(pluginsObj.installs, 'kioku')) ||
      (isPlainObject(pluginsObj?.slots) && pluginsObj.slots.memory === 'kioku'),
    )
    const hasExtDir = Boolean(extStat)
    if (currentStatus.plugin !== true && !hasJsonEntry && !hasExtDir) return absent()

    const manualCommands = ['openclaw plugins uninstall kioku', 'openclaw gateway restart']
    if (resolvePlatformCommand(id, env)) {
      const cliRes = await uninstallOpenclawPluginCli('kioku', env, { restartGateway: true })
      if (cliRes.found) {
        if (cliRes.ok) {
          const note = cliRes.restarted
            ? tr('common.installer.openclawRestarted')
            : tr('common.installer.openclawRestartHint')
          return {
            id,
            status: 'uninstalled',
            message: tr('commands.uninstall.openclawDone', { note }),
          }
        }
        return {
          id,
          status: 'manual',
          message: tr('commands.uninstall.openclawFailed'),
          commands: manualCommands,
          after: guide.after,
        }
      }
    }

    const restoreSlot = await readOpenclawRestoreSlot(env)
    const jsonChanged = hasJsonEntry
      ? await removeOpenclawPluginFromJson(cfgPath, 'kioku', { restoreSlot, locale }).catch(
          () => false,
        )
      : false
    let extRemoved = false
    if (hasExtDir) {
      await rm(extDir, { recursive: true, force: true })
      extRemoved = true
    }
    if (jsonChanged || extRemoved) {
      return { id, status: 'uninstalled', message: tr('commands.uninstall.openclawDesktopDone') }
    }
    return {
      id,
      status: 'manual',
      message: tr('commands.uninstall.openclawFailed'),
      commands: manualCommands,
      after: guide.after,
    }
  }

  if (id === 'pi') {
    const userFile = join(piHome(env), 'settings.json')
    const projectFile = join(cwd, '.pi', 'settings.json')
    const userSources = await collectPiKiokuSources(userFile)
    const projectSources = sameResolvedPath(userFile, projectFile)
      ? []
      : await collectPiKiokuSources(projectFile)
    if (!userSources.length && !projectSources.length) return absent()

    const notes = projectSources.length
      ? [tr('commands.uninstall.piProjectNote', { file: plain(projectFile) })]
      : []
    if (!userSources.length) {
      return {
        id,
        status: 'manual',
        message: tr('commands.uninstall.piProjectNote', { file: plain(projectFile) }),
        commands: projectSources.map((src) => `pi remove ${plain(src)}`),
        after: guide.after,
      }
    }
    let anyFound = false
    const failed: string[] = []
    for (const src of userSources) {
      const res = await uninstallPiPackageCli(src, env)
      if (res.found) anyFound = true
      if (!res.ok) failed.push(src)
    }
    if (!failed.length) {
      return {
        id,
        status: 'uninstalled',
        message: tr('commands.uninstall.piDone'),
        ...(notes.length ? { notes } : {}),
      }
    }
    return {
      id,
      status: 'manual',
      message: anyFound ? tr('commands.uninstall.piFailed') : tr('commands.uninstall.piNoCmd'),
      commands: failed.map((src) => `pi remove ${plain(src)}`),
      after: guide.after,
      ...(notes.length ? { notes } : {}),
    }
  }

  if (id === 'hermes') {
    const pluginStat = await lstat(join(hermesHome(env), 'plugins', 'kioku')).catch(() => null)
    if (!pluginStat && currentStatus.plugin !== true) return absent()
    const cliRes = await uninstallHermesPluginCli('kioku', env)
    if (cliRes.ok) {
      return { id, status: 'uninstalled', message: tr('commands.uninstall.hermesDone') }
    }
    const presence = await detectPlatformPresence(id, env)
    return {
      id,
      status: 'manual',
      message: cliRes.found
        ? tr('commands.uninstall.hermesFailed')
        : presence.surfaces.includes('desktop')
          ? tr('commands.uninstall.hermesNoCmdDesktop')
          : tr('commands.uninstall.hermesNoCmd'),
      commands: ['hermes plugins remove kioku'],
      after: guide.after,
    }
  }

  const installed = await installedProfiles(env)
  if (!installed.length) return absent()
  const commandsFor = (profiles: string[]) =>
    profiles.map((p) => `dsh plugin --profile ${plain(p)} remove kioku-plugins`)
  const bin = resolvePlatformCommand(id, env)
  const succeeded: string[] = []
  const failed: string[] = []
  let anyFound = false
  if (bin) {
    for (const profileName of installed) {
      const res = await uninstallDshPluginCli(profileName, 'kioku-plugins', env)
      if (res.found) anyFound = true
      if (res.ok) succeeded.push(profileName)
      else failed.push(profileName)
    }
  }
  if (!bin || !anyFound) {
    const presence = await detectPlatformPresence(id, env)
    const hasDesktop = presence.surfaces.includes('desktop') || installed.includes('desktop')
    return {
      id,
      status: 'manual',
      message: hasDesktop
        ? tr('commands.uninstall.dshNoCmdDesktop')
        : tr('commands.uninstall.dshNoCmd'),
      commands: commandsFor(installed),
      after: hasDesktop ? tr('common.installer.dshDesktopAfter') : guide.after,
    }
  }
  if (!failed.length) {
    return {
      id,
      status: 'uninstalled',
      message: tr('commands.uninstall.dshDone', { profiles: succeeded.map(plain).join(sep) }),
    }
  }
  const desktopFailed = failed.includes('desktop')
  const doneNote = succeeded.length
    ? tr('common.installer.dshDoneNote', { profiles: succeeded.map(plain).join(sep) })
    : ''
  const lockHint = desktopFailed ? tr('common.installer.dshLockHint') : ''
  return {
    id,
    status: 'manual',
    message: tr('commands.uninstall.dshFailed', {
      profiles: failed.map(plain).join(sep),
      doneNote,
      lockHint,
    }),
    commands: commandsFor(failed),
    after: desktopFailed ? tr('common.installer.dshDesktopAfter') : guide.after,
  }
}

export interface HandshakeReport {
  ok: boolean
  who?: WhoamiResponse
  tools?: Array<{ name: string; description?: string }>
  toolCount?: number
  problem?: string
}

export async function verifyConnectionHandshake(
  id: string,
  config: TargetConfig,
  { env }: { env: Env },
): Promise<HandshakeReport> {
  const locale = resolveCliLocale(env)
  try {
    const who = await whoami(config, locale)
    let tools: Array<{ name: string; description?: string }> = []
    try {
      tools = await fetchMcpTools(config, undefined, locale)
      if ((id === 'openclaw' || id === 'omp') && tools.length) {
        await writeToolCache(id, { url: config.url, key: config.key, locale, tools }, env).catch(
          () => {},
        )
      }
    } catch {
      // MCP 握手失败不阻断身份验证展示
      return { ok: true, who }
    }
    return { ok: true, who, tools, toolCount: tools.length }
  } catch (err) {
    return { ok: false, problem: failureText(err, locale) }
  }
}

export function formatHandshakeLines(
  report: HandshakeReport,
  locale: Locale = getLocale(),
): string[] {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  if (!report.ok || !report.who) {
    return [
      tr('common.installer.handshakeFailed', {
        problem: report.problem ?? tr('common.installer.unknownError'),
      }),
    ]
  }
  const { who, toolCount } = report
  const writeText = who.key.canWrite ? tr('common.doctor.writable') : tr('common.doctor.readonly')
  const credText =
    who.features?.credentials === false
      ? tr('common.installer.credDisabled')
      : !who.key.canResolveCredentials
        ? tr('common.installer.credDenied')
        : who.key.canRevealCredentials
          ? tr('common.installer.credReveal')
          : tr('common.installer.credInject')
  const realmText =
    who.key.allowedRealms === null
      ? tr('common.installer.allRealms')
      : who.key.allowedRealms.length
        ? tr('common.installer.someRealms', {
            realms: who.key.allowedRealms.map((r) => plain(r)).join(sep),
          })
        : tr('common.installer.generalOnly')
  const envNote = who.key.envs.length
    ? tr('common.installer.envNote', { envs: who.key.envs.map((e) => plain(e)).join(sep) })
    : ''
  const mcpNote =
    typeof toolCount === 'number' ? tr('common.installer.mcpNote', { count: toolCount }) : ''
  return [
    tr('common.installer.handshakeOk', {
      name: plain(who.key.name),
      prefix: plain(who.key.prefix),
      account: plain(who.accountName),
      mcpNote,
    }),
    `  ${writeText} · ${credText} · ${realmText}${envNote}`,
  ]
}
