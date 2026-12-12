// 一站式管理命令：connect（多平台一键授权+装插件+MCP 握手）、disconnect（干净断开并清理托管插件）、
// upgrade（升级插件与刷新缓存）、open（打开管理界面）、local（Docker 本机服务子命令）

import { stat } from 'node:fs/promises'
import { join } from 'node:path'

import {
  assertServerSupported,
  databaseFailedText,
  fetchMcpTools,
  generationProblem,
  SUPPORTED_API,
  whoami,
} from '../api.ts'
import { ensureNoConflicts } from '../conflicts.ts'
import { connectPlatforms, pluginSteps, resultsText } from '../connect.ts'
import {
  KiokuFailure,
  UsageError,
  capture,
  failureText,
  plain,
  serverUrlProblem,
  shownUrl,
  writeToolCache,
} from '../core.ts'
import { getLocale, resolveCliLocale, t, tFor, type Locale } from '../i18n/index.ts'
import { rememberServerUrl } from '../identity.ts'
import { confirm } from '../import.ts'
import {
  formatHandshakeLines,
  installPlugin,
  uninstallPlugin,
  verifyConnectionHandshake,
} from '../installer.ts'
import { detectLegacyPlugin, removeLegacySource } from '../legacy.ts'
import {
  composeState,
  composeUp,
  defaultLocalDir,
  expandDir,
  hasCompose,
  latestRelease,
  LOCAL_PORT,
  LOCAL_URL,
  portBusy,
  prepareDir,
  probeLocalHealth,
  setupCodeIn,
  setupDone,
  waitUntil,
} from '../local.ts'
import { openBrowser } from '../login.ts'
import {
  applyUpdateCacheToRow,
  defaultServerUrl,
  detectBackupFiles,
  effectivePresence,
  formatBuiltDate,
  formatPlatformSurfaces,
  hasKiokuFootprint,
  scanLocalPlatform,
  scanPlatform,
  serverEnvHint,
} from '../panel.ts'
import { platformNames, PLATFORMS } from '../platforms.ts'
import { isCancel, loadPrompts } from '../prompts.ts'
import { setup } from '../setup.ts'
import { resolveServerUrl } from '../target.ts'
import type { Env, Reader, Writer } from '../types.ts'
import { osc8Link } from '../ui/clipboard.ts'
import { createTheme, renderBox } from '../ui/theme.ts'
import {
  checkUpdates,
  readUpdateCache,
  type UpdateCheckError,
  type UpdateCheckResult,
} from '../updateCheck.ts'
import {
  CLI_VERSION,
  compareCliUpdate,
  formatServerBuild,
  isDevCliRuntime,
  isEdgeVersion,
  type PluginUpdateComparison,
} from '../version.ts'

export function cliUpgradeHintCommand(channel?: 'latest' | 'edge' | null): string {
  const useEdge = channel === 'edge' || (channel !== 'latest' && isEdgeVersion(CLI_VERSION))
  return useEdge ? 'npx @kioku-memory/cli@edge' : 'npx @kioku-memory/cli@latest'
}

export function formatUpdateCheckError(
  error: UpdateCheckError,
  locale: Locale = getLocale(),
): string {
  const tr = tFor(locale)
  switch (error.code) {
    case 'timeout':
      return tr('commands.upgrade.errTimeout')
    case 'aborted':
      return tr('commands.upgrade.errAborted')
    case 'redirect':
      return tr('commands.upgrade.errRedirect', { status: error.status ?? 302 })
    case 'http':
      return tr('commands.upgrade.errHttp', { status: error.status ?? 500 })
    case 'invalid-response':
      return tr('commands.upgrade.errInvalidResponse')
    case 'invalid-registry':
      return tr('commands.upgrade.errInvalidRegistry')
    default:
      return tr('commands.upgrade.errNetwork')
  }
}

export function formatCheckedAtText(
  iso: string | null | undefined,
  locale: Locale = getLocale(),
): string {
  const tr = tFor(locale)
  if (!iso) return tr('commands.upgrade.neverChecked')
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return plain(iso)
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000))
  if (diffSec < 60) return tr('commands.upgrade.checkedJustNow')
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return tr('commands.upgrade.checkedMinutesAgo', { count: diffMin })
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) return tr('commands.upgrade.checkedHoursAgo', { count: diffHour })
  return new Date(ms).toISOString().slice(0, 10)
}

export function getConnectUsage(locale: Locale = getLocale()): string {
  return t('commands.connect.usage', { platforms: platformNames() }, locale)
}

export const CONNECT_USAGE = getConnectUsage('zh-CN')

export function parseConnectArgs(
  argv: string[],
  locale: Locale = getLocale(),
): {
  platforms: string[]
  serverUrl?: string
  browser: boolean
  install: boolean
  removeConflicts: boolean
} {
  const tr = tFor(locale)
  const options: {
    platforms: string[]
    serverUrl?: string
    browser: boolean
    install: boolean
    removeConflicts: boolean
  } = {
    platforms: [],
    browser: true,
    install: true,
    removeConflicts: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--no-browser') options.browser = false
    else if (arg === '--no-install') options.install = false
    else if (arg === '--remove-conflicts') options.removeConflicts = true
    else if (arg === '--server-url') {
      const value = argv[++i]
      if (!value) throw new UsageError(tr('commands.common.missingServerUrl'))
      options.serverUrl = value
    } else if (arg.startsWith('-')) {
      throw new UsageError(tr('commands.common.unknownOption', { arg }))
    } else {
      if (!Object.hasOwn(PLATFORMS, arg)) {
        throw new UsageError(
          tr('commands.common.unknownPlatform', { arg, platforms: platformNames() }),
        )
      }
      if (!options.platforms.includes(arg)) options.platforms.push(arg)
    }
  }
  return options
}

