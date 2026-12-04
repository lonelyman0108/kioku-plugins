// 插件自动安装、版本升级、安全卸载与连通性握手（whoami + MCP tools/list）

import { readFileSync } from 'node:fs'
import { cp, lstat, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { agyHome, bundledAgyDir, clearAgyPluginConfig, ensureAgyPluginEnabled } from './agy.ts'
import { fetchMcpTools, whoami } from './api.ts'
import { capture, failureText, hasCommand, plain, profileDir, writeToolCache } from './core.ts'
import {
  detectPlatformPresence,
  formatPlatformCmd,
  hasExplicitOrHostHome,
  resolvePlatformCommand,
  resolvePlatformCommandDetailed,
  userHomeOf,
} from './detection.ts'
import { existingDshProfiles, installedProfiles } from './dsh.ts'
import { hasInlineSecret, readSettings, safeWrite, serialize } from './files.ts'
import { bundledGeminiDir, geminiHome } from './gemini.ts'
import { getLocale, resolveCliLocale, tFor, type Locale } from './i18n/index.ts'
import { OPENCODE_PLUGIN, opencodeHome } from './opencode.ts'
import { getPlatformInstallGuide, PLATFORMS } from './platforms.ts'
import type { Env, TargetConfig, WhoamiResponse } from './types.ts'
import { stripAnsi } from './ui/width.ts'
import { bundledZcodeDir } from './zcode.ts'

export const CLI_VERSION = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string
  }
).version
const MANAGED_MARKER = '.kioku-managed.json'
const EXCLUDE_ASSETS = new Set(['node_modules', '__tests__', '.vitest', '.DS_Store', 'coverage'])

export interface PluginInstallResult {
  id: string
  status: 'installed' | 'upgraded' | 'already' | 'manual' | 'failed'
  message: string
  commands?: string[]
  after?: string
}

async function readManagedMarker(
  dir: string,
): Promise<{ version?: string; managedBy?: string } | null> {
  try {
    const raw = await readFile(join(dir, MANAGED_MARKER), 'utf8')
    const parsed = JSON.parse(raw) as { version?: string; managedBy?: string } | null
    if (parsed && parsed.managedBy === '@kioku-memory/cli') return parsed
    return null
  } catch {
    return null
  }
}

async function copyManagedBundle({
  srcDir,
  targetDir,
  label,
  id,
  upgrade = false,
  keepManual = false,
  locale,
}: {
  srcDir: string
  targetDir: string
  label: string
  id: string
  upgrade?: boolean
  keepManual?: boolean
  locale: Locale
}): Promise<PluginInstallResult> {
  const tr = tFor(locale)
  const st = await lstat(targetDir).catch(() => null)
  const marker = st?.isDirectory() ? await readManagedMarker(targetDir) : null

  if (st && !marker && keepManual) {
    return {
      id,
      status: 'already',
      message: tr('common.installer.manualDirExists', { label, dir: plain(targetDir) }),
    }
  }
  if (marker && !upgrade) {
    return {
      id,
      status: 'already',
      message: tr('common.installer.alreadyInstalledVersion', {
        label,
        version: plain(marker.version ?? CLI_VERSION),
      }),
    }
  }

  await rm(targetDir, { recursive: true, force: true })
  await mkdir(targetDir, { recursive: true })
  await cp(srcDir, targetDir, {
    recursive: true,
    filter: (src) => !EXCLUDE_ASSETS.has(src.split(/[/\\]/).pop() ?? ''),
  })
  await writeFile(
    join(targetDir, MANAGED_MARKER),
    `${JSON.stringify({ name: 'kioku', managedBy: '@kioku-memory/cli', version: CLI_VERSION, updatedAt: new Date().toISOString() }, null, 2)}\n`,
  )
  return {
    id,
    status: marker ? 'upgraded' : 'installed',
    message: marker
      ? tr('common.installer.bundleUpgraded', { label, dir: plain(targetDir) })
      : tr('common.installer.bundleInstalled', { label, dir: plain(targetDir) }),
  }
}

