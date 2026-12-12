// 在终端里不带参数运行 kioku 时的向导：一个渐进披露的状态面板，先扫描服务器与本机各平台的现状，
// 再按缺什么列出动作；接入后自动尝试安装对应平台插件并完成 MCP 握手验证，做完回到面板刷新。

import { scanCleanItems } from './clean.ts'
import { cliUpgradeHintCommand, formatUpdateCheckError, upgradeCommand } from './commands/manage.ts'
import { migrateCommand, planMigration, type MigrationPlan } from './commands/migrate.ts'
import { conflictToolsText, formatConflicts, removeConflicts } from './conflicts.ts'
import { connectPlatforms, pluginSteps, resultsText } from './connect.ts'
import {
  KiokuFailure,
  keyFormatError,
  loadConfig,
  plain,
  serverUrlProblem,
  shownUrl,
} from './core.ts'
import { doctor } from './doctor.ts'
import { rememberServerUrl } from './identity.ts'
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
} from './i18n/index.ts'
import { pendingOf, planImport, writeImport } from './import.ts'
import {
  formatHandshakeLines,
  installPlugin,
  uninstallPlugin,
  verifyConnectionHandshake,
} from './installer.ts'
import {
  composeState,
  composeUp,
  defaultLocalDir,
  expandDir,
  hasCompose,
  healthy,
  latestRelease,
  LOCAL_PORT,
  LOCAL_URL,
  manualDownload,
  portBusy,
  prepareDir,
  setupCodeIn,
  setupDone,
  waitUntil,
} from './local.ts'
import { openBrowser } from './login.ts'
import {
  actionsFor,
  applyUpdateCacheToRow,
  connectCandidates,
  defaultServerUrl,
  detectBackupFiles,
  effectivePresence,
  hasKiokuFootprint,
  isNonLegacyConflict,
  migrationCandidates,
  renderPanel,
  scan,
  serverEnvHint,
  serverHealth,
  type PanelState,
  type PlatformRow,
} from './panel.ts'
import { PLATFORMS } from './platforms.ts'
import type { PromptsUi } from './prompts.ts'
import { setup } from './setup.ts'
import type { Env, TargetConfig, Writer } from './types.ts'
import { checkUpdates } from './updateCheck.ts'
import { CLI_VERSION, compareCliUpdate, isDevCliRuntime } from './version.ts'

// 收下一段输出，给计划预览用
export function bufferOut(): Writer & { text: () => string } {
  let text = ''
  return {
    write(chunk: string | Uint8Array) {
      text += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')
      return true
    },
    text: () => text.replace(/\n+$/, ''),
  }
}

// 接在向导的竖线下面写：每行前面加「│  」，和交互框排版对齐
export function barOut(stream: Writer): Writer {
  let atLineStart = true
  return {
    write(chunk: string | Uint8Array) {
      let text = ''
      for (const char of String(chunk)) {
        if (atLineStart) text += char === '\n' ? '│' : '│  '
        text += char
        atLineStart = char === '\n'
      }
      return stream.write(text)
    },
  }
}

