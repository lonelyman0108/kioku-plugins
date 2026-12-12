<p align="right">English | <a href="README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a></p>

<p align="center"><img src="https://raw.githubusercontent.com/lonelyman0108/kioku/main/apps/web/public/favicon.svg" width="72" alt="Kioku"></p>

<h1 align="center">kioku-plugins</h1>

<p align="center">
<b>Remember once, recall everywhere.</b><br>
Client plugins and the <code>kioku</code> CLI for <a href="https://github.com/lonelyman0108/kioku">Kioku</a>
</p>

<p align="center">
<a href="https://www.npmjs.com/package/@kioku-memory/cli"><img src="https://img.shields.io/npm/v/@kioku-memory/cli?style=flat-square&label=%40kioku-memory%2Fcli&color=2A2B26" alt="@kioku-memory/cli"></a>
<a href="https://www.npmjs.com/package/@kioku-memory/openclaw"><img src="https://img.shields.io/npm/v/@kioku-memory/openclaw?style=flat-square&label=%40kioku-memory%2Fopenclaw&color=2A2B26" alt="@kioku-memory/openclaw"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-2A2B26?style=flat-square" alt="Apache-2.0"></a>
</p>

<p align="center">
<a href="#one-command-setup">One-Command Setup</a> ·
<a href="#supported-platforms">Platforms</a> ·
<a href="#cli-commands">CLI Commands</a> ·
<a href="docs/README.md">Docs</a> ·
<a href="https://github.com/lonelyman0108/kioku">Kioku Server</a>
</p>

## One-Command Setup

```bash
npx @kioku-memory/cli
```

Running `kioku` with no arguments in a terminal opens the full-screen interactive client console (client list on the left, connection/permissions/diagnostics details on the right, with single-key actions for batch onboarding, plugin installation, diagnostics, local memory migration, and `L` to switch language; falls back automatically to a linear wizard when `TERM=dumb`). It scans installed AI clients on the machine, asynchronously checks the Kioku server, authorizes multiple clients with a single browser confirmation, writes local configs, disables built-in long-term memory, attempts automatic plugin installation, runs a `whoami` + MCP tool-list handshake, and offers to import existing local memories. If no server is deployed yet, launch a local Docker instance directly (`kioku local up`), and press `o` inside the console to open the Kioku web console for memory editing, managed credentials, and access keys. Requires Node.js 22.12 or later (zero external runtime dependencies).

Connect specific clients or run non-interactively:

```bash
npx @kioku-memory/cli connect claude-code codex --server-url https://kioku.example.com
npx @kioku-memory/cli login codex --server-url https://kioku.example.com
KIOKU_API_KEY_CODEX=... KIOKU_API_KEY_PI=... npx @kioku-memory/cli install --platforms codex,pi --server-url https://kioku.example.com -y
```

`connect` and `login` support all 11 clients: `claude-code`, `codex`, `gemini`, `agy`, `opencode`, `pi`, `omp`, `hermes`, `openclaw`, `dsh`, and `zcode`. For Claude Code, `kioku connect claude-code` writes `~/.config/kioku/claude-code.json` automatically; values configured in `/plugin` take precedence, and hooks plus `mcp-stdio.mjs` fall back to the local config file when `/plugin` fields are left blank.

## Supported Platforms

| Platform | Integration | Boot Context | Per-Turn Recall | Session Summaries | Memory Tools |
|---|---|:-:|:-:|:-:|:-:|
| [Claude Code](plugins/claude-code/README.md) | Plugin marketplace | ● | ● | ● | MCP |
| [Codex](plugins/codex/README.md) | Plugin marketplace | ● | ● | ● | MCP |
| [Gemini CLI](plugins/gemini/README.md) | Extension | ● | ● | ● | MCP |
| [Antigravity](plugins/agy/README.md) | Plugin | ● | ● | ● | MCP |
| [OpenCode](plugins/opencode/README.md) | npm plugin | ● | ● | ● | MCP |
| [pi](plugins/pi/README.md) | Extension | ● | ● | ● | MCP |
| [Oh My Pi](plugins/omp/README.md) | Extension | ● | ● | ● | Native\* |
| [Hermes](plugins/hermes/README.md) | Memory provider | ● | ● | ● | Native\* |
| [OpenClaw](plugins/openclaw/README.md) | Memory slot | ● | ● | ● | Native\* |
| [DeepSeek Harness](plugins/dsh/README.md) | Lifecycle plugin | ● | ● | ● | MCP |
| [ZCode](plugins/zcode/README.md) | Plugin marketplace | ● | ● | ● | MCP |

