import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { readProfile } from '../core.ts'
import { doctor } from '../doctor.ts'
import { scanPlatform } from '../panel.ts'
import { setup } from '../setup.ts'

const execFileAsync = promisify(execFile)
const cliBin = fileURLToPath(new URL('../../bin/kioku', import.meta.url))
const KEY = 'kioku_cc_test_key'

const WHO = {
  accountName: 'owner',
  key: {
    id: 'key-cc',
    name: 'Claude Code',
    prefix: 'kioku_cc',
    runtimeFamily: 'claudecode',
    envs: [],
    allowedRealms: null,
    canWrite: true,
    canResolveCredentials: false,
  },
  client: {
    slug: 'cc',
    name: 'Claude Code',
    runtimeFamily: 'claudecode',
  },
}

let server: Server
let base: string
let requests: Array<{ url?: string; auth?: string }> = []

beforeAll(async () => {
  server = createServer((req, res) => {
    requests.push({ url: req.url, auth: req.headers.authorization })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(WHO))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address() as { port: number }
  base = `http://127.0.0.1:${addr.port}`
})

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

let dir: string
let env: Record<string, string | undefined>

beforeEach(() => {
  requests = []
  dir = mkdtempSync(join(tmpdir(), 'kioku-cc-unified-'))
  env = {
    CLAUDE_CONFIG_DIR: join(dir, 'claude'),
    KIOKU_CONFIG_DIR: join(dir, 'kioku'),
  }
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('Claude Code 统一授权', () => {
  it('kioku setup claude-code --server-url：写入 claude-code.json 并停用自动记忆；--undo 一起清理', async () => {
    let outText = ''
    const code = await setup(['claude-code', '--server-url', base], {
      env,
      cwd: dir,
      readKey: async () => KEY,
      login: null,
      out: { write: (chunk) => (outText += String(chunk)) },
    })
    expect(code).toBe(0)
    expect(outText).toContain('claude-code.json')
    expect(await readProfile('claude-code', env)).toMatchObject({ url: base, key: KEY })
    const settings = JSON.parse(readFileSync(join(dir, 'claude', 'settings.json'), 'utf8'))
    expect(settings.autoMemoryEnabled).toBe(false)

    // undo 同时删除新建后变空的 settings.json 并删掉 claude-code.json
    const undoCode = await setup(['claude-code', '--undo'], {
      env,
      cwd: dir,
      out: { write: () => {} },
    })
    expect(undoCode).toBe(0)
    expect(await readProfile('claude-code', env)).toBeNull()
    expect(existsSync(join(dir, 'claude', 'settings.json'))).toBe(false)
  })

  it('--undo 清理损坏的 claude-code.json、精准恢复原 autoMemoryEnabled 且无备份时不误报', async () => {
    const settingsPath = join(dir, 'claude', 'settings.json')
    const profilePath = join(dir, 'kioku', 'claude-code.json')
    mkdirSync(join(dir, 'claude'), { recursive: true })
    writeFileSync(
      settingsPath,
      JSON.stringify({
        autoMemoryEnabled: true,
        env: { CUSTOM_TOKEN: 'Bearer secret_inline_token' },
      }),
    )

    let setupText = ''
    expect(
      await setup(['claude-code', '--server-url', base], {
        env,
        cwd: dir,
        readKey: async () => KEY,
        login: null,
        out: { write: (chunk) => (setupText += String(chunk)) },
      }),
    ).toBe(0)
    expect(existsSync(`${settingsPath}.kioku-backup`)).toBe(false)
    expect(setupText).not.toContain('已有更早的备份')
    expect(JSON.parse(readFileSync(settingsPath, 'utf8')).autoMemoryEnabled).toBe(false)

    // 破坏 claude-code.json 后，--undo --dry-run 仍列出删除，执行 --undo 后删掉损坏文件并恢复 autoMemoryEnabled: true
    writeFileSync(profilePath, '{ broken json')
    let dryText = ''
    expect(
      await setup(['claude-code', '--undo', '--dry-run'], {
        env,
        cwd: dir,
        out: { write: (chunk) => (dryText += String(chunk)) },
      }),
    ).toBe(0)
    expect(dryText).toContain('claude-code.json')
    expect(existsSync(profilePath)).toBe(true)

    let undoText = ''
    expect(
      await setup(['claude-code', '--undo'], {
        env,
        cwd: dir,
        out: { write: (chunk) => (undoText += String(chunk)) },
      }),
    ).toBe(0)
    expect(existsSync(profilePath)).toBe(false)
    expect(undoText).not.toContain('.kioku-backup')
    expect(JSON.parse(readFileSync(settingsPath, 'utf8')).autoMemoryEnabled).toBe(true)
  })

  it('接入前已显式设置 autoMemoryEnabled: false 时 --undo 保持停用且不误报已启用', async () => {
    const settingsPath = join(dir, 'claude', 'settings.json')
    mkdirSync(join(dir, 'claude'), { recursive: true })
    writeFileSync(settingsPath, JSON.stringify({ model: 'sonnet', autoMemoryEnabled: false }))

    expect(
      await setup(['claude-code', '--server-url', base], {
        env,
        cwd: dir,
        readKey: async () => KEY,
        login: null,
        out: { write: () => {} },
      }),
    ).toBe(0)

    let undoText = ''
    expect(
      await setup(['claude-code', '--undo'], {
        env,
        cwd: dir,
        out: { write: (chunk) => (undoText += String(chunk)) },
      }),
    ).toBe(0)
    expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual({
      model: 'sonnet',
      autoMemoryEnabled: false,
    })
    expect(undoText).toContain('接入前已停用')
    expect(undoText).not.toContain('已启用')
  })

  it('kioku doctor claude-code：优先读 claude-code.json，缺失时回退 CLAUDE_PLUGIN_OPTION_* 与环境变量', async () => {
    mkdirSync(join(dir, 'claude'), { recursive: true })
    writeFileSync(
      join(dir, 'claude', 'settings.json'),
      JSON.stringify({ enabledPlugins: { 'kioku@kioku': true }, autoMemoryEnabled: false }),
    )

    // /plugin 配置变量回退
    let pluginText = ''
    const pluginCode = await doctor(['claude-code'], {
      env: {
        ...env,
        CLAUDE_PLUGIN_OPTION_SERVER_URL: base,
        CLAUDE_PLUGIN_OPTION_API_KEY: KEY,
      },
      cwd: dir,
      out: { write: (chunk) => (pluginText += String(chunk)) },
    })
    expect(pluginCode).toBe(0)
    expect(pluginText).toContain(`✓ 地址 ${base}`)
    expect(pluginText).toContain('✓ Claude Code 的 kioku 插件已启用')

    // 写入 profile 后优先读 profile
    await setup(['claude-code', '--server-url', base], {
      env,
      cwd: dir,
      readKey: async () => KEY,
      login: null,
      out: { write: () => {} },
    })
    let profileText = ''
    const profileCode = await doctor(['claude-code'], {
      env,
      cwd: dir,
      out: { write: (chunk) => (profileText += String(chunk)) },
    })
    expect(profileCode).toBe(0)
    expect(profileText).toContain(`✓ 地址 ${base}（${join(dir, 'kioku', 'claude-code.json')}）`)
  })

  it('scanPlatform：无 profile 且无插件为 none；仅启用插件为 manual；有 profile 为 ok', async () => {
    mkdirSync(join(dir, 'claude'), { recursive: true })
    const rowNone = await scanPlatform('claude-code', { env, cwd: dir, url: base })
    expect(rowNone.connection).toBe('none')

    writeFileSync(
      join(dir, 'claude', 'settings.json'),
      JSON.stringify({ enabledPlugins: { 'kioku@kioku': true } }),
    )
    const rowManual = await scanPlatform('claude-code', { env, cwd: dir, url: base })
    expect(rowManual.connection).toBe('manual')

    await setup(['claude-code', '--server-url', base], {
      env,
      cwd: dir,
      readKey: async () => KEY,
      login: null,
      out: { write: () => {} },
    })
    const rowOk = await scanPlatform('claude-code', { env, cwd: dir, url: base })
    expect(rowOk.connection).toBe('ok')
  })

  it('bin/kioku 可直接执行并输出用法', async () => {
    expect(existsSync(cliBin)).toBe(true)
    const { stdout } = await execFileAsync(process.execPath, [cliBin, '--help'], {
      env: { ...env, KIOKU_LANG: 'zh-CN' },
    })
    expect(stdout).toContain('用法：kioku <子命令>')
  })

  it('setup / doctor / undo 支持 zh-CN、zh-TW 与 en 三语言输出', async () => {
    const cases = [
      {
        locale: 'zh-CN',
        setupDone: 'Claude Code 已配好，新开会话生效。',
        disabledDoc: 'Claude Code 的自动记忆（auto memory）已停用（用户设置）',
        undoEnabled: 'Claude Code 的自动记忆（auto memory）已启用，新开会话生效',
      },
      {
        locale: 'zh-TW',
        setupDone: 'Claude Code 已設定完成，開啟新工作階段生效。',
        disabledDoc: 'Claude Code 的自動記憶（auto memory）已停用（使用者設定）',
        undoEnabled: 'Claude Code 的自動記憶（auto memory）已啟用，開啟新工作階段生效',
      },
      {
        locale: 'en',
        setupDone: 'Claude Code configured; takes effect in new sessions.',
        disabledDoc: 'Claude Code auto memory is disabled (user settings)',
        undoEnabled: 'Claude Code auto memory enabled; takes effect in new sessions',
      },
    ] as const

    for (const item of cases) {
      const locEnv = { ...env, KIOKU_LANG: item.locale }
      let setupText = ''
      expect(
        await setup(['claude-code', '--server-url', base], {
          env: locEnv,
          cwd: dir,
          readKey: async () => KEY,
          login: null,
          out: { write: (chunk) => (setupText += String(chunk)) },
        }),
      ).toBe(0)
      expect(setupText).toContain(item.setupDone)
      expect(setupText).not.toContain(KEY)

      let docText = ''
      await doctor(['claude-code'], {
        env: locEnv,
        cwd: dir,
        out: { write: (chunk) => (docText += String(chunk)) },
      })
      expect(docText).toContain(item.disabledDoc)

      let undoText = ''
      expect(
        await setup(['claude-code', '--undo'], {
          env: locEnv,
          cwd: dir,
          out: { write: (chunk) => (undoText += String(chunk)) },
        }),
      ).toBe(0)
      expect(undoText).toContain(item.undoEnabled)
    }
  })
})
