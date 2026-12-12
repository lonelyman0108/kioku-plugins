<p align="right"><a href="README.md">English</a> | 简体中文 | <a href="README.zh-TW.md">繁體中文</a></p>

<p align="center"><img src="https://raw.githubusercontent.com/lonelyman0108/kioku/main/apps/web/public/favicon.svg" width="72" alt="Kioku"></p>

<h1 align="center">kioku-plugins</h1>

<p align="center">
<b>一处记忆，各处想起。</b><br>
<a href="https://github.com/lonelyman0108/kioku">Kioku</a> 的客户端插件与 <code>kioku</code> 命令行
</p>

<p align="center">
<a href="https://www.npmjs.com/package/@kioku-memory/cli"><img src="https://img.shields.io/npm/v/@kioku-memory/cli?style=flat-square&label=%40kioku-memory%2Fcli&color=2A2B26" alt="@kioku-memory/cli"></a>
<a href="https://www.npmjs.com/package/@kioku-memory/openclaw"><img src="https://img.shields.io/npm/v/@kioku-memory/openclaw?style=flat-square&label=%40kioku-memory%2Fopenclaw&color=2A2B26" alt="@kioku-memory/openclaw"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-2A2B26?style=flat-square" alt="Apache-2.0"></a>
</p>

<p align="center">
<a href="#一条命令接入">一条命令接入</a> ·
<a href="#平台">平台</a> ·
<a href="#命令行">命令行</a> ·
<a href="docs/README.md">文档索引</a> ·
<a href="https://github.com/lonelyman0108/kioku">Kioku 服务端</a>
</p>

## 一条命令接入

```bash
npx @kioku-memory/cli
```

在终端里不带参数运行打开全屏客户端管理控制台（左客户端列表 + 右接入/权限/诊断详情，单键发起批量接入、插件安装、诊断与本地迁移，按 `L` 切换界面语言；`TERM=dumb` 自动回退到流式向导）：先扫描本机已安装客户端并异步校验服务端连接，几个平台一起接入时浏览器里只确认一次，确认后自动写入配置、停用自带长期记忆、尝试自动安装对应插件并执行 `whoami` + MCP 工具清单握手验证，本地记忆可顺带迁入。尚未部署服务端时可直接在本机用 Docker 启动一套实例（`kioku local up`），记忆编辑、托管凭据与访问密钥管理可在控制台内按 `o` 打开网页管理界面。需要 Node.js 22.12 以上（命令行内置界面完全零外部依赖）。

只接特定平台、或非交互使用：

```bash
npx @kioku-memory/cli connect claude-code codex --server-url https://kioku.example.com
npx @kioku-memory/cli login codex --server-url https://kioku.example.com
KIOKU_API_KEY_CODEX=... KIOKU_API_KEY_PI=... npx @kioku-memory/cli install --platforms codex,pi --server-url https://kioku.example.com -y
```

`connect` 与 `login` 覆盖全部 11 个客户端：`claude-code`、`codex`、`gemini`、`agy`、`opencode`、`pi`、`omp`、`hermes`、`openclaw`、`dsh`、`zcode`。其中 Claude Code 支持在终端通过 `kioku connect claude-code` 自动写入 `~/.config/kioku/claude-code.json`，也可直接在 `/plugin` 选项中填写（`/plugin` 选项优先，留空时钩子与 `mcp-stdio.mjs` 自动回退读取本机配置文件）。

## 平台

| 平台 | 形态 | 启动加载 | 每轮召回 | 会话摘要 | 记忆工具 |
|---|---|:-:|:-:|:-:|:-:|
| [Claude Code](plugins/claude-code/README.md) | 插件市场 | ● | ● | ● | MCP |
| [Codex](plugins/codex/README.md) | 插件市场 | ● | ● | ● | MCP |
| [Gemini CLI](plugins/gemini/README.md) | 扩展 | ● | ● | ● | MCP |
| [Antigravity](plugins/agy/README.md) | 插件 | ● | ● | ● | MCP |
| [OpenCode](plugins/opencode/README.md) | npm 插件 | ● | ● | ● | MCP |
| [pi](plugins/pi/README.md) | 扩展 | ● | ● | ● | MCP |
| [Oh My Pi](plugins/omp/README.md) | 扩展 | ● | ● | ● | 原生转发\* |
| [Hermes](plugins/hermes/README.md) | 记忆提供方 | ● | ● | ● | 原生转发\* |
| [OpenClaw](plugins/openclaw/README.md) | 记忆槽位 | ● | ● | ● | 原生转发\* |
| [DeepSeek Harness](plugins/dsh/README.md) | 生命周期插件 | ● | ● | ● | MCP |
| [ZCode](plugins/zcode/README.md) | 插件市场 | ● | ● | ● | MCP |