\* `Hermes` and `OpenClaw` forward Kioku's memory tools natively through `/v1/mcp` on local entry points only, and `Oh My Pi` bridges them as native tools via `/v1/mcp` (returned according to access key permissions; up to 11 tools with full permissions); the other 8 platforms connect via MCP directly. See each plugin's README for platform-specific setup and behavior.

<details>
<summary>Per-platform installation steps</summary>

- **Claude Code**: `/plugin install kioku --marketplace lonelyman0108/kioku-plugins`, then configure the server URL and access key in `/plugin` (or run `kioku connect claude-code`). If the marketplace was previously added from the main `kioku` repository, run `/plugin marketplace remove kioku` first.
- **Codex**: `kioku login codex` → `codex plugin marketplace add lonelyman0108/kioku-plugins` → `codex plugin add kioku@kioku` → trust the hooks in `/hooks`.
- **Gemini CLI**: `kioku login gemini` → `git clone https://github.com/lonelyman0108/kioku-plugins` → `gemini extensions link kioku-plugins/plugins/gemini` → restart Gemini CLI.
- **Antigravity**: `kioku login agy` → `git clone https://github.com/lonelyman0108/kioku-plugins` → `mkdir -p ~/.gemini/config/plugins && cp -r kioku-plugins/plugins/agy ~/.gemini/config/plugins/kioku` → start a new session.
- **OpenCode**: `kioku login opencode` → open `opencode` and verify `@kioku-memory/plugin-opencode` is listed in `plugin` inside `~/.config/opencode/opencode.json`.
- **pi**: `kioku login pi` → `pi install git:github.com/lonelyman0108/kioku-plugins`.
- **Oh My Pi**: `kioku connect omp` (authorizes via browser, writes `~/.config/kioku/omp.json`, and installs the managed extension into `$(omp config path)/extensions/kioku`) → start a new session.
- **Hermes**: `kioku login hermes` → `hermes plugins install lonelyman0108/kioku-plugins/plugins/hermes --enable`.
- **OpenClaw**: `kioku login openclaw` → `openclaw plugins install npm:@kioku-memory/openclaw` → restart the gateway.
- **DeepSeek Harness**: `kioku login dsh` → `dsh plugin --profile <profile> add github:lonelyman0108/kioku-plugins` → restart `dsh`.
- **ZCode**: `kioku connect zcode` (or manually: `kioku login zcode` → `zcode plugins marketplace add <plugin-dir>` → `zcode plugins install kioku@kioku` → `zcode plugins enable kioku@kioku`).

`kioku` refers to `npx @kioku-memory/cli`, or install globally with `npm install -g @kioku-memory/cli`. To configure an access key manually without browser authorization, use `kioku setup <platform>`.

</details>

## CLI Commands

