// 日常记忆读写命令：search、get、ls、add、edit、delete 与 boot。
// 身份默认经 identity.ts 自动解析，支持管道读取正文、$EDITOR 撰写与 --json 结构化输出。

import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  SUPPORTED_API,
  ServerMismatch,
  callMcp,
  explained,
  generationProblem,
  probeServer,
  unavailableText,
  whoami,
} from '../api.ts'
import {
  DATABASE_UNAVAILABLE_CODE,
  KeyRejected,
  KiokuFailure,
  TOOL_CALL_TIMEOUT,
  UsageError,
  errorCodeOf,
  fetchFailure,
  isRedirect,
  launch,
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
  type Locale,
} from '../i18n/index.ts'
import { isInteractiveTty, resolveIdentity } from '../identity.ts'
import { isCancel, loadPrompts } from '../prompts.ts'
import type { Env, Reader, TargetConfig, Writer } from '../types.ts'
import { createTheme, kindLabel, renderBox, type CliTheme } from '../ui/theme.ts'
import { stripAnsi, wrapWidth } from '../ui/width.ts'

const TIMEOUT = 15_000
const STDIN_MAX_BYTES = 256 * 1024
const RECALL_EXACT_OFFSET_MAX = 5_000
const EDIT_PATCHES_MAX = 10
const CHANGE_SUMMARY_MAX = 300
const HEADING_MAX = 200
const BOOT_BUDGET_MIN = 1_000
const BOOT_BUDGET_MAX = 20_000
const BOOT_EPISODE_LIMIT_MIN = 0
const BOOT_EPISODE_LIMIT_MAX = 10
const BOOT_DEVICE_KEY_MAX = 128
const MAX_DELETE_BACKLINKS_LISTED = 20

export type RecallMode = 'hybrid' | 'exact'
export type BootMode = 'none' | 'index' | 'full'

const GROUP_BY_VALUES = ['topic', 'project', 'env', 'realm', 'runtime', 'kind'] as const
export type BrowseGroupBy = (typeof GROUP_BY_VALUES)[number]

function buildGroupByAliases(): Record<string, BrowseGroupBy> {
  const aliases: Record<string, BrowseGroupBy> = {}
  for (const dim of GROUP_BY_VALUES) {
    aliases[dim] = dim
    for (const loc of SUPPORTED_LOCALES) {
      const localized = t(`commands.memory.dim.${dim}`, undefined, loc).trim()
      if (localized) {
        aliases[localized] = dim
        aliases[localized.toLowerCase()] = dim
      }
    }
  }
  return aliases
}

function buildEntryKindAliases(): Record<string, 'entry' | 'episode'> {
  const aliases: Record<string, 'entry' | 'episode'> = {
    entry: 'entry',
    episode: 'episode',
  }
  for (const loc of SUPPORTED_LOCALES) {
    const entryText = t('commands.memory.kind.entry', undefined, loc).trim()
    const epText = t('commands.memory.kind.episode', undefined, loc).trim()
    const epAlt = t('commands.memory.kind.episodeAlt', undefined, loc).trim()
    if (entryText) {
      aliases[entryText] = 'entry'
      aliases[entryText.toLowerCase()] = 'entry'
    }
    if (epText) {
      aliases[epText] = 'episode'
      aliases[epText.toLowerCase()] = 'episode'
    }
    if (epAlt) {
      aliases[epAlt] = 'episode'
      aliases[epAlt.toLowerCase()] = 'episode'
    }
  }
  return aliases
}

const GROUP_BY_ALIASES = buildGroupByAliases()
const ENTRY_KIND_ALIASES = buildEntryKindAliases()

function isClearToken(trimmed: string, includeNullAndNone = false): boolean {
  if (trimmed === '' || trimmed === 'clear') return true
  if (includeNullAndNone && (trimmed === 'null' || trimmed === 'none')) return true
  return SUPPORTED_LOCALES.some(
    (loc) => trimmed === t('commands.memory.clearKeyword', undefined, loc),
  )
}

function viaLabel(via: string, locale: Locale): string {
  const tr = tFor(locale)
  if (via === 'semantic') return tr('commands.memory.via.semantic')
  if (via === 'fulltext') return tr('commands.memory.via.fulltext')
  if (via === 'link') return tr('commands.memory.via.link')
  if (via === 'exact') return tr('commands.memory.via.exact')
  return plain(via)
}

function redactArgToken(arg: string): string {
  return plain(arg.includes('=') ? arg.slice(0, arg.indexOf('=')) : arg)
}

function unknownFlagError(arg: string, locale: Locale): UsageError {
  return new UsageError(tFor(locale)('commands.common.unknownOption', { arg: redactArgToken(arg) }))
}

function readInlineOrNextValue(
  argv: string[],
  index: number,
  flag: string,
): [string | undefined, number] {
  const arg = argv[index]
  if (arg.startsWith(`${flag}=`)) {
    return [arg.slice(flag.length + 1), index]
  }
  const next = argv[index + 1]
  if (next === undefined) return [undefined, index]
  return [next, index + 1]
}

function normalizeLinkLabel(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase()
}

function formatDistinctLinkRelation(
  relation: string | null | undefined,
  compareTitle: string,
): string | null {
  const trimmed = relation ? plain(relation).trim() : ''
  if (!trimmed) return null
  if (normalizeLinkLabel(trimmed) === normalizeLinkLabel(plain(compareTitle))) return null
  return trimmed
}

function cardBootModePart(
  item: { bootMode?: BootMode; isPinned?: boolean },
  locale: Locale,
): string {
  const tr = tFor(locale)
  if (item.bootMode === 'full') return tr('commands.memory.card.bootModeFullPart')
  if (item.bootMode === 'index') return tr('commands.memory.card.bootModeIndexPart')
  if (item.bootMode === 'none') return tr('commands.memory.card.bootModeNonePart')
  return item.isPinned ? tr('commands.memory.card.pinnedPart') : ''
}

function searchBootModePart(
  item: { bootMode?: BootMode; isPinned?: boolean },
  locale: Locale,
): string {
  const tr = tFor(locale)
  if (item.bootMode === 'full') return tr('commands.memory.card.bootModeFullPart')
  if (item.bootMode === 'index') return tr('commands.memory.card.bootModeIndexPart')
  if (item.bootMode === 'none') return ''
  return item.isPinned ? tr('commands.memory.card.pinnedPart') : ''
}

const CONTROL_CHAR_RE = /\p{Cc}/u
const SCENE_SLUG_RE = /^[a-z0-9._\-\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]{1,64}$/
const VALID_TO_OFFSET_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i

export type EditPatchSpec =
  | { kind: 'replace'; old_text: string; new_text: string }
  | { kind: 'insert_under_heading'; heading: string; text: string }
  | { kind: 'append'; text: string }

export interface AffectedBacklinkData {
  shortId: string
  title: string
}

export interface DeleteResultData {
  deleted: boolean
  id: string
  affectedBacklinks?: AffectedBacklinkData[]
}

export interface EntryLinkNeighborData {
  shortId: string
  title: string
  kind?: string
  direction: 'outgoing' | 'incoming'
  relation?: string | null
  contextSnippet?: string | null
}

export interface CredentialRefStatusData {
  slug: string
  field: string | null
  available: boolean
  label: string | null
}

export interface EntryViewData {
  id: string
  shortId: string
  kind: string
  title: string
  summary?: string | null
  content: string
  disclosure: string | null
  isPinned: boolean
  bootMode?: BootMode
  envs: string[]
  realms: string[]
  projects: string[]
  runtimes: string[]
  topics: string[]
  deviceKey?: string | null
  projectSlug?: string | null
  validTo: string | null
  verifiedAt?: string | null
  lastChangeSummary?: string | null
  version: number
  createdAt?: string
  updatedAt?: string
  deletedAt?: string | null
}

export interface EntryDetailData {
  entry: EntryViewData
  outboundLinks?: EntryLinkNeighborData[]
  backlinks?: EntryLinkNeighborData[]
  unresolvedLinks?: string[]
  credentialRefs?: CredentialRefStatusData[]
}

export interface RecallCandidateData {
  entryId?: string
  shortId: string
  title: string
  kind: string
  isPinned?: boolean
  bootMode?: BootMode
  envs?: string[]
  realms?: string[]
  projects?: string[]
  runtimes?: string[]
  summary?: string | null
  disclosure: string | null
  updatedAt?: string
  lastChangeSummary?: string | null
  charCount?: number
  linkRelation?: string | null
  snippet?: string | null
  score: number
  via?: string[]
  cues?: string[]
}

export interface RecallResponseData {
  mode?: RecallMode
  total?: number
  offset?: number
  candidates: RecallCandidateData[]
}

export interface EntryBrowseItemData {
  shortId: string
  title: string
  kind: string
  isPinned?: boolean
  bootMode?: BootMode
  topics?: string[]
  envs?: string[]
  realms?: string[]
  projects?: string[]
  runtimes?: string[]
  disclosure: string | null
}

export interface EntryBrowseGroupData {
  key: string
  label: string
  count: number
  items: EntryBrowseItemData[]
}

export interface EntryBrowseResponseData {
  groupBy: BrowseGroupBy
  groups: EntryBrowseGroupData[]
  truncated: boolean
}

export interface BootEntryData {
  shortId: string
  title: string
  kind: string
  bootMode?: 'none' | 'index' | 'full'
  content: string
  summary?: string | null
  envs?: string[]
  realms?: string[]
  projects?: string[]
  runtimes?: string[]
  updatedAt?: string
  lastChangeSummary?: string | null
}

export interface BootOmittedItemData {
  shortId: string
  title: string
  bootMode?: 'none' | 'index' | 'full'
  reason?: 'index' | 'oversized' | 'budget'
  summary?: string | null
  disclosure?: string | null
  envs?: string[]
  realms?: string[]
  projects?: string[]
  runtimes?: string[]
  charCount?: number
}

export interface BootEpisodeData {
  shortId: string
  title: string
  content: string
  createdAt?: string
}

export interface BootResponseData {
  entries: BootEntryData[]
  episodes?: BootEpisodeData[]
  omitted: string[]
  omittedItems?: BootOmittedItemData[]
  linkedTitles?: Record<string, string>
}

export interface McpToolOutcome<T = Record<string, unknown>> {
  text: string
  structured: T | null
  isError: boolean
  errorStatus?: number
  errorCode?: string
  errorMessage?: string
}

