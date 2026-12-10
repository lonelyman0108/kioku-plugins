// kioku setup 与 kioku doctor 认得的平台：命令行位置、配置目录、状态读取、接入与巡检。

import { agyHome, inspectAgy, preflightAgy, setupAgy, statusAgy } from './agy.ts'
import {
  claudeHome,
  inspectClaudeCode,
  preflightClaudeCode,
  setupClaudeCode,
  statusClaudeCode,
} from './claudeCode.ts'
import { codexHome, inspectCodex, preflightCodex, setupCodex, statusCodex } from './codex.ts'
import { readProfile } from './core.ts'
import { dshHome, inspectDsh, setupDsh, statusDsh } from './dsh.ts'
import { geminiHome, inspectGemini, preflightGemini, setupGemini, statusGemini } from './gemini.ts'
import {
  hermesHome,
  inspectHermes,
  preflightHermes,
  readHermesConfig,
  setupHermes,
  statusHermes,
} from './hermes.ts'
import { getLocale, t, tFor, type Locale } from './i18n/index.ts'
import { inspectOmp, ompHome, setupOmp, statusOmp } from './omp.ts'
import { inspectOpenclaw, openclawHome, setupOpenclaw, statusOpenclaw } from './openclaw.ts'
import {
  inspectOpenCode,
  opencodeHome,
  preflightOpenCode,
  setupOpenCode,
  statusOpenCode,
} from './opencode.ts'
import { inspectPi, piHome, setupPi, statusPi } from './pi.ts'
import type { Env, InstallGuide, PlatformDescriptor } from './types.ts'
import { inspectZcode, setupZcode, statusZcode, zcodeHome } from './zcode.ts'

const claudeCode: PlatformDescriptor = {
  name: 'Claude Code',
  runtimeFamily: 'claudecode',
  command: () => 'claude',
  home: claudeHome,
  status: statusClaudeCode,
  install: {
    where: t('common.platforms.claudeCode.where', undefined, 'zh-CN'),
    commands: ['/plugin install kioku --marketplace lonelyman0108/kioku-plugins'],
    after: t('common.platforms.claudeCode.after', undefined, 'zh-CN'),
  },
  source: 'claude-code',
  detect: (env: Env) => env.CLAUDECODE === '1',
  readConfig: (env: Env) => readProfile('claude-code', env),
  preflight: preflightClaudeCode,
  setup: setupClaudeCode,
  inspect: inspectClaudeCode,
}

const codex: PlatformDescriptor = {
  name: 'Codex',
  runtimeFamily: 'codex',
  command: () => 'codex',
  home: codexHome,
  status: statusCodex,
  install: {
    commands: [
      'codex plugin marketplace add lonelyman0108/kioku-plugins',
      'codex plugin add kioku@kioku',
    ],
    after: t('common.platforms.codex.after', undefined, 'zh-CN'),
  },
  detect: (env: Env) => Boolean(env.CODEX_THREAD_ID),
  readConfig: (env: Env) => readProfile('codex', env),
  setup: setupCodex,
  preflight: preflightCodex,
  inspect: inspectCodex,
}

const pi: PlatformDescriptor = {
  name: 'pi',
  runtimeFamily: 'pi',
  command: () => 'pi',
  home: piHome,
  status: statusPi,
  install: {
    commands: ['pi install git:github.com/lonelyman0108/kioku-plugins'],
    after: t('common.platforms.pi.after', undefined, 'zh-CN'),
  },
  detect: () => false,
  readConfig: (env: Env) => readProfile('pi', env),
  setup: setupPi,
  inspect: inspectPi,
}

const omp: PlatformDescriptor = {
  name: 'Oh My Pi',
  runtimeFamily: 'omp',
  command: (env: Env) => env.KIOKU_OMP_BIN || 'omp',
  home: ompHome,
  status: statusOmp,
  install: {
    commands: ['kioku connect omp'],
    after: t('common.platforms.omp.after', undefined, 'zh-CN'),
  },
  detect: () => false,
  readConfig: (env: Env) => readProfile('omp', env),
  setup: setupOmp,
  inspect: inspectOmp,
}

