// kioku import：把客户端自带的本地长期记忆迁进 Kioku。先读本地文件出一份计划（每条的标题与场景标签），
// 和 Kioku 里已有的比过之后列出来，确认了才写。按标题去重：
// 已经有、内容一样的跳过；已经有、内容不一样的不覆盖（可能在 Kioku 里改过），要覆盖得明说。
// 本地的文件不删、不改

import { createHash } from 'node:crypto'

import { whoami } from './api.ts'
import { callMemoryTool, type EntryDetailData } from './commands/memory.ts'
import { KiokuFailure, UsageError, plain, shownUrl } from './core.ts'
import { getLocale, resolveCliLocale, tFor, type Locale } from './i18n/index.ts'
import { isInteractiveTty, resolveIdentity } from './identity.ts'
import { platformNames, PLATFORMS } from './platforms.ts'
import { isCancel, loadPrompts } from './prompts.ts'
import {
  getSourceName,
  getUnsupportedSourceReason,
  sourceNames,
  type SourceEntry,
  SOURCES,
  titleWithSuffix,
  UNSUPPORTED_SOURCES,
} from './sources.ts'
import type { Env, Reader, TargetConfig, WhoamiResponse, Writer } from './types.ts'

export function getImportUsage(locale: Locale = getLocale()): string {
  return tFor(locale)('common.import.usage', {
    sources: sourceNames(locale),
    platforms: platformNames(locale),
  })
}

export const IMPORT_USAGE = getImportUsage('zh-CN')

export interface ImportOptions {
  from: string
  path?: string
  platform?: string
  dryRun: boolean
  yes: boolean
  select: boolean
  overwrite: boolean
}

export interface UsableSourceEntry {
  source: string
  title: string
  baseTitle?: string
  projects?: string[]
  runtimes?: string[]
  topics?: string[]
  content: string
  disclosure?: string
}

export interface ComparedEntry extends UsableSourceEntry {
  state: 'new' | 'same' | 'differs' | 'failed'
  reason?: string
  version?: number
  shortId?: string
}

export interface ImportPlan {
  compared: ComparedEntry[]
  skipped: SourceEntry[]
  todo: ComparedEntry[]
  empty: boolean
}

export function parseImportArgs(argv: string[], locale: Locale = getLocale()): ImportOptions {
  const tr = tFor(locale)
  const options: {
    from: string | undefined
    path: string | undefined
    platform: string | undefined
    dryRun: boolean
    yes: boolean
    select: boolean
    overwrite: boolean
  } = {
    from: undefined,
    path: undefined,
    platform: undefined,
    dryRun: false,
    yes: false,
    select: false,
    overwrite: false,
  }
  let endOfFlags = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!endOfFlags && arg === '--') {
      endOfFlags = true
      continue
    }
    if (!endOfFlags && arg === '--dry-run') options.dryRun = true
    else if (!endOfFlags && (arg === '--yes' || arg === '-y')) options.yes = true
    else if (!endOfFlags && arg === '--select') options.select = true
    else if (!endOfFlags && arg === '--overwrite') options.overwrite = true
    else if (!endOfFlags && (arg === '--from' || arg === '--path' || arg === '--platform')) {
      const value = argv[++i]
      if (!value) throw new UsageError(tr('common.install.missingOptionValue', { arg }))
      if (arg === '--from') options.from = value
      else if (arg === '--path') options.path = value
      else options.platform = value
    } else throw new UsageError(tr('common.install.unknownArg', { arg }))
  }
  if (!options.from) throw new UsageError(tr('common.import.missingFrom'))
  if (Object.hasOwn(UNSUPPORTED_SOURCES, options.from)) {
    throw new KiokuFailure(
      getUnsupportedSourceReason(options.from, locale) ?? UNSUPPORTED_SOURCES[options.from],
    )
  }
  if (!Object.hasOwn(SOURCES, options.from)) {
    throw new UsageError(
      tr('common.import.unknownSource', { from: options.from, sources: sourceNames(locale) }),
    )
  }
  if (options.platform !== undefined && !PLATFORMS[options.platform]?.readConfig) {
    throw new UsageError(tr('common.import.invalidPlatform', { platforms: platformNames(locale) }))
  }
  return options as ImportOptions
}

