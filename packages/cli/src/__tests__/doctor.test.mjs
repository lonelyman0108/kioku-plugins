import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { shownUrl, writeProfile } from '../core.ts'
import { doctor } from '../doctor.ts'

const KEY = 'kioku_test_key'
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

let server
let base
let requests = []
let reply
beforeAll(async () => {
  server = createServer((req, res) => {
    requests.push({ url: req.url, headers: req.headers })
    if (req.url === '/v1/health') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          status: 'ok',
          api: 3,
          version: '1.1.0',
          commit: 'f740dd91234567890',
          builtAt: '2026-12-07T08:00:00.000Z',
        }),
      )
      return
    }
    const { status, headers = {}, body } = reply()
    res.writeHead(status, { 'content-type': 'application/json', ...headers })
    res.end(JSON.stringify(body ?? {}))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
afterAll(() => new Promise((resolve) => server.close(resolve)))

let dir
let env
beforeEach(() => {
  requests = []
  reply = () => ({ status: 200, body: WHO })
  dir = mkdtempSync(join(tmpdir(), 'kioku-doctor-'))
  env = {
    KIOKU_SERVER_URL: `${base}/`,
    KIOKU_API_KEY: KEY,
    CLAUDE_CONFIG_DIR: dir,
    KIOKU_CONFIG_DIR: join(dir, 'kioku'),
  }
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const settings = (value) => writeFileSync(join(dir, 'settings.json'), JSON.stringify(value))
async function run(args = []) {
  let text = ''
  const code = await doctor(args, { env, cwd: dir, out: { write: (chunk) => (text += chunk) } })
  return { code, text, lines: text.trimEnd().split('\n') }
}

describe('kioku doctor', () => {
  it('都配好时每项都是 ✓，访问密钥的权限用界面的说法', async () => {
    settings({ enabledPlugins: { 'kioku@kioku': true }, autoMemoryEnabled: false })
    const result = await run(['claude-code'])
    expect(result.code).toBe(0)
    expect(requests.map((r) => r.url)).toEqual(['/v1/whoami', '/v1/health'])
    expect(requests[0].headers.authorization).toBe(`Bearer ${KEY}`)
    expect(result.lines).toEqual([
      `✓ 地址 ${base}`,
      '✓ 访问密钥可用：Claude Code（kioku_cc），运行时 claudecode',
      '  服务端构建：v1.1.0 (f740dd9) · 2026-12-07',
      '  账号：owner',
      '  写入权限：可写',
      '  凭据权限：禁止',
      '  场域范围：不限',
      '✓ Claude Code 的 kioku 插件已启用',
      '✓ Claude Code 的自动记忆（auto memory）已停用（用户设置）',
    ])
    expect(result.text).not.toMatch(/^! /m)
    expect(result.text).not.toContain(KEY)

    const jsonRes = await run(['claude-code', '--json'])
    const parsed = JSON.parse(jsonRes.text)
    expect(parsed.targets[0].serverBuild).toEqual({
      version: '1.1.0',
      commit: 'f740dd91234567890',
      builtAt: '2026-12-07T08:00:00.000Z',
    })
  })

  it('自动记忆还开着、插件没启用只提醒，不算有问题', async () => {
    settings({ enabledPlugins: { 'kioku@kioku': false, 'other@kioku': true } })
    const result = await run(['claude-code'])
    expect(result.code).toBe(0)
    expect(result.text).toContain('! 用户设置里没有启用 Claude Code 的 kioku 插件')
    expect(result.text).toContain('! Claude Code 的自动记忆（auto memory）还开着')
    expect(result.text).toContain('kioku setup claude-code')
  })

  it('会话里钩子配好了访问密钥文件就算插件在用；环境变量停用自动记忆也认', async () => {
    const file = join(dir, 'api-key')
    writeFileSync(file, KEY)
    env = { ...env, KIOKU_API_KEY: undefined, KIOKU_API_KEY_FILE: file, CLAUDECODE: '1' }
    env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = 'true'
    // 不写平台，按 CLAUDECODE 认
    const result = await run()
    expect(result.code).toBe(0)
    expect(result.text).toContain('✓ Claude Code 的 kioku 插件已启用')
    expect(result.text).toContain('已停用（环境变量 CLAUDE_CODE_DISABLE_AUTO_MEMORY）')
  })

  it('认不出平台时只查地址与访问密钥', async () => {
    const result = await run()
    expect(result.code).toBe(0)
    expect(result.text).toContain('✓ 访问密钥可用')
    expect(result.text).toContain('没有认出客户端')
    expect(result.text).not.toContain('插件')
  })

  it('访问密钥的运行时和平台对不上时提醒，并展示默认环境、场域范围与凭据权限', async () => {
    reply = () => ({
      status: 200,
      body: {
        ...WHO,
        key: {
          ...WHO.key,
          runtimeFamily: 'codex',
          envs: ['mac', 'linux'],
          allowedRealms: ['work'],
          canWrite: false,
          canResolveCredentials: true,
        },
        client: { ...WHO.client, runtimeFamily: 'codex' },
      },
    })
    const result = await run(['claude-code'])
    expect(result.code).toBe(0)
    expect(result.text).toContain('写入权限：只读')
    expect(result.text).toContain('凭据权限：仅注入')
    expect(result.text).toContain('默认环境：mac、linux')
    expect(result.text).toContain('场域范围：work')
    expect(result.text).toContain('! 这个访问密钥的运行时不是 claudecode')
    expect(result.text).toContain('「设置 → 终端与密钥」')

    reply = () => ({
      status: 200,
      body: {
        ...WHO,
        key: {
          ...WHO.key,
          canResolveCredentials: true,
          canRevealCredentials: true,
        },
      },
    })
    const revealRes = await run(['claude-code'])
    expect(revealRes.code).toBe(0)
    expect(revealRes.text).toContain('凭据权限：注入与读取明文')
  })

  it('访问密钥无效、跳转、连不上、响应不对都是 ✗，退出码 1，平台的配置照查', async () => {
    settings({ autoMemoryEnabled: false })
    const cases = [
      [() => ({ status: 401, body: { error: 'x' } }), '✗ 访问密钥无效或已吊销'],
      [() => ({ status: 500, body: {} }), '✗ Kioku 返回 HTTP 500'],
      [() => ({ status: 200, body: { client: {} } }), '✗ Kioku 的响应格式不对'],
      [
        () => ({
          status: 200,
          body: { accountName: 'owner', client: WHO.client, key: null },
        }),
        '✗ Kioku 的响应格式不对',
      ],
      [
        () => ({
          status: 200,
          body: { ...WHO, key: { ...WHO.key, allowedRealms: 'not-an-array' } },
        }),
        '✗ Kioku 的响应格式不对',
      ],
      [
        () => ({
          status: 200,
          body: { ...WHO, key: { ...WHO.key, canWrite: 'yes' } },
        }),
        '✗ Kioku 的响应格式不对',
      ],
      [
        () => ({ status: 301, headers: { location: 'https://kioku.example.com/v1/whoami' } }),
        '✗ Kioku 返回了跳转（301），把地址改成跳转之后的地址（例如 https://kioku.example.com）',
      ],
    ]
    for (const [next, line] of cases) {
      reply = next
      const result = await run(['claude-code'])
      expect(result.code, line).toBe(1)
      expect(result.lines).toContain(line)
      expect(result.text).toContain('已停用（用户设置）')
    }
    env.KIOKU_SERVER_URL = 'http://127.0.0.1:1'
    const refused = await run(['claude-code'])
    expect(refused.code).toBe(1)
    expect(refused.text).toMatch(/✗ 无法连接 Kioku/)
  })

  it('没有配置、访问密钥格式不对时不发请求', async () => {
    for (const patch of [{ KIOKU_API_KEY: undefined }, { KIOKU_API_KEY: 'a b' }]) {
      env = { ...env, ...patch }
      const result = await run()
      expect(result.code).toBe(1)
      expect(result.lines[0]).toMatch(/^✗ /)
    }
    expect(requests).toHaveLength(0)
  })

  it('服务端给的名字里的控制字符不原样打印', async () => {
    reply = () => ({
      status: 200,
      body: { ...WHO, key: { ...WHO.key, name: '甲\n✓ 假的一行\u001b[2J' } },
    })
    const result = await run()
    expect(result.lines[1]).toBe('✓ 访问密钥可用：甲 ✓ 假的一行 [2J（kioku_cc），运行时 claudecode')
    // 行分隔符、段落分隔符与改变显示方向的字符也一样；截断不切开表情
    reply = () => ({
      status: 200,
      body: {
        ...WHO,
        key: { ...WHO.key, name: `乙\u2028丙\u2029丁\u202e戊${'😀'.repeat(300)}` },
      },
    })
    const separators = await run()
    expect(separators.lines).toHaveLength(8)
    expect(separators.lines[1]).toContain(`乙 丙 丁 戊${'😀'.repeat(193)}（kioku_cc）`)
  })

  it('地址里的账号密码与查询参数不打印且会拒绝带凭据的 KIOKU_SERVER_URL', async () => {
    const dirtyUrl = `http://user:hunter-22@127.0.0.1:${new URL(base).port}/sub/?token=abc`
    expect(shownUrl(dirtyUrl)).toBe(`${base}/sub`)
    env.KIOKU_SERVER_URL = dirtyUrl
    const result = await run()
    expect(result.code).toBe(1)
    expect(result.lines[0]).toContain('不要带账号密码、查询参数')
    expect(result.text).not.toMatch(/hunter-22|token=abc/)
  })

  it('识别 database_unavailable 并防止 --all 把全局环境变量泄漏给未配置客户端', async () => {
    reply = () => ({
      status: 503,
      body: { error: '数据库暂时无法连接', code: 'database_unavailable' },
    })
    const unavail = await run(['claude-code', '--json'])
    expect(unavail.code).toBe(1)
    const unavailReport = JSON.parse(unavail.text)
    expect(unavailReport.targets[0].checks.some((c) => c.category === 'database_unavailable')).toBe(
      true,
    )

    reply = () => ({ status: 200, body: WHO })
    await writeProfile('pi', { url: base, key: KEY }, env)
    const allRes = await run(['--all', '--json'])
    expect(allRes.code).toBe(1)
    const allReport = JSON.parse(allRes.text)
    const agyTarget = allReport.targets.find((t) => t.id === 'agy')
    expect(agyTarget.url).toBeUndefined()
    expect(agyTarget.checks.some((c) => c.message.includes('尚未配置 Antigravity'))).toBe(true)
  })

  it('用户设置停用了、项目的设置又启用时提醒', async () => {
    settings({ enabledPlugins: { 'kioku@kioku': true }, autoMemoryEnabled: false })
    mkdirSync(join(dir, '.claude'))
    writeFileSync(join(dir, '.claude', 'settings.json'), '{"autoMemoryEnabled":true}')
    const result = await run(['claude-code'])
    expect(result.code).toBe(0)
    expect(result.text).toContain(
      '! Claude Code 的自动记忆（auto memory）在用户设置里停用了，项目的 .claude/settings.json 又启用了它',
    )
    expect(result.text).not.toContain('已停用（')
  })

  it('设置文件坏了是 ✗', async () => {
    writeFileSync(join(dir, 'settings.json'), '{ 坏的')
    const result = await run(['claude-code'])
    expect(result.code).toBe(1)
    expect(result.text).toMatch(/✗ .*不是 JSON 对象/)
  })

  it('完全未配置且本机无客户端时输出通用引导提示与环境变量误配附注', async () => {
    const emptyBin = join(dir, 'empty-bin')
    mkdirSync(emptyBin, { recursive: true })
    env = {
      HOME: join(dir, 'empty-home'),
      USERPROFILE: join(dir, 'empty-home'),
      LOCALAPPDATA: join(dir, 'empty-local'),
      APPDATA: join(dir, 'empty-roaming'),
      PATH: emptyBin,
      KIOKU_CONFIG_DIR: join(dir, 'empty-kioku'),
      CLAUDE_CONFIG_DIR: join(dir, 'empty-claude'),
      CODEX_HOME: join(dir, 'empty-codex'),
      PI_CODING_AGENT_DIR: join(dir, 'empty-pi'),
      HERMES_HOME: join(dir, 'empty-hermes'),
      OPENCLAW_HOME: join(dir, 'empty-openclaw'),
      DSH_HOME: join(dir, 'empty-dsh'),
      OPENCODE_CONFIG_DIR: join(dir, 'empty-opencode'),
      GEMINI_CLI_HOME: join(dir, 'empty-gemini'),
      AGY_HOME: join(dir, 'empty-agy'),
      ZCODE_HOME: join(dir, 'empty-zcode'),
      KIOKU_URL: base,
    }
    const result = await run()
    expect(result.code).toBe(1)
    expect(result.text).toContain('尚未配置 Kioku 服务地址与客户端：运行 kioku 打开控制台配置')
    expect(result.text).toContain('检测到环境变量 KIOKU_URL，Kioku 使用 KIOKU_SERVER_URL')
    expect(result.text).not.toContain('在 Claude Code 里启用 kioku 插件')
  })

  it('whoami 返回服务端默认语言时展示清洗后的语言信息并写入 JSON 报告', async () => {
    settings({ enabledPlugins: { 'kioku@kioku': true }, autoMemoryEnabled: false })
    reply = () => ({ status: 200, body: { ...WHO, locale: 'zh-CN' } })

    const zhRes = await run(['claude-code'])
    expect(zhRes.code).toBe(0)
    expect(zhRes.lines).toContain('  服务端语言：简体中文（zh-CN）')

    const jsonRes = await run(['claude-code', '--json'])
    const parsed = JSON.parse(jsonRes.text)
    expect(parsed.targets[0].serverLocale).toBe('zh-CN')

    env = { ...env, KIOKU_LANG: 'en' }
    reply = () => ({ status: 200, body: { ...WHO, locale: 'en' } })
    const enRes = await run(['claude-code'])
    expect(enRes.code).toBe(0)
    expect(enRes.lines).toContain('  Server language: English (en)')

    env = { ...env, KIOKU_LANG: 'zh-TW' }
    reply = () => ({ status: 200, body: { ...WHO, locale: 'zh-TW' } })
    const twRes = await run(['claude-code'])
    expect(twRes.code).toBe(0)
    expect(twRes.lines).toContain('  服務端語言：繁體中文（zh-TW）')

    env = { ...env, KIOKU_LANG: 'en' }
    reply = () => ({ status: 200, body: { ...WHO, locale: 'ja-JP\n\x1b[31mfake' } })
    const dirtyRes = await run(['claude-code'])
    expect(dirtyRes.code).toBe(0)
    expect(dirtyRes.lines).toContain('  Server language: ja-JP [31mfake')
    expect(dirtyRes.text).not.toContain('\x1b')
  })

  it('实例停用托管凭据时以中性说明展示实例已停用并写入 JSON 报告，不触发告警', async () => {
    settings({ enabledPlugins: { 'kioku@kioku': true }, autoMemoryEnabled: false })
    reply = () => ({
      status: 200,
      body: {
        ...WHO,
        features: { credentials: false },
      },
    })

    const zhRes = await run(['claude-code'])
    expect(zhRes.code).toBe(0)
    expect(zhRes.lines).toContain('  凭据权限：实例已停用')
    expect(zhRes.text).not.toMatch(/^! /m)

    const jsonRes = await run(['claude-code', '--json'])
    expect(jsonRes.code).toBe(0)
    const parsed = JSON.parse(jsonRes.text)
    expect(parsed.targets[0].features).toEqual({ credentials: false })

    env = { ...env, KIOKU_LANG: 'zh-TW' }
    const twRes = await run(['claude-code'])
    expect(twRes.code).toBe(0)
    expect(twRes.lines).toContain('  憑證權限：執行個體已停用')

    env = { ...env, KIOKU_LANG: 'en' }
    const enRes = await run(['claude-code'])
    expect(enRes.code).toBe(0)
    expect(enRes.lines).toContain('  Credentials: Disabled on server')
  })
})
