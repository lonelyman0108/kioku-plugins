// 向导的面板：扫描服务器与本机各平台的现状，排成几行文字，再按缺什么列出可做的动作。
// 只读：不写文件、不签发访问密钥。无法判断的项写「无法判断」，不猜

import {
  databaseFailedText,
  generationProblem,
  KeyRejected,
  probeServer,
  SUPPORTED_API,
  whoami,
} from './api.ts'
import { conflictToolsText, scanConflicts, type ConflictItem } from './conflicts.ts'
import {
  KiokuFailure,
  failureText,
  fetchFailure,
  isRedirect,
  plain,
  serverUrlProblem,
  shownUrl,
} from './core.ts'
import {
  detectPlatformPresence,
  formatPlatformSurfaces,
  localAppDataOf,
  resolvePlatformCommand,
  resolvePlatformCommandDetailed,
  roamingAppDataOf,
  userHomeOf,
  type PlatformPresenceResult,
  type PlatformSurfaceInfo,
  type ResolvedPlatformCommand,
} from './detection.ts'
import { readCliPreferences } from './identity.ts'
import {
  acceptLanguageHeader,
  getLocale,
  resolveCliLocale,
  tFor,
  type Locale,
} from './i18n/index.ts'
import { countLocal } from './import.ts'
import { detectLegacyPlugin, type LegacyPluginFindings } from './legacy.ts'
import { PLATFORMS } from './platforms.ts'
import type {
  Env,
  PlatformCommandSource,
  PlatformInstallKind,
  PlatformPresence,
  PlatformSurface,
  TargetConfig,
  WhoamiResponse,
} from './types.ts'

export {
  detectPlatformPresence,
  formatPlatformSurfaces,
  localAppDataOf,
  resolvePlatformCommand,
  resolvePlatformCommandDetailed,
  roamingAppDataOf,
  userHomeOf,
  type PlatformPresenceResult,
  type PlatformSurfaceInfo,
  type ResolvedPlatformCommand,
}

const TIMEOUT = 5000

function localeOf(env?: Env, locale?: Locale): Locale {
  if (locale) return locale
  if (!env || env === process.env) return getLocale()
  return resolveCliLocale(env)
}

async function getJson(
  url: string,
  path: string,
  locale: Locale = getLocale(),
): Promise<{ status: number; data: Record<string, unknown> | null }> {
  let res: Response
  let data: Record<string, unknown> | null
  try {
    res = await fetch(`${url}${path}`, {
      headers: { ...acceptLanguageHeader(locale) },
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT),
    })
    data = (await res.json().catch(() => null)) as Record<string, unknown> | null
  } catch (err) {
    throw new KiokuFailure(fetchFailure(err, TIMEOUT, locale))
  }
  if (isRedirect(res.status)) {
    throw new KiokuFailure(tFor(locale)('tui.panel.redirect', { status: res.status }))
  }
  return { status: res.status, data }
}

export interface ServerHealthState {
  reachable: boolean
  version?: string | null
  problem: string | null
  needsSetup?: boolean
  checking?: boolean
  // 接口代际；连不上时没有
  generation?: number | null
  // 代际不对（older / newer）：这时 problem 写着下一步
  mismatch?: 'older' | 'newer'
}

export interface PanelServer extends ServerHealthState {
  url: string
}

export interface PlatformRow {
  id: string
  name: string
  present: boolean
  presence?: PlatformPresence
  installKind?: PlatformInstallKind
  surfaces?: PlatformSurface[]
  hasCli?: boolean
  cmdSource?: PlatformCommandSource | null
  detectedByEnv?: boolean
  connection: 'ok' | 'none' | 'invalid' | 'unknown' | 'broken' | 'manual'
  legacyPlugin?: LegacyPluginFindings
  url?: string
  otherServer?: boolean
  who?: WhoamiResponse
  reason?: string
  checking?: boolean
  plugin: boolean | null
  memory: 'on' | 'off' | 'none' | null
  reenabledIn?: string
  local?: number | null
  pending?: { pending: number | null; reason?: string }
  conflicts?: ConflictItem[]
}

export function effectivePresence(
  row: Pick<PlatformRow, 'present' | 'presence'>,
): PlatformPresence {
  return row.presence ?? (row.present ? 'installed' : 'absent')
}

export interface PanelState {
  server: PanelServer | null
  platforms: PlatformRow[]
}

