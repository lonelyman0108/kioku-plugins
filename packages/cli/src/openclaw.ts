// OpenClaw 这个平台的 kioku setup 与 kioku doctor。
// 插件读本机文件里的服务地址与访问密钥（不放进 OpenClaw 的配置：那份配置会被 openclaw config get 打印出来）；
// OpenClaw 自己的两项（记忆槽位、允许插件读对话）交给它的 openclaw config set 去改，不自己动它的配置文件

import { stat } from 'node:fs/promises'
import { join } from 'node:path'

import {
  KiokuFailure,
  capture,
  listTools,
  plain,
  profileFile,
  readProfile,
  removeProfile,
  removeToolCache,
  writeProfile,
  writeToolCache,
} from './core.ts'
import { resolvePlatformCommand, userHomeOf } from './detection.ts'
import { readSettings } from './files.ts'
import { resolveTarget } from './target.ts'
import type {
  Env,
  InspectCallbacks,
  PlatformStatus,
  SetupIo,
  SetupOptions,
  Writer,
} from './types.ts'

const PLUGIN = 'kioku'
const SOURCE = 'npm:@kioku-memory/openclaw'
// 允许插件读对话：第三方插件默认无法获取每轮的输入与回复，召回与会话摘要都要它
const ACCESS = `plugins.entries.${PLUGIN}.hooks.allowConversationAccess`
const SLOT = 'plugins.slots.memory'
// OpenClaw 自带的记忆插件，还原时选回它
const BUILTIN = 'memory-core'

// 命令以失败退出：output 是它打印的内容，只用来认是哪种失败，不打印（里面可能有别的配置）
class CommandFailed extends KiokuFailure {
  output: string
  constructor(args: string[], output: string) {
    super(`openclaw ${args.slice(0, 3).join(' ')} 没有成功`)
    this.output = output
  }
}

export function openclawHome(env: Env): string {
  return join(env.OPENCLAW_HOME || userHomeOf(env), '.openclaw')
}

// 调 openclaw 命令。找不到这个命令时返回 null；失败（含超时）时抛 CommandFailed
async function openclaw(env: Env, args: string[]): Promise<string | null> {
  const bin = resolvePlatformCommand('openclaw', env) ?? (env.KIOKU_OPENCLAW_BIN || 'openclaw')
  const result = await capture(bin, args, env, {
    timeout: 60_000,
  })
  if (!result.found) return null
  if (!result.ok) throw new CommandFailed(args, result.output)
  return result.stdout
}

// 读 OpenClaw 的一项配置：null 是没有 openclaw 命令，undefined 是没读出来，否则是值（没设时是空字符串）
async function configValue(env: Env, key: string): Promise<string | null | undefined> {
  let out: string | null
  try {
    out = await openclaw(env, ['config', 'get', key, '--json'])
  } catch (err) {
    // 没设过的项它以失败退出，并说没有这个路径；别的失败（超时这类）不当成没设
    const output = err instanceof CommandFailed ? err.output : ''
    return /not found/i.test(output) ? '' : undefined
  }
  if (out === null) return null
  const last = out.trim().split(/\r?\n/).at(-1)?.trim() ?? ''
  try {
    const value = JSON.parse(last) as unknown
    return typeof value === 'string' || typeof value === 'boolean' ? String(value) : undefined
  } catch {
    return undefined
  }
}

