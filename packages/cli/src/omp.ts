// Oh My Pi (omp) 这个平台的 kioku setup 与 kioku doctor。
// 扩展直接读取本机 profile（omp.json）并按工具清单缓存（omp-tools.json）注册原生工具，不往 omp 配置里写明文密钥；
// omp 内置 memory.backend 默认为 off，仅在用户主动启用时给出非阻断提醒，不改写 config.yml。

import { existsSync, realpathSync, statSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, posix, relative, resolve, win32 } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  capture,
  envValue,
  listTools,
  plain,
  profileFile,
  readProfile,
  removeProfile,
  removeToolCache,
  writeProfile,
  writeToolCache,
} from './core.ts'
import { resolvePlatformCommand, userHomeOf } from './detection.ts'
import { readSettings, readText } from './files.ts'
import { resolveCliLocale, tFor } from './i18n/index.ts'
import { clearDefaultPlatformIf } from './identity.ts'
import { piHome } from './pi.ts'
import { clearPlatformSetupState } from './setupState.ts'
import { resolveTarget } from './target.ts'
import type { Env, InspectCallbacks, PlatformStatus, SetupIo, SetupOptions } from './types.ts'
import { stripAnsi } from './ui/width.ts'

const CONFIG_BASENAMES = new Set(['config.yml', 'config.yaml', 'settings.json'])
const DISABLED_MEMORY_BACKENDS = new Set(['off', 'none', 'false', 'disabled'])

// 进程内缓存 omp config path 输出并合并并发请求，避免 panel/TUI 反复启动 Bun 子进程
const ompConfigStdoutCache = new Map<string, string | null>()
const ompConfigStdoutInFlight = new Map<string, Promise<string | null>>()

export function clearOmpHomeCache(): void {
  ompConfigStdoutCache.clear()
  ompConfigStdoutInFlight.clear()
}

function expandTilde(rawPath: string, env: Env): string {
  const trimmed = rawPath.trim()
  if (trimmed === '~') return userHomeOf(env)
  if (/^~[/\\]/.test(trimmed)) return join(userHomeOf(env), trimmed.slice(2))
  return trimmed
}

