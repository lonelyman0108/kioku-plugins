// 托管加密凭据命令行管理：kioku cred ls 与 kioku cred set。
// 绝不回显或打印任何凭据机密值；报错文字统一经 plain() 过滤控制字符并脱敏访问密钥与已输入密文。

import {
  SUPPORTED_API,
  ServerMismatch,
  UNAVAILABLE_TEXT,
  assertServerSupported,
  explained,
} from '../api.ts'
import {
  DATABASE_UNAVAILABLE_CODE,
  KeyRejected,
  KiokuFailure,
  UsageError,
  errorCodeOf,
  fetchFailure,
  isRedirect,
  plain,
  redirectError,
} from '../core.ts'
import { isInteractiveTty, resolveIdentity } from '../identity.ts'
import { isCancel, loadPrompts, type PromptsUi } from '../prompts.ts'
import { readHidden } from '../secret.ts'
import type { Env, Reader, TargetConfig, Writer } from '../types.ts'
import { createTheme, renderBox, type CliTheme } from '../ui/theme.ts'
import { displayWidth, wrapWidth } from '../ui/width.ts'

const TIMEOUT = 15_000
const MAX_FIELD_BYTES = 16 * 1024
const MAX_FIELDS = 32
const MAX_REALMS = 32
const LABEL_MAX = 64
const DESC_MAX = 500
const MIN_SECRET_MASK_CHARS = 4

const SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/
const FIELD_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/
const REALM_RE = /^[a-z0-9._\-\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]{1,64}$/
const CONTROL_RE = /\p{Cc}/u

export const CREDENTIAL_KINDS = ['secret', 'login', 'api', 'database', 'ssh'] as const
export type CredentialKind = (typeof CREDENTIAL_KINDS)[number]

export interface CredentialFieldMeta {
  name: string
  label?: string
  secret: boolean
  multiline?: boolean
}

export interface CredentialMeta {
  id: string
  slug: string
  label: string
  description: string | null
  kind: CredentialKind
  primaryField: string
  fieldMeta: CredentialFieldMeta[]
  provider: string
  externalRef: string | null
  allowedRealms: string[] | null
  createdAt: string
  updatedAt: string
}

interface CredentialTemplate {
  kind: CredentialKind
  label: string
  hint: string
  defaultPrimaryField: string
  fields: readonly CredentialFieldMeta[]
}

export const CREDENTIAL_TEMPLATES: Readonly<Record<CredentialKind, CredentialTemplate>> = {
  secret: {
    kind: 'secret',
    label: '通用密文',
    hint: '单值密文，如令牌或密钥',
    defaultPrimaryField: 'value',
    fields: [{ name: 'value', label: '值', secret: true }],
  },
  login: {
    kind: 'login',
    label: '账号与密码',
    hint: 'url / username / password / recovery_codes',
    defaultPrimaryField: 'password',
    fields: [
      { name: 'url', label: '登录地址', secret: false },
      { name: 'username', label: '用户名', secret: false },
      { name: 'password', label: '密码', secret: true },
      { name: 'recovery_codes', label: '恢复码', secret: true, multiline: true },
    ],
  },
  api: {
    kind: 'api',
    label: 'API / 服务凭据',
    hint: 'endpoint / token / api_secret',
    defaultPrimaryField: 'token',
    fields: [
      { name: 'endpoint', label: '接口地址', secret: false },
      { name: 'token', label: '访问令牌', secret: true },
      { name: 'api_secret', label: '密钥', secret: true },
    ],
  },
  database: {
    kind: 'database',
    label: '数据库连接',
    hint: 'url / host / port / database / username / password',
    defaultPrimaryField: 'url',
    fields: [
      { name: 'url', label: '连接串', secret: true },
      { name: 'host', label: '主机', secret: false },
      { name: 'port', label: '端口', secret: false },
      { name: 'database', label: '数据库名', secret: false },
      { name: 'username', label: '用户名', secret: false },
      { name: 'password', label: '密码', secret: true },
    ],
  },
  ssh: {
    kind: 'ssh',
    label: 'SSH / 密钥对',
    hint: 'host / username / public_key / private_key / passphrase',
    defaultPrimaryField: 'private_key',
    fields: [
      { name: 'host', label: '主机', secret: false },
      { name: 'username', label: '用户名', secret: false },
      { name: 'public_key', label: '公钥', secret: false, multiline: true },
      { name: 'private_key', label: '私钥', secret: true, multiline: true },
      { name: 'passphrase', label: '私钥口令', secret: true },
    ],
  },
}

const UNSUPPORTED_SERVER_TEXT = '当前服务端暂不支持命令行凭据管理，请升级服务端'

export const CRED_LS_USAGE = `用法：kioku cred ls [--kind <类型>] [--realm <场域>] [--platform <平台>] [--json]

列出当前访问密钥可见的托管凭据目录（仅元数据，不含任何明文值）。

  --kind <类型>      按类型筛选：secret / login / api / database / ssh
  --realm <场域>     按允许场域筛选（可重复或逗号分隔）
  --platform <平台>  指定使用哪个已配置客户端的身份
  --json             以 JSON 格式输出凭据目录
`

export const CRED_SET_USAGE = `用法：kioku cred set <标识> [选项]

创建或局部更新托管加密凭据；在终端下省略全部属性与字段选项时进入交互式引导。

  <标识>                     凭据唯一标识（小写字母、数字与 ._-，以字母或数字开头）
  --kind <类型>              类型模板：secret / login / api / database / ssh
  --label <名称>             显示名称（新建时必填，最多 ${LABEL_MAX} 字）
  --desc <说明>              可选说明（最多 ${DESC_MAX} 字）
  --clear-desc               清空说明
  --primary <字段名>         设置默认注入字段
  --realm <场域>             设置允许场域（可重复或逗号分隔）
  --unscoped                 设为不限场域（允许场域置空）
  -f, --field <键>[=<值>]    设置字段（可重复；省略 = 时在终端不回显输入）
  --plain-field <键>=<值>    设置非机密展示属性字段（服务端仍加密存储）
  --secret-field <键>[=<值>] 设置机密字段（可重复；省略 = 时在终端不回显输入）
  --field-stdin <键>         从标准输入管道读取单字段密文（上限 16 KiB，拒含空字符）
  --remove-field <键>        移除指定字段（可重复或逗号分隔）
  --platform <平台>          指定使用哪个已配置客户端的身份
  --json                     以 JSON 格式输出保存后的凭据元数据
`

