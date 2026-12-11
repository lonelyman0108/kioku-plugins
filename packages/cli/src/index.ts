// @kioku-memory/cli 的统一入口：交互式控制台面板与各个子命令分发

import { clean, getCleanUsage } from './clean.ts'
import {
  credCommand,
  credLsCommand,
  credSetCommand,
  getCredLsUsage,
  getCredSetUsage,
  getCredUsage,
} from './commands/cred.ts'
import { getLangUsage, langCommand } from './commands/lang.ts'
import {
  connectCommand,
  disconnectCommand,
  getConnectUsage,
  getDisconnectUsage,
  getLocalUsage,
  getOpenUsage,
  getUninstallUsage,
  getUpgradeUsage,
  localCommand,
  openCommand,
  uninstallCommand,
  upgradeCommand,
} from './commands/manage.ts'
import {
  addCommand,
  bootCommand,
  deleteCommand,
  editCommand,
  getAddUsage,
  getBootUsage,
  getCommand,
  getDeleteUsage,
  getEditUsage,
  getGetUsage,
  getLsUsage,
  getSearchUsage,
  lsCommand,
  searchCommand,
} from './commands/memory.ts'
import { getMigrateUsage, migrateCommand } from './commands/migrate.ts'
import { getStatusUsage, statusCommand } from './commands/status.ts'
import { KiokuFailure, plain, run, UsageError } from './core.ts'
import { doctor, getDoctorUsage } from './doctor.ts'
import {
  detectLocale,
  getLocale,
  initLocale,
  normalizeLocale,
  resolveCliLocale,
  setLocale,
  tFor,
  type Locale,
} from './i18n/index.ts'
import { resolveIdentity } from './identity.ts'
import { getImportUsage, importMemories } from './import.ts'
import { getInstallUsage, install } from './install.ts'
import { getLoginUsage, login } from './login.ts'
import { loadPrompts, nodeSupported } from './prompts.ts'
import { getSetupUsage, setup } from './setup.ts'
import type { Env, Reader, Writer } from './types.ts'
import { runTui } from './ui/tui.ts'
import { CLI_VERSION } from './version.ts'
import { barOut, wizard } from './wizard.ts'

export { RUN_USAGE as USAGE, UsageError, parseRunArgs, run } from './core.ts'

export function getOverview(locale: Locale = getLocale()): string {
  return tFor(locale)('common.index.overview')
}

export const OVERVIEW = getOverview('zh-CN')

const VALUE_FLAGS = new Set([
  '--title',
  '--content',
  '--query',
  '--disclosure',
  '--path',
  '--platform',
  '--platforms',
  '--server-url',
  '--topic',
  '--env',
  '--realm',
  '--project',
  '--runtime',
  '--group-by',
  '--mode',
  '--limit',
  '--offset',
  '--dir',
  '--from',
  '--valid-to',
  '--expected-version',
  '--delete-text',
  '--append',
  '--change-summary',
  '--boot-mode',
  '--budget',
  '--episode-limit',
  '--device-key',
  '--kind',
  '--label',
  '--desc',
  '--primary',
  '--tag',
  '--field',
  '-f',
  '--plain-field',
  '--secret-field',
  '--field-stdin',
  '--remove-field',
  '--tail',
  '--lines',
  '--tool',
  '--purpose',
  '-e',
  '-n',
  '-t',
  '-c',
  '-m',
  '-p',
  '-l',
])

const TWO_VALUE_FLAGS = new Set(['--replace', '--insert-under'])

function isAutoLangToken(value: string): boolean {
  const lower = value.trim().toLowerCase()
  return lower === 'auto' || lower === 'system'
}

export type GlobalLangExtraction =
  | { ok: true; argv: string[]; flag?: string }
  | { ok: false; error: 'missing'; flagName: string }
  | { ok: false; error: 'invalid'; flagName: string; value: string }

// 在子命令分发前提取全局 --lang / --locale，遇到 -- 即停止，不触碰传递给子命令或外部命令的参数
export function extractGlobalLangFlag(argv: string[]): GlobalLangExtraction {
  const rest: string[] = []
  let flag: string | undefined

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--') {
      rest.push(...argv.slice(i))
      break
    }
    if (arg === '--lang' || arg === '--locale') {
      if (i + 1 >= argv.length) return { ok: false, error: 'missing', flagName: arg }
      const value = argv[++i]
      if (!value || (!isAutoLangToken(value) && !normalizeLocale(value))) {
        return { ok: false, error: 'invalid', flagName: arg, value }
      }
      flag = value
      continue
    }
    if (arg.startsWith('--lang=') || arg.startsWith('--locale=')) {
      const eq = arg.indexOf('=')
      const flagName = arg.slice(0, eq)
      const value = arg.slice(eq + 1)
      if (!value) return { ok: false, error: 'missing', flagName }
      if (!isAutoLangToken(value) && !normalizeLocale(value)) {
        return { ok: false, error: 'invalid', flagName, value }
      }
      flag = value
      continue
    }
    rest.push(arg)
    if (TWO_VALUE_FLAGS.has(arg)) {
      if (i + 1 < argv.length) rest.push(argv[++i])
      if (i + 1 < argv.length) rest.push(argv[++i])
    } else if (VALUE_FLAGS.has(arg) && i + 1 < argv.length) {
      rest.push(argv[++i])
    }
  }

  return { ok: true, argv: rest, ...(flag !== undefined ? { flag } : {}) }
}

