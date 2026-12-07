import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { upgradeCommand } from '../commands/manage.ts'
import { doctor } from '../doctor.ts'
import { fakeCommand, mode } from '../../../core/lib/__tests__/fakeCommand.mjs'
import { keyHashOf } from '../../../core/lib/mcp.mjs'
import { verifyConnectionHandshake } from '../installer.ts'
import { statusOpenclaw } from '../openclaw.ts'
import { setup } from '../setup.ts'

const KEY = 'kioku_test_key'
const WHO = {
  accountName: 'owner',
  key: {
    id: 'key-openclaw',
    name: 'OpenClaw',
    prefix: 'kioku_oc',
    runtimeFamily: 'openclaw',
    envs: [],
    allowedRealms: null,
    canWrite: true,
    canResolveCredentials: false,
  },
  client: {
    slug: 'openclaw',
    name: 'OpenClaw',
    runtimeFamily: 'openclaw',
  },
}
const TOOLS = [{ name: 'kioku_search', description: '搜索记忆', inputSchema: { type: 'object' } }]

let server
let base
let requests = []
let toolsStatus
let emptyTools
beforeAll(async () => {
  server = createServer((req, res) => {
    requests.push(req.url)
    req.resume()
    req.on('end', () => {
      const mcp = req.url === '/v1/mcp'
      res.writeHead(mcp ? toolsStatus : 200, { 'content-type': 'application/json' })
      const tools = emptyTools ? [] : TOOLS
      res.end(JSON.stringify(mcp ? { jsonrpc: '2.0', id: 1, result: { tools } } : WHO))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
afterAll(() => new Promise((resolve) => server.close(resolve)))

let dir
let env
let profile
beforeEach(() => {
  requests = []
  toolsStatus = 200
  emptyTools = false
  dir = mkdtempSync(join(tmpdir(), 'kioku-openclaw-'))
  profile = join(dir, 'kioku', 'openclaw.json')
  // 假的 openclaw 命令，照实测到的样子：config set 记进一个 JSON 文件（槽位选没装的插件时失败），
  // config get --json 打印 JSON 的值、没设过时以 1 退出，plugins inspect 没装时以 1 退出
  const bin = fakeCommand(
    dir,
    'openclaw-bin',
    `const fs = require('node:fs')
const file = ${JSON.stringify(join(dir, 'config.json'))}
const data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
const args = process.argv.slice(2)
fs.appendFileSync(${JSON.stringify(join(dir, 'calls.log'))}, args.join(' ') + '\\n')
const mode = process.env.FAKE_OPENCLAW
const installed = mode !== 'not-installed'
if (mode === 'fail') process.exit(1)
if (args[0] === 'config' && args[1] === 'set') {
  if (mode === 'managed') process.exit(0)
  if (args[2] === 'plugins.slots.memory' && args[3] === 'kioku' && !installed) process.exit(1)
  data[args[2]] = args[3] === 'true' ? true : args[3] === 'false' ? false : args[3]
  fs.writeFileSync(file, JSON.stringify(data))
  console.log('Updated ' + args[2] + '. Restart the gateway to apply.')
} else if (args[0] === 'config' && args[1] === 'unset') {
  delete data[args[2]]
  fs.writeFileSync(file, JSON.stringify(data))
} else if (args[0] === 'config' && args[1] === 'get') {
  if (!(args[2] in data)) { console.log('Config path not found: ' + args[2]); process.exit(1) }
  console.log(JSON.stringify(data[args[2]]))
} else if (args[0] === 'plugins' && args[1] === 'inspect') {
  if (!installed) { console.log('Plugin not found: kioku.'); process.exit(1) }
  if (mode === 'garbled') { console.log('{ not json'); process.exit(0) }
  console.log('Config warnings:\\n- { stale entry }')
  console.log(JSON.stringify({ plugin: { id: 'kioku', enabled: mode !== 'disabled', status: mode === 'disabled' ? 'disabled' : 'loaded', memorySlotSelected: data['plugins.slots.memory'] === 'kioku' } }))
} else process.exit(3)
`,
  )
  env = {
    HOME: join(dir, 'home'),
    OPENCLAW_HOME: join(dir, 'home'),
    KIOKU_CONFIG_DIR: join(dir, 'kioku'),
    KIOKU_OPENCLAW_BIN: bin,
    PATH: process.env.PATH,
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
const ACCESS = 'plugins.entries.kioku.hooks.allowConversationAccess'
const SLOT = 'plugins.slots.memory'
const settings = () =>
  existsSync(join(dir, 'config.json'))
    ? JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8'))
    : {}
const configure = (values) => writeFileSync(join(dir, 'config.json'), JSON.stringify(values))
const calls = () => readFileSync(join(dir, 'calls.log'), 'utf8').trim().split('\n')
const cache = () => join(dir, 'kioku', 'openclaw-tools.json')

describe('kioku setup openclaw', () => {
  it('插件装着：写下地址与访问密钥和一份工具清单，允许插件读对话，把记忆槽位选回 kioku', async () => {
    configure({ [SLOT]: 'memory-core' })
    const result = await run(setup, ['openclaw', '--server-url', `${base}/`])
    expect(result.code).toBe(0)
    expect(requests).toEqual(['/v1/whoami', '/v1/mcp'])
    expect(JSON.parse(readFileSync(profile, 'utf8'))).toEqual({ serverUrl: base, apiKey: KEY })
    expect(statSync(profile).mode & 0o777).toBe(mode(0o600))
    const cachedText = readFileSync(cache(), 'utf8')
    expect(cachedText).not.toContain(KEY)
    expect(JSON.parse(cachedText)).toMatchObject({
      url: base,
      keyHash: keyHashOf(KEY),
      tools: TOOLS,
    })
    expect(settings()).toEqual({ [ACCESS]: true, [SLOT]: 'kioku' })
    expect(result.text).toContain('OpenClaw 已配好，重启网关')
    expect(result.text).not.toContain('接下来装上插件')
    expect(result.text).toContain('只在本机入口的对话里生效')
    // 访问密钥不经过 openclaw 的命令行，也不打印
    expect(calls().join('\n')).not.toContain(KEY)
    expect(result.text).not.toContain(KEY)
  })

  it('插件还没装：只开读对话那一项，不去选槽位，说明接下来装插件', async () => {
    env.FAKE_OPENCLAW = 'not-installed'
    const result = await run(setup, ['openclaw', '--server-url', base])
    expect(result.code).toBe(0)
    expect(settings()).toEqual({ [ACCESS]: true })
    expect(calls().some((line) => line.startsWith(`config set ${SLOT}`))).toBe(false)
    expect(result.text).toContain(
      '接下来装上插件：openclaw plugins install npm:@kioku-memory/openclaw',
    )
    expect(result.text).not.toContain('已配好')
  })

  it('再运行一次：文件不用改，OpenClaw 的两项照样核对', async () => {
    await run(setup, ['openclaw', '--server-url', base])
    const before = statSync(profile).mtimeMs
    const again = await run(setup, ['openclaw'])
    expect(again.text).toContain('不用改')
    expect(statSync(profile).mtimeMs).toBe(before)
    expect(settings()).toEqual({ [ACCESS]: true, [SLOT]: 'kioku' })
  })

  it('--dry-run 只说要做什么，不写文件、不调 openclaw', async () => {
    const result = await run(setup, ['openclaw', '--server-url', base, '--dry-run'])
    expect(result.code).toBe(0)
    expect(result.text).toContain(`${ACCESS} → true`)
    expect(result.text).toContain('没有写入（--dry-run）')
    expect(existsSync(profile)).toBe(false)
    expect(existsSync(cache())).toBe(false)
    expect(existsSync(join(dir, 'calls.log'))).toBe(false)
  })

  it('--no-check 不连 Kioku：不核对，也不取工具清单', async () => {
    const result = await run(setup, ['openclaw', '--server-url', base, '--no-check'])
    expect(result.code).toBe(0)
    expect(requests).toEqual([])
    expect(existsSync(profile)).toBe(true)
    expect(existsSync(cache())).toBe(false)
  })

  it('工具清单取不到不算失败', async () => {
    toolsStatus = 500
    const result = await run(setup, ['openclaw', '--server-url', base])
    expect(result.code).toBe(0)
    expect(existsSync(cache())).toBe(false)
    expect(result.text).toContain('OpenClaw 已配好')
  })

  it('没有 openclaw 命令：地址与访问密钥照样写下，列出要自己运行的命令', async () => {
    env.KIOKU_OPENCLAW_BIN = join(dir, 'nowhere')
    const result = await run(setup, ['openclaw', '--server-url', base])
    expect(result.code).toBe(0)
    expect(existsSync(profile)).toBe(true)
    expect(result.text).toContain('没有找到 openclaw 命令')
    expect(result.text).toContain(`openclaw config set ${ACCESS} true`)
    expect(result.text).toContain('接下来装上插件')
  })

  it('openclaw 的配置没改成（命令失败，或者成功退出却没生效）：说明已经写下了什么，列出要自己运行的', async () => {
    for (const mode of ['fail', 'managed']) {
      env.FAKE_OPENCLAW = mode
      const result = await run(setup, ['openclaw', '--server-url', base])
      expect(result.code).toBe(0)
      expect(result.text).toContain('地址与访问密钥已经写下')
      expect(result.text).toContain('OpenClaw 的配置没有改成')
      expect(result.text).toContain(`openclaw config set ${ACCESS} true`)
      expect(result.text).not.toContain('已配好')
    }
  })

  it('插件的状态没查出来（命令失败、输出读不懂）：不当成没装，不叫人再装一遍', async () => {
    for (const mode of ['fail', 'garbled']) {
      env.FAKE_OPENCLAW = mode
      const result = await run(setup, ['openclaw', '--server-url', base])
      expect(result.code).toBe(0)
      expect(result.text).toContain('没有查出来')
      expect(result.text).not.toContain('接下来装上插件')
    }
  })

  it('Kioku 回了一份空的工具清单：不留在本机', async () => {
    emptyTools = true
    const result = await run(setup, ['openclaw', '--server-url', base])
    expect(result.code).toBe(0)
    expect(existsSync(cache())).toBe(false)
  })

  it('更换访问密钥或地址时，--no-check、拉取失败或返回空清单都会清除旧缓存', async () => {
    // 先写入首个密钥的缓存
    await run(setup, ['openclaw', '--server-url', base], { key: 'kioku_old_key' })
    expect(JSON.parse(readFileSync(cache(), 'utf8'))).toMatchObject({
      url: base,
      keyHash: keyHashOf('kioku_old_key'),
    })

    // 换密钥并带 --no-check：清掉旧缓存
    const noCheck = await run(setup, ['openclaw', '--server-url', base, '--no-check'], {
      key: 'kioku_readonly_key',
    })
    expect(noCheck.code).toBe(0)
    expect(existsSync(cache())).toBe(false)

    // 写一份缓存后再换密钥，但 tools/list 返回 500：清掉旧缓存
    await run(setup, ['openclaw', '--server-url', base], { key: 'kioku_key_a' })
    expect(existsSync(cache())).toBe(true)
    toolsStatus = 500
    const failedList = await run(setup, ['openclaw', '--server-url', base], { key: 'kioku_key_b' })
    expect(failedList.code).toBe(0)
    expect(existsSync(cache())).toBe(false)

    // 写一份缓存后再换密钥，但 tools/list 返回空：清掉旧缓存
    toolsStatus = 200
    await run(setup, ['openclaw', '--server-url', base], { key: 'kioku_key_c' })
    expect(existsSync(cache())).toBe(true)
    emptyTools = true
    const emptyList = await run(setup, ['openclaw', '--server-url', base], { key: 'kioku_key_d' })
    expect(emptyList.code).toBe(0)
    expect(existsSync(cache())).toBe(false)

    // 相同地址与相同密钥带 --no-check：保留已有缓存
    emptyTools = false
    await run(setup, ['openclaw', '--server-url', base], { key: 'kioku_key_same' })
    const sameNoCheck = await run(setup, ['openclaw', '--server-url', base, '--no-check'], {
      key: 'kioku_key_same',
    })
    expect(sameNoCheck.code).toBe(0)
    expect(JSON.parse(readFileSync(cache(), 'utf8'))).toMatchObject({
      url: base,
      keyHash: keyHashOf('kioku_key_same'),
    })
  })

  it('verifyConnectionHandshake 与 upgradeCommand 刷新 OpenClaw 缓存时写入 keyHash', async () => {
    const report = await verifyConnectionHandshake('openclaw', { url: base, key: KEY }, { env })
    expect(report.ok).toBe(true)
    expect(JSON.parse(readFileSync(cache(), 'utf8'))).toMatchObject({
      url: base,
      keyHash: keyHashOf(KEY),
      tools: TOOLS,
    })

    const nextKey = 'kioku_upgraded_key'
    await run(setup, ['openclaw', '--server-url', base, '--no-check'], { key: nextKey })
    expect(existsSync(cache())).toBe(false)
    let outText = ''
    const code = await upgradeCommand(['openclaw'], {
      env,
      cwd: dir,
      out: { write: (chunk) => (outText += chunk) },
      installFn: async () => ({ id: 'openclaw', status: 'installed', message: '已更新' }),
    })
    expect(code).toBe(0)
    expect(outText).toContain('OpenClaw')
    expect(JSON.parse(readFileSync(cache(), 'utf8'))).toMatchObject({
      url: base,
      keyHash: keyHashOf(nextKey),
      tools: TOOLS,
    })
  })

  it('--undo：删掉文件与工具清单，槽位选的是 kioku 时改回自带的；换成了别的就不动', async () => {
    await run(setup, ['openclaw', '--server-url', base])
    const result = await run(setup, ['openclaw', '--undo'])
    expect(result.code).toBe(0)
    expect(existsSync(profile)).toBe(false)
    expect(existsSync(cache())).toBe(false)
    // 读对话的许可一起去掉：插件还装着
    expect(settings()).toEqual({ [SLOT]: 'memory-core' })
    expect(result.text).toContain('openclaw plugins uninstall kioku')

    configure({ [SLOT]: 'memory-lancedb' })
    const other = await run(setup, ['openclaw', '--undo'])
    expect(other.text).toContain('现在选的不是 kioku，不动')
    expect(other.text).toContain('本来就没有')
    expect(settings()[SLOT]).toBe('memory-lancedb')
  })

  it('--undo 时槽位没查出来：文件照删，说明要自己看一眼，不说成「选的不是 kioku」', async () => {
    await run(setup, ['openclaw', '--server-url', base])
    env.FAKE_OPENCLAW = 'garbled'
    const result = await run(setup, ['openclaw', '--undo'])
    expect(existsSync(profile)).toBe(false)
    expect(result.text).toContain('没有查出来')
    expect(result.text).toContain(`openclaw config set ${SLOT} memory-core`)
    expect(result.text).not.toContain('现在选的不是 kioku')
  })

  it('--undo --dry-run 不删不改', async () => {
    await run(setup, ['openclaw', '--server-url', base])
    const result = await run(setup, ['openclaw', '--undo', '--dry-run'])
    expect(result.text).toContain(`${SLOT} → memory-core`)
    expect(existsSync(profile)).toBe(true)
    expect(settings()).toEqual({ [ACCESS]: true, [SLOT]: 'kioku' })
  })

  it('--undo 还原接入前记录的自定义记忆槽位与 allowConversationAccess=false', async () => {
    configure({ [SLOT]: 'memory-custom', [ACCESS]: false })
    await run(setup, ['openclaw', '--server-url', base])
    expect(settings()).toEqual({ [SLOT]: 'kioku', [ACCESS]: true })

    const undone = await run(setup, ['openclaw', '--undo'])
    expect(undone.code).toBe(0)
    expect(settings()).toEqual({ [SLOT]: 'memory-custom', [ACCESS]: false })
    expect(undone.text).toContain('memory-custom')

    // 若接入前为 false 且撤销时现值已是 false，保留显式 false 而不误调用 unset
    configure({ [SLOT]: 'memory-custom', [ACCESS]: false })
    await run(setup, ['openclaw', '--server-url', base])
    configure({ [SLOT]: 'kioku', [ACCESS]: false })
    const undoneAlreadyFalse = await run(setup, ['openclaw', '--undo'])
    expect(undoneAlreadyFalse.code).toBe(0)
    expect(settings()).toEqual({ [SLOT]: 'memory-custom', [ACCESS]: false })
  })
})

describe('kioku doctor openclaw', () => {
  it('都配好时逐项打勾，并说明只在本机入口生效', async () => {
    await run(setup, ['openclaw', '--server-url', base])
    const result = await run(doctor, ['openclaw'])
    expect(result.code).toBe(0)
    expect(result.text).toContain('✓ OpenClaw 里装了 kioku 的插件')
    expect(result.text).toContain('✓ OpenClaw 的记忆槽位选的是 kioku')
    expect(result.text).toContain('✓ OpenClaw 允许 kioku 读对话')
    expect(result.text).toContain('只在本机入口的对话里生效')
    expect(result.text).not.toContain('! ')
  })

  it('没装插件、槽位被换走、没开读对话、插件没启用，各提醒各的', async () => {
    await run(setup, ['openclaw', '--server-url', base])
    env.FAKE_OPENCLAW = 'not-installed'
    expect((await run(doctor, ['openclaw'])).text).toContain(
      '! OpenClaw 里没有装 kioku 的插件：openclaw plugins install npm:@kioku-memory/openclaw',
    )
    delete env.FAKE_OPENCLAW
    configure({ [SLOT]: 'memory-core' })
    const result = await run(doctor, ['openclaw'])
    expect(result.text).toContain('! OpenClaw 的记忆槽位选的不是 kioku')
    expect(result.text).toContain('! OpenClaw 没有允许 kioku 读对话')
    env.FAKE_OPENCLAW = 'disabled'
    expect((await run(doctor, ['openclaw'])).text).toContain('没有启用或没有加载成功')
    env.FAKE_OPENCLAW = 'garbled'
    const unknown = (await run(doctor, ['openclaw'])).text
    expect(unknown).toContain('! OpenClaw 里的插件状态没有查出来')
    expect(unknown).not.toContain('没有装 kioku 的插件')
  })

  it('没配过：说运行 kioku setup openclaw；没有 openclaw 命令时说明无法查看', async () => {
    env.KIOKU_OPENCLAW_BIN = join(dir, 'nowhere')
    const result = await run(doctor, ['openclaw'])
    expect(result.code).toBe(1)
    expect(result.text).toContain('尚未配置 OpenClaw：运行 kioku setup openclaw')
    expect(result.text).toContain('没有找到 openclaw 命令')
  })

  it('无 openclaw 命令但存在本地 openclaw.json 时回退只读解析状态与诊断', async () => {
    await run(setup, ['openclaw', '--server-url', base])
    env.KIOKU_OPENCLAW_BIN = join(dir, 'nowhere')
    const ocDir = join(dir, 'home', '.openclaw')
    mkdirSync(join(ocDir, 'extensions', 'kioku'), { recursive: true })
    writeFileSync(
      join(ocDir, 'openclaw.json'),
      JSON.stringify({
        plugins: {
          slots: { memory: 'kioku' },
          entries: { kioku: { enabled: true, hooks: { allowConversationAccess: true } } },
        },
      }),
    )

    expect(await statusOpenclaw({ env })).toEqual({ plugin: true, memory: 'off' })
    const doc = await run(doctor, ['openclaw'])
    expect(doc.code).toBe(0)
    expect(doc.text).toContain('没有找到 openclaw 命令')
    expect(doc.text).toContain('✓ OpenClaw 里装了 kioku 的插件')
    expect(doc.text).toContain('✓ OpenClaw 的记忆槽位选的是 kioku')
    expect(doc.text).toContain('✓ OpenClaw 允许 kioku 读对话')
  })

  it('无 openclaw 命令时仅存在 allowConversationAccess 配置项但不含扩展目录或 installPath 不误判已安装', async () => {
    await run(setup, ['openclaw', '--server-url', base])
    env.KIOKU_OPENCLAW_BIN = join(dir, 'nowhere')
    const ocDir = join(dir, 'home', '.openclaw')
    mkdirSync(ocDir, { recursive: true })
    writeFileSync(
      join(ocDir, 'openclaw.json'),
      JSON.stringify({
        plugins: {
          entries: { kioku: { hooks: { allowConversationAccess: true } } },
        },
      }),
    )

    expect(await statusOpenclaw({ env })).toEqual({ plugin: false, memory: 'on' })
    const notInstalled = await run(doctor, ['openclaw'])
    expect(notInstalled.text).toContain('! OpenClaw 里没有装 kioku 的插件')
    expect(notInstalled.text).not.toContain('✓ OpenClaw 里装了 kioku 的插件')

    // 若 plugins.installs.kioku.installPath 指向真实目录，则视为已安装
    const customExt = join(dir, 'custom-openclaw-kioku')
    mkdirSync(customExt, { recursive: true })
    writeFileSync(
      join(ocDir, 'openclaw.json'),
      JSON.stringify({
        plugins: {
          slots: { memory: 'kioku' },
          installs: { kioku: { installPath: customExt } },
          entries: { kioku: { enabled: true, hooks: { allowConversationAccess: true } } },
        },
      }),
    )
    expect(await statusOpenclaw({ env })).toEqual({ plugin: true, memory: 'off' })
    const installedByPath = await run(doctor, ['openclaw'])
    expect(installedByPath.text).toContain('✓ OpenClaw 里装了 kioku 的插件')
  })

  it('setup / doctor / undo 支持 zh-CN、zh-TW 与 en 三语言输出', async () => {
    const cases = [
      {
        locale: 'zh-CN',
        setupDone: 'OpenClaw 已配好',
        docOk: 'OpenClaw 的记忆槽位选的是 kioku',
        undoHint: '插件要另外卸载：openclaw plugins uninstall kioku',
      },
      {
        locale: 'zh-TW',
        setupDone: 'OpenClaw 已設定完成',
        docOk: 'OpenClaw 的記憶槽位選擇的是 kioku',
        undoHint: '外掛須另外解除安裝：openclaw plugins uninstall kioku',
      },
      {
        locale: 'en',
        setupDone: 'OpenClaw configured',
        docOk: 'OpenClaw memory slot is set to kioku',
        undoHint: 'Uninstall the plugin separately: openclaw plugins uninstall kioku',
      },
    ]

    for (const item of cases) {
      env = { ...env, KIOKU_LANG: item.locale }
      const s = await run(setup, ['openclaw', '--server-url', base])
      expect(s.code).toBe(0)
      expect(s.text).toContain(item.setupDone)
      expect(s.text).not.toContain(KEY)

      const d = await run(doctor, ['openclaw'])
      expect(d.code).toBe(0)
      expect(d.text).toContain(item.docOk)

      const u = await run(setup, ['openclaw', '--undo'])
      expect(u.code).toBe(0)
      expect(u.text).toContain(item.undoHint)
    }
  })
})
