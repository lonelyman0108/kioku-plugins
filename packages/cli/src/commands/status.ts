// kioku status [--json]：只读展示服务端与本机各客户端的接入现状。
// 交互模式使用细线卡片排版并折叠未安装的客户端，--json 输出结构化结果（绝不含访问密钥）。

import { UsageError, plain, shownUrl } from '../core.ts'
import { getLocale, resolveCliLocale, t, tFor, type Locale } from '../i18n/index.ts'
import {
  defaultServerUrl,
  effectivePresence,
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
): { serverUrl?: string; json: boolean } {
  const tr = tFor(locale)
  const options: { serverUrl?: string; json: boolean } = { json: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--json') options.json = true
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
  if (server.version) parts.push(tr('commands.status.version', { version: plain(server.version) }))
  if (server.needsSetup) parts.push(theme.warn(tr('commands.status.needsSetup')))
  return [`${urlShown}  ${parts.join(' · ')}`]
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
      if (detailParts.length) {
        lines.push(`  ${theme.muted(detailParts.join(' · '))}`)
      }
      if (row.connection === 'ok' && row.who) {
        const { key } = row.who
        const parts: string[] = [
          key.canWrite ? tr('commands.status.canWrite') : tr('commands.status.readOnly'),
          key.canResolveCredentials
            ? tr('commands.status.credentialsAllowed')
            : tr('commands.status.credentialsDenied'),
        ]
        if (key.envs.length) {
          parts.push(tr('commands.status.envs', { envs: key.envs.map((e) => plain(e)).join(sep) }))
        }
        const realmText =
          key.allowedRealms === null
            ? tr('commands.status.allRealms')
            : key.allowedRealms.length
              ? tr('commands.status.realms', {
                  realms: key.allowedRealms.map((r) => plain(r)).join(sep),
                })
              : tr('commands.status.generalOnly')
        parts.push(realmText)
        const pendingCount = row.who.pendingDreamCount
        const pendingSuffix =
          typeof pendingCount === 'number' && pendingCount > 0
            ? ` · ${theme.warn(tr('commands.status.pendingDreamCount', { count: pendingCount }))}`
            : ''
        lines.push(`  ${theme.muted(parts.join(' · '))}${pendingSuffix}`)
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
  }: { env?: Env; out?: Writer & { isTTY?: boolean; columns?: number }; cwd?: string } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const options = parseStatusArgs(argv, locale)
  const url = options.serverUrl?.trim().replace(/\/+$/, '') ?? (await defaultServerUrl(env))
  const state = await scan({ env, cwd, url })

  if (options.json) {
    out.write(`${JSON.stringify(state, null, 2)}\n`)
    return 0
  }

  const theme = createTheme({ stream: out, env })
  const boxWidth = Math.min(92, (out.columns ?? 88) - 2)
  const contentWidth = Math.max(24, boxWidth - 4)
  const box = renderBox({
    title: tr('commands.status.boxTitle'),
    width: boxWidth,
    theme,
    sections: [
      {
        title: tr('commands.status.sectionServer'),
        lines: serverLines(state, out, env, contentWidth, locale),
      },
      {
        title: tr('commands.status.sectionClients'),
        lines: platformSummaryLines(state, out, env, locale),
      },
    ],
  })
  out.write(`${box}\n`)
  return 0
}
