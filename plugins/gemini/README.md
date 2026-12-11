# Kioku Extension for Gemini CLI

Connects Gemini CLI to Kioku long-term memory:

- `SessionStart`: injects startup boot context.
- `BeforeAgent`: injects recall candidates for the current prompt.
- `AfterAgent`: submits the completed turn to Kioku for session summaries.
- Automatically configures `mcpServers.kioku` (`httpUrl`, exposing `kioku_*` MCP tools according to access key permissions—up to 11 with full permissions, including `kioku_history` and managed credential tools) in `~/.gemini/settings.json` and adds the built-in `save_memory` tool to `excludeTools`.
- For `kioku run`, install `@kioku-memory/cli` globally (`npm install -g @kioku-memory/cli`); `kioku run` auto-detects Gemini CLI (`GEMINI_CLI`) or accepts `--platform gemini`.
- Lifecycle hooks honor `KIOKU_LANG` / `~/.config/kioku/config.json` (`kioku lang`) / system locale (`en`, `zh-CN`, `zh-TW`) and forward `Accept-Language` to the Kioku server.

## Installation & Setup

Issue an access key for `Gemini CLI` (`gemini`) in the Kioku web console under **Settings › Clients & Keys** (or skip this step and use browser authorization below), then run:

```bash
# 1. Configure server URL, access key, MCP server, and disable built-in save_memory
npx @kioku-memory/cli setup gemini --server-url https://kioku.example.com

# 2. Link this extension to enable lifecycle hooks
git clone https://github.com/lonelyman0108/kioku-plugins
gemini extensions link kioku-plugins/plugins/gemini
```

Or configure via browser authorization:

```bash
npx @kioku-memory/cli login gemini --server-url https://kioku.example.com
```

Verify the configuration:

```bash
npx @kioku-memory/cli doctor gemini
```
