import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { ServerMismatch } from '../api.ts'
import {
  addCommand,
  bootCommand,
  deleteCommand,
  editCommand,
  getCommand,
  lsCommand,
  parseBootArgs,
  parseDeleteArgs,
  parseEditArgs,
  parseEditorCommand,
  parseGetArgs,
  parseSearchArgs,
  searchCommand,
} from '../commands/memory.ts'
import { KeyRejected, KiokuFailure, UsageError, writeProfile } from '../core.ts'
import {
  cliConfigDir,
  readCliPreferences,
  rememberServerUrl,
  resolveIdentity,
  writeCliPreferences,
} from '../identity.ts'
import { importMemories } from '../import.ts'
import { main } from '../index.ts'
import type { Env } from '../types.ts'

const KEY = 'kioku_test_key'
const SCOPED_KEY = 'kioku_scoped'
const READONLY_KEY = 'kioku_readonly'
const READONLY_DISABLED_KEY = 'kioku_ro_dis'
const READONLY_RPC_KEY = 'kioku_ro_rpc'
const MISSING_TOOL_KEY = 'kioku_missing'
const MISSING_RPC_KEY = 'kioku_miss_rpc'
const WHOAMI_401_KEY = 'kioku_who401'
const WHOAMI_503_KEY = 'kioku_who503'
const WHOAMI_500_KEY = 'kioku_who500'
const UNRELATED_ERR_KEY = 'kioku_othererr'

interface RecordedRequest {
  method: string
  url: string
  body: Record<string, unknown> | null
  tool?: string
  args?: Record<string, unknown>
}