async function copyBundledAgy({
  env,
  upgrade = false,
}: {
  env: Env
  upgrade?: boolean
}): Promise<PluginInstallResult> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const res = await copyManagedBundle({
    srcDir: bundledAgyDir(),
    targetDir: join(agyHome(env), 'plugins', 'kioku'),
    label: tr('common.installer.labelAgy'),
    id: 'agy',
    upgrade,
    keepManual: true,
    locale,
  })
  const reenabled = await ensureAgyPluginEnabled(env).catch(() => false)
  if (reenabled) {
    if (res.status === 'already') {
      return {
        id: 'agy',
        status: upgrade ? 'upgraded' : 'installed',
        message: tr('common.installer.agyReenabled'),
      }
    }
    return {
      ...res,
      message: tr('common.installer.agyEnabledSuffix', { message: res.message }),
    }
  }
  return res
}

export async function persistentGeminiDir(env: Env): Promise<string> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const targetDir = join(profileDir(env), 'plugins', 'gemini')
  await copyManagedBundle({
    srcDir: bundledGeminiDir(),
    targetDir,
    label: tr('common.installer.labelGemini'),
    id: 'gemini',
    upgrade: true,
    locale,
  })
  return targetDir
}

export async function persistentZcodeDir(env: Env): Promise<string> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const targetDir = join(profileDir(env), 'plugins', 'zcode')
  await copyManagedBundle({
    srcDir: bundledZcodeDir(),
    targetDir,
    label: tr('common.installer.labelZcode'),
    id: 'zcode',
    upgrade: true,
    locale,
  })
  return targetDir
}

export async function removeManagedAgyPlugin({ env }: { env: Env }): Promise<boolean> {
  const targetDir = join(agyHome(env), 'plugins', 'kioku')
  const marker = await readManagedMarker(targetDir)
  if (!marker) return false
  await rm(targetDir, { recursive: true, force: true })
  await clearAgyPluginConfig(env).catch(() => {})
  return true
}

async function isGeminiLinkedTo(env: Env, targetDir: string): Promise<boolean> {
  try {
    const [linkedReal, targetReal] = await Promise.all([
      realpath(join(geminiHome(env), 'extensions', 'kioku')),
      realpath(targetDir),
    ])
    return process.platform === 'win32'
      ? linkedReal.toLowerCase() === targetReal.toLowerCase()
      : linkedReal === targetReal
  } catch {
    return false
  }
}

async function runCliSteps(
  bin: string,
  steps: string[][],
  env: Env,
  timeout = 60_000,
): Promise<{ ok: boolean; found: boolean }> {
  if (!hasCommand(bin, env)) return { ok: false, found: false }
  for (const args of steps) {
    const res = await capture(bin, args, env, { timeout })
    if (!res.found) return { ok: false, found: false }
    if (!res.ok) return { ok: false, found: true }
  }
  return { ok: true, found: true }
}

