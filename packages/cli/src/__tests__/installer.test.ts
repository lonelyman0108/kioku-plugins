import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { fakeCommand } from '../../../core/lib/__tests__/fakeCommand.mjs'
import { pluginSteps } from '../connect.ts'
import { readToolCacheSync } from '../core.ts'
import { manualDownload } from '../local.ts'
import {
  CLI_VERSION,
  formatHandshakeLines,
  installPlugin,
  removeManagedAgyPlugin,
  uninstallPlugin,
  verifyConnectionHandshake,
} from '../installer.ts'
import { recordSetupValue } from '../setupState.ts'

let server: Server
let base: string

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      if (req.url === '/v1/whoami') {
        if (req.headers.authorization !== 'Bearer kioku_ok') {
          res.writeHead(401, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: 'unauthorized' }))
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            accountName: 'owner',
            key: {
              id: 'key-oc',
              name: 'OpenClaw 客户端',
              prefix: 'kioku_oc',
              runtimeFamily: 'openclaw',
              envs: ['mac'],
              allowedRealms: ['work'],
              canWrite: true,
              canResolveCredentials: true,
            },
            client: {
              slug: 'oc',
              name: 'OpenClaw 客户端',
              runtimeFamily: 'openclaw',
            },
          }),
        )
        return
      }
      if (req.url === '/v1/mcp') {
        const msg = JSON.parse(body || '{}') as { id?: number; method?: string }
        if (msg.method === 'tools/list') {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id ?? 1,
              result: {
                tools: [
                  {
                    name: 'memory_recall',
                    description: '召回记忆',
                    inputSchema: { type: 'object', properties: {} },
                  },
                  {
                    name: 'memory_save',
                    description: '保存记忆',
                    inputSchema: { type: 'object', properties: {} },
                  },
                ],
              },
            }),
          )
          return
        }
      }
      res.writeHead(404).end()
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address() as { port: number }
  base = `http://127.0.0.1:${addr.port}`
})

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

