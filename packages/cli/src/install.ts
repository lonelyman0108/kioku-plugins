// kioku install：给脚本用的接入。几个平台一起配好，访问密钥按平台从环境变量取（KIOKU_API_KEY_CODEX 这类），
// 没给的平台跳过并列出来。插件不替用户装，最后列出要运行的命令

import {
  conflictToolsText,
  formatConflicts,
  removeConflicts,
  scanConflicts,
  type ConflictItem,
} from './conflicts.ts'
import { configure, pluginSteps, resultsText, type ConnectResult } from './connect.ts'
import { UsageError, failureText, keyFormatError, shownUrl } from './core.ts'
import { getLocale, resolveCliLocale, tFor, type Locale } from './i18n/index.ts'
import { readCliPreferences, rememberServerUrl } from './identity.ts'
import { confirm } from './import.ts'
import { platformNames, PLATFORMS } from './platforms.ts'
import { resolveServerUrl } from './target.ts'
import type { Env, Reader, Writer } from './types.ts'

// 平台的访问密钥放在哪个环境变量里：平台 id 大写、连字符换成下划线
export function keyVariable(id: string): string {
  return `KIOKU_API_KEY_${id.toUpperCase().replaceAll('-', '_')}`
}

export function getInstallUsage(locale: Locale = getLocale()): string {
  return tFor(locale)('common.install.usage', {
    envVars: Object.keys(PLATFORMS)
      .map((id) => `  ${keyVariable(id).padEnd(28)}${PLATFORMS[id].name}`)
      .join('\n'),
    platforms: Object.keys(PLATFORMS).join(','),
  })
}

export const INSTALL_USAGE = getInstallUsage('zh-CN')

export function parseInstallArgs(
  argv: string[],
  locale: Locale = getLocale(),
): {
  platforms: string[]
  serverUrl: string | undefined
  yes: boolean
  dryRun: boolean
  removeConflicts: boolean
} {
  const tr = tFor(locale)
  const options: {
    platforms: string[]
    serverUrl: string | undefined
    yes: boolean
    dryRun: boolean
    removeConflicts: boolean
  } = {
    platforms: [],
    serverUrl: undefined,
    yes: false,
    dryRun: false,
    removeConflicts: false,
  }
  let given = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '-y' || arg === '--yes') options.yes = true
    else if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--remove-conflicts') options.removeConflicts = true
    else if (arg === '--server-url' || arg === '--platforms') {
      const value = argv[++i]
      if (!value) throw new UsageError(tr('common.install.missingOptionValue', { arg }))
      if (arg === '--server-url') options.serverUrl = value
      else {
        given = true
        for (const name of value.split(',').map((item) => item.trim())) {
          if (!name) continue
          if (!Object.hasOwn(PLATFORMS, name)) {
            throw new UsageError(
              tr('common.clean.unknownPlatform', {
                platform: name,
                platforms: platformNames(locale),
              }),
            )
          }
          if (!options.platforms.includes(name)) options.platforms.push(name)
        }
      }
    } else throw new UsageError(tr('common.install.unknownArg', { arg }))
  }
  if (!given || !options.platforms.length) {
    throw new UsageError(tr('common.install.missingPlatforms'))
  }
  return options
}

export type InstallPlanItem = { id: string; key: string } | { id: string; skip: string }

// 每个平台要做什么：{ id, key } 或 { id, skip: 原因 }
export function installPlan(
  platforms: string[],
  env: Env,
  locale: Locale = resolveCliLocale(env),
): InstallPlanItem[] {
  const tr = tFor(locale)
  return platforms.map((id) => {
    const name = keyVariable(id)
    const key = (env[name] ?? '').trim()
    if (!key) return { id, skip: tr('common.install.missingEnvVar', { name }) }
    const problem = keyFormatError(key, locale)
    if (problem) return { id, skip: tr('common.install.invalidEnvVar', { name, problem }) }
    return { id, key }
  })
}