// 服务器的现状：{ reachable, version, problem, needsSetup, generation, mismatch }。不要访问密钥。
// 代际不对时 problem 写着下一步，不报成「HTTP 503」
export async function serverHealth(
  url: string,
  locale: Locale = getLocale(),
): Promise<ServerHealthState> {
  const tr = tFor(locale)
  const probe = await probeServer(url, locale)
  if (probe.state === 'unreachable') {
    return { reachable: false, problem: probe.problem ?? tr('tui.panel.unreachable') }
  }
  const { version, generation } = probe
  const problem = generationProblem(probe, locale)
  if (problem) {
    const mismatch = generation !== null && generation < SUPPORTED_API ? 'older' : 'newer'
    return { reachable: true, version, generation, problem, mismatch }
  }
  if (probe.state === 'unavailable') {
    return {
      reachable: true,
      version,
      generation,
      problem:
        probe.database === 'failed' ? databaseFailedText(locale) : tr('tui.panel.dbUnavailable'),
    }
  }
  let needsSetup = false
  try {
    const setup = await getJson(url, '/v1/setup/status', locale)
    needsSetup = setup.status === 200 && setup.data?.needsSetup === true
  } catch {
    // 无法获取初始化状态时按已初始化处理
  }
  return { reachable: true, version, generation, problem: null, needsSetup }
}

// 各平台写下的服务地址（按平台的顺序，同一个只留一次）
export async function knownServers(env: Env): Promise<string[]> {
  const urls: string[] = []
  for (const platform of Object.values(PLATFORMS)) {
    const config = await Promise.resolve(platform.readConfig?.(env)).catch(() => null)
    if (config?.url && !urls.includes(config.url)) urls.push(config.url)
  }
  return urls
}

// 没有指明时用哪个服务地址：KIOKU_SERVER_URL → cli.json 记住的地址 → 各平台写下的里面最先找到的
export async function defaultServerUrl(env: Env): Promise<string | null> {
  const fromEnv = (env.KIOKU_SERVER_URL ?? '').trim().replace(/\/+$/, '')
  if (fromEnv && !serverUrlProblem(fromEnv)) return fromEnv
  const prefs = await readCliPreferences(env).catch(() => ({}) as { serverUrl?: string })
  if (prefs.serverUrl) return prefs.serverUrl
  return (await knownServers(env))[0] ?? null
}

// 未解析出有效服务地址时，检查环境变量是否格式有误或误用了 KIOKU_URL
export function serverEnvHint(env: Env, locale?: Locale): string | null {
  const loc = localeOf(env, locale)
  const tr = tFor(loc)
  const rawServerUrl = (env.KIOKU_SERVER_URL ?? '').trim()
  if (rawServerUrl) {
    const clean = rawServerUrl.replace(/\/+$/, '')
    const problem = serverUrlProblem(clean, loc)
    if (problem) return tr('tui.panel.invalidServerUrlEnv', { problem })
    return null
  }
  if ((env.KIOKU_URL ?? '').trim()) {
    return tr('tui.panel.wrongUrlEnv')
  }
  return null
}

// 只扫描本机现状，不发 whoami 网络请求；配好访问密钥时标记 checking: true
export async function scanLocalPlatform(
  id: string,
  { env, cwd, url }: { env: Env; cwd: string; url: string | null },
): Promise<{ row: PlatformRow; config: TargetConfig | null }> {
  const locale = localeOf(env)
  const platform = PLATFORMS[id]
  const detected = await detectPlatformPresence(id, env)
  const present = detected.presence !== 'absent'
  const row: PlatformRow = {
    id,
    name: platform.name,
    present,
    presence: detected.presence,
    ...(detected.installKind ? { installKind: detected.installKind } : {}),
    surfaces: detected.surfaces,
    hasCli: detected.hasCli,
    cmdSource: detected.cmdSource,
    detectedByEnv: detected.detectedByEnv,
    connection: 'none',
    plugin: null,
    memory: null,
  }

  let config: TargetConfig | null = null
  if (!platform.readConfig) row.connection = 'manual'
  else {
    try {
      config = await platform.readConfig(env)
    } catch (err) {
      row.connection = 'broken'
      row.reason = failureText(err, locale)
    }
  }
  if (config) {
    row.url = config.url
    row.otherServer = Boolean(url && config.url !== url)
    row.connection = 'unknown'
    row.checking = true
  }

  const status = await platform.status({ env, cwd }).catch(() => ({
    plugin: null,
    memory: null,
    reenabledIn: undefined,
  }))
  row.plugin = status.plugin
  row.memory = status.memory
  if (status.reenabledIn) row.reenabledIn = status.reenabledIn

  if (!config && row.connection === 'none' && id === 'claude-code' && status.plugin === true) {
    row.connection = 'manual'
  }

  // 只数本地有几条；和 Kioku 比（没迁的有几条）要一条一条地问，选了迁移再比
  if (platform.source) row.local = await countLocal(platform.source, { env }).catch(() => null)
  const legacyPlugin = await detectLegacyPlugin(id, { env, cwd }).catch(() => null)
  if (
    legacyPlugin &&
    (legacyPlugin.legacySource ||
      legacyPlugin.outdatedPlugin ||
      legacyPlugin.staleToolCache ||
      legacyPlugin.manualInstallDir)
  ) {
    row.legacyPlugin = legacyPlugin
  }
  const conflicts = await scanConflicts(id, { env, cwd }).catch(() => [])
  if (conflicts.length) row.conflicts = conflicts
  return { row, config }
}

