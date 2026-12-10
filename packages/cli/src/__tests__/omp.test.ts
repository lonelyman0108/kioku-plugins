import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { fakeCommand, posixOnly } from '../../../core/lib/__tests__/fakeCommand.mjs'
import { removeConflicts, scanConflicts } from '../conflicts.ts'
import { connectPlatforms } from '../connect.ts'
import { readProfile, readToolCacheSync, toolCacheFile, writeProfile } from '../core.ts'
import { detectPlatformPresence, resolvePlatformCommand } from '../detection.ts'
import { doctor } from '../doctor.ts'
import { installPlugin, uninstallPlugin, verifyConnectionHandshake } from '../installer.ts'
import { detectLegacyPlugin } from '../legacy.ts'
import { login, UnsupportedRuntimeFamily } from '../login.ts'
import {
  activeOmpProfile,
  clearOmpHomeCache,
  isPiCodingAgentDirSharedWithPi,
  ompBuiltInMemoryState,
  ompConfigRoot,
  ompHome,
  ompPluginDirs,
  parseOmpConfigPathOutput,
  parseOmpMemoryBackend,
  resolveOmpHome,
} from '../omp.ts'
import { platformDetails, scanPlatform } from '../panel.ts'
import { PLATFORMS } from '../platforms.ts'
import { setup } from '../setup.ts'
import { BUNDLED_PLATFORMS, CLI_VERSION, readInstalledPluginVersion } from '../version.ts'

const KEY = 'kioku_omp_cli_test_key'
const TOOLS = [
  { name: 'kioku_search', description: 'Search memories', inputSchema: { type: 'object' } },
  { name: 'kioku_get', description: 'Get memory', inputSchema: { type: 'object' } },
]

interface RequestRecord {
  url: string
  body: Record<string, unknown> | null
}

let server: Server
let base: string
let requests: RequestRecord[] = []
let whoRuntimeFamily = 'omp'
let authorizeHandler: (body: Record<string, unknown> | null) => {
  status: number
  body: Record<string, unknown>
}
let tokenReplies: Array<{ status: number; body: Record<string, unknown> }> = []

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => (raw += chunk))
    req.on('end', () => {
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null
      requests.push({ url: req.url ?? '', body })
      if (req.url === '/v1/health') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ status: 'ok', api: 3, version: '1.1.1' }))
        return
      }
      if (req.url === '/v1/device/authorize') {
        const reply = authorizeHandler(body)
        res.writeHead(reply.status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(reply.body))
        return
      }
      if (req.url === '/v1/device/token') {
        const reply =
          tokenReplies.length > 1
            ? tokenReplies.shift()!
            : (tokenReplies[0] ?? {
                status: 200,
                body: { status: 'approved', key: KEY, client: { slug: 'omp', name: 'Oh My Pi' } },
              })
        res.writeHead(reply.status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(reply.body))
        return
      }
      if (req.url === '/v1/mcp') {
        res.writeHead(200, { 'content-type': 'application/json' })
        if (body?.method === 'initialize') {
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: body.id,
              result: { protocolVersion: '2025-03-26', capabilities: { tools: {} } },
            }),
          )
          return
        }
        if (body?.method === 'tools/list') {
          res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { tools: TOOLS } }))
          return
        }
        res.end(JSON.stringify({ jsonrpc: '2.0', id: body?.id ?? 1, result: {} }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          accountName: 'owner',
          key: {
            id: 'key-omp',
            name: 'omp',
            prefix: 'kioku_omp',
            runtimeFamily: whoRuntimeFamily,
            envs: [],
            allowedRealms: null,
            canWrite: true,
            canResolveCredentials: false,
          },
          client: {
            slug: whoRuntimeFamily,
            name: whoRuntimeFamily === 'omp' ? 'Oh My Pi' : whoRuntimeFamily,
            runtimeFamily: whoRuntimeFamily,
          },
        }),
      )
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

let dir: string
let bin: string
let env: Record<string, string | undefined>

