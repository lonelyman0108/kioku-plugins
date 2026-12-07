import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { matchMcpTool, removeConflicts, scanConflicts } from '../conflicts.ts'
import { KiokuFailure } from '../core.ts'
import { fakeCommand } from '../../../core/lib/__tests__/fakeCommand.mjs'

let dir
let env
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'kioku-conflicts-'))
  const home = join(dir, 'home')
  mkdirSync(home, { recursive: true })
  env = {
    HOME: home,
    PATH: '',
    KIOKU_CONFIG_DIR: join(dir, 'kioku'),
    KIOKU_APP_DIRS: '',
    AGY_HOME: join(home, '.gemini', 'config'),
    GEMINI_CLI_HOME: home,
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    CODEX_HOME: join(home, '.codex'),
    OPENCODE_CONFIG_DIR: join(home, '.config', 'opencode'),
    OPENCLAW_HOME: home,
    PI_CODING_AGENT_DIR: join(home, '.pi', 'agent'),
    DSH_HOME: join(home, '.dsh'),
    HERMES_HOME: join(home, '.hermes'),
    LORE_HOME: join(home, '.lore'),
  }
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('matchMcpTool', () => {
  it('精确识别 Lore 与常见记忆 MCP，对泛用 memory 只告警不自动删，不误伤 kioku', () => {
    expect(matchMcpTool('lore', { url: 'http://127.0.0.1:18901/api/mcp' })).toMatchObject({
      tool: 'lore',
      removable: true,
    })
    expect(
      matchMcpTool('custom', { url: 'https://example.com/api/mcp?client_type=mcp' }),
    ).toMatchObject({ tool: 'lore', removable: true })
    expect(matchMcpTool('my-srv', { args: ['-y', '@mem0/mcp'] })).toMatchObject({
      tool: 'mem0',
      removable: true,
    })
    expect(matchMcpTool('supermemory', { url: 'https://mcp.supermemory.ai' })).toMatchObject({
      tool: 'supermemory',
      removable: true,
    })
    expect(
      matchMcpTool('memory', { command: 'npx', args: ['@modelcontextprotocol/server-memory'] }),
    ).toMatchObject({ tool: 'mcp-memory', removable: true })
    expect(matchMcpTool('cipher', { command: 'npx', args: ['@byterover/cipher'] })).toMatchObject({
      tool: 'cipher',
      removable: true,
    })
    expect(matchMcpTool('memory', { command: 'node', args: ['my-custom.js'] })).toMatchObject({
      tool: 'unknown-memory',
      removable: false,
    })
    expect(matchMcpTool('kioku', { url: 'https://kioku.example.com/v1/mcp' })).toBeNull()
    expect(matchMcpTool('kioku', { url: 'https://mem0-dev.example.com/v1/mcp' })).toBeNull()
    expect(
      matchMcpTool('custom', {
        command: 'npx',
        args: ['-y', '@kioku-memory/cli', 'mcp'],
        env: { NOTE: 'migrated-from-lore' },
      }),
    ).toBeNull()
  })
})

