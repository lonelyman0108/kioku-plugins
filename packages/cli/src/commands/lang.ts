// kioku lang [auto | zh-CN | zh-TW | en] [--json]：查看或设置 CLI 与插件的显示语言。

import { UsageError, plain } from '../core.ts'
import {
  LOCALE_NATIVE_NAMES,
  detectLocale,
  getLocale,
  localeConfigFile,
  normalizeLocale,
  readLocalePreferenceSync,
  resolveCliLocale,
  setLocale,
  t,
  tFor,
  writeLocalePreference,
  type Locale,
  type LocalePreference,
} from '../i18n/index.ts'
import { isCancel, loadPrompts, type PromptsUi } from '../prompts.ts'
import type { Env, Reader, Writer } from '../types.ts'

export type LocaleSource = 'flag' | 'env' | 'config' | 'system' | 'default'

export function getLangUsage(locale: Locale = getLocale()): string {
  return t('commands.lang.usage', undefined, locale)
}

export const LANG_USAGE = getLangUsage('zh-CN')

function isAutoToken(value: string | undefined): boolean {
  if (typeof value !== 'string') return false
  const lower = value.trim().toLowerCase()
  return lower === 'auto' || lower === 'system'
}

function isPosixC(value: string): boolean {
  const base = value.trim().split('@', 1)[0].trim().toLowerCase()
  const name = base.split('.', 1)[0]
  return name === 'c' || name === 'posix'
}

// 镜像 core/lib/i18n.mjs 的优先级检测，报告当前生效语言的来源
export function resolveLocaleSource(env: Env = process.env, flag?: string): LocaleSource {
  const realProcessEnv = env === process.env && !env.VITEST
  let skipSaved = false

  const trimmedFlag = typeof flag === 'string' ? flag.trim() : ''
  if (trimmedFlag) {
    if (isAutoToken(trimmedFlag)) {
      skipSaved = true
    } else if (normalizeLocale(trimmedFlag)) {
      return 'flag'
    }
  }

  if (!skipSaved) {
    for (const raw of [env.KIOKU_LANG, env.KIOKU_LOCALE]) {
      if (typeof raw !== 'string' || !raw.trim()) continue
      if (isAutoToken(raw)) {
        skipSaved = true
        break
      }
      if (normalizeLocale(raw)) return 'env'
    }
  }

  if (!skipSaved && (env.KIOKU_CONFIG_DIR || env.XDG_CONFIG_HOME || realProcessEnv)) {
    const saved = readLocalePreferenceSync(env)
    if (saved && saved !== 'auto') return 'config'
  }

  for (const raw of [env.LC_ALL, env.LC_MESSAGES, env.LANG]) {
    if (typeof raw !== 'string' || !raw.trim()) continue
    if (isPosixC(raw)) {
      return realProcessEnv ? 'system' : 'default'
    }
    if (normalizeLocale(raw)) return 'system'
    return 'default'
  }

  if (realProcessEnv) {
    try {
      const intl = Intl.DateTimeFormat().resolvedOptions().locale
      if (normalizeLocale(intl)) return 'system'
    } catch {
      // 忽略 Intl 读取失败，按默认处理
    }
  }

  return 'default'
}

export function parseLangArgs(
  argv: string[],
  locale: Locale = getLocale(),
): { target?: LocalePreference; json: boolean } {
  const tr = tFor(locale)
  let target: LocalePreference | undefined
  let json = false
  let endOfFlags = false

  for (const arg of argv) {
    if (!endOfFlags && arg === '--') {
      endOfFlags = true
      continue
    }
    if (!endOfFlags && arg === '--json') {
      json = true
    } else if (!endOfFlags && arg.startsWith('-')) {
      throw new UsageError(tr('commands.common.unknownOption', { arg: plain(arg) }))
    } else if (target !== undefined) {
      throw new UsageError(tr('commands.lang.tooManyArgs'))
    } else if (isAutoToken(arg)) {
      target = 'auto'
    } else {
      const normalized = normalizeLocale(arg)
      if (!normalized) {
        throw new UsageError(tr('common.invalidLocale', { value: plain(arg) }))
      }
      target = normalized
    }
  }

  return { target, json }
}

