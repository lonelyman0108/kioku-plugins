// 版本号解析、预发布比较、服务端构建展示与各平台已装插件版本读取（omp 复用进程内缓存的 omp config path）

import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

import { agyHome } from './agy.ts'
import { claudeHome } from './claudeCode.ts'
import { codexHome } from './codex.ts'
import { plain, profileDir } from './core.ts'
import { hasExplicitOrHostHome, userHomeOf } from './detection.ts'
import { dshHome } from './dsh.ts'
import { geminiHome } from './gemini.ts'
import { hermesHome } from './hermes.ts'
import { resolveOmpHome } from './omp.ts'
import { openclawHome } from './openclaw.ts'
import { opencodeAllConfigFiles, opencodeHome, stripJsonc } from './opencode.ts'
import { piHome } from './pi.ts'
import type { Env } from './types.ts'
import { zcodeHome } from './zcode.ts'

export const COMMIT_SHA_RE = /^[0-9a-f]{7,40}$/i

const SEMVER_RE =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/i
const NUMERIC_ID_RE = /^\d+$/
const MANAGED_MARKER = '.kioku-managed.json'
const MANAGED_BY = '@kioku-memory/cli'

export const BUNDLED_PLATFORMS: ReadonlySet<string> = new Set(['agy', 'gemini', 'zcode', 'omp'])
export const GITHUB_REPO_PLATFORMS: ReadonlySet<string> = new Set([
  'claude-code',
  'codex',
  'pi',
  'hermes',
  'dsh',
])
export const NPM_PLUGIN_PLATFORMS: ReadonlySet<string> = new Set(['openclaw', 'opencode'])

export interface ParsedSemver {
  major: bigint
  minor: bigint
  patch: bigint
  prerelease: string[]
  build: string | null
  normalized: string
}

export type PluginUpdateStatus = 'up-to-date' | 'outdated' | 'ahead' | 'unknown'

export interface PluginUpdateComparison {
  status: PluginUpdateStatus
  installed: string | null
  target: string | null
  requiresCliUpgrade: boolean
  canUpgradeWithCurrentCli: boolean
}

export interface ComparePluginUpdateOptions {
  platformId?: string
  cliVersion?: string
  bundled?: boolean
}

export interface CliUpdateComparison {
  status: PluginUpdateStatus
  current: string | null
  target: string | null
  channel: 'latest' | 'edge' | null
}

export interface OpencodePluginVersionInfo {
  version: string | null
  pinnedVersion: string | null
  cachedVersion: string | null
  configured: boolean
  source: 'pinned' | 'cache' | null
}

export function readCliVersion(): string {
  try {
    const raw = readFileSync(new URL('../package.json', import.meta.url), 'utf8')
    const parsed = JSON.parse(raw) as { version?: unknown }
    return typeof parsed.version === 'string' && parsed.version.trim()
      ? parsed.version.trim()
      : 'unknown'
  } catch {
    return 'unknown'
  }
}

export const CLI_VERSION = readCliVersion()

export function parseSemver(value: string): ParsedSemver | null {
  const trimmed = value.trim()
  const match = SEMVER_RE.exec(trimmed)
  if (!match) return null
  const [, maj, min, pat, pre, build] = match
  const prerelease = pre ? pre.split('.') : []
  const normalized = `${maj}.${min}.${pat}${pre ? `-${pre}` : ''}${build ? `+${build}` : ''}`
  return {
    major: BigInt(maj),
    minor: BigInt(min),
    patch: BigInt(pat),
    prerelease,
    build: build ?? null,
    normalized,
  }
}

function compareBigInt(a: bigint, b: bigint): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0
}

function comparePrereleaseIds(a: string[], b: string[]): -1 | 0 | 1 {
  if (a.length === 0 && b.length === 0) return 0
  // 正式版优先级高于同基线预发布版
  if (a.length === 0) return 1
  if (b.length === 0) return -1
  const len = Math.min(a.length, b.length)
  for (let i = 0; i < len; i++) {
    const ia = a[i]
    const ib = b[i]
    if (ia === ib) continue
    const na = NUMERIC_ID_RE.test(ia)
    const nb = NUMERIC_ID_RE.test(ib)
    if (na && nb) {
      const diff = compareBigInt(BigInt(ia), BigInt(ib))
      if (diff !== 0) return diff
      continue
    }
    if (na !== nb) return na ? -1 : 1
    return ia < ib ? -1 : 1
  }
  return a.length < b.length ? -1 : a.length > b.length ? 1 : 0
}

