> 归档于 2026-12-01（已完成）：冲突探测、`kioku clean` 与向导/接入前置检查已合入主干；现行用法见 [packages/cli/README.md](../../../packages/cli/README.md)。

# 清理冲突记忆工具 计划（kioku-plugins）

> 状态：已完成（2026-12-01 归档）　　开始：2026-11-17　　负责人：agent 实现，维护者审阅合并

在 `kioku` 命令里新增第三方冲突记忆工具（Lore 及常见记忆 MCP）的检测与卸载能力：支持独立子命令 `kioku clean`，并接进交互向导（`panel.mjs` / `wizard.mjs`）、`kioku setup`、`kioku install` 与 `kioku doctor`，避免同一平台上多套长期记忆同时注入和写入。

## 状态总览

更新于 2026-11-17：开发、文档与本地全量检查全部完成，等 PR 合并后归档本计划。

| 阶段 | 进度 | 状态 | 结束标志 |
|---|---|---|---|
| 1 · 冲突探测与清理核心 | 4/4 | 完成 | 9 个平台上的 Lore 与常见记忆 MCP 均能只读探测、预览差异、按规则安全卸载，含充分单测 |
| 2 · 子命令 `kioku clean` 与 `doctor` | 3/3 | 完成 | `kioku clean [平台]` 支持预览、确认、按平台/工具过滤；`kioku doctor` 发现冲突时给出告警与修复指引 |
| 3 · `setup` / `install` / 交互向导联动 | 4/4 | 完成 | 接入平台前自动检查冲突；交互询问确认，非交互默认阻塞并支持 `--remove-conflicts`；面板与向导展示并可一键清理 |
| 4 · 同步、文档、全面测试与代码审查 | 4/4 | 完成 | `sync-core.mjs --check` 通过、README 更新、`scripts/check.sh` 全绿、完成代码审查并修复问题 |

## 决策摘要

| # | 决策 | 采纳 | 可推翻条件 |
|---|---|---|---|
| 1 | 冲突处理默认策略 | 交互模式下（向导、TTY `setup`）提示并询问是否先卸载；非交互模式下（无 TTY 的 `setup` / `install`）默认阻塞并报错提示传 `--remove-conflicts`，防止无声改动他人配置或造成双写 | 实际使用中若反馈阻塞过多，可调整为仅部分高风险冲突阻塞 |
| 2 | 命令形态 | 新增独立子命令 `kioku clean [平台]`，同时集成到向导、`setup`、`install`、`doctor` | — |
| 3 | 覆盖范围 | 完整覆盖 Lore（各平台插件、MCP、钩子、环境变量、兼容补丁）及常见记忆 MCP（`mem0`/`openmemory`、`supermemory`、`@modelcontextprotocol/server-memory`、`cipher`、`claude-mem` 等高置信度规则）；仅命中 `memory` 键名但特征不明的只告警不自动删 | 误报率高时收紧特征匹配，或将通用 MCP 降级为仅告警 |
| 4 | 清理边界 | 只解除当前目标平台上的接入配置，绝不跨平台清理，也不删 `~/.lore/docker`、`~/.lore/config.json` 等数据；非托管目录（非 symlink、缺标记）跳过并告警；含密钥的配置文件修改时不留 `.kioku-backup` | — |
| 5 | 指令文件处理 | 精确移除 Lore 托管的 `~/.claude/lore-guidance.md` 及 `~/.claude/CLAUDE.md` 中的 `@~/.claude/lore-guidance.md` / `@import ~/.claude/lore-guidance.md` 导入行；手写说明、`AGENTS.md` 等只提示不自动改 | — |
| 6 | 卸载实现方式 | 不依赖调用 `npx @loremem/cli uninstall`，把各平台确定性清理逻辑（优先调宿主命令如 `claude`/`codex`/`openclaw`，兜底改文件）内置到 `packages/core/lib/`，零外部依赖 | — |

## 各平台冲突特征与清理清单

### Lore

参考 Lore 各平台安装/卸载实现：

