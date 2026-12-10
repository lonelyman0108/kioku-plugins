import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  explained,
  newerServerText,
  olderServerText,
  probeServer,
  unavailableText,
  whoami,
} from '../api.ts'
import { clean } from '../clean.ts'
import { credLsCommand, credSetCommand } from '../commands/cred.ts'
import { langCommand, parseLangArgs, resolveLocaleSource } from '../commands/lang.ts'
import { bootCommand, getCommand, lsCommand, searchCommand } from '../commands/memory.ts'
import { statusCommand } from '../commands/status.ts'
import { UsageError, writeProfile } from '../core.ts'
import { doctor } from '../doctor.ts'
import {
  getLocale,
  localeConfigFile,
  readLocalePreferenceSync,
  setLocale,
  writeLocalePreference,
} from '../i18n/index.ts'
import { importMemories } from '../import.ts'
import { extractGlobalLangFlag, getOverview, main } from '../index.ts'
import type { PlatformRow } from '../panel.ts'
import { CANCEL, type PromptsUi } from '../prompts.ts'
import type { Env } from '../types.ts'
import { createTheme } from '../ui/theme.ts'
import { renderTuiFrame, runTui, type TuiDeps, type TuiState } from '../ui/tui.ts'
import { displayWidth, stripAnsi } from '../ui/width.ts'
import { wizard } from '../wizard.ts'

const CLI_SRC_DIR = dirname(dirname(fileURLToPath(import.meta.url)))
const KEY = 'kioku_i18n_test_key'

function createBufferWriter(options: { isTTY?: boolean; columns?: number; rows?: number } = {}) {
  let text = ''
  const writer = {
    isTTY: options.isTTY ?? false,
    ...(options.columns !== undefined ? { columns: options.columns } : {}),
    ...(options.rows !== undefined ? { rows: options.rows } : {}),
    write(chunk: string) {
      text += chunk
      return true
    },
    output() {
      return text
    },
    clear() {
      text = ''
    },
  }
  return writer
}

function createFakeTty(columns = 104, rows = 28) {
  const ttyIn = Object.assign(new EventEmitter(), {
    isTTY: true,
    isRaw: false,
    setRawMode(flag: boolean) {
      this.isRaw = flag
    },
    resume() {},
    pause() {},
    async *[Symbol.asyncIterator](): AsyncGenerator<Buffer | string> {},
  })
  const writes: string[] = []
  const out = Object.assign(new EventEmitter(), {
    isTTY: true,
    columns,
    rows,
    write(chunk: string) {
      writes.push(chunk)
      return true
    },
  })
  return { ttyIn, out, writes }
}

interface RecordedReq {
  method: string
  url: string
  acceptLanguage: string | undefined
  auth: string | undefined
  body: Record<string, unknown> | null
}

