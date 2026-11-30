// DeepSeek Harness 这个平台的 kioku setup 与 kioku doctor。
// 它没有自带的长期记忆要停用；插件与 MCP 客户端都由本仓库的补丁装上，读本机文件里的服务地址与访问密钥。
// 所以 setup 只做一件事：把服务地址与访问密钥写进本机的文件

import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { plain, profileFile, readProfile, removeProfile, writeProfile } from './core.ts'
import { detectPlatformPresence, userHomeOf } from './detection.ts'
import { readSettings } from './files.ts'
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
  const profile = profileFile('dsh', env)
  if (options.undo) {
    if (options.dryRun) out.write(`${profile}：删掉\n没有写入（--dry-run）\n`)
    else if (await removeProfile('dsh', env)) out.write(`已删掉 ${profile}\n`)
    else out.write(`${profile} 本来就没有\n`)
    const profiles = await installedProfiles(env)
    if (profiles.length) {
      for (const name of profiles) {
        out.write(`插件要另外卸载：dsh plugin --profile ${plain(name)} remove ${PACKAGE}\n`)
      }
      if (profiles.includes('desktop')) {
        out.write('卸载 desktop profile 前请先退出 DeepSeek Harness 桌面端。\n')
      }
    } else {
      out.write(`插件要另外卸载：dsh plugin --profile <profile> remove ${PACKAGE}\n`)
    }
    return 0
  }
  const { url, key, saved } = await resolveTarget(
    { id: 'dsh', name: 'DeepSeek Harness' },
    options,
    io,
  )
  const same = Boolean(saved && saved.url === url && saved.key === key)
  if (same) out.write(`${profile} 不用改\n`)
  else out.write(`${profile}：写入服务地址与访问密钥（只给本人读写）\n`)
  if (options.dryRun) {
    out.write('没有写入（--dry-run）\n')
    return 0
  }
  if (!same) await writeProfile('dsh', { url, key }, env)
  const profiles = await installedProfiles(env)
  out.write('DeepSeek Harness 已配好，重启 dsh 后生效（读写记忆的工具在启动时连上）。\n')
  if (profiles.length) out.write(`装了插件的 profile：${profiles.map(plain).join('、')}\n`)
  else if (io.hints !== false) {
    out.write(
      `接下来给要用的 profile 装上插件（桌面端用 desktop，CLI 用 web、tui 等各装一次）：${installHint}\n`,
    )
  }
  return 0
}

export async function inspectDsh(
  { env }: { env: Env },
  { ok, warn, note }: InspectCallbacks,
): Promise<void> {
  const profile = await readProfile('dsh', env).catch(() => null)
  if (!profile)
    warn('没有 kioku setup dsh 写下的地址与访问密钥，插件不会生效：运行 kioku setup dsh')
  const [profiles, existing, presence] = await Promise.all([
    installedProfiles(env),
    existingDshProfiles(env),
    detectPlatformPresence('dsh', env),
  ])
  const hasDesktop = existing.includes('desktop') || presence.surfaces.includes('desktop')
  if (profiles.length) {
    ok(`装了 kioku 插件的 profile：${profiles.map(plain).join('、')}`)
    if (hasDesktop && !profiles.includes('desktop')) {
      warn(
        `DeepSeek Harness 桌面端使用的 desktop profile 尚未安装 kioku 插件：先退出桌面端后运行 dsh plugin --profile desktop add ${SOURCE}`,
      )
    }
  } else if (hasDesktop) {
    warn(
      `没有哪个 profile 装了 kioku 的插件：dsh plugin --profile desktop add ${SOURCE}（CLI 另对 web、tui 等各装一次）`,
    )
  } else {
    warn(`没有哪个 profile 装了 kioku 的插件：${installHint}`)
  }
  note('插件按 profile 装：没装的 profile 里没有长期记忆')
  ok('DeepSeek Harness 没有自带的长期记忆要停用')
}

// 给向导的面板：有没有哪个 profile 装了插件，dsh 没有自带的长期记忆
export async function statusDsh({ env }: { env: Env }): Promise<PlatformStatus> {
  return { plugin: (await installedProfiles(env)).length > 0, memory: 'none' }
}
