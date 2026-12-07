# 归档文档索引（Archive）

> **注意：本目录仅存放历史快照，不是现行系统事实源。**
>
> 这里保留已完成或已被后续架构取代的开发计划，用于追溯设计背景与演进脉络，仅代表编写或归档当时的状态。**切勿将本目录中的平台数量、配置项、命令形态、目录路径或界面文案当作现行系统真相，也不要未经核验直接复制到维护中的文档或代码注释里。**
>
> 现行事实请以主干已提交代码、[README.md](../../README.md)、[packages/cli/README.md](../../packages/cli/README.md) 与 [AGENTS.md](../../AGENTS.md) 为准。

## 命名与归档约定

- 计划文件统一使用 `YYYY-MM-DD-<english-kebab-slug>.md` 命名：日期前缀为**计划创建日期**，文件名为全英文 ASCII `kebab-case`，正文使用简体中文。
- 进行中的计划位于 `docs/plans/`（模板见 [docs/plans/template.md](../plans/template.md)）。
- 计划完成或被取代后，通过 `git mv` 移入 `docs/archive/plans/` 并**保持原文件名不变**，在文件第 1 行写明归档日期、状态与结论，并补充到下方索引表。

## 已归档计划（按时间顺序）

已完成并合入主干的历史开发计划（共 3 份）：

| 文件 | 标题 | 状态 | 范围与合入说明 |
|---|---|---|---|
| [2026-11-11-multi-platform-plugins.md](plans/2026-11-11-multi-platform-plugins.md) | 多平台插件 计划 | 已完成 | 多平台插件接入、共用核心、浏览器授权与本地记忆迁移（后续已进一步演进为 10 平台与单人扁平架构） |
| [2026-11-17-conflict-memory-tools-cleanup.md](plans/2026-11-17-conflict-memory-tools-cleanup.md) | 清理冲突记忆工具 计划 | 已完成 | `kioku clean` 与 9 平台 Lore / 常见记忆 MCP 冲突探测与安全卸载 |
| [2026-12-07-cli-lifecycle-updates-tui.md](plans/2026-12-07-cli-lifecycle-updates-tui.md) | CLI 配置生命周期、版本更新与 TUI 交互改造计划 | 已完成 | `kioku uninstall`、多平台 `clean`、`setup-state.json` 精准前值恢复、`/v1/health` 构建版本展示（联动 `kioku#286`）、npm `dist-tags` 更新检测与 TUI 原位多选/底栏重构（`#64`，随 `v1.1.1` 归档） |