let server: Server
let base: string
let requests: RecordedReq[] = []

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => (raw += chunk))
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null
      const acceptHeader = req.headers['accept-language']
      requests.push({
        method: req.method ?? 'GET',
        url: `${url.pathname}${url.search}`,
        acceptLanguage: Array.isArray(acceptHeader) ? acceptHeader[0] : acceptHeader,
        auth: req.headers.authorization,
        body,
      })

      const send = (status: number, payload: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(payload))
      }

      if (url.pathname === '/v1/health') {
        return send(200, { status: 'ok', version: '0.6.1', api: 3 })
      }
      if (url.pathname === '/v1/setup/status') {
        return send(200, { needsSetup: false })
      }
      if (url.pathname === '/v1/whoami') {
        return send(200, {
          accountName: 'owner',
          key: {
            id: 'key-1',
            name: 'CLI Key',
            prefix: 'kioku_i18n',
            runtimeFamily: 'codex',
            envs: [],
            allowedRealms: null,
            canWrite: true,
            canResolveCredentials: true,
          },
          client: {
            slug: 'codex',
            name: 'Codex',
            runtimeFamily: 'codex',
          },
        })
      }
      if (url.pathname === '/v1/credentials' && req.method === 'GET') {
        return send(200, {
          items: [
            {
              id: '11111111-1111-4111-8111-111111111111',
              slug: 'gh-token',
              label: 'GitHub Token',
              description: null,
              kind: 'api',
              primaryField: 'token',
              fieldMeta: [{ name: 'token', label: 'Token', secret: true }],
              provider: 'builtin',
              externalRef: null,
              allowedRealms: null,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-02T00:00:00.000Z',
            },
          ],
        })
      }
      if (url.pathname.startsWith('/v1/credentials/') && req.method === 'PUT') {
        const slug = decodeURIComponent(url.pathname.slice('/v1/credentials/'.length))
        return send(201, {
          id: '22222222-2222-4222-8222-222222222222',
          slug,
          label: body?.label ?? 'API Secret',
          description: null,
          kind: body?.kind ?? 'api',
          primaryField: 'token',
          fieldMeta: [{ name: 'token', label: 'Token', secret: true }],
          provider: 'builtin',
          externalRef: null,
          allowedRealms: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z',
        })
      }
      if (url.pathname === '/v1/recall' && req.method === 'POST') {
        return send(200, {
          candidates: [
            {
              shortId: 'm-abc123',
              title: 'Commit style',
              summary: 'Concise commits',
              content: 'Use concise commit messages.',
              kind: 'entry',
              bootMode: 'full',
              topics: ['workflow'],
              projects: ['kioku'],
              envs: [],
              realms: [],
              runtimes: [],
              score: 0.91,
              updatedAt: '2026-01-02T00:00:00.000Z',
            },
          ],
        })
      }
      if (url.pathname === '/v1/boot' && req.method === 'GET') {
        return send(200, {
          boot: '# Pinned Preferences\nUse concise commits.',
          entries: [
            {
              shortId: 'm-abc123',
              title: 'Commit style',
              bootMode: 'full',
              summary: 'Concise commits',
              content: 'Use concise commits.',
              projects: [],
              envs: [],
              realms: [],
              runtimes: [],
            },
          ],
          recentEpisodes: [],
        })
      }
      if (url.pathname === '/v1/entries' && req.method === 'GET') {
        return send(200, {
          items: [
            {
              shortId: 'm-abc123',
              title: 'Commit style',
              summary: 'Concise commits',
              kind: 'entry',
              bootMode: 'full',
              topics: ['workflow'],
              projects: ['kioku'],
              envs: [],
              realms: [],
              runtimes: [],
              updatedAt: '2026-01-02T00:00:00.000Z',
            },
          ],
          total: 1,
        })
      }
      if (url.pathname === '/v1/mcp' && req.method === 'POST') {
        const rpcId = body?.id ?? 1
        const params = (body?.params ?? {}) as { name?: string }
        if (params.name === 'recall') {
          return send(200, {
            jsonrpc: '2.0',
            id: rpcId,
            result: {
              content: [{ type: 'text', text: 'recalled' }],
              structuredContent: {
                results: [
                  {
                    shortId: 'm-abc123',
                    title: 'Commit style',
                    summary: 'Concise commits',
                    content: 'Use concise commit messages.',
                    topics: ['workflow'],
                    projects: ['kioku'],
                    envs: [],
                    realms: [],
                    runtimes: [],
                    score: 0.91,
                  },
                ],
              },
            },
          })
        }
        if (params.name === 'kioku_browse') {
          return send(200, {
            jsonrpc: '2.0',
            id: rpcId,
            result: {
              content: [{ type: 'text', text: 'browse' }],
              structuredContent: {
                groupBy: 'topic',
                total: 1,
                groups: [
                  {
                    key: 'workflow',
                    count: 1,
                    items: [
                      {
                        shortId: 'm-abc123',
                        title: 'Commit style',
                        summary: 'Concise commits',
                        kind: 'entry',
                        bootMode: 'full',
                        topics: ['workflow'],
                        projects: ['kioku'],
                        envs: [],
                        realms: [],
                        runtimes: [],
                        updatedAt: '2026-01-02T00:00:00.000Z',
                      },
                    ],
                  },
                ],
              },
            },
          })
        }
        if (params.name === 'kioku_get') {
          return send(200, {
            jsonrpc: '2.0',
            id: rpcId,
            result: {
              content: [{ type: 'text', text: 'entry' }],
              structuredContent: {
                entry: {
                  shortId: 'm-abc123',
                  title: 'Commit style',
                  summary: 'Concise commits',
                  content: 'Use concise commit messages.',
                  kind: 'entry',
                  bootMode: 'full',
                  topics: ['workflow'],
                  projects: ['kioku'],
                  envs: [],
                  realms: [],
                  runtimes: [],
                  version: 2,
                  updatedAt: '2026-01-02T00:00:00.000Z',
                },
                outgoing: [],
                incoming: [],
              },
            },
          })
        }
        return send(200, {
          jsonrpc: '2.0',
          id: rpcId,
          result: { tools: [{ name: 'recall' }, { name: 'get_entry' }] },
        })
      }
      send(404, { error: 'not found' })
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address() as { port: number }
  base = `http://127.0.0.1:${addr.port}`
})

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

let dir: string
let baseEnv: Env

beforeEach(() => {
  requests = []
  dir = mkdtempSync(join(tmpdir(), 'kioku-cli-i18n-suite-'))
  baseEnv = {
    HOME: join(dir, 'home'),
    KIOKU_CONFIG_DIR: join(dir, 'kioku'),
    CLAUDE_CONFIG_DIR: join(dir, 'claude'),
    CODEX_HOME: join(dir, 'codex'),
    HERMES_HOME: join(dir, 'hermes'),
    OPENCLAW_STATE_DIR: join(dir, 'openclaw'),
    XDG_CONFIG_HOME: join(dir, 'xdg'),
    PI_CODING_AGENT_DIR: join(dir, 'pi'),
    DSH_HOME: join(dir, 'dsh'),
    GEMINI_CLI_HOME: join(dir, 'gemini'),
    AGY_HOME: join(dir, 'agy'),
    ZCODE_HOME: join(dir, 'zcode'),
  }
  mkdirSync(baseEnv.HOME!, { recursive: true })
  setLocale(null)
})

afterEach(() => {
  setLocale(null)
  rmSync(dir, { recursive: true, force: true })
})

