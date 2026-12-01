import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { launch } from '../command.mjs'
import { loadConfig, NotConfigured } from '../config.mjs'
import {
  DATABASE_UNAVAILABLE_CODE,
  DATABASE_UNAVAILABLE_TEXT,
  DatabaseUnavailable,
  errorKind,
  fetchFailure,
  INVALID_KEY_TEXT,
  KeyRejected,
  KiokuFailure,
  keyFormatError,
  redirectError,
  rejectionOf,
} from '../http.mjs'
import {
  acceptLanguageHeader,
  CORE_MESSAGES,
  createTranslator,
  DEFAULT_LOCALE,
  detectLocale,
  getLocale,
  initLocale,
  interpolate,
  LOCALE_NATIVE_NAMES,
  localeConfigFile,
  normalizeLocale,
  readLocalePreferenceSync,
  setLocale,
  SUPPORTED_LOCALES,
  tCore,
  writeLocalePreference,
} from '../i18n.mjs'
import { postEvent } from '../lifecycle.mjs'
import { mcpCall } from '../mcp.mjs'
import { profileFile, readProfile, serverUrlProblem, writeProfile } from '../profile.mjs'
import { parseRunArgs, runUsage, UsageError } from '../run.mjs'
import { mode } from './fakeCommand.mjs'

const bin = fileURLToPath(new URL('../../bin/kioku', import.meta.url))
const i18nModule = new URL('../i18n.mjs', import.meta.url).href

function spawnNode(args, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { env })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout += chunk))
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.on('close', (code) => resolve({ code, stdout, stderr }))
  })
}

