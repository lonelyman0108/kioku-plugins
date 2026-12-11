// 插件与精简命令共用的零依赖国际化支持：语言归一化、优先级检测、本机语言偏好读写与核心文案表。
// 仅使用 Node 内置模块，同步到各 JS 插件目录后可独立运行，不引入第三方依赖。

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const SUPPORTED_LOCALES = Object.freeze(['zh-CN', 'zh-TW', 'en'])
export const DEFAULT_LOCALE = 'zh-CN'
export const LOCALE_PREFERENCES = Object.freeze(['auto', ...SUPPORTED_LOCALES])
export const LOCALE_NATIVE_NAMES = Object.freeze({
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  en: 'English',
})

let currentLocale = null

function isAutoToken(input) {
  if (typeof input !== 'string') return false
  const lower = input.trim().toLowerCase()
  return lower === 'auto' || lower === 'system'
}

function isPosixC(input) {
  if (typeof input !== 'string') return false
  const base = input.trim().split('@', 1)[0].trim().toLowerCase()
  const name = base.split('.', 1)[0]
  return name === 'c' || name === 'posix'
}

// 将环境变量、CLI 参数或 Intl 语言标签规整为受支持的语言代码，无法识别时返回 null
export function normalizeLocale(input) {
  if (typeof input !== 'string') return null
  const base = input.trim().split(/[.@]/, 1)[0].trim().toLowerCase().replaceAll('_', '-')
  if (!base) return null
  if (
    base === 'zh-tw' ||
    base.startsWith('zh-tw-') ||
    base === 'zh-hk' ||
    base.startsWith('zh-hk-') ||
    base === 'zh-mo' ||
    base.startsWith('zh-mo-') ||
    base === 'zh-hant' ||
    base.startsWith('zh-hant-')
  ) {
    return 'zh-TW'
  }
  if (
    base === 'zh' ||
    base === 'zh-cn' ||
    base.startsWith('zh-cn-') ||
    base === 'zh-sg' ||
    base.startsWith('zh-sg-') ||
    base === 'zh-hans' ||
    base.startsWith('zh-hans-') ||
    base.startsWith('zh-u-') ||
    base.startsWith('zh-x-')
  ) {
    return 'zh-CN'
  }
  if (base === 'en' || base.startsWith('en-')) return 'en'
  return null
}

function configDir(env = process.env) {
  const source = env ?? {}
  if (source.KIOKU_CONFIG_DIR) return source.KIOKU_CONFIG_DIR
  return join(source.XDG_CONFIG_HOME || join(homedir(), '.config'), 'kioku')
}

export function localeConfigFile(env = process.env) {
  return join(configDir(env), 'config.json')
}

// 安全读取本机保存的语言偏好：文件不存在或格式损坏时返回 null，不抛错
export function readLocalePreferenceSync(env = process.env) {
  try {
    const raw = readFileSync(localeConfigFile(env), 'utf8')
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const value = parsed.locale
    if (typeof value !== 'string') return null
    if (isAutoToken(value)) return 'auto'
    return normalizeLocale(value)
  } catch {
    return null
  }
}

// 原子写入本机语言偏好（保留 config.json 中已有字段，权限 0600，先写临时文件再改名）
export async function writeLocalePreference(pref, env = process.env) {
  const value = isAutoToken(pref) ? 'auto' : normalizeLocale(pref)
  if (!value) {
    throw new RangeError(`Unsupported locale preference: ${String(pref)}`)
  }
  const file = localeConfigFile(env)
  let existing = {}
  try {
    const raw = await readFile(file, 'utf8')
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      existing = parsed
    }
  } catch {
    // 文件不存在或损坏时从空对象重建
  }
  const next = { ...existing, locale: value }
  const temp = `${file}.${randomUUID()}.tmp`
  try {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 })
    await writeFile(temp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
    await chmod(temp, 0o600)
    await rename(temp, file)
  } catch (err) {
    await rm(temp, { force: true }).catch(() => {})
    throw err
  }
  return file
}

function detectLocaleOrNull(env = process.env, options = {}) {
  const source = env ?? {}
  const realProcessEnv = env === process.env && !source.VITEST
  let skipSaved = false

  const flag = typeof options?.flag === 'string' ? options.flag.trim() : ''
  if (flag) {
    if (isAutoToken(flag)) {
      skipSaved = true
    } else {
      const fromFlag = normalizeLocale(flag)
      if (fromFlag) return fromFlag
    }
  }

  if (!skipSaved) {
    for (const raw of [source.KIOKU_LANG, source.KIOKU_LOCALE]) {
      if (typeof raw !== 'string' || !raw.trim()) continue
      if (isAutoToken(raw)) {
        skipSaved = true
        break
      }
      const fromEnv = normalizeLocale(raw)
      if (fromEnv) return fromEnv
    }
  }

  if (!skipSaved && (source.KIOKU_CONFIG_DIR || source.XDG_CONFIG_HOME || realProcessEnv)) {
    const saved = readLocalePreferenceSync(source)
    if (saved && saved !== 'auto') return saved
  }

  for (const raw of [source.LC_ALL, source.LC_MESSAGES, source.LANG]) {
    if (typeof raw !== 'string' || !raw.trim()) continue
    if (isPosixC(raw)) {
      return realProcessEnv ? 'en' : null
    }
    const fromPosix = normalizeLocale(raw)
    if (fromPosix) return fromPosix
    return realProcessEnv ? 'en' : null
  }

  if (realProcessEnv) {
    try {
      const intl = Intl.DateTimeFormat().resolvedOptions().locale
      return normalizeLocale(intl) ?? 'en'
    } catch {
      return 'en'
    }
  }

  return null
}

// 按优先级解析语言：显式参数 → KIOKU_LANG/KIOKU_LOCALE → 本机偏好 → POSIX 变量 → Intl → 默认简体中文
export function detectLocale(env = process.env, options = {}) {
  return detectLocaleOrNull(env, options) ?? DEFAULT_LOCALE
}

