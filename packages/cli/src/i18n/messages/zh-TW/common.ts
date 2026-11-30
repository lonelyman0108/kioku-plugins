// CLI 公共文案（繁體中文）

import type { commonMessages as zhCN } from '../zh-CN/common.ts'

export const commonMessages = {
  'common.listSeparator': '、',
  'common.cancelled': '操作已取消',
  'common.yes': '是',
  'common.no': '否',
  'common.none': '無',
  'common.unknown': '未知',
  'common.auto': '跟隨系統',
  'common.locale.zh-CN': '简体中文',
  'common.locale.zh-TW': '繁體中文',
  'common.locale.en': 'English',
  'common.errorPrefix': 'kioku：{message}',
  'common.subcommandErrorPrefix': 'kioku {name}：{message}',
  'common.unknownSubcommand': 'kioku：不認識的子命令 {sub}',
  'common.invalidLocale': '不支援的語言 {value}（可選：auto、zh-CN、zh-TW、en）',
} as const satisfies Record<keyof typeof zhCN, string>
