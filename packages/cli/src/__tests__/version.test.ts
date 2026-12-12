import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  checkUpdates,
  DEFAULT_NPM_REGISTRY,
  distTagsUrl,
  readUpdateCache,
  resolveNpmRegistry,
  shouldAutoCheckUpdates,
  UPDATE_CACHE_TTL_MS,
  UPDATE_FAILURE_TTL_MS,
  updateCacheFile,
} from '../updateCheck.ts'
import {
  CLI_VERSION,
  compareCliUpdate,
  comparePluginUpdate,
  compareSemver,
  formatServerBuild,
  isDevCliRuntime,
  isEdgeVersion,
  parseSemver,
  readInstalledPluginVersion,
  readOpencodePluginVersionInfo,
} from '../version.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const CLI_ROOT = resolve(HERE, '..', '..')
const REPO_ROOT = resolve(CLI_ROOT, '..', '..')

let tmpDir: string

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'kioku-version-test-'))
})

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true })
})

function writeJson(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
}

function writeText(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content, 'utf8')
}

describe('全仓包与插件 manifest 版本一致性', () => {
  it('公开 npm 包与全部插件清单的版本与 @kioku-memory/cli 一致', () => {
    const cliPkg = JSON.parse(readFileSync(join(CLI_ROOT, 'package.json'), 'utf8')) as {
      version: string
    }
    expect(CLI_VERSION).toBe(cliPkg.version)
    // edge 临时发布只改公开包 version；常规仓库基线应为正式版 X.Y.Z 且全仓一致
    const expected = cliPkg.version.replace(/-edge\..+$/, '')

    const jsonManifests = [
      'packages/cli/package.json',
      'plugins/openclaw/package.json',
      'plugins/opencode/package.json',
      'plugins/gemini/gemini-extension.json',
      'plugins/zcode/marketplace.json',
      'plugins/claude-code/.claude-plugin/plugin.json',
      'plugins/codex/.codex-plugin/plugin.json',
      'plugins/agy/plugin.json',
      'plugins/zcode/.zcode-plugin/plugin.json',
      'plugins/pi/package.json',
      'plugins/omp/package.json',
      'plugins/dsh/package.json',
    ]
    for (const rel of jsonManifests) {
      const parsed = JSON.parse(readFileSync(join(REPO_ROOT, rel), 'utf8')) as {
        version?: unknown
        plugins?: Array<{ version?: unknown }>
      }
      expect(parsed.version, rel).toBe(expected)
      if (Array.isArray(parsed.plugins)) {
        for (const item of parsed.plugins) {
          if (item.version !== undefined) expect(item.version, `${rel} plugins[]`).toBe(expected)
        }
      }
    }

    const hermesYaml = readFileSync(join(REPO_ROOT, 'plugins/hermes/plugin.yaml'), 'utf8')
    expect(/^version:\s*(.+)$/m.exec(hermesYaml)?.[1]?.trim()).toBe(expected)

    const hermesPyproject = readFileSync(join(REPO_ROOT, 'plugins/hermes/pyproject.toml'), 'utf8')
    expect(/^version\s*=\s*"([^"]+)"/m.exec(hermesPyproject)?.[1]).toBe(expected)

    const hermesLock = readFileSync(join(REPO_ROOT, 'plugins/hermes/uv.lock'), 'utf8')
    const lockMatch = /\[\[package\]\]\r?\nname = "hermes-kioku"\r?\nversion = "([^"]+)"/.exec(
      hermesLock,
    )
    expect(lockMatch?.[1]).toBe(expected)
  })

  it.skipIf(process.platform === 'win32')(
    'bump-version.sh --dry-run 覆盖全部清单且不改动文件',
    () => {
      const before = readFileSync(
        join(REPO_ROOT, 'plugins/codex/.codex-plugin/plugin.json'),
        'utf8',
      )
      const output = execFileSync(
        'bash',
        [join(REPO_ROOT, 'scripts/bump-version.sh'), '--dry-run', '9.8.7'],
        { cwd: REPO_ROOT, encoding: 'utf8' },
      )
      for (const rel of [
        'packages/cli/package.json',
        'plugins/openclaw/package.json',
        'plugins/opencode/package.json',
        'plugins/gemini/gemini-extension.json',
        'plugins/zcode/marketplace.json',
        'plugins/claude-code/.claude-plugin/plugin.json',
        'plugins/codex/.codex-plugin/plugin.json',
        'plugins/agy/plugin.json',
        'plugins/zcode/.zcode-plugin/plugin.json',
        'plugins/pi/package.json',
        'plugins/omp/package.json',
        'plugins/dsh/package.json',
        'plugins/hermes/plugin.yaml',
        'plugins/hermes/pyproject.toml',
        'plugins/hermes/uv.lock',
      ]) {
        expect(output).toContain(`${rel}：`)
        expect(output).toContain('→ 9.8.7')
      }
      expect(readFileSync(join(REPO_ROOT, 'plugins/codex/.codex-plugin/plugin.json'), 'utf8')).toBe(
        before,
      )
    },
  )
})