- **Antigravity (`agy`)**：`~/.gemini/config/mcp_config.json` 中 `mcpServers.lore`（或 URL 含 `/api/mcp` 且键/特征为 Lore）；`~/.gemini/config/plugins/lore` 与项目 `.agents/plugins/lore`（仅限含 Lore 插件清单或指向 Lore 的软链）。
- **Gemini CLI (`gemini`)**：`~/.gemini/settings.json` 中 `mcpServers.lore`；`~/.gemini/extensions/lore`（若存在扩展链接/目录，提示或调 `gemini extensions uninstall` / 移除托管软链）。
- **Claude Code (`claude-code`)**：若存在 `claude` 命令调 `claude plugins uninstall lore@lore`、`claude mcp remove lore`；清理 `~/.claude/settings.json` 的 `env` 中 `LORE_BASE_URL`、`LORE_API_TOKEN`、`LORE_HOME`、`LORE_CLIENT_TYPE`、`LORE_SKILLS_ENABLED`；移除 `~/.claude/lore-guidance.md`、`~/.claude/CLAUDE.md` 中精确导入行、`~/.claude/plugins/cache/lore`。
- **Codex (`codex`)**：若存在 `codex` 命令调 `codex plugin marketplace remove lore`、`codex mcp remove lore`、`codex mcp remove lore-skills`；移除 `$CODEX_HOME/plugins/lore-local-marketplace`、`plugins/cache/lore`、`hooks/lore`；清理 `$CODEX_HOME/hooks.json` 中命令含 `/hooks/lore/hooks/recall-inject` 的条目；按行移除 `$CODEX_HOME/config.toml` 的 `[plugins."lore@lore"]`、`[mcp_servers.lore]`、`[mcp_servers.lore-skills]` 段。
- **OpenCode (`opencode`)**：`~/.config/opencode/plugins/lore-memory.js`（校验含 `@lore-managed-opencode-plugin` 标记才删，否则保留并警告）；`opencode.json` 中的 `mcp.lore` 与 `plugin` 里的 Lore 条目；若存在 `~/.lore/opencode-compat.json` 且可恢复则调用/提示恢复兼容设置。
- **OpenClaw (`openclaw`)**：若存在 `openclaw` 命令调 `openclaw plugins disable lore`、`openclaw plugins uninstall lore`；移除 `~/.openclaw/openclaw.json` 中 `plugins.entries.lore`（若 `plugins.slots.memory === 'lore'` 则设回 `memory-core` 或清除）；移除 `~/.openclaw/extensions/lore`。
- **pi (`pi`)**：`~/.pi/agent/extensions/lore`（仅删除符号链接；普通目录保留并警告）。
- **DeepSeek Harness (`dsh`)**：清理 `$DSH_HOME/cordis.patch.yml` 中由 Lore 管理的块/行（`lore` 插件与 `lore-mcp.mjs` 桥接）。
- **Hermes (`hermes`)**：`~/.hermes/skills/lore_memory` 或 `~/.hermes/plugins/lore_memory`（仅删符号链接或含 Lore 标记的目录）；`.hermes/.env` 中 `LORE_*` 清理；若当前 `memory.provider` 为 `lore_memory`，通过 `hermes config set memory.provider ""` 清除或提示。

### 常见记忆 MCP（高置信度匹配）

扫描各支持 MCP 的配置文件（`agy` 的 `mcp_config.json`、`gemini` 的 `settings.json`、`codex` 的 `config.toml`、`opencode` 的 `opencode.json`、`claude-code` 的 `~/.claude.json` / `settings.json` 或宿主命令）：

- **Mem0 / OpenMemory**：键名 `mem0` / `openmemory`（且命令/参数/URL 未指向无关服务），或 `command`/`args`/`url` 含 `mem0-mcp`、`@mem0/`、`openmemory`。
- **Supermemory**：键名 `supermemory`，或 `url`/`args` 含 `supermemory.ai`、`@supermemory/`。
- **MCP 官方 Memory Server**：`args`/`command` 含 `@modelcontextprotocol/server-memory` 或 `mcp-server-memory`（单靠键名 `memory` 但特征不明的，只报告警告不自动删）。
- **Cipher**：`args`/`command` 含 `@byterover/cipher`（或键名 `cipher` 且命令匹配）。
- **Claude-Mem**：Claude Code 中插件 `claude-mem` 或对应 MCP 条目特征。

## 分阶段任务

### 阶段 1 · 冲突探测与清理核心

- [x] 新增 `packages/core/lib/conflicts.mjs`：定义统一冲突项模型（`id`、`tool`、`toolName`、`platform`、`kind`、`summary`、`detail`、`removable`、`remove`），实现通用 JSON MCP 条目扫描/移除、Codex TOML 任意 `[mcp_servers.<name>]` / `[plugins.<name>]` 段落扫描/移除、安全删除软链与受控目录等基础能力
- [x] 在 `conflicts.mjs` 中实现 9 个平台的 Lore 冲突探测与卸载规则（涵盖宿主命令调用、JSON/TOML/YAML 补丁/`.env` 修改、CLAUDE.md 精确导入行剥离、密钥文件不留 `.kioku-backup` 防护）
- [x] 在 `conflicts.mjs` 中实现常见记忆 MCP 的高置信度识别与移除规则，以及对不明 `memory` 键名的只读告警项（`removable: false`）
- [x] 编写 `packages/core/lib/__tests__/conflicts.test.mjs`：覆盖 9 个平台、正反用例、损坏 JSON/TOML 拒绝修改、非托管目录/普通文件保护、不含密钥备份保护、符号链接处理、跨平台路径与 Windows `fakeCommand` 用例

