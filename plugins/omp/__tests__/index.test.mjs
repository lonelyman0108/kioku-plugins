import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import kiokuDefault, {
  createKioku,
  ESSENTIAL_TOOLS,
  READ_TOOLS,
  toolApprovalOf,
  WRITE_TOOLS,
} from '../index.js'
import { keyHashOf } from '../lib/mcp.mjs'

const KEY = 'kioku_test_omp_key'

const ALL_SERVER_TOOLS = [
  'kioku_boot',
  'kioku_search',
  'kioku_get',
  'kioku_history',
  'kioku_browse',
  'kioku_create',
  'kioku_update',
  'kioku_delete',
  'kioku_list_credentials',
  'kioku_save_credential',
  'kioku_reveal_credential',
].map((name) => ({
  name,
  description: `Description for ${name}`,
  inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
}))

// 一个假的 Kioku：同时承接 /v1/lifecycle/event 与 /v1/mcp，记下所有收到的请求
let server
let base
let requests = []
let lifecycleReply
let mcpReply

const defaultLifecycle = (event) => ({
  status: 200,
  body: {
    hostOutput:
      event === 'turn.end'
        ? { mode: 'none', value: null }
        : { mode: 'return_value', value: { context: `<${event}>` } },
  },
})

const defaultMcp = (method, params) => {
  if (method === 'tools/list') {
    return { status: 200, body: { jsonrpc: '2.0', id: 1, result: { tools: ALL_SERVER_TOOLS } } }
  }
  if (method === 'tools/call') {
    return {
      status: 200,
      body: {
        jsonrpc: '2.0',
        id: 1,
        result: {
          content: [
            { type: 'text', text: `ok:${params.name}:${JSON.stringify(params.arguments)}` },
          ],
        },
      },
    }
  }
  return { status: 400, body: { error: 'unknown method' } }
}

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => (raw += chunk))
    req.on('end', async () => {
      const body = raw ? JSON.parse(raw) : {}
      requests.push({ url: req.url, headers: req.headers, body })
      const outcome =
        req.url === '/v1/mcp'
          ? mcpReply(body.method, body.params, req.headers)
          : lifecycleReply(body.event, body)
      if (outcome.wait) await outcome.wait
      res.writeHead(outcome.status, { 'content-type': 'application/json', ...outcome.headers })
      res.end(JSON.stringify(outcome.body ?? {}))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
})

afterAll(() => new Promise((resolve) => server.close(resolve)))

let dir
let env
let logs
let clock
let instances

beforeEach(() => {
  requests = []
  lifecycleReply = defaultLifecycle
  mcpReply = defaultMcp
  logs = []
  clock = 1_000_000
  instances = []
  dir = mkdtempSync(join(tmpdir(), 'kioku-omp-'))
  mkdirSync(join(dir, 'kioku'))
  env = { KIOKU_CONFIG_DIR: join(dir, 'kioku'), KIOKU_DEVICE_KEY: 'omp-dev' }
  writeProfileFile({ serverUrl: `${base}/`, apiKey: KEY })
})

afterEach(async () => {
  for (const inst of instances) await inst.idle()
  rmSync(dir, { recursive: true, force: true })
})

function writeProfileFile(value) {
  writeFileSync(
    join(dir, 'kioku', 'omp.json'),
    typeof value === 'string' ? value : JSON.stringify(value),
  )
}

function writeCacheFile(value) {
  writeFileSync(join(dir, 'kioku', 'omp-tools.json'), JSON.stringify(value))
}

function createHarness({
  agent = { kind: 'main', id: 'Main', name: 'main', depth: 0 },
  hasUI = true,
  mode = 'tui',
  sessionId = 's1',
  branch = [],
  loopStatus = 'inactive',
  initialActiveTools = ['read', 'bash'],
  restrictToolNames = false,
  registry = {},
  moduleUrl = 'file:///extensions/kioku/index.js',
  sharedTools = new Map(),
  shutdownTimeoutMs = 1_800,
  seenMessagesLimit,
  customEnv = env,
} = {}) {
  const handlers = new Map()
  const registeredTools = new Map()
  const registerCalls = []
  let activeTools = [...initialActiveTools]
  const setActiveCalls = []

  const pi = {
    on(name, handler) {
      const list = handlers.get(name) ?? []
      list.push(handler)
      handlers.set(name, list)
    },
    registerTool(tool) {
      registerCalls.push(tool)
      registeredTools.set(tool.name, tool)
      if (!restrictToolNames && !activeTools.includes(tool.name)) activeTools.push(tool.name)
    },
    getActiveTools: () => [...activeTools],
    async setActiveTools(next) {
      setActiveCalls.push([...next])
      activeTools = [...next]
    },
  }

  const notices = []
  let currentLoopStatus = loopStatus
  let currentBranch = branch
  const ctx = {
    ...(agent !== null ? { agent } : {}),
    hasUI,
    mode,
    cwd: dir,
    ui: { notify: (text, level) => notices.push([level, text]) },
    sessionManager: {
      getSessionId: () => sessionId,
      getBranch: () => currentBranch,
    },
    sessionModes: {
      getState: () => ({
        plan: { status: 'inactive' },
        vibe: { status: 'inactive' },
        goal: { status: 'inactive' },
        loop: { status: currentLoopStatus },
      }),
    },
  }

  const inst = createKioku(pi, {
    env: customEnv,
    stderr: (text) => logs.push(text),
    now: () => clock,
    registry,
    moduleUrl,
    sharedTools,
    shutdownTimeoutMs,
    ...(seenMessagesLimit !== undefined ? { seenMessagesLimit } : {}),
  })
  instances.push(inst)

  async function emit(name, event = {}, overrideCtx = ctx) {
    const list = handlers.get(name) ?? []
    let last
    for (const fn of list) {
      last = await fn(event, overrideCtx)
    }
    return last
  }

  return {
    pi,
    ctx,
    inst,
    emit,
    notices,
    registeredTools,
    registerCalls,
    getActiveTools: () => [...activeTools],
    setActiveCalls,
    setLoopStatus: (status) => {
      currentLoopStatus = status
    },
    setBranch: (entries) => {
      currentBranch = entries
    },
  }
}

const promptEvent = (prompt, reason = 'prompt') => ({
  type: 'before_agent_start',
  reason,
  prompt,
  systemPrompt: ['base-system-block'],
})

const userMsg = (content, extra = {}) => ({
  role: 'user',
  content,
  ...extra,
})