let server: Server
let base: string
let lastRequests: RecordedRequest[] = []
let healthOverride: (() => { status: number; body: unknown }) | null = null
let recallOverride: (() => { status: number; body: unknown }) | null = null
let bootOverride: (() => { status: number; body: unknown }) | null = null

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = ''
    req.setEncoding('utf8')
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null

      const send = (status: number, payload: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(payload))
      }

      if (req.method === 'GET' && url.pathname === '/v1/health') {
        if (healthOverride) {
          const custom = healthOverride()
          return send(custom.status, custom.body)
        }
        return send(200, { status: 'ok', api: 3, version: '2.0.0' })
      }

      const mcpParams =
        url.pathname === '/v1/mcp'
          ? (body?.params as { name?: string; arguments?: Record<string, unknown> } | undefined)
          : undefined
      lastRequests.push({
        method: req.method ?? 'GET',
        url: `${url.pathname}${url.search}`,
        body,
        ...(mcpParams?.name ? { tool: mcpParams.name } : {}),
        ...(mcpParams?.arguments ? { args: mcpParams.arguments } : {}),
      })

      const rpcId = body?.id ?? 1
      const sendMcp = (structured: unknown, text = 'ok') =>
        send(200, {
          jsonrpc: '2.0',
          id: rpcId,
          result: {
            content: [{ type: 'text', text }],
            ...(structured !== undefined ? { structuredContent: structured } : {}),
          },
        })
      const sendMcpError = (status: number, error: string) =>
        send(200, {
          jsonrpc: '2.0',
          id: rpcId,
          result: {
            isError: true,
            content: [{ type: 'text', text: error }],
            structuredContent: { status, error },
          },
        })

      if (url.pathname === '/v1/whoami') {
        const auth = req.headers.authorization ?? ''
        if (auth === `Bearer ${WHOAMI_401_KEY}`) {
          return send(401, { error: 'unauthorized' })
        }
        if (auth === `Bearer ${WHOAMI_503_KEY}`) {
          return send(503, { code: 'database_unavailable', error: 'database unavailable' })
        }
        if (auth === `Bearer ${WHOAMI_500_KEY}`) {
          return send(500, { error: 'internal error' })
        }
        const canWrite =
          auth !== `Bearer ${READONLY_KEY}` &&
          auth !== `Bearer ${READONLY_DISABLED_KEY}` &&
          auth !== `Bearer ${READONLY_RPC_KEY}`
        return send(200, {
          accountName: 'owner',
          key: {
            id: 'key-1',
            name: 'Claude Code',
            prefix: 'kioku_te',
            runtimeFamily: 'claudecode',
            envs: [],
            allowedRealms: null,
            canWrite,
            canResolveCredentials: false,
          },
          client: {
            slug: 'cc',
            name: 'Claude Code',
            runtimeFamily: 'claudecode',
          },
          primaryCircle: { slug: 'default', name: 'Kioku', kind: 'personal' },
        })
      }

      if (req.method === 'POST' && url.pathname === '/v1/recall') {
        if (recallOverride) {
          const custom = recallOverride()
          return send(custom.status, custom.body)
        }
        const query = String(body?.query ?? '')
        if (query === 'empty') return send(200, { candidates: [] })
        if (body?.mode === 'exact') {
          const offset = typeof body.offset === 'number' ? body.offset : 0
          if (query === 'exact-oor') {
            return send(200, { mode: 'exact', total: 10, offset, candidates: [] })
          }
          if (query === 'exact-cap') {
            const count = offset === 4999 ? 1 : 11
            return send(200, {
              mode: 'exact',
              total: 6000,
              offset,
              candidates: Array.from({ length: count }, (_, idx) => ({
                entryId: `cap-${idx}`,
                shortId: `m-cap${String(idx + 2).padStart(3, '2')}`,
                title: `超页命中 ${idx + 1}`,
                kind: 'entry',
                isPinned: false,
                bootMode: 'none',
                disclosure: null,
                snippet: `包含精确词 ${query} 的正文片段 ${idx + 1}`,
                score: 1,
                via: ['exact'],
                cues: [],
              })),
            })
          }
          return send(200, {
            mode: 'exact',
            total: 25,
            offset,
            candidates: [
              {
                entryId: 'ex-1',
                shortId: 'm-ex2345',
                title: '精确命中规范',
                kind: 'entry',
                isPinned: true,
                bootMode: 'index',
                envs: ['mac'],
                realms: ['work'],
                projects: ['kioku'],
                runtimes: [],
                disclosure: null,
                snippet: '命中片段 \x1b[31mexact-page\x1b[0m 细节',
                score: 1,
                via: ['exact'],
                cues: [],
              },
              {
                entryId: 'ex-2',
                shortId: 'm-ex6789',
                title: '第二条精确结果',
                kind: 'entry',
                isPinned: false,
                bootMode: 'none',
                envs: [],
                realms: [],
                projects: [],
                runtimes: [],
                disclosure: null,
                snippet: '另一处 exact-page 引用',
                score: 1,
                via: ['exact'],
                cues: [],
              },
            ],
          })
        }
        return send(200, {
          candidates: [
            {
              entryId: 'e1',
              shortId: 'm-234567',
              title: '回复风格偏好',
              kind: 'entry',
              isPinned: true,
              envs: ['mac'],
              realms: ['work'],
              projects: ['kioku'],
              runtimes: ['claudecode'],
              disclosure: '需要组织回复时读取',
              score: 0.91,
              via: ['semantic', 'link'],
              cues: ['风格', '结论优先'],
            },
          ],
        })
      }

      if (req.method === 'GET' && url.pathname === '/v1/boot') {
        if (bootOverride) {
          const custom = bootOverride()
          return send(custom.status, custom.body)
        }
        const project = url.searchParams.get('project')
        if (project === 'structured') {
          return send(200, {
            entries: [
              {
                shortId: 'm-234567',
                title: '单机配置规范',
                kind: 'entry',
                bootMode: 'full',
                envs: ['home-24'],
                projects: ['structured'],
                content: '仅适用于 home-24 主机',
              },
            ],
            episodes: [],
            omitted: ['m-idx001', 'm-big002'],
            omittedItems: [
              {
                shortId: 'm-idx001',
                title: '家庭网络架构',
                bootMode: 'index',
                reason: 'index',
                summary: '核心路由与 VLAN 拓扑说明',
                envs: ['mac'],
                realms: ['personal'],
              },
              {
                shortId: 'm-big002',
                title: '超长运维手册',
                bootMode: 'full',
                reason: 'oversized',
                projects: ['structured'],
              },
            ],
          })
        }
        if (project === 'indexonly') {
          return send(200, {
            entries: [],
            episodes: [],
            omitted: ['m-idx009'],
            omittedItems: [
              {
                shortId: 'm-idx009',
                title: '长篇手册索引',
                bootMode: 'index',
                summary: '\u200b\x1b[31m',
                disclosure: '需要排障时按需查阅：' + '宽字符说明'.repeat(18),
              },
            ],
          })
        }
        if (project === 'overflowonly') {
          return send(200, {
            entries: [],
            episodes: [],
            omitted: ['m-bud001'],
            omittedItems: [
              {
                shortId: 'm-bud001',
                title: '长标题用于测试预算外标题与场景独立行显示',
                bootMode: 'full',
                reason: 'budget',
                envs: ['home-24'],
                realms: ['personal'],
              },
            ],
          })
        }
        if (project === 'legacyomitted') {
          return send(200, {
            entries: [],
            episodes: [],
            omitted: ['m-old001'],
          })
        }
        if (project === 'emptyboot') {
          return send(200, {
            entries: [],
            episodes: [],
            omitted: [],
          })
        }
        if (project === 'withlinks') {
          return send(200, {
            entries: [
              {
                shortId: 'm-234567',
                title: '核心规范',
                kind: 'entry',
                bootMode: 'full',
                content: '参见 [[m-lnk234]] 与 [[m-lnk567]]',
              },
            ],
            episodes: [],
            omitted: [],
            linkedTitles: {
              'm-lnk234': '关联架构\x1b[31m说明',
              'm-lnk567': '部署检查清单',
            },
          })
        }
        if (project === 'linkedonly') {
          return send(200, {
            entries: [],
            episodes: [],
            omitted: [],
            linkedTitles: {
              'm-lnk888': '仅外链标题',
            },
          })
        }
        return send(200, {
          entries: [
            {
              shortId: 'm-234567',
              title: '工作原则',
              kind: 'entry',
              content: '代码规范优先',
            },
          ],
          episodes: [
            {
              shortId: 'm-ep0001',
              title: '昨日发布复盘',
              content: '完成迁移并通过集成测试',
              createdAt: '2026-01-02T00:00:00Z',
            },
          ],
          omitted: ['m-888888'],
        })
      }

      if (req.method === 'POST' && url.pathname === '/v1/mcp') {
        const toolName = mcpParams?.name
        const args = mcpParams?.arguments ?? {}

        if (toolName === 'kioku_get') {
          const id = String(args.id ?? '')
          if (id === 'm-missing-tool') {
            return send(200, {
              jsonrpc: '2.0',
              id: rpcId,
              result: {
                isError: true,
                content: [{ type: 'text', text: 'MCP error -32602: Tool kioku_get not found' }],
              },
            })
          }
          if (id === 'm-234567' || id === '回复风格偏好') {
            return sendMcp({
              entry: {
                id: 'mem-1',
                shortId: 'm-234567',
                kind: 'entry',
                title: '回复风格偏好',
                content: '第一行保持简洁\n  - 保留缩进列表\n第三行不要截断：' + 'x'.repeat(230),
                disclosure: '需要组织回复时读取',
                isPinned: true,
                envs: ['mac'],
                realms: ['work'],
                projects: ['kioku'],
                runtimes: ['claudecode'],
                topics: ['prefs'],
                validTo: null,
                version: 3,
                createdAt: '2026-01-01T00:00:00Z',
                updatedAt: '2026-01-02T00:00:00Z',
              },
              outboundLinks: [
                { shortId: 'm-345678', title: '关联规范', kind: 'entry', direction: 'outgoing' },
              ],
              backlinks: [
                { shortId: 'm-456789', title: '项目约定', kind: 'entry', direction: 'incoming' },
              ],
              credentialRefs: [
                { slug: 'gh-token', field: null, available: true, label: 'GitHub 令牌' },
                { slug: 'db-pass', field: 'password', available: false, label: null },
              ],
            })
          }
          if (id === 'm-textonly') {
            return sendMcp(undefined, '纯文本回退记忆正文')
          }
          if (id === 'm-rich') {
            return sendMcp({
              entry: {
                id: 'mem-rich',
                shortId: 'm-rich22',
                kind: 'entry',
                title: '发布流程总览',
                content: '参见 [[m-out222|发版前检查]]、[[m-out333|镜像构建]] 与 [[m-dead22]]',
                disclosure: null,
                isPinned: true,
                bootMode: 'index',
                envs: [],
                realms: ['work'],
                projects: ['kioku'],
                runtimes: [],
                topics: ['release'],
                validTo: null,
                version: 5,
              },
              outboundLinks: [
                {
                  shortId: 'm-out222',
                  title: '核对清单',
                  kind: 'entry',
                  direction: 'outgoing',
                  relation: '发版前检查',
                },
                {
                  shortId: 'm-out333',
                  title: '镜像构建',
                  kind: 'entry',
                  direction: 'outgoing',
                  relation: '  镜像构建 ',
                },
              ],
              backlinks: [
                {
                  shortId: 'm-in2222',
                  title: '运维手册',
                  kind: 'entry',
                  direction: 'incoming',
                  relation: '上线依赖',
                },
                {
                  shortId: 'm-in3333',
                  title: '团队公约',
                  kind: 'entry',
                  direction: 'incoming',
                  relation: '发布流程总览',
                },
              ],
              unresolvedLinks: ['m-dead22'],
              credentialRefs: [],
            })
          }
          if (id === 'm-none-mode') {
            return sendMcp({
              entry: {
                id: 'mem-none',
                shortId: 'm-none22',
                kind: 'entry',
                title: '按需排障记录',
                content: '关联断链 [[m-dead33]]',
                disclosure: null,
                isPinned: false,
                bootMode: 'none',
                envs: [],
                realms: [],
                projects: [],
                runtimes: [],
                topics: [],
                validTo: null,
                version: 1,
              },
              outboundLinks: [],
              backlinks: [],
              unresolvedLinks: ['m-dead33'],
              credentialRefs: [],
            })
          }
          if (id === 'm-full-mode') {
            return sendMcp({
              entry: {
                id: 'mem-full',
                shortId: 'm-full22',
                kind: 'entry',
                title: '核心开发约束',
                content: '保持测试通过',
                disclosure: null,
                isPinned: true,
                bootMode: 'full',
                envs: [],
                realms: [],
                projects: [],
                runtimes: [],
                topics: [],
                validTo: null,
                version: 2,
              },
              outboundLinks: [],
              backlinks: [],
              credentialRefs: [],
            })
          }
          return sendMcpError(404, '记忆不存在或无权读取')
        }

        if (toolName === 'kioku_browse') {
          const groupBy = String(args.group_by ?? 'topic')
          const auth = req.headers.authorization ?? ''
          if (groupBy === 'realm' && auth === `Bearer ${SCOPED_KEY}`) {
            return sendMcpError(403, '没有权限读取该场域')
          }
          if (args.project === 'empty') {
            return sendMcp({ groupBy, groups: [], truncated: false })
          }
          return sendMcp({
            groupBy,
            groups: [
              {
                key: groupBy === 'kind' ? 'entry' : 'prefs',
                label: groupBy === 'realm' ? 'work' : 'prefs',
                count: 1,
                items: [
                  {
                    shortId: 'm-234567',
                    title: '回复风格偏好',
                    kind: 'entry',
                    isPinned: true,
                    topics: ['prefs'],
                    envs: ['mac'],
                    realms: ['work'],
                    projects: ['kioku'],
                    disclosure: null,
                  },
                ],
              },
            ],
            truncated: args.limit === 1,
          })
        }

        if (
          toolName === 'kioku_create' ||
          toolName === 'kioku_update' ||
          toolName === 'kioku_delete'
        ) {
          const auth = req.headers.authorization ?? ''
          if (auth === `Bearer ${SCOPED_KEY}`) {
            return sendMcpError(403, '无权写入目标场域')
          }
          if (auth === `Bearer ${UNRELATED_ERR_KEY}`) {
            return send(200, {
              jsonrpc: '2.0',
              id: rpcId,
              result: {
                isError: true,
                content: [{ type: 'text', text: 'unexpected write failure' }],
              },
            })
          }
          if (auth === `Bearer ${READONLY_DISABLED_KEY}`) {
            return send(200, {
              jsonrpc: '2.0',
              id: rpcId,
              result: {
                isError: true,
                content: [{ type: 'text', text: `MCP error -32602: Tool "${toolName}" disabled` }],
              },
            })
          }
          if (
            auth === `Bearer ${READONLY_KEY}` ||
            auth === `Bearer ${MISSING_TOOL_KEY}` ||
            auth === `Bearer ${WHOAMI_401_KEY}` ||
            auth === `Bearer ${WHOAMI_503_KEY}` ||
            auth === `Bearer ${WHOAMI_500_KEY}`
          ) {
            return send(200, {
              jsonrpc: '2.0',
              id: rpcId,
              result: {
                isError: true,
                content: [{ type: 'text', text: `MCP error -32602: Tool ${toolName} not found` }],
              },
            })
          }
          if (auth === `Bearer ${READONLY_RPC_KEY}` || auth === `Bearer ${MISSING_RPC_KEY}`) {
            return send(200, {
              jsonrpc: '2.0',
              id: rpcId,
              error: {
                code: -32602,
                message: `MCP error -32602: Tool ${toolName} not found`,
              },
            })
          }
        }

        if (toolName === 'kioku_create') {
          return sendMcp({
            entry: {
              id: 'mem-new',
              shortId: 'm-new234',
              kind: 'entry',
              title: String(args.title ?? 'm-new234'),
              content: String(args.content ?? ''),
              disclosure: (args.disclosure as string | undefined) ?? null,
              isPinned: Boolean(args.is_pinned),
              envs: Array.isArray(args.envs) ? args.envs : [],
              realms: Array.isArray(args.realms) ? args.realms : [],
              projects: Array.isArray(args.projects) ? args.projects : [],
              runtimes: Array.isArray(args.runtimes) ? args.runtimes : [],
              topics: Array.isArray(args.topics) ? args.topics : [],
              validTo: (args.valid_to as string | undefined) ?? null,
              version: 1,
              createdAt: '2026-01-01T00:00:00Z',
              updatedAt: '2026-01-01T00:00:00Z',
            },
            outboundLinks: [],
            backlinks: [],
            credentialRefs: [],
          })
        }

        if (toolName === 'kioku_update') {
          return sendMcp({
            entry: {
              id: 'mem-1',
              shortId: 'm-234567',
              kind: 'entry',
              title: String(args.title ?? '回复风格偏好'),
              content: String(args.content ?? '旧正文'),
              disclosure: args.disclosure === undefined ? null : (args.disclosure as string | null),
              isPinned: args.is_pinned === undefined ? true : Boolean(args.is_pinned),
              envs: Array.isArray(args.envs) ? args.envs : [],
              realms: Array.isArray(args.realms) ? args.realms : [],
              projects: Array.isArray(args.projects) ? args.projects : [],
              runtimes: Array.isArray(args.runtimes) ? args.runtimes : [],
              topics: Array.isArray(args.topics) ? args.topics : [],
              validTo: args.valid_to === undefined ? null : (args.valid_to as string | null),
              version: 4,
            },
            outboundLinks: [],
            backlinks: [],
            credentialRefs: [],
          })
        }

        if (toolName === 'kioku_delete') {
          const id = String(args.id ?? '')
          if (id === 'm-linked') {
            return sendMcp({
              deleted: true,
              id,
              affectedBacklinks: [
                { shortId: 'm-ref222', title: '引用方\n标题' },
                { shortId: 'm-ref333', title: '第二引用方' },
              ],
            })
          }
          if (id === 'm-many-links') {
            return sendMcp({
              deleted: true,
              id,
              affectedBacklinks: Array.from({ length: 22 }, (_, i) => ({
                shortId: `m-r${String(i + 2).padStart(5, '2')}`,
                title: `关联项 ${i + 1}`,
              })),
            })
          }
          return sendMcp({ deleted: true, id })
        }

        return sendMcpError(400, `未知工具 ${String(toolName)}`)
      }

      send(404, { error: 'not found' })
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

