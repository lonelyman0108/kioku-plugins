// 插件目录里放着的精简 kioku 入口：只实现 kioku run（插件启用期间放在 PATH 里给 Bash 工具用）。
// 向导、接入、检查、日常记忆读写等完整命令行在 npm 包 @kioku-memory/cli

import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { detectBundledPlatform } from './config.mjs'
import { detectLocale, getLocale, normalizeLocale, resolveLocale, tCore } from './i18n.mjs'
import { parseRunArgs, run, runUsage, USAGE, UsageError } from './run.mjs'
import { plain } from './text.mjs'

export { parseRunArgs, run, runUsage, USAGE, UsageError }

const DEFAULT_BUNDLED_PLATFORM = detectBundledPlatform(
  resolve(dirname(fileURLToPath(import.meta.url)), '..'),
)

export function overviewText(locale = getLocale()) {
  return tCore('core.kioku.overview', undefined, locale)
}

function isAutoToken(value) {
  const lower = value.trim().toLowerCase()
  return lower === 'auto' || lower === 'system'
}

// 解析位于子命令前的全局语言参数（--lang / --locale），避免和 run 后的子命令参数冲突
function extractGlobalLang(argv) {
  let flag
  const rest = []
  let afterSub = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (afterSub) {
      rest.push(arg)
      continue
    }
    if (arg === '--') {
      afterSub = true
      rest.push(arg)
      continue
    }
    if (arg === '--lang' || arg === '--locale') {
      const next = argv[i + 1]
      if (next === undefined || next === '' || next.startsWith('-')) {
        return { ok: false, error: 'missing', flagName: arg }
      }
      if (!isAutoToken(next) && !normalizeLocale(next)) {
        return { ok: false, error: 'invalid', value: next }
      }
      flag = next
      i++
      continue
    }
    if (arg.startsWith('--lang=') || arg.startsWith('--locale=')) {
      const eq = arg.indexOf('=')
      const flagName = arg.slice(0, eq)
      const val = arg.slice(eq + 1)
      if (!val) return { ok: false, error: 'missing', flagName }
      if (!isAutoToken(val) && !normalizeLocale(val)) {
        return { ok: false, error: 'invalid', value: val }
      }
      flag = val
      continue
    }
    if (!arg.startsWith('-')) afterSub = true
    rest.push(arg)
  }
  return { ok: true, flag, argv: rest }
}

const FULL_CLI_COMMANDS = new Set([
  'connect',
  'disconnect',
  'uninstall',
  'migrate',
  'upgrade',
  'status',
  'login',
  'setup',
  'install',
  'doctor',
  'clean',
  'import',
  'local',
  'open',
  'search',
  'get',
  'ls',
  'add',
  'edit',
  'delete',
  'rm',
  'boot',
  'cred',
  'lang',
])

export async function main(
  argv,
  { locale, env = process.env, bundledPlatform = DEFAULT_BUNDLED_PLATFORM } = {},
) {
  const extracted = extractGlobalLang(argv)
  if (!extracted.ok) {
    const errLoc = resolveLocale(env, locale)
    const msg =
      extracted.error === 'missing'
        ? tCore('core.kioku.missingLangValue', { flag: extracted.flagName }, errLoc)
        : tCore('core.kioku.invalidLocale', { value: plain(extracted.value) }, errLoc)
    process.stderr.write(`${msg}\n`)
    return 2
  }
  const loc =
    extracted.flag !== undefined
      ? detectLocale(env, { flag: extracted.flag })
      : resolveLocale(env, locale)
  const overview = overviewText(loc)
  const [sub, ...rest] = extracted.argv
  if (sub === '-h' || sub === '--help') {
    process.stdout.write(overview)
    return 0
  }
  if (sub === 'run') return run(rest, { locale: loc, env, bundledPlatform })
  if (sub && FULL_CLI_COMMANDS.has(sub)) {
    process.stderr.write(`${tCore('core.kioku.fullCliOnly', { sub }, loc)}\n`)
    return 2
  }
  process.stderr.write(
    sub === undefined
      ? overview
      : `${tCore('core.kioku.unknownSubcommand', { sub }, loc)}\n\n${overview}`,
  )
  return 2
}
