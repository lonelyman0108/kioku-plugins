import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { parseStatusArgs, statusCommand } from '../commands/status.ts'
import { UsageError, writeProfile } from '../core.ts'
import type { Env } from '../types.ts'
import { CLI_VERSION } from '../version.ts'

const KEY = 'kioku_status_test_key'

let server: Server
let base: string
let pendingDreamCountReply: number | undefined
let canResolveReply = true
let canRevealReply = false
let featuresReply: { credentials: boolean } | undefined
let healthReplyOverride: (() => { status: number; body: unknown }) | null = null

beforeAll(async () => {
  server = createServer((req, res) => {
    const send = (status: number, payload: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(payload))
    }
    if (req.url === '/v1/health') {
      if (healthReplyOverride) {
        const custom = healthReplyOverride()
        return send(custom.status, custom.body)
      }
      return send(200, { status: 'ok', version: '1.1.0', api: 3 })
    }
    if (req.url === '/v1/setup/status') {
      return send(200, { needsSetup: false })
    }
    if (req.url === '/v1/whoami') {
      return send(200, {
        accountName: 'owner',
        key: {
          id: 'key-codex',
          name: 'Codex',
          prefix: 'kioku_cdx',
          runtimeFamily: 'codex',
          envs: ['mac'],
          allowedRealms: ['work'],
          focusRealms: ['work'],
          canWrite: true,
          canResolveCredentials: canResolveReply,
          canRevealCredentials: canRevealReply,
        },
        client: {
          slug: 'codex',
          name: 'Codex',
          runtimeFamily: 'codex',
        },
        locale: 'zh-CN',
        ...(pendingDreamCountReply !== undefined
          ? { pendingDreamCount: pendingDreamCountReply }
          : {}),
        ...(featuresReply !== undefined ? { features: featuresReply } : {}),
      })
    }
    send(404, { error: 'not found' })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

let dir: string
let env: Env

beforeEach(async () => {
  pendingDreamCountReply = undefined
  canResolveReply = true
  canRevealReply = false
  featuresReply = undefined
  healthReplyOverride = null
  dir = mkdtempSync(join(tmpdir(), 'kioku-status-'))
  env = {
    HOME: join(dir, 'home'),
    KIOKU_CONFIG_DIR: join(dir, 'kioku'),
    CLAUDE_CONFIG_DIR: join(dir, 'claude'),
    AGY_HOME: join(dir, 'agy'),
    GEMINI_CLI_HOME: join(dir, 'gemini'),
    CODEX_HOME: join(dir, 'codex'),
    OPENCLAW_HOME: join(dir, 'openclaw'),
    HERMES_HOME: join(dir, 'hermes'),
    PI_CODING_AGENT_DIR: join(dir, 'pi'),
    DSH_HOME: join(dir, 'dsh'),
    OPENCODE_CONFIG_DIR: join(dir, 'opencode'),
    ZCODE_HOME: join(dir, 'zcode'),
    PATH: '',
  }
  mkdirSync(join(dir, 'codex'), { recursive: true })
  await writeProfile('codex', { url: base, key: KEY }, env)
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('kioku status pendingDreamCount 与参数安全', () => {
  it('whoami.pendingDreamCount > 0 时按三语展示待整理建议条数，并透传至 --json', async () => {
    pendingDreamCountReply = 5

    let zhOut = ''
    expect(
      await statusCommand([], {
        env: { ...env, KIOKU_LANG: 'zh-CN' },
        cwd: dir,
        out: { write: (c) => (zhOut += String(c)), columns: 100 },
      }),
    ).toBe(0)
    expect(zhOut).toContain('待整理建议 5 条')
    expect(zhOut).toContain('仅凭据注入')
    expect(zhOut).not.toContain(KEY)

    let twOut = ''
    expect(
      await statusCommand([], {
        env: { ...env, KIOKU_LANG: 'zh-TW' },
        cwd: dir,
        out: { write: (c) => (twOut += String(c)), columns: 100 },
      }),
    ).toBe(0)
    expect(twOut).toContain('待整理建議 5 筆')
    expect(twOut).toContain('僅憑證注入')

    let enOut = ''
    expect(
      await statusCommand([], {
        env: { ...env, KIOKU_LANG: 'en' },
        cwd: dir,
        out: { write: (c) => (enOut += String(c)), columns: 100 },
      }),
    ).toBe(0)
    expect(enOut).toContain('pending suggestions: 5')
    expect(enOut).toContain('inject credentials only')

    canRevealReply = true
    let revealOut = ''
    expect(
      await statusCommand([], {
        env: { ...env, KIOKU_LANG: 'zh-CN' },
        cwd: dir,
        out: { write: (c) => (revealOut += String(c)), columns: 100 },
      }),
    ).toBe(0)
    expect(revealOut).toContain('凭据注入与读取明文')

    canResolveReply = false
    canRevealReply = false
    let denyOut = ''
    expect(
      await statusCommand([], {
        env: { ...env, KIOKU_LANG: 'zh-CN' },
        cwd: dir,
        out: { write: (c) => (denyOut += String(c)), columns: 100 },
      }),
    ).toBe(0)
    expect(denyOut).toContain('禁止凭据')

    canResolveReply = true
    canRevealReply = true

    let jsonOut = ''
    expect(
      await statusCommand(['--json'], {
        env,
        cwd: dir,
        out: { write: (c) => (jsonOut += String(c)) },
      }),
    ).toBe(0)
    const parsed = JSON.parse(jsonOut) as {
      platforms: Array<{
        id: string
        who?: {
          pendingDreamCount?: number
          locale?: string
          key: { focusRealms?: string[]; canRevealCredentials?: boolean }
        }
      }>
    }
    const codex = parsed.platforms.find((p) => p.id === 'codex')
    expect(codex?.who?.pendingDreamCount).toBe(5)
    expect(codex?.who?.key.canRevealCredentials).toBe(true)
    expect(jsonOut).not.toContain(KEY)
  })

  it('pendingDreamCount 为 0 或缺失时不展示待整理建议提示', async () => {
    pendingDreamCountReply = 0
    let outZero = ''
    expect(
      await statusCommand([], {
        env: { ...env, KIOKU_LANG: 'zh-CN' },
        cwd: dir,
        out: { write: (c) => (outZero += String(c)), columns: 100 },
      }),
    ).toBe(0)
    expect(outZero).not.toContain('待整理建议')

    pendingDreamCountReply = undefined
    let outMissing = ''
    expect(
      await statusCommand([], {
        env: { ...env, KIOKU_LANG: 'en' },
        cwd: dir,
        out: { write: (c) => (outMissing += String(c)), columns: 100 },
      }),
    ).toBe(0)
    expect(outMissing).not.toContain('pending suggestions')
  })

  it('未知选项含 = 时不回显等号后的密文', () => {
    const secret = 'SuperSecretStatusVal_999'
    let caught: unknown
    try {
      parseStatusArgs([`--token=${secret}`], 'zh-CN')
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(UsageError)
    expect((caught as Error).message).toBe('不认识的选项 --token')
    expect((caught as Error).message).not.toContain(secret)
  })

  it('服务端返回 503 + database: failed 时区分展示数据库检查失败提示，不误报暂时无法连接', async () => {
    healthReplyOverride = () => ({
      status: 503,
      body: { status: 'unavailable', api: 3, version: '1.1.0', database: 'failed' },
    })

    let zhFailedOut = ''
    expect(
      await statusCommand(['--server-url', base], {
        env: { ...env, KIOKU_LANG: 'zh-CN' },
        cwd: dir,
        out: { write: (c) => (zhFailedOut += String(c)), columns: 100 },
      }),
    ).toBe(0)
    expect(zhFailedOut).toContain('数据库检查未通过')
    expect(zhFailedOut).not.toContain('数据库暂时无法连接')

    let enFailedOut = ''
    expect(
      await statusCommand(['--server-url', base], {
        env: { ...env, KIOKU_LANG: 'en' },
        cwd: dir,
        out: { write: (c) => (enFailedOut += String(c)), columns: 100 },
      }),
    ).toBe(0)
    expect(enFailedOut).toContain('database check failed')

    healthReplyOverride = () => ({
      status: 503,
      body: { status: 'unavailable', api: 3, version: '1.1.0', database: 'unavailable' },
    })
    let zhUnavailOut = ''
    expect(
      await statusCommand(['--server-url', base], {
        env: { ...env, KIOKU_LANG: 'zh-CN' },
        cwd: dir,
        out: { write: (c) => (zhUnavailOut += String(c)), columns: 100 },
      }),
    ).toBe(0)
    expect(zhUnavailOut).toContain('数据库暂时无法连接')
  })

  it('展示服务端构建版本（含 edge 短 SHA 与日期）并支持 --check-update 文本与 JSON 输出', async () => {
    healthReplyOverride = () => ({
      status: 200,
      body: {
        status: 'ok',
        api: 3,
        version: 'edge',
        commit: 'f740dd9deadbeef',
        builtAt: '2026-12-07T06:30:00.000Z',
      },
    })

    let outText = ''
    expect(
      await statusCommand(['--check-update'], {
        env: { ...env, KIOKU_LANG: 'zh-CN' },
        cwd: dir,
        out: { write: (c) => (outText += String(c)), columns: 100 },
        checkUpdatesFn: async () => ({
          ok: true,
          source: 'network',
          registry: 'https://registry.npmjs.org',
          checkedAt: '2026-12-07T06:30:00.000Z',
          latest: '9.9.0',
          edge: null,
        }),
      }),
    ).toBe(0)
    expect(outText).toContain('edge (f740dd9)')
    expect(outText).toContain('2026-12-07')
    expect(outText).toContain('更新检查')
    expect(outText).toContain('9.9.0')

    let outJson = ''
    expect(
      await statusCommand(['--check-update', '--json'], {
        env,
        cwd: dir,
        out: { write: (c) => (outJson += String(c)) },
        checkUpdatesFn: async () => ({
          ok: true,
          source: 'network',
          registry: 'https://registry.npmjs.org',
          checkedAt: '2026-12-07T06:30:00.000Z',
          latest: CLI_VERSION,
          edge: null,
        }),
      }),
    ).toBe(0)
    const parsed = JSON.parse(outJson) as {
      server: { version?: string; commit?: string; builtAt?: string }
      updateCheck?: { ok: boolean; latest: string | null }
      cliUpdate?: { status: string }
    }
    expect(parsed.server.version).toBe('edge')
    expect(parsed.server.commit).toBe('f740dd9deadbeef')
    expect(parsed.server.builtAt).toBe('2026-12-07T06:30:00.000Z')
    expect(parsed.updateCheck?.ok).toBe(true)
    expect(parsed.updateCheck?.latest).toBe(CLI_VERSION)
    expect(parsed.cliUpdate?.status).toBe('up-to-date')
  })

  it('实例停用托管凭据时在服务端区块聚合展示并收敛同服客户端，跨服客户端行内提示', async () => {
    featuresReply = { credentials: false }
    canResolveReply = false
    canRevealReply = false

    let zhOut = ''
    expect(
      await statusCommand([], {
        env: { ...env, KIOKU_LANG: 'zh-CN' },
        cwd: dir,
        out: { write: (c) => (zhOut += String(c)), columns: 100 },
      }),
    ).toBe(0)
    expect(zhOut).toContain('托管凭据：已停用')
    expect(zhOut).not.toContain('禁止凭据')
    expect(zhOut).not.toContain('仅凭据注入')

    let twOut = ''
    expect(
      await statusCommand([], {
        env: { ...env, KIOKU_LANG: 'zh-TW' },
        cwd: dir,
        out: { write: (c) => (twOut += String(c)), columns: 100 },
      }),
    ).toBe(0)
    expect(twOut).toContain('託管憑證：已停用')
    expect(twOut).not.toContain('禁止憑證')

    let enOut = ''
    expect(
      await statusCommand([], {
        env: { ...env, KIOKU_LANG: 'en' },
        cwd: dir,
        out: { write: (c) => (enOut += String(c)), columns: 100 },
      }),
    ).toBe(0)
    expect(enOut).toContain('Managed credentials: disabled')
    expect(enOut).not.toContain('no credentials')

    let jsonOut = ''
    expect(
      await statusCommand(['--json'], {
        env,
        cwd: dir,
        out: { write: (c) => (jsonOut += String(c)) },
      }),
    ).toBe(0)
    const parsed = JSON.parse(jsonOut) as {
      platforms: Array<{ id: string; who?: { features?: { credentials: boolean } } }>
    }
    expect(parsed.platforms.find((p) => p.id === 'codex')?.who?.features).toEqual({
      credentials: false,
    })

    // 若 /v1/health 不可达但客户端 whoami 仍成功，客户端行保留「凭据已停用」以免信息丢失
    healthReplyOverride = () => ({ status: 500, body: { error: 'boom' } })
    let partialOut = ''
    expect(
      await statusCommand([], {
        env: { ...env, KIOKU_LANG: 'zh-CN' },
        cwd: dir,
        out: { write: (c) => (partialOut += String(c)), columns: 100 },
      }),
    ).toBe(0)
    expect(partialOut).not.toContain('托管凭据：已停用')
    expect(partialOut).toContain('凭据已停用')
    healthReplyOverride = null

    // 主服务端启用托管凭据，但另一个客户端连接到已停用凭据的其他服务端：仅在跨服客户端行内显示「凭据已停用」
    featuresReply = { credentials: true }
    canResolveReply = true
    const otherServer = createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      if (req.url === '/v1/whoami') {
        res.end(
          JSON.stringify({
            accountName: 'other',
            key: {
              id: 'key-pi',
              name: 'pi',
              prefix: 'kioku_pi',
              runtimeFamily: 'pi',
              envs: [],
              allowedRealms: null,
              canWrite: true,
              canResolveCredentials: false,
              canRevealCredentials: false,
            },
            client: { slug: 'pi', name: 'pi', runtimeFamily: 'pi' },
            features: { credentials: false },
          }),
        )
        return
      }
      res.end(JSON.stringify({ status: 'ok', version: '1.1.0', api: 3 }))
    })
    await new Promise<void>((resolve) => otherServer.listen(0, '127.0.0.1', resolve))
    try {
      const otherBase = `http://127.0.0.1:${(otherServer.address() as { port: number }).port}`
      mkdirSync(join(dir, 'pi'), { recursive: true })
      await writeProfile('pi', { url: otherBase, key: KEY }, env)

      let mixedOut = ''
      expect(
        await statusCommand(['--server-url', base], {
          env: { ...env, KIOKU_LANG: 'zh-CN' },
          cwd: dir,
          out: { write: (c) => (mixedOut += String(c)), columns: 100 },
        }),
      ).toBe(0)
      expect(mixedOut).not.toContain('托管凭据：已停用')
      expect(mixedOut).toContain('凭据已停用')
    } finally {
      await new Promise<void>((resolve) => otherServer.close(() => resolve()))
    }
  })
})
