# Kioku Memory Plugin for OpenClaw

Fills OpenClaw's memory slot with Kioku long-term memory: prepends boot context (pinned memories, recent session summaries, project-relevant memories, and usage guidance) to the system prompt on each turn, prepends recall candidates to the user turn, submits completed turns to Kioku for batched session summaries, and registers `kioku_*` tools according to access key permissions (up to 11 with full permissions for reading/writing memories, inspecting version history via `kioku_history`, and listing/saving/revealing managed credentials).

The plugin is a thin forwarder—prompts and formatting are controlled by the Kioku server, so server upgrades take effect without reinstalling.

## Local Entry Points Only

Activates exclusively on OpenClaw's own local entry points: `openclaw agent` (local or via gateway) and authenticated gateway HTTP API calls (both verified end-to-end; TUI and control surfaces share the same internal channel). Messages from external channels such as Telegram or Discord—as well as heartbeats, scheduled cron runs, and subagent runs—receive no injection, no reporting, and no tools. Any unrecognized channel is denied by default.

Rationale: external channels may contain messages from other people, whereas the access key grants access to the owner's memories.

Claiming the memory slot disables OpenClaw's built-in memory tools (`memory_search`, etc.) across all sessions, so external-channel sessions will not have long-term memory. If your primary OpenClaw workflow runs on external channels, hold off on installing this plugin.

## Installation

Requires Node.js 22 or later and OpenClaw 2026.6.35 or later (verified on 2026.6.35 and 2026.11.3; earlier versions have not been verified).

Issue an access key for OpenClaw in the Kioku web console under **Settings › Clients & Keys** (or skip this step and use browser authorization below), then run:

```bash
# 1. Save server URL & access key and grant conversation access
npx @kioku-memory/cli setup openclaw --server-url https://kioku.example.com

# 2. Install the plugin (automatically selects the kioku memory slot)
openclaw plugins install npm:@kioku-memory/openclaw

# 3. Restart the gateway
openclaw gateway restart
```

Newer OpenClaw versions (such as 2026.11.3) require explicit capability consent for third-party plugins: if Step 2 reports `requires capability consent`, review the declared capabilities (memory slot, conversation turns, tools) and re-run with `--accept-capabilities`.

Step 1 prompts for the access key (hidden input; also accepted via `KIOKU_API_KEY` or stdin). Pressing Enter starts browser authorization (or run `npx @kioku-memory/cli login openclaw --server-url <url>` directly): enter the terminal verification code in the web console confirmation page, choose environment, realms, and permissions, and approve.

Verify the setup with `npx @kioku-memory/cli doctor openclaw` (checks server URL, access key permissions, plugin installation, active memory slot, and conversation access permission).

To rotate the access key or change the server URL, re-run Step 1; a running gateway picks up the updated config within one minute without restarting. Update the plugin with `openclaw plugins update kioku`.

## What setup changes

- `~/.config/kioku/openclaw.json` (mode `600`, directory configurable via `KIOKU_CONFIG_DIR`): stores the server URL and access key outside OpenClaw's config and command arguments. Alongside it, `openclaw-tools.json` caches the MCP tool list for synchronous registration and refreshes from Kioku hourly.
- Updates two OpenClaw settings via `openclaw config set` and reads them back to verify:
  - `plugins.entries.kioku.hooks.allowConversationAccess = true`: required for third-party plugins to inspect turn input/output for recall and session summaries.
  - `plugins.slots.memory = "kioku"`: selected automatically on install; `setup` restores it only if replaced by another plugin.

Supports `--dry-run` and `--no-check`. `--undo` deletes both local files, removes the conversation access setting, and resets the memory slot back to `memory-core` if still set to `kioku`; uninstall the plugin separately with `openclaw plugins uninstall kioku`.

If `openclaw` is absent or its config update fails, `openclaw.json` is still written and the manual commands are printed. If `openclaw plugins inspect` fails, the plugin is reported as unknown rather than uninstalled so `--undo` does not drop config while leaving the slot active.

## Workspace Memory Files

OpenClaw injects workspace `MEMORY.md` (when non-empty) and `USER.md` directly into prompts outside the memory slot. To keep long-term memory exclusively in Kioku:

```bash
npx @kioku-memory/cli import --from openclaw --platform openclaw --dry-run
```

Review the plan, re-run without `--dry-run`, and clear `MEMORY.md` manually. Dated notes under `memory/` are not auto-injected and are optional to migrate. Pass `--path` if your workspace is not at `~/.openclaw/workspace`.

## Differences from Other Platforms

- Boot context is not persisted in session history: OpenClaw rebuilds the system prompt every turn, so the plugin caches boot context per session, injects it on each turn, and refreshes hourly (and on the first turn after a gateway restart).
- Tools are registered natively on OpenClaw and proxied to Kioku's MCP endpoint (no separate MCP config needed). Newer OpenClaw versions (2026.11.3+) place plugin tools behind `tool_search`; Kioku's boot guidance lists exact tool names (`kioku_get`, `kioku_history`, etc.) so the model discovers them reliably. Because the full set of 11 tool names (`kioku_boot`, `kioku_search`, `kioku_get`, `kioku_history`, `kioku_browse`, `kioku_create`, `kioku_update`, `kioku_delete`, `kioku_list_credentials`, `kioku_save_credential`, `kioku_reveal_credential`) is declared in `openclaw.plugin.json` while the server filters returned tools by access key permissions, new server tools require a plugin update.
- Tool execution is permitted only during user-initiated local turns: if a heartbeat runs on the same session, tools remain visible in schema cache but calls are rejected.
- Turn reporting captures user input (including queued messages) and completed assistant text; thinking blocks, tool calls, and errored or aborted runs are excluded.
- No bundled `kioku run`: install `@kioku-memory/cli` globally (`npm install -g @kioku-memory/cli`); `kioku run` can read `~/.config/kioku/openclaw.json` via `--platform openclaw` (or automatically when `openclaw` is the default or only configured profile), or use `KIOKU_SERVER_URL` and `KIOKU_API_KEY` to resolve managed credentials (`<slug>` or `<slug>#<field>`).
- Lifecycle and tool requests honor `KIOKU_LANG` / `~/.config/kioku/config.json` (`kioku lang`) / system locale (`en`, `zh-CN`, `zh-TW`) and forward `Accept-Language` to the Kioku server.

## Troubleshooting

Plugin failures never block a turn or write errors into conversations; reasons are logged to the gateway log prefixed with `Kioku` (deduplicated per reason). Unconfigured state, unreadable config, and HTTP redirects emit actionable log messages; redirects are never followed. After a boot/recall failure, pre-turn requests back off for one minute to avoid stalling turns when the server is unreachable.

Run `openclaw plugins inspect kioku` to check plugin status, registered hooks, and declared tools. If the plugin is installed but inactive, restart the gateway.