// 按 SemVer 2.0.0 规则比较版本号（含预发布后缀，忽略构建元数据）；任一输入非法时返回 null
export function compareSemver(a: string, b: string): -1 | 0 | 1 | null {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  if (!pa || !pb) return null
  const majorDiff = compareBigInt(pa.major, pb.major)
  if (majorDiff !== 0) return majorDiff
  const minorDiff = compareBigInt(pa.minor, pb.minor)
  if (minorDiff !== 0) return minorDiff
  const patchDiff = compareBigInt(pa.patch, pb.patch)
  if (patchDiff !== 0) return patchDiff
  return comparePrereleaseIds(pa.prerelease, pb.prerelease)
}

export function isEdgeVersion(version: string): boolean {
  const trimmed = version.trim()
  if (!trimmed) return false
  if (trimmed.toLowerCase() === 'edge') return true
  const parsed = parseSemver(trimmed)
  return parsed?.prerelease[0]?.toLowerCase() === 'edge'
}

// 简单判断当前 CLI 是否直接从仓库源码运行（src/index.ts 或位于含 .git 与 pnpm-workspace.yaml 的仓库内）
export function isDevCliRuntime(argv1: string | undefined = process.argv[1]): boolean {
  if (!argv1 || !argv1.trim()) return false
  let resolved: string
  try {
    resolved = realpathSync(argv1)
  } catch {
    resolved = resolve(argv1)
  }
  if (/[\\/]src[\\/]index\.ts$/i.test(resolved)) return true
  if (/[\\/]node_modules[\\/]/i.test(resolved)) return false
  let dir = dirname(resolved)
  for (let i = 0; i < 4; i++) {
    if (existsSync(join(dir, '.git')) && existsSync(join(dir, 'pnpm-workspace.yaml'))) {
      return true
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return false
}

// 格式化服务端构建版本：semver 补 v，edge/dev 规范小写，裸提交或带 -dirty 的提交缩为 7 位；非紧凑模式（以及 edge 紧凑模式）附 7 位短 commit 且不重复拼接
const DIRTY_SHA_RE = /^([0-9a-f]{7,40})-dirty$/i

export function formatServerBuild(
  version: string,
  commit?: string | null,
  compact = false,
): string {
  const raw = plain(version).trim()
  if (!raw) return ''
  const trimmedCommit = typeof commit === 'string' ? plain(commit).trim() : ''
  const short = COMMIT_SHA_RE.test(trimmedCommit) ? trimmedCommit.slice(0, 7).toLowerCase() : null
  const lower = raw.toLowerCase()
  const dirtySha = DIRTY_SHA_RE.exec(raw)
  const label = SEMVER_RE.test(raw)
    ? `v${raw.replace(/^v/i, '')}`
    : lower === 'edge' || lower === 'dev'
      ? lower
      : dirtySha
        ? `${dirtySha[1].slice(0, 7).toLowerCase()}-dirty`
        : COMMIT_SHA_RE.test(raw)
          ? raw.slice(0, 7).toLowerCase()
          : raw
  if (!short || label.toLowerCase().includes(short)) return label
  if (compact && label !== 'edge') return label
  return `${label} (${short})`
}

function cleanVersion(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const sanitized = plain(value).trim()
  const parsed = parseSemver(sanitized)
  return parsed ? parsed.normalized : null
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

async function readTextOrNull(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8')
  } catch {
    return null
  }
}

async function readJsonOrNull(file: string): Promise<unknown> {
  const raw = await readTextOrNull(file)
  if (!raw) return null
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, '')) as unknown
  } catch {
    return null
  }
}

async function readJsoncOrNull(file: string): Promise<unknown> {
  const raw = await readTextOrNull(file)
  if (!raw) return null
  const stripped = file.toLowerCase().endsWith('.jsonc')
    ? stripJsonc(raw)
    : raw.replace(/^\uFEFF/, '')
  if (!stripped.trim()) return null
  try {
    return JSON.parse(stripped) as unknown
  } catch {
    return null
  }
}

