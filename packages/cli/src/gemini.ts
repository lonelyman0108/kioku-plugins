// Gemini CLI 这个平台的 kioku setup 与 kioku doctor。
// 把服务地址与访问密钥写进本机文件（只给本人读写，扩展的钩子读它）；
// 在 ~/.gemini/settings.json 里写入 mcpServers.kioku；并把自带记忆工具 save_memory 加进 excludeTools 停用

import { existsSync } from 'node:fs'
import { readFile, rm, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  KiokuFailure,
  profileDir,
  profileFile,
  readProfile,
  removeProfile,
  writeProfile,
} from './core.ts'
import { userHomeOf } from './detection.ts'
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

export function geminiHome(env: Env): string {
  if (env.GEMINI_CLI_HOME) return join(env.GEMINI_CLI_HOME, '.gemini')
  return join(userHomeOf(env), '.gemini')
}

export function geminiSettingsFile(env: Env): string {
  return join(geminiHome(env), 'settings.json')
}

export function geminiStateDir(env: Env): string {
  return env.KIOKU_GEMINI_STATE?.trim() || join(profileDir(env), 'gemini-state')
}

export function bundledGeminiDir(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const packaged = resolve(here, '..', 'assets', 'plugins', 'gemini')
  if (existsSync(packaged)) return packaged
  return resolve(here, '..', '..', '..', 'plugins', 'gemini')
}

function checkStructure(settings: JsonSettings, file: string, t: ReturnType<typeof tFor>): void {
  if (
    settings.mcpServers !== undefined &&
    (settings.mcpServers === null ||
      typeof settings.mcpServers !== 'object' ||
      Array.isArray(settings.mcpServers))
  ) {
    throw new KiokuFailure(t('adapters.common.mcpServersNotObject', { file }))
  }
  if (settings.excludeTools !== undefined && !Array.isArray(settings.excludeTools)) {
    throw new KiokuFailure(t('adapters.gemini.excludeToolsNotArray', { file }))
  }
}

interface GeminiMcpEntry {
  httpUrl?: string
  headers?: { Authorization?: string }
}

function mcpEntry(
  url: string,
  key: string,
): { httpUrl: string; headers: { Authorization: string } } {
  return {
    httpUrl: `${url}/v1/mcp`,
    headers: { Authorization: `Bearer ${key}` },
  }
}

function sameMcp(existing: GeminiMcpEntry | undefined, wanted: GeminiMcpEntry): boolean {
  return (
    existing?.httpUrl === wanted.httpUrl &&
    existing?.headers?.Authorization === wanted.headers?.Authorization
  )
}

function hasStoredKey(settings: JsonSettings): boolean {
  const mcp = settings?.mcpServers as { kioku?: GeminiMcpEntry } | undefined
  return Boolean(mcp?.kioku?.headers?.Authorization)
}

function buildSettings(
  settings: JsonSettings,
  {
    url,
    key,
    undo,
    restoreSaveMemory = true,
  }: { url?: string; key?: string; undo: boolean; restoreSaveMemory?: boolean },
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
    if (
      restoreSaveMemory &&
      Array.isArray(settings.excludeTools) &&
      settings.excludeTools.includes('save_memory')
    ) {
      const filtered = settings.excludeTools.filter((tool) => tool !== 'save_memory')
      if (filtered.length) next.excludeTools = filtered
      else delete next.excludeTools
    }
    return next
  }

  next.mcpServers = {
    ...((settings.mcpServers as Record<string, unknown> | undefined) ?? {}),
    kioku: mcpEntry(url ?? '', key ?? ''),
  }
  const excludes = Array.isArray(settings.excludeTools) ? [...settings.excludeTools] : []
  if (!excludes.includes('save_memory')) excludes.push('save_memory')
  next.excludeTools = excludes
  return next
}