function sanitizeBody(text: string): string {
  return stripAnsi(text)
    .replace(/\r\n?/g, '\n')
    .replaceAll('\t', '  ')
    .replace(/(?!\n)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
}

function boxWidthFor(out: { columns?: number }): number {
  return Math.min(92, Math.max(54, (out.columns ?? 88) - 2))
}

function maskKeyText(raw: unknown, key: string): string {
  const str = typeof raw === 'string' ? raw : ''
  const masked = key ? str.split(key).join('***') : str
  return plain(masked)
}

function validateTopicTag(raw: string, locale: Locale): string {
  const tr = tFor(locale)
  const clean = raw.trim().toLowerCase()
  if (!clean) throw new UsageError(tr('commands.memory.missingTopic'))
  if (
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]/u.test(clean) ||
    clean.length > 64 ||
    clean.includes('{{cred:')
  ) {
    throw new UsageError(tr('commands.memory.invalidTopic', { value: raw.trim() }))
  }
  return clean
}

function parseTopicInput(
  raw: string,
  into: string[],
  allowClear = false,
  locale: Locale = getLocale(),
): void {
  const trimmed = raw.trim()
  if (allowClear && isClearToken(trimmed)) return
  for (const part of raw.split(',')) {
    if (!part.trim()) continue
    const clean = validateTopicTag(part, locale)
    if (!into.includes(clean)) into.push(clean)
  }
}

function validateSceneTag(raw: string, flagName: string, locale: Locale): string {
  const tr = tFor(locale)
  const clean = raw.trim().toLowerCase()
  if (!clean) throw new UsageError(tr('commands.memory.missingSceneTag', { flag: flagName }))
  if (!SCENE_SLUG_RE.test(clean) || clean.includes('{{cred:')) {
    throw new UsageError(
      tr('commands.memory.invalidSceneTag', { flag: flagName, value: raw.trim() }),
    )
  }
  return clean
}

function parseSceneListInput(
  raw: string,
  flagName: string,
  into: string[],
  allowClear = false,
  locale: Locale = getLocale(),
): void {
  const tr = tFor(locale)
  const trimmed = raw.trim()
  if (allowClear && isClearToken(trimmed)) return
  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
  if (!parts.length) throw new UsageError(tr('commands.memory.missingSceneTag', { flag: flagName }))
  for (const part of parts) {
    const clean = validateSceneTag(part, flagName, locale)
    if (!into.includes(clean)) into.push(clean)
  }
}

function parseVersion(val: string, locale: Locale): number {
  const tr = tFor(locale)
  if (!/^\d+$/.test(val)) throw new UsageError(tr('commands.memory.expectedVersionInt'))
  const num = Number(val)
  if (!Number.isInteger(num) || num < 1) {
    throw new UsageError(tr('commands.memory.expectedVersionPositive'))
  }
  return num
}

function parseValidTo(val: string, allowClear: true, locale?: Locale): string | null
function parseValidTo(val: string, allowClear?: false, locale?: Locale): string
function parseValidTo(
  val: string,
  allowClear = false,
  locale: Locale = getLocale(),
): string | null {
  const tr = tFor(locale)
  const clean = val.trim()
  if (allowClear && isClearToken(clean, true)) {
    return null
  }
  if (!VALID_TO_OFFSET_RE.test(clean) || Number.isNaN(Date.parse(clean))) {
    throw new UsageError(tr('commands.memory.invalidValidTo'))
  }
  return clean
}

function parseBootModeValue(raw: string, locale: Locale): BootMode {
  const clean = raw.trim().toLowerCase()
  if (clean === 'none' || clean === 'index' || clean === 'full') return clean
  throw new UsageError(tFor(locale)('commands.memory.edit.invalidBootMode'))
}

function parseChangeSummaryValue(raw: string, locale: Locale): string {
  const tr = tFor(locale)
  const clean = raw.trim()
  if (!clean) throw new UsageError(tr('commands.memory.edit.emptyChangeSummary'))
  if (clean.length > CHANGE_SUMMARY_MAX) {
    throw new UsageError(
      tr('commands.memory.edit.changeSummaryTooLong', { max: CHANGE_SUMMARY_MAX }),
    )
  }
  if (CONTROL_CHAR_RE.test(clean) || clean.includes('{{cred:')) {
    throw new UsageError(tr('commands.memory.edit.invalidChangeSummary'))
  }
  return clean
}

function parseDeviceKeyValue(raw: string, locale: Locale): string {
  const tr = tFor(locale)
  const clean = raw.trim()
  if (!clean) throw new UsageError(tr('commands.memory.boot.missingDeviceKey'))
  if (clean.length > BOOT_DEVICE_KEY_MAX || CONTROL_CHAR_RE.test(clean)) {
    throw new UsageError(tr('commands.memory.boot.invalidDeviceKey'))
  }
  return clean
}

function parseBoundedInt(raw: string, min: number, max: number, errorMessage: string): number {
  if (!/^\d+$/.test(raw)) throw new UsageError(errorMessage)
  const num = Number(raw)
  if (!Number.isInteger(num) || num < min || num > max) throw new UsageError(errorMessage)
  return num
}

function formatSceneInline(
  item: {
    projects?: string[]
    envs?: string[]
    realms?: string[]
    runtimes?: string[]
  },
  locale: Locale,
): string {
  const tr = tFor(locale)
  const parts: string[] = []
  if (item.projects?.length) {
    parts.push(
      tr('commands.memory.sceneInline.project', {
        values: item.projects.map((v) => plain(v)).join(','),
      }),
    )
  }
  if (item.envs?.length) {
    parts.push(
      tr('commands.memory.sceneInline.env', { values: item.envs.map((v) => plain(v)).join(',') }),
    )
  }
  if (item.realms?.length) {
    parts.push(
      tr('commands.memory.sceneInline.realm', {
        values: item.realms.map((v) => plain(v)).join(','),
      }),
    )
  }
  if (item.runtimes?.length) {
    parts.push(
      tr('commands.memory.sceneInline.runtime', {
        values: item.runtimes.map((v) => plain(v)).join(','),
      }),
    )
  }
  return parts.join(' · ')
}

export async function callMemoryTool<T = Record<string, unknown>>(
  config: TargetConfig,
  name: string,
  args: Record<string, unknown>,
  locale: Locale = getLocale(),
): Promise<McpToolOutcome<T>> {
  let raw: unknown
  try {
    raw = await callMcp(
      config,
      'tools/call',
      { name, arguments: args },
      TOOL_CALL_TIMEOUT,
      undefined,
      locale,
    )
  } catch (err) {
    if (err instanceof KeyRejected) throw err
    if (err instanceof KiokuFailure) throw await explained(config.url, err, locale)
    throw err
  }
  const result = (raw && typeof raw === 'object' ? raw : {}) as {
    content?: unknown
    structuredContent?: unknown
    isError?: unknown
  }
  const blocks = Array.isArray(result.content) ? result.content : []
  const text = blocks
    .filter((block): block is { type: 'text'; text: string } =>
      Boolean(
        block &&
        typeof block === 'object' &&
        (block as { type?: unknown }).type === 'text' &&
        typeof (block as { text?: unknown }).text === 'string',
      ),
    )
    .map((block) => block.text)
    .join('\n')
  const structured =
    result.structuredContent && typeof result.structuredContent === 'object'
      ? (result.structuredContent as T)
      : null
  const isError = result.isError === true
  if (!isError) return { text, structured, isError: false }
  const errObj = structured as { status?: unknown; code?: unknown; error?: unknown } | null
  const errorStatus = typeof errObj?.status === 'number' ? errObj.status : undefined
  const errorCode = typeof errObj?.code === 'string' ? errObj.code : undefined
  const rawMessage = typeof errObj?.error === 'string' ? errObj.error : text
  const errorMessage = maskKeyText(rawMessage, config.key)
  return { text, structured, isError: true, errorStatus, errorCode, errorMessage }
}

function throwForToolError(outcome: McpToolOutcome<unknown>, locale: Locale): never {
  const tr = tFor(locale)
  if (outcome.errorMessage) throw new KiokuFailure(outcome.errorMessage)
  if (outcome.errorStatus === 401) throw new KeyRejected(locale)
  if (outcome.errorStatus === 403) throw new KiokuFailure(tr('commands.memory.errForbidden'))
  if (outcome.errorStatus === 404) throw new KiokuFailure(tr('commands.memory.errNotFound'))
  if (outcome.errorStatus === 409) throw new KiokuFailure(tr('commands.memory.errConflict'))
  throw new KiokuFailure(
    outcome.errorStatus
      ? tr('commands.common.httpStatus', { status: outcome.errorStatus })
      : tr('commands.memory.errFailed'),
  )
}

const WRITE_MEMORY_TOOLS = new Set(['kioku_create', 'kioku_update', 'kioku_delete'])

function isMissingToolMessage(name: string, message: string | undefined): boolean {
  if (!message) return false
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(
    `\\btool\\s+['"\`]?${escaped}['"\`]?\\s+(?:not\\s+found|disabled)\\b`,
    'i',
  ).test(message)
}

// 服务端对只读访问密钥不再注册写工具；收到工具未注册错误时复查权限，给出明确的只读提示
async function throwIfReadOnlyWriteError(
  config: TargetConfig,
  name: string,
  message: string | undefined,
  locale: Locale,
): Promise<void> {
  if (!WRITE_MEMORY_TOOLS.has(name) || !isMissingToolMessage(name, message)) return
  let who: Awaited<ReturnType<typeof whoami>>
  try {
    who = await whoami(config, locale)
  } catch (err) {
    if (err instanceof KeyRejected || err instanceof ServerMismatch) throw err
    if (err instanceof KiokuFailure) return
    throw err
  }
  if (!who.key.canWrite) {
    throw new KiokuFailure(tFor(locale)('commands.memory.errReadOnly'))
  }
}

async function requireMemoryTool<T = Record<string, unknown>>(
  config: TargetConfig,
  name: string,
  args: Record<string, unknown>,
  locale: Locale,
): Promise<{ text: string; structured: T | null }> {
  let outcome: McpToolOutcome<T>
  try {
    outcome = await callMemoryTool<T>(config, name, args, locale)
  } catch (err) {
    if (
      err instanceof KiokuFailure &&
      !(err instanceof KeyRejected) &&
      !(err instanceof ServerMismatch)
    ) {
      await throwIfReadOnlyWriteError(config, name, err.message, locale)
    }
    throw err
  }
  if (outcome.isError) {
    if (outcome.errorStatus === undefined) {
      await throwIfReadOnlyWriteError(config, name, outcome.text || outcome.errorMessage, locale)
    }
    throwForToolError(outcome, locale)
  }
  return { text: outcome.text, structured: outcome.structured }
}

async function memoryRequest(
  config: TargetConfig,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
  locale: Locale = getLocale(),
): Promise<{ status: number; data: Record<string, unknown> | null }> {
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
      // 访问密钥只发给已配置的服务端地址，不跟随跳转
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT),
    })
    if (res.status !== 204) {
      data = (await res.json().catch(() => null)) as Record<string, unknown> | null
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
  if (res.status === 404 || res.status >= 500) {
    const probe = await probeServer(config.url, locale)
    const problem = generationProblem(probe, locale)
    if (problem) throw new ServerMismatch(problem, probe)
    if (probe.state === 'unavailable') {
      throw new ServerMismatch(unavailableText(locale, probe.database), probe)
    }
  }
  if (res.status === 503 && errorCodeOf(data) === DATABASE_UNAVAILABLE_CODE) {
    throw new ServerMismatch(unavailableText(locale), {
      generation: SUPPORTED_API,
      state: 'unavailable',
      version: null,
    })
  }
  return { status: res.status, data }
}

