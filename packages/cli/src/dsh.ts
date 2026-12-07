// DeepSeek Harness 这个平台的 kioku setup 与 kioku doctor。
// 它没有自带的长期记忆要停用；插件与 MCP 客户端都由本仓库的补丁装上，读本机文件里的服务地址与访问密钥。
// 所以 setup 只做一件事：把服务地址与访问密钥写进本机的文件

import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { plain, profileFile, readProfile, removeProfile, writeProfile } from './core.ts'
import { detectPlatformPresence, userHomeOf } from './detection.ts'
import { readSettings } from './files.ts'
import { resolveCliLocale, tFor } from './i18n/index.ts'
import { clearDefaultPlatformIf } from './identity.ts'
import { clearPlatformSetupState } from './setupState.ts'
import { resolveTarget } from './target.ts'
import type { Env, InspectCallbacks, PlatformStatus, SetupIo, SetupOptions } from './types.ts'

const PACKAGE = 'kioku-plugins'
const SOURCE = 'github:lonelyman0108/kioku-plugins'

export function dshHome(env: Env): string {
  return env.DSH_HOME || join(userHomeOf(env), '.dsh')
}

// 列出 ~/.dsh/profiles 下已存在的 profile 目录名
export async function existingDshProfiles(env: Env): Promise<string[]> {
  const root = join(dshHome(env), 'profiles')
  const names = await readdir(root).catch(() => [] as string[])
  const dirs: string[] = []
  for (const name of names.sort()) {
    if (name.startsWith('.')) continue
    const st = await stat(join(root, name)).catch(() => null)
    if (st?.isDirectory()) dirs.push(name)
  }
  return dirs
}

// 装了本仓库这个包的 profile 的名字；没有 profile 目录时为空
export async function installedProfiles(env: Env): Promise<string[]> {
  const root = join(dshHome(env), 'profiles')
  const names = await readdir(root).catch(() => [] as string[])
  const found: string[] = []
  for (const name of names.sort()) {
    const { settings } = await readSettings(join(root, name, 'package.json')).catch(() => ({
      settings: undefined,
    }))
    const bundles = (settings?.dsh as { profile?: { bundles?: unknown } } | undefined)?.profile
      ?.bundles
    if (Array.isArray(bundles) && bundles.includes(PACKAGE)) found.push(name)
  }
  return found
}

const installHint = `dsh plugin --profile <profile> add ${SOURCE}`

export async function setupDsh(options: SetupOptions, io: SetupIo): Promise<number> {
  const { env, out } = io
  const t = tFor(resolveCliLocale(env))
  const profile = profileFile('dsh', env)
  if (options.undo) {
    if (options.dryRun) {
      out.write(
        `${t('adapters.common.profileDelete', { profile })}\n${t('adapters.common.dryRunNoWrite')}\n`,
      )
    } else {
      if (await removeProfile('dsh', env)) {
        out.write(`${t('adapters.common.profileDeleted', { profile })}\n`)
      } else out.write(`${t('adapters.common.profileAlreadyAbsent', { profile })}\n`)
      await clearPlatformSetupState('dsh', env).catch(() => {})
      await clearDefaultPlatformIf('dsh', env).catch(() => {})
    }
    const profiles = await installedProfiles(env)
    if (profiles.length) {
      for (const name of profiles) {
        out.write(
          `${t('adapters.dsh.undoUninstallProfile', { name: plain(name), pkg: PACKAGE })}\n`,
        )
      }
      if (profiles.includes('desktop')) {
        out.write(`${t('adapters.dsh.undoQuitDesktop')}\n`)
      }
    } else {
      out.write(`${t('adapters.dsh.undoUninstallGeneric', { pkg: PACKAGE })}\n`)
    }
    return 0
  }
  const { url, key, saved } = await resolveTarget(
    { id: 'dsh', name: 'DeepSeek Harness' },
    options,
    io,
  )
  const same = Boolean(saved && saved.url === url && saved.key === key)
  if (same) out.write(`${t('adapters.common.fileNoChange', { file: profile })}\n`)
  else out.write(`${t('adapters.common.profileWrite', { profile })}\n`)
  if (options.dryRun) {
    out.write(`${t('adapters.common.dryRunNoWrite')}\n`)
    return 0
  }
  if (!same) await writeProfile('dsh', { url, key }, env)
  const profiles = await installedProfiles(env)
  out.write(`${t('adapters.dsh.setupDone')}\n`)
  if (profiles.length) {
    out.write(
      `${t('adapters.dsh.installedProfiles', { profiles: profiles.map(plain).join(t('adapters.common.listSeparator')) })}\n`,
    )
  } else if (io.hints !== false) {
    out.write(`${t('adapters.dsh.installPluginHint', { cmd: installHint })}\n`)
  }
  return 0
}

export async function inspectDsh(
  { env }: { env: Env },
  { ok, warn, note }: InspectCallbacks,
): Promise<void> {
  const t = tFor(resolveCliLocale(env))
  const profile = await readProfile('dsh', env).catch(() => null)
  if (!profile) warn(t('adapters.dsh.inspect.missingProfile'))
  const [profiles, existing, presence] = await Promise.all([
    installedProfiles(env),
    existingDshProfiles(env),
    detectPlatformPresence('dsh', env),
  ])
  const hasDesktop = existing.includes('desktop') || presence.surfaces.includes('desktop')
  if (profiles.length) {
    ok(
      t('adapters.dsh.inspect.installedProfiles', {
        profiles: profiles.map(plain).join(t('adapters.common.listSeparator')),
      }),
    )
    if (hasDesktop && !profiles.includes('desktop')) {
      warn(t('adapters.dsh.inspect.desktopMissing', { source: SOURCE }))
    }
  } else if (hasDesktop) {
    warn(t('adapters.dsh.inspect.noneInstalledWithDesktop', { source: SOURCE }))
  } else {
    warn(t('adapters.dsh.inspect.noneInstalled', { cmd: installHint }))
  }
  note(t('adapters.dsh.inspect.profileScopeNote'))
  ok(t('adapters.dsh.inspect.noBuiltinMemory'))
}

// 给向导的面板：有没有哪个 profile 装了插件，dsh 没有自带的长期记忆
export async function statusDsh({ env }: { env: Env }): Promise<PlatformStatus> {
  return { plugin: (await installedProfiles(env)).length > 0, memory: 'none' }
}
