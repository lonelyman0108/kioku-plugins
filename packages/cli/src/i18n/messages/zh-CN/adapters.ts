// 各客户端平台接入与诊断文案（简体中文）

export const adapterMessages = {
  'adapters.status.connected': '已接入',
  'adapters.status.notConfigured': '尚未配置',
  'adapters.status.installed': '已安装',
  'adapters.status.absent': '未检测到',
  'adapters.hint.setup': '运行 kioku setup {platform} 完成配置',
  'adapters.hint.connect': '运行 kioku connect {platform} 完成接入',

  'adapters.common.listSeparator': '、',
  'adapters.common.fileNoChange': '{file} 不用改',
  'adapters.common.profileWrite': '{profile}：写入服务地址与访问密钥（只给本人读写）',
  'adapters.common.profileDelete': '{profile}：删掉',
  'adapters.common.profileDeleted': '已删掉 {profile}',
  'adapters.common.profileAlreadyAbsent': '{profile} 本来就没有',
  'adapters.common.dryRunNoWrite': '没有写入（--dry-run）',
  'adapters.common.backupCreated': '原配置已备份到 {file}.kioku-backup',
  'adapters.common.settingsBackupCreated': '原来的设置备份在 {file}.kioku-backup',
  'adapters.common.settingsBackupKept': '{file}.kioku-backup 已有更早的备份，没有覆盖',
  'adapters.common.credentialsWritten': '地址与访问密钥已经写下。',
  'adapters.common.unset': '（未设置）',
  'adapters.common.unrecognized': '（认不出的写法）',
  'adapters.common.kvChange': '  {key}：{before} → {after}',
  'adapters.common.mcpServersNotObject': '{file} 里的 mcpServers 不是对象，没有改动它',

  'adapters.agy.removeMcp': '{file}：去掉 mcpServers.kioku',
  'adapters.agy.removeLegacyMcp': '{file}：去掉旧版残留的 mcpServers.kioku',
  'adapters.agy.uninstallHint': '若需卸载插件目录：移除 {dir}（或运行 kioku disconnect agy）',
  'adapters.agy.configureMcp': '{file}：配置 mcpServers.kioku',
  'adapters.agy.setupDone': 'Antigravity 已配好，新开会话生效。',
  'adapters.agy.installPluginHint': '接下来安装插件以启用生命周期钩子：{cmd}',
  'adapters.agy.inspect.missingProfile':
    '没有 kioku setup agy 写下的地址与访问密钥，插件钩子不会生效：运行 kioku setup agy',
  'adapters.agy.inspect.missingMcp': '{file} 里没有 mcpServers.kioku：运行 kioku setup agy',
  'adapters.agy.inspect.missingMcpUrl':
    '{file} 里的 mcpServers.kioku 缺少 url：运行 kioku setup agy',
  'adapters.agy.inspect.mcpMismatch':
    '{file} 里的 mcpServers.kioku 与当前地址或访问密钥不一致：运行 kioku setup agy',
  'adapters.agy.inspect.mcpOk': '{file} 里的 mcpServers.kioku 已配好',
  'adapters.agy.inspect.legacyMcp':
    '旧版 Antigravity 配置 {legacyFile} 里残留了 mcpServers.kioku：如已迁至 {file}，建议清理该旧条目（断开接入时会自动移除）',
  'adapters.agy.inspect.pluginMissing': 'Antigravity 未安装 kioku 插件：将 {src} 放到 {dst}',
  'adapters.agy.inspect.pluginOk': 'Antigravity 已安装 kioku 插件',
  'adapters.agy.inspect.pluginDisabled':
    'Antigravity 的 kioku 插件在 {file} 中处于禁用状态：运行 kioku upgrade agy，或在桌面端设置 / agy plugin enable kioku 重新启用',
  'adapters.agy.t3SyncPlan': '将同步 kioku 插件链接到 {count} 个 T3 Code 的 Antigravity 配置目录',
  'adapters.agy.t3Synced': '已同步 kioku 插件链接到 {count} 个 T3 Code 的 Antigravity 配置目录',
  'adapters.agy.inspect.t3SyncOk': 'T3 Code 的 Antigravity 配置目录已同步 kioku 插件（{count} 个）',
  'adapters.agy.inspect.t3SyncMissing':
    '检测到 {count} 个 T3 Code 的 Antigravity 配置目录尚未同步 kioku 插件：运行 kioku setup agy 或 kioku upgrade agy',
  'adapters.agy.inspect.t3SyncWinNote':
    '检测到 {count} 个 T3 Code 的 Antigravity 隔离配置目录；Windows 上 Antigravity 会忽略目录联接，插件需等待 T3 Code 上游支持或手动同步',
  'adapters.agy.inspect.noBuiltinMemory': 'Antigravity 没有自带的长期记忆要停用',

  'adapters.claude.memoryName': '自动记忆（auto memory）',
  'adapters.claude.disabledByEnv': '环境变量 CLAUDE_CODE_DISABLE_AUTO_MEMORY',
  'adapters.claude.disabledByUserSettings': '用户设置',
  'adapters.claude.enabledByProject': '项目的 {name} ',
  'adapters.claude.undoAlreadyEnabled':
    'Claude Code 的自动记忆（auto memory）已启用，{file} 不用改',
  'adapters.claude.undoEnabled': 'Claude Code 的自动记忆（auto memory）已启用，新开会话生效',
  'adapters.claude.uninstallHint': '插件要另外在会话里卸载：/plugin uninstall kioku@kioku',
  'adapters.claude.undoStillDisabledBy': '注意：{source}仍然停用着它',
  'adapters.claude.alreadyDisabled': 'Claude Code 的自动记忆（auto memory）已停用，{file} 不用改',
  'adapters.claude.reenabledNotice': '注意：{source}又启用了它，要在那里一起改',
  'adapters.claude.disabledDone': 'Claude Code 的自动记忆（auto memory）已停用，新开会话生效',
  'adapters.claude.setupDone': 'Claude Code 已配好，新开会话生效。',
  'adapters.claude.installPluginHint':
    '接下来在 Claude Code 里装插件：/plugin install kioku --marketplace {marketplace}',
  'adapters.claude.inspect.pluginOk': 'Claude Code 的 kioku 插件已启用',
  'adapters.claude.inspect.pluginMissing':
    '用户设置里没有启用 Claude Code 的 kioku 插件：在 Claude Code 里用 /plugin 安装并启用 kioku',
  'adapters.claude.inspect.memoryReenabled':
    'Claude Code 的自动记忆（auto memory）在{disabledBy}里停用了，{enabledBy}又启用了它：要在那里一起改',
  'adapters.claude.inspect.memoryDisabled':
    'Claude Code 的自动记忆（auto memory）已停用（{source}）',
  'adapters.claude.inspect.memoryStillOn':
    'Claude Code 的自动记忆（auto memory）还开着，会和 Kioku 各记一份：运行 kioku setup claude-code 停用它',

  'adapters.codex.nextSteps': `接下来在 Codex 这一边：
  1. {cmd} plugin marketplace add {marketplace}
  2. {cmd} plugin add kioku@kioku
  3. 打开 Codex，在 /hooks（桌面端在 Settings > Hooks）里信任 kioku 的三个钩子（没信任过的钩子不会运行）
`,
  'adapters.codex.undoNoMcp': '{file} 里没有 Kioku 的 MCP 服务，不用改',
  'adapters.codex.undoRemoveMcp': '{file}\n  {server}：去掉',
  'adapters.codex.undoUnsupported':
    '{file} 里还有用别的写法定义的 kioku 服务，没有改动它，要手动去掉',
  'adapters.codex.undoMemoriesNote':
    'Codex 自带的 Memories 没有重新打开：要用的话运行 {cmd} features enable memories',
  'adapters.codex.undoUninstallHint':
    '插件要另外卸载：{cmd} plugin remove kioku@kioku（重启 Codex 或桌面端后生效）',
  'adapters.codex.unsupportedConfig':
    '{file} 里已经用行内表或带点的键定义了 kioku 这个 MCP 服务，没有改动它：删掉那个定义后重新运行',
  'adapters.codex.rotateKeyChange': '  {server}：换访问密钥',
  'adapters.codex.featuresUnknownWarn':
    '! {file} 里 features 的写法认不出来，没有核对 Memories：运行 {cmd} features disable memories 关掉它',
  'adapters.codex.setupDone': 'Codex 已配好，重启 Codex（或新开会话）生效。',
  'adapters.codex.inspect.missingProfile':
    '没有 kioku setup codex 写下的地址与访问密钥，钩子不会生效：运行 kioku setup codex',
  'adapters.codex.inspect.unsupportedMcp':
    '{file} 里的 kioku 服务用了行内表或带点的键，没有核对它：改成 kioku setup codex 的写法',
  'adapters.codex.inspect.missingMcp':
    '{file} 里没有 Kioku 的 MCP 服务，读写记忆的工具不可用：运行 kioku setup codex',
  'adapters.codex.inspect.mcpMismatch':
    '{file} 里 Kioku 的 MCP 服务和钩子用的地址或访问密钥对不上：重新运行 kioku setup codex',
  'adapters.codex.inspect.mcpOk': 'Codex 里配了 Kioku 的 MCP 服务',
  'adapters.codex.inspect.pluginOk': 'Codex 的 kioku 插件已启用',
  'adapters.codex.inspect.pluginMissing':
    'Codex 的 kioku 插件没有启用：{cmd} plugin marketplace add {marketplace}，再 {cmd} plugin add kioku@kioku',
  'adapters.codex.inspect.hooksTrustNote':
    '钩子要在 Codex 的 /hooks（桌面端在 Settings > Hooks）里信任过才会运行，这里无法检测',
  'adapters.codex.inspect.featuresUnknown':
    '{file} 里 features 的写法认不出来，没有核对 Memories：用 {cmd} features list 看它开没开',
  'adapters.codex.inspect.memoriesOn':
    'Codex 自带的 Memories 开着，会和 Kioku 各记一份：运行 kioku setup codex 关掉它',
  'adapters.codex.inspect.memoriesOff': 'Codex 自带的 Memories 没有启用',

  'adapters.dsh.undoUninstallProfile': '插件要另外卸载：dsh plugin --profile {name} remove {pkg}',
  'adapters.dsh.undoQuitDesktop': '卸载 desktop profile 前请先退出 DeepSeek Harness 桌面端。',
  'adapters.dsh.undoUninstallGeneric':
    '插件要另外卸载：dsh plugin --profile <profile> remove {pkg}',
  'adapters.dsh.setupDone':
    'DeepSeek Harness 已配好，重启 dsh 后生效（读写记忆的工具在启动时连上）。',
  'adapters.dsh.installedProfiles': '装了插件的 profile：{profiles}',
  'adapters.dsh.installPluginHint':
    '接下来给要用的 profile 装上插件（桌面端用 desktop，CLI 用 web、tui 等各装一次）：{cmd}',
  'adapters.dsh.inspect.missingProfile':
    '没有 kioku setup dsh 写下的地址与访问密钥，插件不会生效：运行 kioku setup dsh',
  'adapters.dsh.inspect.installedProfiles': '装了 kioku 插件的 profile：{profiles}',
  'adapters.dsh.inspect.desktopMissing':
    'DeepSeek Harness 桌面端使用的 desktop profile 尚未安装 kioku 插件：先退出桌面端后运行 dsh plugin --profile desktop add {source}',
  'adapters.dsh.inspect.noneInstalledWithDesktop':
    '没有哪个 profile 装了 kioku 的插件：dsh plugin --profile desktop add {source}（CLI 另对 web、tui 等各装一次）',
  'adapters.dsh.inspect.noneInstalled': '没有哪个 profile 装了 kioku 的插件：{cmd}',
  'adapters.dsh.inspect.profileScopeNote': '插件按 profile 装：没装的 profile 里没有长期记忆',
  'adapters.dsh.inspect.noBuiltinMemory': 'DeepSeek Harness 没有自带的长期记忆要停用',

  'adapters.gemini.excludeToolsNotArray': '{file} 里的 excludeTools 不是数组，没有改动它',
  'adapters.gemini.undoUpdateSettings': '{file}：去掉 mcpServers.kioku，恢复 save_memory',
  'adapters.gemini.undoUninstallHint': '扩展要另外卸载：gemini extensions uninstall kioku',
  'adapters.gemini.undoCleanedCache': '已清理托管的 Gemini CLI 扩展缓存目录 {dir}',
  'adapters.gemini.configureSettings': '{file}：配置 mcpServers.kioku，停用自带 save_memory',
  'adapters.gemini.setupDone': 'Gemini CLI 已配好，重启 Gemini CLI 后生效。',
  'adapters.gemini.installExtensionHint':
    '接下来链接扩展以启用生命周期钩子：gemini extensions link {dir}',
  'adapters.gemini.inspect.missingProfile':
    '没有 kioku setup gemini 写下的地址与访问密钥，扩展钩子不会生效：运行 kioku setup gemini',
  'adapters.gemini.inspect.missingMcp': '{file} 里没有 mcpServers.kioku：运行 kioku setup gemini',
  'adapters.gemini.inspect.missingMcpHttpUrl':
    '{file} 里的 mcpServers.kioku 缺少 httpUrl：运行 kioku setup gemini',
  'adapters.gemini.inspect.mcpMismatch':
    '{file} 里的 mcpServers.kioku 与当前地址或访问密钥不一致：运行 kioku setup gemini',
  'adapters.gemini.inspect.mcpOk': '{file} 里的 mcpServers.kioku 已配好',
  'adapters.gemini.inspect.saveMemoryOff': 'Gemini CLI 自带的 save_memory 已停用（excludeTools）',
  'adapters.gemini.inspect.saveMemoryOn':
    'Gemini CLI 自带的 save_memory 还开着：运行 kioku setup gemini 停用它',
  'adapters.gemini.inspect.extensionOk': 'Gemini CLI 已安装 kioku 扩展',
  'adapters.gemini.inspect.extensionMissing':
    'Gemini CLI 未安装 kioku 扩展：运行 gemini extensions link {dir}',

  'adapters.hermes.commandFailed': 'hermes {args} 没有成功',
  'adapters.hermes.manualNoBin': '没有找到 hermes 命令，这几项要自己运行：',
  'adapters.hermes.manualFailed':
    'Hermes 的配置没有改成（它的命令失败了，或者这份安装的配置是托管的），这几项要自己处理：',
  'adapters.hermes.manualDesktopHint':
    '（如仅安装 Hermes 桌面端，可在桌面端设置中调整，或编辑 ~/.hermes/config.yaml 的 memory 段）',
  'adapters.hermes.undoRemoveEnvKeys': '{file}\n  {urlKey}、{apiKey}：去掉',
  'adapters.hermes.configSectionHeader': 'Hermes 的配置',
  'adapters.hermes.builtinPlaceholder': '（内置的）',
  'adapters.hermes.undoNoBin': '没有找到 hermes 命令，Hermes 的配置没有动',
  'adapters.hermes.undoOtherProvider': 'Hermes 现在选的记忆提供方不是 kioku，它的配置没有动',
  'adapters.hermes.undoRestored':
    'Hermes 改回用内置的记忆（两个开关都打开了；之前自己关过的要再关一次）。',
  'adapters.hermes.undoUninstallHint': '记忆提供方要另外卸载：hermes plugins remove kioku',
  'adapters.hermes.homeMissing':
    '没有找到 Hermes 的目录 {home}：先装好并运行一次 Hermes，或者用 HERMES_HOME 指明',
  'adapters.hermes.writeEnvKeys': '{file}\n  {urlKey}、{apiKey}：写入',
  'adapters.hermes.setupDone':
    'Hermes 已配好，新开会话生效。内置的 MEMORY.md、USER.md 不再读写，文件还在。',
  'adapters.hermes.installProviderHint':
    '接下来装上记忆提供方：hermes plugins install {source} --enable',
  'adapters.hermes.inspect.missingConfig':
    '{file} 里没有 Kioku 的地址与访问密钥，记忆提供方不会生效：运行 kioku setup hermes',
  'adapters.hermes.inspect.providerInstalled': 'Hermes 里装了 kioku 的记忆提供方',
  'adapters.hermes.inspect.providerMissing':
    'Hermes 里没有装 kioku 的记忆提供方：hermes plugins install {source} --enable',
  'adapters.hermes.inspect.noBin':
    '没有找到 hermes 命令，无法查看它的配置：用 hermes memory status 看',
  'adapters.hermes.inspect.noBinReadonly':
    '没有找到 hermes 命令，以下状态从 {file} 只读解析（也可在 Hermes 桌面端设置中调整）',
  'adapters.hermes.inspect.providerSelected': 'Hermes 选的记忆提供方是 kioku',
  'adapters.hermes.inspect.providerNotSelectedDisk':
    'Hermes 现在选的记忆提供方不是 kioku：运行 kioku setup hermes，或在桌面端设置 / config.yaml 调整',
  'adapters.hermes.inspect.builtinOnDisk':
    'Hermes 内置的 {files} 还开着，会和 Kioku 各记一份：运行 kioku setup hermes，或在 config.yaml 关掉',
  'adapters.hermes.inspect.builtinOff': 'Hermes 内置的记忆文件已停用',
  'adapters.hermes.inspect.localOnlyNote':
    '只在本机的会话里生效；消息网关来的会话里不注入、不上报、不给工具',
  'adapters.hermes.inspect.configReadFailed':
    'Hermes 的配置没有读出来（hermes config get 失败了）：用 hermes memory status 看',
  'adapters.hermes.inspect.providerNotSelected':
    'Hermes 现在选的记忆提供方不是 kioku：运行 kioku setup hermes',
  'adapters.hermes.inspect.builtinOn':
    'Hermes 内置的 {files} 还开着，会和 Kioku 各记一份：运行 kioku setup hermes 关掉',

  'adapters.openclaw.commandFailed': 'openclaw {args} 没有成功',
  'adapters.openclaw.manualNoBin': '没有找到 openclaw 命令，这几项要自己运行：',
  'adapters.openclaw.manualFailed': 'OpenClaw 的配置没有改成，这几项要自己运行：',
  'adapters.openclaw.manualDesktopHint':
    '（如仅安装 OpenClaw 桌面端，请安装 openclaw 命令行或在桌面端设置中完成配置并重启网关）',
  'adapters.openclaw.undoNoBin': '没有找到 openclaw 命令，OpenClaw 的配置没有动',
  'adapters.openclaw.undoConfigHeader': 'OpenClaw 的配置\n  {access}：去掉',
  'adapters.openclaw.undoSlotUnknown': '  {slot}：没有查出来现在选的是什么',
  'adapters.openclaw.undoSlotOther': '  {slot}：现在选的不是 kioku，不动',
  'adapters.openclaw.undoAccessUnsetFailed':
    'OpenClaw 里允许插件读对话的那一项没有去掉，要自己运行：\n  openclaw config unset {access}',
  'adapters.openclaw.undoRestored': 'OpenClaw 改回用自带的记忆，重启网关生效。',
  'adapters.openclaw.undoSlotCheckFailed':
    'OpenClaw 的记忆槽位没有查出来（openclaw plugins inspect 失败了）：用 openclaw config get {slot} 看，还是 kioku 的话运行\n  openclaw config set {slot} {builtin}',
  'adapters.openclaw.undoUninstallHint': '插件要另外卸载：openclaw plugins uninstall {plugin}',
  'adapters.openclaw.setupConfigPlan':
    'OpenClaw 的配置\n  {access} → true\n  {slot} → {plugin}（装上插件之后）',
  'adapters.openclaw.setupDone': 'OpenClaw 已配好，重启网关（openclaw gateway restart）后生效。',
  'adapters.openclaw.setupInspectFailed':
    '插件装了没有、记忆槽位选的是什么没有查出来（openclaw plugins inspect 失败了）：用 kioku doctor openclaw 再看一次',
  'adapters.openclaw.installPluginHint': '接下来装上插件：openclaw plugins install {source}',
  'adapters.openclaw.rerunSetupAfterInstall': '装好之后再运行一次 kioku setup openclaw。',
  'adapters.openclaw.localOnlySummary':
    '只在本机入口的对话里生效；外部渠道来的消息里没有长期记忆（自带的记忆工具也随槽位停用）。',
  'adapters.openclaw.inspect.missingProfile':
    '没有 kioku setup openclaw 写下的地址与访问密钥，插件不会生效：运行 kioku setup openclaw',
  'adapters.openclaw.inspect.noBin':
    '没有找到 openclaw 命令，无法查看它的配置：用 openclaw plugins inspect kioku 看',
  'adapters.openclaw.inspect.noBinReadonly':
    '没有找到 openclaw 命令，以下状态从 {file} 与扩展目录只读推断（OpenClaw 桌面端需配合 openclaw 命令行或设置界面完成安装与修改）',
  'adapters.openclaw.inspect.pluginMissing':
    'OpenClaw 里没有装 kioku 的插件：openclaw plugins install {source}',
  'adapters.openclaw.inspect.pluginOk': 'OpenClaw 里装了 kioku 的插件',
  'adapters.openclaw.inspect.pluginDisabledDisk':
    'OpenClaw 里的 kioku 插件处于禁用状态：在桌面端或用 openclaw plugins enable kioku 启用',
  'adapters.openclaw.inspect.slotOk': 'OpenClaw 的记忆槽位选的是 kioku，自带的记忆工具已停用',
  'adapters.openclaw.inspect.slotOther':
    'OpenClaw 的记忆槽位选的不是 kioku：运行 kioku setup openclaw',
  'adapters.openclaw.inspect.accessOk': 'OpenClaw 允许 kioku 读对话（召回与会话摘要要用）',
  'adapters.openclaw.inspect.accessMissing':
    'OpenClaw 没有允许 kioku 读对话，召回与会话摘要不会生效：运行 kioku setup openclaw',
  'adapters.openclaw.inspect.localOnlyNote':
    '只在本机入口的对话里生效；外部渠道来的消息里不注入、不上报、不给工具',
  'adapters.openclaw.inspect.memoryMdNote':
    '工作区里的 MEMORY.md 有内容时 OpenClaw 仍会放进提示：用 kioku import --from openclaw 迁走后清空它',
  'adapters.openclaw.inspect.pluginCheckFailed':
    'OpenClaw 里的插件状态没有查出来（openclaw plugins inspect 失败了）：用 openclaw plugins inspect kioku 看',
  'adapters.openclaw.inspect.pluginNotLoaded':
    'OpenClaw 里的 kioku 插件没有启用或没有加载成功：用 openclaw plugins inspect kioku 看原因',
  'adapters.openclaw.inspect.accessCheckFailed':
    'OpenClaw 允不允许 kioku 读对话没有查出来（openclaw config get 失败了）',

  'adapters.opencode.pluginNotArray': '{file} 里的 plugin 不是数组，没有改动它',
  'adapters.opencode.undoRemovePlugin': '{file}：从 plugin 中移除 {plugin}',
  'adapters.opencode.undoNoPlugin': '{file} 里没有登记 Kioku 插件，不用改',
  'adapters.opencode.addPlugin': '{file}：在 plugin 中加入 {plugin}',
  'adapters.opencode.setupDone': 'OpenCode 已配好，重启 OpenCode 后生效。',
  'adapters.opencode.inspect.missingProfile':
    '没有 kioku setup opencode 写下的地址与访问密钥，插件不会生效：运行 kioku setup opencode',
  'adapters.opencode.inspect.pluginOk': 'OpenCode 里登记了 kioku 插件',
  'adapters.opencode.inspect.pluginMissing':
    'OpenCode 里没有登记 kioku 插件：运行 kioku setup opencode，或在 opencode.json 中加入 {plugin}',
  'adapters.opencode.inspect.mcpShadowing':
    '{file} 里自己写了 mcp.kioku，它会覆盖插件注册的地址与访问密钥：建议去掉它',
  'adapters.opencode.inspect.noBuiltinMemory': 'OpenCode 没有自带的长期记忆要停用',

  'adapters.pi.undoUninstallHint': '扩展要另外卸载：pi remove {source}',
  'adapters.pi.setupDone': 'pi 已配好，新开会话（或 /reload）生效。',
  'adapters.pi.installExtensionHint': '接下来装上扩展：pi install {source}',
  'adapters.pi.inspect.missingProfile':
    '没有 kioku setup pi 写下的地址与访问密钥，扩展不会生效：运行 kioku setup pi',
  'adapters.pi.inspect.extensionOk': 'pi 里装了 kioku 的扩展',
  'adapters.pi.inspect.extensionMissing': 'pi 里没有装 kioku 的扩展：pi install {source}',
  'adapters.pi.inspect.mcpShadowing':
    '{files} 里有一个叫 kioku 的 MCP 服务，它会盖过扩展注册的那个：去掉它',
  'adapters.pi.inspect.mcpRegistered': 'MCP 服务由扩展在会话开始时注册',
  'adapters.pi.inspect.noBuiltinMemory': 'pi 没有自带的长期记忆要停用',

  'adapters.omp.undoUninstallHint': '若需卸载扩展目录：移除 {dir}（或运行 kioku uninstall omp）',
  'adapters.omp.setupDone': 'Oh My Pi 已配好，新开会话生效。',
  'adapters.omp.installExtensionHint':
    '接下来安装托管扩展：运行 kioku connect omp（或 kioku upgrade omp）',
  'adapters.omp.inspect.missingProfile':
    '没有 kioku setup omp 写下的地址与访问密钥，扩展不会生效：运行 kioku setup omp',
  'adapters.omp.inspect.extensionOk': 'Oh My Pi 已安装 kioku 扩展',
  'adapters.omp.inspect.extensionMissing':
    'Oh My Pi 未安装 kioku 扩展：运行 kioku connect omp（或 kioku upgrade omp）自动安装',
  'adapters.omp.inspect.mcpShadowing':
    '{files} 里手动配置了 kioku MCP 服务，会与扩展桥接的原生工具重复：建议移除',
  'adapters.omp.inspect.toolsBridged':
    '扩展通过本机工具清单缓存桥接原生工具，不在 omp 配置中保存明文密钥',
  'adapters.omp.inspect.builtinMemoryOn':
    '{file} 中启用了 Oh My Pi 内置记忆（memory.backend: {backend}），建议设为 off 避免与 Kioku 重复记录',
  'adapters.omp.inspect.builtinMemoryOff': 'Oh My Pi 内置记忆未启用（memory.backend: off）',
  'adapters.omp.inspect.sharedPiAgentDir':
    'PI_CODING_AGENT_DIR 使 Oh My Pi 与 pi 共用目录 {dir}，建议改用 PI_CONFIG_DIR 或 OMP_PROFILE 隔离',

  'adapters.zcode.installHintLocal':
    '运行 kioku connect zcode 自动启用，在 ZCode 桌面端插件市场添加本地路径 {path}，或手动运行：\n  zcode plugins marketplace add {quotedPath}\n  zcode plugins install kioku@kioku\n  zcode plugins enable kioku@kioku',
  'adapters.zcode.installHintGeneric':
    '运行 kioku connect zcode 自动安装并启用插件（纯桌面端也可在 ZCode 插件市场添加本地插件目录，或克隆 lonelyman0108/kioku-plugins 后对 plugins/zcode 执行 zcode plugins marketplace add / install / enable）',
  'adapters.zcode.undoUninstallHint':
    '插件要另外卸载：zcode plugins uninstall kioku@kioku && zcode plugins marketplace remove kioku（纯桌面端可在 ZCode 插件管理界面卸载）',
  'adapters.zcode.undoCleanedCache': '已清理托管的 ZCode 插件缓存目录 {dir}',
  'adapters.zcode.setupDone': 'ZCode 已配好，重启 ZCode 或新开会话生效。',
  'adapters.zcode.installPluginHint': '接下来安装并启用插件：{hint}',
  'adapters.zcode.inspect.missingProfile':
    '没有 kioku setup zcode 写下的地址与访问密钥，插件不会生效：运行 kioku setup zcode',
  'adapters.zcode.inspect.pluginOk': 'ZCode 的 kioku 插件已启用',
  'adapters.zcode.inspect.pluginMissing': 'ZCode 的 kioku 插件未启用：{hint}',
  'adapters.zcode.inspect.workspaceMemoryNote':
    '如在 ZCode 设置里开启了自带工作区记忆，建议关闭以避免与 Kioku 重复记录',

  'adapters.common.emptyFileRemoved': '已移除空配置文件 {file}（原接入前不存在）',
  'adapters.common.undoBackupHint': '原配置备份保留在 {file}.kioku-backup（如需可自行对比或删除）',
  'adapters.common.undoMarketplaceRemoveHint': '插件市场未能自动移除，请手动运行：{cmd}',
  'adapters.claude.undoKeptDisabled':
    'Claude Code 的自动记忆（auto memory）在接入前已停用，{file} 保持原样',
  'adapters.codex.undoMemoriesRestored': '  features.memories：false → true',
  'adapters.codex.undoMemoriesRestoredNote':
    '已将 Codex 自带的 Memories 恢复为接入前状态（true）。',
  'adapters.gemini.undoRemoveMcpOnly':
    '{file}：去掉 mcpServers.kioku（保留原有 save_memory 排除项）',
  'adapters.agy.undoRestorePluginConfig': '{file}：已将 plugins.kioku 恢复为接入前状态',
  'adapters.agy.undoRestorePluginConfigPlan': '{file}：将 plugins.kioku 恢复为接入前状态',
  'adapters.hermes.undoRestoredExact': '已将 Hermes 的记忆配置恢复为接入前状态。',
  'adapters.openclaw.undoRestoredSlot': '已将 OpenClaw 记忆槽位恢复为 {slot}，重启网关生效。',
  'adapters.openclaw.undoSlotCheckFailedTarget':
    'OpenClaw 的记忆槽位未能查出（openclaw plugins inspect 失败）：用 openclaw config get {slot} 查看，若仍为 kioku 请运行\n  openclaw config set {slot} {target}',
  'adapters.opencode.undoRemovePluginJsonc':
    '{file}：从 plugin 中移除 {plugin}（改写 JSONC 会移除注释与尾随逗号）',
  'adapters.opencode.undoCacheResidue':
    '检测到 OpenCode 插件缓存目录残留：{dir}（卸载插件时可自动清理，或手动删除）',
} as const
