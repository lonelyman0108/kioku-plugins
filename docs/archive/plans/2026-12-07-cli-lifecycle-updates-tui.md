> 归档于 2026-12-07（已完成）：双仓 PR 已合并（`kioku#286` `a6e146b1`、`kioku-plugins#64` `a070aa0`），随 `v1.1.1` 发布。

# CLI 配置生命周期、版本更新与 TUI 交互改造计划（kioku-plugins）

> 一个主题一份计划，覆盖从决策到收尾的全过程，持续勾选。本计划同步追踪联动主仓 `kioku` 的 `/v1/health` 构建信息扩展 PR。
> 状态：已完成　　开始：2026-12-07　　完成：2026-12-07　　负责人：agent（swarm 协作）
> 全部完成后，在文件第 1 行补充归档说明（`> 归档于 YYYY-MM-DD（已完成）：…`），用 `git mv` 移至 `docs/archive/plans/`（保持原文件名不变），并在 [docs/archive/README.md](../archive/README.md) 中补登记索引。

## 状态总览

更新于 2026-12-07：双仓实现、全量 `scripts/check.sh` 与独立代码审查（含 1 个 P0 + 11 个 P1 + 3 个 P2 修复与复审 LGTM）已全部完成；`kioku` PR #286 已开启，现提交 `kioku-plugins` PR（`--no-merge`）待维护者审阅合并。

| 阶段 | 进度 | 状态 | 结束标志 |
|---|---|---|---|
| 1 · 服务端 `/v1/health` 构建信息（`kioku`） | 2/2 | 已完成 | `GET /v1/health`（含不可用态）返回 `version`/`commit`/`builtAt` 且 `scripts/check.sh` 通过 |
| 2 · 版本基线与更新检测（`kioku-plugins`） | 4/4 | 已完成 | 8 份 manifest 与 `bump-version.sh` 对齐、`version.ts`/`updateCheck.ts`/`api.ts` 落地且单测通过 |
| 3 · 卸载、冲突清理与前值恢复（`kioku-plugins`） | 5/5 | 已完成 | `setupState.ts`、`uninstallPlugin()`、多平台 `clean`、`uninstall` 命令登记及 bug 修复落地且单测通过 |
| 4 · 命令接线、TUI 交互与窗口适配（`kioku-plugins`） | 6/6 | 已完成 | 原位复选框多选、底栏优先级筛选、`m`/`c` 菜单、7 档状态徽标、3 项窗口 bug 修复、三语与 7 档尺寸单测通过 |
| 5 · 全仓门禁、独立代码审查与双仓 PR | 4/4 | 已完成 | 双仓 `scripts/check.sh` 绿、独立审查修复闭环、已开 PR（`kioku-plugins` 因改 `bump-version.sh` 使用 `--no-merge`） |

## 决策摘要

