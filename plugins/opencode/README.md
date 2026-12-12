# Kioku Plugin for OpenCode

Connects OpenCode to Kioku long-term memory:

- Injects startup boot context via `experimental.chat.system.transform` (and re-injects after context compaction).
- Injects per-turn recall candidates via `chat.message` when a user submits a message.
- Submits the completed turn to Kioku for session summaries on `session.idle`.
- Automatically registers the remote `mcp.kioku` MCP server (exposing `kioku_*` MCP tools according to access key permissions—up to 11 with full permissions, including `kioku_history` and managed credential tools) inside the plugin's `config` hook while keeping the access key strictly inside `~/.config/kioku/opencode.json` (mode `600`).
- Injects the plugin's bundled `bin/` into `PATH` alongside `KIOKU_SERVER_URL` and `KIOKU_PLATFORM=opencode` via the `shell.env` hook so `kioku run` works out of the box inside OpenCode shell commands without exposing raw access keys in shell environment variables.
- Lifecycle hooks and MCP requests honor `KIOKU_LANG` / `~/.config/kioku/config.json` (`kioku lang`) / system locale (`en`, `zh-CN`, `zh-TW`) and forward `Accept-Language` to the Kioku server.

## Installation & Setup

Issue an access key for `OpenCode` (`opencode`) in the Kioku web console under **Settings › Clients & Keys** (or skip this step and use browser authorization below), then run:

```bash
npx @kioku-memory/cli setup opencode --server-url https://kioku.example.com
```

Or configure via browser authorization:

```bash
npx @kioku-memory/cli login opencode --server-url https://kioku.example.com
```

`setup opencode` performs two actions:

1. Writes the server URL and access key to `~/.config/kioku/opencode.json` (mode `600`).
2. Adds `@kioku-memory/plugin-opencode` to the `plugin` array in `~/.config/opencode/opencode.json` (backing up the original file to `opencode.json.kioku-backup`).

Verify the configuration:

```bash
npx @kioku-memory/cli doctor opencode
```