function wantsHelp(argv: string[]): boolean {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--') return false
    if (arg === '-h' || arg === '--help') return true
    if (TWO_VALUE_FLAGS.has(arg)) i += 2
    else if (VALUE_FLAGS.has(arg)) i++
  }
  return false
}

async function startWizard({
  env = process.env,
  out = process.stdout,
  err = process.stderr,
  stdin = process.stdin,
  locale = resolveCliLocale(env),
}: {
  env?: Env
  out?: Writer & { isTTY?: boolean; columns?: number }
  err?: Writer
  stdin?: Reader
  locale?: Locale
} = {}): Promise<number> {
  const tr = tFor(locale)
  const overview = getOverview(locale)
  const noWizard = `${tr('commands.noWizard')}\n`
  if (!nodeSupported()) {
    err.write(`${overview}\n${noWizard}`)
    return 2
  }
  if (env.TERM === 'dumb') {
    const ui = await loadPrompts({ input: stdin, output: out, env, locale })
    if (!ui) {
      err.write(`${overview}\n${noWizard}`)
      return 2
    }
    return wizard({ ui, env, cwd: process.cwd(), out: barOut(out), locale })
  }
  return runTui({ env, cwd: process.cwd(), stdin, out, locale })
}

// 说明类的子命令：参数写错时打印原因与说明，以 2 退出；别的失败原因写到标准错误
async function guarded(
  name: string,
  usage: string,
  fn: (argv: string[]) => Promise<number>,
  argv: string[],
  locale: Locale,
  { out, err }: { out: Writer; err: Writer },
): Promise<number> {
  const tr = tFor(locale)
  if (wantsHelp(argv)) {
    out.write(usage)
    return 0
  }
  try {
    return await fn(argv)
  } catch (errValue) {
    if (errValue instanceof UsageError) {
      err.write(
        `${tr('common.subcommandErrorPrefix', { name, message: errValue.message })}\n\n${usage}`,
      )
      return 2
    }
    if (errValue instanceof KiokuFailure) {
      err.write(`${tr('common.subcommandErrorPrefix', { name, message: errValue.message })}\n`)
      return 2
    }
    throw errValue
  }
}