export const CRED_USAGE = `用法：kioku cred <操作> [参数…]

管理 Kioku 加密托管凭据（所有机密值仅在传输时写入，绝不回显或落盘明文）。

操作：
  ls    列出可见的托管凭据目录、字段结构与允许场域
  set   创建或局部更新托管加密凭据（支持复合字段、标准输入与交互式引导）

${CRED_LS_USAGE.trimEnd()}

${CRED_SET_USAGE.trimEnd()}
`

function boxWidthFor(out: { columns?: number }): number {
  return Math.min(92, Math.max(54, (out.columns ?? 88) - 2))
}

function isCredentialKind(value: string): value is CredentialKind {
  return (CREDENTIAL_KINDS as readonly string[]).includes(value)
}

function parseKind(raw: string): CredentialKind {
  const clean = raw.trim().toLowerCase()
  if (!isCredentialKind(clean)) {
    throw new UsageError(`--kind 只收 ${CREDENTIAL_KINDS.join('、')}`)
  }
  return clean
}

function parseSlug(raw: string): string {
  const clean = raw.trim().toLowerCase()
  if (!SLUG_RE.test(clean)) {
    throw new UsageError('标识只用小写字母、数字、.、_ 和 -，以字母或数字开头，最长 64 个字符')
  }
  return clean
}

function parseFieldName(raw: string, flag: string, hideInput = false): string {
  const clean = raw.trim().toLowerCase()
  if (!FIELD_RE.test(clean)) {
    throw new UsageError(
      hideInput
        ? `${flag} 格式不对：字段名只用小写字母、数字、_ 和 -，以字母或数字开头，最长 64 个字符`
        : `${flag} 的字段名格式不对：只用小写字母、数字、_ 和 -，以字母或数字开头，最长 64 个字符`,
    )
  }
  return clean
}

function parseLabel(raw: string): string {
  const clean = raw.trim()
  if (!clean) throw new UsageError('--label 不能为空')
  if (clean.length > LABEL_MAX) throw new UsageError(`--label 最多 ${LABEL_MAX} 个字符`)
  if (CONTROL_RE.test(clean)) throw new UsageError('--label 不能含换行等控制字符')
  return clean
}

function parseDescription(raw: string): string {
  const clean = raw.trim()
  if (clean.length > DESC_MAX) throw new UsageError(`--desc 最多 ${DESC_MAX} 个字符`)
  return clean
}

function parseRealmList(raw: string, into: string[]): void {
  const parts = raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
  if (!parts.length) throw new UsageError('--realm 后面要写场域标识')
  for (const part of parts) {
    if (!REALM_RE.test(part) || part.includes('{{cred:')) {
      throw new UsageError(`--realm 场域格式不对：${plain(part)}`)
    }
    if (!into.includes(part)) into.push(part)
  }
  if (into.length > MAX_REALMS) throw new UsageError(`--realm 最多 ${MAX_REALMS} 个`)
}

// 未知选项报错时截断 = 及后续内容并过滤控制字符，避免拼写错误（如 --filed=password=...）泄露明文
function unknownFlagError(arg: string): UsageError {
  const flagName = arg.includes('=') ? arg.slice(0, arg.indexOf('=')) : arg
  return new UsageError(`不认识的选项 ${plain(flagName)}`)
}

function validateFieldValue(name: string, value: string): void {
  if (!value) throw new UsageError(`字段 ${name} 的值不能为空`)
  if (value.includes('\0')) throw new UsageError(`字段 ${name} 的值不能包含空字符`)
  if (Buffer.byteLength(value, 'utf8') > MAX_FIELD_BYTES) {
    throw new UsageError(`字段 ${name} 的值超出大小上限（16 KiB）`)
  }
}

// 清洗服务端返回文字，遮蔽当前访问密钥与用户本次输入的全部机密值，防止任何明文经报错泄露
function maskSecrets(raw: unknown, key: string, secretValues: readonly string[] = []): string {
  let str = typeof raw === 'string' ? raw : ''
  if (key) str = str.split(key).join('***')
  const uniqueSecrets = [...new Set(secretValues)]
    .filter((v) => v.length >= MIN_SECRET_MASK_CHARS)
    .sort((a, b) => b.length - a.length)
  for (const secret of uniqueSecrets) {
    str = str.split(secret).join('***')
  }
  for (const secret of secretValues) {
    if (secret && secret.length < MIN_SECRET_MASK_CHARS && str.trim() === secret) {
      str = '***'
    }
  }
  return plain(str)
}

function readFlagValue(argv: string[], index: number, flag: string): [string, number] {
  const arg = argv[index]
  if (arg.startsWith(`${flag}=`)) {
    return [arg.slice(flag.length + 1), index]
  }
  const next = argv[index + 1]
  if (next === undefined) throw new UsageError(`${flag} 后面要写参数值`)
  return [next, index + 1]
}

export interface CredLsOptions {
  kind?: CredentialKind
  realms: string[]
  platform?: string
  json: boolean
}

