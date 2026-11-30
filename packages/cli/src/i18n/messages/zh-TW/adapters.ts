// 各用戶端平台接入與診斷文案（繁體中文）

import type { adapterMessages as zhCN } from '../zh-CN/adapters.ts'

export const adapterMessages = {
  'adapters.status.connected': '已接入',
  'adapters.status.notConfigured': '尚未設定',
  'adapters.status.installed': '已安裝',
  'adapters.status.absent': '未偵測到',
  'adapters.hint.setup': '執行 kioku setup {platform} 完成設定',
  'adapters.hint.connect': '執行 kioku connect {platform} 完成接入',
} as const satisfies Record<keyof typeof zhCN, string>
