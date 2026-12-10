// kioku login：浏览器授权。命令行向 Kioku 申请，显示一个确认码；用户在管理界面的确认页输入它、
// 选好场域、环境与权限后确认，命令行取走访问密钥，交给这个平台的 kioku setup 写下。
// 访问密钥不显示、不写进输出；确认码不放进打开的地址里，要用户照着终端输入：别人发来的链接带不了它。
// 服务端的回答不全信：确认页的路径只收一种写法，时限与间隔收在一个范围里

import { spawn } from 'node:child_process'
import { hostname } from 'node:os'

import { assertServerSupported } from './api.ts'
import { ensureNoConflicts } from './conflicts.ts'
import { configure, orphanHint } from './connect.ts'
import { KiokuFailure, UsageError, fetchFailure, isRedirect, plain, redirectError } from './core.ts'
import {
  acceptLanguageHeader,
  getLocale,
  resolveCliLocale,
  tFor,
  type Locale,
} from './i18n/index.ts'
import { readCliPreferences, rememberServerUrl } from './identity.ts'
import { platformNames, PLATFORMS } from './platforms.ts'
import { startDeviceAuthWait, type DeviceWaitHandle } from './prompts.ts'
import { resolveServerUrl } from './target.ts'
import type { Env, Reader, Writer } from './types.ts'

export function getLoginUsage(locale: Locale = getLocale()): string {
  return tFor(locale)('common.login.usage', { platforms: platformNames(locale) })
}

export const LOGIN_USAGE = getLoginUsage('zh-CN')

const TIMEOUT = 8000
// 连着这么多次没得到回答（连不上、服务端 5xx）才放弃：等确认的这几分钟里抖一下不算失败
const MAX_FAILURES = 5
// 确认页的路径只收这种写法：接在服务地址后面打开，不带查询参数与别的符号
const VERIFICATION_PATH = /^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/
// 服务端给的时限与间隔收在这个范围里（秒）：给得再离谱也不会一直等、不会忙等
const MAX_EXPIRES = 1800
const MIN_INTERVAL = 1
const MAX_INTERVAL = 60

// 地址返回了跳转：配置的问题，重试没有用
class Redirected extends KiokuFailure {}