beforeEach(() => {
  clearOmpHomeCache()
  requests = []
  whoRuntimeFamily = 'omp'
  authorizeHandler = () => ({
    status: 201,
    body: {
      deviceCode: 'device-code-omp',
      userCode: 'BCDF-GHJK',
      verificationPath: '/authorize',
      expiresIn: 600,
      interval: 1,
    },
  })
  tokenReplies = [
    {
      status: 200,
      body: { status: 'approved', key: KEY, client: { slug: 'omp', name: 'Oh My Pi' } },
    },
  ]
  dir = mkdtempSync(join(tmpdir(), 'kioku-omp-cli-'))
  bin = join(dir, 'bin')
  mkdirSync(bin)
  mkdirSync(join(dir, 'home'), { recursive: true })
  const pathKey = Object.keys(process.env).find((k) => k.toLowerCase() === 'path') ?? 'PATH'
  const pathParts = [bin, dirname(process.execPath)]
  if (process.platform === 'win32') {
    pathParts.push(join(process.env.SystemRoot || 'C:\\Windows', 'System32'))
  }
  env = {
    ...process.env,
    HOME: join(dir, 'home'),
    USERPROFILE: join(dir, 'home'),
    XDG_CONFIG_HOME: join(dir, 'home', '.config'),
    XDG_CACHE_HOME: join(dir, 'home', '.cache'),
    LOCALAPPDATA: join(dir, 'local-app-data'),
    APPDATA: join(dir, 'roaming-app-data'),
    KIOKU_APP_DIRS: '',
    KIOKU_CONFIG_DIR: join(dir, 'kioku'),
    KIOKU_LANG: 'zh-CN',
    [pathKey]: pathParts.join(delimiter),
  }
  delete env.PI_CONFIG_DIR
  delete env.PI_CODING_AGENT_DIR
  delete env.OMP_PROFILE
  delete env.PI_PROFILE
  delete env.KIOKU_OMP_BIN
  if (pathKey !== 'PATH') delete env.PATH
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

async function run(command: typeof setup | typeof doctor, args: string[], customEnv = env) {
  let text = ''
  const io = {
    env: customEnv,
    cwd: dir,
    out: { write: (chunk: string) => ((text += chunk), true) },
    readKey: async () => KEY,
    login: null,
  }
  return { code: await command(args, io), text }
}

describe('Oh My Pi 路径解析、YAML 探测与多形态识别', () => {
  it('ompHome 正确处理默认路径、PI_CONFIG_DIR、OMP_PROFILE 显式空串与 PI_CODING_AGENT_DIR', () => {
    expect(ompHome(env)).toBe(join(dir, 'home', '.omp', 'agent'))
    expect(ompHome({ ...env, PI_CONFIG_DIR: '.omp-work' })).toBe(
      join(dir, 'home', '.omp-work', 'agent'),
    )
    // 与真实 omp 一致：PI_CONFIG_DIR 无论是否带前导斜杠或波浪号，均拼在用户主目录下
    expect(ompConfigRoot({ ...env, PI_CONFIG_DIR: '/tmp/abs-omp' })).toBe(
      join(dir, 'home', '/tmp/abs-omp'),
    )
    expect(ompHome({ ...env, PI_CONFIG_DIR: '/tmp/abs-omp' })).toBe(
      join(dir, 'home', '/tmp/abs-omp', 'agent'),
    )
    expect(ompHome({ ...env, PI_CONFIG_DIR: '~/.tilde-omp' })).toBe(
      join(dir, 'home', '~/.tilde-omp', 'agent'),
    )
    expect(ompHome({ ...env, OMP_PROFILE: 'work' })).toBe(
      join(dir, 'home', '.omp', 'profiles', 'work', 'agent'),
    )
    expect(ompHome({ ...env, PI_PROFILE: 'lab' })).toBe(
      join(dir, 'home', '.omp', 'profiles', 'lab', 'agent'),
    )
    // OMP_PROFILE 显式为空串时表示默认 profile，不得回落到 PI_PROFILE
    expect(activeOmpProfile({ ...env, OMP_PROFILE: '', PI_PROFILE: 'lab' })).toBeNull()
    expect(ompHome({ ...env, OMP_PROFILE: '', PI_PROFILE: 'lab' })).toBe(
      join(dir, 'home', '.omp', 'agent'),
    )
    expect(
      ompHome({
        ...env,
        OMP_PROFILE: '',
        PI_PROFILE: 'lab',
        PI_CODING_AGENT_DIR: join(dir, 'shared'),
      }),
    ).toBe(join(dir, 'shared'))
    expect(
      ompHome({ ...env, OMP_PROFILE: 'default', PI_CODING_AGENT_DIR: join(dir, 'shared') }),
    ).toBe(join(dir, 'shared'))
    // 启用命名 profile 时优先级高于 PI_CODING_AGENT_DIR
    expect(ompHome({ ...env, OMP_PROFILE: 'work', PI_CODING_AGENT_DIR: join(dir, 'shared') })).toBe(
      join(dir, 'home', '.omp', 'profiles', 'work', 'agent'),
    )
  })

  it('resolveOmpHome 优先采用 omp config path、过滤项目级/异常输出并在进程内缓存合并并发', async () => {
    const customAgent = join(dir, 'from-cli', 'agent')
    const cfgPath = join(customAgent, 'config.yml')
    expect(parseOmpConfigPathOutput(`\x1b[32m${cfgPath}\x1b[0m\n`, env)).toBe(customAgent)
    expect(parseOmpConfigPathOutput(`Config: ${cfgPath}\n`, env)).toBe(customAgent)
    expect(parseOmpConfigPathOutput(`${customAgent}\n`, env)).toBe(customAgent)
    // 项目级 <cwd>/.omp/config.yml 不得被误判为全局 agent 目录
    expect(
      parseOmpConfigPathOutput(`${join(dir, '.omp', 'config.yml')}\n`, env, { cwd: dir }),
    ).toBeNull()
    // Windows 下拒绝 MSYS 风格的 /c/... 路径，接受 C:\... 路径
    expect(
      parseOmpConfigPathOutput('/c/Users/dev/.omp/agent/config.yml\n', env, { platform: 'win32' }),
    ).toBeNull()
    expect(
      parseOmpConfigPathOutput('Config: C:\\Users\\dev\\.omp\\agent\\config.yml\n', env, {
        platform: 'win32',
      }),
    ).toBe('C:\\Users\\dev\\.omp\\agent')

    const counterFile = join(dir, 'omp-invocations.txt')
    fakeCommand(
      bin,
      'omp',
      `const fs = require('node:fs')
      if (process.argv[2] === 'config' && process.argv[3] === 'path') {
        fs.appendFileSync(${JSON.stringify(counterFile)}, '1\\n')
        process.stdout.write(${JSON.stringify(`${cfgPath}\n`)})
        process.exit(0)
      }
      process.exit(1)`,
    )
    // 并发与连续多次调用应仅触发一次子进程
    const batch = await Promise.all([
      resolveOmpHome(env, dir),
      resolveOmpHome(env, dir),
      resolveOmpHome(env, dir),
    ])
    expect(batch).toEqual([customAgent, customAgent, customAgent])
    expect(await resolveOmpHome(env, dir)).toBe(customAgent)
    expect(readFileSync(counterFile, 'utf8').trim().split('\n')).toHaveLength(1)

    // 清除缓存后命令失败应安全回退到同步推导路径
    clearOmpHomeCache()
    fakeCommand(bin, 'omp', 'process.exit(1)')
    expect(await resolveOmpHome(env, dir)).toBe(join(dir, 'home', '.omp', 'agent'))
  })

  it('parseOmpMemoryBackend 准确解析 YAML 各写法与注释', () => {
    expect(parseOmpMemoryBackend('memory:\n  backend: local\n')).toBe('local')
    expect(parseOmpMemoryBackend('memory:\n  backend: "hindsight" # comment\n')).toBe('hindsight')
    expect(parseOmpMemoryBackend("memory:\n  backend: 'off'\n")).toBe('off')
    expect(parseOmpMemoryBackend('memory: { backend: mnemopi }\n')).toBe('mnemopi')
    expect(parseOmpMemoryBackend('other:\n  backend: local\n')).toBeNull()
    expect(parseOmpMemoryBackend('memory:\n  nested:\n    backend: local\n')).toBeNull()
  })

  it('detection 识别 ~/.bun/bin/omp，且纯 pi 的 PI_CODING_AGENT_DIR 不误判为 omp', async () => {
    const piOnly = join(dir, 'pi-only')
    mkdirSync(piOnly, { recursive: true })
    writeFileSync(join(piOnly, 'settings.json'), JSON.stringify({ packages: [] }))
    const piEnv = { ...env, PI_CODING_AGENT_DIR: piOnly, OMP_PROFILE: '', PI_PROFILE: 'work' }
    expect((await detectPlatformPresence('omp', piEnv)).presence).toBe('absent')

    const bunBin = join(dir, 'home', '.bun', 'bin')
    mkdirSync(bunBin, { recursive: true })
    fakeCommand(bunBin, 'omp', 'process.exit(0)')
    expect(resolvePlatformCommand('omp', env)).toContain('omp')
    expect((await detectPlatformPresence('omp', env)).presence).toBe('installed')
  })
})

describe('Oh My Pi setup / 安装 / 升级 / 卸载 / 版本与遗留检测', () => {
  it('setup --dry-run、写入 omp.json、预热 omp-tools.json、单次内置记忆提醒与 --undo 清理全链路', async () => {
    const dry = await run(setup, ['omp', '--server-url', base, '--dry-run'])
    expect(dry.code).toBe(0)
    expect(dry.text).toContain('没有写入（--dry-run）')
    expect(existsSync(join(dir, 'kioku', 'omp.json'))).toBe(false)

    // 启用 built-in memory.backend 时仅给出一次非阻断提醒，不改写 config.yml，安装提示指向 kioku connect omp
    const ompAgent = join(dir, 'home', '.omp', 'agent')
    mkdirSync(ompAgent, { recursive: true })
    const cfgYaml = join(ompAgent, 'config.yml')
    writeFileSync(cfgYaml, 'memory:\n  backend: local\n')

    const applied = await run(setup, ['omp', '--server-url', base])
    expect(applied.code).toBe(0)
    expect(await readProfile('omp', env)).toMatchObject({ url: base, key: KEY })
    expect(readToolCacheSync('omp', env)?.tools.map((t: { name: string }) => t.name)).toEqual([
      'kioku_search',
      'kioku_get',
    ])
    expect(applied.text.match(/memory\.backend: local/g)).toHaveLength(1)
    expect(applied.text).toContain('kioku connect omp')
    expect(applied.text).not.toContain('cp -r')
    expect(readFileSync(cfgYaml, 'utf8')).toBe('memory:\n  backend: local\n')

    // 卸载配置时同步删除 omp.json 与 omp-tools.json
    const undone = await run(setup, ['omp', '--undo'])
    expect(undone.code).toBe(0)
    expect(await readProfile('omp', env)).toBeNull()
    expect(existsSync(toolCacheFile('omp', env))).toBe(false)
  })

  it('installPlugin / uninstallPlugin 托管部署至 omp config path，version 与 panel 读取同一目录', async () => {
    expect(BUNDLED_PLATFORMS.has('omp')).toBe(true)

    const customAgent = join(dir, 'custom-omp-agent')
    mkdirSync(customAgent, { recursive: true })
    fakeCommand(
      bin,
      'omp',
      `if (process.argv[2] === 'config' && process.argv[3] === 'path') {
        process.stdout.write(${JSON.stringify(`${join(customAgent, 'config.yml')}\n`)})
        process.exit(0)
      }
      process.exit(1)`,
    )

    const installed = await installPlugin('omp', { env, cwd: dir })
    expect(installed.status).toBe('installed')
    const extDir = join(customAgent, 'extensions', 'kioku')
    expect(existsSync(join(extDir, 'index.js'))).toBe(true)
    expect(existsSync(join(extDir, '.kioku-managed.json'))).toBe(true)
    expect(existsSync(join(extDir, '__tests__'))).toBe(false)
    expect(await PLATFORMS.omp.status({ env, cwd: dir })).toEqual({ plugin: true, memory: 'none' })

    // version.ts 与 panel.ts 与安装路径一致，直接从 customAgent 读取托管版本与痕迹
    expect(await readInstalledPluginVersion('omp', { env, cwd: dir })).toBe(CLI_VERSION)
    const scanned = await scanPlatform('omp', { env, cwd: dir, url: base })
    expect(scanned.plugin).toBe(true)
    expect(scanned.installedVersion).toBe(CLI_VERSION)
    expect(scanned.hasSetupState).toBe(true)

    const again = await installPlugin('omp', { env, cwd: dir })
    expect(again.status).toBe('already')

    const upgraded = await installPlugin('omp', { env, cwd: dir, upgrade: true })
    expect(upgraded.status).toBe('upgraded')

    // 卸载托管目录成功
    const uninstalled = await uninstallPlugin('omp', { env, cwd: dir })
    expect(uninstalled.status).toBe('uninstalled')
    expect(existsSync(extDir)).toBe(false)

    // 手动目录（无 .kioku-managed.json）安装时不覆盖、卸载时不自动删除
    mkdirSync(extDir, { recursive: true })
    writeFileSync(join(extDir, 'index.js'), '// manual\n')
    const keep = await installPlugin('omp', { env, cwd: dir, upgrade: true })
    expect(keep.status).toBe('already')
    expect(readFileSync(join(extDir, 'index.js'), 'utf8')).toBe('// manual\n')

    const manualUn = await uninstallPlugin('omp', { env, cwd: dir })
    expect(manualUn.status).toBe('manual')
    expect(existsSync(extDir)).toBe(true)

    const legacy = await detectLegacyPlugin('omp', { env, cwd: dir })
    expect(legacy.manualInstallDir).toBe(extDir)
  })

  it('detectLegacyPlugin 检出旧版托管版本与旧工具缓存，verifyConnectionHandshake 刷新 omp-tools.json', async () => {
    const extDir = join(dir, 'home', '.omp', 'agent', 'extensions', 'kioku')
    mkdirSync(extDir, { recursive: true })
    writeFileSync(
      join(extDir, '.kioku-managed.json'),
      JSON.stringify({ managedBy: '@kioku-memory/cli', version: '0.1.0' }),
    )
    mkdirSync(join(dir, 'kioku'), { recursive: true })
    writeFileSync(
      toolCacheFile('omp', env),
      JSON.stringify({ url: base, tools: [{ name: 'kioku_transfer' }] }),
    )

    const findings = await detectLegacyPlugin('omp', { env, cwd: dir })
    expect(findings.outdatedPlugin).toContain('0.1.0')
    expect(findings.staleToolCache).toBe(true)

    const handshake = await verifyConnectionHandshake('omp', { url: base, key: KEY }, { env })
    expect(handshake.ok).toBe(true)
    expect(readToolCacheSync('omp', env)?.tools.map((t: { name: string }) => t.name)).toEqual([
      'kioku_search',
      'kioku_get',
    ])
  })
})

describe('Oh My Pi 冲突探测、doctor 与 panel 严格校验', () => {
  it('检测重复 omp plugin（package/lock/node_modules）、手动目录、共享 PI_CODING_AGENT_DIR、内置 memory.backend 与可清理 MCP', async () => {
    const sharedDir = join(dir, 'shared-agent')
    mkdirSync(join(sharedDir, 'extensions', 'kioku'), { recursive: true })
    writeFileSync(join(sharedDir, 'extensions', 'kioku', 'index.js'), '// manual\n')
    writeFileSync(join(sharedDir, 'settings.json'), JSON.stringify({ packages: ['foo'] }))
    writeFileSync(join(sharedDir, 'config.yml'), 'memory:\n  backend: hindsight\n')
    writeFileSync(
      join(sharedDir, 'mcp.json'),
      JSON.stringify({
        mcpServers: {
          kioku: { url: `${base}/v1/mcp` },
          lore: { url: 'http://127.0.0.1:9999/api/mcp?client_type=omp' },
        },
      }),
    )
    const pluginsDir = join(dir, 'plugins')
    mkdirSync(join(pluginsDir, 'node_modules', '@kioku-memory', 'omp-dup'), { recursive: true })
    mkdirSync(join(pluginsDir, 'node_modules', 'mem0-mcp'), { recursive: true })
    writeFileSync(
      join(pluginsDir, 'package.json'),
      JSON.stringify({ dependencies: { 'kioku-plugins': 'github:lonelyman0108/kioku-plugins' } }),
    )
    writeFileSync(
      join(pluginsDir, 'omp-plugins.lock.json'),
      JSON.stringify({ plugins: { '@loremem/omp': { version: '1.0.0' } } }),
    )

    await writeProfile('omp', { url: base, key: KEY }, env)
    const sharedEnv = { ...env, PI_CODING_AGENT_DIR: sharedDir }
    expect(await isPiCodingAgentDirSharedWithPi(sharedEnv)).toBe(true)

    const items = await scanConflicts('omp', { env: sharedEnv, cwd: dir, includeSelf: true })
    expect(items.some((i) => i.id.includes(':self-mcp:'))).toBe(true)
    expect(items.some((i) => i.tool === 'lore' && i.removable)).toBe(true)
    expect(items.some((i) => i.id.includes(':omp-plugin:'))).toBe(true)
    expect(items.some((i) => i.id.includes(':omp-lock:') && i.tool === 'lore')).toBe(true)
    expect(items.some((i) => i.id.includes(':omp-node-modules:') && i.tool === 'kioku')).toBe(true)
    expect(items.some((i) => i.id.includes(':omp-node-modules:') && i.tool === 'mem0')).toBe(true)
    expect(items.some((i) => i.id.includes(':manual-dir:'))).toBe(true)
    expect(items.some((i) => i.id.includes(':shared-pi-dir:'))).toBe(true)
    expect(items.some((i) => i.id.includes(':config:') && i.summary.includes('hindsight'))).toBe(
      true,
    )

    // 清理可自动移除的 MCP 冲突项，非阻断提醒保持只读跳过
    const cleaned = await removeConflicts(items, { env: sharedEnv, cwd: dir })
    expect(cleaned.some((r) => r.ok && r.changed)).toBe(true)
    const afterMcp = JSON.parse(readFileSync(join(sharedDir, 'mcp.json'), 'utf8')) as {
      mcpServers?: Record<string, unknown>
    }
    expect(afterMcp.mcpServers).toBeUndefined()

    // 项目级 config.yml 显式设为 off 时覆盖用户级 memory.backend
    mkdirSync(join(dir, '.omp'), { recursive: true })
    writeFileSync(join(dir, '.omp', 'config.yml'), 'memory:\n  backend: off\n')
    expect(await ompBuiltInMemoryState(sharedEnv, dir, sharedDir)).toBeNull()

    // XDG_DATA_HOME 下（默认与命名 profile）的 omp plugin 冲突同样被检出
    const xdgData = join(dir, 'xdg-data')
    const xdgDefaultPlugins = join(xdgData, 'omp', 'plugins')
    mkdirSync(join(xdgDefaultPlugins, 'node_modules', 'mem0-omp'), { recursive: true })
    writeFileSync(
      join(xdgDefaultPlugins, 'package.json'),
      JSON.stringify({ dependencies: { '@kioku-memory/omp': '1.0.0' } }),
    )
    writeFileSync(
      join(xdgDefaultPlugins, 'omp-plugins.lock.json'),
      JSON.stringify({ plugins: { 'lore-memory': { version: '1.0.0' } } }),
    )
    const xdgEnv = { ...env, XDG_DATA_HOME: xdgData }
    expect(ompPluginDirs(xdgEnv, ompHome(xdgEnv))).toEqual([
      xdgDefaultPlugins,
      join(dir, 'home', '.omp', 'plugins'),
    ])
    const xdgItems = await scanConflicts('omp', { env: xdgEnv, cwd: dir, includeSelf: true })
    expect(xdgItems.some((i) => i.id.includes(':omp-plugin:') && i.tool === 'kioku')).toBe(true)
    expect(xdgItems.some((i) => i.id.includes(':omp-lock:') && i.tool === 'lore')).toBe(true)
    expect(xdgItems.some((i) => i.id.includes(':omp-node-modules:') && i.tool === 'mem0')).toBe(
      true,
    )

    // 设了 XDG_DATA_HOME 但未执行 init-xdg（$XDG_DATA_HOME/omp 不存在）时，仍能扫到 ~/.omp/plugins
    const uninitXdgEnv = { ...env, XDG_DATA_HOME: join(dir, 'xdg-uninitialized') }
    const homePlugins = join(dir, 'home', '.omp', 'plugins')
    mkdirSync(homePlugins, { recursive: true })
    writeFileSync(
      join(homePlugins, 'package.json'),
      JSON.stringify({ dependencies: { '@byterover/cipher': '1.0.0' } }),
    )
    const uninitXdgItems = await scanConflicts('omp', {
      env: uninitXdgEnv,
      cwd: dir,
      includeSelf: true,
    })
    expect(uninitXdgItems.some((i) => i.id.includes(':omp-plugin:') && i.tool === 'cipher')).toBe(
      true,
    )

    const xdgWorkPlugins = join(xdgData, 'omp', 'profiles', 'work', 'plugins')
    mkdirSync(xdgWorkPlugins, { recursive: true })
    writeFileSync(
      join(xdgWorkPlugins, 'package.json'),
      JSON.stringify({ dependencies: { 'supermemory-omp': '1.0.0' } }),
    )
    const xdgWorkEnv = { ...env, XDG_DATA_HOME: xdgData, OMP_PROFILE: 'work' }
    expect(ompPluginDirs(xdgWorkEnv, ompHome(xdgWorkEnv))).toEqual([
      xdgWorkPlugins,
      join(dir, 'home', '.omp', 'profiles', 'work', 'plugins'),
    ])
    const xdgWorkItems = await scanConflicts('omp', {
      env: xdgWorkEnv,
      cwd: dir,
      includeSelf: true,
    })
    expect(
      xdgWorkItems.some((i) => i.id.includes(':omp-plugin:') && i.tool === 'supermemory'),
    ).toBe(true)
    expect(xdgWorkItems.some((i) => i.tool === 'kioku')).toBe(false)
  })

  posixOnly('isPiCodingAgentDirSharedWithPi 识别指向同一真实目录的符号链接路径', async () => {
    const realDir = join(dir, 'real-agent')
    const linkDir = join(dir, 'link-agent')
    mkdirSync(realDir, { recursive: true })
    symlinkSync(realDir, linkDir)
    writeFileSync(join(realDir, 'settings.json'), JSON.stringify({ packages: ['foo'] }))
    writeFileSync(join(realDir, 'config.yml'), 'memory:\n  backend: off\n')
    const linkEnv = { ...env, PI_CODING_AGENT_DIR: linkDir }
    expect(await isPiCodingAgentDirSharedWithPi(linkEnv, realDir)).toBe(true)
  })

  it('doctor 与 panel 对 runtimeFamily === omp 保持严格校验（不接受 generic）', async () => {
    await writeProfile('omp', { url: base, key: KEY }, env)
    await installPlugin('omp', { env, cwd: dir })

    whoRuntimeFamily = 'generic'
    const doc = await run(doctor, ['omp'])
    expect(doc.code).toBe(0)
    expect(doc.text).toContain('这个访问密钥的运行时不是 omp')

    const row = await scanPlatform('omp', { env, cwd: dir, url: base })
    expect(row.hasConfigDrift).toBe(true)
    expect(platformDetails(row, 'en').facts.some((f) => /runtime/i.test(f))).toBe(true)

    // 三语输出均可用
    whoRuntimeFamily = 'omp'
    const docEn = await run(doctor, ['omp'], { ...env, KIOKU_LANG: 'en' })
    expect(docEn.code).toBe(0)
    expect(docEn.text).toContain('Oh My Pi kioku extension is installed')
    const docTw = await run(doctor, ['omp'], { ...env, KIOKU_LANG: 'zh-TW' })
    expect(docTw.code).toBe(0)
    expect(docTw.text).toContain('Oh My Pi 已安裝 kioku 擴充套件')
  })
})

describe('旧版 Kioku 服务端拒绝 runtimeFamily: omp 时的拆分与报错（绝不降级 generic）', () => {
  const fast = {
    sleep: async () => {},
    now: () => 0,
    open: () => {},
    browser: false,
    clientName: 'laptop',
  }

  it('批量授权遇到 400 拒绝 platforms.N.runtimeFamily 时拆出 omp 并让其余平台正常完成（含 zh-TW 本地化报错）', async () => {
    for (const [locale, serverErr, expectedFragment] of [
      [
        'zh-CN',
        (idx: number) =>
          `platforms.${idx}.runtimeFamily：Invalid option: expected one of "claudecode"|"codex"|"pi"`,
        '升级 Kioku 服务端',
      ],
      [
        'zh-TW',
        (idx: number) =>
          `platforms.${idx}.runtimeFamily：選項不合法：應為 "claudecode"|"codex"|"pi" 之一`,
        '請升級 Kioku 服務端',
      ],
      [
        'en',
        (idx: number) =>
          `platforms.${idx}.runtimeFamily: Invalid option: expected one of "claudecode"|"codex"|"pi"`,
        'upgrade the Kioku server',
      ],
    ] as const) {
      requests = []
      authorizeHandler = (body) => {
        const list = Array.isArray(body?.platforms)
          ? (body.platforms as Array<{ runtimeFamily: string }>)
          : []
        const ompIdx = list.findIndex((p) => p.runtimeFamily === 'omp')
        if (ompIdx >= 0) {
          return { status: 400, body: { error: serverErr(ompIdx) } }
        }
        return {
          status: 201,
          body: {
            deviceCode: 'device-code-batch',
            userCode: 'BCDF-GHJK',
            verificationPath: '/authorize',
            expiresIn: 600,
            interval: 1,
          },
        }
      }
      tokenReplies = [
        {
          status: 200,
          body: {
            status: 'approved',
            keys: [
              {
                runtimeFamily: 'pi',
                status: 'issued',
                key: 'key-pi',
                client: { name: 'pi', slug: 'pi' },
              },
              {
                runtimeFamily: 'dsh',
                status: 'issued',
                key: 'key-dsh',
                client: { name: 'dsh', slug: 'dsh' },
              },
            ],
          },
        },
      ]

      let text = ''
      const localeEnv = { ...env, KIOKU_LANG: locale }
      const results = await connectPlatforms(
        { url: base, ids: ['pi', 'omp', 'dsh'] },
        { env: localeEnv, cwd: dir, out: { write: (chunk) => ((text += chunk), true) }, ...fast },
      )

      const authCalls = requests.filter((r) => r.url === '/v1/device/authorize').map((r) => r.body)
      expect(authCalls, locale).toHaveLength(2)
      expect(authCalls[0], locale).toMatchObject({
        platforms: [{ runtimeFamily: 'pi' }, { runtimeFamily: 'omp' }, { runtimeFamily: 'dsh' }],
      })
      expect(authCalls[1], locale).toMatchObject({
        platforms: [{ runtimeFamily: 'pi' }, { runtimeFamily: 'dsh' }],
      })
      // 绝不回退发送 generic
      expect(JSON.stringify(authCalls), locale).not.toContain('generic')

      expect(results[0], locale).toMatchObject({ id: 'pi', status: 'connected' })
      expect(results[1], locale).toMatchObject({ id: 'omp', status: 'failed' })
      expect(results[1]!.reason, locale).toContain('Oh My Pi')
      expect(results[1]!.reason, locale).toContain(expectedFragment)
      expect(results[2], locale).toMatchObject({ id: 'dsh', status: 'connected' })
      expect(await readProfile('pi', localeEnv)).toMatchObject({ key: 'key-pi' })
      expect(await readProfile('dsh', localeEnv)).toMatchObject({ key: 'key-dsh' })
      expect(await readProfile('omp', localeEnv)).toBeNull()
      expect(text, locale).toContain('Oh My Pi')
    }
  })

  it('单平台 kioku login omp 遇旧版服务端返回明确三语升级提示（含 zh-TW 本地化报错），绝不降级 generic', async () => {
    for (const [locale, serverErr, expected] of [
      [
        'zh-CN',
        'runtimeFamily：Invalid option: expected one of "claudecode"|"codex"|"pi"',
        '当前 Kioku 服务端暂不支持 Oh My Pi（runtimeFamily: omp）：请升级 Kioku 服务端后重试',
      ],
      [
        'zh-TW',
        'runtimeFamily：選項不合法：應為 "claudecode"|"codex"|"pi" 之一',
        '目前 Kioku 服務端暫不支援 Oh My Pi（runtimeFamily: omp）：請升級 Kioku 服務端後重試',
      ],
      [
        'en',
        'runtimeFamily: Invalid option: expected one of "claudecode"|"codex"|"pi"',
        'This Kioku server does not support Oh My Pi (runtimeFamily: omp) yet: upgrade the Kioku server and retry',
      ],
    ] as const) {
      authorizeHandler = (body) => {
        if (body?.runtimeFamily === 'omp') {
          return { status: 400, body: { error: serverErr } }
        }
        return { status: 201, body: {} }
      }

      await expect(
        login(['omp', '--server-url', base, '--no-browser'], {
          env: { ...env, KIOKU_LANG: locale },
          cwd: dir,
          out: { write: () => true },
          ...fast,
        }),
      ).rejects.toThrow(UnsupportedRuntimeFamily)

      await expect(
        login(['omp', '--server-url', base, '--no-browser'], {
          env: { ...env, KIOKU_LANG: locale },
          cwd: dir,
          out: { write: () => true },
          ...fast,
        }),
      ).rejects.toThrow(expected)
    }
    const authCalls = requests.filter((r) => r.url === '/v1/device/authorize')
    expect(JSON.stringify(authCalls)).not.toContain('generic')
  })

  it('仅含 omp 的批量授权或极旧 LegacyServer 逐个回退时也只失败 omp 并放行其他平台', async () => {
    // 1. 仅含 omp 的批量请求：1 次请求即终止，不死循环
    authorizeHandler = () => ({
      status: 400,
      body: { error: 'platforms.0.runtimeFamily: Invalid enum value' },
    })
    let outText = ''
    const onlyOmp = await connectPlatforms(
      { url: base, ids: ['omp'] },
      {
        env: { ...env, KIOKU_LANG: 'en' },
        cwd: dir,
        out: { write: (c) => ((outText += c), true) },
        ...fast,
      },
    )
    expect(onlyOmp).toHaveLength(1)
    expect(onlyOmp[0]!.status).toBe('failed')
    expect(onlyOmp[0]!.reason).toContain('upgrade the Kioku server')
    expect(outText).toContain('upgrade the Kioku server')
    expect(requests.filter((r) => r.url === '/v1/device/authorize')).toHaveLength(1)

    // 2. 极旧 LegacyServer：先退回单平台，pi 成功、omp 明确报需升级服务端
    requests = []
    authorizeHandler = (body) => {
      if (Array.isArray(body?.platforms)) {
        return { status: 400, body: { error: 'runtimeFamily：Invalid input' } }
      }
      if (body?.runtimeFamily === 'omp') {
        return {
          status: 400,
          body: { error: 'runtimeFamily：選項不合法：應為 "pi" 之一' },
        }
      }
      return {
        status: 201,
        body: {
          deviceCode: 'legacy-pi',
          userCode: 'BCDF-GHJK',
          verificationPath: '/authorize',
          expiresIn: 600,
          interval: 1,
        },
      }
    }
    tokenReplies = [
      {
        status: 200,
        body: {
          status: 'approved',
          key: 'key-pi-legacy',
          client: { name: 'pi', slug: 'pi' },
        },
      },
    ]
    const mixed = await connectPlatforms(
      { url: base, ids: ['pi', 'omp'] },
      { env, cwd: dir, out: { write: () => true }, ...fast },
    )
    expect(mixed[0]).toMatchObject({ id: 'pi', status: 'connected' })
    expect(mixed[1]).toMatchObject({ id: 'omp', status: 'failed' })
    expect(mixed[1]!.reason).toContain('升级 Kioku 服务端')
  })
})