const hermes: PlatformDescriptor = {
  name: 'Hermes',
  runtimeFamily: 'hermes',
  command: (env: Env) => env.KIOKU_HERMES_BIN || 'hermes',
  home: hermesHome,
  status: statusHermes,
  install: {
    commands: ['hermes plugins install lonelyman0108/kioku-plugins/plugins/hermes --enable'],
    after: t('common.platforms.hermes.after', undefined, 'zh-CN'),
  },
  source: 'hermes',
  detect: () => false,
  readConfig: readHermesConfig,
  setup: setupHermes,
  preflight: preflightHermes,
  inspect: inspectHermes,
}

const openclaw: PlatformDescriptor = {
  name: 'OpenClaw',
  runtimeFamily: 'openclaw',
  command: (env: Env) => env.KIOKU_OPENCLAW_BIN || 'openclaw',
  home: openclawHome,
  status: statusOpenclaw,
  install: {
    commands: ['openclaw plugins install npm:@kioku-memory/openclaw', 'openclaw gateway restart'],
    after: t('common.platforms.openclaw.after', undefined, 'zh-CN'),
  },
  source: 'openclaw',
  detect: () => false,
  readConfig: (env: Env) => readProfile('openclaw', env),
  setup: setupOpenclaw,
  inspect: inspectOpenclaw,
}

const dsh: PlatformDescriptor = {
  name: 'DeepSeek Harness',
  runtimeFamily: 'dsh',
  command: () => 'dsh',
  home: dshHome,
  status: statusDsh,
  install: {
    commands: ['dsh plugin --profile <profile> add github:lonelyman0108/kioku-plugins'],
    after: t('common.platforms.dsh.after', undefined, 'zh-CN'),
  },
  detect: () => false,
  readConfig: (env: Env) => readProfile('dsh', env),
  setup: setupDsh,
  inspect: inspectDsh,
}

const opencode: PlatformDescriptor = {
  name: 'OpenCode',
  runtimeFamily: 'opencode',
  command: () => 'opencode',
  home: opencodeHome,
  status: statusOpenCode,
  install: {
    commands: ['opencode'],
    after: t('common.platforms.opencode.after', undefined, 'zh-CN'),
  },
  detect: (env: Env) => Boolean(env.OPENCODE),
  readConfig: (env: Env) => readProfile('opencode', env),
  preflight: preflightOpenCode,
  setup: setupOpenCode,
  inspect: inspectOpenCode,
}

const gemini: PlatformDescriptor = {
  name: 'Gemini CLI',
  runtimeFamily: 'gemini',
  command: () => 'gemini',
  home: geminiHome,
  status: statusGemini,
  install: {
    commands: [
      'git clone https://github.com/lonelyman0108/kioku-plugins',
      'gemini extensions link kioku-plugins/plugins/gemini',
    ],
    after: t('common.platforms.gemini.after', undefined, 'zh-CN'),
  },
  detect: (env: Env) => Boolean(env.GEMINI_CLI),
  readConfig: (env: Env) => readProfile('gemini', env),
  preflight: preflightGemini,
  setup: setupGemini,
  inspect: inspectGemini,
}