describe('全局 --lang / --locale 标志与主入口分发', () => {
  it('extractGlobalLangFlag 正确提取标志、在 -- 处停止并跳过其他带值选项', () => {
    expect(extractGlobalLangFlag(['--lang', 'en', 'doctor'])).toEqual({
      ok: true,
      flag: 'en',
      argv: ['doctor'],
    })
    expect(extractGlobalLangFlag(['--locale=zh-TW', 'status', '--json'])).toEqual({
      ok: true,
      flag: 'zh-TW',
      argv: ['status', '--json'],
    })
    expect(extractGlobalLangFlag(['--lang', 'auto', 'lang'])).toEqual({
      ok: true,
      flag: 'auto',
      argv: ['lang'],
    })
    expect(extractGlobalLangFlag(['run', '--', 'echo', '--lang', 'en'])).toEqual({
      ok: true,
      argv: ['run', '--', 'echo', '--lang', 'en'],
    })
    expect(extractGlobalLangFlag(['status', '--server-url', '--lang', '--lang', 'en'])).toEqual({
      ok: true,
      flag: 'en',
      argv: ['status', '--server-url', '--lang'],
    })
    expect(extractGlobalLangFlag(['--lang', 'zh_TW', '--help'])).toEqual({
      ok: true,
      flag: 'zh_TW',
      argv: ['--help'],
    })
    expect(extractGlobalLangFlag(['--lang=en-US', '--help'])).toEqual({
      ok: true,
      flag: 'en-US',
      argv: ['--help'],
    })
    expect(
      extractGlobalLangFlag([
        'edit',
        'm-234567',
        '--replace',
        '--lang',
        '--locale',
        '--lang',
        'en',
      ]),
    ).toEqual({
      ok: true,
      flag: 'en',
      argv: ['edit', 'm-234567', '--replace', '--lang', '--locale'],
    })
    expect(
      extractGlobalLangFlag([
        'boot',
        '--device-key',
        '--lang',
        '--budget',
        '6000',
        '--lang',
        'zh-TW',
      ]),
    ).toEqual({
      ok: true,
      flag: 'zh-TW',
      argv: ['boot', '--device-key', '--lang', '--budget', '6000'],
    })
  })

  it('extractGlobalLangFlag 遇到缺值或非法语言代码时返回结构化错误', () => {
    expect(extractGlobalLangFlag(['--lang'])).toEqual({
      ok: false,
      error: 'missing',
      flagName: '--lang',
    })
    expect(extractGlobalLangFlag(['--locale=fr'])).toEqual({
      ok: false,
      error: 'invalid',
      flagName: '--locale',
      value: 'fr',
    })
  })

  it('main 支持 --lang 三语总览与子命令帮助，并在退出时恢复原全局语言', async () => {
    setLocale('zh-TW')
    const outEn = createBufferWriter()
    const errEn = createBufferWriter()
    const codeEn = await main(['--lang', 'en', '--help'], {
      env: baseEnv,
      out: outEn,
      err: errEn,
    })
    expect(codeEn).toBe(0)
    expect(outEn.output()).toContain('Usage: kioku <command>')
    expect(outEn.output()).toContain('lang        View or set the display language')
    expect(outEn.output()).toContain('--lang / --locale')
    expect(getLocale()).toBe('zh-TW')

    const outTw = createBufferWriter()
    expect(await main(['--lang=zh-TW', '--help'], { env: baseEnv, out: outTw, err: errEn })).toBe(0)
    expect(outTw.output()).toContain('用法：kioku <子命令> [參數…]')
    expect(outTw.output()).toContain('檢視或設定命令列與外掛的顯示語言')

    const outCn = createBufferWriter()
    expect(
      await main(['--lang', 'zh-CN', '--help'], { env: baseEnv, out: outCn, err: errEn }),
    ).toBe(0)
    expect(outCn.output()).toContain('用法：kioku <子命令> [参数…]')
    expect(outCn.output()).toContain('查看或设置命令行与插件的显示语言')
    expect(getOverview('en')).toContain('Usage: kioku <command>')

    const outDoc = createBufferWriter()
    expect(
      await main(['--lang', 'en', 'doctor', '--help'], { env: baseEnv, out: outDoc, err: errEn }),
    ).toBe(0)
    expect(outDoc.output()).toContain('Usage: kioku doctor')

    const errBad = createBufferWriter()
    const badCode = await main(['--lang', 'fr', 'status'], {
      env: { ...baseEnv, KIOKU_LANG: 'en' },
      out: createBufferWriter(),
      err: errBad,
    })
    expect(badCode).toBe(2)
    expect(errBad.output()).toContain('Unsupported language fr')

    const errUnknown = createBufferWriter()
    expect(
      await main(['--lang', 'en', 'no-such-cmd'], {
        env: baseEnv,
        out: createBufferWriter(),
        err: errUnknown,
      }),
    ).toBe(2)
    expect(errUnknown.output()).toContain('kioku: unknown subcommand no-such-cmd')
    expect(getLocale()).toBe('zh-TW')
  })
})

