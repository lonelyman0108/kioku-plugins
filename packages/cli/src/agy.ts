// Antigravity (agy) 这个平台的 kioku setup 与 kioku doctor。
// agy 没有自带的长期记忆要停用：
// 把服务地址与访问密钥写进本机文件（只给本人读写，插件的 hooks.json 钩子读它）；
// 并在 ~/.gemini/config/mcp_config.json 里写入 mcpServers.kioku（Streamable HTTP）

import { existsSync } from 'node:fs'
import { rm, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  KiokuFailure,
  plain,
  profileDir,
  profileFile,
  readProfile,
  removeProfile,
  writeProfile,
} from './core.ts'
import { hasExplicitOrHostHome, userHomeOf } from './detection.ts'
import { hasInlineSecret, type JsonSettings, readSettings, safeWrite, serialize } from './files.ts'
import { resolveCliLocale, tFor } from './i18n/index.ts'
import { clearDefaultPlatformIf } from './identity.ts'
import {
  backupFileExists,
  clearPlatformSetupState,
  readPlatformSetupState,
  recordSetupFile,
  recordSetupValue,
  removeFileIfCreatedAndEmpty,
} from './setupState.ts'
import { resolveTarget } from './target.ts'
import type { Env, InspectCallbacks, PlatformStatus, SetupIo, SetupOptions } from './types.ts'

export function agyHome(env: Env): string {
  if (env.AGY_HOME) return env.AGY_HOME
  return join(userHomeOf(env), '.gemini', 'config')
}

export function agyMcpFile(env: Env): string {
  return join(agyHome(env), 'mcp_config.json')
}

export function agyConfigFile(env: Env): string {
  return join(agyHome(env), 'config.json')
}

