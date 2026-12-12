# Kioku Extension for Oh My Pi (`omp`)

Injects Kioku boot context before the first prompt of a main session: pinned memories for the active scope, recent session summaries, recently updated memories, and project-relevant recall. Injects recall candidates before every prompt, reports completed main-session turns to Kioku for batched session summaries, and bridges Kioku MCP tools natively through `pi.registerTool`.

The extension is a thin forwarder—prompts, formatting, and tool schemas are controlled by the Kioku server, so server upgrades take effect without reinstalling.

## Installation

Requires Oh My Pi (`omp`) 19.x or later and a Kioku server that supports the `omp` runtime family.

Run the CLI onboarding command (or pass `--server-url` directly):

```bash
npx @kioku-memory/cli connect omp --server-url https://kioku.example.com
```

This authenticates with Kioku (browser authorization), writes `~/.config/kioku/omp.json` (mode `600`, configurable via `KIOKU_CONFIG_DIR`), pre-warms the local tool schema cache (`omp-tools.json`), and installs the managed extension bundle into `$(omp config path)/extensions/kioku/` (default `~/.omp/agent/extensions/kioku/`). To update only the server URL or access key manually without reinstalling the bundle, run `npx @kioku-memory/cli setup omp --server-url https://kioku.example.com`.

Start a new `omp` session or run `/reload`. Verify with:

```bash
npx @kioku-memory/cli doctor omp
```

To rotate the access key or change the server URL, re-run `setup omp` and run `/reload`. Upgrade the managed bundle via `npx @kioku-memory/cli upgrade`.

## Differences from Other Platforms

- **No secrets in host config**: the server URL and access key stay in `~/.config/kioku/omp.json` (`0600`) and are never written into `~/.omp/agent/mcp.json` or `config.yml`.
- **Native tool exposure & approval tiers**: Kioku tools are registered through `pi.registerTool` using the local schema cache on startup and refreshed asynchronously after `session_start`.
  - Top-level (`loadMode: 'essential'`): `kioku_search`, `kioku_get`, `kioku_create`, `kioku_update`.
  - Discoverable bash subcommands (`loadMode: 'discoverable'`, using the server's localized description first line as summary): `kioku_boot`, `kioku_browse`, `kioku_history`, `kioku_delete`, `kioku_list_credentials`, `kioku_save_credential`, `kioku_reveal_credential`.
  - Approval tiers: read-only tools declare `approval: 'read'`; write and sensitive tools (`kioku_create`, `kioku_update`, `kioku_delete`, `kioku_save_credential`, `kioku_reveal_credential`) declare `approval: 'write'`.
- **Subagent isolation**: `omp` rebinds extensions into subagents (`task`, eval agents, `/tan` clones). Subagents skip boot/recall injection and `turn.end` reporting, share the in-flight tool list refresh request with the parent, and hide write and sensitive tools (`kioku_create`, `kioku_update`, `kioku_delete`, `kioku_save_credential`, `kioku_reveal_credential`) via `pi.setActiveTools`.
- **Session lifecycle**: injected context is stored as a hidden session message (`customType: 'kioku'`, `display: false`). Boot context is re-injected after `/new`, `/resume`, `/fork`, `/clear`, `/branch`, `/tree`, and compaction. `/loop` iterations skip `turn.end` reporting so automated loops do not flood the turn buffer.
- **Built-in memory coexistence**: `omp`'s built-in `memory.backend` is `off` by default. Leave it `off` when using Kioku to avoid duplicate memory injection.
- **Credentials (`kioku run`)**: the extension does not intercept or rewrite `bash` commands. Install `@kioku-memory/cli` globally (`npm install -g @kioku-memory/cli`) and invoke `kioku run -e VAR=<slug>[#<field>] -- <cmd>` explicitly when managed credentials are needed.
- **Locale forwarding**: lifecycle and tool requests honor `KIOKU_LANG` / `~/.config/kioku/config.json` (`kioku lang`) / system locale (`en`, `zh-CN`, `zh-TW`) and send `Accept-Language`.

## Troubleshooting

- Extension errors never block prompts or inject errors into the conversation; reasons are shown once via `ctx.ui.notify` in TUI mode or written to stderr in headless mode. HTTP redirects are never followed.
- If `PI_CODING_AGENT_DIR` is shared with upstream `pi`, the extension checks for `omp`'s `ctx.agent` context and stays inert under upstream `pi`.
- If both a managed directory and another copy are loaded in the same process, a runtime singleton guard prevents double injection and duplicate tool registration.
- Check `/extensions` inside `omp` to confirm `kioku` is loaded and enabled.