export async function installPlugin(
  id: string,
  { env, cwd = process.cwd(), upgrade = false }: { env: Env; cwd?: string; upgrade?: boolean },
): Promise<PluginInstallResult> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const platform = PLATFORMS[id]
  if (!platform) {
    return { id, status: 'failed', message: tr('common.installer.unknownPlatform', { id }) }
  }
  const guide = getPlatformInstallGuide(id, locale)

  const currentStatus = await platform.status({ env, cwd }).catch(() => ({ plugin: null }))
  if (currentStatus.plugin === true && !upgrade && id !== 'agy' && id !== 'dsh') {
    return {
      id,
      status: 'already',
      message: tr('common.installer.alreadyInstalled', { name: platform.name }),
    }
  }

  if (id === 'agy') {
    return copyBundledAgy({ env, upgrade })
  }

  if (id === 'opencode') {
    if (upgrade) {
      let upgradedFiles = 0
      for (const file of [join(opencodeHome(env), 'opencode.json'), join(cwd, 'opencode.json')]) {
        const loaded = await readSettings(file, locale).catch(() => null)
        if (!loaded || loaded.text === null || !Array.isArray(loaded.settings.plugin)) continue
        let changed = false
        const replaced = loaded.settings.plugin.map((entry) => {
          if (typeof entry === 'string' && /^@kioku-memory\/plugin-opencode@/.test(entry.trim())) {
            changed = true
            return OPENCODE_PLUGIN
          }
          return entry
        })
        if (!changed) continue
        const deduped = [...new Set(replaced)]
        await safeWrite(
          file,
          serialize({ ...loaded.settings, plugin: deduped }, loaded.text),
          loaded.text,
          { backup: !hasInlineSecret(loaded.text), locale },
        )
        upgradedFiles++
      }
      // 清理 OpenCode 本地旧版 npm 插件缓存，确保桌面端与 CLI 重启后拉取最新版本
      let clearedCache = false
      const cacheBase =
        env.XDG_CACHE_HOME || (hasExplicitOrHostHome(env) ? join(userHomeOf(env), '.cache') : null)
      if (cacheBase) {
        const cachePkgDir = join(
          cacheBase,
          'opencode',
          'node_modules',
          '@kioku-memory',
          'plugin-opencode',
        )
        const cacheStat = await lstat(cachePkgDir).catch(() => null)
        if (cacheStat?.isDirectory()) {
          const cachedLifecycle = await readFile(
            join(cachePkgDir, 'lib', 'lifecycle.mjs'),
            'utf8',
          ).catch(() => null)
          const cachedPkg = await readFile(join(cachePkgDir, 'package.json'), 'utf8')
            .then((raw) => JSON.parse(raw) as { version?: unknown })
            .catch(() => null)
          const isOld =
            (cachedLifecycle !== null && !cachedLifecycle.includes('deviceKeyOf')) ||
            (typeof cachedPkg?.version === 'string' && cachedPkg.version !== CLI_VERSION)
          if (upgradedFiles > 0 || isOld) {
            await rm(cachePkgDir, { recursive: true, force: true }).catch(() => {})
            clearedCache = true
          }
        }
      }
      if (upgradedFiles > 0) {
        return {
          id,
          status: 'upgraded',
          message: clearedCache
            ? tr('common.installer.opencodeUpgradedWithCache', {
                count: upgradedFiles,
                plugin: OPENCODE_PLUGIN,
              })
            : tr('common.installer.opencodeUpgraded', {
                count: upgradedFiles,
                plugin: OPENCODE_PLUGIN,
              }),
        }
      }
      if (clearedCache) {
        return {
          id,
          status: 'upgraded',
          message: tr('common.installer.opencodeCacheCleared'),
        }
      }
    }
    const commands = guide.commands.filter((cmd) => cmd !== 'opencode')
    return {
      id,
      status: currentStatus.plugin ? 'already' : 'manual',
      message: currentStatus.plugin
        ? tr('common.installer.opencodeRegistered')
        : tr('common.installer.opencodeRunConnect'),
      ...(commands.length ? { commands } : {}),
      after: guide.after,
    }
  }

  if (id === 'claude-code') {
    const detailed = resolvePlatformCommandDetailed(id, env)
    const bin = detailed?.cmd ?? platform.command(env)
    const steps = upgrade
      ? [
          ['plugin', 'marketplace', 'update'],
          ['plugin', 'update', 'kioku@kioku'],
        ]
      : [
          ['plugin', 'marketplace', 'add', 'lonelyman0108/kioku-plugins'],
          ['plugin', 'install', 'kioku@kioku'],
        ]
    const res = await runCliSteps(bin, steps, env)
    if (res.ok) {
      return {
        id,
        status: upgrade ? 'upgraded' : 'installed',
        message: upgrade
          ? tr('common.installer.claudeUpgraded')
          : tr('common.installer.claudeInstalled'),
      }
    }
    const presence = await detectPlatformPresence(id, env)
    const isAppOrIde = presence.surfaces.includes('desktop') || presence.surfaces.includes('ide')
    const commands = upgrade
      ? ['/plugin marketplace update', '/plugin update kioku@kioku']
      : guide.commands
    return {
      id,
      status: 'manual',
      message: res.found
        ? upgrade
          ? tr('common.installer.claudeAutoUpgradeFailed')
          : tr('common.installer.claudeAutoInstallFailed')
        : isAppOrIde
          ? tr('common.installer.claudeNoCmdApp')
          : tr('common.installer.claudeNoCmd'),
      commands,
      after: guide.after,
    }
  }

  if (id === 'codex') {
    const detailed = resolvePlatformCommandDetailed(id, env)
    const bin = detailed?.cmd ?? platform.command(env)
    const displayCmd = formatPlatformCmd(id, env)
    let ok = false
    let found = false
    if (hasCommand(bin, env)) {
      found = true
      if (upgrade) {
        const upNamed = await capture(bin, ['plugin', 'marketplace', 'upgrade', 'kioku'], env, {
          timeout: 60_000,
        })
        if (!upNamed.found) {
          found = false
        } else {
          let mpOk = upNamed.ok
          if (!mpOk) {
            const upAll = await capture(bin, ['plugin', 'marketplace', 'upgrade'], env, {
              timeout: 60_000,
            })
            mpOk = upAll.ok
          }
          if (mpOk) {
            const added = await capture(bin, ['plugin', 'add', 'kioku@kioku'], env, {
              timeout: 60_000,
            })
            ok = added.ok
          }
        }
      } else {
        const mpAdd = await capture(
          bin,
          ['plugin', 'marketplace', 'add', 'lonelyman0108/kioku-plugins'],
          env,
          { timeout: 60_000 },
        )
        if (!mpAdd.found) {
          found = false
        } else {
          // 市场已存在时 marketplace add 可能返回非 0，继续尝试 plugin add
          const added = await capture(bin, ['plugin', 'add', 'kioku@kioku'], env, {
            timeout: 60_000,
          })
          ok = added.ok
        }
      }
    }
    if (ok) {
      return {
        id,
        status: upgrade ? 'upgraded' : 'installed',
        message: upgrade
          ? tr('common.installer.codexUpgraded')
          : tr('common.installer.codexInstalled'),
        after: guide.after,
      }
    }
    const presence = await detectPlatformPresence(id, env)
    const commands = upgrade
      ? [`${displayCmd} plugin marketplace upgrade kioku`, `${displayCmd} plugin add kioku@kioku`]
      : [
          `${displayCmd} plugin marketplace add lonelyman0108/kioku-plugins`,
          `${displayCmd} plugin add kioku@kioku`,
        ]
    const message = found
      ? detailed?.source === 'embedded'
        ? detailed.embeddedSurface === 'ide'
          ? upgrade
            ? tr('common.installer.codexEmbeddedIdeUpgradeFailed')
            : tr('common.installer.codexEmbeddedIdeInstallFailed')
          : upgrade
            ? tr('common.installer.codexEmbeddedDesktopUpgradeFailed')
            : tr('common.installer.codexEmbeddedDesktopInstallFailed')
        : upgrade
          ? tr('common.installer.codexAutoUpgradeFailed')
          : tr('common.installer.codexAutoInstallFailed')
      : presence.surfaces.includes('desktop')
        ? tr('common.installer.codexNoCmdDesktop')
        : presence.surfaces.includes('ide')
          ? tr('common.installer.codexNoCmdIde')
          : tr('common.installer.codexNoCmd')
    return {
      id,
      status: 'manual',
      message,
      commands,
      after: guide.after,
    }
  }

  if (id === 'gemini') {
    const bin = resolvePlatformCommand(id, env) ?? platform.command(env)
    const targetDir = await persistentGeminiDir(env)
    const res = await runCliSteps(bin, [['extensions', 'link', targetDir]], env)
    if (res.ok) {
      return {
        id,
        status: upgrade ? 'upgraded' : 'installed',
        message: upgrade
          ? tr('common.installer.geminiRelinked', { dir: plain(targetDir) })
          : tr('common.installer.geminiLinked', { dir: plain(targetDir) }),
      }
    }
    if (upgrade && (await isGeminiLinkedTo(env, targetDir))) {
      return {
        id,
        status: 'upgraded',
        message: tr('common.installer.geminiInPlaceUpgraded', { dir: plain(targetDir) }),
      }
    }
    const quotedTarget = /\s/.test(targetDir) ? `"${targetDir}"` : targetDir
    const after =
      process.platform === 'win32'
        ? tr('common.installer.geminiWinAfter', { after: guide.after })
        : guide.after
    return {
      id,
      status: 'manual',
      message: res.found
        ? tr('common.installer.geminiLinkFailed')
        : tr('common.installer.geminiNoCmd'),
      commands: [`gemini extensions link ${quotedTarget}`],
      after,
    }
  }

  if (id === 'pi') {
    const bin = resolvePlatformCommand(id, env) ?? platform.command(env)
    const step = upgrade
      ? ['update', 'git:github.com/lonelyman0108/kioku-plugins']
      : ['install', 'git:github.com/lonelyman0108/kioku-plugins']
    const res = await runCliSteps(bin, [step], env)
    if (res.ok) {
      return {
        id,
        status: upgrade ? 'upgraded' : 'installed',
        message: upgrade ? tr('common.installer.piUpgraded') : tr('common.installer.piInstalled'),
      }
    }
    return {
      id,
      status: 'manual',
      message: res.found ? tr('common.installer.piInstallFailed') : tr('common.installer.piNoCmd'),
      commands: guide.commands,
      after: guide.after,
    }
  }

  if (id === 'hermes') {
    const bin = resolvePlatformCommand(id, env) ?? platform.command(env)
    const res = await runCliSteps(
      bin,
      [['plugins', 'install', 'lonelyman0108/kioku-plugins/plugins/hermes', '--enable']],
      env,
      120_000,
    )
    if (res.ok) {
      return {
        id,
        status: upgrade ? 'upgraded' : 'installed',
        message: upgrade
          ? tr('common.installer.hermesUpgraded')
          : tr('common.installer.hermesInstalled'),
      }
    }
    const presence = await detectPlatformPresence(id, env)
    return {
      id,
      status: 'manual',
      message: res.found
        ? tr('common.installer.hermesInstallFailed')
        : presence.surfaces.includes('desktop')
          ? tr('common.installer.hermesNoCmdDesktop')
          : tr('common.installer.hermesNoCmd'),
      commands: guide.commands,
      after: guide.after,
    }
  }

  if (id === 'openclaw') {
    const bin = resolvePlatformCommand(id, env) ?? platform.command(env)
    const installRes = upgrade
      ? await (async () => {
          const updated = await runCliSteps(bin, [['plugins', 'update', 'kioku']], env, 120_000)
          if (updated.ok) return updated
          return runCliSteps(
            bin,
            [['plugins', 'install', 'npm:@kioku-memory/openclaw']],
            env,
            120_000,
          )
        })()
      : await runCliSteps(bin, [['plugins', 'install', 'npm:@kioku-memory/openclaw']], env, 120_000)
    if (installRes.ok) {
      const restartRes = await capture(bin, ['gateway', 'restart'], env, { timeout: 30_000 })
      const note = restartRes.ok
        ? tr('common.installer.openclawRestarted')
        : tr('common.installer.openclawRestartHint')
      return {
        id,
        status: upgrade ? 'upgraded' : 'installed',
        message: upgrade
          ? tr('common.installer.openclawUpgraded', { note })
          : tr('common.installer.openclawInstalled', { note }),
      }
    }
    const presence = await detectPlatformPresence(id, env)
    return {
      id,
      status: 'manual',
      message: installRes.found
        ? tr('common.installer.openclawInstallFailed')
        : presence.surfaces.includes('desktop')
          ? tr('common.installer.openclawNoCmdDesktop')
          : tr('common.installer.openclawNoCmd'),
      commands: guide.commands,
      after: guide.after,
    }
  }

  if (id === 'zcode') {
    const bin = resolvePlatformCommand(id, env) ?? platform.command(env)
    const targetDir = await persistentZcodeDir(env)
    const safeTarget = plain(targetDir)
    const quotedTarget = /\s/.test(safeTarget) ? `"${safeTarget}"` : safeTarget
    const manualCommands = [
      `zcode plugins marketplace add ${quotedTarget}`,
      'zcode plugins install kioku@kioku',
      'zcode plugins enable kioku@kioku',
    ]
    if (!hasCommand(bin, env)) {
      const presence = await detectPlatformPresence(id, env)
      const isDesktop = presence.surfaces.includes('desktop')
      return {
        id,
        status: 'manual',
        message: isDesktop
          ? tr('common.installer.zcodeNoCmdDesktop', { dir: safeTarget })
          : tr('common.installer.zcodeNoCmd'),
        commands: manualCommands,
        after: isDesktop
          ? tr('common.installer.zcodeAfterDesktop', { dir: safeTarget, after: guide.after })
          : tr('common.installer.zcodeAfterCli', { dir: safeTarget, after: guide.after }),
      }
    }
    await capture(bin, ['plugins', 'marketplace', 'remove', 'kioku'], env, { timeout: 30_000 })
    const added = await capture(bin, ['plugins', 'marketplace', 'add', targetDir], env, {
      timeout: 60_000,
    })
    if (!added.ok) {
      return {
        id,
        status: 'manual',
        message: tr('common.installer.zcodeMarketFailed'),
        commands: manualCommands,
        after: guide.after,
      }
    }
    const listed = await capture(bin, ['plugins', 'list'], env, { timeout: 30_000 })
    const alreadyListed = listed.ok && /\bkioku@kioku\b/.test(stripAnsi(listed.stdout))
    let installedOk = true
    if (alreadyListed) {
      const updated = await capture(bin, ['plugins', 'update', 'kioku@kioku'], env, {
        timeout: 60_000,
      })
      if (!updated.ok) {
        await capture(bin, ['plugins', 'uninstall', 'kioku@kioku'], env, { timeout: 30_000 })
        const reinstalled = await capture(bin, ['plugins', 'install', 'kioku@kioku'], env, {
          timeout: 60_000,
        })
        installedOk = reinstalled.ok
      }
    } else {
      const installed = await capture(bin, ['plugins', 'install', 'kioku@kioku'], env, {
        timeout: 60_000,
      })
      installedOk = installed.ok
    }
    const enabled = installedOk
      ? await capture(bin, ['plugins', 'enable', 'kioku@kioku'], env, { timeout: 30_000 })
      : { ok: false }
    if (installedOk && enabled.ok) {
      return {
        id,
        status: upgrade ? 'upgraded' : 'installed',
        message: upgrade
          ? tr('common.installer.zcodeUpgraded', { dir: plain(targetDir) })
          : tr('common.installer.zcodeInstalled', { dir: plain(targetDir) }),
      }
    }
    return {
      id,
      status: 'manual',
      message: tr('common.installer.zcodeInstallFailed'),
      commands: manualCommands,
      after: guide.after,
    }
  }

  // DeepSeek Harness 按 profile 隔离：优先自动适配已存在的 profile 与桌面端 desktop profile
  const [existing, installed, presence] = await Promise.all([
    existingDshProfiles(env),
    installedProfiles(env),
    detectPlatformPresence(id, env),
  ])
  const hasDesktop = presence.surfaces.includes('desktop') || existing.includes('desktop')
  const desired = [...new Set([...existing, ...(hasDesktop ? ['desktop'] : [])])]
  const targets = upgrade
    ? installed.length
      ? installed
      : desired
    : desired.filter((name) => !installed.includes(name))

  if (!upgrade && desired.length > 0 && targets.length === 0) {
    return {
      id,
      status: 'already',
      message: tr('common.installer.dshAlready', { profiles: installed.map(plain).join(sep) }),
    }
  }

  const bin = resolvePlatformCommand(id, env)
  const commandsFor = (profiles: string[]) =>
    profiles.length
      ? profiles.map(
          (p) => `dsh plugin --profile ${plain(p)} add github:lonelyman0108/kioku-plugins`,
        )
      : guide.commands

  if (bin && targets.length && hasCommand(bin, env)) {
    const succeeded: string[] = []
    const failed: string[] = []
    for (const profileName of targets) {
      const res = await capture(
        bin,
        ['plugin', '--profile', profileName, 'add', 'github:lonelyman0108/kioku-plugins'],
        env,
        { timeout: 120_000 },
      )
      if (res.ok) succeeded.push(profileName)
      else failed.push(profileName)
    }
    if (!failed.length) {
      return {
        id,
        status: upgrade ? 'upgraded' : 'installed',
        message: upgrade
          ? tr('common.installer.dshUpgraded', { profiles: succeeded.map(plain).join(sep) })
          : tr('common.installer.dshInstalled', { profiles: succeeded.map(plain).join(sep) }),
      }
    }
    const desktopFailed = failed.includes('desktop')
    const doneNote = succeeded.length
      ? tr('common.installer.dshDoneNote', { profiles: succeeded.map(plain).join(sep) })
      : ''
    const lockHint = desktopFailed ? tr('common.installer.dshLockHint') : ''
    return {
      id,
      status: 'manual',
      message: upgrade
        ? tr('common.installer.dshAutoUpgradeFailed', {
            profiles: failed.map(plain).join(sep),
            doneNote,
            lockHint,
          })
        : tr('common.installer.dshAutoInstallFailed', {
            profiles: failed.map(plain).join(sep),
            doneNote,
            lockHint,
          }),
      commands: commandsFor(failed),
      after: desktopFailed ? tr('common.installer.dshDesktopAfter') : guide.after,
    }
  }

  if (!bin && hasDesktop) {
    return {
      id,
      status: 'manual',
      message: tr('common.installer.dshNoCmdDesktop'),
      commands: commandsFor(targets.length ? targets : ['desktop']),
      after: tr('common.installer.dshNoCmdDesktopAfter'),
    }
  }

  return {
    id,
    status: 'manual',
    message: !bin ? tr('common.installer.dshNoCmd') : tr('common.installer.dshPerProfile'),
    commands: commandsFor(targets),
    after: guide.after,
  }
}

