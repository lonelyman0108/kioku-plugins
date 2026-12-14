// CLI subcommand copy (English)

import type { commandMessages as zhCN } from '../zh-CN/commands.ts'

export const commandMessages = {
  'commands.noWizard': 'The interactive wizard requires Node.js 20.12 or later.',

  // lang.ts
  'commands.lang.usage': `Usage: kioku lang [auto | zh-CN | zh-TW | en] [--json]

View or set the display language for Kioku CLI and plugins (saved to config.json).

  kioku lang          Show current language and source (interactive picker in a terminal)
  kioku lang zh-CN    Set display language to Simplified Chinese (简体中文)
  kioku lang zh-TW    Set display language to Traditional Chinese (繁體中文)
  kioku lang en       Set display language to English
  kioku lang auto     Follow system environment automatically
  --json              Output result as JSON
`,
  'commands.lang.current': 'Current language: {name} ({locale})',
  'commands.lang.saved': 'Language preference set to {name} ({value}), saved to {file}',
  'commands.lang.savedAuto':
    'Language preference set to follow system (auto), currently resolved to {name} ({locale}), saved to {file}',
  'commands.lang.tooManyArgs': 'Specify at most one language option',
  'commands.lang.selectPrompt': 'Choose display language',
  'commands.lang.preferenceAuto': 'Follow system (auto)',
  'commands.lang.preferenceExplicit': '{name} ({value})',
  'commands.lang.preferenceLine': 'Saved preference: {preference}',
  'commands.lang.sourceLine': 'Resolution source: {source}',
  'commands.lang.configFileLine': 'Config file: {file}',
  'commands.lang.source.flag': 'CLI flag (--lang / --locale)',
  'commands.lang.source.env': 'Environment variable (KIOKU_LANG / KIOKU_LOCALE)',
  'commands.lang.source.config': 'Local config file (config.json)',
  'commands.lang.source.system': 'System environment',
  'commands.lang.source.default': 'Default',

  // Shared subcommand messages
  'commands.common.missingServerUrl': '--server-url requires a URL',
  'commands.common.unknownOption': 'Unknown option {arg}',
  'commands.common.unknownArg': 'Unknown argument {arg}',
  'commands.common.unknownPlatform': 'Unknown platform {arg}; supported: {platforms}',
  'commands.common.serverUrlRequired':
    'Server URL required: --server-url https://kioku.example.com',
  'commands.common.unknownError': 'Unknown error',
  'commands.common.httpStatus': 'Kioku returned HTTP {status}',
  'commands.common.invalidResponse': 'Invalid response format from Kioku',
  'commands.common.missingPlatformFlag': '--platform requires a client name',
  'commands.common.mcpToolsRefreshed': 'Refreshed MCP tool list ({count} tools)',
  'commands.common.mcpHandshakeOk': 'MCP handshake OK ({count} tools)',
  'commands.common.mcpToolsFailed': 'Unable to fetch MCP tool list ({reason})',

  // status.ts
  'commands.status.usage': `Usage: kioku status [--server-url <url>] [--check-update] [--json]

Show Kioku server health and local client connection, plugin, and native-memory status.

  --server-url <url>  Server URL to inspect
  --check-update      Check npm registry for newer CLI and plugin versions
  --json              Output structured JSON (never includes access keys)
`,
  'commands.status.noServerUrl':
    'No server URL configured (run kioku for setup, kioku local up to start locally, or pass --server-url)',
  'commands.status.unreachable': 'Unreachable ({problem})',
  'commands.status.reachable': 'Connected',
  'commands.status.version': 'version {version}',
  'commands.status.needsSetup': 'Setup required (create the first admin in the web console)',
  'commands.status.noPlatforms': 'No installed or configured supported clients detected',
  'commands.status.connected': 'Connected',
  'commands.status.configOnly': 'App not found',
  'commands.status.absent': 'Not installed',
  'commands.status.surface': 'surfaces {surfaces}',
  'commands.status.canWrite': 'read/write',
  'commands.status.readOnly': 'read-only',
  'commands.status.credentialsInject': 'inject credentials only',
  'commands.status.credentialsReveal': 'inject & read plaintext credentials',
  'commands.status.credentialsDenied': 'no credentials',
  'commands.status.credentialsDisabled': 'credentials disabled',
  'commands.status.credentialsFeatureDisabled': 'Managed credentials: disabled',
  'commands.status.envs': 'envs {envs}',
  'commands.status.allRealms': 'all realms',
  'commands.status.realms': 'realms {realms}',
  'commands.status.generalOnly': 'general memories only',
  'commands.status.pendingDreamCount': 'pending suggestions: {count}',
  'commands.status.configOnlyTag': '{name} (config only)',
  'commands.status.uninstalledSummary': 'Not detected ({count}): {names}',
  'commands.status.boxTitle': 'Kioku Status',
  'commands.status.sectionServer': 'Server',
  'commands.status.sectionClients': 'Local Clients',
  'commands.status.sectionUpdates': 'Updates',

  // manage.ts: connect
  'commands.connect.usage': `Usage: kioku connect [platform...] [--server-url <url>] [--no-browser] [--no-install] [--remove-conflicts]

Connect clients to Kioku in one flow: browser authorization to issue an access key,
write local config and disable native long-term memory, install platform plugins,
and verify whoami and the MCP tool list.

  [platform...]       {platforms}; omit in a terminal to pick interactively
  --server-url <url>  Kioku server URL (or set KIOKU_SERVER_URL; reuses saved URL)
  --no-browser        Do not open the browser automatically; print verification code and URL
  --no-install        Skip automatic plugin installation; only write config and disable native memory
  --remove-conflicts  Uninstall conflicting memory tools (Lore and common memory MCPs) first
`,
  'commands.connect.missingPlatform':
    'Specify client(s) to connect ({platforms}), or run in a terminal to choose interactively',
  'commands.connect.wizardUnavailable': 'Interactive setup is unavailable',
  'commands.connect.serverUrlPrompt': 'Kioku server URL',
  'commands.connect.selectPlatformsPrompt': 'Select clients to connect',
  'commands.connect.hintConfigOnly': 'config found, app not detected',
  'commands.connect.hintAbsent': 'not detected locally',
  'commands.connect.verifyHeader': 'Plugins and connectivity verification:',

  // manage.ts: disconnect
  'commands.disconnect.usage': `Usage: kioku disconnect <platform...|--all> [--purge] [--dry-run] [-y|--yes]

Disconnect one or more clients from Kioku: restore native long-term memory settings and remove
local credential configs while keeping installed plugins by default.
Pass --purge (or use kioku uninstall) to uninstall plugins as well.

  <platform...>  {platforms}
  --all          Disconnect all clients with Kioku config
  --purge        Also uninstall installed Kioku plugins
  --dry-run      Preview changes without modifying files
  -y, --yes      Skip interactive confirmation
`,
  'commands.disconnect.tooManyPlatforms': 'Specify only one platform at a time',
  'commands.disconnect.missingPlatform': 'Specify at least one platform or --all ({platforms})',
  'commands.disconnect.nonInteractiveRequiresYes':
    'Pass --yes to disconnect outside a terminal; preview first with --dry-run',
  'commands.disconnect.confirmPrompt': 'Disconnect {name} from Kioku? [y/N] ',
  'commands.disconnect.noChanges': 'No changes made',
  'commands.disconnect.removedManagedAgy': 'Removed managed Antigravity plugin directory',

  // manage.ts: uninstall
  'commands.uninstall.usage': `Usage: kioku uninstall <platform...|--all> [--keep-plugin] [--keep-config] [--dry-run] [-y|--yes]

Uninstall Kioku plugins and configs for one or more clients and restore native long-term memory.
Issued server access keys are not revoked automatically; .kioku-backup original backups are kept.

  <platform...>  {platforms}
  --all          Uninstall all clients with Kioku config or plugin installed
  --keep-plugin  Undo config only; keep installed plugins
  --keep-config  Uninstall plugins only; keep local config
  --dry-run      Preview planned actions without modifying files
  -y, --yes      Skip interactive confirmation
`,
  'commands.uninstall.keepBothConflict': '--keep-plugin and --keep-config cannot be combined',
  'commands.uninstall.missingPlatform': 'Specify at least one platform or --all ({platforms})',
  'commands.uninstall.noTargets': 'No Kioku config or plugin found to remove',
  'commands.uninstall.nonInteractiveRequiresYes':
    'Pass --yes to uninstall outside a terminal; preview first with --dry-run',
  'commands.uninstall.confirmPrompt': 'Uninstall Kioku plugins and configs for {names}? [y/N] ',
  'commands.uninstall.dryRunPlugin': '  Uninstall plugin: {name}',
  'commands.uninstall.revokeKeyWithPrefix':
    'Access key for {name} ({prefix}) was not revoked automatically; revoke it at {url}',
  'commands.uninstall.revokeKeyNoPrefix':
    'Access key for {name} was not revoked automatically; revoke it at {url}',
  'commands.uninstall.backupHint': 'Original backup files kept: {files}',

  // manage.ts: upgrade
  'commands.upgrade.usage': `Usage: kioku upgrade [platform...] [--all] [--check] [--no-sync-config] [--dry-run] [--json]

Check or upgrade Kioku plugins for connected clients, sync managed configs idempotently by default,
and refresh the local MCP tool list cache.

  [platform...]     {platforms}; omit to check/update all connected or plugin-installed clients
  --all             Include all supported platforms
  --check           Force-check npm registry for newer CLI/plugin versions without installing
  --no-sync-config  Skip syncing managed client configs during upgrade
  --dry-run         Preview planned steps without modifying files
  --json            Output structured JSON (requires --check)
`,
  'commands.upgrade.noTargets': 'No connected clients or installed Kioku plugins found',
  'commands.upgrade.noMcpTools': 'No MCP tools returned',
  'commands.upgrade.jsonRequiresCheck': '--json requires --check',
  'commands.upgrade.neverChecked': 'never checked',
  'commands.upgrade.checkedJustNow': 'just now',
  'commands.upgrade.checkedMinutesAgo': '{count}m ago',
  'commands.upgrade.checkedHoursAgo': '{count}h ago',
  'commands.upgrade.errTimeout': 'request timed out',
  'commands.upgrade.errAborted': 'request aborted',
  'commands.upgrade.errRedirect': 'registry redirected (HTTP {status}); refused to follow',
  'commands.upgrade.errHttp': 'registry returned HTTP {status}',
  'commands.upgrade.errInvalidResponse': 'invalid registry response',
  'commands.upgrade.errInvalidRegistry': 'invalid registry URL',
  'commands.upgrade.errNetwork': 'network error',
  'commands.upgrade.checkHeader': 'Version check ({time}):',
  'commands.upgrade.checkFailed': 'Update check failed: {reason}',
  'commands.upgrade.cliOutdated': 'CLI update available: v{current} → v{target}',
  'commands.upgrade.cliUpToDate': 'CLI is up to date (v{current})',
  'commands.upgrade.cliAhead': 'CLI is ahead of published version (v{current})',
  'commands.upgrade.cliUnknown': 'CLI v{current} (remote version unavailable)',
  'commands.upgrade.cliUpgradeCmd': 'Upgrade CLI: {cmd}',
  'commands.upgrade.cliBehindHint': 'Bundled plugins ship with the CLI; upgrade CLI first: {cmd}',
  'commands.upgrade.cliBehindHintWithVer': 'CLI update available (v{target}): {cmd}',
  'commands.upgrade.itemOutdated': 'v{installed} → v{target} (update available)',
  'commands.upgrade.itemUpToDate': 'v{installed} (up to date)',
  'commands.upgrade.itemAhead': 'v{installed} (ahead)',
  'commands.upgrade.itemNotInstalled': 'plugin not installed',
  'commands.upgrade.itemUnknown': 'version unknown',
  'commands.upgrade.itemLegacy': 'legacy plugin or cache detected',
  'commands.upgrade.itemDrift': 'managed config needs sync',
  'commands.upgrade.itemT3Sync': '{count} T3 Code profile(s) missing plugin link',
  'commands.upgrade.allUpToDate': 'CLI and detected plugins are all up to date',
  'commands.upgrade.dryRunSyncConfig': 'sync managed config',
  'commands.upgrade.dryRunRemoveLegacy': 'remove legacy plugin source',
  'commands.upgrade.dryRunPlugin': 'update or install plugin',
  'commands.upgrade.dryRunMcp': 'refresh MCP tool list and verify handshake',
  'commands.upgrade.syncConfigWarn': 'Managed config sync did not complete: {reason}',

  // manage.ts: open
  'commands.open.usage': `Usage: kioku open [--server-url <url>]

Open the Kioku web console in the default browser (resolved from --server-url, KIOKU_SERVER_URL, or connected clients).

  --server-url <url>  Kioku server URL to open
`,
  'commands.open.hintSuffix': ' ({hint})',
  'commands.open.noServerUrl':
    'No Kioku server URL configured: run kioku to configure, pass --server-url, or run kioku connect first{suffix}',
  'commands.open.opening': 'Opening {url} in browser',

  // manage.ts: local
  'commands.local.usage': `Usage: kioku local [up|down|status|logs] [--dir <dir>]

Run and manage a local Kioku server with Docker Compose (listens on 127.0.0.1:{port} only).

  up      Prepare compose.yaml / .env, start in background, and wait for health check (default)
  down    Stop the local Docker Compose service
  status  Show container state, health check, and admin setup status
  logs    Show the last 50 log lines of the kioku container
  --dir   Deployment directory (default: ~/kioku)
`,
  'commands.local.missingDir': '--dir requires a directory path',
  'commands.local.tooManyActions': 'Specify at most one action',
  'commands.local.unknownAction': 'Unknown action {arg} (supported: up, down, status, logs)',
  'commands.local.versionUnknown': 'unknown version',
  'commands.local.statusOlderGen': 'Outdated server ({version}); upgrade the server image first',
  'commands.local.statusNewerGen':
    'Server API generation {generation} is newer than this CLI; upgrade CLI',
  'commands.local.statusDbUnavailable': 'Database temporarily unavailable',
  'commands.local.statusReady': '{url} (ready)',
  'commands.local.statusNotReady': 'Not ready',
  'commands.local.boxTitle': 'Local Kioku Server',
  'commands.local.fieldDir': 'Directory: {dir}',
  'commands.local.fieldContainer': 'Container: {state}',
  'commands.local.containerRunning': 'Running',
  'commands.local.containerStopped': 'Stopped',
  'commands.local.containerNone': 'Not created',
  'commands.local.fieldHealth': 'Health: {health}',
  'commands.local.fieldVersion': 'Version: {version}',
  'commands.local.fieldInit': 'Setup: {state}',
  'commands.local.initDone': 'Completed',
  'commands.local.initPending': 'Pending first admin creation',
  'commands.local.noCompose': 'docker compose not found',
  'commands.local.noComposeFile': 'No compose.yaml found in {dir}',
  'commands.local.downFailed': 'docker compose down failed',
  'commands.local.stopped': 'Stopped Kioku in {dir}',
  'commands.local.logsFailed': 'Failed to read logs',
  'commands.local.alreadyRunning': 'Kioku is already running on local port {port}: {url}',
  'commands.local.noComposeInstallHint':
    'docker compose not found: install Docker (with the compose plugin) first',
  'commands.local.portBusy':
    'Port {port} is in use by another process: stop it or change the port in compose.yaml before starting',
  'commands.local.preparedDir': 'Prepared directory {dir} (version {tag})',
  'commands.local.starting': 'Running docker compose up -d...',
  'commands.local.startTimeout':
    'Kioku did not become ready within 3 minutes: run kioku local logs --dir {dir} to inspect',
  'commands.local.ready': 'Kioku is ready: {url}',
  'commands.local.setupPendingTitle': 'Setup Pending',
  'commands.local.setupCodeLine': 'Setup code: {code}',
  'commands.local.setupOpenLine': 'Open {url} in a browser to complete setup',
  'commands.local.setupLogsHint': 'Check setup code in logs: kioku local logs --dir {dir}',

  // memory.ts
  'commands.memory.dim.topic': 'topic',
  'commands.memory.dim.project': 'project',
  'commands.memory.dim.env': 'env',
  'commands.memory.dim.realm': 'realm',
  'commands.memory.dim.runtime': 'runtime',
  'commands.memory.dim.kind': 'kind',
  'commands.memory.kind.entry': 'Memory',
  'commands.memory.kind.episode': 'Session summary',
  'commands.memory.kind.episodeAlt': 'Session summary',
  'commands.memory.clearKeyword': 'clear',
  'commands.memory.via.semantic': 'semantic',
  'commands.memory.via.fulltext': 'fulltext',
  'commands.memory.via.link': 'link',
  'commands.memory.via.exact': 'exact',
  'commands.memory.bootMode.none': 'On-demand',
  'commands.memory.bootMode.index': 'Index pinned',
  'commands.memory.bootMode.full': 'Full pinned',
  'commands.memory.missingTopic': '--topic requires a topic tag',
  'commands.memory.invalidTopic': 'Invalid topic tag: {value}',
  'commands.memory.missingSceneTag': '{flag} requires a tag value',
  'commands.memory.invalidSceneTag': 'Invalid {flag} tag: {value}',
  'commands.memory.expectedVersionInt': '--expected-version must be an integer',
  'commands.memory.expectedVersionPositive': '--expected-version must be a positive integer',
  'commands.memory.invalidValidTo':
    '--valid-to must be an ISO 8601 timestamp with timezone (for example 2026-12-31T23:59:00+08:00 or 2026-12-31T15:59:00Z)',
  'commands.memory.errForbidden': 'Current access key is not permitted to perform this action',
  'commands.memory.errReadOnly':
    'Current access key is read-only and does not have write permission',
  'commands.memory.errNotFound': 'Memory not found, or current access key cannot access it',
  'commands.memory.errConflict': 'Version conflict; reload the memory and retry',
  'commands.memory.errFailed': 'Operation failed',
  'commands.memory.missingFlagValue': '{flag} requires a value',
  'commands.memory.tooManyIds': 'Specify only one memory short ID or title at a time',
  'commands.memory.missingId': 'Specify a memory short ID or title, for example m-234567',
  'commands.memory.stdinTooLarge': 'Standard input exceeds {kb} KB limit',
  'commands.memory.editorLaunchFailed': 'Unable to start editor: {editor}',
  'commands.memory.editorNonZeroExit': 'Editor exited abnormally; operation cancelled',
  'commands.memory.sceneInline.project': 'project {values}',
  'commands.memory.sceneInline.env': 'env {values}',
  'commands.memory.sceneInline.realm': 'realm {values}',
  'commands.memory.sceneInline.runtime': 'client {values}',
  'commands.memory.pinned': 'Pinned',
  'commands.memory.card.pinnedPart': ' · Pinned',
  'commands.memory.card.bootModeFullPart': ' · Full pinned',
  'commands.memory.card.bootModeIndexPart': ' · Index pinned',
  'commands.memory.card.bootModeNonePart': ' · On-demand',
  'commands.memory.card.metaLine':
    'Short ID: {shortId} · Type: {kind}{pinnedPart} · Version: v{version}',
  'commands.memory.card.projects': 'Projects: {values}',
  'commands.memory.card.envs': 'Envs: {values}',
  'commands.memory.card.realms': 'Realms: {values}',
  'commands.memory.card.runtimes': 'Clients: {values}',
  'commands.memory.card.topics': 'Topics: {values}',
  'commands.memory.card.disclosure': 'Trigger scenario: {value}',
  'commands.memory.card.validTo': 'Valid until: {value}',
  'commands.memory.card.createdAt': 'Created {value}',
  'commands.memory.card.updatedAt': 'Updated {value}',
  'commands.memory.card.sectionProps': 'Properties',
  'commands.memory.card.sectionBody': 'Content',
  'commands.memory.card.sectionLinks': 'Links',
  'commands.memory.card.linkRelation': ' ({relation})',
  'commands.memory.card.unresolvedLink':
    'Unresolved link: [[{shortId}]] (target missing, deleted, or out of scope)',
  'commands.memory.card.untitled': 'Untitled memory',

  'commands.memory.search.usage': `Usage: kioku search <query> [--exact | --mode <hybrid|exact>] [--offset <0..5000>]
                    [--env <env>] [--realm <realm>] [--project <project>]
                    [--runtime <client>] [--limit <count>] [--platform <platform>] [--json]

Recall relevant memories from Kioku (default hybrid combines semantic, full-text, scene affinity,
and links; exact runs deterministic literal substring search with pagination).
In an interactive terminal, select a result to view its full content.

  <query>                Keywords or question to search for
  --exact                Exact literal match mode (equivalent to --mode exact)
  --mode <hybrid|exact>  Search mode: hybrid (default) or exact (literal substring match)
  --offset <0..5000>     Pagination offset (only supported in exact mode)
  --env <env>            Environment focus (hybrid) or exact tag filter (exact)
  --realm <realm>        Realm focus (hybrid) or exact tag filter (exact)
  --project <project>    Project focus (hybrid) or exact tag filter (exact)
  --runtime <client>     Client focus (hybrid) or exact tag filter (exact)
  --limit <count>        Maximum candidates to return (1 to 50; defaults to server setting)
  --platform <platform>  Use a specific configured client identity (auto-detected by default)
  --json                 Output candidates as JSON
`,
  'commands.memory.search.missingMode': '--mode requires a search mode (hybrid or exact)',
  'commands.memory.search.invalidMode': '--mode accepts only hybrid or exact',
  'commands.memory.search.exactModeConflict': '--exact cannot be combined with --mode hybrid',
  'commands.memory.search.missingOffset': '--offset requires an integer offset',
  'commands.memory.search.invalidOffset': '--offset must be an integer between 0 and {max}',
  'commands.memory.search.offsetRequiresExact':
    '--offset is only supported in exact mode; pass --exact or --mode exact',
  'commands.memory.search.missingEnv': '--env requires an environment tag',
  'commands.memory.search.missingRealm': '--realm requires a realm tag',
  'commands.memory.search.missingProject': '--project requires a project tag',
  'commands.memory.search.missingRuntime': '--runtime requires a client tag',
  'commands.memory.search.missingLimit': '--limit requires a count',
  'commands.memory.search.invalidLimit': '--limit must be an integer between 1 and 50',
  'commands.memory.search.missingQueryExample':
    'Specify a search query, for example kioku search deploy',
  'commands.memory.search.missingQuery': 'Specify a search query',
  'commands.memory.search.promptMessage': 'Search memories',
  'commands.memory.search.promptPlaceholder': 'Enter keywords or a question',
  'commands.memory.search.emptyQueryValidation': 'Search query cannot be empty',
  'commands.memory.search.emptyBoxTitle': 'Search: {query}',
  'commands.memory.search.exactEmptyBoxTitle': 'Exact Search: {query}',
  'commands.memory.search.noMatches': 'No matching memories found',
  'commands.memory.search.exactOutOfRange':
    'Exact search matched {total} total; --offset {offset} is past the end of results',
  'commands.memory.search.metaScore': '{kind}{pinnedPart} · score {score}',
  'commands.memory.search.metaExact': '{kind}{pinnedPart}',
  'commands.memory.search.snippetLine': 'Snippet: {snippet}',
  'commands.memory.search.disclosureLine': 'Trigger scenario: {value}',
  'commands.memory.search.viaNote': ' · via {via}',
  'commands.memory.search.shortIdLine': 'Short ID: {shortId}{viaNote}',
  'commands.memory.search.sceneLine': 'Scene: {scene}',
  'commands.memory.search.cuesLine': 'Cues: {cues}',
  'commands.memory.search.boxTitle': 'Search: {query} ({count})',
  'commands.memory.search.exactBoxTitle': 'Exact Search: {query} ({start}-{end} of {total})',
  'commands.memory.search.sectionCandidates': 'Candidates ({count})',
  'commands.memory.search.exactMoreHint':
    '{remaining} more matches available; pass --offset {nextOffset} for the next page',
  'commands.memory.search.exactOffsetCapHint':
    '{remaining} more matches remain beyond the offset limit ({max}); narrow the query or add scene filters',
  'commands.memory.search.selectPrompt': 'Select a memory to view full content',
  'commands.memory.search.exitView': 'Exit viewer',

  'commands.memory.get.usage': `Usage: kioku get <short-id-or-title> [--platform <platform>] [--json]

Read the full content, properties, and links of a memory.

  <short-id-or-title>    For example m-234567 or a memory title
  --platform <platform>  Use a specific configured client identity
  --json                 Output memory details as JSON
`,

  'commands.memory.ls.usage': `Usage: kioku ls [dimension] [--group-by <dimension>] [--kind <kind>] [--topic <topic>]
                [--project <project>] [--env <env>] [--realm <realm>] [--runtime <client>]
                [--pinned] [--query <keyword>] [--limit <count>] [--platform <platform>] [--json]

Browse visible memories grouped by a dimension (defaults to topic).

  [dimension]            topic / project / env / realm / runtime / kind
  --group-by <dimension> Grouping dimension (alternative to positional argument)
  --kind <kind>          Filter by kind: entry / episode
  --topic <topic>        Filter by topic tag
  --project <project>    Filter by project tag
  --env <env>            Filter by environment tag
  --realm <realm>        Filter by realm tag
  --runtime <client>     Filter by client tag
  --pinned               Show pinned memories only
  --query <keyword>      Filter by title or short ID keyword
  --limit <count>        Maximum memories to return (1 to 200)
  --platform <platform>  Use a specific configured client identity
  --json                 Output grouped results as JSON
`,
  'commands.memory.ls.unknownGroupBy': 'Unknown grouping dimension {raw}; choices: {choices}',
  'commands.memory.ls.missingGroupBy': '--group-by requires a dimension',
  'commands.memory.ls.tooManyGroupBy': 'Specify at most one grouping dimension',
  'commands.memory.ls.missingKind': '--kind requires a memory type',
  'commands.memory.ls.invalidKind': '--kind accepts only entry or episode',
  'commands.memory.ls.missingQuery': '--query requires a keyword',
  'commands.memory.ls.invalidLimit': '--limit must be an integer between 1 and 200',
  'commands.memory.ls.noMemories': 'No memories',
  'commands.memory.ls.noVisibleMemories': 'No visible memories',
  'commands.memory.ls.boxTitleGrouped': 'Memories (by {groupBy})',
  'commands.memory.ls.boxTitle': 'Memories',
  'commands.memory.ls.groupHeader': '{title} ({count})',
  'commands.memory.ls.truncated': '(Results truncated; narrow with --project, --topic, or --query)',

  'commands.memory.add.usage': `Usage: kioku add [title] [--title <title>] [--content <body...>] [--topic <tag>...]
                [--env <env>...] [--realm <realm>...] [--project <project>...]
                [--runtime <client>...] [--pinned] [--disclosure <text>]
                [--valid-to <time>] [--platform <platform>] [--json]

Create a new memory (body can be passed via --content, piped from stdin, or composed in $EDITOR).

  [title]                Memory title (or --title; defaults to first H1 heading or short ID)
  --content <text>       Memory content; omit to read piped stdin or open $EDITOR
  --topic <tag>          Topic tags (repeatable or comma-separated)
  --env <env>            Environments or host tags, e.g. mac, linux, win, home-24 (repeatable or comma-separated)
  --realm <realm>        Realm tags, e.g. work, personal (repeatable or comma-separated)
  --project <project>    Project tags (repeatable or comma-separated)
  --runtime <client>     Client tags (repeatable or comma-separated)
  --pinned               Mark as pinned (auto-loaded at session start)
  --disclosure <text>    Trigger scenario: when this memory should be recalled
  --valid-to <time>      Expiration timestamp (ISO 8601 with timezone, e.g. 2026-12-31T23:59:00+08:00)
  --platform <platform>  Use a specific configured client identity
  --json                 Output created memory as JSON
`,
  'commands.memory.add.tooManyTitles': 'Specify at most one title',
  'commands.memory.add.duplicateTitle': 'Cannot pass both a positional title and --title',
  'commands.memory.add.promptTitle': 'Memory title (leave blank to auto-generate)',
  'commands.memory.add.promptTitlePlaceholder': 'Optional; uses first H1 heading or short ID',
  'commands.memory.add.cancelled': 'Cancelled creation',
  'commands.memory.add.missingContentFlag': 'Specify memory content with --content',
  'commands.memory.add.promptContent': 'Memory content',
  'commands.memory.add.emptyContentValidation': 'Content cannot be empty',
  'commands.memory.add.emptyContent':
    'Memory content cannot be empty (pass --content or pipe via stdin)',
  'commands.memory.add.created': 'Created memory  {label}',
  'commands.memory.add.createdWithId': 'Created memory  {label} ({shortId})',

  'commands.memory.edit.usage': `Usage: kioku edit <short-id-or-title> [--title <title>]
                  [--content <text> | --stdin | --replace <old> <new>... | --delete-text <old>...
                    | --insert-under <heading> <text>... | --append <text>...]
                  [--change-summary <text>] [--topic <tag>...] [--env <env>...]
                  [--realm <realm>...] [--project <project>...] [--runtime <client>...]
                  [--boot-mode <none|index|full> | --pinned | --unpinned]
                  [--disclosure <text|clear>] [--valid-to <time|clear>]
                  [--expected-version <num>] [--platform <platform>] [--json]

Update a memory's title, content (full replacement or atomic local patches), scene tags,
boot loading mode, or expiration.

  <short-id-or-title>           For example m-234567 or a memory title
  --title <title>               Update title
  --content <text>              Replace full content (mutually exclusive with --stdin and local patches)
  --stdin                       Read full content from piped stdin (mutually exclusive with --content and local patches)
  --replace <old> <new>         Replace a unique snippet (repeatable, up to 10 atomic patches; pass "" as <new> to delete)
  --delete-text <old>           Delete a unique snippet (repeatable, counted toward the 10-patch limit)
  --insert-under <heading> <text>
                                Insert text at the end of a level-2 section (repeatable)
  --append <text>               Append text at the end of content (repeatable)
  --change-summary <text>       Record what changed and why (single line in version history)
  --topic <tag>                 Replace topic tags (repeatable or comma-separated; pass clear to empty)
  --env <env>                   Replace env/host tags (repeatable or comma-separated; pass clear to empty)
  --realm <realm>               Replace realm tags (repeatable or comma-separated; pass clear to empty)
  --project <project>           Replace project tags (repeatable or comma-separated; pass clear to empty)
  --runtime <client>            Replace client tags (repeatable or comma-separated; pass clear to empty)
  --boot-mode <mode>            Boot loading mode: none (on-demand), index (index pinned), or full (full pinned)
  --pinned / --unpinned         Legacy alias for --boot-mode full / none (mutually exclusive with --boot-mode)
  --disclosure <text>           Update trigger scenario; pass clear to empty
  --valid-to <time>             Update expiration (ISO 8601); pass clear for no expiration
  --expected-version <num>      Optimistic lock version number
  --platform <platform>         Use a specific configured client identity
  --json                        Output updated memory as JSON
`,
  'commands.memory.edit.pinnedConflict': '--pinned and --unpinned cannot be combined',
  'commands.memory.edit.bootModePinnedConflict':
    '--boot-mode cannot be combined with --pinned or --unpinned',
  'commands.memory.edit.invalidBootMode': '--boot-mode accepts only none, index, or full',
  'commands.memory.edit.contentStdinConflict': '--content and --stdin cannot be combined',
  'commands.memory.edit.contentPatchConflict':
    '--content or --stdin cannot be combined with local patch options (--replace, --delete-text, --insert-under, --append)',
  'commands.memory.edit.missingReplaceArgs':
    '--replace requires <old> and <new> arguments (pass "" as <new> to delete the matched snippet)',
  'commands.memory.edit.emptyReplaceOld': '--replace old text cannot be empty',
  'commands.memory.edit.whitespaceReplaceNew':
    '--replace new text cannot be whitespace-only (pass "" or use --delete-text to delete)',
  'commands.memory.edit.missingDeleteText': '--delete-text requires the text snippet to delete',
  'commands.memory.edit.emptyDeleteText': '--delete-text snippet cannot be empty',
  'commands.memory.edit.missingInsertUnderArgs':
    '--insert-under requires <heading> and <text> arguments',
  'commands.memory.edit.emptyInsertUnderHeading':
    '--insert-under heading cannot be empty and must be at most 200 characters',
  'commands.memory.edit.emptyInsertUnderText': '--insert-under text cannot be empty',
  'commands.memory.edit.missingAppendText': '--append requires text to append',
  'commands.memory.edit.emptyAppendText': '--append text cannot be empty',
  'commands.memory.edit.tooManyPatches': 'At most {max} local patches are allowed per update',
  'commands.memory.edit.emptyChangeSummary': '--change-summary cannot be empty',
  'commands.memory.edit.changeSummaryTooLong': '--change-summary must be at most {max} characters',
  'commands.memory.edit.invalidChangeSummary':
    '--change-summary must not contain control characters',
  'commands.memory.edit.stdinRequiresPipe': '--stdin requires piped or redirected standard input',
  'commands.memory.edit.cancelled': 'Cancelled update',
  'commands.memory.edit.noFields':
    'Specify at least one field to update (e.g. --title, --content, --replace, --boot-mode, --topic)',
  'commands.memory.edit.updated': 'Updated memory  {label}',
  'commands.memory.edit.updatedWithId': 'Updated memory  {label} ({shortId}{verNote})',

  'commands.memory.delete.usage': `Usage: kioku delete <short-id-or-title> [--expected-version <num>]
                    [--yes | -y] [--platform <platform>] [--json]
Alias: kioku rm

Soft-delete a memory (moves it to trash; restorable in the web console).

  <short-id-or-title>       For example m-234567 or a memory title
  --expected-version <num>  Optimistic lock version number
  --yes, -y                 Skip interactive confirmation (required outside a terminal without --json)
  --platform <platform>     Use a specific configured client identity
  --json                    Output deletion result as JSON
`,
  'commands.memory.delete.missingExpectedVersion': '--expected-version requires an integer',
  'commands.memory.delete.nonInteractiveRequiresYes':
    'Pass --yes to delete a memory outside a terminal',
  'commands.memory.delete.noPromptsRequiresYes':
    'Unable to open confirmation prompt: pass --yes to confirm deletion',
  'commands.memory.delete.confirmPrompt': 'Delete memory {id}?',
  'commands.memory.delete.cancelled': 'Cancelled deletion',
  'commands.memory.delete.deleted': 'Deleted memory  {id}',
  'commands.memory.delete.affectedBacklinksHeader':
    'Warning: {count} memory item(s) still link to this memory and will become broken links; consider updating or removing them:',
  'commands.memory.delete.affectedBacklinksMore':
    '...{count} more omitted; use kioku search --exact by short ID to locate them',

  'commands.memory.boot.usage': `Usage: kioku boot [--project <project>] [--env <env>] [--realm <realm>] [--runtime <client>]
                  [--device-key <key>] [--budget <1000..20000>] [--episode-limit <0..10>]
                  [--platform <platform>] [--json]

Preview pinned memories, catalog items, recent session summaries, and referenced linked memories
loaded at session start.

  --project <project>       Preview for a specific project (defaults to current access key focus)
  --env <env>               Temporary environment focus override (e.g. mac, linux, win)
  --realm <realm>           Temporary realm focus override (never widens access key authorization)
  --runtime <client>        Temporary client identifier override
  --device-key <key>        Device identifier for loading recent session summaries
  --budget <1000..20000>    Full-content expansion budget in characters (1000 to 20000)
  --episode-limit <0..10>   Maximum recent session summaries to load (0 to 10)
  --platform <platform>     Use a specific configured client identity
  --json                    Output boot payload as JSON
`,
  'commands.memory.boot.extraArg': 'Unexpected argument {arg}',
  'commands.memory.boot.missingDeviceKey': '--device-key requires a device identifier',
  'commands.memory.boot.invalidDeviceKey':
    '--device-key must not contain control characters and must be at most 128 characters',
  'commands.memory.boot.missingBudget': '--budget requires a character budget',
  'commands.memory.boot.invalidBudget': '--budget must be an integer between {min} and {max}',
  'commands.memory.boot.missingEpisodeLimit': '--episode-limit requires an integer limit',
  'commands.memory.boot.invalidEpisodeLimit':
    '--episode-limit must be an integer between {min} and {max}',
  'commands.memory.boot.emptyBoxTitle': 'Boot Preview',
  'commands.memory.boot.emptyBody': 'No boot content',
  'commands.memory.boot.sectionPinned': 'Pinned Memories ({count})',
  'commands.memory.boot.sectionCatalog': 'Pinned Catalog ({count})',
  'commands.memory.boot.sectionEpisodes': 'Recent Session Summaries ({count})',
  'commands.memory.boot.sectionOverflow': 'Outside Character Budget ({count})',
  'commands.memory.boot.sectionLinkedTitles': 'Referenced Linked Memories ({count})',
  'commands.memory.boot.reasonOversized': 'oversized',
  'commands.memory.boot.reasonBudget': 'over budget',
  'commands.memory.boot.titlePinned': 'Boot Preview · Pinned Memories ({count})',
  'commands.memory.boot.titleCatalog': 'Boot Preview · Pinned Catalog ({count})',
  'commands.memory.boot.titleEpisodes': 'Boot Preview · Recent Session Summaries ({count})',
  'commands.memory.boot.titleOverflow': 'Boot Preview · Outside Character Budget ({count})',
  'commands.memory.boot.titleLinkedTitles': 'Boot Preview · Referenced Linked Memories ({count})',
  'commands.memory.boot.titleDefault': 'Boot Preview',

  // migrate.ts
  'commands.migrate.usage': `Usage: kioku migrate [platform...] [--server-url <url>] [-y|--yes] [--no-browser] [--dry-run]

Migrate legacy client plugins, caches, and revoked access keys to the latest Kioku:
  1. Verify server API generation and health (older servers display next steps)
  2. Scan local revoked access keys, legacy plugin sources, outdated plugins, and stale tool caches
  3. Remove legacy sources, clear caches, upgrade/reinstall plugins, and batch re-authorize in the browser
  4. Refresh MCP tool list caches and run doctor verification

  [platform...]       {platforms}; omit to scan all configured clients or legacy plugins
  --server-url <url>  Kioku server URL (or KIOKU_SERVER_URL; reuses saved URL)
  -y, --yes           Skip interactive confirmation
  --no-browser        Do not open the browser automatically; print verification code and URL
  --dry-run           Scan and print the migration plan without modifying local files or plugins
`,
  'commands.migrate.reasonInvalidKey': 'Access key is invalid or revoked',
  'commands.migrate.reasonBrokenConfig': 'Local config format is invalid',
  'commands.migrate.reasonStaleToolCache': 'Contains legacy MCP tool list cache',
  'commands.migrate.stepRemoveLegacySource': 'Remove legacy plugin source',
  'commands.migrate.stepClearCache': 'Clear tool list cache',
  'commands.migrate.stepReinstallPlugin': 'Reinstall latest plugin',
  'commands.migrate.stepUpgradePlugin': 'Upgrade plugin',
  'commands.migrate.stepReauth': 'Batch browser re-authorization',
  'commands.migrate.stepManualReplace': 'Manually replace directory {dir}',
  'commands.migrate.planSummary': '{count} client(s) to migrate: {names}',
  'commands.migrate.planReason': 'Reason: {reasons}',
  'commands.migrate.planSteps': 'Steps: {steps}',
  'commands.migrate.planTitle': 'Legacy Client Migration Plan ({url})',
  'commands.migrate.unreachable': 'Unable to connect to Kioku ({problem})',
  'commands.migrate.upToDate':
    'All connected local clients are already up to date; no migration needed',
  'commands.migrate.dryRunNotice': 'No changes written (--dry-run)',
  'commands.migrate.nonInteractiveRequiresYes':
    'Non-interactive terminal without -y; printed migration plan only. Re-run with -y to apply',
  'commands.migrate.confirmPrompt': 'Execute the migration plan above? [y/N] ',
  'commands.migrate.cancelled': 'Migration cancelled',
  'commands.migrate.phaseCleanup': 'Removing legacy sources and updating plugins:',
  'commands.migrate.clearedCache': 'Cleared legacy tool list cache',
  'commands.migrate.skippedReinstall':
    'Legacy plugin source was not removed; skipped plugin reinstall to avoid conflicts',
  'commands.migrate.manualDirNotice':
    'Plugin directory is manually managed ({dir}); replace it manually with kioku-plugins/plugins/agy',
  'commands.migrate.manualDirNoticeOmp':
    'Extension directory is manually managed ({dir}); replace it manually with kioku-plugins/plugins/omp',
  'commands.migrate.phaseReauth': 'Batch re-authorization:',
  'commands.migrate.reauthIssued': 'Issued new access key',
  'commands.migrate.reauthSkipped': 'Not selected on authorization page',
  'commands.migrate.reauthFailed': 'Authorization failed',
  'commands.migrate.phaseVerify': 'Refreshing caches and verifying:',

  // cred.ts
  'commands.cred.template.secret.label': 'Generic Secret',
  'commands.cred.template.secret.hint': 'Single secret value such as a token or key',
  'commands.cred.template.secret.field.value': 'Value',
  'commands.cred.template.login.label': 'Login',
  'commands.cred.template.login.hint': 'url / username / password / recovery_codes',
  'commands.cred.template.login.field.url': 'Login URL',
  'commands.cred.template.login.field.username': 'Username',
  'commands.cred.template.login.field.password': 'Password',
  'commands.cred.template.login.field.recovery_codes': 'Recovery codes',
  'commands.cred.template.api.label': 'API / Service Credential',
  'commands.cred.template.api.hint': 'endpoint / token / api_secret',
  'commands.cred.template.api.field.endpoint': 'Endpoint',
  'commands.cred.template.api.field.token': 'Access token',
  'commands.cred.template.api.field.api_secret': 'API secret',
  'commands.cred.template.database.label': 'Database Connection',
  'commands.cred.template.database.hint': 'url / host / port / database / username / password',
  'commands.cred.template.database.field.url': 'Connection URL',
  'commands.cred.template.database.field.host': 'Host',
  'commands.cred.template.database.field.port': 'Port',
  'commands.cred.template.database.field.database': 'Database',
  'commands.cred.template.database.field.username': 'Username',
  'commands.cred.template.database.field.password': 'Password',
  'commands.cred.template.ssh.label': 'SSH / Key Pair',
  'commands.cred.template.ssh.hint': 'host / username / public_key / private_key / passphrase',
  'commands.cred.template.ssh.field.host': 'Host',
  'commands.cred.template.ssh.field.username': 'Username',
  'commands.cred.template.ssh.field.public_key': 'Public key',
  'commands.cred.template.ssh.field.private_key': 'Private key',
  'commands.cred.template.ssh.field.passphrase': 'Passphrase',

  'commands.cred.ls.usage': `Usage: kioku cred ls [--kind <kind>] [--realm <realm>] [--tag <tag>] [--platform <platform>] [--json]

List managed credentials visible to the current access key (metadata only, never plaintext values).

  --kind <kind>          Filter by preset kind: secret / login / api / database / ssh
  --realm <realm>        Filter by allowed realms (repeatable or comma-separated)
  --tag <tag>            Filter by tags (repeatable or comma-separated)
  --platform <platform>  Use a specific configured client identity
  --json                 Output credential catalog as JSON
`,
  'commands.cred.set.usage': `Usage: kioku cred set <slug> [options]

Create or partially update a managed encrypted credential; omit all attribute and field flags
in a terminal to start interactive setup.

  <slug>                     Unique slug (lowercase letters, digits, ._-; starts with letter/digit)
  --kind <kind>              Optional field preset: secret / login / api / database / ssh
  --label <name>             Display label (required when creating; max {labelMax} chars)
  --desc <text>              Optional description (max {descMax} chars)
  --clear-desc               Clear description
  --primary <field>          Set default injection field
  --realm <realm>            Set allowed realms (repeatable or comma-separated)
  --unscoped                 Allow all realms (clear realm restriction)
  --tag <tag>                Set tags (repeatable or comma-separated; max 16)
  --clear-tags               Clear tags
  -f, --field <k>[=<v>]      Set field (repeatable; omit = for hidden terminal input)
  --plain-field <k>=<v>      Set non-secret display field (still encrypted at rest on server)
  --secret-field <k>[=<v>]   Set secret field (repeatable; omit = for hidden terminal input)
  --field-stdin <key>        Read a single secret field from piped stdin (max 16 KiB, no NUL bytes)
  --remove-field <key>       Remove field(s) (repeatable or comma-separated)
  --platform <platform>      Use a specific configured client identity
  --json                     Output saved credential metadata as JSON
`,
  'commands.cred.usage': `Usage: kioku cred <action> [args...]

Manage encrypted Kioku credentials (secret values are written in transit and never echoed or stored in plaintext).

Actions:
  ls    List visible managed credentials, field structure, and allowed realms
  set   Create or partially update a managed credential (multi-field key-value, stdin, or interactive setup)

{lsUsage}

{setUsage}
`,
  'commands.cred.unsupportedServer':
    'Current server does not support CLI credential management; upgrade the server',
  'commands.cred.serverEndpointNotFound': 'Endpoint not found',
  'commands.cred.errForbidden': 'Current access key lacks credential access or write permission',
  'commands.cred.invalidKind': '--kind accepts only {kinds}',
  'commands.cred.invalidSlug':
    'Slug may use only lowercase letters, digits, ".", "_", and "-", must start with a letter or digit, and be at most 64 characters',
  'commands.cred.invalidFieldHidden':
    'Invalid {flag} format: field name may use only lowercase letters, digits, "_", and "-", must start with a letter or digit, and be at most 64 characters',
  'commands.cred.invalidFieldName':
    'Invalid field name for {flag}: may use only lowercase letters, digits, "_", and "-", must start with a letter or digit, and be at most 64 characters',
  'commands.cred.emptyLabel': '--label cannot be empty',
  'commands.cred.labelTooLong': '--label must be at most {max} characters',
  'commands.cred.labelControlChars': '--label must not contain line breaks or control characters',
  'commands.cred.descTooLong': '--desc must be at most {max} characters',
  'commands.cred.missingRealm': '--realm requires a realm tag',
  'commands.cred.invalidRealm': 'Invalid --realm value: {value}',
  'commands.cred.tooManyRealms': '--realm accepts at most {max} realms',
  'commands.cred.missingTag': '--tag requires a tag slug',
  'commands.cred.invalidTag': 'Invalid --tag value: {value}',
  'commands.cred.tooManyTags': '--tag accepts at most {max} tags',
  'commands.cred.tagsConflict': '--tag and --clear-tags cannot be combined',
  'commands.cred.emptyFieldValue': 'Value for field {name} cannot be empty',
  'commands.cred.nulFieldValue': 'Value for field {name} cannot contain NUL bytes',
  'commands.cred.fieldTooLarge': 'Value for field {name} exceeds size limit (16 KiB)',
  'commands.cred.missingFlagValue': '{flag} requires a value',
  'commands.cred.duplicateField': 'Field {name} was specified more than once',
  'commands.cred.plainFieldFormat': '--plain-field must be written as <field>=<value>',
  'commands.cred.descConflict': '--desc and --clear-desc cannot be combined',
  'commands.cred.realmConflict': '--realm and --unscoped cannot be combined',
  'commands.cred.duplicateStdinField': '--field-stdin can be specified at most once',
  'commands.cred.missingRemoveField': '--remove-field requires a field name',
  'commands.cred.tooManySlugs': 'Specify only one credential slug at a time',
  'commands.cred.missingSlug':
    'Specify a credential slug, for example kioku cred set db-prod --label "Prod DB"',
  'commands.cred.tooManyFields': 'At most {max} fields are allowed',
  'commands.cred.tooManyRemoveFields': '--remove-field accepts at most {max} fields',
  'commands.cred.stdinPromptConflict':
    '--field-stdin cannot be combined with interactive field prompts',
  'commands.cred.fieldSetAndRemove': 'Field {name} cannot be set and removed at the same time',
  'commands.cred.primaryAndRemove': 'Primary field {name} cannot be removed at the same time',
  'commands.cred.stdinContainsNul': 'Standard input for field {name} contains NUL bytes; rejected',
  'commands.cred.stdinTooLarge': 'Standard input for field {name} exceeds size limit (16 KiB)',
  'commands.cred.stdinReadFailed': 'Failed to read field {name} from standard input',
  'commands.cred.stdinEmpty': 'Standard input for field {name} is empty',
  'commands.cred.missingSetOptions':
    'Specify at least one field or attribute to set (e.g. --label, --field, --field-stdin, or --remove-field)',
  'commands.cred.featureDisabled':
    'Managed credentials are disabled on this instance; re-enable them in Settings -> System Features',
  'commands.cred.noCredPermission': 'Current access key does not allow credential access',
  'commands.cred.readOnlyKey': 'Current access key is read-only and cannot write credentials',
  'commands.cred.genericOnlyKey':
    'Current access key is limited to general memories and cannot write credentials',
  'commands.cred.noPrompts':
    'Interactive setup is unsupported on this Node.js version; pass fields and attributes via flags',
  'commands.cred.stdinRequiresPipe':
    '--field-stdin requires piped or redirected stdin; use -f <key> or --secret-field <key> for hidden terminal input',
  'commands.cred.nonInteractiveFieldFormat':
    'Use <field>=<value> in a non-interactive terminal, or read from stdin with --field-stdin <field>',
  'commands.cred.promptHiddenField': 'Field {name} (hidden): ',
  'commands.cred.fieldSubject': 'field {name}',
  'commands.cred.missingAction': 'Specify a credential action: ls or set',
  'commands.cred.unknownAction': 'Unknown credential action {action} (supported: ls, set)',
  'commands.cred.fieldLabelParen': ' ({label})',
  'commands.cred.tagPrimary': '[default]',
  'commands.cred.tagSecret': '[secret]',
  'commands.cred.fieldsPrefix': 'Fields: ',
  'commands.cred.realmsUnscoped': 'Unscoped',
  'commands.cred.realmsEmpty': 'No realms assigned',
  'commands.cred.filterKind': 'kind {kind}',
  'commands.cred.filterRealms': 'realms {realms}',
  'commands.cred.filterTags': 'tags {tags}',
  'commands.cred.listTitle': 'Managed Credentials ({count}{filterSuffix})',
  'commands.cred.emptyFiltered': 'No credentials match the current filters',
  'commands.cred.emptyList': 'No managed credentials',
  'commands.cred.urlsLine': 'URLs: {urls}',
  'commands.cred.usernameLine': 'Username: {username}',
  'commands.cred.descLine': 'Description: {desc}',
  'commands.cred.tagsLine': 'Tags: {tags}',
  'commands.cred.realmsLine': 'Allowed realms: {realms}',
  'commands.cred.lastUsedLine': 'Last used: {value}',
  'commands.cred.fieldsLine': 'Fields: {fields}',
  'commands.cred.savedCreated': 'Created encrypted credential',
  'commands.cred.savedUpdated': 'Updated encrypted credential',
  'commands.cred.savedHeader': '{action}  {label} ({slug} · {kind})',
  'commands.cred.runExamplePair':
    'Example: kioku run -e CRED={slug} -e FIELD={slug}#{field} -- <command>',
  'commands.cred.runExampleSingle': 'Example: kioku run -e CRED={slug} -- <command>',
  'commands.cred.interactive.intro': 'Configure encrypted credential · {slug}',
  'commands.cred.interactive.selectKind': 'Choose a credential template',
  'commands.cred.interactive.labelPrompt': 'Credential label',
  'commands.cred.interactive.labelEmpty': 'Label cannot be empty',
  'commands.cred.interactive.labelTooLong': 'Label must be at most {max} characters',
  'commands.cred.interactive.labelControlChars': 'Label must not contain control characters',
  'commands.cred.interactive.descPrompt': 'Description (optional, press Enter to skip)',
  'commands.cred.interactive.descTooLong': 'Description must be at most {max} characters',
  'commands.cred.interactive.fieldTitle': '{label} ({name})',
  'commands.cred.interactive.optionalSuffix': ' (optional, press Enter to skip)',
  'commands.cred.interactive.secretEmpty': 'Secret value cannot be empty',
  'commands.cred.interactive.fieldEmpty': 'Field value cannot be empty',
  'commands.cred.interactive.nulChar': 'Cannot contain NUL bytes',
  'commands.cred.interactive.tooLarge': 'Exceeds size limit (16 KiB)',
  'commands.cred.interactive.atLeastOneField': 'Provide at least one credential field value',
  'commands.cred.interactive.realmsPrompt':
    'Allowed realms (comma-separated, e.g. work,personal; press Enter to keep default)',
  'commands.cred.interactive.realmsEmptyInvalid': 'Enter valid realm tags, or press Enter to skip',
  'commands.cred.interactive.realmsInvalid': 'Invalid realm tag: {value}',
  'commands.cred.interactive.realmsTooMany': 'At most {max} allowed realms',

  // clean.ts
  'commands.clean.usage': `Usage: kioku clean [platform...] [--all] [--tool <tool>] [--no-legacy] [--dry-run] [-y|--yes]

Detect and clean conflicting memory tools, legacy Kioku plugin sources/caches,
and duplicate shadowing MCP entries. Only client-side configs are modified; server data is untouched.

  [platform...]  {platforms} (multiple allowed; scans all when omitted)
  --all          Explicitly scan all platforms (cannot be combined with platform names)
  --tool <tool>  Filter to a specific tool: {tools}
  --no-legacy    Skip legacy Kioku plugin source and stale tool cache checks
  --dry-run      Preview findings without modifying files
  -y, --yes      Skip interactive confirmation and proceed
`,
  'commands.clean.allConflictWithPlatform': 'Cannot combine --all with explicit platform names',
  'commands.clean.noneFoundPlatforms': '{names}: no conflicting memory tools or legacy items found',
  'commands.clean.manualStepsHeader': 'Manual action required:',
  'commands.clean.manualStepLine': '  - [{platform}] {tool}: {summary} → {action}',
  'commands.clean.manualStepDefault': 'Inspect and remove this entry manually',
  'commands.clean.legacyCacheSummary': 'Legacy MCP tool list cache ({file})',
  'commands.clean.legacyCacheCleared': 'Cleared legacy tool list cache for {name}',
  'commands.clean.legacyCacheGone': 'Tool list cache for {name} is already absent',
  'commands.clean.legacyDshHint':
    'Run dsh plugin --profile <profile> remove to remove the old source, then reinstall',
  'commands.clean.legacyOutdatedHint':
    'Run kioku upgrade {id} or kioku migrate {id} to update the plugin',
  'commands.clean.legacyRemovedDefault': 'Removed legacy plugin source for {name}',
  'commands.clean.legacyRemoveFailed': 'Could not remove legacy source for {name}: {detail}',
  'commands.clean.selfShadowOpencode':
    'Manual {label} in {file} shadows the MCP server registered by the plugin',
  'commands.clean.selfShadowPi':
    'Manual {label} in {file} shadows the MCP server registered by the extension',
  'commands.clean.selfShadowOmp':
    'Manual {label} in {file} duplicates native tools bridged by the extension',
  'commands.clean.selfShadowAgyLegacy':
    'Duplicate legacy {label} remains in old Antigravity config {file}',
  'commands.clean.selfShadowClaude':
    'Manual {label} in {file} duplicates the MCP server bundled in the plugin',

  // installer.ts: uninstallPlugin
  'commands.uninstall.pluginAbsent': 'Kioku plugin is not installed for {name}',
  'commands.uninstall.agyRemoved': 'Removed managed Antigravity plugin directory',
  'commands.uninstall.agyConfigCleared': 'Cleared plugins.kioku entry in Antigravity config',
  'commands.uninstall.agyT3LinksCleared': 'Removed {count} T3 Code Antigravity plugin link(s)',
  'commands.uninstall.agyManualDir':
    'Found unmanaged Antigravity plugin directory; left untouched: {dir}',
  'commands.uninstall.ompRemoved': 'Removed managed Oh My Pi extension directory',
  'commands.uninstall.ompManualDir':
    'Found unmanaged Oh My Pi extension directory; left untouched: {dir}',
  'commands.uninstall.opencodeRemoved': 'Removed Kioku plugin from {count} OpenCode config file(s)',
  'commands.uninstall.opencodeRemovedWithCache':
    'Removed Kioku plugin from {count} OpenCode config file(s) and cleared local cache',
  'commands.uninstall.opencodeCacheRemoved': 'Cleared OpenCode local plugin cache directory',
  'commands.uninstall.opencodeJsoncNote': 'Rewriting JSONC stripped comments and trailing commas',
  'commands.uninstall.claudeDone': 'Uninstalled Claude Code plugin',
  'commands.uninstall.claudeFailed':
    'Could not auto-uninstall Claude Code plugin; run inside a session:',
  'commands.uninstall.claudeNoCmd': 'claude command not found; run inside a Claude Code session:',
  'commands.uninstall.claudeNoCmdApp':
    'claude CLI not found (for desktop app or IDE extension, run inside a session):',
  'commands.uninstall.codexDone': 'Uninstalled Codex plugin',
  'commands.uninstall.codexFailed': 'Could not auto-uninstall Codex plugin; run manually:',
  'commands.uninstall.codexNoCmd': 'codex command not found; run manually:',
  'commands.uninstall.geminiDone': 'Uninstalled Gemini CLI extension',
  'commands.uninstall.geminiDoneWithCache':
    'Uninstalled Gemini CLI extension and cleaned managed directory ({dir})',
  'commands.uninstall.geminiCacheOnly': 'Cleaned managed Gemini CLI extension directory ({dir})',
  'commands.uninstall.geminiFailed': 'Could not auto-uninstall Gemini CLI extension; run manually:',
  'commands.uninstall.geminiNoCmd': 'gemini command not found; run manually:',
  'commands.uninstall.geminiProjectNote':
    'Project-level extension directory {dir} must be removed manually',
  'commands.uninstall.zcodeDone': 'Uninstalled ZCode plugin',
  'commands.uninstall.zcodeDoneWithCache':
    'Uninstalled ZCode plugin and cleaned managed directory ({dir})',
  'commands.uninstall.zcodeDesktopDone':
    'zcode CLI not found; removed plugin registration from local config files. Restart ZCode desktop to apply',
  'commands.uninstall.zcodeDesktopDoneWithCache':
    'zcode CLI not found; removed plugin registration from local config files and cleaned managed directory ({dir}). Restart ZCode desktop to apply',
  'commands.uninstall.zcodeCacheOnly': 'Cleaned managed ZCode plugin directory ({dir})',
  'commands.uninstall.zcodeFailed': 'Could not auto-uninstall ZCode plugin; run manually:',
  'commands.uninstall.openclawDone': 'Uninstalled OpenClaw plugin{note}',
  'commands.uninstall.openclawDesktopDone':
    'openclaw CLI not found; cleaned local openclaw.json registration and extension directory. Restart OpenClaw desktop or gateway to apply',
  'commands.uninstall.openclawFailed': 'Could not auto-uninstall OpenClaw plugin; run manually:',
  'commands.uninstall.piDone': 'Uninstalled pi extension',
  'commands.uninstall.piFailed': 'Could not auto-uninstall pi extension; run manually:',
  'commands.uninstall.piNoCmd': 'pi command not found; run manually:',
  'commands.uninstall.piProjectNote':
    'Project config {file} still references the kioku extension; remove manually if desired',
  'commands.uninstall.hermesDone': 'Uninstalled Hermes memory provider',
  'commands.uninstall.hermesFailed':
    'Could not auto-uninstall Hermes memory provider; run manually:',
  'commands.uninstall.hermesNoCmd':
    'hermes command not found; config.yaml left read-only. Run manually:',
  'commands.uninstall.hermesNoCmdDesktop':
    'hermes command not found; config.yaml left read-only. If using Hermes desktop only, remove the plugin and update memory settings in the app',
  'commands.uninstall.dshDone': 'Uninstalled plugin from DeepSeek Harness ({profiles})',
  'commands.uninstall.dshFailed':
    'Could not auto-uninstall DeepSeek Harness plugin ({profiles}){doneNote}{lockHint}',
  'commands.uninstall.dshNoCmd': 'dsh command not found; run manually:',
  'commands.uninstall.dshNoCmdDesktop':
    'dsh command not found; quit DeepSeek Harness desktop before uninstalling the desktop profile and run:',
} as const satisfies Record<keyof typeof zhCN, string>
