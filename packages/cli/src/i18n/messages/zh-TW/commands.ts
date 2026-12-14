// CLI 子命令文案（繁體中文）

import type { commandMessages as zhCN } from '../zh-CN/commands.ts'

export const commandMessages = {
  'commands.noWizard': '互動式精靈需要 Node.js 20.12 以上版本。',

  // lang.ts
  'commands.lang.usage': `用法：kioku lang [auto | zh-CN | zh-TW | en] [--json]

檢視或設定 Kioku 命令列與外掛的顯示語言（儲存至 config.json）。

  kioku lang          檢視目前語言與設定來源（於終端機內可互動選擇）
  kioku lang zh-CN    設為简体中文
  kioku lang zh-TW    設為繁體中文
  kioku lang en       設為 English
  kioku lang auto     恢復跟隨系統環境自動偵測
  --json              以 JSON 格式輸出結果
`,
  'commands.lang.current': '目前語言：{name}（{locale}）',
  'commands.lang.saved': '已將語言偏好設為 {name}（{value}），儲存至 {file}',
  'commands.lang.savedAuto':
    '已將語言偏好設為跟隨系統（auto），目前解析為 {name}（{locale}），儲存至 {file}',
  'commands.lang.tooManyArgs': '最多只能指定一個語言選項',
  'commands.lang.selectPrompt': '選擇顯示語言',
  'commands.lang.preferenceAuto': '跟隨系統（auto）',
  'commands.lang.preferenceExplicit': '{name}（{value}）',
  'commands.lang.preferenceLine': '已儲存偏好：{preference}',
  'commands.lang.sourceLine': '目前來源：{source}',
  'commands.lang.configFileLine': '設定檔：{file}',
  'commands.lang.source.flag': '命令列參數（--lang / --locale）',
  'commands.lang.source.env': '環境變數（KIOKU_LANG / KIOKU_LOCALE）',
  'commands.lang.source.config': '本機設定檔（config.json）',
  'commands.lang.source.system': '系統環境自動偵測',
  'commands.lang.source.default': '預設語言',

  // 子命令共用文案
  'commands.common.missingServerUrl': '--server-url 後面須填寫位址',
  'commands.common.unknownOption': '不認識的選項 {arg}',
  'commands.common.unknownArg': '不認識的參數 {arg}',
  'commands.common.unknownPlatform': '不認識的平台 {arg}，可用項目：{platforms}',
  'commands.common.serverUrlRequired': '須提供服務位址：--server-url https://kioku.example.com',
  'commands.common.unknownError': '未知錯誤',
  'commands.common.httpStatus': 'Kioku 回傳 HTTP {status}',
  'commands.common.invalidResponse': 'Kioku 的回應格式不對',
  'commands.common.missingPlatformFlag': '--platform 後面須填寫用戶端名稱',
  'commands.common.mcpToolsRefreshed': '已重新整理 MCP 工具清單（{count} 個工具）',
  'commands.common.mcpHandshakeOk': 'MCP 握手正常（{count} 個工具）',
  'commands.common.mcpToolsFailed': '無法取得 MCP 工具清單（{reason}）',

  // status.ts
  'commands.status.usage': `用法：kioku status [--server-url <位址>] [--check-update] [--json]

檢視 Kioku 服務端連線狀態與本機各用戶端的接入、外掛與內建記憶停用現況。

  --server-url <位址>  指定要核對的 Kioku 位址
  --check-update       向 npm 倉庫核對 CLI 與各外掛最新版本
  --json               以 JSON 格式輸出（不含存取金鑰）
`,
  'commands.status.noServerUrl':
    '尚未設定服務位址（執行 kioku 進入控制台設定、kioku local up 本機啟動，或傳入 --server-url）',
  'commands.status.unreachable': '無法連線（{problem}）',
  'commands.status.reachable': '可連線',
  'commands.status.version': '版本 {version}',
  'commands.status.needsSetup': '尚未初始化（請於管理介面建立第一位管理員）',
  'commands.status.noPlatforms': '暫未偵測到已安裝或已設定的受支援用戶端',
  'commands.status.connected': '已接入',
  'commands.status.configOnly': '未找到程式',
  'commands.status.absent': '用戶端不存在',
  'commands.status.surface': '形態 {surfaces}',
  'commands.status.canWrite': '可寫入',
  'commands.status.readOnly': '唯讀',
  'commands.status.credentialsInject': '僅憑證注入',
  'commands.status.credentialsReveal': '憑證注入與讀取明文',
  'commands.status.credentialsDenied': '禁止憑證',
  'commands.status.credentialsDisabled': '憑證已停用',
  'commands.status.credentialsFeatureDisabled': '託管憑證：已停用',
  'commands.status.envs': '環境 {envs}',
  'commands.status.allRealms': '全部場域',
  'commands.status.realms': '場域 {realms}',
  'commands.status.generalOnly': '僅通用記憶',
  'commands.status.pendingDreamCount': '待整理建議 {count} 筆',
  'commands.status.configOnlyTag': '{name}（僅設定）',
  'commands.status.uninstalledSummary': '未偵測到用戶端（{count} 個）：{names}',
  'commands.status.boxTitle': 'Kioku 狀態',
  'commands.status.sectionServer': '服務端',
  'commands.status.sectionClients': '本機用戶端',
  'commands.status.sectionUpdates': '更新檢查',

  // manage.ts: connect
  'commands.connect.usage': `用法：kioku connect [平台…] [--server-url <位址>] [--no-browser] [--no-install] [--remove-conflicts]

一站式將平台接入 Kioku：瀏覽器授權簽發存取金鑰、寫入本機設定並停用內建長期記憶、
自動嘗試安裝對應平台外掛，並完成 whoami 與 MCP 工具清單握手驗證。

  [平台…]             {platforms}；在終端機中省略時將互動多選已安裝的平台
  --server-url <位址>  Kioku 的服務位址（亦可使用 KIOKU_SERVER_URL；已設定者沿用上次位址）
  --no-browser         不自動開啟瀏覽器，僅顯示確認碼與網址
  --no-install         略過自動安裝外掛步驟，僅寫入設定並停用內建記憶
  --remove-conflicts   先解除安裝平台上既有的衝突記憶工具（Lore 及常見記憶 MCP）再繼續
`,
  'commands.connect.missingPlatform':
    '須指定要接入的用戶端（{platforms}），或在終端機內執行以互動選擇',
  'commands.connect.wizardUnavailable': '互動式精靈無法使用',
  'commands.connect.serverUrlPrompt': 'Kioku 的服務位址',
  'commands.connect.selectPlatformsPrompt': '選擇要接入的平台',
  'commands.connect.hintConfigOnly': '僅發現設定，未找到程式',
  'commands.connect.hintAbsent': '本機未偵測到',
  'commands.connect.verifyHeader': '外掛與連線驗證：',

  // manage.ts: disconnect
  'commands.disconnect.usage': `用法：kioku disconnect <平台…|--all> [--purge] [--dry-run] [-y|--yes]

中斷一個或多個平台與 Kioku 的設定接入：還原內建長期記憶設定並刪除本機憑證設定，預設保留已安裝外掛。
若須一併解除安裝外掛，請加上 --purge 或改用 kioku uninstall。

  <平台…>    {platforms}
  --all      中斷全部已接入或殘留 Kioku 設定的平台
  --purge    同時解除安裝已安裝的 Kioku 外掛
  --dry-run  僅預覽要清理的設定，不修改檔案
  -y, --yes  略過互動確認直接執行
`,
  'commands.disconnect.tooManyPlatforms': '每次只能指定一個平台',
  'commands.disconnect.missingPlatform': '須指定至少一個平台或 --all（{platforms}）',
  'commands.disconnect.nonInteractiveRequiresYes':
    '於非終端機執行時須加上 --yes 才可中斷；可先用 --dry-run 預覽',
  'commands.disconnect.confirmPrompt': '確認中斷 {name} 與 Kioku 的連線？[y/N] ',
  'commands.disconnect.noChanges': '未做更動',
  'commands.disconnect.removedManagedAgy': '已移除託管安裝的 Antigravity 外掛目錄',

  // manage.ts: uninstall
  'commands.uninstall.usage': `用法：kioku uninstall <平台…|--all> [--keep-plugin] [--keep-config] [--dry-run] [-y|--yes]

完整解除安裝一個或多個平台的 Kioku 外掛與設定，並還原平台內建長期記憶設定。
已於服務端簽發的存取金鑰不會自動撤銷；首次修改前產生的 .kioku-backup 原始備份檔案會保留。

  <平台…>        {platforms}
  --all          解除安裝全部已接入或已安裝 Kioku 外掛的平台
  --keep-plugin  僅撤銷設定，保留外掛
  --keep-config  僅解除安裝外掛，保留本機設定
  --dry-run      僅預覽計畫，不修改檔案
  -y, --yes      略過互動確認直接執行
`,
  'commands.uninstall.keepBothConflict': '--keep-plugin 與 --keep-config 不能同時使用',
  'commands.uninstall.missingPlatform': '須指定至少一個平台或 --all（{platforms}）',
  'commands.uninstall.noTargets': '找不到須清理的 Kioku 設定或外掛',
  'commands.uninstall.nonInteractiveRequiresYes':
    '於非終端機執行時須加上 --yes 才可解除安裝；可先用 --dry-run 預覽',
  'commands.uninstall.confirmPrompt': '確認解除安裝 {names} 的 Kioku 外掛與設定？[y/N] ',
  'commands.uninstall.dryRunPlugin': '  解除安裝外掛：{name}',
  'commands.uninstall.revokeKeyWithPrefix':
    '{name} 的存取金鑰（{prefix}）未自動撤銷，可前往 {url} 撤銷',
  'commands.uninstall.revokeKeyNoPrefix': '{name} 的存取金鑰未自動撤銷，可前往 {url} 撤銷',
  'commands.uninstall.backupHint': '原始備份檔案已保留：{files}',

  // manage.ts: upgrade
  'commands.upgrade.usage': `用法：kioku upgrade [平台…] [--all] [--check] [--no-sync-config] [--dry-run] [--json]

檢查或升級已接入平台的 Kioku 外掛，預設冪等同步託管設定，並重新整理本機 MCP 工具清單快取。

  [平台…]           {platforms}；省略時處理所有已接入或已安裝外掛的平台
  --all             包含全部支援的平台
  --check           強制連線檢查 CLI 與外掛最新版本，不執行安裝
  --no-sync-config  升級外掛時不同步託管設定
  --dry-run         僅預覽計畫步驟，不修改檔案
  --json            以 JSON 格式輸出（僅可搭配 --check 使用）
`,
  'commands.upgrade.noTargets': '找不到已接入或已安裝 Kioku 外掛的平台',
  'commands.upgrade.noMcpTools': '未取得任何 MCP 工具',
  'commands.upgrade.jsonRequiresCheck': '--json 只能與 --check 一起使用',
  'commands.upgrade.neverChecked': '尚未檢查',
  'commands.upgrade.checkedJustNow': '剛剛',
  'commands.upgrade.checkedMinutesAgo': '{count} 分鐘前',
  'commands.upgrade.checkedHoursAgo': '{count} 小時前',
  'commands.upgrade.errTimeout': '請求逾時',
  'commands.upgrade.errAborted': '請求已中止',
  'commands.upgrade.errRedirect': '倉庫發生跳轉（HTTP {status}），已拒絕跟隨',
  'commands.upgrade.errHttp': '倉庫回傳 HTTP {status}',
  'commands.upgrade.errInvalidResponse': '倉庫回傳格式無效',
  'commands.upgrade.errInvalidRegistry': '倉庫位址無效',
  'commands.upgrade.errNetwork': '網路錯誤',
  'commands.upgrade.checkHeader': '版本檢查（{time}）：',
  'commands.upgrade.checkFailed': '更新檢查失敗：{reason}',
  'commands.upgrade.cliOutdated': 'CLI 有新版本：v{current} → v{target}',
  'commands.upgrade.cliUpToDate': 'CLI 已是最新（v{current}）',
  'commands.upgrade.cliAhead': 'CLI 版本高於公開版（v{current}）',
  'commands.upgrade.cliUnknown': 'CLI 目前 v{current}（未取得遠端版本）',
  'commands.upgrade.cliUpgradeCmd': '升級 CLI：{cmd}',
  'commands.upgrade.cliBehindHint': '內建外掛隨 CLI 打包，請先升級 CLI：{cmd}',
  'commands.upgrade.cliBehindHintWithVer': 'CLI 有新版本（v{target}），升級命令：{cmd}',
  'commands.upgrade.itemOutdated': 'v{installed} → v{target}（可更新）',
  'commands.upgrade.itemUpToDate': 'v{installed}（已是最新）',
  'commands.upgrade.itemAhead': 'v{installed}（高於公開版）',
  'commands.upgrade.itemNotInstalled': '未安裝外掛',
  'commands.upgrade.itemUnknown': '版本未知',
  'commands.upgrade.itemLegacy': '偵測到舊版外掛或快取',
  'commands.upgrade.itemDrift': '託管設定待同步',
  'commands.upgrade.itemT3Sync': '{count} 個 T3 Code 設定目錄尚未同步外掛',
  'commands.upgrade.allUpToDate': 'CLI 與已偵測外掛均為最新版本',
  'commands.upgrade.dryRunSyncConfig': '同步託管設定',
  'commands.upgrade.dryRunRemoveLegacy': '移除舊版外掛來源',
  'commands.upgrade.dryRunPlugin': '更新或安裝外掛',
  'commands.upgrade.dryRunMcp': '重新整理 MCP 工具清單並握手',
  'commands.upgrade.syncConfigWarn': '同步託管設定未完成：{reason}',

  // manage.ts: open
  'commands.open.usage': `用法：kioku open [--server-url <位址>]

於預設瀏覽器中開啟 Kioku 管理介面（位址取自 --server-url、KIOKU_SERVER_URL 或已接入平台設定）。

  --server-url <位址>  指定要開啟的 Kioku 位址
`,
  'commands.open.hintSuffix': '（{hint}）',
  'commands.open.noServerUrl':
    '尚未設定 Kioku 服務位址：請執行 kioku 設定服務位址、以 --server-url 指定，或先執行 kioku connect{suffix}',
  'commands.open.opening': '正在於瀏覽器開啟 {url}',

  // manage.ts: local
  'commands.local.usage': `用法：kioku local [up|down|status|logs] [--dir <目錄>]

使用 Docker Compose 於本機執行與管理 Kioku 服務端（僅監聽 127.0.0.1:{port}）。

  up      準備 compose.yaml / .env 並於背景啟動服務，等待健康檢查通過（省略子命令時預設為 up）
  down    停止本機 Docker Compose 服務
  status  檢視容器執行、健康檢查與管理員初始化狀態
  logs    檢視 kioku 容器最近 50 行日誌
  --dir   指定部署目錄（預設為 ~/kioku）
`,
  'commands.local.missingDir': '--dir 後面須填寫目錄',
  'commands.local.tooManyActions': '最多只能指定一個動作',
  'commands.local.unknownAction': '不認識的動作 {arg}（支援 up、down、status、logs）',
  'commands.local.versionUnknown': '版本未知',
  'commands.local.statusOlderGen': '舊版服務端（{version}），須先升級服務端映像檔',
  'commands.local.statusNewerGen': '服務端介面（第 {generation} 代）較目前命令列新，須升級命令列',
  'commands.local.statusDbUnavailable': '資料庫暫時無法連線',
  'commands.local.statusReady': '{url}（就緒）',
  'commands.local.statusNotReady': '未就緒',
  'commands.local.boxTitle': '本機 Kioku 服務',
  'commands.local.fieldDir': '目錄：{dir}',
  'commands.local.fieldContainer': '容器：{state}',
  'commands.local.containerRunning': '執行中',
  'commands.local.containerStopped': '已停止',
  'commands.local.containerNone': '未建立',
  'commands.local.fieldHealth': '健康：{health}',
  'commands.local.fieldVersion': '版本：{version}',
  'commands.local.fieldInit': '初始化：{state}',
  'commands.local.initDone': '已完成',
  'commands.local.initPending': '待建立第一位管理員',
  'commands.local.noCompose': '找不到 docker compose',
  'commands.local.noComposeFile': '{dir} 中沒有 compose.yaml',
  'commands.local.downFailed': 'docker compose down 未成功',
  'commands.local.stopped': '已停止 {dir} 中的 Kioku',
  'commands.local.logsFailed': '讀取日誌失敗',
  'commands.local.alreadyRunning': '本機 {port} 連接埠上已有 Kioku 正在執行：{url}',
  'commands.local.noComposeInstallHint':
    '找不到 docker compose：請先安裝 Docker（含 compose 外掛）再試',
  'commands.local.portBusy':
    '連接埠 {port} 已被其他程式佔用：請先停止該程式，或修改 compose.yaml 中的連接埠後再啟動',
  'commands.local.preparedDir': '已準備目錄 {dir}（版本 {tag}）',
  'commands.local.starting': '正在執行 docker compose up -d…',
  'commands.local.startTimeout':
    'Kioku 於 3 分鐘內未就緒：請執行 kioku local logs --dir {dir} 查看原因',
  'commands.local.ready': 'Kioku 已就緒：{url}',
  'commands.local.setupPendingTitle': '待完成初始化',
  'commands.local.setupCodeLine': '初始化碼：{code}',
  'commands.local.setupOpenLine': '於瀏覽器中開啟 {url} 完成初始化',
  'commands.local.setupLogsHint': '檢視初始化碼日誌：kioku local logs --dir {dir}',

  // memory.ts
  'commands.memory.dim.topic': '主題',
  'commands.memory.dim.project': '專案',
  'commands.memory.dim.env': '環境',
  'commands.memory.dim.realm': '場域',
  'commands.memory.dim.runtime': '用戶端',
  'commands.memory.dim.kind': '類型',
  'commands.memory.kind.entry': '正式記憶',
  'commands.memory.kind.episode': '工作階段摘要',
  'commands.memory.kind.episodeAlt': '會話摘要',
  'commands.memory.clearKeyword': '清除',
  'commands.memory.via.semantic': '語意',
  'commands.memory.via.fulltext': '全文',
  'commands.memory.via.link': '雙鏈',
  'commands.memory.via.exact': '精確',
  'commands.memory.bootMode.none': '按需召回',
  'commands.memory.bootMode.index': '目錄常駐',
  'commands.memory.bootMode.full': '全文常駐',
  'commands.memory.missingTopic': '--topic 後面須填寫主題標籤',
  'commands.memory.invalidTopic': '主題標籤格式不對：{value}',
  'commands.memory.missingSceneTag': '{flag} 後面須填寫標籤識別碼',
  'commands.memory.invalidSceneTag': '{flag} 標籤格式不對：{value}',
  'commands.memory.expectedVersionInt': '--expected-version 須為整數',
  'commands.memory.expectedVersionPositive': '--expected-version 須為正整數',
  'commands.memory.invalidValidTo':
    '--valid-to 須為含時區的 ISO 8601 時間（例如 2026-12-31T23:59:00+08:00 或 2026-12-31T15:59:00Z）',
  'commands.memory.errForbidden': '目前存取金鑰無權執行此操作',
  'commands.memory.errReadOnly': '目前存取金鑰為唯讀，沒有寫入權限',
  'commands.memory.errNotFound': '記憶不存在，或目前存取金鑰無權讀取',
  'commands.memory.errConflict': '版本已變更或發生衝突，請重新讀取後再試',
  'commands.memory.errFailed': '操作未能完成',
  'commands.memory.missingFlagValue': '{flag} 後面須填寫值',
  'commands.memory.tooManyIds': '每次只能指定一個記憶短 ID 或標題',
  'commands.memory.missingId': '須指定記憶短 ID 或標題，例如 m-234567',
  'commands.memory.stdinTooLarge': '標準輸入超出 {kb} KB 上限',
  'commands.memory.editorLaunchFailed': '無法啟動編輯器：{editor}',
  'commands.memory.editorNonZeroExit': '編輯器未正常結束，已取消操作',
  'commands.memory.sceneInline.project': '專案 {values}',
  'commands.memory.sceneInline.env': '環境 {values}',
  'commands.memory.sceneInline.realm': '場域 {values}',
  'commands.memory.sceneInline.runtime': '用戶端 {values}',
  'commands.memory.pinned': '常駐',
  'commands.memory.card.pinnedPart': ' · 常駐',
  'commands.memory.card.bootModeFullPart': ' · 全文常駐',
  'commands.memory.card.bootModeIndexPart': ' · 目錄常駐',
  'commands.memory.card.bootModeNonePart': ' · 按需召回',
  'commands.memory.card.metaLine': '短 ID：{shortId} · 類型：{kind}{pinnedPart} · 版本：v{version}',
  'commands.memory.card.projects': '專案：{values}',
  'commands.memory.card.envs': '環境：{values}',
  'commands.memory.card.realms': '場域：{values}',
  'commands.memory.card.runtimes': '用戶端：{values}',
  'commands.memory.card.topics': '主題：{values}',
  'commands.memory.card.disclosure': '觸發場景：{value}',
  'commands.memory.card.validTo': '有效期限：{value}',
  'commands.memory.card.createdAt': '建立 {value}',
  'commands.memory.card.updatedAt': '更新 {value}',
  'commands.memory.card.sectionProps': '屬性',
  'commands.memory.card.sectionBody': '正文',
  'commands.memory.card.sectionLinks': '雙鏈',
  'commands.memory.card.linkRelation': '（{relation}）',
  'commands.memory.card.unresolvedLink':
    '未解析斷鏈：[[{shortId}]]（目標不存在、已刪除或不在目前範圍）',
  'commands.memory.card.untitled': '未命名記憶',

  'commands.memory.search.usage': `用法：kioku search <查詢> [--exact | --mode <hybrid|exact>] [--offset <0..5000>]
                    [--env <環境>] [--realm <場域>] [--project <專案>]
                    [--runtime <用戶端>] [--limit <筆數>] [--platform <平台>] [--json]

從 Kioku 召回與查詢相關的記憶（預設 hybrid 綜合語意、全文、場景親和與雙鏈；exact 做精確字面比對並支援分頁）。於互動式終端機中可直接選擇單筆記憶展開詳情。

  <查詢>                 要檢索的關鍵字或問題
  --exact                精確字面比對模式（等價於 --mode exact）
  --mode <hybrid|exact>  檢索模式：hybrid（預設）或 exact（精確字面子字串比對）
  --offset <0..5000>     分頁偏移量（僅 exact 模式可用）
  --env <環境>           環境條件（hybrid 調整排序，exact 精確篩選）
  --realm <場域>         場域條件（hybrid 調整排序，exact 精確篩選）
  --project <專案>       專案條件（hybrid 調整排序，exact 精確篩選）
  --runtime <用戶端>     用戶端條件（hybrid 調整排序，exact 精確篩選）
  --limit <筆數>         最多回傳筆數（1 至 50，預設沿用服務端設定）
  --platform <平台>      指定使用哪個已設定用戶端的身分（預設自動辨識）
  --json                 以 JSON 格式輸出候選清單
`,
  'commands.memory.search.missingMode': '--mode 後面須填寫檢索模式（hybrid 或 exact）',
  'commands.memory.search.invalidMode': '--mode 僅支援 hybrid 或 exact',
  'commands.memory.search.exactModeConflict': '--exact 不能與 --mode hybrid 同時傳入',
  'commands.memory.search.missingOffset': '--offset 後面須填寫偏移量',
  'commands.memory.search.invalidOffset': '--offset 須為 0 至 {max} 之間的整數',
  'commands.memory.search.offsetRequiresExact':
    '--offset 僅於精確檢索模式下可用，請配合 --exact 或 --mode exact 使用',
  'commands.memory.search.missingEnv': '--env 後面須填寫環境識別碼',
  'commands.memory.search.missingRealm': '--realm 後面須填寫場域識別碼',
  'commands.memory.search.missingProject': '--project 後面須填寫專案識別碼',
  'commands.memory.search.missingRuntime': '--runtime 後面須填寫用戶端識別碼',
  'commands.memory.search.missingLimit': '--limit 後面須填寫筆數',
  'commands.memory.search.invalidLimit': '--limit 須為 1 至 50 之間的整數',
  'commands.memory.search.missingQueryExample': '須指定檢索內容，例如 kioku search 部署流程',
  'commands.memory.search.missingQuery': '須指定檢索內容',
  'commands.memory.search.promptMessage': '檢索記憶',
  'commands.memory.search.promptPlaceholder': '輸入關鍵字或問題',
  'commands.memory.search.emptyQueryValidation': '檢索內容不能為空',
  'commands.memory.search.emptyBoxTitle': '檢索：{query}',
  'commands.memory.search.exactEmptyBoxTitle': '精確檢索：{query}',
  'commands.memory.search.noMatches': '暫無符合的記憶',
  'commands.memory.search.exactOutOfRange':
    '精確比對共 {total} 筆，目前偏移 --offset {offset} 已超出結果範圍',
  'commands.memory.search.metaScore': '{kind}{pinnedPart} · 相關度 {score}',
  'commands.memory.search.metaExact': '{kind}{pinnedPart}',
  'commands.memory.search.snippetLine': '摘錄：{snippet}',
  'commands.memory.search.disclosureLine': '觸發場景：{value}',
  'commands.memory.search.viaNote': ' · 命中 {via}',
  'commands.memory.search.shortIdLine': '短 ID：{shortId}{viaNote}',
  'commands.memory.search.sceneLine': '場景：{scene}',
  'commands.memory.search.cuesLine': '線索：{cues}',
  'commands.memory.search.boxTitle': '檢索：{query}（{count} 筆）',
  'commands.memory.search.exactBoxTitle': '精確檢索：{query}（第 {start}–{end} / 共 {total} 筆）',
  'commands.memory.search.sectionCandidates': '候選記憶（{count}）',
  'commands.memory.search.exactMoreHint':
    '還有 {remaining} 筆符合項目，可傳入 --offset {nextOffset} 檢視下一頁',
  'commands.memory.search.exactOffsetCapHint':
    '還有 {remaining} 筆符合項目，已達分頁上限（{max}），請縮小檢索詞或加上場景篩選條件',
  'commands.memory.search.selectPrompt': '選擇一筆記憶檢視正文',
  'commands.memory.search.exitView': '結束檢視',

  'commands.memory.get.usage': `用法：kioku get <短ID或標題> [--platform <平台>] [--json]

讀取單筆記憶的完整正文、屬性與關聯雙鏈。

  <短ID或標題>         例如 m-234567 或記憶標題
  --platform <平台>    指定使用哪個已設定用戶端的身分
  --json               以 JSON 格式輸出記憶詳情物件
`,

  'commands.memory.ls.usage': `用法：kioku ls [分組維度] [--group-by <維度>] [--kind <類型>] [--topic <主題>]
                [--project <專案>] [--env <環境>] [--realm <場域>] [--runtime <用戶端>]
                [--pinned] [--query <關鍵字>] [--limit <筆數>] [--platform <平台>] [--json]

依維度分組瀏覽可見的記憶目錄，預設依主題（topic）分組。

  [分組維度]         topic / project / env / realm / runtime / kind（亦支援中文名稱）
  --group-by <維度>  指定分組維度（與位置參數二擇一）
  --kind <類型>      僅檢視 正式記憶 / 工作階段摘要（entry / episode）
  --topic <主題>     依主題標籤篩選
  --project <專案>   依專案標籤篩選
  --env <環境>       依環境標籤篩選
  --realm <場域>     依場域標籤篩選
  --runtime <用戶端> 依用戶端標籤篩選
  --pinned           僅檢視常駐記憶
  --query <關鍵字>   依標題或短 ID 關鍵字篩選
  --limit <筆數>     最多回傳的記憶數（1 至 200）
  --platform <平台>  指定使用哪個已設定用戶端的身分
  --json             以 JSON 格式輸出分組結果
`,
  'commands.memory.ls.unknownGroupBy': '不認識的分組維度 {raw}，可選：{choices}',
  'commands.memory.ls.missingGroupBy': '--group-by 後面須填寫分組維度',
  'commands.memory.ls.tooManyGroupBy': '最多只能指定一個分組維度',
  'commands.memory.ls.missingKind': '--kind 後面須填寫類型',
  'commands.memory.ls.invalidKind': '--kind 僅支援 entry、episode（或 正式記憶、工作階段摘要）',
  'commands.memory.ls.missingQuery': '--query 後面須填寫關鍵字',
  'commands.memory.ls.invalidLimit': '--limit 須為 1 至 200 之間的整數',
  'commands.memory.ls.noMemories': '暫無記憶',
  'commands.memory.ls.noVisibleMemories': '暫無可見記憶',
  'commands.memory.ls.boxTitleGrouped': '記憶目錄（依 {groupBy} 分組）',
  'commands.memory.ls.boxTitle': '記憶目錄',
  'commands.memory.ls.groupHeader': '{title}（{count}）',
  'commands.memory.ls.truncated': '（結果已截斷，可加上 --project / --topic / --query 縮小範圍）',

  'commands.memory.add.usage': `用法：kioku add [標題] [--title <標題>] [--content <正文>] [--topic <標籤>...]
                [--env <環境>...] [--realm <場域>...] [--project <專案>...]
                [--runtime <用戶端>...] [--pinned] [--disclosure <說明>]
                [--valid-to <時間>] [--platform <平台>] [--json]

寫入一筆新的正式記憶（亦可透過標準輸入管線傳入正文，或於互動式終端機開啟編輯器填寫）。

  [標題]               記憶標題（亦可改用 --title；省略時取正文第一個一級標題或短 ID）
  --content <正文>     記憶正文；省略時讀取管線標準輸入或開啟編輯器
  --topic <標籤>       主題標籤（可重複傳入或以逗號分隔）
  --env <環境>         適用環境或自訂主機識別碼，如 mac、linux、win、home-24（可重複或逗號分隔；多標籤任一命中，單機隔離僅標主機識別碼）
  --realm <場域>       適用場域標籤，例如 work、personal（可重複或逗號分隔）
  --project <專案>     適用專案識別碼（可重複或逗號分隔）
  --runtime <用戶端>   適用用戶端識別碼（可重複或逗號分隔）
  --pinned             設為常駐記憶（工作階段啟動時自動載入）
  --disclosure <說明>  觸發場景：說明何時需要喚起此記憶
  --valid-to <時間>    有效期限（含時區 ISO 8601，例如 2026-12-31T23:59:00+08:00）
  --platform <平台>    指定使用哪個已設定用戶端的身分
  --json               以 JSON 格式輸出建立的記憶
`,
  'commands.memory.add.tooManyTitles': '最多只能指定一個標題',
  'commands.memory.add.duplicateTitle': '不能同時傳入位置標題與 --title',
  'commands.memory.add.promptTitle': '記憶標題（留空則自動產生）',
  'commands.memory.add.promptTitlePlaceholder': '可留空，自動取正文一級標題或短 ID',
  'commands.memory.add.cancelled': '已取消寫入',
  'commands.memory.add.missingContentFlag': '須以 --content 指定記憶正文',
  'commands.memory.add.promptContent': '記憶正文',
  'commands.memory.add.emptyContentValidation': '正文不能為空',
  'commands.memory.add.emptyContent':
    '記憶正文不能為空（可用 --content 傳入或透過標準輸入管線提供）',
  'commands.memory.add.created': '已建立記憶  {label}',
  'commands.memory.add.createdWithId': '已建立記憶  {label}（{shortId}）',

  'commands.memory.edit.usage': `用法：kioku edit <短ID或標題> [--title <標題>]
                  [--content <正文> | --stdin | --replace <舊> <新>... | --delete-text <舊>...
                    | --insert-under <小節> <文字>... | --append <文字>...]
                  [--change-summary <說明>] [--topic <標籤>...] [--env <環境>...]
                  [--realm <場域>...] [--project <專案>...] [--runtime <用戶端>...]
                  [--boot-mode <none|index|full> | --pinned | --unpinned]
                  [--disclosure <說明|clear>] [--valid-to <時間|clear>]
                  [--expected-version <版本號>] [--platform <平台>] [--json]

修改單筆記憶的標題、正文（支援整篇替換或原子局部修補）、場景標籤、啟動載入方式或有效期限。

  <短ID或標題>                  例如 m-234567 或記憶標題
  --title <標題>                更新記憶標題
  --content <正文>              整篇替換正文（與 --stdin、局部修補互斥）
  --stdin                       從管線標準輸入讀取新正文（與 --content、局部修補互斥）
  --replace <舊> <新>           局部精確替換（可重複，最多 10 處依序原子生效；<新> 傳 "" 可刪行）
  --delete-text <舊>            局部刪除符合片段（可重複，與其餘局部修補合計最多 10 處）
  --insert-under <小節> <文字>  於指定二級小節末尾插入文字（可重複）
  --append <文字>               於正文末尾追加文字（可重複）
  --change-summary <說明>       記錄本次變更內容與原因（單行，寫入版本歷史）
  --topic <標籤>                覆寫主題標籤清單（可重複或逗號分隔，傳入 clear 清空）
  --env <環境>                  覆寫環境或自訂主機識別碼清單（如 mac、home-24；可重複或逗號分隔，傳入 clear 清空）
  --realm <場域>                覆寫場域標籤清單（可重複或逗號分隔，傳入 clear 清空）
  --project <專案>              覆寫專案標籤清單（可重複或逗號分隔，傳入 clear 清空）
  --runtime <用戶端>            覆寫用戶端標籤清單（可重複或逗號分隔，傳入 clear 清空）
  --boot-mode <模式>            啟動載入方式：none（按需召回）/ index（目錄常駐）/ full（全文常駐）
  --pinned / --unpinned         相容開關：等價於 --boot-mode full / none（與 --boot-mode 互斥）
  --disclosure <說明>           更新觸發場景說明，傳入 clear 清空
  --valid-to <時間>             更新有效期限（ISO 8601），傳入 clear 設為長期有效
  --expected-version <號>       樂觀鎖版本號
  --platform <平台>             指定使用哪個已設定用戶端的身分
  --json                        以 JSON 格式輸出更新後的記憶
`,
  'commands.memory.edit.pinnedConflict': '--pinned 與 --unpinned 不能同時傳入',
  'commands.memory.edit.bootModePinnedConflict':
    '--boot-mode 不能與 --pinned / --unpinned 同時傳入',
  'commands.memory.edit.invalidBootMode': '--boot-mode 僅支援 none、index 或 full',
  'commands.memory.edit.contentStdinConflict': '--content 與 --stdin 不能同時傳入',
  'commands.memory.edit.contentPatchConflict':
    '--content / --stdin 不能與局部修補選項（--replace、--delete-text、--insert-under、--append）同時傳入',
  'commands.memory.edit.missingReplaceArgs':
    '--replace 後面須依序傳入原文字與替換文字（替換文字傳空字串 "" 可刪行）',
  'commands.memory.edit.emptyReplaceOld': '--replace 的待替換文字不能為空',
  'commands.memory.edit.whitespaceReplaceNew':
    '--replace 的替換文字不能僅包含空白字元（如需刪除請傳空字串 "" 或改用 --delete-text）',
  'commands.memory.edit.missingDeleteText': '--delete-text 後面須填寫待刪除文字',
  'commands.memory.edit.emptyDeleteText': '--delete-text 的待刪除文字不能為空',
  'commands.memory.edit.missingInsertUnderArgs':
    '--insert-under 後面須依序傳入二級小節標題與要插入的文字',
  'commands.memory.edit.emptyInsertUnderHeading':
    '--insert-under 的目標小節標題不能為空，且最多 200 個字元',
  'commands.memory.edit.emptyInsertUnderText': '--insert-under 要插入的文字不能為空',
  'commands.memory.edit.missingAppendText': '--append 後面須填寫追加文字',
  'commands.memory.edit.emptyAppendText': '--append 要追加的文字不能為空',
  'commands.memory.edit.tooManyPatches': '單次最多傳入 {max} 處局部修補',
  'commands.memory.edit.emptyChangeSummary': '--change-summary 不能為空',
  'commands.memory.edit.changeSummaryTooLong': '--change-summary 最多 {max} 個字元',
  'commands.memory.edit.invalidChangeSummary': '--change-summary 不能包含控制字元',
  'commands.memory.edit.stdinRequiresPipe': '--stdin 只能配合管線或重新導向標準輸入使用',
  'commands.memory.edit.cancelled': '已取消更新',
  'commands.memory.edit.noFields':
    '至少須指定一項要修改的內容（如 --title、--content、--replace、--boot-mode、--topic 等）',
  'commands.memory.edit.updated': '已更新記憶  {label}',
  'commands.memory.edit.updatedWithId': '已更新記憶  {label}（{shortId}{verNote}）',

  'commands.memory.delete.usage': `用法：kioku delete <短ID或標題> [--expected-version <版本號>]
                    [--yes | -y] [--platform <平台>] [--json]
別稱：kioku rm

軟刪除單筆記憶（移入回收桶，可於管理介面還原）。

  <短ID或標題>            例如 m-234567 或記憶標題
  --expected-version <號> 樂觀鎖版本號
  --yes, -y               略過互動確認（非終端機且未傳 --json 時必需）
  --platform <平台>       指定使用哪個已設定用戶端的身分
  --json                  以 JSON 格式輸出刪除結果
`,
  'commands.memory.delete.missingExpectedVersion': '--expected-version 後面須填寫整數',
  'commands.memory.delete.nonInteractiveRequiresYes': '於非終端機執行時須加上 --yes 才可刪除記憶',
  'commands.memory.delete.noPromptsRequiresYes': '無法開啟確認提示：請加上 --yes 確認刪除',
  'commands.memory.delete.confirmPrompt': '確認刪除記憶 {id}？',
  'commands.memory.delete.cancelled': '已取消刪除',
  'commands.memory.delete.deleted': '已刪除記憶  {id}',
  'commands.memory.delete.affectedBacklinksHeader':
    '提醒：以下 {count} 筆記憶仍參照此記憶，刪除後將形成斷鏈，建議清理或改鏈：',
  'commands.memory.delete.affectedBacklinksMore':
    '…其餘 {count} 筆已省略，可用 kioku search --exact 依短 ID 定位',

  'commands.memory.boot.usage': `用法：kioku boot [--project <專案>] [--env <環境>] [--realm <場域>] [--runtime <用戶端>]
                  [--device-key <裝置識別碼>] [--budget <1000..20000>] [--episode-limit <0..10>]
                  [--platform <平台>] [--json]

預覽工作階段啟動時自動載入的常駐記憶、常駐目錄、近期工作階段摘要與正文參照的關聯記憶。

  --project <專案>           依指定專案識別碼預覽（省略時依目前存取金鑰預設焦點編譯）
  --env <環境>               暫時覆寫環境焦點（如 mac、linux、win）
  --realm <場域>             暫時覆寫場域焦點（僅作啟動聚焦，不放寬存取金鑰授權範圍）
  --runtime <用戶端>         暫時覆寫用戶端識別碼
  --device-key <裝置識別碼>  依指定裝置識別碼拉取近期工作階段摘要
  --budget <1000..20000>     全文展開字數預算（1000 至 20000）
  --episode-limit <0..10>    近期工作階段摘要筆數上限（0 至 10）
  --platform <平台>          指定使用哪個已設定用戶端的身分
  --json                     以 JSON 格式輸出啟動載入內容
`,
  'commands.memory.boot.extraArg': '多餘的參數 {arg}',
  'commands.memory.boot.missingDeviceKey': '--device-key 後面須填寫裝置識別碼',
  'commands.memory.boot.invalidDeviceKey': '--device-key 不能包含控制字元，且最多 128 個字元',
  'commands.memory.boot.missingBudget': '--budget 後面須填寫字數預算',
  'commands.memory.boot.invalidBudget': '--budget 須為 {min} 至 {max} 之間的整數',
  'commands.memory.boot.missingEpisodeLimit': '--episode-limit 後面須填寫摘要筆數',
  'commands.memory.boot.invalidEpisodeLimit': '--episode-limit 須為 {min} 至 {max} 之間的整數',
  'commands.memory.boot.emptyBoxTitle': '啟動載入',
  'commands.memory.boot.emptyBody': '暫無啟動載入內容',
  'commands.memory.boot.sectionPinned': '常駐記憶（{count}）',
  'commands.memory.boot.sectionCatalog': '常駐目錄（{count}）',
  'commands.memory.boot.sectionEpisodes': '近期工作階段摘要（{count}）',
  'commands.memory.boot.sectionOverflow': '字數預算外（{count}）',
  'commands.memory.boot.sectionLinkedTitles': '參照的關聯記憶（{count}）',
  'commands.memory.boot.reasonOversized': '單筆超限',
  'commands.memory.boot.reasonBudget': '預算外',
  'commands.memory.boot.titlePinned': '啟動載入預覽 · 常駐記憶（{count}）',
  'commands.memory.boot.titleCatalog': '啟動載入預覽 · 常駐目錄（{count}）',
  'commands.memory.boot.titleEpisodes': '啟動載入預覽 · 近期工作階段摘要（{count}）',
  'commands.memory.boot.titleOverflow': '啟動載入預覽 · 字數預算外（{count}）',
  'commands.memory.boot.titleLinkedTitles': '啟動載入預覽 · 參照的關聯記憶（{count}）',
  'commands.memory.boot.titleDefault': '啟動載入預覽',

  // migrate.ts
  'commands.migrate.usage': `用法：kioku migrate [平台…] [--server-url <位址>] [-y|--yes] [--no-browser] [--dry-run]

將舊版用戶端外掛、舊快取與失效存取金鑰遷移至新版 Kioku：
  1. 核對服務端代際與連線狀態（舊代服務端將直接提供下一步指引）
  2. 掃描本機已失效的存取金鑰、舊外掛市場來源、過舊外掛與舊工具清單快取
  3. 移除舊來源、清理快取、升級／重裝外掛，並於瀏覽器內一次批次重新簽發存取金鑰
  4. 重新整理 MCP 工具清單快取並執行 doctor 驗證

  [平台…]             {platforms}；省略時掃描全部已設定或裝有舊外掛的平台
  --server-url <位址>  Kioku 的服務位址（亦可使用 KIOKU_SERVER_URL；已設定者沿用上次位址）
  -y, --yes            略過互動確認直接執行
  --no-browser         不自動開啟瀏覽器，僅顯示確認碼與網址
  --dry-run            僅掃描並印出遷移計畫，不修改本機設定與外掛
`,
  'commands.migrate.reasonInvalidKey': '存取金鑰已失效',
  'commands.migrate.reasonBrokenConfig': '本機設定格式有誤',
  'commands.migrate.reasonStaleToolCache': '包含舊版 MCP 工具清單快取',
  'commands.migrate.stepRemoveLegacySource': '移除舊外掛來源',
  'commands.migrate.stepClearCache': '清理工具清單快取',
  'commands.migrate.stepReinstallPlugin': '重新安裝新版外掛',
  'commands.migrate.stepUpgradePlugin': '更新新版外掛',
  'commands.migrate.stepReauth': '瀏覽器批次重新授權',
  'commands.migrate.stepManualReplace': '手動替換目錄 {dir}',
  'commands.migrate.planSummary': '待處理 {count} 個用戶端：{names}',
  'commands.migrate.planReason': '原因：{reasons}',
  'commands.migrate.planSteps': '步驟：{steps}',
  'commands.migrate.planTitle': '舊版用戶端遷移計畫（{url}）',
  'commands.migrate.unreachable': '無法連線 Kioku（{problem}）',
  'commands.migrate.upToDate': '本機已接入用戶端皆已是最新，無需遷移',
  'commands.migrate.dryRunNotice': '未寫入（--dry-run）',
  'commands.migrate.nonInteractiveRequiresYes':
    '非互動終端機未指定 -y，僅印出遷移計畫；確認無誤後請加上 -y 執行',
  'commands.migrate.confirmPrompt': '確認執行以上遷移計畫？[y/N] ',
  'commands.migrate.cancelled': '已取消遷移',
  'commands.migrate.phaseCleanup': '清理舊來源與更新外掛：',
  'commands.migrate.clearedCache': '已清理舊工具清單快取',
  'commands.migrate.skippedReinstall': '舊外掛來源尚未移除，略過外掛重裝以免衝突',
  'commands.migrate.manualDirNotice':
    '外掛目錄為手動維護（{dir}），須手動替換為新版 kioku-plugins/plugins/agy',
  'commands.migrate.manualDirNoticeOmp':
    '擴充目錄為手動維護（{dir}），須手動替換為新版 kioku-plugins/plugins/omp',
  'commands.migrate.phaseReauth': '批次重新授權：',
  'commands.migrate.reauthIssued': '已簽發新存取金鑰',
  'commands.migrate.reauthSkipped': '確認頁未勾選',
  'commands.migrate.reauthFailed': '授權失敗',
  'commands.migrate.phaseVerify': '重新整理快取並驗證：',

  // cred.ts
  'commands.cred.template.secret.label': '通用密文',
  'commands.cred.template.secret.hint': '單值密文，如權杖或金鑰',
  'commands.cred.template.secret.field.value': '值',
  'commands.cred.template.login.label': '帳號與密碼',
  'commands.cred.template.login.hint': 'url / username / password / recovery_codes',
  'commands.cred.template.login.field.url': '登入網址',
  'commands.cred.template.login.field.username': '使用者名稱',
  'commands.cred.template.login.field.password': '密碼',
  'commands.cred.template.login.field.recovery_codes': '復原碼',
  'commands.cred.template.api.label': 'API / 服務憑證',
  'commands.cred.template.api.hint': 'endpoint / token / api_secret',
  'commands.cred.template.api.field.endpoint': '介面位址',
  'commands.cred.template.api.field.token': '存取權杖',
  'commands.cred.template.api.field.api_secret': '金鑰',
  'commands.cred.template.database.label': '資料庫連線',
  'commands.cred.template.database.hint': 'url / host / port / database / username / password',
  'commands.cred.template.database.field.url': '連線字串',
  'commands.cred.template.database.field.host': '主機',
  'commands.cred.template.database.field.port': '連接埠',
  'commands.cred.template.database.field.database': '資料庫名稱',
  'commands.cred.template.database.field.username': '使用者名稱',
  'commands.cred.template.database.field.password': '密碼',
  'commands.cred.template.ssh.label': 'SSH / 金鑰對',
  'commands.cred.template.ssh.hint': 'host / username / public_key / private_key / passphrase',
  'commands.cred.template.ssh.field.host': '主機',
  'commands.cred.template.ssh.field.username': '使用者名稱',
  'commands.cred.template.ssh.field.public_key': '公鑰',
  'commands.cred.template.ssh.field.private_key': '私鑰',
  'commands.cred.template.ssh.field.passphrase': '私鑰密碼片語',

  'commands.cred.ls.usage': `用法：kioku cred ls [--kind <類型>] [--realm <場域>] [--tag <標籤>] [--platform <平台>] [--json]

列出目前存取金鑰可見的託管憑證目錄（僅中繼資料，不含任何明文值）。

  --kind <類型>      依預設類型篩選：secret / login / api / database / ssh
  --realm <場域>     依允許場域篩選（可重複或逗號分隔）
  --tag <標籤>       依標籤篩選（可重複或逗號分隔）
  --platform <平台>  指定使用哪個已設定用戶端的身分
  --json             以 JSON 格式輸出憑證目錄
`,
  'commands.cred.set.usage': `用法：kioku cred set <識別碼> [選項]

建立或局部更新託管加密憑證；在終端機下省略全部屬性與欄位選項時進入互動式引導。

  <識別碼>                   憑證唯一識別碼（小寫字母、數字與 ._-，以字母或數字開頭）
  --kind <類型>              選填欄位預設：secret / login / api / database / ssh
  --label <名稱>             顯示名稱（新建時必填，最多 {labelMax} 字）
  --desc <說明>              選填說明（最多 {descMax} 字）
  --clear-desc               清空說明
  --primary <欄位名>         設定預設注入欄位
  --realm <場域>             設定允許場域（可重複或逗號分隔）
  --unscoped                 設為不限場域（允許場域清空）
  --tag <標籤>               設定分類標籤（可重複或逗號分隔，最多 16 個）
  --clear-tags               清空分類標籤
  -f, --field <鍵>[=<值>]    設定欄位（可重複；省略 = 時於終端機不回顯輸入）
  --plain-field <鍵>=<值>    設定非機密展示屬性欄位（服務端仍加密儲存）
  --secret-field <鍵>[=<值>] 設定機密欄位（可重複；省略 = 時於終端機不回顯輸入）
  --field-stdin <鍵>         自標準輸入管線讀取單欄位密文（上限 16 KiB，拒含空字元）
  --remove-field <鍵>        移除指定欄位（可重複或逗號分隔）
  --platform <平台>          指定使用哪個已設定用戶端的身分
  --json                     以 JSON 格式輸出儲存後的憑證中繼資料
`,
  'commands.cred.usage': `用法：kioku cred <操作> [參數…]

管理 Kioku 加密託管憑證（所有機密值僅於傳輸時寫入，絕不回顯或落盤明文）。

操作：
  ls    列出可見的託管憑證目錄、欄位結構與允許場域
  set   建立或局部更新託管加密憑證（支援多欄位鍵值對、標準輸入與互動式引導）

{lsUsage}

{setUsage}
`,
  'commands.cred.unsupportedServer': '目前服務端暫不支援命令列憑證管理，請升級服務端',
  'commands.cred.serverEndpointNotFound': '介面不存在',
  'commands.cred.errForbidden': '目前存取金鑰缺少憑證存取或寫入權限',
  'commands.cred.invalidKind': '--kind 僅支援 {kinds}',
  'commands.cred.invalidSlug':
    '識別碼只能使用小寫字母、數字、.、_ 與 -，以字母或數字開頭，最長 64 個字元',
  'commands.cred.invalidFieldHidden':
    '{flag} 格式不對：欄位名只能使用小寫字母、數字、_ 與 -，以字母或數字開頭，最長 64 個字元',
  'commands.cred.invalidFieldName':
    '{flag} 的欄位名格式不對：只能使用小寫字母、數字、_ 與 -，以字母或數字開頭，最長 64 個字元',
  'commands.cred.emptyLabel': '--label 不能為空',
  'commands.cred.labelTooLong': '--label 最多 {max} 個字元',
  'commands.cred.labelControlChars': '--label 不能包含換行等控制字元',
  'commands.cred.descTooLong': '--desc 最多 {max} 個字元',
  'commands.cred.missingRealm': '--realm 後面須填寫場域識別碼',
  'commands.cred.invalidRealm': '--realm 場域格式不對：{value}',
  'commands.cred.tooManyRealms': '--realm 最多 {max} 個',
  'commands.cred.missingTag': '--tag 後面須填寫標籤識別碼',
  'commands.cred.invalidTag': '--tag 標籤格式不對：{value}',
  'commands.cred.tooManyTags': '--tag 最多 {max} 個',
  'commands.cred.tagsConflict': '--tag 與 --clear-tags 不能同時指定',
  'commands.cred.emptyFieldValue': '欄位 {name} 的值不能為空',
  'commands.cred.nulFieldValue': '欄位 {name} 的值不能包含空字元',
  'commands.cred.fieldTooLarge': '欄位 {name} 的值超出大小上限（16 KiB）',
  'commands.cred.missingFlagValue': '{flag} 後面須填寫參數值',
  'commands.cred.duplicateField': '欄位 {name} 重複指定',
  'commands.cred.plainFieldFormat': '--plain-field 須寫成 <欄位名>=<值>',
  'commands.cred.descConflict': '--desc 與 --clear-desc 不能同時指定',
  'commands.cred.realmConflict': '--realm 與 --unscoped 不能同時指定',
  'commands.cred.duplicateStdinField': '--field-stdin 最多只能指定一次',
  'commands.cred.missingRemoveField': '--remove-field 後面須填寫欄位名',
  'commands.cred.tooManySlugs': '每次只能指定一個憑證識別碼',
  'commands.cred.missingSlug': '須指定憑證識別碼，例如 kioku cred set db-prod --label 正式資料庫',
  'commands.cred.tooManyFields': '欄位最多 {max} 個',
  'commands.cred.tooManyRemoveFields': '--remove-field 最多 {max} 個',
  'commands.cred.stdinPromptConflict': '--field-stdin 不能與互動式欄位輸入同時使用',
  'commands.cred.fieldSetAndRemove': '欄位 {name} 不能同時設定與移除',
  'commands.cred.primaryAndRemove': '預設欄位 {name} 不能同時被移除',
  'commands.cred.stdinContainsNul': '欄位 {name} 的標準輸入包含空字元，已拒絕讀取',
  'commands.cred.stdinTooLarge': '欄位 {name} 的標準輸入超出大小上限（16 KiB）',
  'commands.cred.stdinReadFailed': '無法自標準輸入讀取欄位 {name}',
  'commands.cred.stdinEmpty': '欄位 {name} 的標準輸入為空',
  'commands.cred.missingSetOptions':
    '請至少指定一個要設定的欄位或屬性（例如 --label、--field、--field-stdin 或 --remove-field）',
  'commands.cred.featureDisabled':
    '目前執行個體已停用託管憑證功能，請先於管理介面「設定 → 系統功能」重新啟用',
  'commands.cred.noCredPermission': '目前存取金鑰未開啟憑證權限，無法寫入託管憑證',
  'commands.cred.readOnlyKey': '目前存取金鑰為唯讀，無法寫入託管憑證',
  'commands.cred.genericOnlyKey': '目前存取金鑰僅限通用記憶，無法寫入託管憑證',
  'commands.cred.noPrompts': '目前 Node.js 版本不支援互動式引導，請透過參數傳入欄位與屬性',
  'commands.cred.stdinRequiresPipe':
    '--field-stdin 須配合管線或重新導向標準輸入使用；於終端機安全輸入請改用 -f <鍵> 或 --secret-field <鍵>',
  'commands.cred.nonInteractiveFieldFormat':
    '非互動終端機中須寫成 <欄位名>=<值>，或使用 --field-stdin <欄位名> 自標準輸入讀取',
  'commands.cred.promptHiddenField': '欄位 {name}（不回顯）：',
  'commands.cred.fieldSubject': '欄位 {name}',
  'commands.cred.missingAction': '請指定憑證操作：ls 或 set',
  'commands.cred.unknownAction': '不認識的憑證操作 {action}（支援 ls、set）',
  'commands.cred.fieldLabelParen': '（{label}）',
  'commands.cred.tagPrimary': '[預設]',
  'commands.cred.tagSecret': '[機密]',
  'commands.cred.fieldsPrefix': '欄位：',
  'commands.cred.realmsUnscoped': '不限場域',
  'commands.cred.realmsEmpty': '未分配場域',
  'commands.cred.filterKind': '類型 {kind}',
  'commands.cred.filterRealms': '場域 {realms}',
  'commands.cred.filterTags': '標籤 {tags}',
  'commands.cred.listTitle': '託管憑證（{count} 筆{filterSuffix}）',
  'commands.cred.emptyFiltered': '暫無符合篩選條件的憑證',
  'commands.cred.emptyList': '暫無託管憑證',
  'commands.cred.urlsLine': '網址：{urls}',
  'commands.cred.usernameLine': '使用者名稱：{username}',
  'commands.cred.descLine': '說明：{desc}',
  'commands.cred.tagsLine': '標籤：{tags}',
  'commands.cred.realmsLine': '允許場域：{realms}',
  'commands.cred.lastUsedLine': '最近取值：{value}',
  'commands.cred.fieldsLine': '欄位：{fields}',
  'commands.cred.savedCreated': '已建立加密憑證',
  'commands.cred.savedUpdated': '已更新加密憑證',
  'commands.cred.savedHeader': '{action}  {label}（{slug} · {kind}）',
  'commands.cred.runExamplePair':
    '執行範例：kioku run -e CRED={slug} -e FIELD={slug}#{field} -- <命令>',
  'commands.cred.runExampleSingle': '執行範例：kioku run -e CRED={slug} -- <命令>',
  'commands.cred.interactive.intro': '設定加密憑證 · {slug}',
  'commands.cred.interactive.selectKind': '選擇憑證類型範本',
  'commands.cred.interactive.labelPrompt': '憑證名稱',
  'commands.cred.interactive.labelEmpty': '名稱不能為空',
  'commands.cred.interactive.labelTooLong': '名稱最多 {max} 個字元',
  'commands.cred.interactive.labelControlChars': '名稱不能包含控制字元',
  'commands.cred.interactive.descPrompt': '說明（選填，直接按 Enter 略過）',
  'commands.cred.interactive.descTooLong': '說明最多 {max} 個字元',
  'commands.cred.interactive.fieldTitle': '{label}（{name}）',
  'commands.cred.interactive.optionalSuffix': '（選填，直接按 Enter 略過）',
  'commands.cred.interactive.secretEmpty': '憑證值不能為空',
  'commands.cred.interactive.fieldEmpty': '欄位值不能為空',
  'commands.cred.interactive.nulChar': '不能包含空字元',
  'commands.cred.interactive.tooLarge': '超出大小上限（16 KiB）',
  'commands.cred.interactive.atLeastOneField': '至少須填寫一個憑證欄位值',
  'commands.cred.interactive.realmsPrompt':
    '允許場域（逗號分隔，例如 work,personal；直接按 Enter 沿用預設或保持原樣）',
  'commands.cred.interactive.realmsEmptyInvalid': '請輸入有效的場域識別碼，或直接按 Enter 略過',
  'commands.cred.interactive.realmsInvalid': '場域格式不對：{value}',
  'commands.cred.interactive.realmsTooMany': '允許場域最多 {max} 個',

  // clean.ts
  'commands.clean.usage': `用法：kioku clean [平台…] [--all] [--tool <工具>] [--no-legacy] [--dry-run] [-y|--yes]

偵測並清理與 Kioku 衝突的記憶工具、舊版 Kioku 遺留來源/快取以及重複遮蔽的 MCP 設定；
僅變動用戶端側設定，不刪服務端資料目錄。

  [平台…]       {platforms}（可寫多個；不寫時預設掃描全部）
  --all         明確掃描全部平台（不可與平台名同時使用）
  --tool <工具> 只處理指定工具：{tools}
  --no-legacy   略過舊版 Kioku 外掛來源與舊工具清單快取偵測
  --dry-run     只預覽偵測結果，不修改檔案
  -y, --yes     略過互動確認直接執行
`,
  'commands.clean.allConflictWithPlatform': '指定了平台名稱時不能同時傳入 --all',
  'commands.clean.noneFoundPlatforms': '{names}：未發現衝突的記憶工具或遺留項',
  'commands.clean.manualStepsHeader': '須手動處理的項目：',
  'commands.clean.manualStepLine': '  - [{platform}] {tool}：{summary} → {action}',
  'commands.clean.manualStepDefault': '請檢查並手動移除該項目',
  'commands.clean.legacyCacheSummary': '舊版 MCP 工具清單快取（{file}）',
  'commands.clean.legacyCacheCleared': '已清理 {name} 的舊版工具清單快取',
  'commands.clean.legacyCacheGone': '{name} 的工具清單快取已不在',
  'commands.clean.legacyDshHint':
    '請執行 dsh plugin --profile <profile> remove 移除舊來源後重新安裝',
  'commands.clean.legacyOutdatedHint': '執行 kioku upgrade {id} 或 kioku migrate {id} 更新外掛',
  'commands.clean.legacyRemovedDefault': '已清理 {name} 的舊版外掛來源',
  'commands.clean.legacyRemoveFailed': '未能自動移除 {name} 的舊版來源：{detail}',
  'commands.clean.selfShadowOpencode': '{file} 中手動設定的 {label} 會遮蔽外掛自動註冊的 MCP 服務',
  'commands.clean.selfShadowPi': '{file} 中手動設定的 {label} 會遮蔽擴充套件自動註冊的 MCP 服務',
  'commands.clean.selfShadowOmp': '{file} 中手動設定的 {label} 與擴充套件原生工具橋接重複',
  'commands.clean.selfShadowAgyLegacy': '舊版 Antigravity 設定 {file} 中殘留重複的 {label}',
  'commands.clean.selfShadowClaude': '{file} 中手動設定的 {label} 與外掛內建 MCP 重複',

  // installer.ts: uninstallPlugin
  'commands.uninstall.pluginAbsent': '{name} 未安裝 Kioku 外掛，無需解除安裝',
  'commands.uninstall.agyRemoved': '已移除託管安裝的 Antigravity 外掛目錄',
  'commands.uninstall.agyConfigCleared': '已清理 Antigravity 設定中的 plugins.kioku 項目',
  'commands.uninstall.agyT3LinksCleared': '已清理 {count} 個 T3 Code 的 Antigravity 外掛連結',
  'commands.uninstall.agyManualDir': '偵測到手動管理的 Antigravity 外掛目錄，未自動刪除：{dir}',
  'commands.uninstall.ompRemoved': '已移除託管安裝的 Oh My Pi 擴充目錄',
  'commands.uninstall.ompManualDir': '偵測到手動管理的 Oh My Pi 擴充目錄，未自動刪除：{dir}',
  'commands.uninstall.opencodeRemoved': '已從 {count} 處 OpenCode 設定移除 Kioku 外掛',
  'commands.uninstall.opencodeRemovedWithCache':
    '已從 {count} 處 OpenCode 設定移除 Kioku 外掛並清理本機快取',
  'commands.uninstall.opencodeCacheRemoved': '已清理 OpenCode 本機外掛快取目錄',
  'commands.uninstall.opencodeJsoncNote': '改寫 JSONC 檔案時已移除其中的註解與尾隨逗號',
  'commands.uninstall.claudeDone': '已解除安裝 Claude Code 外掛',
  'commands.uninstall.claudeFailed': '未能自動解除安裝 Claude Code 外掛，請在工作階段內手動執行',
  'commands.uninstall.claudeNoCmd': '找不到 claude 命令，請在 Claude Code 工作階段內手動執行',
  'commands.uninstall.claudeNoCmdApp':
    '找不到 claude 命令列（桌面端或 IDE 擴充套件請在工作階段內手動執行）',
  'commands.uninstall.codexDone': '已解除安裝 Codex 外掛',
  'commands.uninstall.codexFailed': '未能自動解除安裝 Codex 外掛，請手動執行',
  'commands.uninstall.codexNoCmd': '找不到 codex 命令，請手動執行',
  'commands.uninstall.geminiDone': '已解除安裝 Gemini CLI 擴充套件',
  'commands.uninstall.geminiDoneWithCache': '已解除安裝 Gemini CLI 擴充套件並清理託管目錄（{dir}）',
  'commands.uninstall.geminiCacheOnly': '已清理託管的 Gemini CLI 擴充套件目錄（{dir}）',
  'commands.uninstall.geminiFailed': '未能自動解除安裝 Gemini CLI 擴充套件，請手動執行',
  'commands.uninstall.geminiNoCmd': '找不到 gemini 命令，請手動執行',
  'commands.uninstall.geminiProjectNote': '專案級擴充套件目錄 {dir} 須手動移除',
  'commands.uninstall.zcodeDone': '已解除安裝 ZCode 外掛',
  'commands.uninstall.zcodeDoneWithCache': '已解除安裝 ZCode 外掛並清理託管目錄（{dir}）',
  'commands.uninstall.zcodeDesktopDone':
    '找不到 zcode 命令，已清理本機設定檔中的外掛登記項，請重啟 ZCode 桌面端生效',
  'commands.uninstall.zcodeDesktopDoneWithCache':
    '找不到 zcode 命令，已清理本機設定檔中的外掛登記項與託管目錄（{dir}），請重啟 ZCode 桌面端生效',
  'commands.uninstall.zcodeCacheOnly': '已清理託管的 ZCode 外掛目錄（{dir}）',
  'commands.uninstall.zcodeFailed': '未能自動解除安裝 ZCode 外掛，請手動執行',
  'commands.uninstall.openclawDone': '已解除安裝 OpenClaw 外掛{note}',
  'commands.uninstall.openclawDesktopDone':
    '找不到 openclaw 命令，已清理本機 openclaw.json 登記項與擴充目錄，請重啟 OpenClaw 桌面端或閘道生效',
  'commands.uninstall.openclawFailed': '未能自動解除安裝 OpenClaw 外掛，請手動執行',
  'commands.uninstall.piDone': '已解除安裝 pi 擴充套件',
  'commands.uninstall.piFailed': '未能自動解除安裝 pi 擴充套件，請手動執行',
  'commands.uninstall.piNoCmd': '找不到 pi 命令，請手動執行',
  'commands.uninstall.piProjectNote': '專案設定 {file} 中仍包含 kioku 擴充套件，請按需手動移除',
  'commands.uninstall.hermesDone': '已解除安裝 Hermes 記憶提供方',
  'commands.uninstall.hermesFailed': '未能自動解除安裝 Hermes 記憶提供方，請手動執行',
  'commands.uninstall.hermesNoCmd': '找不到 hermes 命令，config.yaml 保持唯讀，請手動執行',
  'commands.uninstall.hermesNoCmdDesktop':
    '找不到 hermes 命令，config.yaml 保持唯讀；如僅使用 Hermes 桌面端，請在桌面端移除外掛並調整 memory 設定',
  'commands.uninstall.dshDone': '已從 DeepSeek Harness（{profiles}）解除安裝外掛',
  'commands.uninstall.dshFailed':
    '未能自動解除安裝 DeepSeek Harness 外掛（{profiles}）{doneNote}{lockHint}',
  'commands.uninstall.dshNoCmd': '找不到 dsh 命令，請手動執行',
  'commands.uninstall.dshNoCmdDesktop':
    '找不到 dsh 命令；解除安裝 desktop profile 前請先退出 DeepSeek Harness 桌面端並執行',
} as const satisfies Record<keyof typeof zhCN, string>
