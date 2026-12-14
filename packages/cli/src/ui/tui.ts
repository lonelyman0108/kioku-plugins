// @kioku-memory/cli 全屏交互式客户端控制台：左客户端列表 + 右详情与指引 + 弹出层交互，
// 专注于本机各 AI 客户端插件接入、授权、诊断、冲突清理与本地记忆迁移；记忆编排与系统设置引导至网页端。

import { emitKeypressEvents } from 'node:readline'

import { fetchMcpTools, type ServerProbe } from '../api.ts'
import { scanCleanItems } from '../clean.ts'
import {
  cliUpgradeHintCommand,
  formatCheckedAtText,
  formatUpdateCheckError,
} from '../commands/manage.ts'
import { migrateCommand, planMigration, type MigrationPlan } from '../commands/migrate.ts'
import { conflictToolsText, formatConflicts, removeConflicts } from '../conflicts.ts'
import { connectPlatforms, pluginSteps, resultsText } from '../connect.ts'
import {
  KiokuFailure,
  keyFormatError,
  loadConfig,
  plain,
  serverUrlProblem,
  shownUrl,
  writeToolCache,
} from '../core.ts'
import { doctor } from '../doctor.ts'
import { rememberServerUrl } from '../identity.ts'
import {
  LOCALE_NATIVE_NAMES,
  detectLocale,
  formatLocaleTag,
  getLocale,
  readLocalePreferenceSync,
  resolveCliLocale,
  setLocale,
  tFor,
  writeLocalePreference,
  type Locale,
  type LocalePreference,
} from '../i18n/index.ts'
import { pendingOf, planImport, writeImport } from '../import.ts'
import {
  formatHandshakeLines,
  installPlugin,
  uninstallPlugin,
  verifyConnectionHandshake,
} from '../installer.ts'
import { removeLegacySource } from '../legacy.ts'
import {
  LOCAL_PORT,
  LOCAL_URL,
  composeState,
  composeUp,
  defaultLocalDir,
  expandDir,
  hasCompose,
  healthy,
  latestRelease,
  manualDownload,
  portBusy,
  prepareDir,
  setupCodeIn,
  setupDone,
  waitUntil,
} from '../local.ts'
import { openBrowser, type DeviceAuthPrompt } from '../login.ts'
import {
  applyUpdateCacheToRow,
  buildRedactedConfigSnippet,
  connectCandidates,
  connectionText,
  defaultServerUrl,
  detectBackupFiles,
  effectivePresence,
  formatBuiltDate,
  formatPlatformSurfaces,
  hasKiokuFootprint,
  isNonLegacyConflict,
  migrationCandidates,
  scanLocalPlatform,
  serverEnvHint,
  serverHealth,
  verifyPlatformRemote,
  type PanelServer,
  type PlatformRow,
} from '../panel.ts'
import { getPlatformInstallGuide, PLATFORMS } from '../platforms.ts'
import { setup } from '../setup.ts'
import type { Env, Reader, TargetConfig } from '../types.ts'
import {
  checkUpdates,
  readUpdateCache,
  shouldAutoCheckUpdates,
  type UpdateCheckError,
} from '../updateCheck.ts'
import {
  CLI_VERSION,
  compareCliUpdate,
  formatServerBuild,
  isDevCliRuntime,
  type CliUpdateComparison,
} from '../version.ts'
import { bufferOut } from '../wizard.ts'
import { copyToClipboard } from './clipboard.ts'
import {
  createLineInput,
  lineInputValue,
  renderLineWindow,
  stepLineInput,
  type LineInputKey,
  type LineInputState,
} from './lineInput.ts'
import { formatCountdown, spacedCode, type DeviceWaitHandle } from './prompts.ts'
import type { ScreenStream } from './screen.ts'
import { createTheme, renderBox, type CliTheme } from './theme.ts'
import { createViewport, type ViewportScreen } from './viewport.ts'
import {
  displayWidth,
  fitWidth,
  slicePlainColumns,
  stripAnsi,
  truncateWidth,
  wrapWidth,
} from './width.ts'

const SPINNER_FRAMES = ['·', '•', '●', '•']

export interface TuiToast {
  kind: 'info' | 'ok' | 'warn' | 'error'
  text: string
}

export interface ClientLogRecord {
  title: string
  lines: string[]
  isMasterKeyNotice?: boolean
}

export type TuiMenuEntry =
  | {
      kind: 'section'
      label: string
      danger?: boolean
    }
  | {
      kind: 'item'
      value: string
      label: string
      hint?: string
      shortcut?: string
      danger?: boolean
    }

export interface TuiUpdateState {
  checkedAt: string | null
  latest: string | null
  edge: string | null
  error?: UpdateCheckError
  checking?: boolean
}

export type TuiModal =
  | {
      kind: 'text'
      title: string
      prompt: string
      placeholder?: string
      secret?: boolean
      input: LineInputState
      error?: string
    }
  | {
      kind: 'confirm'
      title: string
      lines: string[]
      question: string
      yesLabel: string
      noLabel: string
      value: boolean
      danger?: boolean
      scroll?: number
    }
  | {
      kind: 'menu'
      title: string
      prompt?: string
      entries: TuiMenuEntry[]
      cursor: number
      scroll: number
    }
  | {
      kind: 'multiselect'
      title: string
      prompt: string
      options: Array<{ value: string; label: string; hint?: string }>
      selected: string[]
      cursor: number
      scroll: number
      error?: string
    }
  | {
      kind: 'language'
      title: string
      prompt: string
      options: Array<{ value: LocalePreference; label: string; hint?: string }>
      current: LocalePreference
      cursor: number
    }
  | {
      kind: 'device-auth'
      title: string
      userCode: string
      verificationUrl: string
      remainingSec: number
      codeCopied: boolean
      linkCopied: boolean
    }
  | {
      kind: 'progress'
      title: string
      message: string
      lines: string[]
      code?: string | null
      openUrl?: string
      cancellable: boolean
    }
  | {
      kind: 'help'
      title: string
      lines: string[]
      scroll?: number
    }
  | {
      kind: 'onboarding'
      title: string
      prompt: string
      hint?: string | null
      options: Array<{
        value: 'server' | 'local' | 'language' | 'skip'
        label: string
        hint?: string
      }>
      cursor: number
    }
  | {
      kind: 'report'
      title: string
      lines: string[]
      scroll: number
    }

export interface TuiState {
  version: string
  locale?: Locale
  url: string | null
  server: PanelServer | null
  serverEnvHint?: string | null
  platforms: PlatformRow[]
  selectedId: string
  showUninstalled: boolean
  multiSelect?: boolean
  checkedIds?: string[]
  updateCheck?: TuiUpdateState | null
  listScroll: number
  detailScroll: number
  spinnerFrame: number
  busyLabel: string | null
  toast: TuiToast | null
  resultsById: Record<string, ClientLogRecord>
  globalLog?: ClientLogRecord | null
  pendingById: Record<string, { pending: number | null; reason?: string }>
  modal: TuiModal | null
}

const DEFAULT_DEPS = {
  scanLocalPlatform,
  verifyPlatformRemote,
  serverHealth,
  defaultServerUrl,
  rememberServerUrl,
  connectPlatforms,
  pluginSteps,
  installPlugin,
  uninstallPlugin,
  removeLegacySource,
  verifyConnectionHandshake,
  fetchMcpTools,
  setup,
  doctor,
  planMigration,
  migrateCommand,
  planImport,
  writeImport,
  scanCleanItems,
  removeConflicts,
  readUpdateCache,
  checkUpdates,
  shouldAutoCheckUpdates: (env: Env = process.env): boolean =>
    shouldAutoCheckUpdates(env) && !process.env.VITEST,
  loadConfig,
  open: openBrowser,
  copy: copyToClipboard,
  readLocalePreferenceSync,
  writeLocalePreference,
  local: {
    composeState,
    composeUp,
    hasCompose,
    healthy,
    latestRelease,
    portBusy,
    prepareDir,
    setupCodeIn,
    setupDone,
    waitUntil,
  },
}

export type TuiDeps = typeof DEFAULT_DEPS

export interface TuiLayout {
  cols: number
  rows: number
  wide: boolean
  compact: boolean
  bodyRows: number
  leftWidth: number
  rightWidth: number
  listHeight: number
  detailHeight: number
  itemSlots: number
  splitCol?: number
}

// 仅保留 2 档离散断点：cols >= 84（双栏 vs 上下堆叠）与 cols < 68（紧凑 chrome）
export function computeLayout(
  cols: number,
  rows: number,
  displayRowCount: number,
  hasToggle: boolean,
  multiSelect = false,
): TuiLayout {
  const safeCols = Math.max(48, cols)
  const safeRows = Math.max(12, rows)
  const wide = safeCols >= 84
  const compact = safeCols < 68
  const bodyRows = Math.max(4, safeRows - 4)
  if (wide) {
    const leftWidth = Math.min(38, Math.max(28, Math.floor(safeCols * 0.34)))
    const rightWidth = safeCols - leftWidth - 3
    const itemSlots = Math.max(1, bodyRows - 2 - (hasToggle ? 1 : 0))
    return {
      cols: safeCols,
      rows: safeRows,
      wide,
      compact,
      bodyRows,
      leftWidth,
      rightWidth,
      listHeight: bodyRows,
      detailHeight: bodyRows,
      itemSlots,
      splitCol: leftWidth + 1,
    }
  }
  const ratio = multiSelect ? 0.55 : 0.45
  const listHeight = Math.min(
    Math.max(4, Math.floor(bodyRows * ratio)),
    Math.max(4, displayRowCount + 2 + (hasToggle ? 1 : 0)),
  )
  const detailHeight = Math.max(2, bodyRows - listHeight - 1)
  const itemSlots = Math.max(1, listHeight - 2 - (hasToggle ? 1 : 0))
  return {
    cols: safeCols,
    rows: safeRows,
    wide,
    compact,
    bodyRows,
    leftWidth: safeCols,
    rightWidth: safeCols,
    listHeight,
    detailHeight,
    itemSlots,
  }
}

type ListDisplayEntry = { kind: 'row'; row: PlatformRow } | { kind: 'divider'; count: number }

function isPrimaryRow(row: PlatformRow): boolean {
  return (
    effectivePresence(row) === 'installed' ||
    row.connection !== 'none' ||
    Boolean(row.conflicts?.length)
  )
}

function hasLegacyFindings(row: PlatformRow): boolean {
  return Boolean(
    !row.otherServer &&
    (row.legacyPlugin?.legacySource ||
      row.legacyPlugin?.outdatedPlugin ||
      row.legacyPlugin?.staleToolCache),
  )
}

function hasRemovableRealConflict(row: PlatformRow): boolean {
  return Boolean(row.conflicts?.some((c) => c.removable && isNonLegacyConflict(c)))
}

function hasWarningRealConflict(row: PlatformRow): boolean {
  return Boolean(row.conflicts?.some((c) => !c.removable && isNonLegacyConflict(c)))
}

function isRowUpdatable(row: PlatformRow): boolean {
  return hasLegacyFindings(row) || row.pluginUpdate?.status === 'outdated'
}

function isRowBatchUpgradable(row: PlatformRow): boolean {
  return Boolean(
    row.pluginUpdate?.status === 'outdated' ||
    row.plugin === true ||
    (row.connection === 'ok' &&
      (row.plugin === false || row.hasConfigDrift || Boolean(row.t3PluginUnsynced))),
  )
}

export function visiblePlatformRows(state: TuiState): {
  visible: PlatformRow[]
  primaryCount: number
  uninstalledCount: number
} {
  const primary = state.platforms.filter(isPrimaryRow)
  const uninstalled = state.platforms.filter((row) => !isPrimaryRow(row))
  return {
    visible: state.showUninstalled ? [...primary, ...uninstalled] : primary,
    primaryCount: primary.length,
    uninstalledCount: uninstalled.length,
  }
}

function buildListDisplayEntries(state: TuiState): {
  entries: ListDisplayEntry[]
  visible: PlatformRow[]
  primaryCount: number
  uninstalledCount: number
} {
  const primary = state.platforms.filter(isPrimaryRow)
  const uninstalled = state.platforms.filter((row) => !isPrimaryRow(row))
  const entries: ListDisplayEntry[] = primary.map((row) => ({ kind: 'row', row }))
  if (state.showUninstalled && uninstalled.length > 0) {
    if (primary.length > 0) entries.push({ kind: 'divider', count: uninstalled.length })
    for (const row of uninstalled) entries.push({ kind: 'row', row })
  }
  return {
    entries,
    visible: state.showUninstalled ? [...primary, ...uninstalled] : primary,
    primaryCount: primary.length,
    uninstalledCount: uninstalled.length,
  }
}

function checkedRowsOf(state: TuiState): PlatformRow[] {
  const ids = new Set(state.checkedIds ?? [])
  if (!ids.size) return []
  const { visible } = visiblePlatformRows(state)
  return visible.filter((row) => ids.has(row.id))
}

function cliUpdateOf(state: TuiState): CliUpdateComparison | null {
  const upd = state.updateCheck
  if (!upd || (!upd.latest && !upd.edge)) return null
  return compareCliUpdate(state.version, { latest: upd.latest, edge: upd.edge })
}

function selectedRowOf(state: TuiState): PlatformRow | null {
  const { visible } = visiblePlatformRows(state)
  return visible.find((row) => row.id === state.selectedId) ?? visible[0] ?? null
}

function isServerReady(server: PanelServer | null): boolean {
  return Boolean(
    server && !server.checking && server.reachable && !server.problem && !server.needsSetup,
  )
}

function isLocalUrl(url: string | null): boolean {
  if (!url) return false
  return /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)/i.test(url)
}

function canMigrateRow(row: PlatformRow | null, ready: boolean): boolean {
  if (!row || !ready || !row.local) return false
  if (row.connection !== 'manual' && !(row.connection === 'ok' && !row.otherServer)) return false
  return row.pending?.pending !== 0
}

function canDisableClaudeMemory(row: PlatformRow | null): boolean {
  return Boolean(
    row &&
    row.id === 'claude-code' &&
    row.present &&
    (row.connection === 'manual' || row.connection === 'ok') &&
    row.memory === 'on' &&
    !row.reenabledIn,
  )
}

function horizontalRule(cols: number, junctionChar?: string, junctionCol?: number): string {
  if (!junctionChar || junctionCol === undefined || junctionCol < 0 || junctionCol >= cols) {
    return '─'.repeat(cols)
  }
  return `${'─'.repeat(junctionCol)}${junctionChar}${'─'.repeat(cols - junctionCol - 1)}`
}

