// CLI subcommand copy (English)

import type { commandMessages as zhCN } from '../zh-CN/commands.ts'

export const commandMessages = {
  'commands.noWizard': 'The interactive wizard requires Node.js 20.12 or later.',
  'commands.lang.usage': `Usage: kioku lang [auto | zh-CN | zh-TW | en]

View or set the display language for Kioku CLI and plugins (saved to config.json).

  kioku lang          Show current language and resolution source
  kioku lang zh-CN    Set display language to Simplified Chinese (简体中文)
  kioku lang zh-TW    Set display language to Traditional Chinese (繁體中文)
  kioku lang en       Set display language to English
  kioku lang auto     Follow system environment automatically
`,
  'commands.lang.current': 'Current language: {name} ({locale})',
  'commands.lang.saved': 'Language preference set to {name} ({value}), saved to {file}',
  'commands.lang.savedAuto':
    'Language preference set to follow system (auto), currently resolved to {name} ({locale}), saved to {file}',
} as const satisfies Record<keyof typeof zhCN, string>