export async function connectCommand(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    cwd = process.cwd(),
    stdin = process.stdin,
    open = openBrowser,
    sleep,
    now,
    clientName,
    installFn = installPlugin,
  }: {
    env?: Env
    out?: Writer & { isTTY?: boolean; columns?: number }
    cwd?: string
    stdin?: Reader
    open?: (url: string) => void
    sleep?: (ms: number) => Promise<void>
    now?: () => number
    clientName?: string
    installFn?: typeof installPlugin
  } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const options = parseConnectArgs(argv, locale)
  const interactive = Boolean(stdin?.isTTY && out?.isTTY)

  let ids = options.platforms
  let url: string | null = null
  let suggestedUrl: string | undefined
  if (options.serverUrl) {
    url = resolveServerUrl(options, env, null, locale)
  } else {
    const rawEnvUrl = (env.KIOKU_SERVER_URL ?? '').trim().replace(/\/+$/, '')
    const envUrlProblem = rawEnvUrl ? serverUrlProblem(rawEnvUrl, locale) : null
    if (rawEnvUrl && !envUrlProblem) {
      url = rawEnvUrl
    } else if (rawEnvUrl && envUrlProblem) {
      if (!interactive) throw new KiokuFailure(envUrlProblem)
      suggestedUrl = (await defaultServerUrl(env)) ?? undefined
    } else {
      url = await defaultServerUrl(env)
    }
  }

  let ui: Awaited<ReturnType<typeof loadPrompts>> = null
  if (!ids.length) {
    if (!interactive) {
      throw new UsageError(tr('commands.connect.missingPlatform', { platforms: platformNames() }))
    }
    ui = await loadPrompts({ input: stdin, output: out, env })
    if (!ui) throw new KiokuFailure(tr('commands.connect.wizardUnavailable'))
  }

  if (!url && interactive) {
    ui ??= await loadPrompts({ input: stdin, output: out, env })
    if (ui) {
      const envHint = serverEnvHint(env, locale)
      if (envHint) ui.log.warn(envHint)
      const entered = await ui.text({
        message: tr('commands.connect.serverUrlPrompt'),
        placeholder: 'https://kioku.example.com',
        ...(suggestedUrl ? { initialValue: suggestedUrl } : {}),
        validate: (v) =>
          serverUrlProblem((v ?? '').trim().replace(/\/+$/, ''), locale) ?? undefined,
      })
      if (isCancel(entered)) return 0
      url = String(entered).trim().replace(/\/+$/, '')
    }
  }

  if (!ids.length && ui) {
    const rows = await Promise.all(
      Object.keys(PLATFORMS).map((id) => scanPlatform(id, { env, cwd, url })),
    )
    const candidates = rows.filter((r) => !(r.connection === 'ok' && !r.otherServer))
    const picked = await ui.multiselect({
      message: tr('commands.connect.selectPlatformsPrompt'),
      options: (candidates.length ? candidates : rows).map((r) => {
        const presence = effectivePresence(r)
        const surfaceText = presence === 'installed' ? formatPlatformSurfaces(r, locale) : null
        const hint =
          presence === 'installed'
            ? surfaceText && surfaceText !== 'CLI'
              ? surfaceText
              : undefined
            : presence === 'config-only'
              ? tr('commands.connect.hintConfigOnly')
              : tr('commands.connect.hintAbsent')
        return {
          value: r.id,
          label: r.name,
          ...(hint ? { hint } : {}),
        }
      }),
      initialValues: rows
        .filter((r) => effectivePresence(r) === 'installed' && r.connection !== 'ok')
        .map((r) => r.id),
      required: true,
    })
    if (isCancel(picked) || !picked.length) return 0
    ids = picked
  }

  if (!url) {
    throw new UsageError(tr('commands.common.serverUrlRequired'))
  }
  const urlProblem = serverUrlProblem(url, locale)
  if (urlProblem) throw new KiokuFailure(urlProblem)
  await assertServerSupported(url, locale)
  await rememberServerUrl(url, env).catch(() => {})

  const readyIds: string[] = []
  const preFailed: Array<{ id: string; status: 'failed'; reason: string }> = []
  for (const id of ids) {
    try {
      const conflictStatus = await ensureNoConflicts(id, PLATFORMS[id].name, {
        env,
        cwd,
        out,
        stdin,
        remove: options.removeConflicts,
      })
      if (conflictStatus === 'cancelled') return 0
      readyIds.push(id)
    } catch (err) {
      if (!(err instanceof KiokuFailure)) throw err
      preFailed.push({ id, status: 'failed', reason: err.message })
    }
  }

  const results = readyIds.length
    ? await connectPlatforms(
        { url, ids: readyIds },
        {
          env,
          out,
          cwd,
          open,
          browser: options.browser,
          clientName,
          sleep,
          now,
        },
      )
    : []
  const allResults = [...preFailed, ...results]
  out.write(`\n${resultsText(allResults, locale)}\n`)

  const connected = allResults.filter((r) => r.status === 'connected').map((r) => r.id)
  const manualIds: string[] = []
  let postFailed = false

  if (options.install && connected.length) {
    out.write(`\n${tr('commands.connect.verifyHeader')}\n`)
    for (const id of connected) {
      const installRes = await installFn(id, { env, cwd })
      out.write(`  [${PLATFORMS[id].name}] ${installRes.message}\n`)
      if (installRes.status === 'manual') manualIds.push(id)
      else if (installRes.status === 'failed') postFailed = true
      const config = await PLATFORMS[id].readConfig?.(env).catch(() => null)
      if (config) {
        const handshake = await verifyConnectionHandshake(id, config, { env })
        if (!handshake.ok) postFailed = true
        for (const line of formatHandshakeLines(handshake, locale)) {
          out.write(`  ${line}\n`)
        }
      }
    }
  } else if (connected.length) {
    manualIds.push(...connected)
  }

  if (manualIds.length) {
    const steps = await pluginSteps(manualIds, { env, cwd, url })
    if (steps) out.write(`\n${steps}\n`)
  }

  return allResults.some((r) => r.status === 'failed') || postFailed ? 1 : 0
}

