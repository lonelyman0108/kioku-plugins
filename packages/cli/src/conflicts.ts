// 冲突记忆工具（Lore 与常见记忆 MCP）的只读探测与按平台清理。
// 只解除当前目标平台上的冲突配置或插件挂载，不跨平台改动，不删用户服务端数据目录（如 ~/.lore/docker）。

import { execFile } from 'node:child_process'
import { lstat, readdir, realpath, rm, unlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { agyHome, agyMcpFile } from './agy.ts'
import { claudeHome } from './claudeCode.ts'
import { bracketDelta, codexHome, headerOf } from './codex.ts'
import {
  type CaptureResult,
  KiokuFailure,
  capture,
  hasCommand,
  killTree,
  launch,
  plain,
} from './core.ts'
import { hasExplicitOrHostHome, resolvePlatformCommand, userHomeOf } from './detection.ts'
import { dshHome } from './dsh.ts'
import { hasInlineSecret, readSettings, readText, safeWrite, serialize } from './files.ts'
import { geminiHome, geminiSettingsFile } from './gemini.ts'
import { hermesHome, withEnv } from './hermes.ts'
import { getLocale, resolveCliLocale, t, tFor, type Locale } from './i18n/index.ts'
import { confirm } from './import.ts'
import {
  isPiCodingAgentDirSharedWithPi,
  ompBuiltInMemoryState,
  ompPluginDirs,
  resolveOmpHome,
} from './omp.ts'
import { openclawHome } from './openclaw.ts'
import { opencodeHome, stripJsonc } from './opencode.ts'
export { stripJsonc }
import { piHome } from './pi.ts'
import type { Env, Reader, Writer } from './types.ts'
import { zcodeConfigFile, zcodeHome } from './zcode.ts'

export const CONFLICT_TOOLS: Record<string, string> = {
  lore: 'Lore',
  mem0: 'Mem0',
  supermemory: 'Supermemory',
  'mcp-memory': 'MCP Memory',
  cipher: 'Cipher',
  'claude-mem': 'Claude-Mem',
  hindsight: 'Hindsight',
  kioku: 'Kioku',
  'unknown-memory': t('common.conflicts.unknownMemoryTool', undefined, 'zh-CN'),
}

export interface ConflictItem {
  id: string
  platform: string
  tool: string
  toolName: string
  kind: string
  summary: string
  removable: boolean
  hint?: string
  remove?: (ctx: { env: Env; cwd: string; noBackupFiles: Set<string> }) => Promise<{
    changed: boolean
    message: string
  }>
}

export interface RemoveConflictResult {
  item: ConflictItem
  ok: boolean
  skipped?: boolean
  changed?: boolean
  message: string
}

const LORE_ENV_KEYS = [
  'LORE_BASE_URL',
  'LORE_API_TOKEN',
  'LORE_HOME',
  'LORE_CLIENT_TYPE',
  'LORE_SKILLS_ENABLED',
]
const LORE_GUIDANCE_IMPORT =
  /^(@~\/\.claude\/lore-guidance\.md|@import ~\/\.claude\/lore-guidance\.md)$/
const LORE_OPENCODE_MARKER = '@lore-managed-opencode-plugin'
const DSH_BEGIN_MARKER = '# >>> lore (managed) >>>'
const DSH_END_MARKER = '# <<< lore (managed) <<<'

function claudeJsonFile(env: Env): string | null {
  if (env.CLAUDE_CONFIG_DIR) return join(env.CLAUDE_CONFIG_DIR, '.claude.json')
  return hasExplicitOrHostHome(env) ? join(userHomeOf(env), '.claude.json') : null
}

function loreHomeOf(env: Env): string | null {
  const explicit = env.LORE_HOME?.trim()
  if (explicit) return explicit
  return hasExplicitOrHostHome(env) ? join(userHomeOf(env), '.lore') : null
}

function captureInDir(
  name: string,
  args: string[],
  env: Env,
  {
    cwd,
    timeout,
    maxBuffer = 8 * 1024 * 1024,
  }: { cwd: string; timeout?: number; maxBuffer?: number },
): Promise<CaptureResult> {
  let run: ReturnType<typeof launch>
  try {
    run = launch(name, args, env)
  } catch {
    return Promise.resolve({ found: true, ok: false, stdout: '', stderr: '', output: '' })
  }
  if (!run) {
    return Promise.resolve({ found: false, ok: false, stdout: '', stderr: '', output: '' })
  }
  return new Promise((resolvePromise) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const child = execFile(
      run.file,
      run.args,
      { env, cwd, maxBuffer, ...run.options },
      (err, stdout, stderr) => {
        if (timer) clearTimeout(timer)
        if ((err as NodeJS.ErrnoException | null)?.code === 'ENOENT') {
          resolvePromise({ found: false, ok: false, stdout: '', stderr: '', output: '' })
        } else {
          const out = String(stdout ?? '')
          const errOut = String(stderr ?? '')
          resolvePromise({
            found: true,
            ok: !err,
            stdout: out,
            stderr: errOut,
            output: `${out}\n${errOut}`,
          })
        }
      },
    )
    if (timeout) {
      const terminate = killTree as (
        proc: ReturnType<typeof execFile>,
        signal: NodeJS.Signals,
        opts: { shell?: boolean },
      ) => boolean
      timer = setTimeout(() => terminate(child, 'SIGTERM', { shell: run.shell }), timeout)
      timer.unref?.()
    }
  })
}

export interface CliUninstallResult {
  found: boolean
  ok: boolean
  marketplaceRemoved?: boolean
  restarted?: boolean
}

export async function uninstallClaudePluginCli(
  pluginId: string,
  env: Env,
  marketplace?: string | null,
): Promise<CliUninstallResult> {
  const bin = resolvePlatformCommand('claude-code', env)
  if (!bin) return { found: false, ok: false }
  const res = await capture(bin, ['plugin', 'uninstall', pluginId], env, { timeout: 20_000 })
  if (!res.found) return { found: false, ok: false }
  let marketplaceRemoved = false
  if (res.ok && marketplace) {
    const mpRes = await capture(bin, ['plugin', 'marketplace', 'remove', marketplace], env, {
      timeout: 20_000,
    })
    marketplaceRemoved = mpRes.ok
  }
  return { found: true, ok: res.ok, marketplaceRemoved }
}

export async function uninstallCodexPluginCli(
  pluginName: string,
  env: Env,
  marketplace?: string | null,
): Promise<CliUninstallResult> {
  const bin = resolvePlatformCommand('codex', env)
  if (!bin) return { found: false, ok: false }
  const res = await capture(bin, ['plugin', 'remove', pluginName], env, { timeout: 20_000 })
  if (!res.found) return { found: false, ok: false }
  let marketplaceRemoved = false
  if (res.ok && marketplace) {
    const mpRes = await capture(bin, ['plugin', 'marketplace', 'remove', marketplace], env, {
      timeout: 15_000,
    })
    marketplaceRemoved = mpRes.ok
  }
  return { found: true, ok: res.ok, marketplaceRemoved }
}

export async function uninstallGeminiExtensionCli(
  name: string,
  env: Env,
): Promise<CliUninstallResult> {
  const bin = resolvePlatformCommand('gemini', env)
  if (!bin) return { found: false, ok: false }
  const res = await capture(bin, ['extensions', 'uninstall', name], env, { timeout: 20_000 })
  return { found: res.found, ok: res.ok }
}

export async function uninstallOpenclawPluginCli(
  pluginId: string,
  env: Env,
  { restartGateway = false }: { restartGateway?: boolean } = {},
): Promise<CliUninstallResult> {
  const bin = resolvePlatformCommand('openclaw', env)
  if (!bin) return { found: false, ok: false }
  const disRes = await capture(bin, ['plugins', 'disable', pluginId], env, { timeout: 30_000 })
  const unRes = await capture(bin, ['plugins', 'uninstall', pluginId], env, { timeout: 30_000 })
  if (!disRes.found && !unRes.found) return { found: false, ok: false }
  const ok = disRes.ok || unRes.ok
  let restarted = false
  if (restartGateway && ok) {
    const restart = await capture(bin, ['gateway', 'restart'], env, { timeout: 30_000 })
    restarted = restart.ok
  }
  return { found: true, ok, ...(restartGateway ? { restarted } : {}) }
}

export async function uninstallPiPackageCli(source: string, env: Env): Promise<CliUninstallResult> {
  const bin = resolvePlatformCommand('pi', env)
  if (!bin) return { found: false, ok: false }
  const res = await capture(bin, ['remove', source], env, { timeout: 20_000 })
  return { found: res.found, ok: res.ok }
}

export async function uninstallDshPluginCli(
  profileName: string,
  pkgName: string,
  env: Env,
): Promise<CliUninstallResult> {
  const bin = resolvePlatformCommand('dsh', env)
  if (!bin) return { found: false, ok: false }
  const res = await capture(bin, ['plugin', '--profile', profileName, 'remove', pkgName], env, {
    timeout: 60_000,
  })
  return { found: res.found, ok: res.ok }
}

export async function uninstallZcodePluginCli(
  pluginId: string,
  env: Env,
  marketplace?: string | null,
): Promise<CliUninstallResult> {
  const bin = resolvePlatformCommand('zcode', env)
  if (!bin) return { found: false, ok: false }
  const res = await capture(bin, ['plugins', 'uninstall', pluginId], env, { timeout: 20_000 })
  if (!res.found) return { found: false, ok: false }
  let marketplaceRemoved = false
  if (marketplace) {
    const mpRes = await capture(bin, ['plugins', 'marketplace', 'remove', marketplace], env, {
      timeout: 20_000,
    })
    marketplaceRemoved = mpRes.ok
  }
  return { found: true, ok: res.ok, marketplaceRemoved }
}

export async function uninstallHermesPluginCli(
  name: string,
  env: Env,
): Promise<CliUninstallResult> {
  const bin = resolvePlatformCommand('hermes', env)
  if (!bin) return { found: false, ok: false }
  const res = await capture(bin, ['plugins', 'remove', name], env, { timeout: 30_000 })
  return { found: res.found, ok: res.ok }
}

export async function removeOpenclawPluginFromJson(
  cfgPath: string,
  pluginId: string,
  {
    restoreSlot = 'memory-core',
    noBackupFiles,
    locale = getLocale(),
  }: { restoreSlot?: string; noBackupFiles?: Set<string>; locale?: Locale } = {},
): Promise<boolean> {
  const latest = await readSettings(cfgPath, locale)
  if (latest.text === null) return false
  let changed = false
  const next = { ...latest.settings }
  const curPlugins = (isPlainObject(next.plugins) ? { ...next.plugins } : null) as Record<
    string,
    unknown
  > | null
  if (!curPlugins) return false
  if (isPlainObject(curPlugins.entries) && Object.hasOwn(curPlugins.entries, pluginId)) {
    const nextEntries = { ...curPlugins.entries }
    delete nextEntries[pluginId]
    curPlugins.entries = nextEntries
    changed = true
  }
  if (isPlainObject(curPlugins.installs) && Object.hasOwn(curPlugins.installs, pluginId)) {
    const nextInstalls = { ...curPlugins.installs }
    delete nextInstalls[pluginId]
    if (Object.keys(nextInstalls).length) curPlugins.installs = nextInstalls
    else delete curPlugins.installs
    changed = true
  }
  if (isPlainObject(curPlugins.slots) && curPlugins.slots.memory === pluginId) {
    curPlugins.slots = { ...curPlugins.slots, memory: restoreSlot }
    changed = true
  }
  if (!changed) return false
  next.plugins = curPlugins
  await safeWrite(cfgPath, serialize(next, latest.text), latest.text, {
    backup: backupAllowed(
      cfgPath,
      hasJsonSecret(latest.settings) || hasInlineSecret(latest.text),
      noBackupFiles,
    ),
    locale,
  })
  return true
}

// 文本或 JSON 设置里有没有带密钥：有的话修改文件时不留明文备份
function hasJsonSecret(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  if (Array.isArray(value)) return value.some(hasJsonSecret)
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === 'string') {
      if (/\bBearer\s+\S+/i.test(v)) return true
      if (/(?:authorization|api[_-]?token|api[_-]?key|token|secret)/i.test(k) && v.trim()) {
        return true
      }
    } else if (v && typeof v === 'object' && hasJsonSecret(v)) {
      return true
    }
  }
  return false
}

function backupAllowed(file: string, hasSecret: boolean, noBackupFiles?: Set<string>): boolean {
  if (hasSecret || noBackupFiles?.has(file)) {
    noBackupFiles?.add(file)
    return false
  }
  return true
}

function serializeSpec(entry: unknown): string {
  if (typeof entry === 'string') return entry.toLowerCase()
  try {
    return JSON.stringify(entry ?? {}).toLowerCase()
  } catch {
    return ''
  }
}

// 识别 Kioku 自身的包名、插件路径或钩子命令，避免父目录或域名包含其他工具名时误伤自身
function isKiokuSelfName(rawName: string): boolean {
  const lower = String(rawName ?? '')
    .trim()
    .toLowerCase()
  return Boolean(lower && lower.includes('kioku'))
}

