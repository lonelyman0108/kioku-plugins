// 插件目录里放着的精简 kioku 入口：只实现 kioku run（插件启用期间放在 PATH 里给 Bash 工具用）。
// 向导、接入、检查、日常记忆读写等完整命令行在 npm 包 @kioku-memory/cli

import { getLocale, resolveLocale, tCore } from './i18n.mjs'
import { parseRunArgs, run, runUsage, USAGE, UsageError } from './run.mjs'

export { parseRunArgs, run, runUsage, USAGE, UsageError }

export function overviewText(locale = getLocale()) {
  return tCore('core.kioku.overview', undefined, locale)
}

const FULL_CLI_COMMANDS = new Set([
  'connect',
  'disconnect',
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

export async function main(argv, { locale } = {}) {
  const loc = resolveLocale(process.env, locale)
  const overview = overviewText(loc)
  const [sub, ...rest] = argv
  if (sub === '-h' || sub === '--help') {
    process.stdout.write(overview)
    return 0
  }
  if (sub === 'run') return run(rest, { locale: loc })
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
