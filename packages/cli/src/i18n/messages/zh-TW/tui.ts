// 互動式控制台與提示介面文案（繁體中文）

import type { tuiMessages as zhCN } from '../zh-CN/tui.ts'

export const tuiMessages = {
  'tui.languageLabel': '介面語言',
  'tui.languagePrompt': '選擇顯示語言',
  'tui.languageUpdated': '已切換為 {name}',
  'tui.confirmHint': '按 Enter 確認，Esc 返回',
} as const satisfies Record<keyof typeof zhCN, string>