function canonicalPath(p: string, env: Env): string {
  const expanded = expandTilde(p, env)
  let resolved: string
  try {
    resolved = realpathSync(expanded)
  } catch {
    resolved = resolve(expanded)
  }
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function samePath(a: string, b: string, env: Env): boolean {
  return canonicalPath(a, env) === canonicalPath(b, env)
}

function isPathInside(candidate: string, parent: string, env: Env): boolean {
  const rel = relative(canonicalPath(parent, env), canonicalPath(candidate, env))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

function isValidAbsolutePath(p: string, platform: NodeJS.Platform = process.platform): boolean {
  if (platform === 'win32') {
    return /^[A-Za-z]:[/\\]/.test(p) || /^\\\\[^\\]/.test(p)
  }
  return isAbsolute(p)
}

export function activeOmpProfile(env: Env): string | null {
  const raw = (env.OMP_PROFILE !== undefined ? env.OMP_PROFILE : (env.PI_PROFILE ?? '')).trim()
  return raw && raw !== 'default' ? raw : null
}

// 与真实 omp 一致：PI_CONFIG_DIR 始终按目录名拼在用户主目录下（默认 .omp）
export function ompConfigRoot(env: Env): string {
  const raw = (env.PI_CONFIG_DIR ?? '').trim()
  return join(userHomeOf(env), raw || '.omp')
}

// 解析 omp 插件目录：显式设置 XDG_DATA_HOME 时将对应 XDG 路径作为首要候选，
// 并始终保留当前 agent 上级与 ompConfigRoot 下的 plugins 目录（兼容未执行 init-xdg 仅设 XDG_DATA_HOME 的场景）
export function ompPluginDirs(env: Env, agentDir: string): string[] {
  const profile = activeOmpProfile(env)
  const dirs: string[] = []
  const rawXdg = (env.XDG_DATA_HOME ?? '').trim()
  if (rawXdg) {
    const xdgData = expandTilde(rawXdg, env)
    if (isValidAbsolutePath(xdgData)) {
      dirs.push(
        profile
          ? join(xdgData, 'omp', 'profiles', profile, 'plugins')
          : join(xdgData, 'omp', 'plugins'),
      )
    }
  }
  const parentPlugins = join(dirname(agentDir), 'plugins')
  const configPlugins = profile
    ? join(ompConfigRoot(env), 'profiles', profile, 'plugins')
    : join(ompConfigRoot(env), 'plugins')
  for (const candidate of [parentPlugins, configPlugins]) {
    if (!dirs.includes(candidate)) dirs.push(candidate)
  }
  return dirs
}

// 纯同步路径推导（绝不起子进程，供 PlatformDescriptor.home 与无 omp 命令回退使用）
export function ompHome(env: Env): string {
  const profile = activeOmpProfile(env)
  const root = ompConfigRoot(env)
  if (profile) return join(root, 'profiles', profile, 'agent')
  const explicitAgent = (env.PI_CODING_AGENT_DIR ?? '').trim()
  if (explicitAgent) return expandTilde(explicitAgent, env)
  return join(root, 'agent')
}

export function parseOmpConfigPathOutput(
  stdout: string,
  env: Env,
  { cwd, platform = process.platform }: { cwd?: string; platform?: NodeJS.Platform } = {},
): string | null {
  const cleaned = stripAnsi(stdout)
  const lines = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const projectOmpDir = cwd ? join(cwd, '.omp') : null
  const configRoot = ompConfigRoot(env)

  for (let i = lines.length - 1; i >= 0; i--) {
    let raw = lines[i]!
    // 剥离形如 "Config: /path/to/config.yml" 的前缀标签，不误伤 Windows 盘符 "C:\..."
    const labeled = /^[A-Za-z][A-Za-z0-9 _-]{1,}:\s+(.+)$/.exec(raw)
    if (labeled) raw = labeled[1]!.trim()
    const expanded = expandTilde(raw, env)
    if (!isValidAbsolutePath(expanded, platform)) continue
    const pathOps = platform === 'win32' ? win32 : posix
    const base = pathOps.basename(expanded).toLowerCase()
    const candidate = CONFIG_BASENAMES.has(base) ? pathOps.dirname(expanded) : expanded
    // 防止误把项目级 <cwd>/.omp 当成全局 agent 目录（当 <cwd>/.omp 与全局配置根不同）
    if (
      projectOmpDir &&
      !samePath(projectOmpDir, configRoot, env) &&
      isPathInside(candidate, projectOmpDir, env)
    ) {
      continue
    }
    return candidate
  }
  return null
}

function binarySignature(bin: string): string {
  try {
    const st = statSync(bin)
    return `${st.mtimeMs}:${st.size}`
  } catch {
    return ''
  }
}

function ompHomeCacheKey(bin: string, env: Env): string {
  return JSON.stringify([
    bin,
    binarySignature(bin),
    env.HOME ?? '',
    env.USERPROFILE ?? '',
    env.XDG_CONFIG_HOME ?? '',
    env.PI_CONFIG_DIR ?? '',
    env.PI_CODING_AGENT_DIR ?? '',
    env.OMP_PROFILE === undefined ? null : env.OMP_PROFILE,
    env.PI_PROFILE ?? '',
    env.KIOKU_OMP_BIN ?? '',
    envValue(env, 'PATH') ?? '',
  ])
}

async function readOmpConfigPathStdout(bin: string, env: Env): Promise<string | null> {
  const key = ompHomeCacheKey(bin, env)
  if (ompConfigStdoutCache.has(key)) return ompConfigStdoutCache.get(key) ?? null

  const existing = ompConfigStdoutInFlight.get(key)
  if (existing) return existing

  const task = (async () => {
    const res = await capture(bin, ['config', 'path'], env, { timeout: 5_000 })
    const stdout = res.ok ? res.stdout : null
    ompConfigStdoutCache.set(key, stdout)
    return stdout
  })().finally(() => {
    ompConfigStdoutInFlight.delete(key)
  })
  ompConfigStdoutInFlight.set(key, task)
  return task
}

// 优先通过 `omp config path` 解析生效的 agent 目录（进程内缓存 + 并发去重），缺失命令或解析失败时回退到同步推导
export async function resolveOmpHome(env: Env, cwd?: string): Promise<string> {
  const bin = resolvePlatformCommand('omp', env)
  if (!bin) return ompHome(env)

  const stdout = await readOmpConfigPathStdout(bin, env)
  if (stdout === null) return ompHome(env)
  return parseOmpConfigPathOutput(stdout, env, { cwd }) ?? ompHome(env)
}

export function bundledOmpDir(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const packaged = resolve(here, '..', 'assets', 'plugins', 'omp')
  if (existsSync(packaged)) return packaged
  return resolve(here, '..', '..', '..', 'plugins', 'omp')
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const doubleQuoted = /^"((?:[^"\\]|\\.)*)"(?:\s+#.*)?$/.exec(trimmed)
  if (doubleQuoted) return doubleQuoted[1]!.trim()
  const singleQuoted = /^'((?:[^']|'')*)'(?:\s+#.*)?$/.exec(trimmed)
  if (singleQuoted) return singleQuoted[1]!.replaceAll("''", "'").trim()
  return trimmed.replace(/\s+#.*$/, '').trim()
}