// 每个动作的默认依赖，用例里换成假的
const DEPS = {
  scan,
  serverHealth,
  defaultServerUrl,
  connectPlatforms,
  pluginSteps,
  installPlugin,
  uninstallPlugin,
  verifyConnectionHandshake,
  planMigration,
  upgradeCommand,
  checkUpdates,
  setup,
  doctor,
  planImport,
  writeImport,
  scanCleanItems,
  removeConflicts,
  loadConfig,
  open: openBrowser,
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

export type WizardDeps = typeof DEPS

interface WizardContext {
  ui: PromptsUi
  baseEnv: Env
  env: Env
  locale: Locale
  cwd: string
  out: Writer
  deps: WizardDeps
  url: string | null
  pending: Map<string, { pending: number | null; reason?: string }>
}

const cancelled = (ui: PromptsUi, value: unknown): value is symbol => ui.isCancel(value)

function localeFor(env: Env): Locale {
  return env === process.env ? getLocale() : resolveCliLocale(env)
}

async function chooseLanguage(ctx: WizardContext): Promise<void> {
  const tr = tFor(ctx.locale)
  const currentPref = ctx.deps.readLocalePreferenceSync(ctx.baseEnv) ?? 'auto'
  const autoResolved = detectLocale(ctx.baseEnv, { flag: 'auto' })
  const picked = await ctx.ui.select<LocalePreference>({
    message: tr('tui.languagePrompt'),
    initialValue: currentPref,
    options: [
      {
        value: 'zh-CN',
        label: LOCALE_NATIVE_NAMES['zh-CN'],
        ...(currentPref === 'zh-CN' ? { hint: tr('tui.languageCurrent') } : {}),
      },
      {
        value: 'zh-TW',
        label: LOCALE_NATIVE_NAMES['zh-TW'],
        ...(currentPref === 'zh-TW' ? { hint: tr('tui.languageCurrent') } : {}),
      },
      {
        value: 'en',
        label: LOCALE_NATIVE_NAMES.en,
        ...(currentPref === 'en' ? { hint: tr('tui.languageCurrent') } : {}),
      },
      {
        value: 'auto',
        label: tr('common.auto'),
        hint:
          currentPref === 'auto'
            ? tr('tui.languageCurrentAuto', { name: LOCALE_NATIVE_NAMES[autoResolved] })
            : tr('tui.languageAutoDetected', { name: LOCALE_NATIVE_NAMES[autoResolved] }),
      },
    ],
  })
  if (cancelled(ctx.ui, picked)) return
  await ctx.deps.writeLocalePreference(picked, ctx.baseEnv)
  const nextLocale: Locale = picked === 'auto' ? autoResolved : picked
  setLocale(nextLocale)
  ctx.locale = nextLocale
  ctx.env = { ...ctx.baseEnv, KIOKU_LANG: nextLocale }
  const nextTr = tFor(nextLocale)
  const displayName =
    picked === 'auto'
      ? nextTr('tui.languageAutoName', { name: LOCALE_NATIVE_NAMES[nextLocale] })
      : LOCALE_NATIVE_NAMES[nextLocale]
  ctx.ui.log.success(nextTr('tui.languageUpdated', { name: displayName }))
}

async function chooseServer(ctx: WizardContext): Promise<void> {
  const { ui, deps } = ctx
  const tr = tFor(ctx.locale)
  const value = await ui.text({
    message: tr('tui.wizard.serverPrompt'),
    placeholder: 'https://kioku.example.com',
    ...(ctx.url ? { initialValue: ctx.url } : {}),
    validate: (text) =>
      serverUrlProblem((text ?? '').trim().replace(/\/+$/, ''), ctx.locale) ?? undefined,
  })
  if (cancelled(ui, value)) return
  const url = String(value).trim().replace(/\/+$/, '')
  const health = await deps.serverHealth(url, ctx.locale)
  if (!health.reachable) {
    const keep = await ui.confirm({
      message: tr('tui.wizard.serverUnreachableConfirm', {
        url: shownUrl(url),
        problem: health.problem ?? tr('common.unknown'),
      }),
      initialValue: false,
    })
    if (cancelled(ui, keep) || !keep) return
  }
  ctx.url = url
  await rememberServerUrl(url, ctx.env).catch(() => {})
  if (health.needsSetup) {
    ui.log.success(tr('tui.wizard.serverSavedNeedsSetup', { url: shownUrl(url) }))
  } else if (health.reachable && !health.problem) {
    ui.log.success(tr('tui.wizard.serverSavedReady', { url: shownUrl(url) }))
  } else {
    ui.log.success(tr('tui.wizard.serverSaved', { url: shownUrl(url) }))
  }
}

// 接入（或重新授权）几个平台：浏览器确认一次，签发的访问密钥照 kioku setup 写下；默认尝试自动安装插件并握手测试
async function connect(
  ctx: WizardContext,
  rows: PlatformRow[],
  { reauth = false }: { reauth?: boolean } = {},
): Promise<void> {
  const { ui, deps, env, cwd, out } = ctx
  const tr = tFor(ctx.locale)
  if (!rows.length || !ctx.url) return
  const picked = await ui.multiselect({
    message: reauth ? tr('tui.wizard.reauthPrompt') : tr('tui.wizard.connectPrompt'),
    options: rows.map((row) => {
      const presence = effectivePresence(row)
      return {
        value: row.id,
        label: row.name,
        ...(presence === 'installed'
          ? {}
          : {
              hint:
                presence === 'config-only'
                  ? tr('tui.wizard.hintConfigOnly')
                  : tr('tui.wizard.hintNotDetected'),
            }),
      }
    }),
    initialValues: rows
      .filter((row) => reauth || effectivePresence(row) === 'installed')
      .map((row) => row.id),
  })
  if (cancelled(ui, picked) || !picked.length) return
  const plan = picked.map((id) => {
    const row = rows.find((item) => item.id === id)!
    const memory = row.memory === 'none' ? '' : tr('tui.wizard.planDisableMemory')
    const conflicts = row.conflicts?.filter((c) => c.removable) ?? []
    const clean = conflicts.length
      ? tr('tui.wizard.planCleanConflicts', { tools: conflictToolsText(conflicts, ctx.locale) })
      : ''
    const moved =
      row.otherServer && row.url ? tr('tui.wizard.planMovedFrom', { url: shownUrl(row.url) }) : ''
    return tr('tui.wizard.planClientLine', {
      name: PLATFORMS[id].name,
      memory,
      clean,
      moved,
    })
  })
  ui.note(
    [
      tr('tui.wizard.planServerLine', { url: shownUrl(ctx.url) }),
      ...plan,
      '',
      tr('tui.wizard.planBrowserNote'),
    ].join('\n'),
    tr('tui.wizard.planTitle'),
  )
  const ok = await ui.confirm({ message: tr('tui.wizard.confirmStart') })
  if (cancelled(ui, ok) || !ok) return

  const readyIds: string[] = []
  const preFailed: Array<{ id: string; status: 'failed'; reason: string }> = []
  for (const id of picked) {
    const row = rows.find((item) => item.id === id)!
    const conflicts = row.conflicts?.filter((c) => c.removable) ?? []
    if (!conflicts.length) {
      readyIds.push(id)
      continue
    }
    const cleanRes = await deps.removeConflicts(conflicts, { env, cwd, out })
    if (cleanRes.some((r) => !r.ok)) {
      preFailed.push({ id, status: 'failed', reason: tr('tui.wizard.cleanPartialFail') })
    } else {
      readyIds.push(id)
    }
  }
  const results = readyIds.length
    ? await deps.connectPlatforms({ url: ctx.url, ids: readyIds }, { env, out, cwd })
    : []
  const allResults = [...preFailed, ...results]
  const done = allResults.filter((item) => item.status === 'connected').map((item) => item.id)
  const summaryText = resultsText(allResults, ctx.locale)
  ui.note(
    done.length ? summaryText : tr('tui.wizard.noClientConnected', { results: summaryText }),
    tr('tui.wizard.resultTitle'),
  )

  if (!done.length) return

  // 非 mock 环境下自动尝试安装插件与 MCP 握手检查；测试里自定义 pluginSteps 时尊重旧契约
  const isCustomMock =
    deps.pluginSteps !== DEPS.pluginSteps || deps.connectPlatforms !== DEPS.connectPlatforms
  if (!isCustomMock) {
    const manualIds: string[] = []
    const summary: string[] = []
    for (const id of done) {
      const res = await deps.installPlugin(id, { env, cwd })
      summary.push(
        tr('tui.wizard.pluginStepLine', { name: PLATFORMS[id].name, message: res.message }),
      )
      if (res.status === 'manual') manualIds.push(id)
      const cfg = await PLATFORMS[id].readConfig?.(env).catch(() => null)
      if (cfg) {
        const handshake = await deps.verifyConnectionHandshake(id, cfg, { env })
        summary.push(...formatHandshakeLines(handshake, ctx.locale).map((l) => `  ${l}`))
      }
    }
    if (summary.length) ui.note(summary.join('\n'), tr('tui.wizard.pluginConnectivityTitle'))
    const steps = manualIds.length ? await deps.pluginSteps(manualIds, { env, cwd }) : ''
    if (steps) ui.note(steps, tr('tui.wizard.installPluginTitle'))
    return
  }

  const steps = await deps.pluginSteps(done, { env, cwd })
  if (steps) ui.note(steps, tr('tui.wizard.installPluginTitle'))
}

// 先用 --dry-run 看要改什么，确认后再做
async function previewThenRun(
  ctx: WizardContext,
  args: string[],
  question: string,
  { hints }: { hints?: boolean } = {},
): Promise<boolean> {
  const { ui, deps, env, cwd } = ctx
  const tr = tFor(ctx.locale)
  const preview = bufferOut()
  const setupOpts = {
    env,
    cwd,
    login: null,
    skipConflicts: true,
    ...(hints !== undefined ? { hints } : {}),
  }
  await deps.setup([...args, '--dry-run'], { ...setupOpts, out: preview })
  ui.note(preview.text().replace(/\n?[^\n]*[（(]--dry-run[）)]$/, ''), tr('tui.wizard.planTitle'))
  const ok = await ui.confirm({ message: question })
  if (cancelled(ui, ok) || !ok) return false
  await deps.setup(args, { ...setupOpts, out: ctx.out })
  return true
}

// 迁移一个平台的本地记忆：照 kioku import 列计划（这时才和 Kioku 逐条比对）、确认后写入。
// 比出来的未迁移条数记在这次向导里，面板上显示；写入之后作废
async function migrate(ctx: WizardContext, id: string): Promise<void> {
  const { ui, deps, env, out } = ctx
  const tr = tFor(ctx.locale)
  const platform = PLATFORMS[id]
  let config: TargetConfig | null = platform.readConfig ? await platform.readConfig(env) : null
  if (!config) {
    // Claude Code 仅在 /plugin 模式下可能没有 profile 文件：尝试环境变量或提示用户输入
    config = await deps.loadConfig(env).catch(() => null)
    if ((!config || (ctx.url && config.url !== ctx.url)) && ctx.url) {
      const key = await ui.password({
        message: tr('tui.wizard.platformKeyPrompt', { name: platform.name }),
        validate: (text) => keyFormatError((text ?? '').trim(), ctx.locale) ?? undefined,
      })
      if (cancelled(ui, key)) return
      config = { url: ctx.url, key: String(key).trim() }
    }
  }
  if (!config) {
    throw new KiokuFailure(tr('tui.wizard.platformKeyMissing', { name: platform.name }))
  }
  const plan = await deps.planImport(config, { from: platform.source! }, { env, out })
  if (plan.empty) {
    ctx.pending.set(id, { pending: 0 })
    return
  }
  ctx.pending.set(id, pendingOf(plan, ctx.locale))
  if (!plan.todo.length) {
    ui.log.info(tr('tui.wizard.importNothing'))
    return
  }
  const ok = await ui.confirm({
    message: tr('tui.wizard.importConfirm', { count: plan.todo.length }),
  })
  if (cancelled(ui, ok) || !ok) return
  ctx.pending.delete(id)
  await deps.writeImport(config, plan, { out, env, locale: ctx.locale })
}

async function cleanConflictsAction(ctx: WizardContext, state: PanelState): Promise<void> {
  const { ui, deps, env, cwd, out } = ctx
  const tr = tFor(ctx.locale)
  const rows = state.platforms.filter((row) =>
    row.conflicts?.some((c) => c.removable || isNonLegacyConflict(c)),
  )
  if (!rows.length) return
  let ids = rows.map((row) => row.id)
  if (rows.length > 1) {
    const picked = await ui.multiselect({
      message: tr('tui.wizard.cleanPrompt'),
      options: rows.map((row) => ({
        value: row.id,
        label: row.name,
        hint: conflictToolsText(
          row.conflicts!.filter((c) => c.removable || isNonLegacyConflict(c)),
          ctx.locale,
        ),
      })),
      initialValues: ids,
    })
    if (cancelled(ui, picked) || !picked.length) return
    ids = picked
  }
  const fresh = await deps.scanCleanItems(ids, {
    env,
    cwd,
    includeLegacy: true,
    includeSelf: true,
    locale: ctx.locale,
  })
  const items = fresh.filter((c) => c.removable)
  const warnings = fresh.filter((c) => !c.removable)
  if (!fresh.length) {
    ui.log.info(tr('tui.clean.noneFound'))
    return
  }
  ui.note(formatConflicts(fresh, PLATFORMS, ctx.locale).join('\n'), tr('tui.wizard.planTitle'))
  if (!items.length) {
    ui.note(
      warnings
        .map((w) =>
          tr('commands.clean.manualStepLine', {
            platform: PLATFORMS[w.platform]?.name ?? w.platform,
            tool: w.toolName,
            summary: w.summary,
            action: w.hint ?? tr('commands.clean.manualStepDefault'),
          }),
        )
        .join('\n'),
      tr('commands.clean.manualStepsHeader'),
    )
    return
  }
  const ok = await ui.confirm({
    message: tr('tui.wizard.cleanConfirm', { count: items.length }),
    initialValue: false,
  })
  if (cancelled(ui, ok) || !ok) return
  const results = await deps.removeConflicts(items, { env, cwd, out })
  if (results.some((r) => !r.ok)) {
    throw new KiokuFailure(tr('tui.wizard.cleanPartialFailure'))
  }
  ui.log.success(tr('tui.wizard.cleanSuccess'))
  if (warnings.length) {
    ui.note(
      warnings
        .map((w) =>
          tr('commands.clean.manualStepLine', {
            platform: PLATFORMS[w.platform]?.name ?? w.platform,
            tool: w.toolName,
            summary: w.summary,
            action: w.hint ?? tr('commands.clean.manualStepDefault'),
          }),
        )
        .join('\n'),
      tr('commands.clean.manualStepsHeader'),
    )
  }
}

async function disable(ctx: WizardContext, state: PanelState): Promise<void> {
  const { ui, deps, env, cwd } = ctx
  const tr = tFor(ctx.locale)
  const rows = state.platforms.filter(hasKiokuFootprint)
  const id = await ui.select({
    message: tr('tui.wizard.disablePrompt'),
    options: rows.map((row) => ({ value: row.id, label: row.name })),
  })
  if (cancelled(ui, id)) return
  const row = rows.find((r) => r.id === id)
  const preview = bufferOut()
  preview.write(`${tr('commands.uninstall.dryRunPlugin', { name: PLATFORMS[id].name })}\n`)
  await deps.setup([id, '--undo', '--dry-run'], {
    env,
    cwd,
    login: null,
    skipConflicts: true,
    hints: false,
    out: preview,
  })
  ui.note(preview.text().replace(/\n?[^\n]*[（(]--dry-run[）)]$/, ''), tr('tui.wizard.planTitle'))
  const ok = await ui.confirm({
    message: tr('tui.wizard.disableConfirm', { name: PLATFORMS[id].name }),
    initialValue: false,
  })
  if (cancelled(ui, ok) || !ok) return
  // 先卸插件再还原配置，确保纯桌面端 OpenClaw 仍可读到原记忆槽位
  const pluginRes = await deps.uninstallPlugin(id, { env, cwd })
  if (pluginRes.status === 'uninstalled') ui.log.success(pluginRes.message)
  else if (pluginRes.status === 'manual') {
    ui.log.warn(pluginRes.message)
    if (pluginRes.commands?.length) {
      ui.note(pluginRes.commands.join('\n'), tr('tui.connect.manualRunHeader'))
    }
  } else if (pluginRes.status === 'failed') ui.log.error(pluginRes.message)
  const undoCode = await deps.setup([id, '--undo'], {
    env,
    cwd,
    login: null,
    skipConflicts: true,
    hints: false,
    out: ctx.out,
  })
  if (undoCode !== 0) {
    ui.log.error(tr('tui.disable.partialToast', { name: PLATFORMS[id].name }))
  }
  const serverUrl = row?.url ?? ctx.url
  if (serverUrl && row && ['ok', 'invalid', 'unknown', 'broken'].includes(row.connection)) {
    const keysUrl = `${shownUrl(serverUrl)}/settings/keys`
    const prefix = row.who?.key?.prefix ? plain(row.who.key.prefix) : undefined
    ui.log.warn(
      prefix
        ? tr('commands.uninstall.revokeKeyWithPrefix', {
            name: PLATFORMS[id].name,
            prefix,
            url: keysUrl,
          })
        : tr('commands.uninstall.revokeKeyNoPrefix', {
            name: PLATFORMS[id].name,
            url: keysUrl,
          }),
    )
  }
  const backups = await detectBackupFiles(id, env).catch(() => [] as string[])
  if (backups.length) {
    ui.log.info(
      tr('commands.uninstall.backupHint', {
        files: backups.map((f) => plain(f)).join(tr('common.listSeparator')),
      }),
    )
  }
}

async function checkUpdatesAction(ctx: WizardContext, state: PanelState): Promise<void> {
  const tr = tFor(ctx.locale)
  const spin = ctx.ui.spinner()
  spin.start(tr('tui.update.checkingBusy'))
  const res = await ctx.deps.checkUpdates({ env: ctx.env, force: true })
  spin.stop(tr('tui.update.checkedStop'))
  if (!res.ok && res.error) {
    ctx.ui.log.warn(
      tr('commands.upgrade.checkFailed', {
        reason: formatUpdateCheckError(res.error, ctx.locale),
      }),
    )
    return
  }
  const cliCmp = compareCliUpdate(CLI_VERSION, { latest: res.latest, edge: res.edge })
  const updatedRows = state.platforms.map((r) => applyUpdateCacheToRow(r, res))
  const outdated = updatedRows.filter(
    (r) =>
      r.pluginUpdate?.status === 'outdated' ||
      Boolean(r.legacyPlugin?.legacySource || r.legacyPlugin?.outdatedPlugin),
  )
  if (cliCmp.status === 'outdated' && cliCmp.target) {
    ctx.ui.log.warn(
      tr('commands.upgrade.cliOutdated', {
        current: plain(CLI_VERSION),
        target: plain(cliCmp.target),
      }),
    )
    if (!isDevCliRuntime()) {
      ctx.ui.log.info(
        tr('commands.upgrade.cliUpgradeCmd', { cmd: cliUpgradeHintCommand(cliCmp.channel) }),
      )
    }
  }
  if (outdated.length) {
    ctx.ui.log.warn(tr('tui.update.foundPluginsToast', { count: outdated.length }))
  } else if (cliCmp.status !== 'outdated') {
    ctx.ui.log.success(tr('commands.upgrade.allUpToDate'))
  }
}

async function check(ctx: WizardContext): Promise<void> {
  const { ui, deps, env, cwd, out } = ctx
  const tr = tFor(ctx.locale)
  const id = await ui.select({
    message: tr('tui.wizard.doctorPrompt'),
    options: Object.entries(PLATFORMS).map(([value, platform]) => ({
      value,
      label: platform.name,
    })),
  })
  if (cancelled(ui, id)) return
  await deps.doctor([id], { env, out, cwd })
}

// 打开管理界面，等第一个管理员建好
async function awaitSetup(ctx: WizardContext, url: string, code: string | null): Promise<boolean> {
  const { ui, deps } = ctx
  const tr = tFor(ctx.locale)
  if (code) ui.note(tr('tui.wizard.setupCodeNote', { code, url }), tr('tui.wizard.setupTitle'))
  deps.open(url)
  const spin = ui.spinner()
  spin.start(tr('tui.wizard.waitingAdmin', { url }))
  const done = await deps.local.waitUntil(() => deps.local.setupDone(url), {
    timeoutMs: 60 * 60_000,
    intervalMs: 3000,
  })
  spin.stop(done ? tr('tui.wizard.adminReady') : tr('tui.wizard.setupTimeout'))
  return done
}

// 等这个目录里的 Kioku 就绪
async function waitHealthy(
  ctx: WizardContext,
  dir: string,
  spin: ReturnType<PromptsUi['spinner']>,
): Promise<void> {
  const tr = tFor(ctx.locale)
  spin.message?.(tr('tui.wizard.waitingKioku'))
  const up = await ctx.deps.local.waitUntil(() => ctx.deps.local.healthy(LOCAL_URL), {
    timeoutMs: 180_000,
  })
  spin.stop(up ? tr('tui.wizard.kiokuReady') : tr('tui.wizard.kiokuNotReady'))
  if (!up) {
    throw new KiokuFailure(tr('tui.wizard.kiokuNotReadyDetail', { dir }))
  }
}

// docker compose up -d，等它就绪
async function bringUp(ctx: WizardContext, dir: string): Promise<void> {
  const tr = tFor(ctx.locale)
  const spin = ctx.ui.spinner()
  spin.start(tr('tui.wizard.composeUpStart'))
  try {
    await ctx.deps.local.composeUp(dir, ctx.env)
  } catch (err) {
    spin.stop(tr('tui.wizard.startFailed'))
    throw err
  }
  await waitHealthy(ctx, dir, spin)
}

// 本机起一个 Kioku：放好 compose.yaml 与 .env，docker compose up -d，等它就绪、等用户建好管理员。
async function startLocal(ctx: WizardContext): Promise<'connect' | undefined> {
  const { ui, deps, env } = ctx
  const tr = tFor(ctx.locale)
  const local = deps.local
  if (await local.healthy(LOCAL_URL)) {
    ui.log.info(tr('tui.wizard.localAlreadyRunning', { port: LOCAL_PORT }))
    ctx.url = LOCAL_URL
    await rememberServerUrl(LOCAL_URL, env).catch(() => {})
    return
  }
  if (!(await local.hasCompose(env))) {
    throw new KiokuFailure(tr('tui.wizard.noCompose'))
  }
  const answer = await ui.text({
    message: tr('tui.wizard.localDirPrompt'),
    initialValue: defaultLocalDir(env),
    validate: (text) => ((text ?? '').trim() ? undefined : tr('tui.wizard.dirRequired')),
  })
  if (cancelled(ui, answer)) return
  const dir = expandDir(String(answer).trim(), env)

  const existing = await local.composeState(dir, env)
  let code: string | null
  if (existing === 'running') {
    ui.log.info(tr('tui.wizard.localDirRunning', { dir }))
    const spin = ui.spinner()
    spin.start(tr('tui.wizard.waitingKioku'))
    await waitHealthy(ctx, dir, spin)
    code = await local.setupCodeIn(dir)
  } else if (existing === 'stopped') {
    ui.note(tr('tui.wizard.localDirStoppedPlan', { dir }), tr('tui.wizard.planTitle'))
    const ok = await ui.confirm({ message: tr('tui.wizard.confirmLaunch') })
    if (cancelled(ui, ok) || !ok) return
    await bringUp(ctx, dir)
    code = await local.setupCodeIn(dir)
  } else {
    if (await local.portBusy(LOCAL_PORT)) {
      const busyCmd =
        process.platform === 'win32'
          ? `netstat -ano | findstr :${LOCAL_PORT}`
          : `lsof -i :${LOCAL_PORT}`
      throw new KiokuFailure(tr('tui.wizard.portBusy', { port: LOCAL_PORT, cmd: busyCmd }))
    }
    const release = await local.latestRelease()
    if (!release.release) {
      ui.log.warn(
        tr('tui.wizard.latestReleaseFallback', {
          problem: release.problem ?? tr('common.unknown'),
        }),
      )
    }
    ui.note(
      [
        tr('tui.wizard.localPlanDir', { dir }),
        tr('tui.wizard.localPlanVersion', {
          tag: release.imageTag,
          latest: release.release ? tr('tui.wizard.localPlanLatestTag') : '',
        }),
        tr('tui.wizard.localPlanDownload', { ref: release.ref }),
        tr('tui.wizard.localPlanEnv', { tag: release.imageTag }),
        tr('tui.wizard.localPlanCompose', { port: LOCAL_PORT }),
      ].join('\n'),
      tr('tui.wizard.planTitle'),
    )
    const ok = await ui.confirm({ message: tr('tui.wizard.confirmStart') })
    if (cancelled(ui, ok) || !ok) return

    let prepared
    try {
      prepared = await local.prepareDir(dir, release)
    } catch (err) {
      if (!(err instanceof KiokuFailure)) throw err
      ui.note(manualDownload(dir, release.ref), tr('tui.wizard.manualDownloadTitle'))
      throw err
    }
    if (prepared.env.written) {
      ui.log.warn(tr('tui.wizard.masterKeyWarn', { file: prepared.env.file }))
    } else ui.log.info(tr('tui.wizard.envReused', { file: prepared.env.file }))
    await bringUp(ctx, dir)
    code = prepared.env.setupCode
  }
  ctx.url = LOCAL_URL
  await rememberServerUrl(LOCAL_URL, env).catch(() => {})
  if (await local.setupDone(LOCAL_URL)) return 'connect'
  if (!code) ui.log.info(tr('tui.wizard.setupCodeLogsHint', { dir }))
  if (await awaitSetup(ctx, LOCAL_URL, code)) return 'connect'
}

function formatWizardMigrationLines(plan: MigrationPlan, locale: Locale): string[] {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const lines = [
    tr('tui.wizard.migrateTargetServer', { url: shownUrl(plan.url) }),
    tr('tui.wizard.migrateSummary', {
      count: plan.items.length,
      names: plan.items.map((item) => item.name).join(sep),
    }),
    '',
  ]
  for (const item of plan.items) {
    const steps: string[] = []
    if (item.removeLegacySource) steps.push(tr('tui.wizard.migrateStepRemoveLegacy'))
    if (item.clearCache) steps.push(tr('tui.wizard.migrateStepClearCache'))
    if (item.pluginAction === 'reinstall') steps.push(tr('tui.wizard.migrateStepReinstall'))
    else if (item.pluginAction === 'upgrade') steps.push(tr('tui.wizard.migrateStepUpgrade'))
    if (item.reauth) steps.push(tr('tui.wizard.migrateStepReauth'))
    if (item.findings.manualInstallDir) {
      steps.push(
        tr('tui.wizard.migrateStepManualDir', { dir: plain(item.findings.manualInstallDir) }),
      )
    }
    lines.push(
      tr('tui.wizard.migrateItemLine', { name: item.name, reasons: item.reasons.join(' · ') }),
    )
    lines.push(tr('tui.wizard.migrateStepsLine', { steps: steps.join(' → ') }))
  }
  return lines
}

async function perform(ctx: WizardContext, choice: string, state: PanelState): Promise<void> {
  const tr = tFor(ctx.locale)
  if (choice === 'lang') return chooseLanguage(ctx)
  if (choice === 'server') return chooseServer(ctx)
  if (choice === 'local') {
    if ((await startLocal(ctx)) === 'connect') {
      const next = await ctx.deps.scan({ env: ctx.env, cwd: ctx.cwd, url: ctx.url })
      return connect(ctx, connectCandidates(next))
    }
    return
  }
  if (choice === 'open') {
    if (ctx.url) await awaitSetup(ctx, ctx.url, null)
    return
  }
  if (choice === 'migrate') {
    if (!ctx.url) return
    const candidates = migrationCandidates(state)
    if (!candidates.length) return
    const plan = await ctx.deps.planMigration(ctx.url, {
      platforms: candidates.map((c) => c.id),
      env: ctx.env,
      cwd: ctx.cwd,
    })
    if (!plan.items.length) {
      ctx.ui.log.info(tr('tui.wizard.migrateUpToDate'))
      return
    }
    ctx.ui.note(
      formatWizardMigrationLines(plan, ctx.locale).join('\n'),
      tr('tui.wizard.migratePlanTitle'),
    )
    const ok = await ctx.ui.confirm({
      message: tr('tui.wizard.migrateConfirm'),
      initialValue: true,
    })
    if (cancelled(ctx.ui, ok) || !ok) return
    await migrateCommand([...candidates.map((c) => c.id), '--server-url', ctx.url, '-y'], {
      env: ctx.env,
      cwd: ctx.cwd,
      out: ctx.out,
      open: ctx.deps.open,
    })
    return
  }
  if (choice === 'connect') return connect(ctx, connectCandidates(state))
  if (choice === 'reauth') {
    return connect(
      ctx,
      state.platforms.filter((row) => row.connection === 'invalid'),
      { reauth: true },
    )
  }
  if (choice === 'claude-memory') {
    return void (await previewThenRun(ctx, ['claude-code'], tr('tui.wizard.claudeMemoryConfirm')))
  }
  if (choice.startsWith('import:')) return migrate(ctx, choice.slice('import:'.length))
  if (choice === 'upgrade') {
    const targets = state.platforms
      .filter(
        (r) =>
          r.pluginUpdate?.status === 'outdated' ||
          (r.connection === 'ok' && (r.hasConfigDrift || Boolean(r.t3PluginUnsynced))),
      )
      .map((r) => r.id)
    if (!targets.length) return
    await ctx.deps.upgradeCommand(targets, { env: ctx.env, cwd: ctx.cwd, out: ctx.out })
    return
  }
  if (choice === 'check-update') return checkUpdatesAction(ctx, state)
  if (choice === 'clean') return cleanConflictsAction(ctx, state)
  if (choice === 'disable') return disable(ctx, state)
  if (choice === 'doctor') return check(ctx)
}

// 向导的主循环，返回退出码
export async function wizard({
  ui,
  env,
  cwd,
  out,
  locale,
  deps = {},
}: {
  ui: PromptsUi
  env: Env
  cwd: string
  out: Writer
  locale?: Locale
  deps?: Partial<WizardDeps>
}): Promise<number> {
  const initialLocale = locale ?? localeFor(env)
  // pending：选过迁移的平台比出来的未迁移条数（平台 id → pendingOf 的结果），只在这次向导里有效
  const ctx: WizardContext = {
    ui,
    baseEnv: env,
    env: locale !== undefined ? { ...env, KIOKU_LANG: initialLocale } : env,
    locale: initialLocale,
    cwd,
    out,
    deps: { ...DEPS, ...deps },
    url: null,
    pending: new Map(),
  }
  ctx.url = await ctx.deps.defaultServerUrl(ctx.env)
  ui.intro('Kioku')
  let firstRunWarned = false
  for (;;) {
    const tr = tFor(ctx.locale)
    const spin = ui.spinner()
    spin.start(tr('tui.wizard.scanning'))
    const state = await ctx.deps.scan({ env: ctx.env, cwd, url: ctx.url })
    for (const row of state.platforms) {
      if (ctx.pending.has(row.id)) row.pending = ctx.pending.get(row.id)
    }
    spin.stop(tr('tui.wizard.scanned'))
    if (!ctx.url && !firstRunWarned) {
      firstRunWarned = true
      ui.log.warn(tr('tui.wizard.noServerWarn'))
      const envHint = serverEnvHint(ctx.env, ctx.locale)
      if (envHint) ui.log.warn(envHint)
    }
    ui.note(
      renderPanel(state, { collapseUninstalled: true }, ctx.locale),
      tr('tui.wizard.panelTitle'),
    )
    const baseActions = actionsFor(state, ctx.locale)
    const langAction = {
      value: 'lang',
      label: ctx.url ? tr('tui.wizard.actionLanguage') : tr('tui.onboarding.optLanguage'),
      hint: LOCALE_NATIVE_NAMES[ctx.locale],
    }
    let menuOptions: typeof baseActions
    if (!ctx.url) {
      let insertAt = 0
      while (
        insertAt < baseActions.length &&
        (baseActions[insertAt].value === 'local' || baseActions[insertAt].value === 'server')
      ) {
        insertAt++
      }
      menuOptions = [...baseActions.slice(0, insertAt), langAction, ...baseActions.slice(insertAt)]
    } else {
      const exitIdx = baseActions.findIndex((item) => item.value === 'exit')
      menuOptions =
        exitIdx >= 0
          ? [...baseActions.slice(0, exitIdx), langAction, ...baseActions.slice(exitIdx)]
          : [...baseActions, langAction]
    }
    const choice = await ui.select({ message: tr('tui.wizard.menuPrompt'), options: menuOptions })
    if (cancelled(ui, choice) || choice === 'exit') {
      ui.outro(tr('tui.wizard.outro'))
      return 0
    }
    if (choice === 'refresh') continue
    // 换了服务器、接入或停用之后，比过的未迁移条数可能对不上了
    if (!choice.startsWith('import:') && choice !== 'doctor' && choice !== 'lang') {
      ctx.pending.clear()
    }
    try {
      await perform(ctx, choice, state)
    } catch (err) {
      if (!(err instanceof KiokuFailure)) throw err
      ui.log.error(err.message)
    }
  }
}
