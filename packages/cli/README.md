# Kioku CLI (`@kioku-memory/cli`)

[Kioku](https://github.com/lonelyman0108/kioku) is a self-hosted long-term memory and managed credentials service for coding agents and personal assistants. `@kioku-memory/cli` ships as a zero-runtime-dependency single-file bundle (requiring Node.js 22.12+) providing a paper-and-ink terminal console, one-command AI client onboarding, daily memory operations, managed credential management, and three-language support (`en`, `zh-CN`, `zh-TW`):

```bash
npx @kioku-memory/cli
# Inspect local client status and diagnostics, or install globally
npx @kioku-memory/cli status
npx @kioku-memory/cli doctor --all
npm install -g @kioku-memory/cli
```

Individual plugin directories such as Claude Code and Codex keep a minimal vendored `packages/core` runtime for lifecycle hooks and `kioku run`; the full interactive console and management commands live in `@kioku-memory/cli`.

## Interactive Console

Running `kioku` in a TTY with no arguments (Node.js 22.12+) opens the full-screen two-pane client management console (`TERM=dumb` falls back automatically to a linear prompt wizard). The interface uses square hairline boxes with clear visual hierarchy, reserves brick-red exclusively for errors and destructive confirmations, honors `NO_COLOR` and `FORCE_COLOR`, and renders via alternate-screen partial diff updates without mouse capture so native terminal text selection still works:

- **Scope**: Focused on local AI client onboarding, configuration files, conflict cleanup, connectivity diagnostics, and local memory migration. Server-side memory editing, organization, access key issuance, and credential viewing open directly in the Kioku web console by pressing `o`.
- **Top server bar**: Reads the configured server URL or `KIOKU_SERVER_URL` and asynchronously probes health, server version, and setup status. Press `s` to change the server URL, or press `l` to start a local Docker instance when no server is configured or reachable.
- **Client list + detail pane with progressive loading**: Immediately renders detected clients and collapses undetected ones (`Tab` to toggle). Background checks concurrently verify each client's access key and populate server build and default language, account name, key permissions (read/write, credential injection/plaintext read, default environment, allowed realms), plugin status, detected conflicts, and local memory counts.

The footer provides single-key actions tailored to the selected client (`Enter` primary action or action menu, `Space` / `a` toggle or select all in place for batch actions, `m` action menu including auto-memory & uninstall, `p` install/upgrade plugin, `d` / `D` doctor, `i` import local memories, `x` clean conflicting tools, `c` / `y` copy menu, `U` check for CLI & plugin updates, `M` migrate legacy installations, `L` switch display language, `?` view all shortcuts). Destructive or write actions ask for confirmation first, and browser authorization runs inside an in-console overlay:

- **Multi-platform browser authorization**: Authorize multiple selected clients at once (up to 8). The terminal displays a spaced verification code box, attempts to copy the code automatically, and offers `[o]` open browser, `[c]` copy URL, and `[Esc]` cancel with a live 10-minute countdown. Entering the verification code once in the browser configures every selected client, disables built-in long-term memory, attempts plugin installation, and verifies both `whoami` and MCP `tools/list`.
- **Automatic plugin installation and managed updates**: Invokes official install/update commands for Claude Code, Codex, Gemini CLI, ZCode, pi, Hermes, and OpenClaw, or syncs bundled Antigravity / Gemini / ZCode / Oh My Pi plugins (managed directories carry a `.kioku-managed.json` marker so upgrades, `kioku uninstall`, and `kioku disconnect --purge` never delete user-managed folders). Falls back to copyable manual commands when a client CLI is absent.
- **Unified Claude Code authentication**: `kioku connect claude-code` and `kioku login claude-code` authorize via browser, write `~/.config/kioku/claude-code.json`, and set `autoMemoryEnabled: false`. Values entered in `/plugin` take priority; leaving `/plugin` blank causes hooks and `mcp-stdio.mjs` to fall back to `~/.config/kioku/claude-code.json`.
- **Local memory migration**: The console counts local entries first; selecting import compares against the server, displays an explicit plan, and supports `--select` to pick a subset.
- **Local Kioku via Docker**: When no server is running, generates `compose.yaml` and an owner-only `.env` with random secrets under `~/kioku`, runs `docker compose up -d`, waits for health checks, prints the setup code, and opens the web console.

## Language & Internationalization (`--lang`, `kioku lang`, `KIOKU_LANG`)

The CLI, interactive TUI, and all client plugins support **English (`en`)**, **Simplified Chinese (`zh-CN`)**, and **Traditional Chinese (`zh-TW`)**, and automatically attach `Accept-Language` to requests sent to the Kioku server so server-side messages and tool descriptions match the active display language. Default write language for memories and credentials follows the Kioku server's configured instance locale (shown in `kioku doctor` and the interactive console).

```bash
kioku lang                    # Interactive language selector in a TTY (or print current state in non-TTY)
kioku lang --json             # Print effective locale, saved preference, source, and config path as JSON
kioku lang en                 # Persist English
kioku lang zh-CN              # Persist Simplified Chinese
kioku lang zh-TW              # Persist Traditional Chinese
kioku lang auto               # Follow the system locale automatically
kioku --lang zh-TW status     # Override language for a single invocation (alias: --locale)
KIOKU_LANG=en kioku doctor    # Override via environment variable (alias: KIOKU_LOCALE)
```

Inside the full-screen TUI (`kioku`), press **`L`** (uppercase) to switch and save the display language immediately (lowercase `l` launches local Docker).

Resolution priority (highest first):

1. Global flag `--lang <en|zh-CN|zh-TW|auto>` (or `--locale`)
2. Environment variable `KIOKU_LANG` (or `KIOKU_LOCALE`)
3. Saved `locale` in `~/.config/kioku/config.json` (respecting `KIOKU_CONFIG_DIR` / `XDG_CONFIG_HOME`, written with mode `600`)
4. System environment (`LC_ALL`, `LC_MESSAGES`, `LANG`, or OS locale; defaults to `en` if unrecognized)

## Subcommands

| Subcommand | Description |
|---|---|
| `kioku search <query>` | Recall relevant memories (`hybrid` semantic/full-text/scene/links, or `--exact` / `--mode exact` literal substring match with `--offset` pagination and snippets); press Enter in a TTY to inspect full content; supports `--json` |
| `kioku get <id-or-title>` | Read a single memory by short ID (`m-xxxxxx`) or exact title, showing three-state `bootMode` (`none` / `index` / `full`), scene tags, and wiki links (with distinct relations and unresolved link warnings); supports `--json` |
| `kioku ls [group-by]` | Browse visible memories grouped by `topic`, `project`, `env`, `realm`, `runtime`, or `kind` |
| `kioku add [title]` | Create a memory (`--topic`, `--env`, `--realm`, `--project`, `--runtime`, `--pinned`, `--disclosure`, `--valid-to`, and stdin pipe) |
| `kioku edit <id-or-title>` | Edit a memory's title, body (full replacement or up to 10 atomic local patches via `--replace`, `--delete-text`, `--insert-under`, `--append`), `--change-summary`, scene tags, `--boot-mode <none\|index\|full>`, or expiration |
| `kioku delete <id-or-title>` | Soft-delete a memory and warn about affected backlinks (alias: `kioku rm`) |
| `kioku boot` | Preview the startup boot context (pinned memories, catalog items, recent session summaries, and referenced linked titles; supports `--project`, `--env`, `--realm`, `--runtime`, `--device-key`, `--budget`, `--episode-limit`) |
| `kioku status [--json]` | Read-only overview of server health, local client connections, and pending organize suggestion counts |
| `kioku connect [platforms...]` | One-stop browser authorization, disable built-in memory, install plugin, and verify MCP handshake |
| `kioku disconnect <platform>` | Disconnect config and restore built-in memory (keeps plugin by default; pass `--purge` to also uninstall) |
| `kioku uninstall <platform>` | Uninstall plugins and remove Kioku configs for one or more clients (`--all` / `--dry-run`) |
| `kioku upgrade [platforms...]` | Upgrade installed plugins and refresh local MCP tool-list caches |
| `kioku migrate [platforms...]` | Detect and migrate legacy plugin marketplaces, stale MCP tool caches, and revoked access keys |
| `kioku doctor [platform] [--all] [--json]` | Diagnose server URL, access key permissions, client configs, and conflicting tools |
| `kioku clean [platform]` | Detect and remove conflicting memory tools (Lore and common memory MCP servers) |
| `kioku import --from <source>` | Import local long-term memories from a supported client into Kioku |
| `kioku local [up\|down\|status\|logs]` | Manage a local Kioku server with Docker Compose |
| `kioku open` | Open the Kioku web console in the default browser |
| `kioku login <platform>` | Issue an access key via browser authorization and configure a single platform |
| `kioku setup <platform>` | Disable built-in long-term memory and configure server URL and access key manually |
| `kioku install --platforms <list>` | Configure multiple platforms in batch using environment variables (for scripts) |
| `kioku cred ls` | List visible managed credentials, field schemas, tags, allowed realms, and last-used timestamps (metadata only, no plaintext values) |
| `kioku cred set <slug>` | Create or partially update an encrypted managed credential (unified key-value multi-field, tags, stdin pipe, or interactive wizard) |
| `kioku run -e VAR=<slug>[#<field>] -- <cmd>` | Resolve credential values from Kioku into environment variables for a command |
| `kioku lang [en\|zh-CN\|zh-TW\|auto]` | View or set the display language for the CLI and plugins |

Run `kioku <subcommand> --help` for full option details, `kioku --lang <locale> ...` to override output language, and `kioku --version` (or `-v`) for the CLI version. Supported platforms: `claude-code`, `codex`, `gemini`, `agy`, `opencode`, `pi`, `omp`, `hermes`, `openclaw`, `dsh`, `zcode`.

## Managed Credentials (`cred` and `run`)

Manage encrypted credentials without echoing or storing plaintext on disk:

```bash
# List visible credentials (metadata only)
kioku cred ls
kioku cred ls --kind database --realm prod --tag db --json

# Create or update interactively (TTY prompt guides through field presets and hidden secret inputs)
kioku cred set db-prod

# Create or partially update non-interactively
kioku cred set db-prod --kind database --label "Production DB" --realm prod --tag db,prod \
  --plain-field host=db.example.com --plain-field port=5432 --plain-field username=app \
  --secret-field password --primary url

# Pipe a secret value from stdin (max 16 KiB, rejects NUL bytes)
cat ~/.ssh/id_ed25519 | kioku cred set deploy-key --kind ssh --label "Deploy SSH" --field-stdin private_key
```

Optional field presets (`--kind`):

- `secret`: single secret value (`value`)
- `login`: account credentials (`url`, `username`, `password`, `recovery_codes`)
- `api`: service token / key pair (`endpoint`, `token`, `api_secret`)
- `database`: database connection (`url`, `host`, `port`, `database`, `username`, `password`)
- `ssh`: SSH host & key pair (`host`, `username`, `public_key`, `private_key`, `passphrase`)

Useful flags for `kioku cred set <slug>`: `--label`, `--desc`, `--clear-desc`, `--primary <field>`, `--realm <realm>`, `--unscoped`, `--tag <tag>`, `--clear-tags`, `-f`/`--field <key>[=<value>]`, `--plain-field <key>=<value>`, `--secret-field <key>[=<value>]`, `--field-stdin <key>`, `--remove-field <key>`, `--platform <platform>`, and `--json`. Omitting `=<value>` on `--field` or `--secret-field` prompts with hidden input in a TTY.

To inject resolved credentials into commands without exposing plaintext to agents, use `kioku run`:

```bash
kioku run -e PGPASSWORD=db-prod#password -- psql -h db.example.com -U app
kioku run -e TOKEN=github-token --purpose 'Check issues' -- sh -c 'curl -H "Authorization: Bearer $TOKEN" https://api.example.com/issues'
```

See [Claude Code Plugin — kioku run](https://github.com/lonelyman0108/kioku-plugins/tree/main/plugins/claude-code#kioku-run) for complete signal-handling, redaction, and security-boundary details.

## Migrating from Earlier Versions

After upgrading the Kioku server or switching plugin marketplace sources, if legacy marketplaces, outdated plugins, stale MCP tool-list caches, or invalid access keys remain:

1. Run `npx @kioku-memory/cli migrate` (supports `--dry-run` and `-y`) to remove old marketplace entries and stale tool caches, install/update current plugins, batch re-authorize in the browser, and verify with `kioku doctor`.
2. In the full-screen interactive console (`kioku`), press `M` when clients need migration to review the plan and execute in one step.
3. To import memories from a Lore export bundle, use the two-step import wizard in the Kioku web console under **Settings › Backup & Migration**.

## `login`

```bash
kioku login codex --server-url https://kioku.example.com
```

Displays a verification code box and opens the Kioku web console authorization page (`--no-browser` prints only the URL). Sign in, enter the verification code, choose the allowed realms, environment, and permissions, and approve; the CLI retrieves the newly issued access key and completes `kioku setup` (verification and config file writes) without printing the access key. Supported for all 11 platforms: `claude-code`, `codex`, `gemini`, `agy`, `opencode`, `pi`, `omp`, `hermes`, `openclaw`, `dsh`, and `zcode`.

- The verification code is never included in the URL and must be entered manually from the terminal. Approve only codes generated by commands you initiated yourself—never approve a code sent by someone else.
- Authorization requests expire after 10 minutes. Re-run the command if rejected or expired.
- No local port is opened, so `login` works over SSH on remote machines and can be confirmed from any logged-in browser.
- Requires a Kioku server with browser authorization support; older servers will prompt to configure an access key manually via `kioku setup`.

Running `kioku setup codex` or `kioku setup pi` for the first time and pressing Enter at the access key prompt starts the same browser authorization flow. On an already-configured platform, pressing Enter reuses the existing key; run `kioku login` to rotate it.

- If the local machine fails to persist the newly issued access key after approval (e.g., disk error or network drop), the CLI prints a reminder to revoke the orphaned key under **Settings › Clients & Keys** in the web console before retrying, because keys are only returned once at issuance.

## `install`

```bash
export KIOKU_API_KEY_CODEX=... KIOKU_API_KEY_PI=...
kioku install --platforms codex,pi --server-url https://kioku.example.com -y
```

Reads each platform's access key from `KIOKU_API_KEY_<PLATFORM>` (uppercase, hyphens replaced with underscores: `KIOKU_API_KEY_CLAUDE_CODE`, `KIOKU_API_KEY_CODEX`, `KIOKU_API_KEY_GEMINI`, `KIOKU_API_KEY_AGY`, `KIOKU_API_KEY_OPENCODE`, `KIOKU_API_KEY_PI`, `KIOKU_API_KEY_OMP`, `KIOKU_API_KEY_HERMES`, `KIOKU_API_KEY_OPENCLAW`, `KIOKU_API_KEY_DSH`, `KIOKU_API_KEY_ZCODE`). Platforms without a corresponding variable are skipped and listed in the summary. Configured platforms run the full `kioku setup` verification, config write, and built-in memory deactivation.

- In a TTY without `-y`, shows the plan and asks for confirmation; `--dry-run` only displays the plan.
- Prints follow-up plugin installation commands at the end. Exits with code `1` if any platform fails.

## `setup`

```bash
kioku setup claude-code --dry-run   # Preview changes only
kioku setup claude-code             # Disable Claude Code auto memory
kioku setup claude-code --undo      # Revert changes
```

`kioku setup claude-code` sets `autoMemoryEnabled` to `false` in `~/.claude/settings.json` without touching other keys. Only when `--server-url` or both `KIOKU_SERVER_URL` and `KIOKU_API_KEY` are provided does it also verify and write `~/.config/kioku/claude-code.json` (used as fallback when `/plugin` fields are empty; explicit `/plugin` settings take precedence). Before the first modification, the original file is backed up to `settings.json.kioku-backup` in the same directory (existing backups are never overwritten). Existing local memory files are not deleted; changes take effect in new sessions.

- Symlinked settings files are updated through their target; JSON formatting preserves existing indentation and line endings.
- Only user-level settings are modified; if project-level `.claude/settings.json` or `.claude/settings.local.json` re-enables auto memory, a warning is displayed. Managed enterprise policies cannot be inspected.

Leaving built-in memory enabled alongside Kioku causes both systems to record overlapping facts that drift apart over time.

### Codex

```bash
kioku setup codex --server-url https://kioku.example.com
```

Prompts for an access key (hidden input; also accepted via `KIOKU_API_KEY` or stdin), verifies it, writes `~/.config/kioku/codex.json`, adds the Kioku MCP server and disables built-in Memories in `~/.codex/config.toml`, and prints the remaining Codex steps. See [Codex Plugin — What setup changes](https://github.com/lonelyman0108/kioku-plugins/tree/main/plugins/codex#what-setup-changes).

### pi

```bash
kioku setup pi --server-url https://kioku.example.com
```

Verifies and writes `~/.config/kioku/pi.json` without modifying pi's own settings (pi has no built-in long-term memory, and the extension registers MCP directly). Install the extension with `pi install git:github.com/lonelyman0108/kioku-plugins`.

### Oh My Pi

```bash
kioku setup omp --server-url https://kioku.example.com
```

Verifies and writes `~/.config/kioku/omp.json` and warms the local tool-list cache (`omp-tools.json`) without writing plaintext credentials into `omp`'s own config. `kioku connect omp` automatically deploys the bundled extension to `$(omp config path)/extensions/kioku` with a `.kioku-managed.json` marker; `omp`'s built-in `memory.backend` is disabled by default (`off`) and `kioku doctor omp` warns if it is enabled or if `PI_CODING_AGENT_DIR` is shared with `pi`.

### Hermes

```bash
kioku setup hermes --server-url https://kioku.example.com
```

Verifies and writes the URL and access key to `~/.hermes/.env`, then runs `hermes config set` to select `kioku` as the memory provider and disable built-in `MEMORY.md` and `USER.md`. Install the provider with `hermes plugins install lonelyman0108/kioku-plugins/plugins/hermes --enable`. See [Hermes Memory Provider — What setup changes](https://github.com/lonelyman0108/kioku-plugins/tree/main/plugins/hermes#what-setup-changes).

### OpenClaw

```bash
kioku setup openclaw --server-url https://kioku.example.com
```

Verifies and writes `~/.config/kioku/openclaw.json`, then runs `openclaw config set` to allow conversation access (`plugins.entries.kioku.hooks.allowConversationAccess`). OpenClaw automatically selects the `kioku` memory slot on plugin install; `setup` re-selects it only if another plugin replaced it. Install with `openclaw plugins install npm:@kioku-memory/openclaw` and restart the gateway. See [OpenClaw Plugin — What setup changes](https://github.com/lonelyman0108/kioku-plugins/tree/main/plugins/openclaw#what-setup-changes).

### DeepSeek Harness

```bash
kioku setup dsh --server-url https://kioku.example.com
```

Verifies and writes `~/.config/kioku/dsh.json` without modifying `dsh` settings (`dsh` has no built-in long-term memory). Install per profile with `dsh plugin --profile <profile> add github:lonelyman0108/kioku-plugins` and restart `dsh`.

### Gemini CLI

```bash
kioku setup gemini --server-url https://kioku.example.com
```

Verifies and writes `~/.config/kioku/gemini.json`, registers `mcpServers.kioku` in `~/.gemini/settings.json`, and adds built-in `save_memory` to `excludeTools`. Link the extension from source: `git clone https://github.com/lonelyman0108/kioku-plugins` followed by `gemini extensions link kioku-plugins/plugins/gemini`.

### Antigravity

```bash
kioku setup agy --server-url https://kioku.example.com
```

Verifies and writes `~/.config/kioku/agy.json` and adds `mcpServers.kioku` to `~/.gemini/config/mcp_config.json` (Antigravity has no built-in long-term memory). Copy the plugin into `~/.gemini/config/plugins/kioku` and start a new session.

### OpenCode

```bash
kioku setup opencode --server-url https://kioku.example.com
```

Verifies and writes `~/.config/kioku/opencode.json` and adds `@kioku-memory/plugin-opencode` to the `plugin` array in `~/.config/opencode/opencode.json` (backing up the original to `opencode.json.kioku-backup`; OpenCode has no built-in long-term memory and the plugin registers MCP inside its `config` hook).

### ZCode

```bash
kioku setup zcode --server-url https://kioku.example.com
```

Verifies and writes `~/.config/kioku/zcode.json` (both lifecycle hooks and the bundled stdio MCP bridge read from this file). `kioku connect zcode` registers the bundled plugin directory in the ZCode marketplace and enables `kioku@kioku` automatically, or run `zcode plugins marketplace add`, `zcode plugins install kioku@kioku`, and `zcode plugins enable kioku@kioku` manually.

## Daily Memory Workflows (`search` / `get` / `ls` / `add` / `edit` / `delete` / `boot`)

Daily memory commands share a zero-config identity resolution chain: `--platform <platform>` first, then `KIOKU_SERVER_URL` + `KIOKU_API_KEY` (or `KIOKU_API_KEY_FILE`), then `KIOKU_PLATFORM`, then the saved default in `~/.config/kioku/cli.json`, then active host-session auto-detection. If only one client is configured on the machine, it is selected automatically; when multiple clients exist, an interactive terminal prompts once and remembers the default (non-interactive invocations ask for `--platform`).

```bash
kioku search "release process" --limit 5
kioku search m-234567 --exact --offset 0
kioku get m-234567
kioku ls                                # Group visible memories by topic
kioku ls realm --project kioku --json
echo "Prefer pnpm" | kioku add "Package Manager" --topic tooling --realm work
kioku edit m-234567 --replace "old rule" "new rule" --delete-text "obsolete line" \
  --boot-mode index --change-summary "Tighten release checklist"
kioku boot --project kioku --env mac --budget 6000 --episode-limit 2
```

- `search` calls `POST /v1/recall`, `boot` calls `GET /v1/boot`, and `get`, `ls`, `add`, `edit`, and `delete` execute via `POST /v1/mcp`.
- All of these commands support `--json` structured output and `--platform <platform>`.

## `status` / `connect` / `disconnect` / `upgrade` / `local` / `open`

```bash
kioku status --json                # Read-only server and client overview (never prints access keys)
kioku connect codex gemini         # Batch authorize, write configs, disable built-in memory, install plugins, and verify MCP
kioku disconnect codex             # Disconnect config and restore built-in memory (keeps plugin unless --purge)
kioku upgrade                      # Upgrade all installed plugins and refresh MCP tool-list caches
kioku local up                     # Start a local 127.0.0.1:18920 Kioku instance via Docker Compose
kioku open                         # Open the Kioku web console in the default browser
```

## `doctor`

```bash
kioku doctor claude-code
kioku doctor --all --json
```

One check per line: `✓` healthy, `!` attention needed, `✗` error (exits with code `1`). When no platform is specified, `doctor` detects the current session platform if available, or inspects all installed/configured clients (`--all` checks every supported platform; `--json` emits a secret-free structured report).

## `clean`

```bash
kioku clean --dry-run            # Scan all platforms and list detected conflicts only
kioku clean agy                  # Remove conflicts in Antigravity (interactive confirmation)
kioku clean agy --tool lore -y   # Non-interactively remove Lore only
```

Detects and removes memory tools that conflict with Kioku (covering Lore plugins, MCP entries, hooks, env vars, and compatibility state, plus common memory MCP servers such as Mem0, Supermemory, the official MCP Memory Server, Cipher, and Claude-Mem):

- **Platform-scoped cleanup**: Touches only client-side configuration and plugin registrations on the target platform—never deletes server data or user files such as `~/.lore/docker` or `~/.lore/config.json`.
- **Automatic pre-flight check**: `kioku setup`, `kioku login`, `kioku install`, and the interactive wizard check for conflicts beforehand. Interactive sessions ask whether to remove conflicts first; non-interactive runs block by default unless `--remove-conflicts` is passed.
- **Conservative handling of unmanaged files**: Non-symlink or unmarked plugin directories, ambiguous `memory` MCP entries, and hand-edited instructions in `CLAUDE.md` emit warnings rather than automatic deletions (only Lore-managed `@~/.claude/lore-guidance.md` import lines and `lore-guidance.md` are removed automatically).

## `import`

```bash
kioku import --from claude-code --dry-run   # Preview import plan only
kioku import --from claude-code             # Show plan, confirm, and write
kioku import --from claude-code --select    # Interactively choose a subset to import
kioku import --from claude-code -y          # Write without prompting
```

Reads local memory files, prints every planned title and scene tag, and writes only after confirmation. Local files are never deleted or modified.

| Source | Files Read | Assigned Scene Tags & Topics |
|---|---|---|
| `claude-code` | `~/.claude/projects/*/memory/*.md` (`MEMORY.md` is an index and is skipped) | Default `project=<project>` (`feedback` entries also receive `runtime=claudecode`), topics `claude-code` + type; duplicate titles across projects are disambiguated with a project suffix |
| `hermes` | `MEMORY.md` and `USER.md` in `~/.hermes/memories/` | `MEMORY.md` receives `runtime=hermes` and topics `hermes` / `notes`; `USER.md` is runtime-agnostic with topics `hermes` / `about` |
| `openclaw` | `MEMORY.md` and `USER.md` in `~/.openclaw/workspace/`, plus dated notes (`<date>.md`, `<date>-<name>.md`) in `memory/` | `MEMORY.md` and dated notes receive `runtime=openclaw` (topics `openclaw` / `notes`, `journal`); `USER.md` is runtime-agnostic with topics `openclaw` / `about` |

- Personal and project memories are not locked to a single client runtime so other clients can recall them naturally; client-specific workflow habits keep their `runtime` tag.
- `<project>` is derived from the Claude Code project directory name with the home directory and common parent folders such as `Documents` or `code` stripped. Duplicate descriptive titles across projects automatically receive a project suffix instead of overwriting each other.
- Multi-entry files in Hermes and OpenClaw are split on standalone `§` delimiter lines if present, otherwise on `##` headings, or kept as a single entry if neither exists. Titled sections keep their heading; untitled or duplicate sections receive a content-hash suffix so inserting or removing one entry does not shift identifiers of other entries. Formats were verified against Hermes 0.19.0 and OpenClaw 2026.6.35. OpenClaw's `USER.md` starts as a generated template—skip it if unfilled.
- Titles and disclosure cues come from frontmatter descriptions. Imported memories default to non-pinned; enable pinning in the web console for items that should always load at startup.
- **Idempotent re-runs**: Matches existing memories by exact title. Identical entries are skipped; differing entries are also skipped by default (in case they were edited in Kioku) unless `--overwrite` is passed with optimistic version checks.
- Skipped items list their reason: body exceeding 100,000 characters, empty content, unterminated frontmatter, or exact duplicates within the same batch.
- Reads regular text files only: symlinks are never followed (preventing reads outside memory directories), and binary or oversized files are skipped.
- If connectivity fails mid-import, stops immediately and reports how many items succeeded and remain; re-running resumes safely.
- Non-TTY runs require `--yes` to write. Pass `--path` for non-default directories.
- Reads server URL and access key from environment variables (pre-configured inside Claude Code sessions), or pass `--platform <platform>` (`claude-code`, `codex`, `gemini`, `agy`, `opencode`, `pi`, `omp`, `hermes`, `openclaw`, `dsh`, `zcode`) to use the credentials written by `kioku setup`.
- Instruction files (`AGENTS.md`, `CLAUDE.md`) are not memories and are not imported. Codex built-in Memories reside in an undocumented internal database and cannot be imported.

After importing, run `kioku setup <platform>` to disable the platform's built-in memory so both systems do not continue recording separately.

## Operating Systems

All platforms have been tested end-to-end with real models on macOS and Linux. On Windows, unit suites and CI end-to-end installation/injection/reporting/tool checks run against real platform binaries (pi, Codex, OpenClaw, Hermes, DeepSeek Harness with mock models); the interactive TUI has not been visually verified on Windows:

- Config files live in `%USERPROFILE%\.config\kioku\` (override with `KIOKU_CONFIG_DIR`). Windows does not use POSIX `0600` mode bits; files rely on user profile ACLs.
- npm-installed binaries are `.cmd` shims: `kioku setup openclaw` and `kioku run -- npm ...` invoke them through `cmd.exe` with shell metacharacters (`&`, `|`, `%`) escaped safely.
- Signal forwarding in `kioku run` (Ctrl-C, SIGTERM) has only been verified on macOS and Linux.

## Server URL & Access Key

`kioku doctor <platform>` reads the configuration written by `kioku setup` / `kioku login` for any of the 11 supported platforms. `kioku run` also supports `--platform <platform>` (or `KIOKU_PLATFORM`) and falls back automatically to the default/active-session/single locally configured profile under `~/.config/kioku/<platform>.json` when `KIOKU_SERVER_URL` and `KIOKU_API_KEY` are not explicitly set. When environment variables are used:

- `KIOKU_SERVER_URL`: for example `https://kioku.example.com`, without `/v1`
- `KIOKU_API_KEY`: access key issued under **Settings › Clients & Keys** in the Kioku web console, or `KIOKU_API_KEY_FILE` pointing to a file containing only the key

Inside Claude Code, the plugin populates these automatically at session start (or `kioku setup claude-code` writes `~/.config/kioku/claude-code.json` when `--server-url` or those env vars are provided). Running `kioku setup claude-code` solely to toggle local settings does not require credentials.
