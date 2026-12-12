<p align="right"><a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a> | 繁體中文</p>

<p align="center"><img src="https://raw.githubusercontent.com/lonelyman0108/kioku/main/apps/web/public/favicon.svg" width="72" alt="Kioku"></p>

<h1 align="center">kioku-plugins</h1>

<p align="center">
<b>一處記憶，各處想起。</b><br>
<a href="https://github.com/lonelyman0108/kioku">Kioku</a> 的用戶端外掛與 <code>kioku</code> 命令列工具
</p>

<p align="center">
<a href="https://www.npmjs.com/package/@kioku-memory/cli"><img src="https://img.shields.io/npm/v/@kioku-memory/cli?style=flat-square&label=%40kioku-memory%2Fcli&color=2A2B26" alt="@kioku-memory/cli"></a>
<a href="https://www.npmjs.com/package/@kioku-memory/openclaw"><img src="https://img.shields.io/npm/v/@kioku-memory/openclaw?style=flat-square&label=%40kioku-memory%2Fopenclaw&color=2A2B26" alt="@kioku-memory/openclaw"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-2A2B26?style=flat-square" alt="Apache-2.0"></a>
</p>

<p align="center">
<a href="#一條命令接入">一條命令接入</a> ·
<a href="#支援平台">支援平台</a> ·
<a href="#命令列工具">命令列工具</a> ·
<a href="docs/README.md">文件索引</a> ·
<a href="https://github.com/lonelyman0108/kioku">Kioku 服務端</a>
</p>

## 一條命令接入

```bash
npx @kioku-memory/cli
```

在終端機中不帶參數執行，會開啟全螢幕用戶端管理控制台（左側為用戶端清單，右側為接入／權限／診斷詳情，單鍵發起批次接入、外掛安裝、診斷與本機遷移，按 `L` 切換介面語言；`TERM=dumb` 自動退回至流式精靈）：先掃描本機已安裝的用戶端並非同步檢查服務端連線，同時接入多個平台時於瀏覽器僅須確認一次，確認後自動寫入設定、停用內建長期記憶、嘗試自動安裝對應外掛並執行 `whoami` 與 MCP 工具清單交握驗證，本機記憶亦可一併遷入。尚未部署服務端時可直接在本機以 Docker 啟動一套實例（`kioku local up`），記憶編輯、託管憑證與存取金鑰管理可在控制台內按 `o` 開啟網頁管理介面。需要 Node.js 22.12 以上版本（命令列內建介面完全零外部相依）。

僅接入特定平台，或用於非互動腳本：

```bash
npx @kioku-memory/cli connect claude-code codex --server-url https://kioku.example.com
npx @kioku-memory/cli login codex --server-url https://kioku.example.com
KIOKU_API_KEY_CODEX=... KIOKU_API_KEY_PI=... npx @kioku-memory/cli install --platforms codex,pi --server-url https://kioku.example.com -y
```

`connect` 與 `login` 涵蓋全部 11 個用戶端：`claude-code`、`codex`、`gemini`、`agy`、`opencode`、`pi`、`omp`、`hermes`、`openclaw`、`dsh`、`zcode`。其中 Claude Code 支援在終端機透過 `kioku connect claude-code` 自動寫入 `~/.config/kioku/claude-code.json`，亦可直接在 `/plugin` 選項中填寫（`/plugin` 選項優先，留空時掛鉤與 `mcp-stdio.mjs` 自動退回讀取本機設定檔）。

## 支援平台

| 平台 | 形態 | 啟動載入 | 每輪召回 | 會話摘要 | 記憶工具 |
|---|---|:-:|:-:|:-:|:-:|
| [Claude Code](plugins/claude-code/README.md) | 外掛市集 | ● | ● | ● | MCP |
| [Codex](plugins/codex/README.md) | 外掛市集 | ● | ● | ● | MCP |
| [Gemini CLI](plugins/gemini/README.md) | 擴充套件 | ● | ● | ● | MCP |
| [Antigravity](plugins/agy/README.md) | 外掛 | ● | ● | ● | MCP |
| [OpenCode](plugins/opencode/README.md) | npm 外掛 | ● | ● | ● | MCP |
| [pi](plugins/pi/README.md) | 擴充套件 | ● | ● | ● | MCP |
| [Oh My Pi](plugins/omp/README.md) | 擴充套件 | ● | ● | ● | 原生轉發\* |
| [Hermes](plugins/hermes/README.md) | 記憶提供方 | ● | ● | ● | 原生轉發\* |
| [OpenClaw](plugins/openclaw/README.md) | 記憶插槽 | ● | ● | ● | 原生轉發\* |
| [DeepSeek Harness](plugins/dsh/README.md) | 生命週期外掛 | ● | ● | ● | MCP |
| [ZCode](plugins/zcode/README.md) | 外掛市集 | ● | ● | ● | MCP |

