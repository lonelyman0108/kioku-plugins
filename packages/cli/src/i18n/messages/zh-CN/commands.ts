// CLI 子命令文案（简体中文）

export const commandMessages = {
  'commands.noWizard': '交互式的向导需要 Node.js 20.12 以上版本。',
  'commands.lang.usage': `用法：kioku lang [auto | zh-CN | zh-TW | en]

查看或设置 Kioku 命令行与插件的显示语言（保存至 config.json）。

  kioku lang          查看当前语言与配置来源
  kioku lang zh-CN    设为简体中文
  kioku lang zh-TW    设为繁體中文
  kioku lang en       设为 English
  kioku lang auto     恢复跟随系统环境自动检测
`,
  'commands.lang.current': '当前语言：{name}（{locale}）',
  'commands.lang.saved': '已将语言偏好设为 {name}（{value}），保存至 {file}',
  'commands.lang.savedAuto':
    '已将语言偏好设为跟随系统（auto），当前解析为 {name}（{locale}），保存至 {file}',
} as const