function throwForStatus(
  status: number,
  data: Record<string, unknown> | null,
  key: string,
  locale: Locale,
): never {
  const tr = tFor(locale)
  const detail = maskKeyText(data?.error, key)
  if (status === 401) throw new KeyRejected(locale)
  if (status === 403) throw new KiokuFailure(detail || tr('commands.memory.errForbidden'))
  if (status === 404) throw new KiokuFailure(detail || tr('commands.memory.errNotFound'))
  if (status === 409) throw new KiokuFailure(detail || tr('commands.memory.errConflict'))
  throw new KiokuFailure(detail || tr('commands.common.httpStatus', { status }))
}

function renderEntryCard(
  detail: EntryDetailData,
  out: { isTTY?: boolean; columns?: number },
  theme: CliTheme,
  locale: Locale,
): string {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const width = boxWidthFor(out)
  const view = detail.entry
  const pinnedPart = cardBootModePart(view, locale)
  const meta: string[] = [
    tr('commands.memory.card.metaLine', {
      shortId: plain(view.shortId),
      kind: kindLabel(view.kind, locale),
      pinnedPart,
      version: view.version,
    }),
  ]
  if (Array.isArray(view.projects) && view.projects.length) {
    meta.push(
      tr('commands.memory.card.projects', { values: view.projects.map((p) => plain(p)).join(sep) }),
    )
  }
  if (Array.isArray(view.envs) && view.envs.length) {
    meta.push(tr('commands.memory.card.envs', { values: view.envs.map((e) => plain(e)).join(sep) }))
  }
  if (Array.isArray(view.realms) && view.realms.length) {
    meta.push(
      tr('commands.memory.card.realms', { values: view.realms.map((r) => plain(r)).join(sep) }),
    )
  }
  if (Array.isArray(view.runtimes) && view.runtimes.length) {
    meta.push(
      tr('commands.memory.card.runtimes', { values: view.runtimes.map((r) => plain(r)).join(sep) }),
    )
  }
  if (Array.isArray(view.topics) && view.topics.length) {
    meta.push(
      tr('commands.memory.card.topics', { values: view.topics.map((tp) => plain(tp)).join(sep) }),
    )
  }
  if (view.disclosure)
    meta.push(tr('commands.memory.card.disclosure', { value: plain(view.disclosure) }))
  if (view.validTo) meta.push(tr('commands.memory.card.validTo', { value: plain(view.validTo) }))
  if (view.createdAt || view.updatedAt) {
    const timeParts: string[] = []
    if (view.createdAt) {
      timeParts.push(tr('commands.memory.card.createdAt', { value: plain(view.createdAt) }))
    }
    if (view.updatedAt) {
      timeParts.push(tr('commands.memory.card.updatedAt', { value: plain(view.updatedAt) }))
    }
    meta.push(timeParts.join(' · '))
  }

  const bodyLines = wrapWidth(sanitizeBody(view.content), width - 4)
  const sections: Array<{ title?: string; lines: string[] }> = [
    { title: tr('commands.memory.card.sectionProps'), lines: meta },
    { title: tr('commands.memory.card.sectionBody'), lines: bodyLines.length ? bodyLines : [''] },
  ]

  const outbound = Array.isArray(detail.outboundLinks) ? detail.outboundLinks : []
  const backlinks = Array.isArray(detail.backlinks) ? detail.backlinks : []
  const unresolved = Array.isArray(detail.unresolvedLinks)
    ? detail.unresolvedLinks.filter(
        (id): id is string => typeof id === 'string' && Boolean(id.trim()),
      )
    : []
  const allLinks = [
    ...outbound.map((link) => {
      const rel = formatDistinctLinkRelation(link.relation, link.title)
      const relSuffix = rel ? tr('commands.memory.card.linkRelation', { relation: rel }) : ''
      return `→ ${plain(link.shortId)}  ${plain(link.title)}${relSuffix}`
    }),
    ...backlinks.map((link) => {
      const rel = formatDistinctLinkRelation(link.relation, view.title)
      const relSuffix = rel ? tr('commands.memory.card.linkRelation', { relation: rel }) : ''
      return `← ${plain(link.shortId)}  ${plain(link.title)}${relSuffix}`
    }),
    ...unresolved.map(
      (shortId) =>
        `${theme.warn('!')} ${tr('commands.memory.card.unresolvedLink', { shortId: plain(shortId) })}`,
    ),
  ]
  if (allLinks.length) {
    sections.push({ title: tr('commands.memory.card.sectionLinks'), lines: allLinks })
  }

  const creds = Array.isArray(detail.credentialRefs) ? detail.credentialRefs : []
  if (creds.length) {
    sections.push({
      title: tr('commands.memory.card.sectionCredRefs'),
      lines: creds.map((ref) => {
        const token = `{{cred:${plain(ref.slug)}${ref.field ? `#${plain(ref.field)}` : ''}}}`
        const state = ref.available
          ? theme.ok(tr('commands.memory.card.credAvailable'))
          : theme.warn(tr('commands.memory.card.credUnavailable'))
        const label = ref.label ? `  ${theme.muted(plain(ref.label))}` : ''
        return `${token}  ${state}${label}`
      }),
    })
  }

  return renderBox({
    title: plain(view.title) || plain(view.shortId) || tr('commands.memory.card.untitled'),
    width,
    theme,
    sections,
  })
}

export function getSearchUsage(locale: Locale = getLocale()): string {
  return t('commands.memory.search.usage', undefined, locale)
}

export const SEARCH_USAGE = getSearchUsage('zh-CN')

export function parseSearchArgs(
  argv: string[],
  locale: Locale = getLocale(),
): {
  query?: string
  mode?: RecallMode
  offset?: number
  env?: string
  realm?: string
  project?: string
  runtime?: string
  limit?: number
  platform?: string
  json: boolean
} {
  const tr = tFor(locale)
  const queryParts: string[] = []
  let exactFlag = false
  let explicitMode: RecallMode | undefined
  let offset: number | undefined
  let envTag: string | undefined
  let realm: string | undefined
  let project: string | undefined
  let runtime: string | undefined
  let limit: number | undefined
  let platform: string | undefined
  let json = false
  let endOfFlags = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!endOfFlags && arg === '--') {
      endOfFlags = true
      continue
    }
    if (!endOfFlags && arg === '--json') json = true
    else if (!endOfFlags && arg === '--exact') {
      if (explicitMode === 'hybrid') {
        throw new UsageError(tr('commands.memory.search.exactModeConflict'))
      }
      exactFlag = true
    } else if (!endOfFlags && (arg === '--mode' || arg.startsWith('--mode='))) {
      const [val, next] = readInlineOrNextValue(argv, i, '--mode')
      i = next
      if (!val) throw new UsageError(tr('commands.memory.search.missingMode'))
      const clean = val.trim().toLowerCase()
      if (clean !== 'hybrid' && clean !== 'exact') {
        throw new UsageError(tr('commands.memory.search.invalidMode'))
      }
      if (clean === 'hybrid' && exactFlag) {
        throw new UsageError(tr('commands.memory.search.exactModeConflict'))
      }
      explicitMode = clean
    } else if (!endOfFlags && (arg === '--offset' || arg.startsWith('--offset='))) {
      const [raw, next] = readInlineOrNextValue(argv, i, '--offset')
      i = next
      if (!raw) throw new UsageError(tr('commands.memory.search.missingOffset'))
      offset = parseBoundedInt(
        raw,
        0,
        RECALL_EXACT_OFFSET_MAX,
        tr('commands.memory.search.invalidOffset', { max: RECALL_EXACT_OFFSET_MAX }),
      )
    } else if (!endOfFlags && (arg === '--env' || arg.startsWith('--env='))) {
      const [val, next] = readInlineOrNextValue(argv, i, '--env')
      i = next
      if (!val) throw new UsageError(tr('commands.memory.search.missingEnv'))
      envTag = validateSceneTag(val, '--env', locale)
    } else if (!endOfFlags && (arg === '--realm' || arg.startsWith('--realm='))) {
      const [val, next] = readInlineOrNextValue(argv, i, '--realm')
      i = next
      if (!val) throw new UsageError(tr('commands.memory.search.missingRealm'))
      realm = validateSceneTag(val, '--realm', locale)
    } else if (!endOfFlags && (arg === '--project' || arg.startsWith('--project='))) {
      const [val, next] = readInlineOrNextValue(argv, i, '--project')
      i = next
      if (!val) throw new UsageError(tr('commands.memory.search.missingProject'))
      project = validateSceneTag(val, '--project', locale)
    } else if (!endOfFlags && (arg === '--runtime' || arg.startsWith('--runtime='))) {
      const [val, next] = readInlineOrNextValue(argv, i, '--runtime')
      i = next
      if (!val) throw new UsageError(tr('commands.memory.search.missingRuntime'))
      runtime = validateSceneTag(val, '--runtime', locale)
    } else if (!endOfFlags && (arg === '--limit' || arg.startsWith('--limit='))) {
      const [raw, next] = readInlineOrNextValue(argv, i, '--limit')
      i = next
      if (!raw) throw new UsageError(tr('commands.memory.search.missingLimit'))
      limit = parseBoundedInt(raw, 1, 50, tr('commands.memory.search.invalidLimit'))
    } else if (!endOfFlags && (arg === '--platform' || arg.startsWith('--platform='))) {
      const [val, next] = readInlineOrNextValue(argv, i, '--platform')
      i = next
      if (!val) throw new UsageError(tr('commands.common.missingPlatformFlag'))
      platform = val
    } else if (!endOfFlags && arg.startsWith('-')) {
      throw unknownFlagError(arg, locale)
    } else {
      queryParts.push(arg)
    }
  }
  const mode = exactFlag ? 'exact' : explicitMode
  if (offset !== undefined && mode !== 'exact') {
    throw new UsageError(tr('commands.memory.search.offsetRequiresExact'))
  }
  const query = queryParts.join(' ').trim() || undefined
  return { query, mode, offset, env: envTag, realm, project, runtime, limit, platform, json }
}