| # | 决策 | 采纳 | 可推翻条件 |
|---|---|---|---|
| 1 | 服务端构建版本暴露位置 | 放入 `GET /v1/health`（`HealthResponse` 与 `UnavailableHealthResponse` 新增可选 `commit`/`builtAt`），未登录态与 `local status` 亦可查看 `edge` 短 SHA | 需收紧匿名端点指纹暴露时迁回鉴权端点 |
| 2 | 「恢复初始配置」边界 | 遵守 `AGENTS.md` 既定原则，仅用轻量 `~/.config/kioku/setup-state.json` 记录 `existedBefore` 与 ~7 个开关前值；卸载时精准还原并删 Kioku 新建后变空的文件，不做整文件快照覆盖 | 出现必须无损还原复杂注释/排版的强需求时再加显式回滚 |
| 3 | `disconnect` 与 `uninstall` 关系 | 新增 `uninstall` 彻底卸载（含卸插件/托管包/前值还原）；`disconnect` 保留轻量断开（复用同一核心，支持多平台/`--all`/`--purge`）；TUI 统一称「卸载配置」 | 维护者希望两者完全合并为同义别名 |
| 4 | `clean` 冲突清理范围 | 支持多平台/`--all`；默认纳入旧版 Kioku 遗留与自身重复遮蔽 `mcp.kioku`；仅分「可自动删 / 仅手工提示」两档，不做三级 Tier 与 JSONC 词法编辑器 | 多冲突工具细粒度挑选成为真实痛点 |
| 5 | 更新检测联网时机与范围 | 交互式 TUI 启动后台按 12h TTL（失败 1h）静默查 `@kioku-memory/cli/dist-tags`（单请求）；非交互/`--json`/`KIOKU_NO_UPDATE_CHECK=1`/`CI` 不联网；`U` / `upgrade --check` 手动强刷并给出全最新确认；GitHub 插件仅按正式版 `version` 比对；CLI 落后仅提示命令不自覆盖 | 离线环境要求默认关闭自动检查 |
| 6 | 无 CLI 纯桌面端卸载与远端密钥 | `openclaw`/`zcode` 无 CLI 时安全改写 JSON 登记项（Hermes YAML 只读提示）；远端密钥卸载后提示前缀与网页链接，不新增自吊销接口 | 平台要求严格仅走官方 CLI 或需自动化吊销 |
| 7 | TUI 结构、键位与断点 | 本次按瘦身版落地（~1,100–1,600 行），**不拆 `ui/tui.ts`**、**保留 `Tab` 折叠未检出**、取消裸 `u` 单键卸载（不留过渡 toast）、默认关闭鼠标捕获；保留 2 档离散断点（`cols >= 84` 与 `cols < 68`）+ 3 条弹性规则（7 档尺寸作为验收测试矩阵）；左侧 `rowBadge` 收敛为 7 档；砍掉顶栏 `· owner` | 后续单开纯搬运 PR 拆分 `ui/tui.ts` |

## 需要你手动做的事

### U01　审阅并合并 `kioku-plugins` PR

- **在哪**：GitHub `kioku-plugins` 仓库 PR 页面
- **操作**：因本 PR 修改了发布脚本 `scripts/bump-version.sh`，按仓库规范使用 `scripts/pr.sh --no-merge` 创建；审阅并确认 CI 全部通过后合并
- **验证**：PR 状态为 Merged 且 `main` CI 通过
- **回滚**：在 GitHub 使用 Revert PR
- **告诉 agent**：无需（或合并后按需通知发版）

## 分阶段任务

### 阶段 1 · 服务端 `/v1/health` 构建信息（`kioku`，分支 `feat/health-build-info`）

- [x] 扩展 `packages/contracts/src/health.ts` 中 `HealthResponse` 与 `UnavailableHealthResponse`，新增 `commit: z.string().nullable().optional()` 与 `builtAt: z.string().nullable().optional()`；更新 `apps/server/src/routes/health.ts` 与 `apps/server/src/app.ts` 返回 `BUILD.version` / `BUILD.commit` / `BUILD.builtAt`
- [x] 更新相关单测并运行 `kioku` 仓 `scripts/check.sh` 验证通过

### 阶段 2 · 版本基线与更新检测（`kioku-plugins`，分支 `feat/cli-lifecycle-updates-tui`）

- [x] 扩展 `scripts/bump-version.sh` 纳入 8 份插件 manifest（`claude-code`/`codex`/`agy`/`zcode`/`pi`/`dsh`/`hermes` `plugin.yaml` & `pyproject.toml` + `uv.lock`），同步对齐现行基线 `1.1.0` 并补一致性单测
- [x] 新建 `packages/cli/src/version.ts`：统一 `CLI_VERSION`、修复 `compareSemver` 支持 `-edge` prerelease、提供精简 `formatServerBuild` 与 10 平台纯文件 `readInstalledPluginVersion`
- [x] 新建 `packages/cli/src/updateCheck.ts`：单请求查 `@kioku-memory/cli/dist-tags`、`KIOKU_NPM_REGISTRY`/`npm_config_registry` 安全校验、`update-check.json` 0600 缓存（12h/1h）、超时与降级、`KIOKU_NO_UPDATE_CHECK`/`CI`/`VITEST` 门控；更新 `copyRules.test.ts` URL 白名单加入 `registry.npmjs.org`
- [x] 扩展 `packages/cli/src/api.ts` 解析 `/v1/health` 可选 `commit`/`builtAt` 并经 `plain()` 清洗；补充 `version.test.ts` 与 `api.test.ts`