// 远端校验单个已配置的平台，填好 who / connection / reason
export async function verifyPlatformRemote(
  row: PlatformRow,
  config: TargetConfig,
  localeOrOpts?: Locale | { env?: Env; locale?: Locale },
): Promise<PlatformRow> {
  const locale =
    typeof localeOrOpts === 'string'
      ? localeOrOpts
      : localeOf(localeOrOpts?.env, localeOrOpts?.locale)
  const next: PlatformRow = { ...row }
  delete next.checking
  try {
    next.who = await whoami(config, locale)
    next.connection = 'ok'
  } catch (err) {
    next.connection = err instanceof KeyRejected ? 'invalid' : 'unknown'
    next.reason = failureText(err, locale)
  }
  return next
}

// 一个平台的现状。connection：
// - ok：访问密钥可用；none：没配过；invalid：服务端说访问密钥无效或已吊销
// - unknown：连不上、响应不对，无法判断；broken：配置文件读不懂
// - manual：未写入 profile，但 Claude Code 在 /plugin 里已启用插件
export async function scanPlatform(
  id: string,
  { env, cwd, url }: { env: Env; cwd: string; url: string | null },
): Promise<PlatformRow> {
  const locale = localeOf(env)
  const { row, config } = await scanLocalPlatform(id, { env, cwd, url })
  return config ? verifyPlatformRemote(row, config, locale) : row
}

// 面板的全部现状。url 为空时只扫本机
export async function scan({
  env,
  cwd,
  url,
}: {
  env: Env
  cwd: string
  url: string | null
}): Promise<PanelState> {
  const locale = localeOf(env)
  const server = url ? { url, ...(await serverHealth(url, locale)) } : null
  const platforms = await Promise.all(
    Object.keys(PLATFORMS).map((id) => scanPlatform(id, { env, cwd, url })),
  )
  return { server, platforms }
}

function pluginName(plugin: boolean | null, locale: Locale): string {
  const tr = tFor(locale)
  if (plugin === true) return tr('tui.panel.plugin.installed')
  if (plugin === false) return tr('tui.panel.plugin.notInstalled')
  return tr('tui.panel.plugin.unknown')
}

function memoryName(memory: PlatformRow['memory'], locale: Locale): string {
  const tr = tFor(locale)
  if (memory === 'off') return tr('tui.panel.memory.off')
  if (memory === 'on') return tr('tui.panel.memory.on')
  if (memory === 'none') return tr('tui.panel.memory.none')
  return tr('tui.panel.memory.unknown')
}

// 能不能停用：配过（不管现在能不能用），或者 Claude Code 的自动记忆停着
export function canDisable(row: Pick<PlatformRow, 'connection' | 'memory'>): boolean {
  return (
    ['ok', 'invalid', 'unknown', 'broken'].includes(row.connection) ||
    (row.connection === 'manual' && row.memory === 'off')
  )
}

// 平台接到哪一步，一个短词
export function connectionText(
  row: Pick<PlatformRow, 'connection' | 'plugin' | 'otherServer' | 'present' | 'presence'>,
  locale: Locale = getLocale(),
): string {
  const tr = tFor(locale)
  if (row.connection === 'manual') {
    return row.plugin ? tr('tui.panel.conn.pluginEnabled') : tr('tui.panel.conn.notConnected')
  }
  if (row.connection === 'ok' && row.otherServer) return tr('tui.panel.conn.otherServer')
  const presence = effectivePresence(row)
  switch (row.connection) {
    case 'ok':
      return tr('tui.panel.conn.connected')
    case 'none':
      return presence === 'installed'
        ? tr('tui.panel.conn.notConnected')
        : presence === 'config-only'
          ? tr('tui.panel.conn.configOnly')
          : tr('tui.panel.conn.notInstalled')
    case 'invalid':
      return tr('tui.panel.conn.invalid')
    case 'unknown':
      return tr('tui.panel.conn.unknown')
    case 'broken':
      return tr('tui.panel.conn.broken')
    default:
      return tr('tui.panel.conn.unknown')
  }
}