describe('compareSemver / isEdgeVersion / isDevCliRuntime / formatServerBuild', () => {
  it('按 SemVer 2.0.0 正确比较正式版、edge 预览版与预发布边界', () => {
    expect(
      compareSemver('1.1.1-edge.20261201000000.g1111111', '1.1.1-edge.20261204000000.g2222222'),
    ).toBe(-1)
    expect(compareSemver('1.1.1-edge.20261204000000.g2222222', '1.1.1')).toBe(-1)
    expect(compareSemver('1.1.1', '1.1.1-edge.20261204000000.g2222222')).toBe(1)
    expect(compareSemver('1.1.0', '1.1.1-edge.20261201000000.g1111111')).toBe(-1)
    expect(compareSemver('1.0.0-rc.2', '1.0.0-rc.10')).toBe(-1)
    expect(compareSemver('1.0.0-1', '1.0.0-alpha')).toBe(-1)
    expect(compareSemver('1.0.0-alpha', '1.0.0-alpha.1')).toBe(-1)
    expect(compareSemver('v1.1.0', '1.1.0')).toBe(0)
    expect(compareSemver('1.1.0+build.1', '1.1.0+build.2')).toBe(0)
    expect(compareSemver('1.2.0', '1.10.0')).toBe(-1)
    expect(compareSemver('1.0.0-99999999999999999999', '1.0.0-100000000000000000000')).toBe(-1)

    for (const bad of ['', 'dev', 'edge', '1.1', '1.2.3.4', 'abc']) {
      expect(parseSemver(bad)).toBeNull()
      expect(compareSemver(bad, '1.1.0')).toBeNull()
      expect(compareSemver('1.1.0', bad)).toBeNull()
    }
  })

  it('准确识别 edge 版本与仓库源码运行态', () => {
    expect(isEdgeVersion('edge')).toBe(true)
    expect(isEdgeVersion('EDGE')).toBe(true)
    expect(isEdgeVersion('1.1.1-edge.20261204000000.gabcdef1')).toBe(true)
    expect(isEdgeVersion('v1.1.1-edge.1')).toBe(true)
    expect(isEdgeVersion('1.1.0')).toBe(false)
    expect(isEdgeVersion('1.1.0-rc.1')).toBe(false)
    expect(isEdgeVersion('dev')).toBe(false)
    expect(isEdgeVersion('')).toBe(false)

    expect(isDevCliRuntime(undefined)).toBe(false)
    expect(isDevCliRuntime(join(CLI_ROOT, 'src', 'index.ts'))).toBe(true)
    expect(isDevCliRuntime(join(CLI_ROOT, 'bin', 'kioku'))).toBe(true)

    const fakeNpmBin = join(tmpDir, 'lib', 'node_modules', '@kioku-memory', 'cli', 'bin', 'kioku')
    writeText(fakeNpmBin, '#!/usr/bin/env node\n')
    expect(isDevCliRuntime(fakeNpmBin)).toBe(false)

    const standaloneBin = join(tmpDir, 'standalone', 'bin', 'kioku')
    writeText(standaloneBin, '#!/usr/bin/env node\n')
    expect(isDevCliRuntime(standaloneBin)).toBe(false)
  })

  it('formatServerBuild 正确补 v、附短 commit、支持 compact 且不重复拼接', () => {
    expect(formatServerBuild('1.1.0', 'F740DD91234567890')).toBe('v1.1.0 (f740dd9)')
    expect(formatServerBuild('v1.1.0', 'f740dd9')).toBe('v1.1.0 (f740dd9)')
    expect(formatServerBuild('V1.1.0', 'f740dd9')).toBe('v1.1.0 (f740dd9)')
    expect(formatServerBuild('1.1.0')).toBe('v1.1.0')
    expect(formatServerBuild('1.1.0', null)).toBe('v1.1.0')
    expect(formatServerBuild('1.1.0', 'not-a-sha')).toBe('v1.1.0')
    expect(formatServerBuild('1.1.0', 'f740dd9', true)).toBe('v1.1.0')

    expect(formatServerBuild('edge', 'f740dd9abcdef')).toBe('edge (f740dd9)')
    expect(formatServerBuild('edge', 'f740dd9abcdef', true)).toBe('edge (f740dd9)')
    expect(formatServerBuild('edge')).toBe('edge')

    expect(formatServerBuild('v1.1.0-3-gf740dd9', 'f740dd9abcdef')).toBe('v1.1.0-3-gf740dd9')
    expect(formatServerBuild('f740dd9abcdef1234', 'f740dd9abcdef1234')).toBe('f740dd9')
    expect(formatServerBuild('1.1.1-edge.20261204000000.gf740dd9', 'f740dd9')).toBe(
      'v1.1.1-edge.20261204000000.gf740dd9',
    )
    expect(formatServerBuild('dev', 'f740dd9')).toBe('dev (f740dd9)')
    expect(formatServerBuild('DEV', 'f740dd9')).toBe('dev (f740dd9)')
    expect(formatServerBuild('dev', 'f740dd9', true)).toBe('dev')
    expect(formatServerBuild('1.3.0-dirty', 'f740dd9')).toBe('v1.3.0-dirty (f740dd9)')
    expect(formatServerBuild('1.3.0-dirty', 'f740dd9', true)).toBe('v1.3.0-dirty')
    expect(formatServerBuild('v1.3.0-5-gf740dd9-dirty', 'f740dd9abcdef')).toBe(
      'v1.3.0-5-gf740dd9-dirty',
    )
    expect(formatServerBuild('f740dd9abcdef1234-dirty', 'f740dd9abcdef1234')).toBe('f740dd9-dirty')
    expect(formatServerBuild('')).toBe('')
    expect(formatServerBuild('1.1.0\nfake')).not.toContain('\n')
  })
})