// 轻量读取 config.yml / config.yaml 中的 memory.backend（不引入外部 YAML 依赖）
export function parseOmpMemoryBackend(yamlText: string): string | null {
  const lines = yamlText.replace(/^\uFEFF/, '').split(/\r?\n/)
  let inMemory = false
  let memoryChildIndent: number | null = null

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const indent = rawLine.length - rawLine.trimStart().length

    if (indent === 0) {
      const top = /^memory\s*:(.*)$/.exec(trimmed)
      if (top) {
        const rest = top[1]!.trim()
        if (rest.startsWith('{')) {
          const inline = /\bbackend\s*:\s*([^,}\s#]+|"[^"]*"|'[^']*')/.exec(rest)
          if (inline) {
            const val = unquoteYamlScalar(inline[1]!)
            return val ? val.toLowerCase() : null
          }
          inMemory = false
          memoryChildIndent = null
          continue
        }
        inMemory = rest === '' || rest.startsWith('#')
        memoryChildIndent = null
        continue
      }
      inMemory = false
      memoryChildIndent = null
      continue
    }

    if (!inMemory) continue
    if (memoryChildIndent === null) memoryChildIndent = indent
    if (indent < memoryChildIndent) {
      inMemory = false
      memoryChildIndent = null
      continue
    }
    if (indent > memoryChildIndent) continue

    const field = /^backend\s*:\s*(.*)$/.exec(trimmed)
    if (field) {
      const val = unquoteYamlScalar(field[1]!)
      return val ? val.toLowerCase() : null
    }
  }
  return null
}