export async function searchCommand(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    stdin = process.stdin,
  }: { env?: Env; out?: Writer & { isTTY?: boolean; columns?: number }; stdin?: Reader } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const options = parseSearchArgs(argv, locale)
  const { config } = await resolveIdentity({ platform: options.platform, env, stdin, out })

  let query = options.query
  const interactive = !options.json && isInteractiveTty(stdin, out)
  if (!query) {
    if (!interactive) throw new UsageError(tr('commands.memory.search.missingQueryExample'))
    const ui = await loadPrompts({ input: stdin, output: out, env })
    if (!ui) throw new UsageError(tr('commands.memory.search.missingQuery'))
    const entered = await ui.text({
      message: tr('commands.memory.search.promptMessage'),
      placeholder: tr('commands.memory.search.promptPlaceholder'),
      validate: (v) => (v.trim() ? undefined : tr('commands.memory.search.emptyQueryValidation')),
    })
    if (isCancel(entered)) return 0
    query = String(entered).trim()
  }

  const body: {
    query: string
    mode?: RecallMode
    limit?: number
    offset?: number
    env?: string
    realm?: string
    project?: string
    runtime?: string
  } = { query }
  if (options.mode !== undefined) body.mode = options.mode
  if (options.limit !== undefined) body.limit = options.limit
  if (options.offset !== undefined) body.offset = options.offset
  if (options.env) body.env = options.env
  if (options.realm) body.realm = options.realm
  if (options.project) body.project = options.project
  if (options.runtime) body.runtime = options.runtime

  const { status, data } = await memoryRequest(config, 'POST', '/v1/recall', body, locale)
  if (status !== 200) throwForStatus(status, data, config.key, locale)

  if (options.json) {
    out.write(`${JSON.stringify(data ?? { candidates: [] }, null, 2)}\n`)
    return 0
  }

  const recall = (data ?? {}) as Partial<RecallResponseData>
  const candidates = Array.isArray(recall.candidates) ? recall.candidates : []
  const isExact = (recall.mode ?? options.mode) === 'exact'
  const total =
    typeof recall.total === 'number' && Number.isFinite(recall.total) ? recall.total : undefined
  const offset =
    typeof recall.offset === 'number' && Number.isFinite(recall.offset)
      ? recall.offset
      : (options.offset ?? 0)
  const theme = createTheme({ stream: out, env })
  const width = boxWidthFor(out)
  const snippetWrapWidth = Math.max(20, width - 7)

  if (!candidates.length) {
    const emptyLine =
      isExact && total !== undefined && total > 0 && offset > 0
        ? tr('commands.memory.search.exactOutOfRange', { total, offset })
        : tr('commands.memory.search.noMatches')
    const emptyBox = renderBox({
      title: isExact
        ? tr('commands.memory.search.exactEmptyBoxTitle', { query: plain(query) })
        : tr('commands.memory.search.emptyBoxTitle', { query: plain(query) }),
      width,
      theme,
      sections: [{ lines: [theme.muted(emptyLine)] }],
    })
    out.write(`${emptyBox}\n`)
    return 0
  }

  const lines: string[] = []
  candidates.forEach((c, idx) => {
    const pinnedPart = searchBootModePart(c, locale)
    if (isExact) {
      lines.push(
        `${theme.bold(`${offset + idx + 1}.`)} ${theme.bold(plain(c.title))}  ${theme.muted(
          tr('commands.memory.search.metaExact', {
            kind: kindLabel(c.kind, locale),
            pinnedPart,
          }),
        )}`,
      )
    } else {
      const scoreText = typeof c.score === 'number' ? c.score.toFixed(2) : '-'
      lines.push(
        `${theme.bold(`${idx + 1}.`)} ${theme.bold(plain(c.title))}  ${theme.muted(
          tr('commands.memory.search.metaScore', {
            kind: kindLabel(c.kind, locale),
            pinnedPart,
            score: scoreText,
          }),
        )}`,
      )
    }
    if (c.snippet) {
      const cleanSnippet = plain(stripAnsi(c.snippet))
      if (cleanSnippet) {
        for (const wrapped of wrapWidth(
          tr('commands.memory.search.snippetLine', { snippet: cleanSnippet }),
          snippetWrapWidth,
        )) {
          lines.push(`   ${wrapped}`)
        }
      }
    }
    if (c.disclosure) {
      lines.push(
        `   ${theme.muted(tr('commands.memory.search.disclosureLine', { value: plain(c.disclosure) }))}`,
      )
    }
    const sceneText = formatSceneInline(c, locale)
    const viaNote =
      Array.isArray(c.via) && c.via.length
        ? tr('commands.memory.search.viaNote', {
            via: c.via.map((v) => viaLabel(v, locale)).join('/'),
          })
        : ''
    lines.push(
      `   ${theme.muted(tr('commands.memory.search.shortIdLine', { shortId: plain(c.shortId), viaNote }))}`,
    )
    if (sceneText) {
      lines.push(`   ${theme.muted(tr('commands.memory.search.sceneLine', { scene: sceneText }))}`)
    }
    if (Array.isArray(c.cues) && c.cues.length) {
      lines.push(
        `   ${theme.muted(tr('commands.memory.search.cuesLine', { cues: c.cues.map((x) => plain(x)).join(sep) }))}`,
      )
    }
  })

  const start = offset + 1
  const end = offset + candidates.length
  const sections: Array<{ title?: string; lines: string[] }> = [
    {
      title: tr('commands.memory.search.sectionCandidates', { count: candidates.length }),
      lines,
    },
  ]

  if (isExact && total !== undefined && end < total) {
    const remaining = total - end
    const hintText =
      end <= RECALL_EXACT_OFFSET_MAX
        ? tr('commands.memory.search.exactMoreHint', { remaining, nextOffset: end })
        : tr('commands.memory.search.exactOffsetCapHint', {
            remaining,
            max: RECALL_EXACT_OFFSET_MAX,
          })
    sections.push({
      lines: wrapWidth(hintText, Math.max(20, width - 4)).map((l) => theme.muted(l)),
    })
  }

  const box = renderBox({
    title:
      isExact && total !== undefined
        ? tr('commands.memory.search.exactBoxTitle', { query: plain(query), start, end, total })
        : tr('commands.memory.search.boxTitle', { query: plain(query), count: candidates.length }),
    width,
    theme,
    sections,
  })
  out.write(`${box}\n`)

  if (!interactive || !candidates.length) return 0

  const ui = await loadPrompts({ input: stdin, output: out, env })
  if (!ui) return 0

  for (;;) {
    const pick = await ui.select<string>({
      message: tr('commands.memory.search.selectPrompt'),
      options: [
        ...candidates.map((c) => ({
          value: c.shortId,
          label: plain(c.title),
          hint: plain(`${kindLabel(c.kind, locale)} · ${c.shortId}`),
        })),
        { value: '__exit__', label: tr('commands.memory.search.exitView') },
      ],
    })
    if (isCancel(pick) || pick === '__exit__' || typeof pick !== 'string') break
    const res = await requireMemoryTool<EntryDetailData>(config, 'kioku_get', { id: pick }, locale)
    if (res.structured?.entry) {
      out.write(`\n${renderEntryCard(res.structured, out, theme, locale)}\n`)
    } else {
      out.write(`\n${sanitizeBody(res.text)}\n`)
    }
  }
  return 0
}

export function getGetUsage(locale: Locale = getLocale()): string {
  return t('commands.memory.get.usage', undefined, locale)
}

export const GET_USAGE = getGetUsage('zh-CN')

export function parseGetArgs(
  argv: string[],
  locale: Locale = getLocale(),
): {
  id: string
  platform?: string
  json: boolean
} {
  const tr = tFor(locale)
  let id: string | undefined
  let platform: string | undefined
  let json = false
  let endOfFlags = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!endOfFlags && arg === '--') {
      endOfFlags = true
      continue
    }
    if (!endOfFlags && arg === '--json') json = true
    else if (!endOfFlags && arg === '--platform') {
      const val = argv[++i]
      if (!val) throw new UsageError(tr('commands.common.missingPlatformFlag'))
      platform = val
    } else if (!endOfFlags && arg.startsWith('-')) {
      throw unknownFlagError(arg, locale)
    } else if (id !== undefined) {
      throw new UsageError(tr('commands.memory.tooManyIds'))
    } else {
      id = arg
    }
  }
  if (!id) throw new UsageError(tr('commands.memory.missingId'))
  return { id, platform, json }
}

export async function getCommand(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    stdin = process.stdin,
  }: { env?: Env; out?: Writer & { isTTY?: boolean; columns?: number }; stdin?: Reader } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const options = parseGetArgs(argv, locale)
  const { config } = await resolveIdentity({ platform: options.platform, env, stdin, out })

  const { text, structured } = await requireMemoryTool<EntryDetailData>(
    config,
    'kioku_get',
    { id: options.id },
    locale,
  )

  if (options.json) {
    out.write(`${JSON.stringify(structured ?? { text }, null, 2)}\n`)
    return 0
  }

  const theme = createTheme({ stream: out, env })
  if (structured?.entry) {
    out.write(`${renderEntryCard(structured, out, theme, locale)}\n`)
  } else {
    const fallbackBox = renderBox({
      title: plain(options.id),
      width: boxWidthFor(out),
      theme,
      sections: [{ lines: wrapWidth(sanitizeBody(text), boxWidthFor(out) - 4) }],
    })
    out.write(`${fallbackBox}\n`)
  }
  return 0
}

export function getLsUsage(locale: Locale = getLocale()): string {
  return t('commands.memory.ls.usage', undefined, locale)
}

export const LS_USAGE = getLsUsage('zh-CN')

