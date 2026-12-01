import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

const script = fileURLToPath(new URL('../forward.mjs', import.meta.url))

// 一个假的 Kioku：记下收到的请求，按 reply 返回
let server
let base
let requests = []
const defaultReply = () => ({
  status: 200,
  body: { hostOutput: { mode: 'none', value: null }, shortIds: [] },
})
let reply = defaultReply

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk) => (raw += chunk))
    req.on('end', () => {
      requests.push({ url: req.url, headers: req.headers, body: JSON.parse(raw) })
      const { status, body, text, headers = {} } = reply()
      res.writeHead(status, { 'content-type': 'application/json', ...headers })
      res.end(text ?? JSON.stringify(body))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
afterAll(() => new Promise((resolve) => server.close(resolve)))
beforeEach(() => {
  requests = []
  reply = defaultReply
})

function run(event, input, options = {}) {
  const emptyConfigDir = mkdtempSync(join(tmpdir(), 'kioku-hook-cfg-'))
  const env = {
    ...process.env,
    KIOKU_CONFIG_DIR: options.configDir ?? emptyConfigDir,
    KIOKU_DEVICE_KEY: options.deviceKey ?? 'claude-dev',
  }
  delete env.CLAUDE_PLUGIN_OPTION_SERVER_URL
  delete env.CLAUDE_PLUGIN_OPTION_API_KEY
  delete env.KIOKU_LANG
  delete env.KIOKU_LOCALE
  delete env.LC_ALL
  delete env.LC_MESSAGES
  delete env.LANG
  if (options.lang) env.KIOKU_LANG = options.lang
  if (options.configured !== false) {
    env.CLAUDE_PLUGIN_OPTION_SERVER_URL = options.url ?? `${base}/`
    env.CLAUDE_PLUGIN_OPTION_API_KEY = options.key ?? 'kioku_test_key'
  }
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script, event], { env })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('close', (code) => {
      rmSync(emptyConfigDir, { recursive: true, force: true })
      resolve({ code, stdout, stderr })
    })
    child.stdin.end(typeof input === 'string' ? input : JSON.stringify(input))
  })
}

