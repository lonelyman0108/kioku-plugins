// 把几个平台接到 Kioku：拿到访问密钥之后交给各平台的 kioku setup 写下（核对、写文件都照它的规矩）。
// 向导走浏览器授权，几个平台一起申请、只确认一次；服务端不认这种写法时逐个平台申请。
// kioku install 的访问密钥从环境变量来，直接写下。插件不替用户装，只列出要运行的命令

import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { assertServerSupported } from './api.ts'
import { KiokuFailure, plain, profileDir } from './core.ts'
import { detectPlatformPresence, formatPlatformCmd } from './detection.ts'
import { existingDshProfiles, installedProfiles } from './dsh.ts'
import { getLocale, resolveCliLocale, tFor, type Locale } from './i18n/index.ts'
import {
  deviceLogin,
  deviceLoginMany,
  formatUnsupportedRuntimeFamily,
  LegacyServer,
  MAX_PLATFORMS,
  UnsupportedRuntimeFamily,
  type DeviceAuthPrompt,
} from './login.ts'
import { getPlatformInstallGuide, PLATFORMS } from './platforms.ts'
import type { Env, TargetConfig, Writer } from './types.ts'

export interface ConnectClient {
  name?: string
  slug?: string
}

export interface ConnectResult {
  id: string
  status: 'connected' | 'manual' | 'skipped' | 'failed'
  reason?: string
  client?: ConnectClient | null
}

// 访问密钥已经签发、却没有写下来：说清楚，别让它悄悄留着。kioku login 也用它
export function orphanHint(client?: ConnectClient | null, locale: Locale = getLocale()): string {
  const tr = tFor(locale)
  const name = client?.name
    ? tr('common.connect.orphanClientSuffix', { name: plain(client.name) })
    : ''
  return tr('common.connect.orphanHint', { client: name })
}

// 用给定的地址与访问密钥配好一个平台。setup 的输出写到 out；hints 为假时不打印「接下来装上」，
// 由调用方统一列出（向导与 kioku install），kioku login 只配一个平台，照旧打印
export function configure(
  id: string,
  { url, key }: TargetConfig,
  { env, out, cwd }: { env: Env; out: Writer; cwd: string },
  { hints = false }: { hints?: boolean } = {},
): Promise<number> {
  const setupFn = PLATFORMS[id]?.setup
  if (!setupFn) {
    throw new KiokuFailure(
      tFor(resolveCliLocale(env))('common.connect.unsupportedConfigure', { id }),
    )
  }
  return setupFn(
    { serverUrl: url, dryRun: false, undo: false, check: true, requireTarget: true },
    { env, out, cwd, readKey: async () => key, plain, login: null, hints },
  )
}

// 签发好的访问密钥写下；写不下时提醒去吊销
async function settle(
  id: string,
  key: string,
  client: ConnectClient | null | undefined,
  io: { env: Env; out: Writer; cwd: string; url: string },
  locale: Locale,
): Promise<ConnectResult> {
  io.out.write(`\n${PLATFORMS[id].name}\n`)
  try {
    await configure(id, { url: io.url, key }, io)
    return { id, status: 'connected', client }
  } catch (err) {
    // 别的错误照旧抛出（由入口报内部错误），不当成一个平台的失败吞掉
    if (!(err instanceof KiokuFailure)) throw err
    return {
      id,
      status: 'failed',
      reason: tFor(locale)('common.login.withHint', {
        message: err.message,
        hint: orphanHint(client, locale),
      }),
    }
  }
}