export function parseCredLsArgs(argv: string[]): CredLsOptions {
  let kind: CredentialKind | undefined
  const realms: string[] = []
  let platform: string | undefined
  let json = false
  let endOfFlags = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!endOfFlags && arg === '--') {
      endOfFlags = true
      continue
    }
    if (!endOfFlags && arg === '--json') {
      json = true
    } else if (!endOfFlags && (arg === '--kind' || arg.startsWith('--kind='))) {
      const [val, next] = readFlagValue(argv, i, '--kind')
      i = next
      kind = parseKind(val)
    } else if (!endOfFlags && (arg === '--realm' || arg.startsWith('--realm='))) {
      const [val, next] = readFlagValue(argv, i, '--realm')
      i = next
      parseRealmList(val, realms)
    } else if (!endOfFlags && (arg === '--platform' || arg.startsWith('--platform='))) {
      const [val, next] = readFlagValue(argv, i, '--platform')
      i = next
      if (!val.trim()) throw new UsageError('--platform 后面要写客户端名')
      platform = val
    } else if (!endOfFlags && arg.startsWith('-')) {
      throw unknownFlagError(arg)
    } else {
      throw new UsageError(`不认识的参数 ${plain(arg)}`)
    }
  }

  return { kind, realms, platform, json }
}

export interface PromptedFieldSpec {
  name: string
  explicitSecret?: boolean
}

export interface CredSetOptions {
  slug: string
  kind?: CredentialKind
  label?: string
  description?: string | null
  primaryField?: string
  allowedRealms?: string[] | null
  fields: Map<string, string>
  secretFlagByField: Map<string, boolean>
  sensitiveFieldNames: Set<string>
  promptedFields: PromptedFieldSpec[]
  stdinField?: string
  removeFields: string[]
  platform?: string
  json: boolean
}

export function parseCredSetArgs(argv: string[]): CredSetOptions {
  let slug: string | undefined
  let kind: CredentialKind | undefined
  let label: string | undefined
  let description: string | null | undefined
  let descGiven = false
  let clearDesc = false
  let primaryField: string | undefined
  let realms: string[] | undefined
  let unscoped = false
  const fields = new Map<string, string>()
  const secretFlagByField = new Map<string, boolean>()
  const sensitiveFieldNames = new Set<string>()
  const promptedFields: PromptedFieldSpec[] = []
  const seenFields = new Set<string>()
  let stdinField: string | undefined
  const removeFields: string[] = []
  let platform: string | undefined
  let json = false
  let endOfFlags = false

  const registerFieldName = (name: string) => {
    if (seenFields.has(name)) throw new UsageError(`字段 ${name} 写了两次`)
    seenFields.add(name)
  }

  const parseFieldEntry = (spec: string, flag: string, mode: 'auto' | 'plain' | 'secret'): void => {
    const eq = spec.indexOf('=')
    if (eq === -1) {
      if (mode === 'plain') {
        throw new UsageError('--plain-field 须写成 <字段名>=<值>')
      }
      const name = parseFieldName(spec, flag, true)
      registerFieldName(name)
      promptedFields.push({
        name,
        ...(mode === 'secret' ? { explicitSecret: true } : {}),
      })
      if (mode === 'secret') secretFlagByField.set(name, true)
      sensitiveFieldNames.add(name)
      return
    }
    const rawName = spec.slice(0, eq)
    const value = spec.slice(eq + 1)
    const name = parseFieldName(rawName, flag, true)
    validateFieldValue(name, value)
    registerFieldName(name)
    fields.set(name, value)
    if (mode === 'plain') {
      secretFlagByField.set(name, false)
    } else if (mode === 'secret') {
      secretFlagByField.set(name, true)
      sensitiveFieldNames.add(name)
    } else {
      sensitiveFieldNames.add(name)
    }
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!endOfFlags && arg === '--') {
      endOfFlags = true
      continue
    }
    if (!endOfFlags && arg === '--json') {
      json = true
    } else if (!endOfFlags && arg === '--clear-desc') {
      if (descGiven) throw new UsageError('--desc 与 --clear-desc 不能同时指定')
      clearDesc = true
      description = null
    } else if (!endOfFlags && arg === '--unscoped') {
      if (realms !== undefined) throw new UsageError('--realm 与 --unscoped 不能同时指定')
      unscoped = true
    } else if (!endOfFlags && (arg === '--kind' || arg.startsWith('--kind='))) {
      const [val, next] = readFlagValue(argv, i, '--kind')
      i = next
      kind = parseKind(val)
    } else if (!endOfFlags && (arg === '--label' || arg.startsWith('--label='))) {
      const [val, next] = readFlagValue(argv, i, '--label')
      i = next
      label = parseLabel(val)
    } else if (!endOfFlags && (arg === '--desc' || arg.startsWith('--desc='))) {
      if (clearDesc) throw new UsageError('--desc 与 --clear-desc 不能同时指定')
      const [val, next] = readFlagValue(argv, i, '--desc')
      i = next
      descGiven = true
      description = parseDescription(val)
    } else if (!endOfFlags && (arg === '--primary' || arg.startsWith('--primary='))) {
      const [val, next] = readFlagValue(argv, i, '--primary')
      i = next
      primaryField = parseFieldName(val, '--primary')
    } else if (!endOfFlags && (arg === '--realm' || arg.startsWith('--realm='))) {
      if (unscoped) throw new UsageError('--realm 与 --unscoped 不能同时指定')
      const [val, next] = readFlagValue(argv, i, '--realm')
      i = next
      realms ??= []
      parseRealmList(val, realms)
    } else if (
      !endOfFlags &&
      (arg === '-f' || arg.startsWith('-f=') || arg === '--field' || arg.startsWith('--field='))
    ) {
      const flag = arg === '-f' || arg.startsWith('-f=') ? '-f' : '--field'
      const [val, next] = readFlagValue(argv, i, flag)
      i = next
      parseFieldEntry(val, flag, 'auto')
    } else if (!endOfFlags && (arg === '--plain-field' || arg.startsWith('--plain-field='))) {
      const [val, next] = readFlagValue(argv, i, '--plain-field')
      i = next
      parseFieldEntry(val, '--plain-field', 'plain')
    } else if (!endOfFlags && (arg === '--secret-field' || arg.startsWith('--secret-field='))) {
      const [val, next] = readFlagValue(argv, i, '--secret-field')
      i = next
      parseFieldEntry(val, '--secret-field', 'secret')
    } else if (!endOfFlags && (arg === '--field-stdin' || arg.startsWith('--field-stdin='))) {
      if (stdinField !== undefined) throw new UsageError('--field-stdin 最多指定一次')
      const [val, next] = readFlagValue(argv, i, '--field-stdin')
      i = next
      const name = parseFieldName(val, '--field-stdin')
      registerFieldName(name)
      stdinField = name
      sensitiveFieldNames.add(name)
    } else if (!endOfFlags && (arg === '--remove-field' || arg.startsWith('--remove-field='))) {
      const [val, next] = readFlagValue(argv, i, '--remove-field')
      i = next
      const parts = val
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
      if (!parts.length) throw new UsageError('--remove-field 后面要写字段名')
      for (const part of parts) {
        const name = parseFieldName(part, '--remove-field')
        if (!removeFields.includes(name)) removeFields.push(name)
      }
    } else if (!endOfFlags && (arg === '--platform' || arg.startsWith('--platform='))) {
      const [val, next] = readFlagValue(argv, i, '--platform')
      i = next
      if (!val.trim()) throw new UsageError('--platform 后面要写客户端名')
      platform = val
    } else if (!endOfFlags && arg.startsWith('-')) {
      throw unknownFlagError(arg)
    } else if (slug !== undefined) {
      throw new UsageError('每次只指定一个凭据标识')
    } else {
      slug = parseSlug(arg)
    }
  }

  if (!slug) throw new UsageError('要指定凭据标识，例如 kioku cred set db-prod --label 生产库')
  if (seenFields.size > MAX_FIELDS) throw new UsageError(`字段最多 ${MAX_FIELDS} 个`)
  if (removeFields.length > MAX_FIELDS) throw new UsageError(`--remove-field 最多 ${MAX_FIELDS} 个`)
  if (stdinField !== undefined && promptedFields.length > 0) {
    throw new UsageError('--field-stdin 不能与交互式字段输入同时使用')
  }
  for (const name of removeFields) {
    if (seenFields.has(name)) throw new UsageError(`字段 ${name} 不能同时设置与移除`)
    if (primaryField === name) throw new UsageError(`默认字段 ${name} 不能同时被移除`)
  }

  return {
    slug,
    kind,
    label,
    description,
    primaryField,
    allowedRealms: unscoped ? null : realms,
    fields,
    secretFlagByField,
    sensitiveFieldNames,
    promptedFields,
    stdinField,
    removeFields,
    platform,
    json,
  }
}

