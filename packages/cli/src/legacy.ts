// 检测本机遗留的旧版 Kioku 插件、旧插件市场来源与旧版 MCP 工具清单缓存，并提供清理动作。
// 只在迁移与诊断时调用：不主动修改与 Kioku 无关的插件或配置

import { lstat, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { agyHome } from './agy.ts'
import { claudeHome } from './claudeCode.ts'
import { bracketDelta, codexHome, headerOf } from './codex.ts'
import { capture, hasCommand, plain, profileDir, removeToolCache, toolCacheFile } from './core.ts'
import {
  formatPlatformCmd,
  hasExplicitOrHostHome,
  resolvePlatformCommand,
  userHomeOf,
} from './detection.ts'
import { dshHome } from './dsh.ts'
import { hasInlineSecret, readSettings, safeWrite, serialize } from './files.ts'
import { geminiHome } from './gemini.ts'
import { hermesHome } from './hermes.ts'
import { resolveCliLocale, tFor, type Locale } from './i18n/index.ts'
import { resolveOmpHome } from './omp.ts'
import { openclawHome } from './openclaw.ts'
import { OPENCODE_PLUGIN, opencodeHome } from './opencode.ts'
import { piHome } from './pi.ts'
import type { Env } from './types.ts'
import { CLI_VERSION, compareSemver } from './version.ts'
import { zcodePluginActive } from './zcode.ts'

const LEGACY_TOOL_NAMES = new Set([
  'kioku_list',
  'kioku_move',
  'kioku_read',
  'kioku_write',
  'kioku_recall',
  'kioku_transfer',
  'kioku_credential',
  'kioku_credential_save',
  'kioku_credential_delete',
])

export interface LegacyPluginFindings {
  legacySource: string | null
  outdatedPlugin: string | null
  staleToolCache: boolean
  manualInstallDir?: string
  legacyMarketplaces?: string[]
  legacyPiPackages?: string[]
}

async function readTextOrNull(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8')
  } catch {
    return null
  }
}

async function readJsonOrNull(file: string): Promise<unknown> {
  const text = await readTextOrNull(file)
  if (!text) return null
  try {
    return JSON.parse(text.replace(/^\uFEFF/, '')) as unknown
  } catch {
    return null
  }
}

function pointsToOldKiokuRepo(value: unknown): boolean {
  if (!value) return false
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  return text.includes('lonelyman0108/kioku') && !text.includes('kioku-plugins')
}

function collectLegacyMarketplaces(data: unknown): string[] {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return []
  const out: string[] = []
  for (const [name, entry] of Object.entries(data as Record<string, unknown>)) {
    if (pointsToOldKiokuRepo(entry)) out.push(name)
  }
  return out
}

function collectInstallPaths(data: unknown): string[] {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return []
  const record = data as Record<string, unknown>
  const container =
    record.plugins && typeof record.plugins === 'object' && !Array.isArray(record.plugins)
      ? (record.plugins as Record<string, unknown>)
      : record
  const paths: string[] = []
  for (const [id, value] of Object.entries(container)) {
    if (!id.toLowerCase().startsWith('kioku@')) continue
    const items = Array.isArray(value) ? value : [value]
    for (const item of items) {
      if (item && typeof item === 'object') {
        const p = (item as { installPath?: unknown }).installPath
        if (typeof p === 'string' && p) paths.push(p)
      }
    }
  }
  return paths
}

function isLegacyOpencodeEntry(entry: unknown): entry is string {
  if (typeof entry !== 'string') return false
  if (pointsToOldKiokuRepo(entry)) return true
  return /^@kioku-memory\/plugin-opencode@0\.(?:[0-4](?:\.|$|-)|5(?:\.0(?:$|-)|$|-))/.test(
    entry.trim(),
  )
}

async function hasLegacyLifecycle(dir: string): Promise<boolean> {
  const lifecycle = await readTextOrNull(join(dir, 'lib', 'lifecycle.mjs'))
  return lifecycle !== null && !lifecycle.includes('deviceKeyOf')
}