async function readJsonVersion(file: string): Promise<string | null> {
  const data = await readJsonOrNull(file)
  return isPlainObject(data) ? cleanVersion(data.version) : null
}

async function readManagedVersion(dir: string): Promise<string | null> {
  const data = await readJsonOrNull(join(dir, MANAGED_MARKER))
  if (!isPlainObject(data) || data.managedBy !== MANAGED_BY) return null
  return cleanVersion(data.version)
}

function pickByOrder(versions: string[], wantOldest: boolean): string | null {
  let best: string | null = null
  for (const v of versions) {
    if (!best) {
      best = v
      continue
    }
    const cmp = compareSemver(v, best)
    if (cmp === null) continue
    if (wantOldest ? cmp < 0 : cmp > 0) best = v
  }
  return best
}

function pickOldestVersion(versions: string[]): string | null {
  return pickByOrder(versions, true)
}

function pickNewestVersion(versions: string[]): string | null {
  return pickByOrder(versions, false)
}

interface InstalledPluginRecord {
  version: string | null
  installPath: string | null
  enabled: boolean
}

function collectInstalledPluginRecords(data: unknown): InstalledPluginRecord[] {
  if (!isPlainObject(data)) return []
  const container = isPlainObject(data.plugins) ? data.plugins : data
  const out: InstalledPluginRecord[] = []
  for (const [id, value] of Object.entries(container)) {
    if (!id.toLowerCase().startsWith('kioku@')) continue
    const items = Array.isArray(value) ? value : [value]
    for (const item of items) {
      if (!isPlainObject(item)) continue
      const installPath =
        typeof item.installPath === 'string' && item.installPath.trim()
          ? item.installPath.trim()
          : null
      out.push({
        version: cleanVersion(item.version),
        installPath,
        enabled: item.enabled !== false,
      })
    }
  }
  const active = out.filter((r) => r.enabled)
  return active.length ? active : []
}

async function readCodexCachedVersions(
  cacheRoot: string,
  depth = 0,
  inKioku = false,
): Promise<string[]> {
  if (depth > 4) return []
  const entries = await readdir(cacheRoot).catch(() => [] as string[])
  const found: string[] = []
  for (const name of entries) {
    const full = join(cacheRoot, name)
    const st = await lstat(full).catch(() => null)
    if (!st?.isDirectory()) continue
    const underKioku = inKioku || name.toLowerCase().includes('kioku')
    if (underKioku) {
      const ver = await readJsonVersion(join(full, '.codex-plugin', 'plugin.json'))
      if (ver) found.push(ver)
    }
    found.push(...(await readCodexCachedVersions(full, depth + 1, underKioku)))
  }
  return found
}

function hasEnabledKiokuInZcodeConfig(data: unknown): boolean {
  if (!isPlainObject(data)) return false
  const maps: Record<string, unknown>[] = []
  if (isPlainObject(data.plugins) && isPlainObject(data.plugins.enabledPlugins)) {
    maps.push(data.plugins.enabledPlugins)
  }
  if (isPlainObject(data.enabledPlugins)) {
    maps.push(data.enabledPlugins)
  }
  return maps.some((map) =>
    Object.entries(map).some(([id, on]) => id.toLowerCase().startsWith('kioku@') && on === true),
  )
}

