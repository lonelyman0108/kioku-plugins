# Kioku Plugin for Antigravity (`agy`)

Connects Antigravity to Kioku long-term memory:

- `SessionStart`: injects startup boot context (`injectSteps.systemMessage`).
- `PreInvocation`: injects recall candidates on each new user prompt (deduplicating tool calls within the same turn).
- `Stop`: reads the final assistant reply from the conversation transcript and reports the turn to Kioku for session summaries.
- Automatically configures `mcpServers.kioku` (Streamable HTTP, exposing `kioku_*` MCP tools according to access key permissions—up to 11 with full permissions, including `kioku_history` and managed credential tools) in `~/.gemini/config/mcp_config.json`.
- For `kioku run`, install `@kioku-memory/cli` globally (`npm install -g @kioku-memory/cli`); `kioku run` auto-detects Antigravity (`ANTIGRAVITY_AGENT` / `AGY_SESSION_ID`) or accepts `--platform agy`.
- Lifecycle hooks honor `KIOKU_LANG` / `~/.config/kioku/config.json` (`kioku lang`) / system locale (`en`, `zh-CN`, `zh-TW`) and forward `Accept-Language` to the Kioku server.

## Installation & Setup

Issue an access key for `Antigravity` (`agy`) in the Kioku web console under **Settings › Clients & Keys** (or skip this step and use browser authorization below), then run:

```bash
# 1. Configure server URL, access key, and global mcp_config.json
npx @kioku-memory/cli setup agy --server-url https://kioku.example.com

# 2. Copy (or symlink) the plugin into the Antigravity plugins directory
git clone https://github.com/lonelyman0108/kioku-plugins
mkdir -p ~/.gemini/config/plugins
cp -r kioku-plugins/plugins/agy ~/.gemini/config/plugins/kioku
```

You can also install per-workspace under `<workspace>/.agents/plugins/kioku/`, or configure via browser authorization:

```bash
npx @kioku-memory/cli login agy --server-url https://kioku.example.com
```

Verify the configuration:

```bash
npx @kioku-memory/cli doctor agy
```
