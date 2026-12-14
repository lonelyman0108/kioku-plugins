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
  'common.localeWithCode': '{name}（{code}）',
  'common.errorPrefix': 'kioku：{message}',
  'common.subcommandErrorPrefix': 'kioku {name}：{message}',
  'common.unknownSubcommand': 'kioku：不認識的子命令 {sub}',
  'common.invalidLocale': '不支援的語言 {value}（可選：auto、zh-CN、zh-TW、en）',
  'common.missingLangValue': '{flag} 後面須填寫語言代碼（auto、zh-CN、zh-TW、en）',

  // index.ts
  'common.index.overview': `用法：kioku <子命令> [參數…]

日常記憶讀寫：
  search      召回相關記憶，支援互動展開詳情與 --json
  get         依短 ID 或標題讀取單筆記憶與關聯雙鏈
  ls          依主題、專案、環境、場域、用戶端或類型分組瀏覽記憶目錄
  add         寫入新正式記憶（支援管線輸入、編輯器與場景標籤）
  edit        修改記憶屬性、正文或場景標籤
  delete      軟刪除單筆記憶（別名 rm）
  boot        預覽工作階段啟動載入的常駐記憶與近期工作階段摘要

用戶端與接入管理：
  status      檢視服務端連線狀態與本機各用戶端接入概況（支援 --check-update / --json）
  connect     一站式接入：瀏覽器授權、設定寫入、安裝外掛與 MCP 握手測試
  disconnect  中斷一個或多個用戶端的設定接入（保留外掛，加 --purge 一併解除安裝）
  uninstall   完整解除安裝一個或多個用戶端的外掛與 Kioku 設定（支援 --all / --dry-run）
  upgrade     檢查或升級已安裝外掛、同步託管設定並重新整理 MCP 快取（--check [--json]）
  migrate     辨識並遷移舊版外掛來源、快取與已失效存取金鑰
  doctor      診斷位址、存取金鑰權限與各用戶端設定（支援 --all / --json）
  clean       偵測並解除安裝衝突的記憶工具（Lore 及常見記憶 MCP）

自動化、本機服務與憑證：
  login       以瀏覽器授權簽發存取金鑰並設定單一用戶端
  setup       停用用戶端內建的長期記憶，交由 Kioku 接管
  install     批次接入多個用戶端，存取金鑰自環境變數讀取（腳本用）
  import      將用戶端內建的本機長期記憶遷入 Kioku
  local       使用 Docker Compose 管理本機 Kioku 服務（up / down / status / logs）
  open        於預設瀏覽器中開啟 Kioku 管理介面
  cred        列出、建立或更新託管加密憑證（ls / set）
  run         向 Kioku 取得憑證的值，放入環境變數交給命令
  lang        檢視或設定命令列與外掛的顯示語言（zh-CN / zh-TW / en / auto）

常用全域參數：--lang / --locale 暫時指定顯示語言，--version / -v 檢視版本號，--help / -h 檢視說明。
在終端機中不帶參數執行 kioku 為互動式控制台：瀏覽各用戶端現況並按需完成接入、診斷與遷移。
各子命令的說明：kioku <子命令> --help
`,

  // api.ts
  'common.api.notKioku': '不像 Kioku（HTTP {status}）',
  'common.api.unknownVersion': '版本未知',
  'common.api.olderServer':
    '服務端版本過舊（{version}），目前命令列需要新版服務端：請先升級服務端，或改用舊版命令列',
  'common.api.newerServer':
    '服務端的介面為第 {generation} 代，較目前命令列新：請升級命令列（npx @kioku-memory/cli@latest）',
  'common.api.unavailable': 'Kioku 的資料庫暫時無法連線：請稍後再試，或請管理員檢視服務端日誌',
  'common.api.databaseFailed':
    'Kioku 的資料庫檢查未通過（設定、擴充功能或主金鑰異常）：請前往管理介面檢視診斷詳情或檢查服務端日誌',
  'common.api.httpStatus': 'Kioku 回傳 HTTP {status}',
  'common.api.invalidResponse': 'Kioku 的回應格式不對',

  // files.ts
  'common.files.readFailed': '無法讀取 {file}（{kind}）',
  'common.files.notJsonObject': '{file} 不是 JSON 物件，未做更動',
  'common.files.changedConcurrently': '{file} 剛被其他程式修改過，未寫入：請重新執行一次',
  'common.files.writeFailed': '無法寫入 {file}（{kind}）',

  // target.ts
  'common.target.missingServerUrl': '須提供服務位址：--server-url https://kioku.example.com',
  'common.target.missingApiKey': '未提供存取金鑰：請設定 KIOKU_API_KEY，或從標準輸入提供',
  'common.target.keyValid': '✓ 存取金鑰可用：{name}（{prefix}），執行時期 {family}',
  'common.target.keyFamilyMismatch':
    '! 此存取金鑰的執行時期不是 {expectedFamily}，注入的內容不符 {platformName} 的格式：請於管理介面「設定 → 終端機與金鑰」為 {platformName} 另建一個存取金鑰',

  // secret.ts
  'common.secret.subjectApiKey': '存取金鑰',
  'common.secret.inputTooLarge': '{subject}輸入超出大小上限（{kib} KiB）',
  'common.secret.cancelled': '已取消',
  'common.secret.inputInterrupted': '輸入已中斷，未讀到{subject}',
  'common.secret.readTerminalFailed': '無法從終端機讀取{subject}',
  'common.secret.promptSaved': '存取金鑰（不回顯；直接按 Enter 沿用上次設定）：',
  'common.secret.promptLogin': '存取金鑰（不回顯；直接按 Enter 改用瀏覽器授權）：',
  'common.secret.promptPlain': '存取金鑰（不回顯）：',

  // identity.ts
  'common.identity.platformOptionInvalid': '無效的 --platform 參數；支援的平台：{supported}',
  'common.identity.platformOptionInvalidWithConfigured':
    '無效的 --platform 參數；本機已設定的用戶端：{configured}（支援的所有平台：{supported}）',
  'common.identity.envPlatformInvalid':
    '環境變數 KIOKU_PLATFORM 的值 {platform} 無法識別；支援的平台：{supported}',
  'common.identity.envPlatformInvalidWithConfigured':
    '環境變數 KIOKU_PLATFORM 的值 {platform} 無法識別；本機已設定的用戶端：{configured}（支援的所有平台：{supported}）',
  'common.identity.platformNotConfigured': '尚未設定 {platform}：請先執行 kioku connect {platform}',
  'common.identity.serverSetNoClient':
    '已設定服務位址（{url}），但尚未接入用戶端：請執行 kioku 或 kioku connect 完成授權，或設定 KIOKU_API_KEY',
  'common.identity.notConfigured':
    '尚未設定 Kioku 服務與用戶端：請執行 kioku 完成設定，或執行 kioku connect / 設定 KIOKU_SERVER_URL 與 KIOKU_API_KEY',
  'common.identity.multipleClients':
    '偵測到多個已設定的用戶端（{clients}），請使用 --platform <平台> 指定',
  'common.identity.selectPrompt': '選擇要使用的用戶端身分',
  'common.identity.platformConfigMissing': '找不到 {platform} 的設定',

  // detection.ts
  'common.detection.surfaceCli': 'CLI',
  'common.detection.surfaceDesktop': '桌面端',
  'common.detection.surfaceIde': 'IDE 擴充功能',
  'common.detection.surfaceSession': '目前工作階段',
  'common.detection.surfaceDesktopEmbedded': '桌面端（內建 CLI）',
  'common.detection.surfaceIdeEmbedded': 'IDE 擴充功能（內建 CLI）',
  'common.detection.surfaceNoteDsh': '依 profile 隔離',
  'common.detection.surfaceNoteShared': '共用設定',
  'common.detection.surfaceWithNote': '{labels}（{note}）',

  // platforms.ts install guides
  'common.platforms.claudeCode.where':
    '於 Claude Code 工作階段（終端機 / IDE 擴充功能 / 桌面端 Code 分頁）內',
  'common.platforms.claudeCode.after':
    '位址與存取金鑰已寫入 ~/.config/kioku/claude-code.json（亦可於 /plugin 中另填），開啟新工作階段生效',
  'common.platforms.codex.after':
    '開啟 Codex，在 /hooks（桌面端為 Settings > Hooks）中信任 kioku 的三個鉤子，開啟新工作階段生效',
  'common.platforms.pi.after': '開啟新 pi 工作階段（或執行 /reload）生效',
  'common.platforms.omp.after': '開啟新 Oh My Pi 工作階段生效（無須將明文金鑰寫入 omp 設定）',
  'common.platforms.hermes.after': '開啟新 Hermes 工作階段生效',
  'common.platforms.openclaw.after': '重啟閘道後生效',
  'common.platforms.dsh.after':
    '將 <profile> 換成要使用的 profile（桌面端為 desktop，CLI 為 web、tui 等各裝一次），重啟 dsh 生效',
  'common.platforms.opencode.after':
    '確認 opencode.json 的 plugin 已包含 @kioku-memory/plugin-opencode（kioku setup opencode 會寫入），開啟新工作階段生效',
  'common.platforms.gemini.after':
    '重啟 Gemini CLI 生效（MCP 與停用 save_memory 已由 kioku setup gemini 設定完成）',
  'common.platforms.agy.after':
    '開啟新工作階段生效（MCP 服務已由 kioku setup agy 寫入 mcp_config.json）',
  'common.platforms.zcode.after':
    '重啟 ZCode 或開啟新工作階段生效（MCP 橋接已隨外掛內建，位址與存取金鑰儲存於本機設定）',

  // clean.ts
  'common.clean.usage': `用法：kioku clean [平台] [--tool <工具>] [--dry-run] [-y|--yes]

偵測並解除安裝與 Kioku 衝突的記憶工具（Lore 及常見記憶 MCP）。
僅清理目標平台上的接入設定或外掛掛載，不刪除服務端資料目錄。

  [平台]         {platforms}；省略時掃描全部平台
  --tool <工具>  僅清理指定工具：{tools}
  --dry-run      僅列出發現的衝突，不修改檔案
  -y, --yes      不詢問，直接清理（非終端機執行時須加上）
`,
  'common.clean.missingTool': '--tool 後面須填寫工具名稱',
  'common.clean.unknownTool': '不認識的工具 {tool}，可用項目：{tools}',
  'common.clean.unknownOption': '不認識的選項 {arg}',
  'common.clean.tooManyPlatforms': '最多指定一個平台',
  'common.clean.unknownPlatform': '不認識的平台 {platform}，可用項目：{platforms}',
  'common.clean.noneFoundPlatform': '{name}：未發現衝突的記憶工具',
  'common.clean.noneFoundAll': '未發現衝突的記憶工具',
  'common.clean.foundHeader': '發現以下衝突或疑似項目：',
  'common.clean.dryRunDone': '未做更動（--dry-run）',
  'common.clean.noneRemovable': '沒有可自動解除安裝的項目，請依上方提示手動處理。',
  'common.clean.nonTtyRequiresYes':
    '非終端機執行時須加上 --yes 才會清理；請先用 --dry-run 檢視計畫',
  'common.clean.confirmPrompt': '清理以上 {count} 項衝突？[y/N] ',
  'common.clean.noChanges': '未做更動',
  'common.clean.done': '清理完成，重啟對應平台後生效。',
  'common.clean.remainingWarnings': '另有 {count} 項須依上方提示手動處理。',

  // setup.ts
  'common.setup.usage': `用法：kioku setup <平台> [--dry-run] [--undo] [--server-url <位址>] [--no-check] [--remove-conflicts]

將平台交由 Kioku 接管：停用平台內建的長期記憶，並寫入服務位址與存取金鑰（{setupPlatforms}）。

  <平台>               {platforms}
  --dry-run            僅顯示將要修改的內容，不寫入檔案
  --undo               還原設定：重新啟用平台內建的長期記憶，並刪除寫入的位址與存取金鑰
  --server-url <位址>  Kioku 的服務位址，例如 https://kioku.example.com（亦可用 KIOKU_SERVER_URL）
  --no-check           不先連線 Kioku 核對位址與存取金鑰
  --remove-conflicts   先解除安裝平台上既有的衝突記憶工具（Lore 及常見記憶 MCP）再繼續

存取金鑰不寫在命令列參數上：從 KIOKU_API_KEY 或標準輸入讀取；在終端機執行時會提示輸入（不回顯），
直接按 Enter 即改用瀏覽器授權（同 kioku login）。
Claude Code 不帶 --server-url 執行時僅停用自動記憶。
只修改平台設定中與 Kioku 相關的幾項，首次修改前會將原檔備份為同目錄下的 <檔名>.kioku-backup（已有備份時不覆蓋）。
修改完成後開啟新工作階段生效。本機既有的記憶檔案不會被刪除。
`,
  'common.setup.missingServerUrlValue': '--server-url 後面須填寫位址',
  'common.setup.needOnePlatform': '須指定一個平台',
  'common.setup.pluginManagedConfig':
    '{name} 的位址與存取金鑰請於其外掛設定中填寫，無須使用 --server-url、--no-check',
  'common.setup.unsupported': '平台 {id} 不支援自動設定',

  // doctor.ts
  'common.doctor.usage': `用法：kioku doctor [平台] [--all] [--json]

檢查 Kioku 的位址與存取金鑰、存取金鑰的權限，以及用戶端的設定（外掛是否啟用、內建長期記憶是否已停用）。

  [平台]  {platforms}；省略時依目前所在工作階段辨識，否則檢查全部已安裝或已設定的用戶端
  --all   檢查全部支援的用戶端
  --json  以 JSON 格式輸出結果（不含存取金鑰）

有問題的項目以 ✗ 開頭，此時結束碼為 1。
`,
  'common.doctor.allConflictWithPlatform': '--all 不能與具體平台名稱同時指定',
  'common.doctor.claudeNotConfigured':
    '尚未設定 Claude Code：請執行 kioku login claude-code 或 kioku setup claude-code，或在 /plugin 中填寫',
  'common.doctor.platformNotConfigured': '尚未設定 {name}：請執行 kioku setup {id}',
  'common.doctor.envKeyNotConfigured':
    '尚未設定 Kioku 存取金鑰或用戶端：請執行 kioku 開啟控制台或 kioku connect，或設定 KIOKU_API_KEY',
  'common.doctor.envNotConfigured':
    '尚未設定 Kioku 服務位址與用戶端：請執行 kioku 開啟控制台設定，或執行 kioku connect / 設定 KIOKU_SERVER_URL 與 KIOKU_API_KEY',
  'common.doctor.address': '位址 {url}',
  'common.doctor.addressWithFile': '位址 {url}（{file}）',
  'common.doctor.keyValid': '存取金鑰可用：{name}（{prefix}），執行時期 {family}',
  'common.doctor.serverBuild': '服務端建置：{build}',
  'common.doctor.serverLocale': '服務端語言：{locale}',
  'common.doctor.account': '帳號：{account}',
  'common.doctor.writePermission': '寫入權限：{value}',
  'common.doctor.writable': '可寫',
  'common.doctor.readonly': '唯讀',
  'common.doctor.credPermission': '憑證權限：{value}',
  'common.doctor.credInjectOnly': '僅注入',
  'common.doctor.credReveal': '注入與讀取明文',
  'common.doctor.credInstanceDisabled': '執行個體已停用',
  'common.doctor.denied': '禁止',
  'common.doctor.defaultEnvs': '預設環境：{envs}',
  'common.doctor.realmScope': '場域範圍：{value}',
  'common.doctor.realmUnlimited': '不限',
  'common.doctor.realmNone': '無（僅通用）',
  'common.doctor.keyFamilyMismatch':
    '此存取金鑰的執行時期不是 {expectedFamily}，注入的內容不符 {platformName} 的格式：請於管理介面「設定 → 終端機與金鑰」為 {platformName} 另建一個存取金鑰',
  'common.doctor.unidentifiedClient':
    '未辨識出用戶端，僅檢查位址與存取金鑰；要檢查具體設定，請指定平台：{platforms}',
  'common.doctor.legacySource': '舊外掛來源：{detail}（執行 kioku migrate 遷移）',
  'common.doctor.outdatedPlugin':
    '外掛過舊：{detail}（執行 kioku migrate 或 kioku upgrade {id} 更新）',
  'common.doctor.conflictFound': '發現衝突的記憶工具（{tool}）：{summary}',
  'common.doctor.conflictFoundWithHint': '發現衝突的記憶工具（{tool}）：{summary}（{hint}）',
  'common.doctor.cleanConflictHint': '清理衝突：執行 kioku clean {id}',

  // install.ts
  'common.install.usage': `用法：kioku install --platforms <平台,…> [--server-url <位址>] [-y] [--dry-run]

批次將多個平台接入 Kioku（供腳本使用；在終端機直接執行 kioku 為互動式精靈）。
每個平台的存取金鑰自其環境變數讀取，未提供的平台將略過：

{envVars}

  --platforms <平台,…>  以逗號分隔：{platforms}
  --server-url <位址>   Kioku 的服務位址（亦可用 KIOKU_SERVER_URL）
  -y, --yes             不詢問，直接寫入（在終端機執行時預設先列計畫再確認）
  --dry-run             僅列出計畫，不寫入
  --remove-conflicts    接入前先解除安裝各平台上既有的衝突記憶工具（Lore 及常見記憶 MCP）

各平台依 kioku setup 寫入位址與存取金鑰、停用內建長期記憶。
外掛須另行安裝：最後將列出須執行的命令，裝好後執行 kioku doctor <平台> 檢查。
`,
  'common.install.missingOptionValue': '{arg} 後面須填寫值',
  'common.install.unknownArg': '不認識的參數 {arg}',
  'common.install.missingPlatforms': '須指定平台：--platforms codex,pi',
  'common.install.missingEnvVar': '缺少 {name}',
  'common.install.invalidEnvVar': '{name}：{problem}',
  'common.install.serverLine': 'Kioku：{url}',
  'common.install.planSkip': '  略過  {name}（{reason}）',
  'common.install.planConnect': '  接入  {name}：寫入位址與存取金鑰，停用內建長期記憶',
  'common.install.conflictRemoveFirst': '先解除安裝再接入',
  'common.install.conflictCleanHint': '須先清理：執行 kioku clean {id} 或加上 --remove-conflicts',
  'common.install.planConflict': '  衝突  {name}：發現 {tools}（{action}）',
  'common.install.planWarning': '  提示  {name}：{tool} {summary}',
  'common.install.dryRunDone': '未寫入（--dry-run）',
  'common.install.noneToConnect': '沒有要接入的平台：請依上方變數名稱提供存取金鑰',
  'common.install.confirmWithConflicts': '先解除安裝發現的衝突並接入這 {count} 個平台？[y/N] ',
  'common.install.confirmConnect': '接入這 {count} 個平台？[y/N] ',
  'common.install.notWritten': '未寫入',
  'common.install.conflictBlocked':
    '存在衝突（{tools}）：請執行 kioku clean {id}，或加上 --remove-conflicts',
  'common.install.conflictCleanIncomplete': '清理衝突未全部成功',

  // connect.ts
  'common.connect.orphanClientSuffix': '（用戶端 {name}）',
  'common.connect.orphanHint':
    '存取金鑰已簽發、但未能寫入：請前往管理介面的「設定 → 終端機與金鑰」撤銷它{client}，排除上述問題後重新執行',
  'common.connect.unsupportedConfigure': '平台 {id} 不支援自動寫入設定',
  'common.connect.batchNotice': '一次最多申請 {max} 個平台：分為 {batches} 批，每批確認一次',
  'common.connect.batchRequest': '本次申請 {count} 個平台：{names}',
  'common.connect.notSelectedOnPage': '確認頁上未勾選',
  'common.connect.legacyPlatformAuth': '{name}：瀏覽器授權',
  'common.connect.status.connected': '已接入',
  'common.connect.status.manual': '待完成',
  'common.connect.status.skipped': '略過',
  'common.connect.status.failed': '失敗',
  'common.connect.resultClient': '用戶端 {name}',
  'common.connect.resultWithDetail': '{name}（{detail}）',
  'common.connect.resultLine': '{status}：{names}',
  'common.connect.defaultWhere': '在終端機中',
  'common.connect.dshWhereInstallCmd':
    '先於 DeepSeek Harness 桌面端選單點擊「Manage dsh Command…」安裝命令，退出桌面端後在終端機中',
  'common.connect.dshWhereQuitDesktop': '先退出 DeepSeek Harness 桌面端後在終端機中',
  'common.connect.codexWhereIde': '在終端機中（使用 IDE 擴充功能內建 CLI）',
  'common.connect.codexWhereDesktop': '在終端機中（使用桌面端內建 CLI）',
  'common.connect.zcodeDesktopAfter':
    '純桌面端亦可在 ZCode 外掛市場新增本機路徑 {path} 安裝並啟用 kioku@kioku；{after}',
  'common.connect.stepHeader': '{name}（{where}執行）',
  'common.connect.stepServerUrl': '  服務位址填：{url}',
  'common.connect.stepAfter': '  接著：{after}',
  'common.connect.pluginStepsHeader': '接下來請手動安裝外掛，裝好後再執行 kioku 檢視狀態：',

  // login.ts
  'common.login.usage': `用法：kioku login <平台> [--server-url <位址>] [--no-browser] [--remove-conflicts]

透過瀏覽器授權為此平台簽發存取金鑰並完成設定，無須手動複製：終端機將顯示確認碼，
於 Kioku 管理介面的確認頁輸入後，選好場域、環境與權限並確認即可。

  <平台>               {platforms}
  --server-url <位址>  Kioku 的服務位址，例如 https://kioku.example.com（亦可用 KIOKU_SERVER_URL；已設定者沿用上次位址）
  --no-browser         不自動開啟瀏覽器，僅顯示網址
  --remove-conflicts   先解除安裝平台上既有的衝突記憶工具（Lore 及常見記憶 MCP）再繼續

僅在本人剛執行此命令時確認：確認後，本機將取得一個可依所選權限讀寫記憶的存取金鑰。
`,
  'common.login.orphanHint':
    '若確認頁已點擊確認，可能已簽發一個未被取走的存取金鑰：請前往管理介面的「設定 → 終端機與金鑰」撤銷它，再重新執行',
  'common.login.legacyServer': '服務端版本較舊，須逐一確認',
  'common.login.rejected': 'Kioku 拒絕了此次申請',
  'common.login.rejectedWithReason': 'Kioku 拒絕了此次申請：{reason}',
  'common.login.unsupportedRuntimeFamily':
    '目前 Kioku 服務端暫不支援 {name}（runtimeFamily: {family}）：請升級 Kioku 服務端後重試',
  'common.login.unsupportedByServer':
    '此 Kioku 尚未支援瀏覽器授權：請升級服務端，或改用 kioku setup 手動填入存取金鑰',
  'common.login.tooManyPending': '待確認的申請過多，請稍後再試',
  'common.login.denied': '申請已被拒絕，或確認後確認者權限已變更：未簽發存取金鑰',
  'common.login.expiredAfterMissed': '申請已不存在，未能取得存取金鑰。{hint}',
  'common.login.expired': '申請已過期，未等到確認：請重新執行 kioku login',
  'common.login.withHint': '{message}。{hint}',
  'common.login.approvedClient': '✓ 已確認：用戶端 {name}（{slug}）',
  'common.login.batchLimit': '一次申請 1 至 {max} 個平台',
  'common.login.approvedMany': '✓ 已確認，共簽發 {count} 個存取金鑰',
  'common.login.approvedNone': '✗ 已確認，但未簽發存取金鑰',
  'common.login.pluginManagedKey': '{name} 的存取金鑰須在其外掛設定中填寫，不經由 kioku login',

  // local.ts
  'common.local.unrecognizedVersion': '無法辨識版本號',
  'common.local.timeout': '逾時',
  'common.local.networkError': '網路錯誤',
  'common.local.tagNoteEdge':
    '# 未能取得最新正式版，改用 main 最新提交（edge），不保證穩定；可改為版本號（如 0.1.0）固定版本',
  'common.local.tagNoteRelease':
    '# 固定於 {imageTag}（產生時的最新正式版）。升級時修改此處，再執行 docker compose pull && docker compose up -d',
  'common.local.targetExistsUnreadable': '無法寫入 {file}（目標已存在且無法讀取）',
  'common.local.downloadFailed': '下載 {url} 失敗（{reason}）',
  'common.local.mkdirFailed': '無法建立目錄 {dir}（{kind}）',
  'common.local.dockerNotFound': '找不到 docker 命令',
  'common.local.composeUpFailed': 'docker compose up 未成功：\n{tail}',

  // sources.ts
  'common.sources.emptyContent': '沒有內容',
  'common.sources.contentTooLong': '正文超過 {max} 字，請拆分後再匯入',
  'common.sources.untitledMemory': '未命名記憶',
  'common.sources.isSymlink': '為符號連結，不讀取',
  'common.sources.notRegularFile': '不是一般檔案',
  'common.sources.fileTooLarge': '檔案過大，不讀取',
  'common.sources.unreadableFile': '無法讀取此檔案',
  'common.sources.notTextFile': '不是文字檔案',
  'common.sources.unterminatedFrontmatter': '檔案頭缺少結尾的 ---，無法區分正文',
  'common.sources.sectionSuffix': '{source}（第 {index} 段）',
  'common.sources.hermesMemoryTitle': 'Hermes 的記憶',
  'common.sources.hermesUserTitle': 'Hermes 記下的個人偏好',
  'common.sources.openclawDailyWithSuffix': '{date} 的筆記（{suffix}）',
  'common.sources.openclawDaily': '{date} 的筆記',
  'common.sources.openclawMemoryTitle': 'OpenClaw 的記憶',
  'common.sources.openclawUserTitle': 'OpenClaw 記下的個人偏好',
  'common.sources.name.claudeCode': 'Claude Code 的自動記憶',
  'common.sources.name.hermes': 'Hermes 的記憶檔案',
  'common.sources.name.openclaw': 'OpenClaw 工作區的記憶檔案',
  'common.sources.unsupported.codex':
    'Codex 內建的 Memories 存於其私有資料庫中，格式未公開而無法遷移；於本機預設為關閉狀態',
  'common.sources.unsupported.pi': 'pi 沒有內建的長期記憶',
  'common.sources.unsupported.omp': 'Oh My Pi 內建記憶預設關閉，暫不支援直接遷移其內部儲存',
  'common.sources.unsupported.dsh': 'DeepSeek Harness 沒有內建的長期記憶',
  'common.sources.unsupported.opencode': 'OpenCode 沒有內建的長期記憶檔案',
  'common.sources.unsupported.gemini': 'Gemini CLI 沒有內建的獨立長期記憶目錄',
  'common.sources.unsupported.agy': 'Antigravity 沒有內建的長期記憶檔案',
  'common.sources.unsupported.zcode': 'ZCode 沒有內建的可遷移長期記憶檔案',

  // import.ts
  'common.import.usage': `用法：kioku import --from <來源> [--path <目錄>] [--platform <平台>]
                [--dry-run] [-y|--yes] [--select] [--overwrite]

將用戶端內建的本機長期記憶遷入 Kioku：先列出每筆將寫入的標題與場景標籤，確認後才寫入。

  --from <來源>      {sources}
  --path <目錄>      不使用預設位置時指定（Claude Code 為 projects 目錄或某個專案的 memory 目錄）
  --platform <平台>  使用已設定用戶端的位址與存取金鑰（{platforms}）；省略時自動解析身分或環境變數
  --dry-run          僅列出計畫，不寫入
  -y, --yes          不詢問，直接寫入（非終端機執行時須加上）
  --select           在互動式終端機中逐筆勾選本次要寫入的記憶子集
  --overwrite        Kioku 中同名記憶已存在且內容不同時亦覆蓋（預設略過）

本機檔案不刪除、不修改。重複執行不會重複寫入：已遷入且內容未變者將略過。
未指定 --platform 時依環境變數 KIOKU_SERVER_URL/KIOKU_API_KEY 或本機預設用戶端身分解析。
指令檔案（AGENTS.md、CLAUDE.md）不是記憶，不遷移。
`,
  'common.import.missingFrom': '須指定來源：--from <來源>',
  'common.import.unknownSource': '不認識的來源 {from}，可用項目：{sources}',
  'common.import.invalidPlatform': '--platform 僅接受本機已儲存設定的用戶端，可用項目：{platforms}',
  'common.import.readonlyKey': '目前存取金鑰為唯讀，無法寫入記憶',
  'common.import.readFailed': '讀取失敗',
  'common.import.writeFailed': '寫入失敗',
  'common.import.kind.new': '新建',
  'common.import.kind.same': '已有，內容相同',
  'common.import.kind.differs': '已有，內容不同',
  'common.import.pendingReadFailed': '{count} 條讀取失敗',
  'common.import.headerTarget': 'Kioku：{url}，帳號 {account}，存取金鑰 {keyName}（{prefix}）',
  'common.import.sourceNotFound': '找不到{name}：{root} 不是目錄，請用 --path 指定位置',
  'common.import.sourceHeader': '來源：{name}（{root}）',
  'common.import.noMemories': '沒有可遷移的記憶',
  'common.import.duplicateTitle': '與前面一筆重名 {title}',
  'common.import.readFailedKind': '讀取失敗（{reason}）',
  'common.import.skippedItem': '不遷  {source}\n    {reason}',
  'common.import.overwriteNote': '覆蓋',
  'common.import.skipOverwriteNote': '略過，若須覆蓋請加 --overwrite',
  'common.import.summary':
    '新建 {created} 條，已有且相同 {same} 條，已有但不同 {differs} 條（{overwriteNote}），不遷 {skipped} 條',
  'common.import.writtenCount': '寫入 {count} 條',
  'common.import.failedItem': '未寫入  {title}\n    ← {source}\n    {reason}',
  'common.import.stoppedNote':
    '{reason}：尚有 {left} 條未寫入，重新執行將接續寫入（已寫入者會略過）',
  'common.import.localUntouched': '本機檔案未動。',
  'common.import.nothingToWrite': '沒有要寫入的項目',
  'common.import.selectRequiresTty': '--select 須在互動式終端機中執行',
  'common.import.selectRequiresNode': '--select 需要 Node.js 20.12 以上版本',
  'common.import.selectPrompt': '選擇本次要寫入的記憶',
  'common.import.nonTtyRequiresYes':
    '非終端機執行時須加上 --yes 才會寫入；請先用 --dry-run 檢視計畫',
  'common.import.confirmWrite': '寫入這 {count} 條？[y/N] ',

  // legacy.ts
  'common.legacy.opencodeSource': '舊外掛來源 {entry}',
  'common.legacy.opencodeOutdated': '舊版本 OpenCode 外掛',
  'common.legacy.dshSource': '舊 DeepSeek Harness 外掛來源 {spec}',
  'common.legacy.dshOutdated': '重構前的 DeepSeek Harness 外掛',
  'common.legacy.piSource': '舊擴充來源 {pkg}',
  'common.legacy.piOutdated': '重構前的 pi 外掛',
  'common.legacy.oldMarketplace': '舊外掛市場來源 lonelyman0108/kioku',
  'common.legacy.claudeOutdated': '重構前的 Claude Code 外掛',
  'common.legacy.codexOutdated': '重構前的 Codex 外掛',
  'common.legacy.agyOutdated': '重構前的 Antigravity 外掛',
  'common.legacy.agyVersionOutdated': '舊版本 Antigravity 外掛（{version}）',
  'common.legacy.ompOutdated': '舊版本 Oh My Pi 擴充功能',
  'common.legacy.ompVersionOutdated': '舊版本 Oh My Pi 擴充功能（{version}）',
  'common.legacy.geminiOutdated': '重構前的 Gemini CLI 擴充功能',
  'common.legacy.hermesOutdated': '重構前的 Hermes 記憶外掛',
  'common.legacy.openclawOutdated': '舊版本 OpenClaw 外掛',
  'common.legacy.zcodeVersionOutdated': '舊版本 ZCode 外掛（{version}）',
  'common.legacy.openclawStaleCache': '包含舊版工具清單的 OpenClaw 外掛快取',
  'common.legacy.ompStaleCache': '包含舊版工具清單的 Oh My Pi 擴充功能快取',
  'common.legacy.claudeRemoved': '已移除 Claude Code 舊外掛市場來源（{names}）',
  'common.legacy.claudeRemoveFailed':
    '未能自動移除 Claude Code 舊外掛市場來源，請於工作階段內手動移除',
  'common.legacy.claudeNoCmd':
    '找不到 claude 命令，請於 Claude Code 工作階段內先移除舊外掛市場來源',
  'common.legacy.codexRemoved': '已移除 Codex 舊外掛市場來源（{names}）',
  'common.legacy.codexRemoveFailed': '未能自動移除 Codex 舊外掛市場來源，請手動執行移除命令',
  'common.legacy.codexNoCmd': '找不到 codex 命令，請手動移除舊外掛市場來源',
  'common.legacy.opencodeReplaced': '已將 {file} 中的舊外掛來源替換為 {plugin}',
  'common.legacy.piRemoved': '已移除 pi 舊版擴充來源',
  'common.legacy.piRemoveFailed': '未能自動移除 pi 舊版擴充，請手動執行',
  'common.legacy.piNoCmd': '找不到 pi 命令，請手動移除舊版擴充',

  // installer.ts
  'common.installer.labelAgy': ' Antigravity 外掛',
  'common.installer.labelGemini': ' Gemini CLI 擴充功能',
  'common.installer.labelZcode': ' ZCode 外掛',
  'common.installer.labelOmp': ' Oh My Pi 擴充功能',
  'common.installer.manualDirExists': '{label}目錄已存在（手動管理：{dir}）',
  'common.installer.alreadyInstalledVersion': '{label}已安裝（版本 {version}）',
  'common.installer.bundleInstalled': '已安裝{label}至 {dir}',
  'common.installer.bundleUpgraded': '已更新{label}至 {dir}',
  'common.installer.agyReenabled': '已重新啟用 Antigravity 外掛（已解除 config.json 中的停用狀態）',
  'common.installer.agyEnabledSuffix': '{message}（並已在 config.json 中啟用）',
  'common.installer.agyT3Synced':
    '已同步 kioku 外掛連結至 {count} 個 T3 Code 的 Antigravity 設定目錄',
  'common.installer.agyT3SyncedSuffix': '{message}（並已同步 {count} 個 T3 Code 設定目錄）',
  'common.installer.unknownPlatform': '不認識的平台 {id}',
  'common.installer.alreadyInstalled': '{name} 外掛已安裝',
  'common.installer.opencodeUpgraded': '已更新 {count} 處 OpenCode 外掛設定為 {plugin}',
  'common.installer.opencodeUpgradedWithCache':
    '已更新 {count} 處 OpenCode 外掛設定為 {plugin}，並已清理舊快取',
  'common.installer.opencodeCacheCleared':
    '已清理舊版 OpenCode 外掛快取，重啟 OpenCode（桌面端或 CLI）後將自動拉取最新版',
  'common.installer.opencodeRegistered':
    'OpenCode 已於 opencode.json 中登記外掛（重啟桌面端或 CLI 生效）',
  'common.installer.opencodeRunConnect':
    '執行 kioku connect opencode（或 kioku setup opencode）自動寫入 opencode.json',
  'common.installer.claudeInstalled': '已安裝 Claude Code 外掛',
  'common.installer.claudeUpgraded': '已更新 Claude Code 外掛',
  'common.installer.claudeAutoInstallFailed':
    '未能自動安裝 Claude Code 外掛，請於 Claude Code 工作階段內手動執行',
  'common.installer.claudeAutoUpgradeFailed':
    '未能自動更新 Claude Code 外掛，請於 Claude Code 工作階段內手動執行',
  'common.installer.claudeNoCmdApp':
    '找不到可執行的 claude 命令，請於 Claude Code（IDE 擴充功能或桌面端 Code 分頁）工作階段內執行以下命令',
  'common.installer.claudeNoCmd': '找不到 claude 命令，請於 Claude Code 工作階段內執行以下命令',
  'common.installer.codexInstalled':
    '已安裝 Codex 外掛（開啟 Codex 於 /hooks 或桌面端 Settings > Hooks 中信任鉤子）',
  'common.installer.codexUpgraded':
    '已更新 Codex 外掛（開啟 Codex 於 /hooks 或桌面端 Settings > Hooks 中信任鉤子）',
  'common.installer.codexEmbeddedIdeInstallFailed':
    '未能透過 IDE 擴充功能內建 Codex CLI 自動安裝外掛，請手動執行',
  'common.installer.codexEmbeddedIdeUpgradeFailed':
    '未能透過 IDE 擴充功能內建 Codex CLI 自動更新外掛，請手動執行',
  'common.installer.codexEmbeddedDesktopInstallFailed':
    '未能透過桌面端內建 Codex CLI 自動安裝外掛，請手動執行',
  'common.installer.codexEmbeddedDesktopUpgradeFailed':
    '未能透過桌面端內建 Codex CLI 自動更新外掛，請手動執行',
  'common.installer.codexAutoInstallFailed': '未能自動安裝 Codex 外掛，請手動執行',
  'common.installer.codexAutoUpgradeFailed': '未能自動更新 Codex 外掛，請手動執行',
  'common.installer.codexNoCmdDesktop':
    '找不到可用的 codex 命令（桌面端未偵測到內建 CLI），請安裝 Codex CLI 後手動執行',
  'common.installer.codexNoCmdIde':
    '找不到可用的 codex 命令（IDE 擴充功能未偵測到內建 CLI），請安裝 Codex CLI 後手動執行',
  'common.installer.codexNoCmd': '找不到 codex 命令，請手動執行',
  'common.installer.geminiLinked': '已連結 Gemini CLI 擴充功能（{dir}）',
  'common.installer.geminiRelinked': '已重新連結 Gemini CLI 擴充功能（{dir}）',
  'common.installer.geminiInPlaceUpgraded': '已原地更新 Gemini CLI 擴充功能（{dir}）',
  'common.installer.geminiWinAfter':
    '{after}（Windows 下建立目錄連結須開啟系統「開發人員模式」或改用目錄複製）',
  'common.installer.geminiLinkFailed': '未能自動連結 Gemini CLI 擴充功能，請手動執行',
  'common.installer.geminiNoCmd': '找不到 gemini 命令，請手動執行',
  'common.installer.piInstalled': '已安裝 pi 擴充功能',
  'common.installer.piUpgraded': '已更新 pi 擴充功能',
  'common.installer.piInstallFailed': '未能自動安裝 pi 擴充功能，請手動執行',
  'common.installer.piNoCmd': '找不到 pi 命令，請手動執行',
  'common.installer.hermesInstalled': '已安裝 Hermes 記憶提供方',
  'common.installer.hermesUpgraded': '已更新 Hermes 記憶提供方',
  'common.installer.hermesInstallFailed': '未能自動安裝 Hermes 外掛，請手動執行',
  'common.installer.hermesNoCmdDesktop':
    '找不到 hermes 命令（Hermes 桌面端安裝記憶提供方須使用 hermes CLI，安裝後手動執行）',
  'common.installer.hermesNoCmd': '找不到 hermes 命令，請手動執行',
  'common.installer.openclawRestarted': '並重啟閘道',
  'common.installer.openclawRestartHint': '（若閘道正在執行，請手動執行 openclaw gateway restart）',
  'common.installer.openclawInstalled': '已安裝 OpenClaw 外掛{note}',
  'common.installer.openclawUpgraded': '已更新 OpenClaw 外掛{note}',
  'common.installer.openclawInstallFailed': '未能自動安裝 OpenClaw 外掛，請手動執行',
  'common.installer.openclawNoCmdDesktop':
    '找不到 openclaw 命令（OpenClaw 桌面端須透過 openclaw 命令列安裝外掛，安裝後手動執行）',
  'common.installer.openclawNoCmd': '找不到 openclaw 命令，請手動執行',
  'common.installer.zcodeNoCmdDesktop':
    '找不到 zcode 命令（已備妥本機外掛目錄 {dir}）：可於 ZCode 桌面端外掛市場新增此本機路徑並啟用 kioku，或安裝 zcode CLI 後手動執行',
  'common.installer.zcodeNoCmd': '找不到 zcode 命令，請手動執行',
  'common.installer.zcodeAfterDesktop':
    '純桌面端可於 ZCode「外掛市場」新增本機路徑 {dir} 安裝並啟用 kioku@kioku；{after}',
  'common.installer.zcodeAfterCli':
    '亦可於 ZCode 桌面端外掛市場新增本機路徑 {dir} 安裝並啟用 kioku；{after}',
  'common.installer.zcodeMarketFailed': '未能自動註冊 ZCode 外掛市場，請手動執行',
  'common.installer.zcodeInstalled': '已安裝並啟用 ZCode 外掛（{dir}）',
  'common.installer.zcodeUpgraded': '已更新並啟用 ZCode 外掛（{dir}）',
  'common.installer.zcodeInstallFailed': '未能自動安裝或啟用 ZCode 外掛，請手動執行',
  'common.installer.dshAlready': 'DeepSeek Harness 外掛已安裝（profile：{profiles}）',
  'common.installer.dshInstalled': '已安裝 DeepSeek Harness 外掛（profile：{profiles}）',
  'common.installer.dshUpgraded': '已更新 DeepSeek Harness 外掛（profile：{profiles}）',
  'common.installer.dshDoneNote': '（已完成：{profiles}）',
  'common.installer.dshLockHint': '；若桌面端正在執行，請先退出 DeepSeek Harness 桌面端後重試',
  'common.installer.dshAutoInstallFailed':
    '未能自動安裝 DeepSeek Harness 的 {profiles} profile 外掛{doneNote}{lockHint}',
  'common.installer.dshAutoUpgradeFailed':
    '未能自動更新 DeepSeek Harness 的 {profiles} profile 外掛{doneNote}{lockHint}',
  'common.installer.dshDesktopAfter': '請先退出 DeepSeek Harness 桌面端，執行上述命令後重啟生效',
  'common.installer.dshNoCmdDesktop':
    '找不到 dsh 命令，請於 DeepSeek Harness 桌面端選單點擊「Manage dsh Command…」安裝命令列後，退出桌面端再執行',
  'common.installer.dshNoCmdDesktopAfter':
    '桌面端使用 desktop profile（執行前請先退出桌面端避免鎖衝突），CLI 使用 web、tui 等 profile',
  'common.installer.dshNoCmd': '找不到 dsh 命令，請安裝 dsh 後於目標 profile 上執行',
  'common.installer.dshPerProfile':
    'DeepSeek Harness 須依 profile 分別安裝擴充功能，請於要使用的 profile 上執行',
  'common.installer.handshakeFailed': '✗ 連通測試失敗：{problem}',
  'common.installer.unknownError': '未知錯誤',
  'common.installer.credInject': '僅憑證注入',
  'common.installer.credReveal': '憑證注入與讀取明文',
  'common.installer.credDenied': '禁止憑證',
  'common.installer.credDisabled': '憑證已停用',
  'common.installer.allRealms': '全部場域',
  'common.installer.someRealms': '場域 {realms}',
  'common.installer.generalOnly': '僅通用記憶',
  'common.installer.envNote': ' · 環境 {envs}',
  'common.installer.mcpNote': ' · MCP 工具 {count} 個',
  'common.installer.handshakeOk': '✓ 握手成功：{name}（{prefix}） · 帳號 {account}{mcpNote}',

  // conflicts.ts
  'common.conflicts.unknownMemoryTool': '疑似記憶 MCP',
  'common.conflicts.unknownMemoryHint': '未命中已知記憶服務套件名，確認無須使用後可手動刪除',
  'common.conflicts.readFailedSimple': '無法讀取 {file}',
  'common.conflicts.jsoncHint': '清理 .jsonc 時會依標準 JSON 重新排版並移除註解',
  'common.conflicts.jsoncDoneNote': '（已依標準 JSON 重新排版並移除註解）',
  'common.conflicts.removedFromFile': '已從 {file} 移除 {label}{note}',
  'common.conflicts.missingInFile': '{file} 中的 {name} 已不存在',
  'common.conflicts.hookSummary': '{file} 中的 {tool} 鉤子',
  'common.conflicts.noHooksInFile': '{file} 已無 hooks',
  'common.conflicts.hookAlreadyGone': '{tool} 鉤子已不存在',
  'common.conflicts.hookRemoved': '已從 {file} 移除 {tool} 鉤子',
  'common.conflicts.symlinkRemoved': '已移除符號連結 {target}',
  'common.conflicts.uninstalledTarget': '已解除安裝 {target}',
  'common.conflicts.targetGone': '{target} 已不存在',
  'common.conflicts.removeFailedTarget': '無法移除 {target}',
  'common.conflicts.dirRemoved': '已移除目錄 {target}',
  'common.conflicts.dirUnmanaged': '{summary}（非符號連結且缺少託管標記，未自動刪除）',
  'common.conflicts.unexpectedFileType': '{summary}（非預期檔案類型，未自動刪除）',
  'common.conflicts.pluginCache': '外掛快取 {path}',
  'common.conflicts.namedHookSummary': '鉤子 {hook}（{file}）',
  'common.conflicts.namedHookGone': '{file} 中的鉤子 {hook} 已不存在',
  'common.conflicts.namedHookRemoved': '已從 {file} 移除鉤子 {hook}',
  'common.conflicts.toolNamedHookSummary': '{file} 中的 {tool} 鉤子（{hook}）',
  'common.conflicts.toolNamedHookRemoved': '已從 {file} 移除 {tool} 鉤子（{hook}）',
  'common.conflicts.fieldEntrySummary': '{file} 的 {field} 中的 {entry}',
  'common.conflicts.fieldGone': '{file} 的 {field} 已不存在',
  'common.conflicts.entryGone': '{entry} 已不存在',
  'common.conflicts.fieldEntryRemoved': '已從 {file} 移除 {field} 中的 {entry}',
  'common.conflicts.includeOnlySummary': '{file} 的 {field}（{entry}）的 include_only 中的 {item}',
  'common.conflicts.includeOnlyRemoved': '已從 {file} 的 {field} 移除 include_only 中的 {item}',
  'common.conflicts.pluginDir': '外掛目錄 {dir}',
  'common.conflicts.pluginConfig': '外掛設定 plugins.{key}（{file}）',
  'common.conflicts.pluginConfigRemoved': '已從 {file} 移除 plugins.{key}',
  'common.conflicts.pluginConfigGone': '{file} 中的 plugins.{key} 已不存在',
  'common.conflicts.geminiExt': 'Gemini 擴充功能 {dir}',
  'common.conflicts.pluginInFile': '外掛 {pluginId}（{file}）',
  'common.conflicts.claudeUninstalled': '已解除安裝 Claude Code 外掛 {pluginId}',
  'common.conflicts.envKeysSummary': '{file} 中的環境變數 {keys}',
  'common.conflicts.envSectionGone': '{file} 中的 env 已不存在',
  'common.conflicts.envCleaned': '環境變數已清理',
  'common.conflicts.envRemoved': '已從 {file} 移除 Lore 環境變數',
  'common.conflicts.installedPluginInFile': '已安裝外掛 {pluginId}（{file}）',
  'common.conflicts.guidanceFile': '指引檔案 {file}',
  'common.conflicts.deletedFile': '已刪除 {file}',
  'common.conflicts.loreImportLine': '{file} 中的 lore-guidance.md 匯入行',
  'common.conflicts.importLineGone': '匯入行已不存在',
  'common.conflicts.loreImportRemoved': '已從 {file} 移除 lore-guidance.md 匯入行',
  'common.conflicts.manualLoreGuidance': '{file} 中仍有手寫的 Lore 指引（未自動修改）',
  'common.conflicts.codexPluginUninstalled': '已解除安裝 Codex 外掛 {name}',
  'common.conflicts.codexMarketplaceRemoved': '已移除 Codex 外掛市場 {name}',
  'common.conflicts.codexMcpRemoved': '已移除 Codex MCP {name}',
  'common.conflicts.sectionGone': '[{section}] 已不存在',
  'common.conflicts.sectionRemoved': '已從 {file} 移除 [{section}]',
  'common.conflicts.codexInlineToml':
    '{file} 中以行內表或帶點鍵定義了 {name}（未自動修改，須手動刪除）',
  'common.conflicts.codexInlineHint': '可執行 {cmd} mcp remove {name}，或手動編輯 config.toml',
  'common.conflicts.marketEntrySummary': '外掛市場條目 {name}（{file}）',
  'common.conflicts.noPluginsInFile': '{file} 已無 plugins',
  'common.conflicts.marketEntryRemoved': '已從 {file} 移除外掛市場條目 {name}',
  'common.conflicts.localMarketplace': '本機外掛市場 {path}',
  'common.conflicts.hooksDir': '鉤子目錄 {path}',
  'common.conflicts.pluginFile': '外掛檔案 {target}',
  'common.conflicts.missingManagedMarker': '{target} 沒有 {label}託管標記（未自動刪除）',
  'common.conflicts.opencodePluginEntry': '{file} 的 plugin 中的 {entry}',
  'common.conflicts.opencodeCompatState': 'OpenCode 相容回復狀態 {path}',
  'common.conflicts.opencodeCompatRestoreFailed': '還原 {path} 失敗',
  'common.conflicts.opencodeCompatRestored': '已還原 OpenCode 相容設定',
  'common.conflicts.opencodeCompatMissingPython':
    '發現 {path}（缺少 python 或輔助腳本，請檢查 oh-my-openagent 設定）',
  'common.conflicts.openclawPlugin': 'OpenClaw 外掛 {id}（{file}）',
  'common.conflicts.openclawPluginGone': 'OpenClaw 外掛 {id} 已不存在',
  'common.conflicts.openclawRestartGateway': '（若 OpenClaw 閘道或桌面端正在執行，請重啟生效）',
  'common.conflicts.openclawRestartDesktop': '（若 OpenClaw 桌面端或閘道正在執行，請重啟生效）',
  'common.conflicts.openclawCleaned': '已清理 OpenClaw 外掛 {id}{note}',
  'common.conflicts.extDir': '擴充目錄 {dir}',
  'common.conflicts.piExt': 'pi 擴充功能 {target}',
  'common.conflicts.piPackageEntry': '{file} 的 packages 中的 {source}',
  'common.conflicts.piExtRemoved': '已移除 pi 擴充功能 {source}',
  'common.conflicts.ompExt': 'Oh My Pi 擴充功能 {target}',
  'common.conflicts.ompPluginDup': '{file} 中透過 omp plugin 重複安裝了 {pkg}',
  'common.conflicts.ompPluginThirdParty': '{file} 中透過 omp plugin 安裝了記憶外掛 {pkg}',
  'common.conflicts.ompPluginDupHint': '執行 omp plugin uninstall {pkg} 以避免衝突或重複載入',
  'common.conflicts.ompManualDir': '手動維護的 Oh My Pi 擴充目錄 {dir}（缺少託管標記）',
  'common.conflicts.ompManualDirHint':
    'kioku upgrade omp 不會覆蓋手動目錄，如需託管更新請移除後重裝',
  'common.conflicts.ompSharedPiDir':
    'PI_CODING_AGENT_DIR 使 Oh My Pi 與 pi 共用目錄 {dir}，兩邊擴充可能互相載入',
  'common.conflicts.ompSharedPiDirHint': '建議改用 PI_CONFIG_DIR 或 OMP_PROFILE 隔離 Oh My Pi 目錄',
  'common.conflicts.ompBuiltinMemoryTool': 'Oh My Pi 內建記憶',
  'common.conflicts.ompBuiltinMemorySummary': '{file} 中啟用了 memory.backend: {backend}',
  'common.conflicts.ompBuiltinMemoryHint': '建議將 memory.backend 設為 off，避免與 Kioku 重複記錄',
  'common.conflicts.packagesGone': 'packages 已不存在',
  'common.conflicts.alreadyGone': '已不存在',
  'common.conflicts.dshManagedBlock': '{file} 中的 Lore 託管區塊',
  'common.conflicts.dshManagedBlockGone': 'Lore 託管區塊已不存在',
  'common.conflicts.dshManagedBlockRemoved': '已從 {file} 移除 Lore 託管區塊',
  'common.conflicts.dshUnmanagedServer': '{file} 中有非託管的 serverName: {name}（未自動修改）',
  'common.conflicts.dshProfilePlugin': 'profile {profile} 外掛 {pkg}（{file}）',
  'common.conflicts.dshLockDesktopHint':
    '：若 DeepSeek Harness 桌面端正在執行，請先完全退出後再重試，或手動執行 ',
  'common.conflicts.dshManualHint': '，可手動執行 ',
  'common.conflicts.dshUninstallFailed':
    '解除安裝 DeepSeek Harness 外掛 {pkg}（{profile} profile）未成功{hint}{cmd}',
  'common.conflicts.dshUninstalled': '已從 DeepSeek Harness（{profile} profile）解除安裝 {pkg}',
  'common.conflicts.dshNoCmdDesktop':
    '找不到 dsh 命令：請於 DeepSeek Harness 桌面端選單啟用 Manage dsh Command，或退出桌面端後執行 {cmd}',
  'common.conflicts.dshNoCmd': '找不到 dsh 命令，請手動執行 {cmd}',
  'common.conflicts.hermesSkill': 'Hermes 技能 {target}',
  'common.conflicts.hermesPlugin': 'Hermes 外掛 {target}',
  'common.conflicts.hermesEnvKeys': '{file} 中的 {keys}',
  'common.conflicts.hermesProvider': 'Hermes 目前記憶提供方為 {provider}',
  'common.conflicts.hermesClearFailed': '清除 Hermes 的 memory.provider 未成功',
  'common.conflicts.hermesCleared': '已清除 Hermes 的 memory.provider（原為 {provider}）',
  'common.conflicts.hermesYamlProvider': '{file} 中的記憶提供方為 {provider}',
  'common.conflicts.hermesNoCmdHint':
    '找不到 hermes 命令：請於 Hermes 桌面端設定或 {file} 中修改記憶提供方，或重新接入',
  'common.conflicts.hermesYamlMcp': '{file} 的 mcp_servers.{name}（未自動修改 YAML）',
  'common.conflicts.hermesYamlMcpHint': '手動從 {file} 的 mcp_servers 中移除 {name}',
  'common.conflicts.zcodeDisabledFallback':
    '已從設定停用 ZCode 外掛 {pluginId}（找不到 zcode 命令，請於 ZCode 桌面端外掛管理介面徹底解除安裝）',
  'common.conflicts.zcodeUninstalled': '已解除安裝 ZCode 外掛 {pluginId}',
  'common.conflicts.zcodeUninstallFailed': '解除安裝 ZCode 外掛 {pluginId} 未成功',
  'common.conflicts.zcodeNoCmdHint':
    '找不到 zcode 命令：可於 ZCode 桌面端外掛管理介面解除安裝 {pluginId}，或安裝 CLI 後執行 zcode plugins uninstall {pluginId}',
  'common.conflicts.cleanFailed': '清理失敗：{summary}',
  'common.conflicts.prefixClean': '  清理',
  'common.conflicts.prefixNote': '  提示',
  'common.conflicts.formatLine': '{prefix}  [{platform}] {tool}：{summary}{hint}',
  'common.conflicts.ensureFound': '發現衝突的記憶工具（{platformName}）：',
  'common.conflicts.ensureDryRunRemove': '將先清理以上 {count} 項衝突',
  'common.conflicts.ensureDryRunWarn':
    '注意：存在衝突，寫入前須先清理（執行 kioku clean {platformId}，或加上 --remove-conflicts）',
  'common.conflicts.ensureBlocked':
    '{platformName} 存在衝突的記憶工具，未繼續：請先執行 kioku clean {platformId}，或加上 --remove-conflicts',
  'common.conflicts.ensureConfirm': '先解除安裝這些衝突再繼續？[y/N] ',
  'common.conflicts.ensureIncomplete': '清理 {platformName} 上的衝突未全部成功，已停止',
} as const satisfies Record<keyof typeof zhCN, string>
