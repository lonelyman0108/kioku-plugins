// CLI 多语言入口：合并各领域词典，提供强类型翻译函数与基于 core/lib/i18n.mjs 的语言解析封装。

import {
  DEFAULT_LOCALE as coreDefaultLocale,
  LOCALE_NATIVE_NAMES as coreLocaleNativeNames,
  LOCALE_PREFERENCES as coreLocalePreferences,
  SUPPORTED_LOCALES as coreSupportedLocales,
  acceptLanguageHeader as coreAcceptLanguageHeader,
  createTranslator,
  detectLocale as coreDetectLocale,
  getLocale as coreGetLocale,
  initLocale as coreInitLocale,
  interpolate as coreInterpolate,
  localeConfigFile as coreLocaleConfigFile,
  normalizeLocale as coreNormalizeLocale,
  plain,
  readLocalePreferenceSync as coreReadLocalePreferenceSync,
  setLocale as coreSetLocale,
  writeLocalePreference as coreWriteLocalePreference,
} from '../core.ts'
import type { Env } from '../types.ts'
import { adapterMessages as enAdapters } from './messages/en/adapters.ts'
import { commandMessages as enCommands } from './messages/en/commands.ts'
import { commonMessages as enCommon } from './messages/en/common.ts'
import { tuiMessages as enTui } from './messages/en/tui.ts'
import { adapterMessages as zhCNAdapters } from './messages/zh-CN/adapters.ts'
import { commandMessages as zhCNCommands } from './messages/zh-CN/commands.ts'
import { commonMessages as zhCNCommon } from './messages/zh-CN/common.ts'
import { tuiMessages as zhCNTui } from './messages/zh-CN/tui.ts'
import { adapterMessages as zhTWAdapters } from './messages/zh-TW/adapters.ts'
import { commandMessages as zhTWCommands } from './messages/zh-TW/commands.ts'
import { commonMessages as zhTWCommon } from './messages/zh-TW/common.ts'
import { tuiMessages as zhTWTui } from './messages/zh-TW/tui.ts'

export type Locale = 'zh-CN' | 'zh-TW' | 'en'
export type LocalePreference = 'auto' | Locale
export type MessageParams = Record<string, string | number>

const zhCN = {
  ...zhCNCommon,
  ...zhCNCommands,
  ...zhCNTui,
  ...zhCNAdapters,
} as const

export type CliMessageKey = keyof typeof zhCN

const zhTW = {
  ...zhTWCommon,
  ...zhTWCommands,
  ...zhTWTui,
  ...zhTWAdapters,
} as const satisfies Record<CliMessageKey, string>

const en = {
  ...enCommon,
  ...enCommands,
  ...enTui,
  ...enAdapters,
} as const satisfies Record<CliMessageKey, string>

export const CLI_MESSAGES: Readonly<Record<Locale, Record<CliMessageKey, string>>> = Object.freeze({
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  en,
})

const translate = createTranslator(CLI_MESSAGES) as (
  key: CliMessageKey,
  params?: MessageParams,
  locale?: Locale,
) => string

export const SUPPORTED_LOCALES = coreSupportedLocales as readonly Locale[]
export const DEFAULT_LOCALE = coreDefaultLocale as Locale
export const LOCALE_PREFERENCES = coreLocalePreferences as readonly LocalePreference[]
export const LOCALE_NATIVE_NAMES = coreLocaleNativeNames as Readonly<Record<Locale, string>>

export function normalizeLocale(input: string | null | undefined): Locale | null {
  return coreNormalizeLocale(input) as Locale | null
}

export function localeConfigFile(env: Env = process.env): string {
  return coreLocaleConfigFile(env)
}

export function readLocalePreferenceSync(env: Env = process.env): LocalePreference | null {
  return coreReadLocalePreferenceSync(env) as LocalePreference | null
}

export function writeLocalePreference(
  pref: LocalePreference | 'system',
  env: Env = process.env,
): Promise<string> {
  return coreWriteLocalePreference(pref, env)
}

export function detectLocale(env: Env = process.env, options?: { flag?: string }): Locale {
  return coreDetectLocale(env, options) as Locale
}

export function resolveCliLocale(env: Env = process.env, flag?: string): Locale {
  return detectLocale(env, flag !== undefined ? { flag } : undefined)
}

export function getLocale(): Locale {
  return coreGetLocale() as Locale
}

export function setLocale(locale: Locale | 'auto' | 'system' | null | undefined): Locale {
  return coreSetLocale(locale) as Locale
}

export function initLocale(env: Env = process.env, options?: { flag?: string }): Locale {
  return coreInitLocale(env, options) as Locale
}

export function acceptLanguageHeader(
  locale: Locale = getLocale(),
): Record<'accept-language', Locale> {
  return coreAcceptLanguageHeader(locale) as Record<'accept-language', Locale>
}

export function interpolate(template: string, params?: MessageParams): string {
  return coreInterpolate(template, params)
}

export function t(key: CliMessageKey, params?: MessageParams, locale?: Locale): string {
  return translate(key, params, locale ?? getLocale())
}

export function tFor(locale: Locale): (key: CliMessageKey, params?: MessageParams) => string {
  return (key, params) => translate(key, params, locale)
}

export function formatLocaleTag(raw: string, uiLocale: Locale = getLocale()): string {
  const clean = plain(raw).trim()
  if (!clean) return ''
  const norm = normalizeLocale(clean)
  if (!norm) return clean
  return translate(
    'common.localeWithCode',
    { name: LOCALE_NATIVE_NAMES[norm], code: norm },
    uiLocale,
  )
}