async function extensionInstalled(env: Env, cwd: string): Promise<boolean> {
  for (const dir of [
    join(geminiHome(env), 'extensions', 'kioku'),
    join(cwd, '.gemini', 'extensions', 'kioku'),
  ]) {
    if ((await stat(join(dir, 'gemini-extension.json')).catch(() => null))?.isFile()) return true
  }
  return false
}

export async function removeManagedGeminiBundleIfUnused(env: Env, cwd: string): Promise<boolean> {
  if (await extensionInstalled(env, cwd)) return false
  const targetDir = join(profileDir(env), 'plugins', 'gemini')
  try {
    const raw = await readFile(join(targetDir, '.kioku-managed.json'), 'utf8')
    const parsed = JSON.parse(raw) as { managedBy?: unknown } | null
    if (parsed?.managedBy !== '@kioku-memory/cli') return false
  } catch {
    return false
  }
  await rm(targetDir, { recursive: true, force: true })
  return true
}

export async function preflightGemini({ env }: { env: Env }): Promise<void> {
  const t = tFor(resolveCliLocale(env))
  const file = geminiSettingsFile(env)
  const { settings } = await readSettings(file)
  checkStructure(settings, file, t)
}

export async function setupGemini(options: SetupOptions, io: SetupIo): Promise<number> {
  const { env, out, cwd } = io
  const t = tFor(resolveCliLocale(env))
  const profile = profileFile('gemini', env)
  const file = geminiSettingsFile(env)

  if (options.undo) {
    const { settings, text } = await readSettings(file)
    checkStructure(settings, file, t)
    const state = await readPlatformSetupState('gemini', env)
    const memRec = state.values['excludeTools.save_memory']
    const keepSaveMemory = Boolean(memRec && memRec.existed && memRec.before === true)
    const next = buildSettings(settings, { undo: true, restoreSaveMemory: !keepSaveMemory })
    if (JSON.stringify(settings) === JSON.stringify(next)) {
      if (text !== null) out.write(`${t('adapters.common.fileNoChange', { file })}\n`)
    } else {
      out.write(
        `${t(keepSaveMemory ? 'adapters.gemini.undoRemoveMcpOnly' : 'adapters.gemini.undoUpdateSettings', { file })}\n`,
      )
      if (!options.dryRun) {
        // 原文件里带着访问密钥时不留备份
        await safeWrite(file, serialize(next, text), text, {
          backup: !hasStoredKey(settings) && !hasInlineSecret(text),
        })
      }
    }

    if (options.dryRun) {
      out.write(
        `${t('adapters.common.profileDelete', { profile })}\n${t('adapters.common.dryRunNoWrite')}\n`,
      )
    } else {
      if (await removeFileIfCreatedAndEmpty('gemini', file, 'json', env)) {
        out.write(`${t('adapters.common.emptyFileRemoved', { file })}\n`)
      }
      if (await removeProfile('gemini', env)) {
        out.write(`${t('adapters.common.profileDeleted', { profile })}\n`)
      } else out.write(`${t('adapters.common.profileAlreadyAbsent', { profile })}\n`)
      await rm(geminiStateDir(env), { recursive: true, force: true }).catch(() => {})
      if (await backupFileExists(file)) {
        out.write(`${t('adapters.common.undoBackupHint', { file })}\n`)
      }
      await clearPlatformSetupState('gemini', env).catch(() => {})
      await clearDefaultPlatformIf('gemini', env).catch(() => {})
      if (await extensionInstalled(env, cwd)) {
        out.write(`${t('adapters.gemini.undoUninstallHint')}\n`)
      } else if (await removeManagedGeminiBundleIfUnused(env, cwd)) {
        out.write(
          `${t('adapters.gemini.undoCleanedCache', { dir: join(profileDir(env), 'plugins', 'gemini') })}\n`,
        )
      }
    }
    return 0
  }

  await preflightGemini({ env })
  const { url, key, saved } = await resolveTarget({ id: 'gemini', name: 'Gemini CLI' }, options, {
    ...io,
    beforeLogin: () => preflightGemini({ env }),
  })

  const { settings, text } = await readSettings(file)
  checkStructure(settings, file, t)
  const next = buildSettings(settings, { url, key, undo: false })
  const sameProfile = Boolean(saved && saved.url === url && saved.key === key)
  const sameFile = JSON.stringify(settings) === JSON.stringify(next)

  if (sameProfile) out.write(`${t('adapters.common.fileNoChange', { file: profile })}\n`)
  else out.write(`${t('adapters.common.profileWrite', { profile })}\n`)

  if (sameFile) out.write(`${t('adapters.common.fileNoChange', { file })}\n`)
  else out.write(`${t('adapters.gemini.configureSettings', { file })}\n`)

  if (options.dryRun) {
    out.write(`${t('adapters.common.dryRunNoWrite')}\n`)
    return 0
  }

  if (!sameProfile) await writeProfile('gemini', { url, key }, env)
  if (!sameFile) {
    const hadSaveMemory =
      Array.isArray(settings.excludeTools) && settings.excludeTools.includes('save_memory')
    const backedUp = await safeWrite(file, serialize(next, text), text, {
      backup: !hasStoredKey(settings) && !hasInlineSecret(text),
    })
    await recordSetupFile('gemini', file, text !== null, env).catch(() => {})
    await recordSetupValue(
      'gemini',
      'excludeTools.save_memory',
      { existed: hadSaveMemory, before: hadSaveMemory, written: true },
      env,
    ).catch(() => {})
    if (backedUp) out.write(`${t('adapters.common.backupCreated', { file })}\n`)
  }
  out.write(`${t('adapters.gemini.setupDone')}\n`)
  if (!(await extensionInstalled(env, cwd)) && io.hints !== false) {
    out.write(`${t('adapters.gemini.installExtensionHint', { dir: bundledGeminiDir() })}\n`)
  }
  return 0
}

