// Hermes 这个平台的 kioku setup 与 kioku doctor。
// Hermes 的记忆提供方从这个 profile 的 .env 读 KIOKU_SERVER_URL 与 KIOKU_API_KEY，所以地址与访问密钥写在那里
// （不另放一份）；选记忆提供方、关掉内置的两份记忆文件是 config.yaml 里的三项，交给 Hermes 自己的 hermes config set 去改，
// 不自己动它的 YAML

import { stat } from 'node:fs/promises'
import { join } from 'node:path'

import { KiokuFailure, capture, keyFormatError, plain, serverUrlProblem } from './core.ts'
import { resolvePlatformCommand, userHomeOf } from './detection.ts'
import { readText, safeWrite } from './files.ts'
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
  const bin = resolvePlatformCommand('hermes', env) ?? (env.KIOKU_HERMES_BIN || 'hermes')
  const result = await capture(bin, args, env, { timeout: 30_000 })
  if (!result.found) return null
  if (!result.ok) throw new KiokuFailure(`hermes ${args.slice(0, 3).join(' ')} 没有成功`)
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
  return out.trim().split(/\r?\n/).at(-1)?.trim() ?? ''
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

function manual(out: Writer, settings: [string, string][], state: 'no-hermes' | 'failed'): void {
  out.write(
    state === 'no-hermes'
      ? '没有找到 hermes 命令，这几项要自己运行：\n'
      : 'Hermes 的配置没有改成（它的命令失败了，或者这份安装的配置是托管的），这几项要自己处理：\n',
  )
  for (const [key, value] of settings) out.write(`  hermes config set ${key} ${value || '""'}\n`)
  if (state === 'no-hermes') {
    out.write(
      '（如仅安装 Hermes 桌面端，可在桌面端设置中调整，或编辑 ~/.hermes/config.yaml 的 memory 段）\n',
    )
  }
}

async function installed(env: Env): Promise<boolean> {
  return Boolean(
    await stat(join(hermesHome(env), 'plugins', 'kioku', 'plugin.yaml')).catch(() => null),
  )
}

async function undo({ dryRun }: SetupOptions, { env, out }: SetupIo): Promise<number> {
  const file = join(hermesHome(env), '.env')
  const text = await readText(file)
  const next = withEnv(text, { [URL_KEY]: null, [API_KEY]: null })
  const changed = text !== null && next !== text
  if (changed) out.write(`${file}\n  ${URL_KEY}、${API_KEY}：去掉\n`)
  // 只在现在选的还是 kioku 时把配置改回去：之后换成了别的记忆提供方的话，不去动它
  const provider = await configValue(env, 'memory.provider')
  const ours = provider === 'kioku'
  if (ours) {
    out.write('Hermes 的配置\n')
    for (const [key, value] of RESTORED) out.write(`  ${key} → ${value || '（内置的）'}\n`)
  } else if (provider === null) {
    out.write('没有找到 hermes 命令，Hermes 的配置没有动\n')
  } else {
    out.write('Hermes 现在选的记忆提供方不是 kioku，它的配置没有动\n')
  }
  if (dryRun) {
    out.write('没有写入（--dry-run）\n')
    return 0
  }
  // .env 里有访问密钥与别的密钥，不留备份
  if (changed) await safeWrite(file, next, text, { backup: false })
  if (ours) {
    const state = await applySettings(env, RESTORED)
    if (state !== 'done') manual(out, RESTORED, state)
    else out.write('Hermes 改回用内置的记忆（两个开关都打开了；之前自己关过的要再关一次）。\n')
  }
  out.write('记忆提供方要另外卸载：hermes plugins remove kioku\n')
  return 0
}

// kioku login 申请之前、setup 动手之前先看：Hermes 的目录在不在
export async function preflightHermes({ env }: { env: Env }): Promise<void> {
  const home = hermesHome(env)
  if (!(await stat(home).catch(() => null))?.isDirectory()) {
    throw new KiokuFailure(
      `没有找到 Hermes 的目录 ${home}：先装好并运行一次 Hermes，或者用 HERMES_HOME 指明`,
    )
  }
}