function formatTopBarServerRight(
  url: string,
  version: string | null | undefined,
  commit: string | null | undefined,
  rightBudget: number,
  compact: boolean,
  theme: CliTheme,
): string {
  const fullUrl = shownUrl(url)
  const bareHost = fullUrl.replace(/^https?:\/\//i, '')
  const buildText = version ? formatServerBuild(version, commit, compact) : ''
  if (!buildText) {
    const label = displayWidth(fullUrl) + 2 <= rightBudget ? fullUrl : bareHost
    return truncateWidth(`${theme.ok('●')} ${label}`, rightBudget)
  }
  const suffix = ` · ${buildText}`
  const suffixW = displayWidth(suffix)
  if (2 + displayWidth(fullUrl) + suffixW <= rightBudget) {
    return `${theme.ok('●')} ${fullUrl}${theme.muted(suffix)}`
  }
  if (2 + displayWidth(bareHost) + suffixW <= rightBudget) {
    return `${theme.ok('●')} ${bareHost}${theme.muted(suffix)}`
  }
  // 优先保留服务端构建版本（含 edge 短 SHA），仅截断 host
  const hostBudget = rightBudget - 2 - suffixW
  if (hostBudget >= 8) {
    return `${theme.ok('●')} ${truncateWidth(bareHost, hostBudget)}${theme.muted(suffix)}`
  }
  return truncateWidth(`${theme.ok('●')} ${theme.muted(buildText)}`, rightBudget)
}

function renderTopBar(
  state: TuiState,
  cols: number,
  theme: CliTheme,
  locale: Locale,
  splitCol?: number,
): [string, string] {
  const tr = tFor(locale)
  const compact = cols < 68
  const wide = cols >= 84
  const stamp = theme.brandStamp(tr('tui.brandStamp'))
  const cliCmp = cliUpdateOf(state)
  const cliVer = !compact ? ` ${theme.muted(`v${plain(state.version)}`)}` : ''
  const cliUpdNote =
    !compact && cliCmp?.status === 'outdated' && cliCmp.target
      ? wide
        ? ` ${theme.warn(`(↑v${plain(cliCmp.target)})`)}`
        : ` ${theme.warn('↑')}`
      : ''
  const left = ` ${stamp}  ${theme.bold('kioku')}${cliVer}${cliUpdNote}`

  const leftW = displayWidth(left)
  const rightBudget = Math.max(12, cols - leftW - 3)
  let rightShown: string
  const { server } = state
  const spinner = SPINNER_FRAMES[state.spinnerFrame % SPINNER_FRAMES.length]
  if (!server) {
    const raw = state.url
      ? `${theme.accent(spinner)} ${shownUrl(state.url)}`
      : !compact
        ? `${theme.warn(tr('tui.topBar.unsetWide'))}${theme.muted(tr('tui.topBar.unsetWideHint'))}`
        : `${theme.warn(tr('tui.topBar.unsetNarrow'))}${theme.muted(tr('tui.topBar.unsetNarrowHint'))}`
    rightShown = truncateWidth(raw, rightBudget)
  } else if (server.checking) {
    rightShown = truncateWidth(
      `${theme.accent(spinner)} ${shownUrl(server.url)}${theme.muted(tr('tui.topBar.connecting'))}`,
      rightBudget,
    )
  } else if (!server.reachable) {
    rightShown = truncateWidth(
      `${theme.error('✗')} ${shownUrl(server.url)} · ${theme.error(
        tr('tui.topBar.unreachable', { problem: server.problem ?? tr('tui.topBar.unknownError') }),
      )}`,
      rightBudget,
    )
  } else if (server.problem) {
    rightShown = truncateWidth(
      `${theme.error('!')} ${shownUrl(server.url)} · ${theme.error(server.problem)}`,
      rightBudget,
    )
  } else if (server.needsSetup) {
    rightShown = truncateWidth(
      `${theme.warn('!')} ${shownUrl(server.url)} · ${theme.warn(tr('tui.topBar.needsSetup'))}`,
      rightBudget,
    )
  } else {
    rightShown = formatTopBarServerRight(
      server.url,
      server.version,
      server.commit,
      rightBudget,
      compact,
      theme,
    )
  }

  const gap = Math.max(1, cols - leftW - displayWidth(rightShown) - 1)
  const topLine = theme.barSurface(fitWidth(`${left}${' '.repeat(gap)}${rightShown}`, cols))
  const ruleLine = theme.hairline(horizontalRule(cols, '┬', splitCol))
  return [topLine, ruleLine]
}

// 7 档单列安全符号状态徽标（禁 emoji）
function rowBadge(
  row: PlatformRow,
  spinnerFrame: number,
  theme: CliTheme,
  locale: Locale,
): { icon: string; status: string; coloredStatus: string } {
  const tr = tFor(locale)
  const spinner = SPINNER_FRAMES[spinnerFrame % SPINNER_FRAMES.length]
  if (row.checking) {
    const txt = tr('tui.badge.checking')
    return { icon: theme.accent(spinner), status: txt, coloredStatus: theme.muted(txt) }
  }
  if (row.connection === 'broken') {
    const txt = tr('tui.badge.broken')
    return { icon: theme.error('✗'), status: txt, coloredStatus: theme.error(txt) }
  }
  if (row.connection === 'invalid') {
    const txt = tr('tui.badge.invalid')
    return { icon: theme.error('✗'), status: txt, coloredStatus: theme.error(txt) }
  }
  if (hasRemovableRealConflict(row)) {
    const txt = tr('tui.badge.conflict')
    return { icon: theme.error('!'), status: txt, coloredStatus: theme.error(txt) }
  }
  if (isRowUpdatable(row)) {
    const txt = tr('tui.badge.updatable')
    return { icon: theme.warn('↑'), status: txt, coloredStatus: theme.warn(txt) }
  }
  const presence = effectivePresence(row)
  const runtimeMismatch = Boolean(
    row.who && PLATFORMS[row.id] && row.who.key.runtimeFamily !== PLATFORMS[row.id].runtimeFamily,
  )
  const needsAttention =
    (row.connection === 'ok' &&
      (row.otherServer ||
        presence !== 'installed' ||
        row.plugin === false ||
        row.memory === 'on' ||
        row.hasConfigDrift ||
        Boolean(row.t3PluginUnsynced) ||
        runtimeMismatch)) ||
    hasWarningRealConflict(row) ||
    row.connection === 'unknown'
  if (needsAttention) {
    const txt = tr('tui.badge.attention')
    return { icon: theme.warn('!'), status: txt, coloredStatus: theme.warn(txt) }
  }
  if (row.connection === 'ok') {
    const txt = tr('tui.badge.connected')
    return { icon: theme.ok('✓'), status: txt, coloredStatus: theme.ok(txt) }
  }
  if (row.connection === 'manual' && row.plugin) {
    const txt = tr('tui.badge.pluginEnabled')
    return { icon: theme.ok('✓'), status: txt, coloredStatus: theme.ok(txt) }
  }
  if (presence === 'installed') {
    const txt = tr('tui.badge.notConnected')
    return { icon: theme.muted('○'), status: txt, coloredStatus: theme.muted(txt) }
  }
  const txt = presence === 'config-only' ? tr('tui.badge.configOnly') : tr('tui.badge.absent')
  return { icon: theme.muted('·'), status: txt, coloredStatus: theme.muted(txt) }
}

function renderClientList(
  state: TuiState,
  width: number,
  height: number,
  theme: CliTheme,
  locale: Locale,
): string[] {
  const tr = tFor(locale)
  const { entries, visible, primaryCount, uninstalledCount } = buildListDisplayEntries(state)
  const isMulti = Boolean(state.multiSelect)
  const checkedSet = new Set(state.checkedIds ?? [])
  const selectedRowIdx = Math.max(
    0,
    visible.findIndex((row) => row.id === state.selectedId),
  )
  const selectedId = visible[selectedRowIdx]?.id ?? ''
  const selectedEntryIdx = Math.max(
    0,
    entries.findIndex((entry) => entry.kind === 'row' && entry.row.id === selectedId),
  )
  const hasToggle = uninstalledCount > 0
  const itemSlots = Math.max(1, height - 2 - (hasToggle ? 1 : 0))

  let scroll = Math.max(0, state.listScroll)
  if (selectedEntryIdx < scroll) scroll = selectedEntryIdx
  if (selectedEntryIdx >= scroll + itemSlots) scroll = selectedEntryIdx - itemSlots + 1
  scroll = Math.max(0, Math.min(scroll, Math.max(0, entries.length - itemSlots)))

  let headerLine: string
  if (isMulti) {
    const checkedCount = visible.filter((r) => checkedSet.has(r.id)).length
    const titleLeft = ` ${theme.bold(tr('tui.list.multiTitle', { checked: checkedCount, total: visible.length }))}`
    const exitHint = theme.muted(tr('tui.list.multiExitHint'))
    const headGap = Math.max(1, width - displayWidth(titleLeft) - displayWidth(exitHint) - 1)
    headerLine = fitWidth(`${titleLeft}${' '.repeat(headGap)}${exitHint}`, width)
  } else {
    const connectedCount = state.platforms.filter(
      (p) => p.connection === 'ok' && !p.otherServer,
    ).length
    const updateCount = state.platforms.filter(isRowUpdatable).length
    const issueCount = state.platforms.filter(
      (p) => p.connection === 'invalid' || p.connection === 'broken' || hasRemovableRealConflict(p),
    ).length
    const pager = entries.length > itemSlots ? ` · ${selectedRowIdx + 1}/${visible.length}` : ''
    const titleLeft = ` ${theme.bold(tr('tui.list.title'))}`
    const extraParts: string[] = []
    if (updateCount > 0) extraParts.push(theme.warn(`↑${updateCount}`))
    if (issueCount > 0) extraParts.push(theme.error(`!${issueCount}`))
    const baseStats =
      primaryCount > 0
        ? connectedCount > 0
          ? `${theme.ok(String(connectedCount))}${theme.muted(
              tr('tui.list.connectedSuffix', { total: primaryCount, pager: '' }),
            )}`
          : theme.muted(tr('tui.list.connectedZero', { total: primaryCount, pager: '' }))
        : theme.muted(tr('tui.list.noneDetected', { pager: '' }))
    const statsFull = [baseStats, ...extraParts].join(theme.muted(' · ')) + theme.muted(pager)
    const statsBudget = Math.max(6, width - displayWidth(titleLeft) - 2)
    const stats =
      displayWidth(statsFull) <= statsBudget
        ? statsFull
        : truncateWidth(`${baseStats}${theme.muted(pager)}`, statsBudget)
    const headGap = Math.max(1, width - displayWidth(titleLeft) - displayWidth(stats) - 1)
    headerLine = fitWidth(`${titleLeft}${' '.repeat(headGap)}${stats}`, width)
  }

  const lines: string[] = [headerLine, theme.hairline('─'.repeat(width))]

  if (visible.length === 0) {
    if (lines.length < 2 + itemSlots) {
      lines.push(fitWidth(theme.muted(tr('tui.list.emptyLine1')), width))
    }
    if (lines.length < 2 + itemSlots) {
      lines.push(fitWidth(theme.muted(tr('tui.list.emptyLine2')), width))
    }
    while (lines.length < 2 + itemSlots) {
      lines.push(' '.repeat(width))
    }
  } else {
    const slice = entries.slice(scroll, scroll + itemSlots)
    for (let i = 0; i < slice.length; i++) {
      const entry = slice[i]
      if (entry.kind === 'divider') {
        const label = tr('tui.list.uninstalledDivider', { count: entry.count })
        const rest = Math.max(1, width - displayWidth(label) - 4)
        lines.push(fitWidth(theme.muted(` ── ${label} ${'─'.repeat(rest)}`), width))
        continue
      }
      const { row } = entry
      const active = row.id === selectedId
      const pointer = active ? (theme.color ? `${theme.accent('┃')} ` : '› ') : '  '
      const badge = rowBadge(row, state.spinnerFrame, theme, locale)
      const statusW = displayWidth(badge.status)
      // 多选态用 [x]/[ ] 替换行首 1 列状态图标，节省 2 列避免 84/88 列截断客户端名
      const lead = isMulti
        ? checkedSet.has(row.id)
          ? theme.ok('[x]')
          : theme.muted('[ ]')
        : badge.icon
      const overhead = isMulti ? 8 : 6
      const nameBudget = Math.max(4, width - overhead - statusW)
      const rawName = truncateWidth(row.name, nameBudget)
      const nameShown = active ? theme.bold(rawName) : rawName
      const leftPart = `${pointer}${lead} ${nameShown}`
      const gap = Math.max(1, width - displayWidth(leftPart) - statusW - 1)
      const rowLine = fitWidth(`${leftPart}${' '.repeat(gap)}${badge.coloredStatus} `, width)
      lines.push(active ? theme.selectedSurface(rowLine) : rowLine)
    }
    while (lines.length < 2 + itemSlots) {
      lines.push(' '.repeat(width))
    }
  }

  if (hasToggle) {
    const toggleLabel = state.showUninstalled
      ? tr('tui.list.collapseToggle', { count: uninstalledCount })
      : tr('tui.list.expandToggle', { count: uninstalledCount })
    lines.push(fitWidth(theme.muted(` ${toggleLabel}`), width))
  }
  return lines.slice(0, height)
}

function sectionHeader(title: string, width: number, theme: CliTheme): string {
  const label = plain(title)
  const rest = Math.max(2, width - displayWidth(label) - 6)
  return ` ${theme.accent('▸')} ${theme.bold(label)} ${theme.hairline('─'.repeat(rest))}`
}

function kvLines(
  label: string,
  value: string,
  width: number,
  theme: CliTheme,
  locale: Locale,
): string[] {
  const labelWidth = locale === 'en' ? Math.min(13, Math.max(10, Math.floor(width * 0.28))) : 10
  const prefix = `  ${theme.muted(fitWidth(label, labelWidth))} `
  const indent = ' '.repeat(labelWidth + 3)
  const restWidth = Math.max(8, width - labelWidth - 3)
  const parts = wrapWidth(value, restWidth)
  if (!parts.length) return [fitWidth(prefix, width)]
  return parts.map((part, idx) => fitWidth(`${idx === 0 ? prefix : indent}${part}`, width))
}

function manualInstallCommands(row: PlatformRow | null): string[] {
  if (!row) return []
  if (!(row.plugin === false || row.connection === 'none' || row.connection === 'manual')) {
    return []
  }
  return PLATFORMS[row.id].install.commands.filter((cmd) => cmd !== row.id)
}

function pushCommandBlock(commands: string[], width: number, out: string[], theme: CliTheme): void {
  const blockW = Math.max(16, width - 3)
  for (const cmd of commands) {
    for (const part of wrapWidth(cmd, Math.max(10, blockW - 4))) {
      const inner = fitWidth(` ${theme.accent('┃')} ${part}`, blockW)
      out.push(`  ${theme.subtleSurface(inner)}`)
    }
  }
}

function styledResultLine(line: string, theme: CliTheme): string {
  const clean = plain(line)
  if (clean.startsWith('✓')) return theme.ok(clean)
  if (clean.startsWith('✗')) return theme.error(clean)
  if (clean.startsWith('!')) return theme.warn(clean)
  return clean
}

function buildMultiSelectBody(
  state: TuiState,
  width: number,
  theme: CliTheme,
  locale: Locale,
): string[] {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const checked = checkedRowsOf(state)
  const ready = isServerReady(state.server)
  const wrapBudget = Math.max(12, width - 3)
  const out: string[] = []
  const pushWrapped = (text: string, prefix = '  ') => {
    for (const part of wrapWidth(text, Math.max(8, wrapBudget - displayWidth(prefix)))) {
      out.push(`${prefix}${part}`)
    }
  }

  if (!checked.length) {
    out.push(truncateWidth(` ${theme.muted(tr('tui.multi.summaryEmpty'))}`, width))
    out.push('')
    pushWrapped(tr('tui.multi.emptyGuide'))
    return out
  }

  const connectable = ready
    ? checked.filter(
        (r) =>
          PLATFORMS[r.id]?.setup &&
          r.connection !== 'invalid' &&
          !(r.connection === 'ok' && !r.otherServer),
      )
    : []
  const reauthable = ready ? checked.filter((r) => r.connection === 'invalid') : []
  const upgradable = checked.filter(isRowBatchUpgradable)
  const updatableCount = checked.filter(isRowUpdatable).length
  const migratable = ready ? checked.filter(hasLegacyFindings) : []
  const conflicted = checked.filter((r) =>
    r.conflicts?.some((c) => c.removable || isNonLegacyConflict(c)),
  )
  const removableConflictCount = checked.filter((r) => r.conflicts?.some((c) => c.removable)).length
  const uninstallable = checked.filter(hasKiokuFootprint)

  // 第 1 行正文固定放单行汇总，确保 60×18（4 行）与 48×12（1 行）矮屏也能一眼看到勾选结果
  const summaryParts: string[] = []
  if (connectable.length + reauthable.length > 0) {
    summaryParts.push(
      tr('tui.multi.statConnect', { count: connectable.length + reauthable.length }),
    )
  }
  if (updatableCount > 0) summaryParts.push(tr('tui.multi.statUpdate', { count: updatableCount }))
  if (conflicted.length > 0)
    summaryParts.push(tr('tui.multi.statConflict', { count: conflicted.length }))
  if (!summaryParts.length) summaryParts.push(tr('tui.multi.statDoctor', { count: checked.length }))
  const firstLine = ` ${theme.bold(
    tr('tui.multi.summaryLine', { count: checked.length, stats: summaryParts.join(' · ') }),
  )}`
  out.push(truncateWidth(firstLine, width))

  out.push('')
  out.push(sectionHeader(tr('tui.multi.selectedSection'), width, theme))
  for (const row of checked) {
    const badge = rowBadge(row, state.spinnerFrame, theme, locale)
    const verPart =
      row.pluginUpdate?.status === 'outdated' &&
      row.pluginUpdate.installed &&
      row.pluginUpdate.target
        ? ` · v${plain(row.pluginUpdate.installed)} → v${plain(row.pluginUpdate.target)}`
        : row.installedVersion
          ? ` · v${plain(row.installedVersion)}`
          : ''
    const surfaceText =
      effectivePresence(row) === 'installed' ? formatPlatformSurfaces(row, locale) : null
    const surfacePart = surfaceText ? ` · ${surfaceText}` : ''
    pushWrapped(
      `${badge.icon} ${theme.bold(row.name)}  ${badge.coloredStatus}${theme.muted(`${verPart}${surfacePart}`)}`,
    )
  }

  out.push('')
  out.push(sectionHeader(tr('tui.multi.actionsSection'), width, theme))
  const pushCount = (label: string, rows: PlatformRow[]) => {
    if (!rows.length) return
    const previewNames = rows
      .slice(0, 3)
      .map((r) => r.name)
      .join(sep)
    const more = rows.length > 3 ? '…' : ''
    pushWrapped(
      `· ${label}  ${theme.muted(tr('tui.multi.applicable', { count: rows.length, names: `${previewNames}${more}` }))}`,
    )
  }
  pushCount(tr('tui.menu.connect'), [...connectable, ...reauthable])
  pushCount(tr('tui.menu.upgradeBatch'), upgradable)
  pushCount(tr('tui.menu.migrate'), migratable)
  pushCount(tr('tui.menu.doctorBatch'), checked)
  pushCount(
    tr('tui.menu.clean'),
    removableConflictCount > 0
      ? checked.filter((r) => r.conflicts?.some((c) => c.removable))
      : conflicted,
  )
  pushCount(tr('tui.menu.uninstall'), uninstallable)

  out.push('')
  pushWrapped(theme.muted(tr('tui.multi.skipNote')))
  return out
}

function buildDetailBody(
  state: TuiState,
  row: PlatformRow | null,
  width: number,
  theme: CliTheme,
  locale: Locale,
): string[] {
  if (state.multiSelect) {
    return buildMultiSelectBody(state, width, theme, locale)
  }
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const wrapBudget = Math.max(12, width - 3)
  const out: string[] = []
  const pushWrapped = (text: string, prefix = '  ') => {
    for (const part of wrapWidth(text, Math.max(8, wrapBudget - displayWidth(prefix)))) {
      out.push(`${prefix}${part}`)
    }
  }

  if (!state.url && !state.server) {
    out.push(sectionHeader(tr('tui.detail.unsetSection'), width, theme))
    pushWrapped(theme.warn(tr('tui.detail.unsetWarn')))
    pushWrapped(tr('tui.detail.unsetHint'))
    if (state.serverEnvHint) {
      pushWrapped(theme.warn(`! ${state.serverEnvHint}`))
    }
    out.push('')
  } else if (state.server?.mismatch === 'older' || state.server?.mismatch === 'newer') {
    out.push(sectionHeader(tr('tui.detail.mismatchSection'), width, theme))
    pushWrapped(theme.error(`! ${state.server.problem ?? tr('tui.detail.mismatchFallback')}`))
    out.push('')
  } else if (isServerReady(state.server)) {
    const migrateList = migrationCandidates({ server: state.server, platforms: state.platforms })
    if (migrateList.length) {
      out.push(sectionHeader(tr('tui.detail.migrateSection'), width, theme))
      pushWrapped(theme.warn(tr('tui.detail.migrateWarn', { count: migrateList.length })))
      pushWrapped(tr('tui.detail.migrateHint', { names: migrateList.map((c) => c.name).join(sep) }))
      out.push('')
    }
  }

  if (!row) {
    out.push(tr('tui.detail.noClientDetected'))
    out.push('')
    out.push(sectionHeader(tr('tui.detail.commonActions'), width, theme))
    out.push(`  ${theme.keycap('Tab', tr('tui.detail.quickTab'))}`)
    out.push(`  ${theme.keycap('s', tr('tui.detail.quickServer'))}`)
    out.push(`  ${theme.keycap('l', tr('tui.detail.quickLocal'))}`)
    out.push(`  ${theme.keycap('o', tr('tui.detail.quickWeb'))}`)
    if (state.globalLog) {
      out.push('')
      out.push(sectionHeader(state.globalLog.title, width, theme))
      for (const line of state.globalLog.lines) {
        if (!line) {
          out.push('')
          continue
        }
        pushWrapped(styledResultLine(line, theme), '  ')
      }
      out.push(`  ${theme.muted(tr('tui.detail.closeNoticeHint'))}`)
    }
    return out
  }

  // 版本与更新区块（有版本/插件/更新缓存或旧版提示时展示）
  const cliCmp = cliUpdateOf(state)
  const upd = row.pluginUpdate
  const showUpdateSection = Boolean(
    row.installedVersion ||
    row.plugin === true ||
    upd ||
    hasLegacyFindings(row) ||
    state.updateCheck,
  )
  if (showUpdateSection) {
    out.push(sectionHeader(tr('tui.detail.updateSection'), width, theme))
    let verVal: string
    if (upd?.status === 'outdated' && upd.installed && upd.target) {
      verVal = theme.warn(
        tr('tui.detail.verOutdated', {
          installed: plain(upd.installed),
          target: plain(upd.target),
        }),
      )
    } else if (upd?.status === 'up-to-date' && upd.installed) {
      verVal = theme.ok(tr('tui.detail.verUpToDate', { installed: plain(upd.installed) }))
    } else if (upd?.status === 'ahead' && upd.installed) {
      verVal = theme.ok(tr('tui.detail.verAhead', { installed: plain(upd.installed) }))
    } else if (row.installedVersion) {
      verVal = `v${plain(row.installedVersion)}`
    } else if (row.plugin === false) {
      verVal = theme.warn(tr('tui.detail.pluginNotInstalled'))
    } else {
      verVal = theme.muted(tr('tui.detail.unknownPlain'))
    }
    out.push(...kvLines(tr('tui.detail.labelPluginVersion'), verVal, width, theme, locale))
    if ((cliCmp?.status === 'outdated' || upd?.requiresCliUpgrade) && !isDevCliRuntime()) {
      const cmd = cliUpgradeHintCommand(cliCmp?.channel)
      const noteText = cliCmp?.target
        ? tr('tui.detail.cliBehindWithVer', {
            current: plain(state.version),
            target: plain(cliCmp.target),
            cmd,
          })
        : tr('tui.detail.cliBehind', { cmd })
      out.push(
        ...kvLines(
          tr('tui.detail.labelCliUpdate'),
          theme.warn(`! ${noteText}`),
          width,
          theme,
          locale,
        ),
      )
    }
    const checkedLabel = state.updateCheck?.checking
      ? theme.muted(tr('tui.update.checkingBusy'))
      : `${formatCheckedAtText(state.updateCheck?.checkedAt, locale)}${
          state.updateCheck?.error
            ? ` · ${theme.warn(formatUpdateCheckError(state.updateCheck.error, locale))}`
            : ''
        } · ${theme.muted(tr('tui.detail.checkUpdateHint'))}`
    out.push(...kvLines(tr('tui.detail.labelLastCheck'), checkedLabel, width, theme, locale))
    out.push('')
  }

  // 服务与权限区块
  out.push(sectionHeader(tr('tui.detail.serviceSection'), width, theme))
  if (state.server?.reachable && state.server.version && !row.otherServer) {
    const build = formatServerBuild(state.server.version, state.server.commit)
    const builtDate = formatBuiltDate(state.server.builtAt)
    out.push(
      ...kvLines(
        tr('tui.detail.labelServerBuild'),
        builtDate ? `${build} · ${theme.muted(builtDate)}` : build,
        width,
        theme,
        locale,
      ),
    )
  }
  if (row.connection === 'ok' && row.who?.locale) {
    const serverLocaleText = formatLocaleTag(row.who.locale, locale)
    if (serverLocaleText) {
      out.push(
        ...kvLines(tr('tui.detail.labelServerLocale'), serverLocaleText, width, theme, locale),
      )
    }
  }
  if (row.checking) {
    out.push(
      ...kvLines(
        tr('tui.detail.labelStatus'),
        theme.muted(tr('tui.detail.verifyingKey')),
        width,
        theme,
        locale,
      ),
    )
  } else if (row.connection === 'ok' && row.who) {
    const { accountName, key } = row.who
    const keyText = `${theme.bold(plain(key.name))} ${theme.muted(
      tr('tui.detail.keyPrefix', { prefix: plain(key.prefix) }),
    )}`
    const mismatch =
      key.runtimeFamily !== PLATFORMS[row.id].runtimeFamily
        ? ` ${theme.error(tr('tui.detail.runtimeMismatch'))}`
        : ''
    out.push(...kvLines(tr('tui.detail.labelKey'), `${keyText}${mismatch}`, width, theme, locale))
    out.push(
      ...kvLines(
        tr('tui.detail.labelAccount'),
        `${plain(accountName)} · ${theme.muted(
          tr('tui.detail.runtimeFamily', { family: plain(key.runtimeFamily) }),
        )}`,
        width,
        theme,
        locale,
      ),
    )
    out.push(
      ...kvLines(
        tr('tui.detail.labelMemoryPerms'),
        key.canWrite ? tr('tui.detail.permWrite') : theme.muted(tr('tui.detail.permReadOnly')),
        width,
        theme,
        locale,
      ),
    )
    const credPermText =
      row.who.features?.credentials === false
        ? theme.muted(tr('tui.detail.permCredInstanceDisabled'))
        : !key.canResolveCredentials
          ? theme.muted(tr('tui.detail.permCredDeny'))
          : key.canRevealCredentials
            ? theme.warn(tr('tui.detail.permCredReveal'))
            : tr('tui.detail.permCredInject')
    out.push(...kvLines(tr('tui.detail.labelCredPerms'), credPermText, width, theme, locale))
    if (key.envs.length) {
      out.push(
        ...kvLines(
          tr('tui.detail.labelEnvs'),
          key.envs.map((e) => plain(e)).join(sep),
          width,
          theme,
          locale,
        ),
      )
    }
    const realmsText =
      key.allowedRealms === null
        ? tr('tui.detail.realmsAll')
        : key.allowedRealms.length
          ? key.allowedRealms.map((r) => plain(r)).join(sep)
          : tr('tui.detail.realmsCommonOnly')
    out.push(...kvLines(tr('tui.detail.labelRealms'), realmsText, width, theme, locale))
  } else if (row.connection === 'invalid' || row.connection === 'broken') {
    out.push(
      ...kvLines(
        tr('tui.detail.labelStatus'),
        theme.error(row.reason || connectionText(row, locale)),
        width,
        theme,
        locale,
      ),
    )
  } else {
    out.push(
      ...kvLines(
        tr('tui.detail.labelStatus'),
        row.reason ? theme.muted(row.reason) : theme.muted(connectionText(row, locale)),
        width,
        theme,
        locale,
      ),
    )
  }

  if (row.otherServer && row.url) {
    const otherBuild = row.otherServerBuild?.version
      ? ` · ${formatServerBuild(row.otherServerBuild.version, row.otherServerBuild.commit)}`
      : ''
    const otherDate = formatBuiltDate(row.otherServerBuild?.builtAt)
    out.push(
      ...kvLines(
        tr('tui.detail.labelConfiguredUrl'),
        `${theme.warn(shownUrl(row.url))}${theme.muted(otherBuild)}${otherDate ? theme.muted(` · ${otherDate}`) : ''}`,
        width,
        theme,
        locale,
      ),
    )
  }

  // 本机环境区块
  const presence = effectivePresence(row)
  out.push('')
  out.push(sectionHeader(tr('tui.detail.localSection'), width, theme))
  const surfaceText = presence === 'installed' ? formatPlatformSurfaces(row, locale) : null
  const clientDesc =
    presence === 'installed'
      ? surfaceText
        ? theme.ok(tr('tui.detail.detectedWithSurfaces', { surfaces: surfaceText }))
        : theme.ok(tr('tui.detail.detected'))
      : presence === 'config-only'
        ? theme.warn(tr('tui.detail.configOnlyDesc'))
        : row.connection !== 'none'
          ? theme.warn(tr('tui.detail.absentConnectedDesc'))
          : theme.muted(tr('tui.detail.absentDesc'))
  out.push(...kvLines(tr('tui.detail.labelApp'), clientDesc, width, theme, locale))

  const noCliNote =
    row.hasCli === false ? tr('tui.detail.unknownNoCli') : tr('tui.detail.unknownPlain')
  const pluginText =
    row.plugin === true
      ? theme.ok(
          row.installedVersion
            ? `${tr('tui.detail.pluginInstalled')} (v${plain(row.installedVersion)})`
            : tr('tui.detail.pluginInstalled'),
        )
      : row.plugin === false
        ? theme.warn(tr('tui.detail.pluginNotInstalled'))
        : theme.muted(noCliNote)
  out.push(...kvLines(tr('tui.detail.labelPlugin'), pluginText, width, theme, locale))

  const memLabel =
    row.memory === 'off'
      ? theme.ok(tr('tui.detail.memoryOff'))
      : row.memory === 'on'
        ? theme.warn(tr('tui.detail.memoryOn'))
        : row.memory === 'none'
          ? theme.muted(tr('tui.detail.memoryNone'))
          : theme.muted(noCliNote)
  const reenabled = row.reenabledIn
    ? theme.error(tr('tui.panel.detail.reenabledIn', { path: row.reenabledIn }))
    : ''
  out.push(
    ...kvLines(tr('tui.detail.labelMemory'), `${memLabel}${reenabled}`, width, theme, locale),
  )

  if (row.hasConfigDrift) {
    out.push(
      ...kvLines(
        tr('tui.detail.labelConfigState'),
        theme.warn(tr('tui.detail.configDriftDesc')),
        width,
        theme,
        locale,
      ),
    )
  }
  if (row.t3PluginUnsynced && row.connection === 'ok' && !row.otherServer) {
    out.push(
      ...kvLines(
        tr('tui.detail.labelConfigState'),
        theme.warn(tr('tui.detail.t3PluginUnsyncedDesc', { count: row.t3PluginUnsynced })),
        width,
        theme,
        locale,
      ),
    )
  }

  if (row.legacyPlugin?.legacySource) {
    out.push(
      ...kvLines(
        tr('tui.detail.labelLegacySource'),
        theme.warn(`! ${row.legacyPlugin.legacySource}`),
        width,
        theme,
        locale,
      ),
    )
  }
  if (row.legacyPlugin?.outdatedPlugin) {
    out.push(
      ...kvLines(
        tr('tui.detail.labelLegacyPlugin'),
        theme.warn(`! ${row.legacyPlugin.outdatedPlugin}`),
        width,
        theme,
        locale,
      ),
    )
  }
  if (row.legacyPlugin?.staleToolCache) {
    out.push(
      ...kvLines(
        tr('tui.detail.labelLegacyCache'),
        theme.warn(tr('tui.detail.staleCacheDesc')),
        width,
        theme,
        locale,
      ),
    )
  }

  if (row.local !== undefined && row.local !== null) {
    const pendingText = !row.pending
      ? ''
      : row.pending.pending === null
        ? theme.muted(tr('tui.detail.pendingUnknown'))
        : row.pending.pending > 0
          ? theme.warn(tr('tui.detail.pendingCount', { count: row.pending.pending }))
          : theme.ok(tr('tui.detail.pendingDone'))
    out.push(
      ...kvLines(
        tr('tui.detail.labelLocalMemory'),
        tr('tui.detail.localMemoryCount', { count: row.local, pending: pendingText }),
        width,
        theme,
        locale,
      ),
    )
  }

  if (row.backupFiles?.length) {
    out.push(
      ...kvLines(
        tr('tui.detail.labelBackup'),
        theme.muted(row.backupFiles.map((f) => plain(f)).join(sep)),
        width,
        theme,
        locale,
      ),
    )
  }

  const realConflicts = row.conflicts?.filter(isNonLegacyConflict) ?? []
  if (realConflicts.length) {
    const hasAuto = realConflicts.some((c) => c.removable)
    out.push(
      ...kvLines(
        tr('tui.detail.labelConflicts'),
        (hasAuto ? theme.error : theme.warn)(`! ${conflictToolsText(realConflicts, locale)}`),
        width,
        theme,
        locale,
      ),
    )
    for (const conflict of realConflicts) {
      const kind = conflict.removable
        ? tr('tui.detail.conflictRemovable')
        : tr('tui.detail.conflictHint')
      const hintSuffix = !conflict.removable && conflict.hint ? ` → ${conflict.hint}` : ''
      pushWrapped(`${kind} · ${conflict.summary}${hintSuffix}`, '    ')
    }
  }

  // 最近结果或操作指引
  const record = state.resultsById[row.id] ?? state.globalLog
  out.push('')
  if (record) {
    out.push(sectionHeader(record.title, width, theme))
    for (const line of record.lines) {
      if (!line) {
        out.push('')
        continue
      }
      pushWrapped(styledResultLine(line, theme), '  ')
    }
    out.push('')
    out.push(`  ${theme.muted(tr('tui.detail.backToGuidanceHint'))}`)
  } else {
    out.push(sectionHeader(tr('tui.detail.guidanceSection'), width, theme))
    if (!state.server) {
      pushWrapped(tr('tui.guidance.noServer'))
    } else if (!state.server.reachable) {
      pushWrapped(tr('tui.guidance.unreachable'))
    } else if (state.server.needsSetup) {
      pushWrapped(tr('tui.guidance.needsSetup'))
    } else if (row.connection === 'invalid') {
      pushWrapped(tr('tui.guidance.invalid'))
    } else if (row.connection === 'broken') {
      pushWrapped(tr('tui.guidance.broken'))
    } else if (hasRemovableRealConflict(row)) {
      pushWrapped(tr('tui.guidance.conflict'))
    } else if (hasLegacyFindings(row)) {
      pushWrapped(tr('tui.guidance.legacy'))
    } else if (row.pluginUpdate?.status === 'outdated') {
      pushWrapped(tr('tui.guidance.outdated'))
    } else if (row.connection === 'manual') {
      pushWrapped(
        row.plugin ? tr('tui.guidance.manualPluginOn') : tr('tui.guidance.manualPluginOff'),
      )
      if (row.memory === 'on' && !row.reenabledIn) {
        pushWrapped(tr('tui.guidance.manualMemoryOn'))
      }
    } else if (row.connection === 'none' || row.otherServer) {
      pushWrapped(
        PLATFORMS[row.id].setup
          ? tr('tui.guidance.unconnectedSetup')
          : tr('tui.guidance.unconnectedManual'),
      )
    } else if (row.plugin === false) {
      pushWrapped(tr('tui.guidance.pluginMissing'))
    } else if (row.hasConfigDrift) {
      pushWrapped(tr('tui.guidance.configDrift'))
    } else if (row.t3PluginUnsynced) {
      pushWrapped(tr('tui.guidance.t3PluginUnsynced', { count: row.t3PluginUnsynced }))
    } else {
      pushWrapped(tr('tui.guidance.healthy'))
    }

    if (row.connection !== 'none' && presence !== 'installed') {
      pushWrapped(theme.warn(tr('tui.guidance.noExecutableWarn')))
    }

    const manualCmds = manualInstallCommands(row)
    const after = getPlatformInstallGuide(row.id, locale).after
    if (manualCmds.length) {
      out.push('')
      out.push(`  ${theme.muted(tr('tui.detail.manualCommandsHeader'))}`)
      pushCommandBlock(manualCmds, width, out, theme)
      if (after) pushWrapped(theme.muted(after), '  ')
    } else if (
      (row.plugin === false || row.connection === 'none' || row.connection === 'manual') &&
      after
    ) {
      out.push('')
      pushWrapped(theme.muted(after), '  ')
    }
  }

  return out
}

function detailMaxScroll(
  state: TuiState,
  cols: number,
  rows: number,
  theme: CliTheme,
  locale: Locale,
): number {
  const { entries, uninstalledCount } = buildListDisplayEntries(state)
  const layout = computeLayout(
    cols,
    rows,
    entries.length,
    uninstalledCount > 0,
    Boolean(state.multiSelect),
  )
  const row = selectedRowOf(state)
  const bodyLines = buildDetailBody(state, row, layout.rightWidth, theme, locale)
  const contentSlots = Math.max(1, layout.detailHeight - 2)
  return Math.max(0, bodyLines.length - contentSlots)
}

function renderClientDetail(
  state: TuiState,
  width: number,
  height: number,
  theme: CliTheme,
  locale: Locale,
): string[] {
  const tr = tFor(locale)
  const row = selectedRowOf(state)
  const bodyLines = buildDetailBody(state, row, width, theme, locale)
  const contentSlots = Math.max(1, height - 2)
  const maxScroll = Math.max(0, bodyLines.length - contentSlots)
  const scroll = Math.max(0, Math.min(state.detailScroll, maxScroll))

  const titleBadge =
    !state.multiSelect && row ? rowBadge(row, state.spinnerFrame, theme, locale) : null
  const scrollNote =
    bodyLines.length > contentSlots
      ? theme.muted(
          ` ${scroll + 1}-${Math.min(bodyLines.length, scroll + contentSlots)}/${bodyLines.length} · [/]`,
        )
      : ''

  let headerLine: string
  if (state.multiSelect) {
    const count = checkedRowsOf(state).length
    const left = ` ${theme.bold(tr('tui.multi.headerTitle', { count }))}`
    headerLine = fitWidth(`${left}${scrollNote}`, width)
  } else if (!row || !titleBadge) {
    headerLine = fitWidth(` ${theme.bold(tr('tui.detail.overview'))}${scrollNote}`, width)
  } else {
    const rawLeft = ` ${theme.bold(row.name)}  ${theme.muted(row.id)}`
    const badgePart = `${titleBadge.icon} ${titleBadge.coloredStatus}`
    const rightText = scrollNote ? `${badgePart} ${scrollNote}` : badgePart
    const rightW = displayWidth(rightText)
    const leftMax = Math.max(4, width - rightW - 2)
    const left = displayWidth(rawLeft) > leftMax ? truncateWidth(rawLeft, leftMax) : rawLeft
    const gap = Math.max(1, width - displayWidth(left) - rightW - 1)
    headerLine = fitWidth(`${left}${' '.repeat(gap)}${rightText}`, width)
  }

  const lines: string[] = [headerLine, theme.hairline('─'.repeat(width))]
  const visibleSlice = bodyLines.slice(scroll, scroll + contentSlots)
  for (const line of visibleSlice) {
    lines.push(fitWidth(line, width))
  }
  while (lines.length < height) {
    lines.push(' '.repeat(width))
  }
  return lines.slice(0, height)
}

export interface PriorityKeycapItem {
  text: string
  priority: number
}

// 按优先级筛选底栏键帽，再还原原始视觉顺序；发生溢出时末尾追加 … 提示
export function fitPriorityKeycaps(
  items: PriorityKeycapItem[],
  budget: number,
  overflowToken = '…',
): string {
  const indexed = items.map((item, idx) => ({ ...item, idx, width: displayWidth(item.text) }))
  const byPriority = [...indexed].sort((a, b) => a.priority - b.priority || a.idx - b.idx)
  const chosen: typeof indexed = []
  let used = 1 // 前导空格
  const ovW = displayWidth(overflowToken)
  for (const item of byPriority) {
    const add = (chosen.length ? 2 : 0) + item.width
    const needOv = chosen.length + 1 < items.length ? 2 + ovW : 0
    if (used + add + needOv <= budget) {
      chosen.push(item)
      used += add
    }
  }
  // 极端窄屏连带 … 放不下任何一项时，尝试放入最高优先级单键帽并截断
  if (!chosen.length && byPriority.length) {
    return ` ${truncateWidth(byPriority[0].text, Math.max(1, budget - 1))}`
  }
  chosen.sort((a, b) => a.idx - b.idx)
  const hasOverflow = chosen.length < items.length
  const body = chosen.map((it) => it.text).join('  ')
  return hasOverflow ? ` ${body}  ${overflowToken}` : ` ${body}`
}

interface PrimaryEnterHint {
  label: string
  opensMenu: boolean
}

function primaryEnterHint(
  state: TuiState,
  row: PlatformRow | null,
  ready: boolean,
  locale: Locale,
): PrimaryEnterHint | null {
  const tr = tFor(locale)
  if (!state.url && !state.server) return { label: tr('tui.key.configureServer'), opensMenu: false }
  if (!row) return null
  if (ready) {
    if (row.connection === 'invalid') return { label: tr('tui.key.reauth'), opensMenu: false }
    if (row.connection === 'broken') {
      return PLATFORMS[row.id]?.setup
        ? { label: tr('tui.key.repair'), opensMenu: false }
        : { label: tr('tui.key.actions'), opensMenu: true }
    }
    if (hasRemovableRealConflict(row)) return { label: tr('tui.key.clean'), opensMenu: false }
    if (hasLegacyFindings(row)) return { label: tr('tui.key.migrate'), opensMenu: false }
    if (row.pluginUpdate?.status === 'outdated') {
      return { label: tr('tui.key.updatePlugin'), opensMenu: false }
    }
    if (row.connection !== 'ok' || row.otherServer) {
      return PLATFORMS[row.id]?.setup
        ? { label: tr('tui.key.connect'), opensMenu: false }
        : { label: tr('tui.key.actions'), opensMenu: true }
    }
    if (row.connection === 'ok' && row.plugin === false) {
      return { label: tr('tui.key.installPlugin'), opensMenu: false }
    }
    if (row.connection === 'ok' && row.hasConfigDrift) {
      return { label: tr('tui.key.syncConfig'), opensMenu: false }
    }
    return { label: tr('tui.key.actions'), opensMenu: true }
  }
  if (hasRemovableRealConflict(row)) return { label: tr('tui.key.clean'), opensMenu: false }
  return null
}

function compactKeyOnly(key: string, theme: CliTheme): string {
  return theme.color ? theme.keycap(key, '').trimEnd() : `[${key}]`
}

function renderBottomBar(
  state: TuiState,
  cols: number,
  theme: CliTheme,
  locale: Locale,
  splitCol?: number,
): [string, string] {
  const tr = tFor(locale)
  const compact = cols < 68
  const spinner = SPINNER_FRAMES[state.spinnerFrame % SPINNER_FRAMES.length]
  let statusRow: string
  if (state.toast) {
    const icon =
      state.toast.kind === 'ok'
        ? theme.ok('✓')
        : state.toast.kind === 'error'
          ? theme.error('✗')
          : state.toast.kind === 'warn'
            ? theme.warn('!')
            : theme.accent('·')
    const spinNote = state.busyLabel ? ` ${theme.muted(`${spinner} ${state.busyLabel}`)}` : ''
    statusRow = fitWidth(` ${icon} ${state.toast.text}${spinNote}`, cols)
  } else if (state.busyLabel) {
    statusRow = fitWidth(` ${theme.accent(spinner)} ${state.busyLabel}`, cols)
  } else {
    statusRow = theme.hairline(horizontalRule(cols, '┴', splitCol))
  }

  const row = selectedRowOf(state)
  const ready = isServerReady(state.server)
  const { visible } = visiblePlatformRows(state)
  const unconfigured = !state.url && !state.server

  const enterHint = unconfigured ? null : primaryEnterHint(state, row, ready, locale)
  const items: PriorityKeycapItem[] = state.multiSelect
    ? [
        { text: theme.keycap('↑↓', tr('tui.key.select')), priority: 5 },
        { text: theme.keycap('Space', tr('tui.key.toggleCheck')), priority: 1 },
        { text: theme.keycap('a', tr('tui.key.selectAll')), priority: 4 },
        { text: theme.keycap('Enter', tr('tui.key.batchMenu')), priority: 2 },
        { text: theme.keycap('Esc', tr('tui.key.exitMulti')), priority: 3 },
      ]
    : unconfigured
      ? [
          { text: theme.keycap('↑↓', tr('tui.key.select')), priority: 6 },
          { text: theme.keycap('s', tr('tui.key.configureServer')), priority: 1 },
          { text: theme.keycap('l', tr('tui.key.startLocal')), priority: 3 },
          { text: theme.keycap('m', tr('tui.key.menu')), priority: 2 },
          { text: theme.keycap('U', tr('tui.key.checkUpdate')), priority: 4 },
        ]
      : [
          { text: theme.keycap('↑↓', tr('tui.key.select')), priority: 6 },
          ...(enterHint ? [{ text: theme.keycap('Enter', enterHint.label), priority: 1 }] : []),
          ...(visible.length > 0
            ? [{ text: theme.keycap('Space', tr('tui.key.multiSelect')), priority: 3 }]
            : []),
          ...(!enterHint?.opensMenu
            ? [
                {
                  text: theme.keycap('m', tr(enterHint ? 'tui.key.menu' : 'tui.key.actions')),
                  priority: enterHint ? 2 : 1,
                },
              ]
            : []),
          { text: theme.keycap('U', tr('tui.key.checkUpdate')), priority: 4 },
          { text: theme.keycap('s', tr('tui.key.server')), priority: 5 },
        ]

  const tail = !compact
    ? ` ${theme.keycap('L', tr('tui.key.lang'))}  ${theme.keycap('?', tr('tui.key.help'))}  ${theme.keycap('q', tr('tui.key.quit'))} `
    : ` ${theme.keycap('L', tr('tui.key.langShort'))} ${compactKeyOnly('?', theme)} ${compactKeyOnly('q', theme)} `
  const tailW = displayWidth(tail)
  const budget = Math.max(8, cols - tailW - 1)
  const bar = fitPriorityKeycaps(items, budget, theme.muted('…'))
  const tailGap = Math.max(1, cols - displayWidth(bar) - tailW)
  const shortcutRow = theme.barSurface(fitWidth(`${bar}${' '.repeat(tailGap)}${tail}`, cols))
  return [statusRow, shortcutRow]
}

function multiselectMetrics(
  modal: Extract<TuiModal, { kind: 'multiselect' }>,
  cols: number,
  rows: number,
  locale: Locale,
): {
  width: number
  promptLines: string[]
  hintLines: string[]
  maxOpts: number
  compact: boolean
} {
  const tr = tFor(locale)
  const maxBoxWidth = Math.max(32, cols - 4)
  const width = Math.min(maxBoxWidth, 68)
  const innerW = Math.max(16, width - 6)
  const compact = rows <= 14
  const promptLines = wrapWidth(modal.prompt, innerW)
  const hintLines = wrapWidth(tr('tui.modal.multiselectHint'), innerW)
  const blanks = compact ? 0 : 2
  const errLines = modal.error ? (compact ? 1 : 2) : 0
  const outerMargin = compact ? 0 : 2
  const overhead = 2 + promptLines.length + blanks + errLines + hintLines.length
  const maxOpts = Math.max(1, rows - outerMargin - overhead)
  return { width, promptLines, hintLines, maxOpts, compact }
}

function confirmMetrics(
  modal: Extract<TuiModal, { kind: 'confirm' }>,
  cols: number,
  rows: number,
  theme: CliTheme,
  locale: Locale,
): {
  width: number
  wrapped: string[]
  choiceLines: string[]
  bodyCap: number
  needsScroll: boolean
} {
  const tr = tFor(locale)
  const maxBoxWidth = Math.max(32, cols - 4)
  const width = Math.min(maxBoxWidth, 72)
  const innerW = Math.max(16, width - 6)
  const wrapped: string[] = []
  for (const line of modal.lines) {
    wrapped.push(...(line ? wrapWidth(line, innerW) : ['']))
  }
  const yesBtn = modal.value
    ? `${modal.danger ? theme.error('●') : theme.ok('●')} ${theme.bold(modal.yesLabel)}`
    : `${theme.muted('○')} ${modal.yesLabel}`
  const noBtn = !modal.value
    ? `${theme.ok('●')} ${theme.bold(modal.noLabel)}`
    : `${theme.muted('○')} ${modal.noLabel}`
  const buttons = `${yesBtn}   /   ${noBtn}`
  const hint = theme.muted(
    rows <= 14 ? tr('tui.modal.confirmHintCompact') : tr('tui.modal.confirmHint'),
  )
  const qLines = wrapWidth(theme.bold(modal.question), innerW)
  const choiceLines =
    displayWidth(`${buttons}   ${hint}`) <= innerW
      ? [...qLines, `${buttons}   ${hint}`]
      : [...qLines, buttons, ...wrapWidth(hint, innerW)]
  const outerMargin = rows <= 14 ? 0 : 2
  const sepLines = wrapped.length ? 1 : 0
  const baseCap = Math.max(1, rows - outerMargin - 2 - sepLines - choiceLines.length)
  const needsScroll = wrapped.length > baseCap
  const bodyCap = needsScroll ? Math.max(1, baseCap - 1) : baseCap
  return { width, wrapped, choiceLines, bodyCap, needsScroll }
}

function menuMetrics(
  modal: Extract<TuiModal, { kind: 'menu' }>,
  cols: number,
  rows: number,
): { width: number; innerW: number; promptLines: string[]; bodyCap: number; compact: boolean } {
  const maxBoxWidth = Math.max(32, cols - 4)
  const width = Math.min(maxBoxWidth, 68)
  const innerW = Math.max(16, width - 6)
  const compact = rows <= 14
  const promptLines = modal.prompt ? wrapWidth(modal.prompt, innerW) : []
  const promptRows = promptLines.length ? promptLines.length + (compact ? 0 : 1) : 0
  const outerMargin = compact ? 0 : 2
  // top(1) + prompt + entries + sep(1) + footer(1) + bottom(1)
  const overhead = 4 + promptRows
  const bodyCap = Math.max(1, rows - outerMargin - overhead)
  return { width, innerW, promptLines, bodyCap, compact }
}

function nextSelectableMenuIndex(entries: TuiMenuEntry[], start: number, delta: 1 | -1): number {
  const len = entries.length
  if (!len) return 0
  for (let step = 1; step <= len; step++) {
    const idx = (start + delta * step + len) % len
    if (entries[idx]?.kind === 'item') return idx
  }
  return start
}

function adjustMenuScroll(
  entries: TuiMenuEntry[],
  cursor: number,
  scroll: number,
  bodyCap: number,
): number {
  const maxScroll = Math.max(0, entries.length - bodyCap)
  let next = Math.max(0, Math.min(scroll, maxScroll))
  if (cursor < next) {
    next = cursor > 0 && entries[cursor - 1]?.kind === 'section' ? cursor - 1 : cursor
  } else if (cursor >= next + bodyCap) {
    next = cursor - bodyCap + 1
  }
  return Math.max(0, Math.min(next, maxScroll))
}

function buildModalBox(
  modal: TuiModal,
  cols: number,
  rows: number,
  theme: CliTheme,
  locale: Locale,
): string {
  const tr = tFor(locale)
  const maxBoxWidth = Math.max(32, cols - 4)
  if (modal.kind === 'text') {
    const width = Math.min(maxBoxWidth, 68)
    const innerInputWidth = Math.max(16, width - 6)
    const rendered = renderLineWindow(modal.input, {
      placeholder: modal.placeholder,
      maxWidth: innerInputWidth,
      mask: modal.secret ? '•' : undefined,
      showCursor: true,
      theme,
    })
    const compact = rows <= 14
    const lines = [
      ...wrapWidth(modal.prompt, innerInputWidth),
      ...(compact ? [] : ['']),
      `${theme.rule('>')} ${rendered.text}`,
      ...(modal.error ? [...(compact ? [] : ['']), theme.error(`! ${modal.error}`)] : []),
      ...(compact ? [] : ['']),
      theme.muted(tr('tui.modal.textHint')),
    ]
    return renderBox({ title: modal.title, width, theme, sections: [{ lines }] })
  }

  if (modal.kind === 'confirm') {
    const { width, wrapped, choiceLines, bodyCap, needsScroll } = confirmMetrics(
      modal,
      cols,
      rows,
      theme,
      locale,
    )
    const maxScroll = Math.max(0, wrapped.length - bodyCap)
    const scroll = Math.max(0, Math.min(modal.scroll ?? 0, maxScroll))
    const visibleBody = needsScroll
      ? [
          ...wrapped.slice(scroll, scroll + bodyCap),
          theme.muted(
            tr('tui.modal.confirmScrollNote', {
              range: `${scroll + 1}-${Math.min(wrapped.length, scroll + bodyCap)}/${wrapped.length}`,
            }),
          ),
        ]
      : wrapped
    const sections = [
      ...(visibleBody.length ? [{ lines: visibleBody }] : []),
      { lines: choiceLines },
    ]
    return renderBox({ title: modal.title, width, theme, sections })
  }

  if (modal.kind === 'menu') {
    const { width, innerW, promptLines, bodyCap, compact } = menuMetrics(modal, cols, rows)
    const scroll = adjustMenuScroll(modal.entries, modal.cursor, modal.scroll, bodyCap)
    const slice = modal.entries.slice(scroll, scroll + bodyCap)
    const entryLines = slice.map((entry, idx) => {
      const realIdx = scroll + idx
      if (entry.kind === 'section') {
        const label = entry.danger ? theme.error(entry.label) : theme.muted(entry.label)
        return ` ${label}`
      }
      const active = realIdx === modal.cursor
      const ptr = active ? (entry.danger ? theme.error('›') : theme.bold('›')) : ' '
      const shortcutText = entry.shortcut ? `[${entry.shortcut}]` : ''
      const shortcutW = shortcutText ? displayWidth(shortcutText) + 2 : 0
      const textBudget = Math.max(8, innerW - 2 - shortcutW)
      const baseLabel = entry.danger
        ? active
          ? theme.bold(theme.error(entry.label))
          : theme.error(entry.label)
        : active
          ? theme.bold(entry.label)
          : entry.label
      const hintPart = entry.hint ? theme.muted(` · ${entry.hint}`) : ''
      const leftShown = truncateWidth(`${baseLabel}${hintPart}`, textBudget)
      if (!shortcutText) return `${ptr} ${leftShown}`
      const gap = Math.max(1, innerW - 2 - displayWidth(leftShown) - displayWidth(shortcutText))
      return `${ptr} ${leftShown}${' '.repeat(gap)}${theme.muted(shortcutText)}`
    })
    const scrollable = modal.entries.length > bodyCap
    const range = `${scroll + 1}-${Math.min(modal.entries.length, scroll + slice.length)}/${modal.entries.length}`
    const footerRaw = scrollable
      ? tr('tui.modal.menuScrollFooter', { range })
      : tr('tui.modal.menuFooter')
    const headLines = promptLines.length ? [...promptLines, ...(compact ? [] : [''])] : []
    return renderBox({
      title: modal.title,
      width,
      theme,
      sections: [
        { lines: [...headLines, ...entryLines] },
        { lines: [theme.muted(truncateWidth(footerRaw, innerW))] },
      ],
    })
  }

  if (modal.kind === 'multiselect') {
    const { width, promptLines, hintLines, maxOpts, compact } = multiselectMetrics(
      modal,
      cols,
      rows,
      locale,
    )
    const scroll = Math.max(0, Math.min(modal.scroll, Math.max(0, modal.options.length - maxOpts)))
    const slice = modal.options.slice(scroll, scroll + maxOpts)
    const selectedSet = new Set(modal.selected)
    const optLines = slice.map((opt, idx) => {
      const realIdx = scroll + idx
      const ptr = realIdx === modal.cursor ? theme.bold('›') : ' '
      const box = selectedSet.has(opt.value) ? theme.ok('[x]') : theme.muted('[ ]')
      const label = realIdx === modal.cursor ? theme.bold(opt.label) : opt.label
      const hint = opt.hint ? theme.muted(` (${opt.hint})`) : ''
      return `${ptr} ${box} ${label}${hint}`
    })
    const lines = [
      ...promptLines,
      ...(compact ? [] : ['']),
      ...optLines,
      ...(modal.error ? [...(compact ? [] : ['']), theme.error(`! ${modal.error}`)] : []),
      ...(compact ? [] : ['']),
      ...hintLines.map((line) => theme.muted(line)),
    ]
    return renderBox({ title: modal.title, width, theme, sections: [{ lines }] })
  }

  if (modal.kind === 'language') {
    const width = Math.min(maxBoxWidth, 56)
    const innerTextWidth = Math.max(16, width - 6)
    const compact = rows <= 14
    const optLines = modal.options.map((opt, idx) => {
      const active = idx === modal.cursor
      const ptr = active ? theme.bold('›') : ' '
      const mark = active
        ? theme.ok('●')
        : opt.value === modal.current
          ? theme.accent('•')
          : theme.muted('○')
      const label = active ? theme.bold(opt.label) : opt.label
      const hint = opt.hint ? theme.muted(` (${opt.hint})`) : ''
      return `${ptr} ${mark} ${label}${hint}`
    })
    const footerLines = wrapWidth(tr('tui.languageFooter'), innerTextWidth).map((line) =>
      theme.muted(line),
    )
    const lines = [
      modal.prompt,
      ...(compact ? [] : ['']),
      ...optLines,
      ...(compact ? [] : ['']),
      ...footerLines,
    ]
    return renderBox({ title: modal.title, width, theme, sections: [{ lines }] })
  }

  if (modal.kind === 'device-auth') {
    const cleanCode = plain(modal.userCode)
    const cleanUrl = plain(modal.verificationUrl)
    const spaced = spacedCode(cleanCode)
    const innerWidth = Math.max(12, displayWidth(spaced) + 4)
    const linkCopiedNote = modal.linkCopied ? theme.ok(tr('tui.deviceAuth.linkCopied')) : ''
    const openLine = tr('tui.deviceAuth.openInBrowserInline', {
      url: cleanUrl,
      copied: linkCopiedNote,
    })
    const statusTag = modal.codeCopied
      ? theme.ok(tr('tui.deviceAuth.codeCopied'))
      : theme.muted(tr('tui.deviceAuth.enterCode'))
    const footerLeft = `${theme.keycap('o', tr('tui.deviceAuth.keyOpen'))}  ${theme.keycap('c', tr('tui.deviceAuth.keyCopy'))}  ${theme.keycap('Esc', tr('tui.deviceAuth.keyCancel'))}`
    const clock = theme.muted(formatCountdown(modal.remainingSec))
    const width = Math.min(
      maxBoxWidth,
      Math.max(58, displayWidth(openLine) + 6, innerWidth + 24, displayWidth(footerLeft) + 14),
    )
    const contentW = Math.max(16, width - 4)
    const compact = rows <= 14
    const urlLines =
      displayWidth(openLine) <= contentW
        ? [openLine]
        : compact
          ? [truncateWidth(cleanUrl, contentW)]
          : wrapWidth(openLine, contentW)
    const codeBoxTop = `${theme.rule('┌')}${theme.rule('─'.repeat(innerWidth))}${theme.rule('┐')}`
    const codeBoxMidLeft = `${theme.rule('│')}  ${theme.bold(truncateWidth(spaced, innerWidth - 4))}  ${theme.rule('│')}`
    const codeBoxBot = `${theme.rule('└')}${theme.rule('─'.repeat(innerWidth))}${theme.rule('┘')}`
    const inlineStatus = displayWidth(`${codeBoxMidLeft}  ${statusTag}`) <= contentW
    const codeLines = compact
      ? [`${theme.bold(spaced)}  ${statusTag}`]
      : inlineStatus
        ? [codeBoxTop, `${codeBoxMidLeft}  ${statusTag}`, codeBoxBot]
        : [codeBoxTop, codeBoxMidLeft, codeBoxBot, statusTag]
    const inlineFooter = displayWidth(footerLeft) + 2 + displayWidth(clock) <= contentW
    const footerLines = inlineFooter
      ? [
          `${footerLeft}${' '.repeat(Math.max(2, contentW - displayWidth(footerLeft) - displayWidth(clock)))}${clock}`,
        ]
      : compact
        ? [truncateWidth(`[o] [c] [Esc]  ${clock}`, contentW)]
        : [
            ...wrapWidth(footerLeft, contentW),
            `${' '.repeat(Math.max(0, contentW - displayWidth(clock)))}${clock}`,
          ]
    const spacer = compact ? [] : ['']
    return renderBox({
      title: modal.title,
      width,
      theme,
      sections: [
        {
          lines: [...codeLines, ...spacer, ...urlLines, ...spacer, ...footerLines],
        },
      ],
    })
  }

  if (modal.kind === 'progress') {
    const width = Math.min(maxBoxWidth, 72)
    const lines: string[] = [modal.message]
    if (modal.code) {
      lines.push('', tr('tui.modal.setupCodeLine', { code: theme.bold(plain(modal.code)) }))
    }
    for (const extra of modal.lines) {
      lines.push(...wrapWidth(extra, width - 6))
    }
    const hints: string[] = []
    if (modal.openUrl) hints.push(theme.keycap('o', tr('tui.modal.keyOpenBrowser')))
    if (modal.code) hints.push(theme.keycap('y', tr('tui.modal.keyCopySetupCode')))
    if (modal.cancellable) hints.push(theme.keycap('Esc', tr('tui.modal.keyAbortWait')))
    if (hints.length) lines.push('', hints.join('  '))
    return renderBox({ title: modal.title, width, theme, sections: [{ lines }] })
  }

  if (modal.kind === 'onboarding') {
    const width = Math.min(maxBoxWidth, 68)
    const innerTextWidth = Math.max(16, width - 6)
    const maxInner = Math.max(4, rows - 2)
    const promptLines = wrapWidth(modal.prompt, innerTextWidth)
    const rawEnvHintLines = modal.hint ? wrapWidth(`! ${modal.hint}`, innerTextWidth) : []
    const envHintLines = rawEnvHintLines.map((line) => theme.warn(line))
    const optLines = modal.options.map((opt, idx) => {
      const active = idx === modal.cursor
      const ptr = active ? theme.bold('›') : ' '
      const mark = active ? theme.ok('●') : theme.muted('○')
      const label = active ? theme.bold(opt.label) : opt.label
      const hint = opt.hint ? theme.muted(` (${opt.hint})`) : ''
      return `${ptr} ${mark} ${label}${hint}`
    })
    const footerLines = wrapWidth(tr('tui.modal.onboardingFooter'), innerTextWidth).map((line) =>
      theme.muted(line),
    )
    const normalLines = [...promptLines, ...envHintLines, '', ...optLines, '', ...footerLines]
    if (rows > 14 && normalLines.length <= maxInner) {
      return renderBox({ title: modal.title, width, theme, sections: [{ lines: normalLines }] })
    }

    // 矮屏紧凑布局：省略空行并改用单行操作条，避免底部 Esc 跳过被裁掉
    const shortFooter = tr('tui.modal.onboardingFooterCompact')
    const compactFooterText =
      displayWidth(shortFooter) <= innerTextWidth
        ? shortFooter
        : truncateWidth(tr('tui.modal.onboardingFooterTiny'), innerTextWidth)
    const compactFooter = theme.muted(compactFooterText)
    const headerCap = Math.max(1, maxInner - optLines.length - 1)
    let keptPrompt = promptLines
    let keptHint = rawEnvHintLines
    if (keptPrompt.length + keptHint.length > headerCap) {
      if (keptHint.length > 0 && headerCap >= 2) {
        const promptLimit = Math.max(1, headerCap - Math.min(keptHint.length, headerCap - 1))
        if (keptPrompt.length > promptLimit) {
          keptPrompt = [
            ...keptPrompt.slice(0, promptLimit - 1),
            truncateWidth(`${keptPrompt[promptLimit - 1]}…`, innerTextWidth),
          ]
        }
        const hintLimit = Math.max(1, headerCap - keptPrompt.length)
        if (keptHint.length > hintLimit) {
          keptHint = [
            ...keptHint.slice(0, hintLimit - 1),
            truncateWidth(`${keptHint[hintLimit - 1]}…`, innerTextWidth),
          ]
        }
      } else {
        keptHint = []
        if (keptPrompt.length > headerCap) {
          keptPrompt = [
            ...keptPrompt.slice(0, headerCap - 1),
            truncateWidth(`${keptPrompt[headerCap - 1]}…`, innerTextWidth),
          ]
        }
      }
    }
    const compactLines = [
      ...keptPrompt,
      ...keptHint.map((line) => theme.warn(line)),
      ...optLines,
      compactFooter,
    ]
    return renderBox({ title: modal.title, width, theme, sections: [{ lines: compactLines }] })
  }

  // help / report（动态算高防矮屏裁切）
  const maxWidth = modal.kind === 'report' ? Math.min(maxBoxWidth, 92) : Math.min(maxBoxWidth, 76)
  const outerMargin = rows <= 14 ? 0 : 4
  const maxLines = Math.max(3, rows - outerMargin - 2)
  const wrapped: string[] = []
  for (const line of modal.lines) {
    wrapped.push(...(line ? wrapWidth(line, Math.max(16, maxWidth - 6)) : ['']))
  }
  const needsScroll = modal.kind === 'report' || wrapped.length > maxLines
  if (!needsScroll) {
    return renderBox({
      title: modal.title,
      width: maxWidth,
      theme,
      sections: [{ lines: wrapped }],
    })
  }
  const bodyCap = Math.max(1, maxLines - 2)
  const maxScroll = Math.max(0, wrapped.length - bodyCap)
  const scroll = Math.max(0, Math.min(modal.scroll ?? 0, maxScroll))
  const visibleSlice = wrapped.slice(scroll, scroll + bodyCap)
  const rangeText = `${scroll + 1}-${Math.min(wrapped.length, scroll + visibleSlice.length)}/${wrapped.length}`
  const footerHint = tr('tui.modal.scrollFooter', { range: rangeText })
  return renderBox({
    title: modal.title,
    width: maxWidth,
    theme,
    sections: [
      { lines: visibleSlice },
      { lines: [theme.muted(truncateWidth(footerHint, Math.max(16, maxWidth - 6)))] },
    ],
  })
}

function overlayModal(
  baseLines: string[],
  modal: TuiModal,
  cols: number,
  rows: number,
  theme: CliTheme,
  locale: Locale,
): string[] {
  const boxLines = buildModalBox(modal, cols, rows, theme, locale).split('\n')
  const clippedBox =
    boxLines.length <= rows ? boxLines : [...boxLines.slice(0, rows - 1), boxLines.at(-1)!]
  const boxHeight = clippedBox.length
  const boxWidth = displayWidth(clippedBox[0] ?? '')
  const topRow = Math.max(0, Math.floor((rows - boxHeight) / 2))
  const leftCol = Math.max(0, Math.floor((cols - boxWidth) / 2))

  const out = [...baseLines]
  for (let i = 0; i < clippedBox.length; i++) {
    const r = topRow + i
    if (r >= rows) break
    const plainBg = stripAnsi(out[r] ?? '')
    const leftBg = slicePlainColumns(plainBg, 0, leftCol)
    const rightBg = slicePlainColumns(plainBg, leftCol + boxWidth, cols)
    const modalLine = theme.color ? theme.modalSurface(clippedBox[i]) : clippedBox[i]
    out[r] = `${theme.muted(leftBg)}${modalLine}${theme.muted(rightBg)}`
  }
  return out
}

export function renderTuiFrame(
  state: TuiState,
  cols: number,
  rows: number,
  theme: CliTheme = createTheme({ color: true }),
  locale: Locale = state.locale ?? getLocale(),
): string[] {
  const { entries, uninstalledCount } = buildListDisplayEntries(state)
  const layout = computeLayout(
    cols,
    rows,
    entries.length,
    uninstalledCount > 0,
    Boolean(state.multiSelect),
  )
  const [top0, top1] = renderTopBar(state, layout.cols, theme, locale, layout.splitCol)
  const [bot0, bot1] = renderBottomBar(state, layout.cols, theme, locale, layout.splitCol)

  const bodyLines: string[] = []
  if (layout.wide) {
    const leftPane = renderClientList(state, layout.leftWidth, layout.bodyRows, theme, locale)
    const rightPane = renderClientDetail(state, layout.rightWidth, layout.bodyRows, theme, locale)
    const sep = theme.hairline(' │ ')
    const cross = theme.hairline('─┼─')
    for (let i = 0; i < layout.bodyRows; i++) {
      bodyLines.push(
        `${fitWidth(leftPane[i] ?? '', layout.leftWidth)}${i === 1 ? cross : sep}${fitWidth(rightPane[i] ?? '', layout.rightWidth)}`,
      )
    }
  } else {
    bodyLines.push(...renderClientList(state, layout.cols, layout.listHeight, theme, locale))
    bodyLines.push(theme.hairline('─'.repeat(layout.cols)))
    bodyLines.push(...renderClientDetail(state, layout.cols, layout.detailHeight, theme, locale))
  }

  const base = [top0, top1, ...bodyLines.slice(0, layout.bodyRows), bot0, bot1]
  while (base.length < layout.rows) base.push(' '.repeat(layout.cols))
  return state.modal
    ? overlayModal(base, state.modal, layout.cols, layout.rows, theme, locale)
    : base
}

type KeypressInput = Reader & {
  isRaw?: boolean
}

export async function runTui({
  env = process.env,
  cwd = process.cwd(),
  stdin = process.stdin,
  out = process.stdout,
  locale,
  deps: customDeps = {},
  viewport: customViewport,
}: {
  env?: Env
  cwd?: string
  stdin?: Reader
  out?: ScreenStream
  locale?: Locale
  deps?: Partial<TuiDeps>
  viewport?: ViewportScreen
} = {}): Promise<number> {
  const deps: TuiDeps = {
    ...DEFAULT_DEPS,
    ...customDeps,
    local: { ...DEFAULT_DEPS.local, ...customDeps.local },
  }
  const viewport = customViewport ?? createViewport(out)
  const theme = createTheme({ stream: out, env })

  const baseEnv = env
  let activeLocale: Locale = locale ?? (env === process.env ? getLocale() : resolveCliLocale(env))
  let activeEnv: Env = locale !== undefined ? { ...baseEnv, KIOKU_LANG: activeLocale } : baseEnv
  const tr = () => tFor(activeLocale)

  const state: TuiState = {
    version: CLI_VERSION,
    locale: activeLocale,
    url: null,
    server: null,
    serverEnvHint: serverEnvHint(activeEnv, activeLocale),
    platforms: [],
    selectedId: '',
    showUninstalled: false,
    multiSelect: false,
    checkedIds: [],
    updateCheck: null,
    listScroll: 0,
    detailScroll: 0,
    spinnerFrame: 0,
    busyLabel: null,
    toast: null,
    resultsById: {},
    pendingById: {},
    modal: null,
  }

  let settled = false
  let scanGen = 0
  let busy = false
  let initialScanDone = false
  let onboardingPrompted = false
  let modalHandler: ((str: string, key: LineInputKey) => void) | null = null
  let spinTimer: ReturnType<typeof setInterval> | null = null
  let autoUpdateAbort: AbortController | null = null

  const syncSpinner = () => {
    const active =
      !settled &&
      Boolean(
        state.busyLabel ||
        state.server?.checking ||
        state.updateCheck?.checking ||
        state.platforms.some((row) => row.checking),
      )
    if (active && !spinTimer) {
      spinTimer = setInterval(() => {
        state.spinnerFrame = (state.spinnerFrame + 1) % SPINNER_FRAMES.length
        paint()
      }, 140)
      spinTimer.unref?.()
    } else if (!active && spinTimer) {
      clearInterval(spinTimer)
      spinTimer = null
    }
  }

  const paint = () => {
    if (settled) return
    syncSpinner()
    viewport.paint(renderTuiFrame(state, viewport.cols, viewport.rows, theme, activeLocale))
  }

  const setToast = (kind: TuiToast['kind'], text: string) => {
    state.toast = { kind, text }
    paint()
  }

  const currentDistTags = (): { latest?: string | null; edge?: string | null } | null => {
    const upd = state.updateCheck
    if (!upd || (!upd.latest && !upd.edge)) return null
    return { latest: upd.latest, edge: upd.edge }
  }

  const syncSelected = () => {
    const { visible } = visiblePlatformRows(state)
    const visibleIds = new Set(visible.map((row) => row.id))
    if (state.checkedIds?.length) {
      state.checkedIds = state.checkedIds.filter((id) => visibleIds.has(id))
    }
    if (!visible.length) {
      state.selectedId = ''
      return
    }
    if (!visibleIds.has(state.selectedId)) {
      state.selectedId = visible[0].id
      state.detailScroll = 0
    }
  }

  const refreshAll = async () => {
    const gen = ++scanGen
    const scanEnv = activeEnv
    const scanLocale = activeLocale
    if (!state.url) {
      const found = await deps.defaultServerUrl(scanEnv)
      if (gen !== scanGen) return
      if (!state.url) state.url = found
    }
    if (gen !== scanGen) return

    const url = state.url
    state.serverEnvHint = url ? null : serverEnvHint(scanEnv, scanLocale)
    state.server = url ? { url, reachable: false, problem: null, checking: true } : null

    const ids = Object.keys(PLATFORMS)
    const [locals, cached] = await Promise.all([
      Promise.all(ids.map((id) => deps.scanLocalPlatform(id, { env: scanEnv, cwd, url }))),
      deps.readUpdateCache(scanEnv).catch(() => null),
    ])
    if (gen !== scanGen) return

    if (cached && (cached.checkedAt || cached.latest || cached.edge)) {
      state.updateCheck = {
        checkedAt: cached.checkedAt ?? null,
        latest: cached.latest ?? null,
        edge: cached.edge ?? null,
        checking: false,
      }
    }
    const distTags = currentDistTags()
    state.platforms = locals.map(({ row }) => {
      const withUpdate = applyUpdateCacheToRow(row, distTags, state.version)
      return state.pendingById[row.id]
        ? { ...withUpdate, pending: state.pendingById[row.id] }
        : withUpdate
    })
    initialScanDone = true
    syncSelected()
    paint()

    if (
      !onboardingPrompted &&
      state.url === null &&
      !state.platforms.some((row) => row.connection === 'broken') &&
      !state.modal &&
      !busy &&
      !settled
    ) {
      onboardingPrompted = true
      void actionOnboarding()
    }

    const tasks: Promise<void>[] = []
    if (url) {
      tasks.push(
        deps.serverHealth(url, scanLocale).then((health) => {
          if (gen !== scanGen) return
          state.server = { url, ...health }
          paint()
        }),
      )
    }

    const probeCache = new Map<string, Promise<ServerProbe>>()
    for (const { row, config } of locals) {
      if (!config) continue
      tasks.push(
        deps
          .verifyPlatformRemote(row, config, { env: scanEnv, locale: scanLocale, probeCache })
          .then((verified) => {
            if (gen !== scanGen) return
            const idx = state.platforms.findIndex((p) => p.id === row.id)
            if (idx >= 0) {
              const withUpdate = applyUpdateCacheToRow(verified, currentDistTags(), state.version)
              state.platforms[idx] = state.pendingById[row.id]
                ? { ...withUpdate, pending: state.pendingById[row.id] }
                : withUpdate
              paint()
            }
          }),
      )
    }

    if (deps.shouldAutoCheckUpdates(scanEnv)) {
      autoUpdateAbort?.abort()
      const controller = new AbortController()
      autoUpdateAbort = controller
      state.updateCheck = {
        checkedAt: state.updateCheck?.checkedAt ?? null,
        latest: state.updateCheck?.latest ?? null,
        edge: state.updateCheck?.edge ?? null,
        checking: true,
      }
      paint()
      // 后台非阻塞检查更新，避免拖住 refreshAll 或阻塞键盘交互
      void deps
        .checkUpdates({ env: scanEnv, force: false, signal: controller.signal })
        .then((res) => {
          if (settled || gen !== scanGen) return
          state.updateCheck = {
            checkedAt: res.checkedAt,
            latest: res.latest,
            edge: res.edge,
            ...(res.error ? { error: res.error } : {}),
            checking: false,
          }
          const nextTags = currentDistTags()
          state.platforms = state.platforms.map((row) =>
            applyUpdateCacheToRow(row, nextTags, state.version),
          )
          paint()
        })
        .catch(() => {
          if (settled || gen !== scanGen) return
          if (state.updateCheck) state.updateCheck = { ...state.updateCheck, checking: false }
          paint()
        })
    }

    await Promise.all(tasks)
  }

  const openTextModal = ({
    title,
    prompt,
    placeholder,
    initialValue = '',
    secret = false,
    validate,
  }: {
    title: string
    prompt: string
    placeholder?: string
    initialValue?: string
    secret?: boolean
    validate?: (value: string) => string | undefined
  }): Promise<string | null> =>
    new Promise((resolve) => {
      const modal: TuiModal = {
        kind: 'text',
        title,
        prompt,
        placeholder,
        secret,
        input: createLineInput(initialValue),
      }
      state.modal = modal
      paint()
      modalHandler = (str, key) => {
        const res = stepLineInput(modal.input, str, key)
        modal.input = res.state
        if (res.outcome === 'cancel') {
          modalHandler = null
          state.modal = null
          paint()
          resolve(null)
          return
        }
        if (res.outcome === 'submit') {
          const val = lineInputValue(modal.input)
          const problem = validate?.(val)
          if (problem) {
            modal.error = problem
            paint()
            return
          }
          modalHandler = null
          state.modal = null
          paint()
          resolve(val)
          return
        }
        modal.error = undefined
        paint()
      }
    })

  const openConfirmModal = ({
    title,
    lines,
    question,
    yesLabel = tr()('tui.modal.defaultYes'),
    noLabel = tr()('tui.modal.defaultNo'),
    initialValue,
    danger = false,
  }: {
    title: string
    lines: string[]
    question: string
    yesLabel?: string
    noLabel?: string
    initialValue?: boolean
    danger?: boolean
  }): Promise<boolean> =>
    new Promise((resolve) => {
      const modal: Extract<TuiModal, { kind: 'confirm' }> = {
        kind: 'confirm',
        title,
        lines,
        question,
        yesLabel,
        noLabel,
        value: initialValue ?? !danger,
        danger,
        scroll: 0,
      }
      state.modal = modal
      paint()
      const finish = (ok: boolean) => {
        modalHandler = null
        state.modal = null
        paint()
        resolve(ok)
      }
      modalHandler = (str, key) => {
        if (key.name === 'escape' || (key.ctrl && (key.name === 'c' || key.name === 'd'))) {
          finish(false)
          return
        }
        if (
          key.name === 'up' ||
          str === 'k' ||
          key.name === 'down' ||
          str === 'j' ||
          key.name === 'pageup' ||
          str === '[' ||
          key.name === 'pagedown' ||
          str === ']'
        ) {
          const { wrapped, bodyCap, needsScroll } = confirmMetrics(
            modal,
            viewport.cols,
            viewport.rows,
            theme,
            activeLocale,
          )
          if (needsScroll) {
            const maxScroll = Math.max(0, wrapped.length - bodyCap)
            const cur = Math.max(0, Math.min(modal.scroll ?? 0, maxScroll))
            if (key.name === 'up' || str === 'k') modal.scroll = Math.max(0, cur - 1)
            else if (key.name === 'down' || str === 'j') modal.scroll = Math.min(maxScroll, cur + 1)
            else if (key.name === 'pageup' || str === '[') modal.scroll = Math.max(0, cur - bodyCap)
            else modal.scroll = Math.min(maxScroll, cur + bodyCap)
            paint()
          }
          return
        }
        if (key.name === 'left' || key.name === 'right' || key.name === 'tab' || str === ' ') {
          modal.value = !modal.value
          paint()
        } else if (str === 'y' || str === 'Y') finish(true)
        else if (str === 'n' || str === 'N') finish(false)
        else if (key.name === 'return' || key.name === 'enter') finish(modal.value)
      }
    })

  const openMenuModal = ({
    title,
    prompt,
    entries,
  }: {
    title: string
    prompt?: string
    entries: TuiMenuEntry[]
  }): Promise<string | null> => {
    const firstIdx = entries.findIndex((entry) => entry.kind === 'item')
    if (firstIdx < 0) return Promise.resolve(null)
    return new Promise((resolve) => {
      const modal: Extract<TuiModal, { kind: 'menu' }> = {
        kind: 'menu',
        title,
        ...(prompt ? { prompt } : {}),
        entries,
        cursor: firstIdx,
        scroll: 0,
      }
      state.modal = modal
      paint()
      const finish = (value: string | null) => {
        modalHandler = null
        state.modal = null
        paint()
        resolve(value)
      }
      modalHandler = (str, key) => {
        if (key.name === 'escape' || (key.ctrl && (key.name === 'c' || key.name === 'd'))) {
          finish(null)
          return
        }
        const { bodyCap } = menuMetrics(modal, viewport.cols, viewport.rows)
        if (key.name === 'up' || str === 'k') {
          modal.cursor = nextSelectableMenuIndex(entries, modal.cursor, -1)
          modal.scroll = adjustMenuScroll(entries, modal.cursor, modal.scroll, bodyCap)
          paint()
        } else if (key.name === 'down' || str === 'j') {
          modal.cursor = nextSelectableMenuIndex(entries, modal.cursor, 1)
          modal.scroll = adjustMenuScroll(entries, modal.cursor, modal.scroll, bodyCap)
          paint()
        } else if (key.name === 'pageup' || str === '[') {
          let target = Math.max(0, modal.cursor - bodyCap)
          while (target < entries.length && entries[target]?.kind !== 'item') target++
          if (entries[target]?.kind === 'item') modal.cursor = target
          modal.scroll = adjustMenuScroll(entries, modal.cursor, modal.scroll, bodyCap)
          paint()
        } else if (key.name === 'pagedown' || str === ']') {
          let target = Math.min(entries.length - 1, modal.cursor + bodyCap)
          while (target >= 0 && entries[target]?.kind !== 'item') target--
          if (entries[target]?.kind === 'item') modal.cursor = target
          modal.scroll = adjustMenuScroll(entries, modal.cursor, modal.scroll, bodyCap)
          paint()
        } else if (key.name === 'return' || key.name === 'enter') {
          const picked = entries[modal.cursor]
          if (picked?.kind === 'item') finish(picked.value)
        }
      }
    })
  }

  const openMultiselectModal = ({
    title,
    prompt,
    options,
    initialValues = [],
    required = true,
  }: {
    title: string
    prompt: string
    options: Array<{ value: string; label: string; hint?: string }>
    initialValues?: string[]
    required?: boolean
  }): Promise<string[] | null> => {
    if (!options.length) return Promise.resolve([])
    return new Promise((resolve) => {
      const selected = new Set(initialValues)
      const modal: Extract<TuiModal, { kind: 'multiselect' }> = {
        kind: 'multiselect',
        title,
        prompt,
        options,
        selected: [...selected],
        cursor: 0,
        scroll: 0,
      }
      state.modal = modal
      paint()
      const finish = (vals: string[] | null) => {
        modalHandler = null
        state.modal = null
        paint()
        resolve(vals)
      }
      modalHandler = (str, key) => {
        if (key.name === 'escape' || (key.ctrl && (key.name === 'c' || key.name === 'd'))) {
          finish(null)
          return
        }
        if (key.name === 'up' || str === 'k') {
          modal.cursor = (modal.cursor - 1 + options.length) % options.length
          const { maxOpts } = multiselectMetrics(modal, viewport.cols, viewport.rows, activeLocale)
          if (modal.cursor < modal.scroll) modal.scroll = modal.cursor
          else if (modal.cursor >= modal.scroll + maxOpts) modal.scroll = modal.cursor - maxOpts + 1
          paint()
        } else if (key.name === 'down' || str === 'j') {
          modal.cursor = (modal.cursor + 1) % options.length
          const { maxOpts } = multiselectMetrics(modal, viewport.cols, viewport.rows, activeLocale)
          if (modal.cursor < modal.scroll) modal.scroll = modal.cursor
          else if (modal.cursor >= modal.scroll + maxOpts) modal.scroll = modal.cursor - maxOpts + 1
          paint()
        } else if (key.name === 'space' || str === ' ') {
          const val = options[modal.cursor].value
          if (selected.has(val)) selected.delete(val)
          else selected.add(val)
          modal.selected = [...selected]
          modal.error = undefined
          paint()
        } else if (str === 'a') {
          if (selected.size === options.length) selected.clear()
          else options.forEach((opt) => selected.add(opt.value))
          modal.selected = [...selected]
          modal.error = undefined
          paint()
        } else if (key.name === 'return' || key.name === 'enter') {
          if (required && selected.size === 0) {
            modal.error = tr()('tui.prompts.selectAtLeastOne')
            paint()
            return
          }
          finish(options.filter((o) => selected.has(o.value)).map((o) => o.value))
        }
      }
    })
  }

  const openLanguageModal = (): Promise<LocalePreference | null> =>
    new Promise((resolve) => {
      const currentPref: LocalePreference = deps.readLocalePreferenceSync(baseEnv) ?? 'auto'
      const autoResolved = detectLocale(baseEnv, { flag: 'auto' })
      const options: Array<{ value: LocalePreference; label: string; hint?: string }> = [
        {
          value: 'zh-CN',
          label: LOCALE_NATIVE_NAMES['zh-CN'],
          ...(currentPref === 'zh-CN' ? { hint: tr()('tui.languageCurrent') } : {}),
        },
        {
          value: 'zh-TW',
          label: LOCALE_NATIVE_NAMES['zh-TW'],
          ...(currentPref === 'zh-TW' ? { hint: tr()('tui.languageCurrent') } : {}),
        },
        {
          value: 'en',
          label: LOCALE_NATIVE_NAMES.en,
          ...(currentPref === 'en' ? { hint: tr()('tui.languageCurrent') } : {}),
        },
        {
          value: 'auto',
          label: tr()('common.auto'),
          hint:
            currentPref === 'auto'
              ? tr()('tui.languageCurrentAuto', { name: LOCALE_NATIVE_NAMES[autoResolved] })
              : tr()('tui.languageAutoDetected', { name: LOCALE_NATIVE_NAMES[autoResolved] }),
        },
      ]
      const initialIdx = Math.max(
        0,
        options.findIndex((item) => item.value === currentPref),
      )
      const modal: Extract<TuiModal, { kind: 'language' }> = {
        kind: 'language',
        title: tr()('tui.languageLabel'),
        prompt: tr()('tui.languagePrompt'),
        options,
        current: currentPref,
        cursor: initialIdx,
      }
      state.modal = modal
      paint()
      const finish = (picked: LocalePreference | null) => {
        modalHandler = null
        state.modal = null
        paint()
        resolve(picked)
      }
      modalHandler = (str, key) => {
        if (key.name === 'escape' || (key.ctrl && (key.name === 'c' || key.name === 'd'))) {
          finish(null)
          return
        }
        if (key.name === 'up' || str === 'k') {
          modal.cursor = (modal.cursor - 1 + options.length) % options.length
          paint()
        } else if (key.name === 'down' || str === 'j') {
          modal.cursor = (modal.cursor + 1) % options.length
          paint()
        } else if (key.name === 'return' || key.name === 'enter') {
          finish(options[modal.cursor].value)
        }
      }
    })

  const wrappedModalLines = (rawLines: string[], capWidth: number): string[] => {
    const outLines: string[] = []
    const textWidth = Math.max(16, capWidth - 6)
    for (const line of rawLines) {
      outLines.push(...(line ? wrapWidth(line, textWidth) : ['']))
    }
    return outLines
  }

  const openReportModal = (title: string, lines: string[]): Promise<void> =>
    new Promise((resolve) => {
      const modal: Extract<TuiModal, { kind: 'report' }> = {
        kind: 'report',
        title,
        lines,
        scroll: 0,
      }
      state.modal = modal
      paint()
      modalHandler = (str, key) => {
        const boxW = Math.min(Math.max(32, viewport.cols - 4), 92)
        const outerMargin = viewport.rows <= 14 ? 0 : 4
        const maxLines = Math.max(3, viewport.rows - outerMargin - 2)
        const bodyCap = Math.max(1, maxLines - 2)
        const total = wrappedModalLines(modal.lines, boxW).length
        const maxScroll = Math.max(0, total - bodyCap)
        if (key.name === 'up' || str === 'k') {
          modal.scroll = Math.max(0, Math.min(modal.scroll, maxScroll) - 1)
          paint()
        } else if (key.name === 'down' || str === 'j') {
          modal.scroll = Math.min(maxScroll, modal.scroll + 1)
          paint()
        } else if (key.name === 'pageup' || str === '[') {
          modal.scroll = Math.max(0, Math.min(modal.scroll, maxScroll) - bodyCap)
          paint()
        } else if (key.name === 'pagedown' || str === ']') {
          modal.scroll = Math.min(maxScroll, modal.scroll + bodyCap)
          paint()
        } else if (
          key.name === 'escape' ||
          key.name === 'return' ||
          key.name === 'enter' ||
          str === 'q' ||
          str === ' ' ||
          (key.ctrl && (key.name === 'c' || key.name === 'd'))
        ) {
          modalHandler = null
          state.modal = null
          paint()
          resolve()
        }
      }
    })

  const openHelpModal = (): Promise<void> =>
    new Promise((resolve) => {
      const modal: Extract<TuiModal, { kind: 'help' }> = {
        kind: 'help',
        title: tr()('tui.help.title'),
        scroll: 0,
        lines: [
          tr()('tui.help.sectionKeys'),
          tr()('tui.help.lineNav'),
          tr()('tui.help.lineEnter'),
          tr()('tui.help.lineMulti'),
          tr()('tui.help.lineMenu'),
          tr()('tui.help.lineCopy'),
          tr()('tui.help.lineCheckUpdate'),
          tr()('tui.help.lineMigrate'),
          tr()('tui.help.linePlugin'),
          tr()('tui.help.lineDoctor'),
          tr()('tui.help.lineImport'),
          tr()('tui.help.lineClean'),
          tr()('tui.help.lineServerLocal'),
          tr()('tui.help.lineOpen'),
          tr()('tui.help.lineTabScroll'),
          tr()('tui.help.lineLang'),
          tr()('tui.help.lineEsc'),
          '',
          tr()('tui.help.sectionScope'),
          tr()('tui.help.scopeLine1'),
          tr()('tui.help.scopeLine2'),
          '',
          tr()('tui.help.closeHint'),
        ],
      }
      state.modal = modal
      paint()
      modalHandler = (str, key) => {
        const boxW = Math.min(Math.max(32, viewport.cols - 4), 76)
        const outerMargin = viewport.rows <= 14 ? 0 : 4
        const maxLines = Math.max(3, viewport.rows - outerMargin - 2)
        const total = wrappedModalLines(modal.lines, boxW).length
        const needsScroll = total > maxLines
        if (needsScroll) {
          const bodyCap = Math.max(1, maxLines - 2)
          const maxScroll = Math.max(0, total - bodyCap)
          const cur = Math.max(0, Math.min(modal.scroll ?? 0, maxScroll))
          if (key.name === 'up' || str === 'k') {
            modal.scroll = Math.max(0, cur - 1)
            paint()
            return
          }
          if (key.name === 'down' || str === 'j') {
            modal.scroll = Math.min(maxScroll, cur + 1)
            paint()
            return
          }
          if (key.name === 'pageup' || str === '[') {
            modal.scroll = Math.max(0, cur - bodyCap)
            paint()
            return
          }
          if (key.name === 'pagedown' || str === ']') {
            modal.scroll = Math.min(maxScroll, cur + bodyCap)
            paint()
            return
          }
        }
        modalHandler = null
        state.modal = null
        paint()
        resolve()
      }
    })

  const tuiAuthPrompt: DeviceAuthPrompt = async ({
    userCode,
    verificationUrl,
    expiresIn,
    open,
    browser,
    onCancel,
  }): Promise<DeviceWaitHandle> => {
    const cleanCode = plain(userCode)
    const cleanUrl = plain(verificationUrl)
    const modal: TuiModal = {
      kind: 'device-auth',
      title: tr()('tui.deviceAuth.title'),
      userCode: cleanCode,
      verificationUrl: cleanUrl,
      remainingSec: expiresIn,
      codeCopied: false,
      linkCopied: false,
    }
    state.modal = modal
    paint()
    if (browser) open(cleanUrl)
    void deps.copy(cleanCode, { out, env: activeEnv }).then((res) => {
      if (res.ok && state.modal === modal) {
        modal.codeCopied = true
        paint()
      }
    })
    const timer = setInterval(() => {
      if (state.modal !== modal) return
      modal.remainingSec = Math.max(0, modal.remainingSec - 1)
      paint()
    }, 1000)
    timer.unref?.()

    let closed = false
    modalHandler = (str, key) => {
      if (closed) return
      if (key.name === 'escape' || (key.ctrl && (key.name === 'c' || key.name === 'd'))) {
        onCancel()
        return
      }
      if (str === 'o' || str === 'O') {
        open(cleanUrl)
        return
      }
      if (str === 'c' || str === 'C') {
        void deps.copy(cleanUrl, { out, env: activeEnv }).then((res) => {
          if (res.ok && !closed && state.modal === modal) {
            modal.linkCopied = true
            paint()
          }
        })
      }
    }

    return {
      stop(finalMessage?: string) {
        if (closed) return
        closed = true
        clearInterval(timer)
        modalHandler = null
        if (state.modal === modal) state.modal = null
        if (finalMessage) setToast('ok', finalMessage)
        else paint()
      },
    }
  }

  const runProgress = async <T>(
    opts: {
      title: string
      message: string
      lines?: string[]
      code?: string | null
      openUrl?: string
      cancellable?: boolean
    },
    task: (ctl: {
      signal: AbortSignal
      update: (msg: string, lines?: string[]) => void
    }) => Promise<T>,
  ): Promise<T> => {
    const controller = new AbortController()
    const modal: TuiModal = {
      kind: 'progress',
      title: opts.title,
      message: opts.message,
      lines: opts.lines ?? [],
      code: opts.code,
      openUrl: opts.openUrl,
      cancellable: opts.cancellable ?? true,
    }
    state.modal = modal
    paint()
    modalHandler = (str, key) => {
      if (key.name === 'escape' || (key.ctrl && (key.name === 'c' || key.name === 'd'))) {
        if (modal.cancellable) controller.abort()
        return
      }
      if ((str === 'o' || str === 'O') && modal.openUrl) {
        deps.open(modal.openUrl)
        return
      }
      if ((str === 'y' || str === 'Y') && modal.code) {
        void deps.copy(modal.code, { out, env: activeEnv }).then((res) => {
          if (res.ok) setToast('ok', tr()('tui.action.copiedSetupCode'))
        })
      }
    }
    try {
      return await task({
        signal: controller.signal,
        update(msg, lines) {
          if (state.modal !== modal) return
          modal.message = msg
          if (lines !== undefined) modal.lines = lines
          paint()
        },
      })
    } finally {
      modalHandler = null
      if (state.modal === modal) state.modal = null
      paint()
    }
  }

  const connectIds = async (ids: string[], { reauth = false }: { reauth?: boolean } = {}) => {
    if (!ids.length || !state.url) return
    const rows = ids
      .map((id) => state.platforms.find((p) => p.id === id))
      .filter((r): r is PlatformRow => Boolean(r))
    if (!rows.length) return

    const plan = rows.map((row) => {
      const memory = row.memory === 'none' ? '' : tr()('tui.wizard.planDisableMemory')
      const conflicts = row.conflicts?.filter((c) => c.removable) ?? []
      const clean = conflicts.length
        ? tr()('tui.wizard.planCleanConflicts', {
            tools: conflictToolsText(conflicts, activeLocale),
          })
        : ''
      const moved =
        row.otherServer && row.url
          ? tr()('tui.wizard.planMovedFrom', { url: shownUrl(row.url) })
          : ''
      return tr()('tui.connect.planClientLine', {
        name: PLATFORMS[row.id].name,
        memory,
        clean,
        moved,
      })
    })

    const ok = await openConfirmModal({
      title: reauth ? tr()('tui.connect.reauthTitle') : tr()('tui.connect.planTitle'),
      lines: [
        tr()('tui.wizard.planServerLine', { url: shownUrl(state.url) }),
        ...plan,
        '',
        tr()('tui.wizard.planBrowserNote'),
      ],
      question: tr()('tui.connect.confirmQuestion'),
    })
    if (!ok) return

    state.busyLabel = tr()('tui.connect.busy')
    paint()
    try {
      const logBuf = bufferOut()
      const readyIds: string[] = []
      const preFailed: Array<{ id: string; status: 'failed'; reason: string }> = []
      for (const row of rows) {
        const conflicts = row.conflicts?.filter((c) => c.removable) ?? []
        if (!conflicts.length) {
          readyIds.push(row.id)
          continue
        }
        const cleanRes = await deps.removeConflicts(conflicts, {
          env: activeEnv,
          cwd,
          out: logBuf,
        })
        if (cleanRes.some((r) => !r.ok)) {
          preFailed.push({
            id: row.id,
            status: 'failed',
            reason: tr()('tui.wizard.cleanPartialFail'),
          })
        } else {
          readyIds.push(row.id)
        }
      }

      const results = readyIds.length
        ? await deps.connectPlatforms(
            { url: state.url, ids: readyIds },
            { env: activeEnv, out: logBuf, cwd, authPrompt: tuiAuthPrompt },
          )
        : []
      const allResults = [...preFailed, ...results]
      const done = allResults.filter((item) => item.status === 'connected').map((item) => item.id)

      if (!done.length) {
        const msgLines = resultsText(allResults, activeLocale).split('\n').filter(Boolean)
        for (const id of ids) {
          state.resultsById[id] = { title: tr()('tui.connect.incompleteTitle'), lines: msgLines }
          delete state.pendingById[id]
        }
        setToast('warn', tr()('tui.connect.noneCompleted'))
        await refreshAll()
        return
      }

      for (const id of done) {
        delete state.pendingById[id]
        state.busyLabel = tr()('tui.connect.installingBusy', { name: PLATFORMS[id].name })
        paint()
        const lines: string[] = []
        const installRes = await deps.installPlugin(id, { env: activeEnv, cwd })
        lines.push(
          `${installRes.status === 'failed' ? '✗' : installRes.status === 'manual' ? '!' : '✓'} ${installRes.message}`,
        )
        if (installRes.status === 'manual') {
          if (installRes.commands?.length) {
            lines.push(
              '',
              tr()('tui.connect.manualRunHeader'),
              ...installRes.commands.map((cmd) => `  ${cmd}`),
            )
            if (installRes.after) lines.push('', installRes.after)
          } else {
            const steps = await deps.pluginSteps([id], { env: activeEnv, cwd, url: state.url })
            if (steps) lines.push('', ...steps.split('\n'))
          }
        }
        const cfg = await PLATFORMS[id].readConfig?.(activeEnv).catch(() => null)
        if (cfg) {
          const handshake = await deps.verifyConnectionHandshake(id, cfg, { env: activeEnv })
          lines.push(...formatHandshakeLines(handshake, activeLocale))
        }
        state.resultsById[id] = { title: tr()('tui.connect.connectivityTitle'), lines }
      }
      for (const res of allResults.filter((r) => r.status !== 'connected')) {
        state.resultsById[res.id] = {
          title: tr()('tui.connect.resultTitle'),
          lines: resultsText([res], activeLocale).split('\n').filter(Boolean),
        }
      }
      await deps.rememberServerUrl(state.url, activeEnv).catch(() => {})
      const sep = tr()('common.listSeparator')
      setToast(
        'ok',
        tr()('tui.connect.connectedToast', {
          names: done.map((id) => PLATFORMS[id].name).join(sep),
        }),
      )
      await refreshAll()
    } finally {
      state.busyLabel = null
      paint()
    }
  }

  let onUnexpectedError: ((err: unknown) => void) | null = null
  let onRequestExit: ((code: number) => void) | null = null

  const openOnboardingModal = (
    promptOverride?: string,
  ): Promise<'server' | 'local' | 'language' | 'skip' | 'quit'> =>
    new Promise((resolve) => {
      const options: Array<{
        value: 'server' | 'local' | 'language' | 'skip'
        label: string
        hint?: string
      }> = [
        {
          value: 'server',
          label: tr()('tui.onboarding.optServer'),
          hint: tr()('tui.onboarding.optServerHint'),
        },
        {
          value: 'local',
          label: tr()('tui.onboarding.optLocal'),
          hint: tr()('tui.onboarding.optLocalHint'),
        },
        {
          value: 'language',
          label: tr()('tui.onboarding.optLanguage'),
          hint: LOCALE_NATIVE_NAMES[activeLocale],
        },
        { value: 'skip', label: tr()('tui.onboarding.optSkip') },
      ]
      const modal: Extract<TuiModal, { kind: 'onboarding' }> = {
        kind: 'onboarding',
        title: tr()('tui.onboarding.title'),
        prompt: promptOverride ?? tr()('tui.onboarding.defaultPrompt'),
        hint: state.serverEnvHint ?? null,
        options,
        cursor: 0,
      }
      state.modal = modal
      paint()
      const finish = (choice: 'server' | 'local' | 'language' | 'skip' | 'quit') => {
        modalHandler = null
        state.modal = null
        if (choice !== 'quit') paint()
        resolve(choice)
      }
      modalHandler = (str, key) => {
        if ((key.ctrl && (key.name === 'c' || key.name === 'd')) || str === 'q' || str === 'Q') {
          finish('quit')
          return
        }
        if (key.name === 'escape') {
          finish('skip')
          return
        }
        if (str === 's' || str === 'S') {
          finish('server')
          return
        }
        if (str === 'l') {
          finish('local')
          return
        }
        if (str === 'L') {
          finish('language')
          return
        }
        if (key.name === 'up' || str === 'k') {
          modal.cursor = (modal.cursor - 1 + options.length) % options.length
          paint()
        } else if (key.name === 'down' || str === 'j') {
          modal.cursor = (modal.cursor + 1) % options.length
          paint()
        } else if (key.name === 'return' || key.name === 'enter') {
          finish(options[modal.cursor].value)
        }
      }
    })

  const doAction = async (fn: () => Promise<void>) => {
    if (busy) return
    busy = true
    try {
      await fn()
    } catch (err) {
      if (err instanceof KiokuFailure) {
        setToast('error', err.message)
      } else {
        onUnexpectedError?.(err)
      }
    } finally {
      state.busyLabel = null
      busy = false
      paint()
    }
  }

  const runLanguageSwitch = async () => {
    const picked = await openLanguageModal()
    if (!picked) return
    await deps.writeLocalePreference(picked, baseEnv)
    const nextLocale: Locale = picked === 'auto' ? detectLocale(baseEnv, { flag: 'auto' }) : picked
    setLocale(nextLocale)
    activeLocale = nextLocale
    state.locale = nextLocale
    activeEnv = { ...baseEnv, KIOKU_LANG: nextLocale }
    state.serverEnvHint = state.url ? null : serverEnvHint(activeEnv, activeLocale)
    state.resultsById = {}
    state.globalLog = null
    const nextTr = tFor(nextLocale)
    const displayName =
      picked === 'auto'
        ? nextTr('tui.languageAutoName', { name: LOCALE_NATIVE_NAMES[nextLocale] })
        : LOCALE_NATIVE_NAMES[nextLocale]
    setToast('ok', nextTr('tui.languageUpdated', { name: displayName }))
    await refreshAll()
  }

  const actionLanguage = () => doAction(runLanguageSwitch)

  const runServerSetup = async () => {
    onboardingPrompted = true
    const entered = await openTextModal({
      title: tr()('tui.server.modalTitle'),
      prompt: tr()('tui.wizard.serverPrompt'),
      placeholder: 'https://kioku.example.com',
      initialValue: state.url ?? '',
      validate: (text) =>
        serverUrlProblem((text ?? '').trim().replace(/\/+$/, ''), activeLocale) ?? undefined,
    })
    if (entered === null) return
    const url = entered.trim().replace(/\/+$/, '')
    state.busyLabel = tr()('tui.server.checking', { url: shownUrl(url) })
    paint()
    const health = await deps.serverHealth(url, activeLocale)
    state.busyLabel = null
    if (!health.reachable) {
      const keep = await openConfirmModal({
        title: tr()('tui.server.unreachableTitle'),
        lines: [
          tr()('tui.server.urlLine', { url: shownUrl(url) }),
          tr()('tui.server.reasonLine', {
            reason: health.problem ?? tr()('tui.topBar.unknownError'),
          }),
        ],
        question: tr()('tui.server.keepQuestion'),
        initialValue: false,
        danger: true,
      })
      if (!keep) return
    }
    state.url = url
    // 先把刚探得的健康状态同步进 state.server，避免 rememberServerUrl 慢盘期间 spinner 重绘出「已设地址却提示尚未设置」的半态帧
    state.server = { url, ...health }
    state.serverEnvHint = null
    state.resultsById = {}
    state.pendingById = {}
    state.globalLog = null
    await deps.rememberServerUrl(url, activeEnv).catch(() => {})
    await refreshAll()
    const hasInstalledCandidate = connectCandidates({
      server: state.server,
      platforms: state.platforms,
    }).some((row) => effectivePresence(row) === 'installed')
    if (state.server?.needsSetup) {
      setToast('ok', tr()('tui.server.switchedNeedsSetup', { url: shownUrl(url) }))
    } else if (isServerReady(state.server) && hasInstalledCandidate) {
      setToast('ok', tr()('tui.server.switchedReady', { url: shownUrl(url) }))
    } else {
      setToast('ok', tr()('tui.server.switched', { url: shownUrl(url) }))
    }
  }

  const actionServer = () => doAction(runServerSetup)

  const runOnboardingInternal = async (clientName?: string) => {
    onboardingPrompted = true
    for (;;) {
      const promptText = clientName
        ? tr()('tui.onboarding.promptForClient', { name: clientName })
        : tr()('tui.onboarding.defaultPrompt')
      const choice = await openOnboardingModal(promptText)
      if (choice === 'language') {
        await runLanguageSwitch()
        if (settled || state.url) return
        continue
      }
      if (choice === 'quit') {
        onRequestExit?.(0)
        return
      }
      if (choice === 'server') {
        await runServerSetup()
        return
      }
      if (choice === 'local') {
        await runLocalSetup()
      }
      return
    }
  }

  const actionOnboarding = (clientName?: string) =>
    doAction(() => runOnboardingInternal(clientName))

  const formatPlanLines = (plan: MigrationPlan): string[] => {
    const sep = tr()('common.listSeparator')
    const outLines = [
      tr()('tui.wizard.migrateTargetServer', { url: shownUrl(plan.url) }),
      tr()('tui.wizard.migrateSummary', {
        count: plan.items.length,
        names: plan.items.map((item) => item.name).join(sep),
      }),
      '',
    ]
    for (const item of plan.items) {
      const steps: string[] = []
      if (item.removeLegacySource) steps.push(tr()('tui.wizard.migrateStepRemoveLegacy'))
      if (item.clearCache) steps.push(tr()('tui.wizard.migrateStepClearCache'))
      if (item.pluginAction === 'reinstall') steps.push(tr()('tui.wizard.migrateStepReinstall'))
      else if (item.pluginAction === 'upgrade') steps.push(tr()('tui.wizard.migrateStepUpgrade'))
      if (item.reauth) steps.push(tr()('tui.wizard.migrateStepReauth'))
      if (item.findings.manualInstallDir) {
        steps.push(
          tr()('tui.wizard.migrateStepManualDir', { dir: plain(item.findings.manualInstallDir) }),
        )
      }
      outLines.push(
        tr()('tui.wizard.migrateItemLine', { name: item.name, reasons: item.reasons.join(' · ') }),
      )
      outLines.push(tr()('tui.wizard.migrateStepsLine', { steps: steps.join(' → ') }))
    }
    return outLines
  }

  const stripPlanBoxLines = (raw: string): string[] => {
    const lines = raw.split('\n')
    const result: string[] = []
    let inBox = false
    let skippedFirstBox = false
    for (const line of lines) {
      if (!skippedFirstBox && !inBox && line.startsWith('┌')) {
        inBox = true
        continue
      }
      if (inBox) {
        if (line.startsWith('└')) {
          inBox = false
          skippedFirstBox = true
        }
        continue
      }
      result.push(line)
    }
    while (result.length && !result[0].trim()) result.shift()
    return result.filter((l, idx) => l.length > 0 || (idx > 0 && result[idx - 1].length > 0))
  }

  const migrateLegacyInternal = async (targetIds?: string[]) => {
    if (!state.url || !isServerReady(state.server)) {
      setToast('warn', tr()('tui.migrate.needServer'))
      return
    }
    state.busyLabel = tr()('tui.migrate.planningBusy')
    paint()
    const plan = await deps.planMigration(state.url, {
      ...(targetIds?.length ? { platforms: targetIds } : {}),
      env: activeEnv,
      cwd,
    })
    state.busyLabel = null
    if (!plan.items.length) {
      setToast('info', tr()('tui.wizard.migrateUpToDate'))
      paint()
      return
    }
    const ok = await openConfirmModal({
      title: tr()('tui.migrate.modalTitle'),
      lines: formatPlanLines(plan),
      question: tr()('tui.migrate.confirmQuestion'),
    })
    if (!ok) return

    state.busyLabel = tr()('tui.migrate.runningBusy')
    paint()
    const buf = bufferOut()
    const code = await deps.migrateCommand(
      [...plan.items.map((item) => item.id), '--server-url', state.url, '-y'],
      {
        env: activeEnv,
        cwd,
        out: buf,
        open: deps.open,
        authPrompt: tuiAuthPrompt,
      },
    )
    const lines = stripPlanBoxLines(buf.text())
    for (const item of plan.items) {
      state.resultsById[item.id] = { title: tr()('tui.migrate.resultTitle'), lines }
    }
    setToast(
      code === 0 ? 'ok' : 'warn',
      code === 0 ? tr()('tui.migrate.doneToast') : tr()('tui.migrate.partialToast'),
    )
    await refreshAll()
  }

  const actionCheckUpdatesInternal = async () => {
    state.busyLabel = tr()('tui.update.checkingBusy')
    state.updateCheck = {
      checkedAt: state.updateCheck?.checkedAt ?? null,
      latest: state.updateCheck?.latest ?? null,
      edge: state.updateCheck?.edge ?? null,
      checking: true,
    }
    paint()
    const res = await deps.checkUpdates({ env: activeEnv, force: true })
    state.updateCheck = {
      checkedAt: res.checkedAt,
      latest: res.latest,
      edge: res.edge,
      ...(res.error ? { error: res.error } : {}),
      checking: false,
    }
    const nextTags = currentDistTags()
    state.platforms = state.platforms.map((row) =>
      applyUpdateCacheToRow(row, nextTags, state.version),
    )
    state.busyLabel = null
    if (!res.ok && res.error) {
      setToast(
        'warn',
        tr()('tui.update.failedToast', { reason: formatUpdateCheckError(res.error, activeLocale) }),
      )
      return
    }
    const outdatedRows = state.platforms.filter(isRowUpdatable)
    const cliCmp = cliUpdateOf(state)
    const cliOutdated = cliCmp?.status === 'outdated' && Boolean(cliCmp.target)
    if (outdatedRows.length && cliOutdated) {
      setToast(
        'warn',
        tr()('tui.update.foundBothToast', {
          count: outdatedRows.length,
          cliVersion: plain(cliCmp.target!),
        }),
      )
    } else if (outdatedRows.length) {
      setToast('warn', tr()('tui.update.foundPluginsToast', { count: outdatedRows.length }))
    } else if (cliOutdated) {
      setToast('warn', tr()('tui.update.foundCliToast', { cliVersion: plain(cliCmp.target!) }))
    } else {
      setToast('ok', tr()('tui.update.allUpToDateToast', { version: plain(state.version) }))
    }
  }

  const actionCheckUpdates = () => doAction(actionCheckUpdatesInternal)

  const actionUpgradeIds = async (
    ids: string[],
    {
      syncConfig = true,
      confirmAlways = false,
    }: { syncConfig?: boolean; confirmAlways?: boolean } = {},
  ) => {
    const rows = ids
      .map((id) => state.platforms.find((p) => p.id === id))
      .filter((r): r is PlatformRow => Boolean(r))
    if (!rows.length) return
    const needConfirm =
      confirmAlways || rows.length > 1 || rows.some((r) => r.plugin === true || r.hasConfigDrift)
    if (needConfirm) {
      const previewLines = rows.map((row) => {
        const upd = row.pluginUpdate
        const detail =
          upd?.status === 'outdated' && upd.installed && upd.target
            ? `v${plain(upd.installed)} → v${plain(upd.target)}`
            : row.plugin === false
              ? tr()('tui.key.installPlugin')
              : row.hasConfigDrift
                ? tr()('tui.key.syncConfig')
                : tr()('tui.upgrade.previewRefresh')
        return `· ${row.name}  ${detail}`
      })
      if (syncConfig) {
        previewLines.push('', tr()('tui.upgrade.previewSyncNote'))
      }
      const ok = await openConfirmModal({
        title:
          rows.length === 1
            ? tr()('tui.plugin.upgradeTitle', { name: rows[0].name })
            : tr()('tui.upgrade.batchTitle', { count: rows.length }),
        lines: previewLines,
        question: tr()('tui.plugin.confirmQuestion'),
      })
      if (!ok) return
    }

    const summaryLines: string[] = []
    let hadFailure = false
    let hadManual = false
    let lastSingleRes: { status: string; message: string } | null = null
    for (const row of rows) {
      state.busyLabel =
        row.plugin === false
          ? tr()('tui.plugin.installingBusy', { name: row.name })
          : tr()('tui.plugin.upgradingBusy', { name: row.name })
      paint()
      const lines: string[] = []
      const savedCfg = await PLATFORMS[row.id].readConfig?.(activeEnv).catch(() => null)
      if (
        syncConfig &&
        savedCfg &&
        row.connection === 'ok' &&
        !row.otherServer &&
        PLATFORMS[row.id].setup
      ) {
        const syncBuf = bufferOut()
        try {
          const syncCode = await deps.setup([row.id, '--server-url', savedCfg.url, '--no-check'], {
            env: activeEnv,
            out: syncBuf,
            cwd,
            readKey: async () => savedCfg.key,
            login: null,
            skipConflicts: true,
            hints: false,
            skipPluginLinkSync: true,
          })
          if (syncCode === 0) {
            lines.push(`✓ ${tr()('tui.upgrade.configSynced')}`)
          } else {
            hadFailure = true
            lines.push(
              `! ${tr()('commands.upgrade.syncConfigWarn', {
                reason: syncBuf.text().trim() || `exit ${syncCode}`,
              })}`,
            )
          }
        } catch (err) {
          if (err instanceof KiokuFailure) {
            lines.push(`! ${tr()('commands.upgrade.syncConfigWarn', { reason: err.message })}`)
          } else {
            throw err
          }
        }
      }
      const hadLegacySource = Boolean(row.legacyPlugin?.legacySource)
      if (hadLegacySource && row.legacyPlugin) {
        const legacyRes = await deps
          .removeLegacySource(row.id, row.legacyPlugin, { env: activeEnv, cwd })
          .catch(() => null)
        if (legacyRes?.removed) {
          for (const note of legacyRes.notes) lines.push(`✓ ${note}`)
          if (!legacyRes.notes.length) lines.push(`✓ ${tr()('tui.wizard.migrateStepRemoveLegacy')}`)
        } else if (legacyRes?.notes.length) {
          for (const note of legacyRes.notes) lines.push(`! ${note}`)
        }
        if (legacyRes?.manualCommands.length) {
          lines.push(...legacyRes.manualCommands.map((cmd) => `  ${cmd}`))
        }
      }
      const res = await deps.installPlugin(row.id, {
        env: activeEnv,
        cwd,
        upgrade: row.plugin === true && !hadLegacySource,
      })
      lastSingleRes = res
      if (res.status === 'failed') hadFailure = true
      if (res.status === 'manual') hadManual = true
      lines.push(
        `${res.status === 'failed' ? '✗' : res.status === 'manual' ? '!' : '✓'} ${res.message}`,
      )
      if (res.commands?.length && res.status === 'manual') {
        lines.push(
          '',
          tr()('tui.connect.manualRunHeader'),
          ...res.commands.map((cmd) => `  ${cmd}`),
        )
        if (res.after) lines.push('', res.after)
      }
      const cfg = await PLATFORMS[row.id].readConfig?.(activeEnv).catch(() => null)
      if (cfg) {
        try {
          const tools = await deps.fetchMcpTools(cfg, undefined, activeLocale)
          if (Array.isArray(tools) && tools.length && (row.id === 'openclaw' || row.id === 'omp')) {
            await writeToolCache(
              row.id,
              { url: cfg.url, key: cfg.key, locale: activeLocale, tools },
              activeEnv,
            ).catch(() => {})
            lines.push(`✓ ${tr()('commands.common.mcpToolsRefreshed', { count: tools.length })}`)
          }
        } catch {
          // 工具列表刷新失败不阻断握手校验
        }
        const handshake = await deps.verifyConnectionHandshake(row.id, cfg, { env: activeEnv })
        lines.push(...formatHandshakeLines(handshake, activeLocale))
      }
      const cliCmp = cliUpdateOf(state)
      if (
        (cliCmp?.status === 'outdated' || row.pluginUpdate?.requiresCliUpgrade) &&
        !isDevCliRuntime()
      ) {
        lines.push(
          `! ${tr()('tui.detail.cliBehind', { cmd: cliUpgradeHintCommand(cliCmp?.channel) })}`,
        )
      }
      state.resultsById[row.id] = { title: tr()('tui.wizard.pluginConnectivityTitle'), lines }
      if (rows.length > 1) summaryLines.push(row.name, ...lines, '')
    }
    await refreshAll()
    if (rows.length === 1 && lastSingleRes) {
      setToast(
        lastSingleRes.status === 'failed'
          ? 'error'
          : lastSingleRes.status === 'manual'
            ? 'warn'
            : 'ok',
        lastSingleRes.message,
      )
    } else {
      setToast(
        hadFailure ? 'error' : hadManual ? 'warn' : 'ok',
        hadFailure || hadManual
          ? tr()('tui.upgrade.batchPartialToast')
          : tr()('tui.upgrade.batchDoneToast', { count: rows.length }),
      )
      await openReportModal(tr()('tui.wizard.pluginConnectivityTitle'), summaryLines)
    }
  }

  const openWebConsole = () => {
    if (!state.url) {
      setToast('warn', tr()('tui.action.openNeedServer'))
      return
    }
    const row = selectedRowOf(state)
    const target =
      row?.connection === 'ok' && !row.otherServer && row.who?.key?.id
        ? `${shownUrl(state.url)}/settings/keys`
        : shownUrl(state.url)
    deps.open(target)
    setToast('ok', tr()('tui.action.openedBrowser', { url: target }))
  }

  const actionCopyMenuInternal = async (row: PlatformRow | null) => {
    const cmds = row ? PLATFORMS[row.id].install.commands.filter((cmd) => cmd !== row.id) : []
    const guide = row ? getPlatformInstallGuide(row.id, activeLocale) : null
    const entries: TuiMenuEntry[] = []
    if (row) {
      entries.push({
        kind: 'item',
        value: 'snippet',
        label: tr()('tui.copy.itemSnippet'),
        hint: tr()('tui.copy.itemSnippetHint', { name: row.name }),
      })
      entries.push({
        kind: 'item',
        value: 'commands',
        label: tr()('tui.copy.itemCommands'),
        hint: cmds.length
          ? (guide?.where ?? tr()('tui.copy.itemCommandsHint'))
          : tr()('tui.copy.itemCommandsNone'),
      })
    }
    entries.push({
      kind: 'item',
      value: 'url',
      label: tr()('tui.copy.itemUrl'),
      hint: state.url ? shownUrl(state.url) : tr()('tui.copy.itemUrlUnset'),
    })
    const picked = await openMenuModal({
      title: tr()('tui.copy.modalTitle'),
      prompt: row
        ? tr()('tui.copy.promptForClient', { name: row.name })
        : tr()('tui.copy.promptDefault'),
      entries,
    })
    if (!picked) return
    if (picked === 'snippet' && row) {
      const snippet = buildRedactedConfigSnippet(row.id, row.url ?? state.url)
      const res = await deps.copy(snippet, { out, env: activeEnv })
      setToast(
        res.ok ? 'ok' : 'warn',
        res.ok
          ? tr()('tui.copy.copiedSnippetToast', { name: row.name })
          : tr()('tui.action.copyFailed'),
      )
      return
    }
    if (picked === 'commands' && row) {
      if (!cmds.length) {
        setToast('info', tr()('tui.copy.noStandaloneCommands', { name: row.name }))
        return
      }
      const res = await deps.copy(cmds.join(' && '), { out, env: activeEnv })
      setToast(
        res.ok ? 'ok' : 'warn',
        res.ok
          ? guide?.where
            ? tr()('tui.copy.copiedCommandsWhereToast', { where: guide.where })
            : tr()('tui.action.copiedCommands')
          : tr()('tui.action.copyFailed'),
      )
      return
    }
    if (!state.url) {
      setToast('info', tr()('tui.action.nothingToCopy'))
      return
    }
    const res = await deps.copy(shownUrl(state.url), { out, env: activeEnv })
    setToast(
      res.ok ? 'ok' : 'warn',
      res.ok ? tr()('tui.action.copiedServerUrl') : tr()('tui.action.copyFailed'),
    )
  }

  const actionCopyMenu = () => doAction(() => actionCopyMenuInternal(selectedRowOf(state)))

  const exitMultiSelect = () => {
    state.multiSelect = false
    state.checkedIds = []
    state.detailScroll = 0
    clampListScroll()
  }

  const actionDoctorIds = async (ids: string[]) => {
    if (!ids.length) return
    const lines: string[] = []
    let anyIssue = false
    for (const id of ids) {
      const name = PLATFORMS[id]?.name ?? id
      state.busyLabel = tr()('tui.doctor.busyOne', { name })
      paint()
      const buf = bufferOut()
      const code = await deps.doctor([id], { env: activeEnv, out: buf, cwd })
      if (code !== 0) anyIssue = true
      if (lines.length) lines.push('')
      lines.push(...buf.text().split('\n'))
    }
    state.busyLabel = null
    setToast(
      anyIssue ? 'warn' : 'ok',
      anyIssue ? tr()('tui.doctor.issuesToast') : tr()('tui.doctor.passedToast'),
    )
    await openReportModal(tr()('tui.doctor.reportAllTitle'), lines)
  }

  const actionMenuInternal = async () => {
    const row = selectedRowOf(state)
    const ready = isServerReady(state.server)
    const entries: TuiMenuEntry[] = []

    if (row) {
      entries.push({ kind: 'section', label: tr()('tui.menu.sectionClient', { name: row.name }) })
      if (ready && row.connection === 'invalid') {
        entries.push({ kind: 'item', value: 'reauth', label: tr()('tui.menu.reauth') })
      } else if (ready && row.connection === 'broken' && PLATFORMS[row.id].setup) {
        entries.push({ kind: 'item', value: 'connect', label: tr()('tui.menu.repair') })
      } else if (ready && (row.connection !== 'ok' || row.otherServer) && PLATFORMS[row.id].setup) {
        entries.push({ kind: 'item', value: 'connect', label: tr()('tui.menu.connect') })
      }
      if (ready && hasLegacyFindings(row)) {
        entries.push({
          kind: 'item',
          value: 'migrate',
          label: tr()('tui.menu.migrate'),
          shortcut: 'M',
        })
      } else if (row.pluginUpdate?.status === 'outdated') {
        entries.push({
          kind: 'item',
          value: 'upgrade',
          label: tr()('tui.menu.updatePlugin'),
          hint:
            row.pluginUpdate.installed && row.pluginUpdate.target
              ? `v${plain(row.pluginUpdate.installed)} → v${plain(row.pluginUpdate.target)}`
              : undefined,
          shortcut: 'p',
        })
      } else if (row.plugin === false) {
        entries.push({
          kind: 'item',
          value: 'plugin',
          label: tr()('tui.menu.installPlugin'),
          shortcut: 'p',
        })
      } else if (
        row.connection === 'ok' &&
        !row.otherServer &&
        (row.hasConfigDrift || row.t3PluginUnsynced)
      ) {
        entries.push({
          kind: 'item',
          value: 'upgrade',
          label: tr()('tui.menu.syncConfig'),
          shortcut: 'p',
        })
      } else {
        entries.push({
          kind: 'item',
          value: 'plugin',
          label: tr()('tui.menu.reinstallPlugin'),
          shortcut: 'p',
        })
      }
      entries.push({
        kind: 'item',
        value: 'doctor-one',
        label: tr()('tui.menu.doctorOne'),
        shortcut: 'd',
      })
      if (PLATFORMS[row.id].source && canMigrateRow(row, ready)) {
        entries.push({
          kind: 'item',
          value: 'import',
          label: tr()('tui.menu.import'),
          shortcut: 'i',
        })
      }
      if (canDisableClaudeMemory(row)) {
        entries.push({
          kind: 'item',
          value: 'claude-memory',
          label: tr()('tui.menu.claudeMemory'),
        })
      }
      entries.push({
        kind: 'item',
        value: 'copy',
        label: tr()('tui.menu.copy'),
        shortcut: 'c',
      })
    }

    entries.push({ kind: 'section', label: tr()('tui.menu.sectionService') })
    entries.push({
      kind: 'item',
      value: 'check-update',
      label: tr()('tui.menu.checkUpdate'),
      shortcut: 'U',
    })
    entries.push({
      kind: 'item',
      value: 'doctor-all',
      label: tr()('tui.menu.doctorAll'),
      shortcut: 'D',
    })
    entries.push({
      kind: 'item',
      value: 'server',
      label: state.url ? tr()('tui.menu.switchServer') : tr()('tui.menu.configureServer'),
      shortcut: 's',
    })
    if (!state.url || isLocalUrl(state.url) || !state.server?.reachable) {
      entries.push({
        kind: 'item',
        value: 'local',
        label: tr()('tui.menu.startLocal'),
        shortcut: 'l',
      })
    }
    if (state.url) {
      entries.push({
        kind: 'item',
        value: 'open',
        label: tr()('tui.menu.openWeb'),
        shortcut: 'o',
      })
    }

    const rowHasConflict = Boolean(
      row?.conflicts?.some((c) => c.removable || isNonLegacyConflict(c)),
    )
    const anyConflict = state.platforms.some((p) =>
      p.conflicts?.some((c) => c.removable || isNonLegacyConflict(c)),
    )
    const canUninstallRow = Boolean(row && hasKiokuFootprint(row))
    if (rowHasConflict || anyConflict || canUninstallRow) {
      entries.push({ kind: 'section', label: tr()('tui.menu.sectionDanger'), danger: true })
      if (rowHasConflict || anyConflict) {
        entries.push({
          kind: 'item',
          value: 'clean',
          label: tr()('tui.menu.clean'),
          shortcut: 'x',
          danger: true,
        })
      }
      if (canUninstallRow) {
        entries.push({
          kind: 'item',
          value: 'uninstall',
          label: tr()('tui.menu.uninstall'),
          danger: true,
        })
      }
    }

    const picked = await openMenuModal({
      title: row ? tr()('tui.menu.titleWithClient', { name: row.name }) : tr()('tui.menu.title'),
      entries,
    })
    if (!picked) return
    switch (picked) {
      case 'reauth':
        if (row) await connectIds([row.id], { reauth: true })
        break
      case 'connect':
        if (row) await connectIds([row.id])
        break
      case 'migrate':
        if (row) await migrateLegacyInternal([row.id])
        break
      case 'upgrade':
        if (row) await actionUpgradeIds([row.id], { syncConfig: true, confirmAlways: true })
        break
      case 'plugin':
        if (row) await actionPluginInternal(row)
        break
      case 'doctor-one':
        await runDoctorInternal(false)
        break
      case 'doctor-all':
        await runDoctorInternal(true)
        break
      case 'import':
        await runImportInternal()
        break
      case 'claude-memory':
        await runClaudeMemoryInternal()
        break
      case 'copy':
        await actionCopyMenuInternal(row)
        break
      case 'check-update':
        await actionCheckUpdatesInternal()
        break
      case 'server':
        await runServerSetup()
        break
      case 'local':
        await runLocalSetup()
        break
      case 'open':
        openWebConsole()
        break
      case 'clean':
        await actionCleanInternal(rowHasConflict && row ? [row.id] : undefined)
        break
      case 'uninstall':
        if (row) await actionUninstallInternal([row.id])
        break
    }
  }

  const actionMenu = () => doAction(actionMenuInternal)

  const actionBatchMenuInternal = async () => {
    const checked = checkedRowsOf(state)
    if (!checked.length) {
      setToast('info', tr()('tui.multi.noneCheckedToast'))
      return
    }
    const ready = isServerReady(state.server)
    const connectTargets = ready
      ? checked.filter(
          (r) =>
            PLATFORMS[r.id]?.setup &&
            r.connection !== 'invalid' &&
            !(r.connection === 'ok' && !r.otherServer),
        )
      : []
    const reauthTargets = ready ? checked.filter((r) => r.connection === 'invalid') : []
    const upgradeTargets = checked.filter(isRowBatchUpgradable)
    const migrateTargets = ready ? checked.filter(hasLegacyFindings) : []
    const cleanTargets = checked.filter((r) =>
      r.conflicts?.some((c) => c.removable || isNonLegacyConflict(c)),
    )
    const uninstallTargets = checked.filter(hasKiokuFootprint)

    const entries: TuiMenuEntry[] = []
    if (connectTargets.length) {
      entries.push({
        kind: 'item',
        value: 'connect',
        label: tr()('tui.menu.connect'),
        hint: tr()('tui.multi.countHint', { count: connectTargets.length }),
      })
    }
    if (reauthTargets.length) {
      entries.push({
        kind: 'item',
        value: 'reauth',
        label: tr()('tui.menu.reauth'),
        hint: tr()('tui.multi.countHint', { count: reauthTargets.length }),
      })
    }
    if (upgradeTargets.length) {
      entries.push({
        kind: 'item',
        value: 'upgrade',
        label: tr()('tui.menu.upgradeBatch'),
        hint: tr()('tui.multi.countHint', { count: upgradeTargets.length }),
      })
    }
    if (migrateTargets.length) {
      entries.push({
        kind: 'item',
        value: 'migrate',
        label: tr()('tui.menu.migrate'),
        hint: tr()('tui.multi.countHint', { count: migrateTargets.length }),
      })
    }
    entries.push({
      kind: 'item',
      value: 'doctor',
      label: tr()('tui.menu.doctorBatch'),
      hint: tr()('tui.multi.countHint', { count: checked.length }),
    })
    if (cleanTargets.length || uninstallTargets.length) {
      entries.push({ kind: 'section', label: tr()('tui.menu.sectionDanger'), danger: true })
      if (cleanTargets.length) {
        entries.push({
          kind: 'item',
          value: 'clean',
          label: tr()('tui.menu.clean'),
          hint: tr()('tui.multi.countHint', { count: cleanTargets.length }),
          danger: true,
        })
      }
      if (uninstallTargets.length) {
        entries.push({
          kind: 'item',
          value: 'uninstall',
          label: tr()('tui.menu.uninstall'),
          hint: tr()('tui.multi.countHint', { count: uninstallTargets.length }),
          danger: true,
        })
      }
    }

    const picked = await openMenuModal({
      title: tr()('tui.multi.menuTitle', { count: checked.length }),
      prompt: tr()('tui.multi.skipNote'),
      entries,
    })
    if (!picked) return
    if (picked === 'connect') {
      await connectIds(connectTargets.map((r) => r.id))
    } else if (picked === 'reauth') {
      await connectIds(
        reauthTargets.map((r) => r.id),
        { reauth: true },
      )
    } else if (picked === 'upgrade') {
      await actionUpgradeIds(
        upgradeTargets.map((r) => r.id),
        { syncConfig: true, confirmAlways: true },
      )
    } else if (picked === 'migrate') {
      await migrateLegacyInternal(migrateTargets.map((r) => r.id))
    } else if (picked === 'doctor') {
      await actionDoctorIds(checked.map((r) => r.id))
    } else if (picked === 'clean') {
      await actionCleanInternal(cleanTargets.map((r) => r.id))
    } else if (picked === 'uninstall') {
      await actionUninstallInternal(uninstallTargets.map((r) => r.id))
    }
    exitMultiSelect()
  }

  const actionEnter = () =>
    doAction(async () => {
      if (state.multiSelect) {
        await actionBatchMenuInternal()
        return
      }
      if (!initialScanDone) {
        setToast('info', tr()('tui.action.scanningWait'))
        return
      }
      const row = selectedRowOf(state)
      if (!state.url || !state.server) {
        if (!row || row.connection === 'none' || row.connection === 'manual') {
          await runOnboardingInternal(row?.name)
          return
        }
        if (hasRemovableRealConflict(row)) {
          await actionCleanInternal([row.id])
          return
        }
        setToast('warn', tr()('tui.action.setServerFirst'))
        return
      }
      if (!row) return
      if (!isServerReady(state.server) && hasRemovableRealConflict(row)) {
        await actionCleanInternal([row.id])
        return
      }
      if (state.server.checking) {
        setToast('info', tr()('tui.action.connectingWait'))
        return
      }
      if (!state.server.reachable) {
        setToast('warn', tr()('tui.action.serverUnreachable'))
        return
      }
      if (state.server.problem) {
        setToast('warn', state.server.problem)
        return
      }
      if (state.server.needsSetup) {
        setToast('warn', tr()('tui.action.needsSetup'))
        return
      }
      if (row.connection === 'invalid') {
        await connectIds([row.id], { reauth: true })
        return
      }
      if (row.connection === 'broken') {
        if (PLATFORMS[row.id].setup) await connectIds([row.id])
        else await actionMenuInternal()
        return
      }
      if (hasRemovableRealConflict(row)) {
        await actionCleanInternal([row.id])
        return
      }
      if (hasLegacyFindings(row)) {
        await migrateLegacyInternal([row.id])
        return
      }
      if (row.pluginUpdate?.status === 'outdated') {
        await actionUpgradeIds([row.id], { syncConfig: true, confirmAlways: true })
        return
      }
      if (row.connection !== 'ok' || row.otherServer) {
        if (PLATFORMS[row.id].setup) await connectIds([row.id])
        else await actionMenuInternal()
        return
      }
      if (row.plugin === false) {
        await actionPluginInternal(row)
        return
      }
      if (row.hasConfigDrift || row.t3PluginUnsynced) {
        await actionUpgradeIds([row.id], { syncConfig: true, confirmAlways: true })
        return
      }
      await actionMenuInternal()
    })

  const actionPluginInternal = async (row: PlatformRow) => {
    await actionUpgradeIds([row.id], { syncConfig: true, confirmAlways: row.plugin === true })
  }

  const actionPlugin = () =>
    doAction(async () => {
      const row = selectedRowOf(state)
      if (!row) return
      await actionPluginInternal(row)
    })

  const runDoctorInternal = async (all: boolean) => {
    const row = selectedRowOf(state)
    if (!all && !row) return
    state.busyLabel = all
      ? tr()('tui.doctor.busyAll')
      : tr()('tui.doctor.busyOne', { name: row!.name })
    paint()
    const buf = bufferOut()
    const exitCode = await deps.doctor([all ? '--all' : row!.id], {
      env: activeEnv,
      out: buf,
      cwd,
    })
    state.busyLabel = null
    const lines = buf.text().split('\n')
    setToast(
      exitCode === 0 ? 'ok' : 'warn',
      exitCode === 0 ? tr()('tui.doctor.passedToast') : tr()('tui.doctor.issuesToast'),
    )
    if (all) {
      await openReportModal(tr()('tui.doctor.reportAllTitle'), lines)
    } else if (row) {
      state.resultsById[row.id] = { title: tr()('tui.doctor.reportOneTitle'), lines }
      state.detailScroll = 0
    }
  }

  const actionDoctor = (all: boolean) => doAction(() => runDoctorInternal(all))

  const runImportInternal = async () => {
    const row = selectedRowOf(state)
    if (!row) return
    const platform = PLATFORMS[row.id]
    if (!platform.source) {
      setToast('info', tr()('tui.import.noSource', { name: row.name }))
      return
    }
    if (!isServerReady(state.server)) {
      setToast('warn', tr()('tui.import.needServer'))
      return
    }
    if (row.otherServer) {
      setToast('warn', tr()('tui.import.otherServer', { name: row.name }))
      return
    }
    let config: TargetConfig | null = platform.readConfig
      ? await platform.readConfig(activeEnv)
      : null
    if (config && state.url && config.url !== state.url) {
      setToast(
        'warn',
        tr()('tui.import.otherServerUrl', { name: row.name, url: shownUrl(config.url) }),
      )
      return
    }
    if (!config) {
      config = await deps.loadConfig(activeEnv).catch(() => null)
      if ((!config || (state.url && config.url !== state.url)) && state.url) {
        const secret = await openTextModal({
          title: tr()('tui.import.keyModalTitle', { name: row.name }),
          prompt: tr()('tui.wizard.platformKeyPrompt', { name: row.name }),
          secret: true,
          validate: (text) => keyFormatError((text ?? '').trim(), activeLocale) ?? undefined,
        })
        if (secret === null) return
        config = { url: state.url, key: secret.trim() }
      }
    }
    if (!config) throw new KiokuFailure(tr()('tui.import.keyMissing', { name: row.name }))

    state.busyLabel = tr()('tui.import.comparingBusy', { name: row.name })
    paint()
    const planBuf = bufferOut()
    const plan = await deps.planImport(
      config,
      { from: platform.source },
      { env: activeEnv, out: planBuf },
    )
    state.busyLabel = null

    if (plan.empty) {
      state.pendingById[row.id] = { pending: 0 }
      state.resultsById[row.id] = {
        title: tr()('tui.import.compareTitle'),
        lines: [tr()('tui.import.empty')],
      }
      setToast('info', tr()('tui.import.empty'))
      await refreshAll()
      return
    }
    state.pendingById[row.id] = pendingOf(plan, activeLocale)
    const planLines = planBuf.text().split('\n').filter(Boolean)
    state.resultsById[row.id] = { title: tr()('tui.import.planTitle'), lines: planLines }

    if (!plan.todo.length) {
      setToast('ok', tr()('tui.import.alreadySynced'))
      await refreshAll()
      return
    }
    const ok = await openConfirmModal({
      title: tr()('tui.import.confirmTitle', { name: row.name }),
      lines: planLines,
      question: tr()('tui.import.confirmQuestion', { count: plan.todo.length }),
    })
    if (!ok) {
      await refreshAll()
      return
    }
    state.busyLabel = tr()('tui.import.writingBusy', { count: plan.todo.length })
    paint()
    const writeBuf = bufferOut()
    const code = await deps.writeImport(config, plan, {
      out: writeBuf,
      env: activeEnv,
      locale: activeLocale,
    })
    delete state.pendingById[row.id]
    state.resultsById[row.id] = {
      title: tr()('tui.import.resultTitle'),
      lines: writeBuf.text().split('\n').filter(Boolean),
    }
    setToast(
      code === 0 ? 'ok' : 'warn',
      code === 0 ? tr()('tui.import.doneToast') : tr()('tui.import.partialToast'),
    )
    await refreshAll()
  }

  const actionImport = () => doAction(runImportInternal)

  const actionMigrateLegacy = () => doAction(() => migrateLegacyInternal())

  const formatWarningLines = (
    items: Array<{ platform: string; summary: string; hint?: string }>,
  ): string[] => {
    const outLines: string[] = []
    for (const item of items) {
      const name = PLATFORMS[item.platform]?.name ?? item.platform
      outLines.push(`! [${name}] ${item.summary}`)
      if (item.hint) outLines.push(`  → ${item.hint}`)
    }
    return outLines
  }

  const actionCleanInternal = async (explicitIds?: string[]) => {
    const row = selectedRowOf(state)
    state.busyLabel = tr()('tui.clean.scanningBusy')
    paint()
    const scanned = await deps.scanCleanItems(explicitIds?.length ? explicitIds : undefined, {
      env: activeEnv,
      cwd,
      includeLegacy: true,
      includeSelf: true,
      locale: activeLocale,
    })
    state.busyLabel = null
    if (!scanned.length) {
      setToast('info', tr()('tui.clean.noneFound'))
      return
    }
    const platformIds = [...new Set(scanned.map((item) => item.platform))]
    let targetIds: string[]
    if (explicitIds?.length) {
      targetIds = explicitIds.filter((id) => platformIds.includes(id))
    } else if (row && platformIds.includes(row.id)) {
      targetIds = [row.id]
    } else if (platformIds.length === 1) {
      targetIds = [platformIds[0]]
    } else {
      const picked = await openMultiselectModal({
        title: tr()('tui.clean.selectTitle'),
        prompt: tr()('tui.clean.selectPrompt'),
        options: platformIds.map((id) => {
          const group = scanned.filter((item) => item.platform === id)
          return {
            value: id,
            label: PLATFORMS[id]?.name ?? id,
            hint: conflictToolsText(group, activeLocale),
          }
        }),
        initialValues: platformIds,
      })
      if (!picked || !picked.length) return
      targetIds = picked
    }
    const targetItems = scanned.filter((item) => targetIds.includes(item.platform))
    const removable = targetItems.filter((item) => item.removable)
    const warnings = targetItems.filter((item) => !item.removable)

    if (!removable.length) {
      const lines = [tr()('tui.clean.manualOnlyHeader'), ...formatWarningLines(warnings)]
      for (const id of targetIds) {
        state.resultsById[id] = { title: tr()('tui.clean.resultTitle'), lines }
      }
      if (targetIds.length > 1) {
        await openReportModal(tr()('tui.clean.resultTitle'), lines)
      }
      setToast('warn', tr()('tui.clean.manualOnlyToast', { count: warnings.length }))
      return
    }

    const previewLines = [
      ...formatConflicts(removable, PLATFORMS, activeLocale),
      ...(warnings.length
        ? ['', tr()('tui.clean.manualSkippedHeader'), ...formatWarningLines(warnings)]
        : []),
    ]
    const ok = await openConfirmModal({
      title: tr()('tui.clean.confirmTitle'),
      lines: previewLines,
      question: tr()('tui.wizard.cleanConfirm', { count: removable.length }),
      yesLabel: tr()('tui.clean.yesLabel'),
      danger: true,
    })
    if (!ok) return

    state.busyLabel = tr()('tui.clean.busy')
    paint()
    const buf = bufferOut()
    const res = await deps.removeConflicts(removable, { env: activeEnv, cwd, out: buf })
    const failed = res.some((r) => !r.ok)
    const outLines = [
      ...buf.text().split('\n').filter(Boolean),
      ...(warnings.length
        ? ['', tr()('tui.clean.manualRemainingHeader'), ...formatWarningLines(warnings)]
        : []),
    ]
    for (const id of targetIds) {
      state.resultsById[id] = { title: tr()('tui.clean.resultTitle'), lines: outLines }
    }
    if (targetIds.length > 1) {
      await openReportModal(tr()('tui.clean.resultTitle'), outLines)
    }
    setToast(
      failed ? 'error' : warnings.length ? 'warn' : 'ok',
      failed
        ? tr()('tui.clean.partialFailToast')
        : warnings.length
          ? tr()('tui.clean.doneWithManualToast', { count: warnings.length })
          : tr()('tui.clean.doneToast'),
    )
    await refreshAll()
  }

  const actionClean = () => doAction(() => actionCleanInternal())

  const runClaudeMemoryInternal = async () => {
    const row = selectedRowOf(state)
    if (!canDisableClaudeMemory(row)) {
      setToast('info', tr()('tui.claudeMemory.notNeeded'))
      return
    }
    const preview = bufferOut()
    await deps.setup(['claude-code', '--dry-run'], {
      env: activeEnv,
      out: preview,
      cwd,
      login: null,
      skipConflicts: true,
    })
    const planText = preview.text().replace(/\n?[^\n]*[（(]--dry-run[）)]$/, '')
    const ok = await openConfirmModal({
      title: tr()('tui.claudeMemory.confirmTitle'),
      lines: planText.split('\n'),
      question: tr()('tui.claudeMemory.confirmQuestion'),
    })
    if (!ok) return
    const runBuf = bufferOut()
    await deps.setup(['claude-code'], {
      env: activeEnv,
      out: runBuf,
      cwd,
      login: null,
      skipConflicts: true,
    })
    state.resultsById['claude-code'] = {
      title: tr()('tui.claudeMemory.resultTitle'),
      lines: runBuf.text().split('\n').filter(Boolean),
    }
    setToast('ok', tr()('tui.claudeMemory.doneToast'))
    await refreshAll()
  }

  const actionUninstallInternal = async (ids: string[]) => {
    const rows = ids
      .map((id) => state.platforms.find((p) => p.id === id))
      .filter((r): r is PlatformRow => Boolean(r && hasKiokuFootprint(r)))
    if (!rows.length) {
      setToast('info', tr()('tui.disable.notConnected'))
      return
    }
    const sep = tr()('common.listSeparator')
    const previewLines: string[] = []
    for (const row of rows) {
      if (rows.length > 1) previewLines.push(`[${row.name}]`)
      previewLines.push(tr()('tui.disable.previewPluginStep', { name: row.name }))
      if (PLATFORMS[row.id].setup) {
        const preview = bufferOut()
        await deps.setup([row.id, '--undo', '--dry-run'], {
          env: activeEnv,
          out: preview,
          cwd,
          login: null,
          skipConflicts: true,
          hints: false,
        })
        const cleaned = preview
          .text()
          .replace(/\n?[^\n]*[（(]--dry-run[）)]$/, '')
          .split('\n')
          .filter(Boolean)
        previewLines.push(...cleaned)
      }
      if (row.backupFiles?.length) {
        previewLines.push(
          tr()('tui.disable.previewBackupLine', {
            files: row.backupFiles.map((file) => plain(file)).join(sep),
          }),
        )
      }
      if (rows.length > 1) previewLines.push('')
    }
    previewLines.push(tr()('tui.disable.previewRevokeNote'))

    const ok = await openConfirmModal({
      title:
        rows.length === 1
          ? tr()('tui.disable.confirmTitle', { name: rows[0].name })
          : tr()('tui.disable.batchTitle', { count: rows.length }),
      lines: previewLines,
      question:
        rows.length === 1
          ? rows[0].memory === 'none'
            ? tr()('tui.disable.confirmNoMemory', { name: rows[0].name })
            : tr()('tui.disable.confirmWithMemory', { name: rows[0].name })
          : tr()('tui.disable.batchConfirm', { count: rows.length }),
      yesLabel: tr()('tui.disable.yesLabel'),
      danger: true,
    })
    if (!ok) return

    const summaryLines: string[] = []
    let hadFailure = false
    for (const row of rows) {
      state.busyLabel = tr()('tui.disable.busy', { name: row.name })
      paint()
      const rowLines: string[] = []
      // 先卸载插件再撤销配置，确保无 CLI 桌面端在清理 setupState 前读取原始配置状态
      try {
        const uRes = await deps.uninstallPlugin(row.id, { env: activeEnv, cwd })
        if (uRes.status === 'failed') hadFailure = true
        const icon = uRes.status === 'failed' ? '✗' : uRes.status === 'manual' ? '!' : '✓'
        rowLines.push(`${icon} ${uRes.message}`)
        if (uRes.commands?.length) {
          rowLines.push(...uRes.commands.map((cmd) => `  ${cmd}`))
          if (uRes.after) rowLines.push(uRes.after)
        }
        if (uRes.notes?.length) {
          rowLines.push(...uRes.notes.map((line) => `! ${line}`))
        }
      } catch (err) {
        if (err instanceof KiokuFailure) {
          hadFailure = true
          rowLines.push(`✗ ${err.message}`)
        } else {
          throw err
        }
      }
      if (PLATFORMS[row.id].setup) {
        const runBuf = bufferOut()
        try {
          const undoCode = await deps.setup([row.id, '--undo'], {
            env: activeEnv,
            out: runBuf,
            cwd,
            login: null,
            skipConflicts: true,
            hints: false,
          })
          if (undoCode !== 0) hadFailure = true
          rowLines.push(...runBuf.text().split('\n').filter(Boolean))
        } catch (err) {
          if (err instanceof KiokuFailure) {
            hadFailure = true
            rowLines.push(`✗ ${err.message}`)
          } else {
            throw err
          }
        }
      }
      const baseUrl = row.url ?? state.url
      if (baseUrl && row.connection !== 'none') {
        const keysUrl = `${shownUrl(baseUrl)}/settings/keys`
        if (row.who?.key?.prefix) {
          rowLines.push(
            `! ${tr()('commands.uninstall.revokeKeyWithPrefix', {
              name: row.name,
              prefix: plain(row.who.key.prefix),
              url: keysUrl,
            })}`,
          )
        } else {
          rowLines.push(
            `! ${tr()('commands.uninstall.revokeKeyNoPrefix', {
              name: row.name,
              url: keysUrl,
            })}`,
          )
        }
      }
      const backups = await detectBackupFiles(row.id, activeEnv).catch(() => [])
      if (backups.length) {
        rowLines.push(
          `· ${tr()('commands.uninstall.backupHint', {
            files: backups.map((file) => plain(file)).join(sep),
          })}`,
        )
      }
      delete state.pendingById[row.id]
      state.resultsById[row.id] = { title: tr()('tui.disable.resultTitle'), lines: rowLines }
      if (rows.length > 1) summaryLines.push(row.name, ...rowLines, '')
    }
    await refreshAll()
    if (rows.length > 1) {
      setToast(
        hadFailure ? 'warn' : 'ok',
        hadFailure
          ? tr()('tui.disable.batchPartialToast')
          : tr()('tui.disable.batchDoneToast', { count: rows.length }),
      )
      await openReportModal(tr()('tui.disable.resultTitle'), summaryLines)
    } else {
      setToast(
        hadFailure ? 'warn' : 'ok',
        hadFailure
          ? tr()('tui.disable.partialToast', { name: rows[0].name })
          : tr()('tui.disable.doneToast', { name: rows[0].name }),
      )
    }
  }

  const awaitLocalSetup = async (dir: string, code: string | null): Promise<boolean> => {
    const lines = code
      ? [
          tr()('tui.local.setupOpenedWithCode', { url: LOCAL_URL }),
          tr()('tui.local.setupCodeFallbackHint'),
        ]
      : [tr()('tui.local.setupOpenedNoCode', { url: LOCAL_URL, dir })]
    deps.open(LOCAL_URL)
    return runProgress(
      {
        title: tr()('tui.local.setupWaitTitle'),
        message: tr()('tui.local.setupWaitMsg', { url: LOCAL_URL }),
        lines,
        code,
        openUrl: LOCAL_URL,
        cancellable: true,
      },
      ({ signal }) =>
        deps.local.waitUntil(() => deps.local.setupDone(LOCAL_URL), {
          timeoutMs: 60 * 60_000,
          intervalMs: 3000,
          signal,
        }),
    )
  }

  const runLocalSetup = async () => {
    onboardingPrompted = true
    class LocalWaitCancelled extends Error {}
    const raceAbort = <T>(promise: Promise<T>, signal: AbortSignal): Promise<T> => {
      if (signal.aborted) return Promise.reject(new LocalWaitCancelled())
      return new Promise<T>((resolve, reject) => {
        const onAbort = () => reject(new LocalWaitCancelled())
        signal.addEventListener('abort', onAbort, { once: true })
        promise.then(
          (val) => {
            signal.removeEventListener('abort', onAbort)
            resolve(val)
          },
          (err) => {
            signal.removeEventListener('abort', onAbort)
            reject(err)
          },
        )
      })
    }

    const local = deps.local
    if (await local.healthy(LOCAL_URL)) {
      state.url = LOCAL_URL
      state.server = {
        url: LOCAL_URL,
        reachable: true,
        problem: null,
        needsSetup: false,
        checking: true,
      }
      state.serverEnvHint = null
      state.resultsById = {}
      state.pendingById = {}
      state.globalLog = null
      await deps.rememberServerUrl(LOCAL_URL, activeEnv).catch(() => {})
      setToast('ok', tr()('tui.local.alreadyRunningToast', { port: LOCAL_PORT }))
      await refreshAll()
      return
    }
    if (!(await local.hasCompose(activeEnv))) {
      throw new KiokuFailure(tr()('tui.wizard.noCompose'))
    }
    const rawDir = await openTextModal({
      title: tr()('tui.local.deployTitle'),
      prompt: tr()('tui.local.deployDirPrompt'),
      initialValue: defaultLocalDir(activeEnv),
      validate: (text) => ((text ?? '').trim() ? undefined : tr()('tui.wizard.dirRequired')),
    })
    if (rawDir === null) return
    const dir = expandDir(rawDir.trim(), activeEnv)
    const existing = await local.composeState(dir, activeEnv)
    let code: string | null

    try {
      if (existing === 'running') {
        const up = await runProgress(
          { title: tr()('tui.local.containerTitle'), message: tr()('tui.local.waitHealthyMsg') },
          async ({ signal }) => {
            const ready = await local.waitUntil(() => local.healthy(LOCAL_URL), {
              timeoutMs: 180_000,
              signal,
            })
            if (signal.aborted) throw new LocalWaitCancelled()
            return ready
          },
        )
        if (!up) {
          throw new KiokuFailure(tr()('tui.local.notReadyError', { dir }))
        }
        code = await local.setupCodeIn(dir)
      } else if (existing === 'stopped') {
        const ok = await openConfirmModal({
          title: tr()('tui.local.startTitle'),
          lines: [tr()('tui.local.dirLine', { dir }), tr()('tui.local.existingConfigLine')],
          question: tr()('tui.local.startNowQuestion'),
        })
        if (!ok) return
        const up = await runProgress(
          { title: tr()('tui.local.startTitle'), message: tr()('tui.local.composeUpMsg') },
          async ({ signal, update }) => {
            await raceAbort(local.composeUp(dir, activeEnv), signal)
            update(tr()('tui.local.waitReadyMsg'))
            const ready = await local.waitUntil(() => local.healthy(LOCAL_URL), {
              timeoutMs: 180_000,
              signal,
            })
            if (signal.aborted) throw new LocalWaitCancelled()
            return ready
          },
        )
        if (!up) {
          throw new KiokuFailure(tr()('tui.local.notReadyError', { dir }))
        }
        code = await local.setupCodeIn(dir)
      } else {
        if (await local.portBusy(LOCAL_PORT)) {
          throw new KiokuFailure(tr()('tui.local.portBusyError', { port: LOCAL_PORT }))
        }
        state.busyLabel = tr()('tui.local.fetchingReleaseBusy')
        paint()
        const release = await local.latestRelease()
        state.busyLabel = null
        const versionNote = release.release
          ? tr()('tui.local.versionLatestNote')
          : tr()('tui.local.versionFallbackNote', {
              problem: release.problem ?? tr()('common.unknown'),
            })
        const ok = await openConfirmModal({
          title: tr()('tui.local.prepareTitle'),
          lines: [
            tr()('tui.local.dirLine', { dir }),
            tr()('tui.local.versionLine', { tag: release.imageTag, note: versionNote }),
            tr()('tui.local.downloadLine', { ref: release.ref }),
            tr()('tui.local.secretsLine', { port: LOCAL_PORT }),
          ],
          question: tr()('tui.local.prepareQuestion'),
        })
        if (!ok) return

        let prepared
        try {
          prepared = await local.prepareDir(dir, release)
        } catch (err) {
          if (err instanceof KiokuFailure) {
            const downloadLines = manualDownload(dir, release.ref).split('\n')
            const downloadTitle = tr()('tui.local.manualDownloadTitle')
            const selected = selectedRowOf(state)
            if (selected) {
              state.resultsById[selected.id] = { title: downloadTitle, lines: downloadLines }
            } else {
              state.globalLog = { title: downloadTitle, lines: downloadLines }
            }
            await openReportModal(downloadTitle, downloadLines)
          }
          throw err
        }
        code = prepared.env.setupCode
        if (prepared.env.written) {
          const masterKeyLines = [
            tr()('tui.local.masterKeyLine1', { file: prepared.env.file }),
            tr()('tui.local.masterKeyLine2'),
          ]
          const noticeRecord: ClientLogRecord = {
            title: tr()('tui.local.deployNoticeTitle'),
            lines: masterKeyLines,
            isMasterKeyNotice: true,
          }
          const selected = selectedRowOf(state)
          if (selected) {
            state.resultsById[selected.id] = noticeRecord
          } else {
            state.globalLog = noticeRecord
          }
        }
        const up = await runProgress(
          {
            title: tr()('tui.local.startTitle'),
            message: tr()('tui.local.composeUpFirstMsg'),
            lines: prepared.env.written
              ? [tr()('tui.local.masterKeyProgressLine', { file: prepared.env.file })]
              : [tr()('tui.local.envReusedProgressLine', { file: prepared.env.file })],
          },
          async ({ signal, update }) => {
            await raceAbort(local.composeUp(dir, activeEnv), signal)
            update(tr()('tui.local.healthCheckMsg'))
            const ready = await local.waitUntil(() => local.healthy(LOCAL_URL), {
              timeoutMs: 180_000,
              signal,
            })
            if (signal.aborted) throw new LocalWaitCancelled()
            return ready
          },
        )
        if (!up) {
          throw new KiokuFailure(tr()('tui.local.notReadyError', { dir }))
        }
      }
    } catch (err) {
      if (err instanceof LocalWaitCancelled) {
        setToast('info', tr()('tui.local.waitCancelledToast'))
        return
      }
      throw err
    }

    state.url = LOCAL_URL
    state.server = {
      url: LOCAL_URL,
      reachable: true,
      problem: null,
      needsSetup: false,
      checking: true,
    }
    state.serverEnvHint = null
    state.resultsById = {}
    state.pendingById = {}
    await deps.rememberServerUrl(LOCAL_URL, activeEnv).catch(() => {})
    let readyToConnect = await local.setupDone(LOCAL_URL)
    if (!readyToConnect) {
      readyToConnect = await awaitLocalSetup(dir, code)
    }
    await refreshAll()
    const masterNotice = state.globalLog?.isMasterKeyNotice
      ? state.globalLog
      : (() => {
          const selected = selectedRowOf(state)
          const rec = selected ? state.resultsById[selected.id] : undefined
          return rec?.isMasterKeyNotice ? rec : undefined
        })()
    if (masterNotice) {
      await openReportModal(masterNotice.title, masterNotice.lines)
    }
    if (readyToConnect) {
      setToast('ok', tr()('tui.local.readyToast'))
    } else {
      setToast('warn', tr()('tui.local.setupExitedToast'))
    }
  }

  const actionLocal = () => doAction(runLocalSetup)

  const clampListScroll = () => {
    const { entries, uninstalledCount } = buildListDisplayEntries(state)
    const layout = computeLayout(
      viewport.cols,
      viewport.rows,
      entries.length,
      uninstalledCount > 0,
      Boolean(state.multiSelect),
    )
    const maxScroll = Math.max(0, entries.length - layout.itemSlots)
    const idx = entries.findIndex(
      (entry) => entry.kind === 'row' && entry.row.id === state.selectedId,
    )
    state.listScroll = Math.max(0, Math.min(state.listScroll, maxScroll))
    if (idx >= 0) {
      if (idx < state.listScroll) {
        state.listScroll = idx > 0 && entries[idx - 1]?.kind === 'divider' ? idx - 1 : idx
      } else if (idx >= state.listScroll + layout.itemSlots) {
        state.listScroll = Math.min(maxScroll, idx - layout.itemSlots + 1)
      }
    }
  }

  const clampDetailScroll = () => {
    const cap = detailMaxScroll(state, viewport.cols, viewport.rows, theme, activeLocale)
    state.detailScroll = Math.max(0, Math.min(state.detailScroll, cap))
  }

  const moveSelection = (delta: number) => {
    const { visible } = visiblePlatformRows(state)
    if (!visible.length) return
    const idx = visible.findIndex((row) => row.id === state.selectedId)
    const cur = idx >= 0 ? idx : 0
    const next = (cur + delta + visible.length) % visible.length
    state.selectedId = visible[next].id
    state.detailScroll = 0
    clampListScroll()
    paint()
  }

  const handleGlobalKey = (str: string, key: LineInputKey, done: (code: number) => void) => {
    if (key.ctrl && (key.name === 'c' || key.name === 'd')) {
      done(0)
      return
    }
    if (str === 'q' || str === 'Q') {
      if (busy) {
        setToast('warn', tr()('tui.action.busyQuitWarn'))
        return
      }
      done(0)
      return
    }
    if (key.name === 'escape') {
      if (state.multiSelect) {
        exitMultiSelect()
        paint()
        return
      }
      if (state.toast) {
        state.toast = null
        paint()
        return
      }
      const row = selectedRowOf(state)
      if (row && state.resultsById[row.id]) {
        delete state.resultsById[row.id]
        state.detailScroll = 0
        paint()
      } else if (state.globalLog) {
        state.globalLog = null
        state.detailScroll = 0
        paint()
      }
      return
    }
    if (busy) return

    if (key.name === 'up' || str === 'k') {
      moveSelection(-1)
      return
    }
    if (key.name === 'down' || str === 'j') {
      moveSelection(1)
      return
    }
    if (key.name === 'tab') {
      state.showUninstalled = !state.showUninstalled
      syncSelected()
      clampListScroll()
      clampDetailScroll()
      paint()
      return
    }
    if (str === '[' || key.name === 'pageup') {
      const cap = detailMaxScroll(state, viewport.cols, viewport.rows, theme, activeLocale)
      state.detailScroll = Math.max(0, Math.min(state.detailScroll, cap) - 4)
      paint()
      return
    }
    if (str === ']' || key.name === 'pagedown') {
      const cap = detailMaxScroll(state, viewport.cols, viewport.rows, theme, activeLocale)
      state.detailScroll = Math.min(cap, state.detailScroll + 4)
      paint()
      return
    }
    if (key.name === 'space' || str === ' ') {
      const row = selectedRowOf(state)
      if (!row) return
      const set = new Set(state.checkedIds ?? [])
      if (!state.multiSelect) {
        state.multiSelect = true
        set.add(row.id)
      } else if (set.has(row.id)) {
        set.delete(row.id)
      } else {
        set.add(row.id)
      }
      state.checkedIds = [...set]
      state.detailScroll = 0
      clampListScroll()
      paint()
      return
    }
    if (str === 'a') {
      const { visible } = visiblePlatformRows(state)
      if (!visible.length) return
      if (!state.multiSelect) {
        state.multiSelect = true
        const installed = visible
          .filter((row) => effectivePresence(row) === 'installed')
          .map((row) => row.id)
        state.checkedIds = installed.length ? installed : visible.map((row) => row.id)
      } else {
        const current = new Set(state.checkedIds ?? [])
        const allChecked = visible.every((row) => current.has(row.id))
        state.checkedIds = allChecked ? [] : visible.map((row) => row.id)
      }
      state.detailScroll = 0
      clampListScroll()
      paint()
      return
    }
    if (key.name === 'return' || key.name === 'enter') {
      void actionEnter()
      return
    }
    if (str === 'm') {
      void actionMenu()
      return
    }
    if (str === 'c' || str === 'y') {
      void actionCopyMenu()
      return
    }
    if (str === 'U') {
      void actionCheckUpdates()
      return
    }
    if (str === 'M') {
      void actionMigrateLegacy()
      return
    }
    if (str === 'p') {
      void actionPlugin()
      return
    }
    if (str === 'd') {
      void actionDoctor(false)
      return
    }
    if (str === 'D') {
      void actionDoctor(true)
      return
    }
    if (str === 'i') {
      void actionImport()
      return
    }
    if (str === 'x') {
      void actionClean()
      return
    }
    if (str === 's') {
      void actionServer()
      return
    }
    if (str === 'l') {
      void actionLocal()
      return
    }
    if (str === 'L') {
      void actionLanguage()
      return
    }
    if (str === 'o') {
      openWebConsole()
      return
    }
    if (str === 'r') {
      void doAction(async () => {
        setToast('info', tr()('tui.action.refreshing'))
        await refreshAll()
        state.toast = null
      })
      return
    }
    if (str === '?') {
      void openHelpModal()
    }
  }

  viewport.enter()
  const ttyIn = stdin as KeypressInput
  const wasRaw = ttyIn.isRaw ?? false
  emitKeypressEvents(ttyIn as unknown as NodeJS.ReadableStream)
  try {
    if (ttyIn.isTTY) ttyIn.setRawMode?.(true)
  } catch {
    // 忽略非原生 TTY
  }
  ttyIn.resume?.()

  return await new Promise<number>((resolve, reject) => {
    const cleanup = () => {
      if (settled) return false
      settled = true
      autoUpdateAbort?.abort()
      autoUpdateAbort = null
      if (spinTimer) {
        clearInterval(spinTimer)
        spinTimer = null
      }
      ttyIn.off?.('keypress', onKeypress)
      ttyIn.off?.('end', onEnd)
      ttyIn.off?.('error', onEnd)
      if (out.isTTY && typeof out.off === 'function') {
        out.off('resize', onResize)
      }
      try {
        if (ttyIn.isTTY) ttyIn.setRawMode?.(wasRaw)
      } catch {
        // 终端已关闭
      }
      ttyIn.pause?.()
      viewport.dispose()
      return true
    }

    const finish = (code: number) => {
      if (cleanup()) resolve(code)
    }

    onRequestExit = finish

    onUnexpectedError = (err: unknown) => {
      if (cleanup()) reject(err)
    }

    const onKeypress = (...args: unknown[]) => {
      if (settled) return
      const str = typeof args[0] === 'string' ? args[0] : ''
      const key = (args[1] as LineInputKey | undefined) ?? {}
      if (modalHandler) {
        modalHandler(str, key)
        return
      }
      handleGlobalKey(str, key, finish)
    }

    const onResize = () => {
      clampListScroll()
      clampDetailScroll()
      viewport.resetDiff()
      paint()
    }

    const onEnd = () => finish(0)

    ttyIn.on?.('keypress', onKeypress)
    ttyIn.once?.('end', onEnd)
    ttyIn.once?.('error', onEnd)
    if (out.isTTY && typeof out.on === 'function') {
      out.on('resize', onResize)
    }

    paint()
    void refreshAll().catch((err) => onUnexpectedError?.(err))
  })
}
