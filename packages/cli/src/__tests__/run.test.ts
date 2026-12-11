import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { main } from '../index.ts'
import type { Env } from '../types.ts'

let server: Server
let base: string
let requests: Array<{ url: string | undefined; auth: string | undefined; body: unknown }> = []

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => (raw += chunk))
    req.on('end', () => {
      const body = JSON.parse(raw || '{}') as {
        refs?: Array<{ identifier: string; field?: string }>
      }
      requests.push({ url: req.url, auth: req.headers.authorization, body })
      if (req.url === '/v1/credentials/resolve') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            values: (body.refs ?? []).map((ref) => ({
              identifier: ref.identifier,
              field: ref.field ?? 'value',
              value: 'resolved-secret-val',
            })),
            expired: [],
          }),
        )
        return
      }
      res.writeHead(404)
      res.end()
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address()
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`
})

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

let dir: string
beforeEach(() => {
  requests = []
  dir = mkdtempSync(join(tmpdir(), 'kioku-cli-run-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function baseEnv(extra: Env = {}): Env {
  return {
    PATH: process.env.PATH,
    KIOKU_CONFIG_DIR: join(dir, 'config'),
    HERMES_HOME: join(dir, 'hermes'),
    KIOKU_LANG: 'zh-CN',
    ...extra,
  }
}

function makeIo() {
  let stdout = ''
  let stderr = ''
  const stdin = Object.assign(Readable.from([]), { isTTY: false })
  return {
    out: { write: (chunk: string) => (stdout += chunk) },
    err: { write: (chunk: string) => (stderr += chunk) },
    stdin,
    get stdout() {
      return stdout
    },
    get stderr() {
      return stderr
    },
  }
}

describe('完整 CLI kioku run 接入 resolveIdentity 本地 profile 回退', () => {
  it('无环境变量时自动选用唯一已配置客户端，支持 Hermes .env 与 --platform，多客户端非 TTY 时报指引错误', async () => {
    const cfgDir = join(dir, 'config')
    mkdirSync(cfgDir, { recursive: true })
    writeFileSync(
      join(cfgDir, 'codex.json'),
      JSON.stringify({ serverUrl: base, apiKey: 'kioku_cli_codex_key' }),
    )

    // 1. 仅有一个已配置客户端（codex）时自动鉴权运行
    const io1 = makeIo()
    const code1 = await main(
      ['run', '-e', 'DB_PASS=prod-db', '--', process.execPath, '-e', 'process.exit(0)'],
      { env: baseEnv(), out: io1.out, err: io1.err, stdin: io1.stdin },
    )
    expect(code1).toBe(0)
    expect(io1.stderr).toBe('')
    expect(requests).toHaveLength(1)
    expect(requests[0].auth).toBe('Bearer kioku_cli_codex_key')

    // 2. 新增 Hermes .env 配置后变为多客户端：非 TTY 报 --platform 指引
    const hermesDir = join(dir, 'hermes')
    mkdirSync(hermesDir, { recursive: true })
    writeFileSync(
      join(hermesDir, '.env'),
      `KIOKU_SERVER_URL=${base}\nKIOKU_API_KEY=kioku_cli_hermes_key\n`,
    )
    requests = []
    const io2 = makeIo()
    const code2 = await main(
      ['run', '-e', 'DB_PASS=prod-db', '--', process.execPath, '-e', 'process.exit(0)'],
      { env: baseEnv(), out: io2.out, err: io2.err, stdin: io2.stdin },
    )
    expect(code2).toBe(2)
    expect(io2.stderr).toContain('--platform')
    expect(io2.stderr).toContain('codex')
    expect(io2.stderr).toContain('hermes')
    expect(requests).toHaveLength(0)

    // 3. 显式 --platform hermes 通过 resolveIdentity 读取 Hermes .env
    const io3 = makeIo()
    const code3 = await main(
      [
        'run',
        '--platform',
        'hermes',
        '-e',
        'DB_PASS=prod-db',
        '--',
        process.execPath,
        '-e',
        'process.exit(0)',
      ],
      { env: baseEnv(), out: io3.out, err: io3.err, stdin: io3.stdin },
    )
    expect(code3).toBe(0)
    expect(requests).toHaveLength(1)
    expect(requests[0].auth).toBe('Bearer kioku_cli_hermes_key')

    // 4. 非法 --platform 给出用法错误且退出码 2，且只把真正配置过的客户端列为已配置客户端
    requests = []
    const io4 = makeIo()
    const code4 = await main(
      ['run', '--platform', 'nonexistent', '-e', 'DB_PASS=prod-db', '--', 'true'],
      { env: baseEnv(), out: io4.out, err: io4.err, stdin: io4.stdin },
    )
    expect(code4).toBe(2)
    expect(io4.stderr).toContain('--platform')
    expect(io4.stderr).toContain('codex')
    expect(io4.stderr).toContain('hermes')
    expect(requests).toHaveLength(0)

    // 5. 显式指定 KIOKU_PLATFORM 指向损坏的 profile 时必须直接报 JSON 错误，绝不静默切到其他已配置客户端
    writeFileSync(join(cfgDir, 'opencode.json'), '{broken-json')
    requests = []
    const io5 = makeIo()
    const code5 = await main(['run', '-e', 'DB_PASS=prod-db', '--', 'true'], {
      env: { ...baseEnv(), KIOKU_PLATFORM: 'opencode' },
      out: io5.out,
      err: io5.err,
      stdin: io5.stdin,
    })
    expect(code5).toBe(2)
    expect(io5.stderr).toContain('不是合法的 JSON')
    expect(requests).toHaveLength(0)

    // 6. 非法 KIOKU_PLATFORM 明确指出 KIOKU_PLATFORM 来源且不打印完整 run 用法
    requests = []
    const io6 = makeIo()
    const code6 = await main(['run', '-e', 'DB_PASS=prod-db', '--', 'true'], {
      env: { ...baseEnv(), KIOKU_PLATFORM: 'Bad!' },
      out: io6.out,
      err: io6.err,
      stdin: io6.stdin,
    })
    expect(code6).toBe(2)
    expect(io6.stderr).toContain('KIOKU_PLATFORM')
    expect(io6.stderr).not.toContain('--platform')
    expect(io6.stderr).not.toContain('用法：')
    expect(requests).toHaveLength(0)
  })
})
