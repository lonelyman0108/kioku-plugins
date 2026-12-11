// kioku 命令的地址与访问密钥解析：
// 优先 --platform 指定客户端 → 环境变量（KIOKU_SERVER_URL + KIOKU_API_KEY_FILE/KIOKU_API_KEY）
// → KIOKU_PLATFORM → cli.json 默认平台 → 宿主环境标记 → 内置插件所属平台 → 唯一已配置客户端。

import { existsSync, readFileSync } from 'node:fs'
import { readdir, readFile, utimes } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { errorKind, keyFormatError, KiokuFailure } from './http.mjs'
import { resolveLocale, tCore } from './i18n.mjs'
import { profileDir, readProfile, serverUrlProblem } from './profile.mjs'
import { UsageError } from './usage.mjs'

// 地址或访问密钥根本没有配（区别于配了但不对）
export class NotConfigured extends KiokuFailure {}

const PLATFORM_RE = /^[a-z][a-z0-9-]{0,31}$/

export const KNOWN_PROFILE_PLATFORMS = Object.freeze([
  'claude-code',
  'codex',
  'pi',
  'omp',
  'openclaw',
  'dsh',
  'opencode',
  'gemini',
  'agy',
  'zcode',
])

const KNOWN_PLATFORM_SET = new Set(KNOWN_PROFILE_PLATFORMS)

// 从运行时环境变量标记识别当前所在客户端，不读取文件
export function detectEnvPlatform(env = process.env) {
  const source = env ?? {}
  if (source.CLAUDECODE === '1') return 'claude-code'
  if (source.CODEX_THREAD_ID) return 'codex'
  if (source.OPENCODE) return 'opencode'
  if (source.GEMINI_CLI) return 'gemini'
  if (source.ANTIGRAVITY_AGENT || source.AGY_SESSION_ID) return 'agy'
  if (source.ZCODE_SESSION_ID || source.ZCODE_PLUGIN_ROOT) return 'zcode'
  return null
}

// 从插件内置入口所在根目录推断所属平台，供同步至各插件目录的 bin/kioku 回退读取本插件配置
export function detectBundledPlatform(rootDir) {
  if (!rootDir) return null
  try {
    if (existsSync(join(rootDir, '.claude-plugin', 'plugin.json'))) return 'claude-code'
    if (existsSync(join(rootDir, '.codex-plugin', 'plugin.json'))) return 'codex'
    if (existsSync(join(rootDir, '.zcode-plugin', 'plugin.json'))) return 'zcode'
    if (existsSync(join(rootDir, 'openclaw.plugin.json'))) return 'openclaw'
    if (existsSync(join(rootDir, 'gemini-extension.json'))) return 'gemini'
    if (existsSync(join(rootDir, 'cordis.patch.yml'))) return 'dsh'
    if (existsSync(join(rootDir, 'plugin.json')) && existsSync(join(rootDir, 'hooks.json'))) {
      return 'agy'
    }
    const pkgPath = join(rootDir, 'package.json')
    if (existsSync(pkgPath)) {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
      if (pkg?.name === '@kioku-memory/plugin-opencode') return 'opencode'
      if (pkg?.name === '@kioku-memory/plugin-omp') return 'omp'
      if (pkg?.name === '@kioku-memory/openclaw') return 'openclaw'
    }
  } catch {
    // 忽略目录探查异常，回落目录名判定
  }
  const base = basename(rootDir)
  return KNOWN_PLATFORM_SET.has(base) ? base : null
}

async function readDefaultPlatform(env) {
  const file = join(profileDir(env), 'cli.json')
  try {
    const raw = await readFile(file, 'utf8')
    const parsed = JSON.parse(raw)
    const val = typeof parsed?.defaultPlatform === 'string' ? parsed.defaultPlatform.trim() : ''
    return PLATFORM_RE.test(val) ? val : null
  } catch {
    return null
  }
}

async function tryProfile(platform, env, loc) {
  if (!platform || !PLATFORM_RE.test(platform)) return null
  try {
    const profile = await readProfile(platform, env, loc)
    return profile ? { url: profile.url, key: profile.key } : null
  } catch {
    return null
  }
}

