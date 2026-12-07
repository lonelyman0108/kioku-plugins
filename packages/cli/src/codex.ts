// Codex 这个平台的 kioku setup 与 kioku doctor。
// Codex 的插件没有自己的配置项，MCP 服务的地址也只能写在用户的 config.toml 里，所以 setup 做三件事：
// 把服务地址与访问密钥写进本机的文件（钩子读它）、在 config.toml 里加上 Kioku 的 MCP 服务、关掉 Codex 自带的 Memories。
// config.toml 只按行改：不解析整份 TOML，只认段的标题与要改的那几行。名叫 kioku 的 MCP 服务
// （[mcp_servers.kioku] 与它的子段）整个归 kioku setup 管。不用标记行圈范围：Codex 自己也会重写这个文件，
// 注释会被它挪到别的段后面

import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

import {
  KiokuFailure,
  plain as plainText,
  profileDir,
  profileFile,
  readProfile,
  removeProfile,
  shownUrl,
  writeProfile,
} from './core.ts'
import { formatPlatformCmd, userHomeOf } from './detection.ts'
import { hasInlineSecret, readText, safeWrite } from './files.ts'
import { resolveCliLocale, tFor } from './i18n/index.ts'
import { clearDefaultPlatformIf } from './identity.ts'
import {
  backupFileExists,
  clearPlatformSetupState,
  readPlatformSetupState,
  recordSetupFile,
  recordSetupValue,
  removeFileIfCreatedAndEmpty,
} from './setupState.ts'
import { resolveTarget } from './target.ts'
import type { Env, InspectCallbacks, PlatformStatus, SetupIo, SetupOptions } from './types.ts'

const SERVER = 'mcp_servers.kioku'
const MARKETPLACE = 'lonelyman0108/kioku-plugins'

export function codexHome(env: Env): string {
  return env.CODEX_HOME || join(userHomeOf(env), '.codex')
}

// TOML 的基本字符串：反斜杠与双引号要转义。地址与访问密钥都只有可见的 ASCII 字符
function quoted(value: string): string {
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
}