function formatSceneTag(item: Pick<UsableSourceEntry, 'projects' | 'runtimes'>): string {
  const parts: string[] = []
  if (item.projects?.length) parts.push(`project=${item.projects.join(',')}`)
  if (item.runtimes?.length) parts.push(`runtime=${item.runtimes.join(',')}`)
  return parts.length ? ` [${parts.join(' ')}]` : ''
}

function sourceHash6(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 6)
}

function isNotFound(res: {
  isError: boolean
  errorStatus?: number
  errorMessage?: string
}): boolean {
  if (!res.isError) return false
  if (res.errorStatus === 404) return true
  return (
    res.errorStatus === undefined &&
    Boolean(res.errorMessage && /不存在|not found|does not exist/i.test(res.errorMessage))
  )
}

function isDisjointProject(detail: EntryDetailData | null, item: UsableSourceEntry): boolean {
  const itemProjects = item.projects
  const existingProjects = detail?.entry?.projects
  if (!itemProjects?.length || !Array.isArray(existingProjects) || !existingProjects.length) {
    return false
  }
  return !itemProjects.some((p) => existingProjects.includes(p))
}

function hasSameProjects(detail: EntryDetailData | null, item: UsableSourceEntry): boolean {
  const itemProjects = item.projects ?? []
  const existingProjects = detail?.entry?.projects ?? []
  if (!itemProjects.length) return existingProjects.length === 0
  return itemProjects.some((p) => existingProjects.includes(p))
}

function validateImportTarget(who: WhoamiResponse, locale: Locale): void {
  if (!who.key.canWrite) {
    throw new KiokuFailure(tFor(locale)('common.import.readonlyKey'))
  }
}

// 和 Kioku 里现有的比：按标题精确查找（跨项目重名自动转项目后缀，避免顶掉其他项目记忆）；
// new 没有，same 有且正文一样，differs 有但正文不一样
async function compare(
  config: TargetConfig,
  item: UsableSourceEntry,
  locale: Locale,
): Promise<ComparedEntry> {
  let effectiveTitle = item.title
  let res = await callMemoryTool<EntryDetailData>(
    config,
    'kioku_get',
    { id: effectiveTitle },
    locale,
  )

  const proj = item.projects?.[0]
  if (
    proj &&
    !effectiveTitle.endsWith(`（${proj}）`) &&
    ((res.isError && res.errorStatus === 409) ||
      (!res.isError && isDisjointProject(res.structured, item)))
  ) {
    const projTitle = titleWithSuffix(effectiveTitle, `（${proj}）`)
    if (projTitle !== effectiveTitle) {
      effectiveTitle = projTitle
      res = await callMemoryTool<EntryDetailData>(
        config,
        'kioku_get',
        { id: effectiveTitle },
        locale,
      )
    }
  } else if (res.isError && res.errorStatus === 409) {
    const disambiguated = titleWithSuffix(effectiveTitle, `（${sourceHash6(item.source)}）`)
    if (disambiguated !== effectiveTitle) {
      effectiveTitle = disambiguated
      res = await callMemoryTool<EntryDetailData>(
        config,
        'kioku_get',
        { id: effectiveTitle },
        locale,
      )
    }
  } else if (isNotFound(res) && item.baseTitle && item.baseTitle !== effectiveTitle) {
    const baseRes = await callMemoryTool<EntryDetailData>(
      config,
      'kioku_get',
      {
        id: item.baseTitle,
      },
      locale,
    )
    if (!baseRes.isError && hasSameProjects(baseRes.structured, item)) {
      effectiveTitle = item.baseTitle
      res = baseRes
    }
  } else if (
    isNotFound(res) &&
    !item.baseTitle &&
    proj &&
    !effectiveTitle.endsWith(`（${proj}）`)
  ) {
    const suffixedTitle = titleWithSuffix(effectiveTitle, `（${proj}）`)
    if (suffixedTitle !== effectiveTitle) {
      const suffixedRes = await callMemoryTool<EntryDetailData>(
        config,
        'kioku_get',
        {
          id: suffixedTitle,
        },
        locale,
      )
      if (!suffixedRes.isError && hasSameProjects(suffixedRes.structured, item)) {
        effectiveTitle = suffixedTitle
        res = suffixedRes
      }
    }
  }

  if (isNotFound(res)) return { ...item, title: effectiveTitle, state: 'new' }
  if (res.isError) {
    return {
      ...item,
      title: effectiveTitle,
      state: 'failed',
      reason:
        res.errorMessage ||
        (res.errorStatus ? `HTTP ${res.errorStatus}` : tFor(locale)('common.import.readFailed')),
    }
  }
  const existing = res.structured?.entry
  const same = typeof existing?.content === 'string' && existing.content.trim() === item.content
  return {
    ...item,
    title: effectiveTitle,
    state: same ? 'same' : 'differs',
    version: typeof existing?.version === 'number' ? existing.version : undefined,
    shortId: typeof existing?.shortId === 'string' ? existing.shortId : undefined,
  }
}