export function parseLsArgs(
  argv: string[],
  locale: Locale = getLocale(),
): {
  groupBy: BrowseGroupBy
  kind?: 'entry' | 'episode'
  topic?: string
  project?: string
  env?: string
  realm?: string
  runtime?: string
  pinnedOnly?: boolean
  query?: string
  limit?: number
  platform?: string
  json: boolean
} {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  let groupBy: BrowseGroupBy | undefined
  let kind: 'entry' | 'episode' | undefined
  let topic: string | undefined
  let project: string | undefined
  let envTag: string | undefined
  let realm: string | undefined
  let runtime: string | undefined
  let pinnedOnly: boolean | undefined
  let query: string | undefined
  let limit: number | undefined
  let platform: string | undefined
  let json = false
  let endOfFlags = false

  const parseGroupByValue = (raw: string): BrowseGroupBy => {
    const normalized = raw.trim().toLowerCase()
    const mapped = GROUP_BY_ALIASES[normalized] ?? GROUP_BY_ALIASES[raw.trim()]
    if (!mapped) {
      throw new UsageError(
        tr('commands.memory.ls.unknownGroupBy', { raw, choices: GROUP_BY_VALUES.join(sep) }),
      )
    }
    return mapped
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!endOfFlags && arg === '--') {
      endOfFlags = true
      continue
    }
    if (!endOfFlags && arg === '--json') json = true
    else if (!endOfFlags && arg === '--pinned') pinnedOnly = true
    else if (!endOfFlags && arg === '--group-by') {
      const val = argv[++i]
      if (!val) throw new UsageError(tr('commands.memory.ls.missingGroupBy'))
      if (groupBy !== undefined) throw new UsageError(tr('commands.memory.ls.tooManyGroupBy'))
      groupBy = parseGroupByValue(val)
    } else if (!endOfFlags && arg === '--kind') {
      const val = argv[++i]
      if (!val) throw new UsageError(tr('commands.memory.ls.missingKind'))
      const mapped = ENTRY_KIND_ALIASES[val.trim().toLowerCase()] ?? ENTRY_KIND_ALIASES[val.trim()]
      if (!mapped) throw new UsageError(tr('commands.memory.ls.invalidKind'))
      kind = mapped
    } else if (!endOfFlags && arg === '--topic') {
      const val = argv[++i]
      if (!val) throw new UsageError(tr('commands.memory.missingTopic'))
      topic = validateTopicTag(val, locale)
    } else if (!endOfFlags && arg === '--project') {
      const val = argv[++i]
      if (!val) throw new UsageError(tr('commands.memory.search.missingProject'))
      project = validateSceneTag(val, '--project', locale)
    } else if (!endOfFlags && arg === '--env') {
      const val = argv[++i]
      if (!val) throw new UsageError(tr('commands.memory.search.missingEnv'))
      envTag = validateSceneTag(val, '--env', locale)
    } else if (!endOfFlags && arg === '--realm') {
      const val = argv[++i]
      if (!val) throw new UsageError(tr('commands.memory.search.missingRealm'))
      realm = validateSceneTag(val, '--realm', locale)
    } else if (!endOfFlags && arg === '--runtime') {
      const val = argv[++i]
      if (!val) throw new UsageError(tr('commands.memory.search.missingRuntime'))
      runtime = validateSceneTag(val, '--runtime', locale)
    } else if (!endOfFlags && arg === '--query') {
      const val = argv[++i]
      if (!val) throw new UsageError(tr('commands.memory.ls.missingQuery'))
      query = val
    } else if (!endOfFlags && arg === '--limit') {
      const val = argv[++i]
      if (!val || !/^\d+$/.test(val)) throw new UsageError(tr('commands.memory.ls.invalidLimit'))
      const num = Number(val)
      if (!Number.isInteger(num) || num < 1 || num > 200) {
        throw new UsageError(tr('commands.memory.ls.invalidLimit'))
      }
      limit = num
    } else if (!endOfFlags && arg === '--platform') {
      const val = argv[++i]
      if (!val) throw new UsageError(tr('commands.common.missingPlatformFlag'))
      platform = val
    } else if (!endOfFlags && arg.startsWith('-')) {
      throw unknownFlagError(arg, locale)
    } else if (groupBy !== undefined) {
      throw new UsageError(tr('commands.memory.ls.tooManyGroupBy'))
    } else {
      groupBy = parseGroupByValue(arg)
    }
  }
  return {
    groupBy: groupBy ?? 'topic',
    kind,
    topic,
    project,
    env: envTag,
    realm,
    runtime,
    pinnedOnly,
    query,
    limit,
    platform,
    json,
  }
}

function formatBrowseItems(
  items: EntryBrowseItemData[],
  theme: CliTheme,
  locale: Locale,
): string[] {
  const tr = tFor(locale)
  if (!items.length) return [theme.muted(tr('commands.memory.ls.noMemories'))]
  return items.map((item) => {
    const tags = [theme.muted(kindLabel(item.kind, locale))]
    if (item.bootMode === 'full') tags.push(theme.bold(tr('commands.memory.bootMode.full')))
    else if (item.bootMode === 'index') tags.push(theme.bold(tr('commands.memory.bootMode.index')))
    else if (item.bootMode === undefined && item.isPinned) {
      tags.push(theme.bold(tr('commands.memory.pinned')))
    }
    const sceneText = formatSceneInline(item, locale)
    if (sceneText) tags.push(theme.muted(sceneText))
    return `${theme.bold(plain(item.title))}  ${tags.join(' · ')}  ${theme.muted(plain(item.shortId))}`
  })
}

export async function lsCommand(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    stdin = process.stdin,
  }: { env?: Env; out?: Writer & { isTTY?: boolean; columns?: number }; stdin?: Reader } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const options = parseLsArgs(argv, locale)
  const { config } = await resolveIdentity({ platform: options.platform, env, stdin, out })
  const theme = createTheme({ stream: out, env })
  const width = boxWidthFor(out)

  const toolArgs: Record<string, unknown> = {
    group_by: options.groupBy,
    ...(options.kind ? { kind: options.kind } : {}),
    ...(options.topic ? { topic: options.topic } : {}),
    ...(options.project ? { project: options.project } : {}),
    ...(options.env ? { env: options.env } : {}),
    ...(options.realm ? { realm: options.realm } : {}),
    ...(options.runtime ? { runtime: options.runtime } : {}),
    ...(options.pinnedOnly ? { pinned_only: true } : {}),
    ...(options.query ? { query: options.query } : {}),
    ...(options.limit !== undefined ? { limit: options.limit } : {}),
  }

  const { text, structured } = await requireMemoryTool<EntryBrowseResponseData>(
    config,
    'kioku_browse',
    toolArgs,
    locale,
  )

  if (options.json) {
    out.write(`${JSON.stringify(structured ?? { text }, null, 2)}\n`)
    return 0
  }

  if (!structured || !Array.isArray(structured.groups)) {
    const fallbackBox = renderBox({
      title: tr('commands.memory.ls.boxTitleGrouped', { groupBy: options.groupBy }),
      width,
      theme,
      sections: [
        {
          lines: wrapWidth(
            sanitizeBody(text) || tr('commands.memory.ls.noVisibleMemories'),
            width - 4,
          ),
        },
      ],
    })
    out.write(`${fallbackBox}\n`)
    return 0
  }

  const groups = structured.groups
  if (!groups.length) {
    const emptyBox = renderBox({
      title: tr('commands.memory.ls.boxTitle'),
      width,
      theme,
      sections: [{ lines: [theme.muted(tr('commands.memory.ls.noVisibleMemories'))] }],
    })
    out.write(`${emptyBox}\n`)
    return 0
  }

  const sections: Array<{ title?: string; lines: string[] }> = groups.map((group) => {
    const groupTitle =
      options.groupBy === 'kind' && (group.key === 'entry' || group.key === 'episode')
        ? kindLabel(group.key, locale)
        : plain(group.label)
    return {
      lines: [
        theme.bold(tr('commands.memory.ls.groupHeader', { title: groupTitle, count: group.count })),
        ...formatBrowseItems(Array.isArray(group.items) ? group.items : [], theme, locale),
      ],
    }
  })
  if (structured.truncated) {
    sections.push({
      lines: [theme.muted(tr('commands.memory.ls.truncated'))],
    })
  }

  const box = renderBox({
    title: tr('commands.memory.ls.boxTitleGrouped', { groupBy: options.groupBy }),
    width,
    theme,
    sections,
  })
  out.write(`${box}\n`)
  return 0
}

export function getAddUsage(locale: Locale = getLocale()): string {
  return t('commands.memory.add.usage', undefined, locale)
}

export const ADD_USAGE = getAddUsage('zh-CN')

export function parseAddArgs(
  argv: string[],
  locale: Locale = getLocale(),
): {
  title?: string
  content?: string
  topics: string[]
  envs: string[]
  realms: string[]
  projects: string[]
  runtimes: string[]
  isPinned: boolean
  disclosure?: string
  validTo?: string
  platform?: string
  json: boolean
} {
  const tr = tFor(locale)
  let positionalTitle: string | undefined
  let flagTitle: string | undefined
  let content: string | undefined
  const topics: string[] = []
  const envs: string[] = []
  const realms: string[] = []
  const projects: string[] = []
  const runtimes: string[] = []
  let isPinned = false
  let disclosure: string | undefined
  let validTo: string | undefined
  let platform: string | undefined
  let json = false
  let endOfFlags = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!endOfFlags && arg === '--') {
      endOfFlags = true
      continue
    }
    if (!endOfFlags && arg === '--json') json = true
    else if (!endOfFlags && arg === '--pinned') isPinned = true
    else if (
      !endOfFlags &&
      (arg === '--title' ||
        arg === '--content' ||
        arg === '--topic' ||
        arg === '--env' ||
        arg === '--realm' ||
        arg === '--project' ||
        arg === '--runtime' ||
        arg === '--disclosure' ||
        arg === '--valid-to' ||
        arg === '--platform')
    ) {
      const val = argv[++i]
      if (val === undefined)
        throw new UsageError(tr('commands.memory.missingFlagValue', { flag: arg }))
      if (arg === '--title') flagTitle = val
      else if (arg === '--content') content = val
      else if (arg === '--topic') parseTopicInput(val, topics, false, locale)
      else if (arg === '--env') parseSceneListInput(val, '--env', envs, false, locale)
      else if (arg === '--realm') parseSceneListInput(val, '--realm', realms, false, locale)
      else if (arg === '--project') parseSceneListInput(val, '--project', projects, false, locale)
      else if (arg === '--runtime') parseSceneListInput(val, '--runtime', runtimes, false, locale)
      else if (arg === '--disclosure') disclosure = val
      else if (arg === '--valid-to') validTo = parseValidTo(val, false, locale)
      else platform = val
    } else if (!endOfFlags && arg.startsWith('-')) {
      throw unknownFlagError(arg, locale)
    } else if (positionalTitle !== undefined) {
      throw new UsageError(tr('commands.memory.add.tooManyTitles'))
    } else {
      positionalTitle = arg
    }
  }
  if (positionalTitle !== undefined && flagTitle !== undefined) {
    throw new UsageError(tr('commands.memory.add.duplicateTitle'))
  }
  return {
    title: flagTitle ?? positionalTitle,
    content,
    topics,
    envs,
    realms,
    projects,
    runtimes,
    isPinned,
    disclosure,
    validTo,
    platform,
    json,
  }
}

async function readPipedStdin(stdin: Reader, locale: Locale): Promise<string> {
  const tr = tFor(locale)
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of stdin) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk
    total += buf.length
    if (total > STDIN_MAX_BYTES) {
      throw new KiokuFailure(tr('commands.memory.stdinTooLarge', { kb: STDIN_MAX_BYTES / 1024 }))
    }
    chunks.push(buf)
  }
  return Buffer.concat(chunks).toString('utf8')
}

// 拆分带单双引号的编辑器命令行，保留带空格的可执行文件路径（如 macOS .app）
export function parseEditorCommand(raw: string): string[] {
  const tokens: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  let inToken = false
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < raw.length) {
        const next = raw[i + 1]
        if (next === '"' || next === '\\') {
          current += next
          i++
          continue
        }
      }
      if (ch === quote) quote = null
      else current += ch
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      inToken = true
    } else if (/\s/.test(ch)) {
      if (inToken) {
        tokens.push(current)
        current = ''
        inToken = false
      }
    } else {
      current += ch
      inToken = true
    }
  }
  if (inToken) tokens.push(current)
  return tokens
}