const agy: PlatformDescriptor = {
  name: 'Antigravity',
  runtimeFamily: 'agy',
  command: () => 'agy',
  home: agyHome,
  status: statusAgy,
  install: {
    commands:
      process.platform === 'win32'
        ? [
            'git clone https://github.com/lonelyman0108/kioku-plugins',
            'New-Item -ItemType Directory -Force "$HOME\\.gemini\\config\\plugins" | Out-Null; Copy-Item -Recurse -Force kioku-plugins\\plugins\\agy "$HOME\\.gemini\\config\\plugins\\kioku"',
          ]
        : [
            'git clone https://github.com/lonelyman0108/kioku-plugins',
            'mkdir -p ~/.gemini/config/plugins && cp -r kioku-plugins/plugins/agy ~/.gemini/config/plugins/kioku',
          ],
    after: t('common.platforms.agy.after', undefined, 'zh-CN'),
  },
  detect: (env: Env) => Boolean(env.ANTIGRAVITY_AGENT || env.AGY_SESSION_ID),
  readConfig: (env: Env) => readProfile('agy', env),
  preflight: preflightAgy,
  setup: setupAgy,
  inspect: inspectAgy,
}

const zcode: PlatformDescriptor = {
  name: 'ZCode',
  runtimeFamily: 'zcode',
  command: () => 'zcode',
  home: zcodeHome,
  status: statusZcode,
  install: {
    commands: [
      'git clone https://github.com/lonelyman0108/kioku-plugins',
      'zcode plugins marketplace add ./kioku-plugins/plugins/zcode',
      'zcode plugins install kioku@kioku',
      'zcode plugins enable kioku@kioku',
    ],
    after: t('common.platforms.zcode.after', undefined, 'zh-CN'),
  },
  detect: (env: Env) => Boolean(env.ZCODE_SESSION_ID || env.ZCODE_PLUGIN_ROOT),
  readConfig: (env: Env) => readProfile('zcode', env),
  setup: setupZcode,
  inspect: inspectZcode,
}

export const PLATFORMS: Record<string, PlatformDescriptor> = {
  'claude-code': claudeCode,
  codex,
  pi,
  omp,
  hermes,
  openclaw,
  dsh,
  opencode,
  gemini,
  agy,
  zcode,
}

const INSTALL_GUIDE_KEYS: Record<
  string,
  {
    where?: 'common.platforms.claudeCode.where'
    after:
      | 'common.platforms.claudeCode.after'
      | 'common.platforms.codex.after'
      | 'common.platforms.pi.after'
      | 'common.platforms.omp.after'
      | 'common.platforms.hermes.after'
      | 'common.platforms.openclaw.after'
      | 'common.platforms.dsh.after'
      | 'common.platforms.opencode.after'
      | 'common.platforms.gemini.after'
      | 'common.platforms.agy.after'
      | 'common.platforms.zcode.after'
  }
> = {
  'claude-code': {
    where: 'common.platforms.claudeCode.where',
    after: 'common.platforms.claudeCode.after',
  },
  codex: { after: 'common.platforms.codex.after' },
  pi: { after: 'common.platforms.pi.after' },
  omp: { after: 'common.platforms.omp.after' },
  hermes: { after: 'common.platforms.hermes.after' },
  openclaw: { after: 'common.platforms.openclaw.after' },
  dsh: { after: 'common.platforms.dsh.after' },
  opencode: { after: 'common.platforms.opencode.after' },
  gemini: { after: 'common.platforms.gemini.after' },
  agy: { after: 'common.platforms.agy.after' },
  zcode: { after: 'common.platforms.zcode.after' },
}

export function getPlatformInstallGuide(id: string, locale: Locale = getLocale()): InstallGuide {
  const base = PLATFORMS[id].install
  const keys = INSTALL_GUIDE_KEYS[id]
  if (!keys) return base
  const tr = tFor(locale)
  return {
    ...(keys.where ? { where: tr(keys.where) } : {}),
    commands: [...base.commands],
    after: tr(keys.after),
  }
}

export function platformNames(locale: Locale = getLocale()): string {
  return Object.keys(PLATFORMS).join(tFor(locale)('common.listSeparator'))
}

// 不写平台时按环境变量认；认不出为 null
export function detectPlatform(env: Env): string | null {
  return Object.keys(PLATFORMS).find((id) => PLATFORMS[id].detect(env)) ?? null
}