\* `Hermes` 與 `OpenClaw` 僅在本機入口下透過外掛原生轉發 `/v1/mcp` 工具，`Oh My Pi` 透過擴充套件原生橋接 `/v1/mcp` 工具（均依存取金鑰權限回傳，全權共 11 個）；其餘 8 個平台直接經由 MCP 接入。各外掛的詳細設定與行為請見各自的 README。

<details>
<summary>各平台的安裝步驟</summary>

- **Claude Code**：`/plugin install kioku --marketplace lonelyman0108/kioku-plugins`，在 `/plugin` 中填寫服務位址與存取金鑰（或執行 `kioku connect claude-code`）。先前從 `kioku` 主儲存庫加入過外掛市集者，先執行 `/plugin marketplace remove kioku` 再加入本儲存庫。
- **Codex**：`kioku login codex` → `codex plugin marketplace add lonelyman0108/kioku-plugins` → `codex plugin add kioku@kioku` → 在 `/hooks` 中信任掛鉤。
- **Gemini CLI**：`kioku login gemini` → `git clone https://github.com/lonelyman0108/kioku-plugins` → `gemini extensions link kioku-plugins/plugins/gemini` → 重新啟動 Gemini CLI。
- **Antigravity**：`kioku login agy` → `git clone https://github.com/lonelyman0108/kioku-plugins` → `mkdir -p ~/.gemini/config/plugins && cp -r kioku-plugins/plugins/agy ~/.gemini/config/plugins/kioku` → 開啟新工作階段。
- **OpenCode**：`kioku login opencode` → 開啟 `opencode`，確認 `~/.config/opencode/opencode.json` 的 `plugin` 陣列中已包含 `@kioku-memory/plugin-opencode`。
- **pi**：`kioku login pi` → `pi install git:github.com/lonelyman0108/kioku-plugins`。
- **Oh My Pi**：`kioku connect omp`（瀏覽器授權、寫入 `~/.config/kioku/omp.json` 並將託管擴充套件安裝至 `$(omp config path)/extensions/kioku`）→ 開啟新工作階段。
- **Hermes**：`kioku login hermes` → `hermes plugins install lonelyman0108/kioku-plugins/plugins/hermes --enable`。
- **OpenClaw**：`kioku login openclaw` → `openclaw plugins install npm:@kioku-memory/openclaw` → 重新啟動閘道。
- **DeepSeek Harness**：`kioku login dsh` → `dsh plugin --profile <profile> add github:lonelyman0108/kioku-plugins` → 重新啟動 `dsh`。
- **ZCode**：`kioku connect zcode`（或手動執行 `kioku login zcode` → `zcode plugins marketplace add <外掛目錄>` → `zcode plugins install kioku@kioku` → `zcode plugins enable kioku@kioku`）。

`kioku` 即 `npx @kioku-memory/cli`，亦可透過 `npm install -g @kioku-memory/cli` 全域安裝。不經瀏覽器授權時，可使用 `kioku setup <平台>` 手動填寫存取金鑰。

</details>

## 命令列工具