export function legacyAgyMcpFiles(env: Env): string[] {
  if (env.AGY_HOME || !hasExplicitOrHostHome(env)) return []
  const home = userHomeOf(env)
  return [
    join(home, '.gemini', 'antigravity', 'mcp_config.json'),
    join(home, '.gemini', 'antigravity-ide', 'mcp_config.json'),
    join(home, '.gemini', 'antigravity-cli', 'mcp_config.json'),
  ]
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function isKiokuPluginDisabledIn(settings: JsonSettings | undefined): boolean {
  const plugins = settings?.plugins
  if (!isPlainObject(plugins) || !Object.hasOwn(plugins, 'kioku')) return false
  const entry = plugins.kioku
  if (entry === false) return true
  return isPlainObject(entry) && entry.enabled === false
}

// Antigravity 的 config.json 中 plugins.<dir>.enabled 优先级高于插件清单，且重装目录后仍保留
export async function agyPluginEnabled(env: Env): Promise<boolean> {
  const loaded = await readSettings(agyConfigFile(env)).catch(() => null)
  if (!loaded || loaded.text === null) return true
  return !isKiokuPluginDisabledIn(loaded.settings)
}

// 仅当 config.json 显式禁用了 kioku 时将其重新启用，避免无故新建或改写用户 config.json
export async function ensureAgyPluginEnabled(env: Env): Promise<boolean> {
  const file = agyConfigFile(env)
  const loaded = await readSettings(file).catch(() => null)
  if (!loaded || loaded.text === null) return false
  if (!isKiokuPluginDisabledIn(loaded.settings)) return false
  const plugins = { ...(loaded.settings.plugins as Record<string, unknown>) }
  const current = plugins.kioku
  plugins.kioku = isPlainObject(current) ? { ...current, enabled: true } : { enabled: true }
  const next = { ...loaded.settings, plugins }
  await safeWrite(file, serialize(next, loaded.text), loaded.text, {
    backup: !hasInlineSecret(loaded.text),
  })
  await recordSetupFile('agy', file, true, env).catch(() => {})
  await recordSetupValue(
    'agy',
    'plugins.kioku.enabled',
    { existed: true, before: current, written: plugins.kioku },
    env,
  ).catch(() => {})
  return true
}

// 清理 config.json 中残留的 plugins.kioku 开关条目，防止卸载后再次安装沿用旧禁用状态
export async function clearAgyPluginConfig(env: Env): Promise<boolean> {
  const file = agyConfigFile(env)
  const loaded = await readSettings(file).catch(() => null)
  if (!loaded || loaded.text === null) return false
  const plugins = loaded.settings.plugins
  if (!isPlainObject(plugins) || !Object.hasOwn(plugins, 'kioku')) return false
  const nextPlugins = { ...plugins }
  delete nextPlugins.kioku
  const next = { ...loaded.settings }
  if (Object.keys(nextPlugins).length) next.plugins = nextPlugins
  else delete next.plugins
  await safeWrite(file, serialize(next, loaded.text), loaded.text, {
    backup: !hasInlineSecret(loaded.text),
  })
  return true
}

export function bundledAgyDir(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const packaged = resolve(here, '..', 'assets', 'plugins', 'agy')
  if (existsSync(packaged)) return packaged
  return resolve(here, '..', '..', '..', 'plugins', 'agy')
}

function checkMcpShape(settings: JsonSettings, file: string, t: ReturnType<typeof tFor>): void {
  if (
    settings.mcpServers !== undefined &&
    (settings.mcpServers === null ||
      typeof settings.mcpServers !== 'object' ||
      Array.isArray(settings.mcpServers))
  ) {
    throw new KiokuFailure(t('adapters.common.mcpServersNotObject', { file }))
  }
}

interface AgyMcpEntry {
  url?: string
  headers?: { Authorization?: string }
}

function mcpEntry(url: string, key: string): { url: string; headers: { Authorization: string } } {
  return {
    url: `${url}/v1/mcp`,
    headers: { Authorization: `Bearer ${key}` },
  }
}

function sameMcp(existing: AgyMcpEntry | undefined, wanted: AgyMcpEntry): boolean {
  return (
    existing?.url === wanted.url &&
    existing?.headers?.Authorization === wanted.headers?.Authorization
  )
}

function hasStoredKey(settings: JsonSettings): boolean {
  const mcp = settings?.mcpServers as { kioku?: AgyMcpEntry } | undefined
  return Boolean(mcp?.kioku?.headers?.Authorization)
}

function buildMcp(
  settings: JsonSettings,
  { url, key, undo }: { url?: string; key?: string; undo: boolean },
): JsonSettings {
  const next = { ...settings }
  if (undo) {
    if (
      settings.mcpServers &&
      typeof settings.mcpServers === 'object' &&
      !Array.isArray(settings.mcpServers) &&
      Object.hasOwn(settings.mcpServers, 'kioku')
    ) {
      const mcp = { ...(settings.mcpServers as Record<string, unknown>) }
      delete mcp.kioku
      if (Object.keys(mcp).length) next.mcpServers = mcp
      else delete next.mcpServers
    }
    return next
  }
  next.mcpServers = {
    ...((settings.mcpServers as Record<string, unknown> | undefined) ?? {}),
    kioku: mcpEntry(url ?? '', key ?? ''),
  }
  return next
}

async function pluginDirInstalled(env: Env, cwd: string): Promise<boolean> {
  for (const file of [
    join(agyHome(env), 'plugins', 'kioku', 'plugin.json'),
    join(cwd, '.agents', 'plugins', 'kioku', 'plugin.json'),
  ]) {
    if ((await stat(file).catch(() => null))?.isFile()) return true
  }
  return false
}

async function pluginInstalled(env: Env, cwd: string): Promise<boolean> {
  if (!(await pluginDirInstalled(env, cwd))) return false
  return agyPluginEnabled(env)
}

export async function preflightAgy({ env }: { env: Env }): Promise<void> {
  const t = tFor(resolveCliLocale(env))
  const file = agyMcpFile(env)
  const { settings } = await readSettings(file)
  checkMcpShape(settings, file, t)
}

export async function setupAgy(options: SetupOptions, io: SetupIo): Promise<number> {
  const { env, out, cwd } = io
  const t = tFor(resolveCliLocale(env))
  const profile = profileFile('agy', env)
  const file = agyMcpFile(env)

  if (options.undo) {
    const { settings, text } = await readSettings(file)
    checkMcpShape(settings, file, t)
    const next = buildMcp(settings, { undo: true })
    if (JSON.stringify(settings) === JSON.stringify(next)) {
      if (text !== null) out.write(`${t('adapters.common.fileNoChange', { file })}\n`)
    } else {
      out.write(`${t('adapters.agy.removeMcp', { file })}\n`)
      if (!options.dryRun) {
        // 原文件里带着访问密钥时不留备份
        await safeWrite(file, serialize(next, text), text, {
          backup: !hasStoredKey(settings) && !hasInlineSecret(text),
        })
      }
    }

    for (const legacyFile of legacyAgyMcpFiles(env)) {
      const legacy = await readSettings(legacyFile).catch(() => null)
      if (!legacy || legacy.text === null) continue
      const legacyMcp = legacy.settings.mcpServers
      if (!isPlainObject(legacyMcp) || !Object.hasOwn(legacyMcp, 'kioku')) continue
      const legacyNext = buildMcp(legacy.settings, { undo: true })
      out.write(`${t('adapters.agy.removeLegacyMcp', { file: legacyFile })}\n`)
      if (!options.dryRun) {
        await safeWrite(legacyFile, serialize(legacyNext, legacy.text), legacy.text, {
          backup: !hasStoredKey(legacy.settings) && !hasInlineSecret(legacy.text),
        })
      }
    }

    const state = await readPlatformSetupState('agy', env)
    const pluginRec = state.values['plugins.kioku.enabled']
    if (pluginRec) {
      const cfgFile = agyConfigFile(env)
      const loadedCfg = await readSettings(cfgFile).catch(() => null)
      const curPlugins = loadedCfg?.settings?.plugins
      if (
        loadedCfg &&
        loadedCfg.text !== null &&
        isPlainObject(curPlugins) &&
        Object.hasOwn(curPlugins, 'kioku') &&
        JSON.stringify(curPlugins.kioku) === JSON.stringify(pluginRec.written)
      ) {
        if (options.dryRun) {
          out.write(`${t('adapters.agy.undoRestorePluginConfigPlan', { file: cfgFile })}\n`)
        } else {
          const nextPlugins = { ...curPlugins }
          if (pluginRec.existed) nextPlugins.kioku = pluginRec.before
          else delete nextPlugins.kioku
          const nextCfg = { ...loadedCfg.settings }
          if (Object.keys(nextPlugins).length) nextCfg.plugins = nextPlugins
          else delete nextCfg.plugins
          await safeWrite(cfgFile, serialize(nextCfg, loadedCfg.text), loadedCfg.text, {
            backup: !hasInlineSecret(loadedCfg.text),
          }).catch(() => {})
          out.write(`${t('adapters.agy.undoRestorePluginConfig', { file: cfgFile })}\n`)
        }
      }
    }

    if (options.dryRun) {
      out.write(
        `${t('adapters.common.profileDelete', { profile })}\n${t('adapters.common.dryRunNoWrite')}\n`,
      )
    } else {
      if (await removeFileIfCreatedAndEmpty('agy', file, 'json', env)) {
        out.write(`${t('adapters.common.emptyFileRemoved', { file })}\n`)
      }
      if (await removeProfile('agy', env)) {
        out.write(`${t('adapters.common.profileDeleted', { profile })}\n`)
      } else out.write(`${t('adapters.common.profileAlreadyAbsent', { profile })}\n`)
      await rm(join(profileDir(env), 'agy-state'), { recursive: true, force: true }).catch(() => {})
      if (await backupFileExists(file)) {
        out.write(`${t('adapters.common.undoBackupHint', { file })}\n`)
      }
      await clearPlatformSetupState('agy', env).catch(() => {})
      await clearDefaultPlatformIf('agy', env).catch(() => {})
      if (io.hints !== false && (await pluginDirInstalled(env, cwd))) {
        out.write(
          `${t('adapters.agy.uninstallHint', { dir: join(agyHome(env), 'plugins', 'kioku') })}\n`,
        )
      }
    }
    return 0
  }

  await preflightAgy({ env })
  const { url, key, saved } = await resolveTarget({ id: 'agy', name: 'Antigravity' }, options, {
    ...io,
    beforeLogin: () => preflightAgy({ env }),
  })

  const { settings, text } = await readSettings(file)
  checkMcpShape(settings, file, t)
  const next = buildMcp(settings, { url, key, undo: false })
  const sameProfile = Boolean(saved && saved.url === url && saved.key === key)
  const sameFile = JSON.stringify(settings) === JSON.stringify(next)

  if (sameProfile) out.write(`${t('adapters.common.fileNoChange', { file: profile })}\n`)
  else out.write(`${t('adapters.common.profileWrite', { profile })}\n`)

  if (sameFile) out.write(`${t('adapters.common.fileNoChange', { file })}\n`)
  else out.write(`${t('adapters.agy.configureMcp', { file })}\n`)

  if (options.dryRun) {
    out.write(`${t('adapters.common.dryRunNoWrite')}\n`)
    return 0
  }

  if (!sameProfile) await writeProfile('agy', { url, key }, env)
  if (!sameFile) {
    const backedUp = await safeWrite(file, serialize(next, text), text, {
      backup: !hasStoredKey(settings) && !hasInlineSecret(text),
    })
    await recordSetupFile('agy', file, text !== null, env).catch(() => {})
    if (backedUp) out.write(`${t('adapters.common.backupCreated', { file })}\n`)
  }
  out.write(`${t('adapters.agy.setupDone')}\n`)
  if (!(await pluginInstalled(env, cwd)) && io.hints !== false) {
    const src = bundledAgyDir()
    const pluginsDir = join(agyHome(env), 'plugins')
    const dst = join(pluginsDir, 'kioku')
    const cmd =
      process.platform === 'win32'
        ? `New-Item -ItemType Directory -Force "${pluginsDir}" | Out-Null; Copy-Item -Recurse -Force "${src}" "${dst}"`
        : `mkdir -p "${pluginsDir}" && cp -r "${src}" "${dst}"`
    out.write(`${t('adapters.agy.installPluginHint', { cmd })}\n`)
  }
  return 0
}

export async function inspectAgy(
  { env, cwd }: { env: Env; cwd: string },
  { ok, warn }: InspectCallbacks,
): Promise<void> {
  const t = tFor(resolveCliLocale(env))
  const profile = await readProfile('agy', env).catch(() => null)
  if (!profile) {
    warn(t('adapters.agy.inspect.missingProfile'))
  }

  const file = agyMcpFile(env)
  const { settings } = await readSettings(file)
  const entry = (settings?.mcpServers as Record<string, AgyMcpEntry> | undefined)?.kioku
  if (!entry) {
    warn(t('adapters.agy.inspect.missingMcp', { file }))
  } else if (!entry.url) {
    warn(t('adapters.agy.inspect.missingMcpUrl', { file }))
  } else if (profile && !sameMcp(entry, mcpEntry(profile.url, profile.key))) {
    warn(t('adapters.agy.inspect.mcpMismatch', { file }))
  } else {
    ok(t('adapters.agy.inspect.mcpOk', { file }))
  }

  for (const legacyFile of legacyAgyMcpFiles(env)) {
    const legacy = await readSettings(legacyFile).catch(() => null)
    const legacyMcp = legacy?.settings?.mcpServers
    if (
      legacy &&
      legacy.text !== null &&
      isPlainObject(legacyMcp) &&
      Object.hasOwn(legacyMcp, 'kioku')
    ) {
      warn(
        t('adapters.agy.inspect.legacyMcp', {
          legacyFile: plain(legacyFile),
          file: plain(file),
        }),
      )
    }
  }

  const hasDir = await pluginDirInstalled(env, cwd)
  if (!hasDir) {
    warn(
      t('adapters.agy.inspect.pluginMissing', {
        src: plain(bundledAgyDir()),
        dst: plain(join(agyHome(env), 'plugins', 'kioku')),
      }),
    )
  } else if (await agyPluginEnabled(env)) {
    ok(t('adapters.agy.inspect.pluginOk'))
  } else {
    warn(t('adapters.agy.inspect.pluginDisabled', { file: plain(agyConfigFile(env)) }))
  }
  ok(t('adapters.agy.inspect.noBuiltinMemory'))
}

export async function statusAgy({ env, cwd }: { env: Env; cwd: string }): Promise<PlatformStatus> {
  return { plugin: await pluginInstalled(env, cwd), memory: 'none' }
}
