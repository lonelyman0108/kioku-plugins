// kioku status [--json]：只读展示服务端与本机各客户端的接入现状。
// 交互模式使用细线卡片排版并折叠未安装的客户端，--json 输出结构化结果（绝不含访问密钥）。

import { UsageError, plain, shownUrl } from '../core.ts'
import { getLocale, resolveCliLocale, t, tFor, type Locale } from '../i18n/index.ts'
import {
  applyUpdateCacheToRow,
  defaultServerUrl,
  effectivePresence,
  formatBuiltDate,
  formatPlatformSurfaces,
  platformDetails,
  scan,
  serverEnvHint,
  type PanelState,
  type PlatformRow,
} from '../panel.ts'
import type { Env, Writer } from '../types.ts'
import { osc8Link } from '../ui/clipboard.ts'
import { createTheme, renderBox } from '../ui/theme.ts'
import { wrapWidth } from '../ui/width.ts'
import { checkUpdates, type UpdateCheckResult } from '../updateCheck.ts'
import { CLI_VERSION, compareCliUpdate, formatServerBuild, isDevCliRuntime } from '../version.ts'
import { cliUpgradeHintCommand, formatCheckedAtText, formatUpdateCheckError } from './manage.ts'

export function getStatusUsage(locale: Locale = getLocale()): string {
  return t('commands.status.usage', undefined, locale)
}

export const STATUS_USAGE = getStatusUsage('zh-CN')

function unknownFlagError(arg: string, locale: Locale): UsageError {
  const flagName = arg.includes('=') ? arg.slice(0, arg.indexOf('=')) : arg
  return new UsageError(tFor(locale)('commands.common.unknownOption', { arg: plain(flagName) }))
}

export function parseStatusArgs(
  argv: string[],
  locale: Locale = getLocale(),
): { serverUrl?: string; json: boolean; checkUpdate: boolean } {
  const tr = tFor(locale)
  const options: { serverUrl?: string; json: boolean; checkUpdate: boolean } = {
    json: false,
    checkUpdate: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--json') options.json = true
    else if (arg === '--check-update') options.checkUpdate = true
    else if (arg === '--server-url') {
      const val = argv[++i]
      if (!val) throw new UsageError(tr('commands.common.missingServerUrl'))
      options.serverUrl = val
    } else throw unknownFlagError(arg, locale)
  }
  return options
}

function serverLines(
  state: PanelState,
  out: Writer & { isTTY?: boolean },
  env: Env,
  contentWidth: number,
  locale: Locale,
): string[] {
  const tr = tFor(locale)
  const theme = createTheme({ stream: out, env })
  const { server } = state
  if (!server) {
    const lines = wrapWidth(`${theme.warn('!')} ${tr('commands.status.noServerUrl')}`, contentWidth)
    const envHint = serverEnvHint(env, locale)
    if (envHint) {
      lines.push(...wrapWidth(`  ${theme.warn(`! ${envHint}`)}`, contentWidth))
    }
    return lines
  }
  const urlShown = osc8Link(shownUrl(server.url), shownUrl(server.url), { stream: out, env })
  if (!server.reachable) {
    const problem = server.problem ?? tr('commands.common.unknownError')
    return [`${urlShown}  ${theme.error(`✗ ${tr('commands.status.unreachable', { problem })}`)}`]
  }
  const parts: string[] = [
    server.problem
      ? theme.warn(`! ${server.problem}`)
      : theme.ok(`✓ ${tr('commands.status.reachable')}`),
  ]
  if (server.version) {
    const build = formatServerBuild(server.version, server.commit)
    const date = formatBuiltDate(server.builtAt)
    parts.push(tr('commands.status.version', { version: date ? `${build} · ${date}` : build }))
  }
  if (server.needsSetup) parts.push(theme.warn(tr('commands.status.needsSetup')))
  const lines = [`${urlShown}  ${parts.join(' · ')}`]
  const serverCredsDisabled = state.platforms.some(
    (row) =>
      row.connection === 'ok' && !row.otherServer && row.who?.features?.credentials === false,
  )
  if (serverCredsDisabled) {
    lines.push(theme.muted(tr('commands.status.credentialsFeatureDisabled')))
  }
  return lines
}