describe('kioku lang 子命令', () => {
  it('无参数在非终端与 --json 下输出当前语言、偏好、来源与配置文件路径', async () => {
    const out = createBufferWriter()
    expect(await langCommand([], { env: { ...baseEnv, KIOKU_LANG: 'en' }, out })).toBe(0)
    expect(out.output()).toContain('Current language: English (en)')
    expect(out.output()).toContain('Saved preference: Follow system (auto)')
    expect(out.output()).toContain('Resolution source: Environment variable')
    expect(out.output()).toContain(localeConfigFile(baseEnv))

    const outJson = createBufferWriter()
    expect(
      await langCommand(['--json'], {
        env: { ...baseEnv, LANG: 'zh_TW.UTF-8' },
        out: outJson,
      }),
    ).toBe(0)
    const parsed = JSON.parse(outJson.output())
    expect(parsed).toEqual({
      locale: 'zh-TW',
      preference: 'auto',
      source: 'system',
      configFile: localeConfigFile(baseEnv),
    })

    expect(resolveLocaleSource(baseEnv, 'en')).toBe('flag')
    expect(resolveLocaleSource({ ...baseEnv, KIOKU_LANG: 'zh-TW' })).toBe('env')
    expect(resolveLocaleSource(baseEnv)).toBe('default')
  })

  it('带目标语言与别名参数时写入偏好并保留 config.json 既有字段', async () => {
    mkdirSync(baseEnv.KIOKU_CONFIG_DIR!, { recursive: true })
    writeFileSync(
      localeConfigFile(baseEnv),
      JSON.stringify({ serverUrl: 'https://kioku.example.com' }, null, 2),
    )

    const outTw = createBufferWriter()
    expect(await langCommand(['zh_TW'], { env: baseEnv, out: outTw })).toBe(0)
    expect(readLocalePreferenceSync(baseEnv)).toBe('zh-TW')
    expect(outTw.output()).toContain('已將語言偏好設為 繁體中文（zh-TW）')
    const saved = JSON.parse(readFileSync(localeConfigFile(baseEnv), 'utf8'))
    expect(saved.serverUrl).toBe('https://kioku.example.com')
    expect(saved.locale).toBe('zh-TW')
    expect(resolveLocaleSource(baseEnv)).toBe('config')

    const outEn = createBufferWriter()
    expect(await langCommand(['en-US', '--json'], { env: baseEnv, out: outEn })).toBe(0)
    expect(JSON.parse(outEn.output())).toMatchObject({ locale: 'en', preference: 'en' })
    expect(readLocalePreferenceSync(baseEnv)).toBe('en')

    const outAuto = createBufferWriter()
    expect(
      await langCommand(['system'], { env: { ...baseEnv, LANG: 'en_US.UTF-8' }, out: outAuto }),
    ).toBe(0)
    expect(readLocalePreferenceSync(baseEnv)).toBe('auto')
    expect(outAuto.output()).toContain('follow system (auto)')
    expect(outAuto.output()).toContain('English (en)')
  })

  it('存在 KIOKU_LANG 时执行 kioku lang auto / system 仍按系统语言回显', async () => {
    const envWithOverride: Env = {
      ...baseEnv,
      KIOKU_LANG: 'zh-TW',
      LANG: 'en_US.UTF-8',
    }

    const outAuto = createBufferWriter()
    expect(await langCommand(['auto'], { env: envWithOverride, out: outAuto })).toBe(0)
    expect(readLocalePreferenceSync(baseEnv)).toBe('auto')
    expect(outAuto.output()).toContain('English (en)')
    expect(outAuto.output()).not.toContain('繁體中文')

    const outSystem = createBufferWriter()
    expect(await langCommand(['system'], { env: envWithOverride, out: outSystem })).toBe(0)
    expect(readLocalePreferenceSync(baseEnv)).toBe('auto')
    expect(outSystem.output()).toContain('English (en)')
    expect(outSystem.output()).not.toContain('繁體中文')

    const outJson = createBufferWriter()
    expect(await langCommand(['auto', '--json'], { env: envWithOverride, out: outJson })).toBe(0)
    expect(JSON.parse(outJson.output())).toMatchObject({ locale: 'en', preference: 'auto' })
  })

  it('交互模式展示四个选项并保存选择，取消时不改写配置', async () => {
    const seenOptions: Array<{ value: string; label: string }> = []
    const makeUi = (choice: string | symbol): PromptsUi => ({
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
      select: async (cfg) => {
        seenOptions.splice(
          0,
          seenOptions.length,
          ...cfg.options.map((o) => ({ value: String(o.value), label: o.label })),
        )
        return choice as never
      },
      multiselect: async () => CANCEL,
      confirm: async () => CANCEL,
      text: async () => CANCEL,
      password: async () => CANCEL,
      spinner: () => ({ start: () => {}, stop: () => {}, message: () => {} }),
    })

    const outCancel = createBufferWriter({ isTTY: true })
    expect(
      await langCommand([], {
        env: { ...baseEnv, KIOKU_LANG: 'en' },
        out: outCancel,
        ui: makeUi(CANCEL),
      }),
    ).toBe(0)
    expect(outCancel.output()).toContain('Operation cancelled')
    expect(readLocalePreferenceSync(baseEnv)).toBeNull()
    expect(seenOptions.map((o) => o.value)).toEqual(['zh-CN', 'zh-TW', 'en', 'auto'])

    const outPick = createBufferWriter({ isTTY: true })
    expect(
      await langCommand([], {
        env: baseEnv,
        out: outPick,
        ui: makeUi('zh-TW'),
      }),
    ).toBe(0)
    expect(readLocalePreferenceSync(baseEnv)).toBe('zh-TW')
    expect(outPick.output()).toContain('已將語言偏好設為 繁體中文（zh-TW）')
  })

  it('parseLangArgs 拒绝未知选项、过多参数与不支持的语言', () => {
    expect(() => parseLangArgs(['--bogus'], 'en')).toThrow(UsageError)
    expect(() => parseLangArgs(['--bogus'], 'en')).toThrow('Unknown option --bogus')
    expect(() => parseLangArgs(['en', 'zh-TW'], 'en')).toThrow('Specify at most one language')
    expect(() => parseLangArgs(['ja'], 'zh-TW')).toThrow('不支援的語言 ja')
  })
})

describe('api.ts Accept-Language 请求头与三语错误提示', () => {
  it('probeServer 与 whoami 携带对应语言的 accept-language 请求头', async () => {
    await probeServer(base, 'en')
    await whoami({ url: base, key: KEY }, 'zh-TW')
    expect(requests.map((r) => ({ url: r.url, lang: r.acceptLanguage }))).toEqual([
      { url: '/v1/health', lang: 'en' },
      { url: '/v1/whoami', lang: 'zh-TW' },
    ])
  })

  it('服务端版本与不可用提示按语言返回', async () => {
    expect(olderServerText('0.3.0', 'en')).toContain('Server version is too old (0.3.0)')
    expect(olderServerText('0.3.0', 'zh-TW')).toContain('服務端版本過舊（0.3.0）')
    expect(newerServerText(9, 'en')).toContain('API generation 9')
    expect(newerServerText(9, 'zh-TW')).toContain('第 9 代')
    expect(unavailableText('en')).toContain('database is temporarily unavailable')
    expect(unavailableText('zh-TW')).toContain('資料庫暫時無法連線')
    const err = await explained(base, new Error('raw failure'), 'en')
    expect(err.message).toContain('raw failure')
  })
})