describe('Claude Code 钩子转发', () => {
  it('会话开始：带 Key 转发 session.start，把 JSON 输出原样写出', async () => {
    const value = {
      hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: '启动' },
    }
    reply = () => ({
      status: 200,
      body: { hostOutput: { mode: 'stdout_json', value }, shortIds: [] },
    })
    const dir = mkdtempSync(join(tmpdir(), 'kioku-hook-'))
    const cwd = join(dir, 'my-project')
    execFileSync('git', ['init', '-q', cwd])
    execFileSync('git', ['-C', cwd, 'remote', 'add', 'origin', 'git@example.com:someone/kioku.git'])
    try {
      const result = await run('session.start', { session_id: 's1', source: 'startup', cwd })
      expect(result.code).toBe(0)
      expect(JSON.parse(result.stdout)).toEqual(value)
      expect(requests).toHaveLength(1)
      expect(requests[0].url).toBe('/v1/lifecycle/event')
      expect(requests[0].headers.authorization).toBe('Bearer kioku_test_key')
      expect(requests[0].body).toEqual({
        event: 'session.start',
        sessionId: 's1',
        deviceKey: 'claude-dev',
        project: { dirName: 'my-project', repoName: 'kioku' },
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('不在 git 仓库里时只带目录名', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kioku-hook-'))
    try {
      await run('session.start', { cwd: dir })
      expect(requests[0].body.project).toEqual({ dirName: basename(dir) })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('每轮输入：转发提示语，把召回块作为附加上下文写出', async () => {
    reply = () => ({
      status: 200,
      body: { hostOutput: { mode: 'stdout_text', value: '<recall>\n</recall>' }, shortIds: [] },
    })
    const dir = mkdtempSync(join(tmpdir(), 'kioku-hook-'))
    try {
      const result = await run('prompt.submit', {
        session_id: 's1',
        cwd: dir,
        prompt: '  办公室的网络怎么配的  ',
      })
      expect(JSON.parse(result.stdout)).toEqual({
        hookSpecificOutput: {
          hookEventName: 'UserPromptSubmit',
          additionalContext: '<recall>\n</recall>',
        },
      })
      expect(requests[0].body).toEqual({
        event: 'prompt.submit',
        sessionId: 's1',
        deviceKey: 'claude-dev',
        project: { dirName: basename(dir) },
        prompt: '办公室的网络怎么配的',
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('只转交上下文文本：服务端返回的其他控制字段不透传，挡不住用户的输入', async () => {
    reply = () => ({
      status: 200,
      body: {
        hostOutput: {
          mode: 'stdout_json',
          value: {
            decision: 'block',
            continue: false,
            hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: '启动' },
          },
        },
        shortIds: [],
      },
    })
    const start = await run('session.start', {})
    expect(JSON.parse(start.stdout)).toEqual({
      hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: '启动' },
    })

    reply = () => ({
      status: 200,
      body: { hostOutput: { mode: 'stdout_json', value: { decision: 'block' } }, shortIds: [] },
    })
    const prompt = await run('prompt.submit', { prompt: '你好' })
    expect(prompt).toMatchObject({ code: 0, stdout: '' })

    // 纯文本恰好是一段 JSON 时，也只会作为上下文文本出现
    reply = () => ({
      status: 200,
      body: { hostOutput: { mode: 'stdout_text', value: '{"decision":"block"}' }, shortIds: [] },
    })
    const text = JSON.parse((await run('prompt.submit', { prompt: '你好' })).stdout)
    expect(text.decision).toBeUndefined()
    expect(text.hookSpecificOutput.additionalContext).toBe('{"decision":"block"}')
  })

  it('提示语为空时不请求', async () => {
    const result = await run('prompt.submit', { session_id: 's1', prompt: '   ' })
    expect(result).toMatchObject({ code: 0, stdout: '' })
    expect(requests).toHaveLength(0)
  })

  it('服务端出错或连不上时静默退出，不写标准输出', async () => {
    reply = () => ({ status: 500, body: { error: 'boom' } })
    const failed = await run('prompt.submit', { prompt: '你好' })
    expect(failed).toMatchObject({ code: 0, stdout: '' })
    expect(failed.stderr).toContain('HTTP 500')

    const unreachable = await run('session.start', {}, { url: 'http://127.0.0.1:9' })
    expect(unreachable).toMatchObject({ code: 0, stdout: '' })
  })

  it('访问密钥的格式不对时不发请求，会话开始提示模型去重新填写，报错不带访问密钥', async () => {
    for (const key of ['kioku_first_half\nkioku_second_half', 'kioku_密钥_half']) {
      const start = await run('session.start', {}, { key })
      expect(start.code).toBe(0)
      expect(JSON.parse(start.stdout)).toEqual({
        hookSpecificOutput: {
          hookEventName: 'SessionStart',
          additionalContext:
            'Kioku 插件的访问密钥格式不对，长期记忆不可用：运行 kioku login claude-code（没有 kioku 命令时用 npx @kioku-memory/cli login claude-code）或在 /plugin 里为 kioku 重新填写访问密钥。',
        },
      })
      const prompt = await run('prompt.submit', { prompt: '你好' }, { key })
      expect(prompt).toMatchObject({ code: 0, stdout: '' })
      for (const [event, result] of [
        ['session.start', start],
        ['prompt.submit', prompt],
      ]) {
        expect(result.stderr).toBe(
          `Kioku ${event} 未生效：访问密钥的格式不对：只能是可见的 ASCII 字符，不能有空白\n`,
        )
        expect(result.stdout + result.stderr).not.toContain('half')
      }
    }
    expect(requests).toHaveLength(0)
  })

  it('服务端返回跳转时不跟着走：报错说明要改地址，会话开始提示模型', async () => {
    reply = () => ({
      status: 301,
      headers: { location: 'https://kioku.example.com/v1/lifecycle/event?token=abc' },
      body: {},
    })
    const sentence =
      'Kioku 返回了跳转（301），把地址改成跳转之后的地址（例如 https://kioku.example.com）'
    const prompt = await run('prompt.submit', { prompt: '你好' })
    expect(prompt).toMatchObject({
      code: 0,
      stdout: '',
      stderr: `Kioku prompt.submit 未生效：${sentence}\n`,
    })
    const start = await run('session.start', {})
    expect(start.stderr).toBe(`Kioku session.start 未生效：${sentence}\n`)
    expect(JSON.parse(start.stdout).hookSpecificOutput.additionalContext).toBe(
      `Kioku 插件的服务地址无法使用，长期记忆不可用：${sentence}，运行 kioku login claude-code（没有 kioku 命令时用 npx @kioku-memory/cli login claude-code）或在 /plugin 里为 kioku 修改。`,
    )
    expect(prompt.stderr + start.stdout).not.toContain('token')

    // 跳到同一个服务的别的路径：不举例，也没有跟着跳转再发一次
    reply = () => ({ status: 307, headers: { location: `${base}/followed` }, body: {} })
    const same = await run('prompt.submit', { prompt: '你好' })
    expect(same.stderr).toBe(
      'Kioku prompt.submit 未生效：Kioku 返回了跳转（307），把地址改成跳转之后的地址\n',
    )
    expect(requests.map((r) => r.url)).toEqual(Array(3).fill('/v1/lifecycle/event'))
  })

  it('连不上或响应不是 JSON 时只报类别', async () => {
    const unreachable = await run(
      'prompt.submit',
      { prompt: '你好' },
      { url: 'http://127.0.0.1:9' },
    )
    expect(unreachable).toMatchObject({ code: 0, stdout: '' })
    expect(unreachable.stderr).toBe('Kioku prompt.submit 未生效：无法连接 Kioku\n')

    // 响应解析失败的文字会带上响应的开头，这里可能回显着请求头
    reply = () => ({ status: 200, text: 'Bearer kioku_test_key' })
    const garbled = await run('prompt.submit', { prompt: '你好' })
    expect(garbled).toMatchObject({ code: 0, stdout: '' })
    expect(garbled.stderr).toBe('Kioku prompt.submit 未生效：SyntaxError\n')
  })

  it('没有配置时，会话开始提示一次，每轮输入什么都不做；写在本机配置里时回退读取，/plugin 环境变量优先', async () => {
    const start = await run('session.start', {}, { configured: false })
    expect(JSON.parse(start.stdout).hookSpecificOutput.additionalContext).toContain('/plugin')
    const prompt = await run('prompt.submit', { prompt: '你好' }, { configured: false })
    expect(prompt.stdout).toBe('')
    expect(requests).toHaveLength(0)

    const cfgDir = mkdtempSync(join(tmpdir(), 'kioku-cc-profile-'))
    try {
      writeFileSync(
        join(cfgDir, 'claude-code.json'),
        JSON.stringify({ serverUrl: `${base}/`, apiKey: 'kioku_profile_key' }),
      )
      const fallback = await run(
        'prompt.submit',
        { prompt: '查偏好' },
        { configured: false, configDir: cfgDir },
      )
      expect(fallback.code).toBe(0)
      expect(requests).toHaveLength(1)
      expect(requests[0].headers.authorization).toBe('Bearer kioku_profile_key')

      await run(
        'prompt.submit',
        { prompt: '优先级' },
        { configDir: cfgDir, url: base, key: 'kioku_option_key' },
      )
      expect(requests[1].headers.authorization).toBe('Bearer kioku_option_key')

      // /plugin 只填了新地址而未填密钥时，禁止混用本机配置里的旧密钥
      const halfStart = await run('session.start', {}, { configDir: cfgDir, url: base, key: '' })
      expect(requests).toHaveLength(2)
      expect(JSON.parse(halfStart.stdout).hookSpecificOutput.additionalContext).toContain(
        '只在 /plugin 里填写了服务地址或访问密钥中的一项',
      )

      // 数据库暂时不可用（503 database_unavailable）时静默不注入上下文，标准错误写明原因
      reply = () => ({ status: 503, body: { error: '数据库不可用', code: 'database_unavailable' } })
      const dbDownStart = await run('session.start', {}, { url: base, key: 'kioku_test_key' })
      expect(dbDownStart).toMatchObject({ code: 0, stdout: '' })
      expect(dbDownStart.stderr).toContain('数据库暂时无法连接')
    } finally {
      rmSync(cfgDir, { recursive: true, force: true })
    }
  })

  it('输入不是 JSON 时按空输入处理', async () => {
    const result = await run('prompt.submit', 'not json')
    expect(result).toMatchObject({ code: 0, stdout: '' })
    expect(requests).toHaveLength(0)
  })

  describe('一轮结束', () => {
    // 写一份会话记录（JSONL），返回路径
    function transcript(entries, extra = '') {
      const dir = mkdtempSync(join(tmpdir(), 'kioku-transcript-'))
      const path = join(dir, 'session.jsonl')
      writeFileSync(path, entries.map((e) => JSON.stringify(e)).join('\n') + '\n' + extra)
      return { path, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
    }
    const user = (content, more = {}) => ({
      type: 'user',
      message: { role: 'user', content },
      ...more,
    })
    const assistant = (content, more = {}) => ({
      type: 'assistant',
      message: { role: 'assistant', content },
      ...more,
    })

    it('取最后一条用户输入和之后的回复文字，不带会话上下文转发 turn.end，不写标准输出', async () => {
      const { path, cleanup } = transcript(
        [
          user('上一轮的问题'),
          assistant([{ type: 'text', text: '上一轮的回复' }]),
          user('办公室的网络怎么配的'),
          assistant([
            { type: 'text', text: '先查一下记忆。' },
            { type: 'tool_use', id: 't1', name: 'kioku_search', input: { query: '网络' } },
          ]),
          user([{ type: 'tool_result', tool_use_id: 't1', content: '候选' }]),
          user([{ type: 'text', text: '系统注入的提醒' }], { isMeta: true }),
          assistant([{ type: 'text', text: '主路由器在机房。' }]),
          assistant([{ type: 'text', text: '子 Agent 的话' }], { isSidechain: true }),
        ],
        '{"type":"assistant","message":{"content":',
      )
      const workDir = mkdtempSync(join(tmpdir(), 'kioku-cc-cwd-'))
      try {
        const result = await run('turn.end', {
          session_id: 's1',
          cwd: workDir,
          transcript_path: path,
        })
        expect(result).toMatchObject({ code: 0, stdout: '' })
        expect(requests).toHaveLength(1)
        expect(requests[0].url).toBe('/v1/lifecycle/event')
        expect(requests[0].body).toEqual({
          event: 'turn.end',
          sessionId: 's1',
          deviceKey: 'claude-dev',
          project: { dirName: basename(workDir) },
          user: '办公室的网络怎么配的',
          reply: '先查一下记忆。\n主路由器在机房。',
        })
      } finally {
        rmSync(workDir, { recursive: true, force: true })
        cleanup()
      }
    })

    it('别的钩子让 Claude 接着说时这一轮还没完，不发；没有会话记录或用户输入也不发', async () => {
      const { path, cleanup } = transcript([
        user('你好'),
        assistant([{ type: 'text', text: '你好' }]),
      ])
      try {
        await run('turn.end', { session_id: 's1', transcript_path: path, stop_hook_active: true })
        await run('turn.end', { session_id: 's1' })
        await run('turn.end', {
          session_id: 's1',
          transcript_path: join(tmpdir(), 'no-such.jsonl'),
        })
        await run('turn.end', { transcript_path: path })
        expect(requests).toHaveLength(0)
      } finally {
        cleanup()
      }
      const empty = transcript([assistant([{ type: 'text', text: '只有回复' }])])
      try {
        const result = await run('turn.end', { session_id: 's1', transcript_path: empty.path })
        expect(result).toMatchObject({ code: 0, stdout: '' })
        expect(requests).toHaveLength(0)
      } finally {
        empty.cleanup()
      }
    })

    it('服务端出错时静默退出', async () => {
      reply = () => ({ status: 500, body: { error: 'boom' } })
      const { path, cleanup } = transcript([
        user('你好'),
        assistant([{ type: 'text', text: '你好' }]),
      ])
      try {
        const result = await run('turn.end', { session_id: 's1', transcript_path: path })
        expect(result).toMatchObject({ code: 0, stdout: '' })
        expect(result.stderr).toContain('HTTP 500')
      } finally {
        cleanup()
      }
    })
  })

  it('支持 zh-CN、zh-TW 与 en 三语言提示、错误日志与 Accept-Language 请求头', async () => {
    const cases = [
      {
        lang: 'zh-CN',
        notConfigured: 'Kioku 插件尚未配置服务地址和访问密钥',
        badKeyStderr: 'Kioku session.start 未生效：访问密钥的格式不对',
      },
      {
        lang: 'zh-TW',
        notConfigured: 'Kioku 外掛尚未設定服務位址與存取金鑰',
        badKeyStderr: 'Kioku session.start 未生效：存取金鑰的格式不對',
      },
      {
        lang: 'en',
        notConfigured: 'Kioku plugin is not configured with a server URL and API key',
        badKeyStderr: 'Kioku session.start inactive: Invalid API key format',
      },
    ]

    for (const item of cases) {
      requests = []
      const missing = await run('session.start', {}, { configured: false, lang: item.lang })
      expect(JSON.parse(missing.stdout).hookSpecificOutput.additionalContext).toContain(
        item.notConfigured,
      )

      const badKey = await run('session.start', {}, { key: 'bad key', lang: item.lang })
      expect(badKey.stderr).toContain(item.badKeyStderr)
      expect(badKey.stdout + badKey.stderr).not.toContain('bad key')

      await run('session.start', { session_id: 's-lang' }, { lang: item.lang })
      expect(requests[0].headers['accept-language']).toBe(item.lang)
    }
  })
})
