import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { mode, posixOnly } from '../../../core/lib/__tests__/fakeCommand.mjs'
import {
  clearDefaultPlatformIf,
  cliPreferencesFile,
  readCliPreferences,
  writeCliPreferences,
} from '../identity.ts'
import {
  backupFileExists,
  clearPlatformSetupState,
  isSemanticallyEmptyContent,
  readPlatformSetupState,
  recordSetupFile,
  recordSetupValue,
  removeFileIfCreatedAndEmpty,
  setupStateFile,
} from '../setupState.ts'
import type { Env } from '../types.ts'

let dir: string
let env: Env

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'kioku-setup-state-'))
  env = {
    HOME: join(dir, 'home'),
    USERPROFILE: join(dir, 'home'),
    KIOKU_CONFIG_DIR: join(dir, 'kioku'),
  }
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('setupState', () => {
  it('recordSetupFile 首次写入生效且使用 0600 权限，clearPlatformSetupState 清空最后平台时删除文件', async () => {
    const target = join(dir, 'settings.json')
    await recordSetupFile('claude-code', target, false, env)
    await recordSetupFile('claude-code', target, true, env)

    const statePath = setupStateFile(env)!
    expect(existsSync(statePath)).toBe(true)
    expect(statSync(statePath).mode & 0o777).toBe(mode(0o600))

    const loaded = await readPlatformSetupState('claude-code', env)
    expect(Object.values(loaded.files)).toEqual([{ existedBefore: false }])

    await recordSetupFile('codex', join(dir, 'config.toml'), true, env)
    await clearPlatformSetupState('claude-code', env)
    expect(existsSync(statePath)).toBe(true)
    expect(await readPlatformSetupState('claude-code', env)).toEqual({ files: {}, values: {} })

    await clearPlatformSetupState('codex', env)
    expect(existsSync(statePath)).toBe(false)
  })

  it('recordSetupValue 保留最初 existed/before，仅更新 written', async () => {
    await recordSetupValue(
      'claude-code',
      'autoMemoryEnabled',
      { existed: true, before: true, written: false },
      env,
    )
    await recordSetupValue(
      'claude-code',
      'autoMemoryEnabled',
      { existed: false, before: false, written: 'updated' },
      env,
    )

    const loaded = await readPlatformSetupState('claude-code', env)
    expect(loaded.values.autoMemoryEnabled).toEqual({
      existed: true,
      before: true,
      written: 'updated',
    })
  })

  it('损坏的 setup-state.json 静默回退为空状态', async () => {
    const statePath = setupStateFile(env)!
    mkdirSync(join(dir, 'kioku'), { recursive: true })
    writeFileSync(statePath, '{ broken json')
    expect(await readPlatformSetupState('codex', env)).toEqual({ files: {}, values: {} })
  })

  it('isSemanticallyEmptyContent 与 removeFileIfCreatedAndEmpty 仅删除新建且为空的普通文件', async () => {
    expect(isSemanticallyEmptyContent('', 'text')).toBe(true)
    expect(isSemanticallyEmptyContent('  \n\t\r\n ', 'text')).toBe(true)
    expect(isSemanticallyEmptyContent('a = 1\n', 'text')).toBe(false)
    expect(isSemanticallyEmptyContent('', 'json')).toBe(true)
    expect(isSemanticallyEmptyContent(' { } \n', 'json')).toBe(true)
    expect(isSemanticallyEmptyContent('{"a":1}', 'json')).toBe(false)
    expect(isSemanticallyEmptyContent('[]', 'json')).toBe(false)

    const createdJson = join(dir, 'created.json')
    writeFileSync(createdJson, '{}\n')
    await recordSetupFile('opencode', createdJson, false, env)
    expect(await removeFileIfCreatedAndEmpty('opencode', createdJson, 'json', env)).toBe(true)
    expect(existsSync(createdJson)).toBe(false)

    const nonEmptyJson = join(dir, 'non-empty.json')
    writeFileSync(nonEmptyJson, '{"theme":"light"}\n')
    await recordSetupFile('opencode', nonEmptyJson, false, env)
    expect(await removeFileIfCreatedAndEmpty('opencode', nonEmptyJson, 'json', env)).toBe(false)
    expect(existsSync(nonEmptyJson)).toBe(true)

    const preExisting = join(dir, 'existing.toml')
    writeFileSync(preExisting, '\n  \n')
    await recordSetupFile('codex', preExisting, true, env)
    expect(await removeFileIfCreatedAndEmpty('codex', preExisting, 'text', env)).toBe(false)
    expect(existsSync(preExisting)).toBe(true)
  })

  posixOnly(
    'removeFileIfCreatedAndEmpty 拒绝删除符号链接，且 recordSetupFile 通过 realpath 归一化目录',
    async () => {
      const realDir = join(dir, 'real')
      const linkDir = join(dir, 'link-dir')
      mkdirSync(realDir, { recursive: true })
      symlinkSync(realDir, linkDir)

      const fileViaLink = join(linkDir, 'empty.toml')
      const fileViaReal = join(realDir, 'empty.toml')
      await recordSetupFile('codex', fileViaLink, false, env)
      writeFileSync(fileViaReal, '   \n')
      expect(await removeFileIfCreatedAndEmpty('codex', fileViaReal, 'text', env)).toBe(true)
      expect(existsSync(fileViaReal)).toBe(false)

      const realTarget = join(realDir, 'target.json')
      const symlinkFile = join(realDir, 'sym.json')
      writeFileSync(realTarget, '{}')
      symlinkSync(realTarget, symlinkFile)
      await recordSetupFile('claude-code', symlinkFile, false, env)
      expect(await removeFileIfCreatedAndEmpty('claude-code', symlinkFile, 'json', env)).toBe(false)
      expect(existsSync(symlinkFile)).toBe(true)
      expect(existsSync(realTarget)).toBe(true)
    },
  )

  it('backupFileExists 准确检测 .kioku-backup 普通文件', async () => {
    const file = join(dir, 'cfg.json')
    expect(await backupFileExists(file)).toBe(false)
    writeFileSync(`${file}.kioku-backup`, '{}')
    expect(await backupFileExists(file)).toBe(true)
  })
})

describe('clearDefaultPlatformIf', () => {
  it('命中时清除 defaultPlatform 并保留 serverUrl；仅剩 defaultPlatform 时删除 cli.json', async () => {
    await writeCliPreferences(
      { serverUrl: 'https://kioku.example.com', defaultPlatform: 'codex' },
      env,
    )
    expect(await clearDefaultPlatformIf('claude-code', env)).toBe(false)
    expect(await readCliPreferences(env)).toEqual({
      serverUrl: 'https://kioku.example.com',
      defaultPlatform: 'codex',
    })

    expect(await clearDefaultPlatformIf('codex', env)).toBe(true)
    expect(await readCliPreferences(env)).toEqual({ serverUrl: 'https://kioku.example.com' })

    await writeCliPreferences({ defaultPlatform: 'pi' }, env)
    expect(await clearDefaultPlatformIf('pi', env)).toBe(true)
    expect(existsSync(cliPreferencesFile(env)!)).toBe(false)
    expect(await clearDefaultPlatformIf('pi', env)).toBe(false)
  })
})
