// 集中引入 packages/core 的零依赖运行时，让 CLI 模块只通过这一处与核心运行时耦合，
// 也方便 TypeScript 严格检查与 tsdown 单包打包。

export {
  DATABASE_UNAVAILABLE_CODE,
  DATABASE_UNAVAILABLE_TEXT,
  DatabaseUnavailable,
  INVALID_KEY_TEXT,
  KeyRejected,
  KiokuFailure,
  databaseUnavailableText,
  errorCodeOf,
  errorKind,
  failureText,
  fetchFailure,
  invalidKeyText,
  isRedirect,
  jsonOrNull,
  keyFormatError,
  redirectError,
  rejectionOf,
} from '../../core/lib/http.mjs'

export {
  CORE_MESSAGES,
  DEFAULT_LOCALE,
  LOCALE_NATIVE_NAMES,
  LOCALE_PREFERENCES,
  SUPPORTED_LOCALES,
  acceptLanguageHeader,
  createTranslator,
  detectLocale,
  getLocale,
  initLocale,
  interpolate,
  localeConfigFile,
  normalizeLocale,
  readLocalePreferenceSync,
  resolveLocale,
  setLocale,
  tCore,
  writeLocalePreference,
} from '../../core/lib/i18n.mjs'

export {
  profileDir,
  profileFile,
  readProfile,
  removeProfile,
  serverUrlProblem,
  writeProfile,
} from '../../core/lib/profile.mjs'

export {
  KNOWN_PROFILE_PLATFORMS,
  NotConfigured,
  detectBundledPlatform,
  detectEnvPlatform,
  loadConfig,
} from '../../core/lib/config.mjs'
export { plain, shownUrl } from '../../core/lib/text.mjs'
export { UsageError } from '../../core/lib/usage.mjs'

import { capture as coreCapture } from '../../core/lib/command.mjs'
import type { Env } from './types.ts'

export { envValue, findCommand, hasCommand, killTree, launch } from '../../core/lib/command.mjs'

export interface CaptureResult {
  found: boolean
  ok: boolean
  stdout: string
  stderr: string
  output: string
}

export function capture(
  name: string,
  args: string[],
  env: Env,
  options?: { timeout?: number; maxBuffer?: number },
): Promise<CaptureResult> {
  return (
    coreCapture as unknown as (
      n: string,
      a: string[],
      e: Env,
      o?: { timeout?: number; maxBuffer?: number },
    ) => Promise<CaptureResult>
  )(name, args, env, options)
}

export {
  TOOLS_TIMEOUT,
  TOOL_CALL_TIMEOUT,
  callTool,
  listTools,
  mcpCall,
  readToolCacheSync,
  removeToolCache,
  toolCacheFile,
  toolsOf,
  writeToolCache,
} from '../../core/lib/mcp.mjs'

import { run as coreRun } from '../../core/lib/run.mjs'
import type { Locale } from './i18n/index.ts'
import type { TargetConfig, Writer } from './types.ts'

export { USAGE as RUN_USAGE, parseRunArgs, runUsage } from '../../core/lib/run.mjs'

export interface RunCommandOptions {
  locale?: Locale
  env?: Env
  out?: Writer
  err?: Writer
  bundledPlatform?: string | null
  resolveTarget?: (input: { platform?: string; env: Env; locale: Locale }) => Promise<TargetConfig>
}

export function run(argv: string[], options?: RunCommandOptions): Promise<number> {
  return (coreRun as unknown as (a: string[], o?: RunCommandOptions) => Promise<number>)(
    argv,
    options,
  )
}