async function listConfiguredProfiles(env, loc) {
  let entries
  try {
    entries = await readdir(profileDir(env))
  } catch {
    return []
  }
  const names = entries
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.slice(0, -'.json'.length))
    .filter((name) => KNOWN_PLATFORM_SET.has(name))
    .sort()
  const configured = []
  for (const platform of names) {
    const found = await tryProfile(platform, env, loc)
    if (found) configured.push({ platform, ...found })
  }
  return configured
}

// 地址与访问密钥：显式 --platform 与环境变量优先，未设置时按本机已配置客户端回退
export async function loadConfig(env, locale = undefined, options = {}) {
  const source = env ?? {}
  const loc = resolveLocale(source, locale)
  const { platform, bundledPlatform } = options ?? {}

  if (platform !== undefined) {
    if (!PLATFORM_RE.test(platform)) {
      throw new UsageError(tCore('core.profile.invalidPlatform', undefined, loc))
    }
    const found = await readProfile(platform, source, loc)
    if (!found) {
      throw new NotConfigured(tCore('core.config.platformNotConfigured', { platform }, loc))
    }
    return { url: found.url, key: found.key }
  }

  const url = (source.KIOKU_SERVER_URL ?? '').trim().replace(/\/+$/, '')
  const file = source.KIOKU_API_KEY_FILE
  let key = ''
  let fileProblem
  if (file) {
    try {
      key = (await readFile(file, 'utf8')).trim()
      if (!key) fileProblem = tCore('core.config.emptyKeyFile', undefined, loc)
    } catch (err) {
      fileProblem = errorKind(err, loc)
    }
    // 用的时候更新修改时间：会话开始时会删掉很久没用过的访问密钥文件
    if (key) await utimes(file, new Date(), new Date()).catch(() => {})
  }
  if (!key) key = (source.KIOKU_API_KEY ?? '').trim()

  if (url && (key || fileProblem)) {
    if (!key) {
      throw new KiokuFailure(
        tCore('core.config.readKeyFileFailed', { file, problem: fileProblem }, loc),
      )
    }
    const urlProblem = serverUrlProblem(url, loc)
    if (urlProblem) {
      const subject = tCore('core.profile.urlSubject', undefined, loc)
      const replacement = tCore('core.config.urlSubjectReplacement', undefined, loc)
      throw new KiokuFailure(
        urlProblem.startsWith(subject)
          ? `${replacement}${urlProblem.slice(subject.length)}`
          : urlProblem,
      )
    }
    const problem = keyFormatError(key, loc)
    if (problem) throw new KiokuFailure(problem)
    return { url, key }
  }

  // 环境变量未成对提供时，先严守显式指定的平台（KIOKU_PLATFORM 与 cli.json 默认平台损坏/不可用直接报错，绝不静默切到其他密钥）
  const explicitEnvPlatform = (source.KIOKU_PLATFORM ?? '').trim()
  if (explicitEnvPlatform) {
    if (!PLATFORM_RE.test(explicitEnvPlatform)) {
      throw new KiokuFailure(
        tCore('core.config.invalidEnvPlatform', { platform: explicitEnvPlatform }, loc),
      )
    }
    const found = await readProfile(explicitEnvPlatform, source, loc)
    if (!found) {
      throw new NotConfigured(
        tCore('core.config.platformNotConfigured', { platform: explicitEnvPlatform }, loc),
      )
    }
    return { url: found.url, key: found.key }
  }

  const defaultPlatform = await readDefaultPlatform(source)
  if (defaultPlatform) {
    const found = await readProfile(defaultPlatform, source, loc)
    if (found) return { url: found.url, key: found.key }
  }

  const candidates = [detectEnvPlatform(source), bundledPlatform || null]
  const tried = new Set()
  for (const candidate of candidates) {
    if (!candidate || tried.has(candidate)) continue
    tried.add(candidate)
    const found = await tryProfile(candidate, source, loc)
    if (found) return found
  }

  const configured = await listConfiguredProfiles(source, loc)
  if (configured.length === 1) {
    return { url: configured[0].url, key: configured[0].key }
  }
  if (configured.length > 1) {
    const clients = configured
      .map((item) => item.platform)
      .join(tCore('core.listSeparator', undefined, loc))
    throw new KiokuFailure(tCore('core.config.multipleProfiles', { clients }, loc))
  }

  throw new NotConfigured(tCore('core.config.notConfigured', undefined, loc))
}