function unquoted(value: string | undefined): string {
  return (value ?? '').replace(/\\(["\\])/g, '$1')
}

// 写进 config.toml 的那几行
function blockOf({ url, key }: { url: string; key: string }): string[] {
  return [
    `[${SERVER}]`,
    `url = ${quoted(`${url}/v1/mcp`)}`,
    '',
    `[${SERVER}.http_headers]`,
    `Authorization = ${quoted(`Bearer ${key}`)}`,
  ]
}

// 标题里的一段名字：不带引号的，或者带引号的
const KEY_PART = String.raw`(?:[A-Za-z0-9_-]+|"[^"]*"|'[^']*')`
const HEADER = new RegExp(
  String.raw`^\s*\[\[?\s*(${KEY_PART}(?:\s*\.\s*${KEY_PART})*)\s*\]\]?\s*(#.*)?$`,
)

// 段的标题：[a.b] 或 [[a.b]]，返回里面的名字；不是标题时为 null。
// 名字规整成一种写法再比：点两边的空白去掉，只含普通字符的那一段去掉引号
export function headerOf(line: string): string | null {
  const name = HEADER.exec(line)?.[1]
  if (name === undefined) return null
  return name
    .replace(/\s*\.\s*/g, '.')
    .replace(/"([A-Za-z0-9_-]+)"|'([A-Za-z0-9_-]+)'/g, (_, a: string, b: string) => a ?? b)
}

// 这一行让没有合上的方括号多了几层：多行的数组里，单独成行的 [1, 2] 不是标题。引号里的不算
export function bracketDelta(line: string): number {
  const bare = line.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '').replace(/#.*$/, '')
  return (bare.match(/\[/g)?.length ?? 0) - (bare.match(/\]/g)?.length ?? 0)
}

export interface CodexScan {
  eol: string
  lines: string[]
  owned: number[]
  unsupported: boolean
  memories: { index: number; value: boolean; parts: RegExpExecArray } | null
  memoriesUnknown: boolean
  plugin: boolean
}

// 把 config.toml 按行读成要用的几样：
// - owned：kioku 的 MCP 服务占了哪些行
// - unsupported：这个服务用按行认不出范围的写法定义了（行内表、带点的键），不能再加一段同名的
// - memories：Memories 的开关写在哪一行；memoriesUnknown：features 用认不出的写法写了
// - plugin：kioku 插件启用没有
export function scanConfig(text: string | null): CodexScan {
  const eol = text?.includes('\r\n') ? '\r\n' : '\n'
  const lines = text ? text.split(/\r?\n/) : []
  const found: CodexScan = {
    eol,
    lines,
    owned: [],
    unsupported: false,
    memories: null,
    memoriesUnknown: false,
    plugin: false,
  }
  let section = ''
  let depth = 0
  lines.forEach((line, index) => {
    const header = depth === 0 ? headerOf(line) : null
    if (header !== null) section = header
    else depth = Math.max(0, depth + bracketDelta(line))
    if (section === SERVER || section.startsWith(`${SERVER}.`)) {
      found.owned.push(index)
      return
    }
    if (header !== null) return
    // 这个服务的别的写法：最前面的 mcp_servers.kioku…、mcp_servers = { kioku… }，或者 [mcp_servers] 段里的 kioku
    const quotedName = String.raw`["']?kioku["']?`
    if (
      (section === '' &&
        new RegExp(String.raw`^\s*mcp_servers\s*(\.\s*${quotedName}\s*[.=]|=.*\bkioku\b)`).test(
          line,
        )) ||
      (section === 'mcp_servers' && new RegExp(String.raw`^\s*${quotedName}\s*[.=]`).test(line))
    ) {
      found.unsupported = true
    }
    // Memories 的开关：[features] 段里的 memories，或者写在最前面的 features.memories
    const name = String.raw`["']?memories["']?`
    const key =
      section === 'features' ? name : section === '' ? String.raw`features\s*\.\s*${name}` : null
    const flag = key
      ? new RegExp(String.raw`^(\s*${key}\s*=\s*)(true|false)\b(.*)$`).exec(line)
      : null
    if (flag) found.memories = { index, value: flag[2] === 'true', parts: flag }
    // features 写成行内表时认不出里面的开关
    if (section === '' && /^\s*features\s*=/.test(line)) found.memoriesUnknown = true
    // 插件：[plugins."kioku@<市场>"] 段里的 enabled = true
    if (/^plugins\.["']kioku@[^"']+["']$/.test(section) && /^\s*enabled\s*=\s*true\b/.test(line)) {
      found.plugin = true
    }
  })
  // 这一段后面的空行与注释不算它的（注释多半是写给下一段的）：去掉这一段时不连带去掉
  while (found.owned.length && /^\s*(#.*)?$/.test(lines[found.owned.at(-1)!])) found.owned.pop()
  return found
}

// kioku 的 MCP 服务现在写的地址与访问密钥；没有这个服务时为 null，有但认不出写法的那一项为空
export function blockValues(found: CodexScan): { url: string; key: string; rawUrl: string } | null {
  if (!found.owned.length) return null
  const inside = found.owned.map((index) => found.lines[index]).join('\n')
  const url = /^\s*url\s*=\s*"((?:[^"\\]|\\.)*)"/m.exec(inside)?.[1]
  const key = /\bAuthorization\s*=\s*"Bearer ((?:[^"\\]|\\.)*)"/.exec(inside)?.[1]
  // rawUrl 是原样写着的地址，只用来显示
  return { url: unquoted(url).replace(/\/v1\/mcp$/, ''), key: unquoted(key), rawUrl: unquoted(url) }
}

// 新的全文：去掉 kioku 的 MCP 服务原来的那些行，把 block 加在最后（为 null 时只去掉；keep 为真时这一段原样留在原处），
// memoriesOff 为真时把 Memories 关掉。别的行原样不动，只收拾去掉的地方两边多出来的空行
function rewrite(
  found: CodexScan,
  block: string[] | null,
  {
    memoriesOff,
    memoriesValue,
    keep = false,
  }: { memoriesOff: boolean; memoriesValue?: boolean; keep?: boolean },
): string {
  const owned = new Set(keep ? [] : found.owned)
  const targetMem = memoriesOff ? false : memoriesValue
  const lines: string[] = []
  found.lines.forEach((line, index) => {
    if (owned.has(index)) return
    // 去掉一段之后，它前后的空行并成一行
    if (line === '' && owned.has(index - 1) && (lines.at(-1) ?? '') === '') return
    if (
      targetMem !== undefined &&
      found.memories &&
      found.memories.value !== targetMem &&
      index === found.memories.index
    ) {
      const [, head, , tail] = found.memories.parts
      lines.push(`${head}${targetMem ? 'true' : 'false'}${tail}`)
    } else lines.push(line)
  })
  if (!owned.size && !block) return lines.join(found.eol)
  // 文件以一个换行结尾，新的一段前面空一行
  while (lines.length && lines.at(-1) === '') lines.pop()
  if (block) lines.push(...(lines.length ? [''] : []), ...block)
  return lines.length ? `${lines.join(found.eol)}${found.eol}` : ''
}

// 现在的 config.toml 里有没有写着访问密钥：有的话不留备份，免得撤销、换访问密钥之后旧的还留在备份里
function holdsKey(found: CodexScan): boolean {
  return Boolean(blockValues(found)?.key)
}

