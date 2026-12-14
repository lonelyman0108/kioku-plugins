import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  CREDENTIAL_TEMPLATES,
  credCommand,
  credLsCommand,
  credSetCommand,
  parseCredLsArgs,
  parseCredSetArgs,
  type CredentialFieldMeta,
  type CredentialKind,
  type CredentialMeta,
} from '../commands/cred.ts'
import { KeyRejected, KiokuFailure, UsageError, writeProfile } from '../core.ts'
import { main } from '../index.ts'
import { CANCEL, type PromptsUi } from '../prompts.ts'
import type { Env, Reader } from '../types.ts'

const KEY = 'kioku_cred_test_key'

interface RecordedRequest {
  method: string
  url: string
  headers: Record<string, string | string[] | undefined>
  body: Record<string, unknown> | null
}

let server: Server
let base: string
let requests: RecordedRequest[] = []
let healthReply: () => { status: number; body: unknown }
let whoamiReply: () => { status: number; body: unknown }
let credReply: (req: RecordedRequest) => {
  status: number
  headers?: Record<string, string>
  body: unknown
}

const SAMPLE_ITEMS: CredentialMeta[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    slug: 'pg-main',
    label: '生产主库',
    description: '核心业务数据库',
    kind: 'database',
    primaryField: 'url',
    fieldMeta: [
      { name: 'url', label: '连接串', secret: true },
      { name: 'host', label: '主机', secret: false },
      { name: 'username', label: '用户名', secret: false },
      { name: 'password', label: '密码', secret: true },
    ],
    uris: ['db.internal.example.com:5432'],
    username: 'app_writer',
    tags: ['prod', 'db'],
    provider: 'builtin',
    externalRef: null,
    allowedRealms: ['work'],
    lastUsedAt: '2026-01-04T08:30:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    slug: 'gh-token',
    label: 'GitHub 令牌',
    description: null,
    kind: 'api',
    primaryField: 'token',
    fieldMeta: [
      { name: 'endpoint', label: '接口地址', secret: false },
      { name: 'token', label: '访问令牌', secret: true },
    ],
    uris: ['https://api.github.com'],
    username: null,
    tags: ['github'],
    provider: 'builtin',
    externalRef: null,
    allowedRealms: null,
    lastUsedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    slug: 'ssh-box',
    label: '跳板机密钥',
    description: null,
    kind: 'ssh',
    primaryField: 'private_key',
    fieldMeta: [{ name: 'private_key', label: '私钥', secret: true, multiline: true }],
    uris: [],
    username: null,
    tags: [],
    provider: 'builtin',
    externalRef: null,
    allowedRealms: [],
    lastUsedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  },
]

let credStore: Map<string, { meta: CredentialMeta; fields: Record<string, string> }>

function resetStore() {
  credStore = new Map(
    SAMPLE_ITEMS.map((item) => [
      item.slug,
      {
        meta: structuredClone(item),
        fields: Object.fromEntries(item.fieldMeta.map((f) => [f.name, `orig-${f.name}`])),
      },
    ]),
  )
}

// 忠实仿真服务端 buildNormalizedFieldMeta：preferredMeta 排在最前且命中时直接覆盖条目（不回退 existing）
function simulateServerFieldMeta(
  kind: CredentialKind,
  fieldKeys: readonly string[],
  preferredMeta?: readonly CredentialFieldMeta[],
  existingMeta?: readonly CredentialFieldMeta[],
): CredentialFieldMeta[] {
  const keySet = new Set(fieldKeys)
  const templateList = CREDENTIAL_TEMPLATES[kind].fields
  const templateMap = new Map(templateList.map((f) => [f.name, f]))
  const preferredMap = new Map((preferredMeta ?? []).map((f) => [f.name, f]))
  const existingMap = new Map((existingMeta ?? []).map((f) => [f.name, f]))

  const orderedNames: string[] = []
  const seen = new Set<string>()
  const pushIfPresent = (name: string) => {
    if (!keySet.has(name) || seen.has(name)) return
    seen.add(name)
    orderedNames.push(name)
  }

  for (const item of preferredMeta ?? []) pushIfPresent(item.name)
  for (const item of existingMeta ?? []) pushIfPresent(item.name)
  for (const item of templateList) pushIfPresent(item.name)
  for (const name of fieldKeys) pushIfPresent(name)

  return orderedNames.map((name) => {
    const preferred = preferredMap.get(name)
    if (preferred) {
      return {
        name,
        ...(preferred.label !== undefined ? { label: preferred.label } : {}),
        secret: preferred.secret,
        ...(preferred.multiline ? { multiline: true } : {}),
      }
    }
    const existing = existingMap.get(name)
    const tpl = templateMap.get(name)
    const secret = existing?.secret ?? tpl?.secret ?? true
    const label = existing?.label ?? tpl?.label
    const multiline = existing?.multiline ?? tpl?.multiline
    return {
      name,
      ...(label !== undefined ? { label } : {}),
      secret,
      ...(multiline ? { multiline: true } : {}),
    }
  })
}

const defaultHealthReply = () => ({
  status: 200,
  body: { status: 'ok', api: 3, version: '0.8.0' },
})