export function getLocale() {
  if (currentLocale !== null) return currentLocale
  return detectLocale(process.env)
}

export function setLocale(locale) {
  if (locale === null || locale === undefined || isAutoToken(locale)) {
    currentLocale = null
    return getLocale()
  }
  const normalized = normalizeLocale(locale)
  if (normalized) {
    currentLocale = normalized
    return currentLocale
  }
  return getLocale()
}

export function initLocale(env = process.env, options = {}) {
  const detected = detectLocale(env, options)
  currentLocale = detected
  return detected
}

// 供各核心函数按调用环境解析语言：显式 locale 优先，其次非 process.env 的显式环境，否则沿用进程当前语言
export function resolveLocale(env = undefined, locale = undefined) {
  if (locale) {
    const normalized = normalizeLocale(locale)
    if (normalized) return normalized
  }
  if (env && env !== process.env) {
    const fromEnv = detectLocaleOrNull(env)
    if (fromEnv) return fromEnv
  }
  return getLocale()
}

export function acceptLanguageHeader(locale = getLocale()) {
  return { 'accept-language': normalizeLocale(locale) ?? getLocale() }
}

export function interpolate(template, params) {
  if (!params) return String(template)
  return String(template).replace(/\{([A-Za-z0-9_]+)\}/g, (match, key) => {
    if (!Object.hasOwn(params, key) || params[key] === undefined || params[key] === null) {
      return match
    }
    return String(params[key])
  })
}

export function createTranslator(catalogs) {
  return (key, params, locale = getLocale()) => {
    const resolved = normalizeLocale(locale) ?? DEFAULT_LOCALE
    const template =
      catalogs?.[resolved]?.[key] ?? catalogs?.[DEFAULT_LOCALE]?.[key] ?? catalogs?.en?.[key] ?? key
    return interpolate(template, params)
  }
}

