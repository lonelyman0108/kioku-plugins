# Kioku Plugin for DeepSeek Harness (`dsh`)

Injects Kioku boot context on the first prompt of a session: pinned memories for the active scope, recent session summaries, recently updated memories, and project-relevant recall. Injects recall candidates on each prompt, reports completed turns to Kioku for batched session summaries, and attaches an MCP client via the same Cordis patch to expose Kioku MCP tools according to access key permissions (up to 11 with full permissions for memories, version history, and managed credentials, such as `mcp__kioku__kioku_get` and `mcp__kioku__kioku_history`).

The plugin is a thin forwarder—prompts and output formats are controlled by the Kioku server, so server upgrades take effect without reinstalling.

## Installation

Requires DeepSeek Harness (`dsh`) 0.2.2 or later (earlier versions have not been verified; `dsh` is still in preview and interfaces may evolve) and a Kioku server supporting the `dsh` runtime.

Issue an access key for `dsh` in the Kioku web console under **Settings › Clients & Keys** (or skip this step and use browser authorization below), then run:

```bash
# 1. Save server URL and access key
npx @kioku-memory/cli setup dsh --server-url https://kioku.example.com

# 2. Install the plugin into each target profile (e.g., web, tui)
dsh plugin --profile web add github:lonelyman0108/kioku-plugins
```

Step 1 prompts for the access key (hidden input; also accepted via `KIOKU_API_KEY` or stdin). Pressing Enter starts browser authorization (or run `npx @kioku-memory/cli login dsh --server-url <url>` directly). After verifying connectivity, it writes `~/.config/kioku/dsh.json` (mode `600`, configurable via `KIOKU_CONFIG_DIR`). Supports `--dry-run`, `--no-check`, and `--undo` (deletes `dsh.json`).

Restart `dsh` after installation. Run `npx @kioku-memory/cli doctor dsh` to check server URL, access key permissions, and which profiles have the plugin installed.

To rotate the access key or change the server URL, re-run Step 1: lifecycle injection and reporting pick up changes within one minute; MCP tools require restarting `dsh`. Uninstall with `dsh plugin --profile <profile> remove kioku-plugins`.

## Differences from Other Platforms

- `dsh` has no built-in long-term memory, so `setup` does not modify `dsh` settings; instruction files such as `AGENTS.md` continue working as usual.
- Plugins are installed per profile; profiles without the plugin do not receive long-term memory.
- Credentials are not written into profile configs: the patch's MCP definition reads `dsh.json` at startup and stays inactive when the file is absent.
- Injected context is stored as messages with source `kioku` inside the session history. Resuming a session does not duplicate boot context; boot context is re-injected on the next prompt after clearing or compaction.
- Reported turns include user messages (including messages queued mid-run) and assistant text replies; tool calls and tool outputs are excluded.
- Subagent sessions skip injection and reporting (user-forked sessions work normally); MCP tools remain available across agents in the same profile.
- No bundled `kioku run`: install `@kioku-memory/cli` globally (`npm install -g @kioku-memory/cli`); `kioku run` can read `~/.config/kioku/dsh.json` via `--platform dsh` (or automatically when `dsh` is the default or only configured profile), or use `KIOKU_SERVER_URL` and `KIOKU_API_KEY` to resolve managed credentials (`<slug>` or `<slug>#<field>`).
- Lifecycle requests honor `KIOKU_LANG` / `~/.config/kioku/config.json` (`kioku lang`) / system locale (`en`, `zh-CN`, `zh-TW`) and forward `Accept-Language` to the Kioku server.

## Troubleshooting

Plugin failures never block input or write errors into conversations; reasons are logged in `dsh` logs prefixed with `Kioku` (deduplicated per reason). After a boot/recall failure, pre-step requests back off for one minute; reporting maintains a separate one-minute backoff so an unreachable server never stalls every turn. Interrupted turns still report whatever was already produced. Redirects are never followed.

Run `dsh --profile <profile> --dump-config` to verify the resolved configuration: both `kioku` and `kioku-mcp` entries appear when installed correctly.