\* `Hermes` 与 `OpenClaw` 仅在本机入口下通过插件原生转发 `/v1/mcp` 工具，`Oh My Pi` 通过扩展原生桥接 `/v1/mcp` 工具（均按访问密钥权限返回，全权共 11 个）；其余 8 个平台直接经由 MCP 接入。各插件的配置与行为见各自的 README。

<details>
<summary>各平台的安装步骤</summary>

- **Claude Code**：`/plugin install kioku --marketplace lonelyman0108/kioku-plugins`，在 `/plugin` 里填地址与访问密钥（或运行 `kioku connect claude-code`）。之前从 kioku 仓库添加过插件市场的，先 `/plugin marketplace remove kioku` 再添加本仓库。
- **Codex**：`kioku login codex` → `codex plugin marketplace add lonelyman0108/kioku-plugins` → `codex plugin add kioku@kioku` → 在 `/hooks` 里信任钩子。
- **Gemini CLI**：`kioku login gemini` → `git clone https://github.com/lonelyman0108/kioku-plugins` → `gemini extensions link kioku-plugins/plugins/gemini` → 重启 Gemini CLI。
- **Antigravity**：`kioku login agy` → `git clone https://github.com/lonelyman0108/kioku-plugins` → `mkdir -p ~/.gemini/config/plugins && cp -r kioku-plugins/plugins/agy ~/.gemini/config/plugins/kioku` → 新开会话。
- **OpenCode**：`kioku login opencode` → 打开 `opencode`，确认 `~/.config/opencode/opencode.json` 的 `plugin` 里已有 `@kioku-memory/plugin-opencode`。
- **pi**：`kioku login pi` → `pi install git:github.com/lonelyman0108/kioku-plugins`。
- **Oh My Pi**：`kioku connect omp`（浏览器授权、写入 `~/.config/kioku/omp.json` 并将托管扩展安装到 `$(omp config path)/extensions/kioku`）→ 新开会话。
- **Hermes**：`kioku login hermes` → `hermes plugins install lonelyman0108/kioku-plugins/plugins/hermes --enable`。
- **OpenClaw**：`kioku login openclaw` → `openclaw plugins install npm:@kioku-memory/openclaw` → 重启网关。
- **DeepSeek Harness**：`kioku login dsh` → `dsh plugin --profile <profile> add github:lonelyman0108/kioku-plugins` → 重启 dsh。
- **ZCode**：`kioku connect zcode`（或手动 `kioku login zcode` → `zcode plugins marketplace add <插件目录>` → `zcode plugins install kioku@kioku` → `zcode plugins enable kioku@kioku`）。

`kioku` 即 `npx @kioku-memory/cli`，也可以 `npm install -g @kioku-memory/cli`。不想走浏览器授权时用 `kioku setup <平台>` 手动填访问密钥。

</details>

## 命令行

