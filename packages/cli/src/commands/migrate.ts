// kioku migrate：识别服务端换代后的旧版客户端接入，卸载旧插件来源、清理工具清单缓存、
// 更新插件并批量重新授权，最后调用 doctor 完成连通与配置校验

import {
  fetchMcpTools,
  generationProblem,
  probeServer,
  unavailableText,
  type ServerProbe,
} from '../api.ts'
import { connectPlatforms } from '../connect.ts'
import {
  KiokuFailure,
  UsageError,
  failureText,
  plain,
  serverUrlProblem,
  shownUrl,
  writeToolCache,
} from '../core.ts'
import { doctor } from '../doctor.ts'
import {
  SUPPORTED_LOCALES,
  getLocale,
  resolveCliLocale,
  t,
  tFor,
  type Locale,
} from '../i18n/index.ts'
import { rememberServerUrl } from '../identity.ts'
import { confirm } from '../import.ts'
import { installPlugin } from '../installer.ts'
import {
  clearLegacyToolCache,
  detectLegacyPlugin,
  removeLegacySource,
  toolCacheExists,
  type LegacyPluginFindings,
} from '../legacy.ts'
import { openBrowser, type DeviceAuthPrompt } from '../login.ts'
import { defaultServerUrl, scanPlatform, type PlatformRow } from '../panel.ts'
import { platformNames, PLATFORMS } from '../platforms.ts'
import type { Env, Reader, Writer } from '../types.ts'
import { createTheme, renderBox } from '../ui/theme.ts'

export function getMigrateUsage(locale: Locale = getLocale()): string {
  return t('commands.migrate.usage', { platforms: platformNames() }, locale)
}

export const MIGRATE_USAGE = getMigrateUsage('zh-CN')

export interface MigrateOptions {
  platforms: string[]
  serverUrl?: string
  yes: boolean
  browser: boolean
  dryRun: boolean
}

export function parseMigrateArgs(argv: string[], locale: Locale = getLocale()): MigrateOptions {
  const tr = tFor(locale)
  const options: MigrateOptions = {
    platforms: [],
    yes: false,
    browser: true,
    dryRun: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '-y' || arg === '--yes') options.yes = true
    else if (arg === '--no-browser') options.browser = false
    else if (arg === '--dry-run') options.dryRun = true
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

export interface MigrationPlanItem {
  id: string
  name: string
  reasons: string[]
  removeLegacySource: boolean
  clearCache: boolean
  pluginAction: 'reinstall' | 'upgrade' | null
  reauth: boolean
  findings: LegacyPluginFindings
}

export interface MigrationPlan {
  url: string
  probe: ServerProbe
  items: MigrationPlanItem[]
}

export async function planMigration(
  url: string,
  {
    platforms = [],
    env = process.env,
    cwd = process.cwd(),
    probe: givenProbe,
  }: { platforms?: string[]; env?: Env; cwd?: string; probe?: ServerProbe } = {},
): Promise<MigrationPlan> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const probe = givenProbe ?? (await probeServer(url, locale))
  const explicit = platforms.length > 0
  const ids = explicit ? platforms : Object.keys(PLATFORMS)
  const items: MigrationPlanItem[] = []

  for (const id of ids) {
    const findings = await detectLegacyPlugin(id, { env, cwd })
    const row: PlatformRow = await scanPlatform(id, { env, cwd, url })
    if (!explicit && row.otherServer) continue

    const cachePresent = await toolCacheExists(id, env)
    const hasLegacyArtifacts = Boolean(
      findings.legacySource || findings.outdatedPlugin || findings.staleToolCache,
    )
    const relevant =
      explicit || row.connection !== 'none' || row.plugin === true || hasLegacyArtifacts
    if (!relevant) continue

    const reauth = Boolean(
      row.connection === 'invalid' || (explicit && row.connection === 'broken'),
    )
    const removeSource = Boolean(findings.legacySource)
    const pluginAction: MigrationPlanItem['pluginAction'] = removeSource
      ? 'reinstall'
      : findings.outdatedPlugin || (reauth && row.plugin === true)
        ? 'upgrade'
        : null
    const clearCache = Boolean(
      findings.staleToolCache ||
      (cachePresent && (reauth || removeSource || Boolean(pluginAction))),
    )

    if (!removeSource && !clearCache && !pluginAction && !reauth) continue

    const reasons: string[] = []
    if (reauth && row.connection === 'invalid')
      reasons.push(tr('commands.migrate.reasonInvalidKey'))
    else if (reauth && row.connection === 'broken') {
      reasons.push(tr('commands.migrate.reasonBrokenConfig'))
    }
    if (findings.legacySource) reasons.push(findings.legacySource)
    if (findings.outdatedPlugin) reasons.push(findings.outdatedPlugin)
    const mentionsToolCache =
      findings.outdatedPlugin !== null &&
      SUPPORTED_LOCALES.some(
        (loc) =>
          findings.outdatedPlugin === t('common.legacy.openclawStaleCache', undefined, loc) ||
          findings.outdatedPlugin === t('common.legacy.ompStaleCache', undefined, loc),
      )
    if (findings.staleToolCache && !mentionsToolCache) {
      reasons.push(tr('commands.migrate.reasonStaleToolCache'))
    }

    items.push({
      id,
      name: row.name,
      reasons,
      removeLegacySource: removeSource,
      clearCache,
      pluginAction,
      reauth,
      findings,
    })
  }

  return { url, probe, items }
}

