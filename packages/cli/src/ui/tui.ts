// @kioku-memory/cli 全屏交互式客户端控制台：左客户端列表 + 右详情与指引 + 弹出层交互，
// 专注于本机各 AI 客户端插件接入、授权、诊断、冲突清理与本地记忆迁移；记忆编排与系统设置引导至网页端。

import { emitKeypressEvents } from 'node:readline'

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
} from '../core.ts'
import { doctor } from '../doctor.ts'
import { rememberServerUrl } from '../identity.ts'
import {
  LOCALE_NATIVE_NAMES,
  detectLocale,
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
  CLI_VERSION,
  formatHandshakeLines,
  installPlugin,
  removeManagedAgyPlugin,
  verifyConnectionHandshake,
} from '../installer.ts'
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
  canDisable,
  connectCandidates,
  connectionText,
  defaultServerUrl,
  effectivePresence,
  formatPlatformSurfaces,
  migrationCandidates,
  scanLocalPlatform,
  serverEnvHint,
  serverHealth,
  verifyPlatformRemote,
  type PanelServer,
  type PanelState,
  type PlatformRow,
} from '../panel.ts'
import { getPlatformInstallGuide, PLATFORMS } from '../platforms.ts'
import { setup } from '../setup.ts'
import type { Env, Reader, TargetConfig } from '../types.ts'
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
  verifyConnectionHandshake,
  removeManagedAgyPlugin,
  setup,
  doctor,
  planMigration,
  migrateCommand,
  planImport,
  writeImport,
  removeConflicts,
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

function isPrimaryRow(row: PlatformRow): boolean {
  return (
    effectivePresence(row) === 'installed' ||
    row.connection !== 'none' ||
    Boolean(row.conflicts?.length)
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
    visible: state.showUninstalled ? state.platforms : primary,
    primaryCount: primary.length,
    uninstalledCount: uninstalled.length,
  }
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

function renderTopBar(
  state: TuiState,
  cols: number,
  theme: CliTheme,
  locale: Locale,
  splitCol?: number,
): [string, string] {
  const tr = tFor(locale)
  const stamp = theme.brandStamp(tr('tui.brandStamp'))
  const ver = cols >= 62 ? ` ${theme.muted(`v${plain(state.version)}`)}` : ''
  const left = ` ${stamp}  ${theme.bold('kioku-plugins')}${ver}`

  let right: string
  const { server } = state
  const spinner = SPINNER_FRAMES[state.spinnerFrame % SPINNER_FRAMES.length]
  if (!server) {
    right = state.url
      ? `${theme.accent(spinner)} ${shownUrl(state.url)}`
      : cols >= 68
        ? `${theme.warn(tr('tui.topBar.unsetWide'))}${theme.muted(tr('tui.topBar.unsetWideHint'))}`
        : `${theme.warn(tr('tui.topBar.unsetNarrow'))}${theme.muted(tr('tui.topBar.unsetNarrowHint'))}`
  } else if (server.checking) {
    right = `${theme.accent(spinner)} ${shownUrl(server.url)}${theme.muted(tr('tui.topBar.connecting'))}`
  } else if (!server.reachable) {
    right = `${theme.error('✗')} ${shownUrl(server.url)} · ${theme.error(
      tr('tui.topBar.unreachable', { problem: server.problem ?? tr('tui.topBar.unknownError') }),
    )}`
  } else if (server.problem) {
    right = `${theme.error('!')} ${shownUrl(server.url)} · ${theme.error(server.problem)}`
  } else if (server.needsSetup) {
    right = `${theme.warn('!')} ${shownUrl(server.url)} · ${theme.warn(tr('tui.topBar.needsSetup'))}`
  } else {
    const verNote = server.version ? ` ${plain(server.version)}` : ''
    right = `${theme.ok('●')} ${shownUrl(server.url)}${theme.muted(verNote)}`
  }

  const leftW = displayWidth(left)
  const rightBudget = Math.max(12, cols - leftW - 3)
  const rightShown = truncateWidth(right, rightBudget)
  const gap = Math.max(1, cols - leftW - displayWidth(rightShown) - 1)
  const topLine = theme.barSurface(fitWidth(`${left}${' '.repeat(gap)}${rightShown}`, cols))
  const ruleLine = theme.hairline(horizontalRule(cols, '┬', splitCol))
  return [topLine, ruleLine]
}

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
  if (row.connection === 'invalid' || row.connection === 'broken') {
    const txt = connectionText(row, locale)
    return { icon: theme.error('✗'), status: txt, coloredStatus: theme.error(txt) }
  }
  if (row.conflicts?.some((c) => c.removable)) {
    const txt = row.connection === 'ok' ? tr('tui.badge.conflict') : connectionText(row, locale)
    return { icon: theme.error('!'), status: txt, coloredStatus: theme.error(txt) }
  }
  const presence = effectivePresence(row)
  if (row.connection === 'ok') {
    if (row.otherServer) {
      const txt = tr('tui.badge.otherServer')
      return { icon: theme.warn('!'), status: txt, coloredStatus: theme.warn(txt) }
    }
    if (presence === 'absent') {
      const txt = tr('tui.badge.clientAbsent')
      return { icon: theme.warn('!'), status: txt, coloredStatus: theme.warn(txt) }
    }
    if (presence === 'config-only') {
      const txt = tr('tui.badge.noExecutable')
      return { icon: theme.warn('!'), status: txt, coloredStatus: theme.warn(txt) }
    }
    if (row.plugin === false) {
      const txt = tr('tui.badge.pluginMissing')
      return { icon: theme.warn('!'), status: txt, coloredStatus: theme.warn(txt) }
    }
    if (row.memory === 'on') {
      const txt = tr('tui.badge.memoryOn')
      return { icon: theme.warn('!'), status: txt, coloredStatus: theme.warn(txt) }
    }
    const txt = tr('tui.badge.connected')
    return { icon: theme.ok('●'), status: txt, coloredStatus: theme.ok(txt) }
  }
  if (row.connection === 'manual') {
    if (row.plugin) {
      const txt = tr('tui.badge.pluginEnabled')
      return { icon: theme.ok('•'), status: txt, coloredStatus: theme.ok(txt) }
    }
    const txt = tr('tui.badge.notConnected')
    return { icon: theme.muted('○'), status: txt, coloredStatus: theme.muted(txt) }
  }
  if (row.connection === 'unknown') {
    const txt = tr('tui.badge.unknown')
    return { icon: theme.muted('?'), status: txt, coloredStatus: theme.muted(txt) }
  }
  if (row.connection === 'none' && presence === 'config-only') {
    const txt = tr('tui.badge.configOnly')
    return { icon: theme.muted('○'), status: txt, coloredStatus: theme.muted(txt) }
  }
  const txt = connectionText(row, locale)
  return { icon: theme.muted('○'), status: txt, coloredStatus: theme.muted(txt) }
}

