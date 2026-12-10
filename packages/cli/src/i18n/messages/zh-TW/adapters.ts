// 各用戶端平台接入與診斷文案（繁體中文）

import type { adapterMessages as zhCN } from '../zh-CN/adapters.ts'

export const adapterMessages = {
  'adapters.status.connected': '已接入',
  'adapters.status.notConfigured': '尚未設定',
  'adapters.status.installed': '已安裝',
  'adapters.status.absent': '未偵測到',
  'adapters.hint.setup': '執行 kioku setup {platform} 完成設定',
  'adapters.hint.connect': '執行 kioku connect {platform} 完成接入',

  'adapters.common.listSeparator': '、',
  'adapters.common.fileNoChange': '{file} 不需變更',
  'adapters.common.profileWrite': '{profile}：寫入服務位址與存取金鑰（僅本人可讀寫）',
  'adapters.common.profileDelete': '{profile}：刪除',
  'adapters.common.profileDeleted': '已刪除 {profile}',
  'adapters.common.profileAlreadyAbsent': '{profile} 本來就沒有',
  'adapters.common.dryRunNoWrite': '未寫入（--dry-run）',
  'adapters.common.backupCreated': '原設定已備份至 {file}.kioku-backup',
  'adapters.common.settingsBackupCreated': '原有設定已備份至 {file}.kioku-backup',
  'adapters.common.settingsBackupKept': '{file}.kioku-backup 已有較早的備份，未覆蓋',
  'adapters.common.credentialsWritten': '服務位址與存取金鑰已寫入。',
  'adapters.common.unset': '（未設定）',
  'adapters.common.unrecognized': '（無法辨識的寫法）',
  'adapters.common.kvChange': '  {key}：{before} → {after}',
  'adapters.common.mcpServersNotObject': '{file} 中的 mcpServers 不是物件，未作變動',

  'adapters.agy.removeMcp': '{file}：移除 mcpServers.kioku',
  'adapters.agy.removeLegacyMcp': '{file}：移除舊版殘留的 mcpServers.kioku',
  'adapters.agy.uninstallHint': '如需解除安裝外掛目錄：移除 {dir}（或執行 kioku disconnect agy）',
  'adapters.agy.configureMcp': '{file}：設定 mcpServers.kioku',
  'adapters.agy.setupDone': 'Antigravity 已設定完成，開啟新工作階段生效。',
  'adapters.agy.installPluginHint': '接下來安裝外掛以啟用生命週期掛鉤：{cmd}',
  'adapters.agy.inspect.missingProfile':
    '缺少 kioku setup agy 寫入的服務位址與存取金鑰，外掛掛鉤不會生效：執行 kioku setup agy',
  'adapters.agy.inspect.missingMcp': '{file} 中沒有 mcpServers.kioku：執行 kioku setup agy',
  'adapters.agy.inspect.missingMcpUrl':
    '{file} 中的 mcpServers.kioku 缺少 url：執行 kioku setup agy',
  'adapters.agy.inspect.mcpMismatch':
    '{file} 中的 mcpServers.kioku 與目前服務位址或存取金鑰不一致：執行 kioku setup agy',
  'adapters.agy.inspect.mcpOk': '{file} 中的 mcpServers.kioku 已設定完成',
  'adapters.agy.inspect.legacyMcp':
    '舊版 Antigravity 設定 {legacyFile} 中殘留了 mcpServers.kioku：如已遷至 {file}，建議清理此舊項目（斷開接入時會自動移除）',
  'adapters.agy.inspect.pluginMissing': 'Antigravity 尚未安裝 kioku 外掛：將 {src} 放到 {dst}',
  'adapters.agy.inspect.pluginOk': 'Antigravity 已安裝 kioku 外掛',
  'adapters.agy.inspect.pluginDisabled':
    'Antigravity 的 kioku 外掛在 {file} 中處於停用狀態：執行 kioku upgrade agy，或在桌面端設定 / agy plugin enable kioku 重新啟用',
  'adapters.agy.t3SyncPlan': '將同步 kioku 外掛連結至 {count} 個 T3 Code 的 Antigravity 設定目錄',
  'adapters.agy.t3Synced': '已同步 kioku 外掛連結至 {count} 個 T3 Code 的 Antigravity 設定目錄',
  'adapters.agy.inspect.t3SyncOk': 'T3 Code 的 Antigravity 設定目錄已同步 kioku 外掛（{count} 個）',
  'adapters.agy.inspect.t3SyncMissing':
    '偵測到 {count} 個 T3 Code 的 Antigravity 設定目錄尚未同步 kioku 外掛：執行 kioku setup agy 或 kioku upgrade agy',
  'adapters.agy.inspect.t3SyncWinNote':
    '偵測到 {count} 個 T3 Code 的 Antigravity 隔離設定目錄；Windows 上 Antigravity 會忽略目錄連接，外掛需等待 T3 Code 上游支援或手動同步',
  'adapters.agy.inspect.noBuiltinMemory': 'Antigravity 沒有內建的長期記憶需要停用',

  'adapters.claude.memoryName': '自動記憶（auto memory）',
  'adapters.claude.disabledByEnv': '環境變數 CLAUDE_CODE_DISABLE_AUTO_MEMORY',
  'adapters.claude.disabledByUserSettings': '使用者設定',
  'adapters.claude.enabledByProject': '專案的 {name} ',
  'adapters.claude.undoAlreadyEnabled':
    'Claude Code 的自動記憶（auto memory）已啟用，{file} 不需變更',
  'adapters.claude.undoEnabled': 'Claude Code 的自動記憶（auto memory）已啟用，開啟新工作階段生效',
  'adapters.claude.uninstallHint': '外掛須另外在工作階段中解除安裝：/plugin uninstall kioku@kioku',
  'adapters.claude.undoStillDisabledBy': '注意：{source}仍停用著它',
  'adapters.claude.alreadyDisabled': 'Claude Code 的自動記憶（auto memory）已停用，{file} 不需變更',
  'adapters.claude.reenabledNotice': '注意：{source}又啟用了它，須在該處一併修改',
  'adapters.claude.disabledDone': 'Claude Code 的自動記憶（auto memory）已停用，開啟新工作階段生效',
  'adapters.claude.setupDone': 'Claude Code 已設定完成，開啟新工作階段生效。',
  'adapters.claude.installPluginHint':
    '接下來在 Claude Code 中安裝外掛：/plugin install kioku --marketplace {marketplace}',
  'adapters.claude.inspect.pluginOk': 'Claude Code 的 kioku 外掛已啟用',
  'adapters.claude.inspect.pluginMissing':
    '使用者設定中未啟用 Claude Code 的 kioku 外掛：在 Claude Code 中使用 /plugin 安裝並啟用 kioku',
  'adapters.claude.inspect.memoryReenabled':
    'Claude Code 的自動記憶（auto memory）已在{disabledBy}中停用，但{enabledBy}又啟用了它：須在該處一併修改',
  'adapters.claude.inspect.memoryDisabled':
    'Claude Code 的自動記憶（auto memory）已停用（{source}）',
  'adapters.claude.inspect.memoryStillOn':
    'Claude Code 的自動記憶（auto memory）仍在開啟狀態，會與 Kioku 重複記錄：執行 kioku setup claude-code 停用',

  'adapters.codex.nextSteps': `接下來在 Codex 這一側：
  1. {cmd} plugin marketplace add {marketplace}
  2. {cmd} plugin add kioku@kioku
  3. 開啟 Codex，在 /hooks（桌面端位於 Settings > Hooks）中信任 kioku 的三個掛鉤（未信任的掛鉤不會執行）
`,
  'adapters.codex.undoNoMcp': '{file} 中沒有 Kioku 的 MCP 服務，不需變更',
  'adapters.codex.undoRemoveMcp': '{file}\n  {server}：移除',
  'adapters.codex.undoUnsupported':
    '{file} 中還有以其他寫法定義的 kioku 服務，未作變動，須手動移除',
  'adapters.codex.undoMemoriesNote':
    'Codex 內建的 Memories 未重新開啟：如需使用請執行 {cmd} features enable memories',
  'adapters.codex.undoUninstallHint':
    '外掛須另外解除安裝：{cmd} plugin remove kioku@kioku（重啟 Codex 或桌面端後生效）',
  'adapters.codex.unsupportedConfig':
    '{file} 中已使用行內表或點號鍵定義了 kioku MCP 服務，未作變動：移除該定義後重新執行',
  'adapters.codex.rotateKeyChange': '  {server}：更換存取金鑰',
  'adapters.codex.featuresUnknownWarn':
    '! {file} 中 features 的寫法無法辨識，未核對 Memories：執行 {cmd} features disable memories 將其停用',
  'adapters.codex.setupDone': 'Codex 已設定完成，重啟 Codex（或開啟新工作階段）後生效。',
  'adapters.codex.inspect.missingProfile':
    '缺少 kioku setup codex 寫入的服務位址與存取金鑰，掛鉤不會生效：執行 kioku setup codex',
  'adapters.codex.inspect.unsupportedMcp':
    '{file} 中的 kioku 服務使用了行內表或點號鍵，未核對：請改為 kioku setup codex 的寫法',
  'adapters.codex.inspect.missingMcp':
    '{file} 中沒有 Kioku 的 MCP 服務，讀寫記憶的工具無法使用：執行 kioku setup codex',
  'adapters.codex.inspect.mcpMismatch':
    '{file} 中 Kioku 的 MCP 服務與掛鉤使用的服務位址或存取金鑰不一致：重新執行 kioku setup codex',
  'adapters.codex.inspect.mcpOk': 'Codex 已設定 Kioku 的 MCP 服務',
  'adapters.codex.inspect.pluginOk': 'Codex 的 kioku 外掛已啟用',
  'adapters.codex.inspect.pluginMissing':
    'Codex 的 kioku 外掛未啟用：{cmd} plugin marketplace add {marketplace}，再執行 {cmd} plugin add kioku@kioku',
  'adapters.codex.inspect.hooksTrustNote':
    '掛鉤須在 Codex 的 /hooks（桌面端位於 Settings > Hooks）中信任後才會執行，此處無法偵測',
  'adapters.codex.inspect.featuresUnknown':
    '{file} 中 features 的寫法無法辨識，未核對 Memories：可用 {cmd} features list 檢查狀態',
  'adapters.codex.inspect.memoriesOn':
    'Codex 內建的 Memories 仍在開啟狀態，會與 Kioku 重複記錄：執行 kioku setup codex 停用',
  'adapters.codex.inspect.memoriesOff': 'Codex 內建的 Memories 未啟用',

  'adapters.dsh.undoUninstallProfile':
    '外掛須另外解除安裝：dsh plugin --profile {name} remove {pkg}',
  'adapters.dsh.undoQuitDesktop': '解除安裝 desktop profile 前請先退出 DeepSeek Harness 桌面端。',
  'adapters.dsh.undoUninstallGeneric':
    '外掛須另外解除安裝：dsh plugin --profile <profile> remove {pkg}',
  'adapters.dsh.setupDone':
    'DeepSeek Harness 已設定完成，重啟 dsh 後生效（讀寫記憶的工具在啟動時連線）。',
  'adapters.dsh.installedProfiles': '已安裝外掛的 profile：{profiles}',
  'adapters.dsh.installPluginHint':
    '接下來為要使用的 profile 安裝外掛（桌面端用 desktop，CLI 對 web、tui 等各裝一次）：{cmd}',
  'adapters.dsh.inspect.missingProfile':
    '缺少 kioku setup dsh 寫入的服務位址與存取金鑰，外掛不會生效：執行 kioku setup dsh',
  'adapters.dsh.inspect.installedProfiles': '已安裝 kioku 外掛的 profile：{profiles}',
  'adapters.dsh.inspect.desktopMissing':
    'DeepSeek Harness 桌面端使用的 desktop profile 尚未安裝 kioku 外掛：先退出桌面端後執行 dsh plugin --profile desktop add {source}',
  'adapters.dsh.inspect.noneInstalledWithDesktop':
    '尚無任何 profile 安裝 kioku 外掛：dsh plugin --profile desktop add {source}（CLI 另對 web、tui 等各裝一次）',
  'adapters.dsh.inspect.noneInstalled': '尚無任何 profile 安裝 kioku 外掛：{cmd}',
  'adapters.dsh.inspect.profileScopeNote': '外掛按 profile 安裝：未安裝的 profile 中沒有長期記憶',
  'adapters.dsh.inspect.noBuiltinMemory': 'DeepSeek Harness 沒有內建的長期記憶需要停用',

  'adapters.gemini.excludeToolsNotArray': '{file} 中的 excludeTools 不是陣列，未作變動',
  'adapters.gemini.undoUpdateSettings': '{file}：移除 mcpServers.kioku，恢復 save_memory',
  'adapters.gemini.undoUninstallHint': '擴充套件須另外解除安裝：gemini extensions uninstall kioku',
  'adapters.gemini.undoCleanedCache': '已清理託管的 Gemini CLI 擴充套件快取目錄 {dir}',
  'adapters.gemini.configureSettings': '{file}：設定 mcpServers.kioku，停用內建 save_memory',
  'adapters.gemini.setupDone': 'Gemini CLI 已設定完成，重啟 Gemini CLI 後生效。',
  'adapters.gemini.installExtensionHint':
    '接下來連結擴充套件以啟用生命週期掛鉤：gemini extensions link {dir}',
  'adapters.gemini.inspect.missingProfile':
    '缺少 kioku setup gemini 寫入的服務位址與存取金鑰，擴充套件掛鉤不會生效：執行 kioku setup gemini',
  'adapters.gemini.inspect.missingMcp': '{file} 中沒有 mcpServers.kioku：執行 kioku setup gemini',
  'adapters.gemini.inspect.missingMcpHttpUrl':
    '{file} 中的 mcpServers.kioku 缺少 httpUrl：執行 kioku setup gemini',
  'adapters.gemini.inspect.mcpMismatch':
    '{file} 中的 mcpServers.kioku 與目前服務位址或存取金鑰不一致：執行 kioku setup gemini',
  'adapters.gemini.inspect.mcpOk': '{file} 中的 mcpServers.kioku 已設定完成',
  'adapters.gemini.inspect.saveMemoryOff': 'Gemini CLI 內建的 save_memory 已停用（excludeTools）',
  'adapters.gemini.inspect.saveMemoryOn':
    'Gemini CLI 內建的 save_memory 仍在開啟狀態：執行 kioku setup gemini 停用',
  'adapters.gemini.inspect.extensionOk': 'Gemini CLI 已安裝 kioku 擴充套件',
  'adapters.gemini.inspect.extensionMissing':
    'Gemini CLI 尚未安裝 kioku 擴充套件：執行 gemini extensions link {dir}',

  'adapters.hermes.commandFailed': 'hermes {args} 執行失敗',
  'adapters.hermes.manualNoBin': '找不到 hermes 命令，以下幾項須自行執行：',
  'adapters.hermes.manualFailed':
    'Hermes 的設定未能更新（命令執行失敗，或此安裝的設定受託管），以下幾項須自行處理：',
  'adapters.hermes.manualDesktopHint':
    '（如僅安裝 Hermes 桌面端，可在桌面端設定中調整，或編輯 ~/.hermes/config.yaml 的 memory 區段）',
  'adapters.hermes.undoRemoveEnvKeys': '{file}\n  {urlKey}、{apiKey}：移除',
  'adapters.hermes.configSectionHeader': 'Hermes 的設定',
  'adapters.hermes.builtinPlaceholder': '（內建）',
  'adapters.hermes.undoNoBin': '找不到 hermes 命令，Hermes 的設定未變動',
  'adapters.hermes.undoOtherProvider': 'Hermes 目前選擇的記憶提供方不是 kioku，其設定未變動',
  'adapters.hermes.undoRestored':
    'Hermes 已切回使用內建記憶（兩個開關皆已開啟；先前自行關閉過的請再關閉）。',
  'adapters.hermes.undoUninstallHint': '記憶提供方須另外解除安裝：hermes plugins remove kioku',
  'adapters.hermes.homeMissing':
    '找不到 Hermes 目錄 {home}：請先安裝並執行一次 Hermes，或透過 HERMES_HOME 指定',
  'adapters.hermes.writeEnvKeys': '{file}\n  {urlKey}、{apiKey}：寫入',
  'adapters.hermes.setupDone':
    'Hermes 已設定完成，開啟新工作階段生效。內建的 MEMORY.md、USER.md 不再讀寫，檔案仍保留。',
  'adapters.hermes.installProviderHint':
    '接下來安裝記憶提供方：hermes plugins install {source} --enable',
  'adapters.hermes.inspect.missingConfig':
    '{file} 中沒有 Kioku 的服務位址與存取金鑰，記憶提供方不會生效：執行 kioku setup hermes',
  'adapters.hermes.inspect.providerInstalled': 'Hermes 已安裝 kioku 記憶提供方',
  'adapters.hermes.inspect.providerMissing':
    'Hermes 尚未安裝 kioku 記憶提供方：hermes plugins install {source} --enable',
  'adapters.hermes.inspect.noBin':
    '找不到 hermes 命令，無法檢視其設定：可用 hermes memory status 查看',
  'adapters.hermes.inspect.noBinReadonly':
    '找不到 hermes 命令，以下狀態從 {file} 唯讀解析（亦可在 Hermes 桌面端設定中調整）',
  'adapters.hermes.inspect.providerSelected': 'Hermes 選擇的記憶提供方為 kioku',
  'adapters.hermes.inspect.providerNotSelectedDisk':
    'Hermes 目前選擇的記憶提供方不是 kioku：執行 kioku setup hermes，或在桌面端設定 / config.yaml 調整',
  'adapters.hermes.inspect.builtinOnDisk':
    'Hermes 內建的 {files} 仍在開啟狀態，會與 Kioku 重複記錄：執行 kioku setup hermes，或在 config.yaml 關閉',
  'adapters.hermes.inspect.builtinOff': 'Hermes 內建的記憶檔案已停用',
  'adapters.hermes.inspect.localOnlyNote':
    '僅在本機工作階段中生效；來自訊息閘道的工作階段不注入、不上報、不提供工具',
  'adapters.hermes.inspect.configReadFailed':
    '未能讀取 Hermes 設定（hermes config get 失敗）：可用 hermes memory status 查看',
  'adapters.hermes.inspect.providerNotSelected':
    'Hermes 目前選擇的記憶提供方不是 kioku：執行 kioku setup hermes',
  'adapters.hermes.inspect.builtinOn':
    'Hermes 內建的 {files} 仍在開啟狀態，會與 Kioku 重複記錄：執行 kioku setup hermes 關閉',

  'adapters.openclaw.commandFailed': 'openclaw {args} 執行失敗',
  'adapters.openclaw.manualNoBin': '找不到 openclaw 命令，以下幾項須自行執行：',
  'adapters.openclaw.manualFailed': 'OpenClaw 的設定未能更新，以下幾項須自行執行：',
  'adapters.openclaw.manualDesktopHint':
    '（如僅安裝 OpenClaw 桌面端，請安裝 openclaw 命令列或在桌面端設定中完成設定並重啟閘道）',
  'adapters.openclaw.undoNoBin': '找不到 openclaw 命令，OpenClaw 的設定未變動',
  'adapters.openclaw.undoConfigHeader': 'OpenClaw 的設定\n  {access}：移除',
  'adapters.openclaw.undoSlotUnknown': '  {slot}：未能查出目前選擇的項目',
  'adapters.openclaw.undoSlotOther': '  {slot}：目前選擇的不是 kioku，不變動',
  'adapters.openclaw.undoAccessUnsetFailed':
    'OpenClaw 中允許外掛讀取對話的設定未移除，須自行執行：\n  openclaw config unset {access}',
  'adapters.openclaw.undoRestored': 'OpenClaw 已切回使用內建記憶，重啟閘道後生效。',
  'adapters.openclaw.undoSlotCheckFailed':
    '未能查出 OpenClaw 的記憶槽位（openclaw plugins inspect 失敗）：請用 openclaw config get {slot} 檢查，若仍為 kioku 請執行\n  openclaw config set {slot} {builtin}',
  'adapters.openclaw.undoUninstallHint': '外掛須另外解除安裝：openclaw plugins uninstall {plugin}',
  'adapters.openclaw.setupConfigPlan':
    'OpenClaw 的設定\n  {access} → true\n  {slot} → {plugin}（安裝外掛之後）',
  'adapters.openclaw.setupDone':
    'OpenClaw 已設定完成，重啟閘道（openclaw gateway restart）後生效。',
  'adapters.openclaw.setupInspectFailed':
    '未能查出外掛是否已安裝及記憶槽位設定（openclaw plugins inspect 失敗）：請用 kioku doctor openclaw 再次檢查',
  'adapters.openclaw.installPluginHint': '接下來安裝外掛：openclaw plugins install {source}',
  'adapters.openclaw.rerunSetupAfterInstall': '安裝完成後請再執行一次 kioku setup openclaw。',
  'adapters.openclaw.localOnlySummary':
    '僅在本機入口的對話中生效；外部管道傳來的訊息沒有長期記憶（內建記憶工具亦隨槽位停用）。',
  'adapters.openclaw.inspect.missingProfile':
    '缺少 kioku setup openclaw 寫入的服務位址與存取金鑰，外掛不會生效：執行 kioku setup openclaw',
  'adapters.openclaw.inspect.noBin':
    '找不到 openclaw 命令，無法檢視其設定：可用 openclaw plugins inspect kioku 查看',
  'adapters.openclaw.inspect.noBinReadonly':
    '找不到 openclaw 命令，以下狀態從 {file} 與擴充目錄唯讀推斷（OpenClaw 桌面端須搭配 openclaw 命令列或設定介面完成安裝與修改）',
  'adapters.openclaw.inspect.pluginMissing':
    'OpenClaw 尚未安裝 kioku 外掛：openclaw plugins install {source}',
  'adapters.openclaw.inspect.pluginOk': 'OpenClaw 已安裝 kioku 外掛',
  'adapters.openclaw.inspect.pluginDisabledDisk':
    'OpenClaw 中的 kioku 外掛處於停用狀態：請在桌面端或使用 openclaw plugins enable kioku 啟用',
  'adapters.openclaw.inspect.slotOk': 'OpenClaw 的記憶槽位選擇的是 kioku，內建記憶工具已停用',
  'adapters.openclaw.inspect.slotOther':
    'OpenClaw 的記憶槽位選擇的不是 kioku：執行 kioku setup openclaw',
  'adapters.openclaw.inspect.accessOk': 'OpenClaw 允許 kioku 讀取對話（召回與工作階段摘要所需）',
  'adapters.openclaw.inspect.accessMissing':
    'OpenClaw 未允許 kioku 讀取對話，召回與工作階段摘要不會生效：執行 kioku setup openclaw',
  'adapters.openclaw.inspect.localOnlyNote':
    '僅在本機入口的對話中生效；外部管道傳來的訊息不注入、不上報、不提供工具',
  'adapters.openclaw.inspect.memoryMdNote':
    '工作區中的 MEMORY.md 仍有內容時 OpenClaw 仍會帶入提示：使用 kioku import --from openclaw 遷移後請清空',
  'adapters.openclaw.inspect.pluginCheckFailed':
    '未能查出 OpenClaw 中的外掛狀態（openclaw plugins inspect 失敗）：可用 openclaw plugins inspect kioku 查看',
  'adapters.openclaw.inspect.pluginNotLoaded':
    'OpenClaw 中的 kioku 外掛未啟用或載入失敗：可用 openclaw plugins inspect kioku 查看原因',
  'adapters.openclaw.inspect.accessCheckFailed':
    '未能查出 OpenClaw 是否允許 kioku 讀取對話（openclaw config get 失敗）',

  'adapters.opencode.pluginNotArray': '{file} 中的 plugin 不是陣列，未作變動',
  'adapters.opencode.undoRemovePlugin': '{file}：從 plugin 中移除 {plugin}',
  'adapters.opencode.undoNoPlugin': '{file} 中未登記 Kioku 外掛，不需變更',
  'adapters.opencode.addPlugin': '{file}：在 plugin 中加入 {plugin}',
  'adapters.opencode.setupDone': 'OpenCode 已設定完成，重啟 OpenCode 後生效。',
  'adapters.opencode.inspect.missingProfile':
    '缺少 kioku setup opencode 寫入的服務位址與存取金鑰，外掛不會生效：執行 kioku setup opencode',
  'adapters.opencode.inspect.pluginOk': 'OpenCode 已登記 kioku 外掛',
  'adapters.opencode.inspect.pluginMissing':
    'OpenCode 尚未登記 kioku 外掛：執行 kioku setup opencode，或在 opencode.json 中加入 {plugin}',
  'adapters.opencode.inspect.mcpShadowing':
    '{file} 中手動寫入了 mcp.kioku，會覆蓋外掛註冊的服務位址與存取金鑰：建議移除',
  'adapters.opencode.inspect.noBuiltinMemory': 'OpenCode 沒有內建的長期記憶需要停用',

  'adapters.pi.undoUninstallHint': '擴充套件須另外解除安裝：pi remove {source}',
  'adapters.pi.setupDone': 'pi 已設定完成，開啟新工作階段（或 /reload）生效。',
  'adapters.pi.installExtensionHint': '接下來安裝擴充套件：pi install {source}',
  'adapters.pi.inspect.missingProfile':
    '缺少 kioku setup pi 寫入的服務位址與存取金鑰，擴充套件不會生效：執行 kioku setup pi',
  'adapters.pi.inspect.extensionOk': 'pi 已安裝 kioku 擴充套件',
  'adapters.pi.inspect.extensionMissing': 'pi 尚未安裝 kioku 擴充套件：pi install {source}',
  'adapters.pi.inspect.mcpShadowing':
    '{files} 中存在名為 kioku 的 MCP 服務，會覆蓋擴充套件註冊的服務：請移除',
  'adapters.pi.inspect.mcpRegistered': 'MCP 服務由擴充套件於工作階段開始時註冊',
  'adapters.pi.inspect.noBuiltinMemory': 'pi 沒有內建的長期記憶需要停用',

  'adapters.omp.undoUninstallHint':
    '若需解除安裝擴充目錄：移除 {dir}（或執行 kioku uninstall omp）',
  'adapters.omp.setupDone': 'Oh My Pi 已設定完成，開啟新工作階段生效。',
  'adapters.omp.installExtensionHint':
    '接下來安裝託管擴充套件：執行 kioku connect omp（或 kioku upgrade omp）',
  'adapters.omp.inspect.missingProfile':
    '缺少 kioku setup omp 寫入的服務位址與存取金鑰，擴充套件不會生效：執行 kioku setup omp',
  'adapters.omp.inspect.extensionOk': 'Oh My Pi 已安裝 kioku 擴充套件',
  'adapters.omp.inspect.extensionMissing':
    'Oh My Pi 尚未安裝 kioku 擴充套件：執行 kioku connect omp（或 kioku upgrade omp）自動安裝',
  'adapters.omp.inspect.mcpShadowing':
    '{files} 中手動設定了 kioku MCP 服務，會與擴充套件橋接的原生工具重複：建議移除',
  'adapters.omp.inspect.toolsBridged':
    '擴充套件透過本機工具清單快取橋接原生工具，不在 omp 設定中儲存明文金鑰',
  'adapters.omp.inspect.builtinMemoryOn':
    '{file} 中啟用了 Oh My Pi 內建記憶（memory.backend: {backend}），建議設為 off 避免與 Kioku 重複記錄',
  'adapters.omp.inspect.builtinMemoryOff': 'Oh My Pi 內建記憶未啟用（memory.backend: off）',
  'adapters.omp.inspect.sharedPiAgentDir':
    'PI_CODING_AGENT_DIR 使 Oh My Pi 與 pi 共用目錄 {dir}，建議改用 PI_CONFIG_DIR 或 OMP_PROFILE 隔離',

  'adapters.zcode.installHintLocal':
    '執行 kioku connect zcode 自動啟用，在 ZCode 桌面端外掛市集新增本機路徑 {path}，或手動執行：\n  zcode plugins marketplace add {quotedPath}\n  zcode plugins install kioku@kioku\n  zcode plugins enable kioku@kioku',
  'adapters.zcode.installHintGeneric':
    '執行 kioku connect zcode 自動安裝並啟用外掛（純桌面端亦可在 ZCode 外掛市集新增本機外掛目錄，或複製 lonelyman0108/kioku-plugins 後對 plugins/zcode 執行 zcode plugins marketplace add / install / enable）',
  'adapters.zcode.undoUninstallHint':
    '外掛須另外解除安裝：zcode plugins uninstall kioku@kioku && zcode plugins marketplace remove kioku（純桌面端可在 ZCode 外掛管理介面解除安裝）',
  'adapters.zcode.undoCleanedCache': '已清理託管的 ZCode 外掛快取目錄 {dir}',
  'adapters.zcode.setupDone': 'ZCode 已設定完成，重啟 ZCode 或開啟新工作階段生效。',
  'adapters.zcode.installPluginHint': '接下來安裝並啟用外掛：{hint}',
  'adapters.zcode.inspect.missingProfile':
    '缺少 kioku setup zcode 寫入的服務位址與存取金鑰，外掛不會生效：執行 kioku setup zcode',
  'adapters.zcode.inspect.pluginOk': 'ZCode 的 kioku 外掛已啟用',
  'adapters.zcode.inspect.pluginMissing': 'ZCode 的 kioku 外掛未啟用：{hint}',
  'adapters.zcode.inspect.workspaceMemoryNote':
    '若在 ZCode 設定中開啟了內建工作區記憶，建議關閉以避免與 Kioku 重複記錄',

  'adapters.common.emptyFileRemoved': '已移除空設定檔 {file}（原接入前不存在）',
  'adapters.common.undoBackupHint': '原設定備份保留於 {file}.kioku-backup（如需可自行比對或刪除）',
  'adapters.common.undoMarketplaceRemoveHint': '外掛市場未能自動移除，請手動執行：{cmd}',
  'adapters.claude.undoKeptDisabled':
    'Claude Code 的自動記憶（auto memory）在接入前已停用，{file} 保持原樣',
  'adapters.codex.undoMemoriesRestored': '  features.memories：false → true',
  'adapters.codex.undoMemoriesRestoredNote':
    '已將 Codex 內建的 Memories 恢復為接入前狀態（true）。',
  'adapters.gemini.undoRemoveMcpOnly':
    '{file}：移除 mcpServers.kioku（保留原有 save_memory 排除項）',
  'adapters.agy.undoRestorePluginConfig': '{file}：已將 plugins.kioku 恢復為接入前狀態',
  'adapters.agy.undoRestorePluginConfigPlan': '{file}：將 plugins.kioku 恢復為接入前狀態',
  'adapters.hermes.undoRestoredExact': '已將 Hermes 的記憶設定恢復為接入前狀態。',
  'adapters.openclaw.undoRestoredSlot': '已將 OpenClaw 記憶槽位恢復為 {slot}，重啟閘道生效。',
  'adapters.openclaw.undoSlotCheckFailedTarget':
    'OpenClaw 的記憶槽位未能查出（openclaw plugins inspect 失敗）：請用 openclaw config get {slot} 查看，若仍為 kioku 請執行\n  openclaw config set {slot} {target}',
  'adapters.opencode.undoRemovePluginJsonc':
    '{file}：從 plugin 中移除 {plugin}（改寫 JSONC 會移除註解與尾隨逗號）',
  'adapters.opencode.undoCacheResidue':
    '偵測到 OpenCode 外掛快取目錄殘留：{dir}（解除安裝外掛時可自動清理，或手動刪除）',
} as const satisfies Record<keyof typeof zhCN, string>