export async function main(
  argv: string[],
  {
    interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY),
    wizard: customWizard,
    env = process.env,
    out = process.stdout,
    err = process.stderr,
    stdin = process.stdin,
  }: {
    interactive?: boolean
    wizard?: () => Promise<number>
    env?: Env
    out?: Writer & { isTTY?: boolean; columns?: number }
    err?: Writer
    stdin?: Reader
  } = {},
): Promise<number> {
  const extracted = extractGlobalLangFlag(argv)
  if (!extracted.ok) {
    const baseLocale = resolveCliLocale(env)
    const baseTr = tFor(baseLocale)
    const problem =
      extracted.error === 'missing'
        ? baseTr('common.missingLangValue', { flag: extracted.flagName })
        : baseTr('common.invalidLocale', { value: plain(extracted.value) })
    err.write(`${baseTr('common.errorPrefix', { message: problem })}\n`)
    return 2
  }

  const prevLocale = getLocale()
  const baselineLocale = detectLocale(process.env)
  const locale = initLocale(
    env,
    extracted.flag !== undefined ? { flag: extracted.flag } : undefined,
  )
  const tr = tFor(locale)
  const effectiveEnv: Env = extracted.flag !== undefined ? { ...env, KIOKU_LANG: locale } : env
  const io = { out, err }

  try {
    const [sub, ...rest] = extracted.argv
    if (sub === undefined && interactive) {
      return customWizard
        ? await customWizard()
        : await startWizard({ env, out, err, stdin, locale })
    }
    if (sub === '-h' || sub === '--help') {
      out.write(getOverview(locale))
      return 0
    }
    if (sub === '-v' || sub === '--version') {
      out.write(`${CLI_VERSION}\n`)
      return 0
    }
    if (sub === 'lang') {
      return await guarded(
        'lang',
        getLangUsage(locale),
        (a) => langCommand(a, { env, out, stdin, flag: extracted.flag }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'run') {
      return await run(rest, {
        locale,
        env: effectiveEnv,
        out,
        err,
        resolveTarget: async ({ platform, env: runEnv }) => {
          const resolved = await resolveIdentity({
            platform,
            env: runEnv,
            stdin,
            out,
          })
          return resolved.config
        },
      })
    }
    if (sub === 'cred') {
      if (rest[0] === 'ls') {
        return await guarded(
          'cred ls',
          getCredLsUsage(locale),
          (a) => credLsCommand(a, { env: effectiveEnv, out, stdin }),
          rest.slice(1),
          locale,
          io,
        )
      }
      if (rest[0] === 'set') {
        return await guarded(
          'cred set',
          getCredSetUsage(locale),
          (a) => credSetCommand(a, { env: effectiveEnv, out, err, stdin }),
          rest.slice(1),
          locale,
          io,
        )
      }
      return await guarded(
        'cred',
        getCredUsage(locale),
        (a) => credCommand(a, { env: effectiveEnv, out, err, stdin }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'search') {
      return await guarded(
        'search',
        getSearchUsage(locale),
        (a) => searchCommand(a, { env: effectiveEnv, out, stdin }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'get') {
      return await guarded(
        'get',
        getGetUsage(locale),
        (a) => getCommand(a, { env: effectiveEnv, out, stdin }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'ls') {
      return await guarded(
        'ls',
        getLsUsage(locale),
        (a) => lsCommand(a, { env: effectiveEnv, out, stdin }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'add') {
      return await guarded(
        'add',
        getAddUsage(locale),
        (a) => addCommand(a, { env: effectiveEnv, out, stdin }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'edit') {
      return await guarded(
        'edit',
        getEditUsage(locale),
        (a) => editCommand(a, { env: effectiveEnv, out, stdin }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'delete' || sub === 'rm') {
      return await guarded(
        sub,
        getDeleteUsage(locale),
        (a) => deleteCommand(a, { env: effectiveEnv, out, stdin }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'boot') {
      return await guarded(
        'boot',
        getBootUsage(locale),
        (a) => bootCommand(a, { env: effectiveEnv, out, stdin }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'status') {
      return await guarded(
        'status',
        getStatusUsage(locale),
        (a) => statusCommand(a, { env: effectiveEnv, out }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'connect') {
      return await guarded(
        'connect',
        getConnectUsage(locale),
        (a) => connectCommand(a, { env: effectiveEnv, out, stdin }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'disconnect') {
      return await guarded(
        'disconnect',
        getDisconnectUsage(locale),
        (a) => disconnectCommand(a, { env: effectiveEnv, out, stdin }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'uninstall') {
      return await guarded(
        'uninstall',
        getUninstallUsage(locale),
        (a) => uninstallCommand(a, { env: effectiveEnv, out, stdin }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'upgrade') {
      return await guarded(
        'upgrade',
        getUpgradeUsage(locale),
        (a) => upgradeCommand(a, { env: effectiveEnv, out }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'migrate') {
      return await guarded(
        'migrate',
        getMigrateUsage(locale),
        (a) => migrateCommand(a, { env: effectiveEnv, out, stdin }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'local') {
      return await guarded(
        'local',
        getLocalUsage(locale),
        (a) => localCommand(a, { env: effectiveEnv, out }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'open') {
      return await guarded(
        'open',
        getOpenUsage(locale),
        (a) => openCommand(a, { env: effectiveEnv, out }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'login') {
      return await guarded(
        'login',
        getLoginUsage(locale),
        (a) => login(a, { env: effectiveEnv, out, stdin }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'setup') {
      return await guarded(
        'setup',
        getSetupUsage(locale),
        (a) => setup(a, { env: effectiveEnv, out, stdin }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'install') {
      return await guarded(
        'install',
        getInstallUsage(locale),
        (a) => install(a, { env: effectiveEnv, out, stdin }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'doctor') {
      return await guarded(
        'doctor',
        getDoctorUsage(locale),
        (a) => doctor(a, { env: effectiveEnv, out }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'clean') {
      return await guarded(
        'clean',
        getCleanUsage(locale),
        (a) => clean(a, { env: effectiveEnv, out, stdin }),
        rest,
        locale,
        io,
      )
    }
    if (sub === 'import') {
      return await guarded(
        'import',
        getImportUsage(locale),
        (a) => importMemories(a, { env: effectiveEnv, out, stdin }),
        rest,
        locale,
        io,
      )
    }
    const overview = getOverview(locale)
    err.write(
      sub === undefined ? overview : `${tr('common.unknownSubcommand', { sub })}\n\n${overview}`,
    )
    return 2
  } finally {
    setLocale(prevLocale !== baselineLocale ? prevLocale : null)
  }
}