const LS_VALUE_FLAGS = new Set(['--kind', '--realm', '--platform'])
const SET_VALUE_FLAGS = new Set([
  '--kind',
  '--label',
  '--desc',
  '--primary',
  '--realm',
  '--field',
  '-f',
  '--plain-field',
  '--secret-field',
  '--field-stdin',
  '--remove-field',
  '--platform',
])

function wantsCredHelp(argv: string[], valueFlags: ReadonlySet<string>): boolean {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--') return false
    if (arg === '-h' || arg === '--help') return true
    if (valueFlags.has(arg)) i++
  }
  return false
}

async function readFieldFromStdin(stdin: Reader, fieldName: string): Promise<string> {
  const chunks: Buffer[] = []
  let total = 0
  try {
    for await (const chunk of stdin) {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk
      if (buf.includes(0)) {
        throw new KiokuFailure(`字段 ${fieldName} 的标准输入包含空字符，已拒绝读取`)
      }
      total += buf.byteLength
      if (total > MAX_FIELD_BYTES + 2) {
        throw new KiokuFailure(`字段 ${fieldName} 的标准输入超出大小上限（16 KiB）`)
      }
      chunks.push(buf)
    }
  } catch (err) {
    if (err instanceof KiokuFailure) throw err
    throw new KiokuFailure(`无法从标准输入读取字段 ${fieldName}`)
  }
  const raw = Buffer.concat(chunks)
    .toString('utf8')
    .replace(/\r?\n$/, '')
  if (!raw) throw new KiokuFailure(`字段 ${fieldName} 的标准输入为空`)
  if (raw.includes('\0')) {
    throw new KiokuFailure(`字段 ${fieldName} 的标准输入包含空字符，已拒绝读取`)
  }
  if (Buffer.byteLength(raw, 'utf8') > MAX_FIELD_BYTES) {
    throw new KiokuFailure(`字段 ${fieldName} 的标准输入超出大小上限（16 KiB）`)
  }
  return raw
}

async function credRequest(
  config: TargetConfig,
  method: 'GET' | 'PUT',
  path: string,
  {
    body,
    secretValues = [],
  }: {
    body?: unknown
    secretValues?: readonly string[]
  } = {},
): Promise<{ status: number; data: Record<string, unknown> | null }> {
  let res: Response
  let data: Record<string, unknown> | null = null
  try {
    res = await fetch(`${config.url}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${config.key}`,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      // 访问密钥与凭据值只发给已配置的服务端地址，不跟随跳转
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT),
    })
    const rawText = await res.text()
    if (rawText) {
      try {
        const parsed = JSON.parse(rawText) as unknown
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          data = parsed as Record<string, unknown>
        }
      } catch {
        // 非 JSON 响应按无结构化错误体处理
      }
    }
  } catch (err) {
    throw new KiokuFailure(fetchFailure(err, TIMEOUT))
  }
  if (isRedirect(res.status)) {
    throw new KiokuFailure(redirectError(res.status, res.headers.get('location'), config.url))
  }
  if (res.status === 401) throw new KeyRejected()
  if (res.status === 503 && errorCodeOf(data) === DATABASE_UNAVAILABLE_CODE) {
    throw await explained(
      config.url,
      new ServerMismatch(UNAVAILABLE_TEXT, {
        generation: SUPPORTED_API,
        state: 'unavailable',
        version: null,
      }),
    )
  }
  if (!res.ok) {
    const detail = maskSecrets(data?.error, config.key, secretValues)
    if (res.status === 404) {
      const legacyNotFound =
        method === 'GET' || !detail || detail === '接口不存在' || /^404\b|^not found$/i.test(detail)
      throw await explained(
        config.url,
        new KiokuFailure(legacyNotFound ? UNSUPPORTED_SERVER_TEXT : detail),
      )
    }
    if (res.status === 403) {
      throw new KiokuFailure(detail || '当前访问密钥缺少凭据访问或写入权限')
    }
    const fallback = new KiokuFailure(detail || `Kioku 返回 HTTP ${res.status}`)
    if (res.status >= 500) throw await explained(config.url, fallback)
    throw fallback
  }
  return { status: res.status, data }
}

