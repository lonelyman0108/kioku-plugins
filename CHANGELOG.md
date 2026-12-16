# 更新日志

## [未发布]

## [1.4.0] - 2026-12-16

Aligned with Kioku server `v1.5.0` (`api: 3`). `@kioku-memory/cli`, `@kioku-memory/openclaw`, and `@kioku-memory/plugin-opencode` are published together at `1.4.0`; all 11 platform plugins and manifests are synced at `1.4.0` on `main`.

### Features

- **Disabled Managed-Credentials Support & Plugin Tool-Cache Self-Healing**: Parsed optional `features.credentials` from `/v1/whoami` (backwards-compatible with older servers) and refined disabled-state presentation across TUI, `kioku status`, `kioku doctor`, and onboarding summaries without triggering false warning badges—displaying `Disabled on instance` / `Credentials disabled` cleanly and propagating `who.features` in `--json` output. Added fail-fast interactive preflight checks to `kioku cred set` (wizard and TTY `-f <field>` prompts) to catch disabled credentials, missing permissions, read-only keys, and generic-only scopes before prompting, while keeping non-interactive stdin/pipe `PUT` requests zero-overhead. Enhanced `openclaw` and `omp` plugins with self-healing tool-manifest caches that detect disabled-credential / stale-tool rejections on both `{ isError: true }` results and thrown errors and trigger cooldown-guarded background refreshes (`openclaw` also refreshes silently after zero-latency cached cold starts) (#76).

### Maintenance

- **Restored Automated npm `edge` Preview Releases**: Restored `.github/workflows/edge.yml`, `scripts/ci/edge-release.sh`, and `--edge` mode in `scripts/ci/publish-npm.sh` so passing `main` builds automatically publish `<major>.<minor>.<patch+1>-edge.<UTC>.g<sha>` packages under the npm `edge` dist-tag via OIDC without touching `latest`, and update the rolling bilingual `edge` GitHub Pre-release (#77).

---

与 Kioku 服务端 `v1.5.0`（`api: 3`）同步对齐。`@kioku-memory/cli`、`@kioku-memory/openclaw` 与 `@kioku-memory/plugin-opencode` 一并发布至 `1.4.0`，全部 11 个平台插件清单与源码已随主干同步至 `1.4.0`。

### 新功能

- **适配实例托管凭据停用展示与插件工具缓存自愈**：解析 `/v1/whoami` 可选字段 `features.credentials`（兼容旧版服务端），在 TUI、`kioku status`、`kioku doctor` 与接入摘要中中性展示实例凭据停用态（不触发误报警告，TUI 凭据权限支持「实例已停用 / 禁止 / 仅注入 / 注入与读取明文」四档，`--json` 原样透出 `features`）；为 `kioku cred set` 交互向导与 TTY `-f <field>` 隐藏输入补齐前置静默探测，提前拦截实例停用、无凭据权限、只读密钥与仅通用场域四类必败条件（非交互管道保持零额外请求）；增强 `openclaw` 与 `omp` 插件工具清单缓存自愈能力，识别调用返回错误与抛错中的工具失效或凭据停用信号并按冷却期后台刷新（`openclaw` 同步改为冷启动 0ms 读缓存注册后后台静默核对）（#76）。

### 工程与发布

- **恢复 npm `edge` 预览包自动发布流水线**：恢复 `.github/workflows/edge.yml`、`scripts/ci/edge-release.sh` 与 `scripts/ci/publish-npm.sh --edge`，`main` 分支 CI 通过后自动经 OIDC 发布 `<主>.<次>.<修订+1>-edge.<UTC>.g<短提交>` 至 npm `edge` 标签（不动 `latest`），并同步更新滚动双语 `edge` GitHub Pre-release（#77）。

## [1.3.0] - 2026-12-13

Aligned with Kioku server `v1.4.0` (`api: 3`). `@kioku-memory/cli`, `@kioku-memory/openclaw`, and `@kioku-memory/plugin-opencode` are published together at `1.3.0`; all 11 platform plugins and manifests are synced at `1.3.0` on `main`.

### Features

- **Full-Platform Credential Tooling, `kioku run` Fallback & OpenCode Injection**: Updated OpenClaw's static 11-tool allowlist and Oh My Pi (`omp`) tool classification and subagent write-tool restrictions to support `kioku_list_credentials`, `kioku_save_credential`, and `kioku_reveal_credential`. Enhanced `kioku run` with local client profile fallback and explicit `--platform` selection (failing strictly on corrupt explicit profiles or malformed env values instead of silently falling back) across all 10 vendored plugin runtimes, and added automatic `shell.env` injection with bundled `bin/kioku` packaging in the OpenCode plugin (#71, #75).
- **Split Credential Permissions, Index Columns & Unified Trilingual Copy**: Parsed `canRevealCredentials` from `/v1/whoami` and split TUI detail permissions into separate Memory Permission and Credential Permission lines (`Disabled / Inject only / Inject & read plaintext`, highlighting plaintext-read access in warning color). Standardized trilingual credential-permission terminology across `doctor`, `status`, `setup`, and docs, and added plaintext index columns (`uris`, `username`) to `kioku cred ls` (#72).
- **Locale Propagation, Locale-Aware Tool Caches & Server Default Locale Display**: Added `Accept-Language` header forwarding for dynamic remote MCP registrations in OpenCode and pi plugins and explicit `locale` propagation in `import`, TUI, and wizard flows. Added locale tracking and background refresh invalidation to OpenClaw and Oh My Pi (`omp`) cached tool manifests (preventing stale in-flight refreshes from overwriting newer locales and clearing OpenClaw `boots` cache on locale switches) across all 10 vendored copies. Surfaced sanitized server default locale (`who.locale`) in `kioku doctor` (including `--json` `serverLocale`) and TUI details, and improved `formatServerBuild` for uppercase `V`/`DEV` and `<sha>-dirty` builds (#73).

### Bug Fixes & Maintenance

- **Removed Deprecated `{{cred:...}}` Checks & Aligned Documentation**: Removed retired `{{cred:...}}` client-side checks, obsolete credential-reference copy across all three locales, and legacy `credentialRefs` from E2E fakes; corrected outdated tool counts, write-tool lists, TUI shortcuts, `kioku disconnect` / `uninstall` / `connect omp`, and `kioku run` fallback documentation across trilingual root READMEs, CLI README, and 8 platform plugin READMEs (#71, #73).
- **TUI Server-Address Half-State Flicker & E2E Stability**: Fixed the brief "server address not set" flicker while persisting a newly probed URL in TUI (`runServerSetup` / `runLocalSetup`), relaxed TUI interaction test wait thresholds for Windows CI stability, and constrained isolated Hermes E2E installs to `--python >=3.11,<3.14` to avoid Python 3.14+ incompatibilities (#70, #72).

---

与 Kioku 服务端 `v1.4.0`（`api: 3`）同步对齐。`@kioku-memory/cli`、`@kioku-memory/openclaw` 与 `@kioku-memory/plugin-opencode` 一并发布至 `1.3.0`，全部 11 个平台插件清单与源码已随主干同步至 `1.3.0`。

### 新功能

- **全平台凭据存取工具适配、`kioku run` 本地回退链与 OpenCode 注入**：同步更新 OpenClaw 静态 11 工具白名单与 Oh My Pi（`omp`）读写工具分类及子代理写工具限制，支持 `kioku_list_credentials`、`kioku_save_credential` 与 `kioku_reveal_credential`；增强 `kioku run` 本地客户端配置回退链与 `--platform` 指定（显式指定平台配置损坏或环境变量格式错误时严格报错，拒绝静默降级）并同步全部 10 处插件内置 `lib/` 副本；为 OpenCode 插件接入 `shell.env` 自动注入并将内置 `bin/kioku` 纳入 npm 发布清单（#71、#75）。
- **TUI 拆分凭据权限行、凭据列表索引列与三语用词统一**：解析 `/v1/whoami` 的 `canRevealCredentials` 字段，将 TUI 详情权限拆分为「记忆权限」与「凭据权限」两行独立展示（禁止 / 仅注入 / 注入与读取明文，开启明文读取时以告警色提示）；统一 `doctor`、`status`、`setup` 与三语词典及文档中的凭据权限用词；`kioku cred ls` 补充明文索引列 `uris` 与 `username`（#72）。
- **补齐语言透传、工具缓存按语言失效与服务端默认语言展示**：为 OpenCode 与 pi 动态注册远程 MCP 补齐 `Accept-Language` 透传，并在 `import`、TUI 与向导中显式传递 `locale`；为 OpenClaw 与 Oh My Pi（`omp`）工具清单缓存增加 `locale` 维度与语言变更后台刷新（防范在途旧语言刷新覆盖缓存，OpenClaw 同步清理 `boots` 缓存），同步 10 处内置 `lib/mcp.mjs` 副本；在 `kioku doctor`（含 `--json` 的 `serverLocale`）与 TUI 详情面板展示经清洗的服务端默认语言（`who.locale`），并完善 `formatServerBuild` 对大小写 `V`/`DEV` 及 `<sha>-dirty` 的处理（#73）。

### 问题修复与维护

- **清理废弃 `{{cred:...}}` 校验与全量文档纠偏**：移除已废弃的 `{{cred:...}}` 客户端拦截、三语旧「凭据引用」文案与 E2E fake 中的 `credentialRefs` 字段；同步修正三语根 README、CLI README 与 8 份平台插件 README 中的工具数量、写工具列表、TUI 快捷键、`kioku disconnect` / `uninstall` / `connect omp` 与 `kioku run` 本地配置回退说明（#71、#73）。
- **修复 TUI 保存服务地址半态闪烁与 E2E 稳定性**：修复 TUI 保存新服务地址或切换本机实例写盘期间短暂闪现「尚未设置服务地址」的半态重绘问题；放宽 TUI 交互测试等待上限以消除 Windows CI 并行测试偶发超时抖动；隔离 Hermes E2E 显式约束 `--python >=3.11,<3.14` 避免误选不兼容 Python 3.14+（#70、#72）。

## [1.2.0] - 2026-12-10

Aligned with Kioku server `v1.3.0` (`api: 3`). `@kioku-memory/cli`, `@kioku-memory/openclaw`, and `@kioku-memory/plugin-opencode` are published together at `1.2.0`; all 11 platform plugins and manifests are synced at `1.2.0` on `main`.

### Features

- **Oh My Pi (`omp`) Native Extension & Full CLI Support**: Added the standalone `plugins/omp` extension (bundled and managed by `@kioku-memory/cli` into `<agentDir>/extensions/kioku/` with `.kioku-managed.json`), bridging Kioku tools via `pi.registerTool` with tiered exposure (4 top-level `essential` tools + 5 `discoverable` catalog commands, local cache sync, and background refresh), automatic write-tool hiding in subagents, stealth `boot` / `recall` injection (`display: false` with `bootNonce` delivery verification), long-session history filtering, and `turn.end` reporting. Integrated Oh My Pi across all CLI commands (`connect`, `login`, `setup`, `install`, `upgrade`, `uninstall`, `doctor`, `status`, `clean`, `migrate`, and TUI) in English, Simplified Chinese, and Traditional Chinese, resolving active agent directories via `omp config path` with `OMP_PROFILE` / `PI_PROFILE`, `PI_CONFIG_DIR`, `PI_CODING_AGENT_DIR`, and `XDG_DATA_HOME` conflict detection. When connected to older Kioku servers that do not yet recognize `runtimeFamily: "omp"`, batch authorization splits out `omp` with clear upgrade guidance without downgrading to `generic` or blocking other clients in the same batch. Added `"omp": { "extensions": [] }` in root `package.json` to prevent `omp plugin install` from falling back to `plugins/pi` (#68).
- **Antigravity T3 Code Isolated-Profile Compatibility**: Added boundary-anchored `extractUserPrompt` in `plugins/agy` hooks to unwrap T3 Code `<t3_code_instructions>` and `<runtime_info>` templates and extract the real `<user_request>` content cleanly (supporting nested tags and `Context handoff` while preventing empty prompts from reusing prior turns on `turn.end`). Extended CLI Antigravity detection, TUI, `kioku doctor agy`, `kioku upgrade --check`, and uninstall/cleanup to maintain idempotent single-plugin symlinks (`<profile>/config/plugins/kioku -> ~/.gemini/config/plugins/kioku`) across `~/.t3/userdata/providers/antigravity/*` on macOS and Linux while preserving sibling plugins, local directories, and external symlinks (#67).

### Maintenance

- **Formal Tag-Only npm Releases**: Removed the automated `main`-branch `edge` npm preview release workflow so packages are published exclusively from formal `v*` version tags; CLI semver checks remain compatible with `-edge` versions so prior `@edge` users transition smoothly back to `latest` (#66).

---

与 Kioku 服务端 `v1.3.0`（`api: 3`）同步对齐。`@kioku-memory/cli`、`@kioku-memory/openclaw` 与 `@kioku-memory/plugin-opencode` 一并发布至 `1.2.0`，全部 11 个平台插件清单与源码已随主干同步至 `1.2.0`。

### 新功能

- **Oh My Pi（`omp`）原生扩展与全链路 CLI 支持**：新增独立插件 `plugins/omp`（纳入 `@kioku-memory/cli` 内嵌托管并部署至 `<agentDir>/extensions/kioku/`，含 `.kioku-managed.json` 标记），通过 `pi.registerTool` 分层曝光 Kioku 工具（4 个 `essential` 顶层工具 + 5 个 `discoverable` 折叠命令，支持本地缓存同步注册与后台刷新），子代理自动隐藏写工具，主会话支持 `display: false` 隐身注入、`bootNonce` 精确落地确认、长会话历史过滤与 `turn.end` 上报；全套命令行（`connect`、`login`、`setup`、`install`、`upgrade`、`uninstall`、`doctor`、`status`、`clean`、`migrate` 与 TUI）及三语词典同步接入，优先经 `omp config path` 解析生效目录并支持 `OMP_PROFILE` / `PI_PROFILE`、`PI_CONFIG_DIR`、`PI_CODING_AGENT_DIR` 与 `XDG_DATA_HOME` 冲突扫描；连接尚不支持 `runtimeFamily: "omp"` 的旧版服务端时自动将 `omp` 从批量授权中拆出并提示升级，不降级 `generic`、不影响同批其他平台；根 `package.json` 新增 `"omp": { "extensions": [] }` 防止 `omp plugin install` 误回退加载 `plugins/pi`（#68）。
- **Antigravity 兼容 T3 Code 隔离目录与提示词解包**：`plugins/agy` 钩子新增锚定边界的 `extractUserPrompt`，自动剥离 T3 Code `<t3_code_instructions>` 与 `<runtime_info>` 模板壳并提取真实 `<user_request>` 正文（兼容嵌套标签与 `Context handoff`，防止空请求在 `turn.end` 复用上一轮输入）；CLI 探测、TUI、`kioku doctor agy`、`kioku upgrade --check` 与卸载清理同步覆盖 macOS / Linux 下 `~/.t3/userdata/providers/antigravity/*`，幂等维护单插件软链 `<profile>/config/plugins/kioku -> ~/.gemini/config/plugins/kioku` 且不影响同目录其他插件、本地真实目录或外部软链（#67）。

### 工程与发布

- **npm 仅保留正式版本 tag 发布**：移除 `main` 合入后自动推送 npm `edge` 预览包的工作流，npm 公开包统一由正式 `v*` tag 触发发布；CLI 仍保留 `-edge` 预发布版本比较兼容，旧 `@edge` 用户可平滑引导切回 `latest`（#66）。

## [1.1.1] - 2026-12-07

Aligned with Kioku server `v1.1.1` (`api: 3`). `@kioku-memory/cli`, `@kioku-memory/openclaw`, and `@kioku-memory/plugin-opencode` are published together at `1.1.1`; all repository-installed platform plugins and manifests are synced at `1.1.1` on `main`.

### Features

- **Complete Agent Uninstall & Previous-Value Config Restore**: Added `kioku uninstall <platform...|--all>` (with `--keep-plugin`, `--keep-config`, `--dry-run`, `-y`) to uninstall plugins via native platform CLIs across all 10 platforms before undoing config (also resolving OpenClaw gateway restarts and safe JSON cleanup for desktop-only OpenClaw/ZCode installs, while keeping Hermes `config.yaml` read-only). Extended `kioku disconnect` to support multiple platforms, `--all`, and `--purge`. Added lightweight `~/.config/kioku/setup-state.json` (`0600`, no plaintext secrets) to record `existedBefore` and prior toggle values (including Codex `features.memories`, Claude Code `autoMemoryEnabled`, Gemini `save_memory`, Antigravity `plugins.kioku.enabled`, OpenClaw memory slot & `allowConversationAccess`, and Hermes provider toggles) so uninstall accurately restores Kioku-managed fields and removes newly created empty files without overwriting subsequent user edits (#64).
- **Multi-Platform Conflict Cleanup**: Extended `kioku clean` to accept multiple platforms and `--all`, unifying external memory tool conflicts, legacy Kioku leftovers, and duplicate self-shadowing `mcp.kioku` entries (`--no-legacy` to opt out), while printing actionable manual steps for warning-only items (#64).
- **Server Build Display & Plugin Update Checks**: Parsed optional `commit` and `builtAt` from `GET /v1/health` and displayed formatted build versions (`vX.Y.Z (short7)` / `edge (short7)`) across the TUI header, detail pane, `kioku status`, `kioku doctor`, and `kioku local status`. Added lightweight `@kioku-memory/cli` npm `dist-tags` update checks (`12h` success / `1h` failure cache in `update-check.json`, skipped in non-interactive/`--json`/CI/`KIOKU_NO_UPDATE_CHECK` runs), manual force-check (`U` in TUI, `kioku upgrade --check`, `kioku status --check-update`), automatic config sync during `kioku upgrade` (`--no-sync-config` to skip), and zero-subprocess installed-version detection across all 10 platforms (#64).
- **TUI Overhaul & Responsive Layout**: Added in-place left-rail checkbox multiselect (`Space` / `a`) with single-line summary preview and batch action menu (`Enter`); consolidated left-rail status badges into 7 clear states including `↑ Update` and `! Conflict`; tightened footer shortcuts to priority-filtered verb phrases with `…` overflow; deduplicated `Enter` and `m` on healthy rows (`[Enter] Actions`, keeping `m` active) and omitted inactive `Enter` hints while offline; added unified context menu (`m`) and 3-item copy menu (`c` / `y`, using `<KIOKU_API_KEY>` redacted placeholders); and aligned all remaining plugin manifests with `scripts/bump-version.sh` (#64).

### Bug Fixes

- **Safer Destructive Prompts & Window-Size Rendering**: Changed `danger: true` confirmation modals to default to Cancel with scrollable previews; removed bare `u` single-key uninstall; fixed `onResize` scroll clamping, off-by-one `multiselect` viewport height, and short-terminal modal button clipping across `48×12` to `160×48` in all three locales (#64).
- **Cleanup, Semver & Adapter Edge Cases**: Fixed `compareSemver` dropping `-edge` prerelease suffixes; resolved Gemini/ZCode managed-bundle cleanup deadlocks; prevented uninstalling shared third-party plugin marketplaces and removing all handwritten Claude Code MCP configs when no plugin is active; fixed Codex inline TOML `{}` counting, `dsh` removing only the first managed block, OpenClaw `plugins.installs` and explicit `false` preservation, Claude Code corrupt profile deletion and skipped-backup messaging, Antigravity `antigravity-cli` legacy path cleanup, OpenCode `.jsonc` version reading and project config handling, and ZCode desktop `v2/config.json` recognition (#64).

---

与 Kioku 服务端 `v1.1.1`（`api: 3`）同步对齐。`@kioku-memory/cli`、`@kioku-memory/openclaw` 与 `@kioku-memory/plugin-opencode` 一并发布至 `1.1.1`，全部 10 个平台插件清单与源码已随主干同步至 `1.1.1`。

### 新功能

- **完整卸载 Agent 配置与精准前值恢复**：新增 `kioku uninstall <平台…|--all>`（支持 `--keep-plugin`、`--keep-config`、`--dry-run`、`-y`），覆盖全部 10 个平台，先卸载插件再撤回配置（含 OpenClaw 网关重启、纯桌面端 OpenClaw/ZCode 安全改写 JSON，Hermes `config.yaml` 保持只读提示）；扩展 `kioku disconnect` 支持多平台、`--all` 与 `--purge`；新增轻量 `~/.config/kioku/setup-state.json`（`0600`、零明文密钥）记录 `existedBefore` 与接入前开关值（含 Codex `features.memories`、Claude Code `autoMemoryEnabled`、Gemini `save_memory`、Antigravity `plugins.kioku.enabled`、OpenClaw 记忆槽位与 `allowConversationAccess`、Hermes provider 开关），卸载时精准还原 Kioku 托管字段并回收新建空文件，不覆盖用户后续改动（#64）。
- **多平台一键清空冲突**：扩展 `kioku clean` 支持多平台与 `--all`，统一纳入外部记忆工具冲突、旧版 Kioku 遗留与自身重复遮蔽 `mcp.kioku`（`--no-legacy` 可关）；仅含告警型冲突时输出明确手工处理步骤（#64）。
- **服务端构建版本展示与插件更新检测**：解析 `GET /v1/health` 可选 `commit` 与 `builtAt`，在 TUI 顶栏（窄屏保版本截 host）、右侧详情、`kioku status`、`kioku doctor` 与 `kioku local status` 展示 `vX.Y.Z (short7)` / `edge (short7)` 与构建日期；新增基于 `@kioku-memory/cli` npm `dist-tags` 的轻量更新检测（`update-check.json` 12h 成功 / 1h 失败退避缓存，非交互/`--json`/CI/`KIOKU_NO_UPDATE_CHECK` 不自动联网）、手动强刷（TUI `U`、`kioku upgrade --check`、`kioku status --check-update`）、`kioku upgrade` 默认幂等同步托管配置（`--no-sync-config` 可跳过）及 10 平台纯文件零子进程已装版本读取（#64）。
- **TUI 交互重构与两档响应适配**：左侧列表支持 `Space` / `a` 原位 `[ ]`/`[x]` 复选框多选与右栏首行单行汇总及批量操作菜单；状态徽标收敛为 7 档并补齐 `↑ 可更新` 与 `! 有冲突`；底栏精简为优先级筛选动词短语并附 `…` 溢出提示，正常健康态自动去重 `m` 键帽（显示 `[Enter] 操作`、`m` 仍可用），离线无主动作时不误显 `Enter`，中文导航键帽统一为「移动」；新增上下文操作菜单（`m`）与 3 项复制菜单（`c` / `y`，配置片段一律使用 `<KIOKU_API_KEY>` 脱敏占位）；扩展 `scripts/bump-version.sh` 统一管理全部 14 份清单与 `uv.lock`（#64）。

### 问题修复

- **高危确认防误触与窗口缩放修复**：将 `danger: true` 确认弹窗改为默认选中「取消」并支持滚动预览；移除易误触的裸 `u` 单键卸载；修复 `onResize` 滚动钳制、`multiselect` 视窗高度差 1 行与矮屏弹窗裁切按钮，覆盖 `48×12` 至 `160×48` 7 档三语渲染验收（#64）。
- **清理、版本比较与适配器边角修复**：修复 `compareSemver` 丢弃 `-edge` 预发布后缀的问题；解除 Gemini/ZCode 托管插件包死锁残留；避免误删共享第三方插件市场及无插件时误删全部手写 Claude Code MCP；修复 Codex 行内表 `{}` 计数、`dsh` 仅删首段托管块、OpenClaw `plugins.installs` 清理与显式 `false` 保留、Claude Code 损坏配置跳过删除与备份跳过误报、Antigravity `antigravity-cli` 旧路径清理、OpenCode `.jsonc` 版本读取与项目配置处理，以及 ZCode 桌面端 `v2/config.json` 识别（#64）。

## [1.1.0] - 2026-12-04

Aligned with Kioku server `v1.1.0` (`api: 3`). `@kioku-memory/cli`, `@kioku-memory/openclaw`, and `@kioku-memory/plugin-opencode` are published together at `1.1.0`; all repository-installed plugins are synced on `main`.

### Features

- **Exact Search, Atomic Multi-Block Patches & Wikilink Visibility**: Upgraded `kioku search` with `--exact` / `--mode <hybrid|exact>` and `--offset` pagination; upgraded `kioku edit` with single/multi-block partial patches (`--replace`, `--delete-text`, `--insert-under`, `--append`), `--change-summary`, and three-state `--boot-mode`; added unresolved wikilink rendering in `kioku get`, affected backlink warnings in `kioku delete`, and budget/scene/linked-title support in `kioku boot` (#62).
- **Status Insights, Credential Tags & Health Diagnostics**: Surfaced pending organize counts in `kioku status`, added `tags` filtering/updates (`--tag`, `--clear-tags`) and `lastUsedAt` display in `kioku cred`, and distinguished `database: failed` diagnostics from transient unavailability across CLI flows (#62).

### Bug Fixes

- **OpenClaw Key-Bound Tool Cache & Hermes Timeout**: Bound OpenClaw cached tool manifests to API key hashes (`keyHash`), cleared stale caches on key rotation or switch, fixed `refreshTools()` hot-switch races, and aligned the Hermes `prompt.submit` timeout to 5.0s (#62).
- **Localized Read-Only Key Write Errors**: Localized write-tool errors when a read-only API key invokes `kioku add`, `edit`, or `delete` by verifying `canWrite` via `/v1/whoami` on missing/disabled write tools (#61).

---

与 Kioku 服务端 `v1.1.0`（`api: 3`）同步对齐。`@kioku-memory/cli`、`@kioku-memory/openclaw` 与 `@kioku-memory/plugin-opencode` 一并发布至 `1.1.0`，其余按仓库安装的插件已随主干同步更新。

### 新功能

- **精确检索、原子多块补丁与双链可见性**：`kioku search` 新增 `--exact` / `--mode <hybrid|exact>` 精确字面匹配与 `--offset` 分页；`kioku edit` 支持局部单块与原子多块补丁（`--replace`、`--delete-text`、`--insert-under`、`--append`）、`--change-summary` 及三态 `--boot-mode`；`kioku get` 展示断链与关系说明，`kioku delete` 提示受影响反链，`kioku boot` 支持预算、场景覆盖与外链标题展示（#62）。
- **状态待整理计数、凭据标签与故障诊断区分**：`kioku status` 展示待整理建议数；`kioku cred` 支持 `tags` 与 `lastUsedAt` 展示及 `--tag` / `--clear-tags` 更新；命令行与控制台区分数据库只读诊断态 `failed` 与瞬时不可用提示（#62）。

### 问题修复

- **修复 OpenClaw 工具缓存键绑定与 Hermes 超时对齐**：为 OpenClaw 工具缓存补充访问密钥哈希（`keyHash`）校验，切换或轮换密钥时自动清理旧缓存并修复 `refreshTools()` 热切换竞态；将 Hermes `prompt.submit` 超时调整至 5.0 秒以对齐服务端（#62）。
- **修复只读密钥写入报错未本地化**：只读访问密钥执行 `kioku add` / `edit` / `delete` 遇写工具未注册时复核 `/v1/whoami`，返回三语本地化只读提示（#61）。

## [1.0.0] - 2026-12-03

First `v1.0.0` release, aligned with Kioku server `v1.0.0` (`api: 3`). `@kioku-memory/cli`, `@kioku-memory/openclaw`, and `@kioku-memory/plugin-opencode` are published together at `1.0.0`; all repository-installed plugins are synced on `main`.

### Features

- **Full-Stack Trilingual i18n & Inline Language Switcher**: Added English (`en`), Simplified Chinese (`zh-CN`), and Traditional Chinese (`zh-TW`) support across the CLI, TUI workbench, and all platform plugins, with inline language switching during first-run onboarding, improved narrow-screen layouts, and English-first user documentation (#55, #56, #57).
- **CLI Composite Credential Management**: Added CLI commands for managing composite encrypted credentials (multi-field key-value objects) and updated `kioku run` field-resolution guidance (#53).
- **ZCode Native Plugin & CLI Onboarding**: Added native ZCode plugin support and integrated ZCode into CLI detection, onboarding, and diagnostics (#51).
- **Desktop App & CLI Dual-Form Detection**: Upgraded client detection across supported platforms to recognize desktop apps, CLIs, and IDE extensions cohesively, and added a first-launch configuration reminder (#54).

### Bug Fixes

- **Antigravity Stop Hook Deduplication**: Fixed duplicate turn reporting and unexpected abort interception in the Antigravity `Stop` hook (#58).

---

首个正式大版本，与 Kioku 服务端 `v1.0.0`（`api: 3`）同步对齐。`@kioku-memory/cli`、`@kioku-memory/openclaw` 与 `@kioku-memory/plugin-opencode` 一并发布至 `1.0.0`，其余按仓库安装的插件已随主干同步更新。

### 新功能

- **全栈三语国际化与首次引导内联切换语言**：命令行、全屏工作台与全部平台插件全面支持英文（`en`）、简体中文（`zh-CN`）与繁体中文（`zh-TW`），支持首次引导内联切换语言、优化窄屏与向导入口，并将对外文档切为默认英文（#55、#56、#57）。
- **命令行复合凭据管理**：新增命令行复合加密凭据（多字段键值对对象）管理子命令，并补充 `kioku run` 复合字段取值指引（#53）。
- **ZCode 原生插件与命令行接入**：新增 ZCode 原生插件，并纳入 `kioku` 命令行探测、一键接入与诊断流程（#51）。
- **桌面端与命令行双形态识别适配**：升级各平台客户端的桌面应用、命令行与 IDE 扩展双形态识别适配，并新增首次启动配置提醒（#54）。

### 问题修复

- **修复 Antigravity `Stop` 钩子重复上报**：修复 Antigravity `Stop` 钩子重复上报回合与异常终止拦截的问题（#58）。

## [0.6.1] - 2026-11-27

同步适配 Kioku `v0.7.0` 新增能力（保持 `api: 3` 兼容），`@kioku-memory/cli`、`@kioku-memory/openclaw` 与 `@kioku-memory/plugin-opencode` 一并发布至 `0.6.1`。

### 新功能与同步

- **OpenClaw 补齐 `kioku_history` 工具**：同步接入服务端变更历史查询工具，OpenClaw 插件工具清单扩展至 9 个（#49）
- **`kioku boot` 启动预览适配三态目录与场景标签**：兼容服务端 `omittedItems` 分类展示「常驻目录」与「字数预算外 / 单条超限」，并在常驻记忆与目录项下方独立展示四维场景标签（#49）
- **明确 `--env` 主机标识用法**：更新 `kioku add` 与 `kioku edit` 的 `--env` 帮助说明，明确支持系统名及自定义主机标识用于单机环境隔离（#49）

### 工程与发布

- **自动发布 npm `edge` 预览包与滚动预发布页**：`main` 通过 CI 后自动将公开包发布至 npm `edge` 标签，并同步更新 GitHub `edge` 滚动预发布页（#44、#47）

## [0.6.0] - 2026-11-25

同步适配 Kioku `v0.6.0` 单人扁平架构（服务端接口第 3 代），`@kioku-memory/cli`、`@kioku-memory/openclaw` 与 `@kioku-memory/plugin-opencode` 一并发布至 `0.6.0`；其余按仓库安装的 7 个插件已随主干同步更新。

### 不兼容变更

- **要求 Kioku `v0.6.0` 服务端（`api: 3`）**：命令行与全部插件不再兼容旧代服务端，升级本版时需同步将 Kioku 服务端升级至 `v0.6.0`；旧代服务端会自动提示升级指引
- **移除 AstrBot 插件与相关同步脚本**：删除 `plugins/astrbot_plugin_kioku` 与 `scripts/sync-client.sh`
- **移除 `kioku transfer` 与旧概念参数**：删除 `kioku transfer` 子命令，不再支持记忆圈、变体、四级敏感级与旧版地层视觉参数；记忆读写与导入命令全面切换为扁平标签参数（`--env`、`--realm`、`--project`、`--runtime`、`--topic`、`--pinned`）

### 新功能

- **`kioku run` 支持简化凭据标识**：同时支持无字段的裸凭据标识（`-e 变量=<标识>`）与多字段写法（`-e 变量=<标识>#<字段>`），标识支持包含 `.`、`_`、`-`，并与新版凭据解析接口保持一致
- **全部 9 个插件对齐扁平协议**：OpenClaw 收敛至精确 8 个 MCP 工具（`kioku_boot`、`kioku_search`、`kioku_get`、`kioku_browse`、`kioku_create`、`kioku_update`、`kioku_delete`、`kioku_list_credentials`）并同步插件清单；Hermes（Python 记忆提供方）、OpenCode、Claude Code、Codex、pi、DeepSeek Harness、Gemini CLI、Antigravity 全部更新至最新运行时与扁平接口
- **基于 MCP 结构化协议的记忆读写与导入**：`kioku search`、`kioku get`、`kioku ls`、`kioku add`、`kioku edit`、`kioku rm` 与 `kioku import` 改经 `/v1/mcp` 的结构化响应读写扁平记忆与场景标签
- **旧版客户端迁移命令 `kioku migrate`**：自动识别升级后的失效访问密钥（401）、旧插件来源、过旧插件与旧工具清单缓存，支持 `--dry-run` 预览与批量清理、升级插件及浏览器重新授权
- **纸墨风格终端界面**：全屏客户端管理工作台与命令行输出改用统一纸墨视觉（单砖红强调色与细线框，移除旧地层色带），并统一全仓客户端与产品用语

### 问题修复

- **修复 TUI 切换服务地址与刷新时的状态竞态**：慢速初始地址探测返回空值时不再覆盖新设置的地址，且交互测试在忙碌状态收尾后稳定退出
- **修复无参 `kioku migrate` 与 `kioku local up` 边界**：无参运行 `kioku migrate` 时对已更新插件但密钥失效的平台同样安排重新授权；`kioku local up` 启动检测补充服务端接口代际校验，避免误判旧代本机实例为就绪

## [0.5.0] - 2026-11-18

### 新功能

- **全屏双栏客户端管理工作台**：终端无参运行 `kioku` 默认进入零外部依赖的全屏双栏工作台（`TERM=dumb` 时自动回退到流式问答向导），顶栏展示 `記 憶 · kioku-plugins` 与服务器连接状态，左侧客户端列表与右侧详情渐进加载，支持单键接入、批量接入、插件安装更新、连通性诊断、冲突清理与本地记忆迁移，并保留终端原生鼠标框选复制
- **服务器地址持久化**：在 `~/.config/kioku/cli.json` 中自动记住最近使用或配置的 Kioku 服务地址，后续打开工作台或执行管理命令时直接沿用

### 问题修复

- **客户端三态探测与目录消歧**：区分 `installed`（含 CLI、桌面目录与 VS Code / Cursor / Windsurf 扩展）、`config-only`（仅残余配置）与 `absent` 三种状态；未接入的仅残余配置项默认折叠到 `Tab`，已接入但找不到可执行程序的客户端在主列表保留并提示告警；隔离 Gemini CLI 与 Antigravity 共用的 `~/.gemini` 目录，避免误判已安装
- **Windows 与 Windows Terminal 适配加固**：替换 `Consolas` 字体缺失或宽窄飘移字形并补充全屏自动折行保护与 `SIGBREAK` 终端恢复；Windows 下 `clip.exe` 改用 UTF-16LE BOM 编码避免中文复制乱码；查找命令时跳过 `Microsoft\WindowsApps` 下的零字节商店空壳；补齐 PowerShell 安装与下载指引、`$EDITOR` 启动 `.cmd` 编辑器及大小写不敏感的 Claude Code 盘符项目名解析

## [0.4.1] - 2026-11-18

### 问题修复

- 补齐 `@kioku-memory/plugin-opencode` 清单中的 `repository` 字段，修复 npm 受信发布（Sigstore 来源证明）校验失败的问题

## [0.4.0] - 2026-11-18

`@kioku-memory/cli` 重构为零外部运行依赖的单文件包，带来全新的终端地层界面（Strata UI）、插件自动安装与日常记忆读写子命令（要求 Node 22.12 以上）。

### 新功能

- **地层风格终端界面与交互控制台**：全面采用 Kioku 地层视觉语言（细线直角卡片、归属色彩配文字标签、纯字符敏感级纹理、非全屏原地局部重绘，兼容 `NO_COLOR` / `FORCE_COLOR`）；默认控制台自动折叠本机未安装的客户端；浏览器授权等待框新增确认码自动复制、10 分钟倒计时及 `[o]` 打开浏览器 / `[c]` 复制链接 / `[Esc]` 取消快捷键
- **一站式接入管理与插件自动安装**：新增 `kioku connect`、`kioku status [--json]`、`kioku disconnect`、`kioku upgrade`、`kioku open`、`kioku local [up|down|status|logs]`，以及 `kioku doctor --all / --json`；接入完成后自动尝试安装或更新对应客户端插件（Antigravity 目录带托管标记安全管理），并执行 `whoami` 与 MCP 工具清单连通性握手验证
- **Claude Code 统一授权支持**：`kioku connect claude-code`、`kioku login claude-code` 与 `kioku setup claude-code` 现支持浏览器授权并写入 `~/.config/kioku/claude-code.json`；当 `/plugin` 选项留空时，插件钩子与 MCP 包装脚本自动回退读取该配置
- **零配置日常记忆读写命令**：新增 `kioku search`（检索并在交互终端回车展开正文）、`kioku get`（按坐标读取完整属性与多行正文）、`kioku ls`（按本人、应用、人格、通用地层顺序或前缀浏览目录）与 `kioku add`（支持参数、标准输入管道与编辑器写入，遇疑似明文凭据拦阻时不回显原值并支持确认或 `--plaintext-ok` 放行）；支持自动识别本机客户端身份并记住默认选择；`kioku import` 新增 `-y` 与 `--select` 交互勾选子集

## [0.3.0] - 2026-11-17

本版起 `@kioku-memory/plugin-opencode` 一并随 `kioku` 命令行与 OpenClaw 插件发到 npm。

### 新功能

- **新增 OpenCode、Gemini CLI 与 Antigravity 支持**：`kioku` 向导、`kioku login`、`kioku setup` 与 `kioku doctor` 现已覆盖 `opencode`、`gemini` 与 `agy`；三个插件均支持会话启动加载、每轮召回、对话结束写会话摘要并接上 Kioku MCP 记忆工具
- **新增 `kioku clean` 与冲突记忆工具检测**：支持检测并安全卸载 9 个平台上的 Lore 及常见记忆 MCP（Mem0、Supermemory、MCP Memory、Cipher、Claude-Mem）；`setup`、`login`、`install`、`doctor` 与向导会在接入前提示冲突，可通过 `--remove-conflicts` 或向导确认后先清理再接入

### 同步

- AstrBot 插件自带的 Kioku Python 客户端同步到最新（补齐明文检测敏感类别枚举）

## [0.2.0] - 2026-11-12

### 新功能

- **`kioku` 向导**：在终端里不带参数运行 `kioku`，先看到服务器与本机每个平台的状态（装没装、接没接、访问密钥是否有效、插件、自带记忆、本地还有多少条没迁），再按缺什么选动作：接入、重新授权、迁移本地记忆、停用平台、检查、本机起一个 Kioku。每个动作先列计划，确认后才做。要 Node 20.12 以上
- **一次接入几个平台**：几个平台一起申请，浏览器里只确认一次（要 Kioku 0.2.0 以上；旧的服务端自动退回逐个确认）
- **本机起一个 Kioku**：从最新正式版下载 `compose.yaml`、生成 `.env`（密码与主密钥随机生成）、启动并等就绪，显示初始化码、打开初始化页，建好管理员后接着接入平台
- **`kioku install --platforms … [-y]`**：给脚本用，访问密钥从 `KIOKU_API_KEY_<平台>` 读，没给的平台跳过并列出
- 向导与 `install` 不替你装插件，做完列出可以直接复制的安装命令

### 问题修复

- AstrBot 插件带的 Kioku 客户端同步到最新（whoami 的空间名与显示名）

## [0.1.0] - 2026-11-12

第一个发到 npm 的版本：`@kioku-memory/cli`（`kioku` 命令）与 `@kioku-memory/openclaw`（OpenClaw 的记忆插件）。Claude Code、Codex、pi、Hermes、DeepSeek Harness 的插件按仓库安装，不经过发版。

### 新功能

- `kioku setup <平台>`：把平台交给 Kioku 接管。停用平台自带的长期记忆，写下服务地址与访问密钥；认得 `claude-code`、`codex`、`pi`、`hermes`、`openclaw`、`dsh`
- `kioku doctor [平台]`：检查地址、访问密钥的权限、插件装了没有、自带的记忆停了没有
- `kioku login <平台>`：浏览器授权。终端显示确认码，在管理界面确认后拿到访问密钥，不用手动复制
- `kioku import --from <来源>`：把 Claude Code、Hermes、OpenClaw 自带的本地记忆迁进 Kioku，先出计划、确认后才写，重复运行不重复写
- `kioku run`：把凭据经环境变量交给命令，命令的输出里出现凭据的值时打码；提示已到期的凭据
- OpenClaw 的记忆插件：占用记忆槽位，每一轮注入启动加载与召回候选，每轮结束后写会话摘要，并提供读写记忆的工具。只在本机入口的对话里生效
- Codex 插件、pi 扩展、Hermes 的记忆 provider、DeepSeek Harness 的插件：会话开始注入启动加载，每轮注入召回候选，每轮结束后写会话摘要，并接上读写记忆的工具

### 各系统

- macOS、Linux：各平台都实测过
- Windows：`kioku` 命令能起 npm 装的命令（`.cmd`）；五个平台在 Windows 上装插件、注入、上报都核对过，交互界面与 `kioku run` 的信号转发还没有核对
