// 没有自己的密钥存储的平台（Codex、pi 这类），地址与访问密钥放在本机的一个文件里：
// <配置目录>/kioku/<平台>.json，只给本人读写。kioku setup 写它，各平台的钩子与 kioku doctor 读它。
// 一个平台一个文件：每个平台在 Kioku 里使用各自的访问密钥，不共用

import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { errorKind, keyFormatError, KiokuFailure } from './http.mjs'
import { getLocale, resolveLocale, tCore } from './i18n.mjs'

// 平台名要拼进文件名，只收这些字符
const PLATFORM = /^[a-z][a-z0-9-]{0,31}$/

// 放这些文件的目录：KIOKU_CONFIG_DIR，否则 XDG 的配置目录下的 kioku
export function profileDir(env) {
  if (env.KIOKU_CONFIG_DIR) return env.KIOKU_CONFIG_DIR
  return join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'kioku')
}

export function profileFile(platform, env, locale = undefined) {
  if (!PLATFORM.test(platform)) {
    throw new KiokuFailure(
      tCore('core.profile.invalidPlatform', undefined, resolveLocale(env, locale)),
    )
  }
  return join(profileDir(env), `${platform}.json`)
}

// 服务地址：去掉首尾空白与结尾的斜杠；不是 http(s) 地址、或者带着账号密码、查询参数时返回原因
export function serverUrlProblem(url, locale = getLocale()) {
  // URL 解析会悄悄去掉中间的换行与制表符：原样写进配置文件的是带着它们的那一份
  if (/[\s\p{Cc}]/u.test(url)) return tCore('core.profile.urlWhitespace', undefined, locale)
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return tCore('core.profile.urlInvalid', undefined, locale)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return tCore('core.profile.urlScheme', undefined, locale)
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return tCore('core.profile.urlExtras', undefined, locale)
  }
  return null
}

// 读这个平台的地址与访问密钥。没有这个文件时为 null；文件读不懂、内容不对时抛 KiokuFailure，
// 文字只写文件的位置与问题，不带内容
export async function readProfile(platform, env, locale = undefined) {
  const loc = resolveLocale(env, locale)
  const file = profileFile(platform, env, loc)
  let text
  try {
    text = await readFile(file, 'utf8')
  } catch (err) {
    if (err?.code === 'ENOENT') return null
    throw new KiokuFailure(
      tCore('core.profile.readFailed', { file, kind: errorKind(err, loc) }, loc),
    )
  }
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new KiokuFailure(tCore('core.profile.invalidJson', { file }, loc))
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new KiokuFailure(tCore('core.profile.invalidJson', { file }, loc))
  }
  const url = typeof data?.serverUrl === 'string' ? data.serverUrl.trim().replace(/\/+$/, '') : ''
  const key = typeof data?.apiKey === 'string' ? data.apiKey.trim() : ''
  if (!url || !key) throw new KiokuFailure(tCore('core.profile.missingFields', { file }, loc))
  const problem = serverUrlProblem(url, loc) ?? keyFormatError(key, loc)
  if (problem) throw new KiokuFailure(tCore('core.profile.invalidFile', { file, problem }, loc))
  return { url, key, file }
}

// 写这个平台的地址与访问密钥：目录与文件都只给本人，先写临时文件再改名
export async function writeProfile(platform, { url, key }, env, locale = undefined) {
  const loc = resolveLocale(env, locale)
  const file = profileFile(platform, env, loc)
  const clean = url.trim().replace(/\/+$/, '')
  const problem = serverUrlProblem(clean, loc) ?? keyFormatError(key, loc)
  if (problem) throw new KiokuFailure(problem)
  const temp = `${file}.${randomUUID()}.tmp`
  try {
    await mkdir(profileDir(env), { recursive: true, mode: 0o700 })
    const body = `${JSON.stringify({ serverUrl: clean, apiKey: key }, null, 2)}\n`
    await writeFile(temp, body, { mode: 0o600, flag: 'wx' })
    // 已有的文件权限可能更宽，改名之后以新文件的为准；再收一次，不受 umask 影响
    await chmod(temp, 0o600)
    await rename(temp, file)
  } catch (err) {
    await rm(temp, { force: true }).catch(() => {})
    throw new KiokuFailure(
      tCore('core.profile.writeFailed', { file, kind: errorKind(err, loc) }, loc),
    )
  }
  return file
}

export async function removeProfile(platform, env, locale = undefined) {
  const loc = resolveLocale(env, locale)
  const file = profileFile(platform, env, loc)
  try {
    await rm(file)
    return file
  } catch (err) {
    if (err?.code === 'ENOENT') return null
    throw new KiokuFailure(
      tCore('core.profile.removeFailed', { file, kind: errorKind(err, loc) }, loc),
    )
  }
}
