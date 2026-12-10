// kioku setup：把平台交给 Kioku 接管：停用自带长期记忆，并按平台写入服务地址与访问密钥。

import { ensureNoConflicts } from './conflicts.ts'
import { KiokuFailure, UsageError, plain, serverUrlProblem } from './core.ts'
import { getLocale, resolveCliLocale, tFor, type Locale } from './i18n/index.ts'
import { rememberServerUrl } from './identity.ts'
import { deviceLogin } from './login.ts'
import { platformNames, PLATFORMS } from './platforms.ts'
import { readSecret } from './secret.ts'
import type { Env, Reader, SetupOptions, Writer } from './types.ts'

export { readSettings, writeSettings } from './files.ts'

const setupPlatformNames = (locale: Locale = getLocale()) =>
  Object.keys(PLATFORMS)
    .filter((id) => PLATFORMS[id].setup)
    .join(tFor(locale)('common.listSeparator'))

export function getSetupUsage(locale: Locale = getLocale()): string {
  return tFor(locale)('common.setup.usage', {
    setupPlatforms: setupPlatformNames(locale),
    platforms: platformNames(locale),
  })
}

export const SETUP_USAGE = getSetupUsage('zh-CN')

// 给各平台的 setup 用的浏览器授权：按平台的运行时申请
function browserLogin(out: Writer, locale: Locale) {
  return ({ url, id }: { url: string; id: string }) =>
    deviceLogin({ url, runtimeFamily: PLATFORMS[id].runtimeFamily }, { out, locale })
}

export function parseSetupArgs(
  argv: string[],
  locale: Locale = getLocale(),
): SetupOptions & { platform: string } {
  const tr = tFor(locale)
  const options: SetupOptions = {
    dryRun: false,
    undo: false,
    check: true,
    serverUrl: undefined,
    removeConflicts: false,
  }
  const names: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--undo') options.undo = true
    else if (arg === '--no-check') options.check = false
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
  const platform = PLATFORMS[names[0]]
  if (!platform.setup && (options.serverUrl !== undefined || !options.check)) {
    throw new UsageError(tr('common.setup.pluginManagedConfig', { name: platform.name }))
  }
  return { ...options, platform: names[0] }
}

export async function setup(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    cwd = process.cwd(),
    stdin = process.stdin,
    readKey = readSecret,
    skipConflicts = false,
    hints,
    skipPluginLinkSync,
    // 在终端里运行、没给访问密钥时可以改用浏览器授权；不在终端里（管道、agent 的命令）时没有；传 null 是明说不要
    login,
  }: {
    env?: Env
    out?: Writer
    cwd?: string
    stdin?: Reader
    readKey?: (opts: { env: Env; canLogin?: boolean; hasSaved?: boolean }) => Promise<string>
    skipConflicts?: boolean
    hints?: boolean
    skipPluginLinkSync?: boolean
    login?: ((opts: { url: string; id: string }) => Promise<string>) | null
  } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const resolvedLogin =
    login !== undefined ? login : process.stdin.isTTY ? browserLogin(out, locale) : null
  const options = parseSetupArgs(argv, locale)
  const { platform: id, dryRun, undo, removeConflicts } = options
  const platform = PLATFORMS[id]
  if (!undo && !skipConflicts) {
    const status = await ensureNoConflicts(id, platform.name, {
      env,
      cwd,
      out,
      stdin,
      remove: removeConflicts,
      dryRun,
    })
    if (status === 'cancelled') return 0
  }
  if (!platform.setup) {
    throw new KiokuFailure(tr('common.setup.unsupported', { id }))
  }
  const code = await platform.setup(options, {
    env,
    out,
    cwd,
    readKey,
    plain,
    login: resolvedLogin,
    ...(hints !== undefined ? { hints } : {}),
    ...(skipPluginLinkSync !== undefined ? { skipPluginLinkSync } : {}),
  })
  if (code === 0 && !dryRun && !undo) {
    const saved = await Promise.resolve(platform.readConfig?.(env)).catch(() => null)
    const configuredUrl = saved?.url ?? (options.serverUrl?.trim().replace(/\/+$/, '') || undefined)
    if (configuredUrl && !serverUrlProblem(configuredUrl, locale)) {
      await rememberServerUrl(configuredUrl, env).catch(() => {})
    }
  }
  return code
}
