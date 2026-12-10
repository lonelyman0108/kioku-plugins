# Documentation Index

## User-Facing Documentation (English Default)

| Document | Description |
|---|---|
| [../README.md](../README.md) | Project overview, one-command setup, supported platforms, CLI summary, internationalization, FAQ, and development (English default) |
| [../README.zh-CN.md](../README.zh-CN.md) | Project overview & quick start in Simplified Chinese (简体中文) |
| [../README.zh-TW.md](../README.zh-TW.md) | Project overview & quick start in Traditional Chinese (繁體中文) |
| [../packages/cli/README.md](../packages/cli/README.md) | Full `@kioku-memory/cli` command reference: onboarding, memory workflows, managed credentials (`kioku cred` / `kioku run`), diagnostics, migration, and local Docker controls |
| [setup.md](setup.md) | Repository & GitHub platform configuration, branch and tag rulesets, runners, npm Trusted Publishing (OIDC), and rebuild steps |
| Platform plugin READMEs (`plugins/*/README.md`) | Platform-specific setup, hooks, and behavior for [Claude Code](../plugins/claude-code/README.md), [Codex](../plugins/codex/README.md), [Gemini CLI](../plugins/gemini/README.md), [Antigravity](../plugins/agy/README.md), [OpenCode](../plugins/opencode/README.md), [pi](../plugins/pi/README.md), [Oh My Pi](../plugins/omp/README.md), [Hermes](../plugins/hermes/README.md), [OpenClaw](../plugins/openclaw/README.md), [DeepSeek Harness](../plugins/dsh/README.md), and [ZCode](../plugins/zcode/README.md) |

## Internal Governance, Plans & Templates (in Chinese)

> Note: Internal documentation governance, Architecture Decision Records (ADRs), working plans, archives, and contributor/agent guidelines are authored in Simplified Chinese with ASCII English filenames.

| Document | Description |
|---|---|
| [doc-maintenance.md](doc-maintenance.md) | Documentation ownership matrix, repository boundary with `kioku`, naming conventions, git-aware anti-drift fact-checking, plan archival workflow, and CI/lint gate rules *(in Chinese)* |
| [plans/template.md](plans/template.md) | Plan template: copy to `docs/plans/YYYY-MM-DD-<slug>.md` to track a new workstream across its lifecycle *(in Chinese)* |
| [adr/0000-template.md](adr/0000-template.md) | ADR template for long-term architectural decisions, kept within one screen *(in Chinese)* |
| [archive/README.md](archive/README.md) | Chronological index of completed and superseded historical plans (point-in-time snapshots, not current truth) *(in Chinese)* |

## Directory & Naming Conventions

See [doc-maintenance.md](doc-maintenance.md) *(in Chinese)* for the full ownership matrix, anti-drift verification commands, and CI gate interactions.

| Category | Location | Language & Naming Rule |
|---|---|---|
| User-facing docs | `README.md`, `docs/README.md`, `docs/setup.md` | English default; localized root READMEs use BCP-47 suffixes (`README.zh-CN.md`, `README.zh-TW.md`) |
| Package & plugin READMEs | `packages/cli/README.md`, `plugins/*/README.md` | English prose, placed next to the package or plugin code it documents |
| Internal engineering docs | `docs/doc-maintenance.md`, `CONTRIBUTING.md`, `AGENTS.md`, `CHANGELOG.md` | Simplified Chinese prose; lowercase ASCII `kebab-case` under `docs/` (uppercase reserved for GitHub root conventions & `README.md`) |
| Active working plans | `docs/plans/YYYY-MM-DD-<slug>.md` | Simplified Chinese prose, ASCII English `kebab-case` filename copied from [`plans/template.md`](plans/template.md) |
| Archived plans | `docs/archive/plans/YYYY-MM-DD-<slug>.md` | Moved via `git mv` with a line-1 archive callout and indexed in [`archive/README.md`](archive/README.md) |
| Architecture decisions | `docs/adr/NNNN-<slug>.md` | Simplified Chinese prose, 4-digit sequential ASCII English `kebab-case` filename |

## Source of Truth by Question

| Question | Source of Truth |
|---|---|
| What is `kioku-plugins` and how do I connect clients? | [`README.md`](../README.md) ([简体中文](../README.zh-CN.md) · [繁體中文](../README.zh-TW.md)) |
| What are all CLI commands, options, and environment variables? | [`packages/cli/README.md`](../packages/cli/README.md) |
| How does a specific coding-agent plugin install and behave? | `plugins/<platform>/README.md` (linked from [`README.md`](../README.md#supported-platforms)) |
| How are GitHub settings, rulesets, runners, and npm Trusted Publishing configured? | [`docs/setup.md`](setup.md) |
| How are docs organized, fact-checked, and archived? | [`docs/doc-maintenance.md`](doc-maintenance.md) *(in Chinese)* |
| How do humans commit, open PRs, and publish npm/GitHub releases? | [`CONTRIBUTING.md`](../CONTRIBUTING.md) *(in Chinese)* |
| How do agents work in this repo, and what are the guardrails and platform pitfalls? | [`AGENTS.md`](../AGENTS.md) (`CLAUDE.md` only references it) *(in Chinese)* |
| Why was a long-term architectural decision made? | `docs/adr/NNNN-*.md` (template: [`docs/adr/0000-template.md`](adr/0000-template.md)) *(in Chinese)* |
| Where are active plans and completed historical plans? | [`docs/plans/template.md`](plans/template.md) & [`docs/archive/README.md`](archive/README.md) *(in Chinese)* |
| What changed in each release? | [`CHANGELOG.md`](../CHANGELOG.md) *(in Chinese)* & GitHub Releases |
| How do the Kioku server, PostgreSQL schema, HTTP/MCP API, and Web Console work? | Main [`kioku`](https://github.com/lonelyman0108/kioku) repository |