function actionLabels(item: MigrationPlanItem, locale: Locale): string[] {
  const tr = tFor(locale)
  const steps: string[] = []
  if (item.removeLegacySource) steps.push(tr('commands.migrate.stepRemoveLegacySource'))
  if (item.clearCache) steps.push(tr('commands.migrate.stepClearCache'))
  if (item.pluginAction === 'reinstall') steps.push(tr('commands.migrate.stepReinstallPlugin'))
  else if (item.pluginAction === 'upgrade') steps.push(tr('commands.migrate.stepUpgradePlugin'))
  if (item.reauth) steps.push(tr('commands.migrate.stepReauth'))
  if (item.findings.manualInstallDir) {
    steps.push(
      tr('commands.migrate.stepManualReplace', { dir: plain(item.findings.manualInstallDir) }),
    )
  }
  return steps
}

export function renderMigrationPlan(plan: MigrationPlan, locale?: Locale): string
export function renderMigrationPlan(
  plan: MigrationPlan,
  out?: { isTTY?: boolean; columns?: number },
  env?: Env,
  locale?: Locale,
): string
export function renderMigrationPlan(
  plan: MigrationPlan,
  outOrLocale: { isTTY?: boolean; columns?: number } | Locale = {},
  env: Env = process.env,
  explicitLocale?: Locale,
): string {
  const isLocaleArg = typeof outOrLocale === 'string'
  const out = isLocaleArg ? {} : outOrLocale
  const locale = isLocaleArg
    ? outOrLocale
    : (explicitLocale ?? (env !== process.env ? resolveCliLocale(env) : getLocale()))
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const theme = createTheme({ stream: out, env })
  const sections = [
    {
      lines: [
        tr('commands.migrate.planSummary', {
          count: plan.items.length,
          names: plan.items.map((item) => item.name).join(sep),
        }),
      ],
    },
    ...plan.items.map((item) => ({
      title: item.name,
      lines: [
        tr('commands.migrate.planReason', { reasons: item.reasons.join(' · ') }),
        tr('commands.migrate.planSteps', { steps: actionLabels(item, locale).join(' → ') }),
      ],
    })),
  ]
  return renderBox({
    title: tr('commands.migrate.planTitle', { url: shownUrl(plan.url) }),
    width: Math.min(92, (out.columns ?? 88) - 2),
    theme,
    sections,
  })
}

