// Shared CLI copy (English)

import type { commonMessages as zhCN } from '../zh-CN/common.ts'

export const commonMessages = {
  'common.listSeparator': ', ',
  'common.cancelled': 'Operation cancelled',
  'common.yes': 'Yes',
  'common.no': 'No',
  'common.none': 'None',
  'common.unknown': 'Unknown',
  'common.auto': 'Follow system',
  'common.locale.zh-CN': '简体中文',
  'common.locale.zh-TW': '繁體中文',
  'common.locale.en': 'English',
  'common.localeWithCode': '{name} ({code})',
  'common.errorPrefix': 'kioku: {message}',
  'common.subcommandErrorPrefix': 'kioku {name}: {message}',
  'common.unknownSubcommand': 'kioku: unknown subcommand {sub}',
  'common.invalidLocale': 'Unsupported language {value} (choices: auto, zh-CN, zh-TW, en)',
  'common.missingLangValue': '{flag} requires a language code (auto, zh-CN, zh-TW, en)',

  // index.ts
  'common.index.overview': `Usage: kioku <command> [args...]

Memory commands:
  search      Recall relevant memories with interactive detail view and --json
  get         Read a memory by short ID or title, with links
  ls          Browse memories grouped by topic, project, env, realm, runtime, or kind
  add         Create a memory (supports stdin pipe, editor, and scene tags)
  edit        Update memory metadata, content, or scene tags
  delete      Soft-delete a memory (alias: rm)
  boot        Preview pinned boot memories and recent session summaries

Client & connection management:
  status      Show server health and local client status (--check-update / --json)
  connect     Guided setup: browser authorization, config write, plugin install, MCP test
  disconnect  Remove config connection for one or more clients (--purge also removes plugin)
  uninstall   Uninstall plugins and Kioku configs for one or more clients (--all / --dry-run)
  upgrade     Check or upgrade installed plugins, sync config, refresh MCP cache (--check)
  migrate     Detect and migrate legacy plugin sources, caches, and revoked access keys
  doctor      Diagnose server URL, access key permissions, and client configs (--all / --json)
  clean       Detect and uninstall conflicting memory tools (Lore and common memory MCPs)

Automation, local server & credentials:
  login       Issue an access key via browser authorization and configure a single client
  setup       Disable native long-term memory and configure a client for Kioku
  install     Batch-configure multiple clients using environment variables (for scripts)
  import      Import local native memories from clients into Kioku
  local       Manage a local Kioku Docker Compose server (up / down / status / logs)
  open        Open the Kioku web console in the default browser
  cred        List, create, or update managed encrypted credentials (ls / set)
  run         Resolve credentials into environment variables for a child command
  lang        View or set the display language for CLI and plugins (zh-CN / zh-TW / en / auto)

Global flags: --lang / --locale to override display language, --version / -v for version, --help / -h for help.
Run kioku with no arguments in a terminal to open the interactive console.
Subcommand help: kioku <command> --help
`,

  // api.ts
  'common.api.notKioku': 'Does not look like Kioku (HTTP {status})',
  'common.api.unknownVersion': 'unknown version',
  'common.api.olderServer':
    'Server version is too old ({version}) for this CLI: upgrade the server or use an older CLI version',
  'common.api.newerServer':
    'Server API generation {generation} is newer than this CLI: upgrade CLI (npx @kioku-memory/cli@latest)',
  'common.api.unavailable':
    'Kioku database is temporarily unavailable: retry shortly or check the server logs',
  'common.api.databaseFailed':
    'Kioku database check failed (configuration, extensions, or master key issue): check the web console diagnostics or server logs',
  'common.api.httpStatus': 'Kioku returned HTTP {status}',
  'common.api.invalidResponse': 'Invalid response format from Kioku',

  // files.ts
  'common.files.readFailed': 'Failed to read {file} ({kind})',
  'common.files.notJsonObject': '{file} is not a JSON object; left untouched',
  'common.files.changedConcurrently':
    '{file} was modified by another process; skipped write, retry',
  'common.files.writeFailed': 'Failed to write {file} ({kind})',

  // target.ts
  'common.target.missingServerUrl': 'Server URL required: --server-url https://kioku.example.com',
  'common.target.missingApiKey': 'Access key required: set KIOKU_API_KEY or pass it via stdin',
  'common.target.keyValid': '✓ Access key valid: {name} ({prefix}), runtime {family}',
  'common.target.keyFamilyMismatch':
    '! Access key runtime is not {expectedFamily}; injected content will not match {platformName} format: create a dedicated access key for {platformName} in Settings -> Clients & Keys',

  // secret.ts
  'common.secret.subjectApiKey': 'Access key',
  'common.secret.inputTooLarge': '{subject} input exceeds size limit ({kib} KiB)',
  'common.secret.cancelled': 'Cancelled',
  'common.secret.inputInterrupted': 'Input interrupted before reading {subject}',
  'common.secret.readTerminalFailed': 'Failed to read {subject} from terminal',
  'common.secret.promptSaved': 'Access key (hidden; press Enter to keep saved): ',
  'common.secret.promptLogin': 'Access key (hidden; press Enter for browser authorization): ',
  'common.secret.promptPlain': 'Access key (hidden): ',

  // identity.ts
  'common.identity.platformOptionInvalid':
    'Invalid --platform value; supported platforms: {supported}',
  'common.identity.platformOptionInvalidWithConfigured':
    'Invalid --platform value; configured clients on this machine: {configured} (all supported platforms: {supported})',
  'common.identity.envPlatformInvalid':
    'Unrecognized KIOKU_PLATFORM value "{platform}"; supported platforms: {supported}',
  'common.identity.envPlatformInvalidWithConfigured':
    'Unrecognized KIOKU_PLATFORM value "{platform}"; configured clients on this machine: {configured} (all supported platforms: {supported})',
  'common.identity.platformNotConfigured':
    '{platform} is not configured: run kioku connect {platform} first',
  'common.identity.serverSetNoClient':
    'Server URL is set ({url}), but no client is connected: run kioku or kioku connect to authorize, or set KIOKU_API_KEY',
  'common.identity.notConfigured':
    'Kioku server and client are not configured: run kioku for setup, or run kioku connect / set KIOKU_SERVER_URL and KIOKU_API_KEY',
  'common.identity.multipleClients':
    'Multiple configured clients found ({clients}); specify one with --platform <platform>',
  'common.identity.selectPrompt': 'Choose a client identity',
  'common.identity.platformConfigMissing': 'Configuration for {platform} not found',

  // detection.ts
  'common.detection.surfaceCli': 'CLI',
  'common.detection.surfaceDesktop': 'Desktop',
  'common.detection.surfaceIde': 'IDE extension',
  'common.detection.surfaceSession': 'Current session',
  'common.detection.surfaceDesktopEmbedded': 'Desktop (bundled CLI)',
  'common.detection.surfaceIdeEmbedded': 'IDE extension (bundled CLI)',
  'common.detection.surfaceNoteDsh': 'isolated per profile',
  'common.detection.surfaceNoteShared': 'shared config',
  'common.detection.surfaceWithNote': '{labels} ({note})',

  // platforms.ts install guides
  'common.platforms.claudeCode.where':
    'in a Claude Code session (terminal / IDE extension / Desktop Code tab)',
  'common.platforms.claudeCode.after':
    'Server URL and access key are saved in ~/.config/kioku/claude-code.json (or configure via /plugin); start a new session to apply',
  'common.platforms.codex.after':
    'Open Codex, trust the three kioku hooks in /hooks (or Settings > Hooks on Desktop), then start a new session',
  'common.platforms.pi.after': 'Start a new pi session (or run /reload) to apply',
  'common.platforms.omp.after':
    'Start a new Oh My Pi session to apply (no plaintext key is written into omp config)',
  'common.platforms.hermes.after': 'Start a new Hermes session to apply',
  'common.platforms.openclaw.after': 'Takes effect after restarting the gateway',
  'common.platforms.dsh.after':
    'Replace <profile> with the target profile (desktop for Desktop; web, tui, etc. for CLI), then restart dsh',
  'common.platforms.opencode.after':
    'Ensure opencode.json includes @kioku-memory/plugin-opencode in plugin (written by kioku setup opencode), then start a new session',
  'common.platforms.gemini.after':
    'Restart Gemini CLI to apply (MCP and save_memory disablement are configured by kioku setup gemini)',
  'common.platforms.agy.after':
    'Start a new session to apply (MCP server is written to mcp_config.json by kioku setup agy)',
  'common.platforms.zcode.after':
    'Restart ZCode or start a new session to apply (MCP bridge is bundled with the plugin; URL and access key are saved locally)',

  // clean.ts
  'common.clean.usage': `Usage: kioku clean [platform] [--tool <tool>] [--dry-run] [-y|--yes]

Detect and uninstall memory tools that conflict with Kioku (Lore and common memory MCPs).
Only removes client-side configs or plugin mounts; never deletes server data directories.

  [platform]      {platforms}; scans all platforms if omitted
  --tool <tool>   Clean only a specific tool: {tools}
  --dry-run       List detected conflicts without modifying files
  -y, --yes       Clean without prompting (required in non-interactive shells)
`,
  'common.clean.missingTool': '--tool requires a tool name',
  'common.clean.unknownTool': 'Unknown tool {tool}; available: {tools}',
  'common.clean.unknownOption': 'Unknown option {arg}',
  'common.clean.tooManyPlatforms': 'At most one platform can be specified',
  'common.clean.unknownPlatform': 'Unknown platform {platform}; available: {platforms}',
  'common.clean.noneFoundPlatform': '{name}: no conflicting memory tools found',
  'common.clean.noneFoundAll': 'No conflicting memory tools found',
  'common.clean.foundHeader': 'Detected conflicts or suspected items:',
  'common.clean.dryRunDone': 'No changes made (--dry-run)',
  'common.clean.noneRemovable': 'No auto-removable items; handle the items above manually.',
  'common.clean.nonTtyRequiresYes':
    'Pass --yes when running non-interactively; preview first with --dry-run',
  'common.clean.confirmPrompt': 'Clean {count} conflicting item(s) above? [y/N] ',
  'common.clean.noChanges': 'No changes made',
  'common.clean.done': 'Cleanup complete; restart the affected client(s) to apply.',
  'common.clean.remainingWarnings': '{count} item(s) require manual cleanup as noted above.',

  // setup.ts
  'common.setup.usage': `Usage: kioku setup <platform> [--dry-run] [--undo] [--server-url <url>] [--no-check] [--remove-conflicts]

Hand off memory management to Kioku: disable native long-term memory and write server URL and access key ({setupPlatforms}).

  <platform>          {platforms}
  --dry-run           Preview planned changes without writing files
  --undo              Revert: re-enable native long-term memory and remove saved URL and access key
  --server-url <url>  Kioku server URL, e.g. https://kioku.example.com (or KIOKU_SERVER_URL)
  --no-check          Skip verifying URL and access key against Kioku
  --remove-conflicts  Uninstall conflicting memory tools (Lore and common memory MCPs) first

Access keys are never passed as CLI arguments: read from KIOKU_API_KEY or stdin, or prompted
hidden in a terminal (press Enter to use browser authorization like kioku login).
Running Claude Code without --server-url only disables native auto-memory.
Only Kioku-related settings are touched; original files are backed up once as <file>.kioku-backup.
Start a new session to apply. Existing local memory files are never deleted.
`,
  'common.setup.missingServerUrlValue': '--server-url requires a URL',
  'common.setup.needOnePlatform': 'Specify exactly one platform',
  'common.setup.pluginManagedConfig':
    '{name} stores server URL and access key in its own plugin settings; --server-url and --no-check are not used',
  'common.setup.unsupported': 'Platform {id} does not support automatic setup',

  // doctor.ts
  'common.doctor.usage': `Usage: kioku doctor [platform] [--all] [--json]

Verify Kioku server URL, access key permissions, and client setup (plugin enabled, native memory disabled).

  [platform]  {platforms}; auto-detects current session or checks all installed/configured clients if omitted
  --all       Check all supported clients
  --json      Output results as JSON (without access keys)

Items with issues start with ✗ and cause exit code 1.
`,
  'common.doctor.allConflictWithPlatform': '--all cannot be combined with a specific platform',
  'common.doctor.claudeNotConfigured':
    'Claude Code is not configured: run kioku login claude-code or kioku setup claude-code, or configure it in /plugin',
  'common.doctor.platformNotConfigured': '{name} is not configured: run kioku setup {id}',
  'common.doctor.envKeyNotConfigured':
    'Kioku access key or client is not configured: run kioku or kioku connect, or set KIOKU_API_KEY',
  'common.doctor.envNotConfigured':
    'Kioku server URL and client are not configured: run kioku for setup, or run kioku connect / set KIOKU_SERVER_URL and KIOKU_API_KEY',
  'common.doctor.address': 'Server URL {url}',
  'common.doctor.addressWithFile': 'Server URL {url} ({file})',
  'common.doctor.keyValid': 'Access key valid: {name} ({prefix}), runtime {family}',
  'common.doctor.serverBuild': 'Server build: {build}',
  'common.doctor.serverLocale': 'Server language: {locale}',
  'common.doctor.account': 'Account: {account}',
  'common.doctor.writePermission': 'Write access: {value}',
  'common.doctor.writable': 'Read/write',
  'common.doctor.readonly': 'Read-only',
  'common.doctor.credPermission': 'Credentials: {value}',
  'common.doctor.credInjectOnly': 'Inject only',
  'common.doctor.credReveal': 'Inject & read plaintext',
  'common.doctor.credInstanceDisabled': 'Disabled on server',
  'common.doctor.denied': 'Disabled',
  'common.doctor.defaultEnvs': 'Default envs: {envs}',
  'common.doctor.realmScope': 'Realms: {value}',
  'common.doctor.realmUnlimited': 'Unrestricted',
  'common.doctor.realmNone': 'None (general only)',
  'common.doctor.keyFamilyMismatch':
    'Access key runtime is not {expectedFamily}; injected content will not match {platformName} format: create a dedicated access key for {platformName} in Settings -> Clients & Keys',
  'common.doctor.unidentifiedClient':
    'No client detected; checked server URL and access key only. Pass a platform to inspect client config: {platforms}',
  'common.doctor.legacySource': 'Legacy plugin source: {detail} (run kioku migrate)',
  'common.doctor.outdatedPlugin':
    'Outdated plugin: {detail} (run kioku migrate or kioku upgrade {id})',
  'common.doctor.conflictFound': 'Conflicting memory tool ({tool}): {summary}',
  'common.doctor.conflictFoundWithHint': 'Conflicting memory tool ({tool}): {summary} ({hint})',
  'common.doctor.cleanConflictHint': 'Clean conflicts: run kioku clean {id}',

  // install.ts
  'common.install.usage': `Usage: kioku install --platforms <platform,...> [--server-url <url>] [-y] [--dry-run]

Configure multiple clients for Kioku in one batch (for scripts; run kioku in a terminal for the interactive console).
Each client's access key is read from its environment variable; clients without one are skipped:

{envVars}

  --platforms <p,...>   Comma-separated: {platforms}
  --server-url <url>    Kioku server URL (or KIOKU_SERVER_URL)
  -y, --yes             Write without prompting (interactive shells confirm first by default)
  --dry-run             Preview plan without writing
  --remove-conflicts    Uninstall conflicting memory tools (Lore and common memory MCPs) first

Each client writes its URL/access key and disables native long-term memory as in kioku setup.
Plugins are installed separately: commands are printed at the end; verify with kioku doctor <platform>.
`,
  'common.install.missingOptionValue': '{arg} requires a value',
  'common.install.unknownArg': 'Unknown argument {arg}',
  'common.install.missingPlatforms': 'Specify platforms: --platforms codex,pi',
  'common.install.missingEnvVar': 'missing {name}',
  'common.install.invalidEnvVar': '{name}: {problem}',
  'common.install.serverLine': 'Kioku: {url}',
  'common.install.planSkip': '  skip     {name} ({reason})',
  'common.install.planConnect':
    '  connect  {name}: write server URL and access key, disable native long-term memory',
  'common.install.conflictRemoveFirst': 'uninstall first',
  'common.install.conflictCleanHint': 'clean first: run kioku clean {id} or add --remove-conflicts',
  'common.install.planConflict': '  conflict {name}: found {tools} ({action})',
  'common.install.planWarning': '  notice   {name}: {tool} {summary}',
  'common.install.dryRunDone': 'Nothing written (--dry-run)',
  'common.install.noneToConnect':
    'No clients to connect: provide access keys via the environment variables listed above',
  'common.install.confirmWithConflicts':
    'Uninstall detected conflicts and connect {count} client(s)? [y/N] ',
  'common.install.confirmConnect': 'Connect {count} client(s)? [y/N] ',
  'common.install.notWritten': 'Nothing written',
  'common.install.conflictBlocked':
    'Conflicts present ({tools}): run kioku clean {id} or add --remove-conflicts',
  'common.install.conflictCleanIncomplete': 'Not all conflicts were cleaned successfully',

  // connect.ts
  'common.connect.orphanClientSuffix': ' (client {name})',
  'common.connect.orphanHint':
    'An access key was issued but not saved: revoke it in Settings -> Clients & Keys{client}, fix the issue above, and retry',
  'common.connect.unsupportedConfigure': 'Platform {id} does not support automatic config writing',
  'common.connect.batchNotice':
    'Up to {max} clients per request: split into {batches} batches, one approval each',
  'common.connect.batchRequest': 'Requesting {count} client(s): {names}',
  'common.connect.notSelectedOnPage': 'Not selected on confirmation page',
  'common.connect.legacyPlatformAuth': '{name}: browser authorization',
  'common.connect.status.connected': 'Connected',
  'common.connect.status.manual': 'Action needed',
  'common.connect.status.skipped': 'Skipped',
  'common.connect.status.failed': 'Failed',
  'common.connect.resultClient': 'client {name}',
  'common.connect.resultWithDetail': '{name} ({detail})',
  'common.connect.resultLine': '{status}: {names}',
  'common.connect.defaultWhere': 'in terminal',
  'common.connect.dshWhereInstallCmd':
    'first click "Manage dsh Command..." in DeepSeek Harness Desktop, quit Desktop, then in terminal',
  'common.connect.dshWhereQuitDesktop': 'quit DeepSeek Harness Desktop first, then in terminal',
  'common.connect.codexWhereIde': 'in terminal (using IDE-bundled CLI)',
  'common.connect.codexWhereDesktop': 'in terminal (using Desktop-bundled CLI)',
  'common.connect.zcodeDesktopAfter':
    'For Desktop-only installs, add local path {path} in ZCode Marketplace and enable kioku@kioku; {after}',
  'common.connect.stepHeader': '{name} (run {where})',
  'common.connect.stepServerUrl': '  Server URL: {url}',
  'common.connect.stepAfter': '  Next: {after}',
  'common.connect.pluginStepsHeader':
    'Install the remaining plugin(s) manually, then run kioku to check status:',

  // login.ts
  'common.login.usage': `Usage: kioku login <platform> [--server-url <url>] [--no-browser] [--remove-conflicts]

Issue an access key via browser authorization and configure the client without manual copy-paste:
enter the verification code shown in the terminal on the Kioku confirmation page, choose realms,
environments, and permissions, and approve.

  <platform>          {platforms}
  --server-url <url>  Kioku server URL, e.g. https://kioku.example.com (or KIOKU_SERVER_URL; reuses saved URL)
  --no-browser        Do not open the browser automatically; print the URL only
  --remove-conflicts  Uninstall conflicting memory tools (Lore and common memory MCPs) first

Approve only when you just ran this command: approval grants this machine an access key with the chosen permissions.
`,
  'common.login.orphanHint':
    'If you already approved on the confirmation page, an unclaimed access key may have been issued: revoke it in Settings -> Clients & Keys and retry',
  'common.login.legacyServer': 'Older server version requires approving one client at a time',
  'common.login.rejected': 'Kioku rejected the request',
  'common.login.rejectedWithReason': 'Kioku rejected the request: {reason}',
  'common.login.unsupportedRuntimeFamily':
    'This Kioku server does not support {name} (runtimeFamily: {family}) yet: upgrade the Kioku server and retry',
  'common.login.unsupportedByServer':
    'This Kioku server does not support browser authorization: upgrade the server or use kioku setup with a manual access key',
  'common.login.tooManyPending': 'Too many pending authorization requests; retry shortly',
  'common.login.denied':
    'Authorization was denied or approver permissions changed: no access key was issued',
  'common.login.expiredAfterMissed':
    'Authorization request no longer exists; no access key retrieved. {hint}',
  'common.login.expired': 'Authorization request expired before approval: run kioku login again',
  'common.login.withHint': '{message}. {hint}',
  'common.login.approvedClient': '✓ Approved: client {name} ({slug})',
  'common.login.batchLimit': 'Request between 1 and {max} platforms at once',
  'common.login.approvedMany': '✓ Approved; issued {count} access key(s)',
  'common.login.approvedNone': '✗ Approved, but no access keys were issued',
  'common.login.pluginManagedKey':
    '{name} configures its access key inside its own plugin settings and does not use kioku login',

  // local.ts
  'common.local.unrecognizedVersion': 'unrecognized version',
  'common.local.timeout': 'timed out',
  'common.local.networkError': 'network error',
  'common.local.tagNoteEdge':
    '# Could not fetch latest release; using edge (latest main commit). Pin a version (e.g. 0.1.0) for stability',
  'common.local.tagNoteRelease':
    '# Pinned to {imageTag} (latest release when generated). To upgrade, change this and run docker compose pull && docker compose up -d',
  'common.local.targetExistsUnreadable': 'Failed to write {file} (target exists and is unreadable)',
  'common.local.downloadFailed': 'Failed to download {url} ({reason})',
  'common.local.mkdirFailed': 'Failed to create directory {dir} ({kind})',
  'common.local.dockerNotFound': 'docker command not found',
  'common.local.composeUpFailed': 'docker compose up failed:\n{tail}',

  // sources.ts
  'common.sources.emptyContent': 'Empty content',
  'common.sources.contentTooLong': 'Content exceeds {max} characters; split before importing',
  'common.sources.untitledMemory': 'Untitled memory',
  'common.sources.isSymlink': 'Symbolic link; skipped',
  'common.sources.notRegularFile': 'Not a regular file',
  'common.sources.fileTooLarge': 'File too large; skipped',
  'common.sources.unreadableFile': 'Unable to read file',
  'common.sources.notTextFile': 'Not a text file',
  'common.sources.unterminatedFrontmatter':
    'Frontmatter is missing closing ---; cannot separate body',
  'common.sources.sectionSuffix': '{source} (section {index})',
  'common.sources.hermesMemoryTitle': 'Hermes memories',
  'common.sources.hermesUserTitle': 'Hermes user preferences',
  'common.sources.openclawDailyWithSuffix': '{date} notes ({suffix})',
  'common.sources.openclawDaily': '{date} notes',
  'common.sources.openclawMemoryTitle': 'OpenClaw memories',
  'common.sources.openclawUserTitle': 'OpenClaw user preferences',
  'common.sources.name.claudeCode': 'Claude Code auto-memory',
  'common.sources.name.hermes': 'Hermes memory files',
  'common.sources.name.openclaw': 'OpenClaw workspace memory files',
  'common.sources.unsupported.codex':
    'Codex native Memories are stored in an undocumented internal database and cannot be migrated; they are disabled locally by default',
  'common.sources.unsupported.pi': 'pi does not have native long-term memory',
  'common.sources.unsupported.omp':
    'Oh My Pi built-in memory is disabled by default and its internal storage is not directly migratable',
  'common.sources.unsupported.dsh': 'DeepSeek Harness does not have native long-term memory',
  'common.sources.unsupported.opencode': 'OpenCode does not have native long-term memory files',
  'common.sources.unsupported.gemini':
    'Gemini CLI does not have a standalone native long-term memory directory',
  'common.sources.unsupported.agy': 'Antigravity does not have native long-term memory files',
  'common.sources.unsupported.zcode':
    'ZCode does not have migratable native long-term memory files',

  // import.ts
  'common.import.usage': `Usage: kioku import --from <source> [--path <dir>] [--platform <platform>]
                [--dry-run] [-y|--yes] [--select] [--overwrite]

Import local native long-term memories into Kioku: previews titles and scene tags before writing.

  --from <source>      {sources}
  --path <dir>         Override default location (for Claude Code: projects dir or a project memory dir)
  --platform <client>  Use saved URL and access key from a configured client ({platforms}); auto-resolved if omitted
  --dry-run            Preview plan without writing
  -y, --yes            Write without prompting (required in non-interactive shells)
  --select             Interactively pick a subset of memories to import
  --overwrite          Overwrite existing Kioku memories with matching titles and different content (skipped by default)

Local files are never modified or deleted. Safe to re-run: identical imported entries are skipped.
Without --platform, resolves credentials from KIOKU_SERVER_URL/KIOKU_API_KEY or the default configured client.
Instruction files (AGENTS.md, CLAUDE.md) are not memories and are not imported.
`,
  'common.import.missingFrom': 'Source required: --from <source>',
  'common.import.unknownSource': 'Unknown source {from}; available: {sources}',
  'common.import.invalidPlatform':
    '--platform accepts only clients with saved local config: {platforms}',
  'common.import.readonlyKey': 'Current access key is read-only and cannot write memories',
  'common.import.readFailed': 'Read failed',
  'common.import.writeFailed': 'Write failed',
  'common.import.kind.new': 'new',
  'common.import.kind.same': 'exists, identical',
  'common.import.kind.differs': 'exists, differs',
  'common.import.pendingReadFailed': '{count} read failure(s)',
  'common.import.headerTarget': 'Kioku: {url}, account {account}, access key {keyName} ({prefix})',
  'common.import.sourceNotFound':
    '{name} not found: {root} is not a directory; specify with --path',
  'common.import.sourceHeader': 'Source: {name} ({root})',
  'common.import.noMemories': 'No memories to import',
  'common.import.duplicateTitle': 'Duplicate title with an earlier entry: {title}',
  'common.import.readFailedKind': 'read failed ({reason})',
  'common.import.skippedItem': 'skip  {source}\n    {reason}',
  'common.import.overwriteNote': 'will overwrite',
  'common.import.skipOverwriteNote': 'skip; pass --overwrite to update',
  'common.import.summary':
    '{created} new, {same} identical, {differs} differing ({overwriteNote}), {skipped} skipped',
  'common.import.writtenCount': 'Wrote {count} memory item(s)',
  'common.import.failedItem': 'failed  {title}\n    ← {source}\n    {reason}',
  'common.import.stoppedNote':
    '{reason}: {left} remaining; re-run to resume (already written entries will be skipped)',
  'common.import.localUntouched': 'Local files were not modified.',
  'common.import.nothingToWrite': 'Nothing to write',
  'common.import.selectRequiresTty': '--select requires an interactive terminal',
  'common.import.selectRequiresNode': '--select requires Node.js 20.12 or later',
  'common.import.selectPrompt': 'Select memories to import',
  'common.import.nonTtyRequiresYes':
    'Pass --yes when running non-interactively; preview first with --dry-run',
  'common.import.confirmWrite': 'Write {count} memory item(s)? [y/N] ',

  // legacy.ts
  'common.legacy.opencodeSource': 'Legacy plugin source {entry}',
  'common.legacy.opencodeOutdated': 'Outdated OpenCode plugin',
  'common.legacy.dshSource': 'Legacy DeepSeek Harness plugin source {spec}',
  'common.legacy.dshOutdated': 'Pre-migration DeepSeek Harness plugin',
  'common.legacy.piSource': 'Legacy extension source {pkg}',
  'common.legacy.piOutdated': 'Pre-migration pi plugin',
  'common.legacy.oldMarketplace': 'Legacy marketplace source lonelyman0108/kioku',
  'common.legacy.claudeOutdated': 'Pre-migration Claude Code plugin',
  'common.legacy.codexOutdated': 'Pre-migration Codex plugin',
  'common.legacy.agyOutdated': 'Pre-migration Antigravity plugin',
  'common.legacy.agyVersionOutdated': 'Outdated Antigravity plugin ({version})',
  'common.legacy.ompOutdated': 'Outdated Oh My Pi extension',
  'common.legacy.ompVersionOutdated': 'Outdated Oh My Pi extension ({version})',
  'common.legacy.geminiOutdated': 'Pre-migration Gemini CLI extension',
  'common.legacy.hermesOutdated': 'Pre-migration Hermes memory plugin',
  'common.legacy.openclawOutdated': 'Outdated OpenClaw plugin',
  'common.legacy.zcodeVersionOutdated': 'Outdated ZCode plugin ({version})',
  'common.legacy.openclawStaleCache': 'OpenClaw plugin cache contains legacy tool list',
  'common.legacy.ompStaleCache': 'Oh My Pi extension cache contains legacy tool list',
  'common.legacy.claudeRemoved': 'Removed legacy Claude Code marketplace source ({names})',
  'common.legacy.claudeRemoveFailed':
    'Could not auto-remove legacy Claude Code marketplace source; remove it inside a session',
  'common.legacy.claudeNoCmd':
    'claude command not found; remove the legacy marketplace source inside a Claude Code session',
  'common.legacy.codexRemoved': 'Removed legacy Codex marketplace source ({names})',
  'common.legacy.codexRemoveFailed':
    'Could not auto-remove legacy Codex marketplace source; run the removal command manually',
  'common.legacy.codexNoCmd':
    'codex command not found; remove the legacy marketplace source manually',
  'common.legacy.opencodeReplaced': 'Replaced legacy plugin source in {file} with {plugin}',
  'common.legacy.piRemoved': 'Removed legacy pi extension source',
  'common.legacy.piRemoveFailed': 'Could not auto-remove legacy pi extension; remove it manually',
  'common.legacy.piNoCmd': 'pi command not found; remove the legacy extension manually',

  // installer.ts
  'common.installer.labelAgy': 'Antigravity plugin',
  'common.installer.labelGemini': 'Gemini CLI extension',
  'common.installer.labelZcode': 'ZCode plugin',
  'common.installer.labelOmp': 'Oh My Pi extension',
  'common.installer.manualDirExists': '{label} directory already exists (manually managed: {dir})',
  'common.installer.alreadyInstalledVersion': '{label} already installed (v{version})',
  'common.installer.bundleInstalled': 'Installed {label} to {dir}',
  'common.installer.bundleUpgraded': 'Updated {label} at {dir}',
  'common.installer.agyReenabled':
    'Re-enabled Antigravity plugin (cleared disabled state in config.json)',
  'common.installer.agyEnabledSuffix': '{message} (enabled in config.json)',
  'common.installer.agyT3Synced': 'Linked kioku plugin into {count} T3 Code Antigravity profile(s)',
  'common.installer.agyT3SyncedSuffix': '{message} (synced {count} T3 Code profile(s))',
  'common.installer.unknownPlatform': 'Unknown platform {id}',
  'common.installer.alreadyInstalled': '{name} plugin already installed',
  'common.installer.opencodeUpgraded': 'Updated {count} OpenCode plugin config(s) to {plugin}',
  'common.installer.opencodeUpgradedWithCache':
    'Updated {count} OpenCode plugin config(s) to {plugin} and cleared stale cache',
  'common.installer.opencodeCacheCleared':
    'Cleared stale OpenCode plugin cache; restart OpenCode (Desktop or CLI) to pull the latest version',
  'common.installer.opencodeRegistered':
    'OpenCode plugin is registered in opencode.json (restart Desktop or CLI to apply)',
  'common.installer.opencodeRunConnect':
    'Run kioku connect opencode (or kioku setup opencode) to update opencode.json automatically',
  'common.installer.claudeInstalled': 'Installed Claude Code plugin',
  'common.installer.claudeUpgraded': 'Updated Claude Code plugin',
  'common.installer.claudeAutoInstallFailed':
    'Could not auto-install Claude Code plugin; run manually inside a Claude Code session',
  'common.installer.claudeAutoUpgradeFailed':
    'Could not auto-update Claude Code plugin; run manually inside a Claude Code session',
  'common.installer.claudeNoCmdApp':
    'Executable claude command not found; run the following inside Claude Code (IDE extension or Desktop Code tab)',
  'common.installer.claudeNoCmd':
    'claude command not found; run the following inside a Claude Code session',
  'common.installer.codexInstalled':
    'Installed Codex plugin (open Codex and trust hooks in /hooks or Desktop Settings > Hooks)',
  'common.installer.codexUpgraded':
    'Updated Codex plugin (open Codex and trust hooks in /hooks or Desktop Settings > Hooks)',
  'common.installer.codexEmbeddedIdeInstallFailed':
    'Could not auto-install plugin via IDE-bundled Codex CLI; run manually',
  'common.installer.codexEmbeddedIdeUpgradeFailed':
    'Could not auto-update plugin via IDE-bundled Codex CLI; run manually',
  'common.installer.codexEmbeddedDesktopInstallFailed':
    'Could not auto-install plugin via Desktop-bundled Codex CLI; run manually',
  'common.installer.codexEmbeddedDesktopUpgradeFailed':
    'Could not auto-update plugin via Desktop-bundled Codex CLI; run manually',
  'common.installer.codexAutoInstallFailed': 'Could not auto-install Codex plugin; run manually',
  'common.installer.codexAutoUpgradeFailed': 'Could not auto-update Codex plugin; run manually',
  'common.installer.codexNoCmdDesktop':
    'No usable codex command found (Desktop has no bundled CLI); install Codex CLI and run manually',
  'common.installer.codexNoCmdIde':
    'No usable codex command found (IDE extension has no bundled CLI); install Codex CLI and run manually',
  'common.installer.codexNoCmd': 'codex command not found; run manually',
  'common.installer.geminiLinked': 'Linked Gemini CLI extension ({dir})',
  'common.installer.geminiRelinked': 'Re-linked Gemini CLI extension ({dir})',
  'common.installer.geminiInPlaceUpgraded': 'Updated Gemini CLI extension in place ({dir})',
  'common.installer.geminiWinAfter':
    '{after} (creating directory links on Windows requires Developer Mode or copying the directory)',
  'common.installer.geminiLinkFailed': 'Could not auto-link Gemini CLI extension; run manually',
  'common.installer.geminiNoCmd': 'gemini command not found; run manually',
  'common.installer.piInstalled': 'Installed pi extension',
  'common.installer.piUpgraded': 'Updated pi extension',
  'common.installer.piInstallFailed': 'Could not auto-install pi extension; run manually',
  'common.installer.piNoCmd': 'pi command not found; run manually',
  'common.installer.hermesInstalled': 'Installed Hermes memory provider',
  'common.installer.hermesUpgraded': 'Updated Hermes memory provider',
  'common.installer.hermesInstallFailed': 'Could not auto-install Hermes plugin; run manually',
  'common.installer.hermesNoCmdDesktop':
    'hermes command not found (Hermes Desktop installs memory providers via hermes CLI; install it and run manually)',
  'common.installer.hermesNoCmd': 'hermes command not found; run manually',
  'common.installer.openclawRestarted': ' and restarted gateway',
  'common.installer.openclawRestartHint':
    ' (if the gateway is running, run openclaw gateway restart)',
  'common.installer.openclawInstalled': 'Installed OpenClaw plugin{note}',
  'common.installer.openclawUpgraded': 'Updated OpenClaw plugin{note}',
  'common.installer.openclawInstallFailed': 'Could not auto-install OpenClaw plugin; run manually',
  'common.installer.openclawNoCmdDesktop':
    'openclaw command not found (OpenClaw Desktop installs plugins via openclaw CLI; install it and run manually)',
  'common.installer.openclawNoCmd': 'openclaw command not found; run manually',
  'common.installer.zcodeNoCmdDesktop':
    'zcode command not found (prepared local plugin dir {dir}): add this path in ZCode Desktop Marketplace and enable kioku, or install zcode CLI and run manually',
  'common.installer.zcodeNoCmd': 'zcode command not found; run manually',
  'common.installer.zcodeAfterDesktop':
    'For Desktop-only installs, add local path {dir} in ZCode Marketplace to install and enable kioku@kioku; {after}',
  'common.installer.zcodeAfterCli':
    'You can also add local path {dir} in ZCode Desktop Marketplace to install and enable kioku; {after}',
  'common.installer.zcodeMarketFailed': 'Could not auto-register ZCode marketplace; run manually',
  'common.installer.zcodeInstalled': 'Installed and enabled ZCode plugin ({dir})',
  'common.installer.zcodeUpgraded': 'Updated and enabled ZCode plugin ({dir})',
  'common.installer.zcodeInstallFailed':
    'Could not auto-install or enable ZCode plugin; run manually',
  'common.installer.dshAlready': 'DeepSeek Harness plugin already installed (profiles: {profiles})',
  'common.installer.dshInstalled': 'Installed DeepSeek Harness plugin (profiles: {profiles})',
  'common.installer.dshUpgraded': 'Updated DeepSeek Harness plugin (profiles: {profiles})',
  'common.installer.dshDoneNote': ' (completed: {profiles})',
  'common.installer.dshLockHint':
    '; if Desktop is running, quit DeepSeek Harness Desktop and retry',
  'common.installer.dshAutoInstallFailed':
    'Could not auto-install DeepSeek Harness plugin for profile(s) {profiles}{doneNote}{lockHint}',
  'common.installer.dshAutoUpgradeFailed':
    'Could not auto-update DeepSeek Harness plugin for profile(s) {profiles}{doneNote}{lockHint}',
  'common.installer.dshDesktopAfter':
    'Quit DeepSeek Harness Desktop first, run the commands above, then restart',
  'common.installer.dshNoCmdDesktop':
    'dsh command not found: click "Manage dsh Command..." in DeepSeek Harness Desktop, quit Desktop, then run',
  'common.installer.dshNoCmdDesktopAfter':
    'Desktop uses the desktop profile (quit Desktop first to avoid lock conflicts); CLI uses web, tui, etc.',
  'common.installer.dshNoCmd': 'dsh command not found; install dsh and run on the target profile',
  'common.installer.dshPerProfile':
    'DeepSeek Harness installs extensions per profile; run on each profile you use',
  'common.installer.handshakeFailed': '✗ Connectivity test failed: {problem}',
  'common.installer.unknownError': 'Unknown error',
  'common.installer.credInject': 'Inject credentials only',
  'common.installer.credReveal': 'Inject & read plaintext credentials',
  'common.installer.credDenied': 'No credentials',
  'common.installer.credDisabled': 'Credentials disabled',
  'common.installer.allRealms': 'All realms',
  'common.installer.someRealms': 'Realms: {realms}',
  'common.installer.generalOnly': 'General memories only',
  'common.installer.envNote': ' · Envs: {envs}',
  'common.installer.mcpNote': ' · {count} MCP tools',
  'common.installer.handshakeOk': '✓ Connected: {name} ({prefix}) · Account {account}{mcpNote}',

  // conflicts.ts
  'common.conflicts.unknownMemoryTool': 'Suspected memory MCP',
  'common.conflicts.unknownMemoryHint':
    'Package name did not match a known memory tool; remove manually if unneeded',
  'common.conflicts.readFailedSimple': 'Failed to read {file}',
  'common.conflicts.jsoncHint': 'Cleaning .jsonc rewrites as standard JSON and strips comments',
  'common.conflicts.jsoncDoneNote': ' (rewritten as standard JSON without comments)',
  'common.conflicts.removedFromFile': 'Removed {label} from {file}{note}',
  'common.conflicts.missingInFile': '{name} is no longer in {file}',
  'common.conflicts.hookSummary': '{tool} hook in {file}',
  'common.conflicts.noHooksInFile': 'No hooks left in {file}',
  'common.conflicts.hookAlreadyGone': '{tool} hook is already gone',
  'common.conflicts.hookRemoved': 'Removed {tool} hook from {file}',
  'common.conflicts.symlinkRemoved': 'Removed symlink {target}',
  'common.conflicts.uninstalledTarget': 'Uninstalled {target}',
  'common.conflicts.targetGone': '{target} no longer exists',
  'common.conflicts.removeFailedTarget': 'Failed to remove {target}',
  'common.conflicts.dirRemoved': 'Removed directory {target}',
  'common.conflicts.dirUnmanaged':
    '{summary} (not a symlink and missing managed marker; not auto-deleted)',
  'common.conflicts.unexpectedFileType': '{summary} (unexpected file type; not auto-deleted)',
  'common.conflicts.pluginCache': 'Plugin cache {path}',
  'common.conflicts.namedHookSummary': 'Hook {hook} ({file})',
  'common.conflicts.namedHookGone': 'Hook {hook} is no longer in {file}',
  'common.conflicts.namedHookRemoved': 'Removed hook {hook} from {file}',
  'common.conflicts.toolNamedHookSummary': '{tool} hook ({hook}) in {file}',
  'common.conflicts.toolNamedHookRemoved': 'Removed {tool} hook ({hook}) from {file}',
  'common.conflicts.fieldEntrySummary': '{entry} in {field} of {file}',
  'common.conflicts.fieldGone': '{field} is no longer in {file}',
  'common.conflicts.entryGone': '{entry} is already gone',
  'common.conflicts.fieldEntryRemoved': 'Removed {entry} from {field} in {file}',
  'common.conflicts.includeOnlySummary': '{item} in include_only of {field} ({entry}) in {file}',
  'common.conflicts.includeOnlyRemoved': 'Removed {item} from include_only of {field} in {file}',
  'common.conflicts.pluginDir': 'Plugin directory {dir}',
  'common.conflicts.pluginConfig': 'Plugin config plugins.{key} ({file})',
  'common.conflicts.pluginConfigRemoved': 'Removed plugins.{key} from {file}',
  'common.conflicts.pluginConfigGone': 'plugins.{key} is no longer in {file}',
  'common.conflicts.geminiExt': 'Gemini extension {dir}',
  'common.conflicts.pluginInFile': 'Plugin {pluginId} ({file})',
  'common.conflicts.claudeUninstalled': 'Uninstalled Claude Code plugin {pluginId}',
  'common.conflicts.envKeysSummary': 'Environment variables {keys} in {file}',
  'common.conflicts.envSectionGone': 'env section is no longer in {file}',
  'common.conflicts.envCleaned': 'Environment variables already cleaned',
  'common.conflicts.envRemoved': 'Removed Lore environment variables from {file}',
  'common.conflicts.installedPluginInFile': 'Installed plugin {pluginId} ({file})',
  'common.conflicts.guidanceFile': 'Guidance file {file}',
  'common.conflicts.deletedFile': 'Deleted {file}',
  'common.conflicts.loreImportLine': 'lore-guidance.md import line in {file}',
  'common.conflicts.importLineGone': 'Import line is already gone',
  'common.conflicts.loreImportRemoved': 'Removed lore-guidance.md import line from {file}',
  'common.conflicts.manualLoreGuidance':
    'Manual Lore guidance remains in {file} (not modified automatically)',
  'common.conflicts.codexPluginUninstalled': 'Uninstalled Codex plugin {name}',
  'common.conflicts.codexMarketplaceRemoved': 'Removed Codex marketplace {name}',
  'common.conflicts.codexMcpRemoved': 'Removed Codex MCP {name}',
  'common.conflicts.sectionGone': '[{section}] is already gone',
  'common.conflicts.sectionRemoved': 'Removed [{section}] from {file}',
  'common.conflicts.codexInlineToml':
    '{name} is defined as an inline table or dotted key in {file} (not modified; remove manually)',
  'common.conflicts.codexInlineHint': 'Run {cmd} mcp remove {name}, or edit config.toml manually',
  'common.conflicts.marketEntrySummary': 'Marketplace entry {name} ({file})',
  'common.conflicts.noPluginsInFile': 'No plugins left in {file}',
  'common.conflicts.marketEntryRemoved': 'Removed marketplace entry {name} from {file}',
  'common.conflicts.localMarketplace': 'Local marketplace {path}',
  'common.conflicts.hooksDir': 'Hooks directory {path}',
  'common.conflicts.pluginFile': 'Plugin file {target}',
  'common.conflicts.missingManagedMarker':
    '{target} is missing the {label} managed marker (not auto-deleted)',
  'common.conflicts.opencodePluginEntry': '{entry} in plugin of {file}',
  'common.conflicts.opencodeCompatState': 'OpenCode compatibility rollback state {path}',
  'common.conflicts.opencodeCompatRestoreFailed': 'Failed to restore {path}',
  'common.conflicts.opencodeCompatRestored': 'Restored OpenCode compatibility config',
  'common.conflicts.opencodeCompatMissingPython':
    'Found {path} (python or helper script missing; check oh-my-openagent config)',
  'common.conflicts.openclawPlugin': 'OpenClaw plugin {id} ({file})',
  'common.conflicts.openclawPluginGone': 'OpenClaw plugin {id} is already gone',
  'common.conflicts.openclawRestartGateway': ' (restart OpenClaw gateway or Desktop if running)',
  'common.conflicts.openclawRestartDesktop': ' (restart OpenClaw Desktop or gateway if running)',
  'common.conflicts.openclawCleaned': 'Cleaned OpenClaw plugin {id}{note}',
  'common.conflicts.extDir': 'Extension directory {dir}',
  'common.conflicts.piExt': 'pi extension {target}',
  'common.conflicts.piPackageEntry': '{source} in packages of {file}',
  'common.conflicts.piExtRemoved': 'Removed pi extension {source}',
  'common.conflicts.ompExt': 'Oh My Pi extension {target}',
  'common.conflicts.ompPluginDup':
    'Duplicate Kioku package {pkg} installed via omp plugin ({file})',
  'common.conflicts.ompPluginThirdParty': 'Memory plugin {pkg} installed via omp plugin ({file})',
  'common.conflicts.ompPluginDupHint':
    'Run omp plugin uninstall {pkg} to avoid conflicts or duplicate loading',
  'common.conflicts.ompManualDir':
    'Manually managed Oh My Pi extension directory {dir} (missing managed marker)',
  'common.conflicts.ompManualDirHint':
    'kioku upgrade omp will not overwrite manual directories; remove it and reinstall for managed updates',
  'common.conflicts.ompSharedPiDir':
    'PI_CODING_AGENT_DIR causes Oh My Pi and pi to share directory {dir}; extensions may cross-load',
  'common.conflicts.ompSharedPiDirHint':
    'Use PI_CONFIG_DIR or OMP_PROFILE to isolate Oh My Pi from pi',
  'common.conflicts.ompBuiltinMemoryTool': 'Oh My Pi built-in memory',
  'common.conflicts.ompBuiltinMemorySummary': 'memory.backend: {backend} is enabled in {file}',
  'common.conflicts.ompBuiltinMemoryHint':
    'Set memory.backend to off to avoid duplicate recording with Kioku',
  'common.conflicts.packagesGone': 'packages is already gone',
  'common.conflicts.alreadyGone': 'Already gone',
  'common.conflicts.dshManagedBlock': 'Lore managed block in {file}',
  'common.conflicts.dshManagedBlockGone': 'Lore managed block is already gone',
  'common.conflicts.dshManagedBlockRemoved': 'Removed Lore managed block from {file}',
  'common.conflicts.dshUnmanagedServer':
    'Unmanaged serverName: {name} in {file} (not modified automatically)',
  'common.conflicts.dshProfilePlugin': 'profile {profile} plugin {pkg} ({file})',
  'common.conflicts.dshLockDesktopHint':
    ': if DeepSeek Harness Desktop is running, quit it completely and retry, or run manually: ',
  'common.conflicts.dshManualHint': '; run manually: ',
  'common.conflicts.dshUninstallFailed':
    'Failed to uninstall DeepSeek Harness plugin {pkg} ({profile} profile){hint}{cmd}',
  'common.conflicts.dshUninstalled': 'Uninstalled {pkg} from DeepSeek Harness ({profile} profile)',
  'common.conflicts.dshNoCmdDesktop':
    'dsh command not found: enable "Manage dsh Command" in DeepSeek Harness Desktop, or quit Desktop and run {cmd}',
  'common.conflicts.dshNoCmd': 'dsh command not found; run manually: {cmd}',
  'common.conflicts.hermesSkill': 'Hermes skill {target}',
  'common.conflicts.hermesPlugin': 'Hermes plugin {target}',
  'common.conflicts.hermesEnvKeys': '{keys} in {file}',
  'common.conflicts.hermesProvider': 'Hermes memory provider is currently {provider}',
  'common.conflicts.hermesClearFailed': 'Failed to clear Hermes memory.provider',
  'common.conflicts.hermesCleared': 'Cleared Hermes memory.provider (was {provider})',
  'common.conflicts.hermesYamlProvider': 'Memory provider in {file} is {provider}',
  'common.conflicts.hermesNoCmdHint':
    'hermes command not found: update memory provider in Hermes Desktop settings or {file}, or reconnect',
  'common.conflicts.hermesYamlMcp':
    'mcp_servers.{name} in {file} (YAML not modified automatically)',
  'common.conflicts.hermesYamlMcpHint': 'Remove {name} from mcp_servers in {file} manually',
  'common.conflicts.zcodeDisabledFallback':
    'Disabled ZCode plugin {pluginId} in config (zcode command not found; uninstall completely in ZCode Desktop plugin manager)',
  'common.conflicts.zcodeUninstalled': 'Uninstalled ZCode plugin {pluginId}',
  'common.conflicts.zcodeUninstallFailed': 'Failed to uninstall ZCode plugin {pluginId}',
  'common.conflicts.zcodeNoCmdHint':
    'zcode command not found: uninstall {pluginId} in ZCode Desktop plugin manager, or install CLI and run zcode plugins uninstall {pluginId}',
  'common.conflicts.cleanFailed': 'Cleanup failed: {summary}',
  'common.conflicts.prefixClean': '  clean',
  'common.conflicts.prefixNote': '  note ',
  'common.conflicts.formatLine': '{prefix}  [{platform}] {tool}: {summary}{hint}',
  'common.conflicts.ensureFound': 'Conflicting memory tools detected ({platformName}):',
  'common.conflicts.ensureDryRunRemove': 'Will clean {count} conflicting item(s) above first',
  'common.conflicts.ensureDryRunWarn':
    'Notice: clean conflicts before writing (run kioku clean {platformId} or add --remove-conflicts)',
  'common.conflicts.ensureBlocked':
    'Conflicting memory tools exist for {platformName}; aborted: run kioku clean {platformId} or add --remove-conflicts',
  'common.conflicts.ensureConfirm': 'Uninstall these conflicts and continue? [y/N] ',
  'common.conflicts.ensureIncomplete':
    'Not all conflicts on {platformName} were cleaned successfully; aborted',
} as const satisfies Record<keyof typeof zhCN, string>
