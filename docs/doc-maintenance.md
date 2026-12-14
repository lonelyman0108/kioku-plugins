# 文档维护与防漂移规范

本文件约定 `kioku-plugins` 仓库内所有文档的单一事实源归属、与 `kioku` 主仓的边界、命名与语言规范、基于 Git 的防漂移核查方法、计划归档流程，以及与受管脚本和 CI 门禁的联动约束。改动代码影响支持平台、CLI 子命令、共用核心运行时、平台插件行为、多语言优先级或发包配置时，应在同一个 PR 中同步更新对应文档。

## 文档归属与单一事实源矩阵

每类事实只在一个权威位置展开，其余文档仅做一句话摘要并附上相对链接，避免跨文档重复抄写导致漂移。本仓文档只描述 `@kioku-memory/cli`、`packages/core` 零依赖运行时、11 个客户端平台插件以及本仓的协作与 npm 发包配置；Kioku 服务端架构、PostgreSQL 表结构、在场引擎算法、后端环境变量与 Web 控制台部署运维留在独立的 [`kioku`](https://github.com/lonelyman0108/kioku) 主仓。

| 文档 | 语言 | 负责什么（单一事实源） | 不负责什么 |
|---|---|---|---|
| `README.md` / `README.zh-CN.md` / `README.zh-TW.md` | 英文默认 + 简繁三语 1:1 对齐 | 仓库定位、一条命令接入概览、11 平台支持总表与折叠安装速览、CLI 子命令速查、多语言优先级、旧版升级入口、常见问题、开发入口 | 逐参数 CLI 手册、各平台钩子与配置明细、服务端内部架构或部署运维步骤 |
| [packages/cli/README.md](../packages/cli/README.md) | 英文 | `@kioku-memory/cli` 全部子命令、参数、交互控制台按键、配置与环境变量参考（随 npm 包一并发布） | 各平台插件内部钩子实现、仓库 CI 与发版配置 |
| `plugins/<platform>/README.md` | 英文 | 对应平台插件的安装步骤、钩子触发时机、`kioku setup` 修改项、本机入口限制与排障说明（`openclaw` 与 `opencode` 随 npm 包发布） | 其他平台细节、跨平台 CLI 通用参考、服务端表结构与后端配置 |
| [docs/README.md](README.md) | 英文 | 全仓文档导航索引、目录与命名速览、「按问题找事实源」映射 | 重复书写规范正文或具体操作手册 |
| [docs/setup.md](setup.md) | 英文 | GitHub 仓库规则集（分支与 `v*` 标签）、Secrets 名称与用途、Actions Runner、npm Trusted Publishing（OIDC）配置与重建流程 | 面向最终用户的客户端接入步骤、任何密钥明文或私有部署信息 |
| [docs/doc-maintenance.md](doc-maintenance.md) | 简体中文 | 文档归属边界、目录与命名规范、Git 感知核查命令、归档流程、受管门禁与发包联动规则 | 具体平台插件实现与命令行运行细节 |
| `docs/adr/NNNN-<slug>.md` | 简体中文 | 长期架构决策的背景、取舍与状态（生效 / 已被取代）；历史决策正文保持不可变（模板见 [docs/adr/0000-template.md](adr/0000-template.md)） | 实时更新的逐命令参考与平台安装手册 |
| `docs/plans/YYYY-MM-DD-<slug>.md` | 简体中文 | 单一主题进行中的分阶段任务、临时决策摘要、手动步骤与验证记录（模板见 [docs/plans/template.md](plans/template.md)） | 长期架构规范、已完成后的常驻文档 |
| `docs/archive/`（含 [docs/archive/README.md](archive/README.md)） | 简体中文 | 已完成或已被取代的历史计划快照，仅供回溯上下文 | **绝不作为现行系统事实源** |
| [CONTRIBUTING.md](../CONTRIBUTING.md) | 简体中文 | 人类贡献者的分支策略、提交与 PR 标题规范、门禁清单、受管文件机制与正式/Edge 发版流程 | 平台适配避坑清单、各插件使用手册 |
| [AGENTS.md](../AGENTS.md)（`CLAUDE.md` 仅单行引用） | 简体中文 | Agent 协作必需的约束、禁区、目录约定、多语言与跨系统/各平台已知代码陷阱（控制在 300 行内） | 一次性进度（归 `docs/plans/`）、需求/阶段/工单等流程编号 |
| [CHANGELOG.md](../CHANGELOG.md) | 简体中文 | 按版本汇总的用户可见变更，供发版流程生成 GitHub Release 说明 | 开发中细碎提交记录 |

## 目录布局与命名规范

### 文件名规范

- **统一使用 ASCII 英文 `kebab-case`**：`docs/` 下的所有文档（含 `docs/adr/`、`docs/plans/`、`docs/archive/plans/`）均采用全小写英文连字符命名，例如 `docs/setup.md`、`docs/doc-maintenance.md`，**禁止新增中文文件名**。
- **大写文件名例外清单**：仅保留 GitHub、npm 与工具链约定的大写文件名——仓库根目录的 `README.md`、`CONTRIBUTING.md`、`AGENTS.md`、`CLAUDE.md`、`CHANGELOG.md`、`LICENSE`、`NOTICE`，子目录索引 `docs/README.md`、`docs/archive/README.md`，以及各包和插件目录入口 `packages/cli/README.md`、`plugins/*/README.md`。
- **多语言根 README 后缀**：遵循 BCP-47 标签——默认英文为 `README.md`，简体中文为 `README.zh-CN.md`，繁体中文为 `README.zh-TW.md`。不使用 `_zh`、`_ZH` 等非标准后缀；三份 README 必须保持章节顺序、表格列与核心语义 1:1 对齐。
- **计划文档命名**：新建时直接命名为 `docs/plans/YYYY-MM-DD-<slug>.md`（日期取创建日，`slug` 为简短英文主题）；归档时原名 `git mv` 至 `docs/archive/plans/YYYY-MM-DD-<slug>.md`。
- **ADR 命名**：四位递增序号加英文短横线主题 `docs/adr/NNNN-<slug>.md`（模板为 `docs/adr/0000-template.md`）。

### 中英文分工边界

- **默认英文（面向最终用户、插件使用者与维护者）**：`README.md`、`packages/cli/README.md`、`plugins/*/README.md`、`docs/README.md`、`docs/setup.md`。
- **简体中文正文 + 英文文件名（面向内部治理与协作者）**：`docs/doc-maintenance.md`、`docs/adr/`、`docs/plans/`、`docs/archive/`、`CONTRIBUTING.md`、`AGENTS.md`、`CHANGELOG.md`。
- 在英文文档中链接中文内部文档时，注明 `*(in Chinese)*` 或 `(zh-CN)`，让英语读者提前知晓文档语言。

### 固定路径约束（不可随意移动或改名）

以下路径已被 npm 发包脚本、受管钩子、CI 工作流或外部仓库直接引用，非经全局联动修改不得移动或重命名：

- 根目录：`README.md`、`CONTRIBUTING.md`、`AGENTS.md`、`CLAUDE.md`、`CHANGELOG.md`、`LICENSE`、`NOTICE`
- 包与插件入口：`packages/cli/README.md`、`plugins/*/README.md`（公开 npm 包 `packages/cli`、`plugins/openclaw`、`plugins/opencode` 直接以包根目录 `README.md` 作为 npm 展示页，且根 README 与主仓直链各插件 README）
- `docs/`：`docs/README.md`、`docs/setup.md`

## 防漂移事实核查原则（Git 感知）

1. **只写能在当前分支已提交代码中核实的内容**：核查代码事实时优先使用 `git grep` 与 `git ls-files`，不直接用裸 `ls` / `rg` 扫工作区，避免把未追踪草稿、本地构建产物或同级目录中 `kioku` 主仓的内容误写进本仓文档。
2. **高漂移清单与契约绑定权威代码源**：涉及支持平台、CLI 子命令、Node.js 版本要求、共用核心模块、同步副本、公开 npm 包、MCP 工具白名单、三语国际化与文案规范时，直接对照下表源码核验，不凭记忆沿用旧数字。

| 文档常写事实 | 权威代码源 |
|---|---|
| 支持平台清单、安装命令与平台配置适配器 | `packages/cli/src/platforms.ts`、`packages/cli/src/{claudeCode,codex,gemini,agy,opencode,pi,omp,hermes,openclaw,dsh,zcode}.ts` |
| CLI 子命令分发、参数与帮助文案 | `packages/cli/src/index.ts`、`packages/cli/src/commands/{status,manage,memory,cred,migrate,lang}.ts`、`packages/cli/src/{login,setup,install,doctor,clean,import,connect}.ts` |
| 零依赖共用运行时、`kioku run` 与 MCP/生命周期转发 | `packages/core/lib/{kioku,run,mcp,lifecycle,http,config,profile,redact,command,text,usage}.mjs` |
| 三语国际化、语言解析优先级与词典 | `packages/core/lib/i18n.mjs`、`packages/cli/src/i18n/index.ts`、`packages/cli/src/i18n/messages/{en,zh-CN,zh-TW}/*.ts`、`plugins/hermes/i18n.py` |
| `packages/core` 副本同步目标与一致性测试 | `scripts/sync-core.mjs`、`packages/core/lib/__tests__/vendored.test.mjs` |
| Node.js 引擎版本与公开 npm 发包清单 | `package.json`、`packages/cli/package.json`、`plugins/openclaw/package.json`、`plugins/opencode/package.json`、`scripts/ci/publish-npm.sh`、`scripts/bump-version.sh` |
| 插件市场清单、OpenClaw 工具白名单与本机入口守卫 | `.claude-plugin/marketplace.json`、`.agents/plugins/marketplace.json`、`plugins/openclaw/openclaw.plugin.json`、`plugins/openclaw/kioku.js`、`plugins/hermes/kioku_bridge.py`、`plugins/hermes/plugin.yaml` |
| 端到端模拟契约与实测平台范围 | `scripts/e2e/fakes.mjs`、`scripts/e2e/run.mjs`、`.github/workflows/e2e.yml` |
| CLI 文案禁用词、公开示例域名白名单与三语键一致性 | `packages/cli/src/__tests__/copyRules.test.ts` |

3. **以源码而非副本或打包产物为准**：核查共用运行时看 `packages/core/lib/` 而非 `plugins/*/lib/` 副本，核查 CLI 看 `packages/cli/src/` 而非构建生成的 `packages/cli/dist/index.mjs`。
4. **废弃概念直接删干净**：已移除的平台或工具（如旧版 AstrBot）、旧 Spaces / URI 术语或过时的安装路径直接从现行文档删除，不在现行文档中保留「曾经是 / 以前叫 / 已下线」的历史包袱；演进背景留在 `docs/adr/` 与 `docs/archive/`。
5. **严禁从归档文档回抄事实**：阅读 `docs/archive/` 仅用于理解历史上下文；若需将其中任何结论写回现行文档，必须先对照当前分支已提交代码重新验证。
6. **不写私有部署信息**：仓库公开，文档与示例一律使用 `example.com`、`127.0.0.1` 等占位值，禁止出现内网地址、自建域名、真实账号或邮箱。

## 计划与文档归档流程

1. **新建计划**：复制 [docs/plans/template.md](plans/template.md)，以创建日期命名为 `docs/plans/YYYY-MM-DD-<slug>.md`（ASCII 英文 `kebab-case`）。
2. **持续推进**：在计划文档内持续勾选任务、记录临时决策与验证结果；沉淀出长期有效的架构决策时，另建 `docs/adr/NNNN-<slug>.md` 并在计划中链接过去。
3. **添加归档头**：主题全部合入主干或被新方案取代后，在文件**第 1 行**（`#` 标题之前）插入统一归档标注：
   ```markdown
   > 归档于 YYYY-MM-DD（已完成）：相关改动已合入主干（PR #NNN / vX.Y.Z），现行说明见 [README.md](../../../README.md)。
   ```
   或（被取代时）：
   ```markdown
   > 归档于 YYYY-MM-DD（已取代）：已被新方案取代，现行文档索引见 [docs/README.md](../../README.md)。
   ```
4. **保留历史迁移**：执行 `git mv docs/plans/YYYY-MM-DD-<slug>.md docs/archive/plans/`（保持原文件名不变）。
5. **修正相对路径并登记**：因目录加深一层（从 `docs/plans/` 变为 `docs/archive/plans/`），检查并更新文件内所有相对 Markdown 链接（例如 `../../README.md` 改为 `../../../README.md`），最后在 [docs/archive/README.md](archive/README.md) 对应分组登记一行索引。

## 受管文件与门禁联动

修改文档与根目录说明文件时，需要了解以下仓库自动化门禁的行为边界：

- **`scripts/lint/comments.sh`（配置见 `scripts/lint/comments.conf`）**：默认排除 `docs/*`、`CHANGELOG.md` 与 `pnpm-lock.yaml`，但**主动扫描 `AGENTS.md`、`*/AGENTS.md`、`CLAUDE.md` 与源码、脚本、YAML 文件**。凡是写入 `AGENTS.md` 的内容，不得包含需求号、阶段号、章节号（`§`）、工单号（`#123`）、无小数点的迭代版本标记（如 `v1`、`v2`）等流程编号，必须直接陈述规则本身。
- **`scripts/ci/changed-kind.sh` 与 `e2e.yml`**：当 PR 仅改动 `docs/*`、根目录 `*.md`、`LICENSE*`、`.github/ISSUE_TEMPLATE/*` 或 `.gitea/ISSUE_TEMPLATE/*` 时，输出 `code=false`，CI 仅执行 `scripts/check.sh --quick`；**若改动子目录里的 `.md` 文件（例如 `packages/cli/README.md`、`plugins/*/README.md`），`changed-kind.sh` 会判定 `code=true` 并触发完整门禁 `scripts/check.sh --full`，同时命中 `.github/workflows/e2e.yml` 的 `packages/cli/**` / `plugins/**` 路径过滤而触发端到端实测**。
- **`scripts/sync-core.mjs` 与 `vendored.test.mjs`**：纯文档改动不涉及副本同步；若联动改动了 `packages/core/lib/` 下的文案或逻辑（例如 `i18n.mjs`、`run.mjs`），必须运行 `node scripts/sync-core.mjs` 同步到 10 个 JS 插件目录（Hermes 为 Python 不收副本），否则 `vendored.test.mjs` 与 `publish-npm.sh` 均会失败。
- **`scripts/ci/publish-npm.sh` 与 `scripts/ci/release-page.sh`**：`publish-npm.sh` 发布公开 npm 包（`packages/cli`、`plugins/openclaw`、`plugins/opencode`）时会临时把根目录 `LICENSE`、`NOTICE` 复制进包目录，并连同包内 `README.md` 一并上传至 npm；`release-page.sh` 硬编码读取根目录 `CHANGELOG.md` 下的 `## [<version>]` 小节，必须保持文件名与一级版本标题格式稳定。
- **`.githooks/` 与 `scripts/ci/*.sh` 受管文件**：顶部注释与报错信息直接指向 `CONTRIBUTING.md` 的「受管文件」「提交规范」章节，不得移动根目录 `CONTRIBUTING.md`。
- **`.prettierignore`**：全局忽略 `*.md`，Markdown 排版与链接正确性不经 Prettier 格式化，须靠自检命令把关。
- **`packages/cli/src/__tests__/copyRules.test.ts`**：扫描 `packages/cli/src/**/*.ts` 并核对 `CLI_MESSAGES` 与 `CORE_MESSAGES` 的三语键与占位符一致性、禁用词及公开 URL 白名单，不扫描 `docs/*.md`；但更新 Web 控制台路径文案（如 **设置 › 备份与迁移**）或产品用语时，应同步核对 README、插件 README 与 CLI 词典。

## 一键自检清单与命令片段

### 提交前文档自检清单

- [ ] **单一事实源**：新增或改动的事实写在对应权威文档，未在多份文档间重复抄写明细，且不越界写入应归属 `kioku` 主仓的服务端实现细节。
- [ ] **已提交代码核实**：所有平台清单、子命令、Node.js 版本、核心模块、公开包、工具白名单与多语言路径均已用下方 `git` 命令核对。
- [ ] **三语 README 对齐**：改动 `README.md` 时，`README.zh-CN.md` 与 `README.zh-TW.md` 同步完成 1:1 更新；保持纸墨克制风格（单色 `#2A2B26` `flat-square` 徽章、`##` 标题不加 emoji）。
- [ ] **命名与归档合规**：`docs/` 下无中文文件名；已归档计划首行带归档标注且已登记到 [docs/archive/README.md](archive/README.md)。
- [ ] **相对链接全通**：所有 Markdown 相对路径均指向真实存在的文件，且无私有部署信息。
- [ ] **门禁通过**：纯根文档或 `docs/*` 改动运行 `scripts/check.sh --quick`（改了 `AGENTS.md` 时确认 `scripts/lint/comments.sh` 零报错）；改了 `packages/*`、`plugins/*` 或脚本配置时运行完整 `scripts/check.sh`。

### Git 感知代码事实核查片段

```bash
# 1. 核对支持的平台清单与适配器
git grep -n "runtimeFamily:" packages/cli/src/platforms.ts

# 2. 核对 CLI 子命令分发与命令模块
git grep -n "if (sub ===" packages/cli/src/index.ts
git ls-files packages/cli/src/commands/

# 3. 核对 packages/core 运行时模块与副本同步目标
git ls-files 'packages/core/lib/*.mjs' ':!packages/core/lib/__tests__/*'
git grep -A10 'export const TARGETS' scripts/sync-core.mjs

# 4. 核对公开 npm 包、Node.js 版本引擎要求与 OpenClaw 工具白名单
git grep -n '"private"\|"node":' package.json packages/*/package.json plugins/*/package.json
git grep -A10 '"tools":' plugins/openclaw/openclaw.plugin.json

# 5. 核对三语国际化源码与运行期环境变量引用
git ls-files packages/core/lib/i18n.mjs 'packages/cli/src/i18n/' plugins/hermes/i18n.py
git grep -n 'KIOKU_' -- packages/core/lib/ packages/cli/src/ ':!*__tests__*'
```

### 全仓 Markdown 相对链接校验片段

在仓库根目录执行，扫描所有已追踪及工作区内的现行 Markdown 文件，检查站内相对链接目标是否存在（自动跳过代码块、外部链接、页内锚点以及 ADR 模板中的占位示例）：

```bash
node -e '
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const files = execSync("git ls-files --cached --others --exclude-standard \"*.md\"", { encoding: "utf8" })
  .trim().split("\n").filter(Boolean);

let broken = 0;
for (const file of files) {
  if (!fs.existsSync(file)) continue;
  const lines = fs.readFileSync(file, "utf8").split("\n");
  let inFence = false;
  lines.forEach((rawLine, idx) => {
    if (/^\s*```/.test(rawLine)) { inFence = !inFence; return; }
    if (inFence) return;
    const line = rawLine.replace(/`[^`]*`/g, "");
    const re = /(?:!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)|(?:href|src)="([^"]+)")/g;
    let m;
    while ((m = re.exec(line)) !== null) {
      const target = m[1] || m[2];
      if (!target || /^(https?:|mailto:|#|<)/.test(target)) continue;
      if (file === "docs/adr/0000-template.md" && target === "NNNN-xxx.md") continue;
      const relPath = target.split("#")[0].split("?")[0];
      if (!relPath) continue;
      const resolved = path.resolve(path.dirname(file), relPath);
      if (!fs.existsSync(resolved)) {
        console.error(`${file}:${idx + 1} -> ${target} (not found: ${path.relative(process.cwd(), resolved)})`);
        broken++;
      }
    }
  });
}
if (broken > 0) process.exit(1);
console.log(`OK: checked ${files.length} markdown files, 0 broken relative links.`);
'
```