| Command | Description |
|---|---|
| `kioku` (no arguments) | Interactive full-screen console: inspect clients, batch connect, run diagnostics, switch language (`L`), and import local memories |
| `kioku status [--json]` | Read-only overview of Kioku server health and local client connections |
| `kioku connect [platforms...]` | One-stop onboarding: browser authorization, disable built-in memory, install plugin, and verify MCP handshake |
| `kioku disconnect <platform>` | Disconnect a client's Kioku config and restore built-in memory (keeps plugin by default; pass `--purge` to also uninstall) |
| `kioku uninstall <platform>` | Uninstall plugins and remove Kioku configs for one or more clients (`--all` / `--dry-run`) |
| `kioku upgrade [platforms...]` | Upgrade installed plugins and refresh local MCP tool-list caches |
| `kioku migrate [platforms...]` | Detect and migrate legacy plugin marketplaces, outdated plugins, stale tool caches, and invalid access keys |
| `kioku doctor [platform] [--all] [--json]` | Diagnose server URL, access key permissions, client configs, and conflicting tools |
| `kioku boot` | Preview startup boot context (pinned memories and recent session summaries for the active scope) |
| `kioku search <query>` | Search memories with hybrid recall (expand details interactively or output `--json`) |
| `kioku get <id-or-title>` | Read a single memory by short ID (`m-xxxxxx`) or exact title, including scene tags and wiki links |
| `kioku ls [group-by]` | Browse visible memories grouped by `topic`, `project`, `env`, `realm`, `runtime`, or `kind` |
| `kioku add [title]` | Create a memory (`--env`, `--realm`, `--project`, `--runtime`, `--topic`, `--pinned`, `--disclosure`, `--valid-to`, and stdin pipe) |
| `kioku edit <id-or-title>` | Update a memory's title, body, scene tags, boot mode, or expiration |
| `kioku delete <id-or-title>` | Soft-delete a memory to the trash (alias: `kioku rm`) |
| `kioku cred ls` | List visible managed credentials, field schemas, and allowed realms (metadata only, no secret values) |
| `kioku cred set <slug>` | Create or partially update an encrypted managed credential (common presets, multi-field, stdin pipe, or interactive prompts) |
| `kioku run -e VAR=<slug>[#<field>] -- <cmd>` | Resolve credentials into environment variables for a command without exposing plaintext to the agent |
| `kioku lang [en\|zh-CN\|zh-TW\|auto]` | View or persist the display language for the CLI and plugins |
| `kioku local [up\|down\|status\|logs]` | Manage a local Kioku instance with Docker Compose |
| `kioku open` | Open the Kioku web console in the default browser |
| `kioku login <platform>` | Issue an access key via browser authorization and write local client config |
| `kioku setup <platform>` | Disable built-in long-term memory and configure server URL and access key manually |
| `kioku install --platforms <list>` | Batch-configure multiple clients using environment variables (for scripts) |
| `kioku clean [platform]` | Detect and remove conflicting memory tools (Lore and common memory MCP servers) |
| `kioku import --from <source>` | Import existing local long-term memories from supported clients into Kioku |

Full CLI reference: [packages/cli/README.md](packages/cli/README.md). Plugin bundles such as Claude Code ship a minimal `packages/core` runtime for hooks and `kioku run`; install or run `@kioku-memory/cli` for the full interactive console and management commands.

## Language & Internationalization

The `kioku` CLI, interactive TUI, and all client plugins (Node.js and Python Hermes) support **English (`en`)**, **Simplified Chinese (`zh-CN`)**, and **Traditional Chinese (`zh-TW`)**, and forward `Accept-Language` to the Kioku server so server-side messages and tool descriptions match the active display language. The default language used when writing memories and credentials follows the Kioku server's configured instance locale (visible in `kioku doctor` and the interactive console).

```bash
kioku lang en                 # Persist English in ~/.config/kioku/config.json
kioku lang zh-CN              # Persist Simplified Chinese
kioku lang zh-TW              # Persist Traditional Chinese
kioku lang auto               # Follow the system locale automatically
kioku --lang en status        # Override language for a single invocation
KIOKU_LANG=zh-TW kioku doctor # Override via environment variable
```

Inside the interactive console (`kioku`), press `L` to open the language switcher and save the preference immediately.

Resolution order (highest priority first):

