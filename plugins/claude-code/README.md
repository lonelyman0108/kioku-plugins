# Kioku Plugin for Claude Code

Injects Kioku boot context at session start: pinned memories for the active scope, recent session summaries, recently updated memories, and project-relevant recall. Injects recall candidates on every prompt, reports each completed turn to Kioku for batched session summaries, exposes `kioku_*` MCP tools according to access key permissions (up to 11 with full permissions: reading/writing memories, inspecting version history via `kioku_history`, and listing/saving/revealing managed credentials), and provides [`kioku run`](#kioku-run) to inject managed credentials via environment variables without exposing plaintext in transcripts or to the model.

The plugin is a thin forwarder—prompts and formatting are controlled by the Kioku server, so server upgrades take effect immediately without reinstalling the plugin.

## Installation

Hooks and the bundled `kioku` command run on Node.js and require Node 18 or later in `PATH` (`node -v`). Native Claude Code installers do not bundle Node.js, so install it separately if needed.

```text
/plugin install kioku --marketplace lonelyman0108/kioku-plugins
```

Older Claude Code versions require two steps: `/plugin marketplace add lonelyman0108/kioku-plugins`, then `/plugin install kioku@kioku`.

When enabling the plugin, fill in two fields (editable later in `/plugin`)—**or leave them blank and run `kioku connect claude-code` / `kioku login claude-code` to write `~/.config/kioku/claude-code.json` automatically**:

- **Kioku Server URL**: for example `https://kioku.example.com`, without `/v1` or a trailing slash.
- **Access Key**: issued for `claudecode` in the Kioku web console under **Settings › Clients & Keys**. Keys entered in `/plugin` are stored in the OS credential store rather than `settings.json`.

When both fields in `/plugin` are left empty, lifecycle hooks, `mcp-stdio.mjs`, and the in-session `kioku` command automatically fall back to `~/.config/kioku/claude-code.json` (written with owner-only permissions by `kioku connect` / `login` / `setup`). Explicit values set in `/plugin` take precedence.

To let the agent use managed credentials (`kioku_list_credentials` to discover slugs, `kioku_save_credential` to save, `kioku run` to inject environment variables), enable **Allow credential injection** when issuing the access key and configure allowed realms as needed. Plaintext reads via `kioku_reveal_credential` remain disabled unless **Allow reading credential plaintext** is also explicitly enabled.

Session summaries require a configured chat model on the Kioku server and a writable access key; otherwise turns are not retained on the server.

## Disable Built-In Auto Memory

Claude Code's built-in auto memory will record duplicate facts alongside Kioku if left enabled. Because plugins cannot modify user settings directly, run once:

```bash
kioku setup claude-code
```

This sets `autoMemoryEnabled` to `false` in `~/.claude/settings.json` without modifying other settings, backing up the original file to `settings.json.kioku-backup` before the first edit. Use `--dry-run` to preview changes and `--undo` to revert. Existing local memory files are not deleted; changes take effect in new sessions.

To migrate existing auto memory entries into Kioku, preview with `kioku import --from claude-code --dry-run` and remove `--dry-run` to confirm (local files stay untouched, and re-runs are idempotent).

After setup, run `kioku doctor` to verify server connectivity, access key validity and permissions, plugin status, and whether auto memory is disabled.

## Updating

Update the marketplace and plugin inside `/plugin`, then start a new session (`kioku` and its environment variables are provisioned at session start). Existing server URL and access key settings are preserved. If an older access key lacks credential permission, enable **Allow credential injection** on the key in **Settings › Clients & Keys** (or issue a new key and update it in `/plugin` / re-run `kioku login claude-code`).

## `kioku run`

While the plugin is active, the `kioku` command is available in Claude Code's Bash tool (`bin/` is added to `PATH`). `kioku run` resolves credentials from Kioku into environment variables for the target command so only variable names appear in command lines, transcripts, and model context:

```bash
kioku run -e PGPASSWORD=pg-main#password -- psql -h db.example.com -U app
kioku run -e TOKEN=github-token --purpose 'Check issues' -- sh -c 'curl -H "Authorization: Bearer $TOKEN" https://api.example.com/issues'
```

- `-e VAR=<slug>[#<field>]` may be repeated (up to 32 unique references per call): use `<slug>#<field>` to resolve a specific named field from a composite credential (strict lookup—returns `404` if the field is missing and never falls back to the primary value, while remaining compatible with legacy `<slug>-<field>` records), or bare `<slug>` for single-value credentials and the credential's default primary field (`primary_field`). All values are resolved in a single atomic request, and multiple variables pointing to the same reference are fetched once. If any credential fails to resolve, the command is not launched; Kioku's reason is printed to stderr and `kioku run` exits with code `2`. Expired credentials still pass their value to the command while printing a warning to stderr. Pass `--purpose` (up to 200 characters) to record why the credential was accessed (quote values containing spaces).
- Hooks, `mcp-stdio.mjs`, and `kioku run` support `en`, `zh-CN`, and `zh-TW` (honoring `--lang` / `--locale` on `kioku`, `KIOKU_LANG` / `KIOKU_LOCALE`, `~/.config/kioku/config.json` from `kioku lang`, and system locale) and forward `Accept-Language` to the Kioku server.
- Commands execute directly without a shell, inheriting stdin and returning the child's exit code. If the child terminates via a signal, `kioku` flushes output and terminates itself with the same signal so outer shells stop cleanly (e.g., Ctrl-C in a loop). Core-dumping signals (`SIGSEGV`, `SIGQUIT`, etc.) are not re-raised and instead exit with `128 + signal`. To expand variables in arguments or use pipes/redirections, wrap the command in `sh -c '...'` with single quotes so the outer shell does not expand `$VAR` prematurely.
- **Signals**: When attached to a TTY (stdin, stdout, or stderr), Ctrl-C is already delivered to the foreground process group, so `kioku` catches `SIGINT` without forwarding a duplicate signal and waits for the child to exit. Without a TTY (such as Claude Code's Bash tool), `SIGINT` is forwarded like `SIGTERM` and `SIGHUP`. If a signal arrives after the child exits while output is still flushing, `kioku` finishes flushing before exiting (a second signal exits immediately). Known limitation: sending `SIGINT` directly to `kioku` in a TTY does not forward it to the child; process-group `SIGTERM`/`SIGHUP` (and non-TTY `SIGINT`) may be delivered twice.
- `KIOKU_API_KEY` and `KIOKU_API_KEY_FILE` are stripped from the child environment to avoid accidental leakage via `env`. Note that this is not an OS security boundary: local processes running under the same user can still read local files.
- HTTP redirects are never followed (access keys are only sent to the configured origin); errors instruct updating the server URL to the redirect target.
- Run `kioku run --help` for full usage.

**Redaction limits**: Exact occurrences of resolved values in stdout and stderr are replaced with `***`, including values split across stream chunks. This prevents accidental leakage only and is not a security boundary: encoded, split, or case-transformed output is not detected. Values shorter than 4 characters are not redacted (to avoid excessive false positives), with a warning printed to stderr naming the variable. Because output passes through the redactor, child stdout/stderr are pipes rather than a TTY, so some programs disable color or progress bars; trailing chunks matching a secret prefix are buffered until the next chunk or EOF.

**Where the URL and access key come from**: On session start, the hook writes the access key into a mode-`600` per-session file (`api-key.<session_id>`) inside the plugin data directory and exports `KIOKU_SERVER_URL` and `KIOKU_API_KEY_FILE` for subsequent Bash commands. Keeping the raw key out of environment variables prevents `env` from printing it accidentally, though same-user processes can still read the file. The file is removed on session end so lingering background jobs cannot fetch new credentials afterwards. Orphaned files (e.g., after a crash) unused for more than 30 days are cleaned up on future session starts (`kioku run` refreshes mtime on read; resume/compaction hooks rewrite the file).

This relies on Claude Code's `CLAUDE_ENV_FILE` in `SessionStart`. If unavailable or unreadable, `kioku run` falls back to `KIOKU_API_KEY` or `~/.config/kioku/claude-code.json` (and other configured local profiles when unambiguous); if none are configured, it exits with an error explaining how to configure `KIOKU_SERVER_URL` and `KIOKU_API_KEY` manually (also used when running `bin/kioku` outside Claude Code).

## Migrating from Lore

Import your Lore JSON export in the Kioku web console under **Settings › Backup & Migration** (two-step preview and import), confirm your memories and pinned items look right, and then disable the Lore plugin so both plugins do not inject boot context simultaneously.

## Troubleshooting

Hook failures never block prompts or inject errors into the conversation. Diagnostics are written to stderr and visible with `claude --debug` (lines prefixed with `Kioku`). Missing config, malformed access keys, or HTTP redirects emit a notice once on session start; hooks never follow redirects.

Unlike hooks, `kioku run` is invoked explicitly and reports errors to stderr. If it reports missing configuration or an unreadable key file, start a new session first; if the issue persists, check `claude --debug` for the `Kioku` line indicating why the `kioku` command configuration was not written (such as a missing `CLAUDE_ENV_FILE`).

On macOS 15+, if a valid LAN URL fails with `EHOSTUNREACH`, the host app (Terminal, editor, or Claude Code's parent terminal) likely lacks Local Network permission. Enable it in **System Settings › Privacy & Security › Local Network** and retry.