describe('readInstalledPluginVersion（纯文件读取，全平台）', () => {
  function baseEnv() {
    const home = join(tmpDir, 'home')
    const cfg = join(tmpDir, 'kioku-cfg')
    const xdgCache = join(tmpDir, 'xdg-cache')
    mkdirSync(home, { recursive: true })
    return {
      HOME: home,
      USERPROFILE: home,
      KIOKU_CONFIG_DIR: cfg,
      XDG_CONFIG_HOME: join(tmpDir, 'xdg-config'),
      XDG_CACHE_HOME: xdgCache,
    }
  }

  it('未安装或未知平台一律返回 null', async () => {
    const env = baseEnv()
    const cwd = join(tmpDir, 'work')
    mkdirSync(cwd, { recursive: true })
    for (const id of [
      'claude-code',
      'codex',
      'pi',
      'omp',
      'hermes',
      'openclaw',
      'dsh',
      'opencode',
      'gemini',
      'agy',
      'zcode',
      'unknown-platform',
    ]) {
      expect(await readInstalledPluginVersion(id, { env, cwd }), id).toBeNull()
    }
  })

  it('agy：优先托管标记版本，回退 plugin.json', async () => {
    const env = baseEnv()
    const dir = join(env.HOME, '.gemini', 'config', 'plugins', 'kioku')
    writeJson(join(dir, 'plugin.json'), { name: 'kioku', version: '1.0.0' })
    expect(await readInstalledPluginVersion('agy', { env, cwd: tmpDir })).toBe('1.0.0')

    writeJson(join(dir, '.kioku-managed.json'), {
      managedBy: '@kioku-memory/cli',
      version: '1.1.1-edge.20261204000000.g1234567',
    })
    expect(await readInstalledPluginVersion('agy', { env, cwd: tmpDir })).toBe(
      '1.1.1-edge.20261204000000.g1234567',
    )
  })

  it.skipIf(process.platform === 'win32')(
    'gemini：沿符号链接读取托管标记与 gemini-extension.json',
    async () => {
      const env = baseEnv()
      const staging = join(env.KIOKU_CONFIG_DIR, 'plugins', 'gemini')
      writeJson(join(staging, 'gemini-extension.json'), { name: 'kioku', version: '1.0.2' })
      const extParent = join(env.HOME, '.gemini', 'extensions')
      mkdirSync(extParent, { recursive: true })
      symlinkSync(staging, join(extParent, 'kioku'))

      expect(await readInstalledPluginVersion('gemini', { env, cwd: tmpDir })).toBe('1.0.2')

      writeJson(join(staging, '.kioku-managed.json'), {
        managedBy: '@kioku-memory/cli',
        version: '1.1.0',
      })
      expect(await readInstalledPluginVersion('gemini', { env, cwd: tmpDir })).toBe('1.1.0')
    },
  )

  it('zcode：优先 installed_plugins 实际副本，未启用时不误读孤立 staging', async () => {
    const env = baseEnv()
    const staging = join(env.KIOKU_CONFIG_DIR, 'plugins', 'zcode')
    writeJson(join(staging, '.kioku-managed.json'), {
      managedBy: '@kioku-memory/cli',
      version: '1.1.0',
    })
    // 未启用时返回 null
    expect(await readInstalledPluginVersion('zcode', { env, cwd: tmpDir })).toBeNull()

    // 仅 .zcode/v2/config.json 启用时回退 staging
    const desktopCfg = join(env.HOME, '.zcode', 'v2', 'config.json') // lint-comments: allow
    writeJson(desktopCfg, {
      enabledPlugins: { 'kioku@kioku': true },
    })
    expect(await readInstalledPluginVersion('zcode', { env, cwd: tmpDir })).toBe('1.1.0')

    // installed_plugins.json 指向旧副本时返回旧副本版本
    const installedCopy = join(tmpDir, 'zcode-copy')
    writeJson(join(installedCopy, '.zcode-plugin', 'plugin.json'), {
      name: 'kioku',
      version: '0.6.1',
    })
    writeJson(join(env.HOME, '.zcode', 'cli', 'plugins', 'installed_plugins.json'), {
      plugins: { 'kioku@kioku': { installPath: installedCopy, version: '1.1.0' } },
    })
    expect(await readInstalledPluginVersion('zcode', { env, cwd: tmpDir })).toBe('0.6.1')
  })

  it('openclaw：纯文件读取 package.json 与 openclaw.json installPath / version', async () => {
    const env = baseEnv()
    writeJson(join(env.HOME, '.openclaw', 'openclaw.json'), {
      plugins: { installs: { kioku: { version: '1.0.0' } } },
    })
    expect(await readInstalledPluginVersion('openclaw', { env, cwd: tmpDir })).toBe('1.0.0')

    const customDir = join(tmpDir, 'custom-claw')
    writeJson(join(customDir, 'package.json'), { name: '@kioku-memory/openclaw', version: '1.0.8' })
    writeJson(join(env.HOME, '.openclaw', 'openclaw.json'), {
      plugins: { installs: { kioku: { version: '1.0.0', installPath: customDir } } },
    })
    expect(await readInstalledPluginVersion('openclaw', { env, cwd: tmpDir })).toBe('1.0.8')
  })

  it('opencode：区分 opencode.json 锁定版本与缓存 package.json，两者并存取较旧者', async () => {
    const env = baseEnv()
    const cwd = join(tmpDir, 'proj')
    mkdirSync(cwd, { recursive: true })
    const ocCfg = join(env.XDG_CONFIG_HOME, 'opencode', 'opencode.json')
    const cachePkg = join(
      env.XDG_CACHE_HOME,
      'opencode',
      'node_modules',
      '@kioku-memory',
      'plugin-opencode',
      'package.json',
    )

    writeJson(ocCfg, { plugin: ['@kioku-memory/plugin-opencode'] })
    expect(await readOpencodePluginVersionInfo({ env, cwd })).toEqual({
      version: null,
      pinnedVersion: null,
      cachedVersion: null,
      configured: true,
      source: null,
    })

    writeJson(cachePkg, { name: '@kioku-memory/plugin-opencode', version: '1.0.5' })
    expect(await readOpencodePluginVersionInfo({ env, cwd })).toEqual({
      version: '1.0.5',
      pinnedVersion: null,
      cachedVersion: '1.0.5',
      configured: true,
      source: 'cache',
    })

    writeJson(ocCfg, { plugin: ['@kioku-memory/plugin-opencode@1.0.0'] })
    expect(await readOpencodePluginVersionInfo({ env, cwd })).toEqual({
      version: '1.0.0',
      pinnedVersion: '1.0.0',
      cachedVersion: '1.0.5',
      configured: true,
      source: 'pinned',
    })
    expect(await readInstalledPluginVersion('opencode', { env, cwd })).toBe('1.0.0')
  })

  it('opencode：支持读取用户级与项目级 opencode.jsonc（含注释与尾随逗号）', async () => {
    const env = baseEnv()
    const cwd = join(tmpDir, 'proj-jsonc')
    mkdirSync(cwd, { recursive: true })
    writeText(
      join(env.XDG_CONFIG_HOME, 'opencode', 'opencode.jsonc'),
      `{
        // 行注释
        "plugin": [
          "@kioku-memory/plugin-opencode@1.0.4", /* 块注释 */
        ],
      }\n`,
    )
    expect(await readOpencodePluginVersionInfo({ env, cwd })).toEqual({
      version: '1.0.4',
      pinnedVersion: '1.0.4',
      cachedVersion: null,
      configured: true,
      source: 'pinned',
    })
    expect(await readInstalledPluginVersion('opencode', { env, cwd })).toBe('1.0.4')

    // 项目级 opencode.jsonc 锁定更旧版本时取最旧
    writeText(
      join(cwd, 'opencode.jsonc'),
      `{
        "plugin": ["@kioku-memory/plugin-opencode@0.9.8",],
      }\n`,
    )
    expect(await readInstalledPluginVersion('opencode', { env, cwd })).toBe('0.9.8')
  })

  it('claude-code / codex / pi / hermes / dsh（多 profile 取最旧）', async () => {
    const env = baseEnv()
    const cwd = join(tmpDir, 'proj')
    mkdirSync(cwd, { recursive: true })

    // claude-code
    const ccDir = join(tmpDir, 'cc-plugin')
    writeJson(join(ccDir, '.claude-plugin', 'plugin.json'), { name: 'kioku', version: '1.0.3' })
    writeJson(join(env.HOME, '.claude', 'plugins', 'installed_plugins.json'), {
      plugins: {
        'kioku@kioku': [{ installPath: ccDir, enabled: true }],
        'kioku@disabled': [{ version: '0.5.0', enabled: false }],
      },
    })
    expect(await readInstalledPluginVersion('claude-code', { env, cwd })).toBe('1.0.3')

    // codex（缓存扫描取最新，installed_plugins 优先）
    writeJson(
      join(
        env.HOME,
        '.codex',
        'plugins',
        'cache',
        'kioku',
        '0.9.0',
        '.codex-plugin',
        'plugin.json',
      ),
      { name: 'kioku', version: '0.9.0' },
    )
    writeJson(
      join(
        env.HOME,
        '.codex',
        'plugins',
        'cache',
        'kioku',
        '1.0.4',
        '.codex-plugin',
        'plugin.json',
      ),
      { name: 'kioku', version: '1.0.4' },
    )
    expect(await readInstalledPluginVersion('codex', { env, cwd })).toBe('1.0.4')

    // pi（git 克隆目录与 @tag 锁定）
    writeJson(
      join(
        env.HOME,
        '.pi',
        'agent',
        'git',
        'github.com',
        'lonelyman0108',
        'kioku-plugins',
        'plugins',
        'pi',
        'package.json',
      ),
      { name: '@kioku-memory/plugin-pi', version: '1.1.0' },
    )
    expect(await readInstalledPluginVersion('pi', { env, cwd })).toBe('1.1.0')
    writeJson(join(env.HOME, '.pi', 'agent', 'settings.json'), {
      packages: ['git:github.com/lonelyman0108/kioku-plugins@v1.0.1'],
    })
    expect(await readInstalledPluginVersion('pi', { env, cwd })).toBe('1.0.1')

    // hermes（支持引号与行尾注释）
    writeText(
      join(env.HOME, '.hermes', 'plugins', 'kioku', 'plugin.yaml'),
      "name: kioku\nversion: '1.0.6' # release\n",
    )
    expect(await readInstalledPluginVersion('hermes', { env, cwd })).toBe('1.0.6')

    // dsh（多 profile 取最旧，跳过未在 bundles 登记的 profile）
    const dshProfiles = join(env.HOME, '.dsh', 'profiles')
    writeJson(join(dshProfiles, 'desktop', 'package.json'), {
      dsh: { profile: { bundles: ['kioku-plugins'] } },
    })
    writeJson(
      join(
        dshProfiles,
        'desktop',
        'node_modules',
        'kioku-plugins',
        'plugins',
        'dsh',
        'package.json',
      ),
      { name: '@kioku-memory/plugin-dsh', version: '1.0.0' },
    )
    writeJson(join(dshProfiles, 'tui', 'package.json'), {
      dsh: { profile: { bundles: ['kioku-plugins'] } },
    })
    writeJson(
      join(dshProfiles, 'tui', 'node_modules', 'kioku-plugins', 'plugins', 'dsh', 'package.json'),
      { name: '@kioku-memory/plugin-dsh', version: '1.1.0' },
    )
    writeJson(join(dshProfiles, 'unused', 'package.json'), {
      dsh: { profile: { bundles: ['other-plugin'] } },
    })
    writeJson(
      join(
        dshProfiles,
        'unused',
        'node_modules',
        'kioku-plugins',
        'plugins',
        'dsh',
        'package.json',
      ),
      { name: '@kioku-memory/plugin-dsh', version: '0.2.0' },
    )
    expect(await readInstalledPluginVersion('dsh', { env, cwd })).toBe('1.0.0')
  })
})