// 写一条：新建，或者覆盖已有的。返回 { ok } 或 { ok: false, reason }
async function write(
  config: TargetConfig,
  item: ComparedEntry,
  locale: Locale,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const commonArgs: Record<string, unknown> = {
    title: item.title,
    content: item.content,
    ...(item.projects?.length ? { projects: item.projects } : {}),
    ...(item.runtimes?.length ? { runtimes: item.runtimes } : {}),
    ...(item.topics?.length ? { topics: item.topics } : {}),
    ...(item.disclosure ? { disclosure: item.disclosure } : {}),
  }

  let res =
    item.state === 'differs'
      ? await callMemoryTool<EntryDetailData>(
          config,
          'kioku_update',
          {
            id: item.shortId ?? item.title,
            ...commonArgs,
            ...(Number.isInteger(item.version) ? { expected_version: item.version } : {}),
          },
          locale,
        )
      : await callMemoryTool<EntryDetailData>(config, 'kioku_create', commonArgs, locale)

  if (item.state === 'new' && res.isError && res.errorStatus === 409 && !item.projects?.length) {
    const disambiguated = titleWithSuffix(item.title, `（${sourceHash6(item.source)}）`)
    if (disambiguated !== item.title) {
      res = await callMemoryTool<EntryDetailData>(
        config,
        'kioku_create',
        {
          ...commonArgs,
          title: disambiguated,
        },
        locale,
      )
    }
  }
  if (!res.isError) return { ok: true }
  return {
    ok: false,
    reason:
      res.errorMessage ||
      (res.errorStatus ? `HTTP ${res.errorStatus}` : tFor(locale)('common.import.writeFailed')),
  }
}

function importKindText(state: 'new' | 'same' | 'differs', locale: Locale): string {
  const tr = tFor(locale)
  if (state === 'new') return tr('common.import.kind.new')
  if (state === 'same') return tr('common.import.kind.same')
  return tr('common.import.kind.differs')
}

// 问一句是或否；只认 y 开头的回答，不因提前退出关闭 stdin 迭代器
export async function confirm(
  question: string,
  { stdin, out }: { stdin: Reader; out: Writer },
): Promise<boolean> {
  out.write(question)
  if (typeof stdin.on === 'function') {
    return new Promise((resolve) => {
      let line = ''
      let settled = false
      const cleanup = () => {
        if (settled) return
        settled = true
        stdin.off?.('data', onData)
        stdin.off?.('end', onEnd)
        stdin.off?.('error', onError)
        stdin.removeListener?.('data', onData)
        stdin.removeListener?.('end', onEnd)
        stdin.removeListener?.('error', onError)
        stdin.pause?.()
      }
      const finish = (answer: string) => {
        cleanup()
        resolve(/^\s*y/i.test(answer))
      }
      const onData = (chunk: unknown) => {
        line +=
          typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString('utf8')
        if (/[\r\n]/.test(line)) finish(line)
      }
      const onEnd = () => finish(line)
      const onError = () => finish('')
      stdin.resume?.()
      stdin.on?.('data', onData)
      stdin.on?.('end', onEnd)
      stdin.on?.('error', onError)
    })
  }
  for await (const chunk of stdin) {
    return /^\s*y/i.test(chunk.toString('utf8'))
  }
  return false
}

