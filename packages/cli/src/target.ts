// kioku setup 给各平台定下要用的服务地址与访问密钥：这次给的优先，没给的沿用上次写下的；
// 先看格式，再连一次 Kioku 核对，都过了才轮到各平台去写文件

import { join } from 'node:path'

import { whoami } from './api.ts'
import {
  KiokuFailure,
  UsageError,
  keyFormatError,
  plain as defaultPlain,
  profileDir,
  readProfile,
  serverUrlProblem,
} from './core.ts'
import { readText } from './files.ts'
import { resolveCliLocale, tFor, type Locale } from './i18n/index.ts'
import type { Env, SavedProfile, SetupIo, SetupOptions } from './types.ts'

// 解析 CLI 偏好目录（cli.json 所在目录）：
// 优先 KIOKU_CONFIG_DIR → XDG_CONFIG_HOME/kioku → HOME|USERPROFILE/.config/kioku；
// 仅在真实 process.env 且以上均未设置时回退 profileDir(env)，避免精简测试 env 误读写本机配置。
export function cliConfigDir(env: Env = process.env): string | null {
  const explicit = env.KIOKU_CONFIG_DIR?.trim()
  if (explicit) return explicit
  const xdg = env.XDG_CONFIG_HOME?.trim()
  if (xdg) return join(xdg, 'kioku')
  const home = env.HOME?.trim() || env.USERPROFILE?.trim()
  if (home) return join(home, '.config', 'kioku')
  return env === process.env ? profileDir(env) : null
}

async function readRememberedServerUrl(env: Env): Promise<string | null> {
  const dir = cliConfigDir(env)
  if (!dir) return null
  const raw = await readText(join(dir, 'cli.json')).catch(() => null)
  if (!raw || !raw.trim()) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const value = (parsed as Record<string, unknown>).serverUrl
    if (typeof value !== 'string') return null
    const clean = value.trim().replace(/\/+$/, '')
    return clean && !serverUrlProblem(clean) ? clean : null
  } catch {
    return null
  }
}

// 服务地址：这次给的、环境变量里的、上次写下的，依次取；没有、格式不对时抛错
export function resolveServerUrl(
  options: { serverUrl?: string },
  env: Env,
  saved: { url?: string } | null | undefined,
  locale: Locale = resolveCliLocale(env),
): string {
  const url = (options.serverUrl ?? env.KIOKU_SERVER_URL ?? saved?.url ?? '')
    .trim()
    .replace(/\/+$/, '')
  if (!url) throw new UsageError(tFor(locale)('common.target.missingServerUrl'))
  const problem = serverUrlProblem(url, locale)
  if (problem) throw new KiokuFailure(problem)
  return url
}

// platform：{ id, name, runtimeFamily? }，profile 文件按 id 读写，服务端 runtimeFamily 按 runtimeFamily ?? id 核对。
// 返回 { url, key, saved }：saved 是上次写下的（没有为 null）；预览时没给访问密钥、也没有上次的，key 为空字符串。
// io.login 是走浏览器授权的函数，只在终端里运行时有；io.beforeLogin 是走它之前平台要先做的检查
export async function resolveTarget(
  { id, name, runtimeFamily }: { id: string; name: string; runtimeFamily?: string },
  options: SetupOptions,
  io: SetupIo,
): Promise<{ url: string; key: string; saved: SavedProfile | null }> {
  const { env, out, readKey, plain, login, beforeLogin, readSaved } = io
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const formatPlain = plain ?? defaultPlain
  // 上次写下的：平台有自己放的地方时由它读（readSaved），否则读 kioku setup 写的那个文件；
  // 若本平台尚未保存地址，回退读取 cli.json 中记住的全局服务地址
  const saved = readSaved ? await readSaved() : await readProfile(id, env).catch(() => null)
  const fallbackUrl = saved?.url ?? (await readRememberedServerUrl(env))
  const url = resolveServerUrl(options, env, fallbackUrl ? { url: fallbackUrl } : null, locale)
  // 已经有上次写下的访问密钥时，提示里直接回车是沿用它；没有时直接回车才是改用浏览器授权
  const hasSaved = Boolean(saved?.key)
  const canLogin = Boolean(login) && !hasSaved
  // 预览时不提示输入：没在环境变量里给访问密钥就沿用上次的，都没有就不核对
  const given =
    options.dryRun && !env.KIOKU_API_KEY
      ? ''
      : await (readKey?.({ env, canLogin, hasSaved }) ?? Promise.resolve(''))
  let key = given || saved?.key || ''
  // 什么都没给：在终端里的话改用浏览器授权。先让平台看一眼自己这边写不写得进去：
  // 访问密钥只在签发时给一次，签了却写不下的话会留下一个没人拿着的访问密钥
  if (!key && !options.dryRun && login) {
    await beforeLogin?.()
    key = await login({ url, id })
  }
  // 写文件、发请求之前先看格式：带着换行这类字符的访问密钥写进配置文件会让整份配置无法读取
  const keyProblem = key ? keyFormatError(key, locale) : null
  if (keyProblem) throw new KiokuFailure(keyProblem)
  if (!key && !options.dryRun) {
    throw new KiokuFailure(tr('common.target.missingApiKey'))
  }

  const expectedFamily = runtimeFamily ?? id
  if (key && options.check) {
    const who = await whoami({ url, key }, locale)
    const family = who.key.runtimeFamily
    out.write(
      `${tr('common.target.keyValid', {
        name: formatPlain(who.key.name),
        prefix: formatPlain(who.key.prefix),
        family: formatPlain(family),
      })}\n`,
    )
    if (family !== expectedFamily) {
      out.write(
        `${tr('common.target.keyFamilyMismatch', {
          expectedFamily,
          platformName: name,
        })}\n`,
      )
    }
  }
  return { url, key, saved }
}
