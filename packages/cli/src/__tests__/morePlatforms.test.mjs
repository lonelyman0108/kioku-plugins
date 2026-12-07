import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { doctor } from '../doctor.ts'
import { KiokuFailure } from '../core.ts'
import { PLATFORMS } from '../platforms.ts'
import { setup } from '../setup.ts'

const KEY = 'kioku_test_key'

let server
let base
let whoFamily = 'opencode'
beforeAll(async () => {
  server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        accountName: 'owner',
        key: {
          id: `key-${whoFamily}`,
          name: whoFamily,
          prefix: `kioku_${whoFamily}`,
          runtimeFamily: whoFamily,
          envs: [],
          allowedRealms: null,
          canWrite: true,
          canResolveCredentials: false,
        },
        client: {
          slug: whoFamily,
          name: whoFamily,
          runtimeFamily: whoFamily,
        },
      }),
    )
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
afterAll(() => new Promise((resolve) => server.close(resolve)))

let dir
let env
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'kioku-more-platforms-'))
  env = {
    HOME: join(dir, 'home'),
    KIOKU_CONFIG_DIR: join(dir, 'kioku'),
    OPENCODE_CONFIG_DIR: join(dir, 'opencode'),
    GEMINI_CLI_HOME: join(dir, 'gemini-home'),
    AGY_HOME: join(dir, 'agy'),
  }
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

async function run(command, args, { key = KEY } = {}) {
  let text = ''
  const io = {
    env,
    cwd: dir,
    out: { write: (chunk) => (text += chunk) },
    readKey: async () => key,
    login: null,
  }
  return { code: await command(args, io), text }
}