async function discoverFootprintPlatforms(env: Env, cwd: string): Promise<string[]> {
  const scans = await Promise.all(
    Object.keys(PLATFORMS).map(async (id) => {
      const { row } = await scanLocalPlatform(id, { env, cwd, url: null })
      return hasKiokuFootprint(row) ? id : null
    }),
  )
  return scans.filter((id): id is string => id !== null)
}

async function runRemovalTargets(
  targets: string[],
  {
    removePlugin,
    removeConfig,
    dryRun,
    env,
    cwd,
    out,
    stdin,
    locale,
    uninstallFn = uninstallPlugin,
  }: {
    removePlugin: boolean
    removeConfig: boolean
    dryRun: boolean
    env: Env
    cwd: string
    out: Writer
    stdin: Reader
    locale: Locale
    uninstallFn?: typeof uninstallPlugin
  },
): Promise<number> {
  const tr = tFor(locale)
  let failed = false
  const revokeHints: Array<{ name: string; url: string; prefix?: string }> = []
  const backupHints = new Set<string>()

  for (const [index, id] of targets.entries()) {
    const name = PLATFORMS[id].name
    if (targets.length > 1) {
      if (index > 0) out.write('\n')
      out.write(`── ${name} ──\n`)
    }

    if (dryRun) {
      if (removePlugin) {
        out.write(`${tr('commands.uninstall.dryRunPlugin', { name })}\n`)
      }
      if (removeConfig) {
        const code = await setup([id, '--undo', '--dry-run'], {
          env,
          out,
          cwd,
          stdin,
          skipConflicts: true,
          hints: false,
          login: null,
        })
        if (code !== 0) failed = true
      }
      const backups = await detectBackupFiles(id, env).catch(() => [] as string[])
      for (const file of backups) backupHints.add(file)
      continue
    }

    // 卸载前尽力记录服务地址与 whoami 返回的密钥前缀（绝不打印或截取明文密钥）
    const savedCfg = await Promise.resolve(PLATFORMS[id].readConfig?.(env)).catch(() => null)
    let keyPrefix: string | undefined
    if (savedCfg && removeConfig) {
      const who = await whoami(savedCfg, locale).catch(() => null)
      if (who?.key?.prefix) keyPrefix = plain(who.key.prefix)
    }

    // 必须先卸插件再跑 setup --undo，确保纯桌面端 OpenClaw 在清空 setup-state 前读到原记忆槽位
    if (removePlugin) {
      const res = await uninstallFn(id, { env, cwd })
      if (res.status === 'failed') failed = true
      const icon =
        res.status === 'uninstalled'
          ? '✓'
          : res.status === 'absent'
            ? '·'
            : res.status === 'manual'
              ? '!'
              : '✗'
      out.write(`${icon} ${res.message}\n`)
      if (res.commands?.length) {
        for (const cmd of res.commands) out.write(`  ${cmd}\n`)
      }
      if (res.notes?.length) {
        for (const note of res.notes) out.write(`  ${note}\n`)
      }
      if (res.after && res.status === 'manual') {
        out.write(`  ${res.after}\n`)
      }
    }

    if (removeConfig) {
      const code = await setup([id, '--undo'], {
        env,
        out,
        cwd,
        stdin,
        skipConflicts: true,
        hints: false,
        login: null,
      })
      if (code !== 0) failed = true
      if (savedCfg) {
        revokeHints.push({
          name,
          url: `${shownUrl(savedCfg.url)}/settings/keys`,
          ...(keyPrefix ? { prefix: keyPrefix } : {}),
        })
      }
    }

    const backups = await detectBackupFiles(id, env).catch(() => [] as string[])
    for (const file of backups) backupHints.add(file)
  }

  if (!dryRun && revokeHints.length) {
    out.write('\n')
    for (const hint of revokeHints) {
      out.write(
        `! ${
          hint.prefix
            ? tr('commands.uninstall.revokeKeyWithPrefix', {
                name: hint.name,
                prefix: hint.prefix,
                url: hint.url,
              })
            : tr('commands.uninstall.revokeKeyNoPrefix', {
                name: hint.name,
                url: hint.url,
              })
        }\n`,
      )
    }
  }
  if (backupHints.size) {
    out.write(
      `  ${tr('commands.uninstall.backupHint', {
        files: [...backupHints].map((f) => plain(f)).join(tr('common.listSeparator')),
      })}\n`,
    )
  }
  return failed ? 1 : 0
}

export function getUninstallUsage(locale: Locale = getLocale()): string {
  return t('commands.uninstall.usage', { platforms: platformNames(locale) }, locale)
}

export const UNINSTALL_USAGE = getUninstallUsage('zh-CN')

