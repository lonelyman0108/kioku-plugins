import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { KiokuFailure, writeProfile } from '../core.ts'
import { LOCALE_NATIVE_NAMES, readLocalePreferenceSync, setLocale, tFor } from '../i18n/index.ts'
import { readCliPreferences, writeCliPreferences } from '../identity.ts'
import {
  applyUpdateCacheToRow,
  defaultServerUrl,
  detectPlatformPresence,
  serverEnvHint,
  type PlatformRow,
} from '../panel.ts'
import { createLineInput } from '../ui/lineInput.ts'
import { createTheme } from '../ui/theme.ts'
import {
  computeLayout,
  fitPriorityKeycaps,
  renderTuiFrame,
  runTui,
  type TuiDeps,
  type TuiModal,
  type TuiState,
} from '../ui/tui.ts'
import { displayWidth, stripAnsi } from '../ui/width.ts'

const WHO = (family: string) => ({
  accountName: '测试账号',
  key: {
    id: `key-${family}`,
    name: `${family} 访问密钥`,
    prefix: `kioku_${family}`,
    runtimeFamily: family,
    envs: [],
    allowedRealms: null,
    canWrite: true,
    canResolveCredentials: false,
  },
  client: {
    slug: family,
    name: `${family} 客户端`,
    runtimeFamily: family,
  },
})

function makeState(overrides: Partial<TuiState> = {}): TuiState {
  const platforms: PlatformRow[] = [
    {
      id: 'claude-code',
      name: 'Claude Code',
      present: true,
      connection: 'ok',
      who: WHO('claudecode'),
      plugin: true,
      memory: 'off',
      local: 5,
    },
    {
      id: 'codex',
      name: 'Codex',
      present: true,
      connection: 'none',
      plugin: false,
      memory: 'on',
      conflicts: [
        {
          id: 'codex:mem0:mcp:/x#mem0',
          platform: 'codex',
          tool: 'mem0',
          toolName: 'Mem0',
          kind: 'mcp',
          summary: 'mcp_servers.mem0（/tmp/config.toml）',
          removable: true,
        },
      ],
    },
    {
      id: 'pi',
      name: 'pi',
      present: true,
      connection: 'invalid',
      reason: '访问密钥无效或已吊销',
      plugin: true,
      memory: 'none',
    },
    {
      id: 'hermes',
      name: 'Hermes',
      present: false,
      connection: 'none',
      plugin: null,
      memory: null,
    },
  ]
  return {
    version: '0.4.1',
    url: 'https://kioku.example.com',
    server: {
      url: 'https://kioku.example.com',
      reachable: true,
      version: '0.4.2',
      problem: null,
      needsSetup: false,
    },
    platforms,
    selectedId: 'claude-code',
    showUninstalled: false,
    listScroll: 0,
    detailScroll: 0,
    spinnerFrame: 0,
    busyLabel: null,
    toast: null,
    resultsById: {},
    pendingById: {},
    modal: null,
    ...overrides,
  }
}

function createFakeTty(cols = 104, rows = 28) {
  const ttyIn = Object.assign(new EventEmitter(), {
    isTTY: true,
    isRaw: false,
    setRawMode: vi.fn((mode: boolean) => {
      ttyIn.isRaw = mode
    }),
    resume: vi.fn(),
    pause: vi.fn(),
    async *[Symbol.asyncIterator](): AsyncGenerator<Buffer | string> {},
  })
  const writes: string[] = []
  const out = Object.assign(new EventEmitter(), {
    isTTY: true,
    columns: cols,
    rows,
    write(chunk: string | Uint8Array) {
      writes.push(String(chunk))
      return true
    },
  })
  return { ttyIn, out, writes }
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve))

// Windows CI 在多包并行磁盘写入时单次 safeWrite 可能超过 vi.waitFor 默认 1 秒上限，统一放宽等待超时
const WAIT_OPTIONS = { timeout: 5_000, interval: 20 } as const
const waitFor = <T>(fn: () => T | Promise<T>): Promise<T> => vi.waitFor(fn, WAIT_OPTIONS)

async function quitWhenIdle(ttyIn: EventEmitter, done: Promise<number>): Promise<number> {
  let settled = false
  let exitCode = -1
  void done.then((code) => {
    settled = true
    exitCode = code
  })
  await waitFor(() => {
    if (!settled) ttyIn.emit('keypress', 'q', { name: 'q' })
    expect(settled).toBe(true)
  })
  return exitCode
}

describe('renderTuiFrame 纯渲染布局与弹出层对齐', () => {
  it('在宽屏、窄屏、矮窗及 TrueColor / 256色 / 无色主题下严格保持行数与列宽不变量，并展示正确标题', () => {
    const state = makeState()
    const themes = [
      createTheme({ color: true, env: { COLORTERM: 'truecolor' } }),
      createTheme({ color: true, env: { TERM: 'xterm-256color' } }),
      createTheme({ color: false }),
    ]
    const sizes: Array<[number, number]> = [
      [104, 28],
      [68, 22],
      [92, 14],
    ]
    for (const theme of themes) {
      for (const [cols, rows] of sizes) {
        const lines = renderTuiFrame(state, cols, rows, theme)
        expect(lines).toHaveLength(rows)
        for (const line of lines) {
          expect(displayWidth(line)).toBeLessThanOrEqual(cols)
        }
        const topPlain = stripAnsi(lines[0])
        expect(topPlain).toContain('記 憶')
        expect(topPlain).toContain('kioku')
        expect(topPlain).not.toContain('kioku-plugins')
        expect(topPlain).not.toContain('客户端控制台')

        const joined = stripAnsi(lines.join('\n'))
        expect(joined).toContain('Claude Code')
        expect(joined).toContain('Codex')
        expect(joined).toContain('服务与权限')
      }
    }
  })

  it('未检出客户端默认折叠并在展开后显示', () => {
    const theme = createTheme({ color: false })
    const folded = renderTuiFrame(makeState({ showUninstalled: false }), 104, 24, theme).join('\n')
    expect(folded).toContain('折叠 1 个未检出')
    expect(folded).not.toContain('Hermes')

    const expanded = renderTuiFrame(makeState({ showUninstalled: true }), 104, 24, theme).join('\n')
    expect(expanded).toContain('Hermes')
    expect(expanded).toContain('折叠未检出（1）')
  })

  it('实例停用托管凭据时在右侧详情展示干净的实例已停用，不污染顶栏或触发需关注告警', () => {
    const theme = createTheme({ color: false })
    const state = makeState({
      platforms: [
        {
          id: 'claude-code',
          name: 'Claude Code',
          present: true,
          connection: 'ok',
          who: {
            ...WHO('claudecode'),
            features: { credentials: false },
          },
          plugin: true,
          memory: 'off',
        },
      ],
      selectedId: 'claude-code',
    })
    for (const [cols, rows] of [
      [104, 26],
      [76, 22],
    ] as const) {
      const lines = renderTuiFrame(state, cols, rows, theme)
      expect(lines).toHaveLength(rows)
      for (const line of lines) expect(displayWidth(line)).toBeLessThanOrEqual(cols)
      const joined = stripAnsi(lines.join('\n'))
      expect(joined).toContain('凭据权限')
      expect(joined).toContain('实例已停用')
      expect(joined).not.toContain('需关注')
      expect(joined).not.toContain('仅当前密钥未授权')
    }
  })

  it('各类弹出层覆盖在中文背景上时保持总列宽严丝合缝', () => {
    const modals: TuiModal[] = [
      {
        kind: 'text',
        title: '设置服务地址',
        prompt: 'Kioku 的服务地址',
        placeholder: 'https://kioku.example.com',
        input: createLineInput('https://kioku.example.com'),
      },
      {
        kind: 'confirm',
        title: '接入计划',
        lines: ['Codex：签发访问密钥，写入配置，停用自带长期记忆'],
        question: '开始执行？',
        yesLabel: '确认',
        noLabel: '取消',
        value: true,
      },
      {
        kind: 'multiselect',
        title: '批量接入',
        prompt: '选择客户端：',
        options: [
          { value: 'codex', label: 'Codex' },
          { value: 'pi', label: 'pi', hint: '本机未检出' },
        ],
        selected: ['codex'],
        cursor: 0,
        scroll: 0,
      },
      {
        kind: 'device-auth',
        title: '浏览器授权',
        userCode: 'ABCD-1234',
        verificationUrl: 'https://kioku.example.com/authorize',
        remainingSec: 598,
        codeCopied: true,
        linkCopied: false,
      },
      {
        kind: 'onboarding',
        title: '首次使用 Kioku',
        prompt: '尚未设置服务地址，请先指定服务端后再接入本机客户端：',
        hint: '检测到环境变量 KIOKU_URL，Kioku 使用 KIOKU_SERVER_URL',
        options: [
          { value: 'server', label: '填写已有服务地址', hint: '已有远端或本机服务' },
          { value: 'local', label: '在本机启动 Kioku', hint: '用 Docker Compose 部署' },
          { value: 'language', label: '切换语言 / Language', hint: '简体中文' },
          { value: 'skip', label: '暂不配置，先查看面板' },
        ],
        cursor: 0,
      },
      {
        kind: 'help',
        title: '操作说明与分工边界',
        lines: ['快捷键说明', '记忆目录与凭据请在网页端操作'],
      },
    ]

    for (const theme of [
      createTheme({ color: true, env: { COLORTERM: 'truecolor' } }),
      createTheme({ color: false }),
    ]) {
      for (const modal of modals) {
        const lines = renderTuiFrame(makeState({ modal }), 100, 26, theme)
        expect(lines).toHaveLength(26)
        for (const line of lines) {
          expect(displayWidth(line)).toBe(100)
        }
      }
    }
  })
})