function isKiokuSpec(rawText: string): boolean {
  const text = String(rawText ?? '')
  if (!text) return false
  return (
    /@kioku-memory\/|\bkioku-(?:plugins|memory|mcp|cli|bridge)\b|\bkioku_bridge\.py\b/i.test(
      text,
    ) ||
    /(?:^|[/\\])(?:plugins|extensions|hooks|skills)[/\\]kioku(?:[-_][a-z0-9]+)?(?:[/\\.]|$|["'\s])/i.test(
      text,
    ) ||
    /[/\\]plugins[/\\](?:agy|claude-code|codex|gemini|opencode|openclaw|pi|omp|dsh|hermes|zcode)[/\\]hooks[/\\]forward\.mjs\b/i.test(
      text,
    ) ||
    /(?:^|[\s"'=])kioku(?:\.(?:m?js|cjs|ts|exe|cmd))?\s+(?:lifecycle|mcp|hook|run|connect)\b/i.test(
      text,
    ) ||
    /[/\\]kioku\.(?:m?js|cjs|ts)(?:["'\s]|$)/i.test(text)
  )
}

// 识别 MCP 条目属于哪款记忆工具；只命中泛用名 memory 但特征不明的仅告警不自动删
export function matchMcpTool(
  name: string,
  entry: unknown,
  locale: Locale = getLocale(),
): { tool: string; toolName: string; removable: boolean; hint?: string } | null {
  const key = String(name ?? '')
    .trim()
    .toLowerCase()
  const spec = serializeSpec(entry)
  if (isKiokuSelfName(key) || isKiokuSpec(spec)) return null

  if (
    key === 'lore' ||
    key === 'lore-skills' ||
    key === 'lore-memory' ||
    /lore-mcp|@loremem\/|lore-memory|\/api\/mcp\?client_type=/.test(spec)
  ) {
    return { tool: 'lore', toolName: CONFLICT_TOOLS.lore, removable: true }
  }
  if (
    key === 'mem0' ||
    key === 'mem0-mcp' ||
    key === 'openmemory' ||
    /mem0-mcp|@mem0\/|openmemory|mem0ai/.test(spec)
  ) {
    return { tool: 'mem0', toolName: CONFLICT_TOOLS.mem0, removable: true }
  }
  if (key === 'supermemory' || /supermemory\.ai|@supermemory\//.test(spec)) {
    return { tool: 'supermemory', toolName: CONFLICT_TOOLS.supermemory, removable: true }
  }
  if (
    /@byterover\/cipher|byterover-cipher/.test(spec) ||
    (key === 'cipher' && /\bcipher\b/.test(spec))
  ) {
    return { tool: 'cipher', toolName: CONFLICT_TOOLS.cipher, removable: true }
  }
  if (key === 'claude-mem' || /claude-mem|thedotmack\/claude-mem/.test(spec)) {
    return { tool: 'claude-mem', toolName: CONFLICT_TOOLS['claude-mem'], removable: true }
  }
  if (/@modelcontextprotocol\/server-memory|mcp-server-memory/.test(spec)) {
    return { tool: 'mcp-memory', toolName: CONFLICT_TOOLS['mcp-memory'], removable: true }
  }
  if (key === 'hindsight' || /hindsight[-_]memory|vectorize-io\/hindsight/.test(spec)) {
    return { tool: 'hindsight', toolName: CONFLICT_TOOLS.hindsight, removable: true }
  }
  if (key === 'memory' || key === 'memory-mcp' || key === 'long-term-memory') {
    const tr = tFor(locale)
    return {
      tool: 'unknown-memory',
      toolName: tr('common.conflicts.unknownMemoryTool'),
      removable: false,
      hint: tr('common.conflicts.unknownMemoryHint'),
    }
  }
  return null
}

type MatchedConflictTool = { tool: string; toolName: string }

function conflictOf(tool: keyof typeof CONFLICT_TOOLS): MatchedConflictTool {
  return { tool, toolName: CONFLICT_TOOLS[tool] }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function samePath(a: string, b: string): boolean {
  const ra = resolve(a)
  const rb = resolve(b)
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb
}

function uniquePaths(paths: string[]): string[] {
  const out: string[] = []
  for (const p of paths) {
    if (!out.some((existing) => samePath(existing, p))) out.push(p)
  }
  return out
}

function formatCmd(bin: string | null, fallback: string): string {
  if (!bin) return fallback
  const safe = plain(bin)
  return /\s/.test(safe) ? `"${safe}"` : safe
}

// 匹配插件名、市场名、目录名、提供方名或钩子名（排除任何 kioku 自身标识）
function matchConflictName(rawName: string): MatchedConflictTool | null {
  const lower = String(rawName ?? '')
    .trim()
    .toLowerCase()
  if (!lower || lower.includes('kioku')) return null
  const base =
    lower.includes('@') && !lower.startsWith('@') ? lower.slice(0, lower.indexOf('@')) : lower
  if (
    base === 'lore' ||
    base === 'lore-memory' ||
    base === 'lore_memory' ||
    base === 'lore-skills' ||
    base === 'lore-mcp' ||
    base === 'lore-local' ||
    lower.startsWith('@loremem/')
  ) {
    return conflictOf('lore')
  }
  if (
    base === 'mem0' ||
    base === 'mem0-mcp' ||
    base === 'mem0_memory' ||
    base === 'mem0-memory' ||
    base === 'openmemory' ||
    base === 'opencode-mem0' ||
    lower.startsWith('@mem0/')
  ) {
    return conflictOf('mem0')
  }
  if (
    base === 'supermemory' ||
    base === 'supermemory_memory' ||
    base === 'supermemory-memory' ||
    base === 'opencode-supermemory' ||
    base === 'claude-supermemory' ||
    lower.startsWith('@supermemory/')
  ) {
    return conflictOf('supermemory')
  }
  if (base === 'claude-mem') {
    return conflictOf('claude-mem')
  }
  if (base === 'cipher' || base === 'byterover-cipher' || lower.startsWith('@byterover/cipher')) {
    return conflictOf('cipher')
  }
  if (base === 'hindsight' || base === 'hindsight-memory' || base === 'hindsight_memory') {
    return conflictOf('hindsight')
  }
  if (base === 'mcp-server-memory' || lower === '@modelcontextprotocol/server-memory') {
    return conflictOf('mcp-memory')
  }
  return null
}

// 匹配命令行、依赖规格、路径或市场来源里的冲突记忆工具特征
function matchConflictSpec(rawText: string): MatchedConflictTool | null {
  const text = String(rawText ?? '')
  if (!text || isKiokuSpec(text)) return null
  if (
    /[/\\](?:hooks|plugins|extensions|skills)[/\\]lore(?:[-_]memory)?(?:[/\\.]|$|["'\s])/i.test(
      text,
    ) ||
    /@loremem\/|\blore-(?:mcp|memory|skills|lifecycle|plugin)\b|\blore_memory\b|\/lore(?:\.git)?(?:$|#|\s|["'])|\/api\/mcp\?client_type=/i.test(
      text,
    )
  ) {
    return conflictOf('lore')
  }
  if (/\bclaude-mem\b|thedotmack\/claude-mem/i.test(text)) {
    return conflictOf('claude-mem')
  }
  if (/\bmem0(?:[-_]mcp|[-_]memory|ai)?\b|@mem0\/|\bopenmemory\b/i.test(text)) {
    return conflictOf('mem0')
  }
  if (/\bsupermemory\b|supermemory\.ai|@supermemory\//i.test(text)) {
    return conflictOf('supermemory')
  }
  if (/@byterover\/cipher|\bbyterover-cipher\b/i.test(text)) {
    return conflictOf('cipher')
  }
  if (/@modelcontextprotocol\/server-memory|\bmcp-server-memory\b/i.test(text)) {
    return conflictOf('mcp-memory')
  }
  if (/\bhindsight[-_]memory\b|\bvectorize-io\/hindsight\b/i.test(text)) {
    return conflictOf('hindsight')
  }
  return null
}

async function readConfigJson(
  file: string,
  jsonc = false,
  locale: Locale = getLocale(),
): Promise<{ settings: Record<string, unknown>; text: string | null }> {
  if (!jsonc) return readSettings(file, locale)
  const text = await readText(file, locale)
  if (text === null) return { settings: {}, text: null }
  const stripped = stripJsonc(text)
  if (!stripped.trim()) return { settings: {}, text }
  let parsed: unknown
  try {
    parsed = JSON.parse(stripped)
  } catch {
    parsed = null
  }
  if (!isPlainObject(parsed)) {
    throw new KiokuFailure(tFor(locale)('common.files.notJsonObject', { file }))
  }
  return { settings: parsed, text }
}

async function readJsonSafe(
  file: string,
  jsonc = false,
  locale: Locale = getLocale(),
): Promise<
  | { ok: true; settings: Record<string, unknown>; text: string | null }
  | { ok: false; error: string }
> {
  try {
    return { ok: true, ...(await readConfigJson(file, jsonc, locale)) }
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof KiokuFailure
          ? err.message
          : tFor(locale)('common.conflicts.readFailedSimple', { file }),
    }
  }
}

function getNestedObject(
  root: Record<string, unknown>,
  path: string[],
): Record<string, unknown> | null {
  let cur: unknown = root
  for (const key of path) {
    if (!isPlainObject(cur) || !Object.hasOwn(cur, key)) return null
    cur = cur[key]
  }
  return isPlainObject(cur) ? cur : null
}

function removeKeyAtPath(
  root: Record<string, unknown>,
  path: string[],
  targetKey: string,
  pruneEmptyParents: boolean,
): { next: Record<string, unknown>; changed: boolean } {
  const leaf = getNestedObject(root, path)
  if (!leaf || !Object.hasOwn(leaf, targetKey)) return { next: root, changed: false }

  const rebuild = (
    node: Record<string, unknown>,
    depth: number,
  ): { value: Record<string, unknown>; empty: boolean } => {
    const key = path[depth]
    const copy = { ...node }
    if (depth === path.length - 1) {
      const nextLeaf = { ...(copy[key] as Record<string, unknown>) }
      delete nextLeaf[targetKey]
      if (Object.keys(nextLeaf).length) copy[key] = nextLeaf
      else delete copy[key]
      return { value: copy, empty: Object.keys(copy).length === 0 }
    }
    const child = rebuild(copy[key] as Record<string, unknown>, depth + 1)
    if (pruneEmptyParents && child.empty) delete copy[key]
    else copy[key] = child.value
    return { value: copy, empty: Object.keys(copy).length === 0 }
  }

  return { next: rebuild(root, 0).value, changed: true }
}

function formatContainerLabel(path: string[], name: string): string {
  if (path.length === 3 && path[0] === 'projects' && path[2] === 'mcpServers') {
    return `projects[${plain(path[1])}].mcpServers.${name}`
  }
  return `${path.join('.')}.${name}`
}

async function scanJsonMcp(
  items: ConflictItem[],
  {
    platform,
    file,
    containerKey = 'mcpServers',
    containerPath,
    pruneEmptyParents = true,
    jsonc = false,
    onRemove,
    locale = getLocale(),
  }: {
    platform: string
    file: string
    containerKey?: string
    containerPath?: string[]
    pruneEmptyParents?: boolean
    jsonc?: boolean
    onRemove?: (
      name: string,
      matched: NonNullable<ReturnType<typeof matchMcpTool>>,
    ) => Promise<boolean | void>
    locale?: Locale
  },
): Promise<void> {
  const tr = tFor(locale)
  const path = containerPath ?? [containerKey]
  const res = await readJsonSafe(file, jsonc, locale)
  if (!res.ok || res.text === null) return
  const container = getNestedObject(res.settings, path)
  if (!container) return

  const pathId = path.length === 1 && path[0] === containerKey ? '' : `${path.join('/')}:`
  for (const [name, entry] of Object.entries(container)) {
    if (isKiokuSelfName(name)) continue
    const matched = matchMcpTool(name, entry, locale)
    if (!matched) continue
    const label = formatContainerLabel(path, name)
    const hint =
      matched.hint ?? (matched.removable && jsonc ? tr('common.conflicts.jsoncHint') : undefined)
    items.push({
      id: `${platform}:${matched.tool}:mcp:${file}#${pathId}${name}`,
      platform,
      tool: matched.tool,
      toolName: matched.toolName,
      kind: matched.removable ? 'mcp' : 'warning',
      summary: `${label}（${plain(file)}）`,
      removable: matched.removable,
      ...(hint ? { hint } : {}),
      ...(matched.removable
        ? {
            remove: async (
              { noBackupFiles } = {
                env: process.env,
                cwd: process.cwd(),
                noBackupFiles: new Set(),
              },
            ) => {
              const removedByCli = Boolean(onRemove ? await onRemove(name, matched) : false)
              const latest = await readConfigJson(file, jsonc, locale)
              const { next, changed } = removeKeyAtPath(
                latest.settings,
                path,
                name,
                pruneEmptyParents,
              )
              if (!changed) {
                return removedByCli
                  ? {
                      changed: true,
                      message: tr('common.conflicts.removedFromFile', {
                        file: plain(file),
                        label,
                        note: '',
                      }),
                    }
                  : {
                      changed: false,
                      message: tr('common.conflicts.missingInFile', { file: plain(file), name }),
                    }
              }
              await safeWrite(file, serialize(next, latest.text), latest.text, {
                backup: backupAllowed(
                  file,
                  hasJsonSecret(latest.settings) || hasInlineSecret(latest.text),
                  noBackupFiles,
                ),
                locale,
              })
              const note = jsonc ? tr('common.conflicts.jsoncDoneNote') : ''
              return {
                changed: true,
                message: tr('common.conflicts.removedFromFile', { file: plain(file), label, note }),
              }
            },
          }
        : {}),
    })
  }
}

async function pushSelfShadowMcpItem(
  items: ConflictItem[],
  {
    platform,
    file,
    path,
    name = 'kioku',
    summary,
    pruneEmptyParents = true,
    jsonc = false,
    onRemove,
    locale = getLocale(),
  }: {
    platform: string
    file: string
    path: string[]
    name?: string
    summary: string
    pruneEmptyParents?: boolean
    jsonc?: boolean
    onRemove?: (name: string) => Promise<boolean | void>
    locale?: Locale
  },
): Promise<void> {
  const tr = tFor(locale)
  const label = formatContainerLabel(path, name)
  const pathId = path.length === 1 ? '' : `${path.join('/')}:`
  items.push({
    id: `${platform}:kioku:self-mcp:${file}#${pathId}${name}`,
    platform,
    tool: 'kioku',
    toolName: CONFLICT_TOOLS.kioku,
    kind: 'mcp',
    summary,
    removable: true,
    ...(jsonc ? { hint: tr('common.conflicts.jsoncHint') } : {}),
    remove: async (
      { noBackupFiles } = {
        env: process.env,
        cwd: process.cwd(),
        noBackupFiles: new Set(),
      },
    ) => {
      const removedByCli = Boolean(onRemove ? await onRemove(name) : false)
      const latest = await readConfigJson(file, jsonc, locale)
      const { next, changed } = removeKeyAtPath(latest.settings, path, name, pruneEmptyParents)
      if (!changed) {
        return removedByCli
          ? {
              changed: true,
              message: tr('common.conflicts.removedFromFile', {
                file: plain(file),
                label,
                note: '',
              }),
            }
          : {
              changed: false,
              message: tr('common.conflicts.missingInFile', { file: plain(file), name }),
            }
      }
      await safeWrite(file, serialize(next, latest.text), latest.text, {
        backup: backupAllowed(
          file,
          hasJsonSecret(latest.settings) || hasInlineSecret(latest.text),
          noBackupFiles,
        ),
        locale,
      })
      const note = jsonc ? tr('common.conflicts.jsoncDoneNote') : ''
      return {
        changed: true,
        message: tr('common.conflicts.removedFromFile', { file: plain(file), label, note }),
      }
    },
  })
}

function collectHookCommands(entry: unknown): string[] {
  if (!isPlainObject(entry)) return []
  const cmds: string[] = []
  if (typeof entry.command === 'string' && entry.command.trim()) cmds.push(entry.command)
  if (Array.isArray(entry.hooks)) {
    for (const inner of entry.hooks) {
      if (isPlainObject(inner) && typeof inner.command === 'string' && inner.command.trim()) {
        cmds.push(inner.command)
      }
    }
  }
  return cmds
}

function filterHookEntriesByTool(
  entries: unknown[],
  targetTool: string,
): { filtered: unknown[]; changed: boolean } {
  const filtered: unknown[] = []
  let changed = false
  for (const entry of entries) {
    if (!isPlainObject(entry)) {
      filtered.push(entry)
      continue
    }
    if (
      typeof entry.command === 'string' &&
      matchConflictSpec(entry.command)?.tool === targetTool
    ) {
      changed = true
      continue
    }
    if (Array.isArray(entry.hooks)) {
      const keptInner = entry.hooks.filter(
        (h) =>
          !(
            isPlainObject(h) &&
            typeof h.command === 'string' &&
            matchConflictSpec(h.command)?.tool === targetTool
          ),
      )
      if (keptInner.length < entry.hooks.length) {
        changed = true
        if (keptInner.length > 0) filtered.push({ ...entry, hooks: keptInner })
        continue
      }
    }
    filtered.push(entry)
  }
  return { filtered, changed }
}

// 扫描 { hooks: { <Event>: [ { hooks?: [{ command }] } | { command } ] } } 结构（Codex / Claude Code / Gemini 共用）
async function scanNestedHooksObject(
  items: ConflictItem[],
  { platform, file, locale = getLocale() }: { platform: string; file: string; locale?: Locale },
): Promise<void> {
  const tr = tFor(locale)
  const res = await readJsonSafe(file, false, locale)
  if (!res.ok || res.text === null || !isPlainObject(res.settings.hooks)) return

  const foundTools = new Map<string, string>()
  for (const entries of Object.values(res.settings.hooks)) {
    if (!Array.isArray(entries)) continue
    for (const entry of entries) {
      for (const cmd of collectHookCommands(entry)) {
        const matched = matchConflictSpec(cmd)
        if (matched && !foundTools.has(matched.tool)) {
          foundTools.set(matched.tool, matched.toolName)
        }
      }
    }
  }

  for (const [tool, toolName] of foundTools) {
    items.push({
      id: `${platform}:${tool}:hooks:${file}`,
      platform,
      tool,
      toolName,
      kind: 'hook',
      summary: tr('common.conflicts.hookSummary', { file: plain(file), tool: toolName }),
      removable: true,
      remove: async (
        { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
      ) => {
        const latest = await readSettings(file, locale)
        const curHooks = latest.settings.hooks
        if (!isPlainObject(curHooks)) {
          return {
            changed: false,
            message: tr('common.conflicts.noHooksInFile', { file: plain(file) }),
          }
        }
        const nextHooks: Record<string, unknown> = {}
        let changed = false
        for (const [ev, entries] of Object.entries(curHooks)) {
          if (!Array.isArray(entries)) {
            nextHooks[ev] = entries
            continue
          }
          const { filtered, changed: evChanged } = filterHookEntriesByTool(entries, tool)
          if (evChanged) changed = true
          if (filtered.length) nextHooks[ev] = filtered
        }
        if (!changed) {
          return {
            changed: false,
            message: tr('common.conflicts.hookAlreadyGone', { tool: toolName }),
          }
        }
        const next = { ...latest.settings }
        if (Object.keys(nextHooks).length) next.hooks = nextHooks
        else delete next.hooks
        await safeWrite(file, serialize(next, latest.text), latest.text, {
          backup: backupAllowed(
            file,
            hasJsonSecret(latest.settings) || hasInlineSecret(latest.text),
            noBackupFiles,
          ),
          locale,
        })
        return {
          changed: true,
          message: tr('common.conflicts.hookRemoved', { file: plain(file), tool: toolName }),
        }
      },
    })
  }
}

async function scanPathRemoval(
  items: ConflictItem[],
  {
    platform,
    tool,
    toolName,
    kind,
    target,
    summary,
    checkDir,
    beforeRemove,
    afterRemove,
    locale = getLocale(),
  }: {
    platform: string
    tool: string
    toolName: string
    kind: string
    target: string
    summary: string
    checkDir?: (dir: string) => Promise<boolean>
    beforeRemove?: () => Promise<boolean>
    afterRemove?: (ctx: { env: Env; cwd: string; noBackupFiles: Set<string> }) => Promise<void>
    locale?: Locale
  },
): Promise<void> {
  const tr = tFor(locale)
  let st
  try {
    st = await lstat(target)
  } catch {
    return
  }
  if (st.isSymbolicLink()) {
    items.push({
      id: `${platform}:${tool}:${kind}:${target}`,
      platform,
      tool,
      toolName,
      kind,
      summary,
      removable: true,
      remove: async (
        ctx = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set<string>() },
      ) => {
        const preHandled = beforeRemove ? await beforeRemove() : false
        try {
          await unlink(target)
          if (afterRemove) await afterRemove(ctx)
          return {
            changed: true,
            message: tr('common.conflicts.symlinkRemoved', { target: plain(target) }),
          }
        } catch (err) {
          if ((err as NodeJS.ErrnoException | null)?.code === 'ENOENT') {
            if (afterRemove) await afterRemove(ctx)
            return preHandled
              ? {
                  changed: true,
                  message: tr('common.conflicts.uninstalledTarget', { target: plain(target) }),
                }
              : {
                  changed: false,
                  message: tr('common.conflicts.targetGone', { target: plain(target) }),
                }
          }
          throw new KiokuFailure(
            tr('common.conflicts.removeFailedTarget', { target: plain(target) }),
          )
        }
      },
    })
    return
  }
  if (st.isDirectory()) {
    const owned = checkDir ? await checkDir(target) : true
    if (owned) {
      items.push({
        id: `${platform}:${tool}:${kind}:${target}`,
        platform,
        tool,
        toolName,
        kind,
        summary,
        removable: true,
        remove: async (
          ctx = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set<string>() },
        ) => {
          const preHandled = beforeRemove ? await beforeRemove() : false
          const existed = Boolean(await lstat(target).catch(() => null))
          if (existed) await rm(target, { recursive: true, force: true })
          if (afterRemove) await afterRemove(ctx)
          if (!existed && !preHandled) {
            return {
              changed: false,
              message: tr('common.conflicts.targetGone', { target: plain(target) }),
            }
          }
          return {
            changed: true,
            message: tr('common.conflicts.dirRemoved', { target: plain(target) }),
          }
        },
      })
    } else {
      items.push({
        id: `${platform}:${tool}:warn:${target}`,
        platform,
        tool,
        toolName,
        kind: 'warning',
        summary: tr('common.conflicts.dirUnmanaged', { summary }),
        removable: false,
      })
    }
    return
  }
  items.push({
    id: `${platform}:${tool}:warn:${target}`,
    platform,
    tool,
    toolName,
    kind: 'warning',
    summary: tr('common.conflicts.unexpectedFileType', { summary }),
    removable: false,
  })
}

// 扫描 plugins/cache 下的直接与嵌套（<marketplace>/<plugin>）冲突缓存目录
async function scanPluginCacheDir(
  items: ConflictItem[],
  {
    platform,
    cacheDir,
    locale = getLocale(),
  }: { platform: string; cacheDir: string; locale?: Locale },
): Promise<void> {
  const tr = tFor(locale)
  const topEntries = await readdir(cacheDir).catch(() => [] as string[])
  for (const name of topEntries.sort()) {
    if (name.toLowerCase().includes('kioku')) continue
    const full = join(cacheDir, name)
    const direct = matchConflictName(name)
    if (direct) {
      await scanPathRemoval(items, {
        platform,
        tool: direct.tool,
        toolName: direct.toolName,
        kind: 'plugin',
        target: full,
        summary: tr('common.conflicts.pluginCache', { path: plain(full) }),
        locale,
      })
      continue
    }
    const st = await lstat(full).catch(() => null)
    if (!st?.isDirectory()) continue
    const children = await readdir(full).catch(() => [] as string[])
    for (const child of children.sort()) {
      if (child.toLowerCase().includes('kioku')) continue
      const nested = matchConflictName(child)
      if (!nested) continue
      const nestedPath = join(full, child)
      await scanPathRemoval(items, {
        platform,
        tool: nested.tool,
        toolName: nested.toolName,
        kind: 'plugin',
        target: nestedPath,
        summary: tr('common.conflicts.pluginCache', { path: plain(nestedPath) }),
        locale,
      })
    }
  }
}

async function hasJsonName(file: string, expectedNames: string[]): Promise<boolean> {
  const res = await readJsonSafe(file)
  if (!res.ok || res.text === null) return false
  return expectedNames.includes(String(res.settings?.name ?? '').toLowerCase())
}

// ── Antigravity (agy) ────────────────────────────────────────────────────────

const AGY_CONFLICT_PLUGIN_DIRS: Array<[string, string]> = [
  ['lore', 'lore'],
  ['lore', 'lore-memory'],
  ['mem0', 'mem0'],
  ['mem0', 'openmemory'],
  ['claude-mem', 'claude-mem'],
  ['supermemory', 'supermemory'],
  ['cipher', 'cipher'],
]

async function hasAgyPluginManifest(dir: string, expectedNames: string[]): Promise<boolean> {
  for (const rel of [
    'plugin.json',
    join('.antigravity-plugin', 'plugin.json'),
    join('.gemini-plugin', 'plugin.json'),
  ]) {
    if (await hasJsonName(join(dir, rel), expectedNames)) return true
  }
  return false
}

async function removeAgyConfigPluginKey(
  configFile: string,
  pluginKey: string,
  noBackupFiles: Set<string>,
): Promise<boolean> {
  const res = await readJsonSafe(configFile)
  if (!res.ok || res.text === null || !isPlainObject(res.settings.plugins)) return false
  if (!Object.hasOwn(res.settings.plugins, pluginKey)) return false
  const latest = await readSettings(configFile)
  const curPlugins = latest.settings.plugins
  if (!isPlainObject(curPlugins) || !Object.hasOwn(curPlugins, pluginKey)) return false
  const nextPlugins = { ...curPlugins }
  delete nextPlugins[pluginKey]
  const next = { ...latest.settings }
  if (Object.keys(nextPlugins).length) next.plugins = nextPlugins
  else delete next.plugins
  await safeWrite(configFile, serialize(next, latest.text), latest.text, {
    backup: backupAllowed(
      configFile,
      hasJsonSecret(latest.settings) || hasInlineSecret(latest.text),
      noBackupFiles,
    ),
  })
  return true
}

function matchAgyHooksSpec(spec: Record<string, unknown>): Map<string, string> {
  const found = new Map<string, string>()
  for (const [evKey, entries] of Object.entries(spec)) {
    if (evKey === 'enabled' || !Array.isArray(entries)) continue
    for (const entry of entries) {
      for (const cmd of collectHookCommands(entry)) {
        const matched = matchConflictSpec(cmd)
        if (matched && !found.has(matched.tool)) {
          found.set(matched.tool, matched.toolName)
        }
      }
    }
  }
  return found
}

// 扫描 Antigravity hooks.json：顶层键为钩子名，内部包含平铺事件数组与 matcher 分组事件数组
async function scanAgyHooks(
  items: ConflictItem[],
  { file, locale = getLocale() }: { file: string; locale?: Locale },
): Promise<void> {
  const tr = tFor(locale)
  const res = await readJsonSafe(file, false, locale)
  if (!res.ok || res.text === null) return

  for (const [hookName, spec] of Object.entries(res.settings)) {
    if (!isPlainObject(spec)) continue
    const nameMatch = matchConflictName(hookName)
    if (nameMatch) {
      items.push({
        id: `agy:${nameMatch.tool}:hook:${file}#${hookName}`,
        platform: 'agy',
        tool: nameMatch.tool,
        toolName: nameMatch.toolName,
        kind: 'hook',
        summary: tr('common.conflicts.namedHookSummary', {
          hook: plain(hookName),
          file: plain(file),
        }),
        removable: true,
        remove: async (
          { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
        ) => {
          const latest = await readSettings(file, locale)
          if (!Object.hasOwn(latest.settings, hookName)) {
            return {
              changed: false,
              message: tr('common.conflicts.namedHookGone', {
                file: plain(file),
                hook: plain(hookName),
              }),
            }
          }
          const next = { ...latest.settings }
          delete next[hookName]
          await safeWrite(file, serialize(next, latest.text), latest.text, {
            backup: backupAllowed(
              file,
              hasJsonSecret(latest.settings) || hasInlineSecret(latest.text),
              noBackupFiles,
            ),
            locale,
          })
          return {
            changed: true,
            message: tr('common.conflicts.namedHookRemoved', {
              file: plain(file),
              hook: plain(hookName),
            }),
          }
        },
      })
      continue
    }

    const foundTools = matchAgyHooksSpec(spec)
    for (const [tool, toolName] of foundTools) {
      items.push({
        id: `agy:${tool}:hook:${file}#${hookName}:${tool}`,
        platform: 'agy',
        tool,
        toolName,
        kind: 'hook',
        summary: tr('common.conflicts.toolNamedHookSummary', {
          file: plain(file),
          tool: toolName,
          hook: plain(hookName),
        }),
        removable: true,
        remove: async (
          { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
        ) => {
          const latest = await readSettings(file, locale)
          const curSpec = latest.settings[hookName]
          if (!isPlainObject(curSpec)) {
            return {
              changed: false,
              message: tr('common.conflicts.namedHookGone', {
                file: plain(file),
                hook: plain(hookName),
              }),
            }
          }
          const nextSpec: Record<string, unknown> = {}
          let changed = false
          let hasAnyEvent = false
          for (const [evKey, entries] of Object.entries(curSpec)) {
            if (evKey === 'enabled' || !Array.isArray(entries)) {
              nextSpec[evKey] = entries
              continue
            }
            const { filtered, changed: evChanged } = filterHookEntriesByTool(entries, tool)
            if (evChanged) changed = true
            if (filtered.length) {
              nextSpec[evKey] = filtered
              hasAnyEvent = true
            }
          }
          if (!changed) {
            return {
              changed: false,
              message: tr('common.conflicts.hookAlreadyGone', { tool: toolName }),
            }
          }
          const next = { ...latest.settings }
          if (hasAnyEvent) next[hookName] = nextSpec
          else delete next[hookName]
          await safeWrite(file, serialize(next, latest.text), latest.text, {
            backup: backupAllowed(
              file,
              hasJsonSecret(latest.settings) || hasInlineSecret(latest.text),
              noBackupFiles,
            ),
            locale,
          })
          return {
            changed: true,
            message: tr('common.conflicts.toolNamedHookRemoved', {
              file: plain(file),
              tool: toolName,
              hook: plain(hookName),
            }),
          }
        },
      })
    }
  }
}

function matchAgyPluginPath(rawPath: string): MatchedConflictTool | null {
  const trimmed = rawPath.trim()
  if (!trimmed || isKiokuSpec(trimmed)) return null
  const tail =
    trimmed
      .replace(/[/\\]+$/, '')
      .split(/[/\\]/)
      .pop() ?? ''
  if (isKiokuSelfName(tail)) return null
  return matchConflictName(tail) ?? matchConflictSpec(trimmed)
}

async function scanAgyPluginsJson(
  items: ConflictItem[],
  { file, locale = getLocale() }: { file: string; locale?: Locale },
): Promise<void> {
  const tr = tFor(locale)
  const res = await readJsonSafe(file, false, locale)
  if (!res.ok || res.text === null) return

  for (const field of ['entries', 'inherits'] as const) {
    const list = res.settings[field]
    if (!Array.isArray(list)) continue
    for (const entry of list) {
      if (!isPlainObject(entry)) continue
      const entryPath = typeof entry.path === 'string' ? entry.path : ''
      const entryKey = entryPath || serializeSpec(entry)
      const pathMatch = matchAgyPluginPath(entryPath)
      if (pathMatch) {
        const entryDisplay = plain(entryPath || pathMatch.toolName)
        items.push({
          id: `agy:${pathMatch.tool}:plugins-json:${file}#${field}:${entryKey}`,
          platform: 'agy',
          tool: pathMatch.tool,
          toolName: pathMatch.toolName,
          kind: 'plugin',
          summary: tr('common.conflicts.fieldEntrySummary', {
            file: plain(file),
            field,
            entry: entryDisplay,
          }),
          removable: true,
          remove: async (
            { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
          ) => {
            const latest = await readSettings(file, locale)
            const curList = latest.settings[field]
            if (!Array.isArray(curList)) {
              return {
                changed: false,
                message: tr('common.conflicts.fieldGone', { file: plain(file), field }),
              }
            }
            const filtered = curList.filter((item) => {
              const p = isPlainObject(item) && typeof item.path === 'string' ? item.path : ''
              return (p || serializeSpec(item)) !== entryKey
            })
            if (filtered.length === curList.length) {
              return {
                changed: false,
                message: tr('common.conflicts.entryGone', { entry: entryDisplay }),
              }
            }
            const next = { ...latest.settings }
            if (filtered.length) next[field] = filtered
            else delete next[field]
            await safeWrite(file, serialize(next, latest.text), latest.text, {
              backup: backupAllowed(
                file,
                hasJsonSecret(latest.settings) || hasInlineSecret(latest.text),
                noBackupFiles,
              ),
              locale,
            })
            return {
              changed: true,
              message: tr('common.conflicts.fieldEntryRemoved', {
                file: plain(file),
                field,
                entry: entryDisplay,
              }),
            }
          },
        })
        continue
      }

      if (!Array.isArray(entry.include_only)) continue
      const seenInclude = new Set<string>()
      for (const rawItem of entry.include_only) {
        if (typeof rawItem !== 'string' || seenInclude.has(rawItem)) continue
        const incMatch = matchConflictName(rawItem) ?? matchConflictSpec(rawItem)
        if (!incMatch) continue
        seenInclude.add(rawItem)
        items.push({
          id: `agy:${incMatch.tool}:plugins-json-include:${file}#${field}:${entryKey}:${rawItem}`,
          platform: 'agy',
          tool: incMatch.tool,
          toolName: incMatch.toolName,
          kind: 'plugin',
          summary: tr('common.conflicts.includeOnlySummary', {
            file: plain(file),
            field,
            entry: plain(entryPath || incMatch.toolName),
            item: plain(rawItem),
          }),
          removable: true,
          remove: async (
            { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
          ) => {
            const latest = await readSettings(file, locale)
            const curList = latest.settings[field]
            if (!Array.isArray(curList)) {
              return {
                changed: false,
                message: tr('common.conflicts.fieldGone', { file: plain(file), field }),
              }
            }
            let changed = false
            const nextList: unknown[] = []
            for (const item of curList) {
              if (!isPlainObject(item) || !Array.isArray(item.include_only)) {
                nextList.push(item)
                continue
              }
              const itemPath = typeof item.path === 'string' ? item.path : ''
              const matchesEntry = entryPath
                ? itemPath === entryPath
                : item.include_only.includes(rawItem)
              if (!matchesEntry || !item.include_only.includes(rawItem)) {
                nextList.push(item)
                continue
              }
              changed = true
              const nextInclude = item.include_only.filter((x) => x !== rawItem)
              if (nextInclude.length > 0) {
                nextList.push({ ...item, include_only: nextInclude })
              }
            }
            if (!changed) {
              return {
                changed: false,
                message: tr('common.conflicts.entryGone', { entry: plain(rawItem) }),
              }
            }
            const next = { ...latest.settings }
            if (nextList.length) next[field] = nextList
            else delete next[field]
            await safeWrite(file, serialize(next, latest.text), latest.text, {
              backup: backupAllowed(
                file,
                hasJsonSecret(latest.settings) || hasInlineSecret(latest.text),
                noBackupFiles,
              ),
              locale,
            })
            return {
              changed: true,
              message: tr('common.conflicts.includeOnlyRemoved', {
                file: plain(file),
                field,
                item: plain(rawItem),
              }),
            }
          },
        })
      }
    }
  }
}

async function scanAgyConflicts(
  items: ConflictItem[],
  {
    env,
    cwd,
    locale,
    includeSelf,
  }: { env: Env; cwd: string; locale: Locale; includeSelf: boolean },
) {
  const tr = tFor(locale)
  const home = agyHome(env)
  const includeLegacy = !env.AGY_HOME && hasExplicitOrHostHome(env)
  const legacyDirs = includeLegacy
    ? [
        join(userHomeOf(env), '.gemini', 'antigravity'),
        join(userHomeOf(env), '.gemini', 'antigravity-ide'),
        join(userHomeOf(env), '.gemini', 'antigravity-cli'),
      ]
    : []

  const mcpFiles = uniquePaths([
    agyMcpFile(env),
    join(cwd, '.agents', 'mcp_config.json'),
    ...legacyDirs.map((dir) => join(dir, 'mcp_config.json')),
  ])
  for (const file of mcpFiles) {
    await scanJsonMcp(items, { platform: 'agy', file, containerKey: 'mcpServers', locale })
  }

  if (includeSelf) {
    for (const dir of legacyDirs) {
      const legacyFile = join(dir, 'mcp_config.json')
      const res = await readJsonSafe(legacyFile, false, locale)
      if (!res.ok || res.text === null) continue
      const container = getNestedObject(res.settings, ['mcpServers'])
      if (!container || !Object.hasOwn(container, 'kioku')) continue
      await pushSelfShadowMcpItem(items, {
        platform: 'agy',
        file: legacyFile,
        path: ['mcpServers'],
        summary: tr('commands.clean.selfShadowAgyLegacy', {
          file: plain(legacyFile),
          label: 'mcpServers.kioku',
        }),
        locale,
      })
    }
  }

  const hookFiles = uniquePaths([
    join(home, 'hooks.json'),
    join(cwd, '.agents', 'hooks.json'),
    ...legacyDirs.map((dir) => join(dir, 'hooks.json')),
  ])
  for (const file of hookFiles) {
    await scanAgyHooks(items, { file, locale })
  }

  const configFile = join(home, 'config.json')
  const handledConfigKeys = new Set<string>()
  for (const [tool, dirName] of AGY_CONFLICT_PLUGIN_DIRS) {
    const dirs = uniquePaths([
      join(home, 'plugins', dirName),
      join(cwd, '.agents', 'plugins', dirName),
    ])
    for (const dir of dirs) {
      const isGlobalPlugin = samePath(dir, join(home, 'plugins', dirName))
      const beforeCount = items.length
      await scanPathRemoval(items, {
        platform: 'agy',
        tool,
        toolName: CONFLICT_TOOLS[tool],
        kind: 'plugin',
        target: dir,
        summary: tr('common.conflicts.pluginDir', { dir: plain(dir) }),
        checkDir: (p) => hasAgyPluginManifest(p, [...new Set([dirName, tool])]),
        locale,
        ...(isGlobalPlugin
          ? {
              afterRemove: async ({ noBackupFiles }) => {
                await removeAgyConfigPluginKey(configFile, dirName, noBackupFiles).catch(() => {})
              },
            }
          : {}),
      })
      if (isGlobalPlugin && items.length > beforeCount && items[items.length - 1].removable) {
        handledConfigKeys.add(dirName)
      }
    }
  }

  const cfgRes = await readJsonSafe(configFile, false, locale)
  if (cfgRes.ok && cfgRes.text !== null && isPlainObject(cfgRes.settings.plugins)) {
    for (const pluginKey of Object.keys(cfgRes.settings.plugins)) {
      if (handledConfigKeys.has(pluginKey)) continue
      const matched = matchConflictName(pluginKey)
      if (!matched) continue
      items.push({
        id: `agy:${matched.tool}:config-plugin:${configFile}#${pluginKey}`,
        platform: 'agy',
        tool: matched.tool,
        toolName: matched.toolName,
        kind: 'plugin',
        summary: tr('common.conflicts.pluginConfig', {
          key: plain(pluginKey),
          file: plain(configFile),
        }),
        removable: true,
        remove: async (
          { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
        ) => {
          const changed = await removeAgyConfigPluginKey(configFile, pluginKey, noBackupFiles)
          return changed
            ? {
                changed: true,
                message: tr('common.conflicts.pluginConfigRemoved', {
                  file: plain(configFile),
                  key: plain(pluginKey),
                }),
              }
            : {
                changed: false,
                message: tr('common.conflicts.pluginConfigGone', {
                  file: plain(configFile),
                  key: plain(pluginKey),
                }),
              }
        },
      })
    }
  }

  for (const file of uniquePaths([
    join(home, 'plugins.json'),
    join(cwd, '.agents', 'plugins.json'),
  ])) {
    await scanAgyPluginsJson(items, { file, locale })
  }
}

// ── Gemini CLI (gemini) ──────────────────────────────────────────────────────

const GEMINI_CONFLICT_EXTENSIONS: Array<[string, string]> = [
  ['lore', 'lore'],
  ['mem0', 'mem0'],
  ['mem0', 'openmemory'],
  ['claude-mem', 'claude-mem'],
  ['supermemory', 'supermemory'],
  ['cipher', 'cipher'],
]

async function scanGeminiConflicts(
  items: ConflictItem[],
  { env, cwd, locale }: { env: Env; cwd: string; locale: Locale },
) {
  const tr = tFor(locale)
  const home = geminiHome(env)
  const geminiBin = resolvePlatformCommand('gemini', env)

  for (const file of uniquePaths([
    geminiSettingsFile(env),
    join(cwd, '.gemini', 'settings.json'),
  ])) {
    await scanJsonMcp(items, {
      platform: 'gemini',
      file,
      containerKey: 'mcpServers',
      locale,
    })
    await scanNestedHooksObject(items, { platform: 'gemini', file, locale })
  }

  for (const [tool, dirName] of GEMINI_CONFLICT_EXTENSIONS) {
    const userExtDir = join(home, 'extensions', dirName)
    for (const dir of uniquePaths([userExtDir, join(cwd, '.gemini', 'extensions', dirName)])) {
      const isUserExt = samePath(dir, userExtDir)
      await scanPathRemoval(items, {
        platform: 'gemini',
        tool,
        toolName: CONFLICT_TOOLS[tool],
        kind: 'plugin',
        target: dir,
        summary: tr('common.conflicts.geminiExt', { dir: plain(dir) }),
        checkDir: (p) =>
          hasJsonName(join(p, 'gemini-extension.json'), [...new Set([dirName, tool])]),
        locale,
        ...(isUserExt && geminiBin
          ? {
              beforeRemove: async () => (await uninstallGeminiExtensionCli(dirName, env)).ok,
            }
          : {}),
      })
    }
  }
}

// ── Claude Code (claude-code) ────────────────────────────────────────────────

const CLAUDE_CONFLICT_PLUGINS = [
  { prefix: 'lore@', tool: 'lore', toolName: CONFLICT_TOOLS.lore },
  { prefix: 'lore-memory@', tool: 'lore', toolName: CONFLICT_TOOLS.lore },
  { prefix: 'claude-mem@', tool: 'claude-mem', toolName: CONFLICT_TOOLS['claude-mem'] },
  { prefix: 'mem0@', tool: 'mem0', toolName: CONFLICT_TOOLS.mem0 },
  { prefix: 'openmemory@', tool: 'mem0', toolName: CONFLICT_TOOLS.mem0 },
  { prefix: 'supermemory@', tool: 'supermemory', toolName: CONFLICT_TOOLS.supermemory },
  { prefix: 'cipher@', tool: 'cipher', toolName: CONFLICT_TOOLS.cipher },
]

function matchClaudeConflictPlugin(pluginId: string) {
  const normalized = pluginId.trim().toLowerCase()
  return CLAUDE_CONFLICT_PLUGINS.find((p) => normalized.startsWith(p.prefix)) ?? null
}

async function scanClaudeConflicts(
  items: ConflictItem[],
  {
    env,
    cwd,
    locale,
    includeSelf,
  }: { env: Env; cwd: string; locale: Locale; includeSelf: boolean },
) {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const home = claudeHome(env)
  const userSettingsFile = join(home, 'settings.json')
  const claudeBin = resolvePlatformCommand('claude-code', env)
  const hasClaude = claudeBin !== null
  const selfMcpCandidates: Array<{
    file: string
    path: string[]
    pruneEmptyParents: boolean
    onRemove?: (name: string) => Promise<boolean | void>
  }> = []
  const kiokuPluginStates = new Map<string, boolean>()
  let hasInstalledKiokuPlugin = false

  const removeClaudeMcp = async (name: string) => {
    if (!claudeBin) return false
    const res = await captureInDir(claudeBin, ['mcp', 'remove', name], env, {
      cwd,
      timeout: 15_000,
    })
    return res.ok
  }
  const removeClaudeProjectMcp = async (name: string) => {
    if (!claudeBin) return false
    const res = await captureInDir(claudeBin, ['mcp', 'remove', name, '--scope', 'project'], env, {
      cwd,
      timeout: 15_000,
    })
    return res.ok
  }

  // ~/.claude.json（顶层与当前项目 local scope 的 projects[cwd].mcpServers）
  const claudeJson = claudeJsonFile(env)
  if (claudeJson) {
    await scanJsonMcp(items, {
      platform: 'claude-code',
      file: claudeJson,
      containerKey: 'mcpServers',
      onRemove: removeClaudeMcp,
      locale,
    })
    const claudeJsonRes = await readJsonSafe(claudeJson, false, locale)
    if (claudeJsonRes.ok && claudeJsonRes.text !== null) {
      const topMcp = getNestedObject(claudeJsonRes.settings, ['mcpServers'])
      if (topMcp && Object.hasOwn(topMcp, 'kioku')) {
        selfMcpCandidates.push({
          file: claudeJson,
          path: ['mcpServers'],
          pruneEmptyParents: true,
          onRemove: removeClaudeMcp,
        })
      }
    }
    if (
      claudeJsonRes.ok &&
      claudeJsonRes.text !== null &&
      isPlainObject(claudeJsonRes.settings.projects)
    ) {
      const realCwd = await realpath(cwd).catch(() => null)
      for (const projectKey of Object.keys(claudeJsonRes.settings.projects)) {
        const matchedCwd =
          samePath(projectKey, cwd) ||
          (realCwd !== null &&
            (samePath(projectKey, realCwd) ||
              samePath(await realpath(projectKey).catch(() => projectKey), realCwd)))
        if (!matchedCwd) continue
        const projMcp = getNestedObject(claudeJsonRes.settings, [
          'projects',
          projectKey,
          'mcpServers',
        ])
        if (projMcp && Object.hasOwn(projMcp, 'kioku')) {
          selfMcpCandidates.push({
            file: claudeJson,
            path: ['projects', projectKey, 'mcpServers'],
            pruneEmptyParents: false,
            onRemove: removeClaudeMcp,
          })
        }
        await scanJsonMcp(items, {
          platform: 'claude-code',
          file: claudeJson,
          containerPath: ['projects', projectKey, 'mcpServers'],
          pruneEmptyParents: false,
          onRemove: removeClaudeMcp,
          locale,
        })
      }
    }
  }

  // 项目 .mcp.json
  const projectMcpFile = join(cwd, '.mcp.json')
  await scanJsonMcp(items, {
    platform: 'claude-code',
    file: projectMcpFile,
    containerKey: 'mcpServers',
    onRemove: removeClaudeProjectMcp,
    locale,
  })
  const projectMcpRes = await readJsonSafe(projectMcpFile, false, locale)
  if (
    projectMcpRes.ok &&
    projectMcpRes.text !== null &&
    Object.hasOwn(getNestedObject(projectMcpRes.settings, ['mcpServers']) ?? {}, 'kioku')
  ) {
    selfMcpCandidates.push({
      file: projectMcpFile,
      path: ['mcpServers'],
      pruneEmptyParents: true,
      onRemove: removeClaudeProjectMcp,
    })
  }

  // 用户级与项目级 settings.json（绝不触碰独立产品 Claude Desktop 的 claude_desktop_config.json）
  const settingsFiles = uniquePaths([
    userSettingsFile,
    join(cwd, '.claude', 'settings.json'),
    join(cwd, '.claude', 'settings.local.json'),
  ])
  const seenPluginIds = new Set<string>()

  for (const settingsFile of settingsFiles) {
    const isUserSettings = samePath(settingsFile, userSettingsFile)
    await scanJsonMcp(items, {
      platform: 'claude-code',
      file: settingsFile,
      containerKey: 'mcpServers',
      onRemove: isUserSettings ? removeClaudeMcp : undefined,
      locale,
    })
    await scanNestedHooksObject(items, { platform: 'claude-code', file: settingsFile, locale })

    const res = await readJsonSafe(settingsFile, false, locale)
    if (!res.ok || res.text === null) continue
    const settingsMcp = getNestedObject(res.settings, ['mcpServers'])
    if (settingsMcp && Object.hasOwn(settingsMcp, 'kioku')) {
      selfMcpCandidates.push({
        file: settingsFile,
        path: ['mcpServers'],
        pruneEmptyParents: true,
        ...(isUserSettings ? { onRemove: removeClaudeMcp } : {}),
      })
    }

    const enabled = res.settings.enabledPlugins
    if (isPlainObject(enabled)) {
      for (const [pluginId, on] of Object.entries(enabled)) {
        const lowerId = pluginId.toLowerCase()
        if (lowerId.startsWith('kioku@')) {
          if (typeof on === 'boolean') kiokuPluginStates.set(lowerId, on)
          continue
        }
        if (on !== true) continue
        const match = matchClaudeConflictPlugin(pluginId)
        if (!match) continue
        seenPluginIds.add(pluginId.toLowerCase())
        items.push({
          id: `claude-code:${match.tool}:plugin:${settingsFile}#${pluginId}`,
          platform: 'claude-code',
          tool: match.tool,
          toolName: match.toolName,
          kind: 'plugin',
          summary: tr('common.conflicts.pluginInFile', {
            pluginId: plain(pluginId),
            file: plain(settingsFile),
          }),
          removable: true,
          remove: async (
            { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
          ) => {
            const removedByCli = isUserSettings
              ? (await uninstallClaudePluginCli(pluginId, env)).ok
              : false
            const latest = await readSettings(settingsFile, locale)
            const curEnabled = latest.settings.enabledPlugins
            let fileChanged = false
            if (isPlainObject(curEnabled) && Object.hasOwn(curEnabled, pluginId)) {
              const next = { ...latest.settings }
              const nextPlugins = { ...curEnabled }
              delete nextPlugins[pluginId]
              if (Object.keys(nextPlugins).length) next.enabledPlugins = nextPlugins
              else delete next.enabledPlugins
              await safeWrite(settingsFile, serialize(next, latest.text), latest.text, {
                backup: backupAllowed(
                  settingsFile,
                  hasJsonSecret(latest.settings) || hasInlineSecret(latest.text),
                  noBackupFiles,
                ),
                locale,
              })
              fileChanged = true
            }
            if (!fileChanged && !removedByCli) {
              return {
                changed: false,
                message: tr('common.conflicts.missingInFile', {
                  file: plain(settingsFile),
                  name: plain(pluginId),
                }),
              }
            }
            return {
              changed: true,
              message: tr('common.conflicts.claudeUninstalled', { pluginId: plain(pluginId) }),
            }
          },
        })
      }
    }

    const envMap = res.settings.env
    if (isPlainObject(envMap)) {
      const foundKeys = LORE_ENV_KEYS.filter((k) => Object.hasOwn(envMap, k))
      if (foundKeys.length) {
        items.push({
          id: `claude-code:lore:env:${settingsFile}`,
          platform: 'claude-code',
          tool: 'lore',
          toolName: 'Lore',
          kind: 'env',
          summary: tr('common.conflicts.envKeysSummary', {
            file: plain(settingsFile),
            keys: foundKeys.join(sep),
          }),
          removable: true,
          remove: async (
            { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
          ) => {
            const latest = await readSettings(settingsFile, locale)
            const curEnv = latest.settings.env
            if (!isPlainObject(curEnv)) {
              return {
                changed: false,
                message: tr('common.conflicts.envSectionGone', { file: plain(settingsFile) }),
              }
            }
            const nextEnv = { ...curEnv }
            let changed = false
            for (const k of LORE_ENV_KEYS) {
              if (Object.hasOwn(nextEnv, k)) {
                delete nextEnv[k]
                changed = true
              }
            }
            if (!changed) return { changed: false, message: tr('common.conflicts.envCleaned') }
            const next = { ...latest.settings }
            if (Object.keys(nextEnv).length) next.env = nextEnv
            else delete next.env
            await safeWrite(settingsFile, serialize(next, latest.text), latest.text, {
              backup: backupAllowed(settingsFile, true, noBackupFiles),
              locale,
            })
            return {
              changed: true,
              message: tr('common.conflicts.envRemoved', { file: plain(settingsFile) }),
            }
          },
        })
      }
    }
  }

  // installed_plugins.json 中残留的已安装冲突插件（无 CLI 时与 settings.json 一次同时清理）
  const installedFile = join(home, 'plugins', 'installed_plugins.json')
  const installedRes = await readJsonSafe(installedFile, false, locale)
  if (installedRes.ok && installedRes.text !== null) {
    const usesNestedPlugins = isPlainObject(installedRes.settings.plugins)
    const container = usesNestedPlugins
      ? (installedRes.settings.plugins as Record<string, unknown>)
      : installedRes.settings
    const seenInstalledIds = new Set<string>()
    for (const pluginId of Object.keys(container)) {
      const normalized = pluginId.toLowerCase()
      if (normalized.startsWith('kioku@')) {
        if (kiokuPluginStates.get(normalized) !== false) {
          const rawEntry = container[pluginId]
          const records = Array.isArray(rawEntry) ? rawEntry : [rawEntry]
          if (records.some((rec) => !isPlainObject(rec) || rec.enabled !== false)) {
            hasInstalledKiokuPlugin = true
          }
        }
        continue
      }
      if (seenInstalledIds.has(normalized)) continue
      if (hasClaude && seenPluginIds.has(normalized)) continue
      const match = matchClaudeConflictPlugin(pluginId)
      if (!match) continue
      seenInstalledIds.add(normalized)
      seenPluginIds.add(normalized)
      items.push({
        id: `claude-code:${match.tool}:installed:${pluginId}`,
        platform: 'claude-code',
        tool: match.tool,
        toolName: match.toolName,
        kind: 'plugin',
        summary: tr('common.conflicts.installedPluginInFile', {
          pluginId: plain(pluginId),
          file: plain(installedFile),
        }),
        removable: true,
        remove: async (
          { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
        ) => {
          const uninstalledByCli = (await uninstallClaudePluginCli(pluginId, env)).ok
          const latest = await readSettings(installedFile, locale)
          const path = isPlainObject(latest.settings.plugins) ? ['plugins'] : []
          const targetObj = path.length
            ? (latest.settings.plugins as Record<string, unknown>)
            : latest.settings
          let changed = false
          if (Object.hasOwn(targetObj, pluginId)) {
            const nextContainer = { ...targetObj }
            delete nextContainer[pluginId]
            const next = path.length
              ? { ...latest.settings, plugins: nextContainer }
              : nextContainer
            await safeWrite(installedFile, serialize(next, latest.text), latest.text, {
              backup: backupAllowed(
                installedFile,
                hasJsonSecret(latest.settings) || hasInlineSecret(latest.text),
                noBackupFiles,
              ),
              locale,
            })
            changed = true
          }
          if (!changed && !uninstalledByCli) {
            return {
              changed: false,
              message: tr('common.conflicts.missingInFile', {
                file: plain(installedFile),
                name: plain(pluginId),
              }),
            }
          }
          return {
            changed: true,
            message: tr('common.conflicts.claudeUninstalled', { pluginId: plain(pluginId) }),
          }
        },
      })
    }
  }

  await scanPluginCacheDir(items, {
    platform: 'claude-code',
    cacheDir: join(home, 'plugins', 'cache'),
    locale,
  })

  const guidanceFile = join(home, 'lore-guidance.md')
  if ((await lstat(guidanceFile).catch(() => null))?.isFile()) {
    items.push({
      id: `claude-code:lore:guidance:${guidanceFile}`,
      platform: 'claude-code',
      tool: 'lore',
      toolName: 'Lore',
      kind: 'guidance',
      summary: tr('common.conflicts.guidanceFile', { file: plain(guidanceFile) }),
      removable: true,
      remove: async () => {
        if (!(await lstat(guidanceFile).catch(() => null))) {
          return {
            changed: false,
            message: tr('common.conflicts.targetGone', { target: plain(guidanceFile) }),
          }
        }
        await rm(guidanceFile, { force: true })
        return {
          changed: true,
          message: tr('common.conflicts.deletedFile', { file: plain(guidanceFile) }),
        }
      },
    })
  }

  const claudeMd = join(home, 'CLAUDE.md')
  const mdText = await readText(claudeMd, locale).catch(() => null)
  if (mdText !== null) {
    const lines = mdText.split(/\r?\n/)
    const hasImport = lines.some((line) => LORE_GUIDANCE_IMPORT.test(line))
    if (hasImport) {
      items.push({
        id: `claude-code:lore:guidance-import:${claudeMd}`,
        platform: 'claude-code',
        tool: 'lore',
        toolName: 'Lore',
        kind: 'guidance',
        summary: tr('common.conflicts.loreImportLine', { file: plain(claudeMd) }),
        removable: true,
        remove: async (
          { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
        ) => {
          const latest = await readText(claudeMd, locale)
          if (latest === null) {
            return {
              changed: false,
              message: tr('common.conflicts.targetGone', { target: plain(claudeMd) }),
            }
          }
          const eol = latest.includes('\r\n') ? '\r\n' : '\n'
          const filtered = latest.split(/\r?\n/).filter((line) => !LORE_GUIDANCE_IMPORT.test(line))
          while (filtered.length && filtered[0] === '') filtered.shift()
          const next = filtered.join(eol)
          const normalized =
            next && latest.endsWith('\n') && !next.endsWith(eol) ? `${next}${eol}` : next
          if (normalized === latest) {
            return { changed: false, message: tr('common.conflicts.importLineGone') }
          }
          await safeWrite(claudeMd, normalized, latest, {
            backup: backupAllowed(claudeMd, hasInlineSecret(latest), noBackupFiles),
            locale,
          })
          return {
            changed: true,
            message: tr('common.conflicts.loreImportRemoved', { file: plain(claudeMd) }),
          }
        },
      })
    } else if (/\blore_(?:boot|search|get_node)\b/i.test(mdText)) {
      items.push({
        id: `claude-code:lore:guidance-manual:${claudeMd}`,
        platform: 'claude-code',
        tool: 'lore',
        toolName: 'Lore',
        kind: 'warning',
        summary: tr('common.conflicts.manualLoreGuidance', { file: plain(claudeMd) }),
        removable: false,
      })
    }
  }

  const hasKiokuPlugin = hasInstalledKiokuPlugin || [...kiokuPluginStates.values()].some(Boolean)
  if (includeSelf && (hasKiokuPlugin || selfMcpCandidates.length >= 2)) {
    // 未启用插件但存在多份手写 mcpServers.kioku 时保留首份，仅标记多余副本避免一键断连
    const duplicateCandidates = hasKiokuPlugin ? selfMcpCandidates : selfMcpCandidates.slice(1)
    for (const candidate of duplicateCandidates) {
      const label = formatContainerLabel(candidate.path, 'kioku')
      await pushSelfShadowMcpItem(items, {
        platform: 'claude-code',
        file: candidate.file,
        path: candidate.path,
        pruneEmptyParents: candidate.pruneEmptyParents,
        ...(candidate.onRemove ? { onRemove: candidate.onRemove } : {}),
        summary: tr('commands.clean.selfShadowClaude', {
          file: plain(candidate.file),
          label,
        }),
        locale,
      })
    }
  }
}

// ── Codex (codex) ────────────────────────────────────────────────────────────

// 按行扫描 Codex config.toml 里除 kioku 之外的插件段、市场段与 MCP 段，复用 codex.ts 的标题解析
function scanCodexTomlSections(text: string) {
  const eol = text?.includes('\r\n') ? '\r\n' : '\n'
  const lines = text ? text.split(/\r?\n/) : []
  const sections: Array<{ name: string; indices: number[] }> = []
  let current: { name: string; indices: number[] } | null = null
  let depth = 0

  const finish = () => {
    if (!current) return
    while (current.indices.length && /^\s*(#.*)?$/.test(lines[current.indices.at(-1)!])) {
      current.indices.pop()
    }
    if (current.indices.length) sections.push(current)
    current = null
  }

  lines.forEach((line, index) => {
    const header = depth === 0 ? headerOf(line) : null
    if (header !== null) {
      finish()
      current = { name: header, indices: [index] }
      return
    }
    depth = Math.max(0, depth + bracketDelta(line))
    if (current) current.indices.push(index)
  })
  finish()

  return { eol, lines, sections }
}

function removeTomlSections(text: string, targetPrefixes: string[]): string {
  const { eol, lines, sections } = scanCodexTomlSections(text)
  const owned = new Set<number>()
  for (const sec of sections) {
    if (targetPrefixes.some((prefix) => sec.name === prefix || sec.name.startsWith(`${prefix}.`))) {
      for (const idx of sec.indices) owned.add(idx)
    }
  }
  if (!owned.size) return text
  const kept: string[] = []
  lines.forEach((line, index) => {
    if (owned.has(index)) return
    if (line === '' && owned.has(index - 1) && (kept.at(-1) ?? '') === '') return
    kept.push(line)
  })
  while (kept.length && kept.at(-1) === '') kept.pop()
  return kept.length ? `${kept.join(eol)}${eol}` : ''
}

const CODEX_INLINE_MCP_CANDIDATES = new Set([
  'lore',
  'lore-memory',
  'lore-skills',
  'mem0',
  'mem0-mcp',
  'openmemory',
  'supermemory',
  'claude-mem',
  'cipher',
  'hindsight',
])

// 统计 TOML 单行去除引号字符串与注释后的方括号、花括号净增量
function stripTomlQuotesAndComments(line: string): string {
  let out = ''
  let quote: '"' | "'" | null = null
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quote) {
      if (quote === '"' && ch === '\\' && i + 1 < line.length) {
        i++
        continue
      }
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '#') break
    out += ch
  }
  return out
}

function delimitersDelta(line: string): { brackets: number; braces: number } {
  const bare = stripTomlQuotesAndComments(line)
  let brackets = 0
  let braces = 0
  for (const ch of bare) {
    if (ch === '[') brackets++
    else if (ch === ']') brackets--
    else if (ch === '{') braces++
    else if (ch === '}') braces--
  }
  return { brackets, braces }
}

// 扫描 mcp_servers = { ... } 内部（支持单行与多行嵌套花括号），仅提取顶层（braceDepth === 1）键名
function scanTopInlineMcpLine(
  line: string,
  startBraceDepth: number,
  startIndex: number,
  found: Set<string>,
): { braceDepth: number; exited: boolean } {
  let braceDepth = startBraceDepth
  let quote: '"' | "'" | null = null
  let token = ''
  let tokenQuoted = false
  for (let i = startIndex; i < line.length; i++) {
    const ch = line[i]
    if (quote) {
      if (quote === '"' && ch === '\\' && i + 1 < line.length) {
        token += line[++i]
        continue
      }
      if (ch === quote) {
        quote = null
        continue
      }
      if (braceDepth === 1) token += ch
      continue
    }
    if (ch === '#') break
    if (ch === '"' || ch === "'") {
      quote = ch
      if (braceDepth === 1) {
        token = ''
        tokenQuoted = true
      }
      continue
    }
    if (ch === '{') {
      braceDepth++
      token = ''
      tokenQuoted = false
      continue
    }
    if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1)
      token = ''
      tokenQuoted = false
      if (braceDepth === 0) return { braceDepth: 0, exited: true }
      continue
    }
    if (braceDepth !== 1) continue
    if (ch === '=' || ch === '.') {
      const candidate = token.trim().toLowerCase()
      if (candidate && CODEX_INLINE_MCP_CANDIDATES.has(candidate)) found.add(candidate)
      token = ''
      tokenQuoted = false
      continue
    }
    if (ch === ',') {
      token = ''
      tokenQuoted = false
      continue
    }
    if (!tokenQuoted && /[A-Za-z0-9_-]/.test(ch)) {
      token += ch
    } else if (!/\s/.test(ch)) {
      token = ''
      tokenQuoted = false
    }
  }
  return { braceDepth, exited: false }
}

// 只在顶层 mcp_servers.* / mcp_servers = { ... } 或 [mcp_servers] 段内识别行内表与带点键，避免误报其他段
function findCodexInlineMcpServers(text: string): Set<string> {
  const found = new Set<string>()
  const lines = text ? text.split(/\r?\n/) : []
  let currentSection = ''
  let bracketDepth = 0
  let braceDepth = 0
  let inTopInlineMcp = false

  for (const line of lines) {
    const atTop = bracketDepth === 0 && braceDepth === 0 && !inTopInlineMcp
    const header = atTop ? headerOf(line) : null
    if (header !== null) {
      currentSection = header.trim()
      inTopInlineMcp = false
      continue
    }

    if (inTopInlineMcp) {
      const step = scanTopInlineMcpLine(line, braceDepth, 0, found)
      braceDepth = step.braceDepth
      bracketDepth = Math.max(0, bracketDepth + delimitersDelta(line).brackets)
      if (step.exited) inTopInlineMcp = false
      continue
    }

    if (bracketDepth === 0 && braceDepth === 0) {
      const dotted =
        /^\s*mcp_servers\s*\.\s*(?:"([^"\\]+)"|'([^'\\]+)'|([A-Za-z0-9_-]+))\s*[.=]/.exec(line)
      const dottedName = dotted?.[1] ?? dotted?.[2] ?? dotted?.[3]
      if (dottedName && CODEX_INLINE_MCP_CANDIDATES.has(dottedName.toLowerCase())) {
        found.add(dottedName.toLowerCase())
      }
      const inlineMatch = currentSection === '' ? /^\s*mcp_servers\s*=\s*\{/.exec(line) : null
      if (inlineMatch) {
        const openBraceIdx = line.indexOf('{', inlineMatch.index)
        const step = scanTopInlineMcpLine(line, 1, openBraceIdx + 1, found)
        braceDepth = step.braceDepth
        bracketDepth = Math.max(0, bracketDepth + delimitersDelta(line).brackets)
        inTopInlineMcp = !step.exited && braceDepth > 0
        continue
      }
      if (
        currentSection === 'mcp_servers' ||
        currentSection === '"mcp_servers"' ||
        currentSection === "'mcp_servers'"
      ) {
        const keyMatch = /^\s*(?:"([^"\\]+)"|'([^'\\]+)'|([A-Za-z0-9_-]+))\s*(?:\.|\s*=\s*\{)/.exec(
          line,
        )
        const name = keyMatch?.[1] ?? keyMatch?.[2] ?? keyMatch?.[3]
        if (name && CODEX_INLINE_MCP_CANDIDATES.has(name.toLowerCase())) {
          found.add(name.toLowerCase())
        }
      }
    }

    const delta = delimitersDelta(line)
    bracketDepth = Math.max(0, bracketDepth + delta.brackets)
    braceDepth = Math.max(0, braceDepth + delta.braces)
  }

  return found
}

async function scanCodexTomlFile(
  items: ConflictItem[],
  {
    cfgPath,
    env,
    codexBin,
    isUserConfig,
    locale = getLocale(),
  }: { cfgPath: string; env: Env; codexBin: string | null; isUserConfig: boolean; locale?: Locale },
): Promise<void> {
  const tr = tFor(locale)
  const text = await readText(cfgPath, locale).catch(() => null)
  if (text === null) return

  const { lines, sections } = scanCodexTomlSections(text)
  // 把 [mcp_servers.<name>] / [marketplaces.<name>] 和各自子段归成一组
  const mcpGroups = new Map<string, { root: string; lines: string[] }>()
  const marketplaceGroups = new Map<string, { root: string; lines: string[] }>()
  const displayCodex = formatCmd(codexBin, 'codex')

  for (const sec of sections) {
    const pluginMatch = /^plugins\.["']?([^"']+)["']?$/.exec(sec.name)
    if (pluginMatch) {
      const pluginName = pluginMatch[1]
      const matched = matchConflictName(pluginName)
      if (!matched) continue
      const at = pluginName.lastIndexOf('@')
      const marketplace = at >= 0 ? pluginName.slice(at + 1) : ''
      items.push({
        id: `codex:${matched.tool}:toml-plugin:${cfgPath}#${sec.name}`,
        platform: 'codex',
        tool: matched.tool,
        toolName: matched.toolName,
        kind: 'plugin',
        summary: `[${sec.name}]（${plain(cfgPath)}）`,
        removable: true,
        remove: async (
          { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
        ) => {
          let removedByCli = false
          if (isUserConfig && codexBin) {
            const mpTarget = marketplace && matchConflictName(marketplace) ? marketplace : null
            const cliRes = await uninstallCodexPluginCli(pluginName, env, mpTarget)
            removedByCli = cliRes.ok || Boolean(cliRes.marketplaceRemoved)
          }
          const latest = await readText(cfgPath, locale)
          if (latest === null) {
            return removedByCli
              ? {
                  changed: true,
                  message: tr('common.conflicts.codexPluginUninstalled', {
                    name: plain(pluginName),
                  }),
                }
              : {
                  changed: false,
                  message: tr('common.conflicts.targetGone', { target: plain(cfgPath) }),
                }
          }
          const next = removeTomlSections(latest, [sec.name])
          if (next === latest) {
            return removedByCli
              ? {
                  changed: true,
                  message: tr('common.conflicts.codexPluginUninstalled', {
                    name: plain(pluginName),
                  }),
                }
              : {
                  changed: false,
                  message: tr('common.conflicts.sectionGone', { section: sec.name }),
                }
          }
          await safeWrite(cfgPath, next, latest, {
            backup: backupAllowed(cfgPath, hasInlineSecret(latest), noBackupFiles),
            locale,
          })
          return {
            changed: true,
            message: tr('common.conflicts.sectionRemoved', {
              file: plain(cfgPath),
              section: sec.name,
            }),
          }
        },
      })
      continue
    }

    const marketMatch = /^marketplaces\.("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^.]+)(?:\.|$)/.exec(
      sec.name,
    )
    if (marketMatch) {
      const mpName = marketMatch[1].replace(/^["']|["']$/g, '')
      if (isKiokuSelfName(mpName)) continue
      const group = marketplaceGroups.get(mpName) ?? {
        root: `marketplaces.${marketMatch[1]}`,
        lines: [],
      }
      for (const idx of sec.indices) group.lines.push(lines[idx])
      marketplaceGroups.set(mpName, group)
      continue
    }

    const mcpMatch = /^mcp_servers\.("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^.]+)(?:\.|$)/.exec(
      sec.name,
    )
    if (mcpMatch) {
      const serverName = mcpMatch[1].replace(/^["']|["']$/g, '')
      if (isKiokuSelfName(serverName)) continue
      const group = mcpGroups.get(serverName) ?? { root: `mcp_servers.${mcpMatch[1]}`, lines: [] }
      for (const idx of sec.indices) group.lines.push(lines[idx])
      mcpGroups.set(serverName, group)
    }
  }

  for (const [mpName, group] of marketplaceGroups) {
    const body = group.lines.join('\n')
    if (isKiokuSpec(body)) continue
    const matched = matchConflictName(mpName) ?? matchConflictSpec(body)
    if (!matched) continue
    items.push({
      id: `codex:${matched.tool}:toml-marketplace:${cfgPath}#${mpName}`,
      platform: 'codex',
      tool: matched.tool,
      toolName: matched.toolName,
      kind: 'plugin',
      summary: `[${group.root}]（${plain(cfgPath)}）`,
      removable: true,
      remove: async (
        { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
      ) => {
        let removedByCli = false
        if (isUserConfig && codexBin) {
          const res = await capture(codexBin, ['plugin', 'marketplace', 'remove', mpName], env, {
            timeout: 15_000,
          })
          if (res.ok) removedByCli = true
        }
        const latest = await readText(cfgPath, locale)
        if (latest === null) {
          return removedByCli
            ? {
                changed: true,
                message: tr('common.conflicts.codexMarketplaceRemoved', { name: plain(mpName) }),
              }
            : {
                changed: false,
                message: tr('common.conflicts.targetGone', { target: plain(cfgPath) }),
              }
        }
        const next = removeTomlSections(latest, [group.root, `marketplaces.${mpName}`])
        if (next === latest) {
          return removedByCli
            ? {
                changed: true,
                message: tr('common.conflicts.codexMarketplaceRemoved', { name: plain(mpName) }),
              }
            : {
                changed: false,
                message: tr('common.conflicts.sectionGone', { section: group.root }),
              }
        }
        await safeWrite(cfgPath, next, latest, {
          backup: backupAllowed(cfgPath, hasInlineSecret(latest), noBackupFiles),
          locale,
        })
        return {
          changed: true,
          message: tr('common.conflicts.sectionRemoved', {
            file: plain(cfgPath),
            section: group.root,
          }),
        }
      },
    })
  }

  // 仅在顶层 mcp_servers.* / [mcp_servers] 段内检测行内表或带点键写法，按行删不安全仅提示
  const inlineMcpServers = findCodexInlineMcpServers(text)
  for (const inlineName of inlineMcpServers) {
    if (mcpGroups.has(inlineName)) continue
    const matched = matchMcpTool(inlineName, inlineName === 'cipher' ? 'cipher' : '', locale)
    if (!matched) continue
    items.push({
      id: `codex:${matched.tool}:inline:${cfgPath}#${inlineName}`,
      platform: 'codex',
      tool: matched.tool,
      toolName: matched.toolName,
      kind: 'warning',
      summary: tr('common.conflicts.codexInlineToml', { file: plain(cfgPath), name: inlineName }),
      removable: false,
      ...(isUserConfig && codexBin
        ? {
            hint: tr('common.conflicts.codexInlineHint', { cmd: displayCodex, name: inlineName }),
          }
        : {}),
    })
  }

  for (const [serverName, group] of mcpGroups) {
    const matched = matchMcpTool(serverName, group.lines.join('\n'), locale)
    if (!matched) continue
    items.push({
      id: `codex:${matched.tool}:mcp:${cfgPath}#${serverName}`,
      platform: 'codex',
      tool: matched.tool,
      toolName: matched.toolName,
      kind: matched.removable ? 'mcp' : 'warning',
      summary: `[${group.root}]（${plain(cfgPath)}）`,
      removable: matched.removable,
      ...(matched.hint ? { hint: matched.hint } : {}),
      ...(matched.removable
        ? {
            remove: async (
              { noBackupFiles } = {
                env: process.env,
                cwd: process.cwd(),
                noBackupFiles: new Set(),
              },
            ) => {
              let removedByCli = false
              if (isUserConfig && codexBin) {
                const res = await capture(codexBin, ['mcp', 'remove', serverName], env, {
                  timeout: 15_000,
                })
                if (res.ok) removedByCli = true
              }
              const latest = await readText(cfgPath, locale)
              if (latest === null) {
                return removedByCli
                  ? {
                      changed: true,
                      message: tr('common.conflicts.codexMcpRemoved', { name: plain(serverName) }),
                    }
                  : {
                      changed: false,
                      message: tr('common.conflicts.targetGone', { target: plain(cfgPath) }),
                    }
              }
              const next = removeTomlSections(latest, [group.root, `mcp_servers.${serverName}`])
              if (next === latest) {
                return removedByCli
                  ? {
                      changed: true,
                      message: tr('common.conflicts.codexMcpRemoved', { name: plain(serverName) }),
                    }
                  : {
                      changed: false,
                      message: tr('common.conflicts.sectionGone', { section: group.root }),
                    }
              }
              await safeWrite(cfgPath, next, latest, {
                backup: backupAllowed(cfgPath, hasInlineSecret(latest), noBackupFiles),
                locale,
              })
              return {
                changed: true,
                message: tr('common.conflicts.sectionRemoved', {
                  file: plain(cfgPath),
                  section: group.root,
                }),
              }
            },
          }
        : {}),
    })
  }
}

function matchCodexMarketplacePlugin(entry: unknown): MatchedConflictTool | null {
  if (!isPlainObject(entry)) return null
  const name = typeof entry.name === 'string' ? entry.name : ''
  if (name.toLowerCase().includes('kioku')) return null
  const byName = matchConflictName(name)
  if (byName) return byName
  const serialized = serializeSpec(entry)
  if (serialized.includes('kioku-plugins') || serialized.includes('@kioku-memory')) return null
  return matchConflictSpec(serialized)
}

async function scanCodexMarketplaceJson(
  items: ConflictItem[],
  { file, locale = getLocale() }: { file: string; locale?: Locale },
): Promise<void> {
  const tr = tFor(locale)
  const res = await readJsonSafe(file, false, locale)
  if (!res.ok || res.text === null) return
  const plugins = res.settings.plugins

  if (Array.isArray(plugins)) {
    for (const entry of plugins) {
      const matched = matchCodexMarketplacePlugin(entry)
      if (!matched) continue
      const name = isPlainObject(entry) && typeof entry.name === 'string' ? entry.name : ''
      const entryKey = name || serializeSpec(entry)
      const display = plain(name || matched.toolName)
      items.push({
        id: `codex:${matched.tool}:marketplace-json:${file}#${entryKey}`,
        platform: 'codex',
        tool: matched.tool,
        toolName: matched.toolName,
        kind: 'plugin',
        summary: tr('common.conflicts.marketEntrySummary', { name: display, file: plain(file) }),
        removable: true,
        remove: async (
          { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
        ) => {
          const latest = await readSettings(file, locale)
          if (!Array.isArray(latest.settings.plugins)) {
            return {
              changed: false,
              message: tr('common.conflicts.noPluginsInFile', { file: plain(file) }),
            }
          }
          const filtered = latest.settings.plugins.filter((item) => {
            const itemName = isPlainObject(item) && typeof item.name === 'string' ? item.name : ''
            return (itemName || serializeSpec(item)) !== entryKey
          })
          if (filtered.length === latest.settings.plugins.length) {
            return { changed: false, message: tr('common.conflicts.entryGone', { entry: display }) }
          }
          const next = { ...latest.settings, plugins: filtered }
          await safeWrite(file, serialize(next, latest.text), latest.text, {
            backup: backupAllowed(
              file,
              hasJsonSecret(latest.settings) || hasInlineSecret(latest.text),
              noBackupFiles,
            ),
            locale,
          })
          return {
            changed: true,
            message: tr('common.conflicts.marketEntryRemoved', {
              file: plain(file),
              name: display,
            }),
          }
        },
      })
    }
    return
  }

  if (isPlainObject(plugins)) {
    for (const [name, entry] of Object.entries(plugins)) {
      if (name.toLowerCase().includes('kioku')) continue
      const matched = matchConflictName(name) ?? matchConflictSpec(serializeSpec(entry))
      if (!matched) continue
      items.push({
        id: `codex:${matched.tool}:marketplace-json:${file}#${name}`,
        platform: 'codex',
        tool: matched.tool,
        toolName: matched.toolName,
        kind: 'plugin',
        summary: tr('common.conflicts.marketEntrySummary', {
          name: plain(name),
          file: plain(file),
        }),
        removable: true,
        remove: async (
          { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
        ) => {
          const latest = await readSettings(file, locale)
          const cur = latest.settings.plugins
          if (!isPlainObject(cur) || !Object.hasOwn(cur, name)) {
            return {
              changed: false,
              message: tr('common.conflicts.entryGone', { entry: plain(name) }),
            }
          }
          const nextPlugins = { ...cur }
          delete nextPlugins[name]
          const next = { ...latest.settings, plugins: nextPlugins }
          await safeWrite(file, serialize(next, latest.text), latest.text, {
            backup: backupAllowed(
              file,
              hasJsonSecret(latest.settings) || hasInlineSecret(latest.text),
              noBackupFiles,
            ),
            locale,
          })
          return {
            changed: true,
            message: tr('common.conflicts.marketEntryRemoved', {
              file: plain(file),
              name: plain(name),
            }),
          }
        },
      })
    }
  }
}

async function scanCodexConflicts(
  items: ConflictItem[],
  { env, cwd, locale }: { env: Env; cwd: string; locale: Locale },
) {
  const tr = tFor(locale)
  const home = codexHome(env)
  const userCfgPath = join(home, 'config.toml')
  const codexBin = resolvePlatformCommand('codex', env)

  for (const cfgPath of uniquePaths([userCfgPath, join(cwd, '.codex', 'config.toml')])) {
    await scanCodexTomlFile(items, {
      cfgPath,
      env,
      codexBin,
      isUserConfig: samePath(cfgPath, userCfgPath),
      locale,
    })
  }

  await scanPathRemoval(items, {
    platform: 'codex',
    tool: 'lore',
    toolName: CONFLICT_TOOLS.lore,
    kind: 'plugin',
    target: join(home, 'plugins', 'lore-local-marketplace'),
    summary: tr('common.conflicts.localMarketplace', {
      path: plain(join(home, 'plugins', 'lore-local-marketplace')),
    }),
    locale,
  })
  await scanPluginCacheDir(items, {
    platform: 'codex',
    cacheDir: join(home, 'plugins', 'cache'),
    locale,
  })

  for (const [tool, dirName] of [
    ['lore', 'lore'],
    ['mem0', 'mem0'],
    ['claude-mem', 'claude-mem'],
    ['supermemory', 'supermemory'],
  ]) {
    await scanPathRemoval(items, {
      platform: 'codex',
      tool,
      toolName: CONFLICT_TOOLS[tool],
      kind: 'plugin',
      target: join(home, 'hooks', dirName),
      summary: tr('common.conflicts.hooksDir', { path: plain(join(home, 'hooks', dirName)) }),
      locale,
    })
  }

  for (const hooksFile of uniquePaths([
    join(home, 'hooks.json'),
    join(cwd, '.codex', 'hooks.json'),
  ])) {
    await scanNestedHooksObject(items, { platform: 'codex', file: hooksFile, locale })
  }

  const marketplaceFiles = [
    ...(hasExplicitOrHostHome(env)
      ? [join(userHomeOf(env), '.agents', 'plugins', 'marketplace.json')]
      : []),
    join(cwd, '.agents', 'plugins', 'marketplace.json'),
  ]
  for (const mpFile of uniquePaths(marketplaceFiles)) {
    await scanCodexMarketplaceJson(items, { file: mpFile, locale })
  }
}

// ── OpenCode (opencode) ──────────────────────────────────────────────────────

function findPythonBin(env: Env): string | null {
  for (const bin of ['python3', 'python']) {
    if (hasCommand(bin, env)) return bin
  }
  return null
}

async function scanOpenCodePluginDir(
  items: ConflictItem[],
  { pluginsDir, locale = getLocale() }: { pluginsDir: string; locale?: Locale },
): Promise<void> {
  const tr = tFor(locale)
  const entries = await readdir(pluginsDir).catch(() => [] as string[])
  for (const name of entries.sort()) {
    if (name.toLowerCase().includes('kioku')) continue
    const target = join(pluginsDir, name)
    const st = await lstat(target).catch(() => null)
    if (!st) continue

    if (st.isSymbolicLink() || st.isDirectory()) {
      const matched = matchConflictName(name)
      if (!matched) continue
      await scanPathRemoval(items, {
        platform: 'opencode',
        tool: matched.tool,
        toolName: matched.toolName,
        kind: 'plugin',
        target,
        summary: tr('common.conflicts.pluginDir', { dir: plain(target) }),
        checkDir: (p) =>
          hasJsonName(join(p, 'package.json'), [...new Set([name.toLowerCase(), matched.tool])]),
        locale,
      })
      continue
    }

    if (!st.isFile() || !/\.(?:[cm]?js|ts)$/i.test(name)) continue
    const stem = name.replace(/\.(?:[cm]?js|ts)$/i, '')
    const matched = matchConflictName(stem) ?? matchConflictSpec(stem)
    if (!matched) continue
    const pluginText = await readText(target, locale).catch(() => null)
    if (pluginText === null) continue
    if (pluginText.includes(LORE_OPENCODE_MARKER)) {
      items.push({
        id: `opencode:${matched.tool}:plugin:${target}`,
        platform: 'opencode',
        tool: matched.tool,
        toolName: matched.toolName,
        kind: 'plugin',
        summary: tr('common.conflicts.pluginFile', { target: plain(target) }),
        removable: true,
        remove: async () => {
          if (!(await lstat(target).catch(() => null))) {
            return {
              changed: false,
              message: tr('common.conflicts.targetGone', { target: plain(target) }),
            }
          }
          await rm(target, { force: true })
          return {
            changed: true,
            message: tr('common.conflicts.deletedFile', { file: plain(target) }),
          }
        },
      })
    } else {
      const label = matched.tool === 'lore' ? 'Lore ' : ''
      items.push({
        id: `opencode:${matched.tool}:warn:${target}`,
        platform: 'opencode',
        tool: matched.tool,
        toolName: matched.toolName,
        kind: 'warning',
        summary: tr('common.conflicts.missingManagedMarker', { target: plain(target), label }),
        removable: false,
      })
    }
  }
}

async function scanOpenCodeConflicts(
  items: ConflictItem[],
  {
    env,
    cwd,
    locale,
    includeSelf,
  }: { env: Env; cwd: string; locale: Locale; includeSelf: boolean },
) {
  const tr = tFor(locale)
  const userDir = opencodeHome(env)
  for (const pluginsDir of uniquePaths([
    join(userDir, 'plugins'),
    join(cwd, '.opencode', 'plugins'),
  ])) {
    await scanOpenCodePluginDir(items, { pluginsDir, locale })
  }

  const cfgFiles = uniquePaths([
    join(userDir, 'opencode.json'),
    join(userDir, 'opencode.jsonc'),
    join(cwd, 'opencode.json'),
    join(cwd, 'opencode.jsonc'),
  ])
  for (const cfgFile of cfgFiles) {
    const isJsonc = cfgFile.toLowerCase().endsWith('.jsonc')
    await scanJsonMcp(items, {
      platform: 'opencode',
      file: cfgFile,
      containerKey: 'mcp',
      jsonc: isJsonc,
      locale,
    })
    const res = await readJsonSafe(cfgFile, isJsonc, locale)
    if (
      includeSelf &&
      res.ok &&
      res.text !== null &&
      Object.hasOwn(getNestedObject(res.settings, ['mcp']) ?? {}, 'kioku')
    ) {
      await pushSelfShadowMcpItem(items, {
        platform: 'opencode',
        file: cfgFile,
        path: ['mcp'],
        jsonc: isJsonc,
        summary: tr('commands.clean.selfShadowOpencode', {
          file: plain(cfgFile),
          label: 'mcp.kioku',
        }),
        locale,
      })
    }
    if (res.ok && res.text !== null && Array.isArray(res.settings.plugin)) {
      for (const entry of res.settings.plugin) {
        if (typeof entry !== 'string') continue
        if (entry.toLowerCase().includes('kioku')) continue
        const matched = matchConflictName(entry) ?? matchConflictSpec(entry)
        if (!matched) continue
        items.push({
          id: `opencode:${matched.tool}:plugin-entry:${cfgFile}:${entry}`,
          platform: 'opencode',
          tool: matched.tool,
          toolName: matched.toolName,
          kind: 'plugin',
          summary: tr('common.conflicts.opencodePluginEntry', {
            file: plain(cfgFile),
            entry: plain(entry),
          }),
          removable: true,
          ...(isJsonc ? { hint: tr('common.conflicts.jsoncHint') } : {}),
          remove: async (
            { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
          ) => {
            const latest = await readConfigJson(cfgFile, isJsonc, locale)
            const list = latest.settings.plugin
            if (!Array.isArray(list) || !list.includes(entry)) {
              return {
                changed: false,
                message: tr('common.conflicts.entryGone', { entry: plain(entry) }),
              }
            }
            const nextList = list.filter((x) => x !== entry)
            const next = { ...latest.settings }
            if (nextList.length) next.plugin = nextList
            else delete next.plugin
            await safeWrite(cfgFile, serialize(next, latest.text), latest.text, {
              backup: backupAllowed(
                cfgFile,
                hasJsonSecret(latest.settings) || hasInlineSecret(latest.text),
                noBackupFiles,
              ),
              locale,
            })
            const note = isJsonc ? tr('common.conflicts.jsoncDoneNote') : ''
            return {
              changed: true,
              message: tr('common.conflicts.removedFromFile', {
                file: plain(cfgFile),
                label: plain(entry),
                note,
              }),
            }
          },
        })
      }
    }
  }

  const loreHome = loreHomeOf(env)
  const compatState = loreHome ? join(loreHome, 'opencode-compat.json') : null
  if (loreHome && compatState && (await lstat(compatState).catch(() => null))?.isFile()) {
    const compatHelper = join(loreHome, 'opencode-compat.py')
    const hasHelper = (await lstat(compatHelper).catch(() => null))?.isFile()
    const pythonBin = hasHelper ? findPythonBin(env) : null
    if (hasHelper && pythonBin) {
      items.push({
        id: `opencode:lore:compat:${compatState}`,
        platform: 'opencode',
        tool: 'lore',
        toolName: 'Lore',
        kind: 'compat',
        summary: tr('common.conflicts.opencodeCompatState', { path: plain(compatState) }),
        removable: true,
        remove: async () => {
          const res = await capture(
            pythonBin,
            [compatHelper, 'uninstall', '--home', userHomeOf(env), '--lore-home', loreHome],
            env,
            { timeout: 15_000 },
          )
          if (!res.ok) {
            throw new KiokuFailure(
              tr('common.conflicts.opencodeCompatRestoreFailed', { path: plain(compatState) }),
            )
          }
          if (!(await lstat(compatState).catch(() => null))) {
            await rm(compatHelper, { force: true }).catch(() => {})
          }
          return { changed: true, message: tr('common.conflicts.opencodeCompatRestored') }
        },
      })
    } else {
      items.push({
        id: `opencode:lore:compat-warn:${compatState}`,
        platform: 'opencode',
        tool: 'lore',
        toolName: 'Lore',
        kind: 'warning',
        summary: tr('common.conflicts.opencodeCompatMissingPython', { path: plain(compatState) }),
        removable: false,
      })
    }
  }
}

// ── OpenClaw (openclaw) ──────────────────────────────────────────────────────

const OPENCLAW_MEMORY_PLUGINS = [
  { id: 'lore', tool: 'lore', toolName: 'Lore' },
  { id: 'mem0', tool: 'mem0', toolName: 'Mem0' },
  { id: 'openmemory', tool: 'mem0', toolName: 'Mem0' },
  { id: 'supermemory', tool: 'supermemory', toolName: 'Supermemory' },
  { id: 'claude-mem', tool: 'claude-mem', toolName: 'Claude-Mem' },
]

async function scanOpenclawConflicts(
  items: ConflictItem[],
  { env, locale }: { env: Env; locale: Locale },
) {
  const tr = tFor(locale)
  const home = openclawHome(env)
  const cfgPath = join(home, 'openclaw.json')
  const openclawBin = resolvePlatformCommand('openclaw', env)
  const res = await readJsonSafe(cfgPath, false, locale)

  if (res.ok && res.text !== null) {
    const plugins = res.settings?.plugins as
      | {
          entries?: Record<string, unknown>
          installs?: Record<string, unknown>
          slots?: { memory?: unknown }
        }
      | undefined
    const entries = plugins?.entries
    const installs = plugins?.installs
    const slot = plugins?.slots?.memory
    for (const plugin of OPENCLAW_MEMORY_PLUGINS) {
      const hasEntry = isPlainObject(entries) && Object.hasOwn(entries, plugin.id)
      const hasInstall = isPlainObject(installs) && Object.hasOwn(installs, plugin.id)
      const hasSlot = slot === plugin.id
      if (!hasEntry && !hasInstall && !hasSlot) continue
      items.push({
        id: `openclaw:${plugin.tool}:plugin:${plugin.id}`,
        platform: 'openclaw',
        tool: plugin.tool,
        toolName: plugin.toolName,
        kind: 'plugin',
        summary: tr('common.conflicts.openclawPlugin', { id: plugin.id, file: plain(cfgPath) }),
        removable: true,
        remove: async (
          { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
        ) => {
          const cliRes = openclawBin ? await uninstallOpenclawPluginCli(plugin.id, env) : null
          const removedByCli = Boolean(cliRes?.ok)
          const changed = await removeOpenclawPluginFromJson(cfgPath, plugin.id, {
            noBackupFiles,
            locale,
          })
          if (!changed && !removedByCli) {
            return {
              changed: false,
              message: tr('common.conflicts.openclawPluginGone', { id: plugin.id }),
            }
          }
          let note = ''
          if (openclawBin) {
            const restart = await capture(openclawBin, ['gateway', 'restart'], env, {
              timeout: 15_000,
            })
            if (!restart.ok) {
              note = tr('common.conflicts.openclawRestartGateway')
            }
          } else {
            note = tr('common.conflicts.openclawRestartDesktop')
          }
          return {
            changed: true,
            message: tr('common.conflicts.openclawCleaned', { id: plugin.id, note }),
          }
        },
      })
    }
  }

  for (const plugin of OPENCLAW_MEMORY_PLUGINS) {
    const extDir = join(home, 'extensions', plugin.id)
    await scanPathRemoval(items, {
      platform: 'openclaw',
      tool: plugin.tool,
      toolName: plugin.toolName,
      kind: 'plugin',
      target: extDir,
      summary: tr('common.conflicts.extDir', { dir: plain(extDir) }),
      locale,
    })
  }
}

// ── pi (pi) ──────────────────────────────────────────────────────────────────

const PI_CONFLICT_EXTENSIONS: Array<[string, string]> = [
  ['lore', 'lore'],
  ['mem0', 'mem0'],
  ['mem0', 'openmemory'],
  ['claude-mem', 'claude-mem'],
  ['supermemory', 'supermemory'],
]

async function scanPiConflicts(
  items: ConflictItem[],
  {
    env,
    cwd,
    locale,
    includeSelf,
  }: { env: Env; cwd: string; locale: Locale; includeSelf: boolean },
) {
  const tr = tFor(locale)
  const home = piHome(env)
  const piBin = resolvePlatformCommand('pi', env)

  for (const [tool, dirName] of PI_CONFLICT_EXTENSIONS) {
    const target = join(home, 'extensions', dirName)
    await scanPathRemoval(items, {
      platform: 'pi',
      tool,
      toolName: CONFLICT_TOOLS[tool],
      kind: 'plugin',
      target,
      summary: tr('common.conflicts.piExt', { target: plain(target) }),
      // pi 扩展可能不是软链而是用户自建目录：只删软链，普通目录保留并警告
      checkDir: async () => false,
      locale,
    })
  }

  for (const mcpFile of uniquePaths([join(home, 'mcp.json'), join(cwd, '.pi', 'mcp.json')])) {
    await scanJsonMcp(items, { platform: 'pi', file: mcpFile, containerKey: 'mcpServers', locale })
    if (includeSelf) {
      const mcpRes = await readJsonSafe(mcpFile, false, locale)
      if (
        mcpRes.ok &&
        mcpRes.text !== null &&
        Object.hasOwn(getNestedObject(mcpRes.settings, ['mcpServers']) ?? {}, 'kioku')
      ) {
        await pushSelfShadowMcpItem(items, {
          platform: 'pi',
          file: mcpFile,
          path: ['mcpServers'],
          summary: tr('commands.clean.selfShadowPi', {
            file: plain(mcpFile),
            label: 'mcpServers.kioku',
          }),
          locale,
        })
      }
    }
  }

  const userSettingsFile = join(home, 'settings.json')
  for (const settingsFile of uniquePaths([userSettingsFile, join(cwd, '.pi', 'settings.json')])) {
    const isUserSettings = samePath(settingsFile, userSettingsFile)
    const res = await readJsonSafe(settingsFile, false, locale)
    if (!res.ok || res.text === null || !Array.isArray(res.settings.packages)) continue
    for (const pkg of res.settings.packages) {
      const source =
        typeof pkg === 'string' ? pkg : String((pkg as { source?: unknown } | null)?.source ?? '')
      if (!source || source.toLowerCase().includes('kioku')) continue
      const matched = matchConflictName(source) ?? matchConflictSpec(source)
      if (!matched) continue
      items.push({
        id: `pi:${matched.tool}:package:${settingsFile}:${source}`,
        platform: 'pi',
        tool: matched.tool,
        toolName: matched.toolName,
        kind: 'plugin',
        summary: tr('common.conflicts.piPackageEntry', {
          file: plain(settingsFile),
          source: plain(source),
        }),
        removable: true,
        remove: async (
          { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
        ) => {
          const removedByCli =
            isUserSettings && piBin ? (await uninstallPiPackageCli(source, env)).ok : false
          const latest = await readSettings(settingsFile, locale)
          const packages = latest.settings.packages
          if (!Array.isArray(packages)) {
            return removedByCli
              ? {
                  changed: true,
                  message: tr('common.conflicts.piExtRemoved', { source: plain(source) }),
                }
              : { changed: false, message: tr('common.conflicts.packagesGone') }
          }
          const filtered = packages.filter((entry) => {
            const s =
              typeof entry === 'string' ? entry : (entry as { source?: unknown } | null)?.source
            return s !== source
          })
          if (filtered.length === packages.length) {
            return removedByCli
              ? {
                  changed: true,
                  message: tr('common.conflicts.piExtRemoved', { source: plain(source) }),
                }
              : { changed: false, message: tr('common.conflicts.alreadyGone') }
          }
          const next = { ...latest.settings }
          if (filtered.length) next.packages = filtered
          else delete next.packages
          await safeWrite(settingsFile, serialize(next, latest.text), latest.text, {
            backup: backupAllowed(
              settingsFile,
              hasJsonSecret(latest.settings) || hasInlineSecret(latest.text),
              noBackupFiles,
            ),
            locale,
          })
          return {
            changed: true,
            message: tr('common.conflicts.removedFromFile', {
              file: plain(settingsFile),
              label: plain(source),
              note: '',
            }),
          }
        },
      })
    }
  }
}

// ── Oh My Pi (omp) ───────────────────────────────────────────────────────────

const OMP_CONFLICT_EXTENSIONS: Array<[string, string]> = [
  ['lore', 'lore'],
  ['lore', 'lore-memory'],
  ['mem0', 'mem0'],
  ['mem0', 'openmemory'],
  ['claude-mem', 'claude-mem'],
  ['supermemory', 'supermemory'],
  ['cipher', 'cipher'],
  ['hindsight', 'hindsight'],
]

async function scanOmpConflicts(
  items: ConflictItem[],
  {
    env,
    cwd,
    locale,
    includeSelf,
  }: { env: Env; cwd: string; locale: Locale; includeSelf: boolean },
) {
  const tr = tFor(locale)
  const home = await resolveOmpHome(env, cwd)

  for (const [tool, dirName] of OMP_CONFLICT_EXTENSIONS) {
    const extDirs = uniquePaths([
      join(home, 'extensions', dirName),
      join(cwd, '.omp', 'extensions', dirName),
    ])
    for (const target of extDirs) {
      await scanPathRemoval(items, {
        platform: 'omp',
        tool,
        toolName: CONFLICT_TOOLS[tool],
        kind: 'plugin',
        target,
        summary: tr('common.conflicts.ompExt', { target: plain(target) }),
        // omp 扩展可能为用户手动维护目录：仅自动移除符号链接，普通目录保留并警告
        checkDir: async () => false,
        locale,
      })
    }
  }

  for (const mcpFile of uniquePaths([
    join(home, 'mcp.json'),
    join(home, '.mcp.json'),
    join(cwd, '.omp', 'mcp.json'),
    join(cwd, '.omp', '.mcp.json'),
  ])) {
    await scanJsonMcp(items, { platform: 'omp', file: mcpFile, containerKey: 'mcpServers', locale })
    if (includeSelf) {
      const mcpRes = await readJsonSafe(mcpFile, false, locale)
      if (
        mcpRes.ok &&
        mcpRes.text !== null &&
        Object.hasOwn(getNestedObject(mcpRes.settings, ['mcpServers']) ?? {}, 'kioku')
      ) {
        await pushSelfShadowMcpItem(items, {
          platform: 'omp',
          file: mcpFile,
          path: ['mcpServers'],
          summary: tr('commands.clean.selfShadowOmp', {
            file: plain(mcpFile),
            label: 'mcpServers.kioku',
          }),
          locale,
        })
      }
    }
  }

  // 检查通过 omp plugin 重复安装的 Kioku 包或第三方记忆插件（含 XDG_DATA_HOME 与命名 profile）
  const pluginDirs = uniquePaths(ompPluginDirs(env, home))
  const seenPluginSpecs = new Set<string>()
  for (const pluginDir of pluginDirs) {
    const pkgFile = join(pluginDir, 'package.json')
    const pkgRes = await readJsonSafe(pkgFile, false, locale)
    if (pkgRes.ok && pkgRes.text !== null) {
      for (const section of ['dependencies', 'optionalDependencies'] as const) {
        const deps = pkgRes.settings[section]
        if (!isPlainObject(deps)) continue
        for (const [depName, depSpec] of Object.entries(deps)) {
          const specText = `${depName} ${typeof depSpec === 'string' ? depSpec : ''}`
          const dedupKey = `${pkgFile}#${depName.toLowerCase()}`
          if (seenPluginSpecs.has(dedupKey)) continue
          if (
            depName.toLowerCase().includes('kioku') ||
            /kioku-plugins|@kioku-memory\//i.test(specText)
          ) {
            seenPluginSpecs.add(dedupKey)
            items.push({
              id: `omp:kioku:omp-plugin:${pkgFile}#${depName}`,
              platform: 'omp',
              tool: 'kioku',
              toolName: CONFLICT_TOOLS.kioku,
              kind: 'warning',
              summary: tr('common.conflicts.ompPluginDup', {
                pkg: plain(depName),
                file: plain(pkgFile),
              }),
              removable: false,
              hint: tr('common.conflicts.ompPluginDupHint', { pkg: plain(depName) }),
            })
            continue
          }
          const matched = matchConflictName(depName) ?? matchConflictSpec(specText)
          if (!matched) continue
          seenPluginSpecs.add(dedupKey)
          items.push({
            id: `omp:${matched.tool}:omp-plugin:${pkgFile}#${depName}`,
            platform: 'omp',
            tool: matched.tool,
            toolName: matched.toolName,
            kind: 'warning',
            summary: tr('common.conflicts.ompPluginThirdParty', {
              pkg: plain(depName),
              file: plain(pkgFile),
            }),
            removable: false,
            hint: tr('common.conflicts.ompPluginDupHint', { pkg: plain(depName) }),
          })
        }
      }
    }

    const lockFile = join(pluginDir, 'omp-plugins.lock.json')
    const lockRes = await readJsonSafe(lockFile, false, locale)
    if (lockRes.ok && lockRes.text !== null) {
      const container = isPlainObject(lockRes.settings.plugins)
        ? lockRes.settings.plugins
        : lockRes.settings
      for (const [pkgName, entry] of Object.entries(container)) {
        const entryText = `${pkgName} ${serializeSpec(entry)}`
        const pkgKey = `${pkgFile}#${pkgName.toLowerCase()}`
        const lockKey = `${lockFile}#${pkgName.toLowerCase()}`
        if (seenPluginSpecs.has(pkgKey) || seenPluginSpecs.has(lockKey)) continue
        if (
          pkgName.toLowerCase().includes('kioku') ||
          /kioku-plugins|@kioku-memory\//i.test(entryText)
        ) {
          seenPluginSpecs.add(lockKey)
          items.push({
            id: `omp:kioku:omp-lock:${lockFile}#${pkgName}`,
            platform: 'omp',
            tool: 'kioku',
            toolName: CONFLICT_TOOLS.kioku,
            kind: 'warning',
            summary: tr('common.conflicts.ompPluginDup', {
              pkg: plain(pkgName),
              file: plain(lockFile),
            }),
            removable: false,
            hint: tr('common.conflicts.ompPluginDupHint', { pkg: plain(pkgName) }),
          })
          continue
        }
        const matched = matchConflictName(pkgName) ?? matchConflictSpec(entryText)
        if (!matched) continue
        seenPluginSpecs.add(lockKey)
        items.push({
          id: `omp:${matched.tool}:omp-lock:${lockFile}#${pkgName}`,
          platform: 'omp',
          tool: matched.tool,
          toolName: matched.toolName,
          kind: 'warning',
          summary: tr('common.conflicts.ompPluginThirdParty', {
            pkg: plain(pkgName),
            file: plain(lockFile),
          }),
          removable: false,
          hint: tr('common.conflicts.ompPluginDupHint', { pkg: plain(pkgName) }),
        })
      }
    }

    const nodeModulesDir = join(pluginDir, 'node_modules')
    const topEntries = await readdir(nodeModulesDir).catch(() => [] as string[])
    const moduleNames: Array<{ name: string; fullPath: string }> = []
    for (const entry of topEntries.sort()) {
      if (entry.startsWith('.')) continue
      const full = join(nodeModulesDir, entry)
      if (entry.startsWith('@')) {
        const scoped = await readdir(full).catch(() => [] as string[])
        for (const sub of scoped.sort()) {
          if (sub.startsWith('.')) continue
          moduleNames.push({ name: `${entry}/${sub}`, fullPath: join(full, sub) })
        }
      } else {
        moduleNames.push({ name: entry, fullPath: full })
      }
    }
    for (const { name: pkgName, fullPath } of moduleNames) {
      const lower = pkgName.toLowerCase()
      if (
        seenPluginSpecs.has(`${pkgFile}#${lower}`) ||
        seenPluginSpecs.has(`${lockFile}#${lower}`) ||
        seenPluginSpecs.has(`${nodeModulesDir}#${lower}`)
      ) {
        continue
      }
      if (lower.includes('kioku') || lower.startsWith('@kioku-memory/')) {
        seenPluginSpecs.add(`${nodeModulesDir}#${lower}`)
        items.push({
          id: `omp:kioku:omp-node-modules:${fullPath}`,
          platform: 'omp',
          tool: 'kioku',
          toolName: CONFLICT_TOOLS.kioku,
          kind: 'warning',
          summary: tr('common.conflicts.ompPluginDup', {
            pkg: plain(pkgName),
            file: plain(fullPath),
          }),
          removable: false,
          hint: tr('common.conflicts.ompPluginDupHint', { pkg: plain(pkgName) }),
        })
        continue
      }
      const matched = matchConflictName(pkgName) ?? matchConflictSpec(pkgName)
      if (!matched) continue
      seenPluginSpecs.add(`${nodeModulesDir}#${lower}`)
      items.push({
        id: `omp:${matched.tool}:omp-node-modules:${fullPath}`,
        platform: 'omp',
        tool: matched.tool,
        toolName: matched.toolName,
        kind: 'warning',
        summary: tr('common.conflicts.ompPluginThirdParty', {
          pkg: plain(pkgName),
          file: plain(fullPath),
        }),
        removable: false,
        hint: tr('common.conflicts.ompPluginDupHint', { pkg: plain(pkgName) }),
      })
    }
  }

  if (includeSelf) {
    const extDir = join(home, 'extensions', 'kioku')
    const st = await lstat(extDir).catch(() => null)
    if (st && (st.isDirectory() || st.isSymbolicLink())) {
      const markerRes = await readJsonSafe(join(extDir, '.kioku-managed.json'), false, locale)
      const managed =
        markerRes.ok &&
        markerRes.text !== null &&
        markerRes.settings.managedBy === '@kioku-memory/cli'
      if (!managed) {
        items.push({
          id: `omp:kioku:manual-dir:${extDir}`,
          platform: 'omp',
          tool: 'kioku',
          toolName: CONFLICT_TOOLS.kioku,
          kind: 'warning',
          summary: tr('common.conflicts.ompManualDir', { dir: plain(extDir) }),
          removable: false,
          hint: tr('common.conflicts.ompManualDirHint'),
        })
      }
    }
  }

  if (await isPiCodingAgentDirSharedWithPi(env, home)) {
    items.push({
      id: `omp:kioku:shared-pi-dir:${home}`,
      platform: 'omp',
      tool: 'kioku',
      toolName: CONFLICT_TOOLS.kioku,
      kind: 'warning',
      summary: tr('common.conflicts.ompSharedPiDir', { dir: plain(home) }),
      removable: false,
      hint: tr('common.conflicts.ompSharedPiDirHint'),
    })
  }

  const mem = await ompBuiltInMemoryState(env, cwd, home)
  if (mem) {
    items.push({
      id: `omp:omp-memory:config:${mem.file}`,
      platform: 'omp',
      tool: 'omp-memory',
      toolName: tr('common.conflicts.ompBuiltinMemoryTool'),
      kind: 'warning',
      summary: tr('common.conflicts.ompBuiltinMemorySummary', {
        backend: plain(mem.backend),
        file: plain(mem.file),
      }),
      removable: false,
      hint: tr('common.conflicts.ompBuiltinMemoryHint'),
    })
  }
}

// ── DeepSeek Harness (dsh) ───────────────────────────────────────────────────

function hasDshManagedBlock(content: string): boolean {
  const start = content.indexOf(DSH_BEGIN_MARKER)
  if (start < 0) return false
  return content.indexOf(DSH_END_MARKER, start + DSH_BEGIN_MARKER.length) >= 0
}

function removeDshManagedBlock(content: string): string {
  if (!hasDshManagedBlock(content)) return content
  let cur = content
  while (hasDshManagedBlock(cur)) {
    const start = cur.indexOf(DSH_BEGIN_MARKER)
    const endIdx = cur.indexOf(DSH_END_MARKER, start + DSH_BEGIN_MARKER.length)
    const end = endIdx + DSH_END_MARKER.length
    cur = cur.slice(0, start) + cur.slice(end)
  }
  const remaining = cur.replace(/^\n+/, '').replace(/\n{3,}/g, '\n\n')
  const meaningful = remaining
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
  if (meaningful.length === 0) {
    const trimmedComments = remaining
      .split(/\r?\n/)
      .filter((line) => line.trim().startsWith('#') || line.trim() === '')
      .join('\n')
      .replace(/\n+$/, '')
    return trimmedComments ? `${trimmedComments}\n[]\n` : '[]\n'
  }
  return `${remaining.replace(/\s+$/, '')}\n`
}

async function scanDshPatchFile(
  items: ConflictItem[],
  { file, locale = getLocale() }: { file: string; locale?: Locale },
): Promise<void> {
  const tr = tFor(locale)
  const text = await readText(file, locale).catch(() => null)
  if (text === null) return

  if (hasDshManagedBlock(text)) {
    items.push({
      id: `dsh:lore:patch:${file}`,
      platform: 'dsh',
      tool: 'lore',
      toolName: 'Lore',
      kind: 'plugin',
      summary: tr('common.conflicts.dshManagedBlock', { file: plain(file) }),
      removable: true,
      remove: async (
        { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
      ) => {
        const latest = await readText(file, locale)
        if (latest === null) {
          return {
            changed: false,
            message: tr('common.conflicts.targetGone', { target: plain(file) }),
          }
        }
        const next = removeDshManagedBlock(latest)
        if (next === latest) {
          return { changed: false, message: tr('common.conflicts.dshManagedBlockGone') }
        }
        await safeWrite(file, next, latest, {
          backup: backupAllowed(file, hasInlineSecret(latest), noBackupFiles),
          locale,
        })
        return {
          changed: true,
          message: tr('common.conflicts.dshManagedBlockRemoved', { file: plain(file) }),
        }
      },
    })
  }

  // 非托管区块里若写了其他记忆 MCP 的 serverName，仅提示不改 YAML
  const stripped = removeDshManagedBlock(text)
  for (const match of stripped.matchAll(/^\s*serverName:\s*["']?([A-Za-z0-9_-]+)["']?/gm)) {
    const matched = matchMcpTool(match[1], '', locale)
    if (!matched) continue
    items.push({
      id: `dsh:${matched.tool}:warn:${file}:${match[1]}`,
      platform: 'dsh',
      tool: matched.tool,
      toolName: matched.toolName,
      kind: 'warning',
      summary: tr('common.conflicts.dshUnmanagedServer', { file: plain(file), name: match[1] }),
      removable: false,
    })
  }
}

async function scanDshProfilePackages(
  items: ConflictItem[],
  {
    profileName,
    pkgFile,
    env,
    dshBin,
    locale = getLocale(),
  }: { profileName: string; pkgFile: string; env: Env; dshBin: string | null; locale?: Locale },
): Promise<void> {
  const tr = tFor(locale)
  const res = await readJsonSafe(pkgFile, false, locale)
  if (!res.ok || res.text === null) return

  const pkgSpecs = new Map<string, string>()
  const bundles = (res.settings.dsh as { profile?: { bundles?: unknown } } | undefined)?.profile
    ?.bundles
  if (Array.isArray(bundles)) {
    for (const bundle of bundles) {
      if (typeof bundle === 'string' && bundle.trim()) pkgSpecs.set(bundle.trim(), '')
    }
  }
  if (isPlainObject(res.settings.dependencies)) {
    for (const [depName, depSpec] of Object.entries(res.settings.dependencies)) {
      if (!depName.trim()) continue
      pkgSpecs.set(depName.trim(), typeof depSpec === 'string' ? depSpec : '')
    }
  }

  const displayDsh = formatCmd(dshBin, 'dsh')
  for (const [pkgName, depSpec] of pkgSpecs) {
    if (
      pkgName.toLowerCase().includes('kioku') ||
      depSpec.toLowerCase().includes('kioku-plugins')
    ) {
      continue
    }
    const matched =
      matchConflictName(pkgName) ?? matchConflictSpec(pkgName) ?? matchConflictSpec(depSpec)
    if (!matched) continue
    const removeCmd = `${displayDsh} plugin --profile ${plain(profileName)} remove ${plain(pkgName)}`
    items.push({
      id: `dsh:${matched.tool}:profile-pkg:${profileName}:${pkgName}`,
      platform: 'dsh',
      tool: matched.tool,
      toolName: matched.toolName,
      kind: dshBin ? 'plugin' : 'warning',
      summary: tr('common.conflicts.dshProfilePlugin', {
        profile: plain(profileName),
        pkg: plain(pkgName),
        file: plain(pkgFile),
      }),
      removable: Boolean(dshBin),
      ...(dshBin
        ? {
            remove: async () => {
              const cliRes = await uninstallDshPluginCli(profileName, pkgName, env)
              if (!cliRes.ok) {
                const hint =
                  profileName === 'desktop'
                    ? tr('common.conflicts.dshLockDesktopHint')
                    : tr('common.conflicts.dshManualHint')
                throw new KiokuFailure(
                  tr('common.conflicts.dshUninstallFailed', {
                    pkg: plain(pkgName),
                    profile: plain(profileName),
                    hint,
                    cmd: removeCmd,
                  }),
                )
              }
              return {
                changed: true,
                message: tr('common.conflicts.dshUninstalled', {
                  profile: plain(profileName),
                  pkg: plain(pkgName),
                }),
              }
            },
          }
        : {
            hint:
              profileName === 'desktop'
                ? tr('common.conflicts.dshNoCmdDesktop', { cmd: removeCmd })
                : tr('common.conflicts.dshNoCmd', { cmd: removeCmd }),
          }),
    })
  }
}

async function scanDshConflicts(
  items: ConflictItem[],
  { env, locale }: { env: Env; locale: Locale },
) {
  const home = dshHome(env)
  const dshBin = resolvePlatformCommand('dsh', env)

  await scanDshPatchFile(items, { file: join(home, 'cordis.patch.yml'), locale })

  const profilesRoot = join(home, 'profiles')
  const profileNames = await readdir(profilesRoot).catch(() => [] as string[])
  for (const name of profileNames.sort()) {
    const profileDir = join(profilesRoot, name)
    const st = await lstat(profileDir).catch(() => null)
    if (!st?.isDirectory()) continue
    await scanDshPatchFile(items, { file: join(profileDir, 'cordis.patch.yml'), locale })
    await scanDshProfilePackages(items, {
      profileName: name,
      pkgFile: join(profileDir, 'package.json'),
      env,
      dshBin,
      locale,
    })
  }
}

// ── Hermes (hermes) ──────────────────────────────────────────────────────────

const HERMES_CONFLICT_DIRS: Array<[string, string]> = [
  ['lore', 'lore_memory'],
  ['lore', 'lore'],
  ['mem0', 'mem0'],
  ['mem0', 'mem0_memory'],
  ['mem0', 'openmemory'],
  ['supermemory', 'supermemory'],
  ['supermemory', 'supermemory_memory'],
  ['hindsight', 'hindsight'],
  ['hindsight', 'hindsight_memory'],
]

function matchHermesProvider(raw: string): MatchedConflictTool | null {
  const lower = String(raw ?? '')
    .trim()
    .toLowerCase()
  if (!lower || lower.includes('kioku')) return null
  if (/^(?:lore|lore_memory|lore-memory)$/.test(lower)) return conflictOf('lore')
  if (/^(?:mem0|mem0_memory|mem0-memory|openmemory)$/.test(lower)) return conflictOf('mem0')
  if (/^(?:supermemory|supermemory_memory|supermemory-memory)$/.test(lower)) {
    return conflictOf('supermemory')
  }
  if (/^(?:hindsight|hindsight_memory|hindsight-memory)$/.test(lower)) {
    return conflictOf('hindsight')
  }
  return null
}

async function hasHermesConflictFiles(dir: string, tool: string): Promise<boolean> {
  const yaml = await readText(join(dir, 'plugin.yaml')).catch(() => null)
  if (yaml) {
    const nameMatch = /\bname:\s*["']?([A-Za-z0-9_@/-]+)["']?/i.exec(yaml)
    if (nameMatch && matchConflictName(nameMatch[1])?.tool === tool) return true
  }
  const initPy = await readText(join(dir, '__init__.py')).catch(() => null)
  if (initPy) {
    if (tool === 'lore' && /\bLORE_(?:BASE_URL|API_TOKEN)\b/.test(initPy)) return true
    if (matchConflictSpec(initPy)?.tool === tool) return true
  }
  const skillMd = await readText(join(dir, 'SKILL.md')).catch(() => null)
  if (skillMd && matchConflictSpec(skillMd)?.tool === tool) return true
  return false
}

// 从 Hermes config.yaml 的 memory 段提取 provider 值（若无显式 memory 段，则仅匹配已知冲突记忆提供方名）
function readHermesYamlProvider(yamlText: string): string | null {
  const lines = yamlText.split(/\r?\n/)
  let inMemory = false
  let memoryIndent = 0
  for (const line of lines) {
    if (/^\s*(?:#.*)?$/.test(line)) continue
    const indent = line.length - line.trimStart().length
    if (inMemory && indent <= memoryIndent) inMemory = false
    if (!inMemory && /^\s*memory\s*:\s*(?:#.*)?$/.test(line)) {
      inMemory = true
      memoryIndent = indent
      continue
    }
    if (inMemory) {
      const m = /^\s*provider\s*:\s*["']?([A-Za-z0-9_-]+)["']?\s*(?:#.*)?$/.exec(line)
      if (m) return m[1]
    }
  }
  const fallback = /^\s*provider\s*:\s*["']?([A-Za-z0-9_-]+)["']?\s*(?:#.*)?$/m.exec(yamlText)
  if (fallback && matchHermesProvider(fallback[1])) return fallback[1]
  return null
}

// 只读解析 Hermes config.yaml 里的 mcp_servers 映射（仅用于只读告警，不修改 YAML）
function parseYamlMcpServers(yamlText: string): Array<{ name: string; block: string }> {
  const lines = yamlText.split(/\r?\n/)
  const servers: Array<{ name: string; block: string }> = []
  let inMcp = false
  let mcpIndent = 0
  let entryIndent: number | null = null
  let current: { name: string; lines: string[] } | null = null

  const flush = () => {
    if (current) {
      servers.push({ name: current.name, block: current.lines.join('\n') })
      current = null
    }
  }

  for (const line of lines) {
    if (/^\s*(?:#.*)?$/.test(line)) continue
    const indent = line.length - line.trimStart().length
    if (inMcp && indent <= mcpIndent) {
      flush()
      inMcp = false
      entryIndent = null
    }
    if (!inMcp) {
      if (/^\s*mcp_servers\s*:\s*(?:#.*)?$/.test(line)) {
        inMcp = true
        mcpIndent = indent
        entryIndent = null
      }
      continue
    }
    if (entryIndent === null || indent === entryIndent) {
      const m = /^\s*["']?([A-Za-z0-9_.-]+)["']?\s*:(.*)$/.exec(line)
      if (m) {
        flush()
        entryIndent = indent
        current = { name: m[1], lines: [line] }
        continue
      }
    }
    if (current && entryIndent !== null && indent > entryIndent) {
      current.lines.push(line)
    }
  }
  flush()
  return servers
}

async function scanHermesConflicts(
  items: ConflictItem[],
  { env, locale }: { env: Env; locale: Locale },
) {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const home = hermesHome(env)
  for (const sub of ['skills', 'plugins']) {
    for (const [tool, dirName] of HERMES_CONFLICT_DIRS) {
      const target = join(home, sub, dirName)
      await scanPathRemoval(items, {
        platform: 'hermes',
        tool,
        toolName: CONFLICT_TOOLS[tool],
        kind: 'plugin',
        target,
        summary:
          sub === 'skills'
            ? tr('common.conflicts.hermesSkill', { target: plain(target) })
            : tr('common.conflicts.hermesPlugin', { target: plain(target) }),
        checkDir: (dir) => hasHermesConflictFiles(dir, tool),
        locale,
      })
    }
  }

  const envFile = join(home, '.env')
  const envText = await readText(envFile, locale).catch(() => null)
  if (envText !== null) {
    const presentKeys = LORE_ENV_KEYS.filter((key) =>
      new RegExp(String.raw`^\s*(?:export\s+)?${key}\s*=`, 'm').test(envText),
    )
    if (presentKeys.length) {
      items.push({
        id: `hermes:lore:env:${envFile}`,
        platform: 'hermes',
        tool: 'lore',
        toolName: 'Lore',
        kind: 'env',
        summary: tr('common.conflicts.hermesEnvKeys', {
          file: plain(envFile),
          keys: presentKeys.join(sep),
        }),
        removable: true,
        remove: async () => {
          const latest = await readText(envFile, locale)
          if (latest === null) {
            return {
              changed: false,
              message: tr('common.conflicts.targetGone', { target: plain(envFile) }),
            }
          }
          const removals = Object.fromEntries(LORE_ENV_KEYS.map((k) => [k, null]))
          const next = withEnv(latest, removals)
          if (next === latest) return { changed: false, message: tr('common.conflicts.envCleaned') }
          await safeWrite(envFile, next, latest, { backup: false, locale })
          return {
            changed: true,
            message: tr('common.conflicts.envRemoved', { file: plain(envFile) }),
          }
        },
      })
    }
  }

  const hermesBin = resolvePlatformCommand('hermes', env)
  const hasHome = Boolean((await lstat(home).catch(() => null))?.isDirectory())
  const cfgYamlPath = join(home, 'config.yaml')
  const cfgYaml = hasHome ? await readText(cfgYamlPath, locale).catch(() => null) : null

  if (hasHome && hermesBin) {
    const res = await capture(hermesBin, ['config', 'get', 'memory.provider'], env, {
      timeout: 15_000,
    })
    const provider = res.ok ? (res.stdout.trim().split(/\r?\n/).at(-1)?.trim() ?? '') : ''
    const matched = matchHermesProvider(provider)
    if (matched) {
      items.push({
        id: `hermes:${matched.tool}:provider:${provider}`,
        platform: 'hermes',
        tool: matched.tool,
        toolName: matched.toolName,
        kind: 'provider',
        summary: tr('common.conflicts.hermesProvider', { provider: plain(provider) }),
        removable: true,
        remove: async () => {
          const setRes = await capture(hermesBin, ['config', 'set', 'memory.provider', ''], env, {
            timeout: 15_000,
          })
          if (!setRes.ok) throw new KiokuFailure(tr('common.conflicts.hermesClearFailed'))
          return {
            changed: true,
            message: tr('common.conflicts.hermesCleared', { provider: plain(provider) }),
          }
        },
      })
    }
  } else if (cfgYaml) {
    const provider = readHermesYamlProvider(cfgYaml)
    const matched = provider ? matchHermesProvider(provider) : null
    if (provider && matched) {
      items.push({
        id: `hermes:${matched.tool}:provider-warn:${home}:${provider}`,
        platform: 'hermes',
        tool: matched.tool,
        toolName: matched.toolName,
        kind: 'warning',
        summary: tr('common.conflicts.hermesYamlProvider', {
          file: plain(cfgYamlPath),
          provider: plain(provider),
        }),
        removable: false,
        hint: tr('common.conflicts.hermesNoCmdHint', { file: plain(cfgYamlPath) }),
      })
    }
  }

  if (cfgYaml) {
    for (const server of parseYamlMcpServers(cfgYaml)) {
      if (server.name.toLowerCase() === 'kioku') continue
      const matched = matchMcpTool(server.name, server.block, locale)
      if (!matched) continue
      items.push({
        id: `hermes:${matched.tool}:yaml-mcp:${cfgYamlPath}#${server.name}`,
        platform: 'hermes',
        tool: matched.tool,
        toolName: matched.toolName,
        kind: 'warning',
        summary: tr('common.conflicts.hermesYamlMcp', {
          file: plain(cfgYamlPath),
          name: plain(server.name),
        }),
        removable: false,
        hint: tr('common.conflicts.hermesYamlMcpHint', {
          file: plain(cfgYamlPath),
          name: plain(server.name),
        }),
      })
    }
  }
}

// ── ZCode (zcode) ────────────────────────────────────────────────────────────

const ZCODE_CONFLICT_PLUGINS = [
  { prefix: 'lore@', tool: 'lore', toolName: CONFLICT_TOOLS.lore, marketplace: 'lore' },
  { prefix: 'lore-memory@', tool: 'lore', toolName: CONFLICT_TOOLS.lore, marketplace: 'lore' },
  {
    prefix: 'claude-mem@',
    tool: 'claude-mem',
    toolName: CONFLICT_TOOLS['claude-mem'],
    marketplace: 'claude-mem',
  },
  { prefix: 'mem0@', tool: 'mem0', toolName: CONFLICT_TOOLS.mem0, marketplace: 'mem0' },
  {
    prefix: 'openmemory@',
    tool: 'mem0',
    toolName: CONFLICT_TOOLS.mem0,
    marketplace: 'openmemory',
  },
  {
    prefix: 'supermemory@',
    tool: 'supermemory',
    toolName: CONFLICT_TOOLS.supermemory,
    marketplace: 'supermemory',
  },
  { prefix: 'cipher@', tool: 'cipher', toolName: CONFLICT_TOOLS.cipher, marketplace: 'cipher' },
]

function shouldRemoveZcodeMarketplace(pluginId: string, marketplace: string | null): boolean {
  if (!marketplace) return false
  const at = pluginId.lastIndexOf('@')
  if (at < 0) return false
  return pluginId.slice(at + 1).toLowerCase() === marketplace.toLowerCase()
}

async function hasZcodeInstalledPlugin(
  installedFile: string,
  normalizedId: string,
): Promise<boolean> {
  const res = await readJsonSafe(installedFile)
  if (!res.ok || res.text === null) return false
  const rawPlugins = isPlainObject(res.settings.plugins) ? res.settings.plugins : res.settings
  return Object.keys(rawPlugins).some((id) => id.toLowerCase() === normalizedId)
}

async function scanZcodeConflicts(
  items: ConflictItem[],
  { env, cwd, locale }: { env: Env; cwd: string; locale: Locale },
) {
  const tr = tFor(locale)
  const home = zcodeHome(env)
  const cliCfgFile = zcodeConfigFile(env)
  const desktopCfgFile = join(home, 'v2', 'config.json') // lint-comments: allow
  const installedFile = join(home, 'cli', 'plugins', 'installed_plugins.json')

  // 覆盖 CLI 与桌面端（~/.zcode/v2/）及项目级配置，同时识别 mcpServers 与 mcp.servers
  const mcpConfigFiles = uniquePaths([
    cliCfgFile,
    desktopCfgFile,
    join(home, 'config.json'),
    join(cwd, '.zcode', 'config.json'),
    join(cwd, '.agents', 'mcp.json'),
  ])
  for (const file of mcpConfigFiles) {
    await scanJsonMcp(items, { platform: 'zcode', file, containerPath: ['mcpServers'], locale })
    await scanJsonMcp(items, { platform: 'zcode', file, containerPath: ['mcp', 'servers'], locale })
  }

  const seenPluginIds = new Set<string>()
  for (const cfgFile of uniquePaths([cliCfgFile, desktopCfgFile])) {
    const res = await readJsonSafe(cfgFile, false, locale)
    if (!res.ok || res.text === null) continue
    const nestedEnabled = isPlainObject(res.settings.plugins)
      ? res.settings.plugins.enabledPlugins
      : undefined
    const topEnabled = res.settings.enabledPlugins
    const enabledMaps: Record<string, unknown>[] = []
    if (isPlainObject(nestedEnabled)) enabledMaps.push(nestedEnabled)
    if (isPlainObject(topEnabled)) enabledMaps.push(topEnabled)

    const seenInFile = new Set<string>()
    for (const map of enabledMaps) {
      for (const [pluginId, on] of Object.entries(map)) {
        const normalizedId = pluginId.toLowerCase()
        if (on !== true || seenInFile.has(normalizedId)) continue
        const match = ZCODE_CONFLICT_PLUGINS.find((p) => normalizedId.startsWith(p.prefix))
        if (!match) continue
        seenInFile.add(normalizedId)
        seenPluginIds.add(normalizedId)
        items.push({
          id: `zcode:${match.tool}:plugin:${cfgFile}#${pluginId}`,
          platform: 'zcode',
          tool: match.tool,
          toolName: match.toolName,
          kind: 'plugin',
          summary: tr('common.conflicts.pluginInFile', {
            pluginId: plain(pluginId),
            file: plain(cfgFile),
          }),
          removable: true,
          remove: async (
            { noBackupFiles } = { env: process.env, cwd: process.cwd(), noBackupFiles: new Set() },
          ) => {
            const zcodeBin = resolvePlatformCommand('zcode', env)
            const mpTarget = shouldRemoveZcodeMarketplace(pluginId, match.marketplace)
              ? match.marketplace
              : null
            const cliRes = zcodeBin ? await uninstallZcodePluginCli(pluginId, env, mpTarget) : null
            const removedByCli = Boolean(cliRes?.ok || cliRes?.marketplaceRemoved)
            const latest = await readSettings(cfgFile, locale)
            const next = { ...latest.settings }
            let changed = false
            const stripMatching = (obj: Record<string, unknown>): Record<string, unknown> => {
              const copy = { ...obj }
              for (const key of Object.keys(copy)) {
                if (key.toLowerCase() === normalizedId) {
                  delete copy[key]
                  changed = true
                }
              }
              return copy
            }
            if (isPlainObject(next.plugins)) {
              const pluginsObj = { ...next.plugins }
              if (isPlainObject(pluginsObj.enabledPlugins)) {
                const nextEnabled = stripMatching(pluginsObj.enabledPlugins)
                if (Object.keys(nextEnabled).length) pluginsObj.enabledPlugins = nextEnabled
                else delete pluginsObj.enabledPlugins
                if (Object.keys(pluginsObj).length) next.plugins = pluginsObj
                else delete next.plugins
              }
            }
            if (isPlainObject(next.enabledPlugins)) {
              const nextEnabled = stripMatching(next.enabledPlugins)
              if (Object.keys(nextEnabled).length) next.enabledPlugins = nextEnabled
              else delete next.enabledPlugins
            }
            if (changed) {
              await safeWrite(cfgFile, serialize(next, latest.text), latest.text, {
                backup: backupAllowed(
                  cfgFile,
                  hasJsonSecret(latest.settings) || hasInlineSecret(latest.text),
                  noBackupFiles,
                ),
                locale,
              })
            }
            if (!changed && !removedByCli) {
              return {
                changed: false,
                message: tr('common.conflicts.missingInFile', {
                  file: plain(cfgFile),
                  name: plain(pluginId),
                }),
              }
            }
            if (!zcodeBin && (await hasZcodeInstalledPlugin(installedFile, normalizedId))) {
              return {
                changed: true,
                message: tr('common.conflicts.zcodeDisabledFallback', {
                  pluginId: plain(pluginId),
                }),
              }
            }
            return {
              changed: true,
              message: tr('common.conflicts.zcodeUninstalled', { pluginId: plain(pluginId) }),
            }
          },
        })
      }
    }
  }

  const installedRes = await readJsonSafe(installedFile, false, locale)
  if (installedRes.ok && installedRes.text !== null) {
    const rawPlugins = isPlainObject(installedRes.settings.plugins)
      ? installedRes.settings.plugins
      : installedRes.settings
    const zcodeBin = resolvePlatformCommand('zcode', env)
    const hasZcode = zcodeBin !== null
    const seenInstalledIds = new Set<string>()
    for (const pluginId of Object.keys(rawPlugins)) {
      const normalizedId = pluginId.toLowerCase()
      if (seenInstalledIds.has(normalizedId)) continue
      if (hasZcode && seenPluginIds.has(normalizedId)) continue
      const match = ZCODE_CONFLICT_PLUGINS.find((p) => normalizedId.startsWith(p.prefix))
      if (!match) continue
      seenInstalledIds.add(normalizedId)
      seenPluginIds.add(normalizedId)
      items.push({
        id: `zcode:${match.tool}:installed:${pluginId}`,
        platform: 'zcode',
        tool: match.tool,
        toolName: match.toolName,
        kind: hasZcode ? 'plugin' : 'warning',
        summary: tr('common.conflicts.installedPluginInFile', {
          pluginId: plain(pluginId),
          file: plain(installedFile),
        }),
        removable: hasZcode,
        ...(hasZcode
          ? {
              remove: async () => {
                const mpTarget = shouldRemoveZcodeMarketplace(pluginId, match.marketplace)
                  ? match.marketplace
                  : null
                const cliRes = await uninstallZcodePluginCli(pluginId, env, mpTarget)
                if (!cliRes.ok) {
                  throw new KiokuFailure(
                    tr('common.conflicts.zcodeUninstallFailed', { pluginId: plain(pluginId) }),
                  )
                }
                return {
                  changed: true,
                  message: tr('common.conflicts.zcodeUninstalled', { pluginId: plain(pluginId) }),
                }
              },
            }
          : {
              hint: tr('common.conflicts.zcodeNoCmdHint', { pluginId: plain(pluginId) }),
            }),
      })
    }
  }
}

const SCANNERS: Record<
  string,
  (
    items: ConflictItem[],
    ctx: { env: Env; cwd: string; locale: Locale; includeSelf: boolean },
  ) => Promise<void>
> = {
  agy: scanAgyConflicts,
  gemini: scanGeminiConflicts,
  'claude-code': scanClaudeConflicts,
  codex: scanCodexConflicts,
  opencode: scanOpenCodeConflicts,
  openclaw: scanOpenclawConflicts,
  pi: scanPiConflicts,
  omp: scanOmpConflicts,
  dsh: scanDshConflicts,
  hermes: scanHermesConflicts,
  zcode: scanZcodeConflicts,
}

// 只读扫描单个平台的冲突记忆工具（含可选的 Kioku 自身重复/遮蔽配置），返回冲突项数组
export async function scanConflicts(
  platformId: string,
  {
    env = process.env,
    cwd = process.cwd(),
    includeSelf = true,
  }: { env?: Env; cwd?: string; includeSelf?: boolean } = {},
): Promise<ConflictItem[]> {
  const fn = SCANNERS[platformId]
  if (!fn) return []
  const locale = resolveCliLocale(env)
  const items: ConflictItem[] = []
  await fn(items, { env, cwd, locale, includeSelf })
  return items
}

// 扫描多个平台（默认全部）
export async function scanAllConflicts(
  platformIds = Object.keys(SCANNERS),
  {
    env = process.env,
    cwd = process.cwd(),
    includeSelf = true,
  }: { env?: Env; cwd?: string; includeSelf?: boolean } = {},
): Promise<ConflictItem[]> {
  const lists = await Promise.all(
    platformIds.map((id) => scanConflicts(id, { env, cwd, includeSelf })),
  )
  return lists.flat()
}

// 逐项执行清理，返回结果数组；单条失败不中断其余项
export async function removeConflicts(
  items: ConflictItem[],
  { env = process.env, cwd = process.cwd(), out }: { env?: Env; cwd?: string; out?: Writer } = {},
): Promise<RemoveConflictResult[]> {
  const tr = tFor(resolveCliLocale(env))
  const results: RemoveConflictResult[] = []
  const noBackupFiles = new Set<string>()
  for (const item of items) {
    if (!item.removable || typeof item.remove !== 'function') {
      results.push({ item, ok: false, skipped: true, message: item.summary })
      continue
    }
    try {
      const res = await item.remove({ env, cwd, noBackupFiles })
      out?.write(`✓ ${res.message}\n`)
      results.push({ item, ok: true, changed: res.changed, message: res.message })
    } catch (err) {
      const message =
        err instanceof KiokuFailure
          ? err.message
          : tr('common.conflicts.cleanFailed', { summary: item.summary })
      out?.write(`✗ ${message}\n`)
      results.push({ item, ok: false, message })
    }
  }
  return results
}

export function conflictToolsText(items: ConflictItem[], locale: Locale = getLocale()): string {
  return [...new Set(items.map((item) => item.toolName))].join(tFor(locale)('common.listSeparator'))
}

export function formatConflicts(
  items: ConflictItem[],
  platforms?: Record<string, { name: string }>,
  locale: Locale = getLocale(),
): string[] {
  const tr = tFor(locale)
  return items.map((item) => {
    const label = platforms?.[item.platform]?.name ?? item.platform
    const prefix = item.removable
      ? tr('common.conflicts.prefixClean')
      : tr('common.conflicts.prefixNote')
    const hint = item.hint ? (locale === 'en' ? ` (${item.hint})` : `（${item.hint}）`) : ''
    return tr('common.conflicts.formatLine', {
      prefix,
      platform: label,
      tool: item.toolName,
      summary: item.summary,
      hint,
    })
  })
}

// 接入或登录前检查平台上的冲突：有可清理的冲突时，--dry-run 只预览，--remove-conflicts 或终端确认后清理，
// 非终端且未传 --remove-conflicts 时阻断
export async function ensureNoConflicts(
  platformId: string,
  platformName: string,
  {
    env = process.env,
    cwd = process.cwd(),
    out = process.stdout,
    stdin = process.stdin,
    remove = false,
    dryRun = false,
  }: {
    env?: Env
    cwd?: string
    out?: Writer
    stdin?: Reader
    remove?: boolean
    dryRun?: boolean
  } = {},
): Promise<'ok' | 'cancelled' | 'cleaned'> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const items = await scanConflicts(platformId, { env, cwd, includeSelf: false })
  const warnings = items.filter((item) => !item.removable)
  for (const w of warnings) {
    const hint = w.hint ? (locale === 'en' ? ` (${w.hint})` : `（${w.hint}）`) : ''
    const colon = locale === 'en' ? ': ' : '：'
    out.write(`! ${w.toolName}${colon}${w.summary}${hint}\n`)
  }
  const removable = items.filter((item) => item.removable)
  if (!removable.length) return 'ok'

  out.write(`${tr('common.conflicts.ensureFound', { platformName })}\n`)
  out.write(`${formatConflicts(removable, undefined, locale).join('\n')}\n`)

  if (dryRun) {
    out.write(
      remove
        ? `${tr('common.conflicts.ensureDryRunRemove', { count: removable.length })}\n`
        : `${tr('common.conflicts.ensureDryRunWarn', { platformId })}\n`,
    )
    return 'ok'
  }

  if (!remove) {
    if (!stdin?.isTTY) {
      throw new KiokuFailure(tr('common.conflicts.ensureBlocked', { platformName, platformId }))
    }
    if (!(await confirm(tr('common.conflicts.ensureConfirm'), { stdin, out }))) {
      out.write(`${tr('common.install.notWritten')}\n`)
      return 'cancelled'
    }
  }

  const results = await removeConflicts(removable, { env, cwd, out })
  if (results.some((r) => !r.ok)) {
    throw new KiokuFailure(tr('common.conflicts.ensureIncomplete', { platformName }))
  }
  return 'cleaned'
}