export async function langCommand(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    stdin = process.stdin,
    ui,
    flag,
    interactive,
  }: {
    env?: Env
    out?: Writer & { isTTY?: boolean }
    stdin?: Reader
    ui?: PromptsUi | null
    flag?: string
    interactive?: boolean
  } = {},
): Promise<number> {
  const effectiveLocale = resolveCliLocale(env, flag)
  const tr = tFor(effectiveLocale)
  const { target, json } = parseLangArgs(argv, effectiveLocale)
  const saved = readLocalePreferenceSync(env)
  const configFile = localeConfigFile(env)

  const applyPreference = async (choice: LocalePreference): Promise<number> => {
    await writeLocalePreference(choice, env)
    const nextLocale = choice === 'auto' ? detectLocale(env, { flag: 'auto' }) : choice
    setLocale(nextLocale)
    if (json) {
      out.write(
        `${JSON.stringify({ locale: nextLocale, preference: choice, configFile }, null, 2)}\n`,
      )
      return 0
    }
    const nextTr = tFor(nextLocale)
    const msg =
      choice === 'auto'
        ? nextTr('commands.lang.savedAuto', {
            name: LOCALE_NATIVE_NAMES[nextLocale],
            locale: nextLocale,
            file: plain(configFile),
          })
        : nextTr('commands.lang.saved', {
            name: LOCALE_NATIVE_NAMES[nextLocale],
            value: choice,
            file: plain(configFile),
          })
    out.write(`${msg}\n`)
    return 0
  }

  if (target !== undefined) {
    return applyPreference(target)
  }

  const source = resolveLocaleSource(env, flag)
  if (json) {
    out.write(
      `${JSON.stringify(
        {
          locale: effectiveLocale,
          preference: saved ?? 'auto',
          source,
          configFile,
        },
        null,
        2,
      )}\n`,
    )
    return 0
  }

  const shouldPrompt =
    ui !== null && (ui !== undefined || (interactive ?? Boolean(stdin?.isTTY && out?.isTTY)))
  if (shouldPrompt) {
    const promptUi =
      ui ?? (await loadPrompts({ input: stdin, output: out, env, locale: effectiveLocale }))
    if (promptUi) {
      const picked = await promptUi.select<LocalePreference>({
        message: tr('commands.lang.selectPrompt'),
        options: [
          { value: 'zh-CN', label: LOCALE_NATIVE_NAMES['zh-CN'], hint: 'zh-CN' },
          { value: 'zh-TW', label: LOCALE_NATIVE_NAMES['zh-TW'], hint: 'zh-TW' },
          { value: 'en', label: LOCALE_NATIVE_NAMES.en, hint: 'en' },
          { value: 'auto', label: tr('common.auto'), hint: 'auto' },
        ],
        initialValue: saved ?? 'auto',
      })
      if (isCancel(picked) || promptUi.isCancel(picked) || typeof picked !== 'string') {
        out.write(`${tr('common.cancelled')}\n`)
        return 0
      }
      return applyPreference(picked)
    }
  }

  const preferenceLabel =
    !saved || saved === 'auto'
      ? tr('commands.lang.preferenceAuto')
      : tr('commands.lang.preferenceExplicit', {
          name: LOCALE_NATIVE_NAMES[saved],
          value: saved,
        })
  const sourceKey = `commands.lang.source.${source}` as const
  out.write(
    `${tr('commands.lang.current', {
      name: LOCALE_NATIVE_NAMES[effectiveLocale],
      locale: effectiveLocale,
    })}\n` +
      `${tr('commands.lang.preferenceLine', { preference: preferenceLabel })}\n` +
      `${tr('commands.lang.sourceLine', { source: tr(sourceKey) })}\n` +
      `${tr('commands.lang.configFileLine', { file: plain(configFile) })}\n`,
  )
  return 0
}
