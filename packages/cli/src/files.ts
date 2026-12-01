// kioku setup 读写平台设置文件的共用部分。设置文件是用户的，里面还有别的工具写的内容，平台自己也随时在改它，
// 所以：读不懂的不动它，符号链接改它指向的文件，先写临时文件，改名之前确认没有别人刚改过，备份只留第一份

import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { KiokuFailure, errorKind } from './core.ts'
import { getLocale, tFor, type Locale } from './i18n/index.ts'

export type JsonSettings = Record<string, unknown>

// 读文件的原文；没有这个文件时为 null
export async function readText(file: string, locale: Locale = getLocale()): Promise<string | null> {
  try {
    return await readFile(file, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code === 'ENOENT') return null
    throw new KiokuFailure(
      tFor(locale)('common.files.readFailed', { file, kind: errorKind(err, locale) }),
    )
  }
}

// 读 JSON 的设置文件：没有这个文件、或者文件是空的，按空的设置；内容不是 JSON 对象时不动它，报错。
// text 是读到的原文，没有这个文件时为 null
export async function readSettings(
  file: string,
  locale: Locale = getLocale(),
): Promise<{ settings: JsonSettings; text: string | null }> {
  const text = await readText(file, locale)
  if (text === null) return { settings: {}, text: null }
  // 开头的 BOM 不算内容
  const body = text.replace(/^\uFEFF/, '')
  if (!body.trim()) return { settings: {}, text }
  let settings: unknown
  try {
    settings = JSON.parse(body)
  } catch {
    settings = null
  }
  if (settings === null || typeof settings !== 'object' || Array.isArray(settings)) {
    throw new KiokuFailure(tFor(locale)('common.files.notJsonObject', { file }))
  }
  return { settings: settings as JsonSettings, text }
}

// 沿用原文件的缩进（取第一处，没有就用两个空格）、换行符和结尾有没有换行；别的排版按 JSON 的默认写法
export function serialize(settings: JsonSettings, text: string | null): string {
  const indent = /\n([ \t]+)"/.exec(text ?? '')?.[1] ?? '  '
  const eol = text?.includes('\r\n') ? '\r\n' : '\n'
  const tail = text === null || !text.trim() || /\n$/.test(text) ? eol : ''
  return JSON.stringify(settings, null, indent).replaceAll('\n', eol) + tail
}

// 把 body 写成设置文件的新内容，返回这次有没有留备份。text 是开始时读到的原文，没有这个文件时为 null。
// - 设置文件是符号链接时改它指向的文件，不把链接换成普通文件。
// - 先写临时文件再改名：写到一半被打断时原来的设置还在；失败时临时文件删掉。
// - 改名之前再读一次，和开始时读到的不一样就不写：别的程序刚改过，写下去会盖掉它的改动。
// - 备份只留第一份：之后再改时不覆盖，最早的原文件才留得住。原文里有不该多留一份的内容时（backup 为假）不备份。
// 权限沿用原文件的，新建的只给本人
export async function safeWrite(
  file: string,
  body: string,
  text: string | null,
  { backup = true, locale = getLocale() }: { backup?: boolean; locale?: Locale } = {},
): Promise<boolean> {
  const tr = tFor(locale)
  let target = file
  let temp: string | undefined
  try {
    if (text === null) await mkdir(dirname(file), { recursive: true })
    else target = await realpath(file)
    const mode = text === null ? 0o600 : (await stat(target)).mode & 0o777
    temp = `${target}.${randomUUID()}.tmp`
    await writeFile(temp, body, { mode, flag: 'wx' })
    const current = await readFile(target, 'utf8').catch((err: unknown) => {
      if ((err as NodeJS.ErrnoException | null)?.code === 'ENOENT') return null
      throw err
    })
    if (current !== text) {
      throw new KiokuFailure(tr('common.files.changedConcurrently', { file }))
    }
    let backedUp = false
    if (text !== null && backup) {
      try {
        await copyFile(target, `${file}.kioku-backup`, constants.COPYFILE_EXCL)
        backedUp = true
      } catch (err) {
        if ((err as NodeJS.ErrnoException | null)?.code !== 'EEXIST') throw err
      }
    }
    await rename(temp, target)
    return backedUp
  } catch (err) {
    if (temp) await rm(temp, { force: true }).catch(() => {})
    if (err instanceof KiokuFailure) throw err
    throw new KiokuFailure(tr('common.files.writeFailed', { file, kind: errorKind(err, locale) }))
  }
}

// 写回 JSON 的设置文件
export function writeSettings(
  file: string,
  settings: JsonSettings,
  text: string | null,
  locale: Locale = getLocale(),
): Promise<boolean> {
  return safeWrite(file, serialize(settings, text), text, { locale })
}

// 检查配置原文中是否带有明文凭据（Bearer、api_key、token、secret、password 或 kioku_ 前缀），
// 有的话不写入未加密的 .kioku-backup，以免把其他工具的凭据备份成明文文件
export function hasInlineSecret(text: string | null | undefined): boolean {
  if (!text) return false
  return (
    /\bBearer\s+\S+/i.test(text) ||
    /(?:authorization|api[_-]?token|api[_-]?key|token|secret|password)\s*["']?\s*[:=]\s*["']?[^"'\s#,}]+/i.test(
      text,
    ) ||
    /\bkioku_[A-Za-z0-9_-]{4,}/.test(text)
  )
}
