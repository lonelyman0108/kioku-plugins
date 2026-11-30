// Shared CLI copy (English)

import type { commonMessages as zhCN } from '../zh-CN/common.ts'

export const commonMessages = {
  'common.listSeparator': ', ',
  'common.cancelled': 'Operation cancelled',
  'common.yes': 'Yes',
  'common.no': 'No',
  'common.none': 'None',
  'common.unknown': 'Unknown',
  'common.auto': 'Follow system',
  'common.locale.zh-CN': '简体中文',
  'common.locale.zh-TW': '繁體中文',
  'common.locale.en': 'English',
  'common.errorPrefix': 'kioku: {message}',
  'common.subcommandErrorPrefix': 'kioku {name}: {message}',
  'common.unknownSubcommand': 'kioku: unknown subcommand {sub}',
  'common.invalidLocale': 'Unsupported language {value} (choices: auto, zh-CN, zh-TW, en)',
} as const satisfies Record<keyof typeof zhCN, string>