describe('comparePluginUpdate 与 compareCliUpdate', () => {
  it('内置托管平台（agy/gemini/zcode）正确计算 requiresCliUpgrade 与 canUpgradeWithCurrentCli', () => {
    expect(comparePluginUpdate('1.0.0', null, { platformId: 'agy', cliVersion: '1.1.0' })).toEqual({
      status: 'outdated',
      installed: '1.0.0',
      target: '1.1.0',
      requiresCliUpgrade: false,
      canUpgradeWithCurrentCli: true,
    })
    expect(
      comparePluginUpdate('1.1.0', '1.2.0', { platformId: 'gemini', cliVersion: '1.1.0' }),
    ).toEqual({
      status: 'outdated',
      installed: '1.1.0',
      target: '1.2.0',
      requiresCliUpgrade: true,
      canUpgradeWithCurrentCli: false,
    })
    expect(
      comparePluginUpdate('1.0.0', '1.2.0', { platformId: 'zcode', cliVersion: '1.1.0' }),
    ).toEqual({
      status: 'outdated',
      installed: '1.0.0',
      target: '1.2.0',
      requiresCliUpgrade: true,
      canUpgradeWithCurrentCli: true,
    })
    expect(
      comparePluginUpdate('1.1.0', '1.1.0', { platformId: 'agy', cliVersion: '1.1.0' }),
    ).toEqual({
      status: 'up-to-date',
      installed: '1.1.0',
      target: '1.1.0',
      requiresCliUpgrade: false,
      canUpgradeWithCurrentCli: false,
    })
    expect(
      comparePluginUpdate('1.2.0', '1.1.0', { platformId: 'agy', cliVersion: '1.1.0' }),
    ).toEqual({
      status: 'ahead',
      installed: '1.2.0',
      target: '1.1.0',
      requiresCliUpgrade: false,
      canUpgradeWithCurrentCli: false,
    })
    expect(comparePluginUpdate(null, '1.2.0', { platformId: 'agy', cliVersion: '1.1.0' })).toEqual({
      status: 'unknown',
      installed: null,
      target: '1.2.0',
      requiresCliUpgrade: true,
      canUpgradeWithCurrentCli: false,
    })
  })

  it('GitHub 仓库型平台只按正式版 version 比对，忽略预发布 edge 目标防误报', () => {
    expect(comparePluginUpdate('1.0.0', '1.1.0', { platformId: 'claude-code' })).toEqual({
      status: 'outdated',
      installed: '1.0.0',
      target: '1.1.0',
      requiresCliUpgrade: false,
      canUpgradeWithCurrentCli: true,
    })
    expect(
      comparePluginUpdate('1.1.0', '1.1.1-edge.20261204000000.g2222222', {
        platformId: 'claude-code',
      }),
    ).toEqual({
      status: 'unknown',
      installed: '1.1.0',
      target: null,
      requiresCliUpgrade: false,
      canUpgradeWithCurrentCli: false,
    })
    expect(comparePluginUpdate('1.0.0', '1.1.0')).toEqual({
      status: 'outdated',
      installed: '1.0.0',
      target: '1.1.0',
      requiresCliUpgrade: false,
      canUpgradeWithCurrentCli: true,
    })
  })

  it('compareCliUpdate 区分 stable 与 edge 渠道', () => {
    expect(
      compareCliUpdate('1.1.0', { latest: '1.2.0', edge: '1.2.1-edge.20261205000000.g1111111' }),
    ).toEqual({
      status: 'outdated',
      current: '1.1.0',
      target: '1.2.0',
      channel: 'latest',
    })
    expect(
      compareCliUpdate('1.1.1-edge.20261201000000.g1111111', {
        latest: '1.1.0',
        edge: '1.1.1-edge.20261204000000.g2222222',
      }),
    ).toEqual({
      status: 'outdated',
      current: '1.1.1-edge.20261201000000.g1111111',
      target: '1.1.1-edge.20261204000000.g2222222',
      channel: 'edge',
    })
    // 正式版 1.1.1 已追平并高于 1.1.1-edge.*，引导切回 latest
    expect(
      compareCliUpdate('1.1.1-edge.20261204000000.g2222222', {
        latest: '1.1.1',
        edge: '1.1.1-edge.20261204000000.g2222222',
      }),
    ).toEqual({
      status: 'outdated',
      current: '1.1.1-edge.20261204000000.g2222222',
      target: '1.1.1',
      channel: 'latest',
    })
  })
})

