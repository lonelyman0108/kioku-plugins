// OpenCode 这个平台的 kioku setup 与 kioku doctor。
// OpenCode 没有自带的长期记忆要停用，插件会在 config 钩子里按需注册 Kioku 的远程 MCP 服务，
// 所以 setup 做两件事：把服务地址与访问密钥写进本机的文件（只给本人读写），并在 opencode.json 的 plugin 列表里登记插件

import { join } from 'node:path'

import { KiokuFailure, profileFile, readProfile, removeProfile, writeProfile } from './core.ts'
import { userHomeOf } from './detection.ts'
import { hasInlineSecret, type JsonSettings, readSettings, safeWrite, serialize } from './files.ts'
import { resolveCliLocale, tFor } from './i18n/index.ts'
import { resolveTarget } from './target.ts'
import type { Env, InspectCallbacks, PlatformStatus, SetupIo, SetupOptions } from './types.ts'

export const OPENCODE_PLUGIN = '@kioku-memory/plugin-opencode'

export function opencodeHome(env: Env): string {
  if (env.OPENCODE_CONFIG_DIR) return env.OPENCODE_CONFIG_DIR
  return join(env.XDG_CONFIG_HOME || join(userHomeOf(env), '.config'), 'opencode')
}

function opencodeConfigFile(env: Env): string {
  return join(opencodeHome(env), 'opencode.json')
}

function isKiokuPlugin(entry: unknown): boolean {
  if (typeof entry !== 'string') return false
  return entry.includes('plugin-opencode') || entry.includes('kioku-plugins')
}

function pluginInstalled(settings: JsonSettings | undefined): boolean {
  return Array.isArray(settings?.plugin) && settings.plugin.some(isKiokuPlugin)
}

function checkPluginShape(settings: JsonSettings, file: string, t: ReturnType<typeof tFor>): void {
  if (settings.plugin !== undefined && !Array.isArray(settings.plugin)) {
    throw new KiokuFailure(t('adapters.opencode.pluginNotArray', { file }))
  }
}

function ensurePlugin(settings: JsonSettings, add: boolean): JsonSettings {
  const list = Array.isArray(settings?.plugin) ? [...settings.plugin] : []
  if (add) {
    if (list.some(isKiokuPlugin)) return settings
    return { ...settings, plugin: [...list, OPENCODE_PLUGIN] }
  }
  if (!list.some(isKiokuPlugin)) return settings
  const filtered = list.filter((entry) => !isKiokuPlugin(entry))
  const next = { ...settings }
  if (filtered.length) next.plugin = filtered
  else delete next.plugin
  return next
}

export async function preflightOpenCode({ env }: { env: Env }): Promise<void> {
  const t = tFor(resolveCliLocale(env))
  const file = opencodeConfigFile(env)
  const { settings } = await readSettings(file)
  checkPluginShape(settings, file, t)
}

export async function setupOpenCode(options: SetupOptions, io: SetupIo): Promise<number> {
  const { env, out } = io
  const t = tFor(resolveCliLocale(env))
  const profile = profileFile('opencode', env)
  const file = opencodeConfigFile(env)

  if (options.undo) {
    const { settings, text } = await readSettings(file)
    checkPluginShape(settings, file, t)
    if (pluginInstalled(settings)) {
      const next = ensurePlugin(settings, false)
      out.write(`${t('adapters.opencode.undoRemovePlugin', { file, plugin: OPENCODE_PLUGIN })}\n`)
      if (!options.dryRun) {
        await safeWrite(file, serialize(next, text), text, { backup: !hasInlineSecret(text) })
      }
    } else if (text !== null) {
      out.write(`${t('adapters.opencode.undoNoPlugin', { file })}\n`)
    }

    if (options.dryRun) {
      out.write(
        `${t('adapters.common.profileDelete', { profile })}\n${t('adapters.common.dryRunNoWrite')}\n`,
      )
    } else if (await removeProfile('opencode', env)) {
      out.write(`${t('adapters.common.profileDeleted', { profile })}\n`)
    } else out.write(`${t('adapters.common.profileAlreadyAbsent', { profile })}\n`)
    return 0
  }

  await preflightOpenCode({ env })
  const { url, key, saved } = await resolveTarget({ id: 'opencode', name: 'OpenCode' }, options, {
    ...io,
    beforeLogin: () => preflightOpenCode({ env }),
  })
  const sameProfile = Boolean(saved && saved.url === url && saved.key === key)
  if (sameProfile) out.write(`${t('adapters.common.fileNoChange', { file: profile })}\n`)
  else out.write(`${t('adapters.common.profileWrite', { profile })}\n`)

  const { settings, text } = await readSettings(file)
  checkPluginShape(settings, file, t)
  const needPlugin = !pluginInstalled(settings)
  if (needPlugin)
    out.write(`${t('adapters.opencode.addPlugin', { file, plugin: OPENCODE_PLUGIN })}\n`)
  else out.write(`${t('adapters.common.fileNoChange', { file })}\n`)

  if (options.dryRun) {
    out.write(`${t('adapters.common.dryRunNoWrite')}\n`)
    return 0
  }

  if (!sameProfile) await writeProfile('opencode', { url, key }, env)
  if (needPlugin) {
    const backedUp = await safeWrite(file, serialize(ensurePlugin(settings, true), text), text, {
      backup: !hasInlineSecret(text),
    })
    if (backedUp) out.write(`${t('adapters.common.backupCreated', { file })}\n`)
  }
  out.write(`${t('adapters.opencode.setupDone')}\n`)
  return 0
}

export async function inspectOpenCode(
  { env, cwd }: { env: Env; cwd: string },
  { ok, warn }: InspectCallbacks,
): Promise<void> {
  const t = tFor(resolveCliLocale(env))
  const profile = await readProfile('opencode', env).catch(() => null)
  if (!profile) {
    warn(t('adapters.opencode.inspect.missingProfile'))
  }

  const user = await readSettings(opencodeConfigFile(env))
  const local = await readSettings(join(cwd, 'opencode.json')).catch(() => ({
    settings: undefined,
  }))
  if (pluginInstalled(user.settings) || pluginInstalled(local.settings)) {
    ok(t('adapters.opencode.inspect.pluginOk'))
  } else {
    warn(t('adapters.opencode.inspect.pluginMissing', { plugin: OPENCODE_PLUGIN }))
  }

  for (const [name, cfg] of [
    [opencodeConfigFile(env), user.settings],
    [join(cwd, 'opencode.json'), local.settings],
  ] as [string, JsonSettings | undefined][]) {
    if (cfg?.mcp && typeof cfg.mcp === 'object' && Object.hasOwn(cfg.mcp, 'kioku')) {
      warn(t('adapters.opencode.inspect.mcpShadowing', { file: name }))
    }
  }
  ok(t('adapters.opencode.inspect.noBuiltinMemory'))
}

export async function statusOpenCode({
  env,
  cwd,
}: {
  env: Env
  cwd: string
}): Promise<PlatformStatus> {
  const user = await readSettings(opencodeConfigFile(env)).catch(() => ({ settings: undefined }))
  const local = await readSettings(join(cwd, 'opencode.json')).catch(() => ({
    settings: undefined,
  }))
  return {
    plugin: pluginInstalled(user.settings) || pluginInstalled(local.settings),
    memory: 'none',
  }
}
