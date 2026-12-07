// 记录 kioku setup 首次改写平台配置时的文件存在性与开关前值（绝不存明文密钥），
// 供 --undo 精准还原改动项并回收由 Kioku 新建后变空的文件。

import { chmod, lstat, mkdir, realpath, rm } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'

import { readText, safeWrite } from './files.ts'
import { cliConfigDir } from './target.ts'
import type { Env } from './types.ts'

export interface SetupFileRecord {
  existedBefore: boolean
}

export interface SetupValueRecord {
  existed: boolean
  before?: unknown
  written: unknown
}

export interface PlatformSetupState {
  files: Record<string, SetupFileRecord>
  values: Record<string, SetupValueRecord>
}

interface SetupStateStore {
  platforms: Record<string, PlatformSetupState>
}

const STATE_FILENAME = 'setup-state.json'

function emptyPlatformState(): PlatformSetupState {
  return { files: {}, values: {} }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function normalizeKey(p: string): string {
  return process.platform === 'win32' ? p.toLowerCase() : p
}

async function canonicalPath(file: string): Promise<string> {
  try {
    return normalizeKey(await realpath(file))
  } catch {
    const parent = dirname(file)
    try {
      return normalizeKey(join(await realpath(parent), basename(file)))
    } catch {
      return normalizeKey(resolve(file))
    }
  }
}

export function setupStateFile(env: Env = process.env): string | null {
  const dir = cliConfigDir(env)
  return dir ? join(dir, STATE_FILENAME) : null
}

function parseStore(raw: string | null): SetupStateStore {
  if (!raw || !raw.trim()) return { platforms: {} }
  try {
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as unknown
    if (!isPlainObject(parsed) || !isPlainObject(parsed.platforms)) return { platforms: {} }
    const platforms: Record<string, PlatformSetupState> = {}
    for (const [id, entry] of Object.entries(parsed.platforms)) {
      if (!isPlainObject(entry)) continue
      const files: Record<string, SetupFileRecord> = {}
      if (isPlainObject(entry.files)) {
        for (const [pathKey, rec] of Object.entries(entry.files)) {
          if (isPlainObject(rec) && typeof rec.existedBefore === 'boolean') {
            files[pathKey] = { existedBefore: rec.existedBefore }
          }
        }
      }
      const values: Record<string, SetupValueRecord> = {}
      if (isPlainObject(entry.values)) {
        for (const [valKey, rec] of Object.entries(entry.values)) {
          if (isPlainObject(rec) && typeof rec.existed === 'boolean' && 'written' in rec) {
            values[valKey] = {
              existed: rec.existed,
              ...('before' in rec ? { before: rec.before } : {}),
              written: rec.written,
            }
          }
        }
      }
      if (Object.keys(files).length || Object.keys(values).length) {
        platforms[id] = { files, values }
      }
    }
    return { platforms }
  } catch {
    return { platforms: {} }
  }
}

async function readStoreWithRaw(
  env: Env,
): Promise<{ file: string; raw: string | null; store: SetupStateStore } | null> {
  const file = setupStateFile(env)
  if (!file) return null
  const raw = await readText(file).catch(() => null)
  return { file, raw, store: parseStore(raw) }
}

async function writeStore(file: string, raw: string | null, store: SetupStateStore): Promise<void> {
  if (!Object.keys(store.platforms).length) {
    if (raw !== null) await rm(file, { force: true }).catch(() => {})
    return
  }
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  const body = `${JSON.stringify(store, null, 2)}\n`
  await safeWrite(file, body, raw, { backup: false })
  await chmod(file, 0o600).catch(() => {})
}

export async function readPlatformSetupState(
  platformId: string,
  env: Env = process.env,
): Promise<PlatformSetupState> {
  const loaded = await readStoreWithRaw(env)
  const entry = loaded?.store.platforms[platformId]
  if (!entry) return emptyPlatformState()
  return {
    files: { ...entry.files },
    values: { ...entry.values },
  }
}

export async function recordSetupFile(
  platformId: string,
  file: string,
  existedBefore: boolean,
  env: Env = process.env,
): Promise<void> {
  const loaded = await readStoreWithRaw(env)
  if (!loaded) return
  const key = await canonicalPath(file)
  const current = loaded.store.platforms[platformId] ?? emptyPlatformState()
  if (Object.hasOwn(current.files, key)) return
  loaded.store.platforms[platformId] = {
    files: { ...current.files, [key]: { existedBefore } },
    values: current.values,
  }
  await writeStore(loaded.file, loaded.raw, loaded.store)
}

export async function recordSetupValue(
  platformId: string,
  key: string,
  record: SetupValueRecord,
  env: Env = process.env,
): Promise<void> {
  const loaded = await readStoreWithRaw(env)
  if (!loaded) return
  const current = loaded.store.platforms[platformId] ?? emptyPlatformState()
  const existing = current.values[key]
  const nextRecord: SetupValueRecord = existing
    ? {
        existed: existing.existed,
        ...('before' in existing ? { before: existing.before } : {}),
        written: record.written,
      }
    : {
        existed: record.existed,
        ...('before' in record ? { before: record.before } : {}),
        written: record.written,
      }
  if (existing && JSON.stringify(existing) === JSON.stringify(nextRecord)) return
  loaded.store.platforms[platformId] = {
    files: current.files,
    values: { ...current.values, [key]: nextRecord },
  }
  await writeStore(loaded.file, loaded.raw, loaded.store)
}

export async function clearPlatformSetupState(
  platformId: string,
  env: Env = process.env,
): Promise<void> {
  const loaded = await readStoreWithRaw(env)
  if (!loaded || !Object.hasOwn(loaded.store.platforms, platformId)) return
  delete loaded.store.platforms[platformId]
  await writeStore(loaded.file, loaded.raw, loaded.store)
}

export function isSemanticallyEmptyContent(text: string, format: 'json' | 'text'): boolean {
  const body = text.replace(/^\uFEFF/, '').trim()
  if (!body) return true
  if (format === 'text') return false
  try {
    const parsed = JSON.parse(body) as unknown
    return isPlainObject(parsed) && Object.keys(parsed).length === 0
  } catch {
    return false
  }
}

export async function removeFileIfCreatedAndEmpty(
  platformId: string,
  file: string,
  format: 'json' | 'text',
  env: Env = process.env,
): Promise<boolean> {
  const state = await readPlatformSetupState(platformId, env)
  const canon = await canonicalPath(file)
  const fallback = normalizeKey(resolve(file))
  const rec = state.files[canon] ?? state.files[fallback]
  if (!rec || rec.existedBefore !== false) return false
  const st = await lstat(file).catch(() => null)
  if (!st || !st.isFile() || st.isSymbolicLink()) return false
  const text = await readText(file).catch(() => null)
  if (text === null || !isSemanticallyEmptyContent(text, format)) return false
  await rm(file, { force: true })
  return true
}

export async function backupFileExists(file: string): Promise<boolean> {
  const st = await lstat(`${file}.kioku-backup`).catch(() => null)
  return Boolean(st?.isFile())
}