export interface HandshakeReport {
  ok: boolean
  who?: WhoamiResponse
  tools?: Array<{ name: string; description?: string }>
  toolCount?: number
  problem?: string
}

export async function verifyConnectionHandshake(
  id: string,
  config: TargetConfig,
  { env }: { env: Env },
): Promise<HandshakeReport> {
  const locale = resolveCliLocale(env)
  try {
    const who = await whoami(config, locale)
    let tools: Array<{ name: string; description?: string }> = []
    try {
      tools = await fetchMcpTools(config, undefined, locale)
      if (id === 'openclaw' && tools.length) {
        await writeToolCache('openclaw', { url: config.url, key: config.key, tools }, env).catch(
          () => {},
        )
      }
    } catch {
      // MCP 握手失败不阻断身份验证展示
      return { ok: true, who }
    }
    return { ok: true, who, tools, toolCount: tools.length }
  } catch (err) {
    return { ok: false, problem: failureText(err, locale) }
  }
}

export function formatHandshakeLines(
  report: HandshakeReport,
  locale: Locale = getLocale(),
): string[] {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  if (!report.ok || !report.who) {
    return [
      tr('common.installer.handshakeFailed', {
        problem: report.problem ?? tr('common.installer.unknownError'),
      }),
    ]
  }
  const { who, toolCount } = report
  const writeText = who.key.canWrite ? tr('common.doctor.writable') : tr('common.doctor.readonly')
  const credText = who.key.canResolveCredentials
    ? tr('common.installer.credAllowed')
    : tr('common.installer.credDenied')
  const realmText =
    who.key.allowedRealms === null
      ? tr('common.installer.allRealms')
      : who.key.allowedRealms.length
        ? tr('common.installer.someRealms', {
            realms: who.key.allowedRealms.map((r) => plain(r)).join(sep),
          })
        : tr('common.installer.generalOnly')
  const envNote = who.key.envs.length
    ? tr('common.installer.envNote', { envs: who.key.envs.map((e) => plain(e)).join(sep) })
    : ''
  const mcpNote =
    typeof toolCount === 'number' ? tr('common.installer.mcpNote', { count: toolCount }) : ''
  return [
    tr('common.installer.handshakeOk', {
      name: plain(who.key.name),
      prefix: plain(who.key.prefix),
      account: plain(who.accountName),
      mcpNote,
    }),
    `  ${writeText} · ${credText} · ${realmText}${envNote}`,
  ]
}