function normalizeFieldMetaList(raw: unknown): CredentialFieldMeta[] {
  if (!Array.isArray(raw)) return []
  const items: CredentialFieldMeta[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const rec = entry as Record<string, unknown>
    if (typeof rec.name !== 'string' || !rec.name) continue
    items.push({
      name: rec.name,
      ...(typeof rec.label === 'string' && rec.label ? { label: rec.label } : {}),
      secret: rec.secret !== false,
      ...(rec.multiline === true ? { multiline: true } : {}),
    })
  }
  return items
}

function parseCredentialMeta(raw: unknown): CredentialMeta | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  if (typeof rec.slug !== 'string' || typeof rec.label !== 'string') return null
  const kind: CredentialKind =
    typeof rec.kind === 'string' && isCredentialKind(rec.kind) ? rec.kind : 'secret'
  const allowedRealms =
    rec.allowedRealms === null
      ? null
      : Array.isArray(rec.allowedRealms)
        ? rec.allowedRealms.filter((item): item is string => typeof item === 'string')
        : null
  return {
    id: typeof rec.id === 'string' ? rec.id : '',
    slug: rec.slug,
    label: rec.label,
    description: typeof rec.description === 'string' ? rec.description : null,
    kind,
    primaryField:
      typeof rec.primaryField === 'string' && rec.primaryField
        ? rec.primaryField
        : CREDENTIAL_TEMPLATES[kind].defaultPrimaryField,
    fieldMeta: normalizeFieldMetaList(rec.fieldMeta),
    provider: typeof rec.provider === 'string' ? rec.provider : 'builtin',
    externalRef: typeof rec.externalRef === 'string' ? rec.externalRef : null,
    allowedRealms,
    createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : '',
    updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : '',
  }
}

function formatFieldTokens(item: CredentialMeta): string[] {
  const list = item.fieldMeta.length
    ? item.fieldMeta
    : [{ name: item.primaryField || 'value', secret: true }]
  return list.map((field) => {
    const name = plain(field.name)
    const displayLabel =
      field.label && plain(field.label) !== name ? `（${plain(field.label)}）` : ''
    const tags: string[] = []
    if (field.name === item.primaryField) tags.push('[默认]')
    if (field.secret) tags.push('[机密]')
    return `${name}${displayLabel}${tags.join('')}`
  })
}

function formatFieldTags(item: CredentialMeta): string {
  return formatFieldTokens(item).join('、')
}

function formatFieldLines(item: CredentialMeta, maxWidth: number): string[] {
  const tokens = formatFieldTokens(item)
  const firstPrefix = '字段：'
  const contPrefix = '      '
  const lines: string[] = []
  let current = firstPrefix
  let countOnLine = 0

  for (let idx = 0; idx < tokens.length; idx++) {
    const token = tokens[idx]
    const sep = countOnLine > 0 ? '、' : ''
    const trailingSep = idx < tokens.length - 1 ? '、' : ''
    const candidate = `${current}${sep}${token}`
    if (countOnLine > 0 && displayWidth(`${candidate}${trailingSep}`) > maxWidth) {
      lines.push(`${current}、`)
      current = `${contPrefix}${token}`
      countOnLine = 1
    } else {
      current = candidate
      countOnLine++
    }
  }
  if (countOnLine > 0) lines.push(current)

  return lines.flatMap((line) =>
    displayWidth(line) > maxWidth ? wrapWidth(line, maxWidth) : [line],
  )
}

function formatRealms(realms: string[] | null): string {
  if (realms === null) return '不限场域'
  if (!realms.length) return '未分配场域'
  return realms.map((r) => plain(r)).join('、')
}

function formatKindLabel(kind: CredentialKind): string {
  return `${kind} · ${CREDENTIAL_TEMPLATES[kind].label}`
}

function renderCredentialList(
  items: CredentialMeta[],
  totalCount: number,
  options: Pick<CredLsOptions, 'kind' | 'realms'>,
  out: { isTTY?: boolean; columns?: number },
  theme: CliTheme,
): string {
  const width = boxWidthFor(out)
  const filterParts: string[] = []
  if (options.kind) filterParts.push(`类型 ${options.kind}`)
  if (options.realms.length) filterParts.push(`场域 ${options.realms.join(',')}`)
  const filterSuffix = filterParts.length ? ` · ${filterParts.join(' · ')}` : ''
  const title = `托管凭据（${items.length} 条${filterSuffix}）`

  if (!items.length) {
    return renderBox({
      title,
      width,
      theme,
      sections: [
        {
          lines: [theme.muted(totalCount > 0 ? '暂无符合筛选条件的凭据' : '暂无托管凭据')],
        },
      ],
    })
  }

  const contentMax = Math.max(24, width - 6)
  const sections = items.map((item) => {
    const lines: string[] = []
    lines.push(
      `${theme.bold(plain(item.slug))}  ${plain(item.label)}  ${theme.muted(`[${formatKindLabel(item.kind)}]`)}`,
    )
    if (item.description) {
      for (const wrapped of wrapWidth(`说明：${plain(item.description)}`, contentMax)) {
        lines.push(`  ${theme.muted(wrapped)}`)
      }
    }
    for (const line of formatFieldLines(item, contentMax)) {
      lines.push(`  ${line}`)
    }
    for (const wrapped of wrapWidth(`允许场域：${formatRealms(item.allowedRealms)}`, contentMax)) {
      lines.push(`  ${theme.muted(wrapped)}`)
    }
    return { lines }
  })

  return renderBox({ title, width, theme, sections })
}

