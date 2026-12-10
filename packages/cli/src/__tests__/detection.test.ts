import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { Readable } from 'node:stream'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { connectCommand } from '../commands/manage.ts'
import { statusCommand } from '../commands/status.ts'
import { writeProfile } from '../core.ts'
import {
  detectPlatformPresence,
  formatPlatformCmd,
  formatPlatformSurfaces,
  localAppDataOf,
  resolvePlatformCommand,
  resolvePlatformCommandDetailed,
  roamingAppDataOf,
  t3HomeOf,
} from '../detection.ts'
import { resolveIdentity, writeCliPreferences } from '../identity.ts'
import { detectPlatform } from '../platforms.ts'
import { SOURCES } from '../sources.ts'
import type { Env } from '../types.ts'

function writeExec(file: string, content = '#!/bin/sh\nexit 0\n'): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content, 'utf8')
  if (process.platform !== 'win32') chmodSync(file, 0o755)
}

function writeBin(file: string, content = 'MZ-stub'): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content, 'utf8')
}

function makeIsolatedEnv(root: string, extra: Env = {}): Env {
  return {
    HOME: root,
    USERPROFILE: root,
    LOCALAPPDATA: join(root, 'LocalAppData'),
    APPDATA: join(root, 'RoamingAppData'),
    ProgramFiles: join(root, 'ProgramFiles'),
    XDG_CONFIG_HOME: join(root, '.config'),
    KIOKU_CONFIG_DIR: join(root, 'kioku-config'),
    PATH: '',
    PATHEXT: '.EXE;.CMD;.BAT;.COM',
    ...extra,
  }
}