describe('i18n 核心基础能力', () => {
  let dir
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'kioku-i18n-'))
    setLocale(null)
  })
  afterEach(() => {
    setLocale(null)
    rmSync(dir, { recursive: true, force: true })
  })

  it('导出受支持语言常量与原生名称', () => {
    expect(SUPPORTED_LOCALES).toEqual(['zh-CN', 'zh-TW', 'en'])
    expect(DEFAULT_LOCALE).toBe('zh-CN')
    expect(LOCALE_NATIVE_NAMES).toEqual({
      'zh-CN': '简体中文',
      'zh-TW': '繁體中文',
      en: 'English',
    })
  })

  it('normalizeLocale 正确归并各类区域标签并拒绝不支持值', () => {
    for (const input of [
      'zh-TW',
      'zh_TW.UTF-8',
      'zh-TW-u-ca-roc',
      'zh-HK',
      'zh-HK-u-hc-h12',
      'zh_MO.UTF-8',
      'zh-Hant',
      'zh-Hant-TW',
      'zh_Hant_HK@euro',
    ]) {
      expect(normalizeLocale(input), input).toBe('zh-TW')
    }
    for (const input of [
      'zh',
      'zh-CN',
      'zh_CN.UTF-8',
      'zh-CN-u-hc-h23',
      'zh-SG',
      'zh-SG-u-hc-h23',
      'zh-Hans',
      'zh-Hans-CN',
      'zh_Hans_SG.utf8',
    ]) {
      expect(normalizeLocale(input), input).toBe('zh-CN')
    }
    for (const input of ['en', 'en-US', 'en_GB.UTF-8', 'en_AU@euro', 'EN-us']) {
      expect(normalizeLocale(input), input).toBe('en')
    }
    for (const input of [
      '',
      '   ',
      'auto',
      'system',
      'C',
      'POSIX',
      'C.UTF-8',
      'ja-JP',
      'fr-FR',
      null,
      undefined,
      123,
    ]) {
      expect(normalizeLocale(input), String(input)).toBeNull()
    }
  })

  it('config.json 原子读写：保持 0600 权限、保留其他字段并安全处理损坏文件', async () => {
    const env = { KIOKU_CONFIG_DIR: join(dir, 'kioku') }
    const file = localeConfigFile(env)
    expect(file).toBe(join(dir, 'kioku', 'config.json'))
    expect(readLocalePreferenceSync(env)).toBeNull()

    const xdgEnv = { XDG_CONFIG_HOME: join(dir, 'xdg') }
    expect(localeConfigFile(xdgEnv)).toBe(join(dir, 'xdg', 'kioku', 'config.json'))

    await writeLocalePreference('zh-TW', env)
    expect(statSync(file).mode & 0o777).toBe(mode(0o600))
    expect(readLocalePreferenceSync(env)).toBe('zh-TW')

    // 保留已有其他字段
    writeFileSync(file, JSON.stringify({ theme: 'paper', locale: 'zh-TW', extra: { a: 1 } }))
    await writeLocalePreference('en', env)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      theme: 'paper',
      locale: 'en',
      extra: { a: 1 },
    })
    expect(readLocalePreferenceSync(env)).toBe('en')

    await writeLocalePreference('system', env)
    expect(readLocalePreferenceSync(env)).toBe('auto')

    // 损坏 JSON 或非法值时不抛错，返回 null
    writeFileSync(file, '{broken')
    expect(readLocalePreferenceSync(env)).toBeNull()
    writeFileSync(file, JSON.stringify(['not-an-object']))
    expect(readLocalePreferenceSync(env)).toBeNull()
    writeFileSync(file, JSON.stringify({ locale: 'fr' }))
    expect(readLocalePreferenceSync(env)).toBeNull()

    await expect(writeLocalePreference('fr', env)).rejects.toThrow()
  })

  it('detectLocale 按优先级链解析：flag > KIOKU_LANG/KIOKU_LOCALE > config.json > POSIX > fallback', async () => {
    const cfgDir = join(dir, 'cfg')
    const baseEnv = { KIOKU_CONFIG_DIR: cfgDir }
    await writeLocalePreference('zh-TW', baseEnv)

    // 1. flag 最高优先级
    expect(
      detectLocale({ ...baseEnv, KIOKU_LANG: 'en', LANG: 'zh_CN.UTF-8' }, { flag: 'zh-CN' }),
    ).toBe('zh-CN')
    // flag=auto 跳过 KIOKU_LANG 与保存配置，直达 POSIX
    expect(
      detectLocale({ ...baseEnv, KIOKU_LANG: 'zh-CN', LANG: 'en_US.UTF-8' }, { flag: 'auto' }),
    ).toBe('en')
    expect(
      detectLocale({ ...baseEnv, KIOKU_LANG: 'zh-CN', LANG: 'en_US.UTF-8' }, { flag: 'system' }),
    ).toBe('en')

    // 2. KIOKU_LANG / KIOKU_LOCALE 优先于保存配置
    expect(detectLocale({ ...baseEnv, KIOKU_LANG: 'en', LANG: 'zh_CN.UTF-8' })).toBe('en')
    expect(detectLocale({ ...baseEnv, KIOKU_LOCALE: 'en', LANG: 'zh_CN.UTF-8' })).toBe('en')
    // KIOKU_LANG=auto 跳过保存配置，使用 POSIX
    expect(detectLocale({ ...baseEnv, KIOKU_LANG: 'auto', LANG: 'en_US.UTF-8' })).toBe('en')

    // 3. 已保存的 config.json 优先于 POSIX
    expect(detectLocale({ ...baseEnv, LANG: 'en_US.UTF-8' })).toBe('zh-TW')
    await writeLocalePreference('auto', baseEnv)
    expect(detectLocale({ ...baseEnv, LANG: 'en_US.UTF-8' })).toBe('en')

    // 4. POSIX 变量优先级：LC_ALL > LC_MESSAGES > LANG
    expect(detectLocale({ LC_ALL: 'zh_TW.UTF-8', LC_MESSAGES: 'en_US', LANG: 'zh_CN' })).toBe(
      'zh-TW',
    )
    expect(detectLocale({ LC_MESSAGES: 'en_GB.UTF-8', LANG: 'zh_CN.UTF-8' })).toBe('en')
    expect(detectLocale({ LANG: 'zh_HK.UTF-8' })).toBe('zh-TW')

    // 5. mock env 中 C / POSIX / 空环境确定性回退到 zh-CN
    expect(detectLocale({ LANG: 'C.UTF-8' })).toBe('zh-CN')
    expect(detectLocale({ LANG: 'POSIX' })).toBe('zh-CN')
    expect(detectLocale({ LC_ALL: 'C', LANG: 'en_US.UTF-8' })).toBe('zh-CN')
    expect(detectLocale({})).toBe('zh-CN')
  })

  it('真实进程（无 VITEST）下 C / POSIX 解析为 en，未设 POSIX 变量时回退至 Intl', async () => {
    const cleanEnv = {
      ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
      ...(process.env.Path ? { Path: process.env.Path } : {}),
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      ...(process.env.USERPROFILE ? { USERPROFILE: process.env.USERPROFILE } : {}),
      KIOKU_CONFIG_DIR: join(dir, 'empty'),
    }
    const res = await spawnNode(
      [
        '--input-type=module',
        '-e',
        `import { detectLocale } from ${JSON.stringify(i18nModule)}; console.log(detectLocale(process.env))`,
      ],
      { ...cleanEnv, LANG: 'C.UTF-8' },
    )
    expect(res.code).toBe(0)
    expect(res.stdout.trim()).toBe('en')

    const posixRes = await spawnNode(
      [
        '--input-type=module',
        '-e',
        `import { detectLocale } from ${JSON.stringify(i18nModule)}; console.log(detectLocale(process.env))`,
      ],
      { ...cleanEnv, LC_ALL: 'POSIX.UTF-8' },
    )
    expect(posixRes.code).toBe(0)
    expect(posixRes.stdout.trim()).toBe('en')

    // LC_ALL 设为不支持语种时严守 POSIX 优先级，不向下回落至 LANG=zh_CN.UTF-8
    const lcAllRes = await spawnNode(
      [
        '--input-type=module',
        '-e',
        `import { detectLocale } from ${JSON.stringify(i18nModule)}; console.log(detectLocale(process.env))`,
      ],
      { ...cleanEnv, LC_ALL: 'ja_JP.UTF-8', LANG: 'zh_CN.UTF-8' },
    )
    expect(lcAllRes.code).toBe(0)
    expect(lcAllRes.stdout.trim()).toBe('en')

    const intlRes = await spawnNode(
      [
        '--input-type=module',
        '-e',
        `import { detectLocale, normalizeLocale } from ${JSON.stringify(i18nModule)}; console.log(JSON.stringify({ got: detectLocale(process.env), expected: normalizeLocale(Intl.DateTimeFormat().resolvedOptions().locale) ?? 'en' }))`,
      ],
      cleanEnv,
    )
    expect(intlRes.code).toBe(0)
    const { got, expected } = JSON.parse(intlRes.stdout.trim())
    expect(got).toBe(expected)
  })

  it('getLocale / setLocale / initLocale / acceptLanguageHeader / interpolate / createTranslator', () => {
    expect(initLocale({ KIOKU_LANG: 'zh-TW' })).toBe('zh-TW')
    expect(getLocale()).toBe('zh-TW')
    expect(acceptLanguageHeader()).toEqual({ 'accept-language': 'zh-TW' })
    expect(acceptLanguageHeader('en')).toEqual({ 'accept-language': 'en' })

    expect(setLocale('en-US')).toBe('en')
    expect(getLocale()).toBe('en')

    // 替换值中的 $& 与 $$ 不会被误当成正则替换符
    expect(interpolate('path: {file}, cost: {price}', { file: '$&/a', price: '$$1' })).toBe(
      'path: $&/a, cost: $$1',
    )
    expect(interpolate('missing {x}', {})).toBe('missing {x}')

    const tr = createTranslator({
      'zh-CN': { greet: '你好 {name}' },
      'zh-TW': { greet: '哈囉 {name}' },
      en: { greet: 'Hello {name}' },
    })
    expect(tr('greet', { name: 'Kioku' })).toBe('Hello Kioku')
    expect(tr('greet', { name: 'Kioku' }, 'zh-TW')).toBe('哈囉 Kioku')
    expect(tr('missing.key')).toBe('missing.key')
  })

  it('CORE_MESSAGES 在三语言下键集合与占位符完全一致', () => {
    const keys = Object.keys(CORE_MESSAGES['zh-CN']).sort()
    const placeholders = (text) =>
      [...new Set([...text.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((m) => m[1]))].sort()
    for (const locale of SUPPORTED_LOCALES) {
      expect(Object.keys(CORE_MESSAGES[locale]).sort()).toEqual(keys)
      for (const key of keys) {
        expect(CORE_MESSAGES[locale][key].trim().length).toBeGreaterThan(0)
        expect(placeholders(CORE_MESSAGES[locale][key])).toEqual(
          placeholders(CORE_MESSAGES['zh-CN'][key]),
        )
      }
    }
    expect(tCore('core.http.invalidKey', undefined, 'en')).toBe('API key is invalid or revoked')
  })
})