| 子命令 | 作用 |
|---|---|
| `kioku`（不带参数） | 交互式控制台：扫描现状、一键接入、诊断检查、切换语言（`L`）与本地迁移 |
| `kioku status [--json]` | 只读查看服务端状态与本机各客户端接入概况 |
| `kioku connect [平台…]` | 一站式接入：浏览器授权、停用自带记忆、自动装插件与 MCP 握手验证 |
| `kioku disconnect <平台>` | 断开接入并恢复自带记忆（默认保留插件，加 `--purge` 一并卸载） |
| `kioku uninstall <平台>` | 完整卸载一个或多个客户端的插件与 Kioku 配置（支持 `--all` / `--dry-run`） |
| `kioku upgrade [平台…]` | 更新已安装插件并刷新本机 MCP 工具清单缓存 |
| `kioku migrate [平台…]` | 识别并迁移旧插件市场来源、过旧插件、旧工具清单缓存与失效访问密钥 |
| `kioku doctor [平台] [--all] [--json]` | 诊断服务地址、访问密钥权限与各客户端配置 |
| `kioku boot` | 预览启动加载内容（当前场景对应的常驻记忆与近期会话摘要） |
| `kioku search <查询>` | 日常记忆检索（混合检索召回候选，交互终端可展开详情） |
| `kioku get <短ID或标题>` | 按短 ID（`m-xxxxxx`）或精确标题读取单条记忆正文、场景标签与双链 |
| `kioku ls [分组维度]` | 按主题（`topic`）、项目（`project`）、环境（`env`）、场域（`realm`）、客户端（`runtime`）或类型（`kind`）分组浏览可见记忆 |
| `kioku add [标题]` | 写入新记忆（支持 `--env`、`--realm`、`--project`、`--runtime`、`--topic`、`--pinned`、`--disclosure`、`--valid-to` 与管道输入） |
| `kioku edit <短ID或标题>` | 交互或流式修改现有记忆标题、正文、场景标签、启动加载模式或有效期 |
| `kioku delete <短ID或标题>` | 软删除现有记忆至回收站（别名 `kioku rm`） |
| `kioku cred ls` | 列出可见的托管凭据目录、字段结构与允许场域（仅元数据，不含明文值） |
| `kioku cred set <标识>` | 创建或局部更新托管加密凭据（支持常用字段预设、多字段、标准输入与交互引导） |
| `kioku run -e 变量=<标识>[#<字段>] -- <命令>` | 取凭据的值放进环境变量交给命令，agent 无法读取明文 |
| `kioku lang [en\|zh-CN\|zh-TW\|auto]` | 查看或设置命令行与插件的显示语言 |
| `kioku local [up\|down\|status\|logs]` | 使用 Docker Compose 管理本机 Kioku 服务 |
| `kioku open` | 在默认浏览器中打开 Kioku 管理界面 |
| `kioku login <平台>` | 浏览器授权签发访问密钥并写好本机配置 |
| `kioku setup <平台>` | 停用平台自带长期记忆，手动填写服务地址与访问密钥 |
| `kioku install --platforms <平台,…>` | 几个平台一起接入，访问密钥从环境变量读（给脚本用） |
| `kioku clean [平台]` | 检测并卸载冲突的记忆工具（Lore 及常见记忆 MCP） |
| `kioku import --from <来源>` | 把平台本地的长期记忆迁进 Kioku |

完整说明见 [命令行文档](packages/cli/README.md)。Claude Code 等插件自带精简的 `packages/core` 运行时用于钩子转发与 `kioku run`；日常与全功能命令行推荐 `npx @kioku-memory/cli` 或全局安装 `@kioku-memory/cli`。

## 多语言支持

`kioku` 命令行、全屏交互控制台与全部客户端插件（Node.js 与 Python Hermes）均支持 **English（`en`）**、**简体中文（`zh-CN`）** 与 **繁體中文（`zh-TW`）**，并自动向 Kioku 服务端携带 `Accept-Language` 请求头，使服务端提示与工具描述和本机显示语言保持一致；记忆与凭据写入时的默认语言以 Kioku 服务端实例语言为准（可在 `kioku doctor` 与交互控制台查看）。

```bash
kioku lang zh-CN              # 设为简体中文并写入 ~/.config/kioku/config.json
kioku lang zh-TW              # 设为繁體中文
kioku lang en                 # 设为 English
kioku lang auto               # 恢复跟随系统环境自动检测
kioku --lang en status        # 单次调用覆盖显示语言
KIOKU_LANG=zh-TW kioku doctor # 通过环境变量临时覆盖
```

在全屏交互控制台（`kioku`）中按 `L` 即可打开语言选择器并即时切换与保存。

语言解析优先级（由高到低）：

