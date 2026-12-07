// Hermes 这个平台的 kioku setup 与 kioku doctor。
// Hermes 的记忆提供方从这个 profile 的 .env 读 KIOKU_SERVER_URL 与 KIOKU_API_KEY，所以地址与访问密钥写在那里
// （不另放一份）；选记忆提供方、关掉内置的两份记忆文件是 config.yaml 里的三项，交给 Hermes 自己的 hermes config set 去改，
// 不自己动它的 YAML

import { stat } from 'node:fs/promises'
import { join } from 'node:path'

import { KiokuFailure, capture, keyFormatError, plain, serverUrlProblem } from './core.ts'
import { resolvePlatformCommand, userHomeOf } from './detection.ts'
import { readText, safeWrite } from './files.ts'
import { resolveCliLocale, tFor } from './i18n/index.ts'
import { clearDefaultPlatformIf } from './identity.ts'
import {
  clearPlatformSetupState,
  readPlatformSetupState,
  recordSetupFile,
  recordSetupValue,
  removeFileIfCreatedAndEmpty,
} from './setupState.ts'
import { resolveTarget } from './target.ts'
import type {
  Env,
  InspectCallbacks,
  PlatformStatus,
  SavedProfile,
  SetupIo,
  SetupOptions,
  Writer,
} from './types.ts'

const SOURCE = 'lonelyman0108/kioku-plugins/plugins/hermes'
// 要 Hermes 改的三项：选 Kioku，关掉内置的 MEMORY.md 与 USER.md（不关的话两边各记一份）
const SETTINGS: [string, string][] = [
  ['memory.provider', 'kioku'],
  ['memory.memory_enabled', 'false'],
  ['memory.user_profile_enabled', 'false'],
]
const RESTORED: [string, string][] = [
  ['memory.provider', ''],
  ['memory.memory_enabled', 'true'],
  ['memory.user_profile_enabled', 'true'],
]
const URL_KEY = 'KIOKU_SERVER_URL'
const API_KEY = 'KIOKU_API_KEY'

export function hermesHome(env: Env): string {
  return env.HERMES_HOME || join(userHomeOf(env), '.hermes')
}