export async function install(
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
  const options = parseInstallArgs(argv, locale)
  const prefs = await readCliPreferences(env).catch(() => ({}) as { serverUrl?: string })
  const url = resolveServerUrl(
    options,
    env,
    prefs.serverUrl ? { url: prefs.serverUrl } : null,
    locale,
  )
  const plan = installPlan(options.platforms, env, locale)
  const todo = plan.filter((item): item is { id: string; key: string } => 'key' in item)
  const conflictsByPlatform = new Map<
    string,
    { removable: ConflictItem[]; warnings: ConflictItem[] }
  >()
  for (const { id } of todo) {
    const found = await scanConflicts(id, { env, cwd })
    conflictsByPlatform.set(id, {
      removable: found.filter((c) => c.removable),
      warnings: found.filter((c) => !c.removable),
    })
  }
  const canPromptRemove = !options.yes && Boolean(stdin.isTTY)
  const willRemove = options.removeConflicts || canPromptRemove

  out.write(`${tr('common.install.serverLine', { url: shownUrl(url) })}\n`)
  for (const item of plan) {
    const name = PLATFORMS[item.id].name
    if ('skip' in item) {
      out.write(`${tr('common.install.planSkip', { name, reason: item.skip })}\n`)
    } else {
      out.write(`${tr('common.install.planConnect', { name })}\n`)
    }
    const entry = conflictsByPlatform.get(item.id)
    if (entry?.removable.length) {
      const action = willRemove
        ? tr('common.install.conflictRemoveFirst')
        : tr('common.install.conflictCleanHint', { id: item.id })
      out.write(
        `${tr('common.install.planConflict', {
          name,
          tools: conflictToolsText(entry.removable, locale),
          action,
        })}\n`,
      )
      out.write(`${formatConflicts(entry.removable, PLATFORMS, locale).join('\n')}\n`)
    }
    for (const w of entry?.warnings ?? []) {
      out.write(
        `${tr('common.install.planWarning', { name, tool: w.toolName, summary: w.summary })}\n`,
      )
    }
  }
  if (options.dryRun) {
    out.write(`${tr('common.install.dryRunDone')}\n`)
    return 0
  }
  if (!todo.length) {
    out.write(`${tr('common.install.noneToConnect')}\n`)
    return 1
  }
  let removeApproved = options.removeConflicts
  if (canPromptRemove) {
    const hasConflicts = todo.some(({ id }) => conflictsByPlatform.get(id)?.removable.length)
    const prompt = hasConflicts
      ? tr('common.install.confirmWithConflicts', { count: todo.length })
      : tr('common.install.confirmConnect', { count: todo.length })
    if (!(await confirm(prompt, { stdin, out }))) {
      out.write(`${tr('common.install.notWritten')}\n`)
      return 0
    }
    if (hasConflicts) removeApproved = true
  }

  const results: ConnectResult[] = plan
    .filter((item): item is { id: string; skip: string } => 'skip' in item)
    .map((item) => ({ id: item.id, status: 'skipped', reason: item.skip }))
  for (const { id, key } of todo) {
    out.write(`\n${PLATFORMS[id].name}\n`)
    const entry = conflictsByPlatform.get(id)
    if (entry?.removable.length) {
      if (!removeApproved) {
        const reason = tr('common.install.conflictBlocked', {
          tools: conflictToolsText(entry.removable, locale),
          id,
        })
        results.push({ id, status: 'failed', reason })
        continue
      }
      const cleanResults = await removeConflicts(entry.removable, { env, cwd, out })
      if (cleanResults.some((r) => !r.ok)) {
        results.push({ id, status: 'failed', reason: tr('common.install.conflictCleanIncomplete') })
        continue
      }
    }
    try {
      await configure(id, { url, key }, { env, out, cwd })
      results.push({ id, status: 'connected' })
    } catch (err) {
      results.push({ id, status: 'failed', reason: failureText(err, locale) })
    }
  }
  const ordered = options.platforms
    .map((id) => results.find((item) => item.id === id))
    .filter((item): item is ConnectResult => Boolean(item))
  if (ordered.some((item) => item.status === 'connected')) {
    await rememberServerUrl(url, env).catch(() => {})
  }
  out.write(`\n${resultsText(ordered, locale)}\n`)
  const steps = await pluginSteps(
    ordered
      .filter((item) => item.status === 'connected' || item.status === 'manual')
      .map((item) => item.id),
    { env, cwd, url },
  )
  if (steps) out.write(`\n${steps}\n`)
  return ordered.some((item) => item.status === 'failed') ? 1 : 0
}