1. 命令行全局参数 `--lang <语言>` / `--locale <语言>`
2. 环境变量 `KIOKU_LANG` / `KIOKU_LOCALE`
3. `~/.config/kioku/config.json` 中保存的 `locale` 偏好（遵循 `KIOKU_CONFIG_DIR` / `XDG_CONFIG_HOME`）
4. 系统环境（`LC_ALL`、`LC_MESSAGES`、`LANG` 或操作系统语言；未识别时默认 `en`）

## 从旧版升级

- 新版 Kioku 采用单人扁平模型（接口代际 `api: 3`），MCP 工具按访问密钥权限返回（全权共 11 个：`kioku_boot`、`kioku_search`、`kioku_get`、`kioku_history`、`kioku_browse`、`kioku_create`、`kioku_update`、`kioku_delete`、`kioku_list_credentials`、`kioku_save_credential`、`kioku_reveal_credential`）。已有旧库数据或 Lore 备份可在管理界面 **设置 › 备份与迁移** 按两步引导导入。
- 服务端升级完成后，在终端运行 `npx @kioku-memory/cli migrate`（或在交互控制台按 `M`）：自动清理旧插件市场来源与包含已移除工具的旧工具清单缓存、更新插件、在浏览器内批量重新授权并用 `kioku doctor` 验证。
- 若服务端接口代际旧于当前命令行，新版命令行会明确提示先升级服务端。

## 设计取向

插件只转发，不含记忆逻辑与提示词：召回怎么排、启动加载放什么、使用指引怎么写，都以 Kioku 为准，升级服务端就生效。

## 常见问题

**`@kioku-memory/cli` 与插件内附带的 `kioku` 有什么区别？**
各插件目录只附带精简的 `packages/core` 运行时，用于生命周期钩子转发与 `kioku run`。`@kioku-memory/cli`（`npx @kioku-memory/cli`）在此基础上提供全屏交互控制台、一键接入、诊断检查、旧版迁移以及记忆与托管凭据命令行（`boot`、`search`、`get`、`ls`、`add`、`edit`、`delete`、`cred`、`lang`、`local`）。

**`kioku` 会修改 `AGENTS.md` / `CLAUDE.md`，或删除原有的本地记忆文件吗？**
不会。`AGENTS.md`、`CLAUDE.md` 等指令文件既不会被导入，也不会被改写；唯一例外是在执行 `kioku clean` 卸载 Lore 时，精确移除其托管写入的 `@~/.claude/lore-guidance.md` 导入行。`kioku import` 从不修改或删除原有的本地记忆文件。

**为什么 Hermes 和 OpenClaw 只在本机入口下启用？**
它们的工具调用直接转发到 Kioku 的 `/v1/mcp` 端点，使用访问密钥的全部权限范围，不按外部聊天会话做隔离。限制仅在本机入口启用，可避免外部聊天渠道或网关发送方访问个人记忆或调用 Kioku 工具。

**`kioku run` 如何把托管凭据明文挡在 AI Agent 的上下文之外？**
Agent 通过 `kioku_list_credentials` 检索凭据标识、网址、用户名与字段元数据，并可通过 `kioku_save_credential` 写入凭据（`kioku_reveal_credential` 读取明文默认关闭，仅在主力终端访问密钥显式勾选后开放）。执行 `kioku run -e 变量=<标识>[#<字段>] [--platform <平台>] -- <命令>` 时，`kioku` 优先读取环境变量并自动回退至本机已配置客户端（Claude Code 与 OpenCode 插件亦自动注入运行环境），经 `POST /v1/credentials/resolve` 一次性原子取值并直接注入子进程环境变量，同时移除 `KIOKU_API_KEY` 与 `KIOKU_API_KEY_FILE`，并对标准输出与标准错误中的明文值自动脱敏。

## 开发

```bash
scripts/bootstrap.sh && pnpm install
scripts/check.sh              # 门禁，与 CI 一致
```

需要 Node.js 22、pnpm 与 uv。Hermes 记忆提供方在 `plugins/hermes` 目录里运行 `uv run pytest`。

> **给贡献者：** 提交、PR 与协作规范见 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [AGENTS.md](AGENTS.md)，完整文档索引见 [docs/README.md](docs/README.md)，版本变化见 [CHANGELOG.md](CHANGELOG.md)。

## 许可证

[Apache-2.0](LICENSE)，第三方声明见 [NOTICE](NOTICE)。