describe('runTui 交互工作台状态流', () => {
  it('渐进式扫描先渲染本机列表，再在远端校验完成后更新状态并 cleanly 退出', async () => {
    const { ttyIn, out, writes } = createFakeTty(104, 26)
    let resolveHealth!: (v: {
      reachable: boolean
      version: string
      problem: null
      needsSetup: false
    }) => void
    let resolveRemote!: (v: PlatformRow) => void

    const deps: Partial<TuiDeps> = {
      defaultServerUrl: async () => 'https://kioku.example.com',
      serverHealth: () =>
        new Promise((r) => {
          resolveHealth = r
        }),
      scanLocalPlatform: async (id) => {
        if (id === 'pi') {
          return {
            row: {
              id: 'pi',
              name: 'pi',
              present: true,
              connection: 'unknown',
              checking: true,
              plugin: true,
              memory: 'none',
            },
            config: { url: 'https://kioku.example.com', key: 'fake-token' },
          }
        }
        return {
          row: {
            id,
            name: id,
            present: false,
            connection: 'none',
            plugin: null,
            memory: null,
          },
          config: null,
        }
      },
      verifyPlatformRemote: (row) =>
        new Promise((r) => {
          resolveRemote = r
          void row
        }),
    }

    const done = runTui({ env: {}, cwd: '/tmp', stdin: ttyIn, out, deps })
    await flush()

    const firstSnapshot = stripAnsi(writes.join(''))
    expect(firstSnapshot).toContain('核对中')
    expect(firstSnapshot).toContain('连接中')

    resolveHealth({ reachable: true, version: '0.4.2', problem: null, needsSetup: false })
    resolveRemote({
      id: 'pi',
      name: 'pi',
      present: true,
      connection: 'ok',
      who: WHO('pi'),
      plugin: true,
      memory: 'none',
    })
    await flush()

    const updatedSnapshot = stripAnsi(writes.join(''))
    expect(updatedSnapshot).toContain('已接入')
    expect(updatedSnapshot).toContain('测试账号')

    ttyIn.emit('keypress', 'q', { name: 'q' })
    await expect(done).resolves.toBe(0)
    expect(writes.at(-1)).toContain('\x1b[?25h\x1b[?1049l')
    expect(ttyIn.isRaw).toBe(false)
  })

  it('支持确认计划后进入浏览器授权弹出层（o/c 快捷键）并自动安装插件与握手验证', async () => {
    const { ttyIn, out, writes } = createFakeTty(104, 28)
    const opened: string[] = []
    const copied: string[] = []
    let finishConnect!: (
      res: Array<{ id: string; status: 'connected'; client: { name: string } }>,
    ) => void

    const installPlugin = vi.fn(async () => ({
      id: 'codex',
      status: 'installed' as const,
      message: '已安装 Codex 插件',
    }))
    const verifyConnectionHandshake = vi.fn(async () => ({
      ok: true,
      who: WHO('codex'),
      toolCount: 9,
    }))

    const deps: Partial<TuiDeps> = {
      defaultServerUrl: async () => 'https://kioku.example.com',
      serverHealth: async () => ({
        reachable: true,
        version: '0.4.2',
        problem: null,
        needsSetup: false,
      }),
      scanLocalPlatform: async (id) => ({
        row: {
          id,
          name: id === 'codex' ? 'Codex' : id,
          present: id === 'codex',
          connection: 'none',
          plugin: id === 'codex' ? false : null,
          memory: id === 'codex' ? 'on' : null,
        },
        config: null,
      }),
      connectPlatforms: async (_target, opts) => {
        const handle = await opts.authPrompt!({
          userCode: 'BCDF-GHJK',
          verificationUrl: 'https://kioku.example.com/authorize',
          expiresIn: 600,
          open: (u) => opened.push(u),
          browser: false,
          onCancel: () => {},
        })
        const res = await new Promise<
          Array<{ id: string; status: 'connected'; client: { name: string } }>
        >((r) => {
          finishConnect = r
        })
        handle.stop('授权完成')
        return res
      },
      installPlugin,
      verifyConnectionHandshake,
      rememberServerUrl: async () => {},
      open: (u) => opened.push(u),
      copy: async (text) => {
        copied.push(text)
        return { ok: true, method: 'native' }
      },
    }

    const emptyEnv = {
      HOME: '/tmp/kioku-tui-test-none',
      KIOKU_CONFIG_DIR: '/tmp/kioku-tui-test-none',
      CODEX_HOME: '/tmp/kioku-tui-test-none/codex',
    }
    const done = runTui({ env: emptyEnv, cwd: '/tmp', stdin: ttyIn, out, deps })
    await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('Codex'))

    // Enter 触发接入 -> 弹出接入计划确认框 -> 按 y 确认
    ttyIn.emit('keypress', '\r', { name: 'return' })
    await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('接入计划'))

    ttyIn.emit('keypress', 'y', { name: 'y' })
    await waitFor(() => {
      const text = stripAnsi(writes.join(''))
      expect(text).toContain('B C D F - G H J K')
      expect(text).toContain('https://kioku.example.com/authorize')
    })

    // 浏览器授权弹出层响应 [o] 打开浏览器与 [c] 复制链接
    ttyIn.emit('keypress', 'o', { name: 'o' })
    ttyIn.emit('keypress', 'c', { name: 'c' })
    await waitFor(() =>
      expect(copied).toEqual(['BCDF-GHJK', 'https://kioku.example.com/authorize']),
    )

    expect(opened).toEqual(['https://kioku.example.com/authorize'])

    finishConnect([{ id: 'codex', status: 'connected', client: { name: 'Codex' } }])
    await waitFor(() => {
      expect(installPlugin).toHaveBeenCalledWith('codex', { env: emptyEnv, cwd: '/tmp' })
      expect(stripAnsi(writes.join(''))).toContain('已安装 Codex 插件')
      expect(stripAnsi(writes.at(-1) ?? '')).not.toContain('正在为 Codex 安装插件并验证握手')
    })

    expect(await quitWhenIdle(ttyIn, done)).toBe(0)
  })

  it('按 d 收集诊断输出；裸按 u 无效且无提示；经 m 菜单卸载默认取消，确认后先卸插件再撤配置', async () => {
    const { ttyIn, out, writes } = createFakeTty(104, 28)
    const setupCalls: string[][] = []
    const callOrder: string[] = []
    const uninstallPluginMock = vi.fn<TuiDeps['uninstallPlugin']>(async (id) => {
      callOrder.push(`uninstall:${id}`)
      return { id, status: 'uninstalled', message: '已卸载 Antigravity 插件' }
    })
    const doctorMock = vi.fn<TuiDeps['doctor']>(async (args, io) => {
      expect(args).toEqual(['agy'])
      expect(io?.out).toBeDefined()
      expect(io?.out).not.toBe(out)
      io?.out?.write('✓ Antigravity 配置正常\n')
      return 0
    })

    const deps: Partial<TuiDeps> = {
      defaultServerUrl: async () => 'https://kioku.example.com',
      serverHealth: async () => ({
        reachable: true,
        version: '0.4.2',
        problem: null,
        needsSetup: false,
      }),
      scanLocalPlatform: async (id) => ({
        row: {
          id,
          name: id === 'agy' ? 'Antigravity' : id,
          present: id === 'agy',
          connection: id === 'agy' ? 'ok' : 'none',
          who: id === 'agy' ? WHO('agy') : undefined,
          plugin: id === 'agy' ? true : null,
          memory: id === 'agy' ? 'none' : null,
        },
        config: null,
      }),
      doctor: doctorMock,
      setup: async (args, io) => {
        setupCalls.push(args)
        if (!args.includes('--dry-run')) callOrder.push(`setup:${args.join(' ')}`)
        expect(io?.hints).toBe(false)
        io?.out?.write(args.includes('--dry-run') ? '将移除 mcpServers.kioku\n' : '✓ 已撤销配置\n')
        return 0
      },
      uninstallPlugin: uninstallPluginMock,
    }

    const done = runTui({ env: {}, cwd: '/tmp', stdin: ttyIn, out, deps })
    await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('Antigravity'))

    ttyIn.emit('keypress', 'd', { name: 'd' })
    await waitFor(() => {
      expect(doctorMock).toHaveBeenCalledOnce()
      expect(stripAnsi(writes.join(''))).toContain('Antigravity 配置正常')
      expect(stripAnsi(writes.at(-1) ?? '')).not.toContain('正在诊断')
    })

    // 裸按 u 不触发卸载弹窗也不弹过渡提示
    const beforeU = writes.length
    ttyIn.emit('keypress', 'u', { name: 'u' })
    await flush()
    expect(writes.length).toBe(beforeU)
    expect(uninstallPluginMock).not.toHaveBeenCalled()

    // 经 m 打开操作菜单，上移一步选中底部「卸载插件与配置」；高危确认默认选中取消，直接 Enter 不执行
    ttyIn.emit('keypress', 'm', { name: 'm' })
    await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('卸载插件与配置'))
    ttyIn.emit('keypress', '', { name: 'up' })
    ttyIn.emit('keypress', '\r', { name: 'return' })
    await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('确认卸载 Antigravity'))
    ttyIn.emit('keypress', '\r', { name: 'return' })
    await flush()
    expect(uninstallPluginMock).not.toHaveBeenCalled()
    expect(callOrder).toEqual([])

    // 再次进入卸载并按 y 确认：先调用 uninstallPlugin 再调用 setup --undo，并输出吊销提醒
    ttyIn.emit('keypress', 'm', { name: 'm' })
    await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('卸载插件与配置'))
    ttyIn.emit('keypress', '', { name: 'up' })
    ttyIn.emit('keypress', '\r', { name: 'return' })
    await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('确认卸载 Antigravity'))
    ttyIn.emit('keypress', 'y', { name: 'y' })
    await waitFor(() => {
      expect(uninstallPluginMock).toHaveBeenCalledOnce()
      expect(callOrder).toEqual(['uninstall:agy', 'setup:agy --undo'])
    })
    expect(setupCalls).toContainEqual(['agy', '--undo', '--dry-run'])
    expect(setupCalls).toContainEqual(['agy', '--undo'])
    await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('/settings/keys'))

    expect(await quitWhenIdle(ttyIn, done)).toBe(0)
  })

  it('按 s 设置服务地址后会持久化到 cli.json 并保留 defaultPlatform，下次启动直接读回', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'kioku-tui-url-'))
    try {
      const env = {
        HOME: tmp,
        USERPROFILE: tmp,
        APPDATA: join(tmp, 'AppData'),
        XDG_CONFIG_HOME: join(tmp, 'xdg'),
        KIOKU_CONFIG_DIR: join(tmp, 'kioku'),
        CODEX_HOME: join(tmp, 'codex'),
      }
      await writeCliPreferences({ defaultPlatform: 'codex' }, env)

      const { ttyIn, out, writes } = createFakeTty(104, 28)
      const deps: Partial<TuiDeps> = {
        serverHealth: async () => ({
          reachable: true,
          version: '0.4.2',
          problem: null,
          needsSetup: false,
        }),
        scanLocalPlatform: async (id) => ({
          row: {
            id,
            name: id === 'codex' ? 'Codex' : id,
            present: id === 'codex',
            connection: 'none',
            plugin: id === 'codex' ? false : null,
            memory: id === 'codex' ? 'on' : null,
          },
          config: null,
        }),
      }

      const done = runTui({ env, cwd: tmp, stdin: ttyIn, out, deps })
      await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('尚未设置服务地址'))

      ttyIn.emit('keypress', 's', { name: 's' })
      await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('设置服务地址'))

      for (const ch of 'https://kioku.example.com/') {
        ttyIn.emit('keypress', ch, { name: ch })
      }
      ttyIn.emit('keypress', '\r', { name: 'return' })

      await waitFor(() =>
        expect(stripAnsi(writes.join(''))).toContain('已切换到 https://kioku.example.com'),
      )

      expect(await quitWhenIdle(ttyIn, done)).toBe(0)

      expect(await readCliPreferences(env)).toEqual({
        defaultPlatform: 'codex',
        serverUrl: 'https://kioku.example.com',
      })
      expect(await defaultServerUrl(env)).toBe('https://kioku.example.com')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('detectPlatformPresence 区分桌面/IDE、仅配置残余，并避免 ~/.gemini 与 Antigravity 冲突', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'kioku-presence-'))
    const emptyBin = join(tmp, 'empty-bin')
    mkdirSync(emptyBin, { recursive: true })
    const env = {
      HOME: tmp,
      USERPROFILE: tmp,
      LOCALAPPDATA: join(tmp, 'LocalAppData'),
      PATH: emptyBin,
      PATHEXT: '.EXE;.CMD;.BAT;.PS1',
    }
    try {
      mkdirSync(join(tmp, '.gemini', 'antigravity'), { recursive: true })
      mkdirSync(join(tmp, '.gemini', 'config'), { recursive: true })

      expect(await detectPlatformPresence('gemini', env, { platform: 'darwin' })).toMatchObject({
        presence: 'absent',
        hasCli: false,
      })
      // 仅残余目录不判已安装，须检出实际 App/CLI/扩展
      expect(await detectPlatformPresence('agy', env, { platform: 'darwin' })).toMatchObject({
        presence: 'config-only',
        surfaces: [],
        hasCli: false,
      })

      mkdirSync(join(tmp, 'Applications', 'Antigravity.app'), { recursive: true })
      expect(await detectPlatformPresence('agy', env, { platform: 'darwin' })).toMatchObject({
        presence: 'installed',
        installKind: 'desktop',
        surfaces: ['desktop'],
        hasCli: false,
      })

      writeFileSync(join(tmp, '.gemini', 'settings.json'), '{}', 'utf8')
      expect(await detectPlatformPresence('gemini', env, { platform: 'darwin' })).toMatchObject({
        presence: 'config-only',
        hasCli: false,
      })

      mkdirSync(join(tmp, '.vscode', 'extensions', 'anthropic.claude-code-2.0.0'), {
        recursive: true,
      })
      expect(
        await detectPlatformPresence('claude-code', env, { platform: 'darwin' }),
      ).toMatchObject({
        presence: 'installed',
        installKind: 'ide',
        surfaces: ['ide'],
        hasCli: false,
      })
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('三态列表渲染：折叠未配置的仅残余配置、提示已连接但缺少程序，并仅默认勾选已安装客户端', async () => {
    const theme = createTheme({ color: false })
    const base = makeState({
      platforms: [
        {
          id: 'claude-code',
          name: 'Claude Code',
          present: true,
          presence: 'config-only',
          hasCli: false,
          connection: 'ok',
          who: WHO('claudecode'),
          plugin: true,
          memory: 'off',
        },
        {
          id: 'codex',
          name: 'Codex',
          present: false,
          presence: 'absent',
          hasCli: false,
          connection: 'ok',
          who: WHO('codex'),
          plugin: true,
          memory: 'on',
        },
        {
          id: 'gemini',
          name: 'Gemini CLI',
          present: true,
          presence: 'config-only',
          hasCli: false,
          connection: 'none',
          plugin: null,
          memory: null,
        },
      ],
      selectedId: 'claude-code',
      showUninstalled: false,
    })

    const collapsed = stripAnsi(renderTuiFrame(base, 108, 28, theme).join('\n'))
    expect(collapsed).toContain('待处理')
    expect(collapsed).toContain('仅发现配置目录')
    expect(collapsed).not.toContain('Gemini CLI')

    const expanded = stripAnsi(
      renderTuiFrame({ ...base, showUninstalled: true, selectedId: 'gemini' }, 108, 28, theme).join(
        '\n',
      ),
    )
    expect(expanded).toContain('Gemini CLI')
    expect(expanded).toContain('仅配置')
    expect(expanded).toContain('未检出（1）')

    const { ttyIn, out, writes } = createFakeTty(104, 28)
    const connectedTargets: unknown[] = []
    const deps: Partial<TuiDeps> = {
      defaultServerUrl: async () => 'https://kioku.example.com',
      serverHealth: async () => ({
        reachable: true,
        version: '0.4.2',
        problem: null,
        needsSetup: false,
      }),
      scanLocalPlatform: async (id) => {
        if (id === 'codex') {
          return {
            row: {
              id,
              name: 'Codex',
              present: true,
              presence: 'installed',
              installKind: 'cli',
              hasCli: true,
              connection: 'none',
              plugin: false,
              memory: 'on',
            },
            config: null,
          }
        }
        if (id === 'claude-code') {
          return {
            row: {
              id,
              name: 'Claude Code',
              present: true,
              presence: 'installed',
              installKind: 'ide',
              hasCli: false,
              connection: 'none',
              plugin: false,
              memory: null,
            },
            config: null,
          }
        }
        if (id === 'gemini') {
          return {
            row: {
              id,
              name: 'Gemini CLI',
              present: true,
              presence: 'config-only',
              hasCli: false,
              connection: 'none',
              plugin: null,
              memory: null,
            },
            config: null,
          }
        }
        return {
          row: {
            id,
            name: id,
            present: false,
            presence: 'absent',
            hasCli: false,
            connection: 'none',
            plugin: null,
            memory: null,
          },
          config: null,
        }
      },
      connectPlatforms: async (target) => {
        connectedTargets.push(target)
        return []
      },
      rememberServerUrl: async () => {},
    }

    const done = runTui({
      env: { HOME: '/tmp/kioku-batch-test', KIOKU_CONFIG_DIR: '/tmp/kioku-batch-test' },
      cwd: '/tmp',
      stdin: ttyIn,
      out,
      deps,
    })
    await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('Codex'))

    // 按 a 原地进入多选模式并默认仅勾选已安装客户端，右侧汇总展示形态标签
    ttyIn.emit('keypress', 'a', { name: 'a' })
    await waitFor(() => {
      const text = stripAnsi(writes.at(-1) ?? '')
      expect(text).toContain('已选 2/')
      expect(text).toContain('[x] Claude Code')
      expect(text).toContain('[x] Codex')
      expect(text).toContain('IDE 扩展')
    })

    // Enter 打开批量操作菜单，再按 Enter 选中「授权接入」进入接入计划确认框
    ttyIn.emit('keypress', '\r', { name: 'return' })
    await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('批量操作（已选 2）'))
    ttyIn.emit('keypress', '\r', { name: 'return' })
    await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('接入计划'))
    ttyIn.emit('keypress', 'y', { name: 'y' })
    await waitFor(() => expect(connectedTargets.length).toBeGreaterThan(0))
    expect(connectedTargets[0]).toEqual({
      url: 'https://kioku.example.com',
      ids: ['claude-code', 'codex'],
    })

    expect(await quitWhenIdle(ttyIn, done)).toBe(0)
  })

  it('服务与权限完整渲染访问密钥、所属账号、读写权限、默认环境与场域范围；narrow/help 分页不截断', () => {
    const theme = createTheme({ color: false })
    const rich = makeState({
      platforms: [
        {
          id: 'claude-code',
          name: 'Claude Code',
          present: true,
          presence: 'installed',
          connection: 'ok',
          plugin: true,
          memory: 'off',
          who: {
            accountName: '工程师',
            key: {
              id: 'key-9',
              name: 'Claude 开发机',
              prefix: 'kioku_cc',
              runtimeFamily: 'claudecode',
              envs: ['mac', 'linux'],
              allowedRealms: [],
              canWrite: false,
              canResolveCredentials: true,
            },
            client: {
              slug: 'claude',
              name: 'Claude 开发机',
              runtimeFamily: 'claudecode',
            },
          },
        },
      ],
    })
    const frame = stripAnsi(renderTuiFrame(rich, 96, 30, theme).join('\n'))
    expect(frame).toContain('Claude 开发机')
    expect(frame).toContain('kioku_cc')
    expect(frame).toContain('工程师')
    expect(frame).toContain('记忆权限')
    expect(frame).toContain('只读')
    expect(frame).toContain('凭据权限')
    expect(frame).toContain('仅注入')
    expect(frame).toContain('mac、linux')
    expect(frame).toContain('无（仅通用）')

    const revealRich = makeState({
      ...rich,
      platforms: [
        {
          ...rich.platforms[0],
          who: {
            ...rich.platforms[0].who!,
            key: {
              ...rich.platforms[0].who!.key,
              canWrite: true,
              canResolveCredentials: true,
              canRevealCredentials: true,
            },
          },
        },
      ],
    })
    const colorTheme = createTheme({ color: true })
    const revealAnsi = renderTuiFrame(revealRich, 96, 30, colorTheme).join('\n')
    expect(revealAnsi).toContain(colorTheme.warn('注入与读取明文'))
    const revealFrame = stripAnsi(revealAnsi)
    expect(revealFrame).toContain('记忆权限')
    expect(revealFrame).toContain('可写')
    expect(revealFrame).toContain('凭据权限')
    expect(revealFrame).toContain('注入与读取明文')

    const denyRich = makeState({
      ...rich,
      platforms: [
        {
          ...rich.platforms[0],
          who: {
            ...rich.platforms[0].who!,
            key: {
              ...rich.platforms[0].who!.key,
              canResolveCredentials: false,
              canRevealCredentials: true,
            },
          },
        },
      ],
    })
    const denyFrame = stripAnsi(renderTuiFrame(denyRich, 96, 30, theme).join('\n'))
    expect(denyFrame).toContain('凭据权限')
    expect(denyFrame).toContain('禁止')
    expect(denyFrame).not.toContain('注入与读取明文')

    const helpLines = Array.from({ length: 24 }, (_, idx) => `说明第 ${idx + 1} 行`)
    const scrolledHelp = stripAnsi(
      renderTuiFrame(
        makeState({
          modal: { kind: 'help', title: '操作说明与分工边界', lines: helpLines, scroll: 5 },
        }),
        68,
        18,
        theme,
      ).join('\n'),
    )
    expect(scrolledHelp).toContain('翻页')
    expect(scrolledHelp).toContain('说明第 6 行')
  })

  it('[M] 触发旧版迁移（无双层框）；otherServer 拦截导入；Esc 清详情；[o] 深链；[D] 打开弹窗报告', async () => {
    const { ttyIn, out, writes } = createFakeTty(104, 28)
    const opened: string[] = []
    const planImportMock = vi.fn()
    const migrateCmdMock = vi.fn(async (_args, io) => {
      io?.out?.write('┌───┐\n│box│\n└───┘\n✓ pi 已迁移完成\n')
      return 0
    })
    const doctorMock = vi.fn(async (_args, io) => {
      io?.out?.write('全量诊断第一行\n全量诊断第二行\n')
      return 0
    })

    const deps: Partial<TuiDeps> = {
      defaultServerUrl: async () => 'https://kioku.example.com',
      serverHealth: async () => ({
        reachable: true,
        version: '0.7.0',
        problem: null,
        needsSetup: false,
      }),
      scanLocalPlatform: async (id) => {
        if (id === 'pi') {
          return {
            row: {
              id,
              name: 'pi',
              present: true,
              presence: 'installed',
              connection: 'invalid',
              legacyPlugin: {
                legacySource: null,
                outdatedPlugin: '重构前的 pi 插件',
                staleToolCache: true,
              },
              plugin: true,
              memory: 'none',
            },
            config: null,
          }
        }
        if (id === 'claude-code') {
          return {
            row: {
              id,
              name: 'Claude Code',
              present: true,
              presence: 'installed',
              connection: 'ok',
              who: WHO('claudecode'),
              plugin: true,
              memory: 'off',
              local: 3,
            },
            config: null,
          }
        }
        if (id === 'hermes') {
          return {
            row: {
              id,
              name: 'Hermes',
              present: true,
              presence: 'installed',
              connection: 'ok',
              otherServer: true,
              url: 'https://other.example.com',
              who: WHO('hermes'),
              plugin: true,
              memory: 'off',
              local: 2,
            },
            config: null,
          }
        }
        return {
          row: {
            id,
            name: id,
            present: false,
            presence: 'absent',
            connection: 'none',
            plugin: null,
            memory: null,
          },
          config: null,
        }
      },
      planMigration: async () => ({
        url: 'https://kioku.example.com',
        probe: { state: 'ok', version: '0.7.0', generation: 3 },
        items: [
          {
            id: 'pi',
            name: 'pi',
            reasons: ['重构前的 pi 插件'],
            removeLegacySource: false,
            clearCache: true,
            pluginAction: 'upgrade',
            reauth: true,
            findings: {
              legacySource: null,
              outdatedPlugin: '重构前的 pi 插件',
              staleToolCache: true,
            },
          },
        ],
      }),
      migrateCommand: migrateCmdMock,
      planImport: planImportMock,
      doctor: doctorMock,
      open: (u) => opened.push(u),
    }

    const done = runTui({ env: {}, cwd: '/tmp', stdin: ttyIn, out, deps })
    await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('Claude Code'))

    // 选中 Claude Code 按 o 打开设置 → 终端与密钥页面
    ttyIn.emit('keypress', 'o', { name: 'o' })
    await waitFor(() => expect(opened[0]).toBe('https://kioku.example.com/settings/keys'))

    // 移动到 pi，再向下到 Hermes（otherServer）按 i 应被拦截
    ttyIn.emit('keypress', 'j', { name: 'down' })
    ttyIn.emit('keypress', 'j', { name: 'down' })
    await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('已配地址'))
    ttyIn.emit('keypress', 'i', { name: 'i' })
    await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('当前接到另一台服务器'))
    expect(planImportMock).not.toHaveBeenCalled()

    // 移动回 pi（同时密钥失效 + 旧版插件：密钥失效优先级更高，列表头标 ↑1，详情提示按 M 迁移）
    ttyIn.emit('keypress', 'k', { name: 'up' })
    await waitFor(() => {
      const last = stripAnsi(writes.at(-1) ?? '')
      expect(last).toContain('密钥失效')
      expect(last).toContain('↑1')
      expect(last).toContain('按 M 查看计划并一键迁移')
    })
    ttyIn.emit('keypress', 'M', { name: 'm', shift: true })
    await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('旧版客户端迁移计划'))
    const modalText = stripAnsi(writes.at(-1) ?? '')
    expect(modalText).toContain('重构前的 pi 插件')
    expect(modalText).not.toContain('┌───')

    ttyIn.emit('keypress', 'y', { name: 'y' })
    await waitFor(() => expect(migrateCmdMock).toHaveBeenCalledOnce())
    await waitFor(() => {
      const last = stripAnsi(writes.at(-1) ?? '')
      expect(stripAnsi(writes.join(''))).toContain('pi 已迁移完成')
      expect(last).not.toContain('正在迁移旧版客户端')
    })

    // 按 Esc 清除通知 toast 再清除结果回到操作指引
    const beforeEsc = writes.length
    ttyIn.emit('keypress', '', { name: 'escape' })
    ttyIn.emit('keypress', '', { name: 'escape' })
    await waitFor(() => expect(stripAnsi(writes.slice(beforeEsc).join(''))).toContain('操作指引'))

    // 按 D 打开全量诊断弹窗并用 Esc 关闭，等异步收尾后按 q 退出
    ttyIn.emit('keypress', 'D', { name: 'D' })
    await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('全量诊断第二行'))
    const beforeCloseReport = writes.length
    ttyIn.emit('keypress', '', { name: 'escape' })
    await waitFor(() => expect(writes.length).toBeGreaterThan(beforeCloseReport))

    expect(await quitWhenIdle(ttyIn, done)).toBe(0)
  })

  it('慢速 defaultServerUrl 在按 s 切换服务地址后返回 null 时不覆盖新地址且按 q 可立即退出', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'kioku-tui-race-'))
    try {
      const env = {
        HOME: tmp,
        USERPROFILE: tmp,
        APPDATA: join(tmp, 'AppData'),
        XDG_CONFIG_HOME: join(tmp, 'xdg'),
        KIOKU_CONFIG_DIR: join(tmp, 'kioku'),
      }
      let resolveSlowUrl!: (value: string | null) => void
      let callCount = 0
      const { ttyIn, out, writes } = createFakeTty(104, 28)
      const deps: Partial<TuiDeps> = {
        defaultServerUrl: async () => {
          callCount++
          if (callCount === 1) {
            return await new Promise<string | null>((resolve) => {
              resolveSlowUrl = resolve
            })
          }
          return null
        },
        serverHealth: async () => ({
          reachable: true,
          version: '0.6.0',
          problem: null,
          needsSetup: false,
        }),
        scanLocalPlatform: async (id) => ({
          row: {
            id,
            name: id,
            present: false,
            connection: 'none',
            plugin: null,
            memory: null,
          },
          config: null,
        }),
      }

      const done = runTui({ env, cwd: tmp, stdin: ttyIn, out, deps })
      await waitFor(() => expect(callCount).toBe(1))

      ttyIn.emit('keypress', 's', { name: 's' })
      await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('设置服务地址'))

      for (const ch of 'https://kioku.example.com') {
        ttyIn.emit('keypress', ch, { name: ch })
      }
      ttyIn.emit('keypress', '\r', { name: 'return' })

      // 首次初始化的慢速 defaultServerUrl 在用户确认新地址后才返回 null，不应覆盖新地址
      resolveSlowUrl(null)

      await waitFor(() =>
        expect(stripAnsi(writes.join(''))).toContain('已切换到 https://kioku.example.com'),
      )

      expect(await quitWhenIdle(ttyIn, done)).toBe(0)
      expect(await readCliPreferences(env)).toEqual({ serverUrl: 'https://kioku.example.com' })
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('serverEnvHint 识别非法 KIOKU_SERVER_URL 与误用 KIOKU_URL，合法或未设置时返回 null', () => {
    expect(serverEnvHint({})).toBeNull()
    expect(serverEnvHint({ KIOKU_SERVER_URL: 'https://kioku.example.com' })).toBeNull()
    expect(serverEnvHint({ KIOKU_SERVER_URL: 'ftp://kioku.example.com' })).toContain(
      'KIOKU_SERVER_URL 格式有误',
    )
    expect(serverEnvHint({ KIOKU_URL: 'https://kioku.example.com' })).toBe(
      '检测到环境变量 KIOKU_URL，Kioku 使用 KIOKU_SERVER_URL',
    )
    expect(
      serverEnvHint({
        KIOKU_SERVER_URL: 'https://kioku.example.com',
        KIOKU_URL: 'https://other.example.com',
      }),
    ).toBeNull()
  })

  it('未配置服务地址时渲染置顶提醒、窄屏顶栏与前置底栏快捷键（含零客户端场景）', () => {
    const theme = createTheme({ color: false })
    const noServerWithClient = makeState({
      url: null,
      server: null,
      serverEnvHint: '检测到环境变量 KIOKU_URL，Kioku 使用 KIOKU_SERVER_URL',
      platforms: [
        {
          id: 'codex',
          name: 'Codex',
          present: true,
          presence: 'installed',
          connection: 'none',
          plugin: false,
          memory: 'on',
        },
      ],
      selectedId: 'codex',
    })

    const wideLines = renderTuiFrame(noServerWithClient, 104, 24, theme)
    const wideText = wideLines.join('\n')
    expect(wideText).toContain('尚未配置服务地址')
    expect(wideText).toContain('接入客户端前须先指定 Kioku 服务地址')
    expect(wideText).toContain('检测到环境变量 KIOKU_URL，Kioku 使用 KIOKU_SERVER_URL')
    expect(wideText.indexOf('尚未配置服务地址')).toBeLessThan(wideText.indexOf('服务与权限'))

    const shortcutLine = wideLines.at(-1)!
    expect(shortcutLine).toContain('[s] 配置服务')
    expect(shortcutLine).toContain('[l] 本机启动')
    expect(shortcutLine).toContain('[m] 更多')
    expect(shortcutLine.indexOf('[s] 配置服务')).toBeLessThan(shortcutLine.indexOf('[m] 更多'))

    const narrowLines = renderTuiFrame(noServerWithClient, 64, 20, theme)
    expect(narrowLines[0]).toContain('○ 未设服务地址 · s')

    const zeroClients = renderTuiFrame(
      makeState({ url: null, server: null, platforms: [], selectedId: '' }),
      96,
      20,
      theme,
    ).join('\n')
    expect(zeroClients).toContain('尚未配置服务地址')
    expect(zeroClients).toContain('尚未在本机检出已安装的 AI 客户端')
  })

  it('首次进入未配置服务地址时自动弹出引导，支持 Esc 跳过、刷新不重弹、Enter 唤起、s/Enter 保存并衔接下一步', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'kioku-tui-onboarding-'))
    try {
      const env = {
        HOME: tmp,
        USERPROFILE: tmp,
        KIOKU_CONFIG_DIR: join(tmp, 'kioku'),
        KIOKU_URL: 'https://kioku.example.com',
      }
      const { ttyIn, out, writes } = createFakeTty(104, 28)
      let needsSetup = false
      const deps: Partial<TuiDeps> = {
        defaultServerUrl: async () => null,
        readUpdateCache: async () => null,
        serverHealth: async () => ({
          reachable: true,
          version: '0.8.0',
          problem: null,
          needsSetup,
        }),
        scanLocalPlatform: async (id) => ({
          row: {
            id,
            name: id === 'codex' ? 'Codex' : id,
            present: id === 'codex',
            presence: id === 'codex' ? 'installed' : 'absent',
            connection: 'none',
            plugin: id === 'codex' ? false : null,
            memory: id === 'codex' ? 'on' : null,
          },
          config: null,
        }),
      }

      const done = runTui({ env, cwd: tmp, stdin: ttyIn, out, deps })
      await waitFor(() => {
        const text = stripAnsi(writes.join(''))
        expect(text).toContain('首次使用 Kioku')
        expect(text).toContain('检测到环境变量 KIOKU_URL')
      })

      // 按 Esc 跳过引导，进入主面板并展示置顶提醒
      const beforeEsc = writes.length
      ttyIn.emit('keypress', '', { name: 'escape' })
      await waitFor(() => {
        const after = stripAnsi(writes.slice(beforeEsc).join(''))
        expect(after).toContain('服务与权限')
        expect(after).not.toContain('首次使用 Kioku')
      })
      expect(stripAnsi(writes.join(''))).toContain('尚未配置服务地址')

      // 按 r 刷新不会再次自动弹出引导
      const beforeRefresh = writes.length
      ttyIn.emit('keypress', 'r', { name: 'r' })
      await flush()
      await waitFor(() =>
        expect(stripAnsi(writes.slice(beforeRefresh).join(''))).not.toContain('首次使用 Kioku'),
      )

      // 在未接入客户端上按 Enter 直接唤起引导弹窗，再按回车选第一项进入地址输入并保存
      const beforeEnter = writes.length
      ttyIn.emit('keypress', '\r', { name: 'return' })
      await waitFor(() => {
        const after = stripAnsi(writes.slice(beforeEnter).join(''))
        expect(after).toContain('首次使用 Kioku')
        expect(after).toContain('配置服务端后即可接入 Codex')
      })

      ttyIn.emit('keypress', '\r', { name: 'return' })
      await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('设置服务地址'))

      for (const ch of 'https://kioku.example.com') {
        ttyIn.emit('keypress', ch, { name: ch })
      }
      ttyIn.emit('keypress', '\r', { name: 'return' })

      await waitFor(() =>
        expect(stripAnsi(writes.join(''))).toContain(
          '已切换到 https://kioku.example.com，按 [Enter] 授权接入或按 [Space] 多选批量操作',
        ),
      )

      // 若服务端待初始化，切换后提示按 [o] 初始化管理员
      needsSetup = true
      const beforeNeedsSetup = writes.length
      ttyIn.emit('keypress', 's', { name: 's' })
      await waitFor(() =>
        expect(stripAnsi(writes.slice(beforeNeedsSetup).join(''))).toContain('设置服务地址'),
      )
      ttyIn.emit('keypress', '\r', { name: 'return' })
      await waitFor(() =>
        expect(stripAnsi(writes.slice(beforeNeedsSetup).join(''))).toContain(
          '请按 [o] 打开网页初始化管理员',
        ),
      )

      expect(await quitWhenIdle(ttyIn, done)).toBe(0)
      expect(await readCliPreferences(env)).toEqual({ serverUrl: 'https://kioku.example.com' })
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('首次引导弹窗支持按 l 直通本机启动、按 q 直接退出，且遇到 broken 配置时不自动弹窗', async () => {
    // 场景一：按 l 直通本机检测并采用运行中的本机服务
    const tmp = mkdtempSync(join(tmpdir(), 'kioku-tui-onboard-local-'))
    try {
      const env = { HOME: tmp, KIOKU_CONFIG_DIR: join(tmp, 'kioku') }
      const { ttyIn, out, writes } = createFakeTty(104, 28)
      const done = runTui({
        env,
        cwd: tmp,
        stdin: ttyIn,
        out,
        deps: {
          defaultServerUrl: async () => null,
          serverHealth: async () => ({
            reachable: true,
            version: '0.8.0',
            problem: null,
            needsSetup: false,
          }),
          scanLocalPlatform: async (id) => ({
            row: { id, name: id, present: false, connection: 'none', plugin: null, memory: null },
            config: null,
          }),
          local: {
            healthy: async () => true,
            hasCompose: async () => true,
            portBusy: async () => false,
            prepareDir: async () => {
              throw new Error('unexpected')
            },
            composeUp: async () => {},
            composeState: async () => 'running',
            latestRelease: async () => ({ ref: 'v0.8.0', imageTag: '0.8.0', release: true }),
            setupCodeIn: async () => null,
            setupDone: async () => true,
            waitUntil: async () => true,
          },
        },
      })
      await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('首次使用 Kioku'))
      ttyIn.emit('keypress', 'l', { name: 'l' })
      await waitFor(() =>
        expect(stripAnsi(writes.join(''))).toContain('本机 18920 端口已有 Kioku 运行'),
      )
      expect(await quitWhenIdle(ttyIn, done)).toBe(0)
      expect(await readCliPreferences(env)).toEqual({ serverUrl: 'http://127.0.0.1:18920' })
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }

    // 场景二：在引导弹窗中直接按 q 退出
    {
      const { ttyIn, out, writes } = createFakeTty(104, 28)
      const done = runTui({
        env: {},
        cwd: '/tmp',
        stdin: ttyIn,
        out,
        deps: {
          defaultServerUrl: async () => null,
          scanLocalPlatform: async (id) => ({
            row: { id, name: id, present: false, connection: 'none', plugin: null, memory: null },
            config: null,
          }),
        },
      })
      await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('首次使用 Kioku'))
      ttyIn.emit('keypress', 'q', { name: 'q' })
      await expect(done).resolves.toBe(0)
    }

    // 场景三：存在 broken 配置文件时不自动弹出首次引导
    {
      const { ttyIn, out, writes } = createFakeTty(104, 28)
      const done = runTui({
        env: {},
        cwd: '/tmp',
        stdin: ttyIn,
        out,
        deps: {
          defaultServerUrl: async () => null,
          scanLocalPlatform: async (id) => ({
            row: {
              id,
              name: id === 'codex' ? 'Codex' : id,
              present: id === 'codex',
              presence: id === 'codex' ? 'installed' : 'absent',
              connection: id === 'codex' ? 'broken' : 'none',
              reason: id === 'codex' ? '配置文件损坏' : undefined,
              plugin: null,
              memory: null,
            },
            config: null,
          }),
        },
      })
      await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('配置文件损坏'))
      expect(stripAnsi(writes.join(''))).not.toContain('首次使用 Kioku')
      expect(await quitWhenIdle(ttyIn, done)).toBe(0)
    }
  })

  it('首轮扫描完成前按 Enter/c 不误弹首次引导；矮屏 48×12 引导框保留 Esc 跳过且批量接入标注内置 CLI 扩展', async () => {
    // 1. 首轮扫描未完成时按 Enter / c 只提示正在读取配置，绝不误弹首次引导
    {
      let resolveUrl!: (url: string | null) => void
      const urlPromise = new Promise<string | null>((resolve) => {
        resolveUrl = resolve
      })
      const { ttyIn, out, writes } = createFakeTty(104, 28)
      const done = runTui({
        env: {},
        cwd: '/tmp',
        stdin: ttyIn,
        out,
        deps: {
          defaultServerUrl: () => urlPromise,
          serverHealth: async () => ({
            reachable: true,
            version: '0.8.0',
            problem: null,
            needsSetup: false,
          }),
          scanLocalPlatform: async (id) => ({
            row: {
              id,
              name: id === 'codex' ? 'Codex' : id,
              present: id === 'codex',
              presence: id === 'codex' ? 'installed' : 'absent',
              surfaces: id === 'codex' ? ['ide'] : [],
              installKind: id === 'codex' ? 'ide' : undefined,
              cmdSource: id === 'codex' ? 'embedded' : undefined,
              connection: 'none',
              plugin: null,
              memory: null,
            },
            config: null,
          }),
        },
      })

      await waitFor(() => expect(writes.length).toBeGreaterThan(0))
      ttyIn.emit('keypress', '\r', { name: 'return' })
      await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('正在读取配置，请稍候'))
      expect(stripAnsi(writes.join(''))).not.toContain('首次使用 Kioku')

      resolveUrl('https://kioku.example.com')
      await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('kioku.example.com'))
      expect(stripAnsi(writes.join(''))).not.toContain('首次使用 Kioku')

      // 原地多选汇总对带内置 CLI 的编辑器扩展标明「IDE 扩展（内置 CLI）」
      ttyIn.emit('keypress', 'a', { name: 'a' })
      await waitFor(() => {
        const text = stripAnsi(writes.at(-1) ?? '')
        expect(text).toContain('多选模式（已选 1）')
        expect(text).toContain('[x] Codex')
        expect(text).toContain('IDE 扩展（内置 CLI）')
      })
      ttyIn.emit('keypress', '\x1b', { name: 'escape' })
      await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).not.toContain('多选模式'))
      expect(await quitWhenIdle(ttyIn, done)).toBe(0)
    }

    // 2. 48×12 矮屏与 80×26 常规屏带环境变量警告的首次引导框：三语与有无色彩均不超宽、不裁关键键位且宽屏单行底栏不折行
    const renderThemes = [
      createTheme({ color: false }),
      createTheme({ color: true, env: { COLORTERM: 'truecolor' } }),
    ]
    for (const locale of ['zh-CN', 'zh-TW', 'en'] as const) {
      const tr = tFor(locale)
      const options = [
        {
          value: 'server' as const,
          label: tr('tui.onboarding.optServer'),
          hint: tr('tui.onboarding.optServerHint'),
        },
        {
          value: 'local' as const,
          label: tr('tui.onboarding.optLocal'),
          hint: tr('tui.onboarding.optLocalHint'),
        },
        {
          value: 'language' as const,
          label: tr('tui.onboarding.optLanguage'),
          hint: LOCALE_NATIVE_NAMES[locale],
        },
        { value: 'skip' as const, label: tr('tui.onboarding.optSkip') },
      ]
      const state = makeState({
        locale,
        url: null,
        server: null,
        platforms: [],
        selectedId: '',
        modal: {
          kind: 'onboarding',
          title: tr('tui.onboarding.title'),
          prompt: tr('tui.onboarding.defaultPrompt'),
          hint: serverEnvHint({ KIOKU_SERVER_URL: 'ftp://kioku.example.com' }, locale),
          options,
          cursor: 0,
        },
      })
      const fullFooter = tr('tui.modal.onboardingFooter')
      const tinyFooter = tr('tui.modal.onboardingFooterTiny')
      expect(displayWidth(fullFooter)).toBeLessThanOrEqual(62)
      expect(displayWidth(tinyFooter)).toBeLessThanOrEqual(38)

      for (const theme of renderThemes) {
        const tinyLines = renderTuiFrame(state, 48, 12, theme, locale)
        expect(tinyLines).toHaveLength(12)
        for (const line of tinyLines) {
          expect(displayWidth(stripAnsi(line))).toBeLessThanOrEqual(48)
        }
        const tinyJoined = stripAnsi(tinyLines.join('\n'))
        expect(tinyJoined).toContain(tr('tui.onboarding.title'))
        for (const opt of options) {
          expect(tinyJoined).toContain(opt.label)
        }
        expect(tinyLines.some((line) => stripAnsi(line).includes(tinyFooter))).toBe(true)

        const wideLines = renderTuiFrame(state, 80, 26, theme, locale)
        expect(wideLines).toHaveLength(26)
        for (const line of wideLines) {
          expect(displayWidth(stripAnsi(line))).toBeLessThanOrEqual(80)
        }
        expect(wideLines.some((line) => stripAnsi(line).includes(fullFooter))).toBe(true)
      }
    }
  })

  it('首次引导弹层支持大写 L 与方向键原地切语言（不误触 Docker）、Esc 回退、热刷新画布与客户端提示后正常配置服务', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'kioku-tui-onboard-lang-'))
    try {
      const env = {
        HOME: tmp,
        USERPROFILE: tmp,
        KIOKU_CONFIG_DIR: join(tmp, 'kioku'),
        KIOKU_URL: 'https://kioku.example.com',
      }
      const { ttyIn, out, writes } = createFakeTty(104, 28)
      const localHealthy = vi.fn(async () => true)
      const localHasCompose = vi.fn(async () => true)
      const deps: Partial<TuiDeps> = {
        defaultServerUrl: async () => null,
        readUpdateCache: async () => null,
        serverHealth: async () => ({
          reachable: true,
          version: '0.8.0',
          problem: null,
          needsSetup: false,
        }),
        scanLocalPlatform: async (id) => ({
          row: {
            id,
            name: id === 'codex' ? 'Codex' : id,
            present: id === 'codex',
            presence: id === 'codex' ? 'installed' : 'absent',
            connection: 'none',
            plugin: id === 'codex' ? false : null,
            memory: id === 'codex' ? 'on' : null,
          },
          config: null,
        }),
        local: {
          healthy: localHealthy,
          hasCompose: localHasCompose,
          portBusy: async () => false,
          prepareDir: async () => {
            throw new Error('unexpected')
          },
          composeUp: async () => {},
          composeState: async () => 'none',
          latestRelease: async () => ({ ref: 'v0.8.0', imageTag: '0.8.0', release: true }),
          setupCodeIn: async () => null,
          setupDone: async () => true,
          waitUntil: async () => true,
        },
      }

      const done = runTui({ env, cwd: tmp, stdin: ttyIn, out, deps })
      await waitFor(() => {
        const text = stripAnsi(writes.join(''))
        expect(text).toContain('首次使用 Kioku')
        expect(text).toContain('切换语言 / Language')
        expect(text).toContain('[L] 语言')
      })

      // 按大写 L 弹出语言选择弹窗，绝不误触本机 Docker 流程
      const beforeShiftL = writes.length
      ttyIn.emit('keypress', 'L', { name: 'l', shift: true })
      await waitFor(() =>
        expect(stripAnsi(writes.slice(beforeShiftL).join(''))).toContain('选择显示语言'),
      )
      expect(localHealthy).not.toHaveBeenCalled()
      expect(localHasCompose).not.toHaveBeenCalled()

      // 在语言弹窗按 Esc 取消，平滑退回引导卡且不写 config.json
      const beforeCancelLang = writes.length
      ttyIn.emit('keypress', '\x1b', { name: 'escape' })
      await waitFor(() => {
        const text = stripAnsi(writes.slice(beforeCancelLang).join(''))
        expect(text).toContain('首次使用 Kioku')
        expect(text).toContain('填写已有服务地址')
      })
      expect(readLocalePreferenceSync(env)).toBeNull()

      // 再按大写 L 切换到 English（初始在 auto 索引 3，上移一次到 English 索引 2）
      const beforeOpenLang = writes.length
      ttyIn.emit('keypress', 'L', { name: 'l', shift: true })
      await waitFor(() =>
        expect(stripAnsi(writes.slice(beforeOpenLang).join(''))).toContain('选择显示语言'),
      )
      ttyIn.emit('keypress', '', { name: 'up' })
      const beforeSwitchEn = writes.length
      ttyIn.emit('keypress', '\r', { name: 'return' })
      await waitFor(() => {
        const text = stripAnsi(writes.slice(beforeSwitchEn).join(''))
        expect(text).toContain('Welcome to Kioku')
        expect(text).toContain('Language / 语言')
        expect(text).toContain('Detected KIOKU_URL; Kioku uses KIOKU_SERVER_URL')
        expect(text).toContain('Switched to English')
        expect(text).toContain('Server URL not set')
      })
      expect(readLocalePreferenceSync(env)).toBe('en')
      expect(localHealthy).not.toHaveBeenCalled()

      // 按 Esc 跳过引导回到主面板，验证后台画布已热刷新为英文（含 serverEnvHint 重译）
      const beforeSkip = writes.length
      ttyIn.emit('keypress', '\x1b', { name: 'escape' })
      await waitFor(() => {
        const text = stripAnsi(writes.slice(beforeSkip).join(''))
        expect(text).toContain('Server & Access')
        expect(text).toContain('Local Environment')
        expect(text).not.toContain('Welcome to Kioku')
      })
      const beforeFullRedraw = writes.length
      out.emit('resize')
      await waitFor(() => {
        const fullFrame = stripAnsi(writes.slice(beforeFullRedraw).join(''))
        expect(fullFrame).toContain('Server URL not set')
        expect(fullFrame).toContain('Detected KIOKU_URL; Kioku uses KIOKU_SERVER_URL')
        expect(fullFrame).toContain('Server & Access')
        expect(fullFrame).not.toContain('Welcome to Kioku')
        expect(fullFrame).not.toContain('检测到环境变量')
      })

      // 在 Codex 上按 Enter 重新唤起带客户端名的引导卡，用方向键选 language 切回简体中文
      const beforeClientOnboard = writes.length
      ttyIn.emit('keypress', '\r', { name: 'return' })
      await waitFor(() => {
        const text = stripAnsi(writes.slice(beforeClientOnboard).join(''))
        expect(text).toContain('Welcome to Kioku')
        expect(text).toContain('Set a server URL to connect Codex:')
      })

      // 方向键下移两次（server -> local -> language）按 Enter 打开语言弹窗
      const beforeArrowLang = writes.length
      ttyIn.emit('keypress', '', { name: 'down' })
      ttyIn.emit('keypress', '', { name: 'down' })
      ttyIn.emit('keypress', '\r', { name: 'return' })
      await waitFor(() =>
        expect(stripAnsi(writes.slice(beforeArrowLang).join(''))).toContain(
          'Choose display language',
        ),
      )

      // 当前选中为 en（索引 2），上移两次到 简体中文（索引 0）并确认
      ttyIn.emit('keypress', '', { name: 'up' })
      ttyIn.emit('keypress', '', { name: 'up' })
      const beforeSwitchZh = writes.length
      ttyIn.emit('keypress', '\r', { name: 'return' })
      await waitFor(() => {
        const text = stripAnsi(writes.slice(beforeSwitchZh).join(''))
        expect(text).toContain('首次使用 Kioku')
        expect(text).toContain('配置服务端后即可接入 Codex')
        expect(text).toContain('检测到环境变量 KIOKU_URL，Kioku 使用 KIOKU_SERVER_URL')
      })
      expect(readLocalePreferenceSync(env)).toBe('zh-CN')

      // 在原地引导卡直接按 s 进入服务地址配置并保存
      const beforeServer = writes.length
      ttyIn.emit('keypress', 's', { name: 's' })
      await waitFor(() =>
        expect(stripAnsi(writes.slice(beforeServer).join(''))).toContain('设置服务地址'),
      )
      for (const ch of 'https://kioku.example.com') {
        ttyIn.emit('keypress', ch, { name: ch })
      }
      ttyIn.emit('keypress', '\r', { name: 'return' })
      await waitFor(() =>
        expect(stripAnsi(writes.slice(beforeServer).join(''))).toContain(
          '已切换到 https://kioku.example.com',
        ),
      )

      expect(localHealthy).not.toHaveBeenCalled()
      expect(await quitWhenIdle(ttyIn, done)).toBe(0)
      expect(await readCliPreferences(env)).toEqual({ serverUrl: 'https://kioku.example.com' })
    } finally {
      setLocale(null)
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('慢速持久化服务地址期间 spinner 重绘不闪烁未设地址半态，完成后正常显示切换成功提示', async () => {
    const { ttyIn, out, writes } = createFakeTty(104, 28)
    let releaseSave!: () => void
    const saveStarted = new Promise<void>((resolve) => {
      // 由 rememberServerUrl 触发，确保 spinner 计时器在持久化完成前至少重绘一帧
      releaseSave = resolve
    })
    let finishSave!: () => void
    const saveGate = new Promise<void>((resolve) => {
      finishSave = resolve
    })
    const deps: Partial<TuiDeps> = {
      defaultServerUrl: async () => null,
      readUpdateCache: async () => null,
      serverHealth: async () => ({
        reachable: true,
        version: '1.3.0',
        problem: null,
        needsSetup: false,
      }),
      rememberServerUrl: async () => {
        releaseSave()
        await saveGate
      },
      scanLocalPlatform: async (id) => ({
        row: {
          id,
          name: id === 'codex' ? 'Codex' : id,
          present: id === 'codex',
          presence: id === 'codex' ? 'installed' : 'absent',
          connection: 'none',
          plugin: id === 'codex' ? false : null,
          memory: id === 'codex' ? 'on' : null,
        },
        config: null,
      }),
    }

    const done = runTui({ env: {}, cwd: '/tmp', stdin: ttyIn, out, deps })
    await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('首次使用 Kioku'))

    const beforeServer = writes.length
    ttyIn.emit('keypress', 's', { name: 's' })
    await waitFor(() =>
      expect(stripAnsi(writes.slice(beforeServer).join(''))).toContain('设置服务地址'),
    )
    for (const ch of 'https://kioku.example.com') {
      ttyIn.emit('keypress', ch, { name: ch })
    }
    ttyIn.emit('keypress', '\r', { name: 'return' })

    await saveStarted
    const beforeMidSave = writes.length
    // 等超过 140ms 的 spinner 节拍，确认中途重绘不会把详情区闪回「尚未设置 Kioku 服务地址」
    await new Promise((resolve) => setTimeout(resolve, 220))
    const midFrames = stripAnsi(writes.slice(beforeMidSave).join(''))
    expect(midFrames).not.toContain('尚未设置 Kioku 服务地址')

    finishSave()
    await waitFor(() =>
      expect(stripAnsi(writes.slice(beforeServer).join(''))).toContain(
        '已切换到 https://kioku.example.com',
      ),
    )
    expect(await quitWhenIdle(ttyIn, done)).toBe(0)
  })

  it('复制菜单（c / y）仅输出脱敏占位符片段、安装命令与服务地址；U 键强刷检查更新给出明确提示', async () => {
    const { ttyIn, out, writes } = createFakeTty(104, 28)
    const copied: string[] = []
    let latestVer = '1.1.0'
    const deps: Partial<TuiDeps> = {
      defaultServerUrl: async () => 'https://kioku.example.com',
      serverHealth: async () => ({
        reachable: true,
        version: 'edge',
        commit: 'f740dd9abcdef01234',
        builtAt: '2026-12-07T00:00:00.000Z',
        problem: null,
        needsSetup: false,
      }),
      scanLocalPlatform: async (id) => ({
        row: {
          id,
          name: id === 'codex' ? 'Codex' : id,
          present: id === 'codex',
          presence: id === 'codex' ? 'installed' : 'absent',
          connection: id === 'codex' ? 'ok' : 'none',
          who: id === 'codex' ? { ...WHO('codex'), locale: 'zh-CN' } : undefined,
          plugin: id === 'codex' ? true : null,
          installedVersion: id === 'codex' ? '1.1.0' : null,
          memory: id === 'codex' ? 'off' : null,
        },
        config: null,
      }),
      copy: async (text) => {
        copied.push(text)
        return { ok: true, method: 'osc52' }
      },
      checkUpdates: async () => ({
        ok: true,
        source: 'network',
        registry: 'https://registry.npmjs.org',
        checkedAt: '2026-12-07T00:00:00.000Z',
        latest: latestVer,
        edge: null,
      }),
    }

    const done = runTui({ env: {}, cwd: '/tmp', stdin: ttyIn, out, deps })
    await waitFor(() => {
      const top = stripAnsi(writes.at(-1) ?? '')
      expect(top).toContain('edge (f740dd9)')
      expect(top).toContain('服务端语言')
      expect(top).toContain('简体中文（zh-CN）')
      expect(top).not.toContain('· owner')
    })

    // 按 c 打开 3 项复制菜单，第 1 项复制 Codex 脱敏 TOML 片段
    ttyIn.emit('keypress', 'c', { name: 'c' })
    await waitFor(() => {
      const frame = stripAnsi(writes.at(-1) ?? '')
      expect(frame).toContain('复制配置片段（脱敏）')
      expect(frame).toContain('复制安装命令')
      expect(frame).toContain('复制服务地址')
    })
    ttyIn.emit('keypress', '\r', { name: 'return' })
    await waitFor(() => expect(copied).toHaveLength(1))
    expect(copied[0]).toContain('[mcp_servers.kioku]')
    expect(copied[0]).toContain('<KIOKU_API_KEY>')
    expect(copied[0]).not.toContain('kioku_test')

    // 按 y 同样打开复制菜单，选第 3 项复制服务地址
    ttyIn.emit('keypress', 'y', { name: 'y' })
    await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('复制服务地址'))
    ttyIn.emit('keypress', '', { name: 'down' })
    ttyIn.emit('keypress', '', { name: 'down' })
    ttyIn.emit('keypress', '\r', { name: 'return' })
    await waitFor(() => expect(copied[1]).toBe('https://kioku.example.com'))

    // 按 U 检查更新：全部最新时给出明确正向确认
    ttyIn.emit('keypress', 'U', { name: 'u', shift: true })
    await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('均为最新版本'))

    // 有新版本时提示可更新并在左侧/右侧展示 ↑ 可更新
    latestVer = '9.9.0'
    ttyIn.emit('keypress', 'U', { name: 'u', shift: true })
    await waitFor(() => {
      const frame = stripAnsi(writes.at(-1) ?? '')
      expect(frame).toContain('9.9.0')
      expect(frame).toContain('可更新')
    })

    // Tab 折叠时自动剔除被隐藏的已勾选项
    ttyIn.emit('keypress', '', { name: 'tab' })
    await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('未检出（10）'))
    ttyIn.emit('keypress', 'a', { name: 'a' }) // 勾选已安装（Codex）
    ttyIn.emit('keypress', 'a', { name: 'a' }) // 全选 11 项
    await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('已选 11/11'))
    ttyIn.emit('keypress', '', { name: 'tab' }) // 折叠后只剩 1 项可见
    await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('已选 1/1'))
    ttyIn.emit('keypress', '\x1b', { name: 'escape' })

    expect(await quitWhenIdle(ttyIn, done)).toBe(0)
  })

  it('7 档终端尺寸 × 三语 × 有/无色渲染矩阵：零超宽、零行错位、多选首行汇总可见且矮屏弹窗不裁按钮', () => {
    const sizes: Array<[number, number]> = [
      [48, 12],
      [60, 18],
      [80, 24],
      [88, 26],
      [100, 30],
      [120, 36],
      [160, 48],
    ]
    const locales = ['zh-CN', 'zh-TW', 'en'] as const
    const themes = [
      createTheme({ color: false }),
      createTheme({ color: true, env: { COLORTERM: 'truecolor' } }),
    ]

    expect(computeLayout(83, 24, 5, true).wide).toBe(false)
    expect(computeLayout(84, 24, 5, true).wide).toBe(true)
    expect(computeLayout(67, 24, 5, true).compact).toBe(true)
    expect(computeLayout(68, 24, 5, true).compact).toBe(false)

    // 优先级底栏：窄预算下保留最高优先级项并附 …
    const narrowBar = fitPriorityKeycaps(
      [
        { text: '[↑↓] 选择', priority: 6 },
        { text: '[Enter] 授权接入', priority: 1 },
        { text: '[m] 更多', priority: 2 },
        { text: '[Space] 多选', priority: 3 },
      ],
      28,
    )
    expect(narrowBar).toContain('[Enter] 授权接入')
    expect(narrowBar).toContain('…')
    expect(displayWidth(narrowBar)).toBeLessThanOrEqual(28)

    const longConfirmModal: TuiModal = {
      kind: 'confirm',
      title: 'Uninstall Codex',
      lines: Array.from(
        { length: 28 },
        (_, i) => `· Preview line ${i + 1}: /path/to/config-${i + 1}.json`,
      ),
      question: 'Confirm uninstall?',
      yesLabel: 'Uninstall',
      noLabel: 'Cancel',
      value: false,
      danger: true,
      scroll: 0,
    }
    const menuModal: TuiModal = {
      kind: 'menu',
      title: 'Codex · Actions',
      entries: [
        { kind: 'section', label: 'Codex' },
        { kind: 'item', value: 'upgrade', label: 'Update plugin & config', shortcut: 'p' },
        { kind: 'item', value: 'doctor', label: 'Run diagnostics', shortcut: 'd' },
        { kind: 'item', value: 'copy', label: 'Copy config or commands…', shortcut: 'c' },
        { kind: 'section', label: 'Danger Zone', danger: true },
        {
          kind: 'item',
          value: 'clean',
          label: 'Clean conflicting tools',
          shortcut: 'x',
          danger: true,
        },
        { kind: 'item', value: 'uninstall', label: 'Uninstall plugin & config', danger: true },
      ],
      cursor: 1,
      scroll: 0,
    }
    const deviceModal: TuiModal = {
      kind: 'device-auth',
      title: 'Browser authorization',
      userCode: 'ABCD-EFGH',
      verificationUrl: 'https://kioku.example.com/authorize',
      remainingSec: 295,
      codeCopied: true,
      linkCopied: false,
    }

    const basePlatforms: PlatformRow[] = [
      {
        id: 'codex',
        name: 'Codex',
        present: true,
        presence: 'installed',
        connection: 'none',
        plugin: true,
        installedVersion: '1.0.0',
        memory: 'off',
        // 非 ok 行存在真实冲突时 badge 仍必须标「有冲突」
        conflicts: [
          {
            id: 'lore:mcp',
            platform: 'codex',
            tool: 'lore',
            toolName: 'Lore',
            kind: 'mcp',
            summary: 'Lore MCP',
            removable: true,
            remove: async () => ({ changed: true, message: 'ok' }),
          },
        ],
      },
      {
        id: 'pi',
        name: 'pi',
        present: true,
        presence: 'installed',
        connection: 'ok',
        who: WHO('pi'),
        plugin: true,
        installedVersion: '1.0.0',
        pluginUpdate: {
          status: 'outdated',
          installed: '1.0.0',
          target: '1.2.0',
          requiresCliUpgrade: false,
          canUpgradeWithCurrentCli: true,
        },
        memory: 'none',
      },
      {
        id: 'hermes',
        name: 'Hermes',
        present: false,
        presence: 'absent',
        connection: 'none',
        plugin: null,
        memory: null,
      },
    ]

    for (const locale of locales) {
      const tr = tFor(locale)
      const browseState: TuiState = makeState({
        locale,
        version: '1.1.0',
        server: {
          url: 'https://very-long-selfhosted-subdomain.kioku.example.com',
          reachable: true,
          version: 'edge',
          commit: 'f740dd912345678',
          builtAt: '2026-12-07T00:00:00.000Z',
          problem: null,
          needsSetup: false,
        },
        url: 'https://very-long-selfhosted-subdomain.kioku.example.com',
        platforms: basePlatforms,
        selectedId: 'codex',
        updateCheck: {
          checkedAt: '2026-12-07T00:00:00.000Z',
          latest: '1.2.0',
          edge: null,
        },
      })
      const multiState: TuiState = {
        ...browseState,
        multiSelect: true,
        checkedIds: ['codex', 'pi'],
      }
      const modes: Array<{ name: string; state: TuiState }> = [
        { name: 'browse', state: browseState },
        { name: 'multi', state: multiState },
        { name: 'menu', state: { ...browseState, modal: menuModal } },
        { name: 'confirm', state: { ...browseState, modal: longConfirmModal } },
        { name: 'device-auth', state: { ...browseState, modal: deviceModal } },
      ]

      for (const theme of themes) {
        for (const [cols, rows] of sizes) {
          for (const mode of modes) {
            const frame = renderTuiFrame(mode.state, cols, rows, theme, locale)
            expect(frame, `${locale} ${cols}x${rows} ${mode.name}`).toHaveLength(rows)
            for (const line of frame) {
              expect(
                displayWidth(stripAnsi(line)),
                `${locale} ${cols}x${rows} ${mode.name}: ${stripAnsi(line)}`,
              ).toBeLessThanOrEqual(cols)
            }
            const joined = stripAnsi(frame.join('\n'))
            if (mode.name === 'browse') {
              expect(joined).toContain(tr('tui.badge.conflict'))
              if (rows >= 18) {
                expect(joined).toContain(tr('tui.badge.updatable'))
              } else {
                expect(joined).toContain('↑1')
              }
              if (cols >= 120) {
                expect(joined).toContain('↑1')
              }
              if (cols >= 68) {
                expect(stripAnsi(frame[0])).toContain('edge (f740dd9)')
              }
            } else if (mode.name === 'multi') {
              expect(joined).toContain('[x]')
              // 48×12 与 60×18 矮屏也必须看到多选首行汇总
              expect(joined).toMatch(/2/)
            } else if (mode.name === 'confirm') {
              // 28 行长预览下即使 48×12 也绝不裁切确认/取消按钮
              expect(joined).toContain('Uninstall')
              expect(joined).toContain('Cancel')
            } else if (mode.name === 'device-auth') {
              expect(joined).toContain('A B C D')
              expect(joined).toContain('Esc')
            }
          }
        }
      }
    }
  })

  it('x 键实时扫描冲突：仅有提示项时展示手动步骤且不触发自动删除', async () => {
    const { ttyIn, out, writes } = createFakeTty(104, 28)
    const removeMock = vi.fn<TuiDeps['removeConflicts']>(async () => [])
    const deps: Partial<TuiDeps> = {
      defaultServerUrl: async () => 'https://kioku.example.com',
      serverHealth: async () => ({
        reachable: true,
        version: '1.1.0',
        problem: null,
        needsSetup: false,
      }),
      scanLocalPlatform: async (id) => ({
        row: {
          id,
          name: id === 'codex' ? 'Codex' : id,
          present: id === 'codex',
          presence: id === 'codex' ? 'installed' : 'absent',
          connection: id === 'codex' ? 'ok' : 'none',
          plugin: id === 'codex' ? true : null,
          memory: id === 'codex' ? 'off' : null,
        },
        config: null,
      }),
      scanCleanItems: async () => [
        {
          id: 'manual:note',
          platform: 'codex',
          tool: 'unknown',
          toolName: '疑似记忆 MCP',
          kind: 'mcp',
          summary: 'config.toml 存在疑似记忆 MCP',
          hint: '手动编辑 config.toml 移除对应节',
          removable: false,
        },
      ],
      removeConflicts: removeMock,
    }

    const done = runTui({ env: {}, cwd: '/tmp', stdin: ttyIn, out, deps })
    await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('Codex'))
    ttyIn.emit('keypress', 'x', { name: 'x' })
    await waitFor(() => {
      const frame = stripAnsi(writes.at(-1) ?? '')
      expect(frame).toContain('需手动处理')
      expect(frame).toContain('手动编辑 config.toml 移除对应节')
    })
    expect(removeMock).not.toHaveBeenCalled()
    expect(await quitWhenIdle(ttyIn, done)).toBe(0)
  })

  it('更新同步配置传入 --server-url / --no-check 与已存 readKey（防 TTY 阻塞与环境变量覆写），无 profile 时跳过 setup', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'kioku-tui-sync-key-'))
    try {
      const env = {
        HOME: tmp,
        KIOKU_CONFIG_DIR: join(tmp, 'kioku'),
        AGY_HOME: join(tmp, 'agy'),
        // 故意注入冲突的环境变量，确认不会覆写平台已保存的地址与密钥
        KIOKU_SERVER_URL: 'https://override.example.com',
        KIOKU_API_KEY: 'kioku_env_should_not_win',
      }
      await writeProfile(
        'agy',
        { url: 'https://kioku.example.com', key: 'kioku_saved_agy_key' },
        env,
      )

      const { ttyIn, out, writes } = createFakeTty(104, 28)
      const setupCalls: Array<{ args: string[]; keyFromReadKey: string | null }> = []
      const deps: Partial<TuiDeps> = {
        defaultServerUrl: async () => 'https://kioku.example.com',
        serverHealth: async () => ({
          reachable: true,
          version: '1.1.0',
          problem: null,
          needsSetup: false,
        }),
        scanLocalPlatform: async (id) => ({
          row: {
            id,
            name: id === 'agy' ? 'Antigravity' : id === 'pi' ? 'pi' : id,
            present: id === 'agy' || id === 'pi',
            presence: id === 'agy' || id === 'pi' ? 'installed' : 'absent',
            connection: id === 'agy' || id === 'pi' ? 'ok' : 'none',
            plugin: id === 'agy' || id === 'pi' ? true : null,
            installedVersion: id === 'agy' || id === 'pi' ? '1.0.0' : null,
            memory: 'none',
          },
          config: null,
        }),
        setup: async (args, io) => {
          const gotKey = io?.readKey ? await io.readKey({ env }) : null
          setupCalls.push({ args, keyFromReadKey: gotKey })
          return 0
        },
        installPlugin: async (id) => ({
          id,
          status: 'upgraded',
          message: `已更新 ${id}`,
        }),
        fetchMcpTools: async () => [],
        verifyConnectionHandshake: async () => ({ ok: true, who: WHO('agy'), tools: [] }),
      }

      const done = runTui({ env, cwd: tmp, stdin: ttyIn, out, deps })
      await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('Antigravity'))

      // pi 没有保存 profile：按 p 更新跳过 setup，不阻塞读密钥
      ttyIn.emit('keypress', 'p', { name: 'p' })
      await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('确认执行'))
      ttyIn.emit('keypress', 'y', { name: 'y' })
      await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('已更新 pi'))
      expect(setupCalls).toHaveLength(0)

      // 切到 agy（已存 profile）：按 p 更新必须传 --server-url / --no-check 与返回已存密钥的 readKey
      ttyIn.emit('keypress', 'j', { name: 'down' })
      ttyIn.emit('keypress', 'p', { name: 'p' })
      await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('更新 Antigravity'))
      ttyIn.emit('keypress', 'y', { name: 'y' })
      await waitFor(() => expect(setupCalls).toHaveLength(1))
      expect(setupCalls[0]).toEqual({
        args: ['agy', '--server-url', 'https://kioku.example.com', '--no-check'],
        keyFromReadKey: 'kioku_saved_agy_key',
      })

      expect(await quitWhenIdle(ttyIn, done)).toBe(0)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('applyUpdateCacheToRow 在 plugin=false 时清除残留 pluginUpdate；多选批量更新不匹配未接入未装插件平台；复制地址脱敏账密', async () => {
    const staleRow: PlatformRow = {
      id: 'codex',
      name: 'Codex',
      present: true,
      presence: 'installed',
      connection: 'none',
      plugin: false,
      installedVersion: '1.0.0',
      pluginUpdate: {
        status: 'outdated',
        installed: '1.0.0',
        target: '1.2.0',
        requiresCliUpgrade: false,
        canUpgradeWithCurrentCli: true,
      },
      memory: 'on',
    }
    const cleaned = applyUpdateCacheToRow(staleRow, { latest: '1.2.0', edge: null }, '1.1.0')
    expect(cleaned.pluginUpdate).toBeUndefined()

    const { ttyIn, out, writes } = createFakeTty(104, 28)
    const copied: string[] = []
    const deps: Partial<TuiDeps> = {
      defaultServerUrl: async () => 'https://user:secret@kioku.example.com/sub/?token=abc',
      serverHealth: async () => ({
        reachable: true,
        version: '1.1.0',
        problem: null,
        needsSetup: false,
      }),
      scanLocalPlatform: async (id) => ({
        row: {
          id,
          name: id === 'codex' ? 'Codex' : id,
          present: id === 'codex',
          presence: id === 'codex' ? 'installed' : 'absent',
          connection: 'none',
          plugin: id === 'codex' ? false : null,
          memory: id === 'codex' ? 'on' : null,
        },
        config: null,
      }),
      copy: async (text) => {
        copied.push(text)
        return { ok: true, method: 'osc52' }
      },
    }

    const done = runTui({ env: {}, cwd: '/tmp', stdin: ttyIn, out, deps })
    await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('Codex'))

    // 复制服务地址应使用 shownUrl 保留协议路径并去除账密与查询参数
    ttyIn.emit('keypress', 'c', { name: 'c' })
    await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('复制服务地址'))
    ttyIn.emit('keypress', '', { name: 'down' })
    ttyIn.emit('keypress', '', { name: 'down' })
    ttyIn.emit('keypress', '\r', { name: 'return' })
    await waitFor(() => expect(copied).toEqual(['https://kioku.example.com/sub']))

    // 未接入且 plugin=false 的客户端勾选后不应出现「更新或安装插件与配置」
    ttyIn.emit('keypress', ' ', { name: 'space' })
    await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('多选模式（已选 1）'))
    expect(stripAnsi(writes.at(-1) ?? '')).not.toContain('更新或安装插件与配置')
    ttyIn.emit('keypress', '\r', { name: 'return' })
    await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('批量操作（已选 1）'))
    expect(stripAnsi(writes.at(-1) ?? '')).not.toContain('更新或安装插件与配置')
    ttyIn.emit('keypress', '\x1b', { name: 'escape' })
    ttyIn.emit('keypress', '\x1b', { name: 'escape' })

    expect(await quitWhenIdle(ttyIn, done)).toBe(0)
  })

  it('批量卸载单条 setup --undo 抛 KiokuFailure 或返回非零退出码时不中断后续平台并报告部分未完成', async () => {
    const { ttyIn, out, writes } = createFakeTty(104, 28)
    const uninstalled: string[] = []
    const undoAttempted: string[] = []
    const deps: Partial<TuiDeps> = {
      defaultServerUrl: async () => 'https://kioku.example.com',
      serverHealth: async () => ({
        reachable: true,
        version: '1.1.0',
        problem: null,
        needsSetup: false,
      }),
      scanLocalPlatform: async (id) => ({
        row: {
          id,
          name: id === 'agy' ? 'Antigravity' : id === 'codex' ? 'Codex' : id,
          present: id === 'agy' || id === 'codex',
          presence: id === 'agy' || id === 'codex' ? 'installed' : 'absent',
          connection: id === 'agy' || id === 'codex' ? 'ok' : 'none',
          plugin: id === 'agy' || id === 'codex' ? true : null,
          memory: 'none',
        },
        config: null,
      }),
      uninstallPlugin: async (id) => {
        uninstalled.push(id)
        return { id, status: 'uninstalled', message: `已卸载 ${id}` }
      },
      setup: async (args, io) => {
        if (args.includes('--dry-run')) {
          io?.out?.write('preview\n')
          return 0
        }
        undoAttempted.push(args[0])
        if (args[0] === 'codex') throw new KiokuFailure('codex 配置权限不足')
        return 1
      },
    }

    const done = runTui({ env: {}, cwd: '/tmp', stdin: ttyIn, out, deps })
    await waitFor(() => expect(stripAnsi(writes.join(''))).toContain('Antigravity'))

    // a 选中两个已安装客户端 → Enter 批量菜单 → 上移选中「卸载插件与配置」→ Enter → y 确认
    ttyIn.emit('keypress', 'a', { name: 'a' })
    await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('已选 2/2'))
    ttyIn.emit('keypress', '\r', { name: 'return' })
    await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('卸载插件与配置'))
    ttyIn.emit('keypress', '', { name: 'up' })
    ttyIn.emit('keypress', '\r', { name: 'return' })
    await waitFor(() => expect(stripAnsi(writes.at(-1) ?? '')).toContain('批量卸载 2 个客户端'))
    ttyIn.emit('keypress', 'y', { name: 'y' })

    await waitFor(() => {
      expect(uninstalled).toEqual(['codex', 'agy'])
      expect(undoAttempted).toEqual(['codex', 'agy'])
      const rendered = stripAnsi(writes.join(''))
      expect(rendered).toContain('codex 配置权限不足')
      expect(rendered).toContain('部分客户端卸载未完成')
    })

    // 正常健康态（claude-code）：Enter 直接打开操作菜单，底栏去重隐藏 m 键帽
    const plainTheme = createTheme({ color: false })
    const healthyFooter = stripAnsi(renderTuiFrame(makeState(), 120, 28, plainTheme).at(-1) ?? '')
    expect(healthyFooter).toContain('[↑↓] 移动')
    expect(healthyFooter).toContain('[Enter] 操作')
    expect(healthyFooter).not.toContain('[m]')

    // 有具体主动作（pi 密钥失效）：保留 Enter 主动作与 [m] 更多
    const actionFooter = stripAnsi(
      renderTuiFrame(makeState({ selectedId: 'pi' }), 120, 28, plainTheme).at(-1) ?? '',
    )
    expect(actionFooter).toContain('[Enter] 重新授权')
    expect(actionFooter).toContain('[m] 更多')

    // 服务未就绪且无冲突：不显示无效 Enter，m 键帽显示为 [m] 操作
    const offlineState = makeState({
      server: {
        url: 'https://kioku.example.com',
        reachable: false,
        version: null,
        problem: 'offline',
        needsSetup: false,
      },
    })
    const offlineFooter = stripAnsi(renderTuiFrame(offlineState, 120, 28, plainTheme).at(-1) ?? '')
    expect(offlineFooter).not.toContain('[Enter]')
    expect(offlineFooter).toContain('[m] 操作')

    // 关闭批量报告弹窗后退出
    ttyIn.emit('keypress', '\x1b', { name: 'escape' })
    expect(await quitWhenIdle(ttyIn, done)).toBe(0)
  })
})