async function editInTempEditor(
  env: Env,
  initial = '',
  locale: Locale = getLocale(),
): Promise<string | null> {
  const tr = tFor(locale)
  const editorRaw = (env.VISUAL || env.EDITOR || '').trim()
  if (!editorRaw) return null
  const parts = parseEditorCommand(editorRaw)
  if (!parts.length) return null
  const dir = await mkdtemp(join(tmpdir(), 'kioku-edit-'))
  const file = join(dir, 'memory.md')
  try {
    await writeFile(file, initial, { encoding: 'utf8', mode: 0o600 })
    const run = launch(parts[0], [...parts.slice(1), file], env)
    if (!run)
      throw new KiokuFailure(tr('commands.memory.editorLaunchFailed', { editor: plain(parts[0]) }))
    const res = spawnSync(run.file, run.args, { stdio: 'inherit', env, ...run.options })
    if (res.error || res.status !== 0) {
      throw new KiokuFailure(tr('commands.memory.editorNonZeroExit'))
    }
    return await readFile(file, 'utf8')
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

export async function addCommand(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    stdin = process.stdin,
  }: { env?: Env; out?: Writer & { isTTY?: boolean; columns?: number }; stdin?: Reader } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const options = parseAddArgs(argv, locale)
  const { config } = await resolveIdentity({ platform: options.platform, env, stdin, out })
  const interactive = !options.json && isInteractiveTty(stdin, out)

  let title = options.title?.trim() || undefined
  if (title === undefined && interactive) {
    const ui = await loadPrompts({ input: stdin, output: out, env })
    if (ui) {
      const entered = await ui.text({
        message: tr('commands.memory.add.promptTitle'),
        placeholder: tr('commands.memory.add.promptTitlePlaceholder'),
      })
      if (isCancel(entered)) return 0
      title = String(entered).trim() || undefined
    }
  }

  let content = options.content
  if (content === undefined) {
    if (!stdin.isTTY) {
      content = await readPipedStdin(stdin, locale)
    } else if (interactive) {
      const fromEditor = await editInTempEditor(env, '', locale)
      if (fromEditor !== null) {
        if (!fromEditor.trim()) {
          out.write(`${tr('commands.memory.add.cancelled')}\n`)
          return 0
        }
        content = fromEditor
      } else {
        const ui = await loadPrompts({ input: stdin, output: out, env })
        if (!ui) throw new UsageError(tr('commands.memory.add.missingContentFlag'))
        const entered = await ui.text({
          message: tr('commands.memory.add.promptContent'),
          validate: (v) =>
            v.trim() ? undefined : tr('commands.memory.add.emptyContentValidation'),
        })
        if (isCancel(entered)) return 0
        content = String(entered)
      }
    }
  }

  if (!content || !content.trim()) {
    throw new UsageError(tr('commands.memory.add.emptyContent'))
  }

  const toolArgs: Record<string, unknown> = {
    content,
    ...(title !== undefined ? { title } : {}),
    ...(options.topics.length ? { topics: options.topics } : {}),
    ...(options.envs.length ? { envs: options.envs } : {}),
    ...(options.realms.length ? { realms: options.realms } : {}),
    ...(options.projects.length ? { projects: options.projects } : {}),
    ...(options.runtimes.length ? { runtimes: options.runtimes } : {}),
    ...(options.isPinned ? { is_pinned: true } : {}),
    ...(options.disclosure !== undefined ? { disclosure: options.disclosure } : {}),
    ...(options.validTo !== undefined ? { valid_to: options.validTo } : {}),
  }

  const { text, structured } = await requireMemoryTool<EntryDetailData>(
    config,
    'kioku_create',
    toolArgs,
    locale,
  )

  if (options.json) {
    out.write(`${JSON.stringify(structured ?? { text }, null, 2)}\n`)
    return 0
  }

  const theme = createTheme({ stream: out, env })
  const created = structured?.entry
  const label = plain(created?.title ?? title ?? created?.shortId ?? '')
  const msg = created?.shortId
    ? tr('commands.memory.add.createdWithId', { label, shortId: plain(created.shortId) })
    : tr('commands.memory.add.created', { label })
  out.write(`${theme.ok('✓')} ${msg}\n`)
  return 0
}

export function getEditUsage(locale: Locale = getLocale()): string {
  return t('commands.memory.edit.usage', undefined, locale)
}

export const EDIT_USAGE = getEditUsage('zh-CN')

export function parseEditArgs(
  argv: string[],
  locale: Locale = getLocale(),
): {
  id: string
  title?: string
  content?: string
  fromStdin: boolean
  patches: EditPatchSpec[]
  changeSummary?: string
  topics?: string[]
  envs?: string[]
  realms?: string[]
  projects?: string[]
  runtimes?: string[]
  isPinned?: boolean
  bootMode?: BootMode
  disclosure?: string | null
  validTo?: string | null
  expectedVersion?: number
  platform?: string
  json: boolean
} {
  const tr = tFor(locale)
  let id: string | undefined
  let title: string | undefined
  let content: string | undefined
  let fromStdin = false
  const patches: EditPatchSpec[] = []
  let changeSummary: string | undefined
  let topics: string[] | undefined
  let envs: string[] | undefined
  let realms: string[] | undefined
  let projects: string[] | undefined
  let runtimes: string[] | undefined
  let isPinned: boolean | undefined
  let bootMode: BootMode | undefined
  let disclosure: string | null | undefined
  let validTo: string | null | undefined
  let expectedVersion: number | undefined
  let platform: string | undefined
  let json = false
  let endOfFlags = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!endOfFlags && arg === '--') {
      endOfFlags = true
      continue
    }
    if (!endOfFlags && arg === '--json') json = true
    else if (!endOfFlags && arg === '--stdin') fromStdin = true
    else if (!endOfFlags && (arg === '--pinned' || arg === '--pin')) {
      if (isPinned === false) throw new UsageError(tr('commands.memory.edit.pinnedConflict'))
      if (bootMode !== undefined) {
        throw new UsageError(tr('commands.memory.edit.bootModePinnedConflict'))
      }
      isPinned = true
    } else if (!endOfFlags && (arg === '--unpinned' || arg === '--unpin')) {
      if (isPinned === true) throw new UsageError(tr('commands.memory.edit.pinnedConflict'))
      if (bootMode !== undefined) {
        throw new UsageError(tr('commands.memory.edit.bootModePinnedConflict'))
      }
      isPinned = false
    } else if (!endOfFlags && (arg === '--boot-mode' || arg.startsWith('--boot-mode='))) {
      if (isPinned !== undefined) {
        throw new UsageError(tr('commands.memory.edit.bootModePinnedConflict'))
      }
      const [val, next] = readInlineOrNextValue(argv, i, '--boot-mode')
      i = next
      if (val === undefined || !val.trim()) {
        throw new UsageError(tr('commands.memory.missingFlagValue', { flag: '--boot-mode' }))
      }
      bootMode = parseBootModeValue(val, locale)
    } else if (!endOfFlags && arg.startsWith('--replace=')) {
      throw new UsageError(tr('commands.memory.edit.missingReplaceArgs'))
    } else if (!endOfFlags && arg === '--replace') {
      const oldText = argv[i + 1]
      const newText = argv[i + 2]
      if (oldText === undefined || newText === undefined) {
        throw new UsageError(tr('commands.memory.edit.missingReplaceArgs'))
      }
      i += 2
      if (!oldText.trim()) throw new UsageError(tr('commands.memory.edit.emptyReplaceOld'))
      if (newText !== '' && !newText.trim()) {
        throw new UsageError(tr('commands.memory.edit.whitespaceReplaceNew'))
      }
      patches.push({ kind: 'replace', old_text: oldText, new_text: newText })
    } else if (!endOfFlags && (arg === '--delete-text' || arg.startsWith('--delete-text='))) {
      const [val, next] = readInlineOrNextValue(argv, i, '--delete-text')
      i = next
      if (val === undefined) throw new UsageError(tr('commands.memory.edit.missingDeleteText'))
      if (!val.trim()) throw new UsageError(tr('commands.memory.edit.emptyDeleteText'))
      patches.push({ kind: 'replace', old_text: val, new_text: '' })
    } else if (!endOfFlags && arg.startsWith('--insert-under=')) {
      throw new UsageError(tr('commands.memory.edit.missingInsertUnderArgs'))
    } else if (!endOfFlags && arg === '--insert-under') {
      const heading = argv[i + 1]
      const text = argv[i + 2]
      if (heading === undefined || text === undefined) {
        throw new UsageError(tr('commands.memory.edit.missingInsertUnderArgs'))
      }
      i += 2
      const cleanHeading = heading.trim()
      if (!cleanHeading || cleanHeading.length > HEADING_MAX) {
        throw new UsageError(tr('commands.memory.edit.emptyInsertUnderHeading'))
      }
      if (!text.trim()) throw new UsageError(tr('commands.memory.edit.emptyInsertUnderText'))
      patches.push({ kind: 'insert_under_heading', heading: cleanHeading, text })
    } else if (!endOfFlags && (arg === '--append' || arg.startsWith('--append='))) {
      const [val, next] = readInlineOrNextValue(argv, i, '--append')
      i = next
      if (val === undefined) throw new UsageError(tr('commands.memory.edit.missingAppendText'))
      if (!val.trim()) throw new UsageError(tr('commands.memory.edit.emptyAppendText'))
      patches.push({ kind: 'append', text: val })
    } else if (!endOfFlags && (arg === '--change-summary' || arg.startsWith('--change-summary='))) {
      const [val, next] = readInlineOrNextValue(argv, i, '--change-summary')
      i = next
      if (val === undefined) {
        throw new UsageError(tr('commands.memory.missingFlagValue', { flag: '--change-summary' }))
      }
      changeSummary = parseChangeSummaryValue(val, locale)
    } else if (
      !endOfFlags &&
      (arg === '--title' ||
        arg === '--content' ||
        arg === '--topic' ||
        arg === '--env' ||
        arg === '--realm' ||
        arg === '--project' ||
        arg === '--runtime' ||
        arg === '--disclosure' ||
        arg === '--valid-to' ||
        arg === '--expected-version' ||
        arg === '--platform')
    ) {
      const val = argv[++i]
      if (val === undefined)
        throw new UsageError(tr('commands.memory.missingFlagValue', { flag: arg }))
      if (arg === '--title') title = val
      else if (arg === '--content') content = val
      else if (arg === '--topic') {
        topics ??= []
        parseTopicInput(val, topics, true, locale)
      } else if (arg === '--env') {
        envs ??= []
        parseSceneListInput(val, '--env', envs, true, locale)
      } else if (arg === '--realm') {
        realms ??= []
        parseSceneListInput(val, '--realm', realms, true, locale)
      } else if (arg === '--project') {
        projects ??= []
        parseSceneListInput(val, '--project', projects, true, locale)
      } else if (arg === '--runtime') {
        runtimes ??= []
        parseSceneListInput(val, '--runtime', runtimes, true, locale)
      } else if (arg === '--disclosure') {
        const clean = val.trim()
        disclosure = isClearToken(clean, true) ? null : clean
      } else if (arg === '--valid-to') validTo = parseValidTo(val, true, locale)
      else if (arg === '--expected-version') expectedVersion = parseVersion(val, locale)
      else platform = val
    } else if (!endOfFlags && arg.startsWith('-')) {
      throw unknownFlagError(arg, locale)
    } else if (id !== undefined) {
      throw new UsageError(tr('commands.memory.tooManyIds'))
    } else {
      id = arg
    }
  }

  if (!id) throw new UsageError(tr('commands.memory.missingId'))
  if (content !== undefined && fromStdin) {
    throw new UsageError(tr('commands.memory.edit.contentStdinConflict'))
  }
  if (patches.length > 0 && (content !== undefined || fromStdin)) {
    throw new UsageError(tr('commands.memory.edit.contentPatchConflict'))
  }
  if (patches.length > EDIT_PATCHES_MAX) {
    throw new UsageError(tr('commands.memory.edit.tooManyPatches', { max: EDIT_PATCHES_MAX }))
  }
  return {
    id,
    title,
    content,
    fromStdin,
    patches,
    changeSummary,
    topics,
    envs,
    realms,
    projects,
    runtimes,
    isPinned,
    bootMode,
    disclosure,
    validTo,
    expectedVersion,
    platform,
    json,
  }
}

