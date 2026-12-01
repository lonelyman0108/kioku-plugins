import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { LOCALE_NATIVE_NAMES, readLocalePreferenceSync, setLocale, tFor } from '../i18n/index.ts'
import { readCliPreferences, writeCliPreferences } from '../identity.ts'
import {
  defaultServerUrl,
  detectPlatformPresence,
  serverEnvHint,
  type PlatformRow,
} from '../panel.ts'
import { createLineInput } from '../ui/lineInput.ts'
import { createTheme } from '../ui/theme.ts'
import { renderTuiFrame, runTui, type TuiDeps, type TuiModal, type TuiState } from '../ui/tui.ts'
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

async function quitWhenIdle(ttyIn: EventEmitter, done: Promise<number>): Promise<number> {
  let settled = false
  let exitCode = -1
  void done.then((code) => {
    settled = true
    exitCode = code
  })
  await vi.waitFor(
    () => {
      if (!settled) ttyIn.emit('keypress', 'q', { name: 'q' })
      expect(settled).toBe(true)
    },
    { interval: 20 },
  )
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
        expect(topPlain).toContain('kioku-plugins')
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
    await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('Codex'))

    // Enter 触发接入 -> 弹出接入计划确认框 -> 按 y 确认
    ttyIn.emit('keypress', '\r', { name: 'return' })
    await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('接入计划'))

    ttyIn.emit('keypress', 'y', { name: 'y' })
    await vi.waitFor(() => {
      const text = stripAnsi(writes.join(''))
      expect(text).toContain('B C D F - G H J K')
      expect(text).toContain('https://kioku.example.com/authorize')
    })

    // 浏览器授权弹出层响应 [o] 打开浏览器与 [c] 复制链接
    ttyIn.emit('keypress', 'o', { name: 'o' })
    ttyIn.emit('keypress', 'c', { name: 'c' })
    await vi.waitFor(() =>
      expect(copied).toEqual(['BCDF-GHJK', 'https://kioku.example.com/authorize']),
    )

    expect(opened).toEqual(['https://kioku.example.com/authorize'])

    finishConnect([{ id: 'codex', status: 'connected', client: { name: 'Codex' } }])
    await vi.waitFor(() => {
      expect(installPlugin).toHaveBeenCalledWith('codex', { env: emptyEnv, cwd: '/tmp' })
      expect(stripAnsi(writes.join(''))).toContain('已安装 Codex 插件')
      expect(stripAnsi(writes.at(-1) ?? '')).not.toContain('正在为 Codex 安装插件并验证握手')
    })

    expect(await quitWhenIdle(ttyIn, done)).toBe(0)
  })

  it('按 d 收集诊断输出在右侧展示，按 u 预览并断开 Antigravity 托管插件', async () => {
    const { ttyIn, out, writes } = createFakeTty(104, 28)
    const setupCalls: string[][] = []
    const removeManagedAgyPlugin = vi.fn(async () => true)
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
          plugin: id === 'agy' ? true : null,
          memory: id === 'agy' ? 'none' : null,
        },
        config: null,
      }),
      doctor: doctorMock,
      setup: async (args, io) => {
        setupCalls.push(args)
        expect(io?.hints).toBe(false)
        io?.out?.write(args.includes('--dry-run') ? '将移除 mcpServers.kioku\n' : '✓ 已断开\n')
        return 0
      },
      removeManagedAgyPlugin,
    }

    const done = runTui({ env: {}, cwd: '/tmp', stdin: ttyIn, out, deps })
    await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('Antigravity'))

    ttyIn.emit('keypress', 'd', { name: 'd' })
    await vi.waitFor(() => {
      expect(doctorMock).toHaveBeenCalledOnce()
      expect(stripAnsi(writes.join(''))).toContain('Antigravity 配置正常')
      expect(stripAnsi(writes.at(-1) ?? '')).not.toContain('正在诊断')
    })

    ttyIn.emit('keypress', 'u', { name: 'u' })
    await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('确认断开 Antigravity'))

    ttyIn.emit('keypress', 'y', { name: 'y' })
    await vi.waitFor(() => {
      expect(setupCalls).toEqual([
        ['agy', '--undo', '--dry-run'],
        ['agy', '--undo'],
      ])
      expect(removeManagedAgyPlugin).toHaveBeenCalledOnce()
    })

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
      await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('尚未设置服务地址'))

      ttyIn.emit('keypress', 's', { name: 's' })
      await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('设置服务地址'))

      for (const ch of 'https://kioku.example.com/') {
        ttyIn.emit('keypress', ch, { name: ch })
      }
      ttyIn.emit('keypress', '\r', { name: 'return' })

      await vi.waitFor(() =>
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
    expect(collapsed).toContain('未找到程序')
    expect(collapsed).toContain('客户端不在')
    expect(collapsed).not.toContain('Gemini CLI')

    const expanded = stripAnsi(
      renderTuiFrame({ ...base, showUninstalled: true, selectedId: 'gemini' }, 108, 28, theme).join(
        '\n',
      ),
    )
    expect(expanded).toContain('Gemini CLI')
    expect(expanded).toContain('仅残余配置')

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
    await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('Codex'))

    ttyIn.emit('keypress', 'a', { name: 'a' })
    await vi.waitFor(() => {
      const text = stripAnsi(writes.join(''))
      expect(text).toContain('编辑器扩展')
      expect(text).toContain('仅发现配置，未找到程序')
    })

    ttyIn.emit('keypress', '\r', { name: 'return' })
    await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('接入计划'))
    ttyIn.emit('keypress', 'y', { name: 'y' })
    await vi.waitFor(() => expect(connectedTargets.length).toBeGreaterThan(0))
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
    expect(frame).toContain('只读')
    expect(frame).toContain('允许凭据注入')
    expect(frame).toContain('mac、linux')
    expect(frame).toContain('无（仅通用）')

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
    await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('Claude Code'))

    // 选中 Claude Code 按 o 打开设置 → 终端与密钥页面
    ttyIn.emit('keypress', 'o', { name: 'o' })
    await vi.waitFor(() => expect(opened[0]).toBe('https://kioku.example.com/settings/keys'))

    // 移动到 pi，再向下到 Hermes（otherServer）按 i 应被拦截
    ttyIn.emit('keypress', 'j', { name: 'down' })
    ttyIn.emit('keypress', 'j', { name: 'down' })
    await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('另一服务器'))
    ttyIn.emit('keypress', 'i', { name: 'i' })
    await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('当前接到另一台服务器'))
    expect(planImportMock).not.toHaveBeenCalled()

    // 移动回 pi，底栏显示旧版迁移，按 M 进迁移计划弹窗且无嵌套框
    ttyIn.emit('keypress', 'k', { name: 'up' })
    await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('旧版迁移'))
    ttyIn.emit('keypress', 'M', { name: 'm', shift: true })
    await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('旧版客户端迁移计划'))
    const modalText = stripAnsi(writes.at(-1) ?? '')
    expect(modalText).toContain('重构前的 pi 插件')
    expect(modalText).not.toContain('┌───')

    ttyIn.emit('keypress', 'y', { name: 'y' })
    await vi.waitFor(() => expect(migrateCmdMock).toHaveBeenCalledOnce())
    await vi.waitFor(() => {
      const last = stripAnsi(writes.at(-1) ?? '')
      expect(stripAnsi(writes.join(''))).toContain('pi 已迁移完成')
      expect(last).not.toContain('正在迁移旧版客户端')
    })

    // 按 Esc 清除通知 toast 再清除结果回到操作指引
    const beforeEsc = writes.length
    ttyIn.emit('keypress', '', { name: 'escape' })
    ttyIn.emit('keypress', '', { name: 'escape' })
    await vi.waitFor(() =>
      expect(stripAnsi(writes.slice(beforeEsc).join(''))).toContain('操作指引'),
    )

    // 按 D 打开全量诊断弹窗并用 Esc 关闭，等异步收尾后按 q 退出
    ttyIn.emit('keypress', 'D', { name: 'D' })
    await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('全量诊断第二行'))
    const beforeCloseReport = writes.length
    ttyIn.emit('keypress', '', { name: 'escape' })
    await vi.waitFor(() => expect(writes.length).toBeGreaterThan(beforeCloseReport))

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
      await vi.waitFor(() => expect(callCount).toBe(1))

      ttyIn.emit('keypress', 's', { name: 's' })
      await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('设置服务地址'))

      for (const ch of 'https://kioku.example.com') {
        ttyIn.emit('keypress', ch, { name: ch })
      }
      ttyIn.emit('keypress', '\r', { name: 'return' })

      // 首次初始化的慢速 defaultServerUrl 在用户确认新地址后才返回 null，不应覆盖新地址
      resolveSlowUrl(null)

      await vi.waitFor(() =>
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
    expect(shortcutLine.indexOf('[s] 配置服务')).toBeLessThan(shortcutLine.indexOf('[d] 诊断'))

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
      await vi.waitFor(() => {
        const text = stripAnsi(writes.join(''))
        expect(text).toContain('首次使用 Kioku')
        expect(text).toContain('检测到环境变量 KIOKU_URL')
      })

      // 按 Esc 跳过引导，进入主面板并展示置顶提醒
      const beforeEsc = writes.length
      ttyIn.emit('keypress', '', { name: 'escape' })
      await vi.waitFor(() => {
        const after = stripAnsi(writes.slice(beforeEsc).join(''))
        expect(after).toContain('服务与权限')
        expect(after).not.toContain('首次使用 Kioku')
      })
      expect(stripAnsi(writes.join(''))).toContain('尚未配置服务地址')

      // 按 r 刷新不会再次自动弹出引导
      const beforeRefresh = writes.length
      ttyIn.emit('keypress', 'r', { name: 'r' })
      await flush()
      await vi.waitFor(() =>
        expect(stripAnsi(writes.slice(beforeRefresh).join(''))).not.toContain('首次使用 Kioku'),
      )

      // 在未接入客户端上按 Enter 直接唤起引导弹窗，再按回车选第一项进入地址输入并保存
      const beforeEnter = writes.length
      ttyIn.emit('keypress', '\r', { name: 'return' })
      await vi.waitFor(() => {
        const after = stripAnsi(writes.slice(beforeEnter).join(''))
        expect(after).toContain('首次使用 Kioku')
        expect(after).toContain('配置服务端后即可接入 Codex')
      })

      ttyIn.emit('keypress', '\r', { name: 'return' })
      await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('设置服务地址'))

      for (const ch of 'https://kioku.example.com') {
        ttyIn.emit('keypress', ch, { name: ch })
      }
      ttyIn.emit('keypress', '\r', { name: 'return' })

      await vi.waitFor(() =>
        expect(stripAnsi(writes.join(''))).toContain(
          '已切换到 https://kioku.example.com，按 [Enter] 接入当前客户端或按 [a] 批量接入',
        ),
      )

      // 若服务端待初始化，切换后提示按 [o] 初始化管理员
      needsSetup = true
      const beforeNeedsSetup = writes.length
      ttyIn.emit('keypress', 's', { name: 's' })
      await vi.waitFor(() =>
        expect(stripAnsi(writes.slice(beforeNeedsSetup).join(''))).toContain('设置服务地址'),
      )
      ttyIn.emit('keypress', '\r', { name: 'return' })
      await vi.waitFor(() =>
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
      await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('首次使用 Kioku'))
      ttyIn.emit('keypress', 'l', { name: 'l' })
      await vi.waitFor(() =>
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
      await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('首次使用 Kioku'))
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
      await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('配置文件损坏'))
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

      await vi.waitFor(() => expect(writes.length).toBeGreaterThan(0))
      ttyIn.emit('keypress', '\r', { name: 'return' })
      ttyIn.emit('keypress', 'c', { name: 'c' })
      await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('正在读取配置，请稍候'))
      expect(stripAnsi(writes.join(''))).not.toContain('首次使用 Kioku')

      resolveUrl('https://kioku.example.com')
      await vi.waitFor(() => expect(stripAnsi(writes.join(''))).toContain('kioku.example.com'))
      expect(stripAnsi(writes.join(''))).not.toContain('首次使用 Kioku')

      // 批量接入多选框对带内置 CLI 的编辑器扩展标明「编辑器扩展（内置 CLI）」
      ttyIn.emit('keypress', 'a', { name: 'a' })
      await vi.waitFor(() => {
        const text = stripAnsi(writes.join(''))
        expect(text).toContain('批量接入客户端')
        expect(text).toContain('编辑器扩展（内置 CLI）')
      })
      ttyIn.emit('keypress', '\x1b', { name: 'escape' })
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
      await vi.waitFor(() => {
        const text = stripAnsi(writes.join(''))
        expect(text).toContain('首次使用 Kioku')
        expect(text).toContain('切换语言 / Language')
        expect(text).toContain('[L] 语言')
      })

      // 按大写 L 弹出语言选择弹窗，绝不误触本机 Docker 流程
      const beforeShiftL = writes.length
      ttyIn.emit('keypress', 'L', { name: 'l', shift: true })
      await vi.waitFor(() =>
        expect(stripAnsi(writes.slice(beforeShiftL).join(''))).toContain('选择显示语言'),
      )
      expect(localHealthy).not.toHaveBeenCalled()
      expect(localHasCompose).not.toHaveBeenCalled()

      // 在语言弹窗按 Esc 取消，平滑退回引导卡且不写 config.json
      const beforeCancelLang = writes.length
      ttyIn.emit('keypress', '\x1b', { name: 'escape' })
      await vi.waitFor(() => {
        const text = stripAnsi(writes.slice(beforeCancelLang).join(''))
        expect(text).toContain('首次使用 Kioku')
        expect(text).toContain('填写已有服务地址')
      })
      expect(readLocalePreferenceSync(env)).toBeNull()

      // 再按大写 L 切换到 English（初始在 auto 索引 3，上移一次到 English 索引 2）
      const beforeOpenLang = writes.length
      ttyIn.emit('keypress', 'L', { name: 'l', shift: true })
      await vi.waitFor(() =>
        expect(stripAnsi(writes.slice(beforeOpenLang).join(''))).toContain('选择显示语言'),
      )
      ttyIn.emit('keypress', '', { name: 'up' })
      const beforeSwitchEn = writes.length
      ttyIn.emit('keypress', '\r', { name: 'return' })
      await vi.waitFor(() => {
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
      await vi.waitFor(() => {
        const text = stripAnsi(writes.slice(beforeSkip).join(''))
        expect(text).toContain('Server & Access')
        expect(text).toContain('Local Environment')
        expect(text).not.toContain('Welcome to Kioku')
      })
      const beforeFullRedraw = writes.length
      out.emit('resize')
      await vi.waitFor(() => {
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
      await vi.waitFor(() => {
        const text = stripAnsi(writes.slice(beforeClientOnboard).join(''))
        expect(text).toContain('Welcome to Kioku')
        expect(text).toContain('Set a server URL to connect Codex:')
      })

      // 方向键下移两次（server -> local -> language）按 Enter 打开语言弹窗
      const beforeArrowLang = writes.length
      ttyIn.emit('keypress', '', { name: 'down' })
      ttyIn.emit('keypress', '', { name: 'down' })
      ttyIn.emit('keypress', '\r', { name: 'return' })
      await vi.waitFor(() =>
        expect(stripAnsi(writes.slice(beforeArrowLang).join(''))).toContain(
          'Choose display language',
        ),
      )

      // 当前选中为 en（索引 2），上移两次到 简体中文（索引 0）并确认
      ttyIn.emit('keypress', '', { name: 'up' })
      ttyIn.emit('keypress', '', { name: 'up' })
      const beforeSwitchZh = writes.length
      ttyIn.emit('keypress', '\r', { name: 'return' })
      await vi.waitFor(() => {
        const text = stripAnsi(writes.slice(beforeSwitchZh).join(''))
        expect(text).toContain('首次使用 Kioku')
        expect(text).toContain('配置服务端后即可接入 Codex')
        expect(text).toContain('检测到环境变量 KIOKU_URL，Kioku 使用 KIOKU_SERVER_URL')
      })
      expect(readLocalePreferenceSync(env)).toBe('zh-CN')

      // 在原地引导卡直接按 s 进入服务地址配置并保存
      const beforeServer = writes.length
      ttyIn.emit('keypress', 's', { name: 's' })
      await vi.waitFor(() =>
        expect(stripAnsi(writes.slice(beforeServer).join(''))).toContain('设置服务地址'),
      )
      for (const ch of 'https://kioku.example.com') {
        ttyIn.emit('keypress', ch, { name: ch })
      }
      ttyIn.emit('keypress', '\r', { name: 'return' })
      await vi.waitFor(() =>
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
})