export function parseUninstallArgs(
  argv: string[],
  locale: Locale = getLocale(),
): {
  platforms: string[]
  all: boolean
  keepPlugin: boolean
  keepConfig: boolean
  dryRun: boolean
  yes: boolean
} {
  const tr = tFor(locale)
  const platforms: string[] = []
  let all = false
  let keepPlugin = false
  let keepConfig = false
  let dryRun = false
  let yes = false
  for (const arg of argv) {
    if (arg === '--all') all = true
    else if (arg === '--keep-plugin') keepPlugin = true
    else if (arg === '--keep-config') keepConfig = true
    else if (arg === '--dry-run') dryRun = true
    else if (arg === '-y' || arg === '--yes') yes = true
    else if (arg.startsWith('-')) throw new UsageError(tr('commands.common.unknownOption', { arg }))
    else {
      if (!Object.hasOwn(PLATFORMS, arg)) {
        throw new UsageError(
          tr('commands.common.unknownPlatform', { arg, platforms: platformNames(locale) }),
        )
      }
      if (!platforms.includes(arg)) platforms.push(arg)
    }
  }
  if (keepPlugin && keepConfig) {
    throw new UsageError(tr('commands.uninstall.keepBothConflict'))
  }
  if (all && platforms.length) {
    throw new UsageError(tr('commands.clean.allConflictWithPlatform'))
  }
  if (!all && !platforms.length) {
    throw new UsageError(
      tr('commands.uninstall.missingPlatform', { platforms: platformNames(locale) }),
    )
  }
  return { platforms, all, keepPlugin, keepConfig, dryRun, yes }
}

export async function uninstallCommand(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    cwd = process.cwd(),
    stdin = process.stdin,
    uninstallFn = uninstallPlugin,
  }: {
    env?: Env
    out?: Writer
    cwd?: string
    stdin?: Reader
    uninstallFn?: typeof uninstallPlugin
  } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const { platforms, all, keepPlugin, keepConfig, dryRun, yes } = parseUninstallArgs(argv, locale)
  const targets = all ? await discoverFootprintPlatforms(env, cwd) : platforms
  if (!targets.length) {
    out.write(`${tr('commands.uninstall.noTargets')}\n`)
    return 0
  }
  if (!dryRun && !yes) {
    if (!stdin.isTTY) {
      throw new KiokuFailure(tr('commands.uninstall.nonInteractiveRequiresYes'))
    }
    const names = targets.map((id) => PLATFORMS[id].name).join(sep)
    const ok = await confirm(tr('commands.uninstall.confirmPrompt', { names }), { stdin, out })
    if (!ok) {
      out.write(`${tr('commands.disconnect.noChanges')}\n`)
      return 0
    }
  }
  return runRemovalTargets(targets, {
    removePlugin: !keepPlugin,
    removeConfig: !keepConfig,
    dryRun,
    env,
    cwd,
    out,
    stdin,
    locale,
    uninstallFn,
  })
}

export function getDisconnectUsage(locale: Locale = getLocale()): string {
  return t('commands.disconnect.usage', { platforms: platformNames(locale) }, locale)
}

export const DISCONNECT_USAGE = getDisconnectUsage('zh-CN')

export function parseDisconnectArgs(
  argv: string[],
  locale: Locale = getLocale(),
): {
  platforms: string[]
  platform: string | null
  all: boolean
  purge: boolean
  dryRun: boolean
  yes: boolean
} {
  const tr = tFor(locale)
  const platforms: string[] = []
  let all = false
  let purge = false
  let dryRun = false
  let yes = false
  for (const arg of argv) {
    if (arg === '--all') all = true
    else if (arg === '--purge') purge = true
    else if (arg === '--dry-run') dryRun = true
    else if (arg === '-y' || arg === '--yes') yes = true
    else if (arg.startsWith('-')) throw new UsageError(tr('commands.common.unknownOption', { arg }))
    else {
      if (!Object.hasOwn(PLATFORMS, arg)) {
        throw new UsageError(
          tr('commands.common.unknownPlatform', { arg, platforms: platformNames(locale) }),
        )
      }
      if (!platforms.includes(arg)) platforms.push(arg)
    }
  }
  if (all && platforms.length) {
    throw new UsageError(tr('commands.clean.allConflictWithPlatform'))
  }
  if (!all && !platforms.length) {
    throw new UsageError(
      tr('commands.disconnect.missingPlatform', { platforms: platformNames(locale) }),
    )
  }
  return {
    platforms,
    platform: platforms.length === 1 ? platforms[0]! : null,
    all,
    purge,
    dryRun,
    yes,
  }
}

export async function disconnectCommand(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    cwd = process.cwd(),
    stdin = process.stdin,
    uninstallFn = uninstallPlugin,
  }: {
    env?: Env
    out?: Writer
    cwd?: string
    stdin?: Reader
    uninstallFn?: typeof uninstallPlugin
  } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const { platforms, all, purge, dryRun, yes } = parseDisconnectArgs(argv, locale)
  const targets = all ? await discoverFootprintPlatforms(env, cwd) : platforms
  if (!targets.length) {
    out.write(`${tr('commands.uninstall.noTargets')}\n`)
    return 0
  }
  if (!dryRun && !yes) {
    if (!stdin.isTTY) {
      throw new KiokuFailure(tr('commands.disconnect.nonInteractiveRequiresYes'))
    }
    const name = targets.map((id) => PLATFORMS[id].name).join(sep)
    const ok = await confirm(tr('commands.disconnect.confirmPrompt', { name }), { stdin, out })
    if (!ok) {
      out.write(`${tr('commands.disconnect.noChanges')}\n`)
      return 0
    }
  }
  return runRemovalTargets(targets, {
    removePlugin: purge,
    removeConfig: true,
    dryRun,
    env,
    cwd,
    out,
    stdin,
    locale,
    uninstallFn,
  })
}

