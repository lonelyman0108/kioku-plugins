// kioku clean：检测并卸载与 Kioku 冲突的记忆工具（Lore 及常见记忆 MCP）、
// 旧版 Kioku 遗留来源/缓存以及重复遮蔽的 MCP 配置。
// 默认先列计划并询问确认（非终端运行需传 -y/--yes）；只清理平台侧配置，不删服务端数据目录。

import {
  type ConflictItem,
  CONFLICT_TOOLS,
  formatConflicts,
  removeConflicts,
  scanAllConflicts,
} from './conflicts.ts'
import { KiokuFailure, UsageError, plain, toolCacheFile } from './core.ts'
import { getLocale, resolveCliLocale, tFor, type Locale } from './i18n/index.ts'
import { confirm } from './import.ts'
import { clearLegacyToolCache, detectLegacyPlugin, removeLegacySource } from './legacy.ts'
import { platformNames, PLATFORMS } from './platforms.ts'
import type { Env, Reader, Writer } from './types.ts'

const CLEANABLE_TOOLS = Object.keys(CONFLICT_TOOLS).filter((id) => id !== 'unknown-memory')

export interface CleanOptions {
  platforms: string[]
  platform: string | null
  all: boolean
  tool: string | null
  includeLegacy: boolean
  dryRun: boolean
  yes: boolean
}

export function getCleanUsage(locale: Locale = getLocale()): string {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  return tr('commands.clean.usage', {
    platforms: platformNames(locale),
    tools: CLEANABLE_TOOLS.join(sep),
  })
}

export const CLEAN_USAGE = getCleanUsage('zh-CN')

export function parseCleanArgs(argv: string[], locale: Locale = getLocale()): CleanOptions {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const options: CleanOptions = {
    platforms: [],
    platform: null,
    all: false,
    tool: null,
    includeLegacy: true,
    dryRun: false,
    yes: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--dry-run') options.dryRun = true
    else if (arg === '-y' || arg === '--yes') options.yes = true
    else if (arg === '--all') options.all = true
    else if (arg === '--no-legacy') options.includeLegacy = false
    else if (arg === '--tool') {
      const value = argv[++i]
      if (!value) throw new UsageError(tr('common.clean.missingTool'))
      if (!CLEANABLE_TOOLS.includes(value)) {
        throw new UsageError(
          tr('common.clean.unknownTool', { tool: value, tools: CLEANABLE_TOOLS.join(sep) }),
        )
      }
      options.tool = value
    } else if (arg.startsWith('-')) {
      throw new UsageError(tr('common.clean.unknownOption', { arg }))
    } else {
      if (!Object.hasOwn(PLATFORMS, arg)) {
        throw new UsageError(
          tr('common.clean.unknownPlatform', {
            platform: arg,
            platforms: platformNames(locale),
          }),
        )
      }
      if (!options.platforms.includes(arg)) options.platforms.push(arg)
    }
  }
  if (options.all && options.platforms.length) {
    throw new UsageError(tr('commands.clean.allConflictWithPlatform'))
  }
  options.platform = options.platforms.length === 1 ? options.platforms[0]! : null
  return options
}

