// 插件自动安装、版本升级、安全卸载与连通性握手（whoami + MCP tools/list）

import { readFileSync } from 'node:fs'
import { cp, lstat, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { agyHome, bundledAgyDir, clearAgyPluginConfig, ensureAgyPluginEnabled } from './agy.ts'
import { whoami } from './api.ts'
import {
  capture,
  failureText,
  hasCommand,
  listTools,
  plain,
  profileDir,
  writeToolCache,
} from './core.ts'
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
import { OPENCODE_PLUGIN, opencodeHome } from './opencode.ts'
import { PLATFORMS } from './platforms.ts'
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
}: {
  srcDir: string
  targetDir: string
  label: string
  id: string
  upgrade?: boolean
  keepManual?: boolean
}): Promise<PluginInstallResult> {
  const st = await lstat(targetDir).catch(() => null)
  const marker = st?.isDirectory() ? await readManagedMarker(targetDir) : null

  if (st && !marker && keepManual) {
    return {
      id,
      status: 'already',
      message: `${label}目录已存在（手动管理：${plain(targetDir)}）`,
    }
  }
  if (marker && !upgrade) {
    return {
      id,
      status: 'already',
      message: `${label}已安装（版本 ${plain(marker.version ?? CLI_VERSION)}）`,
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
    message: `${marker ? '已更新' : '已安装'}${label}到 ${plain(targetDir)}`,
  }
}

async function copyBundledAgy({
  env,
  upgrade = false,
}: {
  env: Env
  upgrade?: boolean
}): Promise<PluginInstallResult> {
  const res = await copyManagedBundle({
    srcDir: bundledAgyDir(),
    targetDir: join(agyHome(env), 'plugins', 'kioku'),
    label: ' Antigravity 插件',
    id: 'agy',
    upgrade,
    keepManual: true,
  })
  const reenabled = await ensureAgyPluginEnabled(env).catch(() => false)
  if (reenabled) {
    if (res.status === 'already') {
      return {
        id: 'agy',
        status: upgrade ? 'upgraded' : 'installed',
        message: '已重新启用 Antigravity 插件（已解除 config.json 中的禁用状态）',
      }
    }
    return {
      ...res,
      message: `${res.message}（并已在 config.json 中启用）`,
    }
  }
  return res
}

export async function persistentGeminiDir(env: Env): Promise<string> {
  const targetDir = join(profileDir(env), 'plugins', 'gemini')
  await copyManagedBundle({
    srcDir: bundledGeminiDir(),
    targetDir,
    label: ' Gemini CLI 扩展',
    id: 'gemini',
    upgrade: true,
  })
  return targetDir
}

export async function persistentZcodeDir(env: Env): Promise<string> {
  const targetDir = join(profileDir(env), 'plugins', 'zcode')
  await copyManagedBundle({
    srcDir: bundledZcodeDir(),
    targetDir,
    label: ' ZCode 插件',
    id: 'zcode',
    upgrade: true,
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
  const platform = PLATFORMS[id]
  if (!platform) {
    return { id, status: 'failed', message: `不认识的平台 ${id}` }
  }

  const currentStatus = await platform.status({ env, cwd }).catch(() => ({ plugin: null }))
  if (currentStatus.plugin === true && !upgrade && id !== 'agy' && id !== 'dsh') {
    return { id, status: 'already', message: `${platform.name} 插件已安装` }
  }

  if (id === 'agy') {
    return copyBundledAgy({ env, upgrade })
  }

  if (id === 'opencode') {
    if (upgrade) {
      let upgradedFiles = 0
      for (const file of [join(opencodeHome(env), 'opencode.json'), join(cwd, 'opencode.json')]) {
        const loaded = await readSettings(file).catch(() => null)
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
          { backup: !hasInlineSecret(loaded.text) },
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
          message: `已更新 ${upgradedFiles} 处 OpenCode 插件配置为 ${OPENCODE_PLUGIN}${clearedCache ? '，并已清理旧缓存' : ''}`,
        }
      }
      if (clearedCache) {
        return {
          id,
          status: 'upgraded',
          message: '已清理旧版 OpenCode 插件缓存，重启 OpenCode（桌面端或 CLI）后将自动拉取最新版',
        }
      }
    }
    const commands = platform.install.commands.filter((cmd) => cmd !== 'opencode')
    return {
      id,
      status: currentStatus.plugin ? 'already' : 'manual',
      message: currentStatus.plugin
        ? 'OpenCode 已在 opencode.json 中登记插件（重启桌面端或 CLI 生效）'
        : '运行 kioku connect opencode（或 kioku setup opencode）自动写入 opencode.json',
      ...(commands.length ? { commands } : {}),
      after: platform.install.after,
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
        message: `${upgrade ? '已更新' : '已安装'} Claude Code 插件`,
      }
    }
    const presence = await detectPlatformPresence(id, env)
    const isAppOrIde = presence.surfaces.includes('desktop') || presence.surfaces.includes('ide')
    const commands = upgrade
      ? ['/plugin marketplace update', '/plugin update kioku@kioku']
      : platform.install.commands
    return {
      id,
      status: 'manual',
      message: res.found
        ? `未能自动${upgrade ? '更新' : '安装'} Claude Code 插件，请在 Claude Code 会话内手动执行`
        : isAppOrIde
          ? '未找到可执行 claude 命令，请在 Claude Code（IDE 扩展或桌面端 Code 标签页）会话内运行以下命令'
          : '未找到 claude 命令，请在 Claude Code 会话内运行以下命令',
      commands,
      after: platform.install.after,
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
        message: `${upgrade ? '已更新' : '已安装'} Codex 插件（打开 Codex 在 /hooks 或桌面端 Settings > Hooks 中信任钩子）`,
        after: platform.install.after,
      }
    }
    const presence = await detectPlatformPresence(id, env)
    const commands = upgrade
      ? [`${displayCmd} plugin marketplace upgrade kioku`, `${displayCmd} plugin add kioku@kioku`]
      : [
          `${displayCmd} plugin marketplace add lonelyman0108/kioku-plugins`,
          `${displayCmd} plugin add kioku@kioku`,
        ]
    const embeddedPrefix =
      detailed?.embeddedSurface === 'ide'
        ? '通过 IDE 扩展内置 Codex CLI'
        : '通过桌面端内置 Codex CLI'
    const message = found
      ? detailed?.source === 'embedded'
        ? `未能${embeddedPrefix} 自动${upgrade ? '更新' : '安装'}插件，请手动运行`
        : `未能自动${upgrade ? '更新' : '安装'} Codex 插件，手动运行`
      : presence.surfaces.includes('desktop')
        ? '未找到可用的 codex 命令（桌面端未检出内置 CLI），请安装 Codex CLI 后手动运行'
        : presence.surfaces.includes('ide')
          ? '未找到可用的 codex 命令（IDE 扩展未检出内置 CLI），请安装 Codex CLI 后手动运行'
          : '未找到 codex 命令，手动运行'
    return {
      id,
      status: 'manual',
      message,
      commands,
      after: platform.install.after,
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
        message: `${upgrade ? '已重新链接' : '已链接'} Gemini CLI 扩展（${plain(targetDir)}）`,
      }
    }
    if (upgrade && (await isGeminiLinkedTo(env, targetDir))) {
      return {
        id,
        status: 'upgraded',
        message: `已原地更新 Gemini CLI 扩展（${plain(targetDir)}）`,
      }
    }
    const quotedTarget = /\s/.test(targetDir) ? `"${targetDir}"` : targetDir
    const after =
      process.platform === 'win32'
        ? `${platform.install.after}（Windows 下创建目录链接需开启系统「开发者模式」或改用目录复制）`
        : platform.install.after
    return {
      id,
      status: 'manual',
      message: res.found
        ? '未能自动链接 Gemini CLI 扩展，手动运行'
        : '未找到 gemini 命令，手动运行',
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
        message: `${upgrade ? '已更新' : '已安装'} pi 扩展`,
      }
    }
    return {
      id,
      status: 'manual',
      message: res.found ? '未能自动安装 pi 扩展，请手动运行' : '未找到 pi 命令，请手动运行',
      commands: platform.install.commands,
      after: platform.install.after,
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
        message: `${upgrade ? '已更新' : '已安装'} Hermes 记忆提供方`,
      }
    }
    const presence = await detectPlatformPresence(id, env)
    return {
      id,
      status: 'manual',
      message: res.found
        ? '未能自动安装 Hermes 插件，手动运行'
        : presence.surfaces.includes('desktop')
          ? '未找到 hermes 命令（Hermes 桌面端安装记忆提供方需使用 hermes CLI，安装后手动运行）'
          : '未找到 hermes 命令，手动运行',
      commands: platform.install.commands,
      after: platform.install.after,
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
      const restartNote = restartRes.ok
        ? '并重启网关'
        : '（若网关正在运行，手动执行 openclaw gateway restart）'
      return {
        id,
        status: upgrade ? 'upgraded' : 'installed',
        message: `${upgrade ? '已更新' : '已安装'} OpenClaw 插件${restartNote}`,
      }
    }
    const presence = await detectPlatformPresence(id, env)
    return {
      id,
      status: 'manual',
      message: installRes.found
        ? '未能自动安装 OpenClaw 插件，手动运行'
        : presence.surfaces.includes('desktop')
          ? '未找到 openclaw 命令（OpenClaw 桌面端需通过 openclaw 命令行安装插件，安装后手动运行）'
          : '未找到 openclaw 命令，手动运行',
      commands: platform.install.commands,
      after: platform.install.after,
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
          ? `未找到 zcode 命令（已准备本地插件目录 ${safeTarget}）：可在 ZCode 桌面端插件市场添加该本地路径并启用 kioku，或安装 zcode CLI 后手动运行`
          : '未找到 zcode 命令，手动运行',
        commands: manualCommands,
        after: isDesktop
          ? `纯桌面端可在 ZCode「插件市场」添加本地路径 ${safeTarget} 安装并启用 kioku@kioku；${platform.install.after}`
          : `也可在 ZCode 桌面端插件市场添加本地路径 ${safeTarget} 安装并启用 kioku；${platform.install.after}`,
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
        message: '未能自动注册 ZCode 插件市场，手动运行',
        commands: manualCommands,
        after: platform.install.after,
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
        message: `${upgrade ? '已更新并启用' : '已安装并启用'} ZCode 插件（${plain(targetDir)}）`,
      }
    }
    return {
      id,
      status: 'manual',
      message: '未能自动安装或启用 ZCode 插件，手动运行',
      commands: manualCommands,
      after: platform.install.after,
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
      message: `DeepSeek Harness 插件已安装（profile：${installed.map(plain).join('、')}）`,
    }
  }

  const bin = resolvePlatformCommand(id, env)
  const commandsFor = (profiles: string[]) =>
    profiles.length
      ? profiles.map(
          (p) => `dsh plugin --profile ${plain(p)} add github:lonelyman0108/kioku-plugins`,
        )
      : platform.install.commands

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
        message: `${upgrade ? '已更新' : '已安装'} DeepSeek Harness 插件（profile：${succeeded.map(plain).join('、')}）`,
      }
    }
    const desktopFailed = failed.includes('desktop')
    const doneNote = succeeded.length ? `（已完成：${succeeded.map(plain).join('、')}）` : ''
    const lockHint = desktopFailed
      ? '；若桌面端正在运行，请先退出 DeepSeek Harness 桌面端后重试'
      : ''
    return {
      id,
      status: 'manual',
      message: `未能自动${upgrade ? '更新' : '安装'} DeepSeek Harness 的 ${failed.map(plain).join('、')} profile 插件${doneNote}${lockHint}`,
      commands: commandsFor(failed),
      after: desktopFailed
        ? '请先退出 DeepSeek Harness 桌面端，运行上述命令后重启生效'
        : platform.install.after,
    }
  }

  if (!bin && hasDesktop) {
    return {
      id,
      status: 'manual',
      message:
        '未找到 dsh 命令，请在 DeepSeek Harness 桌面端菜单点击「Manage dsh Command…」安装命令行后，退出桌面端再运行',
      commands: commandsFor(targets.length ? targets : ['desktop']),
      after:
        '桌面端使用 desktop profile（执行前请先退出桌面端避免锁冲突），CLI 使用 web、tui 等 profile',
    }
  }

  return {
    id,
    status: 'manual',
    message: !bin
      ? '未找到 dsh 命令，请安装 dsh 后在目标 profile 上运行'
      : 'DeepSeek Harness 需按 profile 分别安装扩展，请在要使用的 profile 上运行',
    commands: commandsFor(targets),
    after: platform.install.after,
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
  try {
    const who = await whoami(config)
    let tools: Array<{ name: string; description?: string }> = []
    try {
      tools = (await listTools(config)) as Array<{ name: string; description?: string }>
      if (id === 'openclaw' && tools.length) {
        await writeToolCache('openclaw', { url: config.url, tools }, env).catch(() => {})
      }
    } catch {
      // MCP 握手失败不阻断身份验证展示
      return { ok: true, who }
    }
    return { ok: true, who, tools, toolCount: tools.length }
  } catch (err) {
    return { ok: false, problem: failureText(err) }
  }
}

export function formatHandshakeLines(report: HandshakeReport): string[] {
  if (!report.ok || !report.who) {
    return [`✗ 连通测试失败：${report.problem ?? '未知错误'}`]
  }
  const { who, toolCount } = report
  const writeText = who.key.canWrite ? '可写' : '只读'
  const credText = who.key.canResolveCredentials ? '允许凭据注入' : '禁止凭据注入'
  const realmText =
    who.key.allowedRealms === null
      ? '全部场域'
      : who.key.allowedRealms.length
        ? `场域 ${who.key.allowedRealms.map((r) => plain(r)).join('、')}`
        : '仅通用记忆'
  const envNote = who.key.envs.length
    ? ` · 环境 ${who.key.envs.map((e) => plain(e)).join('、')}`
    : ''
  const mcpNote = typeof toolCount === 'number' ? ` · MCP 工具 ${toolCount} 个` : ''
  return [
    `✓ 握手成功：${plain(who.key.name)}（${plain(who.key.prefix)}） · 账号 ${plain(who.accountName)}${mcpNote}`,
    `  ${writeText} · ${credText} · ${realmText}${envNote}`,
  ]
}