export function getUpgradeUsage(locale: Locale = getLocale()): string {
  return t('commands.upgrade.usage', { platforms: platformNames(locale) }, locale)
}

export const UPGRADE_USAGE = getUpgradeUsage('zh-CN')

export function parseUpgradeArgs(
  argv: string[],
  locale: Locale = getLocale(),
): {
  platforms: string[]
  all: boolean
  check: boolean
  syncConfig: boolean
  dryRun: boolean
  json: boolean
} {
  const tr = tFor(locale)
  const platforms: string[] = []
  let all = false
  let check = false
  let syncConfig = true
  let dryRun = false
  let json = false
  for (const arg of argv) {
    if (arg === '--all') all = true
    else if (arg === '--check') check = true
    else if (arg === '--no-sync-config') syncConfig = false
    else if (arg === '--dry-run') dryRun = true
    else if (arg === '--json') json = true
    else if (arg.startsWith('-')) throw new UsageError(tr('commands.common.unknownOption', { arg }))
    else {
      if (!Object.hasOwn(PLATFORMS, arg)) {
        throw new UsageError(
          tr('commands.common.unknownPlatform', { arg, platforms: platformNames(locale) }),
        )
      }
      if (!platforms.includes(arg)) platforms.push(arg)
    }
  }
  if (all && platforms.length) {
    throw new UsageError(tr('commands.clean.allConflictWithPlatform'))
  }
  if (json && !check) {
    throw new UsageError(tr('commands.upgrade.jsonRequiresCheck'))
  }
  return { platforms, all, check, syncConfig, dryRun, json }
}