describe('核心模块三语言输出与 Accept-Language 请求头', () => {
  let server
  let base
  let requests = []
  let reply
  let dir

  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = ''
      req.setEncoding('utf8')
      req.on('data', (chunk) => (raw += chunk))
      req.on('end', () => {
        requests.push({ url: req.url, headers: req.headers, body: raw ? JSON.parse(raw) : null })
        const {
          status = 200,
          headers = { 'content-type': 'application/json' },
          body = {},
        } = reply(req.url)
        res.writeHead(status, headers)
        res.end(typeof body === 'string' ? body : JSON.stringify(body))
      })
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  })

  afterAll(() => new Promise((resolve) => server.close(resolve)))

  beforeEach(() => {
    requests = []
    dir = mkdtempSync(join(tmpdir(), 'kioku-i18n-mod-'))
    setLocale(null)
  })

  afterEach(() => {
    setLocale(null)
    rmSync(dir, { recursive: true, force: true })
  })

  it('http.mjs 在三种语言下输出对应文案且保留常量导出', () => {
    expect(INVALID_KEY_TEXT).toBe('访问密钥无效或已吊销')
    expect(DATABASE_UNAVAILABLE_TEXT).toBe('Kioku 的数据库暂时无法连接，请稍后重试')

    setLocale('en')
    expect(keyFormatError('bad key')).toContain('Invalid API key format')
    expect(errorKind({})).toBe('Unknown error')
    expect(fetchFailure(Object.assign(new Error('x'), { name: 'TimeoutError' }), 5000)).toBe(
      'Timed out connecting to Kioku (5s)',
    )
    expect(
      fetchFailure(new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }), 5000),
    ).toBe('Unable to connect to Kioku (ECONNREFUSED)')
    expect(redirectError(301, 'https://other.example.com/v1', 'https://a.example.com')).toContain(
      'Kioku returned a redirect (301)',
    )
    expect(new KeyRejected().message).toBe('API key is invalid or revoked')
    expect(new DatabaseUnavailable().message).toContain('temporarily unavailable')
    expect(rejectionOf(401, {})?.message).toBe('API key is invalid or revoked')
    expect(rejectionOf(503, { code: DATABASE_UNAVAILABLE_CODE })?.message).toContain(
      'temporarily unavailable',
    )

    setLocale('zh-TW')
    expect(keyFormatError('bad key')).toContain('存取金鑰的格式不對')
    expect(errorKind({})).toBe('未知錯誤')
    expect(new KeyRejected().message).toBe('存取金鑰無效或已撤銷')
    expect(new DatabaseUnavailable().message).toContain('資料庫暫時無法連線')
  })

  it('profile.mjs、config.mjs 与 command.mjs 在三种语言下输出本地化错误', async () => {
    const enEnv = { KIOKU_CONFIG_DIR: join(dir, 'en'), KIOKU_LANG: 'en' }
    const twEnv = { KIOKU_CONFIG_DIR: join(dir, 'tw'), KIOKU_LANG: 'zh-TW' }

    expect(() => profileFile('INVALID', enEnv)).toThrow('Invalid platform name')
    expect(() => profileFile('INVALID', twEnv)).toThrow('平台名稱不對')
    expect(serverUrlProblem('ftp://example.com', 'en')).toContain('http:// or https://')
    expect(serverUrlProblem('ftp://example.com', 'zh-TW')).toContain('服務位址須以')

    const badFile = profileFile('codex', enEnv)
    await writeProfile('codex', { url: 'https://kioku.example.com', key: 'kioku_ok' }, enEnv)
    writeFileSync(badFile, '{}')
    await expect(readProfile('codex', enEnv)).rejects.toThrow('missing serverUrl or apiKey')

    await expect(loadConfig(enEnv)).rejects.toBeInstanceOf(NotConfigured)
    await expect(loadConfig(enEnv)).rejects.toThrow('Missing Kioku server URL or API key')
    await expect(
      loadConfig({ ...enEnv, KIOKU_SERVER_URL: 'ftp://example.com', KIOKU_API_KEY: 'k' }),
    ).rejects.toThrow('KIOKU_SERVER_URL must start with http:// or https://')
    await expect(
      loadConfig({ ...twEnv, KIOKU_SERVER_URL: 'ftp://example.com', KIOKU_API_KEY: 'k' }),
    ).rejects.toThrow('KIOKU_SERVER_URL 須以 http:// 或 https:// 開頭')

    expect(() =>
      launch(
        'tool',
        ['a\nb'],
        { PATH: 'C:\\a', KIOKU_LANG: 'en' },
        {
          platform: 'win32',
          exists: (f) => f === 'C:\\a\\tool.CMD',
        },
      ),
    ).toThrow(KiokuFailure)
    expect(() =>
      launch(
        'tool',
        ['a\nb'],
        { PATH: 'C:\\a', KIOKU_LANG: 'en' },
        {
          platform: 'win32',
          exists: (f) => f === 'C:\\a\\tool.CMD',
        },
      ),
    ).toThrow('line breaks')
  })

  it('lifecycle.mjs 与 mcp.mjs 请求附带 Accept-Language 头并在多语言下报错', async () => {
    reply = (url) =>
      url === '/v1/mcp'
        ? { body: { jsonrpc: '2.0', id: 1, result: { ok: true } } }
        : { body: { hostOutput: null } }

    setLocale('en')
    await postEvent(base, 'kioku_test_key', { event: 'session.start' }, 2000)
    expect(requests[0].headers['accept-language']).toBe('en')

    await mcpCall({ url: base, key: 'kioku_test_key' }, 'tools/list', {}, 2000)
    expect(requests[1].headers['accept-language']).toBe('en')

    await mcpCall({ url: base, key: 'kioku_test_key' }, 'tools/list', {}, 2000, undefined, 'zh-TW')
    expect(requests[2].headers['accept-language']).toBe('zh-TW')

    reply = () => ({ status: 500, body: {} })
    await expect(
      mcpCall({ url: base, key: 'kioku_test_key' }, 'tools/list', {}, 2000, undefined, 'en'),
    ).rejects.toThrow('Kioku returned HTTP 500')
    await expect(
      mcpCall({ url: base, key: 'kioku_test_key' }, 'tools/list', {}, 2000, undefined, 'zh-TW'),
    ).rejects.toThrow('Kioku 回傳 HTTP 500')
  })

  it('run.mjs 与 bin/kioku 支持 en / zh-TW 输出并向服务端发送 Accept-Language', async () => {
    expect(runUsage('en')).toContain('Usage: kioku run')
    expect(runUsage('zh-TW')).toContain('用法：kioku run -e 變數=')
    expect(() => parseRunArgs(['--', 'echo'], 'en')).toThrow(UsageError)
    expect(() => parseRunArgs(['--', 'echo'], 'en')).toThrow('At least one -e')
    expect(() => parseRunArgs(['--', 'echo'], 'zh-TW')).toThrow('至少須指定一個 -e')

    reply = () => ({
      status: 200,
      body: {
        values: [{ identifier: 'github-token', field: 'value', value: 'abc' }],
        expired: [{ identifier: 'github-token', expiresAt: '2026-11-01T00:00:00.000Z' }],
      },
    })

    const childEnv = {
      ...process.env,
      KIOKU_SERVER_URL: base,
      KIOKU_API_KEY: 'kioku_test_key',
      KIOKU_LANG: 'en',
    }
    const helpEn = await spawnNode([bin, '--help'], childEnv)
    expect(helpEn.code).toBe(0)
    expect(helpEn.stdout).toContain('Usage: kioku run')

    const runEn = await spawnNode(
      [bin, 'run', '-e', 'TOKEN=github-token', '--', process.execPath, '-e', 'console.log("ok")'],
      childEnv,
    )
    expect(runEn.code).toBe(0)
    expect(runEn.stdout.trim()).toBe('ok')
    expect(runEn.stderr).toContain('too short and will not be redacted')
    expect(runEn.stderr).toContain('expired at 2026-11-01T00:00:00.000Z')
    expect(requests[0].headers['accept-language']).toBe('en')

    const unknownTw = await spawnNode([bin, 'bogus'], { ...childEnv, KIOKU_LANG: 'zh-TW' })
    expect(unknownTw.code).toBe(2)
    expect(unknownTw.stderr).toContain('不認識的子命令 bogus')

    // 插件内置入口同样支持全局 --lang / --locale 覆盖与错误提示
    const flagEn = await spawnNode([bin, '--lang=en', '--help'], {
      ...childEnv,
      KIOKU_LANG: 'zh-CN',
    })
    expect(flagEn.code).toBe(0)
    expect(flagEn.stdout).toContain('Usage: kioku run')

    const flagInvalid = await spawnNode([bin, '--lang=fr', '--help'], {
      ...childEnv,
      KIOKU_LANG: 'en',
    })
    expect(flagInvalid.code).toBe(2)
    expect(flagInvalid.stderr).toContain('unsupported locale fr')
  })
})