// 输出里的那个 JSON 对象：前面可能有几行提示，其中也可能带花括号，所以从每一个行首的花括号试
function jsonIn(out: string): Record<string, unknown> | undefined {
  for (const match of out.matchAll(/^\{/gm)) {
    try {
      return JSON.parse(out.slice(match.index)) as Record<string, unknown>
    } catch {
      // 不是从这里开始的
    }
  }
  return undefined
}

interface OpenclawPluginState {
  enabled: boolean
  loaded: boolean
  slot: boolean
}

// 插件在 OpenClaw 里的状态：null 是没有 openclaw 命令，false 是没装，undefined 是没查出来
// （命令失败、输出读不懂），否则是 { enabled, loaded, slot }。没查出来不当成没装：照着没装去做会留下半截的配置
async function pluginState(env: Env): Promise<OpenclawPluginState | null | false | undefined> {
  let out: string | null
  try {
    out = await openclaw(env, ['plugins', 'inspect', PLUGIN, '--json'])
  } catch (err) {
    const output = err instanceof CommandFailed ? err.output : ''
    return /plugin not found/i.test(output) ? false : undefined
  }
  if (out === null) return null
  const plugin = jsonIn(out)?.plugin as
    { id?: unknown; enabled?: unknown; status?: unknown; memorySlotSelected?: unknown } | undefined
  if (plugin?.id !== PLUGIN) return undefined
  return {
    enabled: plugin.enabled === true,
    loaded: plugin.status === 'loaded',
    slot: plugin.memorySlotSelected === true,
  }
}

// 让 OpenClaw 去掉一项配置；去不掉不算失败
async function removeSetting(env: Env, key: string): Promise<boolean> {
  try {
    return (await openclaw(env, ['config', 'unset', key])) !== null
  } catch {
    return false
  }
}

// 让 OpenClaw 改一项配置，改完读回来核对。返回 'done'、'no-openclaw' 或 'failed'。不抛错：
// 调用方这时多半已经把访问密钥写下了，不能让这里的失败看起来像什么都没写
async function applySetting(
  env: Env,
  key: string,
  value: string,
): Promise<'done' | 'no-openclaw' | 'failed'> {
  try {
    if ((await openclaw(env, ['config', 'set', key, value])) === null) return 'no-openclaw'
    return (await configValue(env, key)) === value ? 'done' : 'failed'
  } catch {
    return 'failed'
  }
}

interface OpenclawDiskState {
  installed: boolean
  enabled: boolean
  slot: boolean
  allowAccess: boolean
  cfgFile: string
}

// 没有 openclaw 命令时只读回退检查 ~/.openclaw/openclaw.json 与扩展目录，避免纯桌面端全部无法判断
async function readOpenclawDiskState(env: Env): Promise<OpenclawDiskState | null> {
  const home = openclawHome(env)
  const cfgFile = join(home, 'openclaw.json')
  const extDir = join(home, 'extensions', PLUGIN)
  const [loaded, extStat] = await Promise.all([
    readSettings(cfgFile).catch(() => null),
    stat(extDir).catch(() => null),
  ])
  const hasCfg = Boolean(loaded && loaded.text !== null)
  const hasExt = Boolean(extStat?.isDirectory())
  if (!hasCfg && !hasExt) return null

  const plugins = loaded?.settings?.plugins as
    | {
        entries?: Record<string, unknown>
        installs?: Record<string, unknown>
        slots?: { memory?: unknown }
      }
    | undefined
  const entries =
    plugins?.entries && typeof plugins.entries === 'object' && !Array.isArray(plugins.entries)
      ? plugins.entries
      : undefined
  const rawEntry = entries?.[PLUGIN]
  const entry =
    rawEntry && typeof rawEntry === 'object' && !Array.isArray(rawEntry)
      ? (rawEntry as {
          enabled?: unknown
          installPath?: unknown
          hooks?: { allowConversationAccess?: unknown }
        })
      : undefined
  const installs =
    plugins?.installs && typeof plugins.installs === 'object' && !Array.isArray(plugins.installs)
      ? plugins.installs
      : undefined
  const rawInstall = installs?.[PLUGIN]
  const installRecord =
    rawInstall && typeof rawInstall === 'object' && !Array.isArray(rawInstall)
      ? (rawInstall as { installPath?: unknown })
      : undefined
  const rawInstallPath =
    typeof installRecord?.installPath === 'string' && installRecord.installPath.trim()
      ? installRecord.installPath.trim()
      : typeof entry?.installPath === 'string' && entry.installPath.trim()
        ? entry.installPath.trim()
        : null
  const hasInstallPath = rawInstallPath
    ? Boolean((await stat(rawInstallPath).catch(() => null))?.isDirectory())
    : false
  const installed = hasExt || hasInstallPath
  const enabled = installed && entry?.enabled !== false
  const slot = plugins?.slots?.memory === PLUGIN
  const allowAccess = entry?.hooks?.allowConversationAccess === true
  return { installed, enabled, slot, allowAccess, cfgFile }
}

function manual(out: Writer, settings: [string, string][], state: 'no-openclaw' | 'failed'): void {
  out.write(
    state === 'no-openclaw'
      ? '没有找到 openclaw 命令，这几项要自己运行：\n'
      : 'OpenClaw 的配置没有改成，这几项要自己运行：\n',
  )
  for (const [key, value] of settings) out.write(`  openclaw config set ${key} ${value}\n`)
  if (state === 'no-openclaw') {
    out.write(
      '（如仅安装 OpenClaw 桌面端，请安装 openclaw 命令行或在桌面端设置中完成配置并重启网关）\n',
    )
  }
}

async function undo({ dryRun }: SetupOptions, { env, out }: SetupIo): Promise<number> {
  const profile = profileFile('openclaw', env)
  const state = await pluginState(env)
  // 只在记忆槽位现在选的是 kioku 时改回去：之后换成了别的插件的话，不去动它
  const ours = Boolean(state && typeof state === 'object' && state.slot)
  out.write(`${profile}：删掉\n`)
  if (state === null) out.write('没有找到 openclaw 命令，OpenClaw 的配置没有动\n')
  else {
    out.write(`OpenClaw 的配置\n  ${ACCESS}：去掉\n`)
    if (ours) out.write(`  ${SLOT} → ${BUILTIN}\n`)
    else if (state === undefined) out.write(`  ${SLOT}：没有查出来现在选的是什么\n`)
    else out.write(`  ${SLOT}：现在选的不是 kioku，不动\n`)
  }
  if (dryRun) {
    out.write('没有写入（--dry-run）\n')
    return 0
  }
  if (await removeProfile('openclaw', env)) out.write(`已删掉 ${profile}\n`)
  else out.write(`${profile} 本来就没有\n`)
  await removeToolCache('openclaw', env)
  if (state !== null) {
    // 不再允许插件读对话：插件还装着的话，留着这一项它照样拿得到每轮的输入与回复
    const access = await configValue(env, ACCESS)
    if (access !== '' && !(await removeSetting(env, ACCESS))) {
      out.write(
        `OpenClaw 里允许插件读对话的那一项没有去掉，要自己运行：\n  openclaw config unset ${ACCESS}\n`,
      )
    }
  }
  if (ours) {
    const result = await applySetting(env, SLOT, BUILTIN)
    if (result === 'done') out.write('OpenClaw 改回用自带的记忆，重启网关生效。\n')
    else manual(out, [[SLOT, BUILTIN]], result === 'no-openclaw' ? 'no-openclaw' : 'failed')
  } else if (state === undefined) {
    out.write(
      `OpenClaw 的记忆槽位没有查出来（openclaw plugins inspect 失败了）：用 openclaw config get ${SLOT} 看，还是 kioku 的话运行\n  openclaw config set ${SLOT} ${BUILTIN}\n`,
    )
  }
  out.write(`插件要另外卸载：openclaw plugins uninstall ${PLUGIN}\n`)
  return 0
}

export async function setupOpenclaw(options: SetupOptions, io: SetupIo): Promise<number> {
  const { env, out } = io
  if (options.undo) return undo(options, io)
  const { url, key, saved } = await resolveTarget({ id: 'openclaw', name: 'OpenClaw' }, options, io)
  const profile = profileFile('openclaw', env)
  const same = Boolean(saved && saved.url === url && saved.key === key)
  if (same) out.write(`${profile} 不用改\n`)
  else out.write(`${profile}：写入服务地址与访问密钥（只给本人读写）\n`)
  out.write(`OpenClaw 的配置\n  ${ACCESS} → true\n  ${SLOT} → ${PLUGIN}（装上插件之后）\n`)
  if (options.dryRun) {
    out.write('没有写入（--dry-run）\n')
    return 0
  }
  if (!same) await writeProfile('openclaw', { url, key }, env)
  // 工具清单先取一份留在本机：插件第一次登记工具时就有得用。取不到不算失败，插件自己会再取
  if (options.check) {
    try {
      const tools = await listTools({ url, key })
      // 一个工具都没有的回答不留：留下的话插件会当成新取到的清单用上一小时
      if (tools.length) await writeToolCache('openclaw', { url, tools }, env)
    } catch {
      // 留给插件
    }
  }
  // 访问密钥这时已经写下了：后面改 OpenClaw 的配置不成也不算失败，把要做的列出来
  const todo: [string, string][] = []
  let result = await applySetting(env, ACCESS, 'true')
  if (result !== 'done') todo.push([ACCESS, 'true'])
  const state = result === 'no-openclaw' ? null : await pluginState(env)
  // 槽位只在插件装上之后才选得了；装的时候 OpenClaw 自己会选上，这里只管装好之后被换走的
  if (state && typeof state === 'object' && !state.slot) {
    result = await applySetting(env, SLOT, PLUGIN)
    if (result !== 'done') todo.push([SLOT, PLUGIN])
  }
  if (todo.length) {
    out.write('地址与访问密钥已经写下。\n')
    manual(out, todo, result === 'no-openclaw' ? 'no-openclaw' : 'failed')
  } else if (state) {
    out.write('OpenClaw 已配好，重启网关（openclaw gateway restart）后生效。\n')
  } else {
    out.write('地址与访问密钥已经写下。\n')
  }
  if (state === undefined) {
    out.write(
      '插件装了没有、记忆槽位选的是什么没有查出来（openclaw plugins inspect 失败了）：用 kioku doctor openclaw 再看一次\n',
    )
  } else if (!state && io.hints !== false) {
    out.write(`接下来装上插件：openclaw plugins install ${SOURCE}\n`)
    if (todo.length) out.write('装好之后再运行一次 kioku setup openclaw。\n')
  }
  out.write(
    '只在本机入口的对话里生效；外部渠道来的消息里没有长期记忆（自带的记忆工具也随槽位停用）。\n',
  )
  return 0
}

export async function inspectOpenclaw(
  { env }: { env: Env },
  { ok, warn, note }: InspectCallbacks,
): Promise<void> {
  const profile = await readProfile('openclaw', env).catch(() => null)
  if (!profile) {
    warn('没有 kioku setup openclaw 写下的地址与访问密钥，插件不会生效：运行 kioku setup openclaw')
  }
  const state = await pluginState(env)
  if (state === null) {
    const disk = await readOpenclawDiskState(env)
    if (!disk) {
      note('没有找到 openclaw 命令，无法查看它的配置：用 openclaw plugins inspect kioku 看')
      return
    }
    note(
      `没有找到 openclaw 命令，以下状态从 ${plain(disk.cfgFile)} 与扩展目录只读推断（OpenClaw 桌面端需配合 openclaw 命令行或设置界面完成安装与修改）`,
    )
    if (!disk.installed) {
      warn(`OpenClaw 里没有装 kioku 的插件：openclaw plugins install ${SOURCE}`)
      return
    }
    if (disk.enabled) ok('OpenClaw 里装了 kioku 的插件')
    else
      warn('OpenClaw 里的 kioku 插件处于禁用状态：在桌面端或用 openclaw plugins enable kioku 启用')
    if (disk.slot) ok('OpenClaw 的记忆槽位选的是 kioku，自带的记忆工具已停用')
    else warn('OpenClaw 的记忆槽位选的不是 kioku：运行 kioku setup openclaw')
    if (disk.allowAccess) ok('OpenClaw 允许 kioku 读对话（召回与会话摘要要用）')
    else warn('OpenClaw 没有允许 kioku 读对话，召回与会话摘要不会生效：运行 kioku setup openclaw')
    note('只在本机入口的对话里生效；外部渠道来的消息里不注入、不上报、不给工具')
    note(
      '工作区里的 MEMORY.md 有内容时 OpenClaw 仍会放进提示：用 kioku import --from openclaw 迁走后清空它',
    )
    return
  }
  if (state === undefined) {
    warn(
      'OpenClaw 里的插件状态没有查出来（openclaw plugins inspect 失败了）：用 openclaw plugins inspect kioku 看',
    )
    return
  }
  if (!state) {
    warn(`OpenClaw 里没有装 kioku 的插件：openclaw plugins install ${SOURCE}`)
    return
  }
  if (state.enabled && state.loaded) ok('OpenClaw 里装了 kioku 的插件')
  else
    warn('OpenClaw 里的 kioku 插件没有启用或没有加载成功：用 openclaw plugins inspect kioku 看原因')
  if (state.slot) ok('OpenClaw 的记忆槽位选的是 kioku，自带的记忆工具已停用')
  else warn('OpenClaw 的记忆槽位选的不是 kioku：运行 kioku setup openclaw')
  const access = await configValue(env, ACCESS)
  if (access === 'true') ok('OpenClaw 允许 kioku 读对话（召回与会话摘要要用）')
  else if (access === undefined)
    warn('OpenClaw 允不允许 kioku 读对话没有查出来（openclaw config get 失败了）')
  else warn('OpenClaw 没有允许 kioku 读对话，召回与会话摘要不会生效：运行 kioku setup openclaw')
  note('只在本机入口的对话里生效；外部渠道来的消息里不注入、不上报、不给工具')
  note(
    '工作区里的 MEMORY.md 有内容时 OpenClaw 仍会放进提示：用 kioku import --from openclaw 迁走后清空它',
  )
}

// 给向导的面板：插件装没装、记忆槽位选的是不是 kioku。没有 openclaw 命令时回退只读检查本地文件，均无时为 null
export async function statusOpenclaw({ env }: { env: Env }): Promise<PlatformStatus> {
  const state = await pluginState(env)
  if (state === undefined) return { plugin: null, memory: null }
  if (state === null) {
    const disk = await readOpenclawDiskState(env)
    if (!disk) return { plugin: null, memory: null }
    if (!disk.installed) return { plugin: false, memory: 'on' }
    return { plugin: disk.enabled, memory: disk.slot ? 'off' : 'on' }
  }
  if (!state) return { plugin: false, memory: 'on' }
  return { plugin: state.enabled && state.loaded, memory: state.slot ? 'off' : 'on' }
}
