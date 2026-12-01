// Claude Code 这个平台的统一授权、停用自动记忆（autoMemoryEnabled）与诊断。
// 既支持 kioku login / kioku setup claude-code --server-url 把地址与访问密钥写入 ~/.config/kioku/claude-code.json，
// 也兼容只在 Claude Code /plugin 配置里填 CLAUDE_PLUGIN_OPTION_* 的写法；不带地址运行 kioku setup claude-code 时仍只停用自动记忆。

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { profileFile, readProfile, removeProfile, writeProfile } from './core.ts'
import { userHomeOf } from './detection.ts'
import { hasInlineSecret, type JsonSettings, readSettings, safeWrite, serialize } from './files.ts'
import { resolveCliLocale, t as translate, tFor } from './i18n/index.ts'
import { resolveTarget } from './target.ts'
import type { Env, InspectCallbacks, PlatformStatus, SetupIo, SetupOptions } from './types.ts'

const TRUTHY = /^(1|true|yes|on)$/i
const PROJECT_SETTINGS = ['.claude/settings.local.json', '.claude/settings.json']
const MARKETPLACE = 'lonelyman0108/kioku-plugins'

export function claudeHome(env: Env): string {
  return env.CLAUDE_CONFIG_DIR || join(userHomeOf(env), '.claude')
}

export function claudeSettingsFile(env: Env): string {
  return join(claudeHome(env), 'settings.json')
}

async function settingOf(file: string, key: string): Promise<unknown> {
  try {
    const raw = (await readFile(file, 'utf8')).replace(/^\uFEFF/, '')
    return (JSON.parse(raw) as JsonSettings)?.[key]
  } catch {
    return undefined
  }
}

export function claudePluginActive(settings: JsonSettings | undefined, env: Env): boolean {
  if (env.KIOKU_API_KEY_FILE || (env.CLAUDE_PLUGIN_OPTION_API_KEY ?? '').trim()) return true
  const enabled = settings?.enabledPlugins
  if (!enabled || typeof enabled !== 'object' || Array.isArray(enabled)) return false
  return Object.entries(enabled as Record<string, unknown>).some(
    ([id, on]) => id.startsWith('kioku@') && on === true,
  )
}

export const claudeMemory = {
  get name(): string {
    return translate('adapters.claude.memoryName')
  },
  disable: (settings: JsonSettings): JsonSettings => ({ ...settings, autoMemoryEnabled: false }),
  restore: (settings: JsonSettings): JsonSettings => {
    const rest = { ...settings }
    delete rest.autoMemoryEnabled
    return rest
  },
  changed: ['autoMemoryEnabled'] as const,
  disabledBy: (settings: JsonSettings | undefined, env: Env): string | null => {
    const t = tFor(resolveCliLocale(env))
    if (TRUTHY.test((env.CLAUDE_CODE_DISABLE_AUTO_MEMORY ?? '').trim())) {
      return t('adapters.claude.disabledByEnv')
    }
    return settings?.autoMemoryEnabled === false
      ? t('adapters.claude.disabledByUserSettings')
      : null
  },
  enabledIn: async (env: Env, cwd: string): Promise<string | null> => {
    if (TRUTHY.test((env.CLAUDE_CODE_DISABLE_AUTO_MEMORY ?? '').trim())) return null
    for (const name of PROJECT_SETTINGS) {
      if ((await settingOf(join(cwd, name), 'autoMemoryEnabled')) === true) return name
    }
    return null
  },
  enabledBy: async (env: Env, cwd: string): Promise<string | null> => {
    const name = await claudeMemory.enabledIn(env, cwd)
    return name ? tFor(resolveCliLocale(env))('adapters.claude.enabledByProject', { name }) : null
  },
}

function shownSetting(value: unknown, t: ReturnType<typeof tFor>): string {
  return value === undefined ? t('adapters.common.unset') : JSON.stringify(value)
}

export async function preflightClaudeCode({ env }: { env: Env }): Promise<void> {
  await readSettings(claudeSettingsFile(env))
}