function renderClientList(
  state: TuiState,
  width: number,
  height: number,
  theme: CliTheme,
  locale: Locale,
): string[] {
  const tr = tFor(locale)
  const { visible, primaryCount, uninstalledCount } = visiblePlatformRows(state)
  const selectedIdx = Math.max(
    0,
    visible.findIndex((row) => row.id === state.selectedId),
  )
  const hasToggle = uninstalledCount > 0
  const itemSlots = Math.max(1, height - 2 - (hasToggle ? 1 : 0))

  let scroll = Math.max(0, state.listScroll)
  if (selectedIdx < scroll) scroll = selectedIdx
  if (selectedIdx >= scroll + itemSlots) scroll = selectedIdx - itemSlots + 1
  scroll = Math.max(0, Math.min(scroll, Math.max(0, visible.length - itemSlots)))

  const connectedCount = state.platforms.filter(
    (p) => p.connection === 'ok' && !p.otherServer,
  ).length
  const pager = visible.length > itemSlots ? ` · ${selectedIdx + 1}/${visible.length}` : ''
  const titleLeft = ` ${theme.bold(tr('tui.list.title'))}`
  const stats =
    primaryCount > 0
      ? connectedCount > 0
        ? `${theme.ok(String(connectedCount))}${theme.muted(
            tr('tui.list.connectedSuffix', { total: primaryCount, pager }),
          )}`
        : theme.muted(tr('tui.list.connectedZero', { total: primaryCount, pager }))
      : theme.muted(tr('tui.list.noneDetected', { pager }))
  const headGap = Math.max(1, width - displayWidth(titleLeft) - displayWidth(stats) - 1)
  const headerLine = fitWidth(`${titleLeft}${' '.repeat(headGap)}${stats}`, width)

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
    const slice = visible.slice(scroll, scroll + itemSlots)
    for (let i = 0; i < slice.length; i++) {
      const row = slice[i]
      const active = scroll + i === selectedIdx
      const pointer = active ? (theme.color ? `${theme.accent('┃')} ` : '› ') : '  '
      const badge = rowBadge(row, state.spinnerFrame, theme, locale)
      const statusW = displayWidth(badge.status)
      const nameBudget = Math.max(6, width - 5 - statusW - 1)
      const rawName = truncateWidth(row.name, nameBudget)
      const nameShown = active ? theme.bold(rawName) : rawName
      const leftPart = `${pointer}${badge.icon} ${nameShown}`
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

function buildDetailBody(
  state: TuiState,
  row: PlatformRow | null,
  width: number,
  theme: CliTheme,
  locale: Locale,
): string[] {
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

  // 服务与权限区块
  out.push(sectionHeader(tr('tui.detail.serviceSection'), width, theme))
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
    const perms = [
      key.canWrite ? tr('tui.detail.permWrite') : tr('tui.detail.permReadOnly'),
      key.canResolveCredentials ? tr('tui.detail.permCredAllow') : tr('tui.detail.permCredDeny'),
    ]
    out.push(...kvLines(tr('tui.detail.labelPerms'), perms.join(' · '), width, theme, locale))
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
    out.push(
      ...kvLines(
        tr('tui.detail.labelConfiguredUrl'),
        theme.warn(shownUrl(row.url)),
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
      ? theme.ok(tr('tui.detail.pluginInstalled'))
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

  if (row.conflicts?.length) {
    out.push(
      ...kvLines(
        tr('tui.detail.labelConflicts'),
        theme.error(`! ${conflictToolsText(row.conflicts, locale)}`),
        width,
        theme,
        locale,
      ),
    )
    for (const conflict of row.conflicts) {
      const kind = conflict.removable
        ? tr('tui.detail.conflictRemovable')
        : tr('tui.detail.conflictHint')
      pushWrapped(`${kind} · ${conflict.summary}`, '    ')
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
  const safeCols = Math.max(48, cols)
  const safeRows = Math.max(12, rows)
  const bodyRows = Math.max(4, safeRows - 4)
  let width: number
  let height: number
  if (safeCols >= 84) {
    const leftWidth = Math.min(36, Math.max(28, Math.floor(safeCols * 0.34)))
    width = safeCols - leftWidth - 3
    height = bodyRows
  } else {
    const { visible } = visiblePlatformRows(state)
    const listHeight = Math.min(
      Math.max(4, Math.floor(bodyRows * 0.45)),
      Math.max(4, visible.length + 3),
    )
    width = safeCols
    height = Math.max(2, bodyRows - listHeight - 1)
  }
  const row = selectedRowOf(state)
  const bodyLines = buildDetailBody(state, row, width, theme, locale)
  const contentSlots = Math.max(1, height - 2)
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

  const titleBadge = row ? rowBadge(row, state.spinnerFrame, theme, locale) : null
  const scrollNote =
    bodyLines.length > contentSlots
      ? theme.muted(
          ` ${scroll + 1}-${Math.min(bodyLines.length, scroll + contentSlots)}/${bodyLines.length} · [/]`,
        )
      : ''

  let headerLine: string
  if (!row || !titleBadge) {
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

function renderBottomBar(
  state: TuiState,
  cols: number,
  theme: CliTheme,
  locale: Locale,
  splitCol?: number,
): [string, string] {
  const tr = tFor(locale)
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
  const { uninstalledCount } = visiblePlatformRows(state)
  const anyRemovableConflict =
    Boolean(row?.conflicts?.some((c) => c.removable)) ||
    state.platforms.some((p) => p.conflicts?.some((c) => c.removable))

  const unconfigured = !state.url && !state.server
  const items: string[] = [theme.keycap('↑↓', tr('tui.key.select'))]
  if (unconfigured) {
    items.push(theme.keycap('s', tr('tui.key.configureServer')))
    items.push(theme.keycap('l', tr('tui.key.startLocal')))
  }
  let hasPluginKey = false
  if (
    ready &&
    migrationCandidates({ server: state.server, platforms: state.platforms }).length > 0
  ) {
    items.push(theme.keycap('M', tr('tui.key.migrate')))
  }
  if (row && ready) {
    if (row.connection === 'invalid') {
      items.push(theme.keycap('Enter', tr('tui.key.reauth')))
    } else if (row.connection !== 'ok' || row.otherServer) {
      if (PLATFORMS[row.id].setup) items.push(theme.keycap('Enter', tr('tui.key.connect')))
    } else if (row.plugin === false) {
      items.push(theme.keycap('p', tr('tui.key.installPlugin')))
      hasPluginKey = true
    }
  }
  if (ready && connectCandidates(state).length > 0) {
    items.push(theme.keycap('a', tr('tui.key.batch')))
  }
  if (row) {
    if (!hasPluginKey) items.push(theme.keycap('p', tr('tui.key.plugin')))
    items.push(theme.keycap('d', tr('tui.key.doctor')))
  }
  if (canMigrateRow(row, ready)) items.push(theme.keycap('i', tr('tui.key.import')))
  if (anyRemovableConflict) items.push(theme.keycap('x', tr('tui.key.clean')))
  if (canDisableClaudeMemory(row)) items.push(theme.keycap('m', tr('tui.key.claudeMemory')))
  if (row && canDisable(row)) items.push(theme.keycap('u', tr('tui.key.disconnect')))
  if (!unconfigured) {
    items.push(theme.keycap('s', tr('tui.key.server')))
    if (!state.server || !state.server.reachable || isLocalUrl(state.url)) {
      items.push(theme.keycap('l', tr('tui.key.docker')))
    }
  }
  if (state.url) items.push(theme.keycap('o', tr('tui.key.web')))
  if (manualInstallCommands(row).length || state.url) {
    items.push(theme.keycap('y', tr('tui.key.copy')))
  }
  if (uninstalledCount > 0) items.push(theme.keycap('Tab', tr('tui.key.uninstalled')))
  items.push(theme.keycap('r', tr('tui.key.refresh')))

  const tail =
    cols >= 68
      ? ` ${theme.keycap('L', tr('tui.key.lang'))}  ${theme.keycap('?', tr('tui.key.help'))}  ${theme.keycap('q', tr('tui.key.quit'))} `
      : ` ${theme.keycap('L', tr('tui.key.langShort'))} ${theme.keycap('?', tr('tui.key.help'))} ${theme.keycap('q', tr('tui.key.quit'))} `
  const tailW = displayWidth(tail)
  const budget = Math.max(8, cols - tailW - 1)
  let bar = ' '
  for (const item of items) {
    const piece = bar === ' ' ? item : `  ${item}`
    if (displayWidth(bar) + displayWidth(piece) > budget) break
    bar += piece
  }
  const tailGap = Math.max(1, cols - displayWidth(bar) - tailW)
  const shortcutRow = theme.barSurface(fitWidth(`${bar}${' '.repeat(tailGap)}${tail}`, cols))
  return [statusRow, shortcutRow]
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
    const lines = [
      modal.prompt,
      '',
      `${theme.rule('>')} ${rendered.text}`,
      ...(modal.error ? ['', theme.error(`! ${modal.error}`)] : []),
      '',
      theme.muted(tr('tui.modal.textHint')),
    ]
    return renderBox({ title: modal.title, width, theme, sections: [{ lines }] })
  }

  if (modal.kind === 'confirm') {
    const width = Math.min(maxBoxWidth, 72)
    const maxLines = Math.max(3, rows - 10)
    const wrapped: string[] = []
    for (const line of modal.lines) {
      wrapped.push(...wrapWidth(line, width - 6))
    }
    const clipped =
      wrapped.length > maxLines
        ? [
            ...wrapped.slice(0, maxLines - 1),
            theme.muted(tr('tui.modal.omittedLines', { count: wrapped.length - maxLines + 1 })),
          ]
        : wrapped
    const yesBtn = modal.value
      ? `${modal.danger ? theme.error('●') : theme.ok('●')} ${theme.bold(modal.yesLabel)}`
      : `${theme.muted('○')} ${modal.yesLabel}`
    const noBtn = !modal.value
      ? `${theme.ok('●')} ${theme.bold(modal.noLabel)}`
      : `${theme.muted('○')} ${modal.noLabel}`
    const buttons = `${yesBtn}   /   ${noBtn}`
    const hint = theme.muted(tr('tui.modal.confirmHint'))
    const choiceLines =
      displayWidth(`${buttons}   ${hint}`) <= width - 6
        ? [theme.bold(modal.question), `${buttons}   ${hint}`]
        : [theme.bold(modal.question), buttons, ...wrapWidth(hint, width - 6)]
    const sections = [...(clipped.length ? [{ lines: clipped }] : []), { lines: choiceLines }]
    return renderBox({ title: modal.title, width, theme, sections })
  }

  if (modal.kind === 'multiselect') {
    const width = Math.min(maxBoxWidth, 68)
    const maxOpts = Math.max(3, rows - 10)
    const scroll = Math.max(0, Math.min(modal.scroll, Math.max(0, modal.options.length - maxOpts)))
    const slice = modal.options.slice(scroll, scroll + maxOpts)
    const selectedSet = new Set(modal.selected)
    const optLines = slice.map((opt, idx) => {
      const realIdx = scroll + idx
      const ptr = realIdx === modal.cursor ? theme.bold('›') : ' '
      const box = selectedSet.has(opt.value) ? theme.ok('[✓]') : theme.muted('[ ]')
      const label = realIdx === modal.cursor ? theme.bold(opt.label) : opt.label
      const hint = opt.hint ? theme.muted(` (${opt.hint})`) : ''
      return `${ptr} ${box} ${label}${hint}`
    })
    const hintLines = wrapWidth(tr('tui.modal.multiselectHint'), Math.max(16, width - 6)).map(
      (line) => theme.muted(line),
    )
    const lines = [
      modal.prompt,
      '',
      ...optLines,
      ...(modal.error ? ['', theme.error(`! ${modal.error}`)] : []),
      '',
      ...hintLines,
    ]
    return renderBox({ title: modal.title, width, theme, sections: [{ lines }] })
  }

  if (modal.kind === 'language') {
    const width = Math.min(maxBoxWidth, 56)
    const innerTextWidth = Math.max(16, width - 6)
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
    const lines = [modal.prompt, '', ...optLines, '', ...footerLines]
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
    const urlLines =
      displayWidth(openLine) <= width - 4 ? [openLine] : wrapWidth(openLine, width - 4)
    const codeBoxTop = `${theme.rule('┌')}${theme.rule('─'.repeat(innerWidth))}${theme.rule('┐')}`
    const codeBoxMidLeft = `${theme.rule('│')}  ${theme.bold(truncateWidth(spaced, innerWidth - 4))}  ${theme.rule('│')}`
    const codeBoxBot = `${theme.rule('└')}${theme.rule('─'.repeat(innerWidth))}${theme.rule('┘')}`
    const inlineStatus = displayWidth(`${codeBoxMidLeft}  ${statusTag}`) <= width - 4
    const codeLines = inlineStatus
      ? [codeBoxTop, `${codeBoxMidLeft}  ${statusTag}`, codeBoxBot]
      : [codeBoxTop, codeBoxMidLeft, codeBoxBot, statusTag]
    const inlineFooter = displayWidth(footerLeft) + 2 + displayWidth(clock) <= width - 4
    const footerLines = inlineFooter
      ? [
          `${footerLeft}${' '.repeat(Math.max(2, width - 4 - displayWidth(footerLeft) - displayWidth(clock)))}${clock}`,
        ]
      : [
          ...wrapWidth(footerLeft, Math.max(16, width - 4)),
          `${' '.repeat(Math.max(0, width - 4 - displayWidth(clock)))}${clock}`,
        ]
    return renderBox({
      title: modal.title,
      width,
      theme,
      sections: [
        {
          lines: [...codeLines, '', ...urlLines, '', ...footerLines],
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

  // help / report
  const maxWidth = modal.kind === 'report' ? Math.min(maxBoxWidth, 92) : Math.min(maxBoxWidth, 76)
  const maxLines = Math.max(5, rows - 6)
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
  const bodyCap = Math.max(3, maxLines - 2)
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
  const safeCols = Math.max(48, cols)
  const safeRows = Math.max(12, rows)
  const wide = safeCols >= 84
  const leftWidth = wide ? Math.min(36, Math.max(28, Math.floor(safeCols * 0.34))) : safeCols
  const splitCol = wide ? leftWidth + 1 : undefined
  const [top0, top1] = renderTopBar(state, safeCols, theme, locale, splitCol)
  const [bot0, bot1] = renderBottomBar(state, safeCols, theme, locale, splitCol)
  const bodyRows = Math.max(4, safeRows - 4)

  const bodyLines: string[] = []
  if (wide) {
    const rightWidth = safeCols - leftWidth - 3
    const leftPane = renderClientList(state, leftWidth, bodyRows, theme, locale)
    const rightPane = renderClientDetail(state, rightWidth, bodyRows, theme, locale)
    const sep = theme.hairline(' │ ')
    const cross = theme.hairline('─┼─')
    for (let i = 0; i < bodyRows; i++) {
      bodyLines.push(
        `${fitWidth(leftPane[i] ?? '', leftWidth)}${i === 1 ? cross : sep}${fitWidth(rightPane[i] ?? '', rightWidth)}`,
      )
    }
  } else {
    const { visible } = visiblePlatformRows(state)
    const listHeight = Math.min(
      Math.max(4, Math.floor(bodyRows * 0.45)),
      Math.max(4, visible.length + 3),
    )
    const detailHeight = Math.max(2, bodyRows - listHeight - 1)
    bodyLines.push(...renderClientList(state, safeCols, listHeight, theme, locale))
    bodyLines.push(theme.hairline('─'.repeat(safeCols)))
    bodyLines.push(...renderClientDetail(state, safeCols, detailHeight, theme, locale))
  }

  const base = [top0, top1, ...bodyLines.slice(0, bodyRows), bot0, bot1]
  while (base.length < safeRows) base.push(' '.repeat(safeCols))
  return state.modal ? overlayModal(base, state.modal, safeCols, safeRows, theme, locale) : base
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

  const syncSpinner = () => {
    const active =
      !settled &&
      Boolean(
        state.busyLabel || state.server?.checking || state.platforms.some((row) => row.checking),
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

  const syncSelected = () => {
    const { visible } = visiblePlatformRows(state)
    if (!visible.length) {
      state.selectedId = ''
      return
    }
    if (!visible.some((row) => row.id === state.selectedId)) {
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
    const locals = await Promise.all(
      ids.map((id) => deps.scanLocalPlatform(id, { env: scanEnv, cwd, url })),
    )
    if (gen !== scanGen) return

    state.platforms = locals.map(({ row }) =>
      state.pendingById[row.id] ? { ...row, pending: state.pendingById[row.id] } : row,
    )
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

    for (const { row, config } of locals) {
      if (!config) continue
      tasks.push(
        deps.verifyPlatformRemote(row, config, scanLocale).then((verified) => {
          if (gen !== scanGen) return
          const idx = state.platforms.findIndex((p) => p.id === row.id)
          if (idx >= 0) {
            state.platforms[idx] = state.pendingById[row.id]
              ? { ...verified, pending: state.pendingById[row.id] }
              : verified
            paint()
          }
        }),
      )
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
    initialValue = true,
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
      const modal: TuiModal = {
        kind: 'confirm',
        title,
        lines,
        question,
        yesLabel,
        noLabel,
        value: initialValue,
        danger,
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
        if (key.name === 'left' || key.name === 'right' || key.name === 'tab' || str === ' ') {
          modal.value = !modal.value
          paint()
        } else if (str === 'y' || str === 'Y') finish(true)
        else if (str === 'n' || str === 'N') finish(false)
        else if (key.name === 'return' || key.name === 'enter') finish(modal.value)
      }
    })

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
      const modal: TuiModal = {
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
          const maxOpts = Math.max(3, viewport.rows - 9)
          if (modal.cursor < modal.scroll) modal.scroll = modal.cursor
          else if (modal.cursor >= modal.scroll + maxOpts) modal.scroll = modal.cursor - maxOpts + 1
          paint()
        } else if (key.name === 'down' || str === 'j') {
          modal.cursor = (modal.cursor + 1) % options.length
          const maxOpts = Math.max(3, viewport.rows - 9)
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
        const maxLines = Math.max(5, viewport.rows - 6)
        const bodyCap = Math.max(3, maxLines - 2)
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
          tr()('tui.help.lineBatch'),
          tr()('tui.help.lineMigrate'),
          tr()('tui.help.linePlugin'),
          tr()('tui.help.lineDoctor'),
          tr()('tui.help.lineImport'),
          tr()('tui.help.lineClean'),
          tr()('tui.help.lineMemory'),
          tr()('tui.help.lineDisable'),
          tr()('tui.help.lineServerLocal'),
          tr()('tui.help.lineOpenCopy'),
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
        const maxLines = Math.max(5, viewport.rows - 6)
        const total = wrappedModalLines(modal.lines, boxW).length
        const needsScroll = total > maxLines
        if (needsScroll) {
          const bodyCap = Math.max(3, maxLines - 2)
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

  const actionEnter = () =>
    doAction(async () => {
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
        setToast('warn', tr()('tui.action.setServerFirst'))
        return
      }
      if (!row) return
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
      if (row.connection === 'ok' && !row.otherServer) {
        if (row.plugin === false) {
          await actionPluginInternal(row)
        } else {
          setToast('info', tr()('tui.action.alreadyConnected', { name: row.name }))
        }
        return
      }
      if (!PLATFORMS[row.id].setup) {
        setToast('info', tr()('tui.action.manualSetupNeeded', { name: row.name }))
        return
      }
      await connectIds([row.id])
    })

  const actionBatchConnect = () =>
    doAction(async () => {
      if (!isServerReady(state.server)) {
        setToast('warn', tr()('tui.action.needServerReady'))
        return
      }
      const panelState: PanelState = { server: state.server, platforms: state.platforms }
      const candidates = connectCandidates(panelState)
      if (!candidates.length) {
        setToast('info', tr()('tui.action.noConnectCandidates'))
        return
      }
      const picked = await openMultiselectModal({
        title: tr()('tui.action.batchTitle'),
        prompt: tr()('tui.action.batchPrompt'),
        options: candidates.map((row) => {
          const presence = effectivePresence(row)
          const surfaces = row.surfaces ?? []
          let hint: string | undefined
          if (presence === 'installed') {
            if (surfaces.length > 1) {
              hint = formatPlatformSurfaces(row, activeLocale) ?? undefined
            } else if (row.installKind === 'ide' || surfaces[0] === 'ide') {
              hint =
                row.cmdSource === 'embedded'
                  ? tr()('tui.action.hintIdeEmbedded')
                  : tr()('tui.action.hintIde')
            } else if (row.installKind === 'desktop' || surfaces[0] === 'desktop') {
              hint =
                row.cmdSource === 'embedded'
                  ? tr()('tui.action.hintDesktopEmbedded')
                  : tr()('tui.action.hintDesktop')
            } else if (row.detectedByEnv && !surfaces.length) {
              hint = tr()('tui.action.hintCurrentSession')
            }
          } else {
            hint =
              presence === 'config-only'
                ? tr()('tui.wizard.hintConfigOnly')
                : tr()('tui.action.hintNotDetected')
          }
          return {
            value: row.id,
            label: row.name,
            ...(hint ? { hint } : {}),
          }
        }),
        initialValues: candidates
          .filter((r) => effectivePresence(r) === 'installed')
          .map((r) => r.id),
      })
      if (!picked || !picked.length) return
      await connectIds(picked)
    })

  const actionPluginInternal = async (row: PlatformRow) => {
    const upgrade = row.plugin === true
    if (upgrade) {
      const ok = await openConfirmModal({
        title: tr()('tui.plugin.upgradeTitle', { name: row.name }),
        lines: [tr()('tui.plugin.upgradeLine')],
        question: tr()('tui.plugin.confirmQuestion'),
      })
      if (!ok) return
    }
    state.busyLabel = upgrade
      ? tr()('tui.plugin.upgradingBusy', { name: row.name })
      : tr()('tui.plugin.installingBusy', { name: row.name })
    paint()
    const res = await deps.installPlugin(row.id, { env: activeEnv, cwd, upgrade })
    const lines: string[] = [
      `${res.status === 'failed' ? '✗' : res.status === 'manual' ? '!' : '✓'} ${res.message}`,
    ]
    if (res.commands?.length && res.status === 'manual') {
      lines.push('', tr()('tui.connect.manualRunHeader'), ...res.commands.map((cmd) => `  ${cmd}`))
      if (res.after) lines.push('', res.after)
    }
    const cfg = await PLATFORMS[row.id].readConfig?.(activeEnv).catch(() => null)
    if (cfg) {
      const handshake = await deps.verifyConnectionHandshake(row.id, cfg, { env: activeEnv })
      lines.push(...formatHandshakeLines(handshake, activeLocale))
    }
    state.resultsById[row.id] = { title: tr()('tui.wizard.pluginConnectivityTitle'), lines }
    await refreshAll()
    setToast(
      res.status === 'failed' ? 'error' : res.status === 'manual' ? 'warn' : 'ok',
      res.message,
    )
  }

  const actionPlugin = () =>
    doAction(async () => {
      const row = selectedRowOf(state)
      if (!row) return
      await actionPluginInternal(row)
    })

  const actionDoctor = (all: boolean) =>
    doAction(async () => {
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
    })

  const actionImport = () =>
    doAction(async () => {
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
      state.pendingById[row.id] = pendingOf(plan)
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
      const code = await deps.writeImport(config, plan, { out: writeBuf })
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
    })

  const actionMigrateLegacy = () => doAction(() => migrateLegacyInternal())

  const actionClean = () =>
    doAction(async () => {
      const row = selectedRowOf(state)
      const conflicted = state.platforms.filter((p) => p.conflicts?.some((c) => c.removable))
      if (!conflicted.length) {
        setToast('info', tr()('tui.clean.noneFound'))
        return
      }
      let targetIds: string[]
      if (row?.conflicts?.some((c) => c.removable)) {
        targetIds = [row.id]
      } else if (conflicted.length === 1) {
        targetIds = [conflicted[0].id]
      } else {
        const picked = await openMultiselectModal({
          title: tr()('tui.clean.selectTitle'),
          prompt: tr()('tui.clean.selectPrompt'),
          options: conflicted.map((p) => ({
            value: p.id,
            label: p.name,
            hint: conflictToolsText(
              p.conflicts!.filter((c) => c.removable),
              activeLocale,
            ),
          })),
          initialValues: conflicted.map((p) => p.id),
        })
        if (!picked || !picked.length) return
        targetIds = picked
      }
      const items = state.platforms
        .filter((p) => targetIds.includes(p.id))
        .flatMap((p) => p.conflicts!.filter((c) => c.removable))
      const ok = await openConfirmModal({
        title: tr()('tui.clean.confirmTitle'),
        lines: formatConflicts(items, PLATFORMS, activeLocale),
        question: tr()('tui.wizard.cleanConfirm', { count: items.length }),
        danger: true,
      })
      if (!ok) return

      state.busyLabel = tr()('tui.clean.busy')
      paint()
      const buf = bufferOut()
      const res = await deps.removeConflicts(items, { env: activeEnv, cwd, out: buf })
      const failed = res.some((r) => !r.ok)
      for (const id of targetIds) {
        state.resultsById[id] = {
          title: tr()('tui.clean.resultTitle'),
          lines: buf.text().split('\n').filter(Boolean),
        }
      }
      setToast(
        failed ? 'error' : 'ok',
        failed ? tr()('tui.clean.partialFailToast') : tr()('tui.clean.doneToast'),
      )
      await refreshAll()
    })

  const actionClaudeMemory = () =>
    doAction(async () => {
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
    })

  const actionDisable = () =>
    doAction(async () => {
      const row = selectedRowOf(state)
      if (!row || !canDisable(row)) {
        setToast('info', tr()('tui.disable.notConnected'))
        return
      }
      const preview = bufferOut()
      await deps.setup([row.id, '--undo', '--dry-run'], {
        env: activeEnv,
        out: preview,
        cwd,
        login: null,
        skipConflicts: true,
        hints: false,
      })
      const lines = preview
        .text()
        .replace(/\n?[^\n]*[（(]--dry-run[）)]$/, '')
        .split('\n')
      if (row.id === 'agy') {
        lines.push(tr()('tui.disable.agyExtraLine'))
      }
      const ok = await openConfirmModal({
        title: tr()('tui.disable.confirmTitle', { name: row.name }),
        lines,
        question:
          row.memory === 'none'
            ? tr()('tui.disable.confirmNoMemory', { name: row.name })
            : tr()('tui.disable.confirmWithMemory', { name: row.name }),
        yesLabel: tr()('tui.disable.yesLabel'),
        danger: true,
      })
      if (!ok) return

      state.busyLabel = tr()('tui.disable.busy', { name: row.name })
      paint()
      const runBuf = bufferOut()
      await deps.setup([row.id, '--undo'], {
        env: activeEnv,
        out: runBuf,
        cwd,
        login: null,
        skipConflicts: true,
        hints: false,
      })
      if (row.id === 'agy' && (await deps.removeManagedAgyPlugin({ env: activeEnv }))) {
        runBuf.write(`${tr()('tui.disable.agyRemovedLine')}\n`)
      }
      delete state.pendingById[row.id]
      state.resultsById[row.id] = {
        title: tr()('tui.disable.resultTitle'),
        lines: runBuf.text().split('\n').filter(Boolean),
      }
      await refreshAll()
      setToast('ok', tr()('tui.disable.doneToast', { name: row.name }))
    })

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
    const { visible, uninstalledCount } = visiblePlatformRows(state)
    const bodyRows = Math.max(4, viewport.rows - 4)
    const listHeight =
      viewport.cols >= 84
        ? bodyRows
        : Math.min(Math.max(4, Math.floor(bodyRows * 0.45)), Math.max(4, visible.length + 3))
    const itemSlots = Math.max(1, listHeight - 2 - (uninstalledCount > 0 ? 1 : 0))
    const maxScroll = Math.max(0, visible.length - itemSlots)
    const idx = visible.findIndex((row) => row.id === state.selectedId)
    state.listScroll = Math.max(0, Math.min(state.listScroll, maxScroll))
    if (idx >= 0) {
      if (idx < state.listScroll) state.listScroll = idx
      else if (idx >= state.listScroll + itemSlots) {
        state.listScroll = Math.min(maxScroll, idx - itemSlots + 1)
      }
    }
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
    if (key.name === 'return' || key.name === 'enter' || str === 'c') {
      void actionEnter()
      return
    }
    if (str === 'a') {
      void actionBatchConnect()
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
    if (str === 'm') {
      void actionClaudeMemory()
      return
    }
    if (str === 'u') {
      void actionDisable()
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
      if (!state.url) setToast('warn', tr()('tui.action.openNeedServer'))
      else {
        const row = selectedRowOf(state)
        const target =
          row?.connection === 'ok' && !row.otherServer && row.who?.key?.id
            ? `${shownUrl(state.url)}/settings/keys`
            : shownUrl(state.url)
        deps.open(target)
        setToast('ok', tr()('tui.action.openedBrowser', { url: target }))
      }
      return
    }
    if (str === 'y') {
      const row = selectedRowOf(state)
      const cmds = manualInstallCommands(row)
      const text = cmds.length ? cmds.join(' && ') : state.url
      if (!text) {
        setToast('info', tr()('tui.action.nothingToCopy'))
        return
      }
      void deps.copy(text, { out, env: activeEnv }).then((res) => {
        if (res.ok)
          setToast(
            'ok',
            cmds.length ? tr()('tui.action.copiedCommands') : tr()('tui.action.copiedServerUrl'),
          )
        else setToast('warn', tr()('tui.action.copyFailed'))
      })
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
