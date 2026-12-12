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
import { resolveCliLocale, tFor } from './i18n/index.ts'
import { clearDefaultPlatformIf } from './identity.ts'
import {
  backupFileExists,
  clearPlatformSetupState,
  readPlatformSetupState,
  recordSetupValue,
} from './setupState.ts'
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
  constructor(message: string, output: string) {
    super(message)
    this.output = output
  }
}

export function openclawHome(env: Env): string {
  return join(env.OPENCLAW_HOME || userHomeOf(env), '.openclaw')
}

// 调 openclaw 命令。找不到这个命令时返回 null；失败（含超时）时抛 CommandFailed
async function openclaw(env: Env, args: string[]): Promise<string | null> {
  const t = tFor(resolveCliLocale(env))
  const bin = resolvePlatformCommand('openclaw', env) ?? (env.KIOKU_OPENCLAW_BIN || 'openclaw')
  const result = await capture(bin, args, env, {
    timeout: 60_000,
  })
  if (!result.found) return null
  if (!result.ok) {
    throw new CommandFailed(
      t('adapters.openclaw.commandFailed', { args: args.slice(0, 3).join(' ') }),
      result.output,
    )
  }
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

function manual(
  out: Writer,
  settings: [string, string][],
  state: 'no-openclaw' | 'failed',
  t: ReturnType<typeof tFor>,
): void {
  out.write(
    `${state === 'no-openclaw' ? t('adapters.openclaw.manualNoBin') : t('adapters.openclaw.manualFailed')}\n`,
  )
  for (const [key, value] of settings) out.write(`  openclaw config set ${key} ${value}\n`)
  if (state === 'no-openclaw') {
    out.write(`${t('adapters.openclaw.manualDesktopHint')}\n`)
  }
}

export async function readOpenclawRestoreSlot(env: Env): Promise<string> {
  const setupState = await readPlatformSetupState('openclaw', env)
  const slotRec = setupState.values[SLOT]
  if (
    slotRec?.existed &&
    typeof slotRec.before === 'string' &&
    slotRec.before &&
    slotRec.before !== PLUGIN
  ) {
    return slotRec.before
  }
  return BUILTIN
}

async function undo({ dryRun }: SetupOptions, { env, out }: SetupIo): Promise<number> {
  const t = tFor(resolveCliLocale(env))
  const profile = profileFile('openclaw', env)
  const setupState = await readPlatformSetupState('openclaw', env)
  const accessRec = setupState.values[ACCESS]
  const targetSlot = await readOpenclawRestoreSlot(env)
  const state = await pluginState(env)
  // 只在记忆槽位现在选的是 kioku 时改回去：之后换成了别的插件的话，不去动它
  const ours = Boolean(state && typeof state === 'object' && state.slot)
  out.write(`${t('adapters.common.profileDelete', { profile })}\n`)
  if (state === null) out.write(`${t('adapters.openclaw.undoNoBin')}\n`)
  else {
    out.write(`${t('adapters.openclaw.undoConfigHeader', { access: ACCESS })}\n`)
    if (ours) out.write(`  ${SLOT} → ${targetSlot}\n`)
    else if (state === undefined)
      out.write(`${t('adapters.openclaw.undoSlotUnknown', { slot: SLOT })}\n`)
    else out.write(`${t('adapters.openclaw.undoSlotOther', { slot: SLOT })}\n`)
  }
  if (dryRun) {
    out.write(`${t('adapters.common.dryRunNoWrite')}\n`)
    return 0
  }
  if (await removeProfile('openclaw', env)) {
    out.write(`${t('adapters.common.profileDeleted', { profile })}\n`)
  } else out.write(`${t('adapters.common.profileAlreadyAbsent', { profile })}\n`)
  await removeToolCache('openclaw', env)
  if (state !== null) {
    // 不再允许插件读对话：插件还装着的话，留着这一项它照样拿得到每轮的输入与回复
    const access = await configValue(env, ACCESS)
    if (accessRec?.existed && accessRec.before === 'false') {
      if (access === 'true') {
        if ((await applySetting(env, ACCESS, 'false')) !== 'done') {
          out.write(`${t('adapters.openclaw.undoAccessUnsetFailed', { access: ACCESS })}\n`)
        }
      } else if (access !== 'false' && access !== '' && !(await removeSetting(env, ACCESS))) {
        out.write(`${t('adapters.openclaw.undoAccessUnsetFailed', { access: ACCESS })}\n`)
      }
    } else if (access !== '' && !(await removeSetting(env, ACCESS))) {
      out.write(`${t('adapters.openclaw.undoAccessUnsetFailed', { access: ACCESS })}\n`)
    }
  }
  if (ours) {
    const result = await applySetting(env, SLOT, targetSlot)
    if (result === 'done') {
      out.write(
        `${targetSlot === BUILTIN ? t('adapters.openclaw.undoRestored') : t('adapters.openclaw.undoRestoredSlot', { slot: targetSlot })}\n`,
      )
    } else {
      manual(out, [[SLOT, targetSlot]], result === 'no-openclaw' ? 'no-openclaw' : 'failed', t)
    }
  } else if (state === undefined) {
    out.write(
      `${targetSlot === BUILTIN ? t('adapters.openclaw.undoSlotCheckFailed', { slot: SLOT, builtin: BUILTIN }) : t('adapters.openclaw.undoSlotCheckFailedTarget', { slot: SLOT, target: targetSlot })}\n`,
    )
  }
  const cfgFile = join(openclawHome(env), 'openclaw.json')
  if (await backupFileExists(cfgFile)) {
    out.write(`${t('adapters.common.undoBackupHint', { file: cfgFile })}\n`)
  }
  await clearPlatformSetupState('openclaw', env).catch(() => {})
  await clearDefaultPlatformIf('openclaw', env).catch(() => {})
  out.write(`${t('adapters.openclaw.undoUninstallHint', { plugin: PLUGIN })}\n`)
  return 0
}

export async function setupOpenclaw(options: SetupOptions, io: SetupIo): Promise<number> {
  const { env, out } = io
  if (options.undo) return undo(options, io)
  const locale = resolveCliLocale(env)
  const t = tFor(locale)
  const { url, key, saved } = await resolveTarget({ id: 'openclaw', name: 'OpenClaw' }, options, io)
  const profile = profileFile('openclaw', env)
  const same = Boolean(saved && saved.url === url && saved.key === key)
  if (same) out.write(`${t('adapters.common.fileNoChange', { file: profile })}\n`)
  else out.write(`${t('adapters.common.profileWrite', { profile })}\n`)
  out.write(
    `${t('adapters.openclaw.setupConfigPlan', { access: ACCESS, slot: SLOT, plugin: PLUGIN })}\n`,
  )
  if (options.dryRun) {
    out.write(`${t('adapters.common.dryRunNoWrite')}\n`)
    return 0
  }
  if (!same) await writeProfile('openclaw', { url, key }, env)
  // 工具清单先取一份留在本机：插件第一次登记工具时就有得用。取不到不算失败，插件自己会再取；
  // 地址或访问密钥变了却没写下新清单时，删掉旧缓存避免暴露上一密钥权限的工具
  let cacheUpdated = false
  if (options.check) {
    try {
      const tools = await listTools({ url, key, locale })
      // 一个工具都没有的回答不留：留下的话插件会当成新取到的清单用上一小时
      if (tools.length) {
        cacheUpdated = await writeToolCache('openclaw', { url, key, locale, tools }, env)
      }
    } catch {
      // 留给插件
    }
  }
  if (!same && !cacheUpdated) await removeToolCache('openclaw', env)
  // 访问密钥这时已经写下了：后面改 OpenClaw 的配置不成也不算失败，把要做的列出来
  const todo: [string, string][] = []
  const prevAccess = await configValue(env, ACCESS)
  let result: 'done' | 'no-openclaw' | 'failed' =
    prevAccess === null ? 'no-openclaw' : await applySetting(env, ACCESS, 'true')
  if (result === 'done' && prevAccess !== null && prevAccess !== undefined) {
    await recordSetupValue(
      'openclaw',
      ACCESS,
      { existed: prevAccess !== '', before: prevAccess, written: 'true' },
      env,
    ).catch(() => {})
  }
  if (result !== 'done') todo.push([ACCESS, 'true'])
  const state = result === 'no-openclaw' ? null : await pluginState(env)
  // 槽位只在插件装上之后才选得了；装的时候 OpenClaw 自己会选上，这里只管装好之后被换走的
  if (state && typeof state === 'object' && !state.slot) {
    const prevSlot = await configValue(env, SLOT)
    result = await applySetting(env, SLOT, PLUGIN)
    if (result === 'done' && prevSlot !== null && prevSlot !== undefined) {
      await recordSetupValue(
        'openclaw',
        SLOT,
        { existed: prevSlot !== '', before: prevSlot, written: PLUGIN },
        env,
      ).catch(() => {})
    }
    if (result !== 'done') todo.push([SLOT, PLUGIN])
  }
  if (todo.length) {
    out.write(`${t('adapters.common.credentialsWritten')}\n`)
    manual(out, todo, result === 'no-openclaw' ? 'no-openclaw' : 'failed', t)
  } else if (state) {
    out.write(`${t('adapters.openclaw.setupDone')}\n`)
  } else {
    out.write(`${t('adapters.common.credentialsWritten')}\n`)
  }
  if (state === undefined) {
    out.write(`${t('adapters.openclaw.setupInspectFailed')}\n`)
  } else if (!state && io.hints !== false) {
    out.write(`${t('adapters.openclaw.installPluginHint', { source: SOURCE })}\n`)
    if (todo.length) out.write(`${t('adapters.openclaw.rerunSetupAfterInstall')}\n`)
  }
  out.write(`${t('adapters.openclaw.localOnlySummary')}\n`)
  return 0
}

export async function inspectOpenclaw(
  { env }: { env: Env },
  { ok, warn, note }: InspectCallbacks,
): Promise<void> {
  const t = tFor(resolveCliLocale(env))
  const profile = await readProfile('openclaw', env).catch(() => null)
  if (!profile) {
    warn(t('adapters.openclaw.inspect.missingProfile'))
  }
  const state = await pluginState(env)
  if (state === null) {
    const disk = await readOpenclawDiskState(env)
    if (!disk) {
      note(t('adapters.openclaw.inspect.noBin'))
      return
    }
    note(t('adapters.openclaw.inspect.noBinReadonly', { file: plain(disk.cfgFile) }))
    if (!disk.installed) {
      warn(t('adapters.openclaw.inspect.pluginMissing', { source: SOURCE }))
      return
    }
    if (disk.enabled) ok(t('adapters.openclaw.inspect.pluginOk'))
    else warn(t('adapters.openclaw.inspect.pluginDisabledDisk'))
    if (disk.slot) ok(t('adapters.openclaw.inspect.slotOk'))
    else warn(t('adapters.openclaw.inspect.slotOther'))
    if (disk.allowAccess) ok(t('adapters.openclaw.inspect.accessOk'))
    else warn(t('adapters.openclaw.inspect.accessMissing'))
    note(t('adapters.openclaw.inspect.localOnlyNote'))
    note(t('adapters.openclaw.inspect.memoryMdNote'))
    return
  }
  if (state === undefined) {
    warn(t('adapters.openclaw.inspect.pluginCheckFailed'))
    return
  }
  if (!state) {
    warn(t('adapters.openclaw.inspect.pluginMissing', { source: SOURCE }))
    return
  }
  if (state.enabled && state.loaded) ok(t('adapters.openclaw.inspect.pluginOk'))
  else warn(t('adapters.openclaw.inspect.pluginNotLoaded'))
  if (state.slot) ok(t('adapters.openclaw.inspect.slotOk'))
  else warn(t('adapters.openclaw.inspect.slotOther'))
  const access = await configValue(env, ACCESS)
  if (access === 'true') ok(t('adapters.openclaw.inspect.accessOk'))
  else if (access === undefined) warn(t('adapters.openclaw.inspect.accessCheckFailed'))
  else warn(t('adapters.openclaw.inspect.accessMissing'))
  note(t('adapters.openclaw.inspect.localOnlyNote'))
  note(t('adapters.openclaw.inspect.memoryMdNote'))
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
