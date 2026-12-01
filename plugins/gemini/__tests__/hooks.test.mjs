import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { forwardGeminiEvent } from '../hooks/forward.mjs'

const KEY = 'kioku_test_key'

let server
let base
let events = []
let headersList = []
beforeAll(async () => {
  server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
    events.push(body)
    headersList.push(req.headers)
    res.writeHead(200, { 'content-type': 'application/json' })
    const hookEventName = body.event === 'session.start' ? 'SessionStart' : 'BeforeAgent'
    const additionalContext =
      body.event === 'session.start'
        ? 'GEMINI_BOOT'
        : body.event === 'prompt.submit'
          ? 'GEMINI_RECALL'
          : ''
    res.end(
      JSON.stringify({
        hostOutput: {
          mode: 'stdout_json',
          value: { hookSpecificOutput: { hookEventName, additionalContext } },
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
  headersList = []
  dir = mkdtempSync(join(tmpdir(), 'kioku-gemini-hook-'))
  env = { KIOKU_CONFIG_DIR: dir }
  writeFileSync(join(dir, 'gemini.json'), JSON.stringify({ serverUrl: base, apiKey: KEY }))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('Gemini CLI Kioku 钩子', () => {
  it('hooks.json 的超时单位为毫秒且至少 10000ms', () => {
    const cfg = JSON.parse(readFileSync(new URL('../hooks/hooks.json', import.meta.url), 'utf8'))
    for (const entries of Object.values(cfg.hooks)) {
      for (const group of entries) {
        for (const hook of group.hooks) {
          expect(hook.timeout).toBeGreaterThanOrEqual(10_000)
        }
      }
    }
  })

  it('转发 SessionStart、BeforeAgent 与 AfterAgent，并可回退取暂存用户输入与 last_assistant_message', async () => {
    const boot = await forwardGeminiEvent('session.start', 'not-json', env)
    expect(boot).toBe('GEMINI_BOOT')

    const recall = await forwardGeminiEvent(
      'prompt.submit',
      JSON.stringify({ session_id: 'g1', prompt: '看看部署端口' }),
      env,
    )
    expect(recall).toBe('GEMINI_RECALL')

    const end = await forwardGeminiEvent(
      'turn.end',
      JSON.stringify({ session_id: 'g1', last_assistant_message: '端口是 18920' }),
      env,
    )
    expect(end).toBeNull()

    // 即使 AfterAgent 已带回 input.prompt，仍应取走并清理暂存状态
    await forwardGeminiEvent(
      'prompt.submit',
      JSON.stringify({ session_id: 'g2', prompt: '第二轮' }),
      env,
    )
    await forwardGeminiEvent(
      'turn.end',
      JSON.stringify({ session_id: 'g2', prompt: '第二轮', prompt_response: '收到' }),
      env,
    )
    const { existsSync } = await import('node:fs')
    expect(existsSync(join(dir, 'gemini-state', 'turns', 'turn.g2.json'))).toBe(false)
    expect(events.map((e) => e.event)).toEqual([
      'session.start',
      'prompt.submit',
      'turn.end',
      'prompt.submit',
      'turn.end',
    ])
    expect(events[0]).toMatchObject({ event: 'session.start', deviceKey: expect.any(String) })
    expect(events[1]).toMatchObject({ event: 'prompt.submit', deviceKey: expect.any(String) })
    expect(events[2]).toMatchObject({
      sessionId: 'g1',
      deviceKey: expect.any(String),
      user: '看看部署端口',
      reply: '端口是 18920',
    })
  })

  it('stop_hook_active 为真时不重复上报；缺少配置时在 SessionStart 给出提示', async () => {
    const end = await forwardGeminiEvent(
      'turn.end',
      JSON.stringify({
        session_id: 'g1',
        stop_hook_active: true,
        prompt: 'x',
        prompt_response: 'y',
      }),
      env,
    )
    expect(end).toBeNull()
    expect(events).toEqual([])

    const emptyDir = mkdtempSync(join(tmpdir(), 'kioku-gemini-empty-'))
    try {
      const hint = await forwardGeminiEvent('session.start', '{}', { KIOKU_CONFIG_DIR: emptyDir })
      expect(hint).toContain('kioku setup gemini')
    } finally {
      rmSync(emptyDir, { recursive: true, force: true })
    }
  })

  it('支持 zh-CN、zh-TW 与 en 三语言提示、错误与 Accept-Language 请求头', async () => {
    const emptyDir = mkdtempSync(join(tmpdir(), 'kioku-gemini-lang-'))
    try {
      const cases = [
        {
          lang: 'zh-CN',
          notConfigured: 'Kioku 插件尚未配置服务地址和访问密钥',
          unknownEvent: '未知事件 bogus',
        },
        {
          lang: 'zh-TW',
          notConfigured: 'Kioku 外掛尚未設定服務位址與存取金鑰',
          unknownEvent: '未知事件 bogus',
        },
        {
          lang: 'en',
          notConfigured: 'Kioku plugin is not configured with a server URL and API key',
          unknownEvent: 'Unknown event bogus',
        },
      ]
      for (const item of cases) {
        headersList = []
        await forwardGeminiEvent('session.start', '{}', { ...env, KIOKU_LANG: item.lang })
        expect(headersList[0]['accept-language']).toBe(item.lang)

        const hint = await forwardGeminiEvent('session.start', '{}', {
          KIOKU_CONFIG_DIR: emptyDir,
          KIOKU_LANG: item.lang,
        })
        expect(hint).toContain(item.notConfigured)

        await expect(
          forwardGeminiEvent('bogus', '{}', { ...env, KIOKU_LANG: item.lang }),
        ).rejects.toThrow(item.unknownEvent)
      }
    } finally {
      rmSync(emptyDir, { recursive: true, force: true })
    }
  })
})
