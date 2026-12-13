import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { classifyPrompt, createKiokuPlugin } from '../index.js'

const KEY = 'kioku_test_key'

let server
let base
let events = []
beforeAll(async () => {
  server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
    events.push({
      url: req.url,
      auth: req.headers.authorization,
      acceptLanguage: req.headers['accept-language'],
      body,
    })
    res.writeHead(200, { 'content-type': 'application/json' })
    if (req.url === '/v1/credentials/resolve') {
      res.end(
        JSON.stringify({
          values: (body.refs ?? []).map((ref) => ({
            identifier: ref.identifier,
            field: ref.field ?? 'value',
            value: 'opencode-secret-val',
          })),
          expired: [],
        }),
      )
      return
    }
    const context =
      body.event === 'session.start'
        ? 'BOOT_RULES'
        : body.event === 'prompt.submit'
          ? 'RECALL_HIT'
          : ''
    res.end(
      JSON.stringify({
        hostOutput: {
          mode: 'return_value',
          value: { context },
        },
      }),
    )
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
afterAll(() => new Promise((resolve) => server.close(resolve)))

let dir
let env
beforeEach(() => {
  events = []
  dir = mkdtempSync(join(tmpdir(), 'kioku-opencode-plugin-'))
  env = { KIOKU_CONFIG_DIR: dir }
  writeFileSync(join(dir, 'opencode.json'), JSON.stringify({ serverUrl: base, apiKey: KEY }))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('OpenCode Kioku 插件', () => {
  it('在 config 钩子注册远程 MCP（保留用户已有 kioku 配置），注入系统提示与消息，并过滤异常/中止回合', async () => {
    const plugin = await createKiokuPlugin({ directory: dir, env })

    const cfg = {}
    await plugin.config(cfg)
    expect(cfg.mcp.kioku).toEqual({
      type: 'remote',
      url: `${base}/v1/mcp`,
      headers: {
        Authorization: `Bearer ${KEY}`,
        'Accept-Language': 'zh-CN',
      },
      enabled: true,
    })

    const userCfg = { mcp: { kioku: { type: 'remote', url: 'https://custom.example.com/v1/mcp' } } }
    await plugin.config(userCfg)
    expect(userCfg.mcp.kioku.url).toBe('https://custom.example.com/v1/mcp')

    const longSid = 's'.repeat(250)
    const sysOutput = { system: ['base system'] }
    await plugin['experimental.chat.system.transform']({ sessionID: longSid }, sysOutput)
    expect(sysOutput.system).toHaveLength(2)
    expect(sysOutput.system[1]).toContain('BOOT_RULES')

    const msgOutput = {
      message: { id: 'm1', sessionID: longSid, role: 'user' },
      parts: [{ id: 'p1', sessionID: longSid, messageID: 'm1', type: 'text', text: '查一下配置' }],
    }
    await plugin['chat.message']({ sessionID: longSid, messageID: 'm1' }, msgOutput)
    // 同 messageID 重复触发时去重
    await plugin['chat.message']({ sessionID: longSid, messageID: 'm1' }, msgOutput)
    expect(msgOutput.parts).toHaveLength(2)
    expect(msgOutput.parts[1]).toMatchObject({
      type: 'text',
      text: 'RECALL_HIT',
      synthetic: true,
      metadata: { kioku_injected: true },
    })

    // 正常回合在 session.idle 上报且裁剪 sessionId 到 200 字符
    await plugin.event({
      event: {
        type: 'message.updated',
        properties: { info: { id: 'a1', sessionID: longSid, role: 'assistant' } },
      },
    })
    await plugin.event({
      event: {
        type: 'message.part.updated',
        properties: {
          part: { id: 'ap1', sessionID: longSid, messageID: 'a1', type: 'text', text: '这是结果' },
        },
      },
    })
    await plugin.event({ event: { type: 'session.idle', properties: { sessionID: longSid } } })

    expect(events.map((e) => e.body.event)).toEqual(['session.start', 'prompt.submit', 'turn.end'])
    expect(events[0].body).toMatchObject({
      deviceKey: expect.any(String),
      project: { dirName: expect.any(String) },
    })
    expect(events[1].body).toMatchObject({
      deviceKey: expect.any(String),
      project: { dirName: expect.any(String) },
    })
    expect(events[2].body.sessionId).toHaveLength(200)
    expect(events[2].body).toMatchObject({
      deviceKey: expect.any(String),
      project: { dirName: expect.any(String) },
      user: '查一下配置',
      reply: '这是结果',
    })

    // 中止/报错的回合不上报半截回复
    const abortedMsg = {
      message: { id: 'm2', sessionID: longSid, role: 'user' },
      parts: [{ id: 'p2', sessionID: longSid, messageID: 'm2', type: 'text', text: '第二轮' }],
    }
    await plugin['chat.message']({ sessionID: longSid, messageID: 'm2' }, abortedMsg)
    await plugin.event({
      event: {
        type: 'message.updated',
        properties: { info: { id: 'a2', sessionID: longSid, role: 'assistant', error: 'aborted' } },
      },
    })
    await plugin.event({
      event: {
        type: 'message.part.updated',
        properties: {
          part: { id: 'ap2', sessionID: longSid, messageID: 'a2', type: 'text', text: '半截内容' },
        },
      },
    })
    await plugin.event({ event: { type: 'session.idle', properties: { sessionID: longSid } } })
    expect(events.filter((e) => e.body.event === 'turn.end')).toHaveLength(1)
  })

  it('classifyPrompt 过滤合成、压缩与子任务消息；压缩会话后重新取启动加载', async () => {
    expect(
      classifyPrompt(
        { sessionID: 's1' },
        {
          message: { id: 'm1', sessionID: 's1', role: 'user' },
          parts: [{ type: 'compaction' }, { type: 'text', text: '正文' }],
        },
      ),
    ).toBeNull()
    expect(
      classifyPrompt(
        { sessionID: 's1' },
        {
          message: { id: 'm1', sessionID: 's1', role: 'user' },
          parts: [
            { type: 'text', text: '忽略', ignored: true },
            { type: 'text', text: '已注入', metadata: { kioku_injected: true } },
            { type: 'text', text: '真实输入' },
          ],
        },
      )?.prompt,
    ).toBe('真实输入')

    const plugin = await createKiokuPlugin({ directory: dir, env })
    const sys = { system: ['base'] }
    await plugin['experimental.chat.system.transform']({ sessionID: 's1' }, sys)
    await plugin.event({ event: { type: 'session.compacted', properties: { sessionID: 's1' } } })
    await plugin['experimental.chat.system.transform']({ sessionID: 's1' }, sys)
    expect(events.filter((e) => e.body.event === 'session.start')).toHaveLength(2)
    expect(sys.system).toHaveLength(2)
  })

  it('支持 zh-CN、zh-TW 与 en 三语言错误日志与 Accept-Language 请求头', async () => {
    const cases = [
      { lang: 'zh-CN', inactivePrefix: 'Kioku 插件未生效：' },
      { lang: 'zh-TW', inactivePrefix: 'Kioku 外掛未生效：' },
      { lang: 'en', inactivePrefix: 'Kioku plugin inactive:' },
    ]

    for (const item of cases) {
      events = []
      writeFileSync(join(dir, 'opencode.json'), JSON.stringify({ serverUrl: base, apiKey: KEY }))
      const plugin = await createKiokuPlugin({
        directory: dir,
        env: { ...env, KIOKU_LANG: item.lang },
      })
      const cfg = {}
      await plugin.config(cfg)
      expect(cfg.mcp.kioku.headers['Accept-Language']).toBe(item.lang)
      const sys = { system: ['base'] }
      await plugin['experimental.chat.system.transform']({ sessionID: 's-lang' }, sys)
      expect(events[0].acceptLanguage).toBe(item.lang)

      writeFileSync(join(dir, 'opencode.json'), '{broken')
      const logs = []
      await createKiokuPlugin({
        directory: dir,
        env: { ...env, KIOKU_LANG: item.lang },
        stderr: (line) => logs.push(line),
      })
      expect(logs[0]).toContain(item.inactivePrefix)
    }
  })

  it('shell.env 注入内置 bin PATH 与 KIOKU_PLATFORM（不暴露明文密钥），使 kioku run 开箱即用', async () => {
    const plugin = await createKiokuPlugin({
      directory: dir,
      env: { ...env, PATH: '/usr/bin' },
    })
    const output = { env: {} }
    await plugin['shell.env']({ cwd: dir }, output)
    // 重复调用去重 PATH
    await plugin['shell.env']({ cwd: dir }, output)

    const expectedBin = fileURLToPath(new URL('../bin', import.meta.url))
    const pathParts = output.env.PATH.split(delimiter)
    expect(pathParts[0]).toBe(expectedBin)
    expect(pathParts.filter((p) => p === expectedBin)).toHaveLength(1)
    expect(output.env.KIOKU_SERVER_URL).toBe(base)
    expect(output.env.KIOKU_PLATFORM).toBe('opencode')
    expect(output.env.KIOKU_CONFIG_DIR).toBe(dir)
    expect(output.env.KIOKU_API_KEY).toBeUndefined()
    expect(output.env.KIOKU_API_KEY_FILE).toBeUndefined()

    // 用 shell.env 产物直接调用内置 bin/kioku run 验证开箱即用与输出打码
    const bundledKioku = join(expectedBin, 'kioku')
    const childEnv = { ...process.env, ...output.env }
    delete childEnv.KIOKU_API_KEY
    delete childEnv.KIOKU_API_KEY_FILE
    const res = await new Promise((resolve) => {
      const child = spawn(
        process.execPath,
        [
          bundledKioku,
          'run',
          '-e',
          'DEMO_SECRET=demo-cred',
          '--',
          process.execPath,
          '-e',
          'console.log(process.env.DEMO_SECRET)',
        ],
        { env: childEnv },
      )
      let stdout = ''
      let stderr = ''
      child.stdout.on('data', (d) => (stdout += d))
      child.stderr.on('data', (d) => (stderr += d))
      child.on('close', (status) => resolve({ status, stdout, stderr }))
    })
    expect(res).toEqual({ status: 0, stdout: '***\n', stderr: '' })
    expect(
      events.some((e) => e.url === '/v1/credentials/resolve' && e.auth === `Bearer ${KEY}`),
    ).toBe(true)
  })

  it('package.json 的 files 发布清单包含 bin（避免与全局 kioku 冲突不声明顶层 bin 字段）', () => {
    const pkgPath = fileURLToPath(new URL('../package.json', import.meta.url))
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
    expect(pkg.files).toContain('bin')
    expect(pkg.bin).toBeUndefined()
    expect(existsSync(fileURLToPath(new URL('../bin/kioku', import.meta.url)))).toBe(true)
  })
})
