// kioku doctor：检查地址与访问密钥能不能用、访问密钥的权限，以及平台这一边配好没有。
// 单平台默认输出与既有脚本、E2E 合约完全一致（✓ / ! / ✗ 行）；
// 未指定平台且未从会话认出时可自动巡检全部已接入/已安装平台（或使用 --all），并支持 --json 输出。

import { probeServer, ServerMismatch, whoami, type ServerProbe } from './api.ts'
import { scanConflicts } from './conflicts.ts'
import {
  DatabaseUnavailable,
  KiokuFailure,
  NotConfigured,
  UsageError,
  failureText,
  keyFormatError,
  loadConfig,
  plain,
  serverUrlProblem,
  shownUrl,
} from './core.ts'
import { formatLocaleTag, getLocale, resolveCliLocale, tFor, type Locale } from './i18n/index.ts'
import { detectLegacyPlugin } from './legacy.ts'
import {
  detectPlatformPresence,
  formatBuiltDate,
  serverEnvHint,
  type ServerBuildSummary,
} from './panel.ts'
import { detectPlatform, platformNames, PLATFORMS } from './platforms.ts'
import type { Env, SavedProfile, TargetConfig, WhoamiResponse, Writer } from './types.ts'
import { formatServerBuild } from './version.ts'

export function getDoctorUsage(locale: Locale = getLocale()): string {
  return tFor(locale)('common.doctor.usage', { platforms: platformNames(locale) })
}

export const DOCTOR_USAGE = getDoctorUsage('zh-CN')

export function parseDoctorArgs(
  argv: string[],
  locale: Locale = getLocale(),
): {
  platform: string | null
  all: boolean
  json: boolean
} {
  const tr = tFor(locale)
  const names: string[] = []
  let all = false
  let json = false
  for (const arg of argv) {
    if (arg === '--all') all = true
    else if (arg === '--json') json = true
    else if (arg.startsWith('-')) throw new UsageError(tr('common.clean.unknownOption', { arg }))
    else names.push(arg)
  }
  if (names.length > 1) throw new UsageError(tr('common.clean.tooManyPlatforms'))
  if (names.length && !Object.hasOwn(PLATFORMS, names[0])) {
    throw new UsageError(
      tr('common.clean.unknownPlatform', {
        platform: names[0],
        platforms: platformNames(locale),
      }),
    )
  }
  if (all && names.length) throw new UsageError(tr('common.doctor.allConflictWithPlatform'))
  return { platform: names[0] ?? null, all, json }
}

function claudeOptionConfig(env: Env, locale: Locale): TargetConfig | null {
  const url = (env.CLAUDE_PLUGIN_OPTION_SERVER_URL ?? '').trim().replace(/\/+$/, '')
  const key = (env.CLAUDE_PLUGIN_OPTION_API_KEY ?? '').trim()
  if (!url || !key) return null
  const problem = serverUrlProblem(url, locale) ?? keyFormatError(key, locale)
  if (problem) throw new KiokuFailure(problem)
  return { url, key }
}

type DoctorIssueCategory =
  'server_generation' | 'database_unavailable' | 'legacy_source' | 'outdated_plugin'

interface DoctorTargetReport {
  id: string | null
  name: string | null
  url?: string
  serverBuild?: ServerBuildSummary
  serverLocale?: string
  profileFile?: string
  accountName?: string
  key?: WhoamiResponse['key']
  client?: WhoamiResponse['client']
  features?: WhoamiResponse['features']
  checks: Array<{
    level: 'ok' | 'warn' | 'bad' | 'note'
    message: string
    category?: DoctorIssueCategory
  }>
  failed: boolean
}