describe('核心命令与子命令在 zh-TW 与 en 下的输出与请求头', () => {
  async function seedProfile(env: Env) {
    await writeProfile('codex', { url: base, key: KEY }, env)
  }

  it('doctor 在 zh-TW 与 en 下输出本地化诊断且不污染全局语言', async () => {
    const envEn: Env = { ...baseEnv, KIOKU_LANG: 'en', KIOKU_SERVER_URL: base, KIOKU_API_KEY: KEY }
    const outEn = createBufferWriter()
    const codeEn = await doctor([], { env: envEn, out: outEn, cwd: dir })
    expect(codeEn).toBe(0)
    expect(outEn.output()).toContain('Server URL')
    expect(outEn.output()).toContain('Access key')
    expect(requests.some((r) => r.url === '/v1/whoami' && r.acceptLanguage === 'en')).toBe(true)
    expect(getLocale()).toBe('zh-CN')

    requests = []
    const envTw: Env = {
      ...baseEnv,
      KIOKU_LANG: 'zh-TW',
      KIOKU_SERVER_URL: base,
      KIOKU_API_KEY: KEY,
    }
    const outTw = createBufferWriter()
    expect(await doctor([], { env: envTw, out: outTw, cwd: dir })).toBe(0)
    expect(outTw.output()).toContain('位址')
    expect(outTw.output()).toContain('存取金鑰可用')
    expect(requests.some((r) => r.url === '/v1/whoami' && r.acceptLanguage === 'zh-TW')).toBe(true)
  })

  it('statusCommand 在 zh-TW 与 en 下携带 Accept-Language 并输出本地化面板', async () => {
    const outEn = createBufferWriter()
    expect(
      await statusCommand(['--server-url', base], {
        env: { ...baseEnv, KIOKU_LANG: 'en' },
        out: outEn,
        cwd: dir,
      }),
    ).toBe(0)
    expect(outEn.output()).toContain('Kioku Status')
    expect(outEn.output()).toContain('Connected')
    expect(outEn.output()).toContain('Local Clients')
    expect(requests.some((r) => r.url === '/v1/health' && r.acceptLanguage === 'en')).toBe(true)

    requests = []
    const outTw = createBufferWriter()
    expect(
      await statusCommand(['--server-url', base], {
        env: { ...baseEnv, KIOKU_LANG: 'zh-TW' },
        out: outTw,
        cwd: dir,
      }),
    ).toBe(0)
    expect(outTw.output()).toContain('Kioku 狀態')
    expect(outTw.output()).toContain('可連線')
    expect(outTw.output()).toContain('本機用戶端')
    expect(requests.some((r) => r.url === '/v1/health' && r.acceptLanguage === 'zh-TW')).toBe(true)
  })

  it('memory 子命令（search / get / ls / boot）支持 zh-TW 与 en 并携带 Accept-Language', async () => {
    await seedProfile(baseEnv)
    const envEn: Env = { ...baseEnv, KIOKU_LANG: 'en' }
    const envTw: Env = { ...baseEnv, KIOKU_LANG: 'zh-TW' }

    const outSearch = createBufferWriter()
    expect(await searchCommand(['commit'], { env: envEn, out: outSearch })).toBe(0)
    expect(outSearch.output()).toContain('Commit style')
    expect(requests.some((r) => r.url === '/v1/recall' && r.acceptLanguage === 'en')).toBe(true)

    requests = []
    const outGet = createBufferWriter()
    expect(await getCommand(['m-abc123'], { env: envTw, out: outGet })).toBe(0)
    expect(outGet.output()).toContain('Commit style')
    expect(requests.some((r) => r.url === '/v1/mcp' && r.acceptLanguage === 'zh-TW')).toBe(true)

    requests = []
    const outLs = createBufferWriter()
    expect(await lsCommand([], { env: envEn, out: outLs })).toBe(0)
    expect(outLs.output()).toContain('Memories (by topic)')
    expect(outLs.output()).toContain('Commit style')
    expect(requests.some((r) => r.url === '/v1/mcp' && r.acceptLanguage === 'en')).toBe(true)

    requests = []
    const outBoot = createBufferWriter()
    expect(await bootCommand([], { env: envTw, out: outBoot })).toBe(0)
    expect(outBoot.output()).toContain('啟動載入預覽')
    expect(outBoot.output()).toContain('Use concise commits.')
    expect(requests.some((r) => r.url.startsWith('/v1/boot') && r.acceptLanguage === 'zh-TW')).toBe(
      true,
    )
  })

  it('cred 子命令（ls / set）支持 zh-TW 与 en 并携带 Accept-Language', async () => {
    await seedProfile(baseEnv)
    const outLsEn = createBufferWriter()
    expect(await credLsCommand([], { env: { ...baseEnv, KIOKU_LANG: 'en' }, out: outLsEn })).toBe(0)
    expect(outLsEn.output()).toContain('Managed Credentials (1)')
    expect(outLsEn.output()).toContain('gh-token')
    expect(outLsEn.output()).toContain('Allowed realms: Unscoped')
    expect(requests.some((r) => r.url === '/v1/credentials' && r.acceptLanguage === 'en')).toBe(
      true,
    )

    requests = []
    const outSetTw = createBufferWriter()
    expect(
      await credSetCommand(
        ['api-secret', '--kind', 'api', '--label', 'API', '--field', 'token=demo-secret'],
        { env: { ...baseEnv, KIOKU_LANG: 'zh-TW' }, out: outSetTw },
      ),
    ).toBe(0)
    expect(outSetTw.output()).toContain('已建立加密憑證')
    expect(
      requests.some((r) => r.url === '/v1/credentials/api-secret' && r.acceptLanguage === 'zh-TW'),
    ).toBe(true)
  })

  it('clean 与 importMemories 在 zh-TW 与 en 下输出本地化文案', async () => {
    await seedProfile(baseEnv)
    const outCleanEn = createBufferWriter()
    expect(
      await clean(['--dry-run'], {
        env: { ...baseEnv, KIOKU_LANG: 'en' },
        out: outCleanEn,
        cwd: dir,
      }),
    ).toBe(0)
    expect(outCleanEn.output()).toContain('No conflicting memory tools found')

    const outCleanTw = createBufferWriter()
    expect(
      await clean(['--dry-run'], {
        env: { ...baseEnv, KIOKU_LANG: 'zh-TW' },
        out: outCleanTw,
        cwd: dir,
      }),
    ).toBe(0)
    expect(outCleanTw.output()).toContain('未發現衝突的記憶工具')

    // 来源目录不存在时输出本地化错误
    await expect(
      importMemories(['--from', 'claude-code', '--dry-run'], {
        env: { ...baseEnv, KIOKU_LANG: 'en' },
        out: createBufferWriter(),
      }),
    ).rejects.toThrow('Claude Code auto-memory not found')

    // 来源目录存在但为空时正常返回本地化提示
    mkdirSync(join(baseEnv.CLAUDE_CONFIG_DIR!, 'projects'), { recursive: true })
    const outImpEn = createBufferWriter()
    expect(
      await importMemories(['--from', 'claude-code', '--dry-run'], {
        env: { ...baseEnv, KIOKU_LANG: 'en' },
        out: outImpEn,
      }),
    ).toBe(0)
    expect(outImpEn.output()).toContain('Claude Code')

    const outImpTw = createBufferWriter()
    expect(
      await importMemories(['--from', 'claude-code', '--dry-run'], {
        env: { ...baseEnv, KIOKU_LANG: 'zh-TW' },
        out: outImpTw,
      }),
    ).toBe(0)
    expect(outImpTw.output()).toContain('Claude Code')
  })
})