export async function setupClaudeCode(options: SetupOptions, io: SetupIo): Promise<number> {
  const { env, out, cwd } = io
  const t = tFor(resolveCliLocale(env))
  const file = claudeSettingsFile(env)
  const profile = profileFile('claude-code', env)

  if (options.undo) {
    const { settings, text } = await readSettings(file)
    const next = claudeMemory.restore(settings)
    const changes = claudeMemory.changed.filter(
      (key) => JSON.stringify(settings[key]) !== JSON.stringify(next[key]),
    )
    if (!changes.length) {
      out.write(`${t('adapters.claude.undoAlreadyEnabled', { file })}\n`)
    } else {
      out.write(`${file}\n`)
      for (const key of changes) {
        out.write(
          `${t('adapters.common.kvChange', { key, before: shownSetting(settings[key], t), after: shownSetting(next[key], t) })}\n`,
        )
      }
      if (!options.dryRun) {
        const backedUp = await safeWrite(file, serialize(next, text), text, {
          backup: !hasInlineSecret(text),
        })
        if (backedUp) out.write(`${t('adapters.common.settingsBackupCreated', { file })}\n`)
        else if (text !== null) out.write(`${t('adapters.common.settingsBackupKept', { file })}\n`)
        out.write(`${t('adapters.claude.undoEnabled')}\n`)
      }
    }
    const existingProfile = await readProfile('claude-code', env).catch(() => null)
    if (options.dryRun) {
      if (existingProfile) out.write(`${t('adapters.common.profileDelete', { profile })}\n`)
      out.write(`${t('adapters.common.dryRunNoWrite')}\n`)
      return 0
    }
    if (existingProfile && (await removeProfile('claude-code', env))) {
      out.write(`${t('adapters.common.profileDeleted', { profile })}\n`)
    }
    if (claudePluginActive(next, env)) {
      out.write(`${t('adapters.claude.uninstallHint')}\n`)
    }
    const by = claudeMemory.disabledBy(next, env)
    if (by) out.write(`${t('adapters.claude.undoStillDisabledBy', { source: by })}\n`)
    return 0
  }

  const wantsTarget = Boolean(
    options.requireTarget ||
    options.serverUrl !== undefined ||
    (env.KIOKU_SERVER_URL ?? '').trim() ||
    (env.KIOKU_API_KEY ?? '').trim(),
  )

  let target: { url: string; key: string; saved: { url: string; key: string } | null } | null = null
  if (wantsTarget) {
    await preflightClaudeCode({ env })
    target = await resolveTarget(
      { id: 'claude-code', name: 'Claude Code', runtimeFamily: 'claudecode' },
      options,
      {
        ...io,
        beforeLogin: () => preflightClaudeCode({ env }),
      },
    )
  }

  const { settings, text } = await readSettings(file)
  const next = claudeMemory.disable(settings)
  const changes = claudeMemory.changed.filter(
    (key) => JSON.stringify(settings[key]) !== JSON.stringify(next[key]),
  )
  const sameProfile = target
    ? Boolean(target.saved && target.saved.url === target.url && target.saved.key === target.key)
    : true

  if (!changes.length) {
    out.write(`${t('adapters.claude.alreadyDisabled', { file })}\n`)
  } else {
    out.write(`${file}\n`)
    for (const key of changes) {
      out.write(
        `${t('adapters.common.kvChange', { key, before: shownSetting(settings[key], t), after: shownSetting(next[key], t) })}\n`,
      )
    }
  }
  if (target) {
    if (sameProfile) out.write(`${t('adapters.common.fileNoChange', { file: profile })}\n`)
    else out.write(`${t('adapters.common.profileWrite', { profile })}\n`)
  }

  if (options.dryRun) {
    if (changes.length || target) out.write(`${t('adapters.common.dryRunNoWrite')}\n`)
    const again = await claudeMemory.enabledBy(env, cwd)
    if (again) out.write(`${t('adapters.claude.reenabledNotice', { source: again })}\n`)
    return 0
  }

  if (changes.length) {
    const backedUp = await safeWrite(file, serialize(next, text), text, {
      backup: !hasInlineSecret(text),
    })
    if (backedUp) out.write(`${t('adapters.common.settingsBackupCreated', { file })}\n`)
    else if (text !== null) out.write(`${t('adapters.common.settingsBackupKept', { file })}\n`)
    out.write(`${t('adapters.claude.disabledDone')}\n`)
  }
  if (target && !sameProfile) {
    await writeProfile('claude-code', { url: target.url, key: target.key }, env)
  }

  const again = await claudeMemory.enabledBy(env, cwd)
  if (again) out.write(`${t('adapters.claude.reenabledNotice', { source: again })}\n`)

  if (target) {
    out.write(`${t('adapters.claude.setupDone')}\n`)
    if (!claudePluginActive(next, env) && io.hints !== false) {
      out.write(`${t('adapters.claude.installPluginHint', { marketplace: MARKETPLACE })}\n`)
    }
  }
  return 0
}

export async function inspectClaudeCode(
  { env, cwd }: { env: Env; cwd: string },
  { ok, warn }: InspectCallbacks,
): Promise<void> {
  const t = tFor(resolveCliLocale(env))
  const { settings } = await readSettings(claudeSettingsFile(env))
  if (claudePluginActive(settings, env)) ok(t('adapters.claude.inspect.pluginOk'))
  else warn(t('adapters.claude.inspect.pluginMissing'))

  const by = claudeMemory.disabledBy(settings, env)
  const again = by ? await claudeMemory.enabledBy(env, cwd) : null
  if (again) {
    warn(t('adapters.claude.inspect.memoryReenabled', { disabledBy: by ?? '', enabledBy: again }))
  } else if (by) ok(t('adapters.claude.inspect.memoryDisabled', { source: by }))
  else warn(t('adapters.claude.inspect.memoryStillOn'))
}

export async function statusClaudeCode({
  env,
  cwd,
}: {
  env: Env
  cwd: string
}): Promise<PlatformStatus> {
  let settings: JsonSettings
  try {
    ;({ settings } = await readSettings(claudeSettingsFile(env)))
  } catch {
    return { plugin: null, memory: null }
  }
  const plugin = claudePluginActive(settings, env)
  const reenabledIn = await claudeMemory.enabledIn(env, cwd)
  if (reenabledIn) return { plugin, memory: 'on', reenabledIn }
  return { plugin, memory: claudeMemory.disabledBy(settings, env) ? 'off' : 'on' }
}