// .env 里的一行「名字=值」。值两边成对的引号去掉；没加引号的值后面的「 # 注释」不算值。不是这种行时为 null
function envLine(line: string): { name: string; value: string } | null {
  const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line)
  if (!match) return null
  const quoted = /^(["'])(.*)\1(?:\s+#.*)?$/.exec(match[2])
  const value = quoted ? quoted[2] : match[2].replace(/\s+#.*$/, '')
  return { name: match[1], value }
}

// .env 里现在写的地址与访问密钥（同名的写了几行时以最后一行为准，和 Hermes 读它的方式一致）；
// 没有、不完整、格式不对时为 null
export async function readHermesConfig(env: Env): Promise<SavedProfile | null> {
  const file = join(hermesHome(env), '.env')
  const text = await readText(file)
  const values: Record<string, string> = {}
  for (const line of (text ?? '').split(/\r?\n/)) {
    const pair = envLine(line)
    if (pair) values[pair.name] = pair.value
  }
  const url = (values[URL_KEY] ?? '').trim().replace(/\/+$/, '')
  const key = (values[API_KEY] ?? '').trim()
  if (!url || !key || serverUrlProblem(url) || keyFormatError(key)) return null
  return { url, key, file }
}

// 把这几项写进 .env 的全文：同名的行只留一处（换成新值），没有的加在最后；values 里为 null 的全都去掉。
// 别的行不动；没有要改的时候原样返回，不顺手整理空行与换行符
export function withEnv(text: string | null, values: Record<string, string | null>): string {
  const eol = text?.includes('\r\n') ? '\r\n' : '\n'
  const written = new Set<string>()
  let touched = false
  const lines: string[] = []
  for (const line of text ? text.split(/\r?\n/) : []) {
    const pair = envLine(line)
    if (!pair || !Object.hasOwn(values, pair.name)) {
      lines.push(line)
      continue
    }
    const wanted = values[pair.name]
    // 同名的第二行起、要去掉的：都不留（留着的话 Hermes 读到的是最后那一行的旧值）
    if (wanted === null || written.has(pair.name)) {
      touched = true
      continue
    }
    written.add(pair.name)
    const next = `${pair.name}=${wanted}`
    if (next !== line) touched = true
    lines.push(next)
  }
  const missing = Object.entries(values).filter(
    ([name, value]) => value !== null && !written.has(name),
  ) as [string, string][]
  if (!touched && !missing.length) return text ?? ''
  while (lines.length && lines.at(-1) === '') lines.pop()
  for (const [name, value] of missing) lines.push(`${name}=${value}`)
  return lines.length ? `${lines.join(eol)}${eol}` : ''
}

// 调 hermes 命令。找不到这个命令时返回 null；失败（含超时）时抛 KiokuFailure（不带输出：里面可能有别的配置）
async function hermes(env: Env, args: string[]): Promise<string | null> {
  const t = tFor(resolveCliLocale(env))
  const bin = resolvePlatformCommand('hermes', env) ?? (env.KIOKU_HERMES_BIN || 'hermes')
  const result = await capture(bin, args, env, { timeout: 30_000 })
  if (!result.found) return null
  if (!result.ok) {
    throw new KiokuFailure(t('adapters.hermes.commandFailed', { args: args.slice(0, 3).join(' ') }))
  }
  return result.stdout
}

// 读 Hermes 的一项配置：null 是没有 hermes 命令，undefined 是没读出来（命令失败），否则是值（没设时是空字符串）
async function configValue(env: Env, key: string): Promise<string | null | undefined> {
  let out: string | null
  try {
    out = await hermes(env, ['config', 'get', key])
  } catch {
    return undefined
  }
  if (out === null) return null
  return (
    out
      .replace(/\r?\n$/, '')
      .split(/\r?\n/)
      .at(-1)
      ?.trim() ?? ''
  )
}

const sameValue = (a: string, b: string) => String(a).toLowerCase() === String(b).toLowerCase()

// 逐项让 Hermes 改配置，改完读回来核对（托管的安装里 config set 不生效却照样成功退出）。
// 返回 'done'、'no-hermes'（没有这个命令）或 'failed'（命令失败或没改成）。不抛错：
// 调用方这时多半已经把访问密钥写下了，不能让这里的失败看起来像什么都没写
async function applySettings(
  env: Env,
  settings: [string, string][],
): Promise<'done' | 'no-hermes' | 'failed'> {
  try {
    for (const [key, value] of settings) {
      if ((await hermes(env, ['config', 'set', key, value])) === null) return 'no-hermes'
    }
    for (const [key, value] of settings) {
      const now = await configValue(env, key)
      if (now === null || now === undefined || !sameValue(now, value)) return 'failed'
    }
    return 'done'
  } catch {
    return 'failed'
  }
}

function parseYamlScalar(raw: string): string {
  const trimmed = raw.trim()
  const quoted = /^(["'])(.*)\1(?:\s+#.*)?$/.exec(trimmed)
  if (quoted) return quoted[2]
  return trimmed.replace(/\s+#.*$/, '').trim()
}

interface HermesDiskMemory {
  provider: string
  memoryEnabled: string | undefined
  userProfileEnabled: string | undefined
  cfgFile: string
}

// 没有 hermes 命令时只读回退解析 ~/.hermes/config.yaml 的 memory 段，避免纯桌面端全部无法判断
async function readHermesDiskMemory(env: Env): Promise<HermesDiskMemory | null> {
  const cfgFile = join(hermesHome(env), 'config.yaml')
  const text = await readText(cfgFile).catch(() => null)
  if (text === null) return null
  let inMemory = false
  let blockIndent: number | null = null
  let provider = ''
  let memoryEnabled: string | undefined
  let userProfileEnabled: string | undefined
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue
    const indent = line.length - line.trimStart().length
    const trimmed = line.trim()
    if (!inMemory) {
      if (indent === 0 && /^memory\s*:\s*(?:#.*)?$/.test(trimmed)) {
        inMemory = true
      }
      continue
    }
    if (indent === 0) break
    if (blockIndent === null) blockIndent = indent
    if (indent !== blockIndent) continue
    const match = /^([A-Za-z0-9_]+)\s*:\s*(.*)$/.exec(trimmed)
    if (!match) continue
    const [, key, rawVal] = match
    const val = parseYamlScalar(rawVal)
    if (key === 'provider') provider = val
    else if (key === 'memory_enabled') memoryEnabled = val
    else if (key === 'user_profile_enabled') userProfileEnabled = val
  }
  if (!inMemory) return null
  return { provider, memoryEnabled, userProfileEnabled, cfgFile }
}

function manual(
  out: Writer,
  settings: [string, string][],
  state: 'no-hermes' | 'failed',
  t: ReturnType<typeof tFor>,
): void {
  out.write(
    `${state === 'no-hermes' ? t('adapters.hermes.manualNoBin') : t('adapters.hermes.manualFailed')}\n`,
  )
  for (const [key, value] of settings) out.write(`  hermes config set ${key} ${value || '""'}\n`)
  if (state === 'no-hermes') {
    out.write(`${t('adapters.hermes.manualDesktopHint')}\n`)
  }
}

async function installed(env: Env): Promise<boolean> {
  return Boolean(
    await stat(join(hermesHome(env), 'plugins', 'kioku', 'plugin.yaml')).catch(() => null),
  )
}

async function buildHermesRestorePlan(
  env: Env,
): Promise<{ items: [string, string][]; exact: boolean }> {
  const setupState = await readPlatformSetupState('hermes', env)
  const hasRecorded = SETTINGS.some(([key]) => Object.hasOwn(setupState.values, key))
  if (!hasRecorded) return { items: RESTORED, exact: false }

  const items: [string, string][] = []
  let differedFromDefault = false
  for (const [key, defaultVal] of RESTORED) {
    const rec = setupState.values[key]
    if (!rec) {
      items.push([key, defaultVal])
      continue
    }
    if (key === 'memory.provider') {
      const prev = typeof rec.before === 'string' ? rec.before.trim() : ''
      const validProvider = /^[A-Za-z0-9._-]+$/.test(prev)
      const target = rec.existed && validProvider && prev !== 'kioku' ? prev : ''
      if (target !== defaultVal) differedFromDefault = true
      items.push([key, target])
      continue
    }
    const current = await configValue(env, key)
    if (
      current !== null &&
      current !== undefined &&
      current !== '' &&
      !sameValue(current, String(rec.written))
    ) {
      // 用户后续手动修改过该开关，保持现状
      differedFromDefault = true
      continue
    }
    const prev = typeof rec.before === 'string' ? rec.before.trim() : ''
    const target = rec.existed && sameValue(prev, 'false') ? 'false' : 'true'
    if (target !== defaultVal) differedFromDefault = true
    items.push([key, target])
  }
  return { items, exact: differedFromDefault }
}

async function undo({ dryRun }: SetupOptions, { env, out }: SetupIo): Promise<number> {
  const t = tFor(resolveCliLocale(env))
  const file = join(hermesHome(env), '.env')
  const text = await readText(file)
  const next = withEnv(text, { [URL_KEY]: null, [API_KEY]: null })
  const changed = text !== null && next !== text
  if (changed) {
    out.write(
      `${t('adapters.hermes.undoRemoveEnvKeys', { file, urlKey: URL_KEY, apiKey: API_KEY })}\n`,
    )
  }
  // 只在现在选的还是 kioku 时把配置改回去：之后换成了别的记忆提供方的话，不去动它
  const provider = await configValue(env, 'memory.provider')
  const ours = provider === 'kioku'
  const restorePlan = ours ? await buildHermesRestorePlan(env) : null
  if (ours && restorePlan) {
    out.write(`${t('adapters.hermes.configSectionHeader')}\n`)
    for (const [key, value] of restorePlan.items) {
      out.write(`  ${key} → ${value || t('adapters.hermes.builtinPlaceholder')}\n`)
    }
  } else if (provider === null) {
    out.write(`${t('adapters.hermes.undoNoBin')}\n`)
  } else {
    out.write(`${t('adapters.hermes.undoOtherProvider')}\n`)
  }
  if (dryRun) {
    out.write(`${t('adapters.common.dryRunNoWrite')}\n`)
    return 0
  }
  // .env 里有访问密钥与别的密钥，不留备份
  if (changed) await safeWrite(file, next, text, { backup: false })
  if (await removeFileIfCreatedAndEmpty('hermes', file, 'text', env)) {
    out.write(`${t('adapters.common.emptyFileRemoved', { file })}\n`)
  }
  if (ours && restorePlan) {
    const state = await applySettings(env, restorePlan.items)
    if (state !== 'done') manual(out, restorePlan.items, state, t)
    else {
      out.write(
        `${t(restorePlan.exact ? 'adapters.hermes.undoRestoredExact' : 'adapters.hermes.undoRestored')}\n`,
      )
    }
  }
  await clearPlatformSetupState('hermes', env).catch(() => {})
  await clearDefaultPlatformIf('hermes', env).catch(() => {})
  out.write(`${t('adapters.hermes.undoUninstallHint')}\n`)
  return 0
}

// kioku login 申请之前、setup 动手之前先看：Hermes 的目录在不在
export async function preflightHermes({ env }: { env: Env }): Promise<void> {
  const t = tFor(resolveCliLocale(env))
  const home = hermesHome(env)
  if (!(await stat(home).catch(() => null))?.isDirectory()) {
    throw new KiokuFailure(t('adapters.hermes.homeMissing', { home }))
  }
}

export async function setupHermes(options: SetupOptions, io: SetupIo): Promise<number> {
  const { env, out } = io
  if (options.undo) return undo(options, io)
  const t = tFor(resolveCliLocale(env))
  const home = hermesHome(env)
  await preflightHermes({ env })
  const { url, key, saved } = await resolveTarget({ id: 'hermes', name: 'Hermes' }, options, {
    ...io,
    readSaved: () => readHermesConfig(env),
  })
  const file = join(home, '.env')
  const text = await readText(file)
  const next = withEnv(text, { [URL_KEY]: url, [API_KEY]: key })
  // 同名的行写了几处时，哪怕最后生效的值是对的也要收拾成一处
  const same = Boolean(saved && saved.url === url && saved.key === key) && next === (text ?? '')
  if (same) out.write(`${t('adapters.common.fileNoChange', { file })}\n`)
  else
    out.write(`${t('adapters.hermes.writeEnvKeys', { file, urlKey: URL_KEY, apiKey: API_KEY })}\n`)
  out.write(`${t('adapters.hermes.configSectionHeader')}\n`)
  for (const [name, value] of SETTINGS) out.write(`  ${name} → ${value}\n`)
  if (options.dryRun) {
    out.write(`${t('adapters.common.dryRunNoWrite')}\n`)
    return 0
  }
  // .env 里有访问密钥与别的密钥，不留备份；新建的只给本人读写（safeWrite 的规矩）
  if (!same) {
    await safeWrite(file, next, text, { backup: false })
    await recordSetupFile('hermes', file, text !== null, env).catch(() => {})
  }
  // 访问密钥这时已经写下了：先读取旧值供撤销还原，后面改 Hermes 的配置不成也不算失败，把要做的列出来
  const prevValues: Array<[string, string, string]> = []
  const prevProvider = await configValue(env, 'memory.provider')
  if (prevProvider !== null && prevProvider !== undefined) {
    prevValues.push(['memory.provider', prevProvider, 'kioku'])
    for (const [key, written] of SETTINGS.slice(1)) {
      const prev = await configValue(env, key)
      if (prev !== null && prev !== undefined) prevValues.push([key, prev, written])
    }
  }
  const state = prevProvider === null ? 'no-hermes' : await applySettings(env, SETTINGS)
  if (state === 'done') {
    for (const [key, before, written] of prevValues) {
      await recordSetupValue('hermes', key, { existed: before !== '', before, written }, env).catch(
        () => {},
      )
    }
    out.write(`${t('adapters.hermes.setupDone')}\n`)
  } else {
    out.write(`${t('adapters.common.credentialsWritten')}\n`)
    manual(out, SETTINGS, state, t)
  }
  if (!(await installed(env)) && io.hints !== false) {
    out.write(`${t('adapters.hermes.installProviderHint', { source: SOURCE })}\n`)
  }
  return 0
}

export async function inspectHermes(
  { env }: { env: Env },
  { ok, warn, note }: InspectCallbacks,
): Promise<void> {
  const t = tFor(resolveCliLocale(env))
  const sep = t('adapters.common.listSeparator')
  const home = hermesHome(env)
  if (!(await readHermesConfig(env))) {
    warn(t('adapters.hermes.inspect.missingConfig', { file: join(home, '.env') }))
  }
  if (await installed(env)) ok(t('adapters.hermes.inspect.providerInstalled'))
  else warn(t('adapters.hermes.inspect.providerMissing', { source: SOURCE }))

  const provider = await configValue(env, 'memory.provider')
  if (provider === null) {
    const disk = await readHermesDiskMemory(env)
    if (!disk) {
      note(t('adapters.hermes.inspect.noBin'))
      return
    }
    note(t('adapters.hermes.inspect.noBinReadonly', { file: plain(disk.cfgFile) }))
    if (disk.provider === 'kioku') ok(t('adapters.hermes.inspect.providerSelected'))
    else warn(t('adapters.hermes.inspect.providerNotSelectedDisk'))
    const builtin: string[] = []
    if (!/^false$/i.test(disk.memoryEnabled ?? '')) builtin.push('MEMORY.md')
    if (!/^false$/i.test(disk.userProfileEnabled ?? '')) builtin.push('USER.md')
    if (builtin.length) {
      warn(t('adapters.hermes.inspect.builtinOnDisk', { files: builtin.join(sep) }))
    } else ok(t('adapters.hermes.inspect.builtinOff'))
    note(t('adapters.hermes.inspect.localOnlyNote'))
    return
  }
  const flags: [string | null | undefined, string][] = [
    [await configValue(env, 'memory.memory_enabled'), 'MEMORY.md'],
    [await configValue(env, 'memory.user_profile_enabled'), 'USER.md'],
  ]
  // 没读出来的不下结论
  if (provider === undefined || flags.some(([value]) => value === undefined)) {
    warn(t('adapters.hermes.inspect.configReadFailed'))
    return
  }
  if (provider === 'kioku') ok(t('adapters.hermes.inspect.providerSelected'))
  else warn(t('adapters.hermes.inspect.providerNotSelected'))
  const builtin = flags
    .filter(([value]) => value && /^true$/i.test(value))
    .map(([, label]) => label)
  if (builtin.length) {
    warn(t('adapters.hermes.inspect.builtinOn', { files: builtin.join(sep) }))
  } else ok(t('adapters.hermes.inspect.builtinOff'))
  note(t('adapters.hermes.inspect.localOnlyNote'))
}

// 给向导的面板：记忆提供方装没装；自带的记忆停没停（选的是 kioku、内置的两份都关了才算停了；
// 没有 hermes 命令时回退只读解析 config.yaml，均无或命令失败时为 null）
export async function statusHermes({ env }: { env: Env }): Promise<PlatformStatus> {
  const plugin = await installed(env)
  const provider = await configValue(env, 'memory.provider')
  if (provider === undefined) return { plugin, memory: null }
  if (provider === null) {
    const disk = await readHermesDiskMemory(env)
    if (!disk) return { plugin, memory: null }
    const off =
      disk.provider === 'kioku' &&
      /^false$/i.test(disk.memoryEnabled ?? '') &&
      /^false$/i.test(disk.userProfileEnabled ?? '')
    return { plugin, memory: off ? 'off' : 'on' }
  }
  const flags = [
    await configValue(env, 'memory.memory_enabled'),
    await configValue(env, 'memory.user_profile_enabled'),
  ]
  if (flags.some((value) => value === null || value === undefined)) return { plugin, memory: null }
  const off =
    provider === 'kioku' &&
    flags.every((value) => value !== null && value !== undefined && !/^true$/i.test(value))
  return { plugin, memory: off ? 'off' : 'on' }
}