async function fetchCredentialList(config: TargetConfig): Promise<CredentialMeta[]> {
  const { data } = await credRequest(config, 'GET', '/v1/credentials')
  if (!Array.isArray(data?.items)) {
    throw await explained(config.url, new KiokuFailure('Kioku 的响应格式不对'))
  }
  return data.items
    .map((item) => parseCredentialMeta(item))
    .filter((item): item is CredentialMeta => item !== null)
}

export async function credLsCommand(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    stdin = process.stdin,
  }: {
    env?: Env
    out?: Writer & { isTTY?: boolean; columns?: number }
    stdin?: Reader
  } = {},
): Promise<number> {
  if (wantsCredHelp(argv, LS_VALUE_FLAGS)) {
    out.write(CRED_LS_USAGE)
    return 0
  }
  const options = parseCredLsArgs(argv)
  const { config } = await resolveIdentity({ platform: options.platform, env, stdin, out })
  await assertServerSupported(config.url)

  const allItems = await fetchCredentialList(config)

  const filtered = allItems.filter((item) => {
    if (options.kind && item.kind !== options.kind) return false
    if (options.realms.length) {
      if (!Array.isArray(item.allowedRealms)) return false
      if (!options.realms.some((realm) => item.allowedRealms!.includes(realm))) return false
    }
    return true
  })

  if (options.json) {
    out.write(`${JSON.stringify({ items: filtered }, null, 2)}\n`)
    return 0
  }

  const theme = createTheme({ stream: out, env })
  out.write(`${renderCredentialList(filtered, allItems.length, options, out, theme)}\n`)
  return 0
}

// 当显式传入 --plain-field / --secret-field 时，基于已有元数据（更新）或模板顺序（新建）构造完整 fieldMeta，
// 确保服务端合并时保留原有 label、multiline 与字段顺序。
function buildExplicitFieldMeta({
  kind,
  existing,
  secretFlagByField,
  fieldValues,
  removeFields,
}: {
  kind: CredentialKind | undefined
  existing: CredentialMeta | undefined
  secretFlagByField: Map<string, boolean>
  fieldValues: Record<string, string>
  removeFields: readonly string[]
}): CredentialFieldMeta[] | undefined {
  if (!secretFlagByField.size) return undefined
  const effectiveKind: CredentialKind = kind ?? existing?.kind ?? 'secret'
  const templateList = CREDENTIAL_TEMPLATES[effectiveKind].fields
  const templateMap = new Map(templateList.map((field) => [field.name, field]))
  const removedSet = new Set(removeFields)
  const result: CredentialFieldMeta[] = []
  const seen = new Set<string>()

  if (existing) {
    for (const item of existing.fieldMeta) {
      if (removedSet.has(item.name) || seen.has(item.name)) continue
      seen.add(item.name)
      const secret = secretFlagByField.has(item.name)
        ? secretFlagByField.get(item.name)!
        : item.secret
      result.push({
        name: item.name,
        ...(item.label !== undefined ? { label: item.label } : {}),
        secret,
        ...(item.multiline ? { multiline: true } : {}),
      })
    }
    for (const [name, secret] of secretFlagByField) {
      if (removedSet.has(name) || seen.has(name)) continue
      seen.add(name)
      const tpl = templateMap.get(name)
      result.push({
        name,
        ...(tpl?.label !== undefined ? { label: tpl.label } : {}),
        secret,
        ...(tpl?.multiline ? { multiline: true } : {}),
      })
    }
    return result
  }

  for (const tpl of templateList) {
    if (!Object.hasOwn(fieldValues, tpl.name) || seen.has(tpl.name)) continue
    seen.add(tpl.name)
    const secret = secretFlagByField.has(tpl.name) ? secretFlagByField.get(tpl.name)! : tpl.secret
    result.push({
      name: tpl.name,
      ...(tpl.label !== undefined ? { label: tpl.label } : {}),
      secret,
      ...(tpl.multiline ? { multiline: true } : {}),
    })
  }
  for (const [name, secret] of secretFlagByField) {
    if (seen.has(name)) continue
    seen.add(name)
    const tpl = templateMap.get(name)
    result.push({
      name,
      ...(tpl?.label !== undefined ? { label: tpl.label } : {}),
      secret,
      ...(tpl?.multiline ? { multiline: true } : {}),
    })
  }
  return result
}