describe('opencode / gemini / agy 接入与检查', () => {
  it('kioku setup opencode 与 doctor opencode：写配置、--dry-run、损坏拒绝、--undo 不留残留', async () => {
    whoFamily = 'opencode'
    const dry = await run(setup, ['opencode', '--server-url', base, '--dry-run'])
    expect(dry.text).toContain('没有写入（--dry-run）')
    expect(existsSync(join(dir, 'opencode', 'opencode.json'))).toBe(false)

    const res = await run(setup, ['opencode', '--server-url', base])
    expect(res.code).toBe(0)
    expect(JSON.parse(readFileSync(join(dir, 'opencode', 'opencode.json'), 'utf8')).plugin).toEqual(
      ['@kioku-memory/plugin-opencode'],
    )
    expect(await PLATFORMS.opencode.status({ env, cwd: dir })).toEqual({
      plugin: true,
      memory: 'none',
    })

    // 项目里的 mcp.kioku 覆盖提醒
    writeFileSync(
      join(dir, 'opencode.json'),
      JSON.stringify({ mcp: { kioku: { type: 'remote' } } }),
    )
    const doc = await run(doctor, ['opencode'])
    expect(doc.code).toBe(0)
    expect(doc.text).toContain('✓ OpenCode 里登记了 kioku 插件')
    expect(doc.text).toContain('mcp.kioku')

    const undone = await run(setup, ['opencode', '--undo'])
    expect(undone.code).toBe(0)
    expect(existsSync(join(dir, 'opencode', 'opencode.json'))).toBe(false)
    expect(existsSync(join(dir, 'kioku', 'opencode.json'))).toBe(false)

    // 坏配置在 --undo 时也应先报错且不动文件
    writeFileSync(join(dir, 'opencode', 'opencode.json'), JSON.stringify({ plugin: 'not-array' }))
    await expect(run(setup, ['opencode', '--undo'])).rejects.toThrow(KiokuFailure)
  })

  it('kioku setup gemini 与 doctor gemini：配置 mcpServers.kioku（httpUrl）、备份不漏访问密钥、--undo 保住用户空 mcpServers', async () => {
    whoFamily = 'gemini'
    mkdirSync(join(dir, 'gemini-home', '.gemini', 'extensions', 'kioku'), { recursive: true })
    writeFileSync(
      join(dir, 'gemini-home', '.gemini', 'extensions', 'kioku', 'gemini-extension.json'),
      JSON.stringify({ name: 'kioku' }),
    )
    const settingsPath = join(dir, 'gemini-home', '.gemini', 'settings.json')
    writeFileSync(
      settingsPath,
      JSON.stringify({ theme: 'Default', excludeTools: ['run_shell_command'] }),
    )

    const res = await run(setup, ['gemini', '--server-url', base])
    expect(res.code).toBe(0)
    expect(await PLATFORMS.gemini.status({ env, cwd: dir })).toEqual({
      plugin: true,
      memory: 'off',
    })
    // 第一次改造原文件不包含密钥，可备份；换密钥再改时不把旧密钥写入备份
    expect(readFileSync(`${settingsPath}.kioku-backup`, 'utf8')).not.toContain(KEY)
    writeFileSync(
      settingsPath,
      JSON.stringify({
        theme: 'Default',
        mcpServers: {
          kioku: {
            httpUrl: `${base}/v1/mcp`,
            headers: { Authorization: 'Bearer kioku_old_secret' },
          },
        },
        excludeTools: ['save_memory'],
      }),
    )
    await run(setup, ['gemini', '--undo'])
    expect(readFileSync(`${settingsPath}.kioku-backup`, 'utf8')).not.toContain('kioku_old_secret')

    // 空 mcpServers 时 --undo 不无端删除用户键
    writeFileSync(settingsPath, JSON.stringify({ mcpServers: {} }))
    const noopUndo = await run(setup, ['gemini', '--undo'])
    expect(noopUndo.text).toContain('不用改')
    expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual({ mcpServers: {} })

    expect(await PLATFORMS.gemini.status({ env, cwd: dir })).toEqual({
      plugin: true,
      memory: 'on',
    })
  })

  it('kioku setup agy 与 doctor agy：配置 mcp_config.json（Streamable HTTP）、轮换密钥不留旧密钥备份', async () => {
    whoFamily = 'agy'
    mkdirSync(join(dir, 'agy', 'plugins', 'kioku'), { recursive: true })
    writeFileSync(
      join(dir, 'agy', 'plugins', 'kioku', 'plugin.json'),
      JSON.stringify({ name: 'kioku' }),
    )
    const mcpPath = join(dir, 'agy', 'mcp_config.json')
    writeFileSync(mcpPath, JSON.stringify({ mcpServers: { other: { command: 'x' } } }))

    const res = await run(setup, ['agy', '--server-url', base])
    expect(res.code).toBe(0)
    const mcpCfg = JSON.parse(readFileSync(mcpPath, 'utf8'))
    expect(mcpCfg).toEqual({
      mcpServers: {
        other: { command: 'x' },
        kioku: { url: `${base}/v1/mcp`, headers: { Authorization: `Bearer ${KEY}` } },
      },
    })
    expect(await PLATFORMS.agy.status({ env, cwd: dir })).toEqual({
      plugin: true,
      memory: 'none',
    })

    const doc = await run(doctor, ['agy'])
    expect(doc.code).toBe(0)
    expect(doc.text).toContain('✓ Antigravity 已安装 kioku 插件')

    await run(setup, ['agy', '--undo'])
    expect(JSON.parse(readFileSync(mcpPath, 'utf8'))).toEqual({
      mcpServers: { other: { command: 'x' } },
    })

    // 缺少 url 时 doctor 准确提醒而不是报错崩溃
    writeFileSync(mcpPath, JSON.stringify({ mcpServers: { kioku: { httpUrl: base } } }))
    const warnDoc = await run(doctor, ['agy'])
    expect(warnDoc.text).toContain('缺少 url')

    // 原配置含其他服务的 Bearer 密钥时不落 .kioku-backup
    rmSync(`${mcpPath}.kioku-backup`, { force: true })
    writeFileSync(
      mcpPath,
      JSON.stringify({
        mcpServers: {
          other: {
            url: 'http://127.0.0.1:9/mcp',
            headers: { Authorization: 'Bearer other_secret' },
          },
        },
      }),
    )
    const secretSafe = await run(setup, ['agy', '--server-url', base])
    expect(secretSafe.code).toBe(0)
    expect(existsSync(`${mcpPath}.kioku-backup`)).toBe(false)
  })

  it('Antigravity：识别 config.json 插件禁用状态，巡检并撤销旧版 antigravity/mcp_config.json 残留', async () => {
    whoFamily = 'agy'
    const defaultEnv = {
      HOME: join(dir, 'home'),
      KIOKU_CONFIG_DIR: join(dir, 'kioku'),
    }
    const agyDir = join(dir, 'home', '.gemini', 'config')
    mkdirSync(join(agyDir, 'plugins', 'kioku'), { recursive: true })
    writeFileSync(
      join(agyDir, 'plugins', 'kioku', 'plugin.json'),
      JSON.stringify({ name: 'kioku' }),
    )
    writeFileSync(
      join(agyDir, 'config.json'),
      JSON.stringify({ plugins: { kioku: { enabled: false } } }),
    )

    const legacyAppMcp = join(dir, 'home', '.gemini', 'antigravity', 'mcp_config.json')
    mkdirSync(join(dir, 'home', '.gemini', 'antigravity'), { recursive: true })
    writeFileSync(
      legacyAppMcp,
      JSON.stringify({
        mcpServers: { kioku: { url: 'http://127.0.0.1:9/v1/mcp' }, keep: { url: 'x' } },
      }),
    )

    // config.json 禁用时 status 返回 plugin: false，doctor 报告禁用与旧版残留
    expect(await PLATFORMS.agy.status({ env: defaultEnv, cwd: dir })).toEqual({
      plugin: false,
      memory: 'none',
    })
    let setupText = ''
    await setup(['agy', '--server-url', base], {
      env: defaultEnv,
      cwd: dir,
      out: { write: (c) => (setupText += c) },
      readKey: async () => KEY,
      login: null,
    })
    expect(setupText).toContain('Antigravity 已配好')

    let docText = ''
    await doctor(['agy'], {
      env: defaultEnv,
      cwd: dir,
      out: { write: (c) => (docText += c) },
    })
    expect(docText).toContain('处于禁用状态')
    expect(docText).toContain('旧版 Antigravity 配置')

    // --undo 一并清理旧版 mcp_config.json 中的 kioku（保留其他服务）
    let undoText = ''
    await PLATFORMS.agy.setup(
      { dryRun: false, undo: true, check: false },
      {
        env: defaultEnv,
        cwd: dir,
        out: { write: (c) => (undoText += c) },
        readKey: async () => '',
        plain: (s) => s,
        login: null,
        hints: false,
      },
    )
    expect(undoText).toContain('去掉旧版残留的 mcpServers.kioku')
    expect(undoText).not.toContain('若需卸载插件目录')
    expect(JSON.parse(readFileSync(legacyAppMcp, 'utf8'))).toEqual({
      mcpServers: { keep: { url: 'x' } },
    })
  })

  it('Gemini CLI：--undo 在扩展未启用时回收托管插件缓存目录', async () => {
    whoFamily = 'gemini'
    const managedDir = join(dir, 'kioku', 'plugins', 'gemini')
    mkdirSync(managedDir, { recursive: true })
    writeFileSync(
      join(managedDir, '.kioku-managed.json'),
      JSON.stringify({ name: 'kioku', managedBy: '@kioku-memory/cli', version: '0.6.0' }),
    )
    const undone = await run(setup, ['gemini', '--undo'])
    expect(undone.code).toBe(0)
    expect(undone.text).toContain('已清理托管的 Gemini CLI 扩展缓存目录')
    expect(existsSync(managedDir)).toBe(false)
  })

  it('opencode / gemini / agy 支持 zh-CN、zh-TW 与 en 三语言 setup / doctor / undo', async () => {
    const cases = [
      {
        locale: 'zh-CN',
        opencodeDone: 'OpenCode 已配好',
        opencodeOk: 'OpenCode 里登记了 kioku 插件',
        geminiDone: 'Gemini CLI 已配好',
        geminiOff: 'Gemini CLI 自带的 save_memory 已停用（excludeTools）',
        agyDone: 'Antigravity 已配好',
        agyMcp: '里的 mcpServers.kioku 已配好',
      },
      {
        locale: 'zh-TW',
        opencodeDone: 'OpenCode 已設定完成',
        opencodeOk: 'OpenCode 已登記 kioku 外掛',
        geminiDone: 'Gemini CLI 已設定完成',
        geminiOff: 'Gemini CLI 內建的 save_memory 已停用（excludeTools）',
        agyDone: 'Antigravity 已設定完成',
        agyMcp: '中的 mcpServers.kioku 已設定完成',
      },
      {
        locale: 'en',
        opencodeDone: 'OpenCode configured',
        opencodeOk: 'OpenCode kioku plugin is registered',
        geminiDone: 'Gemini CLI configured',
        geminiOff: 'Gemini CLI built-in save_memory is disabled (excludeTools)',
        agyDone: 'Antigravity configured',
        agyMcp: 'is configured',
      },
    ]

    for (const item of cases) {
      env = { ...env, KIOKU_LANG: item.locale }

      whoFamily = 'opencode'
      const ocSetup = await run(setup, ['opencode', '--server-url', base])
      expect(ocSetup.text).toContain(item.opencodeDone)
      expect((await run(doctor, ['opencode'])).text).toContain(item.opencodeOk)
      expect((await run(setup, ['opencode', '--undo'])).code).toBe(0)

      whoFamily = 'gemini'
      const gmSetup = await run(setup, ['gemini', '--server-url', base])
      expect(gmSetup.text).toContain(item.geminiDone)
      expect((await run(doctor, ['gemini'])).text).toContain(item.geminiOff)
      expect((await run(setup, ['gemini', '--undo'])).code).toBe(0)

      whoFamily = 'agy'
      const agySetup = await run(setup, ['agy', '--server-url', base])
      expect(agySetup.text).toContain(item.agyDone)
      expect((await run(doctor, ['agy'])).text).toContain(item.agyMcp)
      expect((await run(setup, ['agy', '--undo'])).code).toBe(0)
    }
  })

  it('精确撤销：Gemini 保留原有 save_memory 并清理自定义状态目录；AGY 清理 antigravity-cli 与恢复 plugins.kioku；OpenCode 覆盖 jsonc/项目配置与缓存提示', async () => {
    // Gemini：原已有 save_memory，--undo 保留；清理 KIOKU_GEMINI_STATE
    whoFamily = 'gemini'
    const customState = join(dir, 'custom-gemini-state')
    mkdirSync(customState, { recursive: true })
    writeFileSync(join(customState, 'turn.json'), '{}')
    const gemSettings = join(dir, 'gemini-home', '.gemini', 'settings.json')
    mkdirSync(join(dir, 'gemini-home', '.gemini'), { recursive: true })
    writeFileSync(gemSettings, JSON.stringify({ excludeTools: ['save_memory', 'other_tool'] }))
    const gemEnv = { ...env, KIOKU_GEMINI_STATE: customState }
    await setup(['gemini', '--server-url', base], {
      env: gemEnv,
      cwd: dir,
      out: { write: () => {} },
      readKey: async () => KEY,
      login: null,
    })
    await setup(['gemini', '--undo'], {
      env: gemEnv,
      cwd: dir,
      out: { write: () => {} },
    })
    expect(JSON.parse(readFileSync(gemSettings, 'utf8'))).toEqual({
      excludeTools: ['save_memory', 'other_tool'],
    })
    expect(existsSync(customState)).toBe(false)

    // AGY：antigravity-cli 旧目录清理，且 ensureAgyPluginEnabled 修改的 plugins.kioku 还原
    whoFamily = 'agy'
    const homeRoot = join(dir, 'agy-home-2')
    const agyEnv = { HOME: homeRoot, USERPROFILE: homeRoot, KIOKU_CONFIG_DIR: join(dir, 'kioku-2') }
    const agyCfgDir = join(homeRoot, '.gemini', 'config')
    mkdirSync(agyCfgDir, { recursive: true })
    writeFileSync(
      join(agyCfgDir, 'config.json'),
      JSON.stringify({ plugins: { kioku: { enabled: false } } }),
    )
    const legacyCliMcp = join(homeRoot, '.gemini', 'antigravity-cli', 'mcp_config.json')
    mkdirSync(join(homeRoot, '.gemini', 'antigravity-cli'), { recursive: true })
    writeFileSync(
      legacyCliMcp,
      JSON.stringify({
        mcpServers: { kioku: { url: 'http://127.0.0.1:9/v1/mcp' }, keep: { url: 'k' } },
      }),
    )
    const { ensureAgyPluginEnabled } = await import('../agy.ts')
    expect(await ensureAgyPluginEnabled(agyEnv)).toBe(true)
    expect(JSON.parse(readFileSync(join(agyCfgDir, 'config.json'), 'utf8'))).toEqual({
      plugins: { kioku: { enabled: true } },
    })
    await setup(['agy', '--server-url', base], {
      env: agyEnv,
      cwd: dir,
      out: { write: () => {} },
      readKey: async () => KEY,
      login: null,
    })
    let agyDryText = ''
    await setup(['agy', '--undo', '--dry-run'], {
      env: agyEnv,
      cwd: dir,
      out: { write: (c) => (agyDryText += c) },
    })
    expect(agyDryText).toContain('plugins.kioku')
    expect(JSON.parse(readFileSync(join(agyCfgDir, 'config.json'), 'utf8'))).toEqual({
      plugins: { kioku: { enabled: true } },
    })
    await setup(['agy', '--undo'], {
      env: agyEnv,
      cwd: dir,
      out: { write: () => {} },
    })
    expect(JSON.parse(readFileSync(join(agyCfgDir, 'config.json'), 'utf8'))).toEqual({
      plugins: { kioku: { enabled: false } },
    })
    expect(JSON.parse(readFileSync(legacyCliMcp, 'utf8'))).toEqual({
      mcpServers: { keep: { url: 'k' } },
    })
    expect(existsSync(join(agyCfgDir, 'mcp_config.json'))).toBe(false)

    // OpenCode：用户 jsonc、项目 opencode.json 与缓存目录残留提示
    whoFamily = 'opencode'
    const ocDir = join(dir, 'oc-jsonc-cfg')
    const ocWork = join(dir, 'oc-jsonc-work')
    const ocCacheRoot = join(dir, 'oc-cache')
    const ocCachePkg = join(
      ocCacheRoot,
      'opencode',
      'node_modules',
      '@kioku-memory',
      'plugin-opencode',
    )
    mkdirSync(ocDir, { recursive: true })
    mkdirSync(ocWork, { recursive: true })
    mkdirSync(ocCachePkg, { recursive: true })
    writeFileSync(
      join(ocDir, 'opencode.jsonc'),
      '{\n  // comment\n  "plugin": ["@kioku-memory/plugin-opencode", "other-plugin",],\n}\n',
    )
    writeFileSync(
      join(ocWork, 'opencode.json'),
      JSON.stringify({ plugin: ['@kioku-memory/plugin-opencode'] }),
    )
    const ocEnv = {
      ...env,
      OPENCODE_CONFIG_DIR: ocDir,
      XDG_CACHE_HOME: ocCacheRoot,
    }
    expect(await PLATFORMS.opencode.status({ env: ocEnv, cwd: ocWork })).toEqual({
      plugin: true,
      memory: 'none',
    })
    let ocUndoText = ''
    expect(
      await setup(['opencode', '--undo'], {
        env: ocEnv,
        cwd: ocWork,
        out: { write: (c) => (ocUndoText += c) },
      }),
    ).toBe(0)
    expect(JSON.parse(readFileSync(join(ocDir, 'opencode.jsonc'), 'utf8'))).toEqual({
      plugin: ['other-plugin'],
    })
    expect(JSON.parse(readFileSync(join(ocWork, 'opencode.json'), 'utf8'))).toEqual({})
    expect(ocUndoText).toContain(ocCachePkg)
  })
})