// 检查项目级与用户级配置中的 memory.backend；首个显式配置生效，仅在启用（非 off）时返回
export async function ompBuiltInMemoryState(
  env: Env,
  cwd: string,
  agentDir?: string,
): Promise<{ backend: string; file: string } | null> {
  const home = agentDir ?? (await resolveOmpHome(env, cwd))
  const yamlCandidates = [
    join(cwd, '.omp', 'config.yml'),
    join(cwd, '.omp', 'config.yaml'),
    join(home, 'config.yml'),
    join(home, 'config.yaml'),
  ]
  for (const file of yamlCandidates) {
    const text = await readText(file).catch(() => null)
    if (text === null) continue
    const backend = parseOmpMemoryBackend(text)
    if (!backend) continue
    if (DISABLED_MEMORY_BACKENDS.has(backend)) return null
    return { backend, file }
  }

  const jsonCandidates = [join(cwd, '.omp', 'settings.json'), join(home, 'settings.json')]
  for (const file of jsonCandidates) {
    const loaded = await readSettings(file).catch(() => null)
    if (!loaded || loaded.text === null) continue
    const mem = loaded.settings.memory
    if (!mem || typeof mem !== 'object' || Array.isArray(mem)) continue
    const raw = (mem as { backend?: unknown }).backend
    if (typeof raw !== 'string' || !raw.trim()) continue
    const backend = raw.trim().toLowerCase()
    if (DISABLED_MEMORY_BACKENDS.has(backend)) return null
    return { backend, file }
  }
  return null
}

export async function ompExtensionInstalled(
  env: Env,
  cwd: string,
  agentDir?: string,
): Promise<boolean> {
  const home = agentDir ?? (await resolveOmpHome(env, cwd))
  for (const file of [
    join(home, 'extensions', 'kioku', 'index.js'),
    join(cwd, '.omp', 'extensions', 'kioku', 'index.js'),
  ]) {
    if ((await stat(file).catch(() => null))?.isFile()) return true
  }
  return false
}

// 当通过 PI_CODING_AGENT_DIR（且未启用 OMP_PROFILE / PI_PROFILE）与 pi 共用同一 agent 目录、
// 且本机同时存在 omp 与 pi 痕迹时返回 true，避免纯 pi 用户或隔离测试误报冲突
export async function isPiCodingAgentDirSharedWithPi(
  env: Env,
  agentDir?: string,
): Promise<boolean> {
  if (!env.PI_CODING_AGENT_DIR?.trim() || activeOmpProfile(env)) return false
  const home = agentDir ?? (await resolveOmpHome(env))
  if (!samePath(home, piHome(env), env)) return false
  const hasPi =
    Boolean(resolvePlatformCommand('pi', env)) ||
    Boolean(await readProfile('pi', env).catch(() => null)) ||
    Boolean(
      await readSettings(join(home, 'settings.json'))
        .then((loaded) => loaded.text !== null && Array.isArray(loaded.settings.packages))
        .catch(() => false),
    )
  if (!hasPi) return false
  const hasOmp =
    Boolean(resolvePlatformCommand('omp', env)) ||
    Boolean(await readProfile('omp', env).catch(() => null)) ||
    Boolean(
      (await stat(join(home, 'config.yml')).catch(() => null))?.isFile() ||
      (await stat(join(home, 'config.yaml')).catch(() => null))?.isFile() ||
      (await stat(join(home, 'extensions', 'kioku', 'index.js')).catch(() => null))?.isFile(),
    )
  return hasOmp
}

async function namesKiokuMcp(file: string): Promise<boolean> {
  try {
    const parsed = JSON.parse((await readText(file)) ?? '{}') as {
      mcpServers?: Record<string, unknown>
    }
    return Object.hasOwn(parsed?.mcpServers ?? {}, 'kioku')
  } catch {
    return false
  }
}