// 记下的用户输入（钩子在每轮提交时写的）：撤销时一起删掉
async function removePendingTurns(env: Env): Promise<void> {
  const dirs = [join(profileDir(env), 'codex-state')]
  const data = join(codexHome(env), 'plugins', 'data')
  for (const name of await readdir(data).catch(() => [] as string[])) {
    if (name.startsWith('kioku-')) dirs.push(join(data, name, 'turns'))
  }
  for (const dir of dirs) await rm(dir, { recursive: true, force: true }).catch(() => {})
}

// 地址只打印协议、主机与路径；解析不了的压成一行再打印
function shown(url: string): string {
  try {
    return shownUrl(url)
  } catch {
    return plainText(url)
  }
}

function nextSteps(cmd: string, t: ReturnType<typeof tFor>): string {
  return t('adapters.codex.nextSteps', { cmd, marketplace: MARKETPLACE })
}

async function undo({ dryRun }: SetupOptions, { env, out }: SetupIo): Promise<number> {
  const t = tFor(resolveCliLocale(env))
  const file = join(codexHome(env), 'config.toml')
  const text = await readText(file)
  const found = scanConfig(text)
  const state = await readPlatformSetupState('codex', env)
  const memRec = state.values['features.memories']
  const restoreMemories = Boolean(
    memRec &&
    memRec.existed &&
    memRec.before === true &&
    memRec.written === false &&
    found.memories &&
    found.memories.value === false,
  )
  const profile = profileFile('codex', env)
  const cmd = formatPlatformCmd('codex', env)
  if (!found.owned.length && !restoreMemories) {
    out.write(`${t('adapters.codex.undoNoMcp', { file })}\n`)
  } else {
    if (found.owned.length)
      out.write(`${t('adapters.codex.undoRemoveMcp', { file, server: SERVER })}\n`)
    else out.write(`${file}\n`)
    if (restoreMemories) out.write(`${t('adapters.codex.undoMemoriesRestored')}\n`)
    if (!dryRun) {
      // 现在的文件里写着访问密钥，不留备份
      await safeWrite(
        file,
        rewrite(found, null, {
          memoriesOff: false,
          ...(restoreMemories ? { memoriesValue: true } : {}),
        }),
        text,
        { backup: false },
      )
    }
  }
  if (found.unsupported) {
    out.write(`${t('adapters.codex.undoUnsupported', { file })}\n`)
  }
  if (dryRun) {
    out.write(
      `${t('adapters.common.profileDelete', { profile })}\n${t('adapters.common.dryRunNoWrite')}\n`,
    )
  } else {
    if (await removeFileIfCreatedAndEmpty('codex', file, 'text', env)) {
      out.write(`${t('adapters.common.emptyFileRemoved', { file })}\n`)
    }
    if (await removeProfile('codex', env)) {
      out.write(`${t('adapters.common.profileDeleted', { profile })}\n`)
    }
    await removePendingTurns(env)
    if (await backupFileExists(file)) {
      out.write(`${t('adapters.common.undoBackupHint', { file })}\n`)
    }
    await clearPlatformSetupState('codex', env).catch(() => {})
    await clearDefaultPlatformIf('codex', env).catch(() => {})
  }
  if (restoreMemories) out.write(`${t('adapters.codex.undoMemoriesRestoredNote')}\n`)
  else out.write(`${t('adapters.codex.undoMemoriesNote', { cmd })}\n`)
  out.write(`${t('adapters.codex.undoUninstallHint', { cmd })}\n`)
  return 0
}