| 子命令 | 作用 |
|---|---|
| `kioku`（不帶參數） | 互動式控制台：掃描現況、一鍵接入、診斷檢查、切換語言（`L`）與本機遷移 |
| `kioku status [--json]` | 唯讀檢視服務端狀態與本機各用戶端接入概況 |
| `kioku connect [平台…]` | 一站式接入：瀏覽器授權、停用內建記憶、自動安裝外掛與 MCP 交握驗證 |
| `kioku disconnect <平台>` | 中斷接入並還原內建記憶（預設保留外掛，加 `--purge` 一併解除安裝） |
| `kioku uninstall <平台>` | 完整解除安裝一個或多個用戶端的外掛與 Kioku 設定（支援 `--all` / `--dry-run`） |
| `kioku upgrade [平台…]` | 更新已安裝外掛並重新整理本機 MCP 工具清單快取 |
| `kioku migrate [平台…]` | 識別並遷移舊外掛市集來源、過舊外掛、舊工具清單快取與失效存取金鑰 |
| `kioku doctor [平台] [--all] [--json]` | 診斷服務位址、存取金鑰權限與各用戶端設定 |
| `kioku boot` | 預覽啟動載入內容（目前場景對應的常駐記憶與近期會話摘要） |
| `kioku search <查詢>` | 日常記憶檢索（混合檢索召回候選，互動終端機可展開詳情） |
| `kioku get <短ID或標題>` | 依短 ID（`m-xxxxxx`）或精確標題讀取單筆記憶正文、場景標籤與雙鏈 |
| `kioku ls [分組維度]` | 依主題（`topic`）、專案（`project`）、環境（`env`）、場域（`realm`）、用戶端（`runtime`）或類型（`kind`）分組瀏覽可見記憶 |
| `kioku add [標題]` | 寫入新記憶（支援 `--env`、`--realm`、`--project`、`--runtime`、`--topic`、`--pinned`、`--disclosure`、`--valid-to` 與管線輸入） |
| `kioku edit <短ID或標題>` | 互動或流式修改既有記憶的標題、正文、場景標籤、啟動載入模式或有效期限 |
| `kioku delete <短ID或標題>` | 軟刪除既有記憶至回收筒（別名 `kioku rm`） |
| `kioku cred ls` | 列出可見的託管憑證目錄、欄位結構與允許場域（僅中繼資料，不含明文值） |
| `kioku cred set <識別碼>` | 建立或局部更新託管加密憑證（支援常用欄位預設、多欄位、標準輸入與互動引導） |
| `kioku run -e 變數=<識別碼>[#<欄位>] -- <命令>` | 取得憑證值並透過環境變數交給命令執行，agent 無法讀取明文 |
| `kioku lang [en\|zh-CN\|zh-TW\|auto]` | 檢視或設定命令列與外掛的顯示語言 |
| `kioku local [up\|down\|status\|logs]` | 使用 Docker Compose 管理本機 Kioku 服務 |
| `kioku open` | 在預設瀏覽器中開啟 Kioku 管理介面 |
| `kioku login <平台>` | 經瀏覽器授權核發存取金鑰並寫入本機設定 |
| `kioku setup <平台>` | 停用平台內建長期記憶，手動填寫服務位址與存取金鑰 |
| `kioku install --platforms <平台,…>` | 批次接入多個平台，存取金鑰自環境變數讀取（供腳本使用） |
| `kioku clean [平台]` | 偵測並移除衝突的記憶工具（Lore 及常見記憶 MCP） |
| `kioku import --from <來源>` | 將平台本機的長期記憶遷入 Kioku |

完整說明見 [命令列文件](packages/cli/README.md)。Claude Code 等外掛隨附精簡的 `packages/core` 執行階段供掛鉤轉發與 `kioku run` 使用；日常與完整功能命令列建議使用 `npx @kioku-memory/cli` 或全域安裝 `@kioku-memory/cli`。

## 多語言支援

`kioku` 命令列、全螢幕互動控制台與全部用戶端外掛（Node.js 與 Python Hermes）均支援 **English（`en`）**、**简体中文（`zh-CN`）** 與 **繁體中文（`zh-TW`）**，並自動於請求 Kioku 服務端時夾帶 `Accept-Language` 標頭，使服務端提示與工具描述和本機顯示語言保持一致；記憶與憑證寫入時的預設語言以 Kioku 服務端執行個體語言為準（可於 `kioku doctor` 與互動控制台檢視）。

```bash
kioku lang zh-TW              # 設為繁體中文並寫入 ~/.config/kioku/config.json
kioku lang zh-CN              # 設為简体中文
kioku lang en                 # 設為 English
kioku lang auto               # 恢復跟隨系統環境自動偵測
kioku --lang en status        # 單次執行覆寫顯示語言
KIOKU_LANG=zh-TW kioku doctor # 透過環境變數暫時覆寫
```

在全螢幕互動控制台（`kioku`）中按 `L` 即可開啟語言選擇器並即時切換與儲存。

語言解析優先順序（由高至低）：

1. 命令列全域參數 `--lang <語言>` / `--locale <語言>`
2. 環境變數 `KIOKU_LANG` / `KIOKU_LOCALE`
3. `~/.config/kioku/config.json` 中儲存的 `locale` 偏好（遵循 `KIOKU_CONFIG_DIR` / `XDG_CONFIG_HOME`）
4. 系統環境（`LC_ALL`、`LC_MESSAGES`、`LANG` 或作業系統語系；無法識別時預設 `en`）