describe('updateCheck：镜像校验、门控与本地 TTL 缓存', () => {
  it('shouldAutoCheckUpdates 在 KIOKU_NO_UPDATE_CHECK / CI / VITEST 下返回 false', () => {
    expect(shouldAutoCheckUpdates({})).toBe(true)
    expect(shouldAutoCheckUpdates({ CI: 'false', VITEST: '0', KIOKU_NO_UPDATE_CHECK: '0' })).toBe(
      true,
    )
    expect(shouldAutoCheckUpdates({ KIOKU_NO_UPDATE_CHECK: '1' })).toBe(false)
    expect(shouldAutoCheckUpdates({ KIOKU_NO_UPDATE_CHECK: 'true' })).toBe(false)
    expect(shouldAutoCheckUpdates({ CI: 'true' })).toBe(false)
    expect(shouldAutoCheckUpdates({ CI: '1' })).toBe(false)
    expect(shouldAutoCheckUpdates({ VITEST: 'true' })).toBe(false)
  })

  it('resolveNpmRegistry 按优先级解析并拒绝非法协议、内嵌账密与查询串', () => {
    expect(resolveNpmRegistry({})).toEqual({ ok: true, url: DEFAULT_NPM_REGISTRY })
    expect(resolveNpmRegistry({ npm_config_registry: 'https://mirror.example.com/' })).toEqual({
      ok: true,
      url: 'https://mirror.example.com',
    })
    expect(
      resolveNpmRegistry({
        KIOKU_NPM_REGISTRY: 'https://custom.example.com/npm///',
        npm_config_registry: 'https://mirror.example.com',
      }),
    ).toEqual({ ok: true, url: 'https://custom.example.com/npm' })
    expect(distTagsUrl('https://mirror.example.com/')).toBe(
      'https://mirror.example.com/-/package/@kioku-memory/cli/dist-tags',
    )

    for (const bad of [
      'ftp://registry.example.com',
      'https://user:pass@registry.example.com',
      'https://registry.example.com?token=1',
      'https://registry.example.com#frag',
      'https://registry.example.com\nfoo',
      'not-a-url',
    ]) {
      expect(resolveNpmRegistry({ KIOKU_NPM_REGISTRY: bad }).ok, bad).toBe(false)
    }
  })

  it('缓存 12h 命中、force 强刷、失败保留旧 latest/edge 且退避 1h', async () => {
    const env = { KIOKU_CONFIG_DIR: join(tmpDir, 'cfg') }
    let clock = Date.parse('2026-12-01T00:00:00.000Z')
    let calls = 0
    let seenAuth: string | null = null
    let seenUrl = ''

    const okFetch: typeof fetch = async (input, init) => {
      calls++
      seenUrl = String(input)
      seenAuth = new Headers(init?.headers).get('authorization')
      expect(init?.redirect).toBe('manual')
      return new Response(
        JSON.stringify({
          latest: '1.2.0',
          edge: '1.2.1-edge.20261201000000.gabcdef1',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }

    const first = await checkUpdates({ env, fetchImpl: okFetch, now: () => clock })
    expect(first).toEqual({
      ok: true,
      source: 'network',
      registry: DEFAULT_NPM_REGISTRY,
      checkedAt: '2026-12-01T00:00:00.000Z',
      latest: '1.2.0',
      edge: '1.2.1-edge.20261201000000.gabcdef1',
    })
    expect(seenUrl).toBe('https://registry.npmjs.org/-/package/@kioku-memory/cli/dist-tags')
    expect(seenAuth).toBeNull()
    expect(calls).toBe(1)

    const cachePath = updateCacheFile(env)!
    if (process.platform !== 'win32') {
      expect(statSync(cachePath).mode & 0o777).toBe(0o600)
    }

    // 12h 内命中缓存不发请求
    clock += UPDATE_CACHE_TTL_MS - 1000
    const cached = await checkUpdates({ env, fetchImpl: okFetch, now: () => clock })
    expect(cached.source).toBe('cache')
    expect(cached.latest).toBe('1.2.0')
    expect(calls).toBe(1)

    // force 忽略缓存
    const forced = await checkUpdates({ env, force: true, fetchImpl: okFetch, now: () => clock })
    expect(forced.source).toBe('network')
    expect(calls).toBe(2)

    // 过期后请求失败：绝不覆盖已有 latest / edge，记录 lastError
    clock += UPDATE_CACHE_TTL_MS + 1000
    const failFetch: typeof fetch = async () => new Response('down', { status: 503 })
    const failed = await checkUpdates({ env, fetchImpl: failFetch, now: () => clock })
    expect(failed.ok).toBe(false)
    expect(failed.source).toBe('stale-cache')
    expect(failed.latest).toBe('1.2.0')
    expect(failed.edge).toBe('1.2.1-edge.20261201000000.gabcdef1')
    expect(failed.error?.code).toBe('http')
    expect(failed.error?.status).toBe(503)

    const persisted = await readUpdateCache(env)
    expect(persisted?.latest).toBe('1.2.0')
    expect(persisted?.edge).toBe('1.2.1-edge.20261201000000.gabcdef1')
    expect(persisted?.lastError?.code).toBe('http')

    // 1h 退避期内不重复发请求
    let retryCalls = 0
    const countFetch: typeof fetch = async () => {
      retryCalls++
      return new Response(JSON.stringify({ latest: '1.3.0' }), { status: 200 })
    }
    clock += UPDATE_FAILURE_TTL_MS - 1000
    const backedOff = await checkUpdates({ env, fetchImpl: countFetch, now: () => clock })
    expect(backedOff.ok).toBe(false)
    expect(backedOff.source).toBe('stale-cache')
    expect(retryCalls).toBe(0)

    // 超过 1h 后重试成功并清除 lastError
    clock += 2000
    const recovered = await checkUpdates({ env, fetchImpl: countFetch, now: () => clock })
    expect(recovered.ok).toBe(true)
    expect(recovered.source).toBe('network')
    expect(recovered.latest).toBe('1.3.0')
    expect(retryCalls).toBe(1)
    expect((await readUpdateCache(env))?.lastError).toBeUndefined()
  })

  it('处理重定向、超时、主动取消、损坏缓存与非法镜像源', async () => {
    const env = { KIOKU_CONFIG_DIR: join(tmpDir, 'cfg2') }
    writeText(updateCacheFile(env)!, '{broken json')
    expect(await readUpdateCache(env)).toBeNull()

    const redirectRes = await checkUpdates({
      env,
      force: true,
      fetchImpl: async () =>
        new Response(null, { status: 302, headers: { location: 'https://other.example.com' } }),
    })
    expect(redirectRes.ok).toBe(false)
    expect(redirectRes.error?.code).toBe('redirect')
    expect(redirectRes.error?.status).toBe(302)

    const timeoutRes = await checkUpdates({
      env,
      force: true,
      fetchImpl: async () => {
        const err = new Error('timeout')
        err.name = 'TimeoutError'
        throw err
      },
    })
    expect(timeoutRes.error?.code).toBe('timeout')

    // 主动取消不写入 lastError 退避
    const envAbort = { KIOKU_CONFIG_DIR: join(tmpDir, 'cfg-abort') }
    const ac = new AbortController()
    ac.abort()
    const aborted = await checkUpdates({
      env: envAbort,
      signal: ac.signal,
      fetchImpl: async () => {
        const err = new Error('aborted')
        err.name = 'AbortError'
        throw err
      },
    })
    expect(aborted.error?.code).toBe('aborted')
    expect(await readUpdateCache(envAbort)).toBeNull()

    // 非法镜像源返回 invalid-registry 且不破坏已有缓存
    await checkUpdates({
      env: envAbort,
      fetchImpl: async () => new Response(JSON.stringify({ latest: '1.1.0' }), { status: 200 }),
    })
    const badReg = await checkUpdates({
      env: { ...envAbort, KIOKU_NPM_REGISTRY: 'https://user:secret@registry.example.com' },
    })
    expect(badReg.ok).toBe(false)
    expect(badReg.source).toBe('stale-cache')
    expect(badReg.latest).toBe('1.1.0')
    expect(badReg.error?.code).toBe('invalid-registry')
  })

  it('切换不可达新镜像源时保留旧源缓存、不把旧源版本挂在新源下返回，并按 1h 退避', async () => {
    const cfgDir = join(tmpDir, 'cfg-switch')
    const baseEnv = { KIOKU_CONFIG_DIR: cfgDir }
    const brokenRegistry = 'https://broken.example.com'
    const switchedEnv = { KIOKU_CONFIG_DIR: cfgDir, KIOKU_NPM_REGISTRY: brokenRegistry }
    let clock = Date.parse('2026-12-01T00:00:00.000Z')

    // 先在默认官方源写入有效缓存
    await checkUpdates({
      env: baseEnv,
      now: () => clock,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ latest: '1.2.0', edge: '1.2.1-edge.20261201000000.gabcdef1' }),
          { status: 200 },
        ),
    })

    // 切到不可达新源：返回 source='none'、latest/edge 为 null，绝不把旧源版本错配到新源
    clock += 60_000
    let brokenCalls = 0
    const firstFail = await checkUpdates({
      env: switchedEnv,
      now: () => clock,
      fetchImpl: async () => {
        brokenCalls++
        return new Response('unavailable', { status: 503 })
      },
    })
    expect(brokenCalls).toBe(1)
    expect(firstFail).toEqual({
      ok: false,
      source: 'none',
      registry: brokenRegistry,
      checkedAt: null,
      latest: null,
      edge: null,
      error: {
        at: '2026-12-01T00:01:00.000Z',
        code: 'http',
        status: 503,
        registry: brokenRegistry,
      },
    })

    // 磁盘仍完整保留旧源 latest/edge 与归属 registry，同时落盘新源 lastError
    const persisted = await readUpdateCache(baseEnv)
    expect(persisted).toEqual({
      schemaVersion: 1,
      checkedAt: '2026-12-01T00:00:00.000Z',
      registry: DEFAULT_NPM_REGISTRY,
      latest: '1.2.0',
      edge: '1.2.1-edge.20261201000000.gabcdef1',
      lastError: {
        at: '2026-12-01T00:01:00.000Z',
        code: 'http',
        status: 503,
        registry: brokenRegistry,
      },
    })

    // 1h 退避期内再次检查新源：不重复发请求且同样不错配旧源版本
    clock += UPDATE_FAILURE_TTL_MS - 1000
    const backedOff = await checkUpdates({
      env: switchedEnv,
      now: () => clock,
      fetchImpl: async () => {
        brokenCalls++
        return new Response(JSON.stringify({ latest: '1.3.0' }), { status: 200 })
      },
    })
    expect(brokenCalls).toBe(1)
    expect(backedOff.ok).toBe(false)
    expect(backedOff.source).toBe('none')
    expect(backedOff.registry).toBe(brokenRegistry)
    expect(backedOff.latest).toBeNull()
    expect(backedOff.edge).toBeNull()

    // 切回默认官方源：原 12h 缓存仍可用，且不被新源 lastError 阻塞
    const backToDefault = await checkUpdates({
      env: baseEnv,
      now: () => clock,
      fetchImpl: async () => {
        throw new Error('should hit default cache')
      },
    })
    expect(backToDefault).toEqual({
      ok: true,
      source: 'cache',
      registry: DEFAULT_NPM_REGISTRY,
      checkedAt: '2026-12-01T00:00:00.000Z',
      latest: '1.2.0',
      edge: '1.2.1-edge.20261201000000.gabcdef1',
    })

    // 超过 1h 后对新源重试成功，切换缓存归属并清除 lastError
    clock += 2000
    const recovered = await checkUpdates({
      env: switchedEnv,
      now: () => clock,
      fetchImpl: async () => {
        brokenCalls++
        return new Response(JSON.stringify({ latest: '1.3.0' }), { status: 200 })
      },
    })
    expect(brokenCalls).toBe(2)
    expect(recovered).toEqual({
      ok: true,
      source: 'network',
      registry: brokenRegistry,
      checkedAt: new Date(clock).toISOString(),
      latest: '1.3.0',
      edge: null,
    })
    expect((await readUpdateCache(switchedEnv))?.lastError).toBeUndefined()
  })
})