// 最后一个旧代架构前发到 npm 的公开版本是 0.5.0；已安装目录优先按代码特征（deviceKeyOf）区分代际，
// 仅在缺少 lifecycle.mjs 时才按版本号 < 0.5.1 兜底，避免误判本地构建或 0.5.1-edge.* 预览版
async function isLegacyNpmPluginDir(dir: string): Promise<boolean> {
  const lifecycle = await readTextOrNull(join(dir, 'lib', 'lifecycle.mjs'))
  if (lifecycle !== null) return !lifecycle.includes('deviceKeyOf')
  const pkgJson = (await readJsonOrNull(join(dir, 'package.json'))) as { version?: unknown } | null
  if (typeof pkgJson?.version !== 'string') return false
  const cmp = compareSemver(pkgJson.version, '0.5.0')
  return cmp !== null && cmp <= 0
}

async function detectOpencodeLegacy(
  env: Env,
  cwd: string,
  locale: Locale,
): Promise<{ legacySource: string | null; outdatedPlugin: string | null }> {
  const tr = tFor(locale)
  let legacySource: string | null = null
  let hasUnpinned = false
  for (const file of [join(opencodeHome(env), 'opencode.json'), join(cwd, 'opencode.json')]) {
    const { settings } = await readSettings(file, locale).catch(() => ({ settings: undefined }))
    const list = Array.isArray(settings?.plugin) ? settings.plugin : []
    const found = list.find(isLegacyOpencodeEntry)
    if (found && !legacySource) {
      legacySource = tr('common.legacy.opencodeSource', { entry: plain(found) })
    }
    if (list.some((entry) => typeof entry === 'string' && entry.trim() === OPENCODE_PLUGIN)) {
      hasUnpinned = true
    }
  }
  let outdatedPlugin: string | null = null
  if (hasUnpinned) {
    const roots = [opencodeHome(env), cwd]
    const cacheBase =
      env.XDG_CACHE_HOME || (hasExplicitOrHostHome(env) ? join(userHomeOf(env), '.cache') : null)
    if (cacheBase) roots.push(join(cacheBase, 'opencode'))
    for (const root of roots) {
      const pkgDir = join(root, 'node_modules', '@kioku-memory', 'plugin-opencode')
      if (await isLegacyNpmPluginDir(pkgDir)) {
        outdatedPlugin = tr('common.legacy.opencodeOutdated')
        break
      }
    }
  }
  return { legacySource, outdatedPlugin }
}

async function detectDshLegacy(
  env: Env,
  locale: Locale,
): Promise<{ legacySource: string | null; outdatedPlugin: string | null }> {
  const tr = tFor(locale)
  let legacySource: string | null = null
  let outdatedPlugin: string | null = null
  const profilesRoot = join(dshHome(env), 'profiles')
  const names = await readdir(profilesRoot).catch(() => [] as string[])
  for (const name of names.sort()) {
    const profileDir = join(profilesRoot, name)
    const pkg = (await readJsonOrNull(join(profileDir, 'package.json'))) as {
      dependencies?: Record<string, unknown>
    } | null
    const deps = pkg?.dependencies ?? {}
    for (const [depName, depSpec] of Object.entries(deps)) {
      if (
        (depName.includes('kioku') || pointsToOldKiokuRepo(depSpec)) &&
        pointsToOldKiokuRepo(depSpec)
      ) {
        legacySource = tr('common.legacy.dshSource', { spec: plain(depSpec) })
        break
      }
    }
    const pluginDir = join(profileDir, 'node_modules', 'kioku-plugins', 'plugins', 'dsh')
    if (await hasLegacyLifecycle(pluginDir)) {
      outdatedPlugin = tr('common.legacy.dshOutdated')
    }
  }
  return { legacySource, outdatedPlugin }
}