export function platformDetails(
  row: PlatformRow,
  locale: Locale = getLocale(),
): {
  head: string
  facts: string[]
  details: string[]
} {
  const tr = tFor(locale)
  const head = connectionText(row, locale)
  const facts: string[] = []
  if (row.connection === 'ok' && row.who) {
    const { accountName, key } = row.who
    facts.push(tr('tui.panel.fact.key', { name: plain(key.name), prefix: plain(key.prefix) }))
    if (accountName) {
      facts.push(tr('tui.panel.fact.account', { name: plain(accountName) }))
    }
    if (key.runtimeFamily !== PLATFORMS[row.id].runtimeFamily) {
      facts.push(tr('tui.panel.fact.runtimeMismatch'))
    }
  }
  if (row.otherServer && row.url) facts.push(shownUrl(row.url))
  if (row.reason) facts.push(row.reason)

  const details: string[] = []
  if (row.connection === 'manual') details.push(tr('tui.panel.detail.manualKey'))
  details.push(tr('tui.panel.detail.plugin', { status: pluginName(row.plugin, locale) }))
  const reenabled = row.reenabledIn
    ? tr('tui.panel.detail.reenabledIn', { path: row.reenabledIn })
    : ''
  details.push(tr('tui.panel.detail.memory', { status: memoryName(row.memory, locale), reenabled }))
  if (row.local) {
    const pending = !row.pending
      ? ''
      : row.pending.pending === null
        ? tr('tui.panel.detail.pendingUnknown')
        : tr('tui.panel.detail.pendingCount', { count: row.pending.pending })
    details.push(tr('tui.panel.detail.localMemory', { count: row.local, pending }))
  }
  if (row.legacyPlugin?.legacySource) {
    details.push(tr('tui.panel.detail.legacySource', { source: row.legacyPlugin.legacySource }))
  }
  if (row.legacyPlugin?.outdatedPlugin) {
    details.push(tr('tui.panel.detail.outdatedPlugin', { info: row.legacyPlugin.outdatedPlugin }))
  }
  if (row.conflicts?.length) {
    details.push(
      tr('tui.panel.detail.conflicts', { tools: conflictToolsText(row.conflicts, locale) }),
    )
  }
  return { head, facts, details }
}

function platformLines(row: PlatformRow, locale: Locale): string[] {
  const tr = tFor(locale)
  const { head, facts, details } = platformDetails(row, locale)
  const first = [tr('tui.panel.platformHead', { name: row.name, head }), ...facts].join(' · ')
  // 未安装、未配过且没有冲突的客户端只写一行
  if (
    effectivePresence(row) !== 'installed' &&
    row.connection === 'none' &&
    !row.conflicts?.length
  ) {
    return [first]
  }
  return [first, `  ${details.join(' · ')}`]
}

// 面板的文字
export function renderPanel(
  state: PanelState,
  { collapseUninstalled = false }: { collapseUninstalled?: boolean } = {},
  locale: Locale = getLocale(),
): string {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const lines: string[] = []
  const { server } = state
  if (!server) lines.push(tr('tui.panel.serverUnset'))
  else {
    const facts: string[] = []
    if (!server.reachable) {
      facts.push(
        tr('tui.panel.serverUnreachable', { problem: server.problem ?? tr('common.unknown') }),
      )
    } else {
      facts.push(server.problem ?? tr('tui.panel.serverReachable'))
      if (server.version) facts.push(tr('tui.panel.serverVersion', { version: server.version }))
      if (server.needsSetup) facts.push(tr('tui.panel.serverNeedsSetup'))
    }
    lines.push(tr('tui.panel.serverLine', { url: shownUrl(server.url), facts: facts.join(' · ') }))
  }
  lines.push('')
  const uninstalled: PlatformRow[] = []
  for (const row of state.platforms) {
    if (
      collapseUninstalled &&
      effectivePresence(row) !== 'installed' &&
      row.connection === 'none' &&
      !row.conflicts?.length
    ) {
      uninstalled.push(row)
      continue
    }
    lines.push(...platformLines(row, locale))
  }
  if (uninstalled.length) {
    lines.push(
      tr('tui.panel.uninstalledSummary', {
        count: uninstalled.length,
        names: uninstalled.map((r) => r.name).join(sep),
      }),
    )
  }
  return lines.join('\n')
}

// 需要从旧版迁移的客户端：带旧插件市场来源、过旧插件或旧工具清单缓存
export function migrationCandidates(state: PanelState): PlatformRow[] {
  return state.platforms.filter(
    (row) =>
      !row.otherServer &&
      Boolean(
        row.legacyPlugin?.legacySource ||
        row.legacyPlugin?.outdatedPlugin ||
        row.legacyPlugin?.staleToolCache,
      ),
  )
}