function platformSummaryLines(
  state: PanelState,
  out: Writer & { isTTY?: boolean },
  env: Env,
  locale: Locale,
): string[] {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const theme = createTheme({ stream: out, env })
  const active: PlatformRow[] = []
  const uninstalled: PlatformRow[] = []

  for (const row of state.platforms) {
    const presence = effectivePresence(row)
    if (presence !== 'installed' && row.connection === 'none' && !row.conflicts?.length) {
      uninstalled.push(row)
    } else {
      active.push(row)
    }
  }

  const lines: string[] = []
  if (!active.length) {
    lines.push(theme.muted(tr('commands.status.noPlatforms')))
  } else {
    for (const row of active) {
      const details = platformDetails(row, locale)
      const presence = effectivePresence(row)
      const headBadge =
        row.connection === 'ok' && !row.otherServer
          ? presence === 'installed'
            ? theme.ok(`✓ ${tr('commands.status.connected')}`)
            : theme.warn(
                presence === 'config-only'
                  ? `! ${tr('commands.status.configOnly')}`
                  : `! ${tr('commands.status.absent')}`,
              )
          : row.connection === 'invalid' || row.connection === 'broken'
            ? theme.error(`✗ ${details.head}`)
            : theme.muted(details.head)
      lines.push(
        `${theme.bold(row.name)}  ${headBadge}${details.facts.length ? ` · ${details.facts.join(' · ')}` : ''}`,
      )
      const detailParts = [...details.details]
      if (presence === 'installed') {
        const surfaceText = formatPlatformSurfaces(row, locale)
        if (surfaceText)
          detailParts.unshift(tr('commands.status.surface', { surfaces: surfaceText }))
      }
      if (row.otherServer && row.otherServerBuild?.version) {
        detailParts.push(
          tr('commands.status.version', {
            version: formatServerBuild(row.otherServerBuild.version, row.otherServerBuild.commit),
          }),
        )
      }
      if (
        row.pluginUpdate?.status === 'outdated' &&
        row.pluginUpdate.installed &&
        row.pluginUpdate.target
      ) {
        detailParts.push(
          theme.warn(
            `↑ ${tr('commands.upgrade.itemOutdated', {
              installed: plain(row.pluginUpdate.installed),
              target: plain(row.pluginUpdate.target),
            })}`,
          ),
        )
      }
      if (detailParts.length) {
        lines.push(`  ${theme.muted(detailParts.join(' · '))}`)
      }
      if (row.connection === 'ok' && row.who) {
        const { key } = row.who
        const instanceCredsDisabled = row.who.features?.credentials === false
        const isReveal =
          !instanceCredsDisabled && Boolean(key.canResolveCredentials && key.canRevealCredentials)
        const styledParts: string[] = [
          theme.muted(
            key.canWrite ? tr('commands.status.canWrite') : tr('commands.status.readOnly'),
          ),
        ]
        if (instanceCredsDisabled) {
          if (row.otherServer || !state.server?.reachable) {
            styledParts.push(theme.muted(tr('commands.status.credentialsDisabled')))
          }
        } else {
          const credText = !key.canResolveCredentials
            ? tr('commands.status.credentialsDenied')
            : isReveal
              ? tr('commands.status.credentialsReveal')
              : tr('commands.status.credentialsInject')
          styledParts.push(isReveal ? theme.warn(credText) : theme.muted(credText))
        }
        if (key.envs.length) {
          styledParts.push(
            theme.muted(
              tr('commands.status.envs', { envs: key.envs.map((e) => plain(e)).join(sep) }),
            ),
          )
        }
        const realmText =
          key.allowedRealms === null
            ? tr('commands.status.allRealms')
            : key.allowedRealms.length
              ? tr('commands.status.realms', {
                  realms: key.allowedRealms.map((r) => plain(r)).join(sep),
                })
              : tr('commands.status.generalOnly')
        styledParts.push(theme.muted(realmText))
        const pendingCount = row.who.pendingDreamCount
        const pendingSuffix =
          typeof pendingCount === 'number' && pendingCount > 0
            ? `${theme.muted(' · ')}${theme.warn(tr('commands.status.pendingDreamCount', { count: pendingCount }))}`
            : ''
        lines.push(`  ${styledParts.join(theme.muted(' · '))}${pendingSuffix}`)
      }
    }
  }

  if (uninstalled.length) {
    lines.push('')
    const names = uninstalled
      .map((r) =>
        effectivePresence(r) === 'config-only'
          ? tr('commands.status.configOnlyTag', { name: r.name })
          : r.name,
      )
      .join(sep)
    lines.push(
      theme.muted(
        tr('commands.status.uninstalledSummary', {
          count: uninstalled.length,
          names,
        }),
      ),
    )
  }

  return lines
}