1. `--lang <locale>` / `--locale <locale>` CLI flag
2. `KIOKU_LANG` / `KIOKU_LOCALE` environment variable
3. Saved `locale` preference in `~/.config/kioku/config.json` (respecting `KIOKU_CONFIG_DIR` / `XDG_CONFIG_HOME`)
4. System environment (`LC_ALL`, `LC_MESSAGES`, `LANG`, or OS locale; defaults to `en` when unrecognized)

## Upgrading from Earlier Versions

- Current Kioku uses a single-user flat memory architecture (`api: 3`) with MCP tools returned according to access key permissions (up to 11 with full permissions: `kioku_boot`, `kioku_search`, `kioku_get`, `kioku_history`, `kioku_browse`, `kioku_create`, `kioku_update`, `kioku_delete`, `kioku_list_credentials`, `kioku_save_credential`, `kioku_reveal_credential`). Legacy backups or Lore exports can be imported through the two-step workflow in the Kioku web console under **Settings › Backup & Migration**.
- After upgrading the Kioku server, run `npx @kioku-memory/cli migrate` (or press `M` in the interactive console) to remove legacy plugin marketplace entries and stale tool-list caches, update plugins, re-authorize in the browser, and verify with `kioku doctor`.
- If the server API generation is older than the CLI, `kioku` detects the mismatch and prompts to upgrade the server first.

## Design Philosophy

Plugins are thin forwarders with no local memory logic or hardcoded prompts. Recall ranking, boot compilation, and usage guidance live on the Kioku server, so upgrading the server updates behavior across every client without reinstalling plugins.

## FAQ

**What is the difference between `@kioku-memory/cli` and the bundled `kioku` inside plugins?**
Plugins ship only the minimal `packages/core` runtime for lifecycle hooks and `kioku run`. `@kioku-memory/cli` (`npx @kioku-memory/cli`) adds the full-screen interactive console, onboarding, diagnostics, migration, and memory/credential CLI commands (`boot`, `search`, `get`, `ls`, `add`, `edit`, `delete`, `cred`, `lang`, `local`).

**Does `kioku` modify my `AGENTS.md` / `CLAUDE.md` or delete existing local memories?**
No. Instruction files such as `AGENTS.md` and `CLAUDE.md` are never imported or overwritten—the only exception is `kioku clean` precisely removing Lore's managed `@~/.claude/lore-guidance.md` import line when uninstalling Lore. `kioku import` never edits or deletes existing local memory files.

**Why do Hermes and OpenClaw only activate on local entry points?**
Their tool calls forward to Kioku's `/v1/mcp` endpoint with the access key's full scope and without per-chat session isolation. Restricting activation to local entry points prevents external chat or gateway senders from accessing personal memories or invoking Kioku tools.

**How does `kioku run` keep credential secrets out of the AI agent's context?**
Agents discover credential slugs, URLs, usernames, and field metadata via `kioku_list_credentials` and save credentials via `kioku_save_credential` (plaintext reads via `kioku_reveal_credential` remain disabled unless explicitly enabled on an access key). When executing `kioku run -e VAR=<slug>[#<field>] [--platform <platform>] -- <cmd>`, `kioku` authenticates from environment variables or falls back automatically to locally configured client profiles (OpenCode and Claude Code plugins also inject shell environments automatically), resolves values atomically via `POST /v1/credentials/resolve` into child environment variables, strips `KIOKU_API_KEY` and `KIOKU_API_KEY_FILE`, and redacts resolved values from stdout and stderr.

## Development

```bash
scripts/bootstrap.sh && pnpm install
scripts/check.sh              # Gate checks (identical to CI)
```

Requires Node.js 22, pnpm, and uv. Run Python tests for the Hermes memory provider in `plugins/hermes` with `uv run pytest`.

> **For contributors:** See [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) for contributor and agent conventions *(in Chinese)*, [docs/README.md](docs/README.md) for the documentation index, and [CHANGELOG.md](CHANGELOG.md) for release history *(in Chinese)*.

## License

[Apache-2.0](LICENSE). Third-party attributions are listed in [NOTICE](NOTICE).