### 阶段 3 · 卸载、冲突清理与前值恢复（`kioku-plugins`）

- [x] 新建 `packages/cli/src/setupState.ts`：轻量 `setup-state.json`（0600 原子写入），记录 `existedBefore` 与改动开关前值
- [x] 更新 10 个平台适配器接入与 `--undo`：记录并精准还原前值（含 `codex` `features.memories`）、回收新建空文件（保护 `~/.gemini`）；修复 `claudeCode.ts` 损坏 profile 跳过删与备份跳过误报、`agy.ts` 漏 `antigravity-cli`、`opencode.ts` 漏 `.jsonc`/项目配置/缓存、`zcode.ts` `v2/config.json`、`identity.ts` `defaultPlatform` 清理
- [x] 在 `packages/cli/src/conflicts.ts` 修复 `findCodexInlineMcpServers`（`{}` 计数）、`removeDshManagedBlock`（删全部托管段）、`openclaw` 漏删 `plugins.installs.<id>`；抽离/导出 7 平台 CLI 卸载 helper；纳入自身重复遮蔽 `mcp.kioku`
- [x] 在 `packages/cli/src/installer.ts` 补齐 `uninstallPlugin()`（复用 `conflicts.ts` CLI 卸载、`gemini`/`zcode` 先卸扩展再清托管包解死锁、`openclaw gateway restart`、收拢 `agy`、无 CLI 时 `openclaw`/`zcode` 安全改 JSON）
- [x] 扩展 `packages/cli/src/clean.ts` 支持多平台/`--all`、默认纳入旧版 Kioku 遗留与自身重复遮蔽、仅告警项输出可读手工步骤；在 `packages/core/lib/kioku.mjs` `FULL_CLI_COMMANDS` 加入 `uninstall` 并执行 `node scripts/sync-core.mjs`

### 阶段 4 · 命令接线、TUI 交互与窗口适配（`kioku-plugins`）

- [x] 接线 `types.ts`、`legacy.ts`（切用新 `compareSemver` 与 `CLI_VERSION`）、`panel.ts`（挂入 `commit`/`builtAt`、`installedVersion`、更新状态、关键配置失配、`hasKiokuFootprint` 放宽卸载门禁）
- [x] 接线 CLI 子命令：`index.ts`、`commands/manage.ts`（新增 `uninstall`、扩展 `disconnect` 多平台、`upgrade --check` 查更新且默认同步受管配置 + CLI 落后提示、`local status` 输出构建版本）、`commands/status.ts`（构建版本 + `--check-update`）、`doctor.ts`（构建版本）、`wizard.ts`
- [x] 在 `ui/tui.ts` 抽 `computeLayout`（仅 `cols >= 84` 与 `cols < 68` 两档）并修复 3 项窗口 Bug（`onResize` clamp scroll、`multiselect` 高度差 1 行、`overlayModal` 矮屏裁按钮）；修复 `openConfirmModal` `danger: true` 默认 `initialValue: false` + 滚动预览
- [x] 重构 `ui/tui.ts` 顶栏（保版本截 host，无 `owner`）、左侧列表（7 档 `rowBadge`、非 `ok` 冲突显 `有冲突`、展开分隔线、`Space` 原位 `[ ]`/`[x]` 替 icon 多选、堆叠态多选上限 `0.55`）与右侧详情（服务构建 + 版本与更新 + 备份提示 + 多选首行单行汇总）
- [x] 重构 `ui/tui.ts` 底栏（5–6 项动词短语 + `fitPriority()` 优先级筛选 + `…`、`< 68` 紧凑尾栏、`Enter` 上下文主动作）、新增 `kind: 'menu'` 原语（`m` 6–8 项动态菜单、`c` 3 项脱敏复制菜单、多选批量菜单）、`U` 强刷查更新 + 启动 12h 后台非阻塞查更新、取消裸 `u`
- [x] 同步 `zh-CN`/`zh-TW`/`en` 三语词典，更新 `tui.test.ts` / `status.test.ts` / `commands.test.ts` / `scripts/e2e/fakes.mjs`，补充 7 档终端尺寸（`48×12`…`160×48`）零溢出与多选/弹窗防裁切单测