async function runInteractiveCredSetup(
  slug: string,
  ui: PromptsUi,
): Promise<{
  payload: Record<string, unknown>
  secretValues: string[]
} | null> {
  ui.intro(`配置加密凭据 · ${plain(slug)}`)

  const pickedKind = await ui.select<CredentialKind>({
    message: '选择凭据类型模板',
    options: CREDENTIAL_KINDS.map((kind) => ({
      value: kind,
      label: CREDENTIAL_TEMPLATES[kind].label,
      hint: CREDENTIAL_TEMPLATES[kind].hint,
    })),
    initialValue: 'secret',
  })
  if (isCancel(pickedKind) || typeof pickedKind !== 'string' || !isCredentialKind(pickedKind)) {
    return null
  }

  const template = CREDENTIAL_TEMPLATES[pickedKind]
  const enteredLabel = await ui.text({
    message: '凭据名称',
    placeholder: slug,
    validate: (value) => {
      const clean = value.trim()
      if (!clean) return '名称不能为空'
      if (clean.length > LABEL_MAX) return `名称最多 ${LABEL_MAX} 个字符`
      if (CONTROL_RE.test(clean)) return '名称不能含控制字符'
      return undefined
    },
  })
  if (isCancel(enteredLabel) || typeof enteredLabel !== 'string') return null
  const label = enteredLabel.trim()

  const enteredDesc = await ui.text({
    message: '说明（可选，直接回车跳过）',
    validate: (value) =>
      value.trim().length > DESC_MAX ? `说明最多 ${DESC_MAX} 个字符` : undefined,
  })
  if (isCancel(enteredDesc) || typeof enteredDesc !== 'string') return null
  const description = enteredDesc.trim()

  const fields: Record<string, string> = {}
  const fieldMeta: CredentialFieldMeta[] = []
  const secretValues: string[] = []
  const singleRequired = template.fields.length === 1

  for (const tplField of template.fields) {
    const title = tplField.label ? `${tplField.label}（${tplField.name}）` : tplField.name
    const suffix = singleRequired ? '' : '（可选，直接回车跳过）'
    const entered = tplField.secret
      ? await ui.password({
          message: `${title}${suffix}`,
          validate: (val) => {
            if (singleRequired && !val) return '凭据值不能为空'
            if (val.includes('\0')) return '不能包含空字符'
            if (Buffer.byteLength(val, 'utf8') > MAX_FIELD_BYTES) return '超出大小上限（16 KiB）'
            return undefined
          },
        })
      : await ui.text({
          message: `${title}${suffix}`,
          validate: (val) => {
            const clean = val.trim()
            if (singleRequired && !clean) return '字段值不能为空'
            if (clean.includes('\0')) return '不能包含空字符'
            if (Buffer.byteLength(clean, 'utf8') > MAX_FIELD_BYTES) return '超出大小上限（16 KiB）'
            return undefined
          },
        })
    if (isCancel(entered) || typeof entered !== 'string') return null
    const value = tplField.secret ? entered : entered.trim()
    if (!value) continue
    fields[tplField.name] = value
    fieldMeta.push({ ...tplField })
    if (tplField.secret) secretValues.push(value)
  }

  if (!Object.keys(fields).length) {
    const primaryTpl =
      template.fields.find((f) => f.name === template.defaultPrimaryField) ?? template.fields[0]
    ui.log.warn('至少填写一个凭据字段值')
    const title = primaryTpl.label ? `${primaryTpl.label}（${primaryTpl.name}）` : primaryTpl.name
    const entered = primaryTpl.secret
      ? await ui.password({
          message: title,
          validate: (val) => {
            if (!val) return '凭据值不能为空'
            if (val.includes('\0')) return '不能包含空字符'
            if (Buffer.byteLength(val, 'utf8') > MAX_FIELD_BYTES) return '超出大小上限（16 KiB）'
            return undefined
          },
        })
      : await ui.text({
          message: title,
          validate: (val) => {
            const clean = val.trim()
            if (!clean) return '字段值不能为空'
            if (clean.includes('\0')) return '不能包含空字符'
            if (Buffer.byteLength(clean, 'utf8') > MAX_FIELD_BYTES) return '超出大小上限（16 KiB）'
            return undefined
          },
        })
    if (isCancel(entered) || typeof entered !== 'string') return null
    const value = primaryTpl.secret ? entered : entered.trim()
    fields[primaryTpl.name] = value
    fieldMeta.push({ ...primaryTpl })
    if (primaryTpl.secret) secretValues.push(value)
  }

  const enteredRealms = await ui.text({
    message: '允许场域（逗号分隔，例如 work,personal；直接回车沿用默认或保持原样）',
    validate: (val) => {
      const clean = val.trim()
      if (!clean) return undefined
      const parts = clean
        .split(',')
        .map((p) => p.trim().toLowerCase())
        .filter(Boolean)
      if (!parts.length) return '请输入有效的场域标识，或直接回车跳过'
      const unique = new Set<string>()
      for (const part of parts) {
        if (!REALM_RE.test(part) || part.includes('{{cred:')) {
          return `场域格式不对：${plain(part)}`
        }
        unique.add(part)
      }
      if (unique.size > MAX_REALMS) return `允许场域最多 ${MAX_REALMS} 个`
      return undefined
    },
  })
  if (isCancel(enteredRealms) || typeof enteredRealms !== 'string') return null
  const realms: string[] = []
  if (enteredRealms.trim()) parseRealmList(enteredRealms, realms)

  const payload: Record<string, unknown> = {
    kind: pickedKind,
    label,
    ...(description ? { description } : {}),
    fieldMeta,
    fields,
    ...(realms.length ? { allowedRealms: realms } : {}),
  }

  return { payload, secretValues }
}

function renderCredentialSaved(meta: CredentialMeta, created: boolean, theme: CliTheme): string {
  const action = created ? '已创建加密凭据' : '已更新加密凭据'
  const slug = plain(meta.slug)
  const label = plain(meta.label)
  const lines = [
    `${theme.ok('✓')} ${action}  ${theme.bold(label)}（${slug} · ${formatKindLabel(meta.kind)}）`,
    `  字段：${formatFieldTags(meta)}`,
    `  允许场域：${formatRealms(meta.allowedRealms)}`,
  ]
  const extraField = meta.fieldMeta.find((f) => f.name !== meta.primaryField)?.name
  if (extraField) {
    const cleanField = plain(extraField)
    lines.push(`  记忆引用：{{cred:${slug}}} 或 {{cred:${slug}#${cleanField}}}`)
    lines.push(`  运行示例：kioku run -e CRED=${slug} -e FIELD=${slug}#${cleanField} -- <命令>`)
  } else {
    lines.push(`  记忆引用：{{cred:${slug}}}`)
    lines.push(`  运行示例：kioku run -e CRED=${slug} -- <命令>`)
  }
  return `${lines.join('\n')}\n`
}