// 用浏览器授权把这几个平台接到 url。返回每个平台的结果（按 ids 的顺序）：
// { id, status: 'connected' | 'skipped' | 'failed', reason?, client? }
export async function connectPlatforms(
  { url, ids }: { url: string; ids: string[] },
  {
    env,
    out,
    cwd,
    open,
    browser = true,
    clientName,
    sleep,
    now,
    authPrompt,
  }: {
    env: Env
    out: Writer
    cwd: string
    open?: (address: string) => void
    browser?: boolean
    clientName?: string
    sleep?: (ms: number) => Promise<void>
    now?: () => number
    authPrompt?: DeviceAuthPrompt
  },
): Promise<ConnectResult[]> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  await assertServerSupported(url, locale)
  const io = { env, out, cwd, url }
  const login = {
    out,
    open,
    browser,
    sleep,
    now,
    locale,
    ...(clientName ? { clientName } : {}),
    ...(authPrompt ? { authPrompt } : {}),
  }
  const results = new Map<string, ConnectResult>()
  // 申请之前先看各平台的配置写不写得进去：访问密钥只在签发时给一次
  const ready: string[] = []
  for (const id of ids) {
    try {
      await PLATFORMS[id].preflight?.({ env, cwd })
      ready.push(id)
    } catch (err) {
      if (!(err instanceof KiokuFailure)) throw err
      results.set(id, { id, status: 'failed', reason: err.message })
    }
  }
  // 一次最多 MAX_PLATFORMS 个：多了分批，每批确认一次，前一批签发的先写下再申请下一批
  const batches: string[][] = []
  for (let i = 0; i < ready.length; i += MAX_PLATFORMS) {
    batches.push(ready.slice(i, i + MAX_PLATFORMS))
  }
  if (batches.length > 1) {
    out.write(
      `${tr('common.connect.batchNotice', { max: MAX_PLATFORMS, batches: batches.length })}\n`,
    )
  }
  let legacy = false
  for (const batch of batches) {
    let remaining = [...batch]
    while (remaining.length) {
      out.write(
        `${tr('common.connect.batchRequest', {
          count: remaining.length,
          names: remaining.map((id) => PLATFORMS[id].name).join(sep),
        })}\n`,
      )
      let answers
      try {
        answers = await deviceLoginMany(
          { url, runtimeFamilies: remaining.map((id) => PLATFORMS[id].runtimeFamily) },
          login,
        )
      } catch (err) {
        if (err instanceof LegacyServer) {
          legacy = true
          out.write(`${err.message}\n`)
          break
        }
        if (err instanceof UnsupportedRuntimeFamily) {
          const rejectedFamilies = new Set(err.families)
          const rejectedIds = remaining.filter((id) =>
            rejectedFamilies.has(PLATFORMS[id].runtimeFamily),
          )
          if (rejectedIds.length) {
            for (const id of rejectedIds) {
              const reason = formatUnsupportedRuntimeFamily(PLATFORMS[id].runtimeFamily, locale)
              out.write(`! ${reason}\n`)
              results.set(id, { id, status: 'failed', reason })
            }
            remaining = remaining.filter((id) => !rejectedIds.includes(id))
            continue
          }
        }
        if (!(err instanceof KiokuFailure)) throw err
        for (const id of remaining) results.set(id, { id, status: 'failed', reason: err.message })
        break
      }
      for (const id of remaining) {
        const answer = answers.find((item) => item.runtimeFamily === PLATFORMS[id].runtimeFamily)
        if (answer?.status === 'issued')
          results.set(id, await settle(id, answer.key, answer.client, io, locale))
        else {
          results.set(id, {
            id,
            status: 'skipped',
            reason: tr('common.connect.notSelectedOnPage'),
          })
        }
      }
      break
    }
    if (legacy) break
  }
  if (legacy) {
    // 旧的服务端：尚未有结果的平台逐个申请，每个确认一次；一个不成不影响下一个
    for (const id of ready.filter((item) => !results.has(item))) {
      out.write(`\n${tr('common.connect.legacyPlatformAuth', { name: PLATFORMS[id].name })}\n`)
      let key: string
      try {
        key = await deviceLogin({ url, runtimeFamily: PLATFORMS[id].runtimeFamily }, login)
      } catch (err) {
        if (!(err instanceof KiokuFailure)) throw err
        results.set(id, { id, status: 'failed', reason: err.message })
        continue
      }
      results.set(id, await settle(id, key, null, io, locale))
    }
  }
  return ids.map((id) => results.get(id)!)
}

const STATUS_KEYS: Record<
  ConnectResult['status'],
  | 'common.connect.status.connected'
  | 'common.connect.status.manual'
  | 'common.connect.status.skipped'
  | 'common.connect.status.failed'
> = {
  connected: 'common.connect.status.connected',
  manual: 'common.connect.status.manual',
  skipped: 'common.connect.status.skipped',
  failed: 'common.connect.status.failed',
}