export async function migrateCommand(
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
    authPrompt,
    installFn = installPlugin,
    connectFn = connectPlatforms,
    doctorFn = doctor,
  }: {
    env?: Env
    out?: Writer & { isTTY?: boolean; columns?: number }
    cwd?: string
    stdin?: Reader & { isTTY?: boolean }
    open?: (address: string) => void
    sleep?: (ms: number) => Promise<void>
    now?: () => number
    clientName?: string
    authPrompt?: DeviceAuthPrompt
    installFn?: typeof installPlugin
    connectFn?: typeof connectPlatforms
    doctorFn?: typeof doctor
  } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const options = parseMigrateArgs(argv, locale)
  const rawUrl =
    options.serverUrl?.trim().replace(/\/+$/, '') ||
    (env.KIOKU_SERVER_URL ?? '').trim().replace(/\/+$/, '') ||
    (await defaultServerUrl(env))

  if (!rawUrl) {
    throw new UsageError(tr('commands.common.serverUrlRequired'))
  }
  const urlProblem = serverUrlProblem(rawUrl, locale)
  if (urlProblem) throw new KiokuFailure(urlProblem)

  const probe = await probeServer(rawUrl, locale)
  const mismatch = generationProblem(probe, locale)
  if (mismatch) {
    out.write(`✗ ${mismatch}\n`)
    return 1
  }
  if (probe.state === 'unavailable') {
    out.write(`✗ ${unavailableText(locale, probe.database)}\n`)
    return 1
  }
  if (probe.state === 'unreachable') {
    const problem = probe.problem ?? tr('commands.common.unknownError')
    out.write(`✗ ${tr('commands.migrate.unreachable', { problem })}\n`)
    return 1
  }

  await rememberServerUrl(rawUrl, env).catch(() => {})
  const plan = await planMigration(rawUrl, { platforms: options.platforms, env, cwd, probe })
  if (!plan.items.length) {
    out.write(`${tr('commands.migrate.upToDate')}\n`)
    return 0
  }

  out.write(`${renderMigrationPlan(plan, out, env, locale)}\n`)
  if (options.dryRun) {
    out.write(`${tr('commands.migrate.dryRunNotice')}\n`)
    return 0
  }

  const interactive = Boolean(stdin?.isTTY && out?.isTTY)
  if (!options.yes) {
    if (!interactive) {
      out.write(`${tr('commands.migrate.nonInteractiveRequiresYes')}\n`)
      return 0
    }
    const confirmed = await confirm(tr('commands.migrate.confirmPrompt'), { stdin, out })
    if (!confirmed) {
      out.write(`${tr('commands.migrate.cancelled')}\n`)
      return 0
    }
  }

  let failed = false

  out.write(`\n${tr('commands.migrate.phaseCleanup')}\n`)
  for (const item of plan.items) {
    let sourceFailed = false
    if (item.removeLegacySource) {
      const removed = await removeLegacySource(item.id, item.findings, { env, cwd })
      for (const note of removed.notes) out.write(`  [${item.name}] ${note}\n`)
      for (const cmd of removed.manualCommands) out.write(`    ${cmd}\n`)
      if (!removed.removed) {
        failed = true
        sourceFailed = true
      }
    }

    if (item.clearCache) {
      if (await clearLegacyToolCache(item.id, env)) {
        out.write(`  [${item.name}] ${tr('commands.migrate.clearedCache')}\n`)
      }
    }

    if (item.pluginAction) {
      if (sourceFailed) {
        out.write(`  [${item.name}] ${tr('commands.migrate.skippedReinstall')}\n`)
      } else if ((item.id === 'agy' || item.id === 'omp') && item.findings.manualInstallDir) {
        failed = true
        out.write(
          `  [${item.name}] ${tr(
            item.id === 'omp'
              ? 'commands.migrate.manualDirNoticeOmp'
              : 'commands.migrate.manualDirNotice',
            { dir: plain(item.findings.manualInstallDir) },
          )}\n`,
        )
      } else {
        const res = await installFn(item.id, {
          env,
          cwd,
          upgrade: item.pluginAction === 'upgrade',
        })
        out.write(`  [${item.name}] ${res.message}\n`)
        if (res.status === 'failed') failed = true
        if (res.status === 'manual' && res.commands?.length) {
          for (const cmd of res.commands) out.write(`    ${cmd}\n`)
          if (res.after) out.write(`    ${res.after}\n`)
        }
      }
    }
  }

  const reauthIds = plan.items.filter((item) => item.reauth).map((item) => item.id)
  if (reauthIds.length) {
    out.write(`\n${tr('commands.migrate.phaseReauth')}\n`)
    const results = await connectFn(
      { url: rawUrl, ids: reauthIds },
      {
        env,
        out,
        cwd,
        open,
        browser: options.browser,
        clientName,
        sleep,
        now,
        authPrompt,
      },
    )
    for (const r of results) {
      if (r.status === 'failed') failed = true
      const statusText =
        r.status === 'connected'
          ? `✓ ${tr('commands.migrate.reauthIssued')}`
          : r.status === 'skipped'
            ? `! ${tr('commands.migrate.reauthSkipped')}`
            : `✗ ${r.reason ?? tr('commands.migrate.reauthFailed')}`
      out.write(`  [${PLATFORMS[r.id].name}] ${statusText}\n`)
    }
  }

  out.write(`\n${tr('commands.migrate.phaseVerify')}\n`)
  for (const item of plan.items) {
    const cfg = await PLATFORMS[item.id].readConfig?.(env).catch(() => null)
    if (cfg) {
      try {
        const tools = await fetchMcpTools(cfg, undefined, locale)
        if (Array.isArray(tools) && tools.length) {
          if (item.id === 'openclaw' || item.id === 'omp') {
            await writeToolCache(item.id, { url: cfg.url, key: cfg.key, locale, tools }, env).catch(
              () => {},
            )
            out.write(
              `  [${item.name}] ✓ ${tr('commands.common.mcpToolsRefreshed', { count: tools.length })}\n`,
            )
          } else {
            out.write(
              `  [${item.name}] ✓ ${tr('commands.common.mcpHandshakeOk', { count: tools.length })}\n`,
            )
          }
        }
      } catch (err) {
        out.write(
          `  [${item.name}] ! ${tr('commands.common.mcpToolsFailed', {
            reason: failureText(err, locale),
          })}\n`,
        )
      }
    }
    out.write(`── ${item.name} ──\n`)
    const docCode = await doctorFn([item.id], { env, cwd, out })
    if (docCode !== 0) failed = true
  }

  return failed ? 1 : 0
}