export async function statusCommand(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    cwd = process.cwd(),
    checkUpdatesFn = checkUpdates,
  }: {
    env?: Env
    out?: Writer & { isTTY?: boolean; columns?: number }
    cwd?: string
    checkUpdatesFn?: (opts?: { env?: Env; force?: boolean }) => Promise<UpdateCheckResult>
  } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const options = parseStatusArgs(argv, locale)
  const url = options.serverUrl?.trim().replace(/\/+$/, '') ?? (await defaultServerUrl(env))
  const [state, updateRes] = await Promise.all([
    scan({ env, cwd, url }),
    options.checkUpdate ? checkUpdatesFn({ env, force: true }) : Promise.resolve(null),
  ])
  if (updateRes) {
    state.platforms = state.platforms.map((row) =>
      applyUpdateCacheToRow(row, { latest: updateRes.latest, edge: updateRes.edge }),
    )
  }
  const cliUpdate = updateRes
    ? compareCliUpdate(CLI_VERSION, { latest: updateRes.latest, edge: updateRes.edge })
    : null

  if (options.json) {
    const jsonPayload = updateRes ? { ...state, updateCheck: updateRes, cliUpdate } : state
    out.write(`${JSON.stringify(jsonPayload, null, 2)}\n`)
    return 0
  }

  const theme = createTheme({ stream: out, env })
  const boxWidth = Math.min(92, (out.columns ?? 88) - 2)
  const contentWidth = Math.max(24, boxWidth - 4)
  const sections: Array<{ title: string; lines: string[] }> = [
    {
      title: tr('commands.status.sectionServer'),
      lines: serverLines(state, out, env, contentWidth, locale),
    },
    {
      title: tr('commands.status.sectionClients'),
      lines: platformSummaryLines(state, out, env, locale),
    },
  ]
  if (updateRes && cliUpdate) {
    const updLines: string[] = [
      theme.muted(
        tr('commands.upgrade.checkHeader', {
          time: formatCheckedAtText(updateRes.checkedAt, locale),
        }),
      ),
    ]
    if (!updateRes.ok && updateRes.error) {
      updLines.push(
        theme.warn(
          `! ${tr('commands.upgrade.checkFailed', {
            reason: formatUpdateCheckError(updateRes.error, locale),
          })}`,
        ),
      )
    }
    if (cliUpdate.status === 'outdated' && cliUpdate.target) {
      updLines.push(
        theme.warn(
          `! ${tr('commands.upgrade.cliOutdated', {
            current: plain(CLI_VERSION),
            target: plain(cliUpdate.target),
          })}`,
        ),
      )
      if (!isDevCliRuntime()) {
        updLines.push(
          `  ${tr('commands.upgrade.cliUpgradeCmd', {
            cmd: cliUpgradeHintCommand(cliUpdate.channel),
          })}`,
        )
      }
    }
    const hasPluginOutdated = state.platforms.some(
      (r) =>
        r.pluginUpdate?.status === 'outdated' ||
        Boolean(r.legacyPlugin?.legacySource || r.legacyPlugin?.outdatedPlugin),
    )
    if (updateRes.ok && cliUpdate.status !== 'outdated' && !hasPluginOutdated) {
      updLines.push(theme.ok(`✓ ${tr('commands.upgrade.allUpToDate')}`))
    }
    sections.push({
      title: tr('commands.status.sectionUpdates'),
      lines: updLines,
    })
  }
  const box = renderBox({
    title: tr('commands.status.boxTitle'),
    width: boxWidth,
    theme,
    sections,
  })
  out.write(`${box}\n`)
  return 0
}