describe('跨平台冲突检测与清理', () => {
  it('agy：清理 mcpServers.lore 与 mem0、插件目录/软链，保留 kioku 与其他 MCP，含密钥时不留备份', async () => {
    mkdirSync(env.AGY_HOME, { recursive: true })
    const mcpFile = join(env.AGY_HOME, 'mcp_config.json')
    writeFileSync(
      mcpFile,
      JSON.stringify(
        {
          mcpServers: {
            lore: {
              url: 'http://127.0.0.1:18901/api/mcp?client_type=mcp',
              headers: { Authorization: 'Bearer lm_secret' },
            },
            mem0: { command: 'npx', args: ['mem0-mcp'] },
            kioku: { url: 'https://kioku.example.com/v1/mcp' },
            filesystem: { command: 'npx', args: ['fs'] },
          },
        },
        null,
        2,
      ),
    )

    // 托管的 lore 插件目录 + 非托管目录（应只提示不删）
    const lorePlugin = join(env.AGY_HOME, 'plugins', 'lore')
    mkdirSync(lorePlugin, { recursive: true })
    writeFileSync(join(lorePlugin, 'plugin.json'), JSON.stringify({ name: 'lore' }))
    const unknownMem0 = join(env.AGY_HOME, 'plugins', 'mem0')
    mkdirSync(unknownMem0, { recursive: true })
    writeFileSync(join(unknownMem0, 'readme.txt'), 'custom')

    // 同时在 claude-code 放一个 Lore，验证清理 agy 不会误删 claude-code
    mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true })
    writeFileSync(join(env.CLAUDE_CONFIG_DIR, 'lore-guidance.md'), '# lore')

    const items = await scanConflicts('agy', { env, cwd: dir })
    expect(items.filter((i) => i.removable)).toHaveLength(3)
    expect(items.filter((i) => !i.removable)).toHaveLength(1)

    await removeConflicts(
      items.filter((i) => i.removable),
      { env, cwd: dir },
    )

    const saved = JSON.parse(readFileSync(mcpFile, 'utf8'))
    expect(Object.keys(saved.mcpServers)).toEqual(['kioku', 'filesystem'])
    expect(existsSync(`${mcpFile}.kioku-backup`)).toBe(false)
    expect(existsSync(lorePlugin)).toBe(false)
    expect(existsSync(unknownMem0)).toBe(true)
    expect(existsSync(join(env.CLAUDE_CONFIG_DIR, 'lore-guidance.md'))).toBe(true)
  })

  it('agy：原文件不含密钥时留备份，mcpServers 清空后删掉该键', async () => {
    mkdirSync(env.AGY_HOME, { recursive: true })
    const mcpFile = join(env.AGY_HOME, 'mcp_config.json')
    writeFileSync(
      mcpFile,
      JSON.stringify({
        theme: 'dark',
        mcpServers: { supermemory: { command: 'npx', args: ['@supermemory/mcp'] } },
      }),
    )
    const items = await scanConflicts('agy', { env, cwd: dir })
    await removeConflicts(items, { env, cwd: dir })
    expect(JSON.parse(readFileSync(mcpFile, 'utf8'))).toEqual({ theme: 'dark' })
    expect(existsSync(`${mcpFile}.kioku-backup`)).toBe(true)
  })

  it('gemini：清理 settings.json 里的 mcpServers.lore 与扩展软链', async () => {
    const gDir = join(env.GEMINI_CLI_HOME, '.gemini')
    mkdirSync(join(gDir, 'extensions'), { recursive: true })
    const settingsFile = join(gDir, 'settings.json')
    writeFileSync(
      settingsFile,
      JSON.stringify({
        excludeTools: ['save_memory'],
        mcpServers: { lore: { httpUrl: 'http://127.0.0.1:18901/api/mcp' } },
      }),
    )
    const targetDir = join(dir, 'lore-ext-src')
    mkdirSync(targetDir)
    const extLink = join(gDir, 'extensions', 'lore')
    symlinkSync(targetDir, extLink)

    const items = await scanConflicts('gemini', { env, cwd: dir })
    expect(items).toHaveLength(2)
    await removeConflicts(items, { env, cwd: dir })
    expect(JSON.parse(readFileSync(settingsFile, 'utf8'))).toEqual({
      excludeTools: ['save_memory'],
    })
    expect(existsSync(extLink)).toBe(false)
    expect(existsSync(targetDir)).toBe(true)
  })

  it('claude-code：调 claude 卸载插件与 MCP、清 env、删 lore-guidance.md 与 CLAUDE.md 导入行', async () => {
    const binDir = join(dir, 'bin')
    mkdirSync(binDir, { recursive: true })
    const callsFile = join(dir, 'claude-calls.log')
    fakeCommand(
      binDir,
      'claude',
      `const fs = require('node:fs')\nfs.appendFileSync(${JSON.stringify(callsFile)}, process.argv.slice(2).join(' ') + '\\n')`,
    )
    env.PATH = `${binDir}${delimiter}${process.env.PATH}`

    mkdirSync(join(env.CLAUDE_CONFIG_DIR, 'plugins', 'cache', 'lore'), { recursive: true })
    const settingsFile = join(env.CLAUDE_CONFIG_DIR, 'settings.json')
    writeFileSync(
      settingsFile,
      JSON.stringify({
        enabledPlugins: { 'lore@lore': true, 'other@org': true },
        env: { LORE_BASE_URL: 'https://lore.example.com', LORE_API_TOKEN: 'lm_x', KEEP_ME: '1' },
      }),
    )
    writeFileSync(
      join(env.CLAUDE_CONFIG_DIR, '.claude.json'),
      JSON.stringify({
        mcpServers: {
          lore: { url: 'http://127.0.0.1:18901/api/mcp' },
          mem: { command: 'npx', args: ['@modelcontextprotocol/server-memory'] },
        },
      }),
    )
    writeFileSync(join(env.CLAUDE_CONFIG_DIR, 'lore-guidance.md'), '# guidance')
    const claudeMd = join(env.CLAUDE_CONFIG_DIR, 'CLAUDE.md')
    writeFileSync(claudeMd, '@~/.claude/lore-guidance.md\n\n# My rules\nKeep this.\n')

    const items = await scanConflicts('claude-code', { env, cwd: dir })
    expect(items.filter((i) => i.removable).length).toBeGreaterThanOrEqual(6)
    await removeConflicts(items, { env, cwd: dir })

    const calls = readFileSync(callsFile, 'utf8')
    expect(calls).toContain('plugin uninstall lore@lore')
    expect(calls).toContain('mcp remove lore')
    expect(calls).toContain('mcp remove mem')
    expect(JSON.parse(readFileSync(settingsFile, 'utf8'))).toEqual({
      enabledPlugins: { 'other@org': true },
      env: { KEEP_ME: '1' },
    })
    expect(existsSync(`${settingsFile}.kioku-backup`)).toBe(false)
    expect(readFileSync(claudeMd, 'utf8')).toBe('# My rules\nKeep this.\n')
    expect(existsSync(join(env.CLAUDE_CONFIG_DIR, 'lore-guidance.md'))).toBe(false)
    expect(existsSync(join(env.CLAUDE_CONFIG_DIR, 'plugins', 'cache', 'lore'))).toBe(false)
  })

  it('codex：按行移除 Lore 插件段与 MCP 段、清理 hooks.json 与缓存目录，保留 kioku 段', async () => {
    const binDir = join(dir, 'bin')
    mkdirSync(binDir, { recursive: true })
    const callsFile = join(dir, 'codex-calls.log')
    fakeCommand(
      binDir,
      'codex',
      `const fs = require('node:fs')\nfs.appendFileSync(${JSON.stringify(callsFile)}, process.argv.slice(2).join(' ') + '\\n')`,
    )
    env.PATH = `${binDir}${delimiter}${process.env.PATH}`

    mkdirSync(join(env.CODEX_HOME, 'plugins', 'lore-local-marketplace'), { recursive: true })
    mkdirSync(join(env.CODEX_HOME, 'hooks', 'lore'), { recursive: true })
    const cfg = join(env.CODEX_HOME, 'config.toml')
    writeFileSync(
      cfg,
      [
        '[features]',
        'memories = false',
        '',
        '[plugins."lore@lore"]',
        'enabled = true',
        '',
        '[mcp_servers.lore]',
        'url = "http://127.0.0.1:18901/api/mcp"',
        '',
        '[mcp_servers.lore.http_headers]',
        'Authorization = "Bearer lm_secret"',
        '',
        '[mcp_servers.kioku]',
        'url = "https://kioku.example.com/v1/mcp"',
        '',
      ].join('\n'),
    )
    const hooksFile = join(env.CODEX_HOME, 'hooks.json')
    writeFileSync(
      hooksFile,
      JSON.stringify({
        hooks: {
          UserPromptSubmit: [
            { hooks: [{ command: 'node /Users/x/.codex/hooks/lore/hooks/recall-inject.mjs' }] },
            { hooks: [{ command: 'node /Users/x/my-hook.mjs' }] },
          ],
        },
      }),
    )

    const items = await scanConflicts('codex', { env, cwd: dir })
    expect(items.filter((i) => i.removable)).toHaveLength(5)
    await removeConflicts(items, { env, cwd: dir })

    const nextToml = readFileSync(cfg, 'utf8')
    expect(nextToml).not.toContain('lore')
    expect(nextToml).toContain('[mcp_servers.kioku]')
    expect(nextToml).toContain('[features]')
    expect(existsSync(`${cfg}.kioku-backup`)).toBe(false)
    expect(JSON.parse(readFileSync(hooksFile, 'utf8'))).toEqual({
      hooks: { UserPromptSubmit: [{ hooks: [{ command: 'node /Users/x/my-hook.mjs' }] }] },
    })
    expect(existsSync(join(env.CODEX_HOME, 'hooks', 'lore'))).toBe(false)
    expect(readFileSync(callsFile, 'utf8')).toContain('plugin remove lore@lore')
    expect(readFileSync(callsFile, 'utf8')).toContain('plugin marketplace remove lore')
  })

  it('opencode：校验托管标记才删 lore-memory.js，清理 opencode.json 的 mcp 与 plugin', async () => {
    const pluginsDir = join(env.OPENCODE_CONFIG_DIR, 'plugins')
    mkdirSync(pluginsDir, { recursive: true })
    const pluginFile = join(pluginsDir, 'lore-memory.js')
    writeFileSync(pluginFile, '// user custom plugin without marker')

    const cfgFile = join(env.OPENCODE_CONFIG_DIR, 'opencode.json')
    writeFileSync(
      cfgFile,
      JSON.stringify({
        plugin: ['@loremem/opencode', '@kioku-memory/plugin-opencode'],
        mcp: {
          lore: { type: 'remote', url: 'http://127.0.0.1:18901/api/mcp' },
          keep: { type: 'local' },
        },
      }),
    )

    let items = await scanConflicts('opencode', { env, cwd: dir })
    expect(items.filter((i) => !i.removable)).toHaveLength(1)
    expect(items.filter((i) => i.removable)).toHaveLength(2)
    await removeConflicts(items, { env, cwd: dir })
    expect(existsSync(pluginFile)).toBe(true)
    expect(JSON.parse(readFileSync(cfgFile, 'utf8'))).toEqual({
      plugin: ['@kioku-memory/plugin-opencode'],
      mcp: { keep: { type: 'local' } },
    })

    // 加上托管标记后应能删除
    writeFileSync(pluginFile, '// @lore-managed-opencode-plugin\nexport default {}')
    items = await scanConflicts('opencode', { env, cwd: dir })
    expect(items.every((i) => i.removable)).toBe(true)
    await removeConflicts(items, { env, cwd: dir })
    expect(existsSync(pluginFile)).toBe(false)
  })

  it('opencode：存在 opencode-compat.json 且有 python3 时调用辅助脚本恢复', async () => {
    const binDir = join(dir, 'bin')
    mkdirSync(binDir, { recursive: true })
    const pyCalls = join(dir, 'py-calls.log')
    mkdirSync(env.LORE_HOME, { recursive: true })
    const compatState = join(env.LORE_HOME, 'opencode-compat.json')
    const compatHelper = join(env.LORE_HOME, 'opencode-compat.py')
    writeFileSync(compatState, '{}')
    writeFileSync(compatHelper, '# helper')
    fakeCommand(
      binDir,
      'python3',
      `const fs = require('node:fs')
fs.appendFileSync(${JSON.stringify(pyCalls)}, process.argv.slice(2).join(' ') + '\\n')
fs.rmSync(${JSON.stringify(compatState)}, { force: true })`,
    )
    env.PATH = `${binDir}${delimiter}${process.env.PATH}`

    const items = await scanConflicts('opencode', { env, cwd: dir })
    expect(items).toHaveLength(1)
    expect(items[0].kind).toBe('compat')
    await removeConflicts(items, { env, cwd: dir })
    expect(readFileSync(pyCalls, 'utf8')).toContain('uninstall --home')
    expect(existsSync(compatState)).toBe(false)
    expect(existsSync(compatHelper)).toBe(false)
  })

  it('openclaw：卸载 lore 插件、重置记忆槽位并清理扩展目录（含调用 openclaw 命令）', async () => {
    const binDir = join(dir, 'bin')
    mkdirSync(binDir, { recursive: true })
    const ocCalls = join(dir, 'oc-calls.log')
    const bin = fakeCommand(
      binDir,
      'openclaw',
      `const fs = require('node:fs')\nfs.appendFileSync(${JSON.stringify(ocCalls)}, process.argv.slice(2).join(' ') + '\\n')`,
    )
    env.KIOKU_OPENCLAW_BIN = bin
    env.PATH = `${binDir}${delimiter}${process.env.PATH}`

    const ocDir = join(env.OPENCLAW_HOME, '.openclaw')
    mkdirSync(join(ocDir, 'extensions', 'lore'), { recursive: true })
    const cfgFile = join(ocDir, 'openclaw.json')
    writeFileSync(
      cfgFile,
      JSON.stringify({
        plugins: {
          slots: { memory: 'lore' },
          entries: {
            lore: { enabled: true, config: { apiToken: 'lm_secret' } },
            other: { enabled: true },
          },
        },
      }),
    )
    const items = await scanConflicts('openclaw', { env, cwd: dir })
    expect(items).toHaveLength(2)
    await removeConflicts(items, { env, cwd: dir })
    expect(readFileSync(ocCalls, 'utf8')).toContain('plugins disable lore')
    expect(readFileSync(ocCalls, 'utf8')).toContain('plugins uninstall lore')
    expect(JSON.parse(readFileSync(cfgFile, 'utf8'))).toEqual({
      plugins: {
        slots: { memory: 'memory-core' },
        entries: { other: { enabled: true } },
      },
    })
    expect(existsSync(`${cfgFile}.kioku-backup`)).toBe(false)
    expect(existsSync(join(ocDir, 'extensions', 'lore'))).toBe(false)
  })

  it('pi：仅删除符号链接（保留普通目录并警告），清理 mcp.json 与 packages', async () => {
    mkdirSync(join(env.PI_CODING_AGENT_DIR, 'extensions'), { recursive: true })
    const src = join(dir, 'lore-pi-src')
    mkdirSync(src)
    const extLink = join(env.PI_CODING_AGENT_DIR, 'extensions', 'lore')
    symlinkSync(src, extLink)
    writeFileSync(
      join(env.PI_CODING_AGENT_DIR, 'mcp.json'),
      JSON.stringify({ mcpServers: { cipher: { command: 'npx', args: ['@byterover/cipher'] } } }),
    )
    writeFileSync(
      join(env.PI_CODING_AGENT_DIR, 'settings.json'),
      JSON.stringify({
        packages: ['git:github.com/FFatTiger/lore', 'git:github.com/lonelyman0108/kioku-plugins'],
      }),
    )

    const items = await scanConflicts('pi', { env, cwd: dir })
    expect(items.filter((i) => i.removable)).toHaveLength(3)
    await removeConflicts(items, { env, cwd: dir })
    expect(lstatSync(extLink, { throwIfNoEntry: false })).toBeUndefined()
    expect(existsSync(src)).toBe(true)
    expect(
      JSON.parse(readFileSync(join(env.PI_CODING_AGENT_DIR, 'settings.json'), 'utf8')),
    ).toEqual({
      packages: ['git:github.com/lonelyman0108/kioku-plugins'],
    })

    // 若不是软链而是普通目录，只告警不删
    mkdirSync(extLink, { recursive: true })
    const warnItems = await scanConflicts('pi', { env, cwd: dir })
    expect(warnItems).toHaveLength(1)
    expect(warnItems[0].removable).toBe(false)
    await removeConflicts(warnItems, { env, cwd: dir })
    expect(existsSync(extLink)).toBe(true)
  })

  it('dsh：剥离 cordis.patch.yml 里的 Lore 托管块并保留其他行', async () => {
    mkdirSync(env.DSH_HOME, { recursive: true })
    const patchFile = join(env.DSH_HOME, 'cordis.patch.yml')
    writeFileSync(
      patchFile,
      [
        '# >>> lore (managed) >>>',
        '- insert:',
        '    - id: lore-lifecycle',
        '# <<< lore (managed) <<<',
        '',
        '- insert:',
        '    - id: user-plugin',
        '',
      ].join('\n'),
    )
    const items = await scanConflicts('dsh', { env, cwd: dir })
    expect(items).toHaveLength(1)
    await removeConflicts(items, { env, cwd: dir })
    expect(readFileSync(patchFile, 'utf8')).toBe('- insert:\n    - id: user-plugin\n')

    // 仅有注释与托管块且末尾无换行时，剥离后保留注释并用换行隔开空数组
    writeFileSync(
      patchFile,
      [
        '# user comment',
        '# >>> lore (managed) >>>',
        '- insert:',
        '    - id: lore-lifecycle',
        '# <<< lore (managed) <<<',
      ].join('\n'),
    )
    const commentItems = await scanConflicts('dsh', { env, cwd: dir })
    await removeConflicts(commentItems, { env, cwd: dir })
    expect(readFileSync(patchFile, 'utf8')).toBe('# user comment\n[]\n')
  })

  it('hermes：清理 lore_memory 软链、.env 里的 LORE_* 与 provider 配置', async () => {
    const binDir = join(dir, 'bin')
    mkdirSync(binDir, { recursive: true })
    const stateFile = join(dir, 'hermes-provider.txt')
    writeFileSync(stateFile, 'lore_memory')
    fakeCommand(
      binDir,
      'hermes',
      `const fs = require('node:fs')
const args = process.argv.slice(2)
if (args[0] === 'config' && args[1] === 'get') console.log(fs.readFileSync(${JSON.stringify(stateFile)}, 'utf8'))
else if (args[0] === 'config' && args[1] === 'set') fs.writeFileSync(${JSON.stringify(stateFile)}, args[3])`,
    )
    env.PATH = `${binDir}${delimiter}${process.env.PATH}`

    mkdirSync(join(env.HERMES_HOME, 'skills'), { recursive: true })
    const skillTarget = join(dir, 'lore-hermes')
    mkdirSync(skillTarget)
    symlinkSync(skillTarget, join(env.HERMES_HOME, 'skills', 'lore_memory'))
    writeFileSync(
      join(env.HERMES_HOME, '.env'),
      'OPENAI_API_KEY=sk-1\nLORE_BASE_URL=http://127.0.0.1:18901\nLORE_API_TOKEN=lm_x\n',
    )

    const items = await scanConflicts('hermes', { env, cwd: dir })
    expect(items.filter((i) => i.removable)).toHaveLength(3)
    await removeConflicts(items, { env, cwd: dir })
    expect(readFileSync(join(env.HERMES_HOME, '.env'), 'utf8')).toBe('OPENAI_API_KEY=sk-1\n')
    expect(readFileSync(stateFile, 'utf8')).toBe('')
  })

  it('removeConflicts：扫描期间被外部改成坏 JSON 时拒绝覆盖并报失败', async () => {
    mkdirSync(env.AGY_HOME, { recursive: true })
    const mcpFile = join(env.AGY_HOME, 'mcp_config.json')
    writeFileSync(
      mcpFile,
      JSON.stringify({ mcpServers: { lore: { url: 'http://127.0.0.1/api/mcp' } } }),
    )
    const items = await scanConflicts('agy', { env, cwd: dir })
    writeFileSync(mcpFile, '{ broken json')
    const results = await removeConflicts(items, { env, cwd: dir })
    expect(results[0].ok).toBe(false)
    expect(readFileSync(mcpFile, 'utf8')).toBe('{ broken json')
    await expect(items[0].remove()).rejects.toThrow(KiokuFailure)
  })

  it('agy：补扫 hooks.json、config.json 插件开关、plugins.json、工作区与旧版遗留路径', async () => {
    const agyEnv = { ...env }
    delete agyEnv.AGY_HOME
    const configDir = join(env.HOME, '.gemini', 'config')
    mkdirSync(join(configDir, 'plugins', 'supermemory', '.antigravity-plugin'), { recursive: true })
    writeFileSync(
      join(configDir, 'plugins', 'supermemory', '.antigravity-plugin', 'plugin.json'),
      JSON.stringify({ name: 'supermemory' }),
    )
    const cfgFile = join(configDir, 'config.json')
    writeFileSync(
      cfgFile,
      JSON.stringify({
        plugins: {
          kioku: { enabled: true },
          supermemory: { enabled: false },
          lore: { enabled: true },
        },
      }),
    )
    const hooksFile = join(configDir, 'hooks.json')
    writeFileSync(
      hooksFile,
      JSON.stringify({
        kioku: { SessionStart: [{ type: 'command', command: 'node ./hooks/forward.mjs' }] },
        lore: { SessionStart: [{ type: 'command', command: 'node ~/.lore/hook.mjs' }] },
        custom: {
          PreToolUse: [
            {
              matcher: 'run_command',
              hooks: [
                { type: 'command', command: 'node /opt/mem0-hook.mjs' },
                { type: 'command', command: 'node /opt/keep-lint.mjs' },
              ],
            },
          ],
        },
      }),
    )
    const pluginsJson = join(configDir, 'plugins.json')
    writeFileSync(
      pluginsJson,
      JSON.stringify({
        entries: [{ path: '~/external/plugins/lore' }, { path: '~/external/plugins/kioku' }],
        inherits: [{ path: '/shared/mem0/plugins.json' }],
      }),
    )

    // 工作区 .agents 下的 MCP 与 hooks
    const wsAgents = join(dir, '.agents')
    mkdirSync(wsAgents, { recursive: true })
    const wsMcp = join(wsAgents, 'mcp_config.json')
    writeFileSync(
      wsMcp,
      JSON.stringify({ mcpServers: { mem0: { command: 'npx', args: ['@mem0/mcp'] } } }),
    )
    const wsHooks = join(wsAgents, 'hooks.json')
    writeFileSync(
      wsHooks,
      JSON.stringify({
        'claude-mem': { Stop: [{ type: 'command', command: 'node ./claude-mem.mjs' }] },
      }),
    )

    // 旧版 App / IDE / CLI 遗留路径
    const legacyAppDir = join(env.HOME, '.gemini', 'antigravity')
    const legacyIdeDir = join(env.HOME, '.gemini', 'antigravity-ide')
    mkdirSync(legacyAppDir, { recursive: true })
    mkdirSync(legacyIdeDir, { recursive: true })
    const legacyMcp = join(legacyAppDir, 'mcp_config.json')
    writeFileSync(
      legacyMcp,
      JSON.stringify({
        mcpServers: {
          lore: { url: 'http://127.0.0.1:18901/api/mcp?client_type=mcp' },
          keep: { url: 'https://example.com/mcp' },
        },
      }),
    )
    const legacyHooks = join(legacyIdeDir, 'hooks.json')
    writeFileSync(
      legacyHooks,
      JSON.stringify({ lore: { PreInvocation: [{ command: 'node ./lore.mjs' }] } }),
    )

    // 当 AGY_HOME 被显式覆写时，保持测试隔离不扫旧路径
    const isolatedItems = await scanConflicts('agy', { env, cwd: dir })
    expect(isolatedItems.some((i) => i.summary.includes(legacyMcp))).toBe(false)

    // 未覆写 AGY_HOME 时覆盖全部路径
    const items = await scanConflicts('agy', { env: agyEnv, cwd: dir })
    expect(items.every((i) => i.removable)).toBe(true)
    expect(items.some((i) => i.summary.includes(legacyMcp))).toBe(true)
    expect(items.some((i) => i.summary.includes(legacyHooks))).toBe(true)
    expect(items.some((i) => i.summary.includes(wsMcp))).toBe(true)
    expect(items.some((i) => i.summary.includes(hooksFile))).toBe(true)
    expect(items.some((i) => i.summary.includes(pluginsJson))).toBe(true)
    expect(items.some((i) => i.id.includes('config-plugin') && i.id.endsWith('#supermemory'))).toBe(
      false,
    )
    expect(items.some((i) => i.id.includes('config-plugin') && i.id.endsWith('#lore'))).toBe(true)

    const results = await removeConflicts(items, { env: agyEnv, cwd: dir })
    expect(results.every((r) => r.ok)).toBe(true)
    expect(results.every((r) => r.changed)).toBe(true)

    expect(existsSync(join(configDir, 'plugins', 'supermemory'))).toBe(false)
    expect(JSON.parse(readFileSync(cfgFile, 'utf8'))).toEqual({
      plugins: { kioku: { enabled: true } },
    })
    expect(JSON.parse(readFileSync(hooksFile, 'utf8'))).toEqual({
      kioku: { SessionStart: [{ type: 'command', command: 'node ./hooks/forward.mjs' }] },
      custom: {
        PreToolUse: [
          {
            matcher: 'run_command',
            hooks: [{ type: 'command', command: 'node /opt/keep-lint.mjs' }],
          },
        ],
      },
    })
    expect(JSON.parse(readFileSync(pluginsJson, 'utf8'))).toEqual({
      entries: [{ path: '~/external/plugins/kioku' }],
    })
    expect(JSON.parse(readFileSync(wsMcp, 'utf8'))).toEqual({})
    expect(JSON.parse(readFileSync(wsHooks, 'utf8'))).toEqual({})
    expect(JSON.parse(readFileSync(legacyMcp, 'utf8'))).toEqual({
      mcpServers: { keep: { url: 'https://example.com/mcp' } },
    })
    expect(JSON.parse(readFileSync(legacyHooks, 'utf8'))).toEqual({})
  })

  it('codex：覆盖 marketplaces、项目级配置、.agents/marketplace.json、嵌套缓存与桌面端内嵌 CLI', async () => {
    const callsFile = join(dir, 'codex-embedded.log')
    const codexEnv = { ...env }
    if (process.platform === 'darwin') {
      const appDir = join(dir, 'My Apps')
      const embeddedBin = join(
        appDir,
        'ChatGPT.app',
        'Contents',
        'Resources',
        'codex-cli',
        'bin',
        'codex',
      )
      mkdirSync(join(appDir, 'ChatGPT.app', 'Contents', 'Resources', 'codex-cli', 'bin'), {
        recursive: true,
      })
      writeFileSync(embeddedBin, `#!/bin/sh\necho "$*" >> ${JSON.stringify(callsFile)}\n`)
      chmodSync(embeddedBin, 0o755)
      codexEnv.KIOKU_APP_DIRS = appDir
    } else {
      const binDir = join(dir, 'bin')
      mkdirSync(binDir, { recursive: true })
      fakeCommand(
        binDir,
        'codex',
        `const fs = require('node:fs')\nfs.appendFileSync(${JSON.stringify(callsFile)}, process.argv.slice(2).join(' ') + '\\n')`,
      )
      codexEnv.PATH = `${binDir}${delimiter}${process.env.PATH}`
    }

    mkdirSync(join(env.CODEX_HOME, 'plugins', 'cache', 'community', 'claude-mem'), {
      recursive: true,
    })
    const userCfg = join(env.CODEX_HOME, 'config.toml')
    writeFileSync(
      userCfg,
      [
        '[plugins."mem0@team-market"]',
        'enabled = true',
        '',
        '[marketplaces.lore]',
        'source = "https://github.com/org/lore"',
        '',
        '[marketplaces.kioku]',
        'source = "https://github.com/lonelyman0108/kioku-plugins"',
        '',
        'mcp_servers.supermemory = { url = "https://mcp.supermemory.ai" }',
        '',
      ].join('\n'),
    )

    // 项目级 .codex 与 ~/.agents/plugins/marketplace.json
    const projCodex = join(dir, '.codex')
    mkdirSync(projCodex, { recursive: true })
    const projCfg = join(projCodex, 'config.toml')
    writeFileSync(projCfg, '[mcp_servers.mem0]\ncommand = "npx"\nargs = ["mem0-mcp"]\n')
    const projHooks = join(projCodex, 'hooks.json')
    writeFileSync(
      projHooks,
      JSON.stringify({
        hooks: {
          Stop: [
            { hooks: [{ command: 'node /opt/claude-mem/stop.mjs' }] },
            { hooks: [{ command: 'node /opt/my-stop.mjs' }] },
          ],
        },
      }),
    )
    const userMp = join(env.HOME, '.agents', 'plugins', 'marketplace.json')
    mkdirSync(join(env.HOME, '.agents', 'plugins'), { recursive: true })
    writeFileSync(
      userMp,
      JSON.stringify({
        name: 'local',
        plugins: [
          { name: 'lore', source: './lore' },
          { name: 'kioku', source: './kioku' },
        ],
      }),
    )

    const items = await scanConflicts('codex', { env: codexEnv, cwd: dir })
    const inlineWarn = items.find((i) => !i.removable && i.tool === 'supermemory')
    expect(inlineWarn).toBeDefined()
    if (process.platform === 'darwin') {
      expect(inlineWarn?.hint).toContain('"')
      expect(inlineWarn?.hint).toContain('ChatGPT.app')
    }

    const removable = items.filter((i) => i.removable)
    expect(removable.length).toBe(6)
    const results = await removeConflicts(removable, { env: codexEnv, cwd: dir })
    expect(results.every((r) => r.ok)).toBe(true)

    const calls = readFileSync(callsFile, 'utf8')
    expect(calls).toContain('plugin remove mem0@team-market')
    expect(calls).not.toContain('plugin marketplace remove team-market')
    expect(calls).toContain('plugin marketplace remove lore')

    const nextUserCfg = readFileSync(userCfg, 'utf8')
    expect(nextUserCfg).not.toContain('mem0@team-market')
    expect(nextUserCfg).not.toContain('[marketplaces.lore]')
    expect(nextUserCfg).toContain('[marketplaces.kioku]')
    expect(readFileSync(projCfg, 'utf8')).toBe('')
    expect(JSON.parse(readFileSync(projHooks, 'utf8'))).toEqual({
      hooks: { Stop: [{ hooks: [{ command: 'node /opt/my-stop.mjs' }] }] },
    })
    expect(JSON.parse(readFileSync(userMp, 'utf8'))).toEqual({
      name: 'local',
      plugins: [{ name: 'kioku', source: './kioku' }],
    })
    expect(existsSync(join(env.CODEX_HOME, 'plugins', 'cache', 'community', 'claude-mem'))).toBe(
      false,
    )
  })

  it('dsh：无顶层补丁时仍扫 profiles/desktop 补丁与各 profile package.json（含 CLI 卸载与无 CLI 桌面端提示）', async () => {
    const desktopDir = join(env.DSH_HOME, 'profiles', 'desktop')
    const webDir = join(env.DSH_HOME, 'profiles', 'web')
    mkdirSync(desktopDir, { recursive: true })
    mkdirSync(webDir, { recursive: true })

    const desktopPatch = join(desktopDir, 'cordis.patch.yml')
    writeFileSync(
      desktopPatch,
      [
        '# >>> lore (managed) >>>',
        '- insert:',
        '    - id: lore-lifecycle',
        '# <<< lore (managed) <<<',
        '- insert:',
        '    - id: desktop-keep',
        '',
      ].join('\n'),
    )
    writeFileSync(
      join(desktopDir, 'package.json'),
      JSON.stringify({
        dependencies: {
          '@loremem/dsh': '^1.0.0',
          'kioku-plugins': 'github:lonelyman0108/kioku-plugins',
        },
        dsh: { profile: { bundles: ['@loremem/dsh', 'kioku-plugins'] } },
      }),
    )
    writeFileSync(
      join(webDir, 'package.json'),
      JSON.stringify({
        dependencies: { 'mem0-memory': '^0.2.0' },
        dsh: { profile: { bundles: ['mem0-memory'] } },
      }),
    )

    // 无 dsh CLI：补丁块可删，desktop profile 包提示 Manage dsh Command 与 --profile desktop
    const noCliItems = await scanConflicts('dsh', { env, cwd: dir })
    expect(noCliItems.filter((i) => i.removable)).toHaveLength(1)
    const desktopWarn = noCliItems.find((i) => i.id.includes(':desktop:@loremem/dsh'))
    expect(desktopWarn?.removable).toBe(false)
    expect(desktopWarn?.hint).toContain('Manage dsh Command')
    expect(desktopWarn?.hint).toContain('--profile desktop remove @loremem/dsh')

    // 有 dsh CLI：调用 dsh plugin --profile <name> remove <pkg>，desktop 失败提示退出桌面端
    const binDir = join(dir, 'bin')
    mkdirSync(binDir, { recursive: true })
    const callsFile = join(dir, 'dsh-calls.log')
    const failDesktopFile = join(dir, 'dsh-fail-desktop')
    fakeCommand(
      binDir,
      'dsh',
      [
        "const fs = require('node:fs')",
        'const args = process.argv.slice(2)',
        `fs.appendFileSync(${JSON.stringify(callsFile)}, args.join(' ') + '\\n')`,
        `if (args.includes('desktop') && fs.existsSync(${JSON.stringify(failDesktopFile)})) process.exit(1)`,
      ].join('\n'),
    )
    const cliEnv = { ...env, PATH: `${binDir}${delimiter}${process.env.PATH}` }

    const cliItems = await scanConflicts('dsh', { env: cliEnv, cwd: dir })
    expect(cliItems.filter((i) => i.removable)).toHaveLength(3)
    const results = await removeConflicts(cliItems, { env: cliEnv, cwd: dir })
    expect(results.every((r) => r.ok)).toBe(true)
    expect(readFileSync(desktopPatch, 'utf8')).toBe('- insert:\n    - id: desktop-keep\n')
    const dshCalls = readFileSync(callsFile, 'utf8')
    expect(dshCalls).toContain('plugin --profile desktop remove @loremem/dsh')
    expect(dshCalls).toContain('plugin --profile web remove mem0-memory')

    // desktop profile 被桌面端锁定时给出明确退出桌面端提示
    writeFileSync(failDesktopFile, '1')
    const desktopPkgItem = cliItems.find((i) => i.id.includes(':desktop:@loremem/dsh'))
    await expect(desktopPkgItem.remove()).rejects.toThrow(/DeepSeek Harness 桌面端/)
  })

  it('claude-code：清理 projects[cwd].mcpServers、hooks、项目设置与 installed_plugins，绝不触碰 claude_desktop_config.json', async () => {
    const claudeJson = join(env.CLAUDE_CONFIG_DIR, '.claude.json')
    mkdirSync(join(env.CLAUDE_CONFIG_DIR, 'plugins', 'cache', 'thedotmack', 'claude-mem'), {
      recursive: true,
    })
    writeFileSync(
      claudeJson,
      JSON.stringify({
        projects: {
          [dir]: {
            allowedTools: ['Bash'],
            mcpServers: {
              mem0: {
                command: 'npx',
                args: ['@mem0/mcp'],
                env: { MEM0_API_KEY: 'secret_val' },
              },
              github: { command: 'npx', args: ['github-mcp'] },
            },
          },
        },
      }),
    )

    const userSettings = join(env.CLAUDE_CONFIG_DIR, 'settings.json')
    writeFileSync(
      userSettings,
      JSON.stringify({
        hooks: {
          SessionStart: [
            {
              matcher: '',
              hooks: [
                { type: 'command', command: 'node ~/.claude/hooks/mem0-boot.mjs' },
                { type: 'command', command: 'node ~/.claude/hooks/my-boot.mjs' },
              ],
            },
          ],
        },
      }),
    )

    const projClaudeDir = join(dir, '.claude')
    mkdirSync(projClaudeDir, { recursive: true })
    const projLocalSettings = join(projClaudeDir, 'settings.local.json')
    writeFileSync(
      projLocalSettings,
      JSON.stringify({
        enabledPlugins: { 'supermemory@market': true, 'keep@org': true },
        env: { LORE_BASE_URL: 'http://127.0.0.1:18901', KEEP_VAR: '1' },
      }),
    )

    const installedFile = join(env.CLAUDE_CONFIG_DIR, 'plugins', 'installed_plugins.json')
    writeFileSync(
      installedFile,
      JSON.stringify({
        plugins: {
          'mem0@mem0': [{ installPath: '/tmp/mem0' }],
          'kioku@kioku': [{ installPath: '/tmp/kioku' }],
        },
      }),
    )

    // 独立产品 Claude Desktop 配置（必须绝对不触碰）
    const desktopDir = join(env.HOME, 'Library', 'Application Support', 'Claude')
    mkdirSync(desktopDir, { recursive: true })
    const desktopConfig = join(desktopDir, 'claude_desktop_config.json')
    const desktopRaw = JSON.stringify({ mcpServers: { lore: { url: 'http://127.0.0.1/api/mcp' } } })
    writeFileSync(desktopConfig, desktopRaw)

    const items = await scanConflicts('claude-code', { env, cwd: dir })
    expect(items.some((i) => i.summary.includes('claude_desktop_config.json'))).toBe(false)
    expect(items.filter((i) => i.removable)).toHaveLength(6)

    const results = await removeConflicts(items, { env, cwd: dir })
    expect(results.every((r) => r.ok)).toBe(true)

    const afterClaudeJson = JSON.parse(readFileSync(claudeJson, 'utf8'))
    expect(afterClaudeJson.projects[dir]).toEqual({
      allowedTools: ['Bash'],
      mcpServers: { github: { command: 'npx', args: ['github-mcp'] } },
    })
    expect(existsSync(`${claudeJson}.kioku-backup`)).toBe(false)
    expect(JSON.parse(readFileSync(userSettings, 'utf8'))).toEqual({
      hooks: {
        SessionStart: [
          {
            matcher: '',
            hooks: [{ type: 'command', command: 'node ~/.claude/hooks/my-boot.mjs' }],
          },
        ],
      },
    })
    expect(JSON.parse(readFileSync(projLocalSettings, 'utf8'))).toEqual({
      enabledPlugins: { 'keep@org': true },
      env: { KEEP_VAR: '1' },
    })
    expect(JSON.parse(readFileSync(installedFile, 'utf8'))).toEqual({
      plugins: { 'kioku@kioku': [{ installPath: '/tmp/kioku' }] },
    })
    expect(
      existsSync(join(env.CLAUDE_CONFIG_DIR, 'plugins', 'cache', 'thedotmack', 'claude-mem')),
    ).toBe(false)
    expect(readFileSync(desktopConfig, 'utf8')).toBe(desktopRaw)
  })

  it('zcode：覆盖桌面端 .zcode/v2 配置、嵌套 mcp.servers、工作区配置与无 CLI 桌面端卸载指引', async () => {
    const zcodeHomeDir = join(env.HOME, '.zcode')
    const zcodeEnv = { ...env, ZCODE_HOME: zcodeHomeDir }
    mkdirSync(join(zcodeHomeDir, 'cli', 'plugins'), { recursive: true })
    mkdirSync(join(zcodeHomeDir, 'v2'), { recursive: true }) // lint-comments: allow
    mkdirSync(join(dir, '.zcode'), { recursive: true })
    mkdirSync(join(dir, '.agents'), { recursive: true })

    const cliCfg = join(zcodeHomeDir, 'cli', 'config.json')
    writeFileSync(
      cliCfg,
      JSON.stringify({
        plugins: { enabledPlugins: { 'mem0@mem0': true, 'kioku@kioku': true } },
      }),
    )
    const installedFile = join(zcodeHomeDir, 'cli', 'plugins', 'installed_plugins.json')
    writeFileSync(
      installedFile,
      JSON.stringify({
        plugins: {
          'mem0@mem0': [{ installPath: '/tmp/mem0' }],
          'supermemory@supermemory': [{ installPath: '/tmp/supermemory' }],
        },
      }),
    )
    const desktopCfg = join(zcodeHomeDir, 'v2', 'config.json') // lint-comments: allow
    writeFileSync(
      desktopCfg,
      JSON.stringify({
        mcp: {
          servers: {
            lore: { url: 'http://127.0.0.1:18901/api/mcp' },
            keep: { command: 'echo' },
          },
        },
      }),
    )
    const wsZcode = join(dir, '.zcode', 'config.json')
    writeFileSync(
      wsZcode,
      JSON.stringify({ mcp: { servers: { supermemory: { url: 'https://mcp.supermemory.ai' } } } }),
    )
    const wsAgentsMcp = join(dir, '.agents', 'mcp.json')
    writeFileSync(
      wsAgentsMcp,
      JSON.stringify({ mcpServers: { cipher: { command: 'npx', args: ['@byterover/cipher'] } } }),
    )

    const items = await scanConflicts('zcode', { env: zcodeEnv, cwd: dir })
    const removable = items.filter((i) => i.removable)
    const warnings = items.filter((i) => !i.removable)
    expect(removable).toHaveLength(4)
    expect(warnings).toHaveLength(2)
    expect(warnings.every((w) => w.hint?.includes('ZCode 桌面端插件管理界面'))).toBe(true)

    const results = await removeConflicts(removable, { env: zcodeEnv, cwd: dir })
    expect(results.every((r) => r.ok)).toBe(true)
    expect(results.some((r) => r.message.includes('ZCode 桌面端插件管理界面'))).toBe(true)
    expect(JSON.parse(readFileSync(cliCfg, 'utf8'))).toEqual({
      plugins: { enabledPlugins: { 'kioku@kioku': true } },
    })
    expect(JSON.parse(readFileSync(desktopCfg, 'utf8'))).toEqual({
      mcp: { servers: { keep: { command: 'echo' } } },
    })
    expect(JSON.parse(readFileSync(wsZcode, 'utf8'))).toEqual({})
    expect(JSON.parse(readFileSync(wsAgentsMcp, 'utf8'))).toEqual({})
  })

  it('opencode：支持 opencode.jsonc、非 Lore 记忆插件与项目 .opencode/plugins', async () => {
    const jsoncFile = join(env.OPENCODE_CONFIG_DIR, 'opencode.jsonc')
    mkdirSync(env.OPENCODE_CONFIG_DIR, { recursive: true })
    writeFileSync(
      jsoncFile,
      [
        '{',
        '  // 用户注释',
        '  "plugin": ["opencode-mem0", "@supermemory/opencode-supermemory", "@kioku-memory/plugin-opencode",],',
        '  "mcp": {',
        '    "mem0": { "type": "local", "command": ["npx", "@mem0/mcp"] },',
        '  },',
        '}',
      ].join('\n'),
    )
    const wsPluginsDir = join(dir, '.opencode', 'plugins')
    mkdirSync(wsPluginsDir, { recursive: true })
    const targetScript = join(dir, 'ext-supermemory.js')
    writeFileSync(targetScript, 'export default {}')
    const linkFile = join(wsPluginsDir, 'supermemory')
    symlinkSync(targetScript, linkFile)
    const customMem0 = join(wsPluginsDir, 'mem0.ts')
    writeFileSync(customMem0, 'export default {}')

    const items = await scanConflicts('opencode', { env, cwd: dir })
    expect(items.filter((i) => i.removable)).toHaveLength(4)
    expect(items.filter((i) => !i.removable)).toHaveLength(1)

    const results = await removeConflicts(
      items.filter((i) => i.removable),
      { env, cwd: dir },
    )
    expect(results.every((r) => r.ok)).toBe(true)
    expect(JSON.parse(readFileSync(jsoncFile, 'utf8'))).toEqual({
      plugin: ['@kioku-memory/plugin-opencode'],
    })
    expect(lstatSync(linkFile, { throwIfNoEntry: false })).toBeUndefined()
    expect(existsSync(customMem0)).toBe(true)
  })

  it('openclaw：覆盖全部 5 个冲突扩展目录并在清理后尝试重启网关', async () => {
    const binDir = join(dir, 'bin')
    mkdirSync(binDir, { recursive: true })
    const ocCalls = join(dir, 'oc-restart.log')
    const bin = fakeCommand(
      binDir,
      'openclaw',
      `const fs = require('node:fs')\nfs.appendFileSync(${JSON.stringify(ocCalls)}, process.argv.slice(2).join(' ') + '\\n')`,
    )
    const ocEnv = {
      ...env,
      KIOKU_OPENCLAW_BIN: bin,
      PATH: `${binDir}${delimiter}${process.env.PATH}`,
    }
    const ocDir = join(env.OPENCLAW_HOME, '.openclaw')
    mkdirSync(join(ocDir, 'extensions', 'mem0'), { recursive: true })
    mkdirSync(join(ocDir, 'extensions', 'supermemory'), { recursive: true })
    writeFileSync(
      join(ocDir, 'openclaw.json'),
      JSON.stringify({ plugins: { entries: { mem0: { enabled: true } } } }),
    )

    const items = await scanConflicts('openclaw', { env: ocEnv, cwd: dir })
    expect(items.filter((i) => i.removable)).toHaveLength(3)
    const results = await removeConflicts(items, { env: ocEnv, cwd: dir })
    expect(results.every((r) => r.ok)).toBe(true)
    expect(readFileSync(ocCalls, 'utf8')).toContain('gateway restart')
    expect(existsSync(join(ocDir, 'extensions', 'mem0'))).toBe(false)
    expect(existsSync(join(ocDir, 'extensions', 'supermemory'))).toBe(false)
  })

  it('hermes：覆盖 mem0/supermemory/hindsight 提供方、技能插件目录与 config.yaml mcp_servers，不误判模型提供方', async () => {
    mkdirSync(join(env.HERMES_HOME, 'plugins', 'mem0_memory'), { recursive: true })
    writeFileSync(
      join(env.HERMES_HOME, 'plugins', 'mem0_memory', 'plugin.yaml'),
      'name: mem0_memory\n',
    )
    const cfgYaml = join(env.HERMES_HOME, 'config.yaml')
    writeFileSync(
      cfgYaml,
      [
        'model:',
        '  provider: openai',
        'memory:',
        '  provider: hindsight',
        'mcp_servers:',
        '  supermemory:',
        '    url: https://mcp.supermemory.ai',
        '  kioku:',
        '    url: https://kioku.example.com/v1/mcp',
        '',
      ].join('\n'),
    )

    const items = await scanConflicts('hermes', { env, cwd: dir })
    expect(items.filter((i) => i.removable)).toHaveLength(1)
    const providerWarn = items.find((i) => i.tool === 'hindsight')
    expect(providerWarn?.removable).toBe(false)
    expect(providerWarn?.hint).toContain('Hermes 桌面端')
    const mcpWarn = items.find((i) => i.tool === 'supermemory')
    expect(mcpWarn?.removable).toBe(false)
    expect(mcpWarn?.summary).toContain('mcp_servers.supermemory')

    await removeConflicts(
      items.filter((i) => i.removable),
      { env, cwd: dir },
    )
    expect(existsSync(join(env.HERMES_HOME, 'plugins', 'mem0_memory'))).toBe(false)
  })

  it('gemini 与 pi：补扫项目设置、hooks、非 Lore 冲突包，移除前优先调用 CLI 卸载命令', async () => {
    const binDir = join(dir, 'bin')
    mkdirSync(binDir, { recursive: true })
    const geminiCalls = join(dir, 'gemini-calls.log')
    const piCalls = join(dir, 'pi-calls.log')
    fakeCommand(
      binDir,
      'gemini',
      `const fs = require('node:fs')\nfs.appendFileSync(${JSON.stringify(geminiCalls)}, process.argv.slice(2).join(' ') + '\\n')`,
    )
    fakeCommand(
      binDir,
      'pi',
      `const fs = require('node:fs')\nfs.appendFileSync(${JSON.stringify(piCalls)}, process.argv.slice(2).join(' ') + '\\n')`,
    )
    const cliEnv = { ...env, PATH: `${binDir}${delimiter}${process.env.PATH}` }

    const gDir = join(env.GEMINI_CLI_HOME, '.gemini')
    mkdirSync(join(gDir, 'extensions', 'mem0'), { recursive: true })
    writeFileSync(
      join(gDir, 'extensions', 'mem0', 'gemini-extension.json'),
      JSON.stringify({ name: 'mem0' }),
    )
    const wsGeminiSettings = join(dir, '.gemini', 'settings.json')
    mkdirSync(join(dir, '.gemini'), { recursive: true })
    writeFileSync(
      wsGeminiSettings,
      JSON.stringify({
        hooks: {
          BeforeAgent: [{ hooks: [{ command: 'node /opt/mem0-before.mjs' }] }],
        },
      }),
    )

    const gItems = await scanConflicts('gemini', { env: cliEnv, cwd: dir })
    expect(gItems.filter((i) => i.removable)).toHaveLength(2)
    await removeConflicts(gItems, { env: cliEnv, cwd: dir })
    expect(readFileSync(geminiCalls, 'utf8')).toContain('extensions uninstall mem0')
    expect(JSON.parse(readFileSync(wsGeminiSettings, 'utf8'))).toEqual({})

    mkdirSync(env.PI_CODING_AGENT_DIR, { recursive: true })
    const piSettings = join(env.PI_CODING_AGENT_DIR, 'settings.json')
    writeFileSync(
      piSettings,
      JSON.stringify({
        packages: ['npm:@supermemory/pi-plugin', 'git:github.com/lonelyman0108/kioku-plugins'],
      }),
    )
    const piItems = await scanConflicts('pi', { env: cliEnv, cwd: dir })
    expect(piItems.filter((i) => i.removable)).toHaveLength(1)
    await removeConflicts(piItems, { env: cliEnv, cwd: dir })
    expect(readFileSync(piCalls, 'utf8')).toContain('remove npm:@supermemory/pi-plugin')
    expect(JSON.parse(readFileSync(piSettings, 'utf8'))).toEqual({
      packages: ['git:github.com/lonelyman0108/kioku-plugins'],
    })
  })

  it('agy：plugins.json 共享源仅移除 include_only 冲突项并保留非冲突插件，全部删空才移除整条', async () => {
    mkdirSync(env.AGY_HOME, { recursive: true })
    const pluginsJson = join(env.AGY_HOME, 'plugins.json')
    writeFileSync(
      pluginsJson,
      JSON.stringify({
        entries: [
          { path: '/shared/plugins', include_only: ['my-tool', 'lore'] },
          { path: '/shared/only-conflicts', include_only: ['lore', 'mem0'] },
          { path: '/Users/dev/mem0-workspace/kioku-plugins/plugins/agy' },
        ],
        inherits: [{ path: '/shared/team', include_only: ['keep-a', 'supermemory'] }],
      }),
    )

    const items = await scanConflicts('agy', { env, cwd: dir })
    expect(items.map((i) => i.tool).sort()).toEqual(['lore', 'lore', 'mem0', 'supermemory'])
    const results = await removeConflicts(items, { env, cwd: dir })
    expect(results.every((r) => r.ok && r.changed)).toBe(true)

    expect(JSON.parse(readFileSync(pluginsJson, 'utf8'))).toEqual({
      entries: [
        { path: '/shared/plugins', include_only: ['my-tool'] },
        { path: '/Users/dev/mem0-workspace/kioku-plugins/plugins/agy' },
      ],
      inherits: [{ path: '/shared/team', include_only: ['keep-a'] }],
    })
  })

  it('全平台排除 kioku 自身（即使位于含 mem0/lore 父目录下），但仍识别用户目录下的真实 Lore 钩子', async () => {
    mkdirSync(env.AGY_HOME, { recursive: true })
    writeFileSync(
      join(env.AGY_HOME, 'mcp_config.json'),
      JSON.stringify({
        mcpServers: {
          kioku: { url: 'https://mem0-dev.example.com/v1/mcp' },
        },
      }),
    )
    writeFileSync(
      join(env.AGY_HOME, 'hooks.json'),
      JSON.stringify({
        custom: {
          SessionStart: [
            {
              type: 'command',
              command: 'node /Users/dev/mem0-workspace/kioku-plugins/plugins/agy/hooks/forward.mjs',
            },
            {
              type: 'command',
              command: 'node /Users/kioku/.lore/hooks/lore/run.mjs',
            },
          ],
        },
      }),
    )

    mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true })
    writeFileSync(
      join(env.CLAUDE_CONFIG_DIR, 'settings.json'),
      JSON.stringify({
        hooks: {
          SessionStart: [
            {
              hooks: [
                {
                  type: 'command',
                  command: 'node /Users/dev/lore-work/plugins/kioku/hooks/forward.mjs',
                },
              ],
            },
          ],
        },
      }),
    )

    const agyItems = await scanConflicts('agy', { env, cwd: dir })
    expect(agyItems).toHaveLength(1)
    expect(agyItems[0].tool).toBe('lore')
    await removeConflicts(agyItems, { env, cwd: dir })
    expect(JSON.parse(readFileSync(join(env.AGY_HOME, 'hooks.json'), 'utf8'))).toEqual({
      custom: {
        SessionStart: [
          {
            type: 'command',
            command: 'node /Users/dev/mem0-workspace/kioku-plugins/plugins/agy/hooks/forward.mjs',
          },
        ],
      },
    })

    const claudeItems = await scanConflicts('claude-code', { env, cwd: dir })
    expect(claudeItems).toHaveLength(0)
  })

  it('含密钥的 Codex TOML、CLAUDE.md 与 DSH YAML 清理时不写入明文 .kioku-backup', async () => {
    mkdirSync(env.CODEX_HOME, { recursive: true })
    const codexCfg = join(env.CODEX_HOME, 'config.toml')
    writeFileSync(
      codexCfg,
      [
        '[mcp_servers.lore]',
        'url = "http://127.0.0.1:18901/api/mcp"',
        '"api_key" = "sk_secret_123"',
        '',
        '[mcp_servers.keep]',
        'token = "kioku_aaaa1111"',
        '',
      ].join('\n'),
    )
    const codexItems = await scanConflicts('codex', { env, cwd: dir })
    await removeConflicts(codexItems, { env, cwd: dir })
    expect(existsSync(`${codexCfg}.kioku-backup`)).toBe(false)

    mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true })
    const claudeMd = join(env.CLAUDE_CONFIG_DIR, 'CLAUDE.md')
    writeFileSync(
      claudeMd,
      '@~/.claude/lore-guidance.md\n\n# Secret note\nAuthorization: Bearer sk_test_secret\n',
    )
    const claudeItems = await scanConflicts('claude-code', { env, cwd: dir })
    await removeConflicts(claudeItems, { env, cwd: dir })
    expect(readFileSync(claudeMd, 'utf8')).toBe(
      '# Secret note\nAuthorization: Bearer sk_test_secret\n',
    )
    expect(existsSync(`${claudeMd}.kioku-backup`)).toBe(false)

    mkdirSync(env.DSH_HOME, { recursive: true })
    const patchFile = join(env.DSH_HOME, 'cordis.patch.yml')
    writeFileSync(
      patchFile,
      [
        '# >>> lore (managed) >>>',
        '- serverName: lore',
        '# <<< lore (managed) <<<',
        '- token: super_secret_value',
        '',
      ].join('\n'),
    )
    const dshItems = await scanConflicts('dsh', { env, cwd: dir })
    await removeConflicts(dshItems, { env, cwd: dir })
    expect(existsSync(`${patchFile}.kioku-backup`)).toBe(false)
  })

  it('未传 HOME/USERPROFILE 的隔离环境不会回退读取宿主机目录', async () => {
    const bareEnv = {
      PATH: '',
      KIOKU_CONFIG_DIR: join(dir, 'kioku-bare'),
      KIOKU_APP_DIRS: '',
      CODEX_HOME: join(dir, 'codex-bare'),
      OPENCODE_CONFIG_DIR: join(dir, 'opencode-bare'),
    }
    const workDir = join(dir, 'bare-cwd')
    mkdirSync(workDir, { recursive: true })

    for (const platform of ['agy', 'claude-code', 'codex', 'opencode']) {
      const items = await scanConflicts(platform, { env: bareEnv, cwd: workDir })
      expect(items).toEqual([])
    }
  })

  it('claude-code：CLI 移除传 cwd 与 --scope project 且返回 changed=true；无 CLI 时一次同清两处并正确回报 changed=false', async () => {
    const projectDir = join(dir, 'claude-project')
    mkdirSync(projectDir, { recursive: true })

    // 场景 A：有 CLI 且 CLI 直接删除配置文件中的条目
    const binDir = join(dir, 'bin-claude')
    mkdirSync(binDir, { recursive: true })
    const logFile = join(dir, 'claude-mcp.log')
    const claudeJson = join(env.CLAUDE_CONFIG_DIR, '.claude.json')
    const projectMcp = join(projectDir, '.mcp.json')
    mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true })
    writeFileSync(
      claudeJson,
      JSON.stringify({
        projects: {
          [projectDir]: {
            mcpServers: {
              mem0: { command: 'npx', args: ['@mem0/mcp'] },
            },
          },
        },
      }),
    )
    writeFileSync(
      projectMcp,
      JSON.stringify({
        mcpServers: {
          lore: { url: 'http://127.0.0.1:18901/api/mcp' },
        },
      }),
    )
    fakeCommand(
      binDir,
      'claude',
      [
        `const fs = require('node:fs')`,
        `const args = process.argv.slice(2)`,
        `fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ cwd: process.cwd(), args }) + '\\n')`,
        `if (args[0] === 'mcp' && args[1] === 'remove' && args.includes('--scope')) {`,
        `  fs.writeFileSync(${JSON.stringify(projectMcp)}, JSON.stringify({ mcpServers: {} }))`,
        `} else if (args[0] === 'mcp' && args[1] === 'remove' && args[2] === 'mem0') {`,
        `  const cur = JSON.parse(fs.readFileSync(${JSON.stringify(claudeJson)}, 'utf8'))`,
        `  delete cur.projects[${JSON.stringify(projectDir)}].mcpServers.mem0`,
        `  fs.writeFileSync(${JSON.stringify(claudeJson)}, JSON.stringify(cur))`,
        `}`,
      ].join('\n'),
    )
    const cliEnv = { ...env, PATH: `${binDir}${delimiter}${process.env.PATH}` }
    const cliItems = await scanConflicts('claude-code', { env: cliEnv, cwd: projectDir })
    expect(cliItems).toHaveLength(2)
    const cliResults = await removeConflicts(cliItems, { env: cliEnv, cwd: projectDir })
    expect(cliResults.every((r) => r.ok && r.changed)).toBe(true)

    const logged = readFileSync(logFile, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(logged.every((entry) => entry.cwd.endsWith('claude-project'))).toBe(true)
    expect(logged.some((entry) => entry.args.join(' ') === 'mcp remove lore --scope project')).toBe(
      true,
    )
    expect(logged.some((entry) => entry.args.join(' ') === 'mcp remove mem0')).toBe(true)

    // 场景 B：无 CLI 时一次同清 settings.json 与 installed_plugins.json，重复清理返回 changed=false
    const settingsFile = join(env.CLAUDE_CONFIG_DIR, 'settings.json')
    const installedFile = join(env.CLAUDE_CONFIG_DIR, 'plugins', 'installed_plugins.json')
    mkdirSync(join(env.CLAUDE_CONFIG_DIR, 'plugins'), { recursive: true })
    writeFileSync(settingsFile, JSON.stringify({ enabledPlugins: { 'lore@lore': true } }))
    writeFileSync(installedFile, JSON.stringify({ plugins: { 'lore@lore': { version: '1.0' } } }))

    const noCliItems = await scanConflicts('claude-code', { env, cwd: projectDir })
    expect(noCliItems.filter((i) => i.removable)).toHaveLength(2)
    const first = await removeConflicts(noCliItems, { env, cwd: projectDir })
    expect(first.every((r) => r.ok && r.changed)).toBe(true)
    expect(JSON.parse(readFileSync(settingsFile, 'utf8'))).toEqual({})
    expect(JSON.parse(readFileSync(installedFile, 'utf8'))).toEqual({ plugins: {} })

    const second = await removeConflicts(noCliItems, { env, cwd: projectDir })
    expect(second.every((r) => r.ok && r.changed === false)).toBe(true)
  })

  it('codex 行内表限定 [mcp_servers]、dsh 颠倒标记不误截、opencode.jsonc 提示去注释、openclaw/zcode 重复清理返回 changed=false', async () => {
    // Codex：非 [mcp_servers] 段不误报，[mcp_servers] 内带点键与行内表准确告警
    mkdirSync(env.CODEX_HOME, { recursive: true })
    writeFileSync(
      join(env.CODEX_HOME, 'config.toml'),
      [
        '[other_section]',
        'lore = { foo = 1 }',
        'mem0.command = "not-mcp"',
        '',
        '[mcp_servers]',
        'lore.command = "npx"',
        'supermemory = { url = "https://mcp.supermemory.ai" }',
        '',
      ].join('\n'),
    )
    const codexItems = await scanConflicts('codex', { env, cwd: dir })
    expect(codexItems.map((i) => i.tool).sort()).toEqual(['lore', 'supermemory'])
    expect(codexItems.every((i) => !i.removable)).toBe(true)

    // DSH：结束标记早于开始标记时不识别也不截断文件
    mkdirSync(env.DSH_HOME, { recursive: true })
    const malformedPatch = join(env.DSH_HOME, 'cordis.patch.yml')
    const malformedBody = '# <<< lore (managed) <<<\n- keep: true\n# >>> lore (managed) >>>\n'
    writeFileSync(malformedPatch, malformedBody)
    const dshItems = await scanConflicts('dsh', { env, cwd: dir })
    expect(dshItems).toEqual([])
    expect(readFileSync(malformedPatch, 'utf8')).toBe(malformedBody)

    // OpenCode .jsonc：提示并在清理结果中说明重排并去除注释
    mkdirSync(env.OPENCODE_CONFIG_DIR, { recursive: true })
    const jsoncFile = join(env.OPENCODE_CONFIG_DIR, 'opencode.jsonc')
    writeFileSync(
      jsoncFile,
      [
        '{',
        '  // 用户注释',
        '  "mcp": { "lore": { "url": "http://127.0.0.1:18901/api/mcp" } },',
        '  "plugin": ["opencode-mem0", "keep-plugin"]',
        '}',
      ].join('\n'),
    )
    const ocItems = await scanConflicts('opencode', { env, cwd: dir })
    expect(ocItems).toHaveLength(2)
    expect(ocItems.every((i) => i.hint?.includes('去除注释'))).toBe(true)
    const ocResults = await removeConflicts(ocItems, { env, cwd: dir })
    expect(ocResults.every((r) => r.ok && r.changed && r.message.includes('去除注释'))).toBe(true)

    // OpenClaw 与 ZCode：无 CLI 重复调用 remove 返回 changed=false
    const ocCfgDir = join(env.OPENCLAW_HOME, '.openclaw')
    mkdirSync(ocCfgDir, { recursive: true })
    writeFileSync(
      join(ocCfgDir, 'openclaw.json'),
      JSON.stringify({ plugins: { entries: { lore: { enabled: true } } } }),
    )
    const openclawItems = await scanConflicts('openclaw', { env, cwd: dir })
    expect(
      (await openclawItems[0].remove({ env, cwd: dir, noBackupFiles: new Set() })).changed,
    ).toBe(true)
    expect(
      (await openclawItems[0].remove({ env, cwd: dir, noBackupFiles: new Set() })).changed,
    ).toBe(false)

    const zcodeCliDir = join(env.HOME, '.zcode', 'cli')
    mkdirSync(zcodeCliDir, { recursive: true })
    writeFileSync(
      join(zcodeCliDir, 'config.json'),
      JSON.stringify({ plugins: { enabledPlugins: { 'lore@lore': true } } }),
    )
    const zcodeItems = await scanConflicts('zcode', { env, cwd: dir })
    expect((await zcodeItems[0].remove({ env, cwd: dir, noBackupFiles: new Set() })).changed).toBe(
      true,
    )
    expect((await zcodeItems[0].remove({ env, cwd: dir, noBackupFiles: new Set() })).changed).toBe(
      false,
    )
  })

  it('codex 多行 mcp_servers 行内表（含嵌套花括号与新候选名）、dsh 多块托管标记、openclaw installs 清理', async () => {
    // Codex：只匹配顶层 mcp_servers 键，不误报嵌套对象里的 cipher = "aes"
    mkdirSync(env.CODEX_HOME, { recursive: true })
    writeFileSync(
      join(env.CODEX_HOME, 'config.toml'),
      [
        'mcp_servers = {',
        '  tls_server = { url = "https://example.com", opts = { cipher = "aes-256", mem0 = "nested" } }, # hindsight = {}',
        '  cipher = { command = "cipher-mcp" },',
        '  hindsight = { command = "hindsight-mcp" },',
        '  "lore-memory" = { command = "npx" },',
        '}',
        '',
      ].join('\n'),
    )
    const codexItems = await scanConflicts('codex', { env, cwd: dir })
    expect(codexItems.map((i) => i.tool).sort()).toEqual(['cipher', 'hindsight', 'lore'])

    // DSH：一次移除多个连续/分隔的 Lore 托管块
    mkdirSync(env.DSH_HOME, { recursive: true })
    const patchFile = join(env.DSH_HOME, 'cordis.patch.yml')
    writeFileSync(
      patchFile,
      [
        '# >>> lore (managed) >>>',
        '- serverName: lore-first',
        '# <<< lore (managed) <<<',
        '- keep: middle',
        '# >>> lore (managed) >>>',
        '- serverName: lore-second',
        '# <<< lore (managed) <<<',
        '- keep: tail',
        '',
      ].join('\n'),
    )
    const dshItems = await scanConflicts('dsh', { env, cwd: dir })
    expect(dshItems).toHaveLength(1)
    const dshRes = await removeConflicts(dshItems, { env, cwd: dir })
    expect(dshRes[0].ok && dshRes[0].changed).toBe(true)
    const remainingPatch = readFileSync(patchFile, 'utf8')
    expect(remainingPatch).toContain('keep: middle')
    expect(remainingPatch).toContain('keep: tail')
    expect(remainingPatch).not.toContain('lore (managed)')

    // OpenClaw：连带移除 plugins.installs.<id> 并在清空后删掉 installs 键
    const ocCfgDir = join(env.OPENCLAW_HOME, '.openclaw')
    const ocCfgFile = join(ocCfgDir, 'openclaw.json')
    mkdirSync(ocCfgDir, { recursive: true })
    writeFileSync(
      ocCfgFile,
      JSON.stringify({
        plugins: {
          installs: { lore: { version: '1.0.0' } },
          entries: { lore: { enabled: true }, other: { enabled: true } },
        },
      }),
    )
    const ocItems = await scanConflicts('openclaw', { env, cwd: dir })
    expect(ocItems.length).toBeGreaterThan(0)
    await removeConflicts(ocItems, { env, cwd: dir })
    expect(JSON.parse(readFileSync(ocCfgFile, 'utf8'))).toEqual({
      plugins: { entries: { other: { enabled: true } } },
    })
  })

  it('Kioku 自身重复/遮蔽 MCP 检测与清理（opencode / pi / agy 旧目录不误伤主配置 / claude-code）', async () => {
    // OpenCode mcp.kioku
    mkdirSync(env.OPENCODE_CONFIG_DIR, { recursive: true })
    const ocFile = join(env.OPENCODE_CONFIG_DIR, 'opencode.json')
    writeFileSync(
      ocFile,
      JSON.stringify({ mcp: { kioku: { type: 'remote' }, keep: { type: 'local' } } }),
    )
    expect((await scanConflicts('opencode', { env, cwd: dir, includeSelf: false })).length).toBe(0)
    const ocSelf = await scanConflicts('opencode', { env, cwd: dir })
    expect(ocSelf.map((i) => i.tool)).toEqual(['kioku'])
    await removeConflicts(ocSelf, { env, cwd: dir })
    expect(JSON.parse(readFileSync(ocFile, 'utf8'))).toEqual({ mcp: { keep: { type: 'local' } } })

    // pi mcpServers.kioku
    mkdirSync(env.PI_CODING_AGENT_DIR, { recursive: true })
    const piMcp = join(env.PI_CODING_AGENT_DIR, 'mcp.json')
    writeFileSync(piMcp, JSON.stringify({ mcpServers: { kioku: { url: 'http://127.0.0.1:9' } } }))
    const piSelf = await scanConflicts('pi', { env, cwd: dir })
    expect(piSelf.map((i) => i.tool)).toEqual(['kioku'])
    await removeConflicts(piSelf, { env, cwd: dir })
    expect(JSON.parse(readFileSync(piMcp, 'utf8'))).toEqual({})

    // AGY：只检出旧目录（含 antigravity-cli），绝不误伤主配置 .gemini/config/mcp_config.json
    const agyHomeRoot = join(dir, 'agy-self-home')
    const agyEnv = { ...env, HOME: agyHomeRoot, USERPROFILE: agyHomeRoot }
    delete agyEnv.AGY_HOME
    const primaryMcp = join(agyHomeRoot, '.gemini', 'config', 'mcp_config.json')
    const legacyCliMcp = join(agyHomeRoot, '.gemini', 'antigravity-cli', 'mcp_config.json')
    mkdirSync(join(agyHomeRoot, '.gemini', 'config'), { recursive: true })
    mkdirSync(join(agyHomeRoot, '.gemini', 'antigravity-cli'), { recursive: true })
    writeFileSync(
      primaryMcp,
      JSON.stringify({ mcpServers: { kioku: { url: 'http://127.0.0.1:1/v1/mcp' } } }),
    )
    writeFileSync(
      legacyCliMcp,
      JSON.stringify({ mcpServers: { kioku: { url: 'http://127.0.0.1:2/v1/mcp' } } }),
    )
    const agySelf = await scanConflicts('agy', { env: agyEnv, cwd: dir })
    expect(agySelf).toHaveLength(1)
    expect(agySelf[0].summary).toContain('antigravity-cli')
    await removeConflicts(agySelf, { env: agyEnv, cwd: dir })
    expect(JSON.parse(readFileSync(primaryMcp, 'utf8')).mcpServers.kioku).toBeDefined()
    expect(JSON.parse(readFileSync(legacyCliMcp, 'utf8'))).toEqual({})

    // Claude Code：仅单条手动 mcpServers.kioku 且未装插件时不误报；启用插件后检出并可清理
    mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true })
    const claudeJson = join(env.CLAUDE_CONFIG_DIR, '.claude.json')
    const claudeSettings = join(env.CLAUDE_CONFIG_DIR, 'settings.json')
    writeFileSync(
      claudeJson,
      JSON.stringify({ mcpServers: { kioku: { url: 'http://127.0.0.1:9' } } }),
    )
    expect(await scanConflicts('claude-code', { env, cwd: dir })).toEqual([])

    writeFileSync(claudeSettings, JSON.stringify({ enabledPlugins: { 'kioku@kioku': true } }))
    const ccSelf = await scanConflicts('claude-code', { env, cwd: dir })
    expect(ccSelf.map((i) => i.tool)).toEqual(['kioku'])
    await removeConflicts(ccSelf, { env, cwd: dir })
    expect(JSON.parse(readFileSync(claudeJson, 'utf8'))).toEqual({})

    // Claude Code：installed_plugins.json 中显式禁用或被 enabledPlugins 置 false 时不误删唯一手写 MCP
    const installedFile = join(env.CLAUDE_CONFIG_DIR, 'plugins', 'installed_plugins.json')
    mkdirSync(join(env.CLAUDE_CONFIG_DIR, 'plugins'), { recursive: true })
    writeFileSync(
      claudeJson,
      JSON.stringify({ mcpServers: { kioku: { url: 'http://127.0.0.1:9' } } }),
    )
    writeFileSync(claudeSettings, JSON.stringify({ enabledPlugins: { 'kioku@kioku': false } }))
    writeFileSync(
      installedFile,
      JSON.stringify({ plugins: { 'kioku@kioku': [{ version: '1.1.0' }] } }),
    )
    expect(await scanConflicts('claude-code', { env, cwd: dir })).toEqual([])

    writeFileSync(claudeSettings, JSON.stringify({}))
    writeFileSync(
      installedFile,
      JSON.stringify({ plugins: { 'kioku@kioku': [{ version: '1.1.0', enabled: false }] } }),
    )
    expect(await scanConflicts('claude-code', { env, cwd: dir })).toEqual([])

    // Claude Code：未启用插件但存在两份手写 mcpServers.kioku 时保留首份，仅标记多余副本
    const projMcp = join(dir, '.mcp.json')
    writeFileSync(
      projMcp,
      JSON.stringify({ mcpServers: { kioku: { url: 'http://127.0.0.1:10' } } }),
    )
    const dupItems = await scanConflicts('claude-code', { env, cwd: dir })
    expect(dupItems).toHaveLength(1)
    expect(dupItems[0].summary).toContain('.mcp.json')
    await removeConflicts(dupItems, { env, cwd: dir })
    expect(JSON.parse(readFileSync(claudeJson, 'utf8')).mcpServers.kioku).toBeDefined()
    expect(JSON.parse(readFileSync(projMcp, 'utf8'))).toEqual({})
  })
})