export async function upgradeCommand(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    cwd = process.cwd(),
    installFn = installPlugin,
    checkUpdatesFn = checkUpdates,
  }: {
    env?: Env
    out?: Writer
    cwd?: string
    installFn?: typeof installPlugin
    checkUpdatesFn?: (opts?: { env?: Env; force?: boolean }) => Promise<UpdateCheckResult>
  } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const opts = parseUpgradeArgs(argv, locale)

  if (opts.check) {
    const checkRes = await checkUpdatesFn({ env, force: true })
    const targetIds = opts.all
      ? Object.keys(PLATFORMS)
      : opts.platforms.length
        ? opts.platforms
        : await discoverFootprintPlatforms(env, cwd)
    const scanned = await Promise.all(
      targetIds.map(async (id) => {
        const { row } = await scanLocalPlatform(id, { env, cwd, url: null })
        return applyUpdateCacheToRow(row, { latest: checkRes.latest, edge: checkRes.edge })
      }),
    )
    const cliUpdate = compareCliUpdate(CLI_VERSION, {
      latest: checkRes.latest,
      edge: checkRes.edge,
    })
    const payload = {
      ok: checkRes.ok,
      source: checkRes.source,
      registry: checkRes.registry,
      checkedAt: checkRes.checkedAt,
      ...(checkRes.error ? { error: checkRes.error } : {}),
      cli: cliUpdate,
      platforms: scanned.map((row) => ({
        id: row.id,
        name: row.name,
        plugin: row.plugin,
        installedVersion: row.installedVersion ?? null,
        pluginUpdate: row.pluginUpdate ?? null,
        hasConfigDrift: Boolean(row.hasConfigDrift),
        ...(row.t3PluginUnsynced ? { t3PluginUnsynced: row.t3PluginUnsynced } : {}),
        hasLegacy: Boolean(
          row.legacyPlugin?.legacySource ||
          row.legacyPlugin?.outdatedPlugin ||
          row.legacyPlugin?.staleToolCache,
        ),
      })),
    }
    if (opts.json) {
      out.write(`${JSON.stringify(payload, null, 2)}\n`)
      return checkRes.ok ? 0 : 1
    }

    const checkedNote = formatCheckedAtText(checkRes.checkedAt, locale)
    out.write(`${tr('commands.upgrade.checkHeader', { time: checkedNote })}\n`)
    if (!checkRes.ok && checkRes.error) {
      out.write(
        `! ${tr('commands.upgrade.checkFailed', {
          reason: formatUpdateCheckError(checkRes.error, locale),
        })}\n`,
      )
    }

    const cliLine =
      cliUpdate.status === 'outdated' && cliUpdate.target
        ? `! ${tr('commands.upgrade.cliOutdated', {
            current: plain(CLI_VERSION),
            target: plain(cliUpdate.target),
          })}`
        : cliUpdate.status === 'up-to-date'
          ? `✓ ${tr('commands.upgrade.cliUpToDate', { current: plain(CLI_VERSION) })}`
          : cliUpdate.status === 'ahead'
            ? `✓ ${tr('commands.upgrade.cliAhead', { current: plain(CLI_VERSION) })}`
            : `· ${tr('commands.upgrade.cliUnknown', { current: plain(CLI_VERSION) })}`
    out.write(`${cliLine}\n`)
    if (cliUpdate.status === 'outdated' && !isDevCliRuntime()) {
      out.write(
        `  ${tr('commands.upgrade.cliUpgradeCmd', {
          cmd: cliUpgradeHintCommand(cliUpdate.channel),
        })}\n`,
      )
    }

    let anyActionable = cliUpdate.status === 'outdated'
    let needsCliHint = false
    if (!scanned.length) {
      out.write(`  ${tr('commands.upgrade.noTargets')}\n`)
    } else {
      for (const row of scanned) {
        const upd: PluginUpdateComparison | undefined = row.pluginUpdate
        const hasLegacy = Boolean(
          row.legacyPlugin?.legacySource ||
          row.legacyPlugin?.outdatedPlugin ||
          row.legacyPlugin?.staleToolCache,
        )
        const parts: string[] = []
        if (upd?.status === 'outdated' && upd.installed && upd.target) {
          parts.push(
            tr('commands.upgrade.itemOutdated', {
              installed: plain(upd.installed),
              target: plain(upd.target),
            }),
          )
          anyActionable = true
          if (upd.requiresCliUpgrade) needsCliHint = true
        } else if (upd?.status === 'up-to-date' && upd.installed) {
          parts.push(tr('commands.upgrade.itemUpToDate', { installed: plain(upd.installed) }))
        } else if (upd?.status === 'ahead' && upd.installed) {
          parts.push(tr('commands.upgrade.itemAhead', { installed: plain(upd.installed) }))
        } else if (row.installedVersion) {
          parts.push(`v${plain(row.installedVersion)}`)
        } else if (row.plugin === false) {
          parts.push(tr('commands.upgrade.itemNotInstalled'))
          anyActionable = true
        } else {
          parts.push(tr('commands.upgrade.itemUnknown'))
        }
        if (hasLegacy) {
          parts.push(tr('commands.upgrade.itemLegacy'))
          anyActionable = true
        }
        if (row.hasConfigDrift) {
          parts.push(tr('commands.upgrade.itemDrift'))
          anyActionable = true
        }
        if (row.t3PluginUnsynced) {
          parts.push(tr('commands.upgrade.itemT3Sync', { count: row.t3PluginUnsynced }))
          anyActionable = true
        }
        const icon =
          upd?.status === 'outdated' ||
          hasLegacy ||
          row.hasConfigDrift ||
          Boolean(row.t3PluginUnsynced) ||
          row.plugin === false
            ? '!'
            : upd?.status === 'up-to-date' || upd?.status === 'ahead'
              ? '✓'
              : '·'
        out.write(`${icon} [${row.name}] ${parts.join(' · ')}\n`)
      }
    }
    if (needsCliHint && cliUpdate.status !== 'outdated' && !isDevCliRuntime()) {
      out.write(
        `  ${tr('commands.upgrade.cliUpgradeCmd', {
          cmd: cliUpgradeHintCommand(cliUpdate.channel),
        })}\n`,
      )
    }
    if (checkRes.ok && !anyActionable) {
      out.write(`✓ ${tr('commands.upgrade.allUpToDate')}\n`)
    }
    return checkRes.ok ? 0 : 1
  }

  let targets = opts.all ? Object.keys(PLATFORMS) : opts.platforms
  if (!targets.length) {
    targets = []
    for (const id of Object.keys(PLATFORMS)) {
      const cfg = await PLATFORMS[id].readConfig?.(env).catch(() => null)
      const st = await PLATFORMS[id].status({ env, cwd }).catch(() => ({ plugin: false }))
      if (cfg || st.plugin) targets.push(id)
    }
  }
  if (!targets.length) {
    out.write(`${tr('commands.upgrade.noTargets')}\n`)
    return 0
  }

  const cache = await readUpdateCache(env).catch(() => null)
  const cliUpdate = cache
    ? compareCliUpdate(CLI_VERSION, { latest: cache.latest, edge: cache.edge })
    : null
  let needsCliHint = cliUpdate?.status === 'outdated'
  let failed = false

  for (const id of targets) {
    const platform = PLATFORMS[id]
    const cfg = await platform.readConfig?.(env).catch(() => null)
    const legacy = await detectLegacyPlugin(id, { env, cwd }).catch(() => null)

    if (opts.dryRun) {
      const steps: string[] = []
      if (opts.syncConfig && cfg && platform.setup) {
        steps.push(tr('commands.upgrade.dryRunSyncConfig'))
      }
      if (legacy?.legacySource) {
        steps.push(tr('commands.upgrade.dryRunRemoveLegacy'))
      }
      steps.push(tr('commands.upgrade.dryRunPlugin'))
      if (cfg) steps.push(tr('commands.upgrade.dryRunMcp'))
      out.write(`[${platform.name}] ${steps.join(' → ')}\n`)
      continue
    }

    if (opts.syncConfig && cfg && platform.setup) {
      try {
        await platform.setup(
          { serverUrl: cfg.url, dryRun: false, undo: false, check: false, requireTarget: true },
          {
            env,
            out: { write: () => true },
            cwd,
            readKey: async () => cfg.key,
            plain,
            login: null,
            hints: false,
            skipPluginLinkSync: true,
          },
        )
      } catch (err) {
        if (err instanceof KiokuFailure) {
          out.write(
            `  ! [${platform.name}] ${tr('commands.upgrade.syncConfigWarn', {
              reason: err.message,
            })}\n`,
          )
        } else {
          throw err
        }
      }
    }

    let reinstallAfterLegacy = false
    if (legacy?.legacySource) {
      const removed = await removeLegacySource(id, legacy, { env, cwd }).catch(() => null)
      if (removed?.removed) {
        reinstallAfterLegacy = true
        for (const note of removed.notes) out.write(`  ✓ ${note}\n`)
      } else if (removed) {
        for (const note of removed.notes) out.write(`  ! ${note}\n`)
      }
    }

    const res = await installFn(id, { env, cwd, upgrade: !reinstallAfterLegacy })
    if (res.status === 'failed') failed = true
    out.write(`[${platform.name}] ${res.message}\n`)
    if (res.commands?.length && res.status === 'manual') {
      for (const cmd of res.commands) out.write(`  ${cmd}\n`)
    }
    if (cache) {
      const { row } = await scanLocalPlatform(id, { env, cwd, url: cfg?.url ?? null })
      const updated = applyUpdateCacheToRow(row, cache)
      if (updated.pluginUpdate?.requiresCliUpgrade) needsCliHint = true
    }
    if (cfg) {
      try {
        const tools = await fetchMcpTools(cfg, undefined, locale)
        if (Array.isArray(tools) && tools.length) {
          if (id === 'openclaw' || id === 'omp') {
            await writeToolCache(id, { url: cfg.url, key: cfg.key, locale, tools }, env).catch(
              () => {},
            )
            out.write(`  ✓ ${tr('commands.common.mcpToolsRefreshed', { count: tools.length })}\n`)
          } else {
            out.write(`  ✓ ${tr('commands.common.mcpHandshakeOk', { count: tools.length })}\n`)
          }
        } else {
          out.write(`  ! ${tr('commands.upgrade.noMcpTools')}\n`)
        }
      } catch (err) {
        out.write(
          `  ! ${tr('commands.common.mcpToolsFailed', { reason: failureText(err, locale) })}\n`,
        )
      }
    }
  }

  if (opts.dryRun) {
    out.write(`${tr('common.clean.dryRunDone')}\n`)
    return 0
  }
  if (needsCliHint && !isDevCliRuntime()) {
    const cmd = cliUpgradeHintCommand(cliUpdate?.channel)
    const target = cliUpdate?.target
    out.write(
      `! ${
        target
          ? tr('commands.upgrade.cliBehindHintWithVer', { target: plain(target), cmd })
          : tr('commands.upgrade.cliBehindHint', { cmd })
      }\n`,
    )
  }
  return failed ? 1 : 0
}