## 從舊版升級

- 新版 Kioku 採用單人扁平模型（介面代際 `api: 3`），MCP 工具依存取金鑰權限回傳（全權共 11 個：`kioku_boot`、`kioku_search`、`kioku_get`、`kioku_history`、`kioku_browse`、`kioku_create`、`kioku_update`、`kioku_delete`、`kioku_list_credentials`、`kioku_save_credential`、`kioku_reveal_credential`）。既有舊庫資料或 Lore 備份可在管理介面 **設定 › 備份與遷移** 依兩步驟引導匯入。
- 服務端升級完成後，在終端機執行 `npx @kioku-memory/cli migrate`（或在互動控制台按 `M`）：自動清理舊外掛市集來源與包含已移除工具的舊工具清單快取、更新外掛、於瀏覽器一次批次重新授權，並以 `kioku doctor` 驗證。
- 若服務端介面代際舊於目前命令列，新版命令列會明確提示先升級服務端。

## 設計取向

外掛僅負責轉發，不含記憶邏輯與提示詞：召回如何排序、啟動載入納入哪些內容、使用指引怎麼撰寫，全以 Kioku 服務端為準，升級服務端即自動生效。

## 常見問題

**`@kioku-memory/cli` 與外掛內隨附的 `kioku` 有什麼差別？**
各外掛目錄僅隨附精簡的 `packages/core` 執行階段，用於生命週期掛鉤轉發與 `kioku run`。`@kioku-memory/cli`（`npx @kioku-memory/cli`）在此基礎上提供全螢幕互動控制台、一鍵接入、診斷檢查、舊版遷移以及記憶與託管憑證命令列（`boot`、`search`、`get`、`ls`、`add`、`edit`、`delete`、`cred`、`lang`、`local`）。

**`kioku` 會修改 `AGENTS.md` / `CLAUDE.md`，或刪除原有的本機記憶檔案嗎？**
不會。`AGENTS.md`、`CLAUDE.md` 等指令檔案既不會被匯入，也不會被改寫；唯一例外是在執行 `kioku clean` 移除 Lore 時，精確移除其託管寫入的 `@~/.claude/lore-guidance.md` 匯入行。`kioku import` 從不修改或刪除原有的本機記憶檔案。

**為什麼 Hermes 和 OpenClaw 僅在本機入口下啟用？**
它們的工具呼叫直接轉發至 Kioku 的 `/v1/mcp` 端點，使用存取金鑰的全部權限範圍，不依外部聊天工作階段隔離。限制僅於本機入口啟用，可避免外部聊天管道或閘道傳送方存取個人記憶或呼叫 Kioku 工具。

**`kioku run` 如何將託管憑證明文擋在 AI Agent 的上下文之外？**
Agent 透過 `kioku_list_credentials` 檢索憑證識別碼、網址、使用者名稱與欄位中繼資料，並可透過 `kioku_save_credential` 寫入憑證（`kioku_reveal_credential` 讀取明文預設關閉，僅於主力終端存取金鑰明確勾選後開放）。執行 `kioku run -e 變數=<識別碼>[#<欄位>] [--platform <平台>] -- <命令>` 時，`kioku` 優先讀取環境變數並自動回退至本機已設定用戶端（Claude Code 與 OpenCode 外掛亦自動注入執行環境），經 `POST /v1/credentials/resolve` 一次性原子取值並直接注入子程序環境變數，同時移除 `KIOKU_API_KEY` 與 `KIOKU_API_KEY_FILE`，並對標準輸出與標準錯誤中的明文值自動遮罩去敏。

## 開發

```bash
scripts/bootstrap.sh && pnpm install
scripts/check.sh              # 門禁檢查，與 CI 一致
```

需要 Node.js 22、pnpm 與 uv。Hermes 記憶提供方在 `plugins/hermes` 目錄中執行 `uv run pytest`。

> **給貢獻者：** 提交、PR 與協作規範見 [CONTRIBUTING.md](CONTRIBUTING.md) 與 [AGENTS.md](AGENTS.md)，完整文件索引見 [docs/README.md](docs/README.md)，版本異動見 [CHANGELOG.md](CHANGELOG.md)。

## 授權條款

[Apache-2.0](LICENSE)，第三方聲明見 [NOTICE](NOTICE)。
