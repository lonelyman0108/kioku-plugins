> 归档于 2026-12-01（已完成）：多平台插件、共用核心、浏览器授权与本地迁移均已合入主干；后续已进一步演进为 10 平台与单人扁平架构，现行事实请以主干代码与 [README.md](../../../README.md) 为准。

# 多平台插件 计划（kioku-plugins）

> 状态：已完成（2026-12-01 归档）　　开始：2026-11-11　　负责人：维护者定方向与发布，agent 实现

把 Kioku 接到 Claude Code 之外的 agent 运行时（Codex、pi、Hermes、OpenClaw、DeepSeek Harness），并让它替换这些运行时自带的本地长期记忆。服务端的改动在 [Kioku 仓库](https://github.com/lonelyman0108/kioku)，任务前标「服务端」，在那边开 PR，进度也记在这里。

## 状态总览

更新于 2026-11-12：阶段 1、5 完成；阶段 8（DeepSeek Harness）开发完成，等服务端 #140 合并部署；阶段 6（Hermes）、阶段 7（OpenClaw）开发完成，等真机验证，OpenClaw 还等发 npm；阶段 2（Codex）、阶段 3（pi）开发完成，等维护者在自己的机器上各装一遍；阶段 4（浏览器授权）完成，等服务端部署；阶段 0 等发占位版本、配受信发布。

| 阶段 | 进度 | 状态 | 结束标志 |
|---|---|---|---|
| 0 · 发布准备 | 4/4 | 完成 | npm 上能发出带来源证明的包，仓库里没有发布令牌 |
| 1 · 共用核心与命令行 | 7/7 | 开发完成 | Claude Code 插件改用共用核心，`kioku setup claude-code`、`kioku doctor` 可用 |
| 2 · Codex | 6/7 | 开发完成，等真机验证 | 从本仓库的插件市场装上后，三个事件与 MCP 在真实会话里都生效 |
| 3 · pi | 4/5 | 开发完成，等真机验证 | `pi install` 本仓库后三个事件与 MCP 生效 |
| 4 · 浏览器授权 | 9/9 | 完成（kioku #139、kioku-plugins #13），等服务端部署 | `kioku login` 在浏览器确认后拿到访问密钥，全程不用手动复制 |
| 5 · 本地记忆迁移 | 6/6 | 完成 | 四个来源都能出计划、确认后写入，重复执行不重复写 |
| 6 · Hermes | 7/8 | 开发完成，等真机验证 | 作为记忆 provider 装上，内置的两份记忆文件停用 |
| 7 · OpenClaw | 5/7 | 开发完成，等发 npm 与真机验证 | 从 npm 装上并占用记忆槽位，本机入口的对话里三个事件生效 |
| 8 · DeepSeek Harness | 4/5 | 开发完成，等服务端合并部署与真机验证 | 从本仓库装上后三个事件与 MCP 生效 |

## 决策摘要

| # | 决策 | 采纳 | 可推翻条件 |
|---|---|---|---|
| 1 | 原生插件还是命令行配置 | 两个都做：各平台的原生插件包是主入口（钩子、MCP、密钥存储、更新都交给平台），`kioku` 命令只做插件做不到的事：停用自带记忆、迁移本地记忆、体检、浏览器授权 | 某个平台的插件机制不稳定到无法维护时，这个平台退回只用命令行写配置 |
| 2 | 安装源 | 本仓库同时当多个平台的源：Claude Code 与 Codex 的市场清单、根 `package.json` 的 `pi` 与 `dsh` 键、Hermes 装子目录；OpenClaw 与命令行发 npm | — |
| 3 | 提示词与格式放哪 | 照旧全在服务端，插件只转发；各运行时的差异用运行时家族区分 | — |
| 4 | 带会话上下文的场景（OpenClaw、Hermes 进群） | 第一版只做应用所有者本人的私聊与本机使用；群聊、他人私聊不注入、不上报、不接工具 | 服务端有了带会话上下文的工具接口之后再做 |
| 5 | 访问密钥 | 一个平台一个应用、一个访问密钥，不共用；优先用平台自己的密钥存储，没有的写权限 600 的文件 | — |
| 6 | 浏览器授权排在哪 | 排在 Codex、pi 之后、迁移之前：之前 `kioku setup` 先收手动粘贴的访问密钥，不挡前三个平台；之后的平台与迁移都用它 | — |
| 7 | 指令文件 | `AGENTS.md`、`CLAUDE.md` 是指令不是记忆，不迁移、不改 | — |

## 调研结论（2026-11-11）

三件事（会话开始注入、每轮召回、每轮结束上报）与带 Authorization 头的 HTTP MCP，六个平台都做得到。

| 平台 | 插件形态 | 安装 | 自带长期记忆 | 停用方式 |
|---|---|---|---|---|
| Claude Code | 外部命令钩子 | `.claude-plugin/marketplace.json` | auto memory | 用户设置 `autoMemoryEnabled: false`；插件自带的设置不生效，只能由命令行或用户改 |
| Codex | 外部命令钩子，输入输出与 Claude Code 接近 | `.agents/plugins/marketplace.json`（也读 Claude 的清单），`codex plugin marketplace add` | Memories，本地默认关 | 保持 `features.memories` 关闭 |
| pi | 进程内 TS 扩展 | `pi install git:…` 或 `npm:…`，无市场清单 | 没有 | — |
| Hermes | Python 的 `MemoryProvider`，同时只启用一个 | `hermes plugins install <仓库>/<子目录>` 或 pip | `MEMORY.md`、`USER.md` | `memory.provider` 选上之后，再关 `memory.memory_enabled`、`memory.user_profile_enabled` |
| OpenClaw | 进程内 TS，清单 `kind: "memory"` | ClawHub 或 npm | `memory-core` | `plugins.slots.memory` 设为本插件 |
| DeepSeek Harness | 进程内 TS（Cordis） | npm 或 `github:<仓库>` | 没有 | — |

动手前要实测的（调研里没能确认）：

- Codex：插件带的钩子在命令行下是否完整可用；钩子要用户在 `/hooks` 里信任一次。Stop 不带用户消息。注入超过约 2500 token 会落盘只留预览。
- OpenClaw：`before_prompt_build` 的返回字段；第三方记忆插件安装时会不会自动切槽位；换槽位后工作区的 `MEMORY.md`、`USER.md` 是否仍作为引导文件注入；拿对话内容要用户打开 `allowConversationAccess`。
- Hermes：MCP 配置的请求头是否展开环境变量；外部命令形态的钩子格式（用不上 provider 时的退路）。
- DeepSeek Harness：仍是开发者预览；是否兼容 Claude Code、Codex 的钩子（只有二手资料）；有没有压缩前的事件。
- pi：已迁到 `earendil-works/pi`，包名 `@earendil-works/pi-coding-agent`。

## 结构

要新增的目录（合并前在各自的 PR 里再说明一次）：

| 路径 | 内容 |
|---|---|
| `packages/core` | 各 JS 插件共用的实现：请求与报错、访问密钥格式检查、不跟跳转、从会话记录取最后一轮、打码、`kioku run`。从 `plugins/claude-code/lib` 挪出来 |
| `packages/cli` | `kioku` 命令，发 npm（`@kioku-memory/cli`）：`run`、`setup`、`doctor`、`login`、`import` |
| `plugins/codex`、`plugins/pi`、`plugins/hermes`、`plugins/openclaw`、`plugins/dsh` | 各平台的薄适配 |

约束：

- Claude Code、Codex 按插件目录复制安装，Hermes 只装子目录，装好之后引用不到目录之外的文件。所以共用核心要打进每个插件目录并提交，门禁重新生成并比对（做法照 `kioku_client` 的同步）。
- 插件里不放提示词与输出格式，失败时静默；`kioku` 命令是用户或 agent 主动执行的，失败时说明原因。
- 报错不带值与访问密钥的规则只在共用核心写一份。

`kioku` 命令的子命令：

| 子命令 | 作用 |
|---|---|
| `run` | 现有的凭据取用，不变 |
| `setup <平台>` | 停用或切换这个平台的自带记忆，写入访问密钥（平台没有密钥存储时）。改配置前显示差异、留备份，可以 `--dry-run`，`--undo` 还原 |
| `doctor` | 服务地址连不连得上、访问密钥的权限、钩子与 MCP 是否生效、自带记忆是否还开着 |
| `login` | 浏览器授权，拿到某个平台用的访问密钥（阶段 4） |
| `import --from <平台>` | 把本地记忆迁进 Kioku（阶段 5） |

## 浏览器授权的设计

照设备授权的流程做，命令行不用起本地端口，远程登录的机器上也能用。

1. `kioku login <平台>` 向服务端申请：返回设备码（只给命令行）、短的确认码、确认页的路径，10 分钟有效。
2. 命令行显示确认码并打开确认页。确认页在管理界面里，要求已登录。确认码不放进地址，要用户照着终端输入。
3. 确认页按输入的确认码显示这条申请（平台、命令行自报的名字、来源地址、时间），选空间、应用（已有的自己的应用，或者新建）、访问密钥的名称与权限范围（用签发弹窗同一套表格）。默认模板不含凭据能力与机密级，要的话在这一页改。
4. 确认后服务端建好应用、记下确认人的选择；命令行轮询，凭设备码取走：访问密钥在这一刻才生成，同时照签发的规则再核对一遍确认人现在的角色与应用的所有者，之后这条申请就删掉。
5. 命令行把访问密钥交给平台的密钥存储，或写权限 600 的文件。

要守住的：

- 设备码与确认码只存哈希，一次有效，过期与用过的由定时清理删；申请与轮询限流。
- 确认页写明「只在终端里显示着同一个确认码时确认」：防别人发来一个链接骗取访问密钥。
- 签发照常按确认人的角色收紧（`clampScopesToRole`），非空间所有者不给凭据能力。
- 明文只在取走那一次的响应里，库里从头到尾没有，不进日志、不进变更记录。
- 申请不用登录，所以待确认的申请有上限（全实例与每个客户端各一个），轮询太勤的回 429。

## 需要你手动做的事

### U01　建 npm 组织

- **在哪**：npmjs.com，你的 npm 账号（没有就先注册，开两步验证）。
- **操作**：头像 › Add Organization，名字填 `kioku`，选免费的公开计划。名字被占用时换一个（例如 `kioku-memory`）。
- **验证**：`npm org ls <组织名>` 列出你自己。
- **回滚**：组织设置里删除。
- **告诉 agent**：「npm 组织建好了，scope 是 @xxx」。

说明：不带 scope 的 `kioku` 已被别人的包占用。`@kioku` 这个 scope 是否空着从外面查不出来，以建组织时的结果为准。

### U02　发占位版本并配受信发布

- **在哪**：本机的终端，然后 npmjs.com。要先合并 U03 的 PR。
- **操作**：
  1. 本机 `npm login`，在仓库里 `git switch main && git pull`，然后 `node scripts/sync-core.mjs --check && cd packages/cli && npm publish --access public`。发出去的是占位版本 `0.0.0`。
  2. npmjs.com 打开 `@kioku-memory/cli` 的 Settings › Trusted Publisher，选 GitHub Actions，按 `docs/setup.md`「npm」一节的表填；Allowed actions 里要勾上 `npm publish`。
- **验证**：`npm view @kioku-memory/cli version` 是 `0.0.0`；包的设置页显示已配置的受信发布者。
- **回滚**：受信发布在同一页删除；占位版本 72 小时内可以 `npm unpublish`。
- **告诉 agent**：「受信发布配好了」。

说明：受信发布用 GitHub 的 OIDC 换一次性的凭证，仓库里不放 npm 令牌，发出的包自带来源证明。包要先存在才能配，所以第一个版本只能在本机发。之后新加的 npm 包（OpenClaw 插件等）各做一遍。

OpenClaw 插件（阶段 7）：包名 `@kioku-memory/openclaw`，在 `plugins/openclaw` 里 `npm publish --access public` 发占位版本，再照第 2 步给这个包配受信发布。发出去之前用户装不了 `npm:@kioku-memory/openclaw`，要先用的话 `cd plugins/openclaw && npm pack`，再 `openclaw plugins install <生成的 tgz>`。

### U03　审阅并合并 release.yml

- **在哪**：本仓库的 PR。
- **操作**：审阅 agent 开的 PR：`.github/workflows/release.yml`（推版本 tag 时发 npm、建 Release 页面，只声明 `id-token: write` 与 `contents: write`）、`scripts/ci/publish-npm.sh`、`scripts/bump-version.sh` 和 CONTRIBUTING.md 的「发布」一节。workflow 与发布脚本属于禁区，由你审阅后合并。
- **验证**：合并后在 Actions 里看得到这个 workflow。
- **告诉 agent**：「release.yml 合了」。

### U04　发起第一次发版

- **在哪**：对话里。
- **操作**：说「发 vX.Y.Z」。agent 改号、开发布 PR、推 tag，CI 发包。
- **验证**：`npm view <包名> version` 是新版本，包页面有 Provenance 标记。
- **回滚**：`npm deprecate` 标记弃用；72 小时内可以 `npm unpublish`。

### U05　OpenClaw 上架 ClawHub（可选，阶段 7）

- **操作**：注册 ClawHub，`clawhub package publish`。不上架时用户用 `openclaw plugins install npm:<包名>` 也能装。

## 分阶段任务

### 阶段 0 · 发布准备

- [x] U01 建 npm 组织：`kioku-memory`（2026-11-11）
- [x] 开 PR：`release.yml`、`scripts/ci/publish-npm.sh`、`scripts/bump-version.sh` 与「发布」一节（`scripts/pr.sh --no-merge`），等 U03
- [x] `docs/setup.md` 记下 npm 的受信发布设置
- [ ] U03 合并之后做 U02

### 阶段 1 · 共用核心与命令行

- [x] 建 `packages/core`，把 `plugins/claude-code/lib` 的实现挪进去，测试跟着挪；钩子里和平台无关的转发抽成 `lifecycle.mjs`
- [x] 同步脚本 `scripts/sync-core.mjs`：把核心原样复制进各插件目录（不打包，文件一一对应）；`vendored.test.mjs` 在门禁的测试里比对
- [x] Claude Code 插件改用复制进来的核心，行为不变（现有用例全过；真实会话等下次更新插件时走一遍）
- [x] 建 `packages/cli`（`@kioku-memory/cli`）：只有 `package.json` 与说明，`bin/`、`lib/` 是核心的副本，和 Claude Code 插件里的是同一份
- [x] `kioku setup claude-code`：把用户设置的 `autoMemoryEnabled` 设为 false，显示差异、留备份、`--dry-run`、`--undo`
- [x] `kioku doctor`：连通、whoami（应用、运行时、权限）、插件是否启用、自带记忆的状态。MCP 与钩子不单独探测：whoami 通了，同一个地址与访问密钥的 MCP 和生命周期端点就通
- [x] 服务端：会调工具的 agent 的使用指引写明长期要记的事只记在 Kioku、不再写本地的记忆文件（Kioku 仓库 #138）

### 阶段 2 · Codex

- [x] 实测（Codex 命令行 0.167.1，独立的配置目录，自定义的模型服务商）：插件带的钩子在命令行下可用，要先在 `/hooks` 里信任；四个事件的输入都拿到了；注入默认超过约 2,500 token 会落盘只留头尾，`additionalContextLimit` 调到 12000 后 9,400 字完整送达
- [x] `plugins/codex`：`.codex-plugin/plugin.json`、`hooks/hooks.json`；钩子复用核心，UserPromptSubmit 时按会话与轮次记下用户消息，Stop 时取走拼成这一轮
- [x] 根目录加 `.agents/plugins/marketplace.json`（没有它时 Codex 会读 Claude 的清单，把 Claude Code 插件当成可装的）
- [x] `kioku setup codex`：核对后把地址与访问密钥写进 `~/.config/kioku/codex.json`（600），在 `config.toml` 里加 `[mcp_servers.kioku]` 与请求头，关掉 Memories；`--dry-run`、`--undo`、`--no-check`。MCP 不放进插件：插件里的地址是写死的，Kioku 是自托管的
- [x] 服务端不用改：`codex` 的输出格式与 9,500 字上限已经有了，上限在插件这边用 `additionalContextLimit` 放开
- [x] 安装说明（`plugins/codex/README.md`）；`kioku doctor codex`（MCP 服务与钩子用的地址、访问密钥是否一致，插件是否启用，Memories 是否关着；钩子信任过没有查不到）
- [ ] 维护者在自己的 Codex 上装一遍：真实的 Kioku 实例、`/hooks` 里信任、MCP 工具能读写（实验环境里的 Kioku 是假的，MCP 只核对了握手带的访问密钥）

### 阶段 3 · pi

- [x] `plugins/pi`：扩展用 `session_start`、`before_agent_start`、`agent_end`、`agent_settled` 转发，`registerMcpServer` 注册 MCP；压缩之后再注入一次启动加载，会话关闭时等上报发完
- [x] 根 `package.json` 加 `pi` 键与 `pi-package` 关键词
- [x] 访问密钥：`kioku setup pi` 写的文件（`~/.config/kioku/pi.json`）。不在 pi 里用 `ctx.ui.input()` 问：输入会回显，也没有地方存
- [x] 安装说明（`plugins/pi/README.md`）；`kioku doctor pi`
- [ ] 维护者在自己的 pi 上装一遍：真实的 Kioku 实例、MCP 工具能读写、交互界面里的提示

### 阶段 4 · 浏览器授权

- [x] 服务端：契约（`packages/contracts/src/device.ts`）与迁移（`device_grants`，两个码只存哈希，身份表不进 RLS、不进备份，过期的进定时清理）
- [x] 服务端：申请、轮询、查看、确认、拒绝五个接口（`routes/device.ts`）。访问密钥在取走的那一刻才生成，库里没有明文；确认时只记下确认人的选择，取走时照签发的规则再核对一遍。待确认的申请有上限（全实例 500、每个客户端 10），轮询太勤回 429
- [x] 服务端：签发的规则抽成管理界面与浏览器授权共用的一份（`access/issue.ts`）
- [x] 服务端：用例覆盖过期、重复取、并发取、确认人权限不足、别的账号的应用、确认之后被降级 / 停用 / 移出空间 / 应用被转走、上限
- [x] 服务端：管理界面的确认页 `/authorize`（输入确认码、申请的事实、空间、应用、名称与权限范围，复用签发弹窗的权限表格）
- [x] `kioku login <平台>`：申请、显示确认码、打开浏览器、轮询、交给这个平台的 `setup`。认得 codex、pi
- [x] `kioku setup` 在终端里没给访问密钥时（提示时直接回车）接着走浏览器授权
- [x] 设计文档 6.2 节补上这条流程，「界面用语」加浏览器授权、确认码
- [x] 真实的服务端与命令行端到端走一遍

### 阶段 5 · 本地记忆迁移

- [x] 各来源的读取（`sources.mjs`）：Claude Code 的 `memory/*.md`，Hermes 与 OpenClaw 的 `MEMORY.md`、`USER.md` 与按日期的笔记。Codex 不做：它的 Memories 存在自己的数据库里，格式没有公开，本地默认又是关着的
- [x] 计划：每条写到哪个坐标（偏 agent 做法的进这个应用，关于用户与项目的进本人）、标题与触发场景；优先级用默认的，不进启动加载
- [x] 确认后经访问密钥的记忆接口写入，疑似明文照常拦下并列出；按坐标去重，重复执行不重复写，内容不一样的默认不覆盖
- [x] 本地文件不删、不改。原来打算改名留备份，没有做：`kioku setup` 已经把自带的记忆停掉了，文件留着不碍事，替用户改名反而多一个出错的地方
- [x] 用例：三个来源各一份样例，重复执行、内容变了、部分被拒
- [x] OpenClaw 这个来源的格式在阶段 7 实测时核对（Hermes 的已在阶段 6 对着源码核对）

### 阶段 6 · Hermes

- [x] `plugins/hermes`：`MemoryProvider`，`system_prompt_block`、`prefetch`、`sync_turn` 对应三个事件。只用标准库，不带生成的 `kioku_client`：三个请求用不上它，带上就得让 Hermes 替它装依赖
- [x] 工具由 provider 直接提供：清单向 Kioku 的 MCP 端点取，调用转过去，名字和 MCP 的一样。不让用户另配 MCP 服务
- [x] 只在本机的入口里生效（按白名单认：cli、tui、gui、acp、desktop），别的入口不注入、不上报、不给工具。比决策 4 定的窄（本人私聊也没有放开）：从初始化的参数里分不清私聊与群聊、也认不出是不是所有者，等有真实的网关环境再做
- [x] `get_config_schema` 接上 `hermes memory setup`；地址与访问密钥都在 Hermes 的 `.env`
- [x] `kioku setup hermes`：写 `.env`，经 `hermes config set` 选 provider、关内置的两个开关；`kioku doctor hermes`；`kioku login hermes`
- [x] 门禁认这个 Python 项目；安装说明
- [x] 核对上一阶段按调研写的 Hermes 记忆文件格式：位置与分隔符都对
- [ ] 维护者在自己的 Hermes 上装一遍；消息网关的会话里确认不启用

### 阶段 7 · OpenClaw

- [x] 实测调研里没确认的四点（OpenClaw 2026.6.35）：钩子上下文里有通道与触发方式、没有可信的所有者标识；`prependSystemContext`、`prependContext` 模型都看得到；第三方插件要 `allowConversationAccess` 才拿得到对话；占用记忆槽位后自带的记忆工具停用，工作区的 `MEMORY.md`、`USER.md` 照样进提示
- [x] `plugins/openclaw`：清单 `kind: "memory"`、`configSchema`，`before_prompt_build`、`agent_end` 转发；工具登记成 OpenClaw 自己的工具，清单向 Kioku 的 MCP 端点取，调用转过去
- [x] 只在本机入口里生效（按白名单认：没有通道或内部通道 `webchat`、没有发送者、用户触发、不是子 agent 与定时任务）。比决策 4 定的窄（本人私聊也没有放开）：钩子上下文里认不出发消息的是不是所有者，和 Hermes 同一个原因
- [x] `kioku setup openclaw`：写下地址与访问密钥、留一份工具清单，经 `openclaw config set` 打开 `allowConversationAccess`、把被换走的槽位选回来；`kioku doctor openclaw`；`kioku login openclaw`。工作区里仍会注入的记忆文件不替用户动，说明里写了用 `kioku import --from openclaw` 迁走后自己清空
- [x] 安装说明；核对阶段 5 按调研写的 OpenClaw 记忆文件格式：工作区的位置写错了（`OPENCLAW_HOME` 换的是主目录），按日期的笔记还有带后缀的文件名，都改了
- [ ] 发 npm：U02（`@kioku-memory/openclaw` 发占位版本、配受信发布），发布脚本认这个包（另开 PR，由维护者合），再 U04；U05 可选
- [ ] 维护者在自己的 OpenClaw 上装一遍；外部渠道来的消息里确认不启用

### 阶段 8 · DeepSeek Harness

- [x] 实测它是否兼容 Claude Code、Codex 的钩子（dsh 0.2.2-rc.1）：有两个兼容的桥，但 Stop 不带助手的回复、SessionStart 不等结果，上报与第一轮的启动加载都做不了，所以写了 Cordis 插件（`plugins/dsh`）
- [x] 服务端：`RUNTIME_FAMILIES` 加 `dsh`（kioku #140）
- [x] 根 `package.json` 加 `dsh` 键，补丁装上插件并挂 MCP 客户端；地址与访问密钥在本机的文件里，不写进 profile
- [x] `kioku setup dsh`、`kioku doctor dsh`、`kioku login dsh`；安装说明
- [ ] 维护者在自己的 DeepSeek Harness 上装一遍（web 或 tui 的 profile）

## 以后再做

- 带会话上下文的工具接口：让 OpenClaw、Hermes 在群聊与他人私聊里也能用（决策 4）。
- opencode：服务端的运行时家族里已有，这次没排。
- 压缩前、会话结束两个事件：几个平台都有对应的钩子，协议里还没有。

## 验证记录

| 日期 | 项 | 命令或方法 | 结果 |
|---|---|---|---|
| 2026-11-11 | 核心抽出后行为不变 | `pnpm test`（核心 40 个、Claude Code 插件 24 个用例） | 通过 |
| 2026-11-11 | 副本偏离时门禁报错 | 手改 `plugins/claude-code/lib/http.mjs` 后 `node scripts/sync-core.mjs --check` | 退出码 1，列出不一致的文件 |
| 2026-11-11 | `kioku setup`、`kioku doctor` | 核心的用例（setup 14 个、doctor 11 个），审查后对符号链接、并发改动、备份不覆盖、地址打码、分隔符各做了变异检查；本机 `kioku setup claude-code --dry-run` | 通过；预览显示 `autoMemoryEnabled：（未设置） → false`，没有写文件 |
| 2026-11-11 | Codex 端到端 | 实验环境：真实的 Codex 0.167.1 与模型服务、假的 Kioku。`kioku setup codex` → 加本仓库为市场 → 装插件 → `codex exec` 跑一轮 | MCP 握手带的访问密钥正确；session.start、prompt.submit、turn.end 都到了，turn.end 带着这一轮的输入与回复；模型答出了两处注入的内容 |
| 2026-11-11 | Codex 重写 `config.toml` 之后再运行 setup | 同上，装完插件后再跑 `kioku setup codex`、`kioku doctor codex` | 不用改；doctor 各项正常。第一版用注释圈范围，被 Codex 重写时挪乱，改成按段名认 |
| 2026-11-11 | 启动加载的长度 | 假的 Kioku 返回约 9,400 字，分别用上限 2500、12000、0 | 2500 时模型说内容被存成了文件；12000 与 0 时完整看到末尾的内容 |
| 2026-11-11 | pi 端到端 | 实验环境：真实的 pi 1.5.2（独立的配置目录、自定义的模型服务商）、假的 Kioku。`kioku setup pi` → `pi install` 本仓库 → `pi --print` 跑一轮 | session.start、prompt.submit、turn.end 都到了，MCP 握手带的访问密钥正确；模型答出了两处注入的内容，并认出了 `mcp__kioku` |
| 2026-11-11 | pi 从 git 安装 | `pi install git:github.com/lonelyman0108/kioku-plugins@<分支>` | 约 26 秒，2.2MB，没有装仓库的开发依赖；装好的扩展工作正常，`kioku doctor pi` 各项正常 |
| 2026-11-11 | pi 扩展审查修复之后复跑 | 同上的实验环境，`pi update --extensions` 到修复后的提交，服务端正常与一律回 500 各跑一轮 | 正常时三个事件都到、模型答出注入的内容；出错时输入不受影响，标准输出干净，标准错误里只说了一次 |
| 2026-11-11 | 浏览器授权端到端 | 本地起真实的服务端（分支 `feat/device-authorization`，干净的库），`kioku login pi --no-browser`，经确认页的接口确认 | 命令行拿到访问密钥并写下 `pi.json`（600），输出里没有访问密钥；`kioku doctor pi` 对真实的服务端各项正常 |
| 2026-11-11 | 授权拿到的访问密钥对真实的服务端 | 同上的环境，直接调 MCP 与生命周期接口 | `tools/list` 11 个工具，`kioku_create` 写、`kioku_get` 读都成功；`session.start` 对运行时 pi 回 `return_value`，和扩展里认的一致 |
| 2026-11-11 | 确认页 | 浏览器里登录后输入确认码（小写带空格），看申请与权限表格 | 未登录时先跳登录页再回来；页面与现有界面一致，深色、窄屏下没有溢出 |
| 2026-11-11 | 本地记忆迁移 | 本地起真实的服务端（临时库），用本机真实的 Claude Code 记忆文件跑 `kioku import --from claude-code` | 预览列出 23 条（10 个项目，索引文件不算）；`--yes` 写入 23 条；再跑一次全部是「已有，内容一样」、没有写。抽查一条：归属、敏感级、标题与触发场景都对 |
| 2026-11-11 | 本地记忆迁移，审查修复之后复跑 | 同上的环境与数据（坐标规则改过：`user` 类带上项目名） | 写入 23 条，按项目落在 `app://claudecode/feedback/<项目>`、`user://projects/<项目>`、`user://reference/<项目>` 下；再跑一次全部跳过 |
| 2026-11-11 | Hermes 端到端 | 实验环境：真实的 Hermes 0.19.0（PyPI，独立的 `HERMES_HOME`，自定义的模型端点）、本地真实的 Kioku（临时库）、两者之间一个记录请求的转发。`kioku setup hermes` → `hermes plugins install <本仓库>#plugins/hermes` → `hermes -z` 跑三轮 | 工具清单只取一次；session.start、prompt.submit、turn.end（带这一轮的输入与回复）都到了；模型答出启动加载里的内容，用 `kioku_search`、`kioku_get` 读到记忆，用 `kioku_create` 写进一条（在 Kioku 里查得到）；`kioku doctor hermes` 各项正常 |
| 2026-11-11 | Hermes 实测抓到的两个问题 | 同上 | 主干才有的两个函数在发布版里没有，provider 加载失败：改成带退路的导入。工具清单在初始化之前没准备好，模型调用时报 `Unknown tool`：改成第一次被问到就取 |
| 2026-11-11 | Hermes，审查修复之后复跑 | 同上的环境 | `kioku setup hermes`（改完读回核对）、一轮会话（启动加载、召回、`kioku_get`、上报）、`kioku doctor hermes`、`--undo`（`.env` 的两行去掉，Hermes 的三项改回）都正常 |
| 2026-11-11 | OpenClaw 钩子与工具的上下文 | 实验环境：真实的 OpenClaw 2026.6.35（独立的主目录与状态目录、自定义的模型端点）、一个只记录上下文的探测插件。本机一次性运行、经网关的命令行、网关的 HTTP 接口（不带头、指定主会话键、自报 `telegram` 通道）各跑一轮 | 本机运行没有通道字段；经网关的都是 `webchat`，HTTP 接口自报的通道原样出现在上下文里；HTTP 接口指定主会话键后和命令行的上下文一样，所以不按会话键认 |
| 2026-11-11 | OpenClaw 端到端 | 同上的环境，换成 `npm pack` 出来的正式插件，本地真实的 Kioku（临时库），两者之间一个记录请求的转发。`kioku setup openclaw` → `openclaw plugins install <tgz>` → 本机运行三轮、起网关后经网关两轮 | 装的时候槽位自动换成 kioku；session.start、prompt.submit、turn.end（带这一轮的输入与回复）都到了，同一个会话的第二轮不再发 session.start、启动加载照样在；模型答出启动加载里的内容，按召回的线索用 `kioku_get` 读到正文，用 `kioku_create` 写进一条（在 Kioku 里查得到）；`kioku doctor openclaw` 各项正常 |
| 2026-11-11 | OpenClaw 外部通道 | 同上，网关的 HTTP 接口自报 `telegram` 通道 | 没有向 Kioku 发任何请求，模型说没有 `kioku_` 开头的工具、不知道启动加载里的内容 |
| 2026-11-11 | OpenClaw 撤销与迁移 | 同上，`kioku setup openclaw --undo`；工作区里放 `MEMORY.md` 与两个按日期的笔记后 `kioku import --from openclaw --dry-run` | 两个文件删掉，槽位改回 `memory-core`；计划列出 `MEMORY.md` 的三段、`USER.md` 的三段与两条笔记 |
| 2026-11-11 | OpenClaw，审查修复之后复跑 | 同上的环境，重新打包安装。审查的十条都修了，各做了变异检查（12 处，用例都抓得到） | `kioku setup openclaw`、`kioku doctor openclaw` 正常；本机一轮、经网关两轮三个事件都到，`kioku_get` 在两种入口下都调得动；外部通道没有工具、没有请求；运行期间没有多余的取清单请求 |
| 2026-11-12 | DeepSeek Harness 的扩展点 | 实验环境：真实的 dsh 0.2.2-rc.1（独立的主目录与 `DSH_HOME`、自定义的模型端点）、一个只记录的探测插件，`dsh headless` 跑几轮 | `agent/pre-step` 里接在后面的消息模型看得到；来源叫 `plugin` 的消息被会话格式拒绝；处理函数里抛错会让整轮失败；会话记录用 `snapshotEvents()` 读；补丁里的表达式能读本机文件 |
| 2026-11-12 | DeepSeek Harness 端到端 | 同上的环境，从本仓库的目录装进 headless 的 profile，本地真实的 Kioku（带 `dsh` 运行时的分支、临时库），两者之间一个记录请求的转发。`kioku setup dsh` → `dsh headless` 跑四轮 | MCP 客户端启动时握手、取到工具；session.start（带项目目录名）、prompt.submit、turn.end（带这一轮的输入与回复）都到了；模型答出启动加载里的内容，按召回的线索用 `kioku_get` 读到正文；接着同一个会话时不再发 session.start；没有配置文件时不出错、不发请求；`kioku doctor dsh` 各项正常 |
| 2026-11-12 | DeepSeek Harness，审查修复之后复跑 | 同上的环境，这次用 `dsh plugin --profile headless add github:<本仓库>#<分支>` 装（约 8 秒）。审查的问题除了「和 pi 的扩展有重复的写法」都修了，各做了变异检查 | 一轮新会话：三个事件都到，`kioku_get` 调了两次；接着同一个会话：只有 prompt.submit 与 turn.end，没有再发 session.start |
| 2026-11-12 | 五个平台在 Linux 上 | 本机起 Linux 容器（`node:24-bookworm`，arm64，普通用户），装真实的 pi 1.5.2、Codex 0.167.2、OpenClaw 2026.11.3、Hermes 0.19.0、dsh 0.2.2-rc.1，各自配自定义的模型端点；本地真实的 Kioku 与记录请求的转发。每个平台：`kioku setup` → 按说明装插件 → `kioku doctor` → 跑一轮 | 五个都通过：配置文件 600、目录 700；三个事件都到，模型按召回的线索用 `kioku_get` 读到正文并答对。OpenClaw 新版装第三方插件要加 `--accept-capabilities`（已写进说明）；顺带发现 `kioku doctor \| head` 会抛堆栈（已修） |
| 2026-11-12 | Windows 上的用例 | CI 新增 `test-windows`（windows-2025），跑全部 JS 的用例 | 第一次 25 个失败，都是用例按 POSIX 写的（按 `/` 切路径、断言权限位、信号）；起 `.cmd` 命令的那组用例（含真的起一次子进程、带空格与 `&`、`%`、空参数）在真的 Windows 上通过。改完用例后全部通过（核心 190 个通过、9 个跳过：只在 POSIX 上有意义的）。审查后又修了一轮（npm 的无扩展名脚本、隔着 cmd.exe 时结束进程、带换行的参数），对应的用例在 Windows 上通过 |
| 2026-11-12 | 五个平台在 Windows 与 Linux 的 runner 上 | `scripts/e2e/run.mjs`（workflow `E2E`）：装真实的 pi、Codex、OpenClaw、dsh、Hermes，假的 Kioku 与假的模型，各走一遍 `kioku setup` → 装插件 → `kioku doctor` → 跑一轮 | 十个组合全部通过：三个事件各正好一次、都合契约，模型的请求里有启动加载与召回的标记，上报带着模型的回复，`kioku doctor` 没有提醒。审查后把断言收紧了一轮（第一版会把 setup 自己取的工具清单算进去），收紧后故意改坏 pi 的插件两处都抓得到。工具的核对按平台分：新版 OpenClaw 把插件的工具放在 `tool_search` 后面，由假模型搜一次来核对。Windows 上 dsh 装得慢（十来分钟），别的两三分钟 |

## 阻塞项

| 阻塞 | 影响哪些任务 | 等谁、等什么 | 记录日期 |
|---|---|---|---|
| | | | |

## 变更记录

- 2026-11-11：建立计划。U01 完成，scope 定为 `@kioku-memory`。
- 2026-11-11：Hermes 的工具不走 MCP 配置，由 provider 提供；第一版只做本机的会话。
- 2026-11-11：pi 的扩展在请求失败后一分钟内不再去取启动加载与召回，免得服务端挂住时每次输入都等满时限；被中止、没有回复的一轮不上报。
- 2026-11-11：Codex 的 MCP 服务不随插件带，由 `kioku setup codex` 写进 `config.toml`；Codex 里暂时没有 `kioku run`（插件的命令进不了 `PATH`）。
- 2026-11-12：发了第一个版本 v0.1.0（`@kioku-memory/cli`、`@kioku-memory/openclaw`，带来源证明）。CI 发出去的版本先进 npm 的暂存区，维护者在网页上批准后才公开。同一天给本仓库设了 `main` 与 `release-tags` 两个规则集、合并方式只留 squash，和 Kioku 仓库一致；此前没有规则集。
- 2026-11-12：各平台在 Linux 上实测过；Windows 上补了起 `.cmd` 命令的支持、CI 里跑用例。真实平台在 Windows 上的端到端用 GitHub 的 runner 做（假的模型与 Kioku），不搭虚拟机；交互界面与 `kioku run` 的信号转发在 Windows 上仍没有核对。
- 2026-11-12：DeepSeek Harness 不复用 Codex 的钩子，写成 Cordis 插件；MCP 由同一个补丁挂上，地址与访问密钥从本机的文件读。
- 2026-11-11：OpenClaw 的第一版只做本机入口，本人私聊没有放开（钩子上下文里认不出所有者）；地址与访问密钥放本机文件，不放 OpenClaw 的配置；工具清单在本机留一份（工具工厂是同步的）。
- 2026-11-11：共用核心不打包，改成原样复制：实现都是不带依赖的 `.mjs`，一一对应的副本出问题时好查。
