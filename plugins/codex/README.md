# Kioku Plugin for Codex

Injects Kioku boot context at session start: pinned memories for the active scope, recent session summaries, recently updated memories, and project-relevant recall. Injects recall candidates on each prompt and reports completed turns to Kioku for batched session summaries. Kioku MCP tools (`kioku_*`, returned according to access key permissions, up to 11 with full permissions for reading/writing memories, inspecting version history via `kioku_history`, and listing/saving/revealing managed credentials) are configured in Codex by `kioku setup codex`.

The plugin is a thin forwarder—prompts and output formats are controlled by the Kioku server, so server upgrades take effect without reinstalling the plugin.

## Installation

Requires Node.js 18 or later in `PATH` and Codex CLI 0.167 or later (earlier versions have not been verified).

Issue an access key for `codex` in the Kioku web console under **Settings › Clients & Keys** (or skip this step and use browser authorization below), then run:

```bash
# 1. Save server URL & access key, register the Kioku MCP server in Codex, and disable built-in Memories
npx @kioku-memory/cli setup codex --server-url https://kioku.example.com

# 2. Add this repository as a marketplace and install the plugin
codex plugin marketplace add lonelyman0108/kioku-plugins
codex plugin add kioku@kioku
```

3. Launch `codex` and trust the three Kioku hooks in `/hooks`. Codex does not execute untrusted hooks; re-trust them if hook definitions change after an update.

Step 1 prompts for the access key (hidden input; also accepted via `KIOKU_API_KEY` or stdin). Pressing Enter at the prompt starts browser authorization (or run `npx @kioku-memory/cli login codex --server-url <url>` directly): enter the verification code shown in the terminal on the web console confirmation page, choose environment, realms, and permissions, and approve. The access key is never passed on the command line. `setup` verifies connectivity before writing files; pass `--dry-run` to preview or `--no-check` to skip verification.

Verify the setup with `npx @kioku-memory/cli doctor codex` (checks URL, access key permissions, MCP entry, plugin installation, and whether built-in Memories are disabled; hook trust status in `/hooks` cannot be inspected externally).

## What setup changes

- `~/.config/kioku/codex.json` (mode `600`, directory `700`): stores the server URL and access key for lifecycle hooks (Codex plugins have no built-in user config fields). Override the directory with `KIOKU_CONFIG_DIR`.
- `~/.codex/config.toml` (respecting `CODEX_HOME`):
  - Adds `[mcp_servers.kioku]` and its headers. This section is managed by `kioku setup`; an existing manual entry is replaced and the previous URL is printed in the diff. As with other header-authenticated MCP servers in Codex, the key is stored in this file.
  - Changes `memories = true` under `[features]` to `false`. Codex Memories are off by default, and enabling both causes duplicate recording.
  - Leaves all other settings untouched and saves a one-time backup at `config.toml.kioku-backup` before the first edit.

Run `kioku setup codex --undo` to remove the MCP section and delete `codex.json` (built-in Memories are not re-enabled; remove the plugin separately with `codex plugin remove kioku@kioku`).

Re-run Step 1 whenever rotating the access key or changing the server URL.

## Differences from the Claude Code Plugin

- Codex's `Stop` hook supplies only the assistant's final reply and omits the user prompt. The plugin caches each prompt on `UserPromptSubmit` inside its data directory (mode `600`) and consumes/deletes it on `Stop`; stale files from crashed sessions are pruned after 24 hours on session start.
- Boot context exceeds Codex's default inline injection cap (~2,500 tokens), which otherwise writes context to a file and shows only the head and tail. The plugin raises `additionalContextLimit` in `hooks.json` to 12,000 tokens to accommodate the server's 9,500-character Codex budget.
- No bundled `kioku run`: Codex does not add plugin binaries to `PATH`. To use managed credentials (`<slug>` or `<slug>#<field>`) in Codex, install `@kioku-memory/cli` globally (`npm install -g @kioku-memory/cli`); inside Codex sessions `kioku run` automatically resolves `~/.config/kioku/codex.json` (via `CODEX_THREAD_ID`), or you can pass `--platform codex` or set `KIOKU_SERVER_URL` and `KIOKU_API_KEY`.
- Lifecycle hooks honor `KIOKU_LANG` / `~/.config/kioku/config.json` (`kioku lang`) / system locale (`en`, `zh-CN`, `zh-TW`) and forward `Accept-Language` to the Kioku server.

## Troubleshooting

Hook failures never block prompts or inject errors into the conversation; diagnostics are written to stderr prefixed with `Kioku`. Missing config, unreadable JSON, malformed access keys, or HTTP redirects emit an actionable notice once at session start; hooks never follow redirects.

If hooks do not fire, check `/hooks` first to confirm they are trusted, then run `kioku doctor codex`.