export async function setupHermes(options: SetupOptions, io: SetupIo): Promise<number> {
  const { env, out } = io
  if (options.undo) return undo(options, io)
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
  if (same) out.write(`${file} 不用改\n`)
  else out.write(`${file}\n  ${URL_KEY}、${API_KEY}：写入\n`)
  out.write('Hermes 的配置\n')
  for (const [name, value] of SETTINGS) out.write(`  ${name} → ${value}\n`)
  if (options.dryRun) {
    out.write('没有写入（--dry-run）\n')
    return 0
  }
  // .env 里有访问密钥与别的密钥，不留备份；新建的只给本人读写（safeWrite 的规矩）
  if (!same) await safeWrite(file, next, text, { backup: false })
  // 访问密钥这时已经写下了：后面改 Hermes 的配置不成也不算失败，把要做的列出来
  const state = await applySettings(env, SETTINGS)
  if (state === 'done') {
    out.write('Hermes 已配好，新开会话生效。内置的 MEMORY.md、USER.md 不再读写，文件还在。\n')
  } else {
    out.write('地址与访问密钥已经写下。\n')
    manual(out, SETTINGS, state)
  }
  if (!(await installed(env)) && io.hints !== false) {
    out.write(`接下来装上记忆提供方：hermes plugins install ${SOURCE} --enable\n`)
  }
  return 0
}

export async function inspectHermes(
  { env }: { env: Env },
  { ok, warn, note }: InspectCallbacks,
): Promise<void> {
  const home = hermesHome(env)
  if (!(await readHermesConfig(env))) {
    warn(
      `${join(home, '.env')} 里没有 Kioku 的地址与访问密钥，记忆提供方不会生效：运行 kioku setup hermes`,
    )
  }
  if (await installed(env)) ok('Hermes 里装了 kioku 的记忆提供方')
  else warn(`Hermes 里没有装 kioku 的记忆提供方：hermes plugins install ${SOURCE} --enable`)

  const provider = await configValue(env, 'memory.provider')
  if (provider === null) {
    const disk = await readHermesDiskMemory(env)
    if (!disk) {
      note('没有找到 hermes 命令，无法查看它的配置：用 hermes memory status 看')
      return
    }
    note(
      `没有找到 hermes 命令，以下状态从 ${plain(disk.cfgFile)} 只读解析（也可在 Hermes 桌面端设置中调整）`,
    )
    if (disk.provider === 'kioku') ok('Hermes 选的记忆提供方是 kioku')
    else {
      warn(
        'Hermes 现在选的记忆提供方不是 kioku：运行 kioku setup hermes，或在桌面端设置 / config.yaml 调整',
      )
    }
    const builtin: string[] = []
    if (!/^false$/i.test(disk.memoryEnabled ?? '')) builtin.push('MEMORY.md')
    if (!/^false$/i.test(disk.userProfileEnabled ?? '')) builtin.push('USER.md')
    if (builtin.length) {
      warn(
        `Hermes 内置的 ${builtin.join('、')} 还开着，会和 Kioku 各记一份：运行 kioku setup hermes，或在 config.yaml 关掉`,
      )
    } else ok('Hermes 内置的记忆文件已停用')
    note('只在本机的会话里生效；消息网关来的会话里不注入、不上报、不给工具')
    return
  }
  const flags: [string | null | undefined, string][] = [
    [await configValue(env, 'memory.memory_enabled'), 'MEMORY.md'],
    [await configValue(env, 'memory.user_profile_enabled'), 'USER.md'],
  ]
  // 没读出来的不下结论
  if (provider === undefined || flags.some(([value]) => value === undefined)) {
    warn('Hermes 的配置没有读出来（hermes config get 失败了）：用 hermes memory status 看')
    return
  }
  if (provider === 'kioku') ok('Hermes 选的记忆提供方是 kioku')
  else warn(`Hermes 现在选的记忆提供方不是 kioku：运行 kioku setup hermes`)
  const builtin = flags
    .filter(([value]) => value && /^true$/i.test(value))
    .map(([, label]) => label)
  if (builtin.length) {
    warn(
      `Hermes 内置的 ${builtin.join('、')} 还开着，会和 Kioku 各记一份：运行 kioku setup hermes 关掉`,
    )
  } else ok('Hermes 内置的记忆文件已停用')
  note('只在本机的会话里生效；消息网关来的会话里不注入、不上报、不给工具')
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