const assistantMsg = (texts, extra = {}) => ({
  role: 'assistant',
  stopReason: 'stop',
  content: [
    { type: 'thinking', thinking: 'internal thought' },
    ...texts.map((text) => ({ type: 'text', text })),
    { type: 'toolCall', name: 'bash' },
  ],
  ...extra,
})

const kiokuMsg = (payload = '<boot>') =>
  typeof payload === 'string'
    ? { role: 'custom', customType: 'kioku', content: payload, display: false }
    : { role: 'custom', ...payload }

const lifecycleRequests = () => requests.filter((r) => r.url === '/v1/lifecycle/event')
const mcpRequests = () => requests.filter((r) => r.url === '/v1/mcp')
const lifecycleEvents = () => lifecycleRequests().map((r) => r.body.event)

describe('omp 扩展：宿主识别、单例守卫与同步入口', () => {
  it('默认入口是同步工厂，加载阶段不发起任何远端 HTTP 请求', () => {
    const pi = { on: () => {}, registerTool: () => {} }
    // 默认导出写入真实 globalThis 守卫，用例后清理
    const sym = Symbol.for('kioku.omp')
    const prev = globalThis[sym]
    delete globalThis[sym]
    try {
      const ret = kiokuDefault(pi)
      expect(ret).toBeUndefined()
      expect(requests).toHaveLength(0)
    } finally {
      if (prev === undefined) delete globalThis[sym]
      else globalThis[sym] = prev
    }
  })

  it('共用 PI_CODING_AGENT_DIR 被上游 pi 加载（ctx 无 agent）时所有事件与工具调用均静默跳过', async () => {
    writeCacheFile({
      url: base,
      keyHash: keyHashOf(KEY),
      at: clock,
      tools: ALL_SERVER_TOOLS,
    })
    const h = createHarness({ agent: null })
    await h.emit('session_start')
    expect(await h.emit('before_agent_start', promptEvent('hello'))).toBeUndefined()
    await h.emit('message_start', { message: kiokuMsg() })
    await h.emit('message_end', { message: assistantMsg(['reply'], { id: 'a1' }) })
    await h.emit('agent_end', {
      messages: [userMsg('hello', { id: 'u1' }), assistantMsg(['reply'], { id: 'a1' })],
    })
    await h.emit('session_stop', { messages: [assistantMsg(['reply'], { id: 'a1' })] })
    await h.emit('session_shutdown')
    await h.inst.idle()
    expect(requests).toHaveLength(0)
    expect(h.notices).toHaveLength(0)
    expect(logs).toHaveLength(0)

    const searchTool = h.registeredTools.get('kioku_search')
    const toolRes = await searchTool.execute('call-1', { q: 'test' }, undefined, undefined, h.ctx)
    expect(toolRes.isError).toBe(true)
    expect(requests).toHaveLength(0)
  })

  it('单例守卫：不同安装路径阻止双加载；同路径 /reload (?mtime) 与子代理重绑正常放行', async () => {
    writeCacheFile({
      url: base,
      keyHash: keyHashOf(KEY),
      at: clock,
      tools: ALL_SERVER_TOOLS.slice(0, 2),
    })
    const sharedRegistry = {}
    const first = createHarness({
      registry: sharedRegistry,
      moduleUrl: 'file:///home/user/.omp/agent/extensions/kioku/index.js',
    })
    const duplicate = createHarness({
      registry: sharedRegistry,
      moduleUrl: 'file:///home/user/.omp/plugins/node_modules/kioku/plugins/omp/index.js',
    })
    const reloaded = createHarness({
      registry: sharedRegistry,
      moduleUrl: 'file:///home/user/.omp/agent/extensions/kioku/index.js?mtime=abc-2',
    })

    expect(first.inst.isOwner).toBe(true)
    expect(first.registeredTools.size).toBe(2)
    expect(duplicate.inst.isOwner).toBe(false)
    expect(duplicate.registeredTools.size).toBe(0)
    expect(reloaded.inst.isOwner).toBe(true)
    expect(reloaded.registeredTools.size).toBe(2)

    await duplicate.emit('session_start')
    await duplicate.emit('before_agent_start', promptEvent('hi'))
    expect(requests).toHaveLength(0)
  })
})