async function inspectOne(
  id: string | null,
  {
    env,
    cwd,
    out,
    allowEnvFallback = true,
    locale,
    probeCache,
  }: {
    env: Env
    cwd: string
    out?: Writer
    allowEnvFallback?: boolean
    locale: Locale
    probeCache: Map<string, Promise<ServerProbe>>
  },
): Promise<DoctorTargetReport> {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const platform = id ? PLATFORMS[id] : null
  const report: DoctorTargetReport = {
    id,
    name: platform?.name ?? null,
    checks: [],
    failed: false,
  }
  const ok = (text: string) => {
    report.checks.push({ level: 'ok', message: text })
    out?.write(`✓ ${text}\n`)
  }
  const warn = (text: string, category?: DoctorIssueCategory) => {
    report.checks.push({ level: 'warn', message: text, ...(category ? { category } : {}) })
    out?.write(`! ${text}\n`)
  }
  const bad = (text: string, category?: DoctorIssueCategory) => {
    report.failed = true
    report.checks.push({ level: 'bad', message: text, ...(category ? { category } : {}) })
    out?.write(`✗ ${text}\n`)
  }
  const note = (text: string) => {
    report.checks.push({ level: 'note', message: text })
    out?.write(`  ${text}\n`)
  }

  let who: WhoamiResponse | null = null
  let configUrl: string | null = null
  try {
    // 平台把地址与访问密钥放在自己的文件里时先读它，没有再看环境变量
    const profile: SavedProfile | null = platform?.readConfig
      ? await platform.readConfig(env)
      : null
    let config: TargetConfig | null = profile
    if (!config) {
      if (!allowEnvFallback) {
        if (id === 'claude-code') {
          config = claudeOptionConfig(env, locale)
          if (!config) {
            throw new KiokuFailure(tr('common.doctor.claudeNotConfigured'))
          }
        } else if (platform?.readConfig) {
          throw new KiokuFailure(
            tr('common.doctor.platformNotConfigured', { name: platform.name, id: id ?? '' }),
          )
        } else {
          config = await loadConfig(env)
        }
      } else {
        try {
          config = await loadConfig(env)
        } catch (err) {
          if (id === 'claude-code' && err instanceof NotConfigured) {
            config = claudeOptionConfig(env, locale)
            if (!config) {
              throw new KiokuFailure(tr('common.doctor.claudeNotConfigured'))
            }
          } else if (platform?.readConfig && err instanceof NotConfigured) {
            throw new KiokuFailure(
              tr('common.doctor.platformNotConfigured', { name: platform.name, id: id ?? '' }),
            )
          } else if (!platform && err instanceof NotConfigured) {
            const rawEnvUrl = (env.KIOKU_SERVER_URL ?? '').trim().replace(/\/+$/, '')
            const hasValidEnvUrl = Boolean(rawEnvUrl && !serverUrlProblem(rawEnvUrl, locale))
            throw new NotConfigured(
              hasValidEnvUrl
                ? tr('common.doctor.envKeyNotConfigured')
                : tr('common.doctor.envNotConfigured'),
            )
          } else {
            throw err
          }
        }
      }
    }
    report.url = shownUrl(config.url)
    configUrl = config.url
    if (profile?.file) report.profileFile = profile.file
    ok(
      profile
        ? tr('common.doctor.addressWithFile', { url: report.url, file: plain(profile.file) })
        : tr('common.doctor.address', { url: report.url }),
    )
    try {
      who = await whoami(config, locale)
    } catch (err) {
      const category: DoctorIssueCategory | undefined =
        err instanceof DatabaseUnavailable
          ? 'database_unavailable'
          : err instanceof ServerMismatch
            ? err.probe.state === 'unavailable'
              ? 'database_unavailable'
              : 'server_generation'
            : undefined
      bad(failureText(err, locale), category)
    }
  } catch (err) {
    bad(failureText(err, locale))
    if (!platform && err instanceof NotConfigured) {
      const envHint = serverEnvHint(env)
      if (envHint) note(envHint)
    }
  }

  if (who) {
    const { accountName, key, client } = who
    report.accountName = accountName
    report.key = key
    report.client = client
    if (who.features !== undefined) report.features = who.features
    ok(
      tr('common.doctor.keyValid', {
        name: plain(key.name),
        prefix: plain(key.prefix),
        family: plain(key.runtimeFamily),
      }),
    )
    if (configUrl) {
      let pending = probeCache.get(configUrl)
      if (!pending) {
        pending = probeServer(configUrl, locale)
        probeCache.set(configUrl, pending)
      }
      const probe = await pending.catch(() => null)
      if (probe && probe.state !== 'unreachable' && probe.version) {
        report.serverBuild = {
          version: probe.version,
          ...(probe.commit !== undefined ? { commit: probe.commit } : {}),
          ...(probe.builtAt !== undefined ? { builtAt: probe.builtAt } : {}),
        }
        const build = formatServerBuild(probe.version, probe.commit)
        const date = formatBuiltDate(probe.builtAt)
        note(tr('common.doctor.serverBuild', { build: date ? `${build} · ${date}` : build }))
      }
    }
    if (who.locale) {
      const sanitizedLocale = plain(who.locale).trim()
      if (sanitizedLocale) {
        report.serverLocale = sanitizedLocale
        note(tr('common.doctor.serverLocale', { locale: formatLocaleTag(sanitizedLocale, locale) }))
      }
    }
    note(tr('common.doctor.account', { account: plain(accountName) }))
    note(
      tr('common.doctor.writePermission', {
        value: key.canWrite ? tr('common.doctor.writable') : tr('common.doctor.readonly'),
      }),
    )
    const credValue =
      who.features?.credentials === false
        ? tr('common.doctor.credInstanceDisabled')
        : !key.canResolveCredentials
          ? tr('common.doctor.denied')
          : key.canRevealCredentials
            ? tr('common.doctor.credReveal')
            : tr('common.doctor.credInjectOnly')
    note(tr('common.doctor.credPermission', { value: credValue }))
    if (key.envs.length) {
      note(tr('common.doctor.defaultEnvs', { envs: key.envs.map((item) => plain(item)).join(sep) }))
    }
    const realmText =
      key.allowedRealms === null
        ? tr('common.doctor.realmUnlimited')
        : key.allowedRealms.length
          ? key.allowedRealms.map((r) => plain(r)).join(sep)
          : tr('common.doctor.realmNone')
    note(tr('common.doctor.realmScope', { value: realmText }))
    if (platform && key.runtimeFamily !== platform.runtimeFamily) {
      warn(
        tr('common.doctor.keyFamilyMismatch', {
          expectedFamily: platform.runtimeFamily,
          platformName: platform.name,
        }),
      )
    }
  }

  if (!platform || !id) {
    out?.write(`${tr('common.doctor.unidentifiedClient', { platforms: platformNames(locale) })}\n`)
    return report
  }

  const checkConflictsAndLegacy = async () => {
    const legacy = await detectLegacyPlugin(id, { env, cwd }).catch(() => null)
    if (legacy?.legacySource) {
      bad(tr('common.doctor.legacySource', { detail: legacy.legacySource }), 'legacy_source')
    }
    if (legacy?.outdatedPlugin) {
      warn(
        tr('common.doctor.outdatedPlugin', { detail: legacy.outdatedPlugin, id }),
        'outdated_plugin',
      )
    }
    const conflicts = await scanConflicts(id, { env, cwd }).catch(() => [])
    if (!conflicts.length) return
    for (const item of conflicts) {
      warn(
        item.hint
          ? tr('common.doctor.conflictFoundWithHint', {
              tool: plain(item.toolName),
              summary: plain(item.summary),
              hint: plain(item.hint),
            })
          : tr('common.doctor.conflictFound', {
              tool: plain(item.toolName),
              summary: plain(item.summary),
            }),
      )
    }
    if (conflicts.some((item) => item.removable)) {
      note(tr('common.doctor.cleanConflictHint', { id }))
    }
  }

  if (platform.inspect) {
    try {
      await platform.inspect({ env, cwd }, { ok, warn, bad, note })
    } catch (err) {
      bad(failureText(err, locale))
    }
  }
  await checkConflictsAndLegacy()
  return report
}

