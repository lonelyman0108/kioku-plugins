// kioku clean：检测并卸载与 Kioku 冲突的记忆工具（Lore 及常见记忆 MCP）。
// 默认先列计划并询问确认（非终端运行需传 -y/--yes）；只清理平台侧配置，不删服务端数据目录。

import { CONFLICT_TOOLS, formatConflicts, removeConflicts, scanAllConflicts } from './conflicts.ts'
import { KiokuFailure, UsageError } from './core.ts'
import { getLocale, resolveCliLocale, tFor, type Locale } from './i18n/index.ts'
import { confirm } from './import.ts'
import { platformNames, PLATFORMS } from './platforms.ts'
import type { Env, Reader, Writer } from './types.ts'

const CLEANABLE_TOOLS = Object.keys(CONFLICT_TOOLS).filter((id) => id !== 'unknown-memory')

export function getCleanUsage(locale: Locale = getLocale()): string {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  return tr('common.clean.usage', {
    platforms: platformNames(locale),
    tools: CLEANABLE_TOOLS.join(sep),
  })
}

export const CLEAN_USAGE = getCleanUsage('zh-CN')

export function parseCleanArgs(
  argv: string[],
  locale: Locale = getLocale(),
): {
  platform: string | null
  tool: string | null
  dryRun: boolean
  yes: boolean
} {
  const tr = tFor(locale)
  const sep = tr('common.listSeparator')
  const options: { platform: string | null; tool: string | null; dryRun: boolean; yes: boolean } = {
    platform: null,
    tool: null,
    dryRun: false,
    yes: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--dry-run') options.dryRun = true
    else if (arg === '-y' || arg === '--yes') options.yes = true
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
    } else if (options.platform !== null) {
      throw new UsageError(tr('common.clean.tooManyPlatforms'))
    } else {
      if (!Object.hasOwn(PLATFORMS, arg)) {
        throw new UsageError(
          tr('common.clean.unknownPlatform', {
            platform: arg,
            platforms: platformNames(locale),
          }),
        )
      }
      options.platform = arg
    }
  }
  return options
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
  const options = parseCleanArgs(argv, locale)
  const targetIds = options.platform ? [options.platform] : Object.keys(PLATFORMS)
  const all = await scanAllConflicts(targetIds, { env, cwd })
  const items = options.tool ? all.filter((item) => item.tool === options.tool) : all

  if (!items.length) {
    out.write(
      options.platform
        ? `${tr('common.clean.noneFoundPlatform', { name: PLATFORMS[options.platform].name })}\n`
        : `${tr('common.clean.noneFoundAll')}\n`,
    )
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
    }
  }
  return failed ? 1 : 0
}