describe('omp 扩展：工具桥接、曝光与审批分级、缓存与子代理裁剪', () => {
  it('同步加载经 url + keyHash 校验的本地缓存，正确设置 loadMode 与 approval（不硬编码 summary）', () => {
    writeCacheFile({
      url: base,
      keyHash: keyHashOf(KEY),
      at: clock,
      tools: [
        ...ALL_SERVER_TOOLS,
        {
          name: 'kioku_custom_op',
          description: 'Custom future tool',
          inputSchema: { type: 'object', properties: {} },
        },
      ],
    })

    const h = createHarness()
    expect(requests).toHaveLength(0)
    expect(h.registeredTools.size).toBe(12)

    const discoverableTools = [
      'kioku_boot',
      'kioku_browse',
      'kioku_history',
      'kioku_delete',
      'kioku_list_credentials',
      'kioku_save_credential',
      'kioku_reveal_credential',
    ]
    for (const name of ESSENTIAL_TOOLS) {
      const def = h.registeredTools.get(name)
      expect(def.loadMode).toBe('essential')
      expect(def.summary).toBeUndefined()
    }
    for (const name of discoverableTools) {
      const def = h.registeredTools.get(name)
      expect(def.loadMode).toBe('discoverable')
      expect(def.summary).toBeUndefined()
    }
    for (const name of READ_TOOLS) {
      expect(h.registeredTools.get(name).approval).toBe('read')
    }
    for (const name of WRITE_TOOLS) {
      expect(h.registeredTools.get(name).approval).toBe('write')
    }

    // 未知新工具默认 discoverable + write；仅 readOnlyHint === true 时为 read
    expect(h.registeredTools.get('kioku_custom_op').loadMode).toBe('discoverable')
    expect(h.registeredTools.get('kioku_custom_op').approval).toBe('write')
    expect(toolApprovalOf({ name: 'kioku_custom_ro', annotations: { readOnlyHint: true } })).toBe(
      'read',
    )
    expect(toolApprovalOf({ name: 'kioku_custom_rw', annotations: { readOnlyHint: false } })).toBe(
      'write',
    )
  })

  it('拒绝 url 不匹配、缺少 keyHash 或 keyHash 不匹配的缓存，不硬编码 schema 兜底', () => {
    writeCacheFile({
      url: 'http://127.0.0.1:9999',
      keyHash: keyHashOf(KEY),
      tools: ALL_SERVER_TOOLS,
    })
    expect(createHarness().registeredTools.size).toBe(0)

    writeCacheFile({ url: base, tools: ALL_SERVER_TOOLS })
    expect(createHarness().registeredTools.size).toBe(0)

    writeCacheFile({ url: base, keyHash: 'deadbeef0000', tools: ALL_SERVER_TOOLS })
    expect(createHarness().registeredTools.size).toBe(0)
  })

  it('session_start 后异步刷新工具清单：覆盖更新、写入缓存（不含明文 key）、移除已下线工具', async () => {
    writeCacheFile({
      url: base,
      keyHash: keyHashOf(KEY),
      at: clock - 1_000,
      tools: [
        {
          name: 'kioku_search',
          description: 'old desc',
          inputSchema: { type: 'object', properties: {} },
        },
        {
          name: 'kioku_obsolete',
          description: 'removed tool',
          inputSchema: { type: 'object', properties: {} },
        },
      ],
    })
    mcpReply = (method) =>
      method === 'tools/list'
        ? {
            status: 200,
            body: {
              jsonrpc: '2.0',
              id: 1,
              result: {
                tools: [
                  {
                    name: 'kioku_search',
                    description: 'new desc',
                    inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
                  },
                  {
                    name: 'kioku_get',
                    description: 'get entry',
                    inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
                  },
                ],
              },
            },
          }
        : defaultMcp(method, {})

    const h = createHarness()
    expect(h.registeredTools.get('kioku_search').description).toBe('old desc')
    expect(h.getActiveTools()).toContain('kioku_obsolete')

    await h.emit('session_start')
    await h.inst.idle()

    expect(h.registeredTools.get('kioku_search').description).toBe('new desc')
    expect(h.registeredTools.has('kioku_get')).toBe(true)
    expect(h.getActiveTools()).toContain('kioku_search')
    expect(h.getActiveTools()).toContain('kioku_get')
    expect(h.getActiveTools()).not.toContain('kioku_obsolete')

    // 缓存文件已刷新且只存 keyHash，绝不含明文 API Key
    const rawCache = readFileSync(join(dir, 'kioku', 'omp-tools.json'), 'utf8')
    expect(rawCache).not.toContain(KEY)
    const parsed = JSON.parse(rawCache)
    expect(parsed.keyHash).toBe(keyHashOf(KEY))
    expect(parsed.locale).toBe('zh-CN')
    expect(parsed.tools.map((t) => t.name)).toEqual(['kioku_search', 'kioku_get'])

    // 已下线工具即便被直接调用也会被拒绝
    const obsoleteTool = h.registeredTools.get('kioku_obsolete')
    const res = await obsoleteTool.execute('c1', {}, undefined, undefined, h.ctx)
    expect(res.isError).toBe(true)
  })

  it('受限会话（--tools 白名单）不主动激活新工具；仅回补此前因下线被本扩展隐藏后又恢复的工具', async () => {
    const restricted = createHarness({
      restrictToolNames: true,
      initialActiveTools: ['read', 'bash'],
    })
    await restricted.emit('session_start')
    await restricted.inst.idle()
    expect(restricted.registeredTools.size).toBe(ALL_SERVER_TOOLS.length)
    expect(restricted.setActiveCalls).toHaveLength(0)
    expect(restricted.getActiveTools()).toEqual(['read', 'bash'])

    // 服务端先下线 kioku_browse，再恢复 kioku_browse：应自动隐藏并随后仅回补它
    writeCacheFile({
      url: base,
      keyHash: keyHashOf(KEY),
      at: clock - 1_000,
      tools: [ALL_SERVER_TOOLS[1], ALL_SERVER_TOOLS[4]],
    })
    mcpReply = (method) =>
      method === 'tools/list'
        ? {
            status: 200,
            body: { jsonrpc: '2.0', id: 1, result: { tools: [ALL_SERVER_TOOLS[1]] } },
          }
        : defaultMcp(method, {})
    const sharedTools = new Map()
    const h = createHarness({ sharedTools })
    await h.emit('session_start')
    await h.inst.idle()
    expect(h.getActiveTools()).not.toContain('kioku_browse')

    // 超过刷新 TTL 后服务端恢复 kioku_browse
    clock += 61 * 60_000
    mcpReply = (method) =>
      method === 'tools/list'
        ? {
            status: 200,
            body: {
              jsonrpc: '2.0',
              id: 1,
              result: { tools: [ALL_SERVER_TOOLS[1], ALL_SERVER_TOOLS[4]] },
            },
          }
        : defaultMcp(method, {})
    await h.emit('session_start')
    await h.inst.idle()
    expect(h.getActiveTools()).toContain('kioku_browse')
  })

  it('主会话与多个并发子代理共享同 url+keyHash 的刷新 Promise，仅发一次 tools/list', async () => {
    let release
    const gate = new Promise((resolve) => (release = resolve))
    mcpReply = (method) => ({ ...defaultMcp(method, {}), wait: gate })

    const sharedRegistry = {}
    const sharedTools = new Map()
    const main = createHarness({
      registry: sharedRegistry,
      sharedTools,
      agent: { kind: 'main', id: 'Main', name: 'main', depth: 0 },
    })
    const sub1 = createHarness({
      registry: sharedRegistry,
      sharedTools,
      agent: { kind: 'sub', id: '0-Explore', name: 'explore', depth: 1, parentId: 'Main' },
    })
    const sub2 = createHarness({
      registry: sharedRegistry,
      sharedTools,
      agent: { kind: 'sub', id: '1-Review', name: 'review', depth: 0, parentId: 'Main' },
    })

    await Promise.all([
      main.emit('session_start'),
      sub1.emit('session_start'),
      sub2.emit('session_start'),
    ])
    release()
    await Promise.all([main.inst.idle(), sub1.inst.idle(), sub2.inst.idle()])

    expect(mcpRequests().filter((r) => r.body.method === 'tools/list')).toHaveLength(1)
    // 主会话保留全部 11 个工具，子代理隐藏 5 个写与敏感工具
    expect(main.getActiveTools()).toContain('kioku_create')
    expect(main.getActiveTools()).toContain('kioku_search')
    for (const sub of [sub1, sub2]) {
      expect(sub.getActiveTools()).toContain('kioku_search')
      expect(sub.getActiveTools()).toContain('kioku_get')
      expect(sub.getActiveTools()).not.toContain('kioku_create')
      expect(sub.getActiveTools()).not.toContain('kioku_update')
      expect(sub.getActiveTools()).not.toContain('kioku_delete')
      expect(sub.getActiveTools()).not.toContain('kioku_save_credential')
      expect(sub.getActiveTools()).not.toContain('kioku_reveal_credential')
    }
  })

  it('暖缓存子代理在 session_start 立即隐藏写工具，且直接调用写工具会被拦截而只读工具可用', async () => {
    writeCacheFile({
      url: base,
      keyHash: keyHashOf(KEY),
      at: clock,
      tools: ALL_SERVER_TOOLS,
    })
    const sub = createHarness({
      agent: { kind: 'sub', id: 'advisor', name: 'advisor', depth: 0, parentId: 'Main' },
    })
    // 工厂加载时尚不知自己是子代理，先同步登记了全部缓存工具
    expect(sub.getActiveTools()).toContain('kioku_create')

    await sub.emit('session_start')
    expect(sub.getActiveTools()).not.toContain('kioku_create')
    expect(sub.getActiveTools()).not.toContain('kioku_update')
    expect(sub.getActiveTools()).not.toContain('kioku_delete')
    expect(sub.getActiveTools()).toContain('kioku_search')

    // 直接调用写工具被拒绝，不发网络请求
    const writeRes = await sub.registeredTools
      .get('kioku_create')
      .execute('c-write', { title: 'x' }, undefined, undefined, sub.ctx)
    expect(writeRes.isError).toBe(true)

    // 只读工具照常可用，返回标准 AgentToolResult
    const readRes = await sub.registeredTools
      .get('kioku_search')
      .execute('c-read', { q: 'auth' }, undefined, undefined, sub.ctx)
    expect(readRes.isError).toBeUndefined()
    expect(readRes.content).toEqual([{ type: 'text', text: 'ok:kioku_search:{"q":"auth"}' }])
    expect(readRes.details).toEqual({ tool: 'kioku_search', isError: false })
    await sub.inst.idle()
  })

  it('工具执行遇到服务端 isError 或网络失败时返回规范错误结果且不泄漏密钥', async () => {
    writeCacheFile({
      url: base,
      keyHash: keyHashOf(KEY),
      at: clock,
      tools: [ALL_SERVER_TOOLS[1]],
    })
    const h = createHarness()
    const tool = h.registeredTools.get('kioku_search')

    mcpReply = () => ({
      status: 200,
      body: {
        jsonrpc: '2.0',
        id: 1,
        result: { isError: true, content: [{ type: 'text', text: 'bad query' }] },
      },
    })
    const serverErr = await tool.execute('c1', { q: '' }, undefined, undefined, h.ctx)
    expect(serverErr.isError).toBe(true)
    expect(serverErr.content[0].text).toBe('bad query')

    mcpReply = () => ({ status: 500, body: {} })
    const httpErr = await tool.execute('c2', { q: 'x' }, undefined, undefined, h.ctx)
    expect(httpErr.isError).toBe(true)
    expect(httpErr.content[0].text).not.toContain(KEY)
  })

  it('工具被服务端拒收（isError 或抛错）时触发清单自愈刷新并裁剪激活工具，遵守 30 秒冷却与退避窗', async () => {
    const searchTool = ALL_SERVER_TOOLS.find((t) => t.name === 'kioku_search')
    const listCredTool = ALL_SERVER_TOOLS.find((t) => t.name === 'kioku_list_credentials')
    const revealCredTool = ALL_SERVER_TOOLS.find((t) => t.name === 'kioku_reveal_credential')
    let serverTools = [searchTool, listCredTool, revealCredTool]

    mcpReply = (method, params) =>
      method === 'tools/list'
        ? { status: 200, body: { jsonrpc: '2.0', id: 1, result: { tools: serverTools } } }
        : defaultMcp(method, params)

    const h = createHarness()
    await h.emit('session_start')
    await h.inst.idle()
    expect(h.getActiveTools()).toEqual([
      'read',
      'bash',
      'kioku_search',
      'kioku_list_credentials',
      'kioku_reveal_credential',
    ])

    // 场景 1：isError 提示工具不存在 -> 立即后台刷新并裁剪 kioku_reveal_credential
    serverTools = [searchTool, listCredTool]
    mcpReply = (method) =>
      method === 'tools/list'
        ? { status: 200, body: { jsonrpc: '2.0', id: 1, result: { tools: serverTools } } }
        : {
            status: 200,
            body: {
              jsonrpc: '2.0',
              id: 1,
              result: {
                isError: true,
                content: [{ type: 'text', text: 'Tool kioku_reveal_credential not found' }],
              },
            },
          }
    requests = []
    const res1 = await h.registeredTools
      .get('kioku_reveal_credential')
      .execute('c-heal-1', {}, undefined, undefined, h.ctx)
    expect(res1.isError).toBe(true)
    await h.inst.idle()
    expect(mcpRequests().filter((r) => r.body.method === 'tools/list')).toHaveLength(1)
    expect(h.getActiveTools()).toEqual(['read', 'bash', 'kioku_search', 'kioku_list_credentials'])

    // 场景 2：30 秒冷却期内再次遇到拒收不重复发 tools/list
    clock += 10_000
    requests = []
    await h.registeredTools
      .get('kioku_list_credentials')
      .execute('c-heal-2', {}, undefined, undefined, h.ctx)
    await h.inst.idle()
    expect(mcpRequests().filter((r) => r.body.method === 'tools/list')).toHaveLength(0)

    // 场景 3：超过 30 秒冷却后，JSON-RPC error 抛错同样触发自愈并裁剪 kioku_list_credentials
    clock += 31_000
    serverTools = [searchTool]
    mcpReply = (method) =>
      method === 'tools/list'
        ? { status: 200, body: { jsonrpc: '2.0', id: 1, result: { tools: serverTools } } }
        : {
            status: 200,
            body: {
              jsonrpc: '2.0',
              id: 1,
              error: { code: -32602, message: 'Tool kioku_list_credentials disabled' },
            },
          }
    requests = []
    const res3 = await h.registeredTools
      .get('kioku_list_credentials')
      .execute('c-heal-3', {}, undefined, undefined, h.ctx)
    expect(res3.isError).toBe(true)
    await h.inst.idle()
    expect(mcpRequests().filter((r) => r.body.method === 'tools/list')).toHaveLength(1)
    expect(h.getActiveTools()).toEqual(['read', 'bash', 'kioku_search'])

    // 场景 4：刷新失败进入 nextRetryAt 退避窗后，即使过了 30 秒冷却也不绕过退避窗
    clock += 31_000
    mcpReply = (method) =>
      method === 'tools/list'
        ? { status: 500, body: {} }
        : {
            status: 200,
            body: {
              jsonrpc: '2.0',
              id: 1,
              result: {
                isError: true,
                content: [{ type: 'text', text: 'credentials_disabled' }],
              },
            },
          }
    requests = []
    await h.registeredTools
      .get('kioku_search')
      .execute('c-heal-4a', {}, undefined, undefined, h.ctx)
    await h.inst.idle()
    expect(mcpRequests().filter((r) => r.body.method === 'tools/list')).toHaveLength(1)

    clock += 31_000
    requests = []
    await h.registeredTools
      .get('kioku_search')
      .execute('c-heal-4b', {}, undefined, undefined, h.ctx)
    await h.inst.idle()
    expect(mcpRequests().filter((r) => r.body.method === 'tools/list')).toHaveLength(0)

    // 场景 5：运行期切换语言后 tools/list 瞬时失败时，绝不清空既有激活工具集
    writeFileSync(join(dir, 'kioku', 'config.json'), JSON.stringify({ locale: 'en' }))
    requests = []
    mcpReply = (method) =>
      method === 'tools/list' ? { status: 500, body: {} } : defaultMcp(method, {})
    await h.emit('session_start')
    await h.inst.idle()
    expect(mcpRequests().filter((r) => r.body.method === 'tools/list')).toHaveLength(1)
    expect(h.getActiveTools()).toEqual(['read', 'bash', 'kioku_search'])
  })
})