async function detectPiLegacy(
  env: Env,
  cwd: string,
  locale: Locale,
): Promise<{ source: string | null; packages: string[] }> {
  const tr = tFor(locale)
  const packages: string[] = []
  for (const file of [join(piHome(env), 'settings.json'), join(cwd, '.pi', 'settings.json')]) {
    const { settings } = await readSettings(file, locale).catch(() => ({ settings: undefined }))
    const list = Array.isArray(settings?.packages) ? settings.packages : []
    for (const entry of list) {
      const src = typeof entry === 'string' ? entry : (entry as { source?: unknown } | null)?.source
      if (typeof src === 'string' && pointsToOldKiokuRepo(src)) packages.push(src)
    }
  }
  return {
    source: packages.length ? tr('common.legacy.piSource', { pkg: plain(packages[0]!) }) : null,
    packages,
  }
}

async function hasLegacyToolsInCache(
  id: string,
  env: Env,
): Promise<{ exists: boolean; legacy: boolean }> {
  const file = toolCacheFile(id, env)
  const st = await lstat(file).catch(() => null)
  if (!st?.isFile()) return { exists: false, legacy: false }
  const data = (await readJsonOrNull(file)) as { tools?: Array<{ name?: unknown }> } | null
  const legacy =
    Array.isArray(data?.tools) &&
    data.tools.some((t) => typeof t?.name === 'string' && LEGACY_TOOL_NAMES.has(t.name))
  return { exists: true, legacy }
}