async function post(
  url: string,
  path: string,
  body: unknown,
  signal?: AbortSignal,
  locale: Locale = getLocale(),
): Promise<{ status: number; data: Record<string, unknown> | null }> {
  const tr = tFor(locale)
  let res: Response
  let data: Record<string, unknown> | null
  const combined = signal
    ? AbortSignal.any([AbortSignal.timeout(TIMEOUT), signal])
    : AbortSignal.timeout(TIMEOUT)
  try {
    res = await fetch(`${url}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...acceptLanguageHeader(locale) },
      body: JSON.stringify(body),
      // 不跟着跳转走：设备码只发给配置的地址
      redirect: 'manual',
      signal: combined,
    })
    data = (await res.json().catch(() => null)) as Record<string, unknown> | null
  } catch (err) {
    if (signal?.aborted) throw new KiokuFailure(tr('common.secret.cancelled'))
    throw new KiokuFailure(fetchFailure(err, TIMEOUT, locale))
  }
  if (isRedirect(res.status)) {
    throw new Redirected(redirectError(res.status, res.headers.get('location'), url, locale))
  }
  return { status: res.status, data }
}

// 服务端给的秒数收进范围；不是有限的正数时用默认值
function seconds(value: unknown, fallback: number, min: number, max: number): number {
  const number = typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
  return Math.min(max, Math.max(min, number))
}

// 服务端不认一次申请几个平台的写法：退回逐个平台申请
export class LegacyServer extends KiokuFailure {}

// 服务端不认某些客户端的 runtimeFamily（旧版服务端）：不得静默降级为 generic
export class UnsupportedRuntimeFamily extends KiokuFailure {
  readonly families: string[]
  constructor(families: string[], message: string) {
    super(message)
    this.families = families
  }
}

const DUPLICATE_FAMILY_DETAIL_RE = /重复|重複|duplicate/i

function isUnsupportedFamilyDetail(detail: string): boolean {
  return Boolean(detail.trim()) && !DUPLICATE_FAMILY_DETAIL_RE.test(detail)
}

export function formatUnsupportedRuntimeFamily(
  family: string,
  locale: Locale = getLocale(),
): string {
  const platform = Object.values(PLATFORMS).find((p) => p.runtimeFamily === family)
  return tFor(locale)('common.login.unsupportedRuntimeFamily', {
    name: platform?.name ?? plain(family),
    family: plain(family),
  })
}

function unsupportedFamiliesFromError(
  data: Record<string, unknown> | null,
  body: { runtimeFamily?: string; platforms?: Array<{ runtimeFamily: string }> },
): string[] {
  const err = typeof data?.error === 'string' ? data.error.trim() : ''
  if (!err) return []
  if (Array.isArray(body.platforms)) {
    const match = /^platforms\.(\d+)\.runtimeFamily[：:]\s*(.+)$/.exec(err)
    if (match && isUnsupportedFamilyDetail(match[2] ?? '')) {
      const idx = Number.parseInt(match[1]!, 10)
      const family = body.platforms[idx]?.runtimeFamily
      return family ? [family] : []
    }
    return []
  }
  if (typeof body.runtimeFamily === 'string' && body.runtimeFamily) {
    const match = /^runtimeFamily[：:]\s*(.+)$/.exec(err)
    if (match && isUnsupportedFamilyDetail(match[1] ?? '')) {
      return [body.runtimeFamily]
    }
  }
  return []
}

// 旧的服务端只认单个平台的写法，收到 platforms 时按校验失败回 400，第一条问题是缺 runtimeFamily
// （「runtimeFamily：…」）。别的 400 是申请本身有问题，照原样报
function legacyRejection(data: Record<string, unknown> | null): boolean {
  return typeof data?.error === 'string' && /^runtimeFamily[：:]/.test(data.error)
}

// 一次申请最多几个平台，与服务端的上限一致
export const MAX_PLATFORMS = 8

export interface DeviceGrant {
  deviceCode: string
  userCode: string
  verificationUrl: string
  expiresIn: number
  interval: number
}

// 申请：返回设备码、确认码、确认页的地址与时限。body 是单平台的 { runtimeFamily, clientName }，
// 或几个平台的 { platforms: [{ runtimeFamily }], clientName }
export async function requestGrant(
  url: string,
  body: {
    runtimeFamily?: string
    platforms?: Array<{ runtimeFamily: string }>
    clientName?: string
  },
  locale: Locale = getLocale(),
): Promise<DeviceGrant> {
  const tr = tFor(locale)
  await assertServerSupported(url, locale)
  const { clientName, ...rest } = body
  const { status, data } = await post(
    url,
    '/v1/device/authorize',
    {
      ...rest,
      ...(clientName ? { clientName } : {}),
    },
    undefined,
    locale,
  )
  if (status === 400 && Array.isArray(body.platforms) && legacyRejection(data)) {
    throw new LegacyServer(tr('common.login.legacyServer'))
  }
  if (status === 400) {
    const unsupported = unsupportedFamiliesFromError(data, body)
    if (unsupported.length) {
      throw new UnsupportedRuntimeFamily(
        unsupported,
        formatUnsupportedRuntimeFamily(unsupported[0]!, locale),
      )
    }
    const reason = typeof data?.error === 'string' ? plain(data.error) : ''
    throw new KiokuFailure(
      reason ? tr('common.login.rejectedWithReason', { reason }) : tr('common.login.rejected'),
    )
  }
  if (status === 404) {
    throw new KiokuFailure(tr('common.login.unsupportedByServer'))
  }
  if (status === 429) throw new KiokuFailure(tr('common.login.tooManyPending'))
  if (status !== 201) throw new KiokuFailure(tr('common.api.httpStatus', { status }))
  if (
    typeof data?.deviceCode !== 'string' ||
    !data.deviceCode ||
    typeof data.userCode !== 'string' ||
    typeof data.verificationPath !== 'string' ||
    !VERIFICATION_PATH.test(data.verificationPath)
  ) {
    throw new KiokuFailure(tr('common.api.invalidResponse'))
  }
  return {
    deviceCode: data.deviceCode,
    userCode: data.userCode,
    verificationUrl: `${url}${data.verificationPath}`,
    expiresIn: seconds(data.expiresIn, 600, 1, MAX_EXPIRES),
    interval: seconds(data.interval, 3, MIN_INTERVAL, MAX_INTERVAL),
  }
}

export interface WaitTimingOptions {
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  signal?: AbortSignal
  locale?: Locale
}

function abortableSleep(
  ms: number,
  sleep: (ms: number) => Promise<void>,
  signal?: AbortSignal,
  locale: Locale = getLocale(),
): Promise<void> {
  const cancelled = tFor(locale)('common.secret.cancelled')
  if (!signal) return sleep(ms)
  if (signal.aborted) return Promise.reject(new KiokuFailure(cancelled))
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => reject(new KiokuFailure(cancelled))
    signal.addEventListener('abort', onAbort, { once: true })
    sleep(ms).then(
      () => {
        signal.removeEventListener('abort', onAbort)
        resolve()
      },
      (err) => {
        signal.removeEventListener('abort', onAbort)
        reject(err)
      },
    )
  })
}

// 等确认：按服务端给的间隔轮询，确认了返回服务端的整个回答；被拒绝、过期时抛 KiokuFailure。
// sleep 与 now 可以换掉，给用例用；now 要是只往前走的钟，系统时间被改不影响什么时候停
async function waitForApproval(
  url: string,
  grant: Pick<DeviceGrant, 'deviceCode' | 'expiresIn' | 'interval'>,
  {
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = () => performance.now(),
    signal,
    locale = getLocale(),
  }: WaitTimingOptions = {},
): Promise<Record<string, unknown>> {
  const tr = tFor(locale)
  const hint = tr('common.login.orphanHint')
  const deadline = now() + grant.expiresIn * 1000
  let interval = grant.interval * 1000
  let failures = 0
  // 有过没得到回答的轮询：那一次服务端可能已经把访问密钥签出来了
  let missed = false
  while (now() < deadline) {
    if (signal?.aborted) throw new KiokuFailure(tr('common.secret.cancelled'))
    await abortableSleep(interval, sleep, signal, locale)
    let answer: { status: number; data: Record<string, unknown> | null }
    try {
      answer = await post(url, '/v1/device/token', { deviceCode: grant.deviceCode }, signal, locale)
    } catch (err) {
      if (err instanceof Redirected || signal?.aborted) throw err
      missed = true
      if (++failures >= MAX_FAILURES) {
        throw new KiokuFailure(
          tr('common.login.withHint', { message: (err as Error).message, hint }),
        )
      }
      continue
    }
    const { status, data } = answer
    // 服务端嫌太勤：隔久一点
    if (status === 429) {
      interval = Math.min(interval + 1000, MAX_INTERVAL * 1000)
      continue
    }
    // 服务端一时出错（重启、网关）和连不上一样，过会儿再问
    if (status >= 500) {
      missed = true
      if (++failures >= MAX_FAILURES) {
        throw new KiokuFailure(
          tr('common.login.withHint', {
            message: tr('common.api.httpStatus', { status }),
            hint,
          }),
        )
      }
      continue
    }
    if (status !== 200) throw new KiokuFailure(tr('common.api.httpStatus', { status }))
    failures = 0
    if (data?.status === 'pending') continue
    if (data?.status === 'denied') {
      throw new KiokuFailure(tr('common.login.denied'))
    }
    if (data?.status === 'approved') return data
    if (data?.status === 'expired') break
    throw new KiokuFailure(tr('common.api.invalidResponse'))
  }
  throw new KiokuFailure(
    missed ? tr('common.login.expiredAfterMissed', { hint }) : tr('common.login.expired'),
  )
}

// 等一个平台的申请被确认，返回访问密钥与客户端
export async function waitForKey(
  url: string,
  grant: Pick<DeviceGrant, 'deviceCode' | 'expiresIn' | 'interval'>,
  options?: WaitTimingOptions,
): Promise<{ key: string; client: { name?: string; slug?: string } }> {
  const locale = options?.locale ?? getLocale()
  const data = await waitForApproval(url, grant, options)
  if (typeof data.key !== 'string' || !data.key) {
    throw new KiokuFailure(tFor(locale)('common.api.invalidResponse'))
  }
  return {
    key: data.key,
    client: (data.client as { name?: string; slug?: string } | undefined) ?? {},
  }
}

export type MultiKeyItem =
  | {
      runtimeFamily: string
      status: 'issued'
      key: string
      client: { name?: string; slug?: string }
    }
  | { runtimeFamily: string; status: 'skipped' }

// 几个平台一起的申请被确认之后，每个平台的结果：按申请的顺序，
// { runtimeFamily, status: 'issued', key, client } | { runtimeFamily, status: 'skipped' }。
// 服务端没提到的平台算跳过，不认识的平台、重复的项不收；签发了却不像访问密钥的算响应不对
export async function waitForKeys(
  url: string,
  grant: Pick<DeviceGrant, 'deviceCode' | 'expiresIn' | 'interval'>,
  families: string[],
  options?: WaitTimingOptions,
): Promise<MultiKeyItem[]> {
  const locale = options?.locale ?? getLocale()
  const tr = tFor(locale)
  const data = await waitForApproval(url, grant, options)
  // 已经确认了：响应读不懂时，服务端可能已经签发了几个没人拿着的访问密钥
  const malformed = () =>
    new KiokuFailure(
      tr('common.login.withHint', {
        message: tr('common.api.invalidResponse'),
        hint: tr('common.login.orphanHint'),
      }),
    )
  if (!Array.isArray(data.keys)) throw malformed()
  const byFamily = new Map<string, MultiKeyItem>()
  for (const rawItem of data.keys) {
    const item = rawItem as Record<string, unknown> | null
    const family = typeof item?.runtimeFamily === 'string' ? item.runtimeFamily : ''
    if (!families.includes(family) || byFamily.has(family)) continue
    if (item?.status === 'issued') {
      if (typeof item.key !== 'string' || !item.key) throw malformed()
      byFamily.set(family, {
        runtimeFamily: family,
        status: 'issued',
        key: item.key,
        client: (item.client as { name?: string; slug?: string } | undefined) ?? {},
      })
    } else byFamily.set(family, { runtimeFamily: family, status: 'skipped' })
  }
  return families.map(
    (family) => byFamily.get(family) ?? { runtimeFamily: family, status: 'skipped' },
  )
}

// 用系统默认的浏览器打开地址；打不开就算了，地址已经显示在终端里。都不经过 shell：
// Windows 上用 rundll32，不用 cmd 的 start（它会把地址里的 & 这类符号当成命令）
export function openBrowser(address: string): void {
  const [command, args]: [string, string[]] =
    process.platform === 'darwin'
      ? ['open', [address]]
      : process.platform === 'win32'
        ? ['rundll32', ['url.dll,FileProtocolHandler', address]]
        : ['xdg-open', [address]]
  try {
    const child = spawn(command, args, { stdio: 'ignore', detached: true })
    child.on('error', () => {})
    child.unref()
  } catch {
    // 没有图形界面
  }
}

// 本地网络给主机名加的后缀，不算机器的名字
const HOST_SUFFIX = /\.(?:local|localdomain|lan|home|internal)$/i

// 机器名是自报的：去掉控制字符与 .local 这类后缀，太长就截断；什么都不剩时用 kioku-cli。
// 服务端把它显示在确认页上，新建的客户端默认叫「平台名 · 机器名」
export function machineName(clientName: unknown): string {
  const name = Array.from(plain(clientName).replace(HOST_SUFFIX, '').trim())
    .slice(0, 64)
    .join('')
    .trim()
  return name || 'kioku-cli'
}

export type DeviceAuthPrompt = (params: {
  userCode: string
  verificationUrl: string
  expiresIn: number
  open: (url: string) => void
  browser: boolean
  onCancel: () => void
}) => Promise<DeviceWaitHandle> | DeviceWaitHandle

export interface DeviceLoginOptions extends WaitTimingOptions {
  out: Writer & { isTTY?: boolean; columns?: number }
  stdin?: Reader
  env?: Env
  open?: (url: string) => void
  browser?: boolean
  clientName?: string
  interactive?: boolean
  authPrompt?: DeviceAuthPrompt
}

async function beginAuthWait(
  grant: DeviceGrant,
  {
    out,
    stdin,
    env,
    open,
    browser,
    interactive,
    authPrompt,
    sleep,
    now,
    locale,
  }: {
    out: Writer & { isTTY?: boolean; columns?: number }
    stdin: Reader
    env?: Env
    open: (url: string) => void
    browser: boolean
    interactive?: boolean
    authPrompt?: DeviceAuthPrompt
    sleep?: (ms: number) => Promise<void>
    now?: () => number
    locale?: Locale
  },
  onCancel: () => void,
): Promise<DeviceWaitHandle> {
  if (authPrompt) {
    return await authPrompt({
      userCode: grant.userCode,
      verificationUrl: grant.verificationUrl,
      expiresIn: grant.expiresIn,
      open,
      browser,
      onCancel,
    })
  }
  return startDeviceAuthWait({
    userCode: grant.userCode,
    verificationUrl: grant.verificationUrl,
    expiresIn: grant.expiresIn,
    out,
    stdin,
    ...(env ? { env } : {}),
    ...(locale ? { locale } : {}),
    open,
    browser,
    interactive: interactive ?? (sleep || now ? false : undefined),
    onCancel,
  })
}

// 走一遍浏览器授权，返回访问密钥。提示写到 out，访问密钥不写
export async function deviceLogin(
  { url, runtimeFamily }: { url: string; runtimeFamily: string },
  {
    out,
    stdin = process.stdin,
    env,
    open = openBrowser,
    browser = true,
    clientName = hostname(),
    sleep,
    now,
    interactive,
    authPrompt,
    locale: explicitLocale,
  }: DeviceLoginOptions,
): Promise<string> {
  const locale = explicitLocale ?? (env ? resolveCliLocale(env) : getLocale())
  const tr = tFor(locale)
  const grant = await requestGrant(
    url,
    { runtimeFamily, clientName: machineName(clientName) },
    locale,
  )
  const controller = new AbortController()
  const waitUi = await beginAuthWait(
    grant,
    { out, stdin, env, open, browser, interactive, authPrompt, sleep, now, locale },
    () => controller.abort(),
  )
  try {
    const { key, client } = await waitForKey(url, grant, {
      sleep,
      now,
      signal: controller.signal,
      locale,
    })
    waitUi.stop()
    out.write(
      `${tr('common.login.approvedClient', {
        name: plain(client.name ?? ''),
        slug: plain(client.slug ?? ''),
      })}\n`,
    )
    return key
  } catch (err) {
    waitUi.stop()
    throw err
  }
}

// 几个平台一起申请，只确认一次。返回 waitForKeys 的结果（按去重后的顺序）；服务端不认这种写法时抛 LegacyServer。
// 一次最多 MAX_PLATFORMS 个，多了由调用方分批（connect.ts），这里不发超出上限的申请
export async function deviceLoginMany(
  { url, runtimeFamilies }: { url: string; runtimeFamilies: string[] },
  {
    out,
    stdin = process.stdin,
    env,
    open = openBrowser,
    browser = true,
    clientName = hostname(),
    sleep,
    now,
    interactive,
    authPrompt,
    locale: explicitLocale,
  }: DeviceLoginOptions,
): Promise<MultiKeyItem[]> {
  const locale = explicitLocale ?? (env ? resolveCliLocale(env) : getLocale())
  const tr = tFor(locale)
  const families = [...new Set(runtimeFamilies)]
  if (!families.length || families.length > MAX_PLATFORMS) {
    throw new KiokuFailure(tr('common.login.batchLimit', { max: MAX_PLATFORMS }))
  }
  const grant = await requestGrant(
    url,
    {
      platforms: families.map((runtimeFamily) => ({ runtimeFamily })),
      clientName: machineName(clientName),
    },
    locale,
  )
  const controller = new AbortController()
  const waitUi = await beginAuthWait(
    grant,
    { out, stdin, env, open, browser, interactive, authPrompt, sleep, now, locale },
    () => controller.abort(),
  )
  try {
    const results = await waitForKeys(url, grant, families, {
      sleep,
      now,
      signal: controller.signal,
      locale,
    })
    waitUi.stop()
    // 确认了也可能一个都没签发：例如所有平台都在确认页被跳过
    const issued = results.filter((item) => item.status === 'issued').length
    out.write(
      issued
        ? `${tr('common.login.approvedMany', { count: issued })}\n`
        : `${tr('common.login.approvedNone')}\n`,
    )
    return results
  } catch (err) {
    waitUi.stop()
    throw err
  }
}

export function parseLoginArgs(
  argv: string[],
  locale: Locale = getLocale(),
): {
  serverUrl: string | undefined
  browser: boolean
  removeConflicts: boolean
  platform: string
} {
  const tr = tFor(locale)
  const options: { serverUrl: string | undefined; browser: boolean; removeConflicts: boolean } = {
    serverUrl: undefined,
    browser: true,
    removeConflicts: false,
  }
  const names: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--no-browser') options.browser = false
    else if (arg === '--remove-conflicts') options.removeConflicts = true
    else if (arg === '--server-url') {
      options.serverUrl = argv[++i]
      if (!options.serverUrl) throw new UsageError(tr('common.setup.missingServerUrlValue'))
    } else if (arg.startsWith('-')) throw new UsageError(tr('common.clean.unknownOption', { arg }))
    else names.push(arg)
  }
  if (names.length !== 1) throw new UsageError(tr('common.setup.needOnePlatform'))
  if (!Object.hasOwn(PLATFORMS, names[0])) {
    throw new UsageError(
      tr('common.clean.unknownPlatform', {
        platform: names[0],
        platforms: platformNames(locale),
      }),
    )
  }
  if (!PLATFORMS[names[0]].setup) {
    throw new UsageError(tr('common.login.pluginManagedKey', { name: PLATFORMS[names[0]].name }))
  }
  return { ...options, platform: names[0] }
}

export async function login(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    cwd = process.cwd(),
    stdin = process.stdin,
    open,
    sleep,
    now,
    clientName,
  }: {
    env?: Env
    out?: Writer
    cwd?: string
    stdin?: Reader
    open?: (url: string) => void
    sleep?: (ms: number) => Promise<void>
    now?: () => number
    clientName?: string
  } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const options = parseLoginArgs(argv, locale)
  const platform = PLATFORMS[options.platform]
  const saved = await Promise.resolve(platform.readConfig?.(env)).catch(() => null)
  const prefs = saved?.url ? null : await readCliPreferences(env).catch(() => null)
  const url = resolveServerUrl(
    options,
    env,
    saved ?? (prefs?.serverUrl ? { url: prefs.serverUrl } : null),
    locale,
  )
  // 申请之前先看这个平台的配置写不写得进去、有没有冲突：访问密钥只在签发时给一次
  await platform.preflight?.({ env, cwd })
  const conflictStatus = await ensureNoConflicts(options.platform, platform.name, {
    env,
    cwd,
    out,
    stdin,
    remove: options.removeConflicts,
  })
  if (conflictStatus === 'cancelled') return 0
  const key = await deviceLogin(
    { url, runtimeFamily: platform.runtimeFamily },
    {
      out,
      stdin,
      env,
      open,
      browser: options.browser,
      sleep,
      now,
      locale,
      ...(clientName ? { clientName } : {}),
    },
  )
  // 拿到的访问密钥交给这个平台的 setup：核对、写文件都照它的规矩
  try {
    const code = await configure(options.platform, { url, key }, { env, out, cwd }, { hints: true })
    if (code === 0) await rememberServerUrl(url, env).catch(() => {})
    return code
  } catch (err) {
    if (!(err instanceof KiokuFailure)) throw err
    // 访问密钥已经签发、却没有写下来：说清楚，别让它悄悄留着
    throw new KiokuFailure(
      tr('common.login.withHint', {
        message: err.message,
        hint: orphanHint(null, locale),
      }),
    )
  }
}