describe('客户端多形态检测（detection）', () => {
  let tmp: string
  let env: Env

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'kioku-detect-'))
    env = makeIsolatedEnv(tmp)
  })

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true })
  })

  describe('Codex 多形态与内嵌 CLI', () => {
    it('识别独立 CLI（PATH 与 CODEX_CLI_PATH）以及仅配置目录', async () => {
      mkdirSync(join(tmp, '.codex'), { recursive: true })
      expect(await detectPlatformPresence('codex', env, { platform: 'darwin' })).toMatchObject({
        presence: 'config-only',
        surfaces: [],
        hasCli: false,
        cmdSource: null,
      })

      const customCli = join(tmp, 'custom', 'codex')
      writeExec(customCli)
      const withOverride = { ...env, CODEX_CLI_PATH: customCli }
      expect(
        await detectPlatformPresence('codex', withOverride, { platform: 'darwin' }),
      ).toMatchObject({
        presence: 'installed',
        installKind: 'cli',
        surfaces: ['cli'],
        hasCli: true,
        resolvedCmd: customCli,
        cmdSource: 'cli',
      })

      const binDir = join(tmp, 'bin')
      writeExec(join(binDir, 'codex'))
      if (process.platform === 'win32') {
        writeBin(join(binDir, 'codex.cmd'), '@echo off\r\n')
      }
      const withPath = { ...env, PATH: binDir }
      expect(await detectPlatformPresence('codex', withPath)).toMatchObject({
        presence: 'installed',
        surfaces: ['cli'],
        hasCli: true,
        resolvedCmd: 'codex',
        cmdSource: 'cli',
      })
    })

    it('macOS ChatGPT.app：含 codex-cli 判桌面端+内置 CLI，纯聊天版绝不误判', async () => {
      const chatGptApp = join(tmp, 'Applications', 'ChatGPT.app')
      mkdirSync(join(chatGptApp, 'Contents', 'Resources'), { recursive: true })

      // 纯聊天版 ChatGPT.app 不含 codex-cli/bin/codex，绝不能误判为 Codex
      expect(await detectPlatformPresence('codex', env, { platform: 'darwin' })).toMatchObject({
        presence: 'absent',
        surfaces: [],
        hasCli: false,
        cmdSource: null,
      })

      const embedded = join(chatGptApp, 'Contents', 'Resources', 'codex-cli', 'bin', 'codex')
      writeExec(embedded)
      const detected = await detectPlatformPresence('codex', env, { platform: 'darwin' })
      expect(detected).toMatchObject({
        presence: 'installed',
        installKind: 'desktop',
        surfaces: ['desktop'],
        hasCli: true,
        resolvedCmd: embedded,
        cmdSource: 'embedded',
      })
      expect(resolvePlatformCommand('codex', env, { platform: 'darwin' })).toBe(embedded)
      expect(formatPlatformCmd('codex', env, { platform: 'darwin' })).toBe(`"${embedded}"`)
      expect(formatPlatformSurfaces({ id: 'codex', ...detected })).toBe('桌面端（内置 CLI）')
    })

    it('Codex IDE 扩展内嵌 bin 二进制归入 ide 形态而不伪造 cli 或 desktop', async () => {
      const extCodex = join(
        tmp,
        '.vscode',
        'extensions',
        'openai.chatgpt-0.6.0',
        'bin',
        'macos-aarch64',
        'codex',
      )
      writeExec(extCodex)
      const detected = await detectPlatformPresence('codex', env, { platform: 'darwin' })
      expect(detected).toMatchObject({
        presence: 'installed',
        installKind: 'ide',
        surfaces: ['ide'],
        hasCli: true,
        resolvedCmd: extCodex,
        cmdSource: 'embedded',
      })
      expect(formatPlatformCmd('codex', env, { platform: 'darwin' })).toBe(`"${extCodex}"`)
      expect(formatPlatformSurfaces({ id: 'codex', ...detected })).toBe('IDE 扩展（内置 CLI）')
    })

    it('macOS Codex.app 与 CLI + 桌面端双形态并存', async () => {
      const codexAppBin = join(tmp, 'Applications', 'Codex.app', 'Contents', 'Resources', 'codex')
      writeExec(codexAppBin)
      expect(await detectPlatformPresence('codex', env, { platform: 'darwin' })).toMatchObject({
        presence: 'installed',
        surfaces: ['desktop'],
        hasCli: true,
        resolvedCmd: codexAppBin,
        cmdSource: 'embedded',
      })

      // 同时装独立 CLI 与桌面端：优先独立 CLI，surfaces 同时保留 cli 与 desktop
      const localCodex = join(tmp, '.local', 'bin', 'codex')
      writeExec(localCodex)
      const both = await detectPlatformPresence('codex', env, { platform: 'darwin' })
      expect(both).toMatchObject({
        presence: 'installed',
        installKind: 'cli',
        surfaces: ['cli', 'desktop'],
        hasCli: true,
        resolvedCmd: localCodex,
        cmdSource: 'cli',
      })
      expect(formatPlatformSurfaces({ id: 'codex', ...both })).toBe('CLI · 桌面端（共用配置）')
    })

    it('Windows Codex MSIX / LocalAppData 内嵌 CLI（拒 0 字节）与桌面端', async () => {
      const msixExe = join(
        tmp,
        'ProgramFiles',
        'WindowsApps',
        'OpenAI.Codex_26.1.0.0_x64__abc',
        'app',
        'resources',
        'codex-cli',
        'bin',
        'codex.exe',
      )
      // 0 字节空壳必须忽略
      mkdirSync(dirname(msixExe), { recursive: true })
      writeFileSync(msixExe, '')
      expect(await detectPlatformPresence('codex', env, { platform: 'win32' })).toMatchObject({
        presence: 'absent',
        hasCli: false,
      })

      writeBin(msixExe)
      expect(await detectPlatformPresence('codex', env, { platform: 'win32' })).toMatchObject({
        presence: 'installed',
        surfaces: ['desktop'],
        hasCli: true,
        resolvedCmd: msixExe,
        cmdSource: 'embedded',
      })

      // LocalAppData\OpenAI\Codex\bin\*\codex.exe 优先命中最新版本
      const localCodexExe = join(
        tmp,
        'LocalAppData',
        'OpenAI',
        'Codex',
        'bin',
        '0.167.0',
        'codex.exe',
      )
      writeBin(localCodexExe)
      expect(await detectPlatformPresence('codex', env, { platform: 'win32' })).toMatchObject({
        presence: 'installed',
        surfaces: ['desktop'],
        hasCli: true,
        resolvedCmd: localCodexExe,
        cmdSource: 'embedded',
      })

      // Programs\Codex\Codex.exe 无内嵌 CLI 时仅判桌面端
      const tmp2 = mkdtempSync(join(tmpdir(), 'kioku-codex-win-'))
      try {
        const env2 = makeIsolatedEnv(tmp2)
        writeBin(join(tmp2, 'LocalAppData', 'Programs', 'Codex', 'Codex.exe'))
        expect(await detectPlatformPresence('codex', env2, { platform: 'win32' })).toMatchObject({
          presence: 'installed',
          surfaces: ['desktop'],
          hasCli: false,
          cmdSource: null,
        })
      } finally {
        rmSync(tmp2, { recursive: true, force: true })
      }
    })

    it('VS Code 扩展（含 .obsolete 过滤）与 CODEX_THREAD_ID 会话检测', async () => {
      const extDir = join(tmp, '.vscode', 'extensions')
      const extName = 'openai.chatgpt-0.5.0'
      mkdirSync(join(extDir, extName), { recursive: true })
      expect(await detectPlatformPresence('codex', env, { platform: 'darwin' })).toMatchObject({
        presence: 'installed',
        installKind: 'ide',
        surfaces: ['ide'],
        hasCli: false,
      })

      // 写入 .obsolete 标记后不再误判已安装
      writeFileSync(join(extDir, '.obsolete'), JSON.stringify({ [extName]: true }), 'utf8')
      expect(await detectPlatformPresence('codex', env, { platform: 'darwin' })).toMatchObject({
        presence: 'absent',
        surfaces: [],
      })

      // 仅会话环境变量命中时不伪造 hasCli
      const sessionEnv = { ...env, CODEX_THREAD_ID: 'thr_123' }
      expect(detectPlatform(sessionEnv)).toBe('codex')
      const byEnv = await detectPlatformPresence('codex', sessionEnv, { platform: 'darwin' })
      expect(byEnv).toMatchObject({
        presence: 'installed',
        surfaces: [],
        hasCli: false,
        detectedByEnv: true,
      })
      expect(byEnv.installKind).toBeUndefined()
      expect(formatPlatformSurfaces({ id: 'codex', ...byEnv })).toBe('当前会话')
    })
  })

  describe('Antigravity (agy) 多形态与反误判', () => {
    it('裸目录 ~/.gemini/antigravity 与 antigravity-cli 降级为 config-only', async () => {
      mkdirSync(join(tmp, '.gemini', 'antigravity'), { recursive: true })
      mkdirSync(join(tmp, '.gemini', 'antigravity-cli'), { recursive: true })
      expect(await detectPlatformPresence('agy', env, { platform: 'darwin' })).toMatchObject({
        presence: 'config-only',
        surfaces: [],
        hasCli: false,
      })

      // antigravity-cli/bin/agentapi 不能算桌面端
      writeExec(join(tmp, '.gemini', 'antigravity-cli', 'bin', 'agentapi'))
      expect(await detectPlatformPresence('agy', env, { platform: 'linux' })).toMatchObject({
        presence: 'config-only',
        surfaces: [],
        hasCli: false,
      })
    })

    it('支持 agy CLI（POSIX ~/.local/bin 与 Win LocalAppData）、App 与双形态', async () => {
      const localAgy = join(tmp, '.local', 'bin', 'agy')
      writeExec(localAgy)
      mkdirSync(join(tmp, 'Applications', 'Antigravity.app'), { recursive: true })

      const dual = await detectPlatformPresence('agy', env, { platform: 'darwin' })
      expect(dual).toMatchObject({
        presence: 'installed',
        installKind: 'cli',
        surfaces: ['cli', 'desktop'],
        hasCli: true,
        resolvedCmd: localAgy,
        cmdSource: 'cli',
      })
      expect(formatPlatformSurfaces({ id: 'agy', ...dual })).toBe('CLI · 桌面端（共用配置）')

      // Windows agy.exe 回退
      const winAgy = join(tmp, 'LocalAppData', 'agy', 'bin', 'agy.exe')
      writeBin(winAgy)
      expect(resolvePlatformCommandDetailed('agy', env, { platform: 'win32' })).toEqual({
        cmd: winAgy,
        source: 'cli',
      })
    })

    it('Linux agentapi 包装脚本：目标存在判 desktop，目标已删降级 config-only', async () => {
      const targetBin = join(tmp, 'opt', 'antigravity', 'language_server')
      writeExec(targetBin)
      const wrapper = join(tmp, '.gemini', 'antigravity', 'bin', 'agentapi')
      writeExec(wrapper, `#!/bin/sh\nexec "${targetBin}" "$@"\n`)

      expect(await detectPlatformPresence('agy', env, { platform: 'linux' })).toMatchObject({
        presence: 'installed',
        installKind: 'desktop',
        surfaces: ['desktop'],
        hasCli: false,
      })

      // 目标文件删除后，残留 wrapper 降级为 config-only
      rmSync(targetBin)
      expect(await detectPlatformPresence('agy', env, { platform: 'linux' })).toMatchObject({
        presence: 'config-only',
        surfaces: [],
        hasCli: false,
      })

      if (process.platform !== 'win32') {
        writeExec(targetBin)
        chmodSync(wrapper, 0o644)
        expect(await detectPlatformPresence('agy', env, { platform: 'linux' })).toMatchObject({
          presence: 'config-only',
          surfaces: [],
        })
      }
    })

    it('识别 Antigravity IDE.app、google.google-antigravity 扩展与 KIOKU_APP_DIRS', async () => {
      const customApps = join(tmp, 'CustomApps')
      mkdirSync(join(customApps, 'Antigravity IDE.app'), { recursive: true })
      expect(
        await detectPlatformPresence(
          'agy',
          { ...env, KIOKU_APP_DIRS: customApps },
          { platform: 'darwin' },
        ),
      ).toMatchObject({
        presence: 'installed',
        surfaces: ['desktop'],
      })

      mkdirSync(join(tmp, '.vscode', 'extensions', 'google.google-antigravity-1.2.3'), {
        recursive: true,
      })
      expect(await detectPlatformPresence('agy', env, { platform: 'darwin' })).toMatchObject({
        presence: 'installed',
        surfaces: ['ide'],
      })
    })
  })

  describe('Claude Code、OpenCode、ZCode、OpenClaw、Hermes、DSH 与 Gemini 白名单', () => {
    it('Claude Code：纯 Claude.app 不误判；配 claude-code* 子目录判 desktop；支持 Win claude.exe 与扩展', async () => {
      mkdirSync(join(tmp, 'Applications', 'Claude.app'), { recursive: true })
      expect(
        await detectPlatformPresence('claude-code', env, { platform: 'darwin' }),
      ).toMatchObject({
        presence: 'absent',
        surfaces: [],
      })

      mkdirSync(join(tmp, 'Library', 'Application Support', 'Claude', 'claude-code-vm'), {
        recursive: true,
      })
      expect(
        await detectPlatformPresence('claude-code', env, { platform: 'darwin' }),
      ).toMatchObject({
        presence: 'installed',
        installKind: 'desktop',
        surfaces: ['desktop'],
        hasCli: false,
      })

      // Windows 桌面端 + claude-code* 子目录 & CLI 回退
      writeBin(join(tmp, 'LocalAppData', 'AnthropicClaude', 'claude.exe'))
      expect(await detectPlatformPresence('claude-code', env, { platform: 'win32' })).toMatchObject(
        {
          presence: 'absent',
        },
      )
      mkdirSync(join(tmp, 'RoamingAppData', 'Claude', 'claude-code'), { recursive: true })
      expect(await detectPlatformPresence('claude-code', env, { platform: 'win32' })).toMatchObject(
        {
          presence: 'installed',
          surfaces: ['desktop'],
        },
      )

      const winProgramsClaude = join(tmp, 'LocalAppData', 'Programs', 'claude', 'claude.exe')
      writeBin(winProgramsClaude)
      expect(resolvePlatformCommand('claude-code', env, { platform: 'win32' })).toBe(
        winProgramsClaude,
      )

      const winLocalClaude = join(tmp, '.local', 'bin', 'claude.exe')
      writeBin(winLocalClaude)
      expect(resolvePlatformCommand('claude-code', env, { platform: 'win32' })).toBe(winLocalClaude)

      // .vscode-insiders 扩展与 .obsolete
      const tmpExt = mkdtempSync(join(tmpdir(), 'kioku-cc-ext-'))
      try {
        const extEnv = makeIsolatedEnv(tmpExt)
        const insidersExt = join(tmpExt, '.vscode-insiders', 'extensions')
        mkdirSync(join(insidersExt, 'anthropic.claude-code-1.0.0'), { recursive: true })
        expect(
          await detectPlatformPresence('claude-code', extEnv, { platform: 'darwin' }),
        ).toMatchObject({
          presence: 'installed',
          surfaces: ['ide'],
        })
        writeFileSync(
          join(insidersExt, '.obsolete'),
          JSON.stringify({ 'anthropic.claude-code-1.0.0': true }),
        )
        expect(
          await detectPlatformPresence('claude-code', extEnv, { platform: 'darwin' }),
        ).toMatchObject({
          presence: 'absent',
        })
      } finally {
        rmSync(tmpExt, { recursive: true, force: true })
      }
    })

    it('OpenCode：识别 ~/.opencode/bin/opencode 与桌面端（macOS/Windows/Linux）', async () => {
      const ocBin = join(tmp, '.opencode', 'bin', 'opencode')
      writeExec(ocBin)
      mkdirSync(join(tmp, 'Applications', 'OpenCode.app'), { recursive: true })

      const dual = await detectPlatformPresence('opencode', env, { platform: 'darwin' })
      expect(dual).toMatchObject({
        presence: 'installed',
        surfaces: ['cli', 'desktop'],
        hasCli: true,
        resolvedCmd: ocBin,
        cmdSource: 'cli',
      })

      writeBin(join(tmp, 'LocalAppData', 'Programs', 'OpenCode', 'opencode-desktop.exe'))
      expect(await detectPlatformPresence('opencode', env, { platform: 'win32' })).toMatchObject({
        presence: 'installed',
        surfaces: ['desktop'],
      })

      writeExec(join(tmp, '.local', 'bin', 'opencode-desktop'))
      expect(await detectPlatformPresence('opencode', env, { platform: 'linux' })).toMatchObject({
        presence: 'installed',
        surfaces: ['cli', 'desktop'],
      })
    })

    it('ZCode / OpenClaw / Hermes / DSH 桌面端检测与 DSH profile 隔离文案', async () => {
      mkdirSync(join(tmp, 'Applications', 'ZCode.app'), { recursive: true })
      mkdirSync(join(tmp, 'Applications', 'OpenClaw.app'), { recursive: true })
      mkdirSync(join(tmp, 'Applications', 'Hermes Agent.app'), { recursive: true })
      mkdirSync(join(tmp, 'Applications', 'DeepSeek Harness.app'), { recursive: true })
      writeExec(join(tmp, '.local', 'bin', 'dsh'))

      expect(await detectPlatformPresence('zcode', env, { platform: 'darwin' })).toMatchObject({
        presence: 'installed',
        surfaces: ['desktop'],
      })
      expect(await detectPlatformPresence('openclaw', env, { platform: 'darwin' })).toMatchObject({
        presence: 'installed',
        surfaces: ['desktop'],
      })
      expect(await detectPlatformPresence('hermes', env, { platform: 'darwin' })).toMatchObject({
        presence: 'installed',
        surfaces: ['desktop'],
      })

      const dshRes = await detectPlatformPresence('dsh', env, { platform: 'darwin' })
      expect(dshRes).toMatchObject({
        presence: 'installed',
        surfaces: ['cli', 'desktop'],
        hasCli: true,
      })
      expect(formatPlatformSurfaces({ id: 'dsh', ...dshRes })).toBe(
        'CLI · 桌面端（按 profile 隔离）',
      )

      // 空 PATH 下 ~/.local/bin 依然可用
      const localHermes = join(tmp, '.local', 'bin', 'hermes')
      writeExec(localHermes)
      expect(resolvePlatformCommand('hermes', env, { platform: 'darwin' })).toBe(localHermes)
      expect(formatPlatformCmd('hermes', env, { platform: 'darwin' })).toBe('hermes')
    })

    it('Claude Code 桌面端与 IDE 扩展内嵌原生二进制解析，及 Hermes venv 回退', async () => {
      // 无 Claude.app 宿主时不认残留的 Application Support/Claude/claude-code 二进制
      const desktopOld = join(
        tmp,
        'Library',
        'Application Support',
        'Claude',
        'claude-code',
        '2.9.0',
        'claude.app',
        'Contents',
        'MacOS',
        'claude',
      )
      const desktopNew = join(
        tmp,
        'Library',
        'Application Support',
        'Claude',
        'claude-code',
        '2.10.0',
        'claude.app',
        'Contents',
        'MacOS',
        'claude',
      )
      writeExec(desktopOld)
      writeExec(desktopNew)
      expect(resolvePlatformCommandDetailed('claude-code', env, { platform: 'darwin' })).toBeNull()

      mkdirSync(join(tmp, 'Applications', 'Claude.app'), { recursive: true })
      const desktopDetected = await detectPlatformPresence('claude-code', env, {
        platform: 'darwin',
      })
      expect(desktopDetected).toMatchObject({
        presence: 'installed',
        installKind: 'desktop',
        surfaces: ['desktop'],
        hasCli: true,
        resolvedCmd: desktopNew,
        cmdSource: 'embedded',
      })
      expect(formatPlatformCmd('claude-code', env, { platform: 'darwin' })).toBe(`"${desktopNew}"`)

      // IDE 扩展内嵌二进制与 .obsolete 过滤
      const tmpIde = mkdtempSync(join(tmpdir(), 'kioku-cc-ide-bin-'))
      try {
        const ideEnv = makeIsolatedEnv(tmpIde)
        const extDir = join(tmpIde, '.cursor', 'extensions')
        const extBin = join(
          extDir,
          'anthropic.claude-code-2.1.0',
          'resources',
          'native-binary',
          'claude',
        )
        writeExec(extBin)
        const ideDetected = await detectPlatformPresence('claude-code', ideEnv, {
          platform: 'darwin',
        })
        expect(ideDetected).toMatchObject({
          presence: 'installed',
          installKind: 'ide',
          surfaces: ['ide'],
          hasCli: true,
          resolvedCmd: extBin,
          cmdSource: 'embedded',
        })
        expect(formatPlatformSurfaces({ id: 'claude-code', ...ideDetected })).toBe(
          'IDE 扩展（内置 CLI）',
        )

        writeFileSync(
          join(extDir, '.obsolete'),
          JSON.stringify({ 'anthropic.claude-code-2.1.0': true }),
        )
        expect(
          resolvePlatformCommandDetailed('claude-code', ideEnv, { platform: 'darwin' }),
        ).toBeNull()
      } finally {
        rmSync(tmpIde, { recursive: true, force: true })
      }

      // Hermes Python venv 回退（POSIX 与 Windows）
      const venvPosix = join(tmp, '.hermes', '.venv', 'bin', 'hermes')
      writeExec(venvPosix)
      expect(resolvePlatformCommandDetailed('hermes', env, { platform: 'darwin' })).toEqual({
        cmd: venvPosix,
        source: 'cli',
      })
      const venvWin = join(tmp, '.hermes', 'venv', 'Scripts', 'hermes.exe')
      writeBin(venvWin)
      expect(resolvePlatformCommandDetailed('hermes', env, { platform: 'win32' })).toEqual({
        cmd: venvWin,
        source: 'cli',
      })
    })

    it('Gemini CLI 正向白名单：过滤 .DS_Store/.env/sandbox/antigravity-backup/GEMINI.md', async () => {
      const geminiDir = join(tmp, '.gemini')
      mkdirSync(join(geminiDir, 'sandbox'), { recursive: true })
      mkdirSync(join(geminiDir, 'antigravity-backup'), { recursive: true })
      mkdirSync(join(geminiDir, 'antigravity'), { recursive: true })
      mkdirSync(join(geminiDir, 'config'), { recursive: true })
      writeFileSync(join(geminiDir, '.DS_Store'), 'junk')
      writeFileSync(join(geminiDir, '.env'), 'FOO=bar')
      writeFileSync(join(geminiDir, 'GEMINI.md'), '# rules')

      expect(await detectPlatformPresence('gemini', env, { platform: 'darwin' })).toMatchObject({
        presence: 'absent',
        surfaces: [],
      })

      writeFileSync(join(geminiDir, 'settings.json'), '{}')
      expect(await detectPlatformPresence('gemini', env, { platform: 'darwin' })).toMatchObject({
        presence: 'config-only',
        surfaces: [],
      })

      rmSync(join(geminiDir, 'settings.json'))
      mkdirSync(join(geminiDir, 'extensions'), { recursive: true })
      expect(await detectPlatformPresence('gemini', env, { platform: 'darwin' })).toMatchObject({
        presence: 'config-only',
      })
    })

    it('隔离边界：localAppData/roamingAppData 不泄漏宿主值、AGY_HOME 覆写生效、Hermes 显式覆盖不回退 venv、agentapi 兼容无引号路径与变量路径', async () => {
      // localAppDataOf / roamingAppDataOf 在隔离 HOME/USERPROFILE 时忽略宿主机同值环境变量
      const prevLocal = process.env.LOCALAPPDATA
      const prevRoaming = process.env.APPDATA
      const hostLocal = join(tmp, 'host-local-appdata')
      const hostRoaming = join(tmp, 'host-roaming-appdata')
      process.env.LOCALAPPDATA = hostLocal
      process.env.APPDATA = hostRoaming
      try {
        const isolatedUserProfile: Env = {
          USERPROFILE: join(tmp, 'sandbox'),
          LOCALAPPDATA: hostLocal,
          APPDATA: hostRoaming,
        }
        expect(localAppDataOf(isolatedUserProfile)).toBe(join(tmp, 'sandbox', 'AppData', 'Local'))
        expect(roamingAppDataOf(isolatedUserProfile)).toBe(
          join(tmp, 'sandbox', 'AppData', 'Roaming'),
        )

        const isolatedBoth: Env = {
          HOME: join(tmp, 'sandbox'),
          USERPROFILE: join(tmp, 'sandbox'),
          LOCALAPPDATA: hostLocal,
          APPDATA: hostRoaming,
        }
        expect(localAppDataOf(isolatedBoth)).toBe(join(tmp, 'sandbox', 'AppData', 'Local'))
        expect(roamingAppDataOf(isolatedBoth)).toBe(join(tmp, 'sandbox', 'AppData', 'Roaming'))

        const customLocal = join(tmp, 'custom-local')
        const customRoaming = join(tmp, 'custom-roaming')
        expect(localAppDataOf({ ...isolatedBoth, LOCALAPPDATA: customLocal })).toBe(customLocal)
        expect(roamingAppDataOf({ ...isolatedBoth, APPDATA: customRoaming })).toBe(customRoaming)
      } finally {
        if (prevLocal === undefined) delete process.env.LOCALAPPDATA
        else process.env.LOCALAPPDATA = prevLocal
        if (prevRoaming === undefined) delete process.env.APPDATA
        else process.env.APPDATA = prevRoaming
      }

      // 显式覆写 AGY_HOME 到不存在目录时，不再回退扫描 ~/.gemini/antigravity*
      mkdirSync(join(tmp, '.gemini', 'antigravity'), { recursive: true })
      expect(
        await detectPlatformPresence(
          'agy',
          { ...env, AGY_HOME: join(tmp, 'missing-agy-home') },
          { platform: 'darwin' },
        ),
      ).toMatchObject({
        presence: 'absent',
        surfaces: [],
      })

      // 显式设置无斜杠的 KIOKU_HERMES_BIN 且不存在时，不悄悄回退到 .venv/bin/hermes
      const venvHermes = join(tmp, '.hermes', '.venv', 'bin', 'hermes')
      writeExec(venvHermes)
      expect(
        resolvePlatformCommandDetailed(
          'hermes',
          { ...env, KIOKU_HERMES_BIN: 'no-such-hermes' },
          { platform: 'darwin' },
        ),
      ).toBeNull()

      // Linux agentapi 包装脚本：支持无引号绝对路径 exec /path/to/bin，并跳过含变量的路径
      const targetBin = join(tmp, 'opt', 'agy', 'server')
      writeExec(targetBin)
      const wrapper = join(tmp, '.gemini', 'antigravity', 'bin', 'agentapi')
      const execTarget = targetBin.startsWith('/') ? targetBin : `"${targetBin}"`
      writeExec(wrapper, `#!/bin/sh\nexec ${execTarget} "$@"\n`)
      expect(await detectPlatformPresence('agy', env, { platform: 'linux' })).toMatchObject({
        presence: 'installed',
        surfaces: ['desktop'],
      })
      rmSync(targetBin)
      expect(await detectPlatformPresence('agy', env, { platform: 'linux' })).toMatchObject({
        presence: 'config-only',
        surfaces: [],
      })
      writeExec(wrapper, '#!/bin/sh\nexec /nonexistent/kioku/agy-server "$@"\n')
      expect(await detectPlatformPresence('agy', env, { platform: 'linux' })).toMatchObject({
        presence: 'config-only',
        surfaces: [],
      })
      writeExec(wrapper, '#!/bin/sh\nexec "$AGY_DIR/server" "$@"\n')
      expect(await detectPlatformPresence('agy', env, { platform: 'linux' })).toMatchObject({
        presence: 'installed',
        surfaces: ['desktop'],
      })

      // Codex 桌面端无内置 CLI 且 IDE 扩展带内置 CLI 时，surfaces 准确标在 IDE 扩展上
      mkdirSync(join(tmp, 'Applications', 'Codex.app'), { recursive: true })
      const ideCodex = join(tmp, '.vscode', 'extensions', 'openai.codex-1.0.0', 'bin', 'codex')
      writeExec(ideCodex)
      const mixed = await detectPlatformPresence('codex', env, { platform: 'darwin' })
      expect(mixed).toMatchObject({
        presence: 'installed',
        surfaces: ['desktop', 'ide'],
        cmdSource: 'embedded',
        embeddedSurface: 'ide',
        resolvedCmd: ideCodex,
      })
      expect(formatPlatformSurfaces({ id: 'codex', ...mixed })).toBe(
        '桌面端 · IDE 扩展（内置 CLI）（共用配置）',
      )

      // sources.ts 使用 userHomeOf(env)，空合成 env 不泄漏宿主机本地记忆目录
      expect(await SOURCES['claude-code'].read({ env: {} })).toMatchObject({ found: false })
      expect(await SOURCES.hermes.read({ env: {} })).toMatchObject({ found: false })
      expect(await SOURCES.openclaw.read({ env: {} })).toMatchObject({ found: false })
      const hermesMemDir = join(tmp, '.hermes', 'memories')
      mkdirSync(hermesMemDir, { recursive: true })
      writeFileSync(join(hermesMemDir, 'MEMORY.md'), '本地偏好记录\n')
      expect(await SOURCES.hermes.read({ env })).toMatchObject({
        found: true,
        root: hermesMemDir,
      })
    })
  })
})