export const CORE_MESSAGES = Object.freeze({
  'zh-CN': Object.freeze({
    'core.listSeparator': '、',
    'core.cli.errorPrefix': 'kioku：{message}',
    'core.cli.internalError': 'kioku：内部错误',
    'core.cli.internalErrorWithKind': 'kioku：内部错误（{kind}）',
    'core.command.newlineInCmdArgs': '参数里有换行，经 cmd.exe 起的命令收不到完整的参数',
    'core.config.notConfigured':
      '缺少 Kioku 的地址或访问密钥：运行 kioku login <平台> 完成接入，或设置 KIOKU_SERVER_URL 与 KIOKU_API_KEY',
    'core.config.platformNotConfigured':
      '尚未配置 {platform}：先运行 kioku login {platform} 或 kioku setup {platform}',
    'core.config.invalidEnvPlatform': '环境变量 KIOKU_PLATFORM 的值 {platform} 不是合法的平台名',
    'core.config.multipleProfiles':
      '检测到多个已配置客户端（{clients}），请用 --platform <平台> 指定',
    'core.config.emptyKeyFile': '文件是空的',
    'core.config.readKeyFileFailed':
      '无法读取访问密钥文件 {file}（{problem}）：新开会话，或者设置 KIOKU_API_KEY',
    'core.config.urlSubjectReplacement': 'KIOKU_SERVER_URL ',
    'core.http.keyFormatError': '访问密钥的格式不对：只能是可见的 ASCII 字符，不能有空白',
    'core.http.unknownError': '未知错误',
    'core.http.timeout': '连接 Kioku 超时（{seconds} 秒）',
    'core.http.connectFailed': '无法连接 Kioku',
    'core.http.connectFailedWithCode': '无法连接 Kioku（{code}）',
    'core.http.redirect': 'Kioku 返回了跳转（{status}），把地址改成跳转之后的地址',
    'core.http.redirectWithOrigin':
      'Kioku 返回了跳转（{status}），把地址改成跳转之后的地址（例如 {origin}）',
    'core.http.invalidKey': '访问密钥无效或已吊销',
    'core.http.databaseUnavailable': 'Kioku 的数据库暂时无法连接，请稍后重试',
    'core.http.cancelled': '已取消',
    'core.http.httpStatus': 'Kioku 返回 HTTP {status}',
    'core.http.invalidResponse': 'Kioku 的响应格式不对',
    'core.mcp.rejected': 'Kioku 没有接受这次调用',
    'core.mcp.rejectedWithReason': 'Kioku 没有接受这次调用：{reason}',
    'core.profile.invalidPlatform': '平台名不对',
    'core.profile.urlSubject': '服务地址',
    'core.profile.urlWhitespace': '服务地址里不能有空白或控制字符',
    'core.profile.urlInvalid': '服务地址不是有效的地址',
    'core.profile.urlScheme': '服务地址要以 http:// 或 https:// 开头',
    'core.profile.urlExtras': '服务地址里不要带账号密码、查询参数',
    'core.profile.readFailed': '无法读取 {file}（{kind}）',
    'core.profile.invalidJson': '{file} 不是合法的 JSON',
    'core.profile.missingFields': '{file} 里没有服务地址或访问密钥',
    'core.profile.invalidFile': '{file}：{problem}',
    'core.profile.writeFailed': '无法写入 {file}（{kind}）',
    'core.profile.removeFailed': '无法删除 {file}（{kind}）',
    'core.kioku.overview': `用法：kioku run -e 变量=<标识>[#<字段>] [-e …] [--platform <平台>] [--purpose <用途>] -- <命令> [参数…]

插件目录内置的命令行入口仅包含 kioku run（向 Kioku 取凭据，放进环境变量并打码输出）。
向导、接入管理与记忆读写等完整功能见 @kioku-memory/cli：

  npx @kioku-memory/cli
  npm install -g @kioku-memory/cli

运行子命令用法：kioku run --help
`,
    'core.kioku.fullCliOnly':
      'kioku：插件内置入口仅含 run 子命令；运行 npx @kioku-memory/cli {sub}（或全局安装 @kioku-memory/cli）',
    'core.kioku.unknownSubcommand': 'kioku：不认识的子命令 {sub}',
    'core.kioku.missingLangValue': 'kioku：{flag} 后面要写语言代码（zh-CN、zh-TW、en 或 auto）',
    'core.kioku.invalidLocale': 'kioku：不支持的语言 {value}（可选 zh-CN、zh-TW、en 或 auto）',
    'core.run.usage': `用法：kioku run -e 变量=<标识>[#<字段>] [-e …] [--platform <平台>] [--purpose <用途>] -- <命令> [参数…]

向 Kioku 取凭据的值，放进环境变量交给命令；命令行和对话记录里只有变量名。
命令输出里原样出现的值换成 ***（少于 {minRedact} 个字符的值除外）。
打码只防值顺手出现在输出里，不是安全边界。

  -e 变量=<标识>[#<字段>]  凭据 <标识>（或指定 <字段>）放进这个环境变量，可以写多个
  --platform <平台>        指定本机已配置的客户端身份（如 codex、opencode、claude-code）
  --purpose <用途>         这次取用的用途，记进访问记录，最多 {maxPurpose} 个字；用途里有空格时要加引号
  -h, --help               显示本说明

命令不经过 shell 直接执行。参数里写的 $变量 会被外层的 shell 提前展开成空值；
要在参数里用变量，或者要用管道、重定向时，写成 sh -c '…'，整段用单引号，变量放在双引号里：

  kioku run -e PGPASSWORD=pg-main#password -- psql -h db.example.com -U app
  kioku run -e DB_HOST=pg-main#host -e PGPASSWORD=pg-main#password -- sh -c 'psql -h "$DB_HOST" -U app'
  kioku run -e TOKEN=github-token --purpose '查看 issue' -- sh -c 'curl -H "Authorization: Bearer $TOKEN" https://api.example.com/issues'

退出码与命令相同，命令被信号结束时 kioku 也以同一个信号结束；参数不对、取值失败时为 2。
地址与访问密钥：优先读取 --platform 或环境变量 KIOKU_SERVER_URL / KIOKU_API_KEY，缺省自动回退至本机已配置客户端。
`,
    'core.run.missingEnvValue': '-e 后面要写 变量=<标识>[#<字段>]',
    'core.run.duplicateVar': '变量 {name} 写了两次',
    'core.run.duplicatePlatform': '--platform 只能写一次',
    'core.run.missingPlatform': '--platform 后面要写平台名',
    'core.run.duplicatePurpose': '--purpose 只能写一次',
    'core.run.missingPurpose': '--purpose 后面要写用途',
    'core.run.unknownArg': '不认识的参数 {arg}',
    'core.run.missingSeparator': '命令前面要写 --',
    'core.run.missingCommand': '-- 后面要写命令',
    'core.run.missingEnv': '至少要写一个 -e',
    'core.run.tooManyRefs': '一次最多取 {max} 项',
    'core.run.invalidEnvSpec': '-e 要写成 变量=<标识>[#<字段>]',
    'core.run.invalidVarName': '变量名 {name} 只能用字母、数字和下划线，不能以数字开头',
    'core.run.invalidSlug':
      '{name} 要写成 {name}=<标识> 或 {name}=<标识>#<字段>；标识只用小写字母、数字、.、_ 和 -，以字母或数字开头，最长 64 个字符',
    'core.run.invalidSlugField':
      '{name} 要写成 {name}=<标识> 或 {name}=<标识>#<字段>；标识只用小写字母、数字、.、_ 和 -，字段名只用小写字母、数字、_ 和 -，以字母或数字开头，最长 64 个字符',
    'core.run.purposeTooLong': '--purpose 最多 {max} 个字',
    'core.run.purposeControlChars': '--purpose 不能有换行等控制字符',
    'core.run.commandNotFound': 'kioku：找不到命令 {command}',
    'core.run.spawnFailed': 'kioku：无法启动 {command}（{reason}）',
    'core.run.valueContainsNul': 'kioku：{label} 的值含有空字符，放不进环境变量',
    'core.run.shortValueWarning': 'kioku：{vars} 的值太短，输出里不打码',
    'core.run.expiredWarning': 'kioku：凭据 {identifier} 已于 {expiresAt} 到期，值可能已失效',
    'plugin.setupHint':
      '运行 kioku setup {platform} 配置（没有 kioku 命令时用 npx @kioku-memory/cli setup {platform}）',
    'plugin.loginHint':
      '运行 kioku login {platform}（没有 kioku 命令时用 npx @kioku-memory/cli login {platform}）',
    'plugin.loginHintConfigure':
      '运行 kioku login {platform} 配置（没有 kioku 命令时用 npx @kioku-memory/cli login {platform}）',
    'plugin.unknownEvent': '未知事件 {event}',
    'plugin.notConfigured': 'Kioku 插件尚未配置服务地址和访问密钥，长期记忆不可用：{hint}。',
    'plugin.notConfiguredBare': 'Kioku 尚未配置服务地址和访问密钥，长期记忆不可用：{hint}',
    'plugin.notConfiguredClaude':
      'Kioku 插件尚未配置服务地址和访问密钥，长期记忆不可用：{hint}或在 /plugin 里为 kioku 填写配置。',
    'plugin.misconfigured': 'Kioku 插件的配置无法使用，长期记忆不可用：{reason}。{hint}。',
    'plugin.misconfiguredBare': 'Kioku 的配置无法使用，长期记忆不可用：{reason}。{hint}',
    'plugin.claude.keyFormatNotice':
      'Kioku 插件的访问密钥格式不对，长期记忆不可用：{hint}或在 /plugin 里为 kioku 重新填写访问密钥。',
    'plugin.claude.configNotice':
      'Kioku 插件的配置无法使用，长期记忆不可用：{reason}。{hint}或在 /plugin 里修改。',
    'plugin.claude.urlNotice':
      'Kioku 插件的服务地址无法使用，长期记忆不可用：{reason}，{hint}或在 /plugin 里为 kioku 修改。',
    'plugin.claude.partialConfig':
      '只在 /plugin 里填写了服务地址或访问密钥中的一项，两项须同时填写或留空',
    'plugin.hookInactive': 'Kioku {event} 未生效：{reason}',
    'plugin.inactive': 'Kioku 插件未生效：{reason}',
    'plugin.turnFailed': 'Kioku 这次没有生效（{reason}），稍后的输入会再试',
    'plugin.turnMisconfigured': 'Kioku 这次没有生效：{reason}。{hint}',
    'plugin.reportFailed': 'Kioku 这一轮没有上报（{reason}），稍后再试',
    'plugin.errorTurnInactive': 'Kioku 的插件出错了（{reason}），这一轮没有生效',
    'plugin.errorTurnUnreported': 'Kioku 的插件出错了（{reason}），这一轮没有上报',
    'plugin.mcp.bridgeError': 'Kioku MCP 桥接异常：{reason}',
    'plugin.mcp.inactive': 'Kioku MCP 未生效：{reason}',
    'plugin.mcp.requestFailed': 'Kioku MCP 请求失败：{reason}',
    'plugin.mcp.requestFailedBare': 'Kioku MCP 请求失败',
    'plugin.mcp.invalidResponse': 'Kioku 返回的 MCP 响应格式不对',
    'plugin.mcp.notConfigured': 'Kioku 尚未配置服务地址和访问密钥：{hint}',
    'plugin.mcp.notConfiguredClaude': 'Kioku 尚未配置服务地址和访问密钥：{hint}或在 /plugin 里填写',
    'plugin.mcp.partialClaude':
      'Kioku 只在 /plugin 里填写了服务地址或访问密钥中的一项，须成对填写或同时留空（也可{hint}）',
    'plugin.mcp.reauthHint': '{reason}：{hint}重新授权',
    'plugin.tools.listFailed': 'Kioku 的工具清单没有取到（{reason}），稍后再试',
    'plugin.tools.disallowed': '这次运行里不能用 Kioku 的工具',
    'plugin.tools.callFailed': 'Kioku 的这次调用失败',
    'plugin.tools.callFailedWithReason': 'Kioku 的这次调用失败：{reason}',
    'plugin.tools.emptyResult': '（没有内容）',
    'plugin.openclaw.description': 'Kioku 长期记忆：启动加载、每轮召回、会话摘要与记忆工具',
    'plugin.pi.mcpDescription': 'Kioku 长期记忆',
    'plugin.pi.mcpRegisterFailed':
      'Kioku 的 MCP 服务没有注册上（名字被占用，或者这个版本的 pi 不支持）',
    'plugin.shellEnv.missingDataDir': '没有 CLAUDE_PLUGIN_DATA',
    'plugin.shellEnv.invalidSessionId': '会话标识不可用',
    'plugin.shellEnv.notConfigured': '插件没有配置服务地址或访问密钥',
    'plugin.shellEnv.missingEnvFile': '没有 CLAUDE_ENV_FILE',
    'plugin.shellEnv.controlChars': '服务地址或插件数据目录里有控制字符',
    'plugin.shellEnv.cleanupFailed': 'Kioku 会话结束时 kioku 命令的访问密钥文件未删除：{reason}',
    'plugin.shellEnv.writeFailed': 'Kioku kioku 命令的配置未写入：{reason}',
  }),
  'zh-TW': Object.freeze({
    'core.listSeparator': '、',
    'core.cli.errorPrefix': 'kioku：{message}',
    'core.cli.internalError': 'kioku：內部錯誤',
    'core.cli.internalErrorWithKind': 'kioku：內部錯誤（{kind}）',
    'core.command.newlineInCmdArgs': '參數中含有換行，經由 cmd.exe 啟動的命令收不到完整參數',
    'core.config.notConfigured':
      '缺少 Kioku 的服務位址或存取金鑰：執行 kioku login <平台> 完成接入，或設定 KIOKU_SERVER_URL 與 KIOKU_API_KEY',
    'core.config.platformNotConfigured':
      '尚未設定 {platform}：請先執行 kioku login {platform} 或 kioku setup {platform}',
    'core.config.invalidEnvPlatform': '環境變數 KIOKU_PLATFORM 的值 {platform} 不是合法的平台名稱',
    'core.config.multipleProfiles':
      '偵測到多個已設定用戶端（{clients}），請用 --platform <平台> 指定',
    'core.config.emptyKeyFile': '檔案是空的',
    'core.config.readKeyFileFailed':
      '無法讀取存取金鑰檔案 {file}（{problem}）：開啟新工作階段，或設定 KIOKU_API_KEY',
    'core.config.urlSubjectReplacement': 'KIOKU_SERVER_URL ',
    'core.http.keyFormatError': '存取金鑰的格式不對：只能是可見的 ASCII 字元，不能有空白',
    'core.http.unknownError': '未知錯誤',
    'core.http.timeout': '連線 Kioku 逾時（{seconds} 秒）',
    'core.http.connectFailed': '無法連線 Kioku',
    'core.http.connectFailedWithCode': '無法連線 Kioku（{code}）',
    'core.http.redirect': 'Kioku 回傳了跳轉（{status}），請將位址改為跳轉後的位址',
    'core.http.redirectWithOrigin':
      'Kioku 回傳了跳轉（{status}），請將位址改為跳轉後的位址（例如 {origin}）',
    'core.http.invalidKey': '存取金鑰無效或已撤銷',
    'core.http.databaseUnavailable': 'Kioku 的資料庫暫時無法連線，請稍後重試',
    'core.http.cancelled': '已取消',
    'core.http.httpStatus': 'Kioku 回傳 HTTP {status}',
    'core.http.invalidResponse': 'Kioku 的回應格式不對',
    'core.mcp.rejected': 'Kioku 未接受此次呼叫',
    'core.mcp.rejectedWithReason': 'Kioku 未接受此次呼叫：{reason}',
    'core.profile.invalidPlatform': '平台名稱不對',
    'core.profile.urlSubject': '服務位址',
    'core.profile.urlWhitespace': '服務位址中不能有空白或控制字元',
    'core.profile.urlInvalid': '服務位址不是有效的網址',
    'core.profile.urlScheme': '服務位址須以 http:// 或 https:// 開頭',
    'core.profile.urlExtras': '服務位址中不要帶有帳號密碼或查詢參數',
    'core.profile.readFailed': '無法讀取 {file}（{kind}）',
    'core.profile.invalidJson': '{file} 不是合法的 JSON',
    'core.profile.missingFields': '{file} 中沒有服務位址或存取金鑰',
    'core.profile.invalidFile': '{file}：{problem}',
    'core.profile.writeFailed': '無法寫入 {file}（{kind}）',
    'core.profile.removeFailed': '無法刪除 {file}（{kind}）',
    'core.kioku.overview': `用法：kioku run -e 變數=<識別碼>[#<欄位>] [-e …] [--platform <平台>] [--purpose <用途>] -- <命令> [參數…]

外掛目錄內建的命令列入口僅包含 kioku run（向 Kioku 取得憑證，放入環境變數並遮罩輸出）。
精靈、接入管理與記憶讀寫等完整功能見 @kioku-memory/cli：

  npx @kioku-memory/cli
  npm install -g @kioku-memory/cli

執行子命令用法：kioku run --help
`,
    'core.kioku.fullCliOnly':
      'kioku：外掛內建入口僅含 run 子命令；請執行 npx @kioku-memory/cli {sub}（或全域安裝 @kioku-memory/cli）',
    'core.kioku.unknownSubcommand': 'kioku：不認識的子命令 {sub}',
    'core.kioku.missingLangValue': 'kioku：{flag} 後面須填寫語言代碼（zh-CN、zh-TW、en 或 auto）',
    'core.kioku.invalidLocale': 'kioku：不支援的語言 {value}（可選 zh-CN、zh-TW、en 或 auto）',
    'core.run.usage': `用法：kioku run -e 變數=<識別碼>[#<欄位>] [-e …] [--platform <平台>] [--purpose <用途>] -- <命令> [參數…]

向 Kioku 取得憑證的值，放入環境變數交給命令；命令列與對話紀錄中僅留變數名。
命令輸出中原樣出現的值將替換為 ***（少於 {minRedact} 個字元的值除外）。
遮罩僅防止值順手出現在輸出中，並非安全邊界。

  -e 變數=<識別碼>[#<欄位>]  將憑證 <識別碼>（或指定 <欄位>）放入此環境變數，可寫多個
  --platform <平台>          指定本機已設定的用戶端身分（如 codex、opencode、claude-code）
  --purpose <用途>           此次取用的用途，記入存取紀錄，最多 {maxPurpose} 個字；用途含空白時須加引號
  -h, --help                 顯示本說明

命令不經由 shell 直接執行。參數中寫的 $變數 會被外層 shell 提前展開為空值；
若要在參數中使用變數，或使用管線、重新導向，請寫成 sh -c '…'，整段用單引號，變數放在雙引號內：

  kioku run -e PGPASSWORD=pg-main#password -- psql -h db.example.com -U app
  kioku run -e DB_HOST=pg-main#host -e PGPASSWORD=pg-main#password -- sh -c 'psql -h "$DB_HOST" -U app'
  kioku run -e TOKEN=github-token --purpose '查看 issue' -- sh -c 'curl -H "Authorization: Bearer $TOKEN" https://api.example.com/issues'

結束碼與命令相同，命令被訊號終止時 kioku 亦以相同訊號結束；參數錯誤或取值失敗時為 2。
位址與存取金鑰：優先讀取 --platform 或環境變數 KIOKU_SERVER_URL / KIOKU_API_KEY，未設定時自動回退至本機已設定用戶端。
`,
    'core.run.missingEnvValue': '-e 後面須填寫 變數=<識別碼>[#<欄位>]',
    'core.run.duplicateVar': '變數 {name} 重複指定',
    'core.run.duplicatePlatform': '--platform 只能指定一次',
    'core.run.missingPlatform': '--platform 後面須填寫平台名稱',
    'core.run.duplicatePurpose': '--purpose 只能指定一次',
    'core.run.missingPurpose': '--purpose 後面須填寫用途',
    'core.run.unknownArg': '不認識的參數 {arg}',
    'core.run.missingSeparator': '命令前面須加上 --',
    'core.run.missingCommand': '-- 後面須填寫命令',
    'core.run.missingEnv': '至少須指定一個 -e',
    'core.run.tooManyRefs': '一次最多取得 {max} 項',
    'core.run.invalidEnvSpec': '-e 須寫成 變數=<識別碼>[#<欄位>]',
    'core.run.invalidVarName': '變數名稱 {name} 只能包含字母、數字和底線，且不能以數字開頭',
    'core.run.invalidSlug':
      '{name} 須寫成 {name}=<識別碼> 或 {name}=<識別碼>#<欄位>；識別碼只能使用小寫字母、數字、.、_ 與 -，以字母或數字開頭，最長 64 個字元',
    'core.run.invalidSlugField':
      '{name} 須寫成 {name}=<識別碼> 或 {name}=<識別碼>#<欄位>；識別碼只能使用小寫字母、數字、.、_ 與 -，欄位名只能使用小寫字母、數字、_ 與 -，以字母或數字開頭，最長 64 個字元',
    'core.run.purposeTooLong': '--purpose 最多 {max} 個字',
    'core.run.purposeControlChars': '--purpose 不能包含換行等控制字元',
    'core.run.commandNotFound': 'kioku：找不到命令 {command}',
    'core.run.spawnFailed': 'kioku：無法啟動 {command}（{reason}）',
    'core.run.valueContainsNul': 'kioku：{label} 的值含有空字元，無法放入環境變數',
    'core.run.shortValueWarning': 'kioku：{vars} 的值太短，輸出中不會遮罩',
    'core.run.expiredWarning': 'kioku：憑證 {identifier} 已於 {expiresAt} 到期，值可能已失效',
    'plugin.setupHint':
      '執行 kioku setup {platform} 設定（沒有 kioku 命令時用 npx @kioku-memory/cli setup {platform}）',
    'plugin.loginHint':
      '執行 kioku login {platform}（沒有 kioku 命令時用 npx @kioku-memory/cli login {platform}）',
    'plugin.loginHintConfigure':
      '執行 kioku login {platform} 設定（沒有 kioku 命令時用 npx @kioku-memory/cli login {platform}）',
    'plugin.unknownEvent': '未知事件 {event}',
    'plugin.notConfigured': 'Kioku 外掛尚未設定服務位址與存取金鑰，長期記憶無法使用：{hint}。',
    'plugin.notConfiguredBare': 'Kioku 尚未設定服務位址與存取金鑰，長期記憶無法使用：{hint}',
    'plugin.notConfiguredClaude':
      'Kioku 外掛尚未設定服務位址與存取金鑰，長期記憶無法使用：{hint}或在 /plugin 中為 kioku 填寫設定。',
    'plugin.misconfigured': 'Kioku 外掛的設定無法使用，長期記憶無法使用：{reason}。{hint}。',
    'plugin.misconfiguredBare': 'Kioku 的設定無法使用，長期記憶無法使用：{reason}。{hint}',
    'plugin.claude.keyFormatNotice':
      'Kioku 外掛的存取金鑰格式不對，長期記憶無法使用：{hint}或在 /plugin 中為 kioku 重新填寫存取金鑰。',
    'plugin.claude.configNotice':
      'Kioku 外掛的設定無法使用，長期記憶無法使用：{reason}。{hint}或在 /plugin 中修改。',
    'plugin.claude.urlNotice':
      'Kioku 外掛的服務位址無法使用，長期記憶無法使用：{reason}，{hint}或在 /plugin 中為 kioku 修改。',
    'plugin.claude.partialConfig':
      '只在 /plugin 中填寫了服務位址或存取金鑰中的一項，兩項須同時填寫或留空',
    'plugin.hookInactive': 'Kioku {event} 未生效：{reason}',
    'plugin.inactive': 'Kioku 外掛未生效：{reason}',
    'plugin.turnFailed': 'Kioku 這次未生效（{reason}），稍後的輸入會再試',
    'plugin.turnMisconfigured': 'Kioku 這次未生效：{reason}。{hint}',
    'plugin.reportFailed': 'Kioku 這一輪未上報（{reason}），稍後再試',
    'plugin.errorTurnInactive': 'Kioku 外掛發生錯誤（{reason}），這一輪未生效',
    'plugin.errorTurnUnreported': 'Kioku 外掛發生錯誤（{reason}），這一輪未上報',
    'plugin.mcp.bridgeError': 'Kioku MCP 橋接異常：{reason}',
    'plugin.mcp.inactive': 'Kioku MCP 未生效：{reason}',
    'plugin.mcp.requestFailed': 'Kioku MCP 請求失敗：{reason}',
    'plugin.mcp.requestFailedBare': 'Kioku MCP 請求失敗',
    'plugin.mcp.invalidResponse': 'Kioku 回傳的 MCP 回應格式不對',
    'plugin.mcp.notConfigured': 'Kioku 尚未設定服務位址與存取金鑰：{hint}',
    'plugin.mcp.notConfiguredClaude': 'Kioku 尚未設定服務位址與存取金鑰：{hint}或在 /plugin 中填寫',
    'plugin.mcp.partialClaude':
      'Kioku 只在 /plugin 中填寫了服務位址或存取金鑰中的一項，須成對填寫或同時留空（也可{hint}）',
    'plugin.mcp.reauthHint': '{reason}：{hint}重新授權',
    'plugin.tools.listFailed': '未能取得 Kioku 工具清單（{reason}），稍後再試',
    'plugin.tools.disallowed': '此次執行中無法使用 Kioku 工具',
    'plugin.tools.callFailed': 'Kioku 此次呼叫失敗',
    'plugin.tools.callFailedWithReason': 'Kioku 此次呼叫失敗：{reason}',
    'plugin.tools.emptyResult': '（無內容）',
    'plugin.openclaw.description': 'Kioku 長期記憶：啟動載入、每輪召回、工作階段摘要與記憶工具',
    'plugin.pi.mcpDescription': 'Kioku 長期記憶',
    'plugin.pi.mcpRegisterFailed':
      'Kioku 的 MCP 服務未能註冊（名稱已被佔用，或此版本的 pi 不支援）',
    'plugin.shellEnv.missingDataDir': '缺少 CLAUDE_PLUGIN_DATA',
    'plugin.shellEnv.invalidSessionId': '工作階段識別碼無效',
    'plugin.shellEnv.notConfigured': '外掛未設定服務位址或存取金鑰',
    'plugin.shellEnv.missingEnvFile': '缺少 CLAUDE_ENV_FILE',
    'plugin.shellEnv.controlChars': '服務位址或外掛資料目錄含有控制字元',
    'plugin.shellEnv.cleanupFailed':
      'Kioku 工作階段結束時未刪除 kioku 命令的存取金鑰檔案：{reason}',
    'plugin.shellEnv.writeFailed': 'Kioku 未能寫入 kioku 命令的設定：{reason}',
  }),
  en: Object.freeze({
    'core.listSeparator': ', ',
    'core.cli.errorPrefix': 'kioku: {message}',
    'core.cli.internalError': 'kioku: internal error',
    'core.cli.internalErrorWithKind': 'kioku: internal error ({kind})',
    'core.command.newlineInCmdArgs':
      'Arguments contain line breaks, which cannot be passed intact through cmd.exe',
    'core.config.notConfigured':
      'Missing Kioku server URL or API key: run kioku login <platform>, or set KIOKU_SERVER_URL and KIOKU_API_KEY',
    'core.config.platformNotConfigured':
      'Platform {platform} is not configured: run kioku login {platform} or kioku setup {platform} first',
    'core.config.invalidEnvPlatform':
      'Environment variable KIOKU_PLATFORM has an invalid platform name: {platform}',
    'core.config.multipleProfiles':
      'Multiple configured clients found ({clients}); specify one with --platform <platform>',
    'core.config.emptyKeyFile': 'file is empty',
    'core.config.readKeyFileFailed':
      'Failed to read API key file {file} ({problem}): start a new session or set KIOKU_API_KEY',
    'core.config.urlSubjectReplacement': 'KIOKU_SERVER_URL',
    'core.http.keyFormatError':
      'Invalid API key format: must contain only visible ASCII characters with no whitespace',
    'core.http.unknownError': 'Unknown error',
    'core.http.timeout': 'Timed out connecting to Kioku ({seconds}s)',
    'core.http.connectFailed': 'Unable to connect to Kioku',
    'core.http.connectFailedWithCode': 'Unable to connect to Kioku ({code})',
    'core.http.redirect':
      'Kioku returned a redirect ({status}); update the server URL to the redirect target',
    'core.http.redirectWithOrigin':
      'Kioku returned a redirect ({status}); update the server URL to the redirect target (for example, {origin})',
    'core.http.invalidKey': 'API key is invalid or revoked',
    'core.http.databaseUnavailable': 'Kioku database is temporarily unavailable; retry shortly',
    'core.http.cancelled': 'Cancelled',
    'core.http.httpStatus': 'Kioku returned HTTP {status}',
    'core.http.invalidResponse': 'Invalid response format from Kioku',
    'core.mcp.rejected': 'Kioku rejected the call',
    'core.mcp.rejectedWithReason': 'Kioku rejected the call: {reason}',
    'core.profile.invalidPlatform': 'Invalid platform name',
    'core.profile.urlSubject': 'Server URL',
    'core.profile.urlWhitespace': 'Server URL must not contain whitespace or control characters',
    'core.profile.urlInvalid': 'Server URL is not a valid URL',
    'core.profile.urlScheme': 'Server URL must start with http:// or https://',
    'core.profile.urlExtras':
      'Server URL must not include credentials, query parameters, or fragments',
    'core.profile.readFailed': 'Failed to read {file} ({kind})',
    'core.profile.invalidJson': '{file} is not valid JSON',
    'core.profile.missingFields': '{file} is missing serverUrl or apiKey',
    'core.profile.invalidFile': '{file}: {problem}',
    'core.profile.writeFailed': 'Failed to write {file} ({kind})',
    'core.profile.removeFailed': 'Failed to delete {file} ({kind})',
    'core.kioku.overview': `Usage: kioku run -e VAR=<slug>[#<field>] [-e ...] [--platform <platform>] [--purpose <purpose>] -- <command> [args...]

The plugin-bundled CLI entrypoint only includes kioku run (resolve credentials into environment variables and redact output).
For the interactive console, client setup, and memory commands, use @kioku-memory/cli:

  npx @kioku-memory/cli
  npm install -g @kioku-memory/cli

Run subcommand usage: kioku run --help
`,
    'core.kioku.fullCliOnly':
      'kioku: the plugin-bundled entrypoint only includes run; run npx @kioku-memory/cli {sub} (or install @kioku-memory/cli globally)',
    'core.kioku.unknownSubcommand': 'kioku: unknown subcommand {sub}',
    'core.kioku.missingLangValue':
      'kioku: {flag} requires a locale value (zh-CN, zh-TW, en, or auto)',
    'core.kioku.invalidLocale':
      'kioku: unsupported locale {value} (choose zh-CN, zh-TW, en, or auto)',
    'core.run.usage': `Usage: kioku run -e VAR=<slug>[#<field>] [-e ...] [--platform <platform>] [--purpose <purpose>] -- <command> [args...]

Resolve credential values from Kioku into environment variables for a command; only variable names appear in command lines and transcripts.
Exact values appearing in command output are redacted as *** (except values shorter than {minRedact} characters).
Redaction only prevents accidental output exposure and is not a security boundary.

  -e VAR=<slug>[#<field>]  Put credential <slug> (or <field>) into VAR; can be specified multiple times
  --platform <platform>    Use a specific locally configured client profile (e.g. codex, opencode, claude-code)
  --purpose <purpose>      Reason recorded in access logs, up to {maxPurpose} characters; quote if it contains spaces
  -h, --help               Show this help

The command executes directly without a shell. Unquoted $VAR in arguments is expanded early by the outer shell;
to reference variables in arguments or use pipes/redirections, wrap with sh -c '...' and double-quote variables inside:

  kioku run -e PGPASSWORD=pg-main#password -- psql -h db.example.com -U app
  kioku run -e DB_HOST=pg-main#host -e PGPASSWORD=pg-main#password -- sh -c 'psql -h "$DB_HOST" -U app'
  kioku run -e TOKEN=github-token --purpose 'Check issues' -- sh -c 'curl -H "Authorization: Bearer $TOKEN" https://api.example.com/issues'

Exit code matches the command (and terminating signals are re-raised when applicable); invalid arguments or resolution failures exit with 2.
Server URL and API key: uses --platform or KIOKU_SERVER_URL / KIOKU_API_KEY first, then falls back to locally configured client profiles.
`,
    'core.run.missingEnvValue': '-e requires VAR=<slug>[#<field>]',
    'core.run.duplicateVar': 'Variable {name} was specified more than once',
    'core.run.duplicatePlatform': '--platform can only be specified once',
    'core.run.missingPlatform': '--platform requires a platform name',
    'core.run.duplicatePurpose': '--purpose can only be specified once',
    'core.run.missingPurpose': '--purpose requires a value',
    'core.run.unknownArg': 'Unknown argument {arg}',
    'core.run.missingSeparator': 'Missing -- before command',
    'core.run.missingCommand': 'Missing command after --',
    'core.run.missingEnv': 'At least one -e option is required',
    'core.run.tooManyRefs': 'At most {max} credential references can be resolved at once',
    'core.run.invalidEnvSpec': '-e must be written as VAR=<slug>[#<field>]',
    'core.run.invalidVarName':
      'Variable name {name} must contain only letters, digits, and underscores, and cannot start with a digit',
    'core.run.invalidSlug':
      '{name} must be {name}=<slug> or {name}=<slug>#<field>; slug may use only lowercase letters, digits, ".", "_", and "-", must start with a letter or digit, and be at most 64 characters',
    'core.run.invalidSlugField':
      '{name} must be {name}=<slug> or {name}=<slug>#<field>; slug allows lowercase letters, digits, ".", "_", and "-", field allows lowercase letters, digits, "_", and "-", both starting with a letter or digit and up to 64 characters',
    'core.run.purposeTooLong': '--purpose must be at most {max} characters',
    'core.run.purposeControlChars': '--purpose must not contain line breaks or control characters',
    'core.run.commandNotFound': 'kioku: command not found: {command}',
    'core.run.spawnFailed': 'kioku: failed to start {command} ({reason})',
    'core.run.valueContainsNul':
      'kioku: value of {label} contains a NUL byte and cannot be stored in an environment variable',
    'core.run.shortValueWarning':
      'kioku: value of {vars} is too short and will not be redacted in output',
    'core.run.expiredWarning':
      'kioku: credential {identifier} expired at {expiresAt}; its value may no longer work',
    'plugin.setupHint':
      'Run kioku setup {platform} (or npx @kioku-memory/cli setup {platform} if kioku is not installed)',
    'plugin.loginHint':
      'Run kioku login {platform} (or npx @kioku-memory/cli login {platform} if kioku is not installed)',
    'plugin.loginHintConfigure':
      'Run kioku login {platform} to configure (or npx @kioku-memory/cli login {platform} if kioku is not installed)',
    'plugin.unknownEvent': 'Unknown event {event}',
    'plugin.notConfigured':
      'Kioku plugin is not configured with a server URL and API key; long-term memory is unavailable: {hint}.',
    'plugin.notConfiguredBare':
      'Kioku is not configured with a server URL and API key; long-term memory is unavailable: {hint}',
    'plugin.notConfiguredClaude':
      'Kioku plugin is not configured with a server URL and API key; long-term memory is unavailable: {hint} or configure kioku in /plugin.',
    'plugin.misconfigured':
      'Kioku plugin configuration is invalid; long-term memory is unavailable: {reason}. {hint}.',
    'plugin.misconfiguredBare':
      'Kioku configuration is invalid; long-term memory is unavailable: {reason}. {hint}',
    'plugin.claude.keyFormatNotice':
      'Kioku plugin API key format is invalid; long-term memory is unavailable: {hint} or update the API key for kioku in /plugin.',
    'plugin.claude.configNotice':
      'Kioku plugin configuration is invalid; long-term memory is unavailable: {reason}. {hint} or update it in /plugin.',
    'plugin.claude.urlNotice':
      'Kioku plugin server URL is invalid; long-term memory is unavailable: {reason}; {hint} or update it for kioku in /plugin.',
    'plugin.claude.partialConfig':
      'Only one of server URL or API key is set in /plugin; provide both or leave both empty',
    'plugin.hookInactive': 'Kioku {event} inactive: {reason}',
    'plugin.inactive': 'Kioku plugin inactive: {reason}',
    'plugin.turnFailed': 'Kioku failed for this turn ({reason}); will retry on a later prompt',
    'plugin.turnMisconfigured': 'Kioku failed for this turn: {reason}. {hint}',
    'plugin.reportFailed': 'Kioku failed to report this turn ({reason}); will retry later',
    'plugin.errorTurnInactive': 'Kioku plugin error ({reason}); inactive for this turn',
    'plugin.errorTurnUnreported': 'Kioku plugin error ({reason}); this turn was not reported',
    'plugin.mcp.bridgeError': 'Kioku MCP bridge error: {reason}',
    'plugin.mcp.inactive': 'Kioku MCP inactive: {reason}',
    'plugin.mcp.requestFailed': 'Kioku MCP request failed: {reason}',
    'plugin.mcp.requestFailedBare': 'Kioku MCP request failed',
    'plugin.mcp.invalidResponse': 'Invalid MCP response format from Kioku',
    'plugin.mcp.notConfigured': 'Kioku is not configured with a server URL and API key: {hint}',
    'plugin.mcp.notConfiguredClaude':
      'Kioku is not configured with a server URL and API key: {hint} or configure it in /plugin',
    'plugin.mcp.partialClaude':
      'Only one of server URL or API key is set in /plugin; provide both or leave both empty (or {hint})',
    'plugin.mcp.reauthHint': '{reason}: {hint} to re-authorize',
    'plugin.tools.listFailed': 'Failed to fetch Kioku tool list ({reason}); will retry later',
    'plugin.tools.disallowed': 'Kioku tools are not available in this run',
    'plugin.tools.callFailed': 'Kioku tool call failed',
    'plugin.tools.callFailedWithReason': 'Kioku tool call failed: {reason}',
    'plugin.tools.emptyResult': '(no content)',
    'plugin.openclaw.description':
      'Kioku long-term memory: startup context, per-turn recall, session summaries, and memory tools',
    'plugin.pi.mcpDescription': 'Kioku long-term memory',
    'plugin.pi.mcpRegisterFailed':
      'Failed to register Kioku MCP server (name already in use or unsupported by this version of pi)',
    'plugin.shellEnv.missingDataDir': 'Missing CLAUDE_PLUGIN_DATA',
    'plugin.shellEnv.invalidSessionId': 'Invalid session ID',
    'plugin.shellEnv.notConfigured': 'Plugin is not configured with a server URL or API key',
    'plugin.shellEnv.missingEnvFile': 'Missing CLAUDE_ENV_FILE',
    'plugin.shellEnv.controlChars':
      'Server URL or plugin data directory contains control characters',
    'plugin.shellEnv.cleanupFailed':
      'Kioku failed to remove kioku API key file on session end: {reason}',
    'plugin.shellEnv.writeFailed': 'Kioku failed to write kioku command configuration: {reason}',
  }),
})

export const tCore = createTranslator(CORE_MESSAGES)
