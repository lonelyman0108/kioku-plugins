// pi 这个平台的 kioku setup 与 kioku doctor。
// pi 没有自带的长期记忆要停用，扩展自己注册 MCP 服务，所以 setup 只做一件事：把服务地址与访问密钥写进本机的文件，
// 扩展读它

import { join } from 'node:path'

import { profileFile, readProfile, removeProfile, writeProfile } from './core.ts'
import { userHomeOf } from './detection.ts'
import { type JsonSettings, readSettings, readText } from './files.ts'
import { resolveCliLocale, tFor } from './i18n/index.ts'
import { clearDefaultPlatformIf } from './identity.ts'
import { backupFileExists, clearPlatformSetupState } from './setupState.ts'
import { resolveTarget } from './target.ts'
import type { Env, InspectCallbacks, PlatformStatus, SetupIo, SetupOptions } from './types.ts'

const SOURCE = 'git:github.com/lonelyman0108/kioku-plugins'

export function piHome(env: Env): string {
  return env.PI_CODING_AGENT_DIR || join(userHomeOf(env), '.pi', 'agent')
}

// 包的来源写法有几种（git:、https://、本地路径），都带着仓库名
function installed(settings: JsonSettings | undefined): boolean {
  const packages = Array.isArray(settings?.packages) ? settings.packages : []
  return packages.some((entry) => {
    const source =
      typeof entry === 'string' ? entry : (entry as { source?: unknown } | null)?.source
    return typeof source === 'string' && source.includes('kioku-plugins')
  })
}

export async function setupPi(options: SetupOptions, io: SetupIo): Promise<number> {
  const { env, out } = io
  const t = tFor(resolveCliLocale(env))
  const profile = profileFile('pi', env)
  if (options.undo) {
    if (options.dryRun) {
      out.write(
        `${t('adapters.common.profileDelete', { profile })}\n${t('adapters.common.dryRunNoWrite')}\n`,
      )
    } else {
      if (await removeProfile('pi', env)) {
        out.write(`${t('adapters.common.profileDeleted', { profile })}\n`)
      } else out.write(`${t('adapters.common.profileAlreadyAbsent', { profile })}\n`)
      const settingsFile = join(piHome(env), 'settings.json')
      if (await backupFileExists(settingsFile)) {
        out.write(`${t('adapters.common.undoBackupHint', { file: settingsFile })}\n`)
      }
      await clearPlatformSetupState('pi', env).catch(() => {})
      await clearDefaultPlatformIf('pi', env).catch(() => {})
    }
    out.write(`${t('adapters.pi.undoUninstallHint', { source: SOURCE })}\n`)
    return 0
  }
  const { url, key, saved } = await resolveTarget({ id: 'pi', name: 'pi' }, options, io)
  const same = Boolean(saved && saved.url === url && saved.key === key)
  if (same) out.write(`${t('adapters.common.fileNoChange', { file: profile })}\n`)
  else out.write(`${t('adapters.common.profileWrite', { profile })}\n`)
  if (options.dryRun) {
    out.write(`${t('adapters.common.dryRunNoWrite')}\n`)
    return 0
  }
  if (!same) await writeProfile('pi', { url, key }, env)
  const { settings } = await readSettings(join(piHome(env), 'settings.json')).catch(() => ({
    settings: undefined,
  }))
  out.write(`${t('adapters.pi.setupDone')}\n`)
  if (!installed(settings) && io.hints !== false) {
    out.write(`${t('adapters.pi.installExtensionHint', { source: SOURCE })}\n`)
  }
  return 0
}

// 一份 mcp.json 里有没有叫 kioku 的服务；没有这个文件、读不懂时为假（读不懂的由 pi 自己报）
async function namesKioku(file: string): Promise<boolean> {
  try {
    const parsed = JSON.parse((await readText(file)) ?? '{}') as {
      mcpServers?: Record<string, unknown>
    }
    return Object.hasOwn(parsed?.mcpServers ?? {}, 'kioku')
  } catch {
    return false
  }
}

export async function inspectPi(
  { env, cwd }: { env: Env; cwd: string },
  { ok, warn }: InspectCallbacks,
): Promise<void> {
  const t = tFor(resolveCliLocale(env))
  const profile = await readProfile('pi', env).catch(() => null)
  if (!profile) warn(t('adapters.pi.inspect.missingProfile'))

  // 用户级的与当前项目的设置都看：扩展可以只装在项目里，项目的 mcp.json 也盖过扩展注册的服务
  const home = piHome(env)
  const project = join(cwd, '.pi')
  const user = await readSettings(join(home, 'settings.json'))
  const local = await readSettings(join(project, 'settings.json')).catch(() => ({
    settings: undefined,
  }))
  if (installed(user.settings) || installed(local.settings))
    ok(t('adapters.pi.inspect.extensionOk'))
  else warn(t('adapters.pi.inspect.extensionMissing', { source: SOURCE }))

  const shadowing: string[] = []
  for (const file of [join(home, 'mcp.json'), join(project, 'mcp.json')]) {
    if (await namesKioku(file)) shadowing.push(file)
  }
  if (shadowing.length) {
    warn(
      t('adapters.pi.inspect.mcpShadowing', {
        files: shadowing.join(t('adapters.common.listSeparator')),
      }),
    )
  } else ok(t('adapters.pi.inspect.mcpRegistered'))
  ok(t('adapters.pi.inspect.noBuiltinMemory'))
}

// 给向导的面板：扩展装没装（用户级或当前项目里），pi 没有自带的长期记忆
export async function statusPi({ env, cwd }: { env: Env; cwd: string }): Promise<PlatformStatus> {
  const user = await readSettings(join(piHome(env), 'settings.json')).catch(() => ({
    settings: undefined,
  }))
  const local = await readSettings(join(cwd, '.pi', 'settings.json')).catch(() => ({
    settings: undefined,
  }))
  return { plugin: installed(user.settings) || installed(local.settings), memory: 'none' }
}