export function getOpenUsage(locale: Locale = getLocale()): string {
  return t('commands.open.usage', undefined, locale)
}

export const OPEN_USAGE = getOpenUsage('zh-CN')

export async function openCommand(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    open = openBrowser,
  }: { env?: Env; out?: Writer & { isTTY?: boolean }; open?: (url: string) => void } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  let explicit: string | undefined
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--server-url') {
      explicit = argv[++i]
      if (!explicit) throw new UsageError(tr('commands.common.missingServerUrl'))
    } else throw new UsageError(tr('commands.common.unknownOption', { arg }))
  }
  const url =
    explicit?.trim().replace(/\/+$/, '') ??
    (env.KIOKU_SERVER_URL ?? '').trim().replace(/\/+$/, '') ??
    undefined
  const resolved = (url || (await defaultServerUrl(env))) ?? ''
  if (!resolved) {
    const envHint = serverEnvHint(env, locale)
    const suffix = envHint ? tr('commands.open.hintSuffix', { hint: envHint }) : ''
    throw new KiokuFailure(tr('commands.open.noServerUrl', { suffix }))
  }
  const problem = serverUrlProblem(resolved, locale)
  if (problem) throw new KiokuFailure(problem)
  const shown = shownUrl(resolved)
  out.write(
    `${tr('commands.open.opening', { url: osc8Link(shown, shown, { stream: out, env }) })}\n`,
  )
  open(shown)
  return 0
}

export function getLocalUsage(locale: Locale = getLocale()): string {
  return t('commands.local.usage', { port: LOCAL_PORT }, locale)
}

export const LOCAL_USAGE = getLocalUsage('zh-CN')

export function parseLocalArgs(
  argv: string[],
  locale: Locale = getLocale(),
): {
  action: 'up' | 'down' | 'status' | 'logs'
  dir?: string
} {
  const tr = tFor(locale)
  let action: 'up' | 'down' | 'status' | 'logs' | undefined
  let dir: string | undefined
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--dir') {
      const value = argv[++i]
      if (!value) throw new UsageError(tr('commands.local.missingDir'))
      dir = value
    } else if (arg.startsWith('-')) {
      throw new UsageError(tr('commands.common.unknownOption', { arg }))
    } else if (arg === 'up' || arg === 'down' || arg === 'status' || arg === 'logs') {
      if (action) throw new UsageError(tr('commands.local.tooManyActions'))
      action = arg
    } else {
      throw new UsageError(tr('commands.local.unknownAction', { arg }))
    }
  }
  return { action: action ?? 'up', dir }
}

