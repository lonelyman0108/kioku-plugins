// Client platform adapter and diagnostics copy (English)

import type { adapterMessages as zhCN } from '../zh-CN/adapters.ts'

export const adapterMessages = {
  'adapters.status.connected': 'Connected',
  'adapters.status.notConfigured': 'Not configured',
  'adapters.status.installed': 'Installed',
  'adapters.status.absent': 'Not detected',
  'adapters.hint.setup': 'Run kioku setup {platform} to configure',
  'adapters.hint.connect': 'Run kioku connect {platform} to connect',
} as const satisfies Record<keyof typeof zhCN, string>