### 阶段 2 · 子命令 `kioku clean` 与 `doctor`

- [x] 新增 `packages/core/lib/clean.mjs`：实现 `kioku clean [平台] [--tool <工具>] [--dry-run] [-y|--yes]`（解析参数、扫描展示计划、TTY 确认 / 非 TTY 需 `-y` 防误删、执行清理与结果汇总）
- [x] 在 `packages/core/lib/kioku.mjs` 登记 `clean` 子命令与帮助文本；更新 `packages/core/lib/doctor.mjs`，在平台体检最后检查冲突（无冲突时不干扰原有输出，有冲突时按 `warn` 输出并附带 `kioku clean <平台>` 修复建议）
- [x] 编写 `packages/core/lib/__tests__/clean.test.mjs` 并补充 `doctor.test.mjs` 冲突告警用例

### 阶段 3 · `setup` / `install` / 交互向导联动

- [x] 在 `packages/core/lib/setup.mjs` 增加 `--remove-conflicts` 选项与前置冲突检查：交互终端询问是否先卸载并支持 `--dry-run` 预览；非交互未传 `--remove-conflicts` 时阻断并明确报出冲突清单与处理命令（`--undo` 时跳过冲突检查）
- [x] 在 `packages/core/lib/install.mjs` 增加 `--remove-conflicts` 选项：`installPlan` 阶段即检测目标平台冲突并列进计划，非交互未传 `--remove-conflicts` 时在计划中标注失败/阻塞原因；传入或交互确认后先清理再接入
- [x] 在 `packages/core/lib/panel.mjs` 中将冲突扫描接入 `scanPlatform`、`renderPanel`、`actionsFor`（发现冲突时展示在平台详情行，并给出清理动作项）
- [x] 在 `packages/core/lib/wizard.mjs` 中支持「清理冲突记忆工具」独立动作，并在 `connect` / `connectClaude` 接入前发现冲突时先列计划确认清理，再执行接入；补充 `setup.test.mjs`、`kioku.test.mjs`、`wizard.test.mjs` 相关用例

### 阶段 4 · 同步、文档、全面测试与代码审查

- [x] 运行 `node scripts/sync-core.mjs` 将 `packages/core` 同步至 `packages/cli` 和各插件目录，确认 `vendored.test.mjs` 通过
- [x] 更新 `README.md` 与 `packages/cli/README.md`，补充 `kioku clean` 与冲突处理说明（含 `--remove-conflicts`）
- [x] 跑通 `scripts/check.sh`（lint、格式、注释检查、shellcheck、全量单测）并做一轮针对性边界测试与变异验证
- [x] 对全部 diff 做一次彻底代码审查（安全边界、密钥脱敏、损坏配置保护、Windows 兼容性、未覆盖场景），修复所有确认的问题后重跑 `scripts/check.sh`

## 验证记录

| 日期 | 项 | 命令或方法 | 结果 |
|---|---|---|---|
| 2026-11-17 | 冲突检测、清理与全工作区门禁 | `pnpm format && node scripts/sync-core.mjs && scripts/check.sh` | 通过（注释检查、shellcheck、actionlint、eslint、prettier、核心 20 个测试文件 + 各插件 JS 与 Python 用例全绿） |
| 2026-11-17 | 审查发现与修复 | 1. 修复 `hasJsonSecret` 漏检 `LORE_API_TOKEN` 等带前缀密钥名及同文件多步移除留备份问题（`noBackupFiles`）；2. 修复 `openclawHome` 未回落 `env.HOME` 且非纯 JSON 配置在只读扫描时误报冲突问题；3. 支持 Codex TOML 带引号含点段名与 Windows 路径分隔符匹配 | 修复并复跑 `scripts/check.sh` 通过 |

## 变更记录

| 日期 | 变更 |
|---|---|
| 2026-11-17 | 创建分支 `feat/clean-conflicts` 并建立计划文档 |
| 2026-11-17 | 完成实现、文档、测试、核心同步与代码审查 |
