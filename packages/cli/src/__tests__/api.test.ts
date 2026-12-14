import { createServer, type Server } from 'node:http'

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import {
  assertServerSupported,
  databaseFailedText,
  explained,
  probeServer,
  ServerMismatch,
  unavailableText,
  whoami,
} from '../api.ts'
import { KiokuFailure } from '../core.ts'
import { serverHealth } from '../panel.ts'

const KEY = 'kioku_api_test_key'

let server: Server
let base: string
let healthReply: () => { status: number; body: Record<string, unknown> }
let whoamiReply: () => { status: number; body: Record<string, unknown> }

beforeAll(async () => {
  server = createServer((req, res) => {
    req.resume()
    req.on('end', () => {
      const reply = req.url === '/v1/health' ? healthReply() : whoamiReply()
      res.writeHead(reply.status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(reply.body))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('failed to bind test server')
  base = `http://127.0.0.1:${address.port}`
})

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

beforeEach(() => {
  healthReply = () => ({ status: 200, body: { status: 'ok', api: 3, version: '1.0.0' } })
  whoamiReply = () => ({
    status: 200,
    body: {
      accountName: 'Owner',
      key: {
        id: 'key-id',
        name: 'Codex',
        prefix: 'kioku_cx',
        runtimeFamily: 'codex',
        envs: ['dev'],
        allowedRealms: ['work', 'personal'],
        focusRealms: ['work'],
        canWrite: true,
        canResolveCredentials: true,
        canRevealCredentials: true,
      },
      client: {
        slug: 'codex',
        name: 'Codex',
        runtimeFamily: 'codex',
      },
      locale: 'zh-CN',
      pendingDreamCount: 4,
    },
  })
})

describe('whoami 可选字段解析', () => {
  it('保留 key.focusRealms、canRevealCredentials、pendingDreamCount 与 locale', async () => {
    const res = await whoami({ url: base, key: KEY })
    expect(res.key.focusRealms).toEqual(['work'])
    expect(res.key.canRevealCredentials).toBe(true)
    expect(res.pendingDreamCount).toBe(4)
    expect(res.locale).toBe('zh-CN')
  })

  it('保留 pendingDreamCount 为 0，并忽略 null 或非法的 focusRealms / locale', async () => {
    whoamiReply = () => ({
      status: 200,
      body: {
        accountName: 'Owner',
        key: {
          id: 'key-id',
          name: 'Codex',
          prefix: 'kioku_cx',
          runtimeFamily: 'codex',
          envs: [],
          allowedRealms: null,
          focusRealms: null,
          canWrite: false,
          canResolveCredentials: false,
        },
        client: {
          slug: 'codex',
          name: 'Codex',
          runtimeFamily: 'codex',
        },
        pendingDreamCount: 0,
        locale: '',
      },
    })
    const res = await whoami({ url: base, key: KEY })
    expect(res.key.focusRealms).toBeUndefined()
    expect(res.key.canRevealCredentials).toBe(false)
    expect(res.pendingDreamCount).toBe(0)
    expect(res.locale).toBeUndefined()

    whoamiReply = () => ({
      status: 200,
      body: {
        accountName: 'Owner',
        key: {
          id: 'key-id',
          name: 'Codex',
          prefix: 'kioku_cx',
          runtimeFamily: 'codex',
          envs: [],
          allowedRealms: null,
          canWrite: false,
          canResolveCredentials: false,
        },
        client: {
          slug: 'codex',
          name: 'Codex',
          runtimeFamily: 'codex',
        },
        locale: '  \n\t  ',
      },
    })
    const blankLocale = await whoami({ url: base, key: KEY })
    expect(blankLocale.locale).toBeUndefined()
  })

  it('旧服务端省略 canRevealCredentials 或禁止解析时强制收敛为 false，非法类型直接报错', async () => {
    whoamiReply = () => ({
      status: 200,
      body: {
        accountName: 'Owner',
        key: {
          id: 'key-id',
          name: 'Codex',
          prefix: 'kioku_cx',
          runtimeFamily: 'codex',
          envs: [],
          allowedRealms: null,
          canWrite: true,
          canResolveCredentials: true,
        },
        client: { slug: 'codex', name: 'Codex', runtimeFamily: 'codex' },
      },
    })
    expect((await whoami({ url: base, key: KEY })).key.canRevealCredentials).toBe(false)

    whoamiReply = () => ({
      status: 200,
      body: {
        accountName: 'Owner',
        key: {
          id: 'key-id',
          name: 'Codex',
          prefix: 'kioku_cx',
          runtimeFamily: 'codex',
          envs: [],
          allowedRealms: null,
          canWrite: true,
          canResolveCredentials: false,
          canRevealCredentials: true,
        },
        client: { slug: 'codex', name: 'Codex', runtimeFamily: 'codex' },
      },
    })
    expect((await whoami({ url: base, key: KEY })).key.canRevealCredentials).toBe(false)

    whoamiReply = () => ({
      status: 200,
      body: {
        accountName: 'Owner',
        key: {
          id: 'key-id',
          name: 'Codex',
          prefix: 'kioku_cx',
          runtimeFamily: 'codex',
          envs: [],
          allowedRealms: null,
          canWrite: true,
          canResolveCredentials: true,
          canRevealCredentials: 'true',
        },
        client: { slug: 'codex', name: 'Codex', runtimeFamily: 'codex' },
      },
    })
    await expect(whoami({ url: base, key: KEY })).rejects.toThrow()
  })

  it('解析可选 features.credentials，缺失或非法结构时安全省略', async () => {
    whoamiReply = () => ({
      status: 200,
      body: {
        accountName: 'Owner',
        key: {
          id: 'key-id',
          name: 'Codex',
          prefix: 'kioku_cx',
          runtimeFamily: 'codex',
          envs: [],
          allowedRealms: null,
          canWrite: true,
          canResolveCredentials: false,
        },
        client: { slug: 'codex', name: 'Codex', runtimeFamily: 'codex' },
        features: { credentials: false },
      },
    })
    expect((await whoami({ url: base, key: KEY })).features).toEqual({ credentials: false })

    whoamiReply = () => ({
      status: 200,
      body: {
        accountName: 'Owner',
        key: {
          id: 'key-id',
          name: 'Codex',
          prefix: 'kioku_cx',
          runtimeFamily: 'codex',
          envs: [],
          allowedRealms: null,
          canWrite: true,
          canResolveCredentials: true,
        },
        client: { slug: 'codex', name: 'Codex', runtimeFamily: 'codex' },
        features: { credentials: true },
      },
    })
    expect((await whoami({ url: base, key: KEY })).features).toEqual({ credentials: true })

    for (const badFeatures of [undefined, null, 'bad', { credentials: 'false' }, {}]) {
      whoamiReply = () => ({
        status: 200,
        body: {
          accountName: 'Owner',
          key: {
            id: 'key-id',
            name: 'Codex',
            prefix: 'kioku_cx',
            runtimeFamily: 'codex',
            envs: [],
            allowedRealms: null,
            canWrite: true,
            canResolveCredentials: false,
          },
          client: { slug: 'codex', name: 'Codex', runtimeFamily: 'codex' },
          ...(badFeatures !== undefined ? { features: badFeatures } : {}),
        },
      })
      expect((await whoami({ url: base, key: KEY })).features).toBeUndefined()
    }
  })
})

describe('健康检查区分 database failed 与 unavailable', () => {
  it('database 为 failed 时返回 database: failed 并在三语下输出配置/扩展/主密钥异常提示', async () => {
    healthReply = () => ({
      status: 503,
      body: { status: 'unavailable', api: 3, version: '1.0.0', database: 'failed' },
    })
    const probe = await probeServer(base, 'zh-CN')
    expect(probe).toEqual({
      generation: 3,
      state: 'unavailable',
      version: '1.0.0',
      database: 'failed',
    })

    await expect(assertServerSupported(base, 'zh-CN')).rejects.toThrow(databaseFailedText('zh-CN'))
    await expect(assertServerSupported(base, 'zh-TW')).rejects.toThrow(databaseFailedText('zh-TW'))
    await expect(assertServerSupported(base, 'en')).rejects.toThrow(databaseFailedText('en'))

    expect(unavailableText('zh-CN', 'failed')).toContain('主密钥')
    expect(unavailableText('zh-TW', 'failed')).toContain('主金鑰')
    expect(unavailableText('en', 'failed')).toContain('master key')

    const exp = await explained(base, new KiokuFailure('raw'), 'en')
    expect(exp).toBeInstanceOf(ServerMismatch)
    expect(exp.message).toBe(databaseFailedText('en'))

    expect(await serverHealth(base, 'zh-CN')).toEqual({
      reachable: true,
      version: '1.0.0',
      generation: 3,
      problem: databaseFailedText('zh-CN'),
    })
    expect(await serverHealth(base, 'en')).toEqual({
      reachable: true,
      version: '1.0.0',
      generation: 3,
      problem: databaseFailedText('en'),
    })
  })

  it('database 为 unavailable 时保持瞬时不可用提示', async () => {
    healthReply = () => ({
      status: 503,
      body: { status: 'unavailable', api: 3, version: '1.0.0', database: 'unavailable' },
    })
    whoamiReply = () => ({
      status: 503,
      body: { error: 'down', code: 'database_unavailable' },
    })
    const probe = await probeServer(base, 'zh-CN')
    expect(probe).toEqual({
      generation: 3,
      state: 'unavailable',
      version: '1.0.0',
    })

    await expect(assertServerSupported(base, 'zh-CN')).rejects.toThrow(unavailableText('zh-CN'))
    await expect(whoami({ url: base, key: KEY }, 'en')).rejects.toThrow(unavailableText('en'))

    healthReply = () => ({
      status: 503,
      body: { status: 'unavailable', api: 3, version: '1.0.0', database: 'failed' },
    })
    await expect(whoami({ url: base, key: KEY }, 'en')).rejects.toThrow(databaseFailedText('en'))
  })

  it('解析 /v1/health 可选 commit 与 builtAt，规范化大小写并忽略非法值', async () => {
    healthReply = () => ({
      status: 200,
      body: {
        status: 'ok',
        api: 3,
        version: 'edge',
        commit: 'F740DD91234567890ABCDEF1234567890ABCDEF1',
        builtAt: '2026-12-04T10:15:00.000Z',
      },
    })
    expect(await probeServer(base, 'en')).toEqual({
      generation: 3,
      state: 'ok',
      version: 'edge',
      commit: 'f740dd91234567890abcdef1234567890abcdef1',
      builtAt: '2026-12-04T10:15:00.000Z',
    })

    // 显式 null 保留为 null（与服务端可空构建元数据契约一致）
    healthReply = () => ({
      status: 200,
      body: { status: 'ok', api: 3, version: '1.1.0', commit: null, builtAt: null },
    })
    expect(await probeServer(base, 'en')).toEqual({
      generation: 3,
      state: 'ok',
      version: '1.1.0',
      commit: null,
      builtAt: null,
    })

    // 503 诊断态同样透传合法 commit 与 builtAt
    healthReply = () => ({
      status: 503,
      body: {
        status: 'unavailable',
        api: 3,
        version: '1.1.0',
        database: 'failed',
        commit: 'ABCDEF1',
        builtAt: '2026-12-04T18:15:00+08:00',
      },
    })
    expect(await probeServer(base, 'en')).toEqual({
      generation: 3,
      state: 'unavailable',
      version: '1.1.0',
      commit: 'abcdef1',
      builtAt: '2026-12-04T18:15:00+08:00',
      database: 'failed',
    })

    // 非法 commit（短于 7 位/含非十六进制/含控制字符）与非法 builtAt 一律忽略
    for (const [badCommit, badBuiltAt] of [
      ['abc123', 'yesterday'],
      ['not-a-sha', 'foo 1'],
      ['abcdef1\nspoof', '12345'],
      ['abcdef1', '2026-12-04T10:00:00Z\nspoof'],
    ] as const) {
      healthReply = () => ({
        status: 200,
        body: {
          status: 'ok',
          api: 3,
          version: '1.1.0',
          commit: badCommit,
          builtAt: badBuiltAt,
        },
      })
      const probe = await probeServer(base, 'en')
      if (badCommit === 'abcdef1') {
        expect(probe.commit).toBe('abcdef1')
      } else {
        expect(probe.commit).toBeUndefined()
      }
      expect(probe.builtAt).toBeUndefined()
    }
  })
})