async function discoverActivePlatforms(env: Env): Promise<string[]> {
  const active: string[] = []
  for (const id of Object.keys(PLATFORMS)) {
    const platform = PLATFORMS[id]
    const hasCfg = Boolean(await Promise.resolve(platform.readConfig?.(env)).catch(() => null))
    const { presence } = await detectPlatformPresence(id, env)
    if (hasCfg || presence === 'installed') active.push(id)
  }
  return active
}

export async function doctor(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    cwd = process.cwd(),
  }: { env?: Env; out?: Writer; cwd?: string } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const opts = parseDoctorArgs(argv, locale)
  const detected = opts.platform ?? detectPlatform(env)

  let targets: Array<string | null>
  if (opts.all) {
    targets = Object.keys(PLATFORMS)
  } else if (detected) {
    targets = [detected]
  } else {
    // 兼容无参数时仅携带环境变量（KIOKU_SERVER_URL / KIOKU_API_KEY）的单体诊断路径
    const hasEnvUrl = Boolean((env.KIOKU_SERVER_URL ?? '').trim())
    const active = await discoverActivePlatforms(env)
    targets = hasEnvUrl || !active.length ? [null] : active
  }

  const singleMode = targets.length === 1
  const probeCache = new Map<string, Promise<ServerProbe>>()
  const reports: DoctorTargetReport[] = []
  for (const [index, targetId] of targets.entries()) {
    if (!opts.json && !singleMode && targetId) {
      if (index > 0) out.write('\n')
      out.write(`── ${PLATFORMS[targetId].name} ──\n`)
    }
    reports.push(
      await inspectOne(targetId, {
        env,
        cwd,
        out: opts.json ? undefined : out,
        allowEnvFallback: !opts.all,
        locale,
        probeCache,
      }),
    )
  }

  const failed = reports.some((r) => r.failed)
  if (opts.json) {
    out.write(`${JSON.stringify({ ok: !failed, targets: reports }, null, 2)}\n`)
  }
  return failed ? 1 : 0
}
