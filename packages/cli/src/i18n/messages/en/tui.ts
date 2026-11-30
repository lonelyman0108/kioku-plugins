// Interactive console and prompt UI copy (English)

import type { tuiMessages as zhCN } from '../zh-CN/tui.ts'

export const tuiMessages = {
  'tui.languageLabel': 'Language',
  'tui.languagePrompt': 'Choose display language',
  'tui.languageUpdated': 'Switched to {name}',
  'tui.confirmHint': 'Press Enter to confirm, Esc to go back',
} as const satisfies Record<keyof typeof zhCN, string>