let dir: string
let bin: string
let env: Record<string, string | undefined>

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'kioku-installer-'))
  bin = join(dir, 'bin')
  mkdirSync(bin)
  const pathKey = Object.keys(process.env).find((k) => k.toLowerCase() === 'path') ?? 'PATH'
  const pathParts = [bin, dirname(process.execPath)]
  if (process.platform === 'win32') {
    pathParts.push(join(process.env.SystemRoot || 'C:\\Windows', 'System32'))
  }
  env = {
    ...process.env,
    HOME: join(dir, 'home'),
    USERPROFILE: join(dir, 'home'),
    XDG_CONFIG_HOME: join(dir, 'home', '.config'),
    XDG_CACHE_HOME: join(dir, 'home', '.cache'),
    LOCALAPPDATA: join(dir, 'local-app-data'),
    APPDATA: join(dir, 'roaming-app-data'),
    KIOKU_APP_DIRS: '',
    KIOKU_CONFIG_DIR: join(dir, 'kioku'),
    CLAUDE_CONFIG_DIR: join(dir, 'claude'),
    AGY_HOME: join(dir, 'agy'),
    GEMINI_CLI_HOME: join(dir, 'gemini-home'),
    CODEX_HOME: join(dir, 'codex'),
    OPENCLAW_HOME: join(dir, 'openclaw-home'),
    HERMES_HOME: join(dir, 'hermes'),
    PI_CODING_AGENT_DIR: join(dir, 'pi'),
    DSH_HOME: join(dir, 'dsh'),
    OPENCODE_CONFIG_DIR: join(dir, 'opencode'),
    ZCODE_HOME: join(dir, 'zcode'),
    ZCODE_DATA_BASE_DIR: join(dir, 'zcode'),
    [pathKey]: pathParts.join(delimiter),
  }
  if (pathKey !== 'PATH') delete env.PATH
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('installer', () => {
  it('Antigravity：复制内置插件目录并写入托管版本标记；不误删用户手动目录', async () => {
    const first = await installPlugin('agy', { env, cwd: dir })
    expect(first.status).toBe('installed')
    const pluginDir = join(dir, 'agy', 'plugins', 'kioku')
    expect(existsSync(join(pluginDir, 'plugin.json'))).toBe(true)
    const marker = JSON.parse(readFileSync(join(pluginDir, '.kioku-managed.json'), 'utf8')) as {
      version: string
      managedBy: string
    }
    expect(marker).toMatchObject({ managedBy: '@kioku-memory/cli', version: CLI_VERSION })

    const second = await installPlugin('agy', { env, cwd: dir })
    expect(second.status).toBe('already')

    const upgraded = await installPlugin('agy', { env, cwd: dir, upgrade: true })
    expect(upgraded.status).toBe('upgraded')

    expect(await removeManagedAgyPlugin({ env })).toBe(true)
    expect(existsSync(pluginDir)).toBe(false)

    // 没有托管标记的目录（用户自己建的）既不覆盖也不删除
    mkdirSync(pluginDir, { recursive: true })
    writeFileSync(join(pluginDir, 'plugin.json'), '{"name":"kioku"}')
    const manualRes = await installPlugin('agy', { env, cwd: dir, upgrade: true })
    expect(manualRes.status).toBe('already')
    expect(await removeManagedAgyPlugin({ env })).toBe(false)
    expect(existsSync(pluginDir)).toBe(true)
  })

  it('缺少宿主 CLI 时降级为可复制手动命令；存在时自动执行安装步骤', async () => {
    const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH'
    const noClaude = await installPlugin('claude-code', {
      env: { ...env, [pathKey]: bin },
      cwd: dir,
    })
    expect(noClaude.status).toBe('manual')
    expect(noClaude.commands?.[0]).toContain('/plugin install kioku')

    const logFile = join(dir, 'claude-calls.log')
    fakeCommand(
      bin,
      'claude',
      `require('node:fs').appendFileSync(${JSON.stringify(logFile)}, process.argv.slice(2).join(' ') + '\\n')`,
    )
    const installed = await installPlugin('claude-code', { env, cwd: dir })
    expect(installed.status).toBe('installed')
    expect(readFileSync(logFile, 'utf8')).toContain('plugin install kioku@kioku')
  })

  it('Gemini CLI：自动调用 extensions link 指向内置目录', async () => {
    const logFile = join(dir, 'gemini-calls.log')
    fakeCommand(
      bin,
      'gemini',
      `require('node:fs').appendFileSync(${JSON.stringify(logFile)}, process.argv.slice(2).join(' ') + '\\n')`,
    )
    const res = await installPlugin('gemini', { env, cwd: dir })
    expect(res.status).toBe('installed')
    const persistentDir = join(dir, 'kioku', 'plugins', 'gemini')
    expect(existsSync(join(persistentDir, 'gemini-extension.json'))).toBe(true)
    expect(existsSync(join(persistentDir, '.kioku-managed.json'))).toBe(true)
    expect(readFileSync(logFile, 'utf8')).toContain(`extensions link ${persistentDir}`)

    const ocLog = `${logFile}.oc`
    const ocPathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH'
    const ocSep = process.platform === 'win32' ? ';' : ':'
    fakeCommand(
      bin,
      'openclaw',
      [
        "const fs = require('node:fs');",
        'const args = process.argv.slice(2);',
        "fs.appendFileSync(process.env.KIOKU_OC_LOG, JSON.stringify(args) + '\\n');",
        "if (args[0] === 'gateway' && args[1] === 'restart') process.exit(1);",
      ].join('\n'),
    )
    const ocRes = await installPlugin('openclaw', {
      env: {
        ...env,
        [ocPathKey]: `${bin}${ocSep}${env[ocPathKey] ?? ''}`,
        KIOKU_OC_LOG: ocLog,
      },
      cwd: dir,
    })
    expect(ocRes.status).toBe('installed')
    expect(ocRes.message).toContain('gateway restart')
    expect(readFileSync(ocLog, 'utf8')).toContain('npm:@kioku-memory/openclaw')

    const psDownload = manualDownload('C:\\Users\\LM\\.kioku', 'main', 'win32')
    expect(psDownload).toContain('New-Item -ItemType Directory')
    expect(psDownload).toContain('curl.exe')
  })

  it('verifyConnectionHandshake：验证 whoami 与 MCP tools/list 并写入 OpenClaw 本地缓存', async () => {
    const ok = await verifyConnectionHandshake('openclaw', { url: base, key: 'kioku_ok' }, { env })
    expect(ok.ok).toBe(true)
    expect(ok.toolCount).toBe(2)
    expect(readToolCacheSync('openclaw', env)).toMatchObject({ url: base })

    const lines = formatHandshakeLines(ok).join('\n')
    expect(lines).toContain('OpenClaw 客户端')
    expect(lines).toContain('账号 owner')
    expect(lines).toContain('MCP 工具 2 个')
    expect(lines).toContain('可写 · 仅凭据注入 · 场域 work · 环境 mac')

    const revealLines = formatHandshakeLines({
      ...ok,
      who: {
        ...ok.who!,
        key: {
          ...ok.who!.key,
          canRevealCredentials: true,
        },
      },
    }).join('\n')
    expect(revealLines).toContain('可写 · 凭据注入与读取明文 · 场域 work · 环境 mac')

    const disabledLines = formatHandshakeLines({
      ...ok,
      who: {
        ...ok.who!,
        features: { credentials: false },
        key: {
          ...ok.who!.key,
          canResolveCredentials: false,
          canRevealCredentials: false,
        },
      },
    }).join('\n')
    expect(disabledLines).toContain('可写 · 凭据已停用 · 场域 work · 环境 mac')
    expect(disabledLines).not.toContain('禁止凭据')

    const bad = await verifyConnectionHandshake(
      'openclaw',
      { url: base, key: 'kioku_bad' },
      { env },
    )
    expect(bad.ok).toBe(false)
    expect(formatHandshakeLines(bad)[0]).toContain('✗ 连通测试失败')
  })

  it('upgrade：OpenClaw 先尝试 plugins update、失败再重装；Codex 更新市场后重装；OpenCode 去掉锁死版本号', async () => {
    const ocLog = join(dir, 'oc-upgrade.log')
    const ocModeFile = join(dir, 'oc-update-fail')
    fakeCommand(
      bin,
      'openclaw',
      [
        "const fs = require('node:fs');",
        'const args = process.argv.slice(2);',
        `fs.appendFileSync(${JSON.stringify(ocLog)}, JSON.stringify(args) + '\\n');`,
        `if (args[0] === 'plugins' && args[1] === 'update' && fs.existsSync(${JSON.stringify(ocModeFile)})) process.exit(1);`,
      ].join('\n'),
    )
    const ocOk = await installPlugin('openclaw', { env, cwd: dir, upgrade: true })
    expect(ocOk.status).toBe('upgraded')
    expect(readFileSync(ocLog, 'utf8')).toContain(JSON.stringify(['plugins', 'update', 'kioku']))
    expect(readFileSync(ocLog, 'utf8')).not.toContain('npm:@kioku-memory/openclaw')

    writeFileSync(ocModeFile, '1')
    const ocFallback = await installPlugin('openclaw', { env, cwd: dir, upgrade: true })
    expect(ocFallback.status).toBe('upgraded')
    expect(readFileSync(ocLog, 'utf8')).toContain(
      JSON.stringify(['plugins', 'install', 'npm:@kioku-memory/openclaw']),
    )

    const codexLog = join(dir, 'codex-upgrade.log')
    fakeCommand(
      bin,
      'codex',
      `require('node:fs').appendFileSync(${JSON.stringify(codexLog)}, process.argv.slice(2).join(' ') + '\\n')`,
    )
    const codexRes = await installPlugin('codex', { env, cwd: dir, upgrade: true })
    expect(codexRes.status).toBe('upgraded')
    expect(readFileSync(codexLog, 'utf8')).toContain('plugin marketplace upgrade kioku')
    expect(readFileSync(codexLog, 'utf8')).toContain('plugin add kioku@kioku')

    mkdirSync(join(dir, 'opencode'), { recursive: true })
    const opencodeCfg = join(dir, 'opencode', 'opencode.json')
    writeFileSync(
      opencodeCfg,
      JSON.stringify({ plugin: ['@kioku-memory/plugin-opencode@0.5.0', 'other-plugin'] }, null, 2),
    )
    const opencodeRes = await installPlugin('opencode', { env, cwd: dir, upgrade: true })
    expect(opencodeRes.status).toBe('upgraded')
    expect(JSON.parse(readFileSync(opencodeCfg, 'utf8'))).toEqual({
      plugin: ['@kioku-memory/plugin-opencode', 'other-plugin'],
    })
  })

  it('Codex：marketplace upgrade 指定名失败回退全量升级；已加市场仍完成 plugin add；纯桌面端失败降级用内嵌路径', async () => {
    const codexLog = join(dir, 'codex-edge.log')
    fakeCommand(
      bin,
      'codex',
      [
        "const fs = require('node:fs');",
        'const args = process.argv.slice(2);',
        `fs.appendFileSync(${JSON.stringify(codexLog)}, args.join(' ') + '\\n');`,
        "if (args[1] === 'marketplace' && args[2] === 'upgrade' && args[3] === 'kioku') process.exit(1);",
        "if (args[1] === 'marketplace' && args[2] === 'add') process.exit(1);",
      ].join('\n'),
    )

    // 市场已存在时 marketplace add 非 0，仍继续执行 plugin add 成功
    const fresh = await installPlugin('codex', { env, cwd: dir })
    expect(fresh.status).toBe('installed')
    expect(readFileSync(codexLog, 'utf8')).toContain('plugin add kioku@kioku')

    // 指定名 upgrade 失败后自动回退无参 marketplace upgrade
    writeFileSync(codexLog, '')
    const upgraded = await installPlugin('codex', { env, cwd: dir, upgrade: true })
    expect(upgraded.status).toBe('upgraded')
    const log = readFileSync(codexLog, 'utf8')
    expect(log).toContain('plugin marketplace upgrade kioku')
    expect(log).toContain('plugin marketplace upgrade\n')
    expect(log).toContain('plugin add kioku@kioku')

    // macOS 纯桌面端内置 CLI 失败降级时，manual 命令带引号完整路径
    if (process.platform === 'darwin') {
      const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH'
      const embedded = join(
        dir,
        'home',
        'Applications',
        'ChatGPT.app',
        'Contents',
        'Resources',
        'codex-cli',
        'bin',
        'codex',
      )
      mkdirSync(dirname(embedded), { recursive: true })
      writeFileSync(embedded, '#!/bin/sh\nexit 1\n', 'utf8')
      chmodSync(embedded, 0o755)
      const desktopEnv = {
        ...env,
        KIOKU_APP_DIRS: join(dir, 'home', 'Applications'),
        [pathKey]: '',
      }
      const manual = await installPlugin('codex', { env: desktopEnv, cwd: dir })
      expect(manual.status).toBe('manual')
      expect(manual.message).toContain('桌面端内置 Codex CLI')
      expect(manual.commands?.[0]).toBe(
        `"${embedded}" plugin marketplace add lonelyman0108/kioku-plugins`,
      )

      const steps = await pluginSteps(['codex'], { env: desktopEnv, cwd: dir })
      expect(steps).toContain('使用桌面端内置 CLI')
      expect(steps).toContain(`"${embedded}" plugin add kioku@kioku`)
    }

    // Codex IDE 扩展内嵌 CLI 失败降级与 pluginSteps 文案区分「IDE 扩展内置 CLI」
    if (process.platform !== 'win32') {
      const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH'
      const ideBin = join(
        dir,
        'home',
        '.vscode',
        'extensions',
        'openai.codex-1.0.0',
        'bin',
        'codex',
      )
      mkdirSync(dirname(ideBin), { recursive: true })
      writeFileSync(ideBin, '#!/bin/sh\nexit 1\n', 'utf8')
      chmodSync(ideBin, 0o755)
      const ideEnv = { ...env, KIOKU_APP_DIRS: '', [pathKey]: '' }
      const ideManual = await installPlugin('codex', { env: ideEnv, cwd: dir })
      expect(ideManual.status).toBe('manual')
      expect(ideManual.message).toContain('IDE 扩展内置 Codex CLI')
      expect(ideManual.message).not.toContain('桌面端内置')
      expect(ideManual.commands?.[0]).toBe(
        `"${ideBin}" plugin marketplace add lonelyman0108/kioku-plugins`,
      )

      const ideSteps = await pluginSteps(['codex'], { env: ideEnv, cwd: dir })
      expect(ideSteps).toContain('使用 IDE 扩展内置 CLI')
      expect(ideSteps).not.toContain('使用桌面端内置 CLI')
    }
  })

  it('Antigravity：config.json 禁用状态下安装/升级自动恢复启用，卸载清理对应键', async () => {
    await installPlugin('agy', { env, cwd: dir })
    const cfgFile = join(dir, 'agy', 'config.json')
    writeFileSync(
      cfgFile,
      JSON.stringify({ plugins: { kioku: { enabled: false }, other: { enabled: true } } }, null, 2),
    )

    // 目录已是最新但 config.json 禁用：再次安装应解除禁用
    const reenabled = await installPlugin('agy', { env, cwd: dir })
    expect(reenabled.status).toBe('installed')
    expect(reenabled.message).toContain('重新启用')
    const afterEnable = JSON.parse(readFileSync(cfgFile, 'utf8')) as {
      plugins: Record<string, { enabled: boolean }>
    }
    expect(afterEnable.plugins.kioku.enabled).toBe(true)
    expect(afterEnable.plugins.other.enabled).toBe(true)

    // setup-state 已记录 plugins.kioku.enabled 时，removeManagedAgyPlugin 保留 config.json 交由 setup --undo 还原前值
    expect(await removeManagedAgyPlugin({ env })).toBe(true)
    const afterRemoveWithState = JSON.parse(readFileSync(cfgFile, 'utf8')) as {
      plugins: Record<string, { enabled: boolean }>
    }
    expect(afterRemoveWithState.plugins.kioku).toEqual({ enabled: true })
    expect(afterRemoveWithState.plugins.other.enabled).toBe(true)

    const { setupAgy } = await import('../agy.ts')
    await setupAgy(
      { dryRun: false, undo: true, check: false },
      {
        env,
        cwd: dir,
        out: { write: () => true },
        readKey: async () => '',
        plain: (s) => String(s),
        login: null,
        hints: false,
      },
    )
    const afterUndo = JSON.parse(readFileSync(cfgFile, 'utf8')) as {
      plugins: Record<string, { enabled: boolean }>
    }
    expect(afterUndo.plugins.kioku).toEqual({ enabled: false })
    expect(afterUndo.plugins.other.enabled).toBe(true)

    // 无 setup-state 记录时，removeManagedAgyPlugin 直接清理残留的 plugins.kioku，不动其他插件
    writeFileSync(cfgFile, JSON.stringify({ plugins: { other: { enabled: true } } }, null, 2))
    await installPlugin('agy', { env, cwd: dir })
    writeFileSync(
      cfgFile,
      JSON.stringify({ plugins: { kioku: { enabled: false }, other: { enabled: true } } }, null, 2),
    )
    expect(await removeManagedAgyPlugin({ env })).toBe(true)
    const afterRemove = JSON.parse(readFileSync(cfgFile, 'utf8')) as {
      plugins: Record<string, { enabled: boolean }>
    }
    expect(afterRemove.plugins.kioku).toBeUndefined()
    expect(afterRemove.plugins.other.enabled).toBe(true)
  })

  it('DeepSeek Harness：自动适配已有 profile 与桌面端 desktop profile，失败给锁冲突/安装命令指引', async () => {
    const dshProfiles = join(dir, 'dsh', 'profiles')
    mkdirSync(join(dshProfiles, 'web'), { recursive: true })
    mkdirSync(join(dshProfiles, 'desktop'), { recursive: true })
    writeFileSync(
      join(dshProfiles, 'web', 'package.json'),
      JSON.stringify({ dsh: { profile: { bundles: ['kioku-plugins'] } } }),
    )
    writeFileSync(
      join(dshProfiles, 'desktop', 'package.json'),
      JSON.stringify({ dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } } }),
    )

    // 无 dsh 命令且有 desktop profile：提示桌面端 Manage dsh Command 与具体 desktop 命令
    const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH'
    const noCli = await installPlugin('dsh', { env: { ...env, [pathKey]: '' }, cwd: dir })
    expect(noCli.status).toBe('manual')
    expect(noCli.message).toContain('Manage dsh Command')
    expect(noCli.commands).toEqual([
      'dsh plugin --profile desktop add github:lonelyman0108/kioku-plugins',
    ])

    // 有 dsh 命令时仅补装缺失的 desktop profile（即使 web 已装也不提前跳过）
    const dshLog = join(dir, 'dsh-calls.log')
    const failDesktop = join(dir, 'dsh-fail-desktop')
    fakeCommand(
      bin,
      'dsh',
      [
        "const fs = require('node:fs');",
        'const args = process.argv.slice(2);',
        `fs.appendFileSync(${JSON.stringify(dshLog)}, args.join(' ') + '\\n');`,
        `if (args.includes('desktop') && fs.existsSync(${JSON.stringify(failDesktop)})) process.exit(1);`,
      ].join('\n'),
    )

    writeFileSync(failDesktop, '1')
    const locked = await installPlugin('dsh', { env, cwd: dir })
    expect(locked.status).toBe('manual')
    expect(locked.message).toContain('先退出 DeepSeek Harness 桌面端')

    rmSync(failDesktop)
    writeFileSync(dshLog, '')
    const ok = await installPlugin('dsh', { env, cwd: dir })
    expect(ok.status).toBe('installed')
    expect(ok.message).toContain('desktop')
    expect(readFileSync(dshLog, 'utf8').trim()).toBe(
      'plugin --profile desktop add github:lonelyman0108/kioku-plugins',
    )

    // upgrade 更新所有已安装 profile
    writeFileSync(
      join(dshProfiles, 'desktop', 'package.json'),
      JSON.stringify({ dsh: { profile: { bundles: ['kioku-plugins'] } } }),
    )
    writeFileSync(dshLog, '')
    const up = await installPlugin('dsh', { env, cwd: dir, upgrade: true })
    expect(up.status).toBe('upgraded')
    expect(readFileSync(dshLog, 'utf8')).toContain('--profile desktop add')
    expect(readFileSync(dshLog, 'utf8')).toContain('--profile web add')
  })

  it('Claude Code 升级降级给 /plugin update；OpenCode 清理旧缓存；ZCode 桌面端指引；Gemini 幂等升级；pluginSteps 过滤占位命令', async () => {
    const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH'
    const bareEnv = { ...env, [pathKey]: '' }

    const ccUp = await installPlugin('claude-code', { env: bareEnv, cwd: dir, upgrade: true })
    expect(ccUp.status).toBe('manual')
    expect(ccUp.commands).toEqual(['/plugin marketplace update', '/plugin update kioku@kioku'])

    // Claude Code IDE 扩展内嵌原生二进制在无全局 PATH CLI 时也可直接自动安装
    const ccExtLog = join(dir, 'claude-ide-calls.log')
    const ccExtBinDir = join(
      dir,
      'home',
      '.vscode',
      'extensions',
      'anthropic.claude-code-2.1.0',
      'resources',
      'native-binary',
    )
    mkdirSync(ccExtBinDir, { recursive: true })
    if (process.platform !== 'win32') {
      const ccExtBin = join(ccExtBinDir, 'claude')
      writeFileSync(
        ccExtBin,
        `#!/bin/sh\nprintf '%s\\n' "$*" >> ${JSON.stringify(ccExtLog)}\n`,
        'utf8',
      )
      chmodSync(ccExtBin, 0o755)
      const ccIdeInstall = await installPlugin('claude-code', { env: bareEnv, cwd: dir })
      expect(ccIdeInstall.status).toBe('installed')
      expect(readFileSync(ccExtLog, 'utf8')).toContain('plugin install kioku@kioku')
    }

    // OpenCode 清理过旧插件缓存
    mkdirSync(join(dir, 'opencode'), { recursive: true })
    writeFileSync(
      join(dir, 'opencode', 'opencode.json'),
      JSON.stringify({ plugin: ['@kioku-memory/plugin-opencode'] }),
    )
    const ocCache = join(
      dir,
      'home',
      '.cache',
      'opencode',
      'node_modules',
      '@kioku-memory',
      'plugin-opencode',
    )
    mkdirSync(ocCache, { recursive: true })
    writeFileSync(join(ocCache, 'package.json'), JSON.stringify({ version: '0.1.0' }))
    const ocUp = await installPlugin('opencode', { env: bareEnv, cwd: dir, upgrade: true })
    expect(ocUp.status).toBe('upgraded')
    expect(existsSync(ocCache)).toBe(false)

    // OpenCode pluginSteps 过滤占位命令 opencode
    writeFileSync(join(dir, 'opencode', 'opencode.json'), JSON.stringify({}))
    const ocSteps = await pluginSteps(['opencode'], { env: bareEnv, cwd: dir })
    expect(ocSteps).not.toMatch(/^\s+opencode$/m)
    expect(ocSteps).toContain('opencode.json')

    // ZCode 纯桌面端缺少 CLI 时在文案中指出已准备的本地路径与桌面端插件市场
    if (process.platform === 'darwin') {
      mkdirSync(join(dir, 'home', 'Applications', 'ZCode.app'), { recursive: true })
      const zcManual = await installPlugin('zcode', {
        env: { ...bareEnv, KIOKU_APP_DIRS: join(dir, 'home', 'Applications') },
        cwd: dir,
      })
      expect(zcManual.status).toBe('manual')
      expect(zcManual.message).toContain('ZCode 桌面端插件市场')
      expect(zcManual.message).toContain(join(dir, 'kioku', 'plugins', 'zcode'))
    }

    // Gemini 已指向托管目录时，升级即便 link 不可用也幂等成功
    if (process.platform !== 'win32') {
      const targetDir = join(dir, 'kioku', 'plugins', 'gemini')
      mkdirSync(targetDir, { recursive: true })
      const extParent = join(dir, 'gemini-home', '.gemini', 'extensions')
      mkdirSync(extParent, { recursive: true })
      symlinkSync(targetDir, join(extParent, 'kioku'))
      const gemUp = await installPlugin('gemini', { env: bareEnv, cwd: dir, upgrade: true })
      expect(gemUp.status).toBe('upgraded')
      expect(gemUp.message).toContain('原地更新')
    }
  })
})

