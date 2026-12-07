// OpenCode 这个平台的 kioku setup 与 kioku doctor。
// OpenCode 没有自带的长期记忆要停用，插件会在 config 钩子里按需注册 Kioku 的远程 MCP 服务，
// 所以 setup 做两件事：把服务地址与访问密钥写进本机的文件（只给本人读写），并在 opencode.json 的 plugin 列表里登记插件

import { lstat } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { KiokuFailure, profileFile, readProfile, removeProfile, writeProfile } from './core.ts'
import { hasExplicitOrHostHome, userHomeOf } from './detection.ts'
import {
  hasInlineSecret,
  type JsonSettings,
  readSettings,
  readText,
  safeWrite,
  serialize,
} from './files.ts'
import { resolveCliLocale, tFor } from './i18n/index.ts'
import { clearDefaultPlatformIf } from './identity.ts'
import {
  backupFileExists,
  clearPlatformSetupState,
  recordSetupFile,
  removeFileIfCreatedAndEmpty,
} from './setupState.ts'
import { resolveTarget } from './target.ts'
import type { Env, InspectCallbacks, PlatformStatus, SetupIo, SetupOptions } from './types.ts'

export const OPENCODE_PLUGIN = '@kioku-memory/plugin-opencode'

export function opencodeHome(env: Env): string {
  if (env.OPENCODE_CONFIG_DIR) return env.OPENCODE_CONFIG_DIR
  return join(env.XDG_CONFIG_HOME || join(userHomeOf(env), '.config'), 'opencode')
}

export function opencodeConfigFile(env: Env): string {
  return join(opencodeHome(env), 'opencode.json')
}

export function opencodeCachePkgDir(env: Env): string | null {
  const cacheBase =
    env.XDG_CACHE_HOME || (hasExplicitOrHostHome(env) ? join(userHomeOf(env), '.cache') : null)
  return cacheBase
    ? join(cacheBase, 'opencode', 'node_modules', '@kioku-memory', 'plugin-opencode')
    : null
}

function samePath(a: string, b: string): boolean {
  const ra = resolve(a)
  const rb = resolve(b)
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb
}

// 去掉 JSONC 的注释与尾随逗号（仅保留字符串内的原始内容）
export function stripJsonc(raw: string): string {
  const body = raw.replace(/^\uFEFF/, '')
  let noComments = ''
  let i = 0
  let inString = false
  let inLineComment = false
  let inBlockComment = false
  while (i < body.length) {
    const ch = body[i]
    const next = body[i + 1]
    if (inLineComment) {
      if (ch === '\n' || ch === '\r') {
        inLineComment = false
        noComments += ch
      }
      i++
      continue
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false
        i += 2
        continue
      }
      if (ch === '\n' || ch === '\r') noComments += ch
      i++
      continue
    }
    if (inString) {
      noComments += ch
      if (ch === '\\' && i + 1 < body.length) {
        noComments += body[i + 1]
        i += 2
        continue
      }
      if (ch === '"') inString = false
      i++
      continue
    }
    if (ch === '"') {
      inString = true
      noComments += ch
      i++
      continue
    }
    if (ch === '/' && next === '/') {
      inLineComment = true
      i += 2
      continue
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true
      i += 2
      continue
    }
    noComments += ch
    i++
  }

  let out = ''
  inString = false
  for (let j = 0; j < noComments.length; j++) {
    const ch = noComments[j]
    if (inString) {
      out += ch
      if (ch === '\\' && j + 1 < noComments.length) {
        out += noComments[++j]
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '"') {
      inString = true
      out += ch
      continue
    }
    if (ch === ',') {
      let k = j + 1
      while (k < noComments.length && /\s/.test(noComments[k])) k++
      if (noComments[k] === '}' || noComments[k] === ']') continue
    }
    out += ch
  }
  return out
}

async function readOpenCodeJsonc(
  file: string,
): Promise<{ settings: JsonSettings; text: string | null } | null> {
  const text = await readText(file).catch(() => null)
  if (text === null) return { settings: {}, text: null }
  const stripped = stripJsonc(text)
  if (!stripped.trim()) return { settings: {}, text }
  try {
    const parsed = JSON.parse(stripped) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return { settings: parsed as JsonSettings, text }
  } catch {
    return null
  }
}

export function opencodeAllConfigFiles(env: Env, cwd: string): string[] {
  const candidates = [
    join(opencodeHome(env), 'opencode.json'),
    join(opencodeHome(env), 'opencode.jsonc'),
    join(cwd, 'opencode.json'),
    join(cwd, 'opencode.jsonc'),
  ]
  const out: string[] = []
  for (const item of candidates) {
    if (!out.some((existing) => samePath(existing, item))) out.push(item)
  }
  return out
}