describe('omp 扩展：生命周期状态机', () => {
  it('主会话首轮注入 boot + recall（均带 runtime: omp），观察到 kioku 消息落地后才清 bootPending', async () => {
    const h = createHarness()
    await h.emit('session_start')
    await h.inst.idle()
    requests = []

    const first = await h.emit('before_agent_start', promptEvent('  第一问  '))
    expect(first).toEqual({
      message: {
        customType: 'kioku',
        content: '<session.start>\n\n<prompt.submit>',
        display: false,
        details: { bootNonce: expect.any(String) },
      },
    })
    expect(lifecycleEvents().sort()).toEqual(['prompt.submit', 'session.start'])
    const startBody = lifecycleRequests().find((r) => r.body.event === 'session.start').body
    const promptBody = lifecycleRequests().find((r) => r.body.event === 'prompt.submit').body
    expect(startBody).toEqual({
      event: 'session.start',
      runtime: 'omp',
      sessionId: 's1',
      deviceKey: 'omp-dev',
      project: { dirName: basename(dir) },
    })
    expect(promptBody).toEqual({
      event: 'prompt.submit',
      runtime: 'omp',
      sessionId: 's1',
      deviceKey: 'omp-dev',
      project: { dirName: basename(dir) },
      prompt: '第一问',
    })

    // 模拟被 !isCurrent() 中止：未出现带匹配 nonce 的 kioku 消息，换一句新输入时 bootPending 仍为真，重新补发 session.start
    requests = []
    const afterCancel = await h.emit('before_agent_start', promptEvent('取消后的新问题'))
    expect(afterCancel.message.content).toBe('<session.start>\n\n<prompt.submit>')
    expect(afterCancel.message.details.bootNonce).not.toBe(first.message.details.bootNonce)
    expect(lifecycleEvents().sort()).toEqual(['prompt.submit', 'session.start'])

    // 模拟实际落地：message_start 出现带匹配 nonce 的 customType === 'kioku' 后才清 bootPending
    await h.emit('message_start', { message: kiokuMsg(afterCancel.message) })
    requests = []
    const second = await h.emit('before_agent_start', promptEvent('第二问'))
    expect(second).toEqual({
      message: {
        customType: 'kioku',
        content: '<prompt.submit>',
        display: false,
      },
    })
    expect(lifecycleEvents()).toEqual(['prompt.submit'])
  })

  it('旧召回消息（无匹配 bootNonce）残留在上下文里时不会误清待落地的 bootPending', async () => {
    const h = createHarness()
    await h.emit('session_start')
    await h.inst.idle()

    // 第 1 轮落地启动加载 + 召回
    const first = await h.emit('before_agent_start', promptEvent('第一问'))
    await h.emit('message_start', { message: kiokuMsg(first.message) })
    // 第 2 轮仅注入召回消息（不带 bootNonce）
    const recallOnly = await h.emit('before_agent_start', promptEvent('第二问'))
    const oldRecallMsg = kiokuMsg(recallOnly.message)
    await h.emit('message_start', { message: oldRecallMsg })

    // 压缩后重新要求启动加载
    await h.emit('session_compact', {})
    requests = []
    const afterCompact = await h.emit('before_agent_start', promptEvent('压缩后被取消的一问'))
    expect(afterCompact.message.details.bootNonce).toEqual(expect.any(String))
    expect(lifecycleEvents().sort()).toEqual(['prompt.submit', 'session.start'])

    // 假设本轮被取消未写入 afterCompact，但上下文里仍残留旧的召回消息（无匹配 nonce）与旧启动消息（旧 nonce）
    await h.emit('agent_end', {
      messages: [kiokuMsg(first.message), oldRecallMsg],
    })
    await h.inst.idle()

    // bootPending 仍应保持为真，下一轮必须补发 session.start
    requests = []
    const retry = await h.emit('before_agent_start', promptEvent('补发启动加载的一问'))
    expect(retry.message.content).toBe('<session.start>\n\n<prompt.submit>')
    expect(lifecycleEvents().sort()).toEqual(['prompt.submit', 'session.start'])
  })

  it('before_agent_start 最多 3 次重入按 (sessionId, prompt) 幂等返回，不重复发请求', async () => {
    const h = createHarness()
    await h.emit('session_start')
    await h.inst.idle()
    requests = []

    const r1 = await h.emit('before_agent_start', promptEvent('同一个问题'))
    const r2 = await h.emit('before_agent_start', promptEvent('同一个问题'))
    const r3 = await h.emit('before_agent_start', promptEvent('同一个问题'))
    expect(r2).toEqual(r1)
    expect(r3).toEqual(r1)
    expect(lifecycleRequests()).toHaveLength(2)

    // 落地后，下一轮再问同样文本视为新一轮，正常发 prompt.submit
    await h.emit('message_start', { message: kiokuMsg(r1.message) })
    await h.emit('agent_end', {
      messages: [
        userMsg('同一个问题', { id: 'u1', timestamp: clock + 1 }),
        kiokuMsg(r1.message),
        assistantMsg(['答复'], { id: 'a1', timestamp: clock + 2 }),
      ],
    })
    await h.inst.idle()
    requests = []
    const nextTurn = await h.emit('before_agent_start', promptEvent('同一个问题'))
    expect(nextTurn.message.content).toBe('<prompt.submit>')
    expect(lifecycleEvents()).toEqual(['prompt.submit'])
  })

  it('session.start 与 prompt.submit 均返回空内容时，本轮启动后才清 bootPending', async () => {
    lifecycleReply = () => ({
      status: 200,
      body: { hostOutput: { mode: 'return_value', value: { context: '' } } },
    })
    const h = createHarness()
    await h.emit('session_start')
    await h.inst.idle()
    requests = []

    expect(await h.emit('before_agent_start', promptEvent('问'))).toBeUndefined()
    expect(lifecycleEvents().sort()).toEqual(['prompt.submit', 'session.start'])

    // 未进入 message_start（被取消），换输入会重取 boot
    requests = []
    expect(await h.emit('before_agent_start', promptEvent('再问'))).toBeUndefined()
    expect(lifecycleEvents().sort()).toEqual(['prompt.submit', 'session.start'])

    // 真正启动后清除 bootPending
    await h.emit('message_start', { message: userMsg('再问', { id: 'u1' }) })
    requests = []
    expect(await h.emit('before_agent_start', promptEvent('第三问'))).toBeUndefined()
    expect(lifecycleEvents()).toEqual(['prompt.submit'])
  })

  it('忽略 reason !== prompt（如 revive）以及子代理的生命周期事件', async () => {
    const main = createHarness()
    await main.emit('session_start')
    await main.inst.idle()
    requests = []

    expect(await main.emit('before_agent_start', promptEvent('', 'revive'))).toBeUndefined()
    expect(lifecycleRequests()).toHaveLength(0)

    const sub = createHarness({
      agent: { kind: 'sub', id: '0-Sub', name: 'sub', depth: 0, parentId: 'Main' },
    })
    await sub.emit('session_start')
    await sub.inst.idle()
    requests = []
    expect(await sub.emit('before_agent_start', promptEvent('子代理任务'))).toBeUndefined()
    await sub.emit('agent_end', {
      messages: [userMsg('子代理任务', { id: 'su1' }), assistantMsg(['子回复'], { id: 'sa1' })],
    })
    await sub.emit('session_stop', { messages: [assistantMsg(['子回复'], { id: 'sa1' })] })
    expect(lifecycleRequests()).toHaveLength(0)
  })

  it('session_switch / session_clear / session_branch / session_tree / session_compact 均重设 bootPending', async () => {
    const h = createHarness()
    await h.emit('session_start')
    await h.inst.idle()

    for (const resetEvent of [
      'session_switch',
      'session_clear',
      'session_branch',
      'session_tree',
      'session_compact',
    ]) {
      const injected = await h.emit('before_agent_start', promptEvent(`before-${resetEvent}`))
      await h.emit('message_start', { message: kiokuMsg(injected.message) })

      requests = []
      await h.emit(resetEvent, {})
      const after = await h.emit('before_agent_start', promptEvent(`after-${resetEvent}`))
      expect(after.message.content).toBe('<session.start>\n\n<prompt.submit>')
      expect(lifecycleEvents().sort()).toEqual(['prompt.submit', 'session.start'])
    }
  })

  it('全量 agent_end.messages 按消息 ID / 时间戳增量去重，跳过 unfinished，且不受历史压缩移位影响', async () => {
    const h = createHarness()
    await h.emit('session_start')
    await h.inst.idle()

    // 第 1 轮：多段 willContinue + 一次 aborted 助手消息 + 最终回复
    const m1 = await h.emit('before_agent_start', promptEvent('第一问'))
    requests = []
    const u1 = userMsg('第一问', { id: 'u1', timestamp: clock + 1 })
    const k1 = kiokuMsg(m1.message)
    const a1Bad = assistantMsg(['半截失败'], {
      id: 'a1-bad',
      timestamp: clock + 2,
      stopReason: 'aborted',
    })
    const a1Part1 = assistantMsg(['第一段'], { id: 'a1-1', timestamp: clock + 3 })
    const a1Part2 = assistantMsg(['第二段', '第三段'], { id: 'a1-2', timestamp: clock + 4 })

    await h.emit('agent_end', { willContinue: true, messages: [u1, k1, a1Bad, a1Part1] })
    expect(lifecycleRequests()).toHaveLength(0)

    // 最终 settle 带全量历史消息，不应重复收 u1 / a1Part1
    await h.emit('agent_end', {
      willContinue: false,
      messages: [u1, k1, a1Bad, a1Part1, a1Part2],
    })
    await h.inst.idle()
    expect(lifecycleRequests().map((r) => r.body)).toEqual([
      {
        event: 'turn.end',
        sessionId: 's1',
        deviceKey: 'omp-dev',
        project: { dirName: basename(dir) },
        user: '第一问',
        reply: '第一段\n第二段\n第三段',
      },
    ])

    // 第 2 轮：模拟中途压缩移走 u1/a1Part1 但保留 a1Part2，只应上报新增的 u2/a2（按时间戳去重）
    clock += 10_000
    requests = []
    await h.emit('before_agent_start', promptEvent('第二问'))
    requests = []
    const u2 = userMsg('第二问', { timestamp: clock + 1 })
    const a2 = assistantMsg(['第二答'], { timestamp: clock + 2 })
    await h.emit('agent_end', { messages: [a1Part2, u2, a2] })
    await h.inst.idle()
    expect(lifecycleRequests().map((r) => r.body)).toEqual([
      {
        event: 'turn.end',
        sessionId: 's1',
        deviceKey: 'omp-dev',
        project: { dirName: basename(dir) },
        user: '第二问',
        reply: '第二答',
      },
    ])
  })

  it('长会话活跃消息数超过 seenMessages 上限时，按本轮 startedAt 过滤掉被淘汰的早期历史消息', async () => {
    const h = createHarness({ seenMessagesLimit: 4 })
    await h.emit('session_start')
    await h.inst.idle()

    const history = []
    for (let i = 1; i <= 6; i++) {
      clock += 10_000
      const prompt = `旧问-${i}`
      const reply = `旧答-${i}`
      const injected = await h.emit('before_agent_start', promptEvent(prompt))
      if (injected?.message) await h.emit('message_start', { message: kiokuMsg(injected.message) })
      history.push(
        userMsg(prompt, { id: `hu-${i}`, timestamp: clock + 1 }),
        assistantMsg([reply], { id: `ha-${i}`, timestamp: clock + 2 }),
      )
      await h.emit('agent_end', { messages: [...history] })
      await h.inst.idle()
    }

    // 此时最早的 hu-1 / ha-1 等早已从容量为 4 的 seenMessages 中淘汰；第 7 轮仍必须只上报第 7 轮内容
    clock += 10_000
    requests = []
    await h.emit('before_agent_start', promptEvent('最新一问'))
    requests = []
    history.push(
      userMsg('最新一问', { id: 'hu-7', timestamp: clock + 1 }),
      assistantMsg(['最新一答'], { id: 'ha-7', timestamp: clock + 2 }),
    )
    await h.emit('agent_end', { messages: [...history] })
    await h.inst.idle()

    expect(lifecycleRequests().map((r) => r.body)).toEqual([
      {
        event: 'turn.end',
        sessionId: 's1',
        deviceKey: 'omp-dev',
        project: { dirName: basename(dir) },
        user: '最新一问',
        reply: '最新一答',
      },
    ])
  })

  it('恢复已有分支会话时，历史消息预先计入去重集合，首轮不上报旧对话', async () => {
    const oldU = userMsg('昨天的问', { id: 'old-u', timestamp: clock - 60_000 })
    const oldA = assistantMsg(['昨天的答'], { id: 'old-a', timestamp: clock - 59_000 })
    const h = createHarness({
      branch: [
        { type: 'message', message: oldU },
        { type: 'message', message: oldA },
      ],
    })
    await h.emit('session_start')
    await h.inst.idle()

    const injected = await h.emit('before_agent_start', promptEvent('今天的问'))
    await h.emit('message_start', { message: kiokuMsg(injected.message) })
    requests = []

    const newU = userMsg('今天的问', { id: 'new-u', timestamp: clock + 10 })
    const newA = assistantMsg(['今天的答'], { id: 'new-a', timestamp: clock + 20 })
    await h.emit('agent_end', { messages: [oldU, oldA, newU, newA] })
    await h.inst.idle()
    expect(lifecycleRequests().map((r) => r.body)).toEqual([
      {
        event: 'turn.end',
        sessionId: 's1',
        deviceKey: 'omp-dev',
        project: { dirName: basename(dir) },
        user: '今天的问',
        reply: '今天的答',
      },
    ])
  })

  it('排队输入触发新 before_agent_start 时，先上报上一轮已攒回复再开启新一轮', async () => {
    const h = createHarness()
    await h.emit('session_start')
    await h.inst.idle()

    const first = await h.emit('before_agent_start', promptEvent('第一轮'))
    await h.emit('message_start', { message: kiokuMsg(first.message) })
    const u1 = userMsg('第一轮', { id: 'qu1', timestamp: clock + 1 })
    const a1 = assistantMsg(['第一轮答'], { id: 'qa1', timestamp: clock + 2 })
    await h.emit('message_end', { message: u1 })
    await h.emit('message_end', { message: a1 })

    clock += 10_000
    requests = []
    await h.emit('before_agent_start', promptEvent('排队的第二轮'))
    await h.inst.idle()
    expect(lifecycleRequests().find((r) => r.body.event === 'turn.end').body).toMatchObject({
      user: '第一轮',
      reply: '第一轮答',
    })

    requests = []
    const u2 = userMsg('排队的第二轮', { id: 'qu2', timestamp: clock + 1 })
    const a2 = assistantMsg(['第二轮答'], { id: 'qa2', timestamp: clock + 2 })
    await h.emit('agent_end', { messages: [u1, a1, u2, a2] })
    await h.inst.idle()
    expect(lifecycleRequests().map((r) => r.body)).toEqual([
      {
        event: 'turn.end',
        sessionId: 's1',
        deviceKey: 'omp-dev',
        project: { dirName: basename(dir) },
        user: '排队的第二轮',
        reply: '第二轮答',
      },
    ])
  })

  it('/loop 迭代期间跳过 turn.end 上报，退出 loop 后恢复正常上报', async () => {
    const h = createHarness({ loopStatus: 'active' })
    await h.emit('session_start')
    await h.inst.idle()

    const injected = await h.emit('before_agent_start', promptEvent('循环任务'))
    await h.emit('message_start', { message: kiokuMsg(injected.message) })
    requests = []
    await h.emit('agent_end', {
      messages: [
        userMsg('循环任务', { id: 'lu1', timestamp: clock + 1 }),
        assistantMsg(['循环答'], { id: 'la1', timestamp: clock + 2 }),
      ],
    })
    await h.inst.idle()
    expect(lifecycleRequests()).toHaveLength(0)

    clock += 10_000
    h.setLoopStatus('inactive')
    await h.emit('before_agent_start', promptEvent('普通问答'))
    requests = []
    await h.emit('agent_end', {
      messages: [
        userMsg('普通问答', { id: 'lu2', timestamp: clock + 1 }),
        assistantMsg(['普通答'], { id: 'la2', timestamp: clock + 2 }),
      ],
    })
    await h.inst.idle()
    expect(lifecycleEvents()).toEqual(['turn.end'])
  })

  it('print / json 无头模式在 session_stop 同步送出 turn.end，随后的 agent_end 严格去重不双发', async () => {
    for (const mode of ['print', 'json']) {
      requests = []
      const h = createHarness({ mode, hasUI: false })
      await h.emit('session_start')
      await h.inst.idle()

      const injected = await h.emit('before_agent_start', promptEvent('一次性任务'))
      await h.emit('message_start', { message: kiokuMsg(injected.message) })
      requests = []

      const msgs = [
        userMsg('一次性任务', { id: `${mode}-u1`, timestamp: clock + 1 }),
        assistantMsg(['一次性结果'], { id: `${mode}-a1`, timestamp: clock + 2 }),
      ]
      await h.emit('session_stop', { messages: msgs })
      // session_stop 返回时 turn.end 已送达
      expect(lifecycleEvents()).toEqual(['turn.end'])

      // 紧接着 agent_end 不应双发
      await h.emit('agent_end', { messages: msgs })
      await h.inst.idle()
      expect(lifecycleEvents()).toEqual(['turn.end'])
    }
  })

  it('session_shutdown 在正常时等待上报完成，超时时按 1800ms 上限及时返回', async () => {
    let release
    const gate = new Promise((resolve) => (release = resolve))
    const h = createHarness({ shutdownTimeoutMs: 60 })
    await h.emit('session_start')
    await h.inst.idle()

    const injected = await h.emit('before_agent_start', promptEvent('问'))
    await h.emit('message_start', { message: kiokuMsg(injected.message) })
    lifecycleReply = (event) => ({ ...defaultLifecycle(event), wait: gate })
    await h.emit('agent_end', {
      messages: [
        userMsg('问', { id: 'su1', timestamp: clock + 1 }),
        assistantMsg(['答'], { id: 'sa1', timestamp: clock + 2 }),
      ],
    })

    const started = Date.now()
    await h.emit('session_shutdown')
    const elapsed = Date.now() - started
    expect(elapsed).toBeGreaterThanOrEqual(45)
    expect(elapsed).toBeLessThan(1_000)

    release()
    await h.inst.idle()
  })

  it('失败 fail-open、60 秒退避、去重提示、无 UI 写 stderr、3xx 重定向停用且透传 Accept-Language', async () => {
    const h = createHarness({
      hasUI: true,
      customEnv: { ...env, KIOKU_LANG: 'en' },
    })
    await h.emit('session_start')
    await h.inst.idle()
    requests = []

    lifecycleReply = (event) => (event === 'turn.end' ? defaultLifecycle(event) : { status: 500 })
    expect(await h.emit('before_agent_start', promptEvent('问'))).toBeUndefined()
    expect(h.notices).toHaveLength(1)
    expect(h.notices[0][0]).toBe('info')
    expect(h.notices[0][1]).not.toContain(KEY)
    expect(logs).toEqual([])
    expect(lifecycleRequests()[0].headers['accept-language']).toBe('en')

    // 召回失败不影响本轮结束时上报
    await h.emit('agent_end', {
      messages: [userMsg('问', { id: 'eu1' }), assistantMsg(['答'], { id: 'ea1' })],
    })
    await h.inst.idle()
    expect(lifecycleRequests().find((r) => r.body.event === 'turn.end').body).toMatchObject({
      user: '问',
      reply: '答',
    })

    // 60s 内退避不发召回
    lifecycleReply = defaultLifecycle
    requests = []
    clock += 59_000
    expect(await h.emit('before_agent_start', promptEvent('退避期内'))).toBeUndefined()
    expect(lifecycleRequests()).toHaveLength(0)

    // 超过 60s 后恢复并补上未落地的 boot
    clock += 2_000
    const recovered = await h.emit('before_agent_start', promptEvent('恢复后'))
    expect(recovered.message.content).toBe('<session.start>\n\n<prompt.submit>')

    // 无 UI 模式下重定向写入 stderr 并停用后续生命周期请求
    const headless = createHarness({ hasUI: false, mode: 'print' })
    await headless.emit('session_start')
    await headless.inst.idle()
    requests = []
    lifecycleReply = () => ({
      status: 302,
      headers: { location: 'https://other.example.com/v1/lifecycle/event' },
    })
    expect(await headless.emit('before_agent_start', promptEvent('重定向'))).toBeUndefined()
    expect(logs.length).toBeGreaterThanOrEqual(1)
    expect(logs.join('\n')).not.toContain(KEY)
    requests = []
    expect(await headless.emit('before_agent_start', promptEvent('停用后'))).toBeUndefined()
    expect(lifecycleRequests()).toHaveLength(0)
  })

  it('缺少配置文件或配置损坏时在 session_start 提示一次且不阻塞对话', async () => {
    rmSync(join(dir, 'kioku', 'omp.json'))
    const missing = createHarness({ hasUI: true })
    await missing.emit('session_start')
    expect(missing.notices).toHaveLength(1)
    expect(missing.notices[0][0]).toBe('warning')
    expect(await missing.emit('before_agent_start', promptEvent('无配置'))).toBeUndefined()
    expect(requests).toHaveLength(0)

    writeProfileFile('{invalid json')
    const broken = createHarness({ hasUI: false })
    await broken.emit('session_start')
    expect(logs).toHaveLength(1)
    expect(await broken.emit('before_agent_start', promptEvent('损坏配置'))).toBeUndefined()
    expect(requests).toHaveLength(0)
  })

  it('语言偏好变化时按新语言重新拉取工具清单并更新 omp-tools.json 中的 locale', async () => {
    const sharedTools = new Map()
    const zh = createHarness({
      sharedTools,
      customEnv: { ...env, KIOKU_LANG: 'zh-CN' },
    })
    await zh.emit('session_start')
    await zh.inst.idle()
    expect(JSON.parse(readFileSync(join(dir, 'kioku', 'omp-tools.json'), 'utf8')).locale).toBe(
      'zh-CN',
    )
    expect(mcpRequests().filter((r) => r.body.method === 'tools/list')).toHaveLength(1)

    requests = []
    const en = createHarness({
      sharedTools,
      customEnv: { ...env, KIOKU_LANG: 'en' },
    })
    await en.emit('session_start')
    await en.inst.idle()
    const listReqs = mcpRequests().filter((r) => r.body.method === 'tools/list')
    expect(listReqs).toHaveLength(1)
    expect(listReqs[0].headers['accept-language']).toBe('en')
    expect(JSON.parse(readFileSync(join(dir, 'kioku', 'omp-tools.json'), 'utf8')).locale).toBe('en')
  })

  it('同实例会话内切换 config.json 语言可实时生效，且慢返回的旧语言刷新不会覆写新语言缓存', async () => {
    writeFileSync(join(dir, 'kioku', 'config.json'), JSON.stringify({ locale: 'zh-CN' }))
    let releaseSlowZh
    const slowZhGate = new Promise((resolve) => {
      releaseSlowZh = resolve
    })
    let zhHits = 0
    mcpReply = (method, _body, headers) => {
      if (method !== 'tools/list') return defaultMcp(method, {})
      if (headers?.['accept-language'] === 'zh-CN') {
        zhHits += 1
        return { ...defaultMcp(method, {}), wait: slowZhGate }
      }
      return defaultMcp(method, {})
    }

    const h = createHarness({ customEnv: { KIOKU_CONFIG_DIR: join(dir, 'kioku') } })
    await h.emit('session_start')
    // 旧语言（zh-CN）仍在途时切到 en 并开启新会话
    writeFileSync(join(dir, 'kioku', 'config.json'), JSON.stringify({ locale: 'en' }))
    await h.emit('session_start')

    // 先等待 en 刷新落盘，再放行慢返回的 zh-CN 刷新
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(JSON.parse(readFileSync(join(dir, 'kioku', 'omp-tools.json'), 'utf8')).locale).toBe('en')
    releaseSlowZh()
    await h.inst.idle()

    expect(zhHits).toBe(1)
    expect(JSON.parse(readFileSync(join(dir, 'kioku', 'omp-tools.json'), 'utf8')).locale).toBe('en')
  })
})