describe('TUI 与向导三语渲染与交互式语言切换', () => {
  function sampleState(locale: 'zh-CN' | 'zh-TW' | 'en'): TuiState {
    const platforms: PlatformRow[] = [
      {
        id: 'claude-code',
        name: 'Claude Code',
        present: true,
        connection: 'ok',
        who: {
          accountName: 'owner',
          key: {
            id: 'k1',
            name: 'Claude Code',
            prefix: 'kioku_cc',
            runtimeFamily: 'claudecode',
            envs: [],
            allowedRealms: null,
            canWrite: true,
            canResolveCredentials: false,
          },
          client: { slug: 'cc', name: 'Claude Code', runtimeFamily: 'claudecode' },
        },
        plugin: true,
        memory: 'off',
        local: 3,
      },
      {
        id: 'codex',
        name: 'Codex',
        present: true,
        connection: 'none',
        plugin: false,
        memory: 'on',
      },
    ]
    return {
      version: '0.6.1',
      url: 'https://kioku.example.com',
      server: {
        url: 'https://kioku.example.com',
        reachable: true,
        version: '0.6.1',
        problem: null,
        needsSetup: false,
      },
      serverEnvHint: null,
      platforms,
      selectedId: 'claude-code',
      showUninstalled: false,
      listScroll: 0,
      detailScroll: 0,
      spinnerFrame: 0,
      busyLabel: null,
      toast: null,
      resultsById: {},
      pendingById: {},
      modal: null,
      locale,
    }
  }

  it('renderTuiFrame 在 80 / 100 / 120 列与三种语言下均保持边框对齐且包含语言快捷键', () => {
    const expectedFooter: Record<'zh-CN' | 'zh-TW' | 'en', RegExp> = {
      'zh-CN': /\[?L\]?\s+语言/,
      'zh-TW': /\[?L\]?\s+語言/,
      en: /\[?L\]?\s+Language/,
    }
    for (const locale of ['zh-CN', 'zh-TW', 'en'] as const) {
      for (const columns of [80, 100, 120]) {
        const theme = createTheme({ stream: { isTTY: false }, env: { NO_COLOR: '1' } })
        const lines = renderTuiFrame(sampleState(locale), columns, 26, theme, locale)
        expect(lines.length).toBeLessThanOrEqual(26)
        for (const line of lines) {
          expect(
            displayWidth(stripAnsi(line)),
            `${locale}@${columns} line overflow: ${stripAnsi(line)}`,
          ).toBeLessThanOrEqual(columns)
        }
        const plainFrame = stripAnsi(lines.join('\n'))
        expect(plainFrame).toMatch(expectedFooter[locale])
        expect(plainFrame).toContain('Claude Code')
      }
    }
  })

  it('renderTuiFrame 在 48 / 60 列窄屏与三种语言下不超宽且底部固定保留 [L] 语言键', () => {
    const expectedTail: Record<'zh-CN' | 'zh-TW' | 'en', RegExp> = {
      'zh-CN': /\[?L\]?\s+语言/,
      'zh-TW': /\[?L\]?\s+語言/,
      en: /\[?L\]?\s+Lang/,
    }
    const themes = [
      createTheme({ stream: { isTTY: false }, env: { NO_COLOR: '1' } }),
      createTheme({ color: true, env: { COLORTERM: 'truecolor' } }),
    ]
    for (const locale of ['zh-CN', 'zh-TW', 'en'] as const) {
      for (const columns of [48, 60]) {
        for (const theme of themes) {
          const lines = renderTuiFrame(sampleState(locale), columns, 20, theme, locale)
          expect(lines).toHaveLength(20)
          for (const line of lines) {
            expect(
              displayWidth(stripAnsi(line)),
              `${locale}@${columns} line overflow: ${stripAnsi(line)}`,
            ).toBeLessThanOrEqual(columns)
          }
          const bottomLine = stripAnsi(lines.at(-1) ?? '')
          expect(bottomLine).toMatch(expectedTail[locale])
          expect(bottomLine).toMatch(/\[?\?\]?/)
          expect(bottomLine).toMatch(/\[?q\]?/)
        }
      }
    }
  })

  it('runTui 按 L 打开语言弹窗、Esc 取消、选择 English 后持久化并即时重绘，且小写 l 保留给本机服务', async () => {
    const { ttyIn, out, writes } = createFakeTty(104, 28)
    let localModalOpened = false
    const healthLocales: string[] = []
    const deps: Partial<TuiDeps> = {
      defaultServerUrl: async () => 'https://kioku.example.com',
      serverHealth: async (_url, loc) => {
        healthLocales.push(loc ?? 'none')
        return {
          url: 'https://kioku.example.com',
          reachable: true,
          version: '0.6.1',
          problem: null,
        }
      },
      scanLocalPlatform: async (id) => ({
        row: {
          id,
          name: id === 'codex' ? 'Codex' : id,
          present: id === 'codex',
          connection: 'none',
          plugin: id === 'codex' ? false : null,
          memory: id === 'codex' ? 'on' : null,
        },
        config: null,
      }),
      verifyPlatformRemote: async (row) => row,
      writeLocalePreference: (pref, env) => writeLocalePreference(pref, env),
      local: {
        healthy: async () => {
          localModalOpened = true
          return false
        },
        hasCompose: async () => false,
      } as unknown as TuiDeps['local'],
    }

    const waitOpts = { timeout: 5_000, interval: 20 } as const
    const done = runTui({ env: baseEnv, cwd: dir, stdin: ttyIn, out, deps })
    // 等待初始扫描结束并渲染出主画面与语言快捷键
    await vi.waitFor(() => {
      const latest = stripAnsi(writes.at(-1) ?? '')
      expect(latest).toContain('0.6.1')
      expect(latest).toMatch(/L\s+语言/)
    }, waitOpts)

    // 按 L 打开语言切换弹窗，Esc 取消
    ttyIn.emit('keypress', 'L', { name: 'l', shift: true })
    await vi.waitFor(
      () => expect(stripAnsi(writes.at(-1) ?? '')).toContain('选择显示语言'),
      waitOpts,
    )
    ttyIn.emit('keypress', '\x1b', { name: 'escape' })
    await vi.waitFor(
      () => expect(stripAnsi(writes.at(-1) ?? '')).not.toContain('选择显示语言'),
      waitOpts,
    )
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(readLocalePreferenceSync(baseEnv)).toBeNull()

    // 再次按 L，初始选中项为 auto（索引 3），上移一次到 English（索引 2），按 Enter 确认
    ttyIn.emit('keypress', 'L', { name: 'l', shift: true })
    await vi.waitFor(
      () => expect(stripAnsi(writes.at(-1) ?? '')).toContain('选择显示语言'),
      waitOpts,
    )
    ttyIn.emit('keypress', '', { name: 'up' })
    const afterSwitchMark = writes.length
    ttyIn.emit('keypress', '\r', { name: 'return' })

    await vi.waitFor(() => {
      const rendered = stripAnsi(writes.slice(afterSwitchMark).join('\n'))
      expect(rendered).toContain('Switched to English')
      expect(rendered).toMatch(/L\s+Language/)
      expect(rendered).toContain('Open Codex, trust the three kioku hooks')
      expect(rendered).not.toContain('打开 Codex')
      expect(healthLocales).toContain('en')
    }, waitOpts)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(readLocalePreferenceSync(baseEnv)).toBe('en')
    expect(getLocale()).toBe('en')

    // 小写 l 仍触发本机服务动作
    ttyIn.emit('keypress', 'l', { name: 'l' })
    await vi.waitFor(() => expect(localModalOpened).toBe(true), waitOpts)
    ttyIn.emit('keypress', '\x1b', { name: 'escape' })
    await new Promise<void>((resolve) => setImmediate(resolve))

    ttyIn.emit('keypress', 'q', { name: 'q' })
    expect(await done).toBe(0)
  })

  it('wizard 菜单选择切换语言后保存偏好并即时以新语言渲染后续菜单，且首次未配服务时双语语言项置顶', async () => {
    const prompts: string[] = []
    const menuSnapshots: Array<Array<{ value: string; label: string; hint?: string }>> = []
    const answers = ['lang', 'en', 'exit']
    const ui: PromptsUi = {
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
      select: async (cfg) => {
        prompts.push(cfg.message)
        menuSnapshots.push(
          cfg.options.map((o) => ({ value: String(o.value), label: o.label, hint: o.hint })),
        )
        return (answers.shift() ?? 'exit') as never
      },
      multiselect: async () => CANCEL,
      confirm: async () => false,
      text: async () => CANCEL,
      password: async () => CANCEL,
      spinner: () => ({ start: () => {}, stop: () => {}, message: () => {} }),
    }

    const code = await wizard({
      ui,
      env: baseEnv,
      cwd: dir,
      out: createBufferWriter(),
      deps: {
        defaultServerUrl: async () => 'https://kioku.example.com',
        scan: async () => ({
          url: 'https://kioku.example.com',
          server: {
            url: 'https://kioku.example.com',
            reachable: true,
            version: '0.6.1',
            problem: null,
          },
          platforms: [],
        }),
        writeLocalePreference: (pref, env) => writeLocalePreference(pref, env),
      },
    })
    expect(code).toBe(0)
    expect(readLocalePreferenceSync(baseEnv)).toBe('en')
    expect(prompts[0]).toBe('要做什么')
    expect(prompts[1]).toBe('选择显示语言')
    expect(prompts[2]).toBe('Choose an action')
    // 已配置 url 时 lang 紧挨 exit 之前且使用单语标题
    const configuredMenu = menuSnapshots[0]
    expect(configuredMenu.map((o) => o.value).slice(-2)).toEqual(['lang', 'exit'])
    expect(configuredMenu.find((o) => o.value === 'lang')).toEqual({
      value: 'lang',
      label: '切换语言',
      hint: '简体中文',
    })
    const configuredEnMenu = menuSnapshots[2]
    expect(configuredEnMenu.map((o) => o.value).slice(-2)).toEqual(['lang', 'exit'])
    expect(configuredEnMenu.find((o) => o.value === 'lang')).toEqual({
      value: 'lang',
      label: 'Language',
      hint: 'English',
    })

    // 未配置 url 时首屏双语语言项位于 local / server 之后、exit 之前
    setLocale(null)
    const firstRunMenus: Array<Array<{ value: string; label: string; hint?: string }>> = []
    const firstRunAnswers = ['lang', 'zh-CN', 'exit']
    const firstRunUi: PromptsUi = {
      ...ui,
      select: async (cfg) => {
        firstRunMenus.push(
          cfg.options.map((o) => ({ value: String(o.value), label: o.label, hint: o.hint })),
        )
        return (firstRunAnswers.shift() ?? 'exit') as never
      },
    }
    const firstCode = await wizard({
      ui: firstRunUi,
      env: baseEnv,
      cwd: dir,
      out: createBufferWriter(),
      deps: {
        defaultServerUrl: async () => null,
        scan: async () => ({ server: null, platforms: [] }),
        writeLocalePreference: (pref, env) => writeLocalePreference(pref, env),
      },
    })
    expect(firstCode).toBe(0)
    // 此前 config.json 为 en，首屏英文下应显示 Language / 语言
    const firstMenu = firstRunMenus[0]
    expect(firstMenu.map((o) => o.value).slice(0, 3)).toEqual(['local', 'server', 'lang'])
    expect(firstMenu.findIndex((o) => o.value === 'lang')).toBeLessThan(
      firstMenu.findIndex((o) => o.value === 'exit'),
    )
    expect(firstMenu[2]).toEqual({
      value: 'lang',
      label: 'Language / 语言',
      hint: 'English',
    })
    // 切回简体中文后仍未配置 url，保持在 local / server 之后并使用双语标签
    const afterZhMenu = firstRunMenus[2]
    expect(afterZhMenu.map((o) => o.value).slice(0, 3)).toEqual(['local', 'server', 'lang'])
    expect(afterZhMenu[2]).toEqual({
      value: 'lang',
      label: '切换语言 / Language',
      hint: '简体中文',
    })
  })
})

