# 贡献规范

本仓的提交、分支、PR 与发布规则都写在这里；钩子 `.githooks/commit-msg` 与 CI 按同一份规则校验。

## 初始化

克隆后执行一次 `scripts/bootstrap.sh`，它会启用 `.githooks`（`git config core.hooksPath` 应输出 `.githooks`）并检查工具。

## 分支与 PR

- `main` 受保护，所有改动走 PR，只允许 squash 合并，合并后删除分支。
- 分支名 `<type>/<slug>`，例如 `feat/export-csv`；slug 只用小写字母、数字、连字符。
- 用 `scripts/pr.sh` 开 PR 并预约自动合并；门禁相关改动用 `scripts/pr.sh --no-merge`。
- PR 标题就是 main 上的提交标题；描述分三节：变更 / 验证 / 未覆盖。

## 提交规范

格式：`<emoji> <type>(<scope>): <中文主题>`

- 首行 ≤ 72 个字符（中文算 1 个），主题动词开头、末尾不加句号。
- scope 可省，只用小写字母、数字和 `._/-`。不兼容改动在冒号前加 `!`，正文写 `BREAKING CHANGE:`。
- **禁止任何署名或评审 trailer**（`Co-authored-by`、`Signed-off-by`、`Reviewed-on`、`Reviewed-by` 等）。
- 首行不写需求号、阶段号这类流程编号。
- 提交信息和仓库文件里不写私有部署信息（内网地址、自建服务的域名、账号、邮箱）：仓库可能公开，或镜像到公开平台。

| emoji | type | 用途 |
|---|---|---|
| ✨ | feat | 使用者能感知的新功能 |
| 🐛 | fix | 修 bug |
| ⚡️ | perf | 性能优化 |
| ♻️ | refactor | 重构，行为不变 |
| 💄 | style | 不改行为的样式或格式化 |
| ✅ | test | 测试 |
| 📝 | docs | 文档、注释 |
| 📦️ | build | 构建系统、依赖 |
| 👷 | ci | workflow、CI 脚本、钩子 |
| 🔧 | chore | 工程配置、杂项 |
| ⏪️ | revert | 回滚 |
| 🔖 | release | 发布提交 |

扩展类型 🌐 i18n、🎨 design 默认关闭，启用时改 `.githooks/commit.conf` 的 `EXTRA_TYPES`。本仓启用：无

常用 scope：`core`、`cli`、`claude-code`、`codex`、`gemini`、`agy`、`opencode`、`pi`、`omp`、`hermes`、`openclaw`、`dsh`、`zcode`、`cred`、`e2e`、`i18n`、`docs`、`ci`

钩子是本地第一道检查，CI 会用同一份规则复核 PR 标题和合并进 main 的提交。

## 受管文件

第二行写着「受管文件，来自 ci-workflows@…」的文件（提交钩子、`scripts/ci/` 下的脚本、`scripts/pr.sh` 等）由维护者从共享的规范仓同步过来，各项目保持一致。不要在本仓直接改：要改的话开 Issue，或在 PR 里说明，由维护者改上游后再同步过来。

## 门禁

`scripts/check.sh`（纯文档改动可用 `--quick`）：注释流程编号、shellcheck、actionlint，以及本仓技术栈的检查。

提交时 pre-commit 还会做两道秒级检查：维护者本机装了私有词表时，拦下暂存内容里的自建服务域名、内网地址等私有信息（词表不在仓库里，没有时跳过）；装了 gitleaks 时检查疑似密钥。

## 文档

文档目录与索引见 [docs/README.md](docs/README.md)，文档归属、命名模式、防漂移核查与归档规范见 [docs/doc-maintenance.md](docs/doc-maintenance.md)。

## 发布

发版由维护者发起并决定版本号；发起后 agent 可以运行改号脚本、提交发布 PR、推送版本 tag，时机按本节的流程，不做维护者没发起的发版，不删除、不移动 tag。CHANGELOG 定稿放在发布 PR（`🔖 release: vX.Y.Z`）里。

发布的是 `packages/` 与 `plugins/` 下公开的 npm 包（现在是 `@kioku-memory/cli`、`@kioku-memory/openclaw`、`@kioku-memory/plugin-opencode`），它们用同一个版本号，等于 tag。Claude Code 这类按仓库安装的插件不经过发版，合并进 main 就是更新。

1. 维护者说要发的版本号。
2. 从 main 开分支，`scripts/bump-version.sh X.Y.Z` 改版本号，`git cliff --unreleased --tag vX.Y.Z --prepend CHANGELOG.md` 起草更新日志并改写成使用者的语言，提交 `🔖 release: vX.Y.Z`，`scripts/pr.sh --release` 开发布 PR。
3. 发布 PR 合并后，在 main 的那个提交上打 tag `vX.Y.Z` 并推送。
4. `release.yml` 跑 `scripts/ci/publish-npm.sh`：核对每个包的版本等于 tag、副本与 `packages/core` 一致，再逐个 `npm publish`；之后建 Release 页面，正文取 CHANGELOG 的这一节。正式版 Release（CHANGELOG 对应版本节）与滚动 `edge` 预发布页均采用中英双语（英语在前）。npm 用受信发布，仓库里没有 npm 令牌（设置见 [docs/setup.md](docs/setup.md)）。
5. 核对：每个包的 `npm view <包名> version` 是新版本，包页面有 Provenance 标记。

发到一半失败时修好原因、重跑这个 workflow：已经在 npm 上的版本会跳过。发出去的版本有问题时发一个新的补丁版本，旧的用 `npm deprecate` 标记；不删除、不移动 tag，也不重发同一个版本号。

`main` 上的 push 触发 `CI` 通过后，`edge.yml`（`workflow_run`）用同一份脚本自动将公开包以 `<主>.<次>.<修订+1>-edge.<UTC时间>.g<短提交>` 发到 npm 的 `edge` 标签（预览版，不动 `latest`），发布成功后由独立的 `release` job 调用 `scripts/ci/edge-release.sh` 将滚动预发布页（`edge` Pre-release）与 `refs/tags/edge` 更新到同一提交。可用 `npx @kioku-memory/cli@edge` 体验主干最新构建。

本地核对会发出哪些文件：

- 正式版：`scripts/ci/publish-npm.sh --dry-run vX.Y.Z`
- Edge 预览版：`scripts/ci/publish-npm.sh --dry-run --edge HEAD`