function parseYamlTopLevelVersion(text: string): string | null {
  for (const line of text.split(/\r?\n/)) {
    const match = /^version[ \t]*:[ \t]*(.*)$/.exec(line)
    if (!match) continue
    const raw = match[1].trim()
    const quoted = /^(["'])(.*)\1(?:\s+#.*)?$/.exec(raw)
    const scalar = quoted ? quoted[2] : raw.replace(/\s+#.*$/, '').trim()
    return cleanVersion(scalar)
  }
  return null
}

function resolveLocalPiSource(source: string, baseDir: string, env: Env): string | null {
  const trimmed = source.trim()
  if (!trimmed || /^(?:git:|https?:|npm:|ssh:)/i.test(trimmed)) return null
  if (trimmed === '~' || /^~[/\\]/.test(trimmed)) {
    const home = userHomeOf(env)
    return resolve(trimmed === '~' ? home : trimmed.replace(/^~(?=[/\\])/, home))
  }
  if (trimmed.startsWith('.') || trimmed.startsWith('/') || /^[A-Za-z]:[/\\]/.test(trimmed)) {
    return resolve(baseDir, trimmed)
  }
  return null
}

export async function readOpencodePluginVersionInfo({
  env = process.env,
  cwd = process.cwd(),
}: { env?: Env; cwd?: string } = {}): Promise<OpencodePluginVersionInfo> {
  const pinnedVersions: string[] = []
  let configured = false
  for (const file of opencodeAllConfigFiles(env, cwd)) {
    const data = await readJsoncOrNull(file)
    const list = isPlainObject(data) && Array.isArray(data.plugin) ? data.plugin : []
    for (const entry of list) {
      if (typeof entry !== 'string') continue
      const trimmed = entry.trim()
      if (trimmed.includes('plugin-opencode') || trimmed.includes('kioku-plugins')) {
        configured = true
      }
      const match = /^@kioku-memory\/plugin-opencode@(.+)$/.exec(trimmed)
      if (!match) continue
      const pinned = cleanVersion(match[1])
      if (pinned) pinnedVersions.push(pinned)
    }
  }
  const pinnedVersion = pickOldestVersion(pinnedVersions)

  const roots = [opencodeHome(env), cwd]
  const cacheBase =
    env.XDG_CACHE_HOME || (hasExplicitOrHostHome(env) ? join(userHomeOf(env), '.cache') : null)
  if (cacheBase) roots.push(join(cacheBase, 'opencode'))

  let cachedVersion: string | null = null
  for (const root of roots) {
    const ver = await readJsonVersion(
      join(root, 'node_modules', '@kioku-memory', 'plugin-opencode', 'package.json'),
    )
    if (ver) {
      cachedVersion = ver
      break
    }
  }

  if (pinnedVersion && cachedVersion) {
    const cmp = compareSemver(pinnedVersion, cachedVersion)
    if (cmp !== null && cmp <= 0) {
      return {
        version: pinnedVersion,
        pinnedVersion,
        cachedVersion,
        configured,
        source: 'pinned',
      }
    }
    return {
      version: cachedVersion,
      pinnedVersion,
      cachedVersion,
      configured,
      source: 'cache',
    }
  }
  if (pinnedVersion) {
    return {
      version: pinnedVersion,
      pinnedVersion,
      cachedVersion: null,
      configured,
      source: 'pinned',
    }
  }
  if (cachedVersion) {
    return {
      version: cachedVersion,
      pinnedVersion: null,
      cachedVersion,
      configured,
      source: 'cache',
    }
  }
  return { version: null, pinnedVersion: null, cachedVersion: null, configured, source: null }
}

// 纯文件读取指定平台当前已安装的 Kioku 插件版本（不启动子进程，读不到时返回 null 防误报）
export async function readInstalledPluginVersion(
  platformId: string,
  { env = process.env, cwd = process.cwd() }: { env?: Env; cwd?: string } = {},
): Promise<string | null> {
  if (platformId === 'agy') {
    for (const dir of [
      join(agyHome(env), 'plugins', 'kioku'),
      join(cwd, '.agents', 'plugins', 'kioku'),
    ]) {
      const managed = await readManagedVersion(dir)
      if (managed) return managed
      const manifest = await readJsonVersion(join(dir, 'plugin.json'))
      if (manifest) return manifest
    }
    return null
  }

  if (platformId === 'omp') {
    const home = await resolveOmpHome(env, cwd)
    for (const dir of [
      join(home, 'extensions', 'kioku'),
      join(cwd, '.omp', 'extensions', 'kioku'),
    ]) {
      const managed = await readManagedVersion(dir)
      if (managed) return managed
      const manifest = await readJsonVersion(join(dir, 'package.json'))
      if (manifest) return manifest
    }
    return null
  }

  if (platformId === 'gemini') {
    for (const dir of [
      join(geminiHome(env), 'extensions', 'kioku'),
      join(cwd, '.gemini', 'extensions', 'kioku'),
    ]) {
      const resolved = await realpath(dir).catch(() => dir)
      const extManifest = join(resolved, 'gemini-extension.json')
      if (!(await stat(extManifest).catch(() => null))?.isFile()) continue
      const managed = await readManagedVersion(resolved)
      if (managed) return managed
      const manifest = await readJsonVersion(extManifest)
      if (manifest) return manifest
    }
    return null
  }

  if (platformId === 'zcode') {
    const home = zcodeHome(env)
    const installedData = await readJsonOrNull(
      join(home, 'cli', 'plugins', 'installed_plugins.json'),
    )
    const records = collectInstalledPluginRecords(installedData)
    const installedVersions: string[] = []
    for (const rec of records) {
      let ver: string | null = null
      if (rec.installPath) {
        ver =
          (await readManagedVersion(rec.installPath)) ??
          (await readJsonVersion(join(rec.installPath, '.zcode-plugin', 'plugin.json'))) ??
          (await readJsonVersion(join(rec.installPath, 'marketplace.json')))
      }
      ver ??= rec.version
      if (ver) installedVersions.push(ver)
    }
    if (installedVersions.length) return pickOldestVersion(installedVersions)

    const [cliCfg, v2Cfg] = await Promise.all([
      readJsonOrNull(join(home, 'cli', 'config.json')),
      readJsonOrNull(join(home, 'v2', 'config.json')), // lint-comments: allow
    ])
    const active =
      records.length > 0 ||
      hasEnabledKiokuInZcodeConfig(cliCfg) ||
      hasEnabledKiokuInZcodeConfig(v2Cfg)
    if (!active) return null

    const staging = join(profileDir(env), 'plugins', 'zcode')
    return (
      (await readManagedVersion(staging)) ??
      (await readJsonVersion(join(staging, '.zcode-plugin', 'plugin.json'))) ??
      (await readJsonVersion(join(staging, 'marketplace.json')))
    )
  }

  if (platformId === 'openclaw') {
    const home = openclawHome(env)
    const cfg = await readJsonOrNull(join(home, 'openclaw.json'))
    const plugins = isPlainObject(cfg) && isPlainObject(cfg.plugins) ? cfg.plugins : null
    const installRec =
      plugins && isPlainObject(plugins.installs) && isPlainObject(plugins.installs.kioku)
        ? plugins.installs.kioku
        : null
    const entryRec =
      plugins && isPlainObject(plugins.entries) && isPlainObject(plugins.entries.kioku)
        ? plugins.entries.kioku
        : null
    const candidateDirs: string[] = []
    for (const raw of [installRec?.installPath, entryRec?.installPath]) {
      if (typeof raw === 'string' && raw.trim() && !candidateDirs.includes(raw.trim())) {
        candidateDirs.push(raw.trim())
      }
    }
    const defaultExt = join(home, 'extensions', 'kioku')
    if (!candidateDirs.includes(defaultExt)) candidateDirs.push(defaultExt)
    for (const dir of candidateDirs) {
      const ver = await readJsonVersion(join(dir, 'package.json'))
      if (ver) return ver
    }
    return cleanVersion(installRec?.version)
  }

  if (platformId === 'opencode') {
    return (await readOpencodePluginVersionInfo({ env, cwd })).version
  }

  if (platformId === 'claude-code') {
    const installedData = await readJsonOrNull(
      join(claudeHome(env), 'plugins', 'installed_plugins.json'),
    )
    const versions: string[] = []
    for (const rec of collectInstalledPluginRecords(installedData)) {
      let ver: string | null = null
      if (rec.installPath) {
        ver =
          (await readJsonVersion(join(rec.installPath, '.claude-plugin', 'plugin.json'))) ??
          (await readJsonVersion(join(rec.installPath, 'package.json')))
      }
      ver ??= rec.version
      if (ver) versions.push(ver)
    }
    return pickOldestVersion(versions)
  }

  if (platformId === 'codex') {
    const home = codexHome(env)
    const installedData = await readJsonOrNull(join(home, 'plugins', 'installed_plugins.json'))
    const versions: string[] = []
    for (const rec of collectInstalledPluginRecords(installedData)) {
      let ver: string | null = null
      if (rec.installPath) {
        ver = await readJsonVersion(join(rec.installPath, '.codex-plugin', 'plugin.json'))
      }
      ver ??= rec.version
      if (ver) versions.push(ver)
    }
    if (versions.length) return pickOldestVersion(versions)
    const cached = await readCodexCachedVersions(join(home, 'plugins', 'cache'))
    return pickNewestVersion(cached)
  }

  if (platformId === 'pi') {
    const home = piHome(env)
    const versions: string[] = []
    const localDirs: string[] = []
    const settingsTargets: Array<[string, string]> = [
      [join(home, 'settings.json'), home],
      [join(cwd, '.pi', 'settings.json'), cwd],
    ]
    for (const [file, baseDir] of settingsTargets) {
      const data = await readJsonOrNull(file)
      const packages = isPlainObject(data) && Array.isArray(data.packages) ? data.packages : []
      for (const entry of packages) {
        const src =
          typeof entry === 'string'
            ? entry
            : isPlainObject(entry) && typeof entry.source === 'string'
              ? entry.source
              : null
        if (!src || !src.includes('kioku-plugins')) continue
        const tagMatch = /@([^@\s/#]+)$/.exec(src.trim())
        if (tagMatch) {
          const tagged = cleanVersion(tagMatch[1])
          if (tagged) versions.push(tagged)
        }
        const localDir = resolveLocalPiSource(src, baseDir, env)
        if (localDir) localDirs.push(localDir)
      }
    }
    const pkgCandidates = [
      ...localDirs.map((dir) => join(dir, 'plugins', 'pi', 'package.json')),
      join(
        home,
        'git',
        'github.com',
        'lonelyman0108',
        'kioku-plugins',
        'plugins',
        'pi',
        'package.json',
      ),
      join(
        cwd,
        '.pi',
        'git',
        'github.com',
        'lonelyman0108',
        'kioku-plugins',
        'plugins',
        'pi',
        'package.json',
      ),
      join(home, 'extensions', 'kioku', 'package.json'),
    ]
    for (const file of pkgCandidates) {
      const ver = await readJsonVersion(file)
      if (ver) versions.push(ver)
    }
    return pickOldestVersion(versions)
  }

  if (platformId === 'hermes') {
    const text = await readTextOrNull(join(hermesHome(env), 'plugins', 'kioku', 'plugin.yaml'))
    return text ? parseYamlTopLevelVersion(text) : null
  }

  if (platformId === 'dsh') {
    const profilesRoot = join(dshHome(env), 'profiles')
    const names = await readdir(profilesRoot).catch(() => [] as string[])
    const versions: string[] = []
    for (const name of names.sort()) {
      if (name.startsWith('.')) continue
      const pDir = join(profilesRoot, name)
      const st = await stat(pDir).catch(() => null)
      if (!st?.isDirectory()) continue
      const pkg = await readJsonOrNull(join(pDir, 'package.json'))
      const bundles =
        isPlainObject(pkg) && isPlainObject(pkg.dsh) && isPlainObject(pkg.dsh.profile)
          ? pkg.dsh.profile.bundles
          : undefined
      if (Array.isArray(bundles) && !bundles.includes('kioku-plugins')) continue
      const ver =
        (await readJsonVersion(
          join(pDir, 'node_modules', 'kioku-plugins', 'plugins', 'dsh', 'package.json'),
        )) ?? (await readJsonVersion(join(pDir, 'node_modules', 'kioku-plugins', 'package.json')))
      if (ver) versions.push(ver)
    }
    return pickOldestVersion(versions)
  }

  return null
}

// 比较插件已装版本与目标版本：
// - 内置托管平台（agy/gemini/zcode/omp）同时对比本地 CLI_VERSION 与远端目标版本，远端更新于 CLI 时标出 requiresCliUpgrade
// - GitHub 仓库型平台只按正式版 X.Y.Z 比对，不追 gitCommitSha，忽略预发布目标避免误报
export function comparePluginUpdate(
  installedVersion: string | null | undefined,
  targetVersion: string | null | undefined,
  options: ComparePluginUpdateOptions = {},
): PluginUpdateComparison {
  const installed = cleanVersion(installedVersion)
  const rawTarget = cleanVersion(targetVersion)
  const platformId = options.platformId
  const isBundled = options.bundled ?? (platformId ? BUNDLED_PLATFORMS.has(platformId) : false)
  const isGitHubRepo = platformId ? GITHUB_REPO_PLATFORMS.has(platformId) : false

  const parsedRawTarget = rawTarget ? parseSemver(rawTarget) : null
  const remoteTarget =
    isGitHubRepo && parsedRawTarget && parsedRawTarget.prerelease.length > 0 ? null : rawTarget

  if (isBundled) {
    const cliVer = cleanVersion(options.cliVersion ?? CLI_VERSION)
    const candidates = [cliVer, remoteTarget].filter((v): v is string => v !== null)
    const effectiveTarget = pickNewestVersion(candidates)
    const remoteAheadOfCli = Boolean(
      cliVer && remoteTarget && (compareSemver(cliVer, remoteTarget) ?? 0) < 0,
    )
    if (!installed || !effectiveTarget) {
      return {
        status: 'unknown',
        installed,
        target: effectiveTarget,
        requiresCliUpgrade: remoteAheadOfCli,
        canUpgradeWithCurrentCli: false,
      }
    }
    const cmpTarget = compareSemver(installed, effectiveTarget)
    const cmpCli = cliVer ? compareSemver(installed, cliVer) : null
    if (cmpTarget === null) {
      return {
        status: 'unknown',
        installed,
        target: effectiveTarget,
        requiresCliUpgrade: remoteAheadOfCli,
        canUpgradeWithCurrentCli: false,
      }
    }
    const status: PluginUpdateStatus =
      cmpTarget < 0 ? 'outdated' : cmpTarget > 0 ? 'ahead' : 'up-to-date'
    return {
      status,
      installed,
      target: effectiveTarget,
      requiresCliUpgrade: status === 'outdated' && remoteAheadOfCli,
      canUpgradeWithCurrentCli: cmpCli !== null && cmpCli < 0,
    }
  }

  if (!installed || !remoteTarget) {
    return {
      status: 'unknown',
      installed,
      target: remoteTarget,
      requiresCliUpgrade: false,
      canUpgradeWithCurrentCli: false,
    }
  }
  const cmp = compareSemver(installed, remoteTarget)
  if (cmp === null) {
    return {
      status: 'unknown',
      installed,
      target: remoteTarget,
      requiresCliUpgrade: false,
      canUpgradeWithCurrentCli: false,
    }
  }
  const status: PluginUpdateStatus = cmp < 0 ? 'outdated' : cmp > 0 ? 'ahead' : 'up-to-date'
  return {
    status,
    installed,
    target: remoteTarget,
    requiresCliUpgrade: false,
    canUpgradeWithCurrentCli: status === 'outdated',
  }
}

// 比较 CLI 自身版本与 npm dist-tags：正式版对比 latest；edge 版优先在正式版追平时建议切回 latest，否则对比 edge
export function compareCliUpdate(
  currentVersion: string | null | undefined,
  distTags: { latest?: string | null; edge?: string | null },
): CliUpdateComparison {
  const current = cleanVersion(currentVersion)
  const latest = cleanVersion(distTags.latest)
  const edge = cleanVersion(distTags.edge)
  if (!current) {
    return { status: 'unknown', current: null, target: latest ?? edge, channel: null }
  }
  if (isEdgeVersion(current)) {
    if (latest) {
      const cmpLatest = compareSemver(current, latest)
      if (cmpLatest !== null && cmpLatest < 0) {
        return { status: 'outdated', current, target: latest, channel: 'latest' }
      }
    }
    if (edge) {
      const cmpEdge = compareSemver(current, edge)
      if (cmpEdge !== null) {
        const status: PluginUpdateStatus =
          cmpEdge < 0 ? 'outdated' : cmpEdge > 0 ? 'ahead' : 'up-to-date'
        return { status, current, target: edge, channel: 'edge' }
      }
    }
    if (latest) {
      return { status: 'ahead', current, target: latest, channel: 'latest' }
    }
    return { status: 'unknown', current, target: null, channel: null }
  }
  if (!latest) {
    return { status: 'unknown', current, target: null, channel: null }
  }
  const cmp = compareSemver(current, latest)
  if (cmp === null) {
    return { status: 'unknown', current, target: latest, channel: 'latest' }
  }
  const status: PluginUpdateStatus = cmp < 0 ? 'outdated' : cmp > 0 ? 'ahead' : 'up-to-date'
  return { status, current, target: latest, channel: 'latest' }
}
