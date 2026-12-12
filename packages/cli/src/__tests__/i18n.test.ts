import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  acceptLanguageHeader,
  formatLocaleTag,
  initLocale,
  readLocalePreferenceSync,
  resolveCliLocale,
  setLocale,
  t,
  tFor,
  writeLocalePreference,
} from '../i18n/index.ts'

describe('CLI i18n 入口', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'kioku-cli-i18n-'))
    setLocale(null)
  })
  afterEach(() => {
    setLocale(null)
    rmSync(dir, { recursive: true, force: true })
  })

  it('t 与 tFor 按当前或指定语言返回插值文案', () => {
    expect(t('common.cancelled')).toBe('操作已取消')
    expect(t('adapters.hint.setup', { platform: 'codex' }, 'en')).toBe(
      'Run kioku setup codex to configure',
    )
    expect(t('adapters.hint.setup', { platform: 'codex' }, 'zh-TW')).toBe(
      '執行 kioku setup codex 完成設定',
    )

    const enT = tFor('en')
    expect(enT('common.unknownSubcommand', { sub: 'foo' })).toBe('kioku: unknown subcommand foo')

    initLocale({ KIOKU_LANG: 'en' })
    expect(t('common.cancelled')).toBe('Operation cancelled')
    expect(acceptLanguageHeader()).toEqual({ 'accept-language': 'en' })
  })

  it('resolveCliLocale 遵循 flag > 环境变量 > 已保存偏好', async () => {
    const env = { KIOKU_CONFIG_DIR: join(dir, 'kioku') }
    await writeLocalePreference('zh-TW', env)
    expect(readLocalePreferenceSync(env)).toBe('zh-TW')
    expect(resolveCliLocale(env)).toBe('zh-TW')
    expect(resolveCliLocale({ ...env, KIOKU_LANG: 'en' })).toBe('en')
    expect(resolveCliLocale({ ...env, KIOKU_LANG: 'en' }, 'zh-CN')).toBe('zh-CN')
    expect(resolveCliLocale({ ...env, LANG: 'en_US.UTF-8' }, 'auto')).toBe('en')
  })

  it('formatLocaleTag 格式化已知语言、保留清洗后的未知语言并过滤空白与控制字符', () => {
    expect(formatLocaleTag('zh-CN', 'zh-CN')).toBe('简体中文（zh-CN）')
    expect(formatLocaleTag('zh-TW', 'zh-TW')).toBe('繁體中文（zh-TW）')
    expect(formatLocaleTag('en', 'en')).toBe('English (en)')
    expect(formatLocaleTag('zh_CN', 'en')).toBe('简体中文 (zh-CN)')
    expect(formatLocaleTag('ja-JP', 'en')).toBe('ja-JP')
    expect(formatLocaleTag('ja-JP\n\x1b[31m', 'en')).toBe('ja-JP [31m')
    expect(formatLocaleTag('   \n\t  ', 'en')).toBe('')
  })
})
