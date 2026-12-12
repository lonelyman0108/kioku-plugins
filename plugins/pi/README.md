# Kioku Extension for pi

Injects Kioku boot context before the first prompt of a session: pinned memories for the active scope, recent session summaries, recently updated memories, and project-relevant recall. Injects recall candidates before every prompt, reports completed turns to Kioku for batched session summaries, and registers the Kioku MCP server providing `kioku_*` tools according to access key permissions (up to 11 with full permissions for reading/writing memories, inspecting version history via `kioku_history`, and listing/saving/revealing managed credentials).

The extension is a thin forwarder—prompts and formatting are controlled by the Kioku server, so server upgrades take effect without reinstalling.

## Installation

Requires pi 1.5 or later (earlier versions have not been verified; the package has been renamed from `@mariozechner/pi-coding-agent` to `@earendil-works/pi-coding-agent`).

Issue an access key for `pi` in the Kioku web console under **Settings › Clients & Keys** (or skip this step and use browser authorization below), then run:

```bash
# 1. Save server URL and access key
npx @kioku-memory/cli setup pi --server-url https://kioku.example.com

# 2. Install the extension
pi install git:github.com/lonelyman0108/kioku-plugins
```

Step 1 prompts for the access key (hidden input; also accepted via `KIOKU_API_KEY` or stdin). Pressing Enter starts browser authorization (or run `npx @kioku-memory/cli login pi --server-url <url>` directly): enter the terminal verification code in the web console confirmation page, choose environment, realms, and permissions, and approve. Connectivity is checked before writing `~/.config/kioku/pi.json` (mode `600`, configurable via `KIOKU_CONFIG_DIR`). Supports `--dry-run`, `--no-check`, and `--undo` (deletes `pi.json`).

Start a new session or run `/reload` inside pi. Verify with `npx @kioku-memory/cli doctor pi` (checks server URL, access key permissions, extension installation, and any conflicting `kioku` entry in `mcp.json`).

To rotate the access key or change the server URL, re-run Step 1 and run `/reload`. Update the extension with `pi update --extensions`.

## Differences from Other Platforms

- pi has no built-in long-term memory, so `setup` does not modify pi settings; instruction files such as `AGENTS.md` continue working normally.
- The MCP server (`kioku`) is registered dynamically at load time rather than written to `mcp.json`. If `mcp.json` defines a server with the same name, `mcp.json` takes precedence and `doctor` warns about it.
- Injected context is stored as a hidden session message (type `kioku`) that persists with the session; after compaction, boot context is injected again on the next prompt.
- A single user turn may span multiple internal segments (retries, post-compaction retries, queued prompts); assistant text across those segments is collected and reported once when pi settles (`agent_settled`). Thinking blocks and tool calls are excluded.
- No bundled `kioku run`: install `@kioku-memory/cli` globally (`npm install -g @kioku-memory/cli`); `kioku run` can read `~/.config/kioku/pi.json` via `--platform pi` (or automatically when `pi` is the default or only configured profile), or use `KIOKU_SERVER_URL` and `KIOKU_API_KEY` to resolve managed credentials (`<slug>` or `<slug>#<field>`).
- Lifecycle and MCP requests honor `KIOKU_LANG` / `~/.config/kioku/config.json` (`kioku lang`) / system locale (`en`, `zh-CN`, `zh-TW`) and forward `Accept-Language` to the Kioku server.

## Troubleshooting

Extension errors never block prompts or write errors into conversations; reasons are written to stderr prefixed with `Kioku`. Missing config, unreadable JSON, malformed access keys, or HTTP redirects display a one-time notice at session start (or write to stderr in headless mode); redirects are never followed.

Check `/mcp` inside pi to inspect the `kioku` server and its connection status.
