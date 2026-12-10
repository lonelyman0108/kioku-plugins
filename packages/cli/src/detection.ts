// 本机客户端多形态识别与命令解析：同时探测独立 CLI、桌面端（含内置 CLI）、IDE 扩展与配置目录，
// 避免仅查单一形态导致漏判或将卸载残余误判为已安装，并隔离临时 HOME 测试与宿主机真实目录。

import { accessSync, constants, readdirSync, readFileSync, statSync } from 'node:fs'
import { access, lstat, readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'

import { envValue, findCommand, hasCommand } from './core.ts'
import { getLocale, tFor, type Locale } from './i18n/index.ts'
import { activeOmpProfile } from './omp.ts'
import { PLATFORMS } from './platforms.ts'
import type {
  Env,
  PlatformCommandSource,
  PlatformInstallKind,
  PlatformPresence,
  PlatformSurface,
} from './types.ts'

export interface ResolvedPlatformCommand {
  cmd: string
  source: PlatformCommandSource
  embeddedSurface?: 'desktop' | 'ide'
}

export interface PlatformPresenceResult {
  presence: PlatformPresence
  installKind?: PlatformInstallKind
  surfaces: PlatformSurface[]
  hasCli: boolean
  resolvedCmd: string | null
  cmdSource: PlatformCommandSource | null
  embeddedSurface?: 'desktop' | 'ide'
  detectedByEnv: boolean
}

export interface PlatformSurfaceInfo {
  id: string
  surfaces?: PlatformSurface[]
  installKind?: PlatformInstallKind
  cmdSource?: PlatformCommandSource | null
  embeddedSurface?: 'desktop' | 'ide'
  hasCli?: boolean
  detectedByEnv?: boolean
}

const IDE_EXTENSION_RE: Record<string, RegExp> = {
  'claude-code': /^anthropic\.claude-code-/i,
  codex: /^openai\.(?:chatgpt|codex)-/i,
  agy: /^google\.google-antigravity-/i,
}

const BASE_EDITOR_DIRS = ['.vscode', '.vscode-insiders', '.cursor', '.windsurf']

// Oh My Pi 与 pi 共用 PI_CODING_AGENT_DIR 时，仅认 omp 专属配置条目，避免把纯 pi 目录误判为 omp
const OMP_SHARED_DIR_MARKERS = new Set(['config.yml', 'config.yaml', 'omp.db', 'agent.db'])

// Gemini CLI 与 Antigravity 共用 ~/.gemini 父目录，仅认 Gemini CLI 专属配置或状态条目
const GEMINI_CLI_MARKERS = new Set([
  'settings.json',
  'extensions',
  'oauth_creds.json',
  'google_accounts.json',
  'projects.json',
  'trustedfolders.json',
  'installation_id',
])

function surfaceLabel(surface: PlatformSurface, locale: Locale): string {
  const tr = tFor(locale)
  if (surface === 'cli') return tr('common.detection.surfaceCli')
  if (surface === 'desktop') return tr('common.detection.surfaceDesktop')
  return tr('common.detection.surfaceIde')
}

function samePath(a: string, b: string): boolean {
  const ra = resolve(a)
  const rb = resolve(b)
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb
}

export function userHomeOf(env: Env): string {
  return env.HOME || env.USERPROFILE || homedir()
}

export function hasExplicitOrHostHome(env: Env): boolean {
  return env === process.env || Boolean(env.HOME || env.USERPROFILE)
}

function isIsolatedTestHome(env: Env): boolean {
  if (env === process.env) return false
  if (!env.HOME && !env.USERPROFILE) return true
  const realHome = homedir()
  return Boolean(
    (env.HOME && !samePath(env.HOME, realHome)) ||
    (env.USERPROFILE && !samePath(env.USERPROFILE, realHome)),
  )
}

function hasExplicitLocalAppData(env: Env): boolean {
  const local = envValue(env, 'LOCALAPPDATA')
  if (!local) return false
  if (!isIsolatedTestHome(env)) return true
  const hostLocal = envValue(process.env, 'LOCALAPPDATA')
  return !hostLocal || !samePath(local, hostLocal)
}

export function localAppDataOf(env: Env): string {
  const home = userHomeOf(env)
  const local = envValue(env, 'LOCALAPPDATA')
  const isolated = isIsolatedTestHome(env)
  const hostLocal = envValue(process.env, 'LOCALAPPDATA')
  const explicitOverride = Boolean(local && hostLocal && !samePath(local, hostLocal))
  if (
    local &&
    (!isolated || !hostLocal || !samePath(local, hostLocal)) &&
    (explicitOverride || !env.USERPROFILE || !env.HOME || samePath(env.HOME, env.USERPROFILE))
  ) {
    return local
  }
  return join(home, 'AppData', 'Local')
}

export function roamingAppDataOf(env: Env): string {
  const home = userHomeOf(env)
  const roaming = envValue(env, 'APPDATA')
  const isolated = isIsolatedTestHome(env)
  const hostRoaming = envValue(process.env, 'APPDATA')
  const explicitOverride = Boolean(roaming && hostRoaming && !samePath(roaming, hostRoaming))
  if (
    roaming &&
    (!isolated || !hostRoaming || !samePath(roaming, hostRoaming)) &&
    (explicitOverride || !env.USERPROFILE || !env.HOME || samePath(env.HOME, env.USERPROFILE))
  ) {
    return roaming
  }
  return join(home, 'AppData', 'Roaming')
}

export function t3HomeOf(env: Env): string | null {
  if (envValue(env, 'AGY_HOME')) return null
  const explicit = envValue(env, 'T3CODE_HOME')?.trim()
  const hostT3 = envValue(process.env, 'T3CODE_HOME')?.trim()
  const isolated = isIsolatedTestHome(env)
  if (explicit && (!isolated || !hostT3 || !samePath(explicit, hostT3))) {
    return explicit
  }
  if (!hasExplicitOrHostHome(env)) return null
  return join(userHomeOf(env), '.t3')
}

function macAppDirs(env: Env): string[] {
  if (env.KIOKU_APP_DIRS !== undefined) {
    return env.KIOKU_APP_DIRS.split(delimiter)
      .map((dir) => dir.trim())
      .filter(Boolean)
  }
  if (!hasExplicitOrHostHome(env)) return []
  const home = userHomeOf(env)
  if (isIsolatedTestHome(env)) {
    return [join(home, 'Applications')]
  }
  return ['/Applications', join(home, 'Applications')]
}

function winProgramFilesDirs(env: Env): string[] {
  const dirs: string[] = []
  const isolated = isIsolatedTestHome(env)
  const pf = envValue(env, 'ProgramFiles')
  const pf86 = envValue(env, 'ProgramFiles(x86)')
  const hostPf = envValue(process.env, 'ProgramFiles')
  const hostPf86 = envValue(process.env, 'ProgramFiles(x86)')
  if (pf && (!isolated || !hostPf || !samePath(pf, hostPf))) dirs.push(pf)
  if (pf86 && (!isolated || !hostPf86 || !samePath(pf86, hostPf86))) dirs.push(pf86)
  if (!dirs.length && !isolated) {
    dirs.push('C:\\Program Files')
  }
  return [...new Set(dirs)]
}

async function isDir(path: string): Promise<boolean> {
  return Boolean((await stat(path).catch(() => null))?.isDirectory())
}

function isDirSync(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function isNonEmptyFileSync(file: string): boolean {
  try {
    const st = statSync(file)
    return st.isFile() && st.size > 0
  } catch {
    return false
  }
}

async function isNonEmptyFile(file: string): Promise<boolean> {
  const st = await stat(file).catch(() => null)
  return Boolean(st?.isFile() && st.size > 0)
}

function isPosixExecutableSync(file: string): boolean {
  try {
    accessSync(file, constants.X_OK)
    return statSync(file).isFile()
  } catch {
    return false
  }
}

function isExecutableSync(file: string, platform: NodeJS.Platform): boolean {
  return platform === 'win32' ? isNonEmptyFileSync(file) : isPosixExecutableSync(file)
}

function compareVersionDesc(a: string, b: string): number {
  const numsA = (a.match(/\d+/g) ?? []).map((n) => Number.parseInt(n, 10))
  const numsB = (b.match(/\d+/g) ?? []).map((n) => Number.parseInt(n, 10))
  const len = Math.max(numsA.length, numsB.length)
  for (let i = 0; i < len; i++) {
    const diff = (numsB[i] ?? 0) - (numsA[i] ?? 0)
    if (diff !== 0) return diff
  }
  return b.localeCompare(a)
}

function readDirSortedDescSync(dir: string): string[] {
  try {
    return readdirSync(dir).sort(compareVersionDesc)
  } catch {
    return []
  }
}

function hasMacAppSync(appNames: string[], env: Env): boolean {
  for (const appDir of macAppDirs(env)) {
    for (const appName of appNames) {
      if (isDirSync(join(appDir, appName))) return true
    }
  }
  return false
}

function readObsoleteExtensionsSync(extDir: string): Set<string> {
  try {
    const raw = readFileSync(join(extDir, '.obsolete'), 'utf8')
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return new Set()
    const obsolete = new Set<string>()
    for (const [name, flag] of Object.entries(parsed as Record<string, unknown>)) {
      if (flag === true) obsolete.add(name.toLowerCase())
    }
    return obsolete
  } catch {
    return new Set()
  }
}

function resolveExplicitCommandSync(
  candidate: string,
  env: Env,
  platform: NodeJS.Platform,
): string | null {
  if (platform === 'win32') {
    const resolved = findCommand(candidate, env)
    if (resolved) return resolved
    if (/\.(?:exe|cmd|bat|com)$/i.test(candidate) && isNonEmptyFileSync(candidate)) {
      return candidate
    }
    return null
  }
  return isPosixExecutableSync(candidate) ? candidate : null
}

function resolveCodexDesktopEmbeddedCli(env: Env, platform: NodeJS.Platform): string | null {
  if (platform === 'darwin') {
    for (const appDir of macAppDirs(env)) {
      for (const rel of [
        join('ChatGPT.app', 'Contents', 'Resources', 'codex-cli', 'bin', 'codex'),
        join('Codex.app', 'Contents', 'Resources', 'codex-cli', 'bin', 'codex'),
        join('Codex.app', 'Contents', 'Resources', 'codex'),
      ]) {
        const candidate = join(appDir, rel)
        if (isPosixExecutableSync(candidate)) return candidate
      }
    }
    return null
  }

  if (platform === 'win32') {
    if (hasExplicitOrHostHome(env) || hasExplicitLocalAppData(env)) {
      const localAppData = localAppDataOf(env)
      const codexBinRoot = join(localAppData, 'OpenAI', 'Codex', 'bin')
      for (const sub of readDirSortedDescSync(codexBinRoot)) {
        const candidate = join(codexBinRoot, sub, 'codex.exe')
        if (isNonEmptyFileSync(candidate)) return candidate
      }
    }
    for (const pf of winProgramFilesDirs(env)) {
      const winApps = join(pf, 'WindowsApps')
      for (const entry of readDirSortedDescSync(winApps)) {
        if (!/^OpenAI\.Codex_/i.test(entry)) continue
        for (const rel of [
          join('app', 'resources', 'codex-cli', 'bin', 'codex.exe'),
          join('app', 'resources', 'codex.exe'),
        ]) {
          const candidate = join(winApps, entry, rel)
          if (isNonEmptyFileSync(candidate)) return candidate
        }
      }
    }
    return null
  }

  return null
}

function resolveCodexIdeEmbeddedCli(env: Env, platform: NodeJS.Platform): string | null {
  if (!hasExplicitOrHostHome(env)) return null
  const home = userHomeOf(env)
  const exeName = platform === 'win32' ? 'codex.exe' : 'codex'
  const pattern = IDE_EXTENSION_RE.codex
  for (const editorDir of [...BASE_EDITOR_DIRS, '.antigravity']) {
    const extDir = join(home, editorDir, 'extensions')
    const entries = readDirSortedDescSync(extDir)
    if (!entries.length) continue
    const obsolete = readObsoleteExtensionsSync(extDir)
    for (const name of entries) {
      if (obsolete.has(name.toLowerCase()) || !pattern.test(name)) continue
      const binDir = join(extDir, name, 'bin')
      if (!isDirSync(binDir)) continue
      const direct = join(binDir, exeName)
      if (isExecutableSync(direct, platform)) return direct
      for (const sub of readDirSortedDescSync(binDir)) {
        for (const candidate of [join(binDir, sub, exeName), join(binDir, sub, 'bin', exeName)]) {
          if (isExecutableSync(candidate, platform)) return candidate
        }
      }
    }
  }
  return null
}

function hasClaudeDesktopHostSync(env: Env, platform: NodeJS.Platform): boolean {
  if (platform === 'darwin') {
    return hasMacAppSync(['Claude.app'], env)
  }
  if (platform === 'win32') {
    if (!hasExplicitOrHostHome(env) && !hasExplicitLocalAppData(env)) return false
    const localAppData = localAppDataOf(env)
    return (
      isNonEmptyFileSync(join(localAppData, 'AnthropicClaude', 'claude.exe')) ||
      isNonEmptyFileSync(join(localAppData, 'Programs', 'claude-desktop', 'Claude.exe'))
    )
  }
  return (
    hasCommand('claude-desktop', env, { platform }) ||
    (hasExplicitOrHostHome(env) &&
      isPosixExecutableSync(join(userHomeOf(env), '.local', 'bin', 'claude-desktop')))
  )
}

function resolveClaudeDesktopEmbeddedCli(env: Env, platform: NodeJS.Platform): string | null {
  if (!hasExplicitOrHostHome(env)) return null
  if (!hasClaudeDesktopHostSync(env, platform)) return null
  const home = userHomeOf(env)
  const baseDir =
    platform === 'darwin'
      ? join(home, 'Library', 'Application Support', 'Claude', 'claude-code')
      : platform === 'win32'
        ? join(roamingAppDataOf(env), 'Claude', 'claude-code')
        : join(env.XDG_CONFIG_HOME || join(home, '.config'), 'Claude', 'claude-code')
  if (!isDirSync(baseDir)) return null

  const candidatePathsIn = (dir: string): string[] => {
    if (platform === 'darwin') {
      return [join(dir, 'claude.app', 'Contents', 'MacOS', 'claude'), join(dir, 'claude')]
    }
    if (platform === 'win32') {
      return [join(dir, 'claude.exe')]
    }
    return [join(dir, 'claude')]
  }

  for (const ver of readDirSortedDescSync(baseDir)) {
    const verDir = join(baseDir, ver)
    if (!isDirSync(verDir)) continue
    for (const candidate of candidatePathsIn(verDir)) {
      if (isExecutableSync(candidate, platform)) return candidate
    }
  }
  for (const candidate of candidatePathsIn(baseDir)) {
    if (isExecutableSync(candidate, platform)) return candidate
  }
  return null
}

function resolveClaudeIdeEmbeddedCli(env: Env, platform: NodeJS.Platform): string | null {
  if (!hasExplicitOrHostHome(env)) return null
  const home = userHomeOf(env)
  const exeName = platform === 'win32' ? 'claude.exe' : 'claude'
  const pattern = IDE_EXTENSION_RE['claude-code']
  for (const editorDir of [...BASE_EDITOR_DIRS, '.antigravity']) {
    const extDir = join(home, editorDir, 'extensions')
    const entries = readDirSortedDescSync(extDir)
    if (!entries.length) continue
    const obsolete = readObsoleteExtensionsSync(extDir)
    for (const name of entries) {
      if (obsolete.has(name.toLowerCase()) || !pattern.test(name)) continue
      const candidate = join(extDir, name, 'resources', 'native-binary', exeName)
      if (isExecutableSync(candidate, platform)) return candidate
    }
  }
  return null
}

function resolveEmbeddedPlatformCli(
  id: string,
  env: Env,
  platform: NodeJS.Platform,
): { cmd: string; surface: 'desktop' | 'ide' } | null {
  if (id === 'codex') {
    const desktopCmd = resolveCodexDesktopEmbeddedCli(env, platform)
    if (desktopCmd) return { cmd: desktopCmd, surface: 'desktop' }
    const ideCmd = resolveCodexIdeEmbeddedCli(env, platform)
    if (ideCmd) return { cmd: ideCmd, surface: 'ide' }
    return null
  }
  if (id === 'claude-code') {
    const desktopCmd = resolveClaudeDesktopEmbeddedCli(env, platform)
    if (desktopCmd) return { cmd: desktopCmd, surface: 'desktop' }
    const ideCmd = resolveClaudeIdeEmbeddedCli(env, platform)
    if (ideCmd) return { cmd: ideCmd, surface: 'ide' }
    return null
  }
  return null
}

function resolvePlatformCommandInternal(
  id: string,
  env: Env,
  platform: NodeJS.Platform,
): { cmd: string; source: PlatformCommandSource; embeddedSurface?: 'desktop' | 'ide' } | null {
  const desc = PLATFORMS[id]
  if (!desc) return null
  const cmd = desc.command(env)
  if (!cmd) return null

  if (hasCommand(cmd, env, { platform })) {
    return { cmd, source: 'cli' }
  }

  if (id === 'codex') {
    const codexOverride = (env.CODEX_CLI_PATH ?? '').trim()
    if (codexOverride) {
      const resolved = resolveExplicitCommandSync(codexOverride, env, platform)
      if (resolved) return { cmd: resolved, source: 'cli' }
    }
  }

  if (!/[\\/]/.test(cmd)) {
    const candidates: string[] = []
    if (hasExplicitOrHostHome(env)) {
      const home = userHomeOf(env)
      if (platform === 'win32') {
        if (id === 'claude-code') {
          candidates.push(join(home, '.local', 'bin', 'claude.exe'))
          candidates.push(join(localAppDataOf(env), 'Programs', 'claude', 'claude.exe'))
        } else if (id === 'agy') {
          candidates.push(join(localAppDataOf(env), 'agy', 'bin', 'agy.exe'))
        } else if (id === 'omp' && !env.KIOKU_OMP_BIN?.trim()) {
          candidates.push(join(home, '.local', 'bin', 'omp.exe'))
          candidates.push(join(home, '.bun', 'bin', 'omp.exe'))
          candidates.push(join(home, '.bun', 'bin', 'omp.cmd'))
        }
        candidates.push(join(home, '.local', 'bin', cmd))
      } else {
        candidates.push(join(home, '.local', 'bin', cmd))
        if (id === 'opencode') {
          candidates.push(join(home, '.opencode', 'bin', 'opencode'))
        } else if (id === 'omp' && !env.KIOKU_OMP_BIN?.trim()) {
          candidates.push(join(home, '.bun', 'bin', 'omp'))
          if (!isIsolatedTestHome(env)) {
            candidates.push('/opt/homebrew/bin/omp', '/usr/local/bin/omp')
          }
        }
      }
    }
    if (
      id === 'hermes' &&
      !env.KIOKU_HERMES_BIN?.trim() &&
      (hasExplicitOrHostHome(env) || env.HERMES_HOME)
    ) {
      const hHome = desc.home(env)
      if (platform === 'win32') {
        candidates.push(join(hHome, '.venv', 'Scripts', 'hermes.exe'))
        candidates.push(join(hHome, 'venv', 'Scripts', 'hermes.exe'))
      } else {
        candidates.push(join(hHome, '.venv', 'bin', 'hermes'))
        candidates.push(join(hHome, 'venv', 'bin', 'hermes'))
      }
    }

    for (const candidate of candidates) {
      const resolved = resolveExplicitCommandSync(candidate, env, platform)
      if (resolved) return { cmd: resolved, source: 'cli' }
    }
  }

  const embedded = resolveEmbeddedPlatformCli(id, env, platform)
  if (embedded) {
    return { cmd: embedded.cmd, source: 'embedded', embeddedSurface: embedded.surface }
  }

  return null
}

export function resolvePlatformCommandDetailed(
  id: string,
  env: Env,
  { platform = process.platform }: { platform?: NodeJS.Platform } = {},
): ResolvedPlatformCommand | null {
  const internal = resolvePlatformCommandInternal(id, env, platform)
  if (!internal) return null
  return internal.embeddedSurface
    ? { cmd: internal.cmd, source: internal.source, embeddedSurface: internal.embeddedSurface }
    : { cmd: internal.cmd, source: internal.source }
}

export function resolvePlatformCommand(
  id: string,
  env: Env,
  options: { platform?: NodeJS.Platform } = {},
): string | null {
  return resolvePlatformCommandDetailed(id, env, options)?.cmd ?? null
}

export function formatPlatformCmd(
  id: string,
  env: Env,
  options: { platform?: NodeJS.Platform } = {},
): string {
  const desc = PLATFORMS[id]
  const fallback = desc?.command(env) ?? id
  const detailed = resolvePlatformCommandDetailed(id, env, options)
  if (!detailed || detailed.source === 'cli') return fallback
  return /[\s\\/]/.test(detailed.cmd) ? `"${detailed.cmd}"` : detailed.cmd
}

async function hasMacApp(appNames: string[], env: Env): Promise<boolean> {
  for (const appDir of macAppDirs(env)) {
    for (const appName of appNames) {
      if (await isDir(join(appDir, appName))) return true
    }
  }
  return false
}

async function hasAnyNonEmptyFile(paths: string[]): Promise<boolean> {
  for (const file of paths) {
    if (await isNonEmptyFile(file)) return true
  }
  return false
}

// 校验 Antigravity 桌面端生成的 agentapi 包装脚本：须可执行且 exec 指向的目标文件真实存在
async function isValidAgentApiWrapper(file: string): Promise<boolean> {
  const st = await stat(file).catch(() => null)
  if (!st?.isFile()) return false
  const executable = await access(file, constants.X_OK).then(
    () => true,
    () => false,
  )
  if (!executable) return false
  if (st.size > 0 && st.size <= 4096) {
    const raw = await readFile(file, 'utf8').catch(() => null)
    if (raw !== null && !raw.includes('\0')) {
      const match =
        /(?:^|[;&|]\s*|\n\s*)exec\s+(?:"([^"\r\n]+)"|'([^'\r\n]+)'|(\/[^\s"'`;&|\r\n]+))/.exec(raw)
      const target = match?.[1] ?? match?.[2] ?? match?.[3]
      if (target && !target.includes('$') && !target.includes('`')) {
        const resolved = resolve(dirname(file), target)
        const targetSt = await stat(resolved).catch(() => null)
        return Boolean(targetSt?.isFile())
      }
    }
  }
  return true
}

async function hasClaudeCodeDesktopSubdir(parentDir: string): Promise<boolean> {
  const entries = await readdir(parentDir).catch(() => [] as string[])
  for (const name of entries) {
    if (!/^claude-code/i.test(name)) continue
    if (await isDir(join(parentDir, name))) return true
  }
  return false
}

async function hasDesktopApp(
  id: string,
  env: Env,
  platform: NodeJS.Platform,
  hasDesktopEmbeddedCli: boolean,
): Promise<boolean> {
  const hasHome = hasExplicitOrHostHome(env)
  const hasLocalAppData = hasExplicitLocalAppData(env)
  const home = userHomeOf(env)
  const localAppData = localAppDataOf(env)

  if (id === 'codex') {
    if (hasDesktopEmbeddedCli || resolveCodexDesktopEmbeddedCli(env, platform) !== null) return true
    if (platform === 'darwin') {
      return hasMacApp(['Codex.app'], env)
    }
    if (platform === 'win32' && (hasHome || hasLocalAppData)) {
      return isNonEmptyFile(join(localAppData, 'Programs', 'Codex', 'Codex.exe'))
    }
    return false
  }

  if (id === 'agy') {
    if (platform === 'darwin') {
      if (await hasMacApp(['Antigravity.app', 'Antigravity IDE.app'], env)) return true
    } else if (platform === 'win32') {
      if (!hasHome && !hasLocalAppData) return false
      return hasAnyNonEmptyFile([
        join(localAppData, 'Programs', 'Antigravity', 'Antigravity.exe'),
        join(localAppData, 'Programs', 'Antigravity IDE', 'Antigravity IDE.exe'),
      ])
    }
    if (!hasHome) return false
    for (const sub of ['antigravity', 'antigravity-ide']) {
      if (await isValidAgentApiWrapper(join(home, '.gemini', sub, 'bin', 'agentapi'))) {
        return true
      }
    }
    return false
  }

  if (id === 'claude-code') {
    if (hasDesktopEmbeddedCli) return true
    if (!hasHome) return false
    if (platform === 'darwin') {
      if (!(await hasMacApp(['Claude.app'], env))) return false
      return hasClaudeCodeDesktopSubdir(join(home, 'Library', 'Application Support', 'Claude'))
    }
    if (platform === 'win32') {
      const hasDesktop = await hasAnyNonEmptyFile([
        join(localAppData, 'AnthropicClaude', 'claude.exe'),
        join(localAppData, 'Programs', 'claude-desktop', 'Claude.exe'),
      ])
      if (!hasDesktop) return false
      return hasClaudeCodeDesktopSubdir(join(roamingAppDataOf(env), 'Claude'))
    }
    const hasLinuxDesktop =
      hasCommand('claude-desktop', env, { platform }) ||
      isPosixExecutableSync(join(home, '.local', 'bin', 'claude-desktop'))
    if (!hasLinuxDesktop) return false
    const configRoot = env.XDG_CONFIG_HOME || join(home, '.config')
    return hasClaudeCodeDesktopSubdir(join(configRoot, 'Claude'))
  }

  if (id === 'opencode') {
    if (platform === 'darwin') return hasMacApp(['OpenCode.app'], env)
    if (platform === 'win32') {
      if (!hasHome && !hasLocalAppData) return false
      return hasAnyNonEmptyFile([
        join(localAppData, 'Programs', 'OpenCode', 'OpenCode.exe'),
        join(localAppData, 'Programs', 'OpenCode', 'opencode-desktop.exe'),
      ])
    }
    return (
      hasCommand('opencode-desktop', env, { platform }) ||
      (hasHome && isPosixExecutableSync(join(home, '.local', 'bin', 'opencode-desktop')))
    )
  }

  if (id === 'zcode') {
    if (platform === 'darwin') return hasMacApp(['ZCode.app'], env)
    if (platform === 'win32' && (hasHome || hasLocalAppData)) {
      return isNonEmptyFile(join(localAppData, 'Programs', 'ZCode', 'ZCode.exe'))
    }
    return false
  }

  if (id === 'openclaw') {
    if (platform === 'darwin') return hasMacApp(['OpenClaw.app'], env)
    if (platform === 'win32' && (hasHome || hasLocalAppData)) {
      return hasAnyNonEmptyFile([
        join(localAppData, 'Programs', 'OpenClaw', 'OpenClaw.exe'),
        join(localAppData, 'Programs', 'OpenClawCompanion', 'OpenClawCompanion.exe'),
      ])
    }
    return false
  }

  if (id === 'hermes') {
    if (platform === 'darwin') return hasMacApp(['Hermes Agent.app', 'Hermes.app'], env)
    if (platform === 'win32' && (hasHome || hasLocalAppData)) {
      return hasAnyNonEmptyFile([
        join(localAppData, 'Programs', 'Hermes Agent', 'Hermes Agent.exe'),
        join(localAppData, 'Programs', 'Hermes', 'Hermes.exe'),
      ])
    }
    return false
  }

  if (id === 'dsh') {
    if (platform === 'darwin') return hasMacApp(['DeepSeek Harness.app', 'DSH.app'], env)
    if (platform === 'win32' && (hasHome || hasLocalAppData)) {
      return isNonEmptyFile(
        join(localAppData, 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe'),
      )
    }
    return false
  }

  return false
}

async function readObsoleteExtensions(extDir: string): Promise<Set<string>> {
  const raw = await readFile(join(extDir, '.obsolete'), 'utf8').catch(() => null)
  if (!raw) return new Set()
  try {
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return new Set()
    const obsolete = new Set<string>()
    for (const [name, flag] of Object.entries(parsed as Record<string, unknown>)) {
      if (flag === true) obsolete.add(name.toLowerCase())
    }
    return obsolete
  } catch {
    return new Set()
  }
}

async function hasIdeExtension(id: string, env: Env): Promise<boolean> {
  if (!hasExplicitOrHostHome(env)) return false
  const pattern = IDE_EXTENSION_RE[id]
  if (!pattern) return false
  const home = userHomeOf(env)
  const editorDirs =
    id === 'claude-code' || id === 'codex'
      ? [...BASE_EDITOR_DIRS, '.antigravity']
      : BASE_EDITOR_DIRS
  for (const editorDir of editorDirs) {
    const extDir = join(home, editorDir, 'extensions')
    const entries = await readdir(extDir).catch(() => [] as string[])
    if (!entries.length) continue
    const obsolete = await readObsoleteExtensions(extDir)
    for (const name of entries) {
      if (obsolete.has(name.toLowerCase())) continue
      if (!pattern.test(name)) continue
      if (await isDir(join(extDir, name))) return true
    }
  }
  return false
}

async function hasPlatformConfigDir(id: string, env: Env): Promise<boolean> {
  const desc = PLATFORMS[id]
  if (!desc) return false

  if (id === 'gemini') {
    const entries = await readdir(desc.home(env)).catch(() => null)
    if (!entries || !entries.length) return false
    return entries.some((name) => GEMINI_CLI_MARKERS.has(name.toLowerCase()))
  }

  if (id === 'agy') {
    if (await isDir(desc.home(env))) return true
    if (hasExplicitOrHostHome(env) && !env.AGY_HOME) {
      const home = userHomeOf(env)
      for (const sub of ['antigravity', 'antigravity-ide', 'antigravity-cli']) {
        if (await isDir(join(home, '.gemini', sub))) return true
      }
    }
    const t3Home = t3HomeOf(env)
    if (t3Home) {
      const root = join(t3Home, 'userdata', 'providers', 'antigravity')
      const entries = await readdir(root).catch(() => [] as string[])
      for (const name of entries) {
        if (name.startsWith('.')) continue
        const profileDir = join(root, name)
        const st = await lstat(profileDir).catch(() => null)
        if (!st?.isDirectory()) continue
        const hasConfig = (await lstat(join(profileDir, 'config')).catch(() => null))?.isDirectory()
        const hasAcp = (
          await lstat(join(profileDir, 'antigravity-acp')).catch(() => null)
        )?.isDirectory()
        if (hasConfig || hasAcp) {
          return true
        }
      }
    }
    return false
  }

  if (id === 'omp') {
    if (!activeOmpProfile(env) && !env.PI_CONFIG_DIR?.trim() && env.PI_CODING_AGENT_DIR?.trim()) {
      const entries = await readdir(desc.home(env)).catch(() => null)
      if (entries?.some((name) => OMP_SHARED_DIR_MARKERS.has(name.toLowerCase()))) return true
      if (await isDir(join(desc.home(env), 'extensions', 'kioku'))) return true
      return hasExplicitOrHostHome(env) && isDir(join(userHomeOf(env), '.omp', 'agent'))
    }
    return isDir(desc.home(env))
  }

  return isDir(desc.home(env))
}

export async function detectPlatformPresence(
  id: string,
  env: Env,
  { platform = process.platform }: { platform?: NodeJS.Platform } = {},
): Promise<PlatformPresenceResult> {
  const desc = PLATFORMS[id]
  if (!desc) {
    return {
      presence: 'absent',
      surfaces: [],
      hasCli: false,
      resolvedCmd: null,
      cmdSource: null,
      detectedByEnv: false,
    }
  }

  const cmdDetailed = resolvePlatformCommandInternal(id, env, platform)
  const hasCli = cmdDetailed !== null
  const resolvedCmd = cmdDetailed?.cmd ?? null
  const cmdSource = cmdDetailed?.source ?? null
  const embeddedSurface = cmdDetailed?.embeddedSurface
  const detectedByEnv = desc.detect(env)

  const [desktop, ide] = await Promise.all([
    hasDesktopApp(id, env, platform, embeddedSurface === 'desktop'),
    embeddedSurface === 'ide' ? Promise.resolve(true) : hasIdeExtension(id, env),
  ])

  const surfaces: PlatformSurface[] = []
  if (cmdSource === 'cli') surfaces.push('cli')
  if (desktop) surfaces.push('desktop')
  if (ide) surfaces.push('ide')

  if (surfaces.length > 0 || detectedByEnv) {
    return {
      presence: 'installed',
      ...(surfaces[0] ? { installKind: surfaces[0] } : {}),
      surfaces,
      hasCli,
      resolvedCmd,
      cmdSource,
      ...(embeddedSurface ? { embeddedSurface } : {}),
      detectedByEnv,
    }
  }

  if (await hasPlatformConfigDir(id, env)) {
    return {
      presence: 'config-only',
      surfaces: [],
      hasCli: false,
      resolvedCmd: null,
      cmdSource: null,
      detectedByEnv: false,
    }
  }

  return {
    presence: 'absent',
    surfaces: [],
    hasCli: false,
    resolvedCmd: null,
    cmdSource: null,
    detectedByEnv: false,
  }
}

export function formatPlatformSurfaces(
  row: PlatformSurfaceInfo,
  locale: Locale = getLocale(),
): string | null {
  const tr = tFor(locale)
  const surfaces: PlatformSurface[] =
    row.surfaces && row.surfaces.length ? row.surfaces : row.installKind ? [row.installKind] : []

  if (!surfaces.length) {
    return row.detectedByEnv ? tr('common.detection.surfaceSession') : null
  }

  const embeddedTarget: 'desktop' | 'ide' | null =
    row.cmdSource === 'embedded' && !surfaces.includes('cli')
      ? (row.embeddedSurface ??
        (surfaces.includes('desktop') ? 'desktop' : surfaces.includes('ide') ? 'ide' : null))
      : null

  const labels = surfaces.map((surface) => {
    if (surface === 'desktop' && embeddedTarget === 'desktop') {
      return tr('common.detection.surfaceDesktopEmbedded')
    }
    if (surface === 'ide' && embeddedTarget === 'ide') {
      return tr('common.detection.surfaceIdeEmbedded')
    }
    return surfaceLabel(surface, locale)
  })

  if (surfaces.length > 1) {
    const note =
      row.id === 'dsh'
        ? tr('common.detection.surfaceNoteDsh')
        : tr('common.detection.surfaceNoteShared')
    return tr('common.detection.surfaceWithNote', { labels: labels.join(' · '), note })
  }

  return labels[0] ?? null
}