const defaultWhoamiReply = () => ({
  status: 200,
  body: {
    accountName: 'owner',
    key: {
      id: 'key-codex',
      name: 'Codex',
      prefix: 'kioku_cdx',
      runtimeFamily: 'codex',
      envs: [],
      allowedRealms: ['work'],
      canWrite: true,
      canResolveCredentials: true,
      canRevealCredentials: false,
    },
    client: {
      slug: 'codex',
      name: 'Codex',
      runtimeFamily: 'codex',
    },
    features: { credentials: true },
  },
})

const defaultCredReply = (req: RecordedRequest) => {
  if (req.method === 'GET' && req.url === '/v1/whoami') {
    return whoamiReply()
  }
  if (req.method === 'GET' && req.url === '/v1/credentials') {
    return { status: 200, body: { items: [...credStore.values()].map((e) => e.meta) } }
  }
  if (req.method === 'PUT' && req.url.startsWith('/v1/credentials/')) {
    const slug = decodeURIComponent(req.url.slice('/v1/credentials/'.length))
    const body = req.body ?? {}
    const existing = credStore.get(slug)
    const nextKind: CredentialKind =
      (body.kind as CredentialKind | undefined) ?? existing?.meta.kind ?? 'secret'
    const nextFields: Record<string, string> = { ...(existing?.fields ?? {}) }
    const removeFields = (body.removeFields as string[] | undefined) ?? []
    for (const key of removeFields) delete nextFields[key]
    const incomingFields = (body.fields as Record<string, string> | undefined) ?? {}
    for (const [k, v] of Object.entries(incomingFields)) nextFields[k] = v

    const fieldKeys = Object.keys(nextFields)
    const preferredMeta = body.fieldMeta as CredentialFieldMeta[] | undefined
    const nextFieldMeta = simulateServerFieldMeta(
      nextKind,
      fieldKeys,
      preferredMeta,
      existing?.meta.fieldMeta,
    )
    const primaryField =
      (body.primaryField as string | undefined) ??
      (existing && Object.hasOwn(nextFields, existing.meta.primaryField)
        ? existing.meta.primaryField
        : (nextFieldMeta[0]?.name ?? 'value'))
    const nextMeta: CredentialMeta = {
      id: existing?.meta.id ?? '99999999-9999-4999-8999-999999999999',
      slug,
      label: (body.label as string | undefined) ?? existing?.meta.label ?? slug,
      description:
        body.description === undefined
          ? (existing?.meta.description ?? null)
          : (body.description as string | null),
      kind: nextKind,
      primaryField,
      fieldMeta: nextFieldMeta.length ? nextFieldMeta : [{ name: primaryField, secret: true }],
      uris: existing?.meta.uris ?? [],
      username: existing?.meta.username ?? null,
      tags: body.tags === undefined ? (existing?.meta.tags ?? []) : (body.tags as string[]),
      provider: 'builtin',
      externalRef: null,
      allowedRealms:
        body.allowedRealms === undefined
          ? (existing?.meta.allowedRealms ?? null)
          : (body.allowedRealms as string[] | null),
      lastUsedAt: existing?.meta.lastUsedAt ?? null,
      createdAt: existing?.meta.createdAt ?? '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-03T00:00:00.000Z',
    }
    credStore.set(slug, { meta: nextMeta, fields: nextFields })
    return {
      status: existing ? 200 : 201,
      body: nextMeta,
    }
  }
  return { status: 404, body: { error: '接口不存在' } }
}

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => (raw += chunk))
    req.on('end', () => {
      if (req.url === '/v1/health') {
        const answer = healthReply()
        res.writeHead(answer.status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(answer.body))
        return
      }
      const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : null
      const recorded: RecordedRequest = {
        method: req.method ?? 'GET',
        url: req.url ?? '/',
        headers: req.headers,
        body: parsed,
      }
      requests.push(recorded)
      const answer = credReply(recorded)
      res.writeHead(answer.status, {
        'content-type': 'application/json',
        ...(answer.headers ?? {}),
      })
      res.end(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

let dir: string
let env: Env

beforeEach(async () => {
  requests = []
  resetStore()
  healthReply = defaultHealthReply
  whoamiReply = defaultWhoamiReply
  credReply = defaultCredReply
  dir = mkdtempSync(join(tmpdir(), 'kioku-cred-'))
  env = {
    HOME: dir,
    USERPROFILE: dir,
    KIOKU_CONFIG_DIR: join(dir, 'kioku'),
  }
  await writeProfile('codex', { url: base, key: KEY }, env)
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

function captureOut(isTTY = false) {
  let text = ''
  return {
    stream: {
      isTTY,
      columns: 90,
      write(chunk: string | Uint8Array) {
        text += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')
        return true
      },
    },
    read: () => text,
  }
}

function fakeTerminal() {
  const stdin = new EventEmitter() as EventEmitter & Reader & { raw: boolean[]; isTTY: boolean }
  stdin.isTTY = true
  stdin.raw = []
  stdin.setRawMode = (on: boolean) => {
    stdin.raw.push(on)
  }
  stdin.resume = () => {}
  stdin.pause = () => {}
  return stdin
}

describe('kioku cred ls', () => {
  it('以纸墨方框列出凭据标识、名称、类型、字段目录与允许场域，且支持筛选与 --json', async () => {
    const out = captureOut()
    expect(await credLsCommand([], { env, out: out.stream })).toBe(0)
    const text = out.read()
    expect(text).toContain('托管凭据（3 条）')
    expect(text).toContain('pg-main')
    expect(text).toContain('生产主库')
    expect(text).toContain('database · 数据库连接')
    expect(text).toContain('网址：db.internal.example.com:5432')
    expect(text).toContain('用户名：app_writer')
    expect(text).toContain('网址：https://api.github.com')
    expect(text).toContain('url（连接串）[默认][机密]')
    expect(text).toContain('host（主机）')
    expect(text).not.toContain('host（主机）[机密]')
    expect(text).toContain('password（密码）[机密]')
    expect(text).toContain('允许场域：work')
    expect(text).toContain('允许场域：不限场域')
    expect(text).toContain('允许场域：未分配场域')
    expect(text).toContain('标签：prod、db')
    expect(text).toContain('最近取值：2026-01-04T08:30:00.000Z')
    expect(text).not.toContain(KEY)
    expect(requests).toHaveLength(1)
    expect(requests[0].headers.authorization).toBe(`Bearer ${KEY}`)

    // 按类型、场域与标签筛选
    const filteredOut = captureOut()
    expect(
      await credLsCommand(['--kind', 'database', '--realm', 'work', '--tag', 'prod'], {
        env,
        out: filteredOut.stream,
      }),
    ).toBe(0)
    const filteredText = filteredOut.read()
    expect(filteredText).toContain('托管凭据（1 条 · 类型 database · 场域 work · 标签 prod）')
    expect(filteredText).toContain('pg-main')
    expect(filteredText).not.toContain('gh-token')

    // 筛选结果为空
    const emptyFilter = captureOut()
    expect(await credLsCommand(['--realm', 'personal'], { env, out: emptyFilter.stream })).toBe(0)
    expect(emptyFilter.read()).toContain('暂无符合筛选条件的凭据')

    // --json 输出保留 tags 与 lastUsedAt
    const jsonOut = captureOut()
    expect(
      await credLsCommand(['--kind', 'database', '--json'], { env, out: jsonOut.stream }),
    ).toBe(0)
    const parsed = JSON.parse(jsonOut.read()) as { items: CredentialMeta[] }
    expect(parsed.items).toHaveLength(1)
    expect(parsed.items[0].slug).toBe('pg-main')
    expect(parsed.items[0].uris).toEqual(['db.internal.example.com:5432'])
    expect(parsed.items[0].username).toBe('app_writer')
    expect(parsed.items[0].tags).toEqual(['prod', 'db'])
    expect(parsed.items[0].lastUsedAt).toBe('2026-01-04T08:30:00.000Z')
    expect(jsonOut.read()).not.toContain(KEY)

    const apiJsonOut = captureOut()
    expect(await credLsCommand(['--kind', 'api', '--json'], { env, out: apiJsonOut.stream })).toBe(
      0,
    )
    const apiParsed = JSON.parse(apiJsonOut.read()) as { items: CredentialMeta[] }
    expect(apiParsed.items).toHaveLength(1)
    expect(apiParsed.items[0].slug).toBe('gh-token')
    expect(apiParsed.items[0].tags).toEqual(['github'])
    expect(apiParsed.items[0].lastUsedAt).toBeNull()
  })

  it('清洗服务端返回的控制字符，并处理空列表、403、404 旧服务端与 401', async () => {
    credReply = () => ({
      status: 200,
      body: {
        items: [
          {
            ...SAMPLE_ITEMS[0],
            label: '名称\n伪造行\x1b[31m',
            description: '说明\r\n第二行',
            uris: ['\u200b\x07'],
            username: '\u202e\u200b',
          },
        ],
      },
    })
    const dirtyOut = captureOut()
    expect(await credLsCommand([], { env, out: dirtyOut.stream })).toBe(0)
    const dirtyText = dirtyOut.read()
    expect(dirtyText).toContain('名称 伪造行 [31m')
    expect(dirtyText).not.toContain('\x1b[31m')
    expect(dirtyText).not.toContain('网址：')
    expect(dirtyText).not.toContain('用户名：')

    credReply = () => ({ status: 200, body: { items: [] } })
    const emptyOut = captureOut()
    expect(await credLsCommand([], { env, out: emptyOut.stream })).toBe(0)
    expect(emptyOut.read()).toContain('暂无托管凭据')

    credReply = () => ({ status: 403, body: { error: '该访问密钥未开启凭据注入权限' } })
    await expect(credLsCommand([], { env, out: captureOut().stream })).rejects.toThrow(
      '该访问密钥未开启凭据注入权限',
    )

    credReply = () => ({ status: 404, body: { error: '接口不存在' } })
    await expect(credLsCommand([], { env, out: captureOut().stream })).rejects.toThrow(
      '当前服务端暂不支持命令行凭据管理，请升级服务端',
    )

    credReply = () => ({ status: 401, body: { error: 'unauthorized' } })
    await expect(credLsCommand([], { env, out: captureOut().stream })).rejects.toBeInstanceOf(
      KeyRejected,
    )
  })
})

describe('kioku cred set', () => {
  it('创建复合凭据（201）：正确提交模板字段、plain/secret 元信息、场域，且输出不回显机密值', async () => {
    const out = captureOut()
    const secretUrl = 'postgres://app:demo-url-val@db.example.com/prod'
    const secretPass = 'demo-db-pass-1'
    const code = await credSetCommand(
      [
        'db-analytics',
        '--kind',
        'database',
        '--label',
        '分析主库',
        '--desc',
        '只读分析库连接',
        '--primary',
        'url',
        '--realm',
        'work,analytics',
        '--plain-field',
        'host=db.example.com',
        '--secret-field',
        `url=${secretUrl}`,
        '-f',
        `password=${secretPass}`,
      ],
      { env, out: out.stream },
    )
    expect(code).toBe(0)
    expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual([
      'GET /v1/credentials',
      'PUT /v1/credentials/db-analytics',
    ])
    expect(requests[1].body).toEqual({
      label: '分析主库',
      description: '只读分析库连接',
      kind: 'database',
      primaryField: 'url',
      fieldMeta: [
        { name: 'url', label: '连接串', secret: true },
        { name: 'host', label: '主机', secret: false },
        { name: 'password', label: '密码', secret: true },
      ],
      fields: {
        host: 'db.example.com',
        url: secretUrl,
        password: secretPass,
      },
      allowedRealms: ['work', 'analytics'],
    })
    const text = out.read()
    expect(text).toContain('已创建加密凭据')
    expect(text).toContain('分析主库')
    expect(text).not.toContain('{{cred:')
    expect(text).toContain('kioku run')
    expect(text).not.toContain(secretUrl)
    expect(text).not.toContain(secretPass)
    expect(text).not.toContain(KEY)
  })

  it('局部更新（200）：支持 --clear-desc、--unscoped、--remove-field 与 --json', async () => {
    const out = captureOut()
    const code = await credSetCommand(
      [
        'pg-main',
        '--clear-desc',
        '--unscoped',
        '--remove-field',
        'legacy_token',
        '--field',
        'password=demo-rotated-pass',
        '--json',
      ],
      { env, out: out.stream },
    )
    expect(code).toBe(0)
    expect(requests[0].url).toBe('/v1/credentials/pg-main')
    expect(requests[0].body).toEqual({
      description: null,
      fields: { password: 'demo-rotated-pass' },
      removeFields: ['legacy_token'],
      allowedRealms: null,
    })
    const parsed = JSON.parse(out.read()) as CredentialMeta & { created: boolean }
    expect(parsed.slug).toBe('pg-main')
    expect(parsed.created).toBe(false)
    expect(out.read()).not.toContain('demo-rotated-pass')

    const textOut = captureOut()
    expect(
      await credSetCommand(['pg-main', '--label', '生产主库（更新）', '--tag', 'core,primary'], {
        env,
        out: textOut.stream,
      }),
    ).toBe(0)
    expect(textOut.read()).toContain('已更新加密凭据')
    expect(textOut.read()).toContain('标签：core、primary')
    expect(requests.at(-1)?.body).toEqual({
      label: '生产主库（更新）',
      tags: ['core', 'primary'],
    })

    const clearTagsOut = captureOut()
    expect(
      await credSetCommand(['pg-main', '--clear-tags', '--json'], {
        env,
        out: clearTagsOut.stream,
      }),
    ).toBe(0)
    expect(requests.at(-1)?.body).toEqual({ tags: [] })
    const clearedMeta = JSON.parse(clearTagsOut.read()) as CredentialMeta & { created: boolean }
    expect(clearedMeta.tags).toEqual([])
    expect(clearedMeta.lastUsedAt).toBe('2026-01-04T08:30:00.000Z')
  })

  it('局部更新 --plain-field / --secret-field：保留已有 label、multiline 与字段顺序并按模板补齐新增字段', async () => {
    const dbOut = captureOut()
    expect(
      await credSetCommand(['pg-main', '--plain-field', 'host=db2.example.com', '--json'], {
        env,
        out: dbOut.stream,
      }),
    ).toBe(0)
    const dbSaved = JSON.parse(dbOut.read()) as CredentialMeta & { created: boolean }
    expect(dbSaved.created).toBe(false)
    expect(dbSaved.fieldMeta).toEqual([
      { name: 'url', label: '连接串', secret: true },
      { name: 'host', label: '主机', secret: false },
      { name: 'username', label: '用户名', secret: false },
      { name: 'password', label: '密码', secret: true },
    ])

    const stdin = fakeTerminal()
    const sshOut = captureOut()
    const sshErr = captureOut()
    const pending = credSetCommand(
      [
        'ssh-box',
        '--secret-field',
        'private_key',
        '--plain-field',
        'host=bastion.example.com',
        '--json',
      ],
      { env, out: sshOut.stream, err: sshErr.stream, stdin },
    )
    await vi.waitFor(() => expect(sshErr.read()).toContain('字段 private_key（不回显）：'))
    stdin.emit('data', Buffer.from('demo-private-key-line\r'))
    expect(await pending).toBe(0)

    const sshSaved = JSON.parse(sshOut.read()) as CredentialMeta & { created: boolean }
    expect(sshSaved.created).toBe(false)
    expect(sshSaved.fieldMeta).toEqual([
      { name: 'private_key', label: '私钥', secret: true, multiline: true },
      { name: 'host', label: '主机', secret: false },
    ])
  })

  it('--field-stdin：从标准输入读取单字段密文，并严格校验大小上限、空值、空字符与非 TTY', async () => {
    const out = captureOut()
    const secretVal = 'demo-stdin-token-1'
    const code = await credSetCommand(
      ['gh-pipe', '--label', '管道令牌', '--field-stdin', 'token'],
      {
        env,
        out: out.stream,
        stdin: Object.assign(Readable.from([Buffer.from(`${secretVal}\n`)]), { isTTY: false }),
      },
    )
    expect(code).toBe(0)
    expect(requests[0].body).toEqual({
      label: '管道令牌',
      fields: { token: secretVal },
    })
    expect(out.read()).not.toContain(secretVal)

    // 拒绝含 NUL 字节
    await expect(
      credSetCommand(['gh-pipe', '--field-stdin', 'token'], {
        env,
        out: captureOut().stream,
        stdin: Object.assign(Readable.from([Buffer.from('abc\0def')]), { isTTY: false }),
      }),
    ).rejects.toThrow('空字符')

    // 拒绝超过 16 KiB
    await expect(
      credSetCommand(['gh-pipe', '--field-stdin', 'token'], {
        env,
        out: captureOut().stream,
        stdin: Object.assign(Readable.from([Buffer.alloc(16 * 1024 + 1, 0x61)]), {
          isTTY: false,
        }),
      }),
    ).rejects.toThrow('16 KiB')

    // 拒绝空输入
    await expect(
      credSetCommand(['gh-pipe', '--field-stdin', 'token'], {
        env,
        out: captureOut().stream,
        stdin: Object.assign(Readable.from([Buffer.from('\n')]), { isTTY: false }),
      }),
    ).rejects.toThrow('标准输入为空')

    // TTY 下拒绝 --field-stdin
    await expect(
      credSetCommand(['gh-pipe', '--field-stdin', 'token'], {
        env,
        out: captureOut().stream,
        stdin: fakeTerminal(),
      }),
    ).rejects.toBeInstanceOf(UsageError)

    // 底层流错误包装为 KiokuFailure，不暴露底层异常文案
    const brokenStream = Object.assign(
      new Readable({
        read() {
          this.destroy(new Error('raw-internal-stream-err'))
        },
      }),
      { isTTY: false },
    )
    let streamErr: unknown
    try {
      await credSetCommand(['gh-pipe', '--field-stdin', 'token'], {
        env,
        out: captureOut().stream,
        stdin: brokenStream,
      })
    } catch (err) {
      streamErr = err
    }
    expect(streamErr).toBeInstanceOf(KiokuFailure)
    expect((streamErr as Error).message).toBe('无法从标准输入读取字段 token')
  })

  it('省略 = 的 -f 与 --secret-field 在 TTY 中不回显输入，--json 时提示写往 stderr', async () => {
    const stdin = fakeTerminal()
    const out = captureOut()
    const err = captureOut()
    const secretVal = 'HiddenTtyPass_汉字!'

    const pending = credSetCommand(
      [
        'tty-cred',
        '--label',
        '终端录入',
        '-f',
        'password',
        '--secret-field',
        'api_secret',
        '--json',
      ],
      { env, out: out.stream, err: err.stream, stdin },
    )

    await vi.waitFor(() => expect(err.read()).toContain('字段 password（不回显）：'))
    const firstBytes = Buffer.from(`${secretVal}\r`)
    stdin.emit('data', firstBytes.subarray(0, 16))
    stdin.emit('data', firstBytes.subarray(16))

    await vi.waitFor(() => expect(err.read()).toContain('字段 api_secret（不回显）：'))
    stdin.emit('data', Buffer.from('SecondHiddenSecret-22\r'))

    expect(await pending).toBe(0)
    expect(stdin.raw).toEqual([true, false, true, false])
    expect(requests.at(-1)?.body).toEqual({
      label: '终端录入',
      fieldMeta: [{ name: 'api_secret', secret: true }],
      fields: {
        password: secretVal,
        api_secret: 'SecondHiddenSecret-22',
      },
    })
    // stdout 是纯净 JSON，绝不泄露输入值；stderr 也绝不回显输入值
    const parsed = JSON.parse(out.read()) as CredentialMeta & { created: boolean }
    expect(parsed.slug).toBe('tty-cred')
    expect(parsed.created).toBe(true)
    expect(out.read()).not.toContain(secretVal)
    expect(out.read()).not.toContain('SecondHiddenSecret-22')
    expect(err.read()).not.toContain(secretVal)
    expect(err.read()).not.toContain('SecondHiddenSecret-22')

    // 非 TTY 省略 = 时提示使用 = 或 --field-stdin
    await expect(
      credSetCommand(['tty-cred', '-f', 'password'], {
        env,
        out: captureOut().stream,
        stdin: Object.assign(Readable.from([]), { isTTY: false }),
      }),
    ).rejects.toThrow('--field-stdin')
  })

  it('交互式 TTY 下省略字段与属性参数时进入模板引导并调用 PUT', async () => {
    const textAnswers = [
      '引导主库',
      '交互创建的库',
      'db.example.com',
      '5432',
      'main',
      'app',
      'work',
    ]
    const passAnswers = ['', 'demo-guided-pass-5']
    const passwordCalls: string[] = []
    const realmPrompts: Array<{ message: string; validate?: (v: string) => string | undefined }> =
      []
    const mockUi: PromptsUi = {
      isCancel: (v) => v === CANCEL,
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
      select: async () => 'database' as never,
      multiselect: async () => [] as never,
      confirm: async () => true,
      text: async (cfg) => {
        if (cfg.message.includes('允许场域')) realmPrompts.push(cfg)
        return textAnswers.shift() ?? ''
      },
      password: async ({ message }) => {
        passwordCalls.push(message)
        return passAnswers.shift() ?? ''
      },
      spinner: () => ({ start: () => {}, stop: () => {}, message: () => {} }),
    }

    const out = captureOut(true)
    expect(await credSetCommand(['guided-db'], { env, out: out.stream, ui: mockUi })).toBe(0)
    expect(passwordCalls.length).toBe(2) // url 与 password 两个机密字段走不回显 password 提示
    expect(realmPrompts[0]?.message).toContain('直接回车沿用默认或保持原样')
    expect(realmPrompts[0]?.validate?.('')).toBeUndefined()
    expect(realmPrompts[0]?.validate?.(' , , ')).toContain('有效的场域标识')
    expect(requests[0].url).toBe('/v1/whoami')
    const putReqs = requests.filter((r) => r.method === 'PUT')
    expect(putReqs).toHaveLength(1)
    expect(putReqs[0].url).toBe('/v1/credentials/guided-db')
    expect(putReqs[0].body).toEqual({
      kind: 'database',
      label: '引导主库',
      description: '交互创建的库',
      fieldMeta: [
        { name: 'host', label: '主机', secret: false },
        { name: 'port', label: '端口', secret: false },
        { name: 'database', label: '数据库名', secret: false },
        { name: 'username', label: '用户名', secret: false },
        { name: 'password', label: '密码', secret: true },
      ],
      fields: {
        host: 'db.example.com',
        port: '5432',
        database: 'main',
        username: 'app',
        password: 'demo-guided-pass-5',
      },
      allowedRealms: ['work'],
    })
    expect(out.read()).toContain('已创建加密凭据')
    expect(out.read()).not.toContain('demo-guided-pass-5')

    // 取消引导时不发 PUT 请求
    const cancelUi: PromptsUi = {
      ...mockUi,
      select: async () => CANCEL,
    }
    expect(
      await credSetCommand(['cancel-db'], { env, out: captureOut(true).stream, ui: cancelUi }),
    ).toBe(0)
    expect(requests.filter((r) => r.method === 'PUT')).toHaveLength(1)

    // 非 TTY 且无选项时报错
    await expect(
      credSetCommand(['no-opts'], {
        env,
        out: captureOut(false).stream,
        stdin: Object.assign(Readable.from([]), { isTTY: false }),
      }),
    ).rejects.toBeInstanceOf(UsageError)
  })

  it('参数校验不复述密文值，服务端报错同时脱敏输入密文、访问密钥与控制字符', async () => {
    // 含非法字段名时绝不复述等号后的密文或整个入参
    const leaked = 'VerySecretValue_ShouldNeverAppear!'
    let parseErr: unknown
    try {
      parseCredSetArgs(['my-cred', '-f', `BAD!=${leaked}`])
    } catch (err) {
      parseErr = err
    }
    expect(parseErr).toBeInstanceOf(UsageError)
    expect((parseErr as Error).message).not.toContain(leaked)

    let bareErr: unknown
    try {
      parseCredSetArgs(['my-cred', '-f', leaked])
    } catch (err) {
      bareErr = err
    }
    expect(bareErr).toBeInstanceOf(UsageError)
    expect((bareErr as Error).message).not.toContain(leaked)

    // 支持 -f=k=v；拼写错误的未知选项带 = 时绝不泄露等号后的密文，且过滤控制字符
    const eqParsed = parseCredSetArgs(['my-cred', '-f=password=demo-eq-val'])
    expect(eqParsed.fields.get('password')).toBe('demo-eq-val')

    for (const badArg of [
      `--filed=password=${leaked}`,
      `--password=${leaked}`,
      `--bad\nflag=${leaked}`,
    ]) {
      let unknownErr: unknown
      try {
        parseCredSetArgs(['my-cred', badArg])
      } catch (err) {
        unknownErr = err
      }
      expect(unknownErr).toBeInstanceOf(UsageError)
      expect((unknownErr as Error).message).not.toContain(leaked)
      expect((unknownErr as Error).message).not.toContain('\n')
    }

    let lsUnknownErr: unknown
    try {
      parseCredLsArgs([`--bogus=${leaked}\nline`])
    } catch (err) {
      lsUnknownErr = err
    }
    expect(lsUnknownErr).toBeInstanceOf(UsageError)
    expect((lsUnknownErr as Error).message).toBe('不认识的选项 --bogus')

    // 非选项位参数（-- 之后或未知子操作）含 = 时同样不回显等号后密文
    let lsPosErr: unknown
    try {
      parseCredLsArgs(['--', `--secret=${leaked}`], 'zh-CN')
    } catch (err) {
      lsPosErr = err
    }
    expect(lsPosErr).toBeInstanceOf(UsageError)
    expect((lsPosErr as Error).message).toBe('不认识的参数 --secret')
    expect((lsPosErr as Error).message).not.toContain(leaked)

    let actionErr: unknown
    try {
      await credCommand([`--secret=${leaked}`], { env, out: captureOut().stream })
    } catch (err) {
      actionErr = err
    }
    expect(actionErr).toBeInstanceOf(UsageError)
    expect((actionErr as Error).message).toContain('不认识的凭据操作 --secret')
    expect((actionErr as Error).message).not.toContain(leaked)

    expect(() => parseCredSetArgs(['my-cred', '--desc', 'a', '--clear-desc'])).toThrow(UsageError)
    expect(() => parseCredSetArgs(['my-cred', '--realm', 'work', '--unscoped'])).toThrow(UsageError)
    expect(() => parseCredSetArgs(['my-cred', '--tag', 'prod', '--clear-tags'])).toThrow(UsageError)
    const manyTags = Array.from({ length: 17 }, (_, i) => `tag_${i}`).join(',')
    expect(() => parseCredSetArgs(['my-cred', '--tag', manyTags])).toThrow('最多 16 个')
    expect(() => parseCredLsArgs(['--tag', manyTags])).toThrow('最多 16 个')
    expect(() => parseCredSetArgs(['my-cred', '-f', 'a=1', '-f', 'a=2'])).toThrow(UsageError)
    expect(() => parseCredSetArgs(['my-cred', '-f', 'a=1', '--remove-field', 'a'])).toThrow(
      UsageError,
    )
    expect(() => parseCredSetArgs(['my-cred', '--primary', 'a', '--remove-field', 'a'])).toThrow(
      UsageError,
    )
    expect(() => parseCredSetArgs(['my-cred', '--field-stdin', 'a', '-f', 'b'])).toThrow(UsageError)
    expect(() => parseCredSetArgs(['my-cred', '--plain-field', 'host'])).toThrow(UsageError)

    // --remove-field 与 --realm 超过 32 项前置校验
    const manyRemoves = Array.from({ length: 33 }, (_, i) => `old_${i}`).join(',')
    expect(() => parseCredSetArgs(['my-cred', '--remove-field', manyRemoves])).toThrow('最多 32 个')
    const manyRealms = Array.from({ length: 33 }, (_, i) => `realm_${i}`).join(',')
    expect(() => parseCredSetArgs(['my-cred', '--realm', manyRealms])).toThrow('最多 32 个')
    expect(() => parseCredLsArgs(['--realm', manyRealms])).toThrow('最多 32 个')

    // 服务端报错里意外带回输入密文、访问密钥与控制字符：全部清洗遮蔽
    const secretVal = 'EchoedSecretValue-4242'
    credReply = () => ({
      status: 400,
      body: { error: `校验失败\n密文 ${secretVal} 密钥 ${KEY}\x1b[31m` },
    })
    let apiErr: unknown
    try {
      await credSetCommand(['my-cred', '--label', '测试', '-f', `token=${secretVal}`], {
        env,
        out: captureOut().stream,
      })
    } catch (err) {
      apiErr = err
    }
    expect(apiErr).toBeInstanceOf(KiokuFailure)
    const message = (apiErr as Error).message
    expect(message).toContain('校验失败')
    expect(message).not.toContain(secretVal)
    expect(message).not.toContain(KEY)
    expect(message).not.toContain('\n')
    expect(message).not.toContain('\x1b')

    // 无主密钥 503 清晰透出
    credReply = () => ({
      status: 503,
      body: { error: '尚未配置 KIOKU_MASTER_KEY，无法保存加密凭据' },
    })
    await expect(
      credSetCommand(['my-cred', '--label', '测试', '-f', 'token=abc12345'], {
        env,
        out: captureOut().stream,
      }),
    ).rejects.toThrow('KIOKU_MASTER_KEY')
  })

  it('实例停用凭据或密钥无权限时交互式录入与 TTY 隐藏输入在提示前快速失败，非交互直连不查 whoami 且 403 透传原文', async () => {
    // 非交互 cred ls / cred set 收到 403 credentials_disabled 时透传服务端消息，不误判 404 且不发 whoami
    credReply = () => ({
      status: 403,
      body: { error: '当前实例已停用托管凭据功能', code: 'credentials_disabled' },
    })
    await expect(credLsCommand([], { env, out: captureOut().stream })).rejects.toThrow(
      '当前实例已停用托管凭据功能',
    )
    requests = []
    await expect(
      credSetCommand(['my-cred', '--label', '测试', '-f', 'token=abc12345'], {
        env,
        out: captureOut().stream,
      }),
    ).rejects.toThrow('当前实例已停用托管凭据功能')
    expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual(['PUT /v1/credentials/my-cred'])

    // 恢复默认 credReply，逐一验证 4 种交互前快速失败条件
    credReply = defaultCredReply
    const selectCalled = vi.fn(async () => 'secret' as never)
    const mockUi: PromptsUi = {
      isCancel: (v) => v === CANCEL,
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
      select: selectCalled,
      multiselect: async () => [] as never,
      confirm: async () => true,
      text: async () => '',
      password: async () => '',
      spinner: () => ({ start: () => {}, stop: () => {}, message: () => {} }),
    }

    const cases: Array<{
      name: string
      patch: Record<string, unknown>
      expected: string
    }> = [
      {
        name: '实例停用托管凭据',
        patch: {
          features: { credentials: false },
          key: {
            ...defaultWhoamiReply().body.key,
            canResolveCredentials: false,
            canRevealCredentials: false,
          },
        },
        expected: '已停用托管凭据',
      },
      {
        name: '密钥无凭据权限',
        patch: {
          key: {
            ...defaultWhoamiReply().body.key,
            canResolveCredentials: false,
          },
        },
        expected: '未开启凭据权限',
      },
      {
        name: '只读密钥',
        patch: {
          key: {
            ...defaultWhoamiReply().body.key,
            canWrite: false,
          },
        },
        expected: '为只读',
      },
      {
        name: '仅通用场域密钥',
        patch: {
          key: {
            ...defaultWhoamiReply().body.key,
            allowedRealms: [],
          },
        },
        expected: '仅限通用',
      },
    ]

    for (const c of cases) {
      requests = []
      selectCalled.mockClear()
      whoamiReply = () => ({
        status: 200,
        body: { ...defaultWhoamiReply().body, ...c.patch },
      })

      // 模板交互向导在调用 ui.select 之前快速失败
      await expect(
        credSetCommand(['fast-fail'], { env, out: captureOut(true).stream, ui: mockUi }),
        c.name,
      ).rejects.toThrow(c.expected)
      expect(selectCalled).not.toHaveBeenCalled()
      expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual(['GET /v1/whoami'])

      // TTY -f <field> 隐藏输入也在向终端输出提示之前快速失败
      requests = []
      const stdin = fakeTerminal()
      const errOut = captureOut()
      await expect(
        credSetCommand(['fast-fail', '-f', 'password'], {
          env,
          out: captureOut().stream,
          err: errOut.stream,
          stdin,
        }),
        `${c.name} (TTY -f)`,
      ).rejects.toThrow(c.expected)
      expect(errOut.read()).toBe('')
      expect(stdin.raw).toEqual([])
      expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual(['GET /v1/whoami'])
    }

    // 非 TTY 省略 = 时在发 whoami 之前即报 UsageError
    requests = []
    await expect(
      credSetCommand(['non-tty', '-f', 'password'], {
        env,
        out: captureOut().stream,
        stdin: Object.assign(Readable.from([]), { isTTY: false }),
      }),
    ).rejects.toBeInstanceOf(UsageError)
    expect(requests).toEqual([])
  })
})

describe('kioku cred 主入口分发', () => {
  it('路由 cred 子命令，正确处理 --help、缺操作名以及带 -h 值的参数', async () => {
    let stdout = ''
    let stderr = ''
    const origOut = process.stdout.write.bind(process.stdout)
    const origErr = process.stderr.write.bind(process.stderr)
    process.stdout.write = ((chunk: string | Uint8Array) => {
      stdout += String(chunk)
      return true
    }) as typeof process.stdout.write
    process.stderr.write = ((chunk: string | Uint8Array) => {
      stderr += String(chunk)
      return true
    }) as typeof process.stderr.write
    try {
      expect(await main(['cred', '--help'])).toBe(0)
      expect(stdout).toContain('用法：kioku cred')
      expect(stdout).toContain('kioku cred ls')
      expect(stdout).toContain('kioku cred set')

      stdout = ''
      expect(await main(['cred', 'ls', '--help'])).toBe(0)
      expect(stdout).toContain('用法：kioku cred ls')
      expect(stdout).not.toContain('用法：kioku cred set')

      stdout = ''
      expect(await main(['cred', 'set', '--help'])).toBe(0)
      expect(stdout).toContain('用法：kioku cred set')
      expect(stdout).not.toContain('用法：kioku cred ls')

      expect(await main(['cred'])).toBe(2)
      expect(stderr).toContain('请指定凭据操作：ls 或 set')

      // --label 后接 -h 不应误触发帮助
      const prevUrl = process.env.KIOKU_SERVER_URL
      const prevKey = process.env.KIOKU_API_KEY
      process.env.KIOKU_SERVER_URL = base
      process.env.KIOKU_API_KEY = KEY
      try {
        stdout = ''
        expect(
          await main(['cred', 'set', 'flag-val', '--label', '-h', '-f', 'value=val-1234']),
        ).toBe(0)
        expect(stdout).toContain('已创建加密凭据')
        expect(requests.at(-1)?.body).toMatchObject({ label: '-h' })
      } finally {
        if (prevUrl === undefined) delete process.env.KIOKU_SERVER_URL
        else process.env.KIOKU_SERVER_URL = prevUrl
        if (prevKey === undefined) delete process.env.KIOKU_API_KEY
        else process.env.KIOKU_API_KEY = prevKey
      }
    } finally {
      process.stdout.write = origOut
      process.stderr.write = origErr
    }

    await expect(credCommand(['unknown'], { env, out: captureOut().stream })).rejects.toThrow(
      UsageError,
    )
  })
})
