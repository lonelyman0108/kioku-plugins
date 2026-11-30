// CLI 子命令文案（繁體中文）

import type { commandMessages as zhCN } from '../zh-CN/commands.ts'

export const commandMessages = {
  'commands.noWizard': '互動式精靈需要 Node.js 20.12 以上版本。',
  'commands.lang.usage': `用法：kioku lang [auto | zh-CN | zh-TW | en]

檢視或設定 Kioku 命令列與外掛的顯示語言（儲存至 config.json）。

  kioku lang          檢視目前語言與設定來源
  kioku lang zh-CN    設為简体中文
  kioku lang zh-TW    設為繁體中文
  kioku lang en       設為 English
  kioku lang auto     恢復跟隨系統環境自動偵測
`,
  'commands.lang.current': '目前語言：{name}（{locale}）',
  'commands.lang.saved': '已將語言偏好設為 {name}（{value}），儲存至 {file}',
  'commands.lang.savedAuto':
    '已將語言偏好設為跟隨系統（auto），目前解析為 {name}（{locale}），儲存至 {file}',
} as const satisfies Record<keyof typeof zhCN, string>