### 阶段 5 · 全仓门禁、独立代码审查与双仓 PR

- [x] `kioku` 仓全量 `scripts/check.sh` 通过并提交 PR（`scripts/pr.sh --no-merge` → `kioku#286`）
- [x] `kioku-plugins` 仓全量 `scripts/check.sh`（含 Python `uv run pytest` 与 `sync-core --check`）通过
- [x] 完成双仓独立代码审查并修复确认问题（1 P0 + 11 P1 + 3 P2 全部复审 LGTM）
- [x] `kioku-plugins` 使用 `scripts/pr.sh --no-merge` 开 PR 并更新本计划文档

## 验证记录

| 日期 | 项 | 命令或方法 | 结果 |
|---|---|---|---|
| 2026-12-07 | 7 档终端尺寸列宽预测算 | `packages/cli/src/ui/width.ts` `displayWidth` 测算 | 已完成，确认 2 档断点 + 多选替 icon + 底栏优先级筛选方案 |
| 2026-12-07 | `kioku` 全量门禁 | `scripts/check.sh`（分支 `feat/health-build-info`） | 通过（1m12s；contracts 64/64、web 345/345、server 262 passed / 183 skipped 集成测试因无测试库、build 通过） |
| 2026-12-07 | 阶段 2 版本与更新检测验证 | `shellcheck`、`comments.sh`、`prettier`/`eslint`、`typecheck`、`vitest`（`version`/`api`/`copyRules` + 6 插件包）、`hermes` `ruff`+`pytest` | 全部通过（CLI 26 passed、6 插件 107 passed、hermes 43 passed） |
| 2026-12-07 | 阶段 3 生命周期与冲突清理验证 | `sync-core --check`、`prettier`/`eslint`、`typecheck`、`comments.sh`、`core` + `cli` 全量测试 | 全部通过（core 82 passed / 2 skipped、cli 31/31 files / 432/432 passed） |
| 2026-12-07 | 阶段 4 命令接线与 TUI 重构验证 | `typecheck`、`pnpm lint`、`pnpm format:check`、`comments.sh`、`@kioku-memory/cli test` | 全部通过（31/31 files / 437/437 passed，含 7 档终端尺寸 × 三语 × 有/无色 5 态矩阵） |
| 2026-12-07 | `kioku-plugins` 首轮全量门禁 | `scripts/check.sh` | 通过（54s；含全部 JS 包 437 CLI + 插件单测与 `plugins/hermes` 43 passed） |
| 2026-12-07 | 双仓独立代码审查 | `skeptic-reviewer` 审查两分支全量 diff | `kioku` LGTM（已开 PR #286）；`kioku-plugins` 检出 1 个 P0（TUI 更新调 `setup` 漏传 `readKey`）+ 11 个 P1，已派并行修复 |
| 2026-12-07 | 审查修复后复跑门禁与复审 | `scripts/check.sh` + `skeptic-reviewer` 复审 | 门禁全绿（54s；CLI 31/31 files / 445/445 passed、hermes 43/43 passed）；复审双仓均 LGTM |

## 阻塞项

| 阻塞 | 影响哪些任务 | 等谁、等什么 | 记录日期 |
|---|---|---|---|
| 无 | — | — | — |

## 变更记录

| 日期 | 变更 |
|---|---|
| 2026-12-07 | 建立计划（基于双仓调研、窗口实测与反自嗨瘦身评审，维护者确认全部决策） |
| 2026-12-07 | 完成双仓实现、全量门禁、独立审查（修复 1 P0 + 11 P1 + 3 P2）与复审 LGTM；已开 `kioku#286` 并准备开启 `kioku-plugins` PR（`--no-merge`） |
| 2026-12-07 | 修复 `tui.test.ts` 异步渲染断言并按方案 A 去重健康态底栏 `m` 键帽；双仓 PR 全绿合并（`kioku#286` `a6e146b1`、`kioku-plugins#64` `a070aa0`），随 `v1.1.1` 归档 |