export async function inspectGemini(
  { env, cwd }: { env: Env; cwd: string },
  { ok, warn }: InspectCallbacks,
): Promise<void> {
  const t = tFor(resolveCliLocale(env))
  const profile = await readProfile('gemini', env).catch(() => null)
  if (!profile) {
    warn(t('adapters.gemini.inspect.missingProfile'))
  }

  const file = geminiSettingsFile(env)
  const { settings } = await readSettings(file)
  const entry = (settings?.mcpServers as Record<string, GeminiMcpEntry> | undefined)?.kioku
  if (!entry) {
    warn(t('adapters.gemini.inspect.missingMcp', { file }))
  } else if (!entry.httpUrl) {
    warn(t('adapters.gemini.inspect.missingMcpHttpUrl', { file }))
  } else if (profile && !sameMcp(entry, mcpEntry(profile.url, profile.key))) {
    warn(t('adapters.gemini.inspect.mcpMismatch', { file }))
  } else {
    ok(t('adapters.gemini.inspect.mcpOk', { file }))
  }

  if (Array.isArray(settings?.excludeTools) && settings.excludeTools.includes('save_memory')) {
    ok(t('adapters.gemini.inspect.saveMemoryOff'))
  } else {
    warn(t('adapters.gemini.inspect.saveMemoryOn'))
  }

  if (await extensionInstalled(env, cwd)) ok(t('adapters.gemini.inspect.extensionOk'))
  else warn(t('adapters.gemini.inspect.extensionMissing', { dir: bundledGeminiDir() }))
}

export async function statusGemini({
  env,
  cwd,
}: {
  env: Env
  cwd: string
}): Promise<PlatformStatus> {
  const plugin = await extensionInstalled(env, cwd)
  const { settings } = await readSettings(geminiSettingsFile(env)).catch(() => ({
    settings: undefined,
  }))
  const off = Array.isArray(settings?.excludeTools) && settings.excludeTools.includes('save_memory')
  return { plugin, memory: off ? 'off' : 'on' }
}