describe('已国际化 CLI 源码不含遗漏的硬编码中文用户文案', () => {
  const OWNED_FILES = [
    'index.ts',
    'api.ts',
    'clean.ts',
    'conflicts.ts',
    'connect.ts',
    'detection.ts',
    'doctor.ts',
    'files.ts',
    'identity.ts',
    'import.ts',
    'install.ts',
    'installer.ts',
    'legacy.ts',
    'local.ts',
    'login.ts',
    'panel.ts',
    'platforms.ts',
    'prompts.ts',
    'secret.ts',
    'setup.ts',
    'sources.ts',
    'target.ts',
    'wizard.ts',
    'commands/status.ts',
    'commands/manage.ts',
    'commands/memory.ts',
    'commands/migrate.ts',
    'commands/cred.ts',
    'commands/lang.ts',
    'ui/tui.ts',
    'ui/prompts.ts',
    'ui/theme.ts',
  ]

  function stripCommentsAndAllowedRegex(text: string): string {
    let out = ''
    let i = 0
    let inBlock = false
    let quote: '"' | "'" | '`' | null = null
    let inRegex = false
    let inRegexClass = false
    let prevSig = ''
    while (i < text.length) {
      const ch = text[i]
      const next = text[i + 1]
      if (inBlock) {
        if (ch === '*' && next === '/') {
          inBlock = false
          i += 2
          continue
        }
        if (ch === '\n') out += '\n'
        i++
        continue
      }
      if (quote) {
        out += ch
        if (ch === '\\' && i + 1 < text.length) {
          out += text[i + 1]
          i += 2
          continue
        }
        if (ch === quote) {
          quote = null
          prevSig = '"'
        }
        i++
        continue
      }
      if (inRegex) {
        if (ch === '\\' && i + 1 < text.length) {
          i += 2
          continue
        }
        if (ch === '[') inRegexClass = true
        else if (ch === ']' && inRegexClass) inRegexClass = false
        else if (ch === '/' && !inRegexClass) {
          inRegex = false
          prevSig = '/'
        } else if (ch === '\n') {
          inRegex = false
          inRegexClass = false
        }
        i++
        continue
      }
      if (ch === '/' && next === '*') {
        inBlock = true
        i += 2
        continue
      }
      if (ch === '/' && next === '/') {
        while (i < text.length && text[i] !== '\n') i++
        continue
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        quote = ch
        out += ch
        i++
        continue
      }
      if (
        ch === '/' &&
        (!prevSig || '(=,:[!&|?{};\n'.includes(prevSig) || /[+\-*%<>^~!]/.test(prevSig))
      ) {
        inRegex = true
        inRegexClass = false
        i++
        continue
      }
      out += ch
      if (!/[\t ]/.test(ch)) prevSig = ch
      i++
    }
    return out
  }

  it('所有核心、命令与终端界面源文件中不包含中文字符串字面量', () => {
    const hits: string[] = []
    for (const rel of OWNED_FILES) {
      const body = stripCommentsAndAllowedRegex(readFileSync(join(CLI_SRC_DIR, rel), 'utf8'))
      body.split('\n').forEach((line, index) => {
        if (/[\u4e00-\u9fff]/.test(line)) {
          hits.push(`${rel}:${index + 1}: ${line.trim()}`)
        }
      })
    }
    expect(hits).toEqual([])
  })
})