export async function scanCleanItems(
  platformIds: string[] = Object.keys(PLATFORMS),
  {
    env = process.env,
    cwd = process.cwd(),
    includeLegacy = true,
    includeSelf = true,
    tool = null,
    locale,
  }: {
    env?: Env
    cwd?: string
    includeLegacy?: boolean
    includeSelf?: boolean
    tool?: string | null
    locale?: Locale
  } = {},
): Promise<ConflictItem[]> {
  const effectiveLocale = locale ?? resolveCliLocale(env)
  const localeEnv: Env = { ...env, KIOKU_LANG: effectiveLocale, KIOKU_LOCALE: effectiveLocale }
  const tr = tFor(effectiveLocale)
  const sep = tr('common.listSeparator')
  const items = await scanAllConflicts(platformIds, { env: localeEnv, cwd, includeSelf })

  if (includeLegacy) {
    const legacyResults = await Promise.all(
      platformIds.map(async (id) => ({
        id,
        findings: await detectLegacyPlugin(id, { env: localeEnv, cwd }),
      })),
    )
    for (const { id, findings } of legacyResults) {
      const name = PLATFORMS[id]?.name ?? id
      if (findings.legacySource) {
        if (id === 'dsh') {
          items.push({
            id: `legacy-source:${id}`,
            platform: id,
            tool: 'kioku',
            toolName: CONFLICT_TOOLS.kioku,
            kind: 'legacy-source',
            summary: findings.legacySource,
            removable: false,
            hint: tr('commands.clean.legacyDshHint'),
          })
        } else {
          items.push({
            id: `legacy-source:${id}`,
            platform: id,
            tool: 'kioku',
            toolName: CONFLICT_TOOLS.kioku,
            kind: 'legacy-source',
            summary: findings.legacySource,
            removable: true,
            remove: async ({ env: runEnv, cwd: runCwd }) => {
              const res = await removeLegacySource(id, findings, { env: runEnv, cwd: runCwd })
              if (!res.removed) {
                const detail =
                  [...res.notes, ...res.manualCommands].filter(Boolean).join(sep) ||
                  tr('commands.common.unknownError')
                throw new KiokuFailure(tr('commands.clean.legacyRemoveFailed', { name, detail }))
              }
              return {
                changed: true,
                message: res.notes.join(sep) || tr('commands.clean.legacyRemovedDefault', { name }),
              }
            },
          })
        }
      }
      if (findings.staleToolCache) {
        items.push({
          id: `legacy-cache:${id}`,
          platform: id,
          tool: 'kioku',
          toolName: CONFLICT_TOOLS.kioku,
          kind: 'legacy-cache',
          summary: tr('commands.clean.legacyCacheSummary', { file: plain(toolCacheFile(id, env)) }),
          removable: true,
          remove: async ({ env: runEnv }) => {
            const cleared = await clearLegacyToolCache(id, runEnv)
            return {
              changed: cleared,
              message: cleared
                ? tr('commands.clean.legacyCacheCleared', { name })
                : tr('commands.clean.legacyCacheGone', { name }),
            }
          },
        })
      }
      if (findings.outdatedPlugin) {
        const isStaleCacheDup =
          findings.staleToolCache &&
          ((id === 'openclaw' &&
            findings.outdatedPlugin === tr('common.legacy.openclawStaleCache')) ||
            (id === 'omp' && findings.outdatedPlugin === tr('common.legacy.ompStaleCache')))
        if (!isStaleCacheDup) {
          items.push({
            id: `legacy-outdated:${id}`,
            platform: id,
            tool: 'kioku',
            toolName: CONFLICT_TOOLS.kioku,
            kind: 'warning',
            summary: findings.outdatedPlugin,
            removable: false,
            hint: tr('commands.clean.legacyOutdatedHint', { id }),
          })
        }
      }
    }
  }

  return tool ? items.filter((item) => item.tool === tool) : items
}

function writeManualSteps(warnings: ConflictItem[], out: Writer, locale: Locale): void {
  if (!warnings.length) return
  const tr = tFor(locale)
  out.write(`${tr('commands.clean.manualStepsHeader')}\n`)
  for (const item of warnings) {
    out.write(
      `${tr('commands.clean.manualStepLine', {
        platform: PLATFORMS[item.platform]?.name ?? item.platform,
        tool: item.toolName,
        summary: item.summary,
        action: item.hint ?? tr('commands.clean.manualStepDefault'),
      })}\n`,
    )
  }
}

export async function clean(
  argv: string[],
  {
    env = process.env,
    out = process.stdout,
    cwd = process.cwd(),
    stdin = process.stdin,
  }: { env?: Env; out?: Writer; cwd?: string; stdin?: Reader } = {},
): Promise<number> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const options = parseCleanArgs(argv, locale)
  const targetIds = options.platforms.length ? options.platforms : Object.keys(PLATFORMS)
  const items = await scanCleanItems(targetIds, {
    env,
    cwd,
    includeLegacy: options.includeLegacy,
    tool: options.tool,
    locale,
  })

  if (!items.length) {
    if (options.platforms.length === 1) {
      out.write(
        `${tr('common.clean.noneFoundPlatform', { name: PLATFORMS[options.platforms[0]!]!.name })}\n`,
      )
    } else if (options.platforms.length > 1) {
      const names = options.platforms.map((id) => PLATFORMS[id]!.name).join(sep)
      out.write(`${tr('commands.clean.noneFoundPlatforms', { names })}\n`)
    } else {
      out.write(`${tr('common.clean.noneFoundAll')}\n`)
    }
    return 0
  }

  out.write(`${tr('common.clean.foundHeader')}\n`)
  out.write(`${formatConflicts(items, PLATFORMS, locale).join('\n')}\n`)

  const removable = items.filter((item) => item.removable)
  const warnings = items.filter((item) => !item.removable)
  if (options.dryRun) {
    out.write(`${tr('common.clean.dryRunDone')}\n`)
    return 0
  }
  if (!removable.length) {
    writeManualSteps(warnings, out, locale)
    out.write(`${tr('common.clean.noneRemovable')}\n`)
    return 0
  }

  if (!options.yes) {
    if (!stdin.isTTY) {
      throw new KiokuFailure(tr('common.clean.nonTtyRequiresYes'))
    }
    if (
      !(await confirm(tr('common.clean.confirmPrompt', { count: removable.length }), {
        stdin,
        out,
      }))
    ) {
      out.write(`${tr('common.clean.noChanges')}\n`)
      return 0
    }
  }

  out.write('\n')
  const results = await removeConflicts(removable, { env, cwd, out })
  const failed = results.some((r) => !r.ok)
  if (!failed) {
    out.write(`${tr('common.clean.done')}\n`)
    if (warnings.length) {
      out.write(`${tr('common.clean.remainingWarnings', { count: warnings.length })}\n`)
      writeManualSteps(warnings, out, locale)
    }
  }
  return failed ? 1 : 0
}
