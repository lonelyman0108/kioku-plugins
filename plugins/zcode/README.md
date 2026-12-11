# Kioku Plugin for ZCode

Connects ZCode to Kioku long-term memory: injects startup boot context on session start, injects recall candidates on each prompt, submits completed turns to Kioku for session summaries, and provides `kioku_*` MCP tools according to access key permissions (up to 11 with full permissions: reading/writing memories, inspecting version history via `kioku_history`, and listing/saving/revealing managed credentials) via a built-in stdio MCP bridge.

## Setup

### Option 1: One-Command Setup (Recommended)

```bash
npx @kioku-memory/cli connect zcode --server-url https://kioku.example.com
```

Authorizes via browser, writes `~/.config/kioku/zcode.json`, registers the bundled plugin directory in the ZCode plugin marketplace, and enables `kioku@kioku` automatically.

### Option 2: Manual Installation

1. Configure server URL and access key:

```bash
npx @kioku-memory/cli login zcode --server-url https://kioku.example.com
```

(To configure an access key issued under **Settings › Clients & Keys** manually without browser authorization, run `npx @kioku-memory/cli setup zcode --server-url https://kioku.example.com`.)

2. Register and enable the plugin:

```bash
git clone https://github.com/lonelyman0108/kioku-plugins
zcode plugins marketplace add /path/to/kioku-plugins/plugins/zcode
zcode plugins install kioku@kioku
zcode plugins enable kioku@kioku
```

3. Verify the setup:

```bash
npx @kioku-memory/cli doctor zcode
```

## How It Works

- **Configuration**: Server URL and access key live in `~/.config/kioku/zcode.json` (owner-only permissions), never in the plugin manifest or command-line arguments.
- **Lifecycle hooks (`hooks/hooks.json`)**:
  - `SessionStart` (`startup|resume|clear`): fetches Kioku boot context and injects it via `hookSpecificOutput.additionalContext`.
  - `UserPromptSubmit`: runs hybrid recall for the current prompt and caches the user prompt for turn reporting.
  - `Stop`: submits the turn's prompt and assistant reply to `turn.end` for session summary extraction (uses `last_assistant_message` first, falling back to the trailing JSONL entry in `transcript_path`).
  - Any network or parse failure fails silently (exit code `0`, empty stdout) without interrupting normal chat.
- **MCP memory tools (`.mcp.json`)**: Declares the `kioku` stdio server, with `hooks/mcp-stdio.mjs` forwarding JSON-RPC 2.0 requests to Kioku's `/v1/mcp` Streamable HTTP endpoint (exposing `kioku_*` tools according to access key permissions; up to 11 with full permissions).
- **Managed credentials CLI (`kioku run`)**: Install `@kioku-memory/cli` globally (`npm install -g @kioku-memory/cli`); `kioku run` auto-detects ZCode (`ZCODE_SESSION_ID` / `ZCODE_PLUGIN_ROOT`) or accepts `--platform zcode`.
- **Internationalization**: Both lifecycle hooks and `hooks/mcp-stdio.mjs` honor `KIOKU_LANG` / `~/.config/kioku/config.json` (`kioku lang`) / system locale (`en`, `zh-CN`, `zh-TW`) and forward `Accept-Language` to the Kioku server.