export async function setupCodex(options: SetupOptions, io: SetupIo): Promise<number> {
  const { env, out } = io
  if (options.undo) return undo(options, io)
  const t = tFor(resolveCliLocale(env))
  const file = join(codexHome(env), 'config.toml')
  const cmd = formatPlatformCmd('codex', env)

  const checkSupported = (parsed: ReturnType<typeof scanConfig>) => {
    if (!parsed.unsupported) return
    throw new KiokuFailure(t('adapters.codex.unsupportedConfig', { file }))
  }
  // 要走浏览器授权时先看这个：访问密钥签发了却写不进去的话，会留下一个没人拿着的
  const { url, key, saved } = await resolveTarget({ id: 'codex', name: 'Codex' }, options, {
    ...io,
    beforeLogin: () => preflightCodex({ env }),
  })
  // 浏览器授权可能耗时较长，授权后再重新读一遍 config.toml 避免 TOCTOU 覆盖并发改动
  const text = await readText(file)
  const found = scanConfig(text)
  checkSupported(found)

  const before = blockValues(found)
  const sameBlock = Boolean(before && key && before.url === url && before.key === key)
  const changes: string[] = []
  if (!sameBlock) {
    const was = !before
      ? t('adapters.common.unset')
      : before.rawUrl
        ? shown(before.rawUrl)
        : t('adapters.common.unrecognized')
    // 地址没变时只是换访问密钥，不把同一个地址写两遍
    if (before?.url === url) changes.push(t('adapters.codex.rotateKeyChange', { server: SERVER }))
    else {
      changes.push(
        t('adapters.common.kvChange', {
          key: SERVER,
          before: was,
          after: `${shown(url)}/v1/mcp`,
        }),
      )
    }
  }
  if (found.memories?.value) {
    changes.push(
      t('adapters.common.kvChange', {
        key: 'features.memories',
        before: 'true',
        after: 'false',
      }),
    )
  }
  const profile = profileFile('codex', env)
  const sameProfile = Boolean(saved && saved.url === url && saved.key === key)

  if (!changes.length) out.write(`${t('adapters.common.fileNoChange', { file })}\n`)
  else out.write(`${file}\n${changes.join('\n')}\n`)
  if (!sameProfile) out.write(`${t('adapters.common.profileWrite', { profile })}\n`)
  if (options.dryRun) {
    out.write(`${t('adapters.common.dryRunNoWrite')}\n`)
    return 0
  }
  if (changes.length) {
    const body = sameBlock
      ? rewrite(found, null, { memoriesOff: true, keep: true })
      : rewrite(found, blockOf({ url, key }), { memoriesOff: true })
    const backedUp = await safeWrite(file, body, text, {
      backup: !holdsKey(found) && !hasInlineSecret(text),
    })
    await recordSetupFile('codex', file, text !== null, env).catch(() => {})
    if (found.memories?.value) {
      await recordSetupValue(
        'codex',
        'features.memories',
        { existed: true, before: true, written: false },
        env,
      ).catch(() => {})
    }
    if (backedUp) out.write(`${t('adapters.common.settingsBackupCreated', { file })}\n`)
  }
  if (!sameProfile) await writeProfile('codex', { url, key }, env)
  if (found.memoriesUnknown) {
    out.write(`${t('adapters.codex.featuresUnknownWarn', { file, cmd })}\n`)
  }
  out.write(
    `${t('adapters.codex.setupDone')}\n${found.plugin || io.hints === false ? '' : nextSteps(cmd, t)}`,
  )
  return 0
}

// kioku login 申请之前先看：config.toml 写不写得进去
export async function preflightCodex({ env }: { env: Env }): Promise<void> {
  const t = tFor(resolveCliLocale(env))
  const file = join(codexHome(env), 'config.toml')
  if (scanConfig(await readText(file)).unsupported) {
    throw new KiokuFailure(t('adapters.codex.unsupportedConfig', { file }))
  }
}

export async function inspectCodex(
  { env }: { env: Env },
  { ok, warn, bad, note }: InspectCallbacks,
): Promise<void> {
  const t = tFor(resolveCliLocale(env))
  const file = join(codexHome(env), 'config.toml')
  const found = scanConfig(await readText(file))
  const profile = await readProfile('codex', env).catch(() => null)
  const cmd = formatPlatformCmd('codex', env)
  if (!profile) {
    warn(t('adapters.codex.inspect.missingProfile'))
  }

  const block = blockValues(found)
  if (found.unsupported) {
    warn(t('adapters.codex.inspect.unsupportedMcp', { file }))
  } else if (!block) {
    warn(t('adapters.codex.inspect.missingMcp', { file }))
  } else if (profile && (block.url !== profile.url || block.key !== profile.key)) {
    bad(t('adapters.codex.inspect.mcpMismatch', { file }))
  } else ok(t('adapters.codex.inspect.mcpOk'))

  if (found.plugin) ok(t('adapters.codex.inspect.pluginOk'))
  else {
    warn(t('adapters.codex.inspect.pluginMissing', { cmd, marketplace: MARKETPLACE }))
  }
  note(t('adapters.codex.inspect.hooksTrustNote'))

  if (found.memoriesUnknown && !found.memories) {
    warn(t('adapters.codex.inspect.featuresUnknown', { file, cmd }))
  } else if (found.memories?.value) {
    warn(t('adapters.codex.inspect.memoriesOn'))
  } else ok(t('adapters.codex.inspect.memoriesOff'))
}

// 给向导的面板：插件启用没有、自带的 Memories 关了没有（null 是认不出）
export async function statusCodex({ env }: { env: Env }): Promise<PlatformStatus> {
  const found = scanConfig(await readText(join(codexHome(env), 'config.toml')))
  const memory = found.memories?.value
    ? 'on'
    : found.memoriesUnknown && !found.memories
      ? null
      : 'off'
  return { plugin: found.plugin, memory }
}