async function collectLegacyCodexTomlMarketplaces(cfgPath: string): Promise<string[]> {
  const text = await readTextOrNull(cfgPath)
  if (!text) return []
  const lines = text.split(/\r?\n/)
  const out: string[] = []
  let currentName: string | null = null
  let currentLines: string[] = []
  let depth = 0

  const flush = () => {
    if (currentName && pointsToOldKiokuRepo(currentLines.join('\n'))) {
      out.push(currentName)
    }
    currentName = null
    currentLines = []
  }

  for (const line of lines) {
    const header = depth === 0 ? headerOf(line) : null
    if (header !== null) {
      flush()
      const match = /^marketplaces\.(.+)$/.exec(header)
      if (match) {
        currentName = match[1].replace(/^["']|["']$/g, '')
        currentLines = [line]
      }
      continue
    }
    depth = Math.max(0, depth + bracketDelta(line))
    if (currentName) currentLines.push(line)
  }
  flush()
  return out
}

async function hasLegacyCodexCachedKioku(
  cacheRoot: string,
  depth = 0,
  inKioku = false,
): Promise<boolean> {
  if (depth > 4) return false
  const entries = await readdir(cacheRoot).catch(() => [] as string[])
  for (const name of entries) {
    const full = join(cacheRoot, name)
    const st = await lstat(full).catch(() => null)
    if (!st?.isDirectory()) continue
    const underKioku = inKioku || name.toLowerCase().includes('kioku')
    if (underKioku && (await hasLegacyLifecycle(full))) {
      return true
    }
    if (await hasLegacyCodexCachedKioku(full, depth + 1, underKioku)) return true
  }
  return false
}

// 扫描单个平台上是否存在重构之前的插件、旧市场来源或旧工具清单缓存
export async function detectLegacyPlugin(
  id: string,
  { env, cwd = process.cwd() }: { env: Env; cwd?: string },
): Promise<LegacyPluginFindings> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  let legacySource: string | null = null
  let outdatedPlugin: string | null = null
  let manualInstallDir: string | undefined
  let legacyMarketplaces: string[] | undefined
  let legacyPiPackages: string[] | undefined

  if (id === 'claude-code') {
    const markets = await readJsonOrNull(
      join(claudeHome(env), 'plugins', 'known_marketplaces.json'),
    )
    const found = collectLegacyMarketplaces(markets)
    if (found.length) {
      legacyMarketplaces = found
      legacySource = tr('common.legacy.oldMarketplace')
    }
    const installed = await readJsonOrNull(
      join(claudeHome(env), 'plugins', 'installed_plugins.json'),
    )
    for (const installPath of collectInstallPaths(installed)) {
      const lifecycle = await readTextOrNull(join(installPath, 'lib', 'lifecycle.mjs'))
      if (lifecycle !== null && !lifecycle.includes('deviceKeyOf')) {
        outdatedPlugin = tr('common.legacy.claudeOutdated')
        break
      }
    }
  } else if (id === 'codex') {
    const home = codexHome(env)
    const markets = await readJsonOrNull(join(home, 'plugins', 'known_marketplaces.json'))
    const foundSet = new Set<string>(collectLegacyMarketplaces(markets))
    for (const name of await collectLegacyCodexTomlMarketplaces(join(home, 'config.toml'))) {
      foundSet.add(name)
    }
    if (hasExplicitOrHostHome(env)) {
      const agentMarket = (await readJsonOrNull(
        join(userHomeOf(env), '.agents', 'plugins', 'marketplace.json'),
      )) as { name?: unknown } | null
      if (agentMarket && pointsToOldKiokuRepo(agentMarket)) {
        foundSet.add(
          typeof agentMarket.name === 'string' && agentMarket.name ? agentMarket.name : 'kioku',
        )
      }
    }
    const found = [...foundSet]
    if (found.length) {
      legacyMarketplaces = found
      legacySource = tr('common.legacy.oldMarketplace')
    }
    const installed = await readJsonOrNull(join(home, 'plugins', 'installed_plugins.json'))
    for (const installPath of collectInstallPaths(installed)) {
      if (await hasLegacyLifecycle(installPath)) {
        outdatedPlugin = tr('common.legacy.codexOutdated')
        break
      }
    }
    if (!outdatedPlugin && (await hasLegacyCodexCachedKioku(join(home, 'plugins', 'cache')))) {
      outdatedPlugin = tr('common.legacy.codexOutdated')
    }
  } else if (id === 'opencode') {
    const opencodeFound = await detectOpencodeLegacy(env, cwd, locale)
    legacySource = opencodeFound.legacySource
    outdatedPlugin = opencodeFound.outdatedPlugin
  } else if (id === 'pi') {
    const piFound = await detectPiLegacy(env, cwd, locale)
    legacySource = piFound.source
    if (piFound.packages.length) legacyPiPackages = piFound.packages
    if (await hasLegacyLifecycle(join(piHome(env), 'extensions', 'kioku'))) {
      outdatedPlugin = tr('common.legacy.piOutdated')
    }
  } else if (id === 'dsh') {
    const dshFound = await detectDshLegacy(env, locale)
    legacySource = dshFound.legacySource
    outdatedPlugin = dshFound.outdatedPlugin
  } else if (id === 'agy') {
    const targetDir = join(agyHome(env), 'plugins', 'kioku')
    const st = await lstat(targetDir).catch(() => null)
    if (st?.isDirectory()) {
      const marker = (await readJsonOrNull(join(targetDir, '.kioku-managed.json'))) as {
        managedBy?: unknown
        version?: unknown
      } | null
      const managed = marker?.managedBy === '@kioku-memory/cli'
      if (!managed) manualInstallDir = targetDir
      const lifecycle = await readTextOrNull(join(targetDir, 'lib', 'lifecycle.mjs'))
      if (lifecycle !== null && !lifecycle.includes('deviceKeyOf')) {
        outdatedPlugin = tr('common.legacy.agyOutdated')
      } else if (
        managed &&
        typeof marker?.version === 'string' &&
        (compareSemver(marker.version, CLI_VERSION) ?? 0) < 0
      ) {
        outdatedPlugin = tr('common.legacy.agyVersionOutdated', { version: plain(marker.version) })
      }
    }
  } else if (id === 'omp') {
    const targetDir = join(await resolveOmpHome(env, cwd), 'extensions', 'kioku')
    const st = await lstat(targetDir).catch(() => null)
    if (st?.isDirectory()) {
      const marker = (await readJsonOrNull(join(targetDir, '.kioku-managed.json'))) as {
        managedBy?: unknown
        version?: unknown
      } | null
      const managed = marker?.managedBy === '@kioku-memory/cli'
      if (!managed) manualInstallDir = targetDir
      const lifecycle = await readTextOrNull(join(targetDir, 'lib', 'lifecycle.mjs'))
      if (lifecycle !== null && !lifecycle.includes('deviceKeyOf')) {
        outdatedPlugin = tr('common.legacy.ompOutdated')
      } else if (
        managed &&
        typeof marker?.version === 'string' &&
        (compareSemver(marker.version, CLI_VERSION) ?? 0) < 0
      ) {
        outdatedPlugin = tr('common.legacy.ompVersionOutdated', { version: plain(marker.version) })
      }
    }
  } else if (id === 'gemini') {
    const lifecycle = await readTextOrNull(
      join(geminiHome(env), 'extensions', 'kioku', 'lib', 'lifecycle.mjs'),
    )
    if (lifecycle !== null && !lifecycle.includes('deviceKeyOf')) {
      outdatedPlugin = tr('common.legacy.geminiOutdated')
    }
  } else if (id === 'hermes') {
    const bridge = await readTextOrNull(
      join(hermesHome(env), 'plugins', 'kioku', 'kioku_bridge.py'),
    )
    if (bridge !== null && !bridge.includes('deviceKey')) {
      outdatedPlugin = tr('common.legacy.hermesOutdated')
    }
  } else if (id === 'openclaw') {
    const clawExt = join(openclawHome(env), 'extensions', 'kioku')
    if (await isLegacyNpmPluginDir(clawExt)) {
      outdatedPlugin = tr('common.legacy.openclawOutdated')
    }
  } else if (id === 'zcode') {
    if (await zcodePluginActive(env)) {
      const targetDir = join(profileDir(env), 'plugins', 'zcode')
      const marker = (await readJsonOrNull(join(targetDir, '.kioku-managed.json'))) as {
        managedBy?: unknown
        version?: unknown
      } | null
      if (
        marker?.managedBy === '@kioku-memory/cli' &&
        typeof marker.version === 'string' &&
        (compareSemver(marker.version, CLI_VERSION) ?? 0) < 0
      ) {
        outdatedPlugin = tr('common.legacy.zcodeVersionOutdated', {
          version: plain(marker.version),
        })
      }
    }
  }

  const cache = await hasLegacyToolsInCache(id, env)
  if (id === 'openclaw' && cache.legacy) {
    outdatedPlugin = tr('common.legacy.openclawStaleCache')
  } else if (id === 'omp' && cache.legacy && !outdatedPlugin) {
    outdatedPlugin = tr('common.legacy.ompStaleCache')
  }

  return {
    legacySource,
    outdatedPlugin,
    staleToolCache: cache.legacy,
    ...(manualInstallDir ? { manualInstallDir } : {}),
    ...(legacyMarketplaces ? { legacyMarketplaces } : {}),
    ...(legacyPiPackages ? { legacyPiPackages } : {}),
  }
}

export async function toolCacheExists(id: string, env: Env): Promise<boolean> {
  return Boolean((await lstat(toolCacheFile(id, env)).catch(() => null))?.isFile())
}

export interface LegacyRemovalResult {
  removed: boolean
  notes: string[]
  manualCommands: string[]
}

// 卸载旧版插件市场来源或旧插件条目
export async function removeLegacySource(
  id: string,
  findings: LegacyPluginFindings,
  { env, cwd = process.cwd() }: { env: Env; cwd?: string },
): Promise<LegacyRemovalResult> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const notes: string[] = []
  const manualCommands: string[] = []
  let removed = false

  if (id === 'claude-code' && findings.legacySource) {
    const bin = resolvePlatformCommand('claude-code', env) ?? 'claude'
    const marketplaces = findings.legacyMarketplaces?.length
      ? findings.legacyMarketplaces
      : ['kioku']
    if (hasCommand(bin, env)) {
      await capture(bin, ['plugin', 'uninstall', 'kioku@kioku'], env, { timeout: 30_000 })
      let allOk = true
      for (const m of marketplaces) {
        const res = await capture(bin, ['plugin', 'marketplace', 'remove', m], env, {
          timeout: 30_000,
        })
        if (!res.ok) allOk = false
      }
      if (allOk) {
        removed = true
        notes.push(
          tr('common.legacy.claudeRemoved', {
            names: marketplaces.map((m) => plain(m)).join(sep),
          }),
        )
      } else {
        manualCommands.push(...marketplaces.map((m) => `/plugin marketplace remove ${plain(m)}`))
        notes.push(tr('common.legacy.claudeRemoveFailed'))
      }
    } else {
      manualCommands.push('/plugin uninstall kioku@kioku', '/plugin marketplace remove kioku')
      notes.push(tr('common.legacy.claudeNoCmd'))
    }
  } else if (id === 'codex' && findings.legacySource) {
    const bin = resolvePlatformCommand('codex', env) ?? 'codex'
    const displayCmd = formatPlatformCmd('codex', env)
    const marketplaces = findings.legacyMarketplaces?.length
      ? findings.legacyMarketplaces
      : ['kioku']
    if (hasCommand(bin, env)) {
      let allOk = true
      for (const m of marketplaces) {
        const res = await capture(bin, ['plugin', 'marketplace', 'remove', m], env, {
          timeout: 30_000,
        })
        if (!res.ok) allOk = false
      }
      if (allOk) {
        removed = true
        notes.push(
          tr('common.legacy.codexRemoved', { names: marketplaces.map((m) => plain(m)).join(sep) }),
        )
      } else {
        manualCommands.push(
          ...marketplaces.map((m) => `${displayCmd} plugin marketplace remove ${plain(m)}`),
        )
        notes.push(tr('common.legacy.codexRemoveFailed'))
      }
    } else {
      manualCommands.push(
        ...marketplaces.map((m) => `${displayCmd} plugin marketplace remove ${plain(m)}`),
      )
      notes.push(tr('common.legacy.codexNoCmd'))
    }
  } else if (id === 'opencode' && findings.legacySource) {
    for (const file of [join(opencodeHome(env), 'opencode.json'), join(cwd, 'opencode.json')]) {
      const loaded = await readSettings(file, locale).catch(() => null)
      if (!loaded || loaded.text === null || !Array.isArray(loaded.settings.plugin)) continue
      if (!loaded.settings.plugin.some(isLegacyOpencodeEntry)) continue
      const replaced = loaded.settings.plugin.map((entry) =>
        isLegacyOpencodeEntry(entry) ? OPENCODE_PLUGIN : entry,
      )
      const deduped = [...new Set(replaced)]
      await safeWrite(
        file,
        serialize({ ...loaded.settings, plugin: deduped }, loaded.text),
        loaded.text,
        { backup: !hasInlineSecret(loaded.text), locale },
      )
      removed = true
      notes.push(
        tr('common.legacy.opencodeReplaced', { file: plain(file), plugin: OPENCODE_PLUGIN }),
      )
    }
  } else if (id === 'pi' && findings.legacyPiPackages?.length) {
    const bin = resolvePlatformCommand('pi', env) ?? 'pi'
    if (hasCommand(bin, env)) {
      let allOk = true
      for (const pkg of findings.legacyPiPackages) {
        const res = await capture(bin, ['remove', pkg], env, { timeout: 30_000 })
        if (!res.ok) allOk = false
      }
      if (allOk) {
        removed = true
        notes.push(tr('common.legacy.piRemoved'))
      } else {
        manualCommands.push(...findings.legacyPiPackages.map((pkg) => `pi remove ${plain(pkg)}`))
        notes.push(tr('common.legacy.piRemoveFailed'))
      }
    } else {
      manualCommands.push(...findings.legacyPiPackages.map((pkg) => `pi remove ${plain(pkg)}`))
      notes.push(tr('common.legacy.piNoCmd'))
    }
  }

  return { removed, notes, manualCommands }
}

export async function clearLegacyToolCache(id: string, env: Env): Promise<boolean> {
  if (!(await toolCacheExists(id, env))) return false
  await removeToolCache(id, env)
  return true
}