let dir: string
let env: Env

beforeEach(() => {
  lastRequests = []
  healthOverride = null
  recallOverride = null
  bootOverride = null
  dir = mkdtempSync(join(tmpdir(), 'kioku-mem-'))
  env = {
    HOME: dir,
    USERPROFILE: dir,
    APPDATA: join(dir, 'AppData', 'Roaming'),
    LOCALAPPDATA: join(dir, 'AppData', 'Local'),
    XDG_CONFIG_HOME: join(dir, 'xdg'),
    KIOKU_CONFIG_DIR: join(dir, 'kioku'),
    CLAUDE_CONFIG_DIR: join(dir, 'claude'),
    HERMES_HOME: join(dir, 'hermes'),
  }
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

function captureOut() {
  let text = ''
  return {
    stream: {
      isTTY: false,
      columns: 90,
      write(chunk: string | Uint8Array) {
        text += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')
        return true
      },
    },
    read: () => text,
  }
}

describe('身份自动解析与切换（identity）', () => {
  it('支持显式 --platform、环境变量与唯一本机配置自动识别，并区分两态未配置提示', async () => {
    await expect(resolveIdentity({ env })).rejects.toThrow(
      '尚未配置 Kioku 服务与客户端：运行 kioku 完成配置',
    )

    await writeCliPreferences({ serverUrl: base }, env)
    await expect(resolveIdentity({ env })).rejects.toThrow(
      `已设置服务地址（${base}），但尚未接入客户端：运行 kioku 或 kioku connect 完成授权`,
    )

    await writeProfile('pi', { url: base, key: KEY }, env)
    const single = await resolveIdentity({ env })
    expect(single.platform).toBe('pi')
    expect(single.config.key).toBe(KEY)

    await writeProfile('codex', { url: base, key: SCOPED_KEY }, env)
    await expect(
      resolveIdentity({ env, stdin: Readable.from([]), out: captureOut().stream }),
    ).rejects.toThrow('--platform')

    const explicit = await resolveIdentity({ platform: 'codex', env })
    expect(explicit.platform).toBe('codex')
    expect(explicit.config.key).toBe(SCOPED_KEY)

    await writeCliPreferences({ defaultPlatform: 'pi' }, env)
    const savedDefault = await resolveIdentity({ env })
    expect(savedDefault.platform).toBe('pi')
    expect(savedDefault.source).toBe('default:pi')

    const byEnv = await resolveIdentity({
      env: { ...env, KIOKU_SERVER_URL: base, KIOKU_API_KEY: KEY },
    })
    expect(byEnv.source).toBe('env')
  })

  it('cliConfigDir 严格按显式目录与 env 家目录解析，精简 env 不回落到本机默认配置', async () => {
    const customDir = join(dir, 'custom-cfg')
    const xdgDir = join(dir, 'xdg')
    const isolatedHome = join(dir, 'isolated-home')

    expect(
      cliConfigDir({ KIOKU_CONFIG_DIR: customDir, XDG_CONFIG_HOME: xdgDir, HOME: isolatedHome }),
    ).toBe(customDir)
    expect(cliConfigDir({ XDG_CONFIG_HOME: xdgDir, HOME: isolatedHome })).toBe(
      join(xdgDir, 'kioku'),
    )
    expect(cliConfigDir({ HOME: isolatedHome })).toBe(join(isolatedHome, '.config', 'kioku'))
    expect(cliConfigDir({ USERPROFILE: isolatedHome })).toBe(join(isolatedHome, '.config', 'kioku'))
    expect(cliConfigDir(process.env)).toBeTruthy()

    // 精简 env 未设任何目录变量时返回 null，不读取也不写入本机真实 cli.json
    const minimalEnv: Env = { HERMES_HOME: join(dir, 'hermes') }
    expect(cliConfigDir(minimalEnv)).toBeNull()
    expect(await readCliPreferences(minimalEnv)).toEqual({})
    await rememberServerUrl(base, minimalEnv)
    expect(await readCliPreferences(minimalEnv)).toEqual({})

    // 仅设 env.HOME 时读写落在 env.HOME/.config/kioku/cli.json
    const homeOnlyEnv: Env = { HOME: isolatedHome }
    await rememberServerUrl(base, homeOnlyEnv)
    expect(existsSync(join(isolatedHome, '.config', 'kioku', 'cli.json'))).toBe(true)
    expect(await readCliPreferences(homeOnlyEnv)).toEqual({ serverUrl: base })
  })
})

describe('日常记忆读写命令（search / get / ls / add / edit / delete / boot）', () => {
  beforeEach(async () => {
    await writeProfile('codex', { url: base, key: KEY }, env)
  })

  it('search：格式化结果框、短 ID、场景标签、常驻标记、命中途径、线索与 --json 输出', async () => {
    const out1 = captureOut()
    expect(
      await searchCommand(
        ['回复风格', '--limit', '5', '--env', 'mac', '--realm', 'work', '--project', 'kioku'],
        { env, out: out1.stream },
      ),
    ).toBe(0)
    const text = out1.read()
    expect(text).toContain('回复风格偏好')
    expect(text).toContain('m-234567')
    expect(text).toContain('正式记忆 · 常驻')
    expect(text).toContain('触发场景：需要组织回复时读取')
    expect(text).toContain('项目 kioku')
    expect(text).toContain('环境 mac')
    expect(text).toContain('场域 work')
    expect(text).toContain('语义/双链')
    expect(text).toContain('0.91')
    expect(text).toContain('风格、结论优先')
    expect(lastRequests.at(-1)?.url).toBe('/v1/recall')
    expect(lastRequests.at(-1)?.body).toEqual({
      query: '回复风格',
      limit: 5,
      env: 'mac',
      realm: 'work',
      project: 'kioku',
    })

    const outEmpty = captureOut()
    expect(await searchCommand(['empty'], { env, out: outEmpty.stream })).toBe(0)
    expect(outEmpty.read()).toContain('暂无匹配记忆')

    const outJson = captureOut()
    expect(await searchCommand(['回复风格', '--json'], { env, out: outJson.stream })).toBe(0)
    const parsed = JSON.parse(outJson.read()) as { candidates: Array<{ shortId: string }> }
    expect(parsed.candidates[0].shortId).toBe('m-234567')
  })

  it('get：通过 MCP kioku_get 渲染属性、正文、正反双链与凭据引用状态，支持文本回退与 --json', async () => {
    const out = captureOut()
    expect(await getCommand(['m-234567'], { env, out: out.stream })).toBe(0)
    const text = out.read()
    expect(text).toContain('回复风格偏好')
    expect(text).toContain('短 ID：m-234567 · 类型：正式记忆 · 常驻 · 版本：v3') // lint-comments: allow
    expect(text).toContain('项目：kioku')
    expect(text).toContain('环境：mac')
    expect(text).toContain('场域：work')
    expect(text).toContain('客户端：claudecode')
    expect(text).toContain('主题：prefs')
    expect(text).toContain('触发场景：需要组织回复时读取')
    expect(text).toContain('  - 保留缩进列表')
    expect(text).toContain('x'.repeat(40))
    expect(text).toContain('→ m-345678  关联规范')
    expect(text).toContain('← m-456789  项目约定')
    expect(text).toContain('{{cred:gh-token}}')
    expect(text).toContain('可用')
    expect(text).toContain('{{cred:db-pass#password}}')
    expect(text).toContain('不可用')
    expect(lastRequests.at(-1)).toMatchObject({
      url: '/v1/mcp',
      tool: 'kioku_get',
      args: { id: 'm-234567' },
    })

    const fallbackOut = captureOut()
    expect(await getCommand(['m-textonly'], { env, out: fallbackOut.stream })).toBe(0)
    expect(fallbackOut.read()).toContain('纯文本回退记忆正文')

    const jsonOut = captureOut()
    expect(await getCommand(['m-234567', '--json'], { env, out: jsonOut.stream })).toBe(0)
    const parsed = JSON.parse(jsonOut.read()) as { entry: { shortId: string } }
    expect(parsed.entry.shortId).toBe('m-234567')

    await expect(getCommand(['m-404040'], { env, out: captureOut().stream })).rejects.toThrow(
      KiokuFailure,
    )
  })

  it('ls：通过 MCP kioku_browse 按维度分组浏览，支持中文位置维度与扁平筛选参数', async () => {
    const defaultOut = captureOut()
    expect(await lsCommand([], { env, out: defaultOut.stream })).toBe(0)
    const text = defaultOut.read()
    expect(text).toContain('记忆目录（按 topic 分组）')
    expect(text).toContain('prefs（1）')
    expect(text).toContain('回复风格偏好')
    expect(text).toContain('常驻')
    expect(text).toContain('m-234567')
    expect(lastRequests.at(-1)).toMatchObject({
      url: '/v1/mcp',
      tool: 'kioku_browse',
      args: { group_by: 'topic' },
    })

    const filteredOut = captureOut()
    expect(
      await lsCommand(
        [
          '场域',
          '--kind',
          'entry',
          '--topic',
          'prefs',
          '--project',
          'kioku',
          '--env',
          'mac',
          '--realm',
          'work',
          '--pinned',
          '--query',
          '回复',
          '--limit',
          '1',
        ],
        { env, out: filteredOut.stream },
      ),
    ).toBe(0)
    const filteredText = filteredOut.read()
    expect(filteredText).toContain('按 realm 分组')
    expect(filteredText).toContain('结果已截断')
    expect(lastRequests.at(-1)).toMatchObject({
      tool: 'kioku_browse',
      args: {
        group_by: 'realm',
        kind: 'entry',
        topic: 'prefs',
        project: 'kioku',
        env: 'mac',
        realm: 'work',
        pinned_only: true,
        query: '回复',
        limit: 1,
      },
    })

    const emptyOut = captureOut()
    expect(await lsCommand(['--project', 'empty'], { env, out: emptyOut.stream })).toBe(0)
    expect(emptyOut.read()).toContain('暂无可见记忆')

    await writeProfile('pi', { url: base, key: SCOPED_KEY }, env)
    await expect(
      lsCommand(['realm', '--platform', 'pi'], { env, out: captureOut().stream }),
    ).rejects.toThrow('没有权限读取该场域')

    await expect(lsCommand(['invalid-dim'], { env, out: captureOut().stream })).rejects.toThrow(
      UsageError,
    )
  })

  it('add / edit / delete / boot：经 MCP 与 /v1/boot 完成日常读写，支持 --version', async () => {
    const out1 = captureOut()
    expect(
      await addCommand(
        [
          '管道测试',
          '--topic',
          'notes,ci',
          '--env',
          'mac',
          '--realm',
          'work',
          '--project',
          'kioku',
          '--runtime',
          'claudecode',
          '--pinned',
          '--disclosure',
          '写 CI 配置时参考',
          '--valid-to',
          '2026-12-31T23:59:00+08:00',
        ],
        {
          env,
          out: out1.stream,
          stdin: Object.assign(Readable.from([Buffer.from('通过管道写入的内容')]), {
            isTTY: false,
          }),
        },
      ),
    ).toBe(0)
    expect(out1.read()).toContain('已创建记忆')
    expect(out1.read()).toContain('m-new234')
    expect(lastRequests.at(-1)).toMatchObject({
      url: '/v1/mcp',
      tool: 'kioku_create',
      args: {
        title: '管道测试',
        content: '通过管道写入的内容',
        topics: ['notes', 'ci'],
        envs: ['mac'],
        realms: ['work'],
        projects: ['kioku'],
        runtimes: ['claudecode'],
        is_pinned: true,
        disclosure: '写 CI 配置时参考',
        valid_to: '2026-12-31T23:59:00+08:00',
      },
    })

    await expect(
      addCommand(['标题', '--circle', 'personal', '--content', 'abc'], {
        env,
        out: captureOut().stream,
      }),
    ).rejects.toThrow(UsageError)
    await expect(
      addCommand(['位置标题', '--title', '参数标题', '--content', 'abc'], {
        env,
        out: captureOut().stream,
      }),
    ).rejects.toThrow(UsageError)

    const editOut = captureOut()
    expect(
      await editCommand(
        [
          'm-234567',
          '--title',
          '新标题',
          '--env',
          'clear',
          '--unpinned',
          '--disclosure',
          'clear',
          '--valid-to',
          'clear',
          '--expected-version',
          '3',
        ],
        { env, out: editOut.stream },
      ),
    ).toBe(0)
    expect(editOut.read()).toContain('已更新记忆')
    expect(editOut.read()).toContain('v4') // lint-comments: allow
    expect(lastRequests.at(-1)).toMatchObject({
      url: '/v1/mcp',
      tool: 'kioku_update',
      args: {
        id: 'm-234567',
        title: '新标题',
        envs: [],
        is_pinned: false,
        disclosure: null,
        valid_to: null,
        expected_version: 3,
      },
    })

    await expect(
      editCommand(['m-234567', '--pinned', '--unpinned'], { env, out: captureOut().stream }),
    ).rejects.toThrow(UsageError)
    await expect(
      editCommand(['m-234567'], {
        env,
        out: captureOut().stream,
        stdin: { isTTY: false } as never,
      }),
    ).rejects.toThrow(UsageError)

    await expect(
      deleteCommand(['m-234567'], {
        env,
        out: captureOut().stream,
        stdin: { isTTY: false } as never,
      }),
    ).rejects.toThrow('--yes')

    const delOut = captureOut()
    expect(
      await deleteCommand(['m-234567', '--yes', '--expected-version', '4'], {
        env,
        out: delOut.stream,
      }),
    ).toBe(0)
    expect(delOut.read()).toContain('已删除记忆')
    expect(lastRequests.at(-1)).toMatchObject({
      url: '/v1/mcp',
      tool: 'kioku_delete',
      args: { id: 'm-234567', expected_version: 4 },
    })

    const bootOut = captureOut()
    expect(await bootCommand(['--project', 'kioku'], { env, out: bootOut.stream })).toBe(0)
    const bootText = bootOut.read()
    expect(bootText).toContain('常驻记忆（1）')
    expect(bootText).toContain('代码规范优先')
    expect(bootText).toContain('近期会话摘要（1）')
    expect(bootText).toContain('昨日发布复盘')
    expect(bootText).toContain('字数预算外（1）')
    expect(bootText).toContain('m-888888')
    expect(lastRequests.at(-1)?.url).toBe('/v1/boot?project=kioku')

    const structuredBootOut = captureOut()
    expect(
      await bootCommand(['--project', 'structured'], { env, out: structuredBootOut.stream }),
    ).toBe(0)
    const structuredBootText = structuredBootOut.read()
    expect(structuredBootText).toContain('单机配置规范')
    expect(structuredBootText).toContain('环境 home-24')
    expect(structuredBootText).toContain('项目 structured')
    expect(structuredBootText).toContain('常驻目录（1）')
    expect(structuredBootText).toContain('家庭网络架构')
    expect(structuredBootText).toContain('核心路由与 VLAN 拓扑说明')
    expect(structuredBootText).toContain('场域 personal')
    expect(structuredBootText).toContain('字数预算外（1）')
    expect(structuredBootText).toContain('超长运维手册')
    expect(structuredBootText).toContain('单条超限')

    const indexOnlyBootOut = captureOut()
    expect(
      await bootCommand(['--project', 'indexonly'], { env, out: indexOnlyBootOut.stream }),
    ).toBe(0)
    const indexOnlyBootText = indexOnlyBootOut.read()
    expect(indexOnlyBootText).toContain('启动加载预览 · 常驻目录（1）')
    expect(indexOnlyBootText).toContain('长篇手册索引')
    expect(indexOnlyBootText).toContain('需要排障时按需查阅')
    expect(indexOnlyBootText).not.toContain('\x1b[31m')

    const overflowOnlyBootOut = captureOut()
    expect(
      await bootCommand(['--project', 'overflowonly'], { env, out: overflowOnlyBootOut.stream }),
    ).toBe(0)
    const overflowOnlyBootText = overflowOnlyBootOut.read()
    expect(overflowOnlyBootText).toContain('启动加载预览 · 字数预算外（1）')
    expect(overflowOnlyBootText).toContain('预算外')
    expect(overflowOnlyBootText).toContain('场景：环境 home-24 · 场域 personal')

    const legacyOmittedBootOut = captureOut()
    expect(
      await bootCommand(['--project', 'legacyomitted'], { env, out: legacyOmittedBootOut.stream }),
    ).toBe(0)
    const legacyOmittedBootText = legacyOmittedBootOut.read()
    expect(legacyOmittedBootText).toContain('启动加载预览 · 字数预算外（1）')
    expect(legacyOmittedBootText).toContain('m-old001')

    const emptyBootOut = captureOut()
    expect(await bootCommand(['--project', 'emptyboot'], { env, out: emptyBootOut.stream })).toBe(0)
    expect(emptyBootOut.read()).toContain('暂无启动加载内容')

    expect(parseEditorCommand('"/Applications/VS Code.app/code" --wait')).toEqual([
      '/Applications/VS Code.app/code',
      '--wait',
    ])

    let verOut = ''
    const origWrite = process.stdout.write.bind(process.stdout)
    process.stdout.write = ((chunk: string | Uint8Array) => {
      verOut += String(chunk)
      return true
    }) as typeof process.stdout.write
    try {
      expect(await main(['--version'])).toBe(0)
    } finally {
      process.stdout.write = origWrite
    }
    expect(verOut.trim()).toMatch(/^\d+\.\d+\.\d+/)
  })

  it('只读密钥调用 add / edit / delete 遇到未注册写工具时返回本地化只读提示', async () => {
    const expectFailure = async (
      run: Promise<unknown>,
      ctor: abstract new (...args: never[]) => Error,
      expectedMessage?: string,
    ) => {
      const err = await run.catch((e: unknown) => e)
      expect(err).toBeInstanceOf(ctor)
      if (expectedMessage) {
        expect((err as Error).message).toContain(expectedMessage)
      }
    }

    const envWithKey = (key: string, lang = 'zh-CN'): Env => ({
      ...env,
      KIOKU_SERVER_URL: base,
      KIOKU_API_KEY: key,
      KIOKU_LANG: lang,
    })

    await expectFailure(
      addCommand(['--title', '只读新增', '--content', '测试内容'], {
        env: envWithKey(READONLY_KEY, 'zh-CN'),
        out: captureOut().stream,
      }),
      KiokuFailure,
      '当前访问密钥为只读，没有写入权限',
    )
    expect(lastRequests.map((r) => r.url)).toEqual(['/v1/mcp', '/v1/whoami'])

    lastRequests = []
    await expectFailure(
      editCommand(['m-234567', '--title', '只读修改'], {
        env: envWithKey(READONLY_KEY, 'en'),
        out: captureOut().stream,
      }),
      KiokuFailure,
      'Current access key is read-only and does not have write permission',
    )
    expect(lastRequests.map((r) => r.url)).toEqual(['/v1/mcp', '/v1/whoami'])

    lastRequests = []
    await expectFailure(
      deleteCommand(['m-234567', '--yes'], {
        env: envWithKey(READONLY_KEY, 'zh-TW'),
        out: captureOut().stream,
      }),
      KiokuFailure,
      '目前存取金鑰為唯讀，沒有寫入權限',
    )
    expect(lastRequests.map((r) => r.url)).toEqual(['/v1/mcp', '/v1/whoami'])

    // 引号与 disabled 变体同样识别为只读提示
    lastRequests = []
    await expectFailure(
      addCommand(['--title', '只读禁用', '--content', '测试内容'], {
        env: envWithKey(READONLY_DISABLED_KEY, 'zh-CN'),
        out: captureOut().stream,
      }),
      KiokuFailure,
      '当前访问密钥为只读，没有写入权限',
    )
    expect(lastRequests.map((r) => r.url)).toEqual(['/v1/mcp', '/v1/whoami'])

    // JSON-RPC error 通道（/v1/health 探测不计入 lastRequests）只读时转本地化只读提示
    lastRequests = []
    await expectFailure(
      addCommand(['--title', '只读新增', '--content', '测试内容'], {
        env: envWithKey(READONLY_RPC_KEY, 'zh-CN'),
        out: captureOut().stream,
      }),
      KiokuFailure,
      '当前访问密钥为只读，没有写入权限',
    )
    expect(lastRequests.map((r) => r.url)).toEqual(['/v1/mcp', '/v1/whoami'])

    // JSON-RPC error 通道下可写密钥缺工具时不误报只读，保留原始错误
    lastRequests = []
    await expectFailure(
      addCommand(['--title', '缺工具', '--content', '测试内容'], {
        env: envWithKey(MISSING_RPC_KEY, 'zh-CN'),
        out: captureOut().stream,
      }),
      KiokuFailure,
      'Tool kioku_create not found',
    )
    expect(lastRequests.map((r) => r.url)).toEqual(['/v1/mcp', '/v1/whoami'])

    // isError 通道下可写密钥缺工具时不误报只读，保留原始错误
    lastRequests = []
    await expectFailure(
      addCommand(['--title', '缺工具', '--content', '测试内容'], {
        env: envWithKey(MISSING_TOOL_KEY, 'zh-CN'),
        out: captureOut().stream,
      }),
      KiokuFailure,
      'Tool kioku_create not found',
    )
    expect(lastRequests.map((r) => r.url)).toEqual(['/v1/mcp', '/v1/whoami'])

    // /v1/whoami 异常分支：401 透传 KeyRejected，503 透传 ServerMismatch，500 回退原错误
    lastRequests = []
    await expectFailure(
      addCommand(['--title', '失效密钥', '--content', '测试内容'], {
        env: envWithKey(WHOAMI_401_KEY, 'zh-CN'),
        out: captureOut().stream,
      }),
      KeyRejected,
    )
    expect(lastRequests.map((r) => r.url)).toEqual(['/v1/mcp', '/v1/whoami'])

    lastRequests = []
    await expectFailure(
      addCommand(['--title', '库不可用', '--content', '测试内容'], {
        env: envWithKey(WHOAMI_503_KEY, 'zh-CN'),
        out: captureOut().stream,
      }),
      ServerMismatch,
    )
    expect(lastRequests.map((r) => r.url)).toEqual(['/v1/mcp', '/v1/whoami'])

    lastRequests = []
    await expectFailure(
      addCommand(['--title', '复查失败', '--content', '测试内容'], {
        env: envWithKey(WHOAMI_500_KEY, 'zh-CN'),
        out: captureOut().stream,
      }),
      KiokuFailure,
      'Tool kioku_create not found',
    )
    expect(lastRequests.map((r) => r.url)).toEqual(['/v1/mcp', '/v1/whoami'])

    // 负向守护：结构化业务错误、不匹配文本、只读工具与正常写入均不额外请求 /v1/whoami
    lastRequests = []
    await expectFailure(
      addCommand(['--title', '越界场域', '--content', '测试内容'], {
        env: envWithKey(SCOPED_KEY, 'zh-CN'),
        out: captureOut().stream,
      }),
      KiokuFailure,
      '无权写入目标场域',
    )
    expect(lastRequests.map((r) => r.url)).toEqual(['/v1/mcp'])

    lastRequests = []
    await expectFailure(
      addCommand(['--title', '无关报错', '--content', '测试内容'], {
        env: envWithKey(UNRELATED_ERR_KEY, 'zh-CN'),
        out: captureOut().stream,
      }),
      KiokuFailure,
      'unexpected write failure',
    )
    expect(lastRequests.map((r) => r.url)).toEqual(['/v1/mcp'])

    lastRequests = []
    await expectFailure(
      getCommand(['m-missing-tool'], {
        env: envWithKey(KEY, 'zh-CN'),
        out: captureOut().stream,
      }),
      KiokuFailure,
      'Tool kioku_get not found',
    )
    expect(lastRequests.map((r) => r.url)).toEqual(['/v1/mcp'])

    lastRequests = []
    expect(
      await addCommand(['--title', '正常新增', '--content', '测试内容'], {
        env: envWithKey(KEY, 'zh-CN'),
        out: captureOut().stream,
      }),
    ).toBe(0)
    expect(lastRequests.map((r) => r.url)).toEqual(['/v1/mcp'])
  })

  it('import：支持 -y 短参数免确认写入', async () => {
    const claudeMemDir = join(dir, 'claude/projects/-x-code-demo/memory')
    mkdirSync(claudeMemDir, { recursive: true })
    writeFileSync(
      join(claudeMemDir, 'prefs.md'),
      '---\nname: prefs\nmetadata:\n  node_type: memory\n  type: user\n---\n\n使用 pnpm\n',
    )
    const out = captureOut()
    const code = await importMemories(['--from', 'claude-code', '-y'], {
      env: { ...env, KIOKU_SERVER_URL: base, KIOKU_API_KEY: KEY },
      out: out.stream,
      stdin: Object.assign(Readable.from([]), { isTTY: false }),
    })
    expect(code).toBe(0)
    expect(out.read()).toContain('写入 1 条')
  })

  it('search --exact / --mode exact 与 --offset：不展示相关度分，渲染摘录、命中总数与分页上限提示', async () => {
    const exactOut = captureOut()
    expect(
      await searchCommand(['exact-page', '--exact', '--offset', '10', '--limit', '2'], {
        env,
        out: exactOut.stream,
      }),
    ).toBe(0)
    const exactText = exactOut.read()
    expect(exactText).toContain('精确检索：exact-page（第 11–12 / 共 25 条）')
    expect(exactText).toContain('11. 精确命中规范')
    expect(exactText).toContain('正式记忆 · 目录常驻')
    expect(exactText).not.toContain('相关度')
    expect(exactText).toContain('摘录：命中片段 exact-page 细节')
    expect(exactText).not.toContain('\x1b[31m')
    expect(exactText).toContain('命中 精确')
    expect(exactText).toContain('还有 13 条匹配，可传 --offset 12 查看下一页')
    expect(lastRequests.at(-1)?.body).toEqual({
      query: 'exact-page',
      mode: 'exact',
      limit: 2,
      offset: 10,
    })

    // 下一页刚好等于 5000 时仍提示 --offset 5000
    const capOkOut = captureOut()
    expect(
      await searchCommand(['exact-cap', '--mode', 'exact', '--offset', '4999'], {
        env,
        out: capOkOut.stream,
      }),
    ).toBe(0)
    expect(capOkOut.read()).toContain('--offset 5000')

    // 下一页超出 5000 上限时不再建议 --offset，改为提示收窄检索词
    const capExceededOut = captureOut()
    expect(
      await searchCommand(['exact-cap', '--mode=exact', '--offset=4990'], {
        env,
        out: capExceededOut.stream,
      }),
    ).toBe(0)
    const capText = capExceededOut.read()
    expect(capText).toContain('已达分页上限（5000）')
    expect(capText).toContain('请收窄检索词')
    expect(capText).not.toContain('--offset 5001')

    // 偏移越界时展示越界说明
    const oorOut = captureOut()
    expect(
      await searchCommand(['exact-oor', '--exact', '--offset', '20'], { env, out: oorOut.stream }),
    ).toBe(0)
    expect(oorOut.read()).toContain('精确匹配共 10 条，当前偏移 --offset 20 已超出结果范围')

    // --json 保留 mode / total / offset / snippet / bootMode
    const exactJsonOut = captureOut()
    expect(
      await searchCommand(['exact-page', '--exact', '--offset', '10', '--json'], {
        env,
        out: exactJsonOut.stream,
      }),
    ).toBe(0)
    const exactParsed = JSON.parse(exactJsonOut.read()) as {
      mode: string
      total: number
      offset: number
      candidates: Array<{ snippet: string; bootMode: string }>
    }
    expect(exactParsed.mode).toBe('exact')
    expect(exactParsed.total).toBe(25)
    expect(exactParsed.offset).toBe(10)
    expect(exactParsed.candidates[0].bootMode).toBe('index')
    expect(exactParsed.candidates[0].snippet).toContain('exact-page')

    // 参数校验：hybrid / 默认模式拒绝 --offset，范围外偏移拒绝，--exact 与 --mode hybrid 冲突
    expect(() => parseSearchArgs(['foo', '--offset', '0'], 'zh-CN')).toThrow(UsageError)
    expect(() => parseSearchArgs(['foo', '--mode', 'hybrid', '--offset', '10'], 'en')).toThrow(
      '--offset is only supported in exact mode',
    )
    expect(() => parseSearchArgs(['foo', '--exact', '--offset', '5001'], 'zh-CN')).toThrow(
      UsageError,
    )
    expect(() => parseSearchArgs(['foo', '--exact', '--offset', '-1'], 'zh-CN')).toThrow(UsageError)
    expect(() => parseSearchArgs(['foo', '--exact', '--mode', 'hybrid'], 'zh-CN')).toThrow(
      UsageError,
    )
    expect(() => parseSearchArgs(['foo', '--mode', 'fuzzy'], 'zh-CN')).toThrow(UsageError)

    // --replace=foo / --insert-under=Heading 给出清晰的参数用法提示且不回显等号后值
    const eqSecret = 'InlinePatchSecret_555'
    try {
      parseEditArgs(['m-234567', `--replace=${eqSecret}`], 'zh-CN')
      expect.unreachable()
    } catch (err) {
      expect(err).toBeInstanceOf(UsageError)
      expect((err as Error).message).toContain('--replace 后面须依次传入原文本与替换文本')
      expect((err as Error).message).not.toContain(eqSecret)
    }
    try {
      parseEditArgs(['m-234567', `--insert-under=${eqSecret}`], 'zh-CN')
      expect.unreachable()
    } catch (err) {
      expect(err).toBeInstanceOf(UsageError)
      expect((err as Error).message).toContain('--insert-under 后面须依次传入二级小节标题')
      expect((err as Error).message).not.toContain(eqSecret)
    }

    // 未知选项带 = 不回显密文
    const secret = 'SearchSecret_9876'
    expect(() => parseSearchArgs(['foo', `--token=${secret}`], 'zh-CN')).toThrow(
      '不认识的选项 --token',
    )
    try {
      parseSearchArgs(['foo', `--token=${secret}`], 'zh-CN')
    } catch (err) {
      expect((err as Error).message).not.toContain(secret)
    }
  })

  it('edit：支持单块与多块原子补丁、显式 new_text="" 删行、--change-summary 与三态 --boot-mode', async () => {
    // 单块 --replace（含显式空串删行，绝不传 text）
    const delByReplaceOut = captureOut()
    expect(
      await editCommand(
        ['m-234567', '--replace', '过时规则行', '', '--change-summary', '移除过时规则'],
        { env, out: delByReplaceOut.stream },
      ),
    ).toBe(0)
    const replaceReq = lastRequests.at(-1)
    expect(replaceReq?.tool).toBe('kioku_update')
    expect(replaceReq?.args).toEqual({
      id: 'm-234567',
      patch: { kind: 'replace', old_text: '过时规则行', new_text: '' },
      change_summary: '移除过时规则',
    })
    expect(Object.hasOwn(replaceReq?.args?.patch as object, 'text')).toBe(false)

    // 单块 --delete-text（显式 new_text: ""，绝不传 text）
    const delTextOut = captureOut()
    expect(
      await editCommand(['m-234567', '--delete-text', '废弃配置项'], {
        env,
        out: delTextOut.stream,
      }),
    ).toBe(0)
    const delTextReq = lastRequests.at(-1)
    expect(delTextReq?.args).toEqual({
      id: 'm-234567',
      patch: { kind: 'replace', old_text: '废弃配置项', new_text: '' },
    })
    expect(Object.hasOwn(delTextReq?.args?.patch as object, 'text')).toBe(false)

    // 多块原子 patches 按顺序保留，并同步发送 --boot-mode 与 --change-summary
    const multiOut = captureOut()
    expect(
      await editCommand(
        [
          'm-234567',
          '--replace',
          '旧主机',
          '新主机',
          '--delete-text',
          '待删旧行',
          '--insert-under',
          '配置',
          '- 端口 5432',
          '--append',
          '- 补充约定',
          '--boot-mode',
          'index',
          '--change-summary',
          '多处精简更新',
        ],
        { env, out: multiOut.stream },
      ),
    ).toBe(0)
    const multiReq = lastRequests.at(-1)
    expect(multiReq?.args).toEqual({
      id: 'm-234567',
      patches: [
        { kind: 'replace', old_text: '旧主机', new_text: '新主机' },
        { kind: 'replace', old_text: '待删旧行', new_text: '' },
        { kind: 'insert_under_heading', heading: '配置', text: '- 端口 5432' },
        { kind: 'append', text: '- 补充约定' },
      ],
      boot_mode: 'index',
      change_summary: '多处精简更新',
    })
    expect(Object.hasOwn((multiReq?.args?.patches as object[])[1], 'text')).toBe(false)

    // 兼容 --pin / --unpin 别名
    expect(parseEditArgs(['m-234567', '--pin']).isPinned).toBe(true)
    expect(parseEditArgs(['m-234567', '--unpin']).isPinned).toBe(false)
    expect(parseEditArgs(['m-234567', '--boot-mode=full']).bootMode).toBe('full')

    // 校验：互斥、数量上限 10、空值、非法 boot-mode 与 change-summary
    expect(() => parseEditArgs(['m-234567', '--content', '正文', '--append', '追加'])).toThrow(
      UsageError,
    )
    expect(() => parseEditArgs(['m-234567', '--stdin', '--delete-text', '旧'])).toThrow(UsageError)
    expect(() => parseEditArgs(['m-234567', '--boot-mode', 'index', '--pinned'])).toThrow(
      UsageError,
    )
    expect(() => parseEditArgs(['m-234567', '--unpinned', '--boot-mode', 'none'])).toThrow(
      UsageError,
    )
    expect(() => parseEditArgs(['m-234567', '--boot-mode', 'invalid'])).toThrow(UsageError)
    expect(() => parseEditArgs(['m-234567', '--replace', 'only-old'])).toThrow(UsageError)
    expect(() => parseEditArgs(['m-234567', '--replace', '   ', 'new'])).toThrow(UsageError)
    expect(() => parseEditArgs(['m-234567', '--replace', 'old', '   '])).toThrow(UsageError)
    expect(() => parseEditArgs(['m-234567', '--delete-text', ''])).toThrow(UsageError)
    expect(() => parseEditArgs(['m-234567', '--insert-under', '只有标题'])).toThrow(UsageError)
    expect(() => parseEditArgs(['m-234567', '--append', '   '])).toThrow(UsageError)
    expect(() => parseEditArgs(['m-234567', '--change-summary', '   '])).toThrow(UsageError)
    expect(() => parseEditArgs(['m-234567', '--change-summary', 'a'.repeat(301)])).toThrow(
      UsageError,
    )
    expect(() => parseEditArgs(['m-234567', '--change-summary', '含 {{cred:gh-token}}'])).toThrow(
      UsageError,
    )

    const elevenPatches = Array.from({ length: 11 }, (_, i) => ['--append', `行 ${i}`]).flat()
    expect(() => parseEditArgs(['m-234567', ...elevenPatches], 'zh-CN')).toThrow(
      '单次最多传入 10 处局部补丁',
    )

    // --replace=foo / --insert-under=Heading 给出清晰的参数用法提示且不回显等号后值
    const eqSecret = 'InlinePatchSecret_555'
    try {
      parseEditArgs(['m-234567', `--replace=${eqSecret}`], 'zh-CN')
      expect.unreachable()
    } catch (err) {
      expect(err).toBeInstanceOf(UsageError)
      expect((err as Error).message).toContain('--replace 后面须依次传入原文本与替换文本')
      expect((err as Error).message).not.toContain(eqSecret)
    }
    try {
      parseEditArgs(['m-234567', `--insert-under=${eqSecret}`], 'zh-CN')
      expect.unreachable()
    } catch (err) {
      expect(err).toBeInstanceOf(UsageError)
      expect((err as Error).message).toContain('--insert-under 后面须依次传入二级小节标题')
      expect((err as Error).message).not.toContain(eqSecret)
    }

    // 未知选项带 = 不回显密文
    const secret = 'EditSecret_7777'
    try {
      parseEditArgs(['m-234567', `--secret=${secret}`], 'zh-CN')
      expect.unreachable()
    } catch (err) {
      expect(err).toBeInstanceOf(UsageError)
      expect((err as Error).message).toBe('不认识的选项 --secret')
      expect((err as Error).message).not.toContain(secret)
    }

    // main 分发时 --replace 的两个参数含 -h / --lang 不误触发帮助或全局语言
    const mainOut = captureOut()
    const mainErr = captureOut()
    const code = await main(
      ['edit', 'm-234567', '--replace', '--help', '-h', '--change-summary', '-h'],
      {
        env: { ...env, KIOKU_SERVER_URL: base, KIOKU_API_KEY: KEY },
        out: mainOut.stream,
        err: mainErr.stream,
      },
    )
    expect(code).toBe(0)
    expect(lastRequests.at(-1)?.args).toEqual({
      id: 'm-234567',
      patch: { kind: 'replace', old_text: '--help', new_text: '-h' },
      change_summary: '-h',
    })
  })

  it('get / delete / boot：渲染三态 bootMode、去重关系说明、断链警告、反链风险、boot 新参数与外链标题', async () => {
    // get：目录常驻 + 出/反链关系消重 + 未解析断链警告
    const richGetOut = captureOut()
    expect(await getCommand(['m-rich'], { env, out: richGetOut.stream })).toBe(0)
    const richText = richGetOut.read()
    expect(richText).toContain('正式记忆 · 目录常驻')
    expect(richText).toContain('→ m-out222  核对清单（发版前检查）')
    expect(richText).toContain('→ m-out333  镜像构建')
    expect(richText).not.toContain('镜像构建（镜像构建）')
    expect(richText).toContain('← m-in2222  运维手册（上线依赖）')
    expect(richText).toContain('← m-in3333  团队公约')
    expect(richText).not.toContain('团队公约（发布流程总览）')
    expect(richText).toContain('未解析断链：[[m-dead22]]')

    // get：按需召回（bootMode: none）且仅有断链时仍渲染双链区块
    const noneGetOut = captureOut()
    expect(await getCommand(['m-none-mode'], { env, out: noneGetOut.stream })).toBe(0)
    const noneText = noneGetOut.read()
    expect(noneText).toContain('正式记忆 · 按需召回')
    expect(noneText).toContain('未解析断链：[[m-dead33]]')

    // get：全文常驻（bootMode: full）
    const fullGetOut = captureOut()
    expect(await getCommand(['m-full-mode'], { env, out: fullGetOut.stream })).toBe(0)
    expect(fullGetOut.read()).toContain('正式记忆 · 全文常驻')

    // delete：有 affectedBacklinks 时列出受影响反链并提示断链风险，超 20 条展示省略提示
    const delLinkedOut = captureOut()
    expect(await deleteCommand(['m-linked', '--yes'], { env, out: delLinkedOut.stream })).toBe(0)
    const delLinkedText = delLinkedOut.read()
    expect(delLinkedText).toContain('已删除记忆  m-linked')
    expect(delLinkedText).toContain('以下 2 条记忆仍引用该记忆，删除后将形成断链')
    expect(delLinkedText).toContain('- m-ref222  引用方 标题')
    expect(delLinkedText).toContain('- m-ref333  第二引用方')

    const delManyOut = captureOut()
    expect(await deleteCommand(['m-many-links', '--yes'], { env, out: delManyOut.stream })).toBe(0)
    expect(delManyOut.read()).toContain('其余 2 条已省略')

    const delLinkedJsonOut = captureOut()
    expect(await deleteCommand(['m-linked', '--json'], { env, out: delLinkedJsonOut.stream })).toBe(
      0,
    )
    const delParsed = JSON.parse(delLinkedJsonOut.read()) as {
      affectedBacklinks: Array<{ shortId: string }>
    }
    expect(delParsed.affectedBacklinks).toHaveLength(2)

    // boot：支持 --budget / --episode-limit / --env / --realm / --runtime / --device-key 与 linkedTitles 区块
    const bootLinksOut = captureOut()
    expect(
      await bootCommand(
        [
          '--project',
          'withlinks',
          '--env',
          'mac',
          '--realm',
          'work',
          '--runtime',
          'codex',
          '--device-key',
          'mac-studio',
          '--budget',
          '8000',
          '--episode-limit',
          '4',
        ],
        { env, out: bootLinksOut.stream },
      ),
    ).toBe(0)
    const bootUrl = lastRequests.at(-1)?.url ?? ''
    const parsedUrl = new URL(bootUrl, 'http://127.0.0.1')
    expect(parsedUrl.pathname).toBe('/v1/boot')
    expect(parsedUrl.searchParams.get('project')).toBe('withlinks')
    expect(parsedUrl.searchParams.get('env')).toBe('mac')
    expect(parsedUrl.searchParams.get('realm')).toBe('work')
    expect(parsedUrl.searchParams.get('runtime')).toBe('codex')
    expect(parsedUrl.searchParams.get('deviceKey')).toBe('mac-studio')
    expect(parsedUrl.searchParams.get('budget')).toBe('8000')
    expect(parsedUrl.searchParams.get('episodeLimit')).toBe('4')

    const bootLinksText = bootLinksOut.read()
    expect(bootLinksText).toContain('引用的关联记忆（2）')
    expect(bootLinksText).toContain('m-lnk234')
    expect(bootLinksText).toContain('关联架构 [31m说明')
    expect(bootLinksText).not.toContain('\x1b[31m')
    expect(bootLinksText).toContain('m-lnk567')
    expect(bootLinksText).toContain('部署检查清单')

    // 仅有 linkedTitles 时仍非空渲染
    const bootLinkedOnlyOut = captureOut()
    expect(
      await bootCommand(['--project', 'linkedonly'], { env, out: bootLinkedOnlyOut.stream }),
    ).toBe(0)
    expect(bootLinkedOnlyOut.read()).toContain('启动加载预览 · 引用的关联记忆（1）')
    expect(bootLinkedOnlyOut.read()).toContain('仅外链标题')

    // boot 参数范围校验与未知选项防回显
    expect(() => parseBootArgs(['--budget', '999'])).toThrow(UsageError)
    expect(() => parseBootArgs(['--budget', '20001'])).toThrow(UsageError)
    expect(() => parseBootArgs(['--budget', 'abc'])).toThrow(UsageError)
    expect(() => parseBootArgs(['--episode-limit', '11'])).toThrow(UsageError)
    expect(() => parseBootArgs(['--episode-limit', '-1'])).toThrow(UsageError)
    expect(() => parseBootArgs(['--device-key', '   '])).toThrow(UsageError)
    expect(() => parseBootArgs(['--device-key', 'a'.repeat(129)])).toThrow(UsageError)
    expect(parseBootArgs(['--budget=1000', '--episode-limit=0'])).toMatchObject({
      budget: 1000,
      episodeLimit: 0,
    })

    for (const fn of [
      () => parseGetArgs(['m-123456', '--secret=SecretGet_1']),
      () => parseDeleteArgs(['m-123456', '--secret=SecretDel_1']),
      () => parseBootArgs(['--secret=SecretBoot_1']),
    ]) {
      try {
        fn()
        expect.unreachable()
      } catch (err) {
        expect(err).toBeInstanceOf(UsageError)
        expect((err as Error).message).toBe('不认识的选项 --secret')
      }
    }

    // boot 位于 -- 之后的额外参数含 = 时不回显等号后密文
    try {
      parseBootArgs(['--', '--secret=BootExtraSecret_99'], 'zh-CN')
      expect.unreachable()
    } catch (err) {
      expect(err).toBeInstanceOf(UsageError)
      expect((err as Error).message).toBe('多余的参数 --secret')
      expect((err as Error).message).not.toContain('BootExtraSecret_99')
    }
  })

  it('search 与 boot 遇到服务端 503 + database: failed 时透传数据库诊断失败提示', async () => {
    healthOverride = () => ({
      status: 503,
      body: { status: 'unavailable', api: 3, version: '1.1.0', database: 'failed' },
    })
    recallOverride = () => ({
      status: 503,
      body: { code: 'database_unavailable', error: 'database unavailable' },
    })
    bootOverride = () => ({
      status: 503,
      body: { code: 'database_unavailable', error: 'database unavailable' },
    })

    const searchErr = await searchCommand(['query'], {
      env: { ...env, KIOKU_LANG: 'zh-CN' },
      out: captureOut().stream,
    }).catch((err: unknown) => err)
    expect(searchErr).toBeInstanceOf(ServerMismatch)
    expect((searchErr as ServerMismatch).probe.database).toBe('failed')
    expect((searchErr as Error).message).toContain('数据库检查未通过')

    const bootErr = await bootCommand([], {
      env: { ...env, KIOKU_LANG: 'en' },
      out: captureOut().stream,
    }).catch((err: unknown) => err)
    expect(bootErr).toBeInstanceOf(ServerMismatch)
    expect((bootErr as ServerMismatch).probe.database).toBe('failed')
    expect((bootErr as Error).message).toContain('database check failed')
  })
})