describe('uninstallPlugin', () => {
  it('未知平台返回 failed，未安装平台返回 absent', async () => {
    const unknown = await uninstallPlugin('no-such-platform', { env, cwd: dir })
    expect(unknown.status).toBe('failed')
    const bareEnv = { ...env, ZCODE_HOME: join(dir, 'zcode') }
    for (const id of [
      'agy',
      'opencode',
      'claude-code',
      'codex',
      'gemini',
      'zcode',
      'openclaw',
      'pi',
      'hermes',
      'dsh',
    ]) {
      const res = await uninstallPlugin(id, { env: bareEnv, cwd: dir })
      expect(res.status, id).toBe('absent')
    }
  })

  it('agy 区分托管目录与手动目录，opencode 清理 json/jsonc 与本地缓存', async () => {
    // agy 托管目录
    const agyManaged = join(dir, 'agy', 'plugins', 'kioku')
    mkdirSync(agyManaged, { recursive: true })
    writeFileSync(
      join(agyManaged, '.kioku-managed.json'),
      JSON.stringify({ name: 'kioku', managedBy: '@kioku-memory/cli', version: CLI_VERSION }),
    )
    writeFileSync(
      join(dir, 'agy', 'config.json'),
      JSON.stringify({ plugins: { kioku: { enabled: false } } }),
    )
    const agyOk = await uninstallPlugin('agy', { env, cwd: dir })
    expect(agyOk.status).toBe('uninstalled')
    expect(existsSync(agyManaged)).toBe(false)
    expect(JSON.parse(readFileSync(join(dir, 'agy', 'config.json'), 'utf8'))).toEqual({})

    // agy 手动目录不自动删除
    mkdirSync(agyManaged, { recursive: true })
    writeFileSync(join(agyManaged, 'plugin.json'), JSON.stringify({ name: 'kioku' }))
    const agyManual = await uninstallPlugin('agy', { env, cwd: dir })
    expect(agyManual.status).toBe('manual')
    expect(existsSync(agyManaged)).toBe(true)

    // opencode json + jsonc + cache
    mkdirSync(join(dir, 'opencode'), { recursive: true })
    writeFileSync(
      join(dir, 'opencode', 'opencode.jsonc'),
      '{\n  // note\n  "plugin": ["@kioku-memory/plugin-opencode", "keep",],\n}\n',
    )
    const projOc = join(dir, 'opencode.json')
    writeFileSync(projOc, JSON.stringify({ plugin: ['@kioku-memory/plugin-opencode'] }))
    const cacheDir = join(
      dir,
      'home',
      '.cache',
      'opencode',
      'node_modules',
      '@kioku-memory',
      'plugin-opencode',
    )
    mkdirSync(cacheDir, { recursive: true })
    const ocRes = await uninstallPlugin('opencode', { env, cwd: dir })
    expect(ocRes.status).toBe('uninstalled')
    expect(ocRes.notes?.length).toBe(1)
    expect(existsSync(cacheDir)).toBe(false)
    expect(JSON.parse(readFileSync(join(dir, 'opencode', 'opencode.jsonc'), 'utf8'))).toEqual({
      plugin: ['keep'],
    })
    expect(JSON.parse(readFileSync(projOc, 'utf8'))).toEqual({})
  })

  it('claude-code / codex / pi / hermes / dsh 通过 CLI 卸载并在缺少 CLI 时返回 manual（hermes 保持 config.yaml 只读）', async () => {
    const log = join(dir, 'uninstall-cli.log')
    const recorder = (name: string) =>
      fakeCommand(
        bin,
        name,
        `require('node:fs').appendFileSync(${JSON.stringify(log)}, ${JSON.stringify(name)} + ' ' + process.argv.slice(2).join(' ') + '\\n')`,
      )
    recorder('claude')
    recorder('codex')
    recorder('pi')
    recorder('hermes')
    recorder('dsh')

    // claude-code
    mkdirSync(join(dir, 'claude', 'plugins'), { recursive: true })
    writeFileSync(
      join(dir, 'claude', 'settings.json'),
      JSON.stringify({ enabledPlugins: { 'kioku@kioku': true } }),
    )
    writeFileSync(
      join(dir, 'claude', 'plugins', 'known_marketplaces.json'),
      JSON.stringify({ kioku: { repo: 'lonelyman0108/kioku-plugins' } }),
    )
    expect((await uninstallPlugin('claude-code', { env, cwd: dir })).status).toBe('uninstalled')

    // codex
    mkdirSync(join(dir, 'codex'), { recursive: true })
    writeFileSync(
      join(dir, 'codex', 'config.toml'),
      '[plugins."kioku@kioku"]\nenabled = true\n\n[marketplaces.kioku]\nurl = "https://github.com/lonelyman0108/kioku-plugins"\n',
    )
    expect((await uninstallPlugin('codex', { env, cwd: dir })).status).toBe('uninstalled')

    // pi（用户 + 项目提示）
    mkdirSync(join(dir, 'pi'), { recursive: true })
    mkdirSync(join(dir, '.pi'), { recursive: true })
    writeFileSync(
      join(dir, 'pi', 'settings.json'),
      JSON.stringify({ packages: ['git:github.com/lonelyman0108/kioku-plugins'] }),
    )
    writeFileSync(
      join(dir, '.pi', 'settings.json'),
      JSON.stringify({ packages: ['git:github.com/lonelyman0108/kioku-plugins'] }),
    )
    const piRes = await uninstallPlugin('pi', { env, cwd: dir })
    expect(piRes.status).toBe('uninstalled')
    expect(piRes.notes?.length).toBe(1)

    // hermes
    mkdirSync(join(dir, 'hermes', 'plugins', 'kioku'), { recursive: true })
    const hermesYaml = join(dir, 'hermes', 'config.yaml')
    const yamlOriginal = 'memory:\n  provider: kioku\n'
    writeFileSync(hermesYaml, yamlOriginal)
    expect((await uninstallPlugin('hermes', { env, cwd: dir })).status).toBe('uninstalled')
    expect(readFileSync(hermesYaml, 'utf8')).toBe(yamlOriginal)

    // dsh
    mkdirSync(join(dir, 'dsh', 'profiles', 'default', 'node_modules', 'kioku-plugins'), {
      recursive: true,
    })
    writeFileSync(
      join(dir, 'dsh', 'profiles', 'default', 'package.json'),
      JSON.stringify({ dsh: { profile: { bundles: ['kioku-plugins'] } } }),
    )
    expect((await uninstallPlugin('dsh', { env, cwd: dir })).status).toBe('uninstalled')

    const lines = readFileSync(log, 'utf8').trim().split('\n')
    expect(lines).toContain('claude plugin uninstall kioku@kioku')
    expect(lines).toContain('claude plugin marketplace remove kioku')
    expect(lines).toContain('codex plugin remove kioku@kioku')
    expect(lines).toContain('codex plugin marketplace remove kioku')
    expect(lines).toContain('pi remove git:github.com/lonelyman0108/kioku-plugins')
    expect(lines).toContain('hermes plugins remove kioku')
    expect(lines).toContain('dsh plugin --profile default remove kioku-plugins')

    // 无 CLI 时 hermes 返回 manual 且绝不修改 config.yaml
    const noBinEnv = { ...env, PATH: '', KIOKU_HERMES_BIN: undefined }
    const hermesManual = await uninstallPlugin('hermes', { env: noBinEnv, cwd: dir })
    expect(hermesManual.status).toBe('manual')
    expect(hermesManual.commands).toEqual(['hermes plugins remove kioku'])
    expect(readFileSync(hermesYaml, 'utf8')).toBe(yamlOriginal)
  })

  it('gemini 与 zcode 打破托管缓存回收死锁；openclaw 支持 CLI 重启网关与纯桌面端 JSON 回退', async () => {
    // gemini：CLI 卸载删除扩展后自动回收托管目录
    const gemExt = join(dir, 'gemini-home', '.gemini', 'extensions', 'kioku')
    const gemManaged = join(dir, 'kioku', 'plugins', 'gemini')
    mkdirSync(gemExt, { recursive: true })
    mkdirSync(gemManaged, { recursive: true })
    writeFileSync(join(gemExt, 'gemini-extension.json'), JSON.stringify({ name: 'kioku' }))
    writeFileSync(
      join(gemManaged, '.kioku-managed.json'),
      JSON.stringify({ name: 'kioku', managedBy: '@kioku-memory/cli', version: CLI_VERSION }),
    )
    fakeCommand(
      bin,
      'gemini',
      `require('node:fs').rmSync(${JSON.stringify(gemExt)}, { recursive: true, force: true })`,
    )
    const gemRes = await uninstallPlugin('gemini', { env, cwd: dir })
    expect(gemRes.status).toBe('uninstalled')
    expect(existsSync(gemExt)).toBe(false)
    expect(existsSync(gemManaged)).toBe(false)

    // zcode：CLI 卸载后同时清理残留桌面端配置并回收托管目录
    const zcEnv = { ...env, ZCODE_HOME: join(dir, 'zcode') }
    const zcCliCfg = join(dir, 'zcode', 'cli', 'config.json')
    const zcDeskCfg = join(dir, 'zcode', 'v2', 'config.json') // lint-comments: allow
    const zcManaged = join(dir, 'kioku', 'plugins', 'zcode')
    mkdirSync(dirname(zcCliCfg), { recursive: true })
    mkdirSync(dirname(zcDeskCfg), { recursive: true })
    mkdirSync(zcManaged, { recursive: true })
    writeFileSync(
      zcCliCfg,
      JSON.stringify({ plugins: { enabledPlugins: { 'kioku@kioku': true } } }),
    )
    writeFileSync(
      zcDeskCfg,
      JSON.stringify({ plugins: { enabledPlugins: { 'kioku@kioku': true } } }),
    )
    writeFileSync(
      join(zcManaged, '.kioku-managed.json'),
      JSON.stringify({ name: 'kioku', managedBy: '@kioku-memory/cli', version: CLI_VERSION }),
    )
    fakeCommand(bin, 'zcode', `require('node:fs').writeFileSync(${JSON.stringify(zcCliCfg)}, '{}')`)
    const zcRes = await uninstallPlugin('zcode', { env: zcEnv, cwd: dir })
    expect(zcRes.status).toBe('uninstalled')
    expect(JSON.parse(readFileSync(zcDeskCfg, 'utf8'))).toEqual({})
    expect(existsSync(zcManaged)).toBe(false)

    // openclaw：纯桌面端（无 CLI）回退清理 openclaw.json 并还原 setupState 记录的原槽位
    const ocDir = join(dir, 'openclaw-home', '.openclaw')
    const ocCfg = join(ocDir, 'openclaw.json')
    const ocExt = join(ocDir, 'extensions', 'kioku')
    mkdirSync(ocExt, { recursive: true })
    writeFileSync(
      ocCfg,
      JSON.stringify({
        plugins: {
          slots: { memory: 'kioku' },
          entries: { kioku: { enabled: true } },
          installs: { kioku: { version: CLI_VERSION } },
        },
      }),
    )
    await recordSetupValue(
      'openclaw',
      'plugins.slots.memory',
      { existed: true, before: 'memory-custom', written: 'kioku' },
      env,
    )
    const ocDeskRes = await uninstallPlugin('openclaw', {
      env: { ...env, PATH: '' },
      cwd: dir,
    })
    expect(ocDeskRes.status).toBe('uninstalled')
    expect(existsSync(ocExt)).toBe(false)
    expect(JSON.parse(readFileSync(ocCfg, 'utf8'))).toEqual({
      plugins: {
        slots: { memory: 'memory-custom' },
        entries: {},
      },
    })

    // openclaw：有 CLI 时调用 plugins disable/uninstall + gateway restart
    const ocLog = join(dir, 'openclaw-uninstall.log')
    mkdirSync(ocExt, { recursive: true })
    fakeCommand(
      bin,
      'openclaw',
      `require('node:fs').appendFileSync(${JSON.stringify(ocLog)}, process.argv.slice(2).join(' ') + '\\n')`,
    )
    const ocCliRes = await uninstallPlugin('openclaw', { env, cwd: dir })
    expect(ocCliRes.status).toBe('uninstalled')
    const ocCalls = readFileSync(ocLog, 'utf8').trim().split('\n')
    expect(ocCalls).toContain('plugins uninstall kioku')
    expect(ocCalls).toContain('gateway restart')
  })

  it('不误删共享第三方市场、插件卸载失败不删市场、删市场失败在 notes 提示手工命令，且 agy 有 setupState 时保留 config.json 交由 --undo 还原', async () => {
    // 1. Claude Code：共享第三方市场 team-mp 绝不移除；仅移除 kioku 或指向 lonelyman0108/kioku 的市场
    const ccLog = join(dir, 'cc-mp.log')
    fakeCommand(
      bin,
      'claude',
      [
        `const fs = require('node:fs')`,
        `const args = process.argv.slice(2)`,
        `fs.appendFileSync(${JSON.stringify(ccLog)}, args.join(' ') + '\\n')`,
        `if (process.env.FAIL_UNINSTALL === '1' && args[1] === 'uninstall') process.exit(1)`,
        `if (process.env.FAIL_MP === '1' && args[1] === 'marketplace') process.exit(1)`,
      ].join('\n'),
    )
    mkdirSync(join(dir, 'claude', 'plugins'), { recursive: true })
    writeFileSync(
      join(dir, 'claude', 'settings.json'),
      JSON.stringify({ enabledPlugins: { 'kioku@team-mp': true } }),
    )
    writeFileSync(
      join(dir, 'claude', 'plugins', 'known_marketplaces.json'),
      JSON.stringify({ 'team-mp': { repo: 'acme/shared-plugins' } }),
    )
    const sharedRes = await uninstallPlugin('claude-code', { env, cwd: dir })
    expect(sharedRes.status).toBe('uninstalled')
    expect(readFileSync(ccLog, 'utf8').trim().split('\n')).toEqual([
      'plugin uninstall kioku@team-mp',
    ])

    // 2. 插件卸载失败时不执行 marketplace remove
    writeFileSync(ccLog, '')
    writeFileSync(
      join(dir, 'claude', 'settings.json'),
      JSON.stringify({ enabledPlugins: { 'kioku@kioku': true } }),
    )
    writeFileSync(
      join(dir, 'claude', 'plugins', 'known_marketplaces.json'),
      JSON.stringify({ kioku: { repo: 'lonelyman0108/kioku-plugins' } }),
    )
    const failUn = await uninstallPlugin('claude-code', {
      env: { ...env, FAIL_UNINSTALL: '1' },
      cwd: dir,
    })
    expect(failUn.status).toBe('manual')
    expect(readFileSync(ccLog, 'utf8').trim().split('\n')).toEqual(['plugin uninstall kioku@kioku'])

    // 3. 插件卸载成功但删市场失败时，返回 uninstalled 并在 notes 提示手工命令
    writeFileSync(ccLog, '')
    const failMp = await uninstallPlugin('claude-code', {
      env: { ...env, FAIL_MP: '1' },
      cwd: dir,
    })
    expect(failMp.status).toBe('uninstalled')
    expect(failMp.notes?.join('\n')).toContain('/plugin marketplace remove kioku')

    // 4. Codex：同样仅在 plugin remove 成功后删市场，删市场失败写入 notes，且不误删共享市场
    const cxLog = join(dir, 'cx-mp.log')
    fakeCommand(
      bin,
      'codex',
      [
        `const fs = require('node:fs')`,
        `const args = process.argv.slice(2)`,
        `fs.appendFileSync(${JSON.stringify(cxLog)}, args.join(' ') + '\\n')`,
        `if (process.env.FAIL_UNINSTALL === '1' && args[1] === 'remove') process.exit(1)`,
        `if (process.env.FAIL_MP === '1' && args[1] === 'marketplace') process.exit(1)`,
      ].join('\n'),
    )
    mkdirSync(join(dir, 'codex', 'plugins'), { recursive: true })
    writeFileSync(
      join(dir, 'codex', 'config.toml'),
      '[plugins."kioku@kioku"]\nenabled = true\n\n[marketplaces.kioku]\nurl = "https://github.com/lonelyman0108/kioku-plugins"\n',
    )
    writeFileSync(
      join(dir, 'codex', 'plugins', 'known_marketplaces.json'),
      JSON.stringify({
        'team-mp': { repo: 'acme/shared' },
        kioku: { repo: 'lonelyman0108/kioku-plugins' },
      }),
    )
    const cxFailUn = await uninstallPlugin('codex', {
      env: { ...env, FAIL_UNINSTALL: '1' },
      cwd: dir,
    })
    expect(cxFailUn.status).toBe('manual')
    expect(readFileSync(cxLog, 'utf8').trim().split('\n')).toEqual(['plugin remove kioku@kioku'])

    writeFileSync(cxLog, '')
    const cxFailMp = await uninstallPlugin('codex', {
      env: { ...env, FAIL_MP: '1' },
      cwd: dir,
    })
    expect(cxFailMp.status).toBe('uninstalled')
    expect(cxFailMp.notes?.join('\n')).toContain('plugin marketplace remove kioku')
    expect(readFileSync(cxLog, 'utf8')).not.toContain('team-mp')

    // 5. AGY：setupState 记录了 plugins.kioku.enabled 时，removeManagedAgyPlugin 不提前清空 config.json
    const agyManaged = join(dir, 'agy', 'plugins', 'kioku')
    const agyCfg = join(dir, 'agy', 'config.json')
    mkdirSync(agyManaged, { recursive: true })
    writeFileSync(
      join(agyManaged, '.kioku-managed.json'),
      JSON.stringify({ name: 'kioku', managedBy: '@kioku-memory/cli', version: CLI_VERSION }),
    )
    writeFileSync(
      agyCfg,
      JSON.stringify({ plugins: { kioku: { enabled: true, customKey: 'keep' } } }),
    )
    await recordSetupValue(
      'agy',
      'plugins.kioku.enabled',
      {
        existed: true,
        before: { enabled: false, customKey: 'keep' },
        written: { enabled: true, customKey: 'keep' },
      },
      env,
    )
    expect(await removeManagedAgyPlugin({ env })).toBe(true)
    expect(existsSync(agyManaged)).toBe(false)
    expect(JSON.parse(readFileSync(agyCfg, 'utf8'))).toEqual({
      plugins: { kioku: { enabled: true, customKey: 'keep' } },
    })
  })
})