export async function removeOpenCodePluginFromConfigs({
  env,
  cwd,
  skipFile,
  dryRun = false,
}: {
  env: Env
  cwd: string
  skipFile?: string
  dryRun?: boolean
}): Promise<Array<{ file: string; jsonc: boolean }>> {
  const touched: Array<{ file: string; jsonc: boolean }> = []
  for (const cfgFile of opencodeAllConfigFiles(env, cwd)) {
    if (skipFile && samePath(cfgFile, skipFile)) continue
    const jsonc = cfgFile.toLowerCase().endsWith('.jsonc')
    const loaded = jsonc
      ? await readOpenCodeJsonc(cfgFile)
      : await readSettings(cfgFile).catch(() => null)
    if (!loaded || loaded.text === null || !pluginInstalled(loaded.settings)) continue
    touched.push({ file: cfgFile, jsonc })
    if (!dryRun) {
      const next = ensurePlugin(loaded.settings, false)
      await safeWrite(cfgFile, serialize(next, loaded.text), loaded.text, {
        backup: !hasInlineSecret(loaded.text),
      })
    }
  }
  return touched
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
  const { env, out, cwd } = io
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

    const extraTouched = await removeOpenCodePluginFromConfigs({
      env,
      cwd,
      skipFile: file,
      dryRun: options.dryRun,
    })
    for (const item of extraTouched) {
      out.write(
        `${t(item.jsonc ? 'adapters.opencode.undoRemovePluginJsonc' : 'adapters.opencode.undoRemovePlugin', { file: item.file, plugin: OPENCODE_PLUGIN })}\n`,
      )
    }

    if (options.dryRun) {
      out.write(
        `${t('adapters.common.profileDelete', { profile })}\n${t('adapters.common.dryRunNoWrite')}\n`,
      )
    } else {
      if (await removeFileIfCreatedAndEmpty('opencode', file, 'json', env)) {
        out.write(`${t('adapters.common.emptyFileRemoved', { file })}\n`)
      }
      if (await removeProfile('opencode', env)) {
        out.write(`${t('adapters.common.profileDeleted', { profile })}\n`)
      } else out.write(`${t('adapters.common.profileAlreadyAbsent', { profile })}\n`)
      const cacheDir = opencodeCachePkgDir(env)
      if (cacheDir && (await lstat(cacheDir).catch(() => null))?.isDirectory()) {
        out.write(`${t('adapters.opencode.undoCacheResidue', { dir: cacheDir })}\n`)
      }
      if (await backupFileExists(file)) {
        out.write(`${t('adapters.common.undoBackupHint', { file })}\n`)
      }
      await clearPlatformSetupState('opencode', env).catch(() => {})
      await clearDefaultPlatformIf('opencode', env).catch(() => {})
    }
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
    await recordSetupFile('opencode', file, text !== null, env).catch(() => {})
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
  const userJsonc = await readOpenCodeJsonc(join(opencodeHome(env), 'opencode.jsonc'))
  const local = await readSettings(join(cwd, 'opencode.json')).catch(() => ({
    settings: undefined,
  }))
  const localJsonc = await readOpenCodeJsonc(join(cwd, 'opencode.jsonc'))
  if (
    pluginInstalled(user.settings) ||
    pluginInstalled(userJsonc?.settings) ||
    pluginInstalled(local.settings) ||
    pluginInstalled(localJsonc?.settings)
  ) {
    ok(t('adapters.opencode.inspect.pluginOk'))
  } else {
    warn(t('adapters.opencode.inspect.pluginMissing', { plugin: OPENCODE_PLUGIN }))
  }

  for (const [name, cfg] of [
    [opencodeConfigFile(env), user.settings],
    [join(opencodeHome(env), 'opencode.jsonc'), userJsonc?.settings],
    [join(cwd, 'opencode.json'), local.settings],
    [join(cwd, 'opencode.jsonc'), localJsonc?.settings],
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
  const userJsonc = await readOpenCodeJsonc(join(opencodeHome(env), 'opencode.jsonc'))
  const local = await readSettings(join(cwd, 'opencode.json')).catch(() => ({
    settings: undefined,
  }))
  const localJsonc = await readOpenCodeJsonc(join(cwd, 'opencode.jsonc'))
  return {
    plugin:
      pluginInstalled(user.settings) ||
      pluginInstalled(userJsonc?.settings) ||
      pluginInstalled(local.settings) ||
      pluginInstalled(localJsonc?.settings),
    memory: 'none',
  }
}
