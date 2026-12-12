# Kioku Memory Provider for Hermes

Replaces Hermes's built-in long-term memory with Kioku: places Kioku startup boot context into the system prompt at session start (pinned memories, recent session summaries, project-relevant memories, and usage guidance), injects recall candidates before each turn, submits completed turns to Kioku for batched session summaries, and exposes `kioku_*` tools according to access key permissions (up to 11 with full permissions for reading/writing memories, inspecting version history via `kioku_history`, and listing/saving/revealing managed credentials).

The provider is a thin forwarder—prompts and formatting are controlled by the Kioku server, so server upgrades take effect without reinstalling. It uses only the Python standard library and requires zero external dependencies.

## Local Sessions Only

Activates exclusively on local entry points: CLI, TUI, GUI, ACP, and desktop (`cli`, `tui`, `gui`, `acp`, `desktop`). **All other entry points receive no injection, no reporting, and no tools**, including messaging gateways (Telegram, Slack, etc.), the Hermes API server, scheduled jobs, and any future unrecognized entry points: those entry points may serve group chats, external users, or remote callers, whereas Kioku tools operate with the full scope of the configured access key without per-caller isolation. Subagent and cron sessions may still recall memories without recording session summaries.

## Installation

Requires Hermes 0.19 or later (earlier versions have not been verified).

Issue an access key for `hermes` in the Kioku web console under **Settings › Clients & Keys** (or use browser authorization below without creating one manually), then run:

```bash
# 1. Save server URL & access key, select Kioku as memory provider, and disable built-in MEMORY.md / USER.md
npx @kioku-memory/cli setup hermes --server-url https://kioku.example.com

# 2. Install and enable the memory provider
hermes plugins install lonelyman0108/kioku-plugins/plugins/hermes --enable
```

Step 1 prompts for the access key (hidden input; also accepted via `KIOKU_API_KEY` or stdin). Pressing Enter starts browser authorization (or run `npx @kioku-memory/cli login hermes --server-url <url>` directly): enter the terminal verification code in the web console confirmation page, choose environment, realms, and permissions, and approve. Connectivity is checked before writing; pass `--dry-run` to preview changes.

Start a new session after installation. Check provider health with `hermes memory status` and inspect the full setup with `npx @kioku-memory/cli doctor hermes`.

To configure without `kioku`, select `kioku` in `hermes memory setup` and disable built-in memory manually: `hermes config set memory.memory_enabled false` and `hermes config set memory.user_profile_enabled false`.

## What setup changes

- `~/.hermes/.env` (respecting `HERMES_HOME`): sets `KIOKU_SERVER_URL` and `KIOKU_API_KEY` without modifying other lines. Because `.env` holds secrets, no backup file is created.
- Hermes config (applied via `hermes config set` and read back to verify, rather than editing YAML directly):
  - Sets `memory.provider` to `kioku`.
  - Sets `memory.memory_enabled` and `memory.user_profile_enabled` to `false` so built-in `MEMORY.md` and `USER.md` do not duplicate Kioku (existing files remain untouched on disk).
- If the `hermes` binary is missing, fails, or managed config overrides prevent changes, `.env` is still written and the three commands are printed for manual execution.
- Duplicate entries for the same variable in `.env` are consolidated to a single line (Hermes reads the last entry, so stale duplicates could shadow rotated keys).

Run `kioku setup hermes --undo` to remove those two `.env` entries; if `memory.provider` is still `kioku`, it switches back to the built-in provider and re-enables the two toggles (leaving another provider untouched if already switched). Remove the plugin separately with `hermes plugins remove kioku`.

To migrate existing built-in memories into Kioku, preview with `npx @kioku-memory/cli import --from hermes --platform hermes --dry-run`, then run without `--dry-run` to confirm.

## Differences from Other Platforms

- Tools are exposed directly by the memory provider rather than via MCP config, using the same `kioku_*` tool names (up to 11 with full permissions: `kioku_get`, `kioku_search`, `kioku_history`, `kioku_create`, `kioku_list_credentials`, etc.). The tool list is fetched once at provider registration and calls are forwarded to Kioku. Do **not** register a separate MCP server in Hermes, or messaging gateway sessions would gain tool access.
- Because Hermes registers tool ownership when loading the provider, if Kioku is unreachable at startup, `kioku_*` tools are unavailable for that run (logged once); boot context, recall, and turn reporting remain unaffected.
- Turn reports are dispatched sequentially on background threads so prompts are never blocked; shutdown waits for pending reports to finish.
- HTTP requests bypass environment proxy variables (`http_proxy`, etc.) so access keys are sent only to the configured Kioku origin. Deployments reachable only through an HTTP proxy are not supported by this provider.
- Per-turn recall runs synchronously before the model call (5-second timeout, bounded by Hermes's own timeout); trivial prompts ("ok", "continue", etc.) skip recall.
- Boot context is fetched once at session start and placed in the system prompt; if the session ID changes mid-run (`/resume`, `/new`), subsequent reports follow the new ID.
- No bundled `kioku run`: install `@kioku-memory/cli` globally (`npm install -g @kioku-memory/cli`) and set `KIOKU_SERVER_URL` and `KIOKU_API_KEY` to resolve managed credentials (`<slug>` or `<slug>#<field>`).
- Supports `en`, `zh-CN`, and `zh-TW` (honoring `KIOKU_LANG` / `KIOKU_LOCALE`, `~/.config/kioku/config.json` from `kioku lang`, and system locale) and forwards `Accept-Language` on all lifecycle and tool requests.

## Troubleshooting

Provider errors never block prompts or inject errors into the conversation; reasons are logged to `~/.hermes/logs/agent.log` prefixed with `Kioku` without exposing access keys. Missing or malformed settings show as unavailable with a reason in `hermes memory status`. Redirects are never followed.

## Development

```bash
cd plugins/hermes
uv run pytest          # Uses stubs in tests/stubs for Hermes base classes
uv run ruff check .
```

`kioku_bridge.py` holds the Hermes-independent logic (HTTP requests, session state); `i18n.py` handles trilingual localization (`en`, `zh-CN`, `zh-TW`) and locale detection; `__init__.py` wires Hermes callbacks into the bridge.