export async function editCommand(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    stdin = process.stdin,
  }: { env?: Env; out?: Writer & { isTTY?: boolean; columns?: number }; stdin?: Reader } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const options = parseEditArgs(argv, locale)
  const { config } = await resolveIdentity({ platform: options.platform, env, stdin, out })
  const interactive = !options.json && isInteractiveTty(stdin, out)

  let content = options.content
  if (options.fromStdin) {
    if (stdin.isTTY) throw new UsageError(tr('commands.memory.edit.stdinRequiresPipe'))
    content = await readPipedStdin(stdin, locale)
  }

  const hasFields =
    options.title !== undefined ||
    content !== undefined ||
    options.patches.length > 0 ||
    options.topics !== undefined ||
    options.envs !== undefined ||
    options.realms !== undefined ||
    options.projects !== undefined ||
    options.runtimes !== undefined ||
    options.isPinned !== undefined ||
    options.bootMode !== undefined ||
    options.disclosure !== undefined ||
    options.validTo !== undefined

  if (!hasFields && interactive) {
    const fromEditor = await editInTempEditor(env, '', locale)
    if (fromEditor !== null) {
      if (!fromEditor.trim()) {
        out.write(`${tr('commands.memory.edit.cancelled')}\n`)
        return 0
      }
      content = fromEditor
    }
  }

  const toolArgs: Record<string, unknown> = {
    id: options.id,
    ...(options.expectedVersion !== undefined ? { expected_version: options.expectedVersion } : {}),
    ...(options.title !== undefined ? { title: options.title } : {}),
    ...(content !== undefined ? { content } : {}),
    ...(options.patches.length === 1 ? { patch: options.patches[0] } : {}),
    ...(options.patches.length > 1 ? { patches: options.patches } : {}),
    ...(options.changeSummary !== undefined ? { change_summary: options.changeSummary } : {}),
    ...(options.topics !== undefined ? { topics: options.topics } : {}),
    ...(options.envs !== undefined ? { envs: options.envs } : {}),
    ...(options.realms !== undefined ? { realms: options.realms } : {}),
    ...(options.projects !== undefined ? { projects: options.projects } : {}),
    ...(options.runtimes !== undefined ? { runtimes: options.runtimes } : {}),
    ...(options.bootMode !== undefined ? { boot_mode: options.bootMode } : {}),
    ...(options.isPinned !== undefined ? { is_pinned: options.isPinned } : {}),
    ...(options.disclosure !== undefined ? { disclosure: options.disclosure } : {}),
    ...(options.validTo !== undefined ? { valid_to: options.validTo } : {}),
  }

  if (
    toolArgs.title === undefined &&
    toolArgs.content === undefined &&
    toolArgs.patch === undefined &&
    toolArgs.patches === undefined &&
    toolArgs.topics === undefined &&
    toolArgs.envs === undefined &&
    toolArgs.realms === undefined &&
    toolArgs.projects === undefined &&
    toolArgs.runtimes === undefined &&
    toolArgs.boot_mode === undefined &&
    toolArgs.is_pinned === undefined &&
    toolArgs.disclosure === undefined &&
    toolArgs.valid_to === undefined
  ) {
    throw new UsageError(tr('commands.memory.edit.noFields'))
  }

  const { text, structured } = await requireMemoryTool<EntryDetailData>(
    config,
    'kioku_update',
    toolArgs,
    locale,
  )

  if (options.json) {
    out.write(`${JSON.stringify(structured ?? { text }, null, 2)}\n`)
    return 0
  }

  const theme = createTheme({ stream: out, env })
  const updated = structured?.entry
  const label = plain(updated?.title ?? updated?.shortId ?? options.id)
  const verNote = typeof updated?.version === 'number' ? ` · v${updated.version}` : ''
  const msg = updated?.shortId
    ? tr('commands.memory.edit.updatedWithId', {
        label,
        shortId: plain(updated.shortId),
        verNote,
      })
    : tr('commands.memory.edit.updated', { label })
  out.write(`${theme.ok('✓')} ${msg}\n`)
  return 0
}

export function getDeleteUsage(locale: Locale = getLocale()): string {
  return t('commands.memory.delete.usage', undefined, locale)
}

export const DELETE_USAGE = getDeleteUsage('zh-CN')

export function parseDeleteArgs(
  argv: string[],
  locale: Locale = getLocale(),
): {
  id: string
  expectedVersion?: number
  yes: boolean
  platform?: string
  json: boolean
} {
  const tr = tFor(locale)
  let id: string | undefined
  let expectedVersion: number | undefined
  let yes = false
  let platform: string | undefined
  let json = false
  let endOfFlags = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!endOfFlags && arg === '--') {
      endOfFlags = true
      continue
    }
    if (!endOfFlags && arg === '--json') json = true
    else if (!endOfFlags && (arg === '--yes' || arg === '-y')) yes = true
    else if (!endOfFlags && arg === '--expected-version') {
      const val = argv[++i]
      if (!val) throw new UsageError(tr('commands.memory.delete.missingExpectedVersion'))
      expectedVersion = parseVersion(val, locale)
    } else if (!endOfFlags && arg === '--platform') {
      const val = argv[++i]
      if (!val) throw new UsageError(tr('commands.common.missingPlatformFlag'))
      platform = val
    } else if (!endOfFlags && arg.startsWith('-')) {
      throw unknownFlagError(arg, locale)
    } else if (id !== undefined) {
      throw new UsageError(tr('commands.memory.tooManyIds'))
    } else {
      id = arg
    }
  }
  if (!id) throw new UsageError(tr('commands.memory.missingId'))
  return { id, expectedVersion, yes, platform, json }
}

export async function deleteCommand(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    stdin = process.stdin,
  }: { env?: Env; out?: Writer & { isTTY?: boolean; columns?: number }; stdin?: Reader } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const options = parseDeleteArgs(argv, locale)
  const { config } = await resolveIdentity({ platform: options.platform, env, stdin, out })
  const interactive = !options.json && isInteractiveTty(stdin, out)

  if (!options.yes && !options.json) {
    if (!interactive) {
      throw new KiokuFailure(tr('commands.memory.delete.nonInteractiveRequiresYes'))
    }
    const ui = await loadPrompts({ input: stdin, output: out, env })
    if (!ui) throw new KiokuFailure(tr('commands.memory.delete.noPromptsRequiresYes'))
    const ok = await ui.confirm({
      message: tr('commands.memory.delete.confirmPrompt', { id: plain(options.id) }),
      initialValue: false,
    })
    if (isCancel(ok) || ok !== true) {
      out.write(`${tr('commands.memory.delete.cancelled')}\n`)
      return 0
    }
  }

  const toolArgs: Record<string, unknown> = {
    id: options.id,
    ...(options.expectedVersion !== undefined ? { expected_version: options.expectedVersion } : {}),
  }
  const { structured } = await requireMemoryTool<DeleteResultData>(
    config,
    'kioku_delete',
    toolArgs,
    locale,
  )

  if (options.json) {
    out.write(`${JSON.stringify(structured ?? { deleted: true, id: options.id }, null, 2)}\n`)
    return 0
  }

  const theme = createTheme({ stream: out, env })
  out.write(`${theme.ok('✓')} ${tr('commands.memory.delete.deleted', { id: plain(options.id) })}\n`)
  const affected = Array.isArray(structured?.affectedBacklinks)
    ? structured.affectedBacklinks.filter((item): item is AffectedBacklinkData =>
        Boolean(item && typeof item === 'object' && typeof item.shortId === 'string'),
      )
    : []
  if (affected.length) {
    out.write(
      `${theme.warn('!')} ${tr('commands.memory.delete.affectedBacklinksHeader', { count: affected.length })}\n`,
    )
    for (const item of affected.slice(0, MAX_DELETE_BACKLINKS_LISTED)) {
      const title = typeof item.title === 'string' ? plain(item.title) : ''
      const suffix = title ? `  ${title}` : ''
      out.write(`  - ${plain(item.shortId)}${suffix}\n`)
    }
    const hidden = affected.length - MAX_DELETE_BACKLINKS_LISTED
    if (hidden > 0) {
      out.write(
        `  ${theme.muted(tr('commands.memory.delete.affectedBacklinksMore', { count: hidden }))}\n`,
      )
    }
  }
  return 0
}

export function getBootUsage(locale: Locale = getLocale()): string {
  return t('commands.memory.boot.usage', undefined, locale)
}

export const BOOT_USAGE = getBootUsage('zh-CN')