describe('跨模块集成：identity 会话自动识别、connect 不预选 config-only、status 透出 surfaces', () => {
  let server: Server
  let base: string
  let tmp: string
  let env: Env

  beforeAll(async () => {
    server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      res.writeHead(200, { 'content-type': 'application/json' })
      if (url.pathname === '/v1/health') {
        res.end(JSON.stringify({ status: 'ok', api: 3, version: '2.0.0' }))
        return
      }
      if (url.pathname === '/v1/setup/status') {
        res.end(JSON.stringify({ needsSetup: false }))
        return
      }
      res.end(
        JSON.stringify({
          accountName: 'owner',
          key: {
            id: 'k1',
            name: 'Codex',
            prefix: 'kioku_cdx',
            runtimeFamily: 'codex',
            envs: [],
            allowedRealms: null,
            canWrite: true,
            canResolveCredentials: false,
          },
          client: { slug: 'cdx', name: 'Codex', runtimeFamily: 'codex' },
        }),
      )
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const addr = server.address() as { port: number }
    base = `http://127.0.0.1:${addr.port}`
  })

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'kioku-detect-int-'))
    env = makeIsolatedEnv(tmp)
  })

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true })
  })

  it('identity.ts：无 defaultPlatform 时优先按当前会话环境变量匹配已配置客户端', async () => {
    await writeProfile('pi', { url: base, key: 'kioku_pi_key' }, env)
    await writeProfile('codex', { url: base, key: 'kioku_codex_key' }, env)
    await writeProfile('agy', { url: base, key: 'kioku_agy_key' }, env)

    const byCodex = await resolveIdentity({
      env: { ...env, CODEX_THREAD_ID: 'thr_abc' },
      stdin: Readable.from([]),
      out: { write: () => true },
    })
    expect(byCodex).toMatchObject({
      platform: 'codex',
      source: 'detected:codex',
      config: { url: base, key: 'kioku_codex_key' },
    })

    const byAgy = await resolveIdentity({
      env: { ...env, ANTIGRAVITY_AGENT: '1' },
      stdin: Readable.from([]),
      out: { write: () => true },
    })
    expect(byAgy).toMatchObject({
      platform: 'agy',
      source: 'detected:agy',
    })

    // 若已配置 defaultPlatform，仍优先使用 defaultPlatform
    await writeCliPreferences({ defaultPlatform: 'pi' }, env)
    const byDefault = await resolveIdentity({
      env: { ...env, CODEX_THREAD_ID: 'thr_abc' },
    })
    expect(byDefault).toMatchObject({ platform: 'pi', source: 'default:pi' })
  })

  it('status --json 透出 surfaces/cmdSource，文本输出展示多形态说明', async () => {
    const binDir = join(tmp, 'bin')
    writeExec(join(binDir, 'codex'))
    if (process.platform === 'win32') {
      writeBin(join(binDir, 'codex.cmd'), '@echo off\r\n')
    }
    if (process.platform === 'darwin') {
      writeExec(
        join(
          tmp,
          'Applications',
          'ChatGPT.app',
          'Contents',
          'Resources',
          'codex-cli',
          'bin',
          'codex',
        ),
      )
    } else if (process.platform === 'win32') {
      writeBin(join(tmp, 'LocalAppData', 'Programs', 'Codex', 'Codex.exe'))
    }
    const runEnv = { ...env, PATH: `${binDir}${delimiter}` }
    await writeProfile('codex', { url: base, key: 'kioku_codex_key' }, runEnv)

    let jsonText = ''
    expect(
      await statusCommand(['--json', '--server-url', base], {
        env: runEnv,
        cwd: tmp,
        out: { write: (c) => (jsonText += String(c)) },
      }),
    ).toBe(0)
    const parsed = JSON.parse(jsonText) as {
      platforms: Array<{ id: string; surfaces?: string[]; cmdSource?: string | null }>
    }
    const codexRow = parsed.platforms.find((p) => p.id === 'codex')
    expect(codexRow?.surfaces).toContain('cli')
    if (process.platform === 'darwin' || process.platform === 'win32') {
      expect(codexRow?.surfaces).toContain('desktop')
    }
    expect(codexRow?.cmdSource).toBe('cli')

    let pretty = ''
    expect(
      await statusCommand(['--server-url', base], {
        env: runEnv,
        cwd: tmp,
        out: { write: (c) => (pretty += String(c)) },
      }),
    ).toBe(0)
    expect(pretty).toContain('形态')
  })

  it('kioku connect 交互多选不预选 config-only 残余目录', async () => {
    // 仅给 gemini 建残余配置目录，给 pi 建真实 CLI
    mkdirSync(join(tmp, '.gemini'), { recursive: true })
    writeFileSync(join(tmp, '.gemini', 'settings.json'), '{}')
    writeExec(join(tmp, '.local', 'bin', 'pi'))
    if (process.platform === 'win32') {
      writeBin(join(tmp, '.local', 'bin', 'pi.cmd'), '@echo off\r\n')
    }

    const promptsMod = await import('../prompts.ts')
    let capturedInitial: string[] = []
    let capturedOptions: Array<{ value: string; label: string; hint?: string }> = []
    const spy = vi.spyOn(promptsMod, 'loadPrompts').mockResolvedValue({
      intro: () => {},
      outro: () => {},
      note: () => {},
      log: {
        info: () => {},
        warn: () => {},
        error: () => {},
        success: () => {},
        message: () => {},
        step: () => {},
      },
      spinner: () => ({ start: () => {}, stop: () => {}, message: () => {} }),
      text: async () => base,
      password: async () => '',
      confirm: async () => false,
      select: async () => Symbol('cancel'),
      multiselect: async (opts) => {
        capturedInitial = (opts.initialValues ?? []) as string[]
        capturedOptions = opts.options as Array<{ value: string; label: string; hint?: string }>
        return Symbol('cancel')
      },
      isCancel: (v): v is symbol => typeof v === 'symbol',
    })

    try {
      const fakeTtyIn = Object.assign(Readable.from([]), { isTTY: true })
      const fakeTtyOut = { isTTY: true, columns: 90, write: () => true }
      const code = await connectCommand(['--server-url', base], {
        env,
        cwd: tmp,
        stdin: fakeTtyIn,
        out: fakeTtyOut,
      })
      expect(code).toBe(0)
      expect(capturedInitial).toContain('pi')
      expect(capturedInitial).not.toContain('gemini')
      const geminiOpt = capturedOptions.find((o) => o.value === 'gemini')
      expect(geminiOpt?.hint).toBe('仅发现配置，未找到程序')
    } finally {
      spy.mockRestore()
    }
  })

  it('t3HomeOf 正确处理测试隔离 HOME、显式 T3CODE_HOME、AGY_HOME 抑制与空环境变量', () => {
    const customT3 = join(tmp, 'custom-t3')
    expect(t3HomeOf({})).toBeNull()
    expect(t3HomeOf({ HOME: tmp })).toBe(join(tmp, '.t3'))
    expect(t3HomeOf({ HOME: tmp, T3CODE_HOME: customT3 })).toBe(customT3)
    expect(t3HomeOf({ HOME: tmp, AGY_HOME: join(tmp, 'agy'), T3CODE_HOME: customT3 })).toBeNull()

    const prevHostT3 = process.env.T3CODE_HOME
    try {
      const hostSimulated = join(tmp, 'host-t3')
      process.env.T3CODE_HOME = hostSimulated
      // 隔离测试 HOME 继承宿主 T3CODE_HOME 时不串到宿主目录
      expect(t3HomeOf({ ...process.env, HOME: tmp })).toBe(join(tmp, '.t3'))
      // 显式指定不同于宿主的 T3CODE_HOME 时生效
      expect(t3HomeOf({ ...process.env, HOME: tmp, T3CODE_HOME: customT3 })).toBe(customT3)
    } finally {
      if (prevHostT3 === undefined) delete process.env.T3CODE_HOME
      else process.env.T3CODE_HOME = prevHostT3
    }
  })
})
