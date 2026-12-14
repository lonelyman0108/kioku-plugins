import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { createKioku, localRun, localTools, TOOL_NAMES, turnOf } from '../kioku.js'
import { keyHashOf } from '../lib/mcp.mjs'

const KEY = 'kioku_test_key'
const here = dirname(fileURLToPath(import.meta.url))
const TOOLS = [
  { name: 'kioku_search', description: '搜索记忆', inputSchema: { type: 'object' } },
  { name: 'kioku_get', description: '读一条记忆', inputSchema: { type: 'object' } },
  { name: 'kioku_future', description: '清单里没声明的', inputSchema: { type: 'object' } },
]

// 一个假的 Kioku：生命周期端点与 MCP 端点，记下收到的请求
let server
let base
let requests = []
let lifecycle
let mcp
beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => (raw += chunk))
    req.on('end', async () => {
      const body = JSON.parse(raw)
      requests.push({ url: req.url, headers: req.headers, body })
      const {
        status = 200,
        body: out,
        headers = {},
        wait,
      } = req.url === '/v1/mcp' ? mcp(body) : lifecycle(body.event)
      if (wait) await wait
      res.writeHead(status, { 'content-type': 'application/json', ...headers })
      res.end(JSON.stringify(out ?? {}))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
afterAll(() => new Promise((resolve) => server.close(resolve)))

const contexts = (event) => ({
  body: {
    hostOutput:
      event === 'turn.end'
        ? { mode: 'none', value: null }
        : { mode: 'return_value', value: { context: `<${event}>` } },
  },
})

let dir
let env
let clock
// 这个用例建的插件：结束时等它们后台的事做完，再删临时目录
let instances
beforeEach(() => {
  requests = []
  instances = []
  clock = 1_000_000
  lifecycle = contexts
  mcp = (body) =>
    body.method === 'tools/list'
      ? { body: { jsonrpc: '2.0', id: 1, result: { tools: TOOLS } } }
      : {
          body: {
            jsonrpc: '2.0',
            id: 1,
            result: { content: [{ type: 'text', text: `结果 ${body.params.name}` }] },
          },
        }
  dir = mkdtempSync(join(tmpdir(), 'kioku-openclaw-'))
  mkdirSync(join(dir, 'kioku'))
  env = { KIOKU_CONFIG_DIR: join(dir, 'kioku'), KIOKU_DEVICE_KEY: 'openclaw-dev' }
  profile({ serverUrl: `${base}/`, apiKey: KEY })
})
afterEach(async () => {
  await Promise.all(instances.map((kioku) => kioku.idle()))
  rmSync(dir, { recursive: true, force: true })
})

function profile(value) {
  writeFileSync(join(dir, 'kioku', 'openclaw.json'), JSON.stringify(value))
}
const cacheFile = () => join(dir, 'kioku', 'openclaw-tools.json')

// 假的 OpenClaw：记下登记的钩子、工具工厂与日志
function start() {
  const handlers = {}
  const warnings = []
  const api = {
    logger: { warn: (text) => warnings.push(text) },
    registered: { memory: 0, factory: null, options: null },
    on: (name, handler) => (handlers[name] = handler),
    registerMemoryCapability: () => (api.registered.memory += 1),
    registerTool: (factory, options) => {
      api.registered.factory = factory
      api.registered.options = options
    },
  }
  const kioku = createKioku({ env, now: () => clock })
  instances.push(kioku)
  kioku.register(api)
  return { api, kioku, warnings, emit: (name, event, ctx) => handlers[name](event, ctx) }
}
// 取工具清单不挡着别的、也不在登记时取：问一次工具把它带起来，等它落定
const MAIN = { sessionKey: 'agent:main:main' }
async function settled(kioku) {
  kioku.toolsFor(MAIN)
  await kioku.idle()
}
// 本机一次性运行、经网关的命令行、外部渠道的上下文，都照实测到的样子写
const cli = (extra = {}) => ({
  runId: 'r1',
  sessionId: 's1',
  sessionKey: 'agent:main:main',
  trigger: 'user',
  ...extra,
})
const gateway = (extra = {}) =>
  cli({
    messageProvider: 'webchat',
    channel: 'webchat',
    channelId: 'webchat',
    chatId: 'webchat',
    senderId: undefined,
    ...extra,
  })
const telegram = (extra = {}) =>
  gateway({
    messageProvider: 'telegram',
    channel: 'telegram',
    channelId: '42',
    chatId: '42',
    senderId: '7',
    ...extra,
  })
const assistant = (text, stopReason = 'stop') => ({
  role: 'assistant',
  stopReason,
  content: [
    { type: 'thinking', thinking: '想' },
    { type: 'text', text },
  ],
})
const user = (text) => ({ role: 'user', content: [{ type: 'text', text }] })
const events = () =>
  requests
    .filter((r) => r.url === '/v1/lifecycle/event')
    .map((r) => r.body.event)
    .sort()
const bodyOf = (event) => requests.find((r) => r.body.event === event)?.body

describe('只认本机入口', () => {
  it('本机运行与经网关的内部通道算；外部渠道、带发送者的、不是用户触发的、子 agent 与定时任务都不算', () => {
    expect(localRun(cli())).toBe(true)
    expect(localRun(gateway())).toBe(true)
    expect(localRun(gateway({ sessionKey: 'agent:main:openai-user:u1' }))).toBe(true)
    expect(localRun(telegram())).toBe(false)
    // 网关的 HTTP 接口可以自报通道，只有一项不是内部通道也不算
    for (const field of ['messageProvider', 'channel', 'channelId', 'chatId']) {
      expect(localRun(gateway({ [field]: 'telegram' }))).toBe(false)
    }
    expect(localRun(gateway({ senderId: '7' }))).toBe(false)
    expect(localRun(gateway({ senderId: '' }))).toBe(true)
    expect(localRun(cli({ trigger: 'heartbeat' }))).toBe(false)
    expect(localRun(cli({ trigger: undefined }))).toBe(false)
    expect(localRun(cli({ sessionKey: 'agent:main:subagent:x' }))).toBe(false)
    expect(localRun(cli({ sessionKey: 'agent:main:cron:nightly' }))).toBe(false)
    expect(localRun(cli({ sessionKey: undefined }))).toBe(false)
    expect(localRun(undefined)).toBe(false)
  })

  it('工具按同一个规则给', () => {
    const ctx = { sessionKey: 'agent:main:main' }
    expect(localTools(ctx)).toBe(true)
    expect(
      localTools({ ...ctx, messageChannel: 'webchat', deliveryContext: { channel: 'webchat' } }),
    ).toBe(true)
    expect(localTools({ ...ctx, messageChannel: 'telegram' })).toBe(false)
    expect(localTools({ ...ctx, deliveryContext: { channel: 'telegram', to: '42' } })).toBe(false)
    expect(localTools({ ...ctx, requesterSenderId: '7' })).toBe(false)
    expect(localTools({ ...ctx, requesterSenderId: '' })).toBe(true)
    expect(localTools({ sessionKey: 'agent:main:subagent:x' })).toBe(false)
    expect(localTools({})).toBe(false)
    expect(localTools(undefined)).toBe(false)
  })
})

describe('OpenClaw 插件：注入与上报', () => {
  it('登记记忆能力、两个钩子与工具工厂，登记时不读文件、不发请求；工具名和清单文件里声明的一致', async () => {
    const { api } = start()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(requests).toEqual([])
    expect(api.registered.memory).toBe(1)
    expect(api.registered.options).toEqual({ names: TOOL_NAMES })
    const manifest = JSON.parse(readFileSync(join(here, '..', 'openclaw.plugin.json'), 'utf8'))
    expect(manifest.contracts.tools).toEqual(TOOL_NAMES)
    expect(TOOL_NAMES).toEqual([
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
    ])
    expect(manifest.kind).toBe('memory')
  })

  it('第一轮：启动加载放系统提示前面，召回放输入前面；之后每一轮都带着记下的启动加载，只重新召回', async () => {
    const { emit } = start()
    const first = await emit('before_prompt_build', { prompt: ' 你好 ' }, cli())
    expect(first).toEqual({
      prependSystemContext: '<session.start>',
      prependContext: '<prompt.submit>',
    })
    expect(events()).toEqual(['prompt.submit', 'session.start'])
    expect(bodyOf('prompt.submit')).toMatchObject({ sessionId: 's1', prompt: '你好' })
    expect(requests[0].headers.authorization).toBe(`Bearer ${KEY}`)
    requests = []
    const second = await emit('before_prompt_build', { prompt: '再来' }, cli({ runId: 'r2' }))
    expect(second).toEqual({
      prependSystemContext: '<session.start>',
      prependContext: '<prompt.submit>',
    })
    expect(events()).toEqual(['prompt.submit'])
  })

  it('另一个会话各取各的启动加载；过了时限重新取', async () => {
    const { emit } = start()
    await emit('before_prompt_build', { prompt: '甲' }, cli())
    await emit('before_prompt_build', { prompt: '乙' }, cli({ sessionId: 's2', runId: 'r2' }))
    expect(events().filter((e) => e === 'session.start')).toHaveLength(2)
    requests = []
    clock += 61 * 60_000
    await emit('before_prompt_build', { prompt: '丙' }, cli({ runId: 'r3' }))
    expect(events()).toEqual(['prompt.submit', 'session.start'])
  })

  it('外部渠道来的运行：不发请求、不注入、结束时不上报', async () => {
    const { emit, kioku } = start()
    await settled(kioku)
    requests = []
    expect(await emit('before_prompt_build', { prompt: '你好' }, telegram())).toBeUndefined()
    await emit(
      'agent_end',
      { success: true, messages: [user('你好'), assistant('好')] },
      telegram(),
    )
    expect(requests).toEqual([])
  })

  it('一轮结束：上报这一轮的输入与最后一条用户消息之后的回复', async () => {
    const { emit } = start()
    await emit('before_prompt_build', { prompt: '今天做什么' }, gateway())
    const messages = [
      user('上一轮'),
      assistant('上一轮的回复'),
      user('今天做什么'),
      assistant('先查一下'),
      { role: 'toolResult', content: [{ type: 'text', text: '工具结果' }] },
      assistant('写到一半', 'error'),
      assistant('做甲'),
    ]
    await emit('agent_end', { success: true, messages }, gateway())
    expect(bodyOf('turn.end')).toEqual({
      event: 'turn.end',
      deviceKey: 'openclaw-dev',
      project: expect.objectContaining({ dirName: expect.any(String) }),
      sessionId: 's1',
      user: '今天做什么',
      reply: '先查一下\n做甲',
    })
    expect(bodyOf('session.start').project).toMatchObject({ dirName: expect.any(String) })
    expect(bodyOf('prompt.submit').project).toMatchObject({ dirName: expect.any(String) })
    // 同一次运行不报第二遍
    requests = []
    await emit('agent_end', { success: true, messages }, gateway())
    expect(requests).toEqual([])
  })

  it('运行中排进来的用户消息与它之前的回复都算这一轮的', async () => {
    const { emit } = start()
    const history = [user('上一轮'), assistant('上一轮的回复')]
    await emit('before_prompt_build', { prompt: '甲', messages: history }, cli())
    const messages = [...history, user('甲'), assistant('答甲'), user('乙'), assistant('答乙')]
    await emit('agent_end', { success: true, messages }, cli())
    expect(bodyOf('turn.end')).toMatchObject({ user: '甲\n乙', reply: '答甲\n答乙' })
  })

  it('上报失败不拦之后的召回', async () => {
    const { emit } = start()
    await emit('before_prompt_build', { prompt: '甲' }, cli())
    lifecycle = (event) => (event === 'turn.end' ? { status: 500 } : contexts(event))
    await emit('agent_end', { success: true, messages: [user('甲'), assistant('好')] }, cli())
    requests = []
    expect(await emit('before_prompt_build', { prompt: '乙' }, cli({ runId: 'r2' }))).toMatchObject(
      { prependContext: '<prompt.submit>' },
    )
  })

  it('服务地址返回跳转：说明怎么改，过一分钟照样再试，不是从此停用', async () => {
    const { emit, warnings } = start()
    lifecycle = () => ({ status: 302, headers: { location: 'https://other.example.com/login' } })
    expect(await emit('before_prompt_build', { prompt: '甲' }, cli())).toBeUndefined()
    expect(warnings.join('\n')).toContain('跳转')
    lifecycle = contexts
    clock += 61_000
    expect(await emit('before_prompt_build', { prompt: '乙' }, cli({ runId: 'r2' }))).toMatchObject(
      { prependSystemContext: '<session.start>', prependContext: '<prompt.submit>' },
    )
  })

  it('网关开着时换了访问密钥：过一分钟用上新的，启动加载重新取', async () => {
    const { emit } = start()
    await emit('before_prompt_build', { prompt: '甲' }, cli())
    profile({ serverUrl: base, apiKey: 'kioku_new_key' })
    clock += 61_000
    requests = []
    await emit('before_prompt_build', { prompt: '乙' }, cli({ runId: 'r2' }))
    expect(events()).toEqual(['prompt.submit', 'session.start'])
    expect(requests.every((r) => r.headers.authorization === 'Bearer kioku_new_key')).toBe(true)
  })

  it('没成功的、没有回复的、没经过输入钩子的运行不上报', async () => {
    const { emit } = start()
    await emit('before_prompt_build', { prompt: '甲' }, cli())
    await emit('agent_end', { success: false, messages: [user('甲'), assistant('半句')] }, cli())
    await emit('before_prompt_build', { prompt: '乙' }, cli({ runId: 'r2' }))
    await emit('agent_end', { success: true, messages: [user('乙')] }, cli({ runId: 'r2' }))
    await emit(
      'agent_end',
      { success: true, messages: [user('丙'), assistant('好')] },
      cli({ runId: 'r9' }),
    )
    expect(events()).not.toContain('turn.end')
  })

  it('服务端出错：不挡这一轮，日志里说一次，一分钟之内不再发请求、照旧给记下的启动加载', async () => {
    const { emit, warnings } = start()
    await emit('before_prompt_build', { prompt: '甲' }, cli())
    lifecycle = () => ({ status: 500 })
    requests = []
    expect(await emit('before_prompt_build', { prompt: '乙' }, cli({ runId: 'r2' }))).toEqual({
      prependSystemContext: '<session.start>',
    })
    expect(events()).toEqual(['prompt.submit'])
    requests = []
    expect(await emit('before_prompt_build', { prompt: '丙' }, cli({ runId: 'r3' }))).toEqual({
      prependSystemContext: '<session.start>',
    })
    expect(events()).toEqual([])
    expect(warnings.filter((text) => text.includes('没有生效'))).toHaveLength(1)
    expect(warnings.join('\n')).not.toContain(KEY)
    clock += 61_000
    await emit('before_prompt_build', { prompt: '丁' }, cli({ runId: 'r4' }))
    expect(events()).toEqual(['prompt.submit'])
  })

  it('没有配置：不发请求，日志里说一次怎么配；中途配好了，过一分钟就认到', async () => {
    rmSync(join(dir, 'kioku', 'openclaw.json'))
    const { emit, warnings } = start()
    expect(await emit('before_prompt_build', { prompt: '甲' }, cli())).toBeUndefined()
    expect(await emit('before_prompt_build', { prompt: '乙' }, cli())).toBeUndefined()
    expect(requests).toEqual([])
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('kioku setup openclaw')
    profile({ serverUrl: base, apiKey: KEY })
    clock += 61_000
    expect(await emit('before_prompt_build', { prompt: '丙' }, cli())).toMatchObject({
      prependContext: '<prompt.submit>',
    })
  })

  it('钩子里出了意料之外的错也不抛给 OpenClaw，日志里说一次', async () => {
    const { emit, warnings } = start()
    const broken = {
      get trigger() {
        throw new TypeError('boom')
      },
    }
    await expect(emit('before_prompt_build', { prompt: '甲' }, broken)).resolves.toBeUndefined()
    await expect(emit('before_prompt_build', { prompt: '乙' }, broken)).resolves.toBeUndefined()
    expect(warnings).toEqual(['Kioku 的插件出错了（TypeError），这一轮没有生效'])
  })
})

describe('OpenClaw 插件：工具', () => {
  it('取到清单后只给清单文件里声明过的工具，并留一份在本机；外部渠道的运行不给', async () => {
    // 清单回来得慢一些也一样：等的是后台取完、写回本机，不是等一会儿
    const list = mcp
    mcp = (body) => ({ ...list(body), wait: new Promise((resolve) => setTimeout(resolve, 100)) })
    const { api, kioku } = start()
    await settled(kioku)
    const tools = api.registered.factory({ sessionKey: 'agent:main:main' })
    expect(tools.map((tool) => tool.name)).toEqual(['kioku_search', 'kioku_get'])
    expect(tools[0]).toMatchObject({ description: '搜索记忆', parameters: { type: 'object' } })
    expect(JSON.parse(readFileSync(cacheFile(), 'utf8'))).toEqual({
      url: base,
      keyHash: expect.stringMatching(/^[a-f0-9]{12}$/),
      locale: 'zh-CN',
      at: clock,
      tools: TOOLS,
    })
    expect(
      api.registered.factory({ sessionKey: 'agent:main:main', messageChannel: 'telegram' }),
    ).toBeNull()
  })

  it('本机留的清单在登记时当场可用，不等请求；取不到新的就沿用，别的地址留下的不用', async () => {
    mcp = () => ({ status: 500 })
    writeFileSync(
      cacheFile(),
      JSON.stringify({ url: base, keyHash: keyHashOf(KEY), tools: TOOLS.slice(0, 1) }),
    )
    const first = start()
    expect(first.api.registered.factory({ sessionKey: 'agent:main:main' })).toHaveLength(1)
    await settled(first.kioku)
    expect(requests.map((r) => r.body.method)).toEqual(['tools/list'])
    expect(first.api.registered.factory({ sessionKey: 'agent:main:main' })).toHaveLength(1)

    writeFileSync(
      cacheFile(),
      JSON.stringify({ url: 'https://other.example.com', keyHash: keyHashOf(KEY), tools: TOOLS }),
    )
    const second = start()
    await settled(second.kioku)
    expect(second.api.registered.factory({ sessionKey: 'agent:main:main' })).toBeNull()
  })

  it('冷启动同步使用本机有效清单并后台静默核对一次，核对后未过 TTL 不重复取；语言变更或过时限时再刷新', async () => {
    writeFileSync(
      cacheFile(),
      JSON.stringify({
        url: base,
        keyHash: keyHashOf(KEY),
        locale: 'zh-CN',
        at: clock - 60_000,
        tools: TOOLS.slice(0, 1),
      }),
    )
    const { api, kioku, emit } = start()
    // 0ms 同步注册本机缓存工具，不等网络
    expect(api.registered.factory({ sessionKey: 'agent:main:main' })).toHaveLength(1)
    // 冷启动后台静默核对一次服务端最新清单
    await settled(kioku)
    expect(requests.map((r) => r.body.method)).toEqual(['tools/list'])
    expect(api.registered.factory({ sessionKey: 'agent:main:main' })).toHaveLength(2)

    // 核对完成后在 TTL 内不再重复拉取 tools/list
    requests = []
    await emit('before_prompt_build', { prompt: '甲' }, cli())
    await settled(kioku)
    expect(requests.map((r) => r.body.method ?? r.body.event)).not.toContain('tools/list')

    // 超过 1 小时 TTL 后重新刷新
    clock += 61 * 60_000
    await emit('before_prompt_build', { prompt: '乙' }, cli({ runId: 'r2' }))
    await settled(kioku)
    expect(requests.map((r) => r.body.method ?? r.body.event)).toContain('tools/list')
    expect(api.registered.factory({ sessionKey: 'agent:main:main' })).toHaveLength(2)

    // 语言从 zh-CN 切到 en 时：缓存未过 TTL 但语言不匹配，仍同步可用并在后台按新语言刷新缓存
    requests = []
    writeFileSync(
      cacheFile(),
      JSON.stringify({
        url: base,
        keyHash: keyHashOf(KEY),
        locale: 'zh-CN',
        at: clock - 1_000,
        tools: TOOLS.slice(0, 1),
      }),
    )
    env = { ...env, KIOKU_LANG: 'en' }
    const switched = start()
    expect(switched.api.registered.factory({ sessionKey: 'agent:main:main' })).toHaveLength(1)
    await settled(switched.kioku)
    expect(requests.map((r) => r.body.method)).toEqual(['tools/list'])
    expect(requests[0].headers['accept-language']).toBe('en')
    expect(JSON.parse(readFileSync(cacheFile(), 'utf8')).locale).toBe('en')
    expect(switched.api.registered.factory({ sessionKey: 'agent:main:main' })).toHaveLength(2)
  })

  it('工具被服务端拒收（isError 响应或抛错）时触发清单自愈刷新，并遵守 30 秒冷却', async () => {
    const withCred = [
      TOOLS[0],
      { name: 'kioku_list_credentials', description: '列凭据', inputSchema: { type: 'object' } },
      { name: 'kioku_reveal_credential', description: '读凭据', inputSchema: { type: 'object' } },
    ]
    let serverTools = withCred
    mcp = (body) =>
      body.method === 'tools/list'
        ? { body: { jsonrpc: '2.0', id: 1, result: { tools: serverTools } } }
        : {
            body: {
              jsonrpc: '2.0',
              id: 1,
              result: {
                isError: true,
                content: [
                  {
                    type: 'text',
                    text: 'MCP error -32602: Tool kioku_reveal_credential not found',
                  },
                ],
              },
            },
          }
    const { api, kioku, emit } = start()
    await settled(kioku)
    await emit('before_prompt_build', { prompt: '查凭据' }, cli())
    const initialTools = api.registered.factory(MAIN)
    expect(initialTools.map((t) => t.name)).toContain('kioku_reveal_credential')
    const revealTool = initialTools.find((t) => t.name === 'kioku_reveal_credential')
    const listTool = initialTools.find((t) => t.name === 'kioku_list_credentials')

    // 场景 1：服务端停用凭据，tools/call 返回 isError 文本 -> 触发后台自愈刷新并移除失效工具
    serverTools = [TOOLS[0], withCred[1]]
    requests = []
    const res1 = await revealTool.execute('call-heal-1', {})
    expect(res1.isError).toBe(true)
    await kioku.idle()
    expect(requests.filter((r) => r.body.method === 'tools/list')).toHaveLength(1)
    expect(api.registered.factory(MAIN).map((t) => t.name)).toEqual([
      'kioku_search',
      'kioku_list_credentials',
    ])

    // 场景 2：已移除的旧工具闭包直接本地短路不再发网络请求；仍在清单内的工具在 30 秒冷却期内遇拒收不重复拉取 tools/list
    clock += 10_000
    requests = []
    const blockedStale = await revealTool.execute('call-heal-2a', {})
    expect(blockedStale.isError).toBe(true)
    expect(requests).toEqual([])
    await listTool.execute('call-heal-2b', {})
    await kioku.idle()
    expect(requests.filter((r) => r.body.method === 'tools/list')).toHaveLength(0)

    // 场景 3：超过 30 秒冷却后，JSON-RPC error 抛错同样触发自愈刷新并同步本机缓存
    clock += 31_000
    serverTools = [TOOLS[0]]
    mcp = (body) =>
      body.method === 'tools/list'
        ? { body: { jsonrpc: '2.0', id: 1, result: { tools: serverTools } } }
        : {
            body: {
              jsonrpc: '2.0',
              id: 1,
              error: { code: -32602, message: 'Tool kioku_list_credentials disabled' },
            },
          }
    requests = []
    const res3 = await listTool.execute('call-heal-3', {})
    expect(res3.isError).toBe(true)
    await kioku.idle()
    expect(requests.filter((r) => r.body.method === 'tools/list')).toHaveLength(1)
    expect(api.registered.factory(MAIN).map((t) => t.name)).toEqual(['kioku_search'])
    expect(JSON.parse(readFileSync(cacheFile(), 'utf8')).tools.map((t) => t.name)).toEqual([
      'kioku_search',
    ])

    // 场景 4：listTools 失败进入 60 秒退避窗后，即使超过 30 秒冷却也不绕过退避窗
    const searchTool = api.registered.factory(MAIN).find((t) => t.name === 'kioku_search')
    clock += 31_000
    mcp = (body) =>
      body.method === 'tools/list'
        ? { status: 500 }
        : {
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
    await searchTool.execute('call-heal-4a', {})
    await kioku.idle()
    expect(requests.filter((r) => r.body.method === 'tools/list')).toHaveLength(1)

    clock += 31_000
    requests = []
    await searchTool.execute('call-heal-4b', {})
    await kioku.idle()
    expect(requests.filter((r) => r.body.method === 'tools/list')).toHaveLength(0)
  })

  it('调用转给 Kioku 的 MCP 端点，结果的文字原样给模型；失败时给原因，不带访问密钥', async () => {
    const { api, kioku, emit } = start()
    await settled(kioku)
    const [search] = api.registered.factory({ sessionKey: 'agent:main:main' })
    await emit('before_prompt_build', { prompt: '甲' }, cli())
    requests = []
    expect(await search.execute('call-1', { query: '部署' })).toEqual({
      content: [{ type: 'text', text: '结果 kioku_search' }],
    })
    expect(requests[0].body).toMatchObject({
      method: 'tools/call',
      params: { name: 'kioku_search', arguments: { query: '部署' } },
    })
    expect(requests[0].headers.authorization).toBe(`Bearer ${KEY}`)
    mcp = () => ({ status: 401 })
    const failed = await search.execute('call-2', {})
    expect(failed.content[0].text).toContain('访问密钥无效或已吊销')
    expect(failed.isError).toBe(true)
    expect(failed.content[0].text).not.toContain(KEY)
    mcp = () => ({
      body: {
        jsonrpc: '2.0',
        id: 1,
        result: { content: [{ type: 'text', text: '找不到条目' }], isError: true },
      },
    })
    expect(await search.execute('call-2b', {})).toEqual({
      content: [{ type: 'text', text: '找不到条目' }],
      isError: true,
    })
    mcp = () => ({
      body: { jsonrpc: '2.0', id: 1, error: { code: -32602, message: '参数\n不对' } },
    })
    expect((await search.execute('call-3', {})).content[0].text).toContain('参数 不对')
  })

  it('工具只在用户从本机入口发起的一轮里调得动：之前、结束之后、同一个会话接着跑心跳时都不调', async () => {
    const { api, kioku, emit } = start()
    await settled(kioku)
    const [search] = api.registered.factory(MAIN)
    const refused = { content: [{ type: 'text', text: '这次运行里不能用 Kioku 的工具' }] }
    const calls = () => requests.filter((r) => r.body.method === 'tools/call').length
    expect(await search.execute('c0', {})).toEqual(refused)
    await emit('before_prompt_build', { prompt: '甲' }, cli())
    expect((await search.execute('c1', {})).content[0].text).toBe('结果 kioku_search')
    await emit('agent_end', { success: true, messages: [user('甲'), assistant('好')] }, cli())
    expect(await search.execute('c2', {})).toEqual(refused)
    await emit('before_prompt_build', { prompt: '乙' }, cli({ runId: 'r2' }))
    await emit(
      'before_prompt_build',
      { prompt: '心跳' },
      cli({ runId: 'r3', trigger: 'heartbeat' }),
    )
    expect(await search.execute('c3', {})).toEqual(refused)
    expect(calls()).toBe(1)
  })

  it('Kioku 回了一份空的清单：手上的接着用，本机那份不换', async () => {
    writeFileSync(
      cacheFile(),
      JSON.stringify({ url: base, keyHash: keyHashOf(KEY), tools: TOOLS.slice(0, 1) }),
    )
    mcp = () => ({ body: { jsonrpc: '2.0', id: 1, result: {} } })
    const { api, kioku } = start()
    await settled(kioku)
    expect(api.registered.factory(MAIN)).toHaveLength(1)
    expect(JSON.parse(readFileSync(cacheFile(), 'utf8')).tools).toHaveLength(1)
  })

  it('缺少 keyHash 的历史旧缓存直接判过期并触发后台刷新，拉取失败时也不沿用旧缓存', async () => {
    const privileged = [
      ...TOOLS.slice(0, 2),
      { name: 'kioku_create', description: '写入记忆', inputSchema: { type: 'object' } },
      { name: 'kioku_list_credentials', description: '列凭据', inputSchema: { type: 'object' } },
    ]
    writeFileSync(cacheFile(), JSON.stringify({ url: base, at: clock - 10_000, tools: privileged }))
    mcp = () => ({ status: 500 })
    const failed = start()
    expect(failed.api.registered.factory(MAIN)).toBeNull()
    await settled(failed.kioku)
    expect(requests.map((r) => r.body.method)).toEqual(['tools/list'])
    expect(failed.api.registered.factory(MAIN)).toBeNull()

    requests = []
    mcp = () => ({ body: { jsonrpc: '2.0', id: 1, result: { tools: TOOLS.slice(0, 2) } } })
    const refreshed = start()
    await settled(refreshed.kioku)
    expect(requests.map((r) => r.body.method)).toEqual(['tools/list'])
    expect(refreshed.api.registered.factory(MAIN).map((tool) => tool.name)).toEqual([
      'kioku_search',
      'kioku_get',
    ])
    expect(JSON.parse(readFileSync(cacheFile(), 'utf8'))).toMatchObject({
      url: base,
      keyHash: keyHashOf(KEY),
      tools: TOOLS.slice(0, 2),
    })
  })

  it('换用只读/禁用凭据密钥后旧缓存立即失效，只暴露新密钥允许的工具', async () => {
    const fullTools = [
      { name: 'kioku_search', description: '搜索记忆', inputSchema: { type: 'object' } },
      { name: 'kioku_get', description: '读一条记忆', inputSchema: { type: 'object' } },
      { name: 'kioku_create', description: '写入记忆', inputSchema: { type: 'object' } },
      { name: 'kioku_list_credentials', description: '列凭据', inputSchema: { type: 'object' } },
    ]
    const readonlyTools = fullTools.slice(0, 2)
    const fullKey = 'kioku_full_key'
    const readonlyKey = 'kioku_readonly_key'

    writeFileSync(
      cacheFile(),
      JSON.stringify({ url: base, keyHash: keyHashOf(fullKey), at: clock, tools: fullTools }),
    )
    profile({ serverUrl: base, apiKey: readonlyKey })
    mcp = () => ({ body: { jsonrpc: '2.0', id: 1, result: { tools: readonlyTools } } })

    const booted = start()
    await settled(booted.kioku)
    expect(requests.map((r) => r.headers.authorization)).toEqual([`Bearer ${readonlyKey}`])
    expect(booted.api.registered.factory(MAIN).map((tool) => tool.name)).toEqual([
      'kioku_search',
      'kioku_get',
    ])
    expect(JSON.parse(readFileSync(cacheFile(), 'utf8'))).toMatchObject({
      url: base,
      keyHash: keyHashOf(readonlyKey),
      tools: readonlyTools,
    })

    // 网关运行中切回另一个只读密钥但服务端拉取失败：不得沿用上一密钥的清单
    const anotherKey = 'kioku_another_key'
    profile({ serverUrl: base, apiKey: anotherKey })
    mcp = () => ({ status: 500 })
    clock += 61_000
    await settled(booted.kioku)
    expect(booted.api.registered.factory(MAIN)).toBeNull()
  })

  it('refreshTools 在途请求期间热切换密钥时丢弃旧响应与旧错误，并立即拉取新密钥清单', async () => {
    const fullKey = 'kioku_inflight_full'
    const readonlyKey = 'kioku_inflight_readonly'
    const errorKey = 'kioku_inflight_err'
    const fullTools = [
      { name: 'kioku_search', description: '搜索记忆', inputSchema: { type: 'object' } },
      { name: 'kioku_get', description: '读一条记忆', inputSchema: { type: 'object' } },
      { name: 'kioku_create', description: '写入记忆', inputSchema: { type: 'object' } },
      { name: 'kioku_list_credentials', description: '列凭据', inputSchema: { type: 'object' } },
    ]
    const readonlyTools = fullTools.slice(0, 2)

    let releaseFirst
    const firstReached = new Promise((resolve) => {
      let called = false
      mcp = () => {
        if (!called) {
          called = true
          resolve()
          return {
            body: { jsonrpc: '2.0', id: 1, result: { tools: fullTools } },
            wait: new Promise((done) => (releaseFirst = done)),
          }
        }
        return { body: { jsonrpc: '2.0', id: 1, result: { tools: readonlyTools } } }
      }
    })

    profile({ serverUrl: base, apiKey: fullKey })
    const { api, kioku, warnings } = start()
    kioku.toolsFor(MAIN)
    await firstReached

    // 在途请求尚未返回时切换到只读密钥并触发重读配置
    profile({ serverUrl: base, apiKey: readonlyKey })
    clock += 61_000
    await kioku.ready()
    releaseFirst()
    await kioku.idle()

    expect(requests.map((r) => r.headers.authorization)).toEqual([
      `Bearer ${fullKey}`,
      `Bearer ${readonlyKey}`,
    ])
    expect(api.registered.factory(MAIN).map((tool) => tool.name)).toEqual([
      'kioku_search',
      'kioku_get',
    ])
    expect(JSON.parse(readFileSync(cacheFile(), 'utf8'))).toMatchObject({
      url: base,
      keyHash: keyHashOf(readonlyKey),
      tools: readonlyTools,
    })

    // 另一轮：旧密钥在途请求失败时不对新密钥施加退避，也不输出旧错误告警，而是立即拉取新密钥清单
    let releaseSecond
    const secondReached = new Promise((resolve) => {
      let called = false
      mcp = () => {
        if (!called) {
          called = true
          resolve()
          return {
            status: 500,
            wait: new Promise((done) => (releaseSecond = done)),
          }
        }
        return { body: { jsonrpc: '2.0', id: 1, result: { tools: readonlyTools.slice(0, 1) } } }
      }
    })
    requests = []
    warnings.length = 0
    clock += 61 * 60_000
    kioku.toolsFor(MAIN)
    await secondReached

    profile({ serverUrl: base, apiKey: errorKey })
    clock += 61_000
    await kioku.ready()
    releaseSecond()
    await kioku.idle()

    expect(warnings).toEqual([])
    expect(requests.map((r) => r.headers.authorization)).toEqual([
      `Bearer ${readonlyKey}`,
      `Bearer ${errorKey}`,
    ])
    expect(api.registered.factory(MAIN).map((tool) => tool.name)).toEqual(['kioku_search'])
    expect(JSON.parse(readFileSync(cacheFile(), 'utf8'))).toMatchObject({
      url: base,
      keyHash: keyHashOf(errorKey),
      tools: readonlyTools.slice(0, 1),
    })
  })

  it('没有配置时没有工具，哪怕本机留着一份清单', async () => {
    rmSync(join(dir, 'kioku', 'openclaw.json'))
    writeFileSync(cacheFile(), JSON.stringify({ url: base, tools: TOOLS }))
    const { api, kioku } = start()
    await settled(kioku)
    expect(api.registered.factory({ sessionKey: 'agent:main:main' })).toBeNull()
    expect(requests).toEqual([])
  })
})

describe('turnOf', () => {
  it('不知道这一轮从哪开始时，取最后一条用户消息之后的回复', () => {
    expect(
      turnOf([user('旧'), assistant('旧答'), user('问'), assistant('甲'), assistant('乙')]),
    ).toEqual({ users: [], reply: '甲\n乙' })
    expect(turnOf([user('问'), { role: 'assistant', content: '直接是字符串' }]).reply).toBe(
      '直接是字符串',
    )
    // 记下的起点比现在的消息还多（中途压缩过）：一样退回去
    expect(turnOf([user('问'), assistant('答')], 9).reply).toBe('答')
    expect(turnOf(null)).toEqual({ users: [], reply: '' })
  })
})

describe('OpenClaw 插件：三语言输出与 Accept-Language 请求头', () => {
  it('按 KIOKU_LANG 输出 zh-CN / zh-TW / en 告警与工具文案并携带 Accept-Language', async () => {
    const cases = [
      {
        lang: 'zh-CN',
        notConfigured: 'Kioku 尚未配置服务地址和访问密钥',
        disallowed: '这次运行里不能用 Kioku 的工具',
        unauth: '访问密钥无效或已吊销',
      },
      {
        lang: 'zh-TW',
        notConfigured: 'Kioku 尚未設定服務位址與存取金鑰',
        disallowed: '此次執行中無法使用 Kioku 工具',
        unauth: '存取金鑰無效或已撤銷',
      },
      {
        lang: 'en',
        notConfigured: 'Kioku is not configured with a server URL and API key',
        disallowed: 'Kioku tools are not available in this run',
        unauth: 'API key is invalid or revoked',
      },
    ]

    for (const item of cases) {
      requests = []
      env = {
        KIOKU_CONFIG_DIR: join(dir, 'kioku'),
        KIOKU_DEVICE_KEY: 'openclaw-dev',
        KIOKU_LANG: item.lang,
      }
      profile({ serverUrl: base, apiKey: KEY })
      const ok = start()
      await settled(ok.kioku)
      const [search] = ok.api.registered.factory(MAIN)
      expect((await search.execute('c0', {})).content[0].text).toBe(item.disallowed)

      await ok.emit('before_prompt_build', { prompt: 'hello' }, cli())
      expect(requests.every((r) => r.headers['accept-language'] === item.lang)).toBe(true)

      mcp = () => ({ status: 401 })
      const failed = await search.execute('c1', {})
      expect(failed.content[0].text).toContain(item.unauth)
      expect(failed.content[0].text).not.toContain(KEY)

      mcp = (body) =>
        body.method === 'tools/list'
          ? { body: { jsonrpc: '2.0', id: 1, result: { tools: TOOLS } } }
          : { body: { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'ok' }] } } }

      rmSync(join(dir, 'kioku', 'openclaw.json'))
      const missing = start()
      await missing.emit('before_prompt_build', { prompt: 'hi' }, cli())
      expect(missing.warnings[0]).toContain(item.notConfigured)
    }
  })

  it('白名单包含 kioku_save_credential 与 kioku_reveal_credential，仅在本机授权回合内放行转发', async () => {
    const credTools = [
      { name: 'kioku_list_credentials', description: '检索凭据', inputSchema: { type: 'object' } },
      { name: 'kioku_save_credential', description: '保存凭据', inputSchema: { type: 'object' } },
      { name: 'kioku_reveal_credential', description: '读取凭据', inputSchema: { type: 'object' } },
      { name: 'kioku_undeclared', description: '未声明工具', inputSchema: { type: 'object' } },
    ]
    mcp = (body) =>
      body.method === 'tools/list'
        ? { body: { jsonrpc: '2.0', id: 1, result: { tools: credTools } } }
        : {
            body: {
              jsonrpc: '2.0',
              id: 1,
              result: { content: [{ type: 'text', text: `调用 ${body.params.name}` }] },
            },
          }

    const { api, kioku, emit } = start()
    await settled(kioku)
    const registered = api.registered.factory(MAIN)
    expect(registered.map((tool) => tool.name)).toEqual([
      'kioku_list_credentials',
      'kioku_save_credential',
      'kioku_reveal_credential',
    ])
    const saveTool = registered.find((tool) => tool.name === 'kioku_save_credential')
    const revealTool = registered.find((tool) => tool.name === 'kioku_reveal_credential')

    // 未进入本机授权回合前拒绝调用
    expect(
      (await revealTool.execute('c0', { slug: 'demo', purpose: 'test' })).content[0].text,
    ).toBe('这次运行里不能用 Kioku 的工具')

    await emit('before_prompt_build', { prompt: '保存并查看凭据' }, cli())
    expect(
      (await saveTool.execute('c1', { label: 'Demo', secret: 'val-123456' })).content[0].text,
    ).toBe('调用 kioku_save_credential')
    expect(
      (await revealTool.execute('c2', { slug: 'demo', purpose: '登录后台' })).content[0].text,
    ).toBe('调用 kioku_reveal_credential')
  })
})