export function parseBootArgs(
  argv: string[],
  locale: Locale = getLocale(),
): {
  project?: string
  env?: string
  realm?: string
  runtime?: string
  deviceKey?: string
  budget?: number
  episodeLimit?: number
  platform?: string
  json: boolean
} {
  const tr = tFor(locale)
  let project: string | undefined
  let envTag: string | undefined
  let realm: string | undefined
  let runtime: string | undefined
  let deviceKey: string | undefined
  let budget: number | undefined
  let episodeLimit: number | undefined
  let platform: string | undefined
  let json = false
  let endOfFlags = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!endOfFlags && arg === '--') {
      endOfFlags = true
      continue
    }
    if (!endOfFlags && arg === '--json') json = true
    else if (!endOfFlags && (arg === '--project' || arg.startsWith('--project='))) {
      const [val, next] = readInlineOrNextValue(argv, i, '--project')
      i = next
      if (!val) throw new UsageError(tr('commands.memory.search.missingProject'))
      project = validateSceneTag(val, '--project', locale)
    } else if (!endOfFlags && (arg === '--env' || arg.startsWith('--env='))) {
      const [val, next] = readInlineOrNextValue(argv, i, '--env')
      i = next
      if (!val) throw new UsageError(tr('commands.memory.search.missingEnv'))
      envTag = validateSceneTag(val, '--env', locale)
    } else if (!endOfFlags && (arg === '--realm' || arg.startsWith('--realm='))) {
      const [val, next] = readInlineOrNextValue(argv, i, '--realm')
      i = next
      if (!val) throw new UsageError(tr('commands.memory.search.missingRealm'))
      realm = validateSceneTag(val, '--realm', locale)
    } else if (!endOfFlags && (arg === '--runtime' || arg.startsWith('--runtime='))) {
      const [val, next] = readInlineOrNextValue(argv, i, '--runtime')
      i = next
      if (!val) throw new UsageError(tr('commands.memory.search.missingRuntime'))
      runtime = validateSceneTag(val, '--runtime', locale)
    } else if (!endOfFlags && (arg === '--device-key' || arg.startsWith('--device-key='))) {
      const [val, next] = readInlineOrNextValue(argv, i, '--device-key')
      i = next
      if (val === undefined) throw new UsageError(tr('commands.memory.boot.missingDeviceKey'))
      deviceKey = parseDeviceKeyValue(val, locale)
    } else if (!endOfFlags && (arg === '--budget' || arg.startsWith('--budget='))) {
      const [raw, next] = readInlineOrNextValue(argv, i, '--budget')
      i = next
      if (!raw) throw new UsageError(tr('commands.memory.boot.missingBudget'))
      budget = parseBoundedInt(
        raw,
        BOOT_BUDGET_MIN,
        BOOT_BUDGET_MAX,
        tr('commands.memory.boot.invalidBudget', {
          min: BOOT_BUDGET_MIN,
          max: BOOT_BUDGET_MAX,
        }),
      )
    } else if (!endOfFlags && (arg === '--episode-limit' || arg.startsWith('--episode-limit='))) {
      const [raw, next] = readInlineOrNextValue(argv, i, '--episode-limit')
      i = next
      if (!raw) throw new UsageError(tr('commands.memory.boot.missingEpisodeLimit'))
      episodeLimit = parseBoundedInt(
        raw,
        BOOT_EPISODE_LIMIT_MIN,
        BOOT_EPISODE_LIMIT_MAX,
        tr('commands.memory.boot.invalidEpisodeLimit', {
          min: BOOT_EPISODE_LIMIT_MIN,
          max: BOOT_EPISODE_LIMIT_MAX,
        }),
      )
    } else if (!endOfFlags && (arg === '--platform' || arg.startsWith('--platform='))) {
      const [val, next] = readInlineOrNextValue(argv, i, '--platform')
      i = next
      if (!val) throw new UsageError(tr('commands.common.missingPlatformFlag'))
      platform = val
    } else if (!endOfFlags && arg.startsWith('-')) {
      throw unknownFlagError(arg, locale)
    } else {
      throw new UsageError(tr('commands.memory.boot.extraArg', { arg: redactArgToken(arg) }))
    }
  }
  return {
    project,
    env: envTag,
    realm,
    runtime,
    deviceKey,
    budget,
    episodeLimit,
    platform,
    json,
  }
}

export async function bootCommand(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    stdin = process.stdin,
  }: { env?: Env; out?: Writer & { isTTY?: boolean; columns?: number }; stdin?: Reader } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const options = parseBootArgs(argv, locale)
  const { config } = await resolveIdentity({ platform: options.platform, env, stdin, out })

  const params = new URLSearchParams()
  if (options.project) params.set('project', options.project)
  if (options.env) params.set('env', options.env)
  if (options.realm) params.set('realm', options.realm)
  if (options.runtime) params.set('runtime', options.runtime)
  if (options.deviceKey) params.set('deviceKey', options.deviceKey)
  if (options.budget !== undefined) params.set('budget', String(options.budget))
  if (options.episodeLimit !== undefined) params.set('episodeLimit', String(options.episodeLimit))
  const qs = params.toString()
  const query = qs ? `?${qs}` : ''
  const { status, data } = await memoryRequest(config, 'GET', `/v1/boot${query}`, undefined, locale)
  if (status !== 200 || !data) throwForStatus(status, data, config.key, locale)

  if (options.json) {
    out.write(`${JSON.stringify(data, null, 2)}\n`)
    return 0
  }

  const boot = data as Partial<BootResponseData>
  const entries = Array.isArray(boot.entries) ? boot.entries : []
  const episodes = Array.isArray(boot.episodes) ? boot.episodes : []
  const omitted = Array.isArray(boot.omitted) ? boot.omitted : []
  const omittedItems = Array.isArray(boot.omittedItems) ? boot.omittedItems : []
  const linkedTitles =
    boot.linkedTitles && typeof boot.linkedTitles === 'object' && !Array.isArray(boot.linkedTitles)
      ? Object.entries(boot.linkedTitles).filter(
          (pair): pair is [string, string] =>
            typeof pair[0] === 'string' &&
            Boolean(pair[0].trim()) &&
            typeof pair[1] === 'string' &&
            Boolean(pair[1].trim()),
        )
      : []
  const isCatalogItem = (item: BootOmittedItemData) =>
    item.reason === 'index' || (!item.reason && item.bootMode === 'index')
  const catalogItems = omittedItems.filter(isCatalogItem)
  const overflowItems = omittedItems.filter((item) => !isCatalogItem(item))
  const overflowCount = overflowItems.length || (!omittedItems.length ? omitted.length : 0)
  const theme = createTheme({ stream: out, env })
  const width = boxWidthFor(out)
  const indentWrapWidth = Math.max(20, width - 6)

  if (
    !entries.length &&
    !episodes.length &&
    !omittedItems.length &&
    !omitted.length &&
    !linkedTitles.length
  ) {
    const emptyBox = renderBox({
      title: tr('commands.memory.boot.emptyBoxTitle'),
      width,
      theme,
      sections: [{ lines: [theme.muted(tr('commands.memory.boot.emptyBody'))] }],
    })
    out.write(`${emptyBox}\n`)
    return 0
  }

  const sections: Array<{ title?: string; lines: string[] }> = []

  if (entries.length) {
    const entryLines: string[] = []
    entries.forEach((entry, idx) => {
      if (idx > 0) entryLines.push('')
      entryLines.push(
        `${theme.bold(plain(entry.title))}  ${theme.muted(`${kindLabel(entry.kind, locale)} · ${plain(entry.shortId)}`)}`,
      )
      const scene = formatSceneInline(entry, locale)
      if (scene) {
        entryLines.push(
          ...wrapWidth(tr('commands.memory.search.sceneLine', { scene }), indentWrapWidth).map(
            (l) => `  ${theme.muted(l)}`,
          ),
        )
      }
      entryLines.push(...wrapWidth(sanitizeBody(entry.content), width - 4))
    })
    sections.push({
      title: tr('commands.memory.boot.sectionPinned', { count: entries.length }),
      lines: entryLines,
    })
  }

  if (catalogItems.length) {
    const catalogLines: string[] = []
    catalogItems.forEach((item) => {
      catalogLines.push(`${theme.bold(plain(item.title))}  ${theme.muted(plain(item.shortId))}`)
      const scene = formatSceneInline(item, locale)
      if (scene) {
        catalogLines.push(
          ...wrapWidth(tr('commands.memory.search.sceneLine', { scene }), indentWrapWidth).map(
            (l) => `  ${theme.muted(l)}`,
          ),
        )
      }
      const note = plain(stripAnsi(item.summary ?? '')) || plain(stripAnsi(item.disclosure ?? ''))
      if (note) {
        catalogLines.push(...wrapWidth(note, indentWrapWidth).map((l) => `  ${theme.muted(l)}`))
      }
    })
    sections.push({
      title: tr('commands.memory.boot.sectionCatalog', { count: catalogItems.length }),
      lines: catalogLines,
    })
  }

  if (episodes.length) {
    const episodeLines: string[] = []
    episodes.forEach((episode, idx) => {
      if (idx > 0) episodeLines.push('')
      const timeNote = episode.createdAt ? ` · ${plain(episode.createdAt)}` : ''
      episodeLines.push(
        `${theme.bold(plain(episode.title))}  ${theme.muted(`${plain(episode.shortId)}${timeNote}`)}`,
      )
      episodeLines.push(...wrapWidth(sanitizeBody(episode.content), width - 4))
    })
    sections.push({
      title: tr('commands.memory.boot.sectionEpisodes', { count: episodes.length }),
      lines: episodeLines,
    })
  }

  if (overflowItems.length) {
    const overflowLines: string[] = []
    overflowItems.forEach((item) => {
      const reasonText =
        item.reason === 'oversized'
          ? tr('commands.memory.boot.reasonOversized')
          : tr('commands.memory.boot.reasonBudget')
      overflowLines.push(
        `${plain(item.title)}  ${theme.muted(`${plain(item.shortId)} · ${reasonText}`)}`,
      )
      const scene = formatSceneInline(item, locale)
      if (scene) {
        overflowLines.push(
          ...wrapWidth(tr('commands.memory.search.sceneLine', { scene }), indentWrapWidth).map(
            (l) => `  ${theme.muted(l)}`,
          ),
        )
      }
    })
    sections.push({
      title: tr('commands.memory.boot.sectionOverflow', { count: overflowItems.length }),
      lines: overflowLines,
    })
  } else if (!omittedItems.length && omitted.length) {
    sections.push({
      title: tr('commands.memory.boot.sectionOverflow', { count: omitted.length }),
      lines: [theme.muted(omitted.map((id) => plain(id)).join(sep))],
    })
  }

  if (linkedTitles.length) {
    const linkedLines = linkedTitles.map(
      ([shortId, title]) => `${theme.muted(plain(shortId))}  ${plain(title)}`,
    )
    sections.push({
      title: tr('commands.memory.boot.sectionLinkedTitles', { count: linkedTitles.length }),
      lines: linkedLines,
    })
  }

  const boxTitle = entries.length
    ? tr('commands.memory.boot.titlePinned', { count: entries.length })
    : catalogItems.length
      ? tr('commands.memory.boot.titleCatalog', { count: catalogItems.length })
      : episodes.length
        ? tr('commands.memory.boot.titleEpisodes', { count: episodes.length })
        : overflowCount
          ? tr('commands.memory.boot.titleOverflow', { count: overflowCount })
          : linkedTitles.length
            ? tr('commands.memory.boot.titleLinkedTitles', { count: linkedTitles.length })
            : tr('commands.memory.boot.titleDefault')

  const box = renderBox({
    title: boxTitle,
    width,
    theme,
    sections,
  })
  out.write(`${box}\n`)
  return 0
}