// 结果的文字：按状态分组，一组一行，原因跟在平台名后面
export function resultsText(results: ConnectResult[], locale: Locale = getLocale()): string {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const lines: string[] = []
  for (const status of Object.keys(STATUS_KEYS) as ConnectResult['status'][]) {
    const group = results.filter((item) => item.status === status)
    if (!group.length) continue
    const names = group.map((item) => {
      const detail =
        item.reason ??
        (item.client?.name
          ? tr('common.connect.resultClient', { name: plain(item.client.name) })
          : '')
      return detail
        ? tr('common.connect.resultWithDetail', { name: PLATFORMS[item.id].name, detail })
        : PLATFORMS[item.id].name
    })
    lines.push(
      tr('common.connect.resultLine', { status: tr(STATUS_KEYS[status]), names: names.join(sep) }),
    )
  }
  return lines.join('\n')
}

// 这几个平台里还要自己装插件的（查得到装好了的不列），每个平台一段：在哪里运行、可以直接复制的命令、之后要做的事
export async function pluginSteps(
  ids: string[],
  { env, cwd, url }: { env: Env; cwd: string; url?: string },
): Promise<string> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const blocks: string[] = []
  for (const id of ids) {
    const platform = PLATFORMS[id]
    const guide = getPlatformInstallGuide(id, locale)
    const [status, presence] = await Promise.all([
      platform.status({ env, cwd }).catch(() => ({ plugin: null })),
      detectPlatformPresence(id, env),
    ])

    let where = guide.where ?? tr('common.connect.defaultWhere')
    let commands = [...guide.commands]
    let after = guide.after

    if (id === 'dsh') {
      const [existing, installed] = await Promise.all([
        existingDshProfiles(env),
        installedProfiles(env),
      ])
      const hasDesktop = presence.surfaces.includes('desktop') || existing.includes('desktop')
      const desired = [...new Set([...existing, ...(hasDesktop ? ['desktop'] : [])])]
      const missing = desired.filter((name) => !installed.includes(name))
      if (status.plugin === true && missing.length === 0) continue
      if (missing.length) {
        commands = missing.map(
          (p) => `dsh plugin --profile ${plain(p)} add github:lonelyman0108/kioku-plugins`,
        )
      }
      if (hasDesktop && !presence.hasCli) {
        where = tr('common.connect.dshWhereInstallCmd')
      } else if (missing.includes('desktop')) {
        where = tr('common.connect.dshWhereQuitDesktop')
      }
    } else {
      if (status.plugin === true) continue
    }

    if (id === 'opencode') {
      commands = commands.filter((cmd) => cmd !== 'opencode')
      if (!commands.length) {
        const lines = [platform.name]
        if (!platform.setup && url) lines.push(tr('common.connect.stepServerUrl', { url }))
        lines.push(tr('common.connect.stepAfter', { after }))
        blocks.push(lines.join('\n'))
        continue
      }
    }

    if (id === 'codex') {
      const displayCmd = formatPlatformCmd('codex', env)
      commands = commands.map((cmd) =>
        cmd.startsWith('codex ') ? `${displayCmd}${cmd.slice(5)}` : cmd,
      )
      if (presence.cmdSource === 'embedded' && !presence.surfaces.includes('cli')) {
        where =
          presence.embeddedSurface === 'ide'
            ? tr('common.connect.codexWhereIde')
            : tr('common.connect.codexWhereDesktop')
      }
    }

    if (id === 'zcode' && presence.surfaces.includes('desktop') && !presence.hasCli) {
      const persistent = join(profileDir(env), 'plugins', 'zcode')
      if (existsSync(join(persistent, 'marketplace.json'))) {
        const safePath = plain(persistent)
        const quoted = /\s/.test(safePath) ? `"${safePath}"` : safePath
        commands = [
          `zcode plugins marketplace add ${quoted}`,
          'zcode plugins install kioku@kioku',
          'zcode plugins enable kioku@kioku',
        ]
        after = tr('common.connect.zcodeDesktopAfter', { path: safePath, after })
      }
    }

    const lines = [
      tr('common.connect.stepHeader', { name: platform.name, where }),
      ...commands.map((line) => `  ${line}`),
    ]
    if (!platform.setup && url) lines.push(tr('common.connect.stepServerUrl', { url }))
    lines.push(tr('common.connect.stepAfter', { after }))
    blocks.push(lines.join('\n'))
  }
  if (!blocks.length) return ''
  return `${tr('common.connect.pluginStepsHeader')}\n\n${blocks.join('\n\n')}`
}