export async function credSetCommand(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    err = process.stderr,
    stdin = process.stdin,
    ui,
  }: {
    env?: Env
    out?: Writer & { isTTY?: boolean; columns?: number }
    err?: Writer
    stdin?: Reader
    ui?: PromptsUi
  } = {},
): Promise<number> {
  if (wantsCredHelp(argv, SET_VALUE_FLAGS)) {
    out.write(CRED_SET_USAGE)
    return 0
  }
  const options = parseCredSetArgs(argv)
  const { config } = await resolveIdentity({ platform: options.platform, env, stdin, out })
  await assertServerSupported(config.url)

  const hasExplicitOptions =
    options.kind !== undefined ||
    options.label !== undefined ||
    options.description !== undefined ||
    options.primaryField !== undefined ||
    options.allowedRealms !== undefined ||
    options.fields.size > 0 ||
    options.promptedFields.length > 0 ||
    options.stdinField !== undefined ||
    options.removeFields.length > 0

  let payload: Record<string, unknown>
  const secretValues: string[] = []

  if (!hasExplicitOptions) {
    const interactive = Boolean(ui) || (!options.json && isInteractiveTty(stdin, out))
    if (!interactive) {
      throw new UsageError(
        '请至少指定一个要设置的字段或属性（例如 --label、--field、--field-stdin 或 --remove-field）',
      )
    }
    const promptUi = ui ?? (await loadPrompts({ input: stdin, output: out, env }))
    if (!promptUi) {
      throw new UsageError('当前 Node.js 版本不支持交互式引导，请通过参数传入字段与属性')
    }
    const guided = await runInteractiveCredSetup(options.slug, promptUi)
    if (!guided) return 0
    payload = guided.payload
    secretValues.push(...guided.secretValues)
  } else {
    let existing: CredentialMeta | undefined
    if (options.secretFlagByField.size > 0) {
      const currentList = await fetchCredentialList(config)
      existing = currentList.find((item) => item.slug === options.slug)
    }

    const fieldValues: Record<string, string> = {}
    for (const [name, value] of options.fields) {
      fieldValues[name] = value
      if (options.sensitiveFieldNames.has(name)) secretValues.push(value)
    }

    if (options.stdinField !== undefined) {
      if (stdin.isTTY) {
        throw new UsageError(
          '--field-stdin 须配合管道或重定向标准输入使用；在终端安全输入请改用 -f <键> 或 --secret-field <键>',
        )
      }
      const val = await readFieldFromStdin(stdin, options.stdinField)
      fieldValues[options.stdinField] = val
      secretValues.push(val)
    }

    if (options.promptedFields.length > 0) {
      if (!stdin.isTTY) {
        throw new UsageError(
          '非交互终端中须写成 <字段名>=<值>，或使用 --field-stdin <字段名> 从标准输入读取',
        )
      }
      const promptOut = options.json ? err : out
      for (const item of options.promptedFields) {
        const val = await readHidden(stdin, promptOut, `字段 ${item.name}（不回显）：`, {
          maxBytes: MAX_FIELD_BYTES,
          subject: `字段 ${item.name}`,
        })
        if (!val) throw new KiokuFailure(`字段 ${item.name} 的值不能为空`)
        if (val.includes('\0')) throw new KiokuFailure(`字段 ${item.name} 的值不能包含空字符`)
        fieldValues[item.name] = val
        secretValues.push(val)
      }
    }

    const explicitFieldMeta = buildExplicitFieldMeta({
      kind: options.kind,
      existing,
      secretFlagByField: options.secretFlagByField,
      fieldValues,
      removeFields: options.removeFields,
    })
    payload = {
      ...(options.label !== undefined ? { label: options.label } : {}),
      ...(options.description !== undefined ? { description: options.description } : {}),
      ...(options.kind !== undefined ? { kind: options.kind } : {}),
      ...(options.primaryField !== undefined ? { primaryField: options.primaryField } : {}),
      ...(explicitFieldMeta ? { fieldMeta: explicitFieldMeta } : {}),
      ...(Object.keys(fieldValues).length ? { fields: fieldValues } : {}),
      ...(options.removeFields.length ? { removeFields: options.removeFields } : {}),
      ...(options.allowedRealms !== undefined ? { allowedRealms: options.allowedRealms } : {}),
    }
  }

  const { status, data } = await credRequest(
    config,
    'PUT',
    `/v1/credentials/${encodeURIComponent(options.slug)}`,
    { body: payload, secretValues },
  )
  const meta = parseCredentialMeta(data)
  if ((status !== 200 && status !== 201) || !meta) {
    throw await explained(config.url, new KiokuFailure('Kioku 的响应格式不对'))
  }

  const created = status === 201
  if (options.json) {
    out.write(`${JSON.stringify({ ...meta, created }, null, 2)}\n`)
    return 0
  }

  const theme = createTheme({ stream: out, env })
  out.write(renderCredentialSaved(meta, created, theme))
  return 0
}

export async function credCommand(
  argv: string[],
  io: {
    env?: Env
    out?: Writer & { isTTY?: boolean; columns?: number }
    err?: Writer
    stdin?: Reader
    ui?: PromptsUi
  } = {},
): Promise<number> {
  const [action, ...rest] = argv
  if (!action) throw new UsageError('请指定凭据操作：ls 或 set')
  if (action === '-h' || action === '--help') {
    ;(io.out ?? process.stdout).write(CRED_USAGE)
    return 0
  }
  if (action === 'ls') return credLsCommand(rest, io)
  if (action === 'set') return credSetCommand(rest, io)
  throw new UsageError(`不认识的凭据操作 ${plain(action)}（支持 ls、set）`)
}