export async function setupOmp(options: SetupOptions, io: SetupIo): Promise<number> {
  const { env, out, cwd } = io
  const locale = resolveCliLocale(env)
  const t = tFor(locale)
  const profile = profileFile('omp', env)

  if (options.undo) {
    if (options.dryRun) {
      out.write(
        `${t('adapters.common.profileDelete', { profile })}\n${t('adapters.common.dryRunNoWrite')}\n`,
      )
      return 0
    }
    if (await removeProfile('omp', env)) {
      out.write(`${t('adapters.common.profileDeleted', { profile })}\n`)
    } else out.write(`${t('adapters.common.profileAlreadyAbsent', { profile })}\n`)
    await removeToolCache('omp', env)
    await clearPlatformSetupState('omp', env).catch(() => {})
    await clearDefaultPlatformIf('omp', env).catch(() => {})
    const home = await resolveOmpHome(env, cwd)
    if (io.hints !== false && (await ompExtensionInstalled(env, cwd, home))) {
      out.write(
        `${t('adapters.omp.undoUninstallHint', {
          dir: join(home, 'extensions', 'kioku'),
        })}\n`,
      )
    }
    return 0
  }

  const { url, key, saved } = await resolveTarget({ id: 'omp', name: 'Oh My Pi' }, options, io)
  const same = Boolean(saved && saved.url === url && saved.key === key)
  if (same) out.write(`${t('adapters.common.fileNoChange', { file: profile })}\n`)
  else out.write(`${t('adapters.common.profileWrite', { profile })}\n`)
  if (options.dryRun) {
    out.write(`${t('adapters.common.dryRunNoWrite')}\n`)
    return 0
  }
  if (!same) await writeProfile('omp', { url, key }, env)

  // 工具清单先取一份留在本机缓存：扩展启动时立即可注册原生工具；地址或访问密钥变更却未刷新时删除旧缓存
  let cacheUpdated = false
  if (options.check) {
    try {
      const tools = await listTools({ url, key, locale })
      if (tools.length) {
        cacheUpdated = await writeToolCache('omp', { url, key, locale, tools }, env)
      }
    } catch {
      // 留给扩展在会话启动时自行刷新
    }
  }
  if (!same && !cacheUpdated) await removeToolCache('omp', env)

  out.write(`${t('adapters.omp.setupDone')}\n`)
  const home = await resolveOmpHome(env, cwd)
  if (!(await ompExtensionInstalled(env, cwd, home)) && io.hints !== false) {
    out.write(`${t('adapters.omp.installExtensionHint')}\n`)
  }
  return 0
}

export async function inspectOmp(
  { env, cwd }: { env: Env; cwd: string },
  { ok, warn }: InspectCallbacks,
): Promise<void> {
  const t = tFor(resolveCliLocale(env))
  const profile = await readProfile('omp', env).catch(() => null)
  if (!profile) warn(t('adapters.omp.inspect.missingProfile'))

  const home = await resolveOmpHome(env, cwd)
  if (await ompExtensionInstalled(env, cwd, home)) {
    ok(t('adapters.omp.inspect.extensionOk'))
  } else {
    warn(t('adapters.omp.inspect.extensionMissing'))
  }

  const shadowing: string[] = []
  const mcpCandidates = [
    join(home, 'mcp.json'),
    join(home, '.mcp.json'),
    join(cwd, '.omp', 'mcp.json'),
    join(cwd, '.omp', '.mcp.json'),
  ]
  const seen = new Set<string>()
  for (const file of mcpCandidates) {
    const key = canonicalPath(file, env)
    if (seen.has(key)) continue
    seen.add(key)
    if (await namesKiokuMcp(file)) shadowing.push(file)
  }
  if (shadowing.length) {
    warn(
      t('adapters.omp.inspect.mcpShadowing', {
        files: shadowing.join(t('adapters.common.listSeparator')),
      }),
    )
  } else {
    ok(t('adapters.omp.inspect.toolsBridged'))
  }

  const mem = await ompBuiltInMemoryState(env, cwd, home)
  if (mem) {
    warn(
      t('adapters.omp.inspect.builtinMemoryOn', {
        backend: plain(mem.backend),
        file: plain(mem.file),
      }),
    )
  } else {
    ok(t('adapters.omp.inspect.builtinMemoryOff'))
  }

  if (await isPiCodingAgentDirSharedWithPi(env, home)) {
    warn(t('adapters.omp.inspect.sharedPiAgentDir', { dir: plain(home) }))
  }
}

export async function statusOmp({ env, cwd }: { env: Env; cwd: string }): Promise<PlatformStatus> {
  const home = await resolveOmpHome(env, cwd)
  return { plugin: await ompExtensionInstalled(env, cwd, home), memory: 'none' }
}