export async function localCommand(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    probeHealth = probeLocalHealth,
    composeStateFn = composeState,
    setupDoneFn = setupDone,
  }: {
    env?: Env
    out?: Writer & { isTTY?: boolean }
    probeHealth?: typeof probeLocalHealth
    composeStateFn?: typeof composeState
    setupDoneFn?: typeof setupDone
  } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const { action, dir: rawDir } = parseLocalArgs(argv, locale)
  const dir = expandDir(rawDir ?? defaultLocalDir(env), env)
  const theme = createTheme({ stream: out, env })

  if (action === 'status') {
    const state = await composeStateFn(dir, env)
    const probe = state === 'running' ? await probeHealth(LOCAL_URL, locale) : null
    const olderGen = Boolean(probe && probe.generation !== null && probe.generation < SUPPORTED_API)
    const newerGen = Boolean(probe && probe.generation !== null && probe.generation > SUPPORTED_API)
    const isUp = probe?.state === 'ok' && probe.generation === SUPPORTED_API
    const inited = isUp ? await setupDoneFn(LOCAL_URL, locale) : false
    const healthLine = olderGen
      ? tr('commands.local.statusOlderGen', {
          version: plain(probe?.version) || tr('commands.local.versionUnknown'),
        })
      : newerGen
        ? tr('commands.local.statusNewerGen', { generation: probe!.generation! })
        : probe?.state === 'unavailable'
          ? probe.database === 'failed'
            ? databaseFailedText(locale)
            : tr('commands.local.statusDbUnavailable')
          : isUp
            ? tr('commands.local.statusReady', { url: LOCAL_URL })
            : tr('commands.local.statusNotReady')
    const containerState =
      state === 'running'
        ? tr('commands.local.containerRunning')
        : state === 'stopped'
          ? tr('commands.local.containerStopped')
          : tr('commands.local.containerNone')
    const buildText = isUp && probe?.version ? formatServerBuild(probe.version, probe.commit) : null
    const buildDate = isUp ? formatBuiltDate(probe?.builtAt) : null
    const versionDisplay = buildText
      ? buildDate
        ? `${buildText} · ${buildDate}`
        : buildText
      : null
    const box = renderBox({
      title: tr('commands.local.boxTitle'),
      theme,
      sections: [
        {
          lines: [
            tr('commands.local.fieldDir', { dir: plain(dir) }),
            tr('commands.local.fieldContainer', { state: containerState }),
            tr('commands.local.fieldHealth', { health: healthLine }),
            ...(versionDisplay
              ? [tr('commands.local.fieldVersion', { version: versionDisplay })]
              : []),
            ...(isUp
              ? [
                  tr('commands.local.fieldInit', {
                    state: inited
                      ? tr('commands.local.initDone')
                      : tr('commands.local.initPending'),
                  }),
                ]
              : []),
          ],
        },
      ],
    })
    out.write(`${box}\n`)
    return 0
  }

  if (action === 'down') {
    if (!(await hasCompose(env))) throw new KiokuFailure(tr('commands.local.noCompose'))
    const composePath = join(dir, 'compose.yaml')
    if (!(await stat(composePath).catch(() => null))) {
      throw new KiokuFailure(tr('commands.local.noComposeFile', { dir: plain(dir) }))
    }
    const res = await capture(
      'docker',
      ['compose', '-f', composePath, '--project-directory', dir, 'down'],
      env,
      { timeout: 120_000 },
    )
    if (!res.ok) throw new KiokuFailure(tr('commands.local.downFailed'))
    out.write(`✓ ${tr('commands.local.stopped', { dir: plain(dir) })}\n`)
    return 0
  }

  if (action === 'logs') {
    if (!(await hasCompose(env))) throw new KiokuFailure(tr('commands.local.noCompose'))
    const composePath = join(dir, 'compose.yaml')
    if (!(await stat(composePath).catch(() => null))) {
      throw new KiokuFailure(tr('commands.local.noComposeFile', { dir: plain(dir) }))
    }
    const res = await capture(
      'docker',
      ['compose', '-f', composePath, '--project-directory', dir, 'logs', '--tail', '50', 'kioku'],
      env,
      { timeout: 30_000 },
    )
    if (!res.ok) throw new KiokuFailure(tr('commands.local.logsFailed'))
    out.write(res.output || res.stdout)
    return 0
  }

  // up
  const initialProbe = await probeHealth(LOCAL_URL, locale)
  if (initialProbe.state === 'ok' && initialProbe.generation === SUPPORTED_API) {
    await rememberServerUrl(LOCAL_URL, env).catch(() => {})
    out.write(`✓ ${tr('commands.local.alreadyRunning', { port: LOCAL_PORT, url: LOCAL_URL })}\n`)
    return 0
  }
  const mismatch = generationProblem(initialProbe, locale)
  if (mismatch) throw new KiokuFailure(mismatch)
  if (!(await hasCompose(env))) {
    throw new KiokuFailure(tr('commands.local.noComposeInstallHint'))
  }
  const existing = await composeState(dir, env)
  let code: string | null
  if (existing === 'none') {
    if (await portBusy(LOCAL_PORT)) {
      throw new KiokuFailure(tr('commands.local.portBusy', { port: LOCAL_PORT }))
    }
    const release = await latestRelease({ locale })
    const prepared = await prepareDir(dir, release, { locale })
    code = prepared.env.setupCode
    out.write(`✓ ${tr('commands.local.preparedDir', { dir: plain(dir), tag: release.imageTag })}\n`)
  } else {
    code = await setupCodeIn(dir)
  }

  out.write(`${tr('commands.local.starting')}\n`)
  await composeUp(dir, env)
  const up = await waitUntil(
    async () => {
      const p = await probeHealth(LOCAL_URL, locale)
      return p.state === 'ok' && p.generation === SUPPORTED_API
    },
    {
      timeoutMs: 180_000,
    },
  )
  if (!up) {
    throw new KiokuFailure(tr('commands.local.startTimeout', { dir: plain(dir) }))
  }
  out.write(`✓ ${tr('commands.local.ready', { url: LOCAL_URL })}\n`)
  await rememberServerUrl(LOCAL_URL, env).catch(() => {})
  if (!(await setupDone(LOCAL_URL, locale))) {
    const codeLines = code
      ? [
          tr('commands.local.setupCodeLine', { code }),
          tr('commands.local.setupOpenLine', { url: LOCAL_URL }),
        ]
      : [tr('commands.local.setupLogsHint', { dir: plain(dir) })]
    out.write(
      `${renderBox({ title: tr('commands.local.setupPendingTitle'), theme, sections: [{ lines: codeLines }] })}\n`,
    )
  }
  return 0
}