// 本地的这个来源里有几条能迁的记忆（不和 Kioku 比）。来源的目录不在时为 null
export async function countLocal(
  from: string,
  { env, path }: { env: Env; path?: string },
): Promise<number | null> {
  const { found, entries } = await SOURCES[from].read({ env, path })
  return found ? entries.filter((item) => !item.skipped).length : null
}

// 按顺序对每一项做 fn，同时最多 limit 个；结果的顺序和 items 一样
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await fn(items[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

// 和 Kioku 里比时同时发的请求数
const COMPARE_CONCURRENCY = 8

// 计划里尚未迁进 Kioku 的条数。有比对失败的时说不准，pending 为 null，reason 写明几条读取失败
export function pendingOf(
  plan: Pick<ImportPlan, 'compared'>,
  locale: Locale = getLocale(),
): {
  pending: number | null
  reason?: string
} {
  const failed = plan.compared.filter((item) => item.state === 'failed').length
  if (failed)
    return {
      pending: null,
      reason: tFor(locale)('common.import.pendingReadFailed', { count: failed }),
    }
  return { pending: plan.compared.filter((item) => item.state === 'new').length }
}

// 读本地的记忆、和 Kioku 里的比过，列出计划：每条的标题与场景标签。
// 返回 { compared, skipped, todo }；没有可以迁的时 todo 是空的、empty 为真
export async function planImport(
  config: TargetConfig,
  { from, path, overwrite = false }: { from: string; path?: string; overwrite?: boolean },
  { env, out }: { env: Env; out: Writer },
): Promise<ImportPlan> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const source = SOURCES[from]
  const sourceName = getSourceName(from, locale)
  const who = await whoami(config, locale)
  validateImportTarget(who, locale)
  out.write(
    `${tr('common.import.headerTarget', {
      url: shownUrl(config.url),
      account: plain(who.accountName),
      keyName: plain(who.key.name),
      prefix: plain(who.key.prefix),
    })}\n`,
  )

  const { root, found, entries } = await source.read({ env, path })
  if (!found) {
    throw new KiokuFailure(
      tr('common.import.sourceNotFound', { name: sourceName, root: plain(root) }),
    )
  }
  out.write(`${tr('common.import.sourceHeader', { name: sourceName, root: plain(root) })}\n`)
  if (!entries.length) {
    out.write(`${tr('common.import.noMemories')}\n`)
    return { compared: [], skipped: [], todo: [], empty: true }
  }

  // 两条标题一样的只留第一条，避免与服务端同名冲突
  const seen = new Set<string>()
  const usable: UsableSourceEntry[] = []
  const skipped: SourceEntry[] = []
  for (const item of entries) {
    if (item.skipped) skipped.push(item)
    else if (seen.has(item.title!)) {
      skipped.push({
        ...item,
        skipped: tr('common.import.duplicateTitle', { title: item.title! }),
      })
    } else {
      seen.add(item.title!)
      usable.push(item as UsableSourceEntry)
    }
  }
  // 一条一个请求：有界并发，几百条也不至于等太久
  const compared = await mapLimit(usable, COMPARE_CONCURRENCY, (item) =>
    compare(config, item, locale),
  )

  out.write('\n')
  for (const item of compared) {
    const kind =
      item.state === 'failed'
        ? tr('common.import.readFailedKind', { reason: item.reason ?? '' })
        : importKindText(item.state, locale)
    const idNote = item.shortId ? `（${plain(item.shortId)}）` : ''
    out.write(
      `${kind}  ${plain(item.title)}${idNote}${formatSceneTag(item)}\n    ← ${plain(item.source)}\n`,
    )
  }
  for (const item of skipped) {
    out.write(
      `${tr('common.import.skippedItem', { source: plain(item.source), reason: item.skipped ?? '' })}\n`,
    )
  }

  const count = (state: ComparedEntry['state']) =>
    compared.filter((item) => item.state === state).length
  const todo = compared.filter(
    (item) => item.state === 'new' || (item.state === 'differs' && overwrite),
  )
  out.write(
    `\n${tr('common.import.summary', {
      created: count('new'),
      same: count('same'),
      differs: count('differs'),
      overwriteNote: overwrite
        ? tr('common.import.overwriteNote')
        : tr('common.import.skipOverwriteNote'),
      skipped: skipped.length,
    })}\n`,
  )
  return { compared, skipped, todo, empty: false }
}

// 按计划写入，返回退出码：有没写成的、读取失败的为 1
export async function writeImport(
  config: TargetConfig,
  { compared, todo }: Pick<ImportPlan, 'compared' | 'todo'>,
  { out, env, locale: explicitLocale }: { out: Writer; env?: Env; locale?: Locale },
): Promise<number> {
  const locale = explicitLocale ?? (env ? resolveCliLocale(env) : getLocale())
  const tr = tFor(locale)
  let written = 0
  const failed: Array<{ item: ComparedEntry; reason: string }> = []
  // 连不上、超时这类不是某一条的问题：停下来，把已经写了多少、还剩多少说清楚，不让它跳出整个命令
  let stopped: { reason: string; left: number } | null = null
  for (const [index, item] of todo.entries()) {
    let result: Awaited<ReturnType<typeof write>>
    try {
      result = await write(config, item, locale)
    } catch (err) {
      if (!(err instanceof KiokuFailure)) throw err
      stopped = { reason: err.message, left: todo.length - index }
      break
    }
    if (result.ok) written++
    else failed.push({ item, ...result })
  }
  out.write(`\n${tr('common.import.writtenCount', { count: written })}\n`)
  for (const { item, reason } of failed) {
    out.write(
      `${tr('common.import.failedItem', {
        title: plain(item.title),
        source: plain(item.source),
        reason,
      })}\n`,
    )
  }
  if (stopped) {
    out.write(
      `${tr('common.import.stoppedNote', { reason: stopped.reason, left: stopped.left })}\n`,
    )
  }
  out.write(`${tr('common.import.localUntouched')}\n`)
  return stopped || failed.length || compared.some((item) => item.state === 'failed') ? 1 : 0
}

export async function importMemories(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    stdin = process.stdin,
  }: { env?: Env; out?: Writer; stdin?: Reader } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const options = parseImportArgs(argv, locale)
  const { config } = await resolveIdentity({
    ...(options.platform !== undefined ? { platform: options.platform } : {}),
    env,
    stdin,
    out,
  })
  const plan = await planImport(config, options, { env, out })
  if (plan.empty) return 0
  if (options.dryRun) {
    out.write(`${tr('common.install.dryRunDone')}\n`)
    return 0
  }
  if (!plan.todo.length) {
    out.write(`${tr('common.import.nothingToWrite')}\n`)
    return plan.compared.some((item) => item.state === 'failed') ? 1 : 0
  }
  let selectedTodo = plan.todo
  if (!options.yes) {
    if (options.select) {
      if (!isInteractiveTty(stdin, out as Writer & { isTTY?: boolean })) {
        throw new KiokuFailure(tr('common.import.selectRequiresTty'))
      }
      const ui = await loadPrompts({ input: stdin, output: out, env })
      if (!ui) throw new KiokuFailure(tr('common.import.selectRequiresNode'))
      const picked = await ui.multiselect({
        message: tr('common.import.selectPrompt'),
        options: plan.todo.map((item, idx) => ({
          value: idx,
          label: plain(item.title),
          hint: `${item.topics?.join(',') ?? ''}${formatSceneTag(item)}`.trim(),
        })),
        initialValues: plan.todo.map((_, idx) => idx),
      })
      if (isCancel(picked) || !Array.isArray(picked) || !picked.length) {
        out.write(`${tr('common.install.notWritten')}\n`)
        return 0
      }
      const chosenSet = new Set(picked)
      selectedTodo = plan.todo.filter((_, idx) => chosenSet.has(idx))
    } else {
      if (!stdin.isTTY) {
        throw new KiokuFailure(tr('common.import.nonTtyRequiresYes'))
      }
      if (
        !(await confirm(tr('common.import.confirmWrite', { count: plan.todo.length }), {
          stdin,
          out,
        }))
      ) {
        out.write(`${tr('common.install.notWritten')}\n`)
        return 0
      }
    }
  }
  return writeImport(
    config,
    {
      compared: plan.compared,
      todo: selectedTodo,
    },
    { out, env, locale },
  )
}
