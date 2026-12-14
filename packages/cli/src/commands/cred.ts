// 托管加密凭据命令行管理：kioku cred ls 与 kioku cred set。
// 绝不回显或打印任何凭据机密值；报错文字统一经 plain() 过滤控制字符并脱敏访问密钥与已输入密文。

import {
  SUPPORTED_API,
  ServerMismatch,
  assertServerSupported,
  explained,
  unavailableText,
  whoami,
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
import {
  SUPPORTED_LOCALES,
  acceptLanguageHeader,
  getLocale,
  resolveCliLocale,
  t,
  tFor,
  type CliMessageKey,
  type Locale,
} from '../i18n/index.ts'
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
const MAX_TAGS = 16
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
  uris: string[]
  username: string | null
  tags: string[]
  provider: string
  externalRef: string | null
  allowedRealms: string[] | null
  lastUsedAt: string | null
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

interface TemplateFieldSpec {
  name: string
  labelKey: CliMessageKey
  secret: boolean
  multiline?: boolean
}

interface TemplateSchema {
  kind: CredentialKind
  labelKey: CliMessageKey
  hintKey: CliMessageKey
  defaultPrimaryField: string
  fields: readonly TemplateFieldSpec[]
}

const TEMPLATE_SCHEMAS: Readonly<Record<CredentialKind, TemplateSchema>> = {
  secret: {
    kind: 'secret',
    labelKey: 'commands.cred.template.secret.label',
    hintKey: 'commands.cred.template.secret.hint',
    defaultPrimaryField: 'value',
    fields: [
      { name: 'value', labelKey: 'commands.cred.template.secret.field.value', secret: true },
    ],
  },
  login: {
    kind: 'login',
    labelKey: 'commands.cred.template.login.label',
    hintKey: 'commands.cred.template.login.hint',
    defaultPrimaryField: 'password',
    fields: [
      { name: 'url', labelKey: 'commands.cred.template.login.field.url', secret: false },
      { name: 'username', labelKey: 'commands.cred.template.login.field.username', secret: false },
      { name: 'password', labelKey: 'commands.cred.template.login.field.password', secret: true },
      {
        name: 'recovery_codes',
        labelKey: 'commands.cred.template.login.field.recovery_codes',
        secret: true,
        multiline: true,
      },
    ],
  },
  api: {
    kind: 'api',
    labelKey: 'commands.cred.template.api.label',
    hintKey: 'commands.cred.template.api.hint',
    defaultPrimaryField: 'token',
    fields: [
      { name: 'endpoint', labelKey: 'commands.cred.template.api.field.endpoint', secret: false },
      { name: 'token', labelKey: 'commands.cred.template.api.field.token', secret: true },
      { name: 'api_secret', labelKey: 'commands.cred.template.api.field.api_secret', secret: true },
    ],
  },
  database: {
    kind: 'database',
    labelKey: 'commands.cred.template.database.label',
    hintKey: 'commands.cred.template.database.hint',
    defaultPrimaryField: 'url',
    fields: [
      { name: 'url', labelKey: 'commands.cred.template.database.field.url', secret: true },
      { name: 'host', labelKey: 'commands.cred.template.database.field.host', secret: false },
      { name: 'port', labelKey: 'commands.cred.template.database.field.port', secret: false },
      {
        name: 'database',
        labelKey: 'commands.cred.template.database.field.database',
        secret: false,
      },
      {
        name: 'username',
        labelKey: 'commands.cred.template.database.field.username',
        secret: false,
      },
      {
        name: 'password',
        labelKey: 'commands.cred.template.database.field.password',
        secret: true,
      },
    ],
  },
  ssh: {
    kind: 'ssh',
    labelKey: 'commands.cred.template.ssh.label',
    hintKey: 'commands.cred.template.ssh.hint',
    defaultPrimaryField: 'private_key',
    fields: [
      { name: 'host', labelKey: 'commands.cred.template.ssh.field.host', secret: false },
      { name: 'username', labelKey: 'commands.cred.template.ssh.field.username', secret: false },
      {
        name: 'public_key',
        labelKey: 'commands.cred.template.ssh.field.public_key',
        secret: false,
        multiline: true,
      },
      {
        name: 'private_key',
        labelKey: 'commands.cred.template.ssh.field.private_key',
        secret: true,
        multiline: true,
      },
      { name: 'passphrase', labelKey: 'commands.cred.template.ssh.field.passphrase', secret: true },
    ],
  },
}

export function getCredentialKindLabel(kind: CredentialKind, locale: Locale = getLocale()): string {
  return t(TEMPLATE_SCHEMAS[kind].labelKey, undefined, locale)
}

export function getCredentialKindHint(kind: CredentialKind, locale: Locale = getLocale()): string {
  return t(TEMPLATE_SCHEMAS[kind].hintKey, undefined, locale)
}

export function getCredentialFieldLabel(
  kind: CredentialKind,
  fieldName: string,
  locale: Locale = getLocale(),
): string | undefined {
  const field = TEMPLATE_SCHEMAS[kind].fields.find((f) => f.name === fieldName)
  return field ? t(field.labelKey, undefined, locale) : undefined
}

export function getCredentialTemplate(
  kind: CredentialKind,
  locale: Locale = getLocale(),
): CredentialTemplate {
  const schema = TEMPLATE_SCHEMAS[kind]
  const tr = tFor(locale)
  return {
    kind: schema.kind,
    label: tr(schema.labelKey),
    hint: tr(schema.hintKey),
    defaultPrimaryField: schema.defaultPrimaryField,
    fields: schema.fields.map((f) => ({
      name: f.name,
      label: tr(f.labelKey),
      secret: f.secret,
      ...(f.multiline ? { multiline: true } : {}),
    })),
  }
}

export const CREDENTIAL_TEMPLATES: Readonly<Record<CredentialKind, CredentialTemplate>> = {
  secret: getCredentialTemplate('secret', 'zh-CN'),
  login: getCredentialTemplate('login', 'zh-CN'),
  api: getCredentialTemplate('api', 'zh-CN'),
  database: getCredentialTemplate('database', 'zh-CN'),
  ssh: getCredentialTemplate('ssh', 'zh-CN'),
}

export function getCredLsUsage(locale: Locale = getLocale()): string {
  return t('commands.cred.ls.usage', undefined, locale)
}

export const CRED_LS_USAGE = getCredLsUsage('zh-CN')

export function getCredSetUsage(locale: Locale = getLocale()): string {
  return t('commands.cred.set.usage', { labelMax: LABEL_MAX, descMax: DESC_MAX }, locale)
}

export const CRED_SET_USAGE = getCredSetUsage('zh-CN')

export function getCredUsage(locale: Locale = getLocale()): string {
  return t(
    'commands.cred.usage',
    {
      lsUsage: getCredLsUsage(locale).trimEnd(),
      setUsage: getCredSetUsage(locale).trimEnd(),
    },
    locale,
  )
}

export const CRED_USAGE = getCredUsage('zh-CN')

function boxWidthFor(out: { columns?: number }): number {
  return Math.min(92, Math.max(54, (out.columns ?? 88) - 2))
}

function isCredentialKind(value: string): value is CredentialKind {
  return (CREDENTIAL_KINDS as readonly string[]).includes(value)
}

function parseKind(raw: string, locale: Locale): CredentialKind {
  const tr = tFor(locale)
  const clean = raw.trim().toLowerCase()
  if (!isCredentialKind(clean)) {
    throw new UsageError(
      tr('commands.cred.invalidKind', {
        kinds: CREDENTIAL_KINDS.join(tr('common.listSeparator')),
      }),
    )
  }
  return clean
}

function parseSlug(raw: string, locale: Locale): string {
  const clean = raw.trim().toLowerCase()
  if (!SLUG_RE.test(clean)) {
    throw new UsageError(tFor(locale)('commands.cred.invalidSlug'))
  }
  return clean
}

function parseFieldName(
  raw: string,
  flag: string,
  hideInput = false,
  locale: Locale = getLocale(),
): string {
  const tr = tFor(locale)
  const clean = raw.trim().toLowerCase()
  if (!FIELD_RE.test(clean)) {
    throw new UsageError(
      hideInput
        ? tr('commands.cred.invalidFieldHidden', { flag })
        : tr('commands.cred.invalidFieldName', { flag }),
    )
  }
  return clean
}

function parseLabel(raw: string, locale: Locale): string {
  const tr = tFor(locale)
  const clean = raw.trim()
  if (!clean) throw new UsageError(tr('commands.cred.emptyLabel'))
  if (clean.length > LABEL_MAX) {
    throw new UsageError(tr('commands.cred.labelTooLong', { max: LABEL_MAX }))
  }
  if (CONTROL_RE.test(clean)) throw new UsageError(tr('commands.cred.labelControlChars'))
  return clean
}

function parseDescription(raw: string, locale: Locale): string {
  const clean = raw.trim()
  if (clean.length > DESC_MAX) {
    throw new UsageError(tFor(locale)('commands.cred.descTooLong', { max: DESC_MAX }))
  }
  return clean
}

function parseRealmList(raw: string, into: string[], locale: Locale): void {
  const tr = tFor(locale)
  const parts = raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
  if (!parts.length) throw new UsageError(tr('commands.cred.missingRealm'))
  for (const part of parts) {
    if (!REALM_RE.test(part)) {
      throw new UsageError(tr('commands.cred.invalidRealm', { value: plain(part) }))
    }
    if (!into.includes(part)) into.push(part)
  }
  if (into.length > MAX_REALMS) {
    throw new UsageError(tr('commands.cred.tooManyRealms', { max: MAX_REALMS }))
  }
}

function parseTagList(raw: string, into: string[], locale: Locale): void {
  const tr = tFor(locale)
  const parts = raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
  if (!parts.length) throw new UsageError(tr('commands.cred.missingTag'))
  for (const part of parts) {
    if (!REALM_RE.test(part)) {
      throw new UsageError(tr('commands.cred.invalidTag', { value: plain(part) }))
    }
    if (!into.includes(part)) into.push(part)
  }
  if (into.length > MAX_TAGS) {
    throw new UsageError(tr('commands.cred.tooManyTags', { max: MAX_TAGS }))
  }
}

// 未知选项或参数报错时截断 = 及后续内容并过滤控制字符，避免拼写错误（如 --filed=password=...）泄露明文
function redactArgToken(arg: string): string {
  return plain(arg.includes('=') ? arg.slice(0, arg.indexOf('=')) : arg)
}

function unknownFlagError(arg: string, locale: Locale): UsageError {
  return new UsageError(tFor(locale)('commands.common.unknownOption', { arg: redactArgToken(arg) }))
}

function validateFieldValue(name: string, value: string, locale: Locale): void {
  const tr = tFor(locale)
  if (!value) throw new UsageError(tr('commands.cred.emptyFieldValue', { name }))
  if (value.includes('\0')) throw new UsageError(tr('commands.cred.nulFieldValue', { name }))
  if (Buffer.byteLength(value, 'utf8') > MAX_FIELD_BYTES) {
    throw new UsageError(tr('commands.cred.fieldTooLarge', { name }))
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

function readFlagValue(
  argv: string[],
  index: number,
  flag: string,
  locale: Locale,
): [string, number] {
  const arg = argv[index]
  if (arg.startsWith(`${flag}=`)) {
    return [arg.slice(flag.length + 1), index]
  }
  const next = argv[index + 1]
  if (next === undefined)
    throw new UsageError(tFor(locale)('commands.cred.missingFlagValue', { flag }))
  return [next, index + 1]
}

export interface CredLsOptions {
  kind?: CredentialKind
  realms: string[]
  tags: string[]
  platform?: string
  json: boolean
}

export function parseCredLsArgs(argv: string[], locale: Locale = getLocale()): CredLsOptions {
  const tr = tFor(locale)
  let kind: CredentialKind | undefined
  const realms: string[] = []
  const tags: string[] = []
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
      const [val, next] = readFlagValue(argv, i, '--kind', locale)
      i = next
      kind = parseKind(val, locale)
    } else if (!endOfFlags && (arg === '--realm' || arg.startsWith('--realm='))) {
      const [val, next] = readFlagValue(argv, i, '--realm', locale)
      i = next
      parseRealmList(val, realms, locale)
    } else if (!endOfFlags && (arg === '--tag' || arg.startsWith('--tag='))) {
      const [val, next] = readFlagValue(argv, i, '--tag', locale)
      i = next
      parseTagList(val, tags, locale)
    } else if (!endOfFlags && (arg === '--platform' || arg.startsWith('--platform='))) {
      const [val, next] = readFlagValue(argv, i, '--platform', locale)
      i = next
      if (!val.trim()) throw new UsageError(tr('commands.common.missingPlatformFlag'))
      platform = val
    } else if (!endOfFlags && arg.startsWith('-')) {
      throw unknownFlagError(arg, locale)
    } else {
      throw new UsageError(tr('commands.common.unknownArg', { arg: redactArgToken(arg) }))
    }
  }

  return { kind, realms, tags, platform, json }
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
  tags?: string[]
  fields: Map<string, string>
  secretFlagByField: Map<string, boolean>
  sensitiveFieldNames: Set<string>
  promptedFields: PromptedFieldSpec[]
  stdinField?: string
  removeFields: string[]
  platform?: string
  json: boolean
}

export function parseCredSetArgs(argv: string[], locale: Locale = getLocale()): CredSetOptions {
  const tr = tFor(locale)
  let slug: string | undefined
  let kind: CredentialKind | undefined
  let label: string | undefined
  let description: string | null | undefined
  let descGiven = false
  let clearDesc = false
  let primaryField: string | undefined
  let realms: string[] | undefined
  let unscoped = false
  let tags: string[] | undefined
  let clearTags = false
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
    if (seenFields.has(name)) throw new UsageError(tr('commands.cred.duplicateField', { name }))
    seenFields.add(name)
  }

  const parseFieldEntry = (spec: string, flag: string, mode: 'auto' | 'plain' | 'secret'): void => {
    const eq = spec.indexOf('=')
    if (eq === -1) {
      if (mode === 'plain') {
        throw new UsageError(tr('commands.cred.plainFieldFormat'))
      }
      const name = parseFieldName(spec, flag, true, locale)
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
    const name = parseFieldName(rawName, flag, true, locale)
    validateFieldValue(name, value, locale)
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
      if (descGiven) throw new UsageError(tr('commands.cred.descConflict'))
      clearDesc = true
      description = null
    } else if (!endOfFlags && arg === '--unscoped') {
      if (realms !== undefined) throw new UsageError(tr('commands.cred.realmConflict'))
      unscoped = true
    } else if (!endOfFlags && arg === '--clear-tags') {
      if (tags !== undefined) throw new UsageError(tr('commands.cred.tagsConflict'))
      clearTags = true
    } else if (!endOfFlags && (arg === '--kind' || arg.startsWith('--kind='))) {
      const [val, next] = readFlagValue(argv, i, '--kind', locale)
      i = next
      kind = parseKind(val, locale)
    } else if (!endOfFlags && (arg === '--label' || arg.startsWith('--label='))) {
      const [val, next] = readFlagValue(argv, i, '--label', locale)
      i = next
      label = parseLabel(val, locale)
    } else if (!endOfFlags && (arg === '--desc' || arg.startsWith('--desc='))) {
      if (clearDesc) throw new UsageError(tr('commands.cred.descConflict'))
      const [val, next] = readFlagValue(argv, i, '--desc', locale)
      i = next
      descGiven = true
      description = parseDescription(val, locale)
    } else if (!endOfFlags && (arg === '--primary' || arg.startsWith('--primary='))) {
      const [val, next] = readFlagValue(argv, i, '--primary', locale)
      i = next
      primaryField = parseFieldName(val, '--primary', false, locale)
    } else if (!endOfFlags && (arg === '--realm' || arg.startsWith('--realm='))) {
      if (unscoped) throw new UsageError(tr('commands.cred.realmConflict'))
      const [val, next] = readFlagValue(argv, i, '--realm', locale)
      i = next
      realms ??= []
      parseRealmList(val, realms, locale)
    } else if (!endOfFlags && (arg === '--tag' || arg.startsWith('--tag='))) {
      if (clearTags) throw new UsageError(tr('commands.cred.tagsConflict'))
      const [val, next] = readFlagValue(argv, i, '--tag', locale)
      i = next
      tags ??= []
      parseTagList(val, tags, locale)
    } else if (
      !endOfFlags &&
      (arg === '-f' || arg.startsWith('-f=') || arg === '--field' || arg.startsWith('--field='))
    ) {
      const flag = arg === '-f' || arg.startsWith('-f=') ? '-f' : '--field'
      const [val, next] = readFlagValue(argv, i, flag, locale)
      i = next
      parseFieldEntry(val, flag, 'auto')
    } else if (!endOfFlags && (arg === '--plain-field' || arg.startsWith('--plain-field='))) {
      const [val, next] = readFlagValue(argv, i, '--plain-field', locale)
      i = next
      parseFieldEntry(val, '--plain-field', 'plain')
    } else if (!endOfFlags && (arg === '--secret-field' || arg.startsWith('--secret-field='))) {
      const [val, next] = readFlagValue(argv, i, '--secret-field', locale)
      i = next
      parseFieldEntry(val, '--secret-field', 'secret')
    } else if (!endOfFlags && (arg === '--field-stdin' || arg.startsWith('--field-stdin='))) {
      if (stdinField !== undefined) throw new UsageError(tr('commands.cred.duplicateStdinField'))
      const [val, next] = readFlagValue(argv, i, '--field-stdin', locale)
      i = next
      const name = parseFieldName(val, '--field-stdin', false, locale)
      registerFieldName(name)
      stdinField = name
      sensitiveFieldNames.add(name)
    } else if (!endOfFlags && (arg === '--remove-field' || arg.startsWith('--remove-field='))) {
      const [val, next] = readFlagValue(argv, i, '--remove-field', locale)
      i = next
      const parts = val
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
      if (!parts.length) throw new UsageError(tr('commands.cred.missingRemoveField'))
      for (const part of parts) {
        const name = parseFieldName(part, '--remove-field', false, locale)
        if (!removeFields.includes(name)) removeFields.push(name)
      }
    } else if (!endOfFlags && (arg === '--platform' || arg.startsWith('--platform='))) {
      const [val, next] = readFlagValue(argv, i, '--platform', locale)
      i = next
      if (!val.trim()) throw new UsageError(tr('commands.common.missingPlatformFlag'))
      platform = val
    } else if (!endOfFlags && arg.startsWith('-')) {
      throw unknownFlagError(arg, locale)
    } else if (slug !== undefined) {
      throw new UsageError(tr('commands.cred.tooManySlugs'))
    } else {
      slug = parseSlug(arg, locale)
    }
  }

  if (!slug) throw new UsageError(tr('commands.cred.missingSlug'))
  if (seenFields.size > MAX_FIELDS) {
    throw new UsageError(tr('commands.cred.tooManyFields', { max: MAX_FIELDS }))
  }
  if (removeFields.length > MAX_FIELDS) {
    throw new UsageError(tr('commands.cred.tooManyRemoveFields', { max: MAX_FIELDS }))
  }
  if (stdinField !== undefined && promptedFields.length > 0) {
    throw new UsageError(tr('commands.cred.stdinPromptConflict'))
  }
  for (const name of removeFields) {
    if (seenFields.has(name)) throw new UsageError(tr('commands.cred.fieldSetAndRemove', { name }))
    if (primaryField === name) throw new UsageError(tr('commands.cred.primaryAndRemove', { name }))
  }

  return {
    slug,
    kind,
    label,
    description,
    primaryField,
    allowedRealms: unscoped ? null : realms,
    tags: clearTags ? [] : tags,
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

const LS_VALUE_FLAGS = new Set(['--kind', '--realm', '--tag', '--platform'])
const SET_VALUE_FLAGS = new Set([
  '--kind',
  '--label',
  '--desc',
  '--primary',
  '--realm',
  '--tag',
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

async function readFieldFromStdin(
  stdin: Reader,
  fieldName: string,
  locale: Locale,
): Promise<string> {
  const tr = tFor(locale)
  const chunks: Buffer[] = []
  let total = 0
  try {
    for await (const chunk of stdin) {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk
      if (buf.includes(0)) {
        throw new KiokuFailure(tr('commands.cred.stdinContainsNul', { name: fieldName }))
      }
      total += buf.byteLength
      if (total > MAX_FIELD_BYTES + 2) {
        throw new KiokuFailure(tr('commands.cred.stdinTooLarge', { name: fieldName }))
      }
      chunks.push(buf)
    }
  } catch (err) {
    if (err instanceof KiokuFailure) throw err
    throw new KiokuFailure(tr('commands.cred.stdinReadFailed', { name: fieldName }))
  }
  const raw = Buffer.concat(chunks)
    .toString('utf8')
    .replace(/\r?\n$/, '')
  if (!raw) throw new KiokuFailure(tr('commands.cred.stdinEmpty', { name: fieldName }))
  if (raw.includes('\0')) {
    throw new KiokuFailure(tr('commands.cred.stdinContainsNul', { name: fieldName }))
  }
  if (Buffer.byteLength(raw, 'utf8') > MAX_FIELD_BYTES) {
    throw new KiokuFailure(tr('commands.cred.stdinTooLarge', { name: fieldName }))
  }
  return raw
}

function isLegacyNotFoundDetail(detail: string): boolean {
  if (!detail || /^404\b|^not found$/i.test(detail)) return true
  const lower = detail.toLowerCase()
  return SUPPORTED_LOCALES.some(
    (loc) => lower === t('commands.cred.serverEndpointNotFound', undefined, loc).toLowerCase(),
  )
}

async function credRequest(
  config: TargetConfig,
  method: 'GET' | 'PUT',
  path: string,
  {
    body,
    secretValues = [],
    locale = getLocale(),
  }: {
    body?: unknown
    secretValues?: readonly string[]
    locale?: Locale
  } = {},
): Promise<{ status: number; data: Record<string, unknown> | null }> {
  const tr = tFor(locale)
  let res: Response
  let data: Record<string, unknown> | null = null
  try {
    res = await fetch(`${config.url}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${config.key}`,
        ...acceptLanguageHeader(locale),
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
    throw new KiokuFailure(fetchFailure(err, TIMEOUT, locale))
  }
  if (isRedirect(res.status)) {
    throw new KiokuFailure(
      redirectError(res.status, res.headers.get('location'), config.url, locale),
    )
  }
  if (res.status === 401) throw new KeyRejected(locale)
  if (res.status === 503 && errorCodeOf(data) === DATABASE_UNAVAILABLE_CODE) {
    throw await explained(
      config.url,
      new ServerMismatch(unavailableText(locale), {
        generation: SUPPORTED_API,
        state: 'unavailable',
        version: null,
      }),
      locale,
    )
  }
  if (!res.ok) {
    const detail = maskSecrets(data?.error, config.key, secretValues)
    if (res.status === 404) {
      const legacyNotFound = method === 'GET' || isLegacyNotFoundDetail(detail)
      throw await explained(
        config.url,
        new KiokuFailure(legacyNotFound ? tr('commands.cred.unsupportedServer') : detail),
        locale,
      )
    }
    if (res.status === 403) {
      throw new KiokuFailure(detail || tr('commands.cred.errForbidden'))
    }
    const fallback = new KiokuFailure(
      detail || tr('commands.common.httpStatus', { status: res.status }),
    )
    if (res.status >= 500) throw await explained(config.url, fallback, locale)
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
  const uris = Array.isArray(rec.uris)
    ? rec.uris
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
    : []
  const username =
    typeof rec.username === 'string' && rec.username.trim().length > 0 ? rec.username.trim() : null
  const tags = Array.isArray(rec.tags)
    ? rec.tags.filter((item): item is string => typeof item === 'string')
    : []
  const lastUsedAt = typeof rec.lastUsedAt === 'string' && rec.lastUsedAt ? rec.lastUsedAt : null
  return {
    id: typeof rec.id === 'string' ? rec.id : '',
    slug: rec.slug,
    label: rec.label,
    description: typeof rec.description === 'string' ? rec.description : null,
    kind,
    primaryField:
      typeof rec.primaryField === 'string' && rec.primaryField
        ? rec.primaryField
        : TEMPLATE_SCHEMAS[kind].defaultPrimaryField,
    fieldMeta: normalizeFieldMetaList(rec.fieldMeta),
    uris,
    username,
    tags,
    provider: typeof rec.provider === 'string' ? rec.provider : 'builtin',
    externalRef: typeof rec.externalRef === 'string' ? rec.externalRef : null,
    allowedRealms,
    lastUsedAt,
    createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : '',
    updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : '',
  }
}

function formatFieldTokens(item: CredentialMeta, locale: Locale): string[] {
  const tr = tFor(locale)
  const list = item.fieldMeta.length
    ? item.fieldMeta
    : [{ name: item.primaryField || 'value', secret: true }]
  return list.map((field) => {
    const name = plain(field.name)
    const displayLabel =
      field.label && plain(field.label) !== name
        ? tr('commands.cred.fieldLabelParen', { label: plain(field.label) })
        : ''
    const tags: string[] = []
    if (field.name === item.primaryField) tags.push(tr('commands.cred.tagPrimary'))
    if (field.secret) tags.push(tr('commands.cred.tagSecret'))
    return `${name}${displayLabel}${tags.join('')}`
  })
}

function formatFieldTags(item: CredentialMeta, locale: Locale): string {
  const sep = tFor(locale)('common.listSeparator')
  return formatFieldTokens(item, locale).join(sep)
}

function formatFieldLines(item: CredentialMeta, maxWidth: number, locale: Locale): string[] {
  const tr = tFor(locale)
  const sepToken = tr('common.listSeparator')
  const trailingToken = sepToken.trimEnd()
  const tokens = formatFieldTokens(item, locale)
  const firstPrefix = tr('commands.cred.fieldsPrefix')
  const contPrefix = ' '.repeat(displayWidth(firstPrefix))
  const lines: string[] = []
  let current = firstPrefix
  let countOnLine = 0

  for (let idx = 0; idx < tokens.length; idx++) {
    const token = tokens[idx]
    const sep = countOnLine > 0 ? sepToken : ''
    const trailingSep = idx < tokens.length - 1 ? trailingToken : ''
    const candidate = `${current}${sep}${token}`
    if (countOnLine > 0 && displayWidth(`${candidate}${trailingSep}`) > maxWidth) {
      lines.push(`${current}${trailingToken}`)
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

function formatRealms(realms: string[] | null, locale: Locale): string {
  const tr = tFor(locale)
  if (realms === null) return tr('commands.cred.realmsUnscoped')
  if (!realms.length) return tr('commands.cred.realmsEmpty')
  return realms.map((r) => plain(r)).join(tr('common.listSeparator'))
}

function formatKindLabel(kind: CredentialKind, locale: Locale): string {
  return `${kind} · ${getCredentialKindLabel(kind, locale)}`
}

function renderCredentialList(
  items: CredentialMeta[],
  totalCount: number,
  options: Pick<CredLsOptions, 'kind' | 'realms' | 'tags'>,
  out: { isTTY?: boolean; columns?: number },
  theme: CliTheme,
  locale: Locale,
): string {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const width = boxWidthFor(out)
  const filterParts: string[] = []
  if (options.kind) filterParts.push(tr('commands.cred.filterKind', { kind: options.kind }))
  if (options.realms.length) {
    filterParts.push(tr('commands.cred.filterRealms', { realms: options.realms.join(',') }))
  }
  if (options.tags.length) {
    filterParts.push(tr('commands.cred.filterTags', { tags: options.tags.join(',') }))
  }
  const filterSuffix = filterParts.length ? ` · ${filterParts.join(' · ')}` : ''
  const title = tr('commands.cred.listTitle', { count: items.length, filterSuffix })

  if (!items.length) {
    return renderBox({
      title,
      width,
      theme,
      sections: [
        {
          lines: [
            theme.muted(
              totalCount > 0 ? tr('commands.cred.emptyFiltered') : tr('commands.cred.emptyList'),
            ),
          ],
        },
      ],
    })
  }

  const contentMax = Math.max(24, width - 6)
  const sections = items.map((item) => {
    const lines: string[] = []
    lines.push(
      `${theme.bold(plain(item.slug))}  ${plain(item.label)}  ${theme.muted(`[${formatKindLabel(item.kind, locale)}]`)}`,
    )
    const cleanUris = item.uris.map((u) => plain(u)).filter(Boolean)
    if (cleanUris.length) {
      for (const wrapped of wrapWidth(
        tr('commands.cred.urlsLine', { urls: cleanUris.join(sep) }),
        contentMax,
      )) {
        lines.push(`  ${wrapped}`)
      }
    }
    const cleanUsername = item.username ? plain(item.username) : ''
    if (cleanUsername) {
      for (const wrapped of wrapWidth(
        tr('commands.cred.usernameLine', { username: cleanUsername }),
        contentMax,
      )) {
        lines.push(`  ${wrapped}`)
      }
    }
    if (item.description) {
      for (const wrapped of wrapWidth(
        tr('commands.cred.descLine', { desc: plain(item.description) }),
        contentMax,
      )) {
        lines.push(`  ${theme.muted(wrapped)}`)
      }
    }
    for (const line of formatFieldLines(item, contentMax, locale)) {
      lines.push(`  ${line}`)
    }
    if (item.tags.length) {
      for (const wrapped of wrapWidth(
        tr('commands.cred.tagsLine', { tags: item.tags.map((tag) => plain(tag)).join(sep) }),
        contentMax,
      )) {
        lines.push(`  ${theme.muted(wrapped)}`)
      }
    }
    for (const wrapped of wrapWidth(
      tr('commands.cred.realmsLine', { realms: formatRealms(item.allowedRealms, locale) }),
      contentMax,
    )) {
      lines.push(`  ${theme.muted(wrapped)}`)
    }
    if (item.lastUsedAt) {
      for (const wrapped of wrapWidth(
        tr('commands.cred.lastUsedLine', { value: plain(item.lastUsedAt) }),
        contentMax,
      )) {
        lines.push(`  ${theme.muted(wrapped)}`)
      }
    }
    return { lines }
  })

  return renderBox({ title, width, theme, sections })
}

async function fetchCredentialList(
  config: TargetConfig,
  locale: Locale,
): Promise<CredentialMeta[]> {
  const { data } = await credRequest(config, 'GET', '/v1/credentials', { locale })
  if (!Array.isArray(data?.items)) {
    throw await explained(
      config.url,
      new KiokuFailure(tFor(locale)('commands.common.invalidResponse')),
      locale,
    )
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
  const locale = resolveCliLocale(env)
  if (wantsCredHelp(argv, LS_VALUE_FLAGS)) {
    out.write(getCredLsUsage(locale))
    return 0
  }
  const options = parseCredLsArgs(argv, locale)
  const { config } = await resolveIdentity({ platform: options.platform, env, stdin, out })
  await assertServerSupported(config.url, locale)

  const allItems = await fetchCredentialList(config, locale)

  const filtered = allItems.filter((item) => {
    if (options.kind && item.kind !== options.kind) return false
    if (options.realms.length) {
      if (!Array.isArray(item.allowedRealms)) return false
      if (!options.realms.some((realm) => item.allowedRealms!.includes(realm))) return false
    }
    if (options.tags.length) {
      if (!options.tags.some((tag) => item.tags.includes(tag))) return false
    }
    return true
  })

  if (options.json) {
    out.write(`${JSON.stringify({ items: filtered }, null, 2)}\n`)
    return 0
  }

  const theme = createTheme({ stream: out, env })
  out.write(`${renderCredentialList(filtered, allItems.length, options, out, theme, locale)}\n`)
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
  locale,
}: {
  kind: CredentialKind | undefined
  existing: CredentialMeta | undefined
  secretFlagByField: Map<string, boolean>
  fieldValues: Record<string, string>
  removeFields: readonly string[]
  locale: Locale
}): CredentialFieldMeta[] | undefined {
  if (!secretFlagByField.size) return undefined
  const effectiveKind: CredentialKind = kind ?? existing?.kind ?? 'secret'
  const templateList = getCredentialTemplate(effectiveKind, locale).fields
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
  locale: Locale,
): Promise<{
  payload: Record<string, unknown>
  secretValues: string[]
} | null> {
  const tr = tFor(locale)
  ui.intro(tr('commands.cred.interactive.intro', { slug: plain(slug) }))

  const pickedKind = await ui.select<CredentialKind>({
    message: tr('commands.cred.interactive.selectKind'),
    options: CREDENTIAL_KINDS.map((kind) => ({
      value: kind,
      label: getCredentialKindLabel(kind, locale),
      hint: getCredentialKindHint(kind, locale),
    })),
    initialValue: 'secret',
  })
  if (isCancel(pickedKind) || typeof pickedKind !== 'string' || !isCredentialKind(pickedKind)) {
    return null
  }

  const template = getCredentialTemplate(pickedKind, locale)
  const enteredLabel = await ui.text({
    message: tr('commands.cred.interactive.labelPrompt'),
    placeholder: slug,
    validate: (value) => {
      const clean = value.trim()
      if (!clean) return tr('commands.cred.interactive.labelEmpty')
      if (clean.length > LABEL_MAX) {
        return tr('commands.cred.interactive.labelTooLong', { max: LABEL_MAX })
      }
      if (CONTROL_RE.test(clean)) return tr('commands.cred.interactive.labelControlChars')
      return undefined
    },
  })
  if (isCancel(enteredLabel) || typeof enteredLabel !== 'string') return null
  const label = enteredLabel.trim()

  const enteredDesc = await ui.text({
    message: tr('commands.cred.interactive.descPrompt'),
    validate: (value) =>
      value.trim().length > DESC_MAX
        ? tr('commands.cred.interactive.descTooLong', { max: DESC_MAX })
        : undefined,
  })
  if (isCancel(enteredDesc) || typeof enteredDesc !== 'string') return null
  const description = enteredDesc.trim()

  const fields: Record<string, string> = {}
  const fieldMeta: CredentialFieldMeta[] = []
  const secretValues: string[] = []
  const singleRequired = template.fields.length === 1

  for (const tplField of template.fields) {
    const title = tplField.label
      ? tr('commands.cred.interactive.fieldTitle', { label: tplField.label, name: tplField.name })
      : tplField.name
    const suffix = singleRequired ? '' : tr('commands.cred.interactive.optionalSuffix')
    const entered = tplField.secret
      ? await ui.password({
          message: `${title}${suffix}`,
          validate: (val) => {
            if (singleRequired && !val) return tr('commands.cred.interactive.secretEmpty')
            if (val.includes('\0')) return tr('commands.cred.interactive.nulChar')
            if (Buffer.byteLength(val, 'utf8') > MAX_FIELD_BYTES) {
              return tr('commands.cred.interactive.tooLarge')
            }
            return undefined
          },
        })
      : await ui.text({
          message: `${title}${suffix}`,
          validate: (val) => {
            const clean = val.trim()
            if (singleRequired && !clean) return tr('commands.cred.interactive.fieldEmpty')
            if (clean.includes('\0')) return tr('commands.cred.interactive.nulChar')
            if (Buffer.byteLength(clean, 'utf8') > MAX_FIELD_BYTES) {
              return tr('commands.cred.interactive.tooLarge')
            }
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
    ui.log.warn(tr('commands.cred.interactive.atLeastOneField'))
    const title = primaryTpl.label
      ? tr('commands.cred.interactive.fieldTitle', {
          label: primaryTpl.label,
          name: primaryTpl.name,
        })
      : primaryTpl.name
    const entered = primaryTpl.secret
      ? await ui.password({
          message: title,
          validate: (val) => {
            if (!val) return tr('commands.cred.interactive.secretEmpty')
            if (val.includes('\0')) return tr('commands.cred.interactive.nulChar')
            if (Buffer.byteLength(val, 'utf8') > MAX_FIELD_BYTES) {
              return tr('commands.cred.interactive.tooLarge')
            }
            return undefined
          },
        })
      : await ui.text({
          message: title,
          validate: (val) => {
            const clean = val.trim()
            if (!clean) return tr('commands.cred.interactive.fieldEmpty')
            if (clean.includes('\0')) return tr('commands.cred.interactive.nulChar')
            if (Buffer.byteLength(clean, 'utf8') > MAX_FIELD_BYTES) {
              return tr('commands.cred.interactive.tooLarge')
            }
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
    message: tr('commands.cred.interactive.realmsPrompt'),
    validate: (val) => {
      const clean = val.trim()
      if (!clean) return undefined
      const parts = clean
        .split(',')
        .map((p) => p.trim().toLowerCase())
        .filter(Boolean)
      if (!parts.length) return tr('commands.cred.interactive.realmsEmptyInvalid')
      const unique = new Set<string>()
      for (const part of parts) {
        if (!REALM_RE.test(part)) {
          return tr('commands.cred.interactive.realmsInvalid', { value: plain(part) })
        }
        unique.add(part)
      }
      if (unique.size > MAX_REALMS) {
        return tr('commands.cred.interactive.realmsTooMany', { max: MAX_REALMS })
      }
      return undefined
    },
  })
  if (isCancel(enteredRealms) || typeof enteredRealms !== 'string') return null
  const realms: string[] = []
  if (enteredRealms.trim()) parseRealmList(enteredRealms, realms, locale)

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

function renderCredentialSaved(
  meta: CredentialMeta,
  created: boolean,
  theme: CliTheme,
  locale: Locale,
): string {
  const tr = tFor(locale)
  const action = created ? tr('commands.cred.savedCreated') : tr('commands.cred.savedUpdated')
  const slug = plain(meta.slug)
  const label = plain(meta.label)
  const lines = [
    `${theme.ok('✓')} ${tr('commands.cred.savedHeader', {
      action,
      label: theme.bold(label),
      slug,
      kind: formatKindLabel(meta.kind, locale),
    })}`,
    `  ${tr('commands.cred.fieldsLine', { fields: formatFieldTags(meta, locale) })}`,
    ...(meta.tags.length
      ? [
          `  ${tr('commands.cred.tagsLine', {
            tags: meta.tags.map((tag) => plain(tag)).join(tr('common.listSeparator')),
          })}`,
        ]
      : []),
    `  ${tr('commands.cred.realmsLine', { realms: formatRealms(meta.allowedRealms, locale) })}`,
  ]
  const extraField = meta.fieldMeta.find((f) => f.name !== meta.primaryField)?.name
  if (extraField) {
    const cleanField = plain(extraField)
    lines.push(`  ${tr('commands.cred.runExamplePair', { slug, field: cleanField })}`)
  } else {
    lines.push(`  ${tr('commands.cred.runExampleSingle', { slug })}`)
  }
  return `${lines.join('\n')}\n`
}

async function assertInteractiveCredSetAllowed(
  config: TargetConfig,
  locale: Locale,
): Promise<void> {
  const tr = tFor(locale)
  const info = await whoami(config, locale)
  if (info.features?.credentials === false) {
    throw new KiokuFailure(tr('commands.cred.featureDisabled'))
  }
  if (!info.key.canResolveCredentials) {
    throw new KiokuFailure(tr('commands.cred.noCredPermission'))
  }
  if (!info.key.canWrite) {
    throw new KiokuFailure(tr('commands.cred.readOnlyKey'))
  }
  if (Array.isArray(info.key.allowedRealms) && info.key.allowedRealms.length === 0) {
    throw new KiokuFailure(tr('commands.cred.genericOnlyKey'))
  }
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
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  if (wantsCredHelp(argv, SET_VALUE_FLAGS)) {
    out.write(getCredSetUsage(locale))
    return 0
  }
  const options = parseCredSetArgs(argv, locale)
  const { config } = await resolveIdentity({ platform: options.platform, env, stdin, out })
  await assertServerSupported(config.url, locale)

  const hasExplicitOptions =
    options.kind !== undefined ||
    options.label !== undefined ||
    options.description !== undefined ||
    options.primaryField !== undefined ||
    options.allowedRealms !== undefined ||
    options.tags !== undefined ||
    options.fields.size > 0 ||
    options.promptedFields.length > 0 ||
    options.stdinField !== undefined ||
    options.removeFields.length > 0

  let payload: Record<string, unknown>
  const secretValues: string[] = []

  if (!hasExplicitOptions) {
    const interactive = Boolean(ui) || (!options.json && isInteractiveTty(stdin, out))
    if (!interactive) {
      throw new UsageError(tr('commands.cred.missingSetOptions'))
    }
    await assertInteractiveCredSetAllowed(config, locale)
    const promptUi = ui ?? (await loadPrompts({ input: stdin, output: out, env }))
    if (!promptUi) {
      throw new UsageError(tr('commands.cred.noPrompts'))
    }
    const guided = await runInteractiveCredSetup(options.slug, promptUi, locale)
    if (!guided) return 0
    payload = guided.payload
    secretValues.push(...guided.secretValues)
  } else {
    if (options.promptedFields.length > 0 && !stdin.isTTY) {
      throw new UsageError(tr('commands.cred.nonInteractiveFieldFormat'))
    }
    if (options.promptedFields.length > 0) {
      await assertInteractiveCredSetAllowed(config, locale)
    }

    let existing: CredentialMeta | undefined
    if (options.secretFlagByField.size > 0) {
      const currentList = await fetchCredentialList(config, locale)
      existing = currentList.find((item) => item.slug === options.slug)
    }

    const fieldValues: Record<string, string> = {}
    for (const [name, value] of options.fields) {
      fieldValues[name] = value
      if (options.sensitiveFieldNames.has(name)) secretValues.push(value)
    }

    if (options.stdinField !== undefined) {
      if (stdin.isTTY) {
        throw new UsageError(tr('commands.cred.stdinRequiresPipe'))
      }
      const val = await readFieldFromStdin(stdin, options.stdinField, locale)
      fieldValues[options.stdinField] = val
      secretValues.push(val)
    }

    if (options.promptedFields.length > 0) {
      const promptOut = options.json ? err : out
      for (const item of options.promptedFields) {
        const val = await readHidden(
          stdin,
          promptOut,
          tr('commands.cred.promptHiddenField', { name: item.name }),
          {
            maxBytes: MAX_FIELD_BYTES,
            subject: tr('commands.cred.fieldSubject', { name: item.name }),
            locale,
          },
        )
        if (!val) throw new KiokuFailure(tr('commands.cred.emptyFieldValue', { name: item.name }))
        if (val.includes('\0')) {
          throw new KiokuFailure(tr('commands.cred.nulFieldValue', { name: item.name }))
        }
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
      locale,
    })
    payload = {
      ...(options.label !== undefined ? { label: options.label } : {}),
      ...(options.description !== undefined ? { description: options.description } : {}),
      ...(options.kind !== undefined ? { kind: options.kind } : {}),
      ...(options.primaryField !== undefined ? { primaryField: options.primaryField } : {}),
      ...(explicitFieldMeta ? { fieldMeta: explicitFieldMeta } : {}),
      ...(Object.keys(fieldValues).length ? { fields: fieldValues } : {}),
      ...(options.removeFields.length ? { removeFields: options.removeFields } : {}),
      ...(options.tags !== undefined ? { tags: options.tags } : {}),
      ...(options.allowedRealms !== undefined ? { allowedRealms: options.allowedRealms } : {}),
    }
  }

  const { status, data } = await credRequest(
    config,
    'PUT',
    `/v1/credentials/${encodeURIComponent(options.slug)}`,
    { body: payload, secretValues, locale },
  )
  const meta = parseCredentialMeta(data)
  if ((status !== 200 && status !== 201) || !meta) {
    throw await explained(
      config.url,
      new KiokuFailure(tr('commands.common.invalidResponse')),
      locale,
    )
  }

  const created = status === 201
  if (options.json) {
    out.write(`${JSON.stringify({ ...meta, created }, null, 2)}\n`)
    return 0
  }

  const theme = createTheme({ stream: out, env })
  out.write(renderCredentialSaved(meta, created, theme, locale))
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
  const locale = resolveCliLocale(io.env ?? process.env)
  const tr = tFor(locale)
  const [action, ...rest] = argv
  if (!action) throw new UsageError(tr('commands.cred.missingAction'))
  if (action === '-h' || action === '--help') {
    ;(io.out ?? process.stdout).write(getCredUsage(locale))
    return 0
  }
  if (action === 'ls') return credLsCommand(rest, io)
  if (action === 'set') return credSetCommand(rest, io)
  throw new UsageError(tr('commands.cred.unknownAction', { action: redactArgToken(action) }))
}
