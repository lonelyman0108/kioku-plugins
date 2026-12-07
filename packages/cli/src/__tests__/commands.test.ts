import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  connectCommand,
  disconnectCommand,
  localCommand,
  openCommand,
  uninstallCommand,
  upgradeCommand,
} from '../commands/manage.ts'
import { statusCommand } from '../commands/status.ts'
import { KiokuFailure, UsageError, readProfile, readToolCacheSync, writeProfile } from '../core.ts'
import { doctor } from '../doctor.ts'
import { readCliPreferences } from '../identity.ts'
import { main } from '../index.ts'
import { installPlugin } from '../installer.ts'
import { PLATFORMS } from '../platforms.ts'

const KEY = 'kioku_cmd_test_key'

let server: Server
let base: string

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      if (req.url === '/v1/health') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ status: 'ok', version: '0.6.0', api: 3 }))
        return
      }
      if (req.url === '/v1/setup/status') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ needsSetup: false }))
        return
      }
      if (req.url === '/v1/device/authorize') {
        res.writeHead(201, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            deviceCode: 'dev-1',
            userCode: 'ABCD-1234',
            verificationPath: '/device',
            expiresIn: 600,
            interval: 1,
          }),
        )
        return
      }
      if (req.url === '/v1/device/token') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            status: 'approved',
            keys: [
              {
                runtimeFamily: 'agy',
                status: 'issued',
                key: KEY,
                client: { id: 'a', slug: 'agy', name: 'Antigravity', runtimeFamily: 'agy' },
              },
            ],
          }),
        )
        return
      }
      if (req.url === '/v1/whoami') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            accountName: 'owner',
            key: {
              id: 'key-agy',
              name: 'Antigravity',
              prefix: 'kioku_agy',
              runtimeFamily: 'agy',
              envs: [],
              allowedRealms: null,
              canWrite: true,
              canResolveCredentials: false,
            },
            client: {
              slug: 'agy',
              name: 'Antigravity',
              runtimeFamily: 'agy',
            },
          }),
        )
        return
      }
      if (req.url === '/v1/mcp') {
        const msg = JSON.parse(body || '{}') as { id?: number }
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
              ],
            },
          }),
        )
        return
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
let env: Record<string, string | undefined>

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'kioku-cmds-'))
  env = {
    HOME: join(dir, 'home'),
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
    PATH: '',
  }
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('新管理子命令集', () => {
  it('status [--json]：渲染方框卡片、折叠未检测客户端，--json 不含密钥', async () => {
    await writeProfile('agy', { url: base, key: KEY }, env)
    mkdirSync(join(dir, 'agy'), { recursive: true })

    let text = ''
    const code = await statusCommand([], { env, cwd: dir, out: { write: (c) => (text += c) } })
    expect(code).toBe(0)
    expect(text).toContain('Kioku 状态')
    expect(text).toContain('Antigravity')
    expect(text).toContain('未检测到客户端')
    expect(text).not.toContain(KEY)

    let jsonText = ''
    const jsonCode = await statusCommand(['--json'], {
      env,
      cwd: dir,
      out: { write: (c) => (jsonText += c) },
    })
    expect(jsonCode).toBe(0)
    const parsed = JSON.parse(jsonText) as {
      server: { url: string }
      platforms: Array<{ id: string }>
    }
    expect(parsed.server.url).toBe(base)
    expect(parsed.platforms.some((p) => p.id === 'agy')).toBe(true)
    expect(jsonText).not.toContain(KEY)
  })

  it('connect / upgrade / disconnect：完成 agy 全流程连接、插件同步握手、更新与干净断开', async () => {
    let connectOut = ''
    const connectCode = await connectCommand(['agy', '--server-url', base, '--no-browser'], {
      env,
      cwd: dir,
      sleep: async () => {},
      now: () => 0,
      open: () => {},
      out: { write: (c) => (connectOut += c) },
    })
    expect(connectCode).toBe(0)
    expect(connectOut).toContain('已接入：Antigravity')
    expect(connectOut).toContain('已安装 Antigravity 插件')
    expect(connectOut).toContain('MCP 工具 1 个')
    expect(await readProfile('agy', env)).toMatchObject({ url: base, key: KEY })
    expect(existsSync(join(dir, 'agy', 'plugins', 'kioku', '.kioku-managed.json'))).toBe(true)

    let upgradeOut = ''
    const upgradeCode = await upgradeCommand(['agy'], {
      env,
      cwd: dir,
      installFn: installPlugin,
      out: { write: (c) => (upgradeOut += c) },
    })
    expect(upgradeCode).toBe(0)
    expect(upgradeOut).toContain('已更新 Antigravity 插件')
    expect(upgradeOut).toContain('MCP 握手正常（1 个工具）')

    await writeProfile('openclaw', { url: base, key: KEY }, env)
    let clawOut = ''
    const clawUpgrade = await upgradeCommand(['openclaw'], {
      env,
      cwd: dir,
      installFn: async () => ({
        id: 'openclaw',
        status: 'upgraded',
        message: '已更新 OpenClaw 插件',
      }),
      out: { write: (c) => (clawOut += c) },
    })
    expect(clawUpgrade).toBe(0)
    expect(clawOut).toContain('已刷新 MCP 工具清单（1 个工具）')
    expect(readToolCacheSync('openclaw', env)?.tools).toHaveLength(1)

    await expect(
      disconnectCommand(['agy'], {
        env,
        cwd: dir,
        stdin: { isTTY: false } as never,
        out: { write: () => true },
      }),
    ).rejects.toThrow('--yes')

    let discOut = ''
    const discCode = await disconnectCommand(['agy', '--yes'], {
      env,
      cwd: dir,
      out: { write: (c) => (discOut += c) },
    })
    expect(discCode).toBe(0)
    expect(await readProfile('agy', env)).toBeNull()
    expect(existsSync(join(dir, 'agy', 'mcp_config.json'))).toBe(false)
    // 默认 disconnect 轻量断开配置，保留托管插件目录；带 --purge 才一并卸载插件
    expect(existsSync(join(dir, 'agy', 'plugins', 'kioku'))).toBe(true)

    let purgeOut = ''
    const purgeCode = await disconnectCommand(['agy', '--purge', '--yes'], {
      env,
      cwd: dir,
      out: { write: (c) => (purgeOut += c) },
    })
    expect(purgeCode).toBe(0)
    expect(existsSync(join(dir, 'agy', 'plugins', 'kioku'))).toBe(false)
    expect(purgeOut).not.toContain(KEY)
  })

  it('uninstall 与 upgrade --check / --dry-run / --no-sync-config 与 local status 版本展示', async () => {
    const order: string[] = []
    await writeProfile('agy', { url: base, key: KEY }, env)
    await installPlugin('agy', { env, cwd: dir })
    expect(existsSync(join(dir, 'agy', 'plugins', 'kioku'))).toBe(true)

    // --help 包含 uninstall 子命令
    let helpOut = ''
    expect(await main(['--help'], { env, out: { write: (c) => (helpOut += String(c)) } })).toBe(0)
    expect(helpOut).toContain('uninstall')

    // --keep-plugin 与 --keep-config 互斥
    await expect(
      uninstallCommand(['agy', '--keep-plugin', '--keep-config', '--yes'], {
        env,
        cwd: dir,
        out: { write: () => true },
      }),
    ).rejects.toThrow(UsageError)

    // uninstall 先卸插件再撤销配置，且提醒吊销访问密钥（不含明文密钥）
    let uninstallOut = ''
    const uCode = await uninstallCommand(['agy', '--yes'], {
      env,
      cwd: dir,
      out: { write: (c) => (uninstallOut += c) },
      uninstallFn: async (id) => {
        order.push(`uninstall:${id}`)
        rmSync(join(dir, 'agy', 'plugins', 'kioku'), { recursive: true, force: true })
        return { id, status: 'uninstalled', message: '已卸载 Antigravity 插件' }
      },
    })
    expect(uCode).toBe(0)
    expect(order).toEqual(['uninstall:agy'])
    expect(existsSync(join(dir, 'agy', 'plugins', 'kioku'))).toBe(false)
    expect(await readProfile('agy', env)).toBeNull()
    expect(uninstallOut).toContain('/settings/keys')
    expect(uninstallOut).not.toContain(KEY)

    // upgrade --json 必须配合 --check
    await expect(
      upgradeCommand(['--json'], { env, cwd: dir, out: { write: () => true } }),
    ).rejects.toThrow(UsageError)

    // upgrade --check 全部最新时给出明确正向确认，并支持 --json
    await writeProfile('agy', { url: base, key: KEY }, env)
    await installPlugin('agy', { env, cwd: dir })
    let checkText = ''
    const checkCode = await upgradeCommand(['agy', '--check'], {
      env,
      cwd: dir,
      out: { write: (c) => (checkText += c) },
      checkUpdatesFn: async () => ({
        ok: true,
        source: 'network',
        registry: 'https://registry.npmjs.org',
        checkedAt: new Date().toISOString(),
        latest: '1.1.0',
        edge: null,
      }),
    })
    expect(checkCode).toBe(0)
    expect(checkText).toContain('均为最新版本')

    let checkJson = ''
    expect(
      await upgradeCommand(['agy', '--check', '--json'], {
        env,
        cwd: dir,
        out: { write: (c) => (checkJson += c) },
        checkUpdatesFn: async () => ({
          ok: true,
          source: 'network',
          registry: 'https://registry.npmjs.org',
          checkedAt: '2026-12-07T00:00:00.000Z',
          latest: '9.9.0',
          edge: null,
        }),
      }),
    ).toBe(0)
    const parsedCheck = JSON.parse(checkJson) as {
      ok: boolean
      cli: { status: string; target: string }
    }
    expect(parsedCheck.ok).toBe(true)
    expect(parsedCheck.cli.status).toBe('outdated')
    expect(parsedCheck.cli.target).toBe('9.9.0')

    // upgrade --dry-run / --no-sync-config
    let dryDefault = ''
    expect(
      await upgradeCommand(['agy', '--dry-run'], {
        env,
        cwd: dir,
        out: { write: (c) => (dryDefault += c) },
      }),
    ).toBe(0)
    expect(dryDefault).toContain('同步托管配置')

    let dryNoSync = ''
    expect(
      await upgradeCommand(['agy', '--dry-run', '--no-sync-config'], {
        env,
        cwd: dir,
        out: { write: (c) => (dryNoSync += c) },
      }),
    ).toBe(0)
    expect(dryNoSync).not.toContain('同步托管配置')

    // local status 展示服务端构建版本与日期
    let localVerOut = ''
    expect(
      await localCommand(['status', '--dir', join(dir, 'local-kioku')], {
        env,
        out: { write: (c) => (localVerOut += c) },
        composeStateFn: async () => 'running',
        setupDoneFn: async () => true,
        probeHealth: async () => ({
          generation: 3,
          state: 'ok',
          version: 'edge',
          commit: 'f740dd91234567890abcdef',
          builtAt: '2026-12-07T08:00:00.000Z',
        }),
      }),
    ).toBe(0)
    expect(localVerOut).toContain('edge (f740dd9)')
    expect(localVerOut).toContain('2026-12-07')
  })

  it('doctor --all --json：批量巡检全部平台并输出 JSON', async () => {
    await writeProfile('agy', { url: base, key: KEY }, env)
    let jsonOut = ''
    const code = await doctor(['--all', '--json'], {
      env,
      cwd: dir,
      out: { write: (c) => (jsonOut += c) },
    })
    expect(code).toBe(1) // 未配置的其余平台会报告未配过
    const report = JSON.parse(jsonOut) as { ok: boolean; targets: Array<{ id: string }> }
    expect(report.ok).toBe(false)
    expect(report.targets).toHaveLength(Object.keys(PLATFORMS).length)
    expect(report.targets.some((t) => t.id === 'zcode')).toBe(true)
    expect(jsonOut).not.toContain(KEY)
  })

  it('open 与 local status：正常解析服务地址与展示本机 Docker 状态', async () => {
    const opened: string[] = []
    let openOut = ''
    const openCode = await openCommand(['--server-url', `${base}/`], {
      env,
      out: { write: (c) => (openOut += c) },
      open: (u) => opened.push(u),
    })
    expect(openCode).toBe(0)
    expect(opened).toEqual([base])
    expect(openOut).toContain(base)

    let localOut = ''
    const localCode = await localCommand(['status', '--dir', join(dir, 'local-kioku')], {
      env,
      out: { write: (c) => (localOut += c) },
    })
    expect(localCode).toBe(0)
    expect(localOut).toContain('本机 Kioku 服务')
    expect(localOut).toContain('未创建')

    let upOkOut = ''
    const upOkCode = await localCommand(['up', '--dir', join(dir, 'local-kioku')], {
      env,
      out: { write: (c) => (upOkOut += c) },
      probeHealth: async () => ({ generation: 3, state: 'ok', version: '0.7.0' }),
    })
    expect(upOkCode).toBe(0)
    expect(upOkOut).toContain('已经有 Kioku 在运行')

    await expect(
      localCommand(['up', '--dir', join(dir, 'local-kioku')], {
        env,
        out: { write: () => true },
        probeHealth: async () => ({ generation: 2, state: 'ok', version: '0.6.0' }),
      }),
    ).rejects.toThrow(/服务端版本过旧（0\.6\.0）/)

    await expect(
      localCommand(['up', '--dir', join(dir, 'local-kioku')], {
        env,
        out: { write: () => true },
        probeHealth: async () => ({ generation: 4, state: 'ok', version: '0.9.0' }),
      }),
    ).rejects.toThrow(/第 4 代/)
  })

  it('main --help 列出所有新增子命令', async () => {
    let help = ''
    const orig = process.stdout.write.bind(process.stdout)
    process.stdout.write = ((chunk: string | Uint8Array) => {
      help += String(chunk)
      return true
    }) as typeof process.stdout.write
    try {
      expect(await main(['--help'])).toBe(0)
    } finally {
      process.stdout.write = orig
    }
    for (const cmd of [
      'status',
      'connect',
      'disconnect',
      'upgrade',
      'doctor',
      'local',
      'open',
      'cred',
      'run',
    ]) {
      expect(help).toContain(cmd)
    }
  })

  it('未配置服务地址时 status / open 给出配置引导与 KIOKU_URL 提示，connect <平台> 在 TTY 下交互询问地址', async () => {
    const envWithWrongVar = { ...env, KIOKU_URL: base }

    let statusOut = ''
    expect(
      await statusCommand([], {
        env: envWithWrongVar,
        cwd: dir,
        out: { write: (c) => (statusOut += c), columns: 100 },
      }),
    ).toBe(0)
    expect(statusOut).toContain('尚未配置服务地址')
    expect(statusOut).toContain('运行 kioku 进入控制台配置')
    expect(statusOut).toContain('kioku local up')
    expect(statusOut).toContain('检测到环境变量 KIOKU_URL，Kioku 使用 KIOKU_SERVER_URL')

    await expect(
      openCommand([], { env: envWithWrongVar, out: { write: () => true }, open: () => {} }),
    ).rejects.toThrow(/运行 kioku 设置服务地址.*检测到环境变量 KIOKU_URL/)

    // 非 TTY 指定平台且无服务地址仍抛 UsageError
    await expect(
      connectCommand(['agy'], {
        env,
        cwd: dir,
        stdin: { isTTY: false } as never,
        out: { isTTY: false, write: () => true },
      }),
    ).rejects.toThrow(UsageError)

    // TTY 指定平台且无服务地址时交互式提示输入地址并写入 cli.json
    const ttyIn = Object.assign(new EventEmitter(), {
      isTTY: true,
      isRaw: false,
      setRawMode: vi.fn((mode: boolean) => {
        ttyIn.isRaw = mode
      }),
      resume: vi.fn(),
      pause: vi.fn(),
      async *[Symbol.asyncIterator](): AsyncGenerator<Buffer | string> {},
    })
    let ttyOutText = ''
    const ttyOut = {
      isTTY: true,
      columns: 96,
      write: (chunk: string | Uint8Array) => {
        ttyOutText += String(chunk)
        return true
      },
    }

    const connectPromise = connectCommand(['agy', '--no-browser'], {
      env: envWithWrongVar,
      cwd: dir,
      stdin: ttyIn as never,
      out: ttyOut,
      sleep: async () => {},
      now: () => 0,
      open: () => {},
    })

    await vi.waitFor(() => expect(ttyOutText).toContain('Kioku 的服务地址'))
    expect(ttyOutText).toContain('检测到环境变量 KIOKU_URL')
    for (const ch of base) {
      ttyIn.emit('keypress', ch, { name: ch })
    }
    ttyIn.emit('keypress', '\r', { name: 'return' })

    expect(await connectPromise).toBe(0)
    expect(await readCliPreferences(envWithWrongVar)).toEqual({ serverUrl: base })
    expect(await readProfile('agy', envWithWrongVar)).toMatchObject({ url: base, key: KEY })
  })

  it('kioku connect 遇非法 KIOKU_SERVER_URL：非 TTY 立即报错，TTY 先展示提示并询问地址再选平台', async () => {
    const badEnv = { ...env, KIOKU_SERVER_URL: 'ftp://bad.example.com' }

    // 非 TTY 下立即按格式错误失败，不静默回退
    await expect(
      connectCommand(['agy'], {
        env: badEnv,
        cwd: dir,
        stdin: { isTTY: false } as never,
        out: { isTTY: false, write: () => true },
      }),
    ).rejects.toThrow(KiokuFailure)

    // TTY 下先展示环境变量警告并询问服务地址，确认后再进入平台多选
    const ttyIn = Object.assign(new EventEmitter(), {
      isTTY: true,
      isRaw: false,
      setRawMode: vi.fn((mode: boolean) => {
        ttyIn.isRaw = mode
      }),
      resume: vi.fn(),
      pause: vi.fn(),
      async *[Symbol.asyncIterator](): AsyncGenerator<Buffer | string> {},
    })
    let ttyOutText = ''
    const ttyOut = {
      isTTY: true,
      columns: 96,
      write: (chunk: string | Uint8Array) => {
        ttyOutText += String(chunk)
        return true
      },
    }

    const connectPromise = connectCommand([], {
      env: badEnv,
      cwd: dir,
      stdin: ttyIn as never,
      out: ttyOut,
      sleep: async () => {},
      now: () => 0,
      open: () => {},
    })

    await vi.waitFor(() => expect(ttyOutText).toContain('Kioku 的服务地址'))
    expect(ttyOutText).toContain('环境变量 KIOKU_SERVER_URL 格式有误')
    expect(ttyOutText).not.toContain('接入哪些平台')

    for (const ch of base) {
      ttyIn.emit('keypress', ch, { name: ch })
    }
    ttyIn.emit('keypress', '\r', { name: 'return' })

    await vi.waitFor(() => expect(ttyOutText).toContain('接入哪些平台'))
    ttyIn.emit('keypress', '\x1b', { name: 'escape' })
    expect(await connectPromise).toBe(0)
  })
})