// 要接入的候选：有自己的配置、尚未接到这台服务器的（含仅 /plugin 手动配置的 Claude Code；失效的另算）
export function connectCandidates(state: PanelState): PlatformRow[] {
  return state.platforms.filter(
    (row) =>
      PLATFORMS[row.id].setup &&
      row.connection !== 'invalid' &&
      !(row.connection === 'ok' && !row.otherServer),
  )
}

export interface PanelAction {
  value: string
  label: string
  hint?: string
}

// 面板下面列出的动作：{ value, label, hint? }，按缺什么排在前面
export function actionsFor(state: PanelState, locale: Locale = getLocale()): PanelAction[] {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const names = (rows: Array<{ name: string }>) => rows.map((row) => row.name).join(sep)
  const actions: PanelAction[] = []
  const { server } = state
  const ready = Boolean(server?.reachable && !server.problem && !server.needsSetup)
  if (!server || !server.reachable) {
    actions.push({
      value: 'local',
      label: tr('tui.panel.action.local'),
      hint: tr('tui.panel.action.localHint'),
    })
  }
  if (!server) {
    actions.push({
      value: 'server',
      label: tr('tui.panel.action.server'),
      hint: tr('tui.panel.action.serverHint'),
    })
  }
  if (server?.needsSetup) {
    actions.push({
      value: 'open',
      label: tr('tui.panel.action.open'),
      hint: tr('tui.panel.action.openHint'),
    })
  }
  if (ready) {
    const migrateList = migrationCandidates(state)
    if (migrateList.length) {
      actions.push({
        value: 'migrate',
        label: tr('tui.panel.action.migrate', {
          names: names(migrateList),
          count: migrateList.length,
        }),
        hint: tr('tui.panel.action.migrateHint'),
      })
    }
    const candidates = connectCandidates(state)
    const present = candidates.filter((row) => effectivePresence(row) === 'installed')
    if (present.length) {
      actions.push({
        value: 'connect',
        label: tr('tui.panel.action.connectPresent', {
          names: names(present),
          count: present.length,
        }),
      })
    } else if (candidates.length) {
      actions.push({
        value: 'connect',
        label: tr('tui.panel.action.connectOther'),
        hint: tr('tui.panel.action.connectOtherHint'),
      })
    }
    const invalid = state.platforms.filter((row) => row.connection === 'invalid')
    if (invalid.length) {
      actions.push({
        value: 'reauth',
        label: tr('tui.panel.action.reauth', { names: names(invalid) }),
      })
    }
  }
  const claude = state.platforms.find((row) => row.id === 'claude-code')
  if (
    claude?.present &&
    (claude.connection === 'manual' || claude.connection === 'ok') &&
    claude.memory === 'on' &&
    !claude.reenabledIn
  ) {
    actions.push({ value: 'claude-memory', label: tr('tui.panel.action.claudeMemory') })
  }
  if (ready) {
    for (const row of state.platforms) {
      if (!row.local) continue
      // 迁移要这个平台的访问密钥
      if (row.connection !== 'manual' && !(row.connection === 'ok' && !row.otherServer)) continue
      // 比过、确实都迁了的不再提供
      if (row.pending?.pending === 0) continue
      const count =
        typeof row.pending?.pending === 'number'
          ? tr('tui.panel.action.importPending', { count: row.pending.pending })
          : tr('tui.panel.action.importTotal', { count: row.local })
      actions.push({
        value: `import:${row.id}`,
        label: tr('tui.panel.action.import', { name: row.name, count }),
      })
    }
  }
  const conflicted = state.platforms.filter((row) => row.conflicts?.some((c) => c.removable))
  if (conflicted.length) {
    actions.push({
      value: 'clean',
      label: tr('tui.panel.action.clean'),
      hint: conflictToolsText(
        conflicted.flatMap((row) => row.conflicts!.filter((c) => c.removable)),
        locale,
      ),
    })
  }
  if (state.platforms.some(canDisable)) {
    actions.push({
      value: 'disable',
      label: tr('tui.panel.action.disable'),
      hint: tr('tui.panel.action.disableHint'),
    })
  }
  actions.push({ value: 'doctor', label: tr('tui.panel.action.doctor') })
  if (server) actions.push({ value: 'server', label: tr('tui.panel.action.changeServer') })
  actions.push({ value: 'refresh', label: tr('tui.panel.action.refresh') })
  actions.push({ value: 'exit', label: tr('tui.panel.action.exit') })
  return actions
}
