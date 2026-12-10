// Client platform adapter and diagnostics copy (English)

import type { adapterMessages as zhCN } from '../zh-CN/adapters.ts'

export const adapterMessages = {
  'adapters.status.connected': 'Connected',
  'adapters.status.notConfigured': 'Not configured',
  'adapters.status.installed': 'Installed',
  'adapters.status.absent': 'Not detected',
  'adapters.hint.setup': 'Run kioku setup {platform} to configure',
  'adapters.hint.connect': 'Run kioku connect {platform} to connect',

  'adapters.common.listSeparator': ', ',
  'adapters.common.fileNoChange': '{file}: no changes needed',
  'adapters.common.profileWrite': '{profile}: write server URL and API key (owner read/write only)',
  'adapters.common.profileDelete': '{profile}: delete',
  'adapters.common.profileDeleted': 'Deleted {profile}',
  'adapters.common.profileAlreadyAbsent': '{profile} does not exist',
  'adapters.common.dryRunNoWrite': 'No changes written (--dry-run)',
  'adapters.common.backupCreated': 'Backed up previous config to {file}.kioku-backup',
  'adapters.common.settingsBackupCreated': 'Backed up previous settings to {file}.kioku-backup',
  'adapters.common.settingsBackupKept': '{file}.kioku-backup already exists; kept existing backup',
  'adapters.common.credentialsWritten': 'Server URL and API key written.',
  'adapters.common.unset': '(not set)',
  'adapters.common.unrecognized': '(unrecognized format)',
  'adapters.common.kvChange': '  {key}: {before} → {after}',
  'adapters.common.mcpServersNotObject': 'mcpServers in {file} is not an object; left untouched',

  'adapters.agy.removeMcp': '{file}: remove mcpServers.kioku',
  'adapters.agy.removeLegacyMcp': '{file}: remove legacy mcpServers.kioku',
  'adapters.agy.uninstallHint':
    'To uninstall the plugin directory: remove {dir} (or run kioku disconnect agy)',
  'adapters.agy.configureMcp': '{file}: configure mcpServers.kioku',
  'adapters.agy.setupDone': 'Antigravity configured; takes effect in new sessions.',
  'adapters.agy.installPluginHint': 'Next, install the plugin to enable lifecycle hooks: {cmd}',
  'adapters.agy.inspect.missingProfile':
    'Missing server URL and API key from kioku setup agy; plugin hooks will not run: run kioku setup agy',
  'adapters.agy.inspect.missingMcp': 'mcpServers.kioku is missing in {file}: run kioku setup agy',
  'adapters.agy.inspect.missingMcpUrl':
    'mcpServers.kioku in {file} is missing url: run kioku setup agy',
  'adapters.agy.inspect.mcpMismatch':
    'mcpServers.kioku in {file} does not match current server URL or API key: run kioku setup agy',
  'adapters.agy.inspect.mcpOk': 'mcpServers.kioku in {file} is configured',
  'adapters.agy.inspect.legacyMcp':
    'Legacy Antigravity config {legacyFile} still contains mcpServers.kioku: if migrated to {file}, remove this legacy entry (removed automatically on disconnect)',
  'adapters.agy.inspect.pluginMissing':
    'kioku plugin is not installed for Antigravity: copy {src} to {dst}',
  'adapters.agy.inspect.pluginOk': 'Antigravity kioku plugin is installed',
  'adapters.agy.inspect.pluginDisabled':
    'Antigravity kioku plugin is disabled in {file}: run kioku upgrade agy, or re-enable in desktop settings / agy plugin enable kioku',
  'adapters.agy.t3SyncPlan': 'Will link kioku plugin into {count} T3 Code Antigravity profile(s)',
  'adapters.agy.t3Synced': 'Linked kioku plugin into {count} T3 Code Antigravity profile(s)',
  'adapters.agy.inspect.t3SyncOk':
    'kioku plugin is synced in {count} T3 Code Antigravity profile(s)',
  'adapters.agy.inspect.t3SyncMissing':
    'Found {count} T3 Code Antigravity profile(s) missing the kioku plugin link: run kioku setup agy or kioku upgrade agy',
  'adapters.agy.inspect.t3SyncWinNote':
    'Found {count} T3 Code Antigravity profile(s); Antigravity on Windows skips directory junctions, so wait for upstream T3 Code sync support or sync manually',
  'adapters.agy.inspect.noBuiltinMemory': 'Antigravity has no built-in long-term memory to disable',

  'adapters.claude.memoryName': 'auto memory',
  'adapters.claude.disabledByEnv': 'environment variable CLAUDE_CODE_DISABLE_AUTO_MEMORY',
  'adapters.claude.disabledByUserSettings': 'user settings',
  'adapters.claude.enabledByProject': 'project {name}',
  'adapters.claude.undoAlreadyEnabled':
    'Claude Code auto memory is already enabled; no changes needed for {file}',
  'adapters.claude.undoEnabled': 'Claude Code auto memory enabled; takes effect in new sessions',
  'adapters.claude.uninstallHint':
    'Uninstall the plugin separately inside a session: /plugin uninstall kioku@kioku',
  'adapters.claude.undoStillDisabledBy': 'Note: {source} still disables it',
  'adapters.claude.alreadyDisabled':
    'Claude Code auto memory is already disabled; no changes needed for {file}',
  'adapters.claude.reenabledNotice': 'Note: {source} re-enabled it; update that file as well',
  'adapters.claude.disabledDone': 'Claude Code auto memory disabled; takes effect in new sessions',
  'adapters.claude.setupDone': 'Claude Code configured; takes effect in new sessions.',
  'adapters.claude.installPluginHint':
    'Next, install the plugin in Claude Code: /plugin install kioku --marketplace {marketplace}',
  'adapters.claude.inspect.pluginOk': 'Claude Code kioku plugin is enabled',
  'adapters.claude.inspect.pluginMissing':
    'Claude Code kioku plugin is not enabled in user settings: install and enable kioku via /plugin in Claude Code',
  'adapters.claude.inspect.memoryReenabled':
    'Claude Code auto memory is disabled by {disabledBy}, but {enabledBy} re-enabled it: update that file as well',
  'adapters.claude.inspect.memoryDisabled': 'Claude Code auto memory is disabled ({source})',
  'adapters.claude.inspect.memoryStillOn':
    'Claude Code auto memory is still enabled and will record separately from Kioku: run kioku setup claude-code to disable it',

  'adapters.codex.nextSteps': `Next steps in Codex:
  1. {cmd} plugin marketplace add {marketplace}
  2. {cmd} plugin add kioku@kioku
  3. Open Codex and trust all three kioku hooks in /hooks (or Settings > Hooks in the desktop app; untrusted hooks will not run)
`,
  'adapters.codex.undoNoMcp': 'No Kioku MCP server found in {file}; no changes needed',
  'adapters.codex.undoRemoveMcp': '{file}\n  {server}: remove',
  'adapters.codex.undoUnsupported':
    '{file} still defines a kioku server using another syntax; left untouched, remove it manually',
  'adapters.codex.undoMemoriesNote':
    'Codex built-in Memories was not re-enabled: run {cmd} features enable memories to enable it',
  'adapters.codex.undoUninstallHint':
    'Uninstall the plugin separately: {cmd} plugin remove kioku@kioku (restart Codex or desktop app to apply)',
  'adapters.codex.unsupportedConfig':
    '{file} defines the kioku MCP server using an inline table or dotted keys; left untouched: remove that definition and retry',
  'adapters.codex.rotateKeyChange': '  {server}: rotate API key',
  'adapters.codex.featuresUnknownWarn':
    '! Could not parse features format in {file}; did not check Memories: run {cmd} features disable memories to disable it',
  'adapters.codex.setupDone': 'Codex configured; restart Codex (or start a new session) to apply.',
  'adapters.codex.inspect.missingProfile':
    'Missing server URL and API key from kioku setup codex; hooks will not run: run kioku setup codex',
  'adapters.codex.inspect.unsupportedMcp':
    'kioku server in {file} uses an inline table or dotted keys and was not verified: switch to kioku setup codex format',
  'adapters.codex.inspect.missingMcp':
    'Kioku MCP server is missing in {file}; memory tools will be unavailable: run kioku setup codex',
  'adapters.codex.inspect.mcpMismatch':
    'Kioku MCP server in {file} does not match the hook server URL or API key: re-run kioku setup codex',
  'adapters.codex.inspect.mcpOk': 'Kioku MCP server is configured in Codex',
  'adapters.codex.inspect.pluginOk': 'Codex kioku plugin is enabled',
  'adapters.codex.inspect.pluginMissing':
    'Codex kioku plugin is not enabled: run {cmd} plugin marketplace add {marketplace}, then {cmd} plugin add kioku@kioku',
  'adapters.codex.inspect.hooksTrustNote':
    'Hooks only run after being trusted in Codex /hooks (Settings > Hooks in desktop); cannot be verified automatically',
  'adapters.codex.inspect.featuresUnknown':
    'Could not parse features format in {file}; did not check Memories: inspect with {cmd} features list',
  'adapters.codex.inspect.memoriesOn':
    'Codex built-in Memories is enabled and will record separately from Kioku: run kioku setup codex to disable it',
  'adapters.codex.inspect.memoriesOff': 'Codex built-in Memories is disabled',

  'adapters.dsh.undoUninstallProfile':
    'Uninstall the plugin separately: dsh plugin --profile {name} remove {pkg}',
  'adapters.dsh.undoQuitDesktop':
    'Quit the DeepSeek Harness desktop app before uninstalling the desktop profile.',
  'adapters.dsh.undoUninstallGeneric':
    'Uninstall the plugin separately: dsh plugin --profile <profile> remove {pkg}',
  'adapters.dsh.setupDone':
    'DeepSeek Harness configured; restart dsh to apply (memory tools connect at startup).',
  'adapters.dsh.installedProfiles': 'Profiles with plugin installed: {profiles}',
  'adapters.dsh.installPluginHint':
    'Next, install the plugin for each profile to use (desktop for the desktop app; web, tui, etc. for CLI): {cmd}',
  'adapters.dsh.inspect.missingProfile':
    'Missing server URL and API key from kioku setup dsh; plugin will not run: run kioku setup dsh',
  'adapters.dsh.inspect.installedProfiles': 'Profiles with kioku plugin installed: {profiles}',
  'adapters.dsh.inspect.desktopMissing':
    'DeepSeek Harness desktop profile does not have the kioku plugin installed: quit the desktop app and run dsh plugin --profile desktop add {source}',
  'adapters.dsh.inspect.noneInstalledWithDesktop':
    'No profile has the kioku plugin installed: run dsh plugin --profile desktop add {source} (and install separately for CLI profiles such as web or tui)',
  'adapters.dsh.inspect.noneInstalled': 'No profile has the kioku plugin installed: {cmd}',
  'adapters.dsh.inspect.profileScopeNote':
    'Plugins are installed per profile: profiles without it have no long-term memory',
  'adapters.dsh.inspect.noBuiltinMemory':
    'DeepSeek Harness has no built-in long-term memory to disable',

  'adapters.gemini.excludeToolsNotArray': 'excludeTools in {file} is not an array; left untouched',
  'adapters.gemini.undoUpdateSettings': '{file}: remove mcpServers.kioku and restore save_memory',
  'adapters.gemini.undoUninstallHint':
    'Uninstall the extension separately: gemini extensions uninstall kioku',
  'adapters.gemini.undoCleanedCache': 'Cleaned managed Gemini CLI extension cache directory {dir}',
  'adapters.gemini.configureSettings':
    '{file}: configure mcpServers.kioku and disable built-in save_memory',
  'adapters.gemini.setupDone': 'Gemini CLI configured; restart Gemini CLI to apply.',
  'adapters.gemini.installExtensionHint':
    'Next, link the extension to enable lifecycle hooks: gemini extensions link {dir}',
  'adapters.gemini.inspect.missingProfile':
    'Missing server URL and API key from kioku setup gemini; extension hooks will not run: run kioku setup gemini',
  'adapters.gemini.inspect.missingMcp':
    'mcpServers.kioku is missing in {file}: run kioku setup gemini',
  'adapters.gemini.inspect.missingMcpHttpUrl':
    'mcpServers.kioku in {file} is missing httpUrl: run kioku setup gemini',
  'adapters.gemini.inspect.mcpMismatch':
    'mcpServers.kioku in {file} does not match current server URL or API key: run kioku setup gemini',
  'adapters.gemini.inspect.mcpOk': 'mcpServers.kioku in {file} is configured',
  'adapters.gemini.inspect.saveMemoryOff':
    'Gemini CLI built-in save_memory is disabled (excludeTools)',
  'adapters.gemini.inspect.saveMemoryOn':
    'Gemini CLI built-in save_memory is still enabled: run kioku setup gemini to disable it',
  'adapters.gemini.inspect.extensionOk': 'Gemini CLI kioku extension is installed',
  'adapters.gemini.inspect.extensionMissing':
    'Gemini CLI kioku extension is not installed: run gemini extensions link {dir}',

  'adapters.hermes.commandFailed': 'hermes {args} failed',
  'adapters.hermes.manualNoBin': 'hermes command not found; run these commands manually:',
  'adapters.hermes.manualFailed':
    'Failed to update Hermes config (command failed or installation is managed); apply these manually:',
  'adapters.hermes.manualDesktopHint':
    '(If using Hermes desktop only, adjust in desktop settings or edit the memory section in ~/.hermes/config.yaml)',
  'adapters.hermes.undoRemoveEnvKeys': '{file}\n  {urlKey}, {apiKey}: remove',
  'adapters.hermes.configSectionHeader': 'Hermes configuration',
  'adapters.hermes.builtinPlaceholder': '(built-in)',
  'adapters.hermes.undoNoBin': 'hermes command not found; Hermes config left unchanged',
  'adapters.hermes.undoOtherProvider':
    'Hermes memory provider is not set to kioku; Hermes config left unchanged',
  'adapters.hermes.undoRestored':
    'Restored Hermes built-in memory (both toggles enabled; disable any that were previously turned off).',
  'adapters.hermes.undoUninstallHint':
    'Uninstall the memory provider separately: hermes plugins remove kioku',
  'adapters.hermes.homeMissing':
    'Hermes directory {home} not found: install and run Hermes once first, or set HERMES_HOME',
  'adapters.hermes.writeEnvKeys': '{file}\n  {urlKey}, {apiKey}: write',
  'adapters.hermes.setupDone':
    'Hermes configured; takes effect in new sessions. Built-in MEMORY.md and USER.md are disabled (files preserved).',
  'adapters.hermes.installProviderHint':
    'Next, install the memory provider: hermes plugins install {source} --enable',
  'adapters.hermes.inspect.missingConfig':
    'Missing Kioku server URL and API key in {file}; memory provider will not activate: run kioku setup hermes',
  'adapters.hermes.inspect.providerInstalled': 'Hermes kioku memory provider is installed',
  'adapters.hermes.inspect.providerMissing':
    'Hermes kioku memory provider is not installed: hermes plugins install {source} --enable',
  'adapters.hermes.inspect.noBin':
    'hermes command not found; unable to inspect config: check with hermes memory status',
  'adapters.hermes.inspect.noBinReadonly':
    'hermes command not found; read-only status parsed from {file} (also configurable in Hermes desktop settings)',
  'adapters.hermes.inspect.providerSelected': 'Hermes memory provider is set to kioku',
  'adapters.hermes.inspect.providerNotSelectedDisk':
    'Hermes memory provider is not set to kioku: run kioku setup hermes, or update in desktop settings / config.yaml',
  'adapters.hermes.inspect.builtinOnDisk':
    'Hermes built-in {files} still enabled and will record separately from Kioku: run kioku setup hermes or disable in config.yaml',
  'adapters.hermes.inspect.builtinOff': 'Hermes built-in memory files are disabled',
  'adapters.hermes.inspect.localOnlyNote':
    'Active in local sessions only; sessions from messaging gateways do not inject, report, or expose tools',
  'adapters.hermes.inspect.configReadFailed':
    'Failed to read Hermes config (hermes config get failed): check with hermes memory status',
  'adapters.hermes.inspect.providerNotSelected':
    'Hermes memory provider is not set to kioku: run kioku setup hermes',
  'adapters.hermes.inspect.builtinOn':
    'Hermes built-in {files} still enabled and will record separately from Kioku: run kioku setup hermes to disable',

  'adapters.openclaw.commandFailed': 'openclaw {args} failed',
  'adapters.openclaw.manualNoBin': 'openclaw command not found; run these commands manually:',
  'adapters.openclaw.manualFailed':
    'Failed to update OpenClaw config; run these commands manually:',
  'adapters.openclaw.manualDesktopHint':
    '(If using OpenClaw desktop only, install the openclaw CLI or configure in desktop settings and restart the gateway)',
  'adapters.openclaw.undoNoBin': 'openclaw command not found; OpenClaw config left unchanged',
  'adapters.openclaw.undoConfigHeader': 'OpenClaw configuration\n  {access}: remove',
  'adapters.openclaw.undoSlotUnknown': '  {slot}: unable to determine current selection',
  'adapters.openclaw.undoSlotOther': '  {slot}: currently not set to kioku; left unchanged',
  'adapters.openclaw.undoAccessUnsetFailed':
    'Failed to unset conversation access in OpenClaw; run manually:\n  openclaw config unset {access}',
  'adapters.openclaw.undoRestored':
    'Restored OpenClaw built-in memory; restart the gateway to apply.',
  'adapters.openclaw.undoSlotCheckFailed':
    'Unable to inspect OpenClaw memory slot (openclaw plugins inspect failed): check with openclaw config get {slot} and if still kioku, run\n  openclaw config set {slot} {builtin}',
  'adapters.openclaw.undoUninstallHint':
    'Uninstall the plugin separately: openclaw plugins uninstall {plugin}',
  'adapters.openclaw.setupConfigPlan':
    'OpenClaw configuration\n  {access} → true\n  {slot} → {plugin} (after installing plugin)',
  'adapters.openclaw.setupDone':
    'OpenClaw configured; restart the gateway (openclaw gateway restart) to apply.',
  'adapters.openclaw.setupInspectFailed':
    'Unable to inspect plugin installation and memory slot (openclaw plugins inspect failed): verify with kioku doctor openclaw',
  'adapters.openclaw.installPluginHint':
    'Next, install the plugin: openclaw plugins install {source}',
  'adapters.openclaw.rerunSetupAfterInstall': 'After installing, run kioku setup openclaw again.',
  'adapters.openclaw.localOnlySummary':
    'Active in local entrypoints only; messages from external channels have no long-term memory (built-in memory tools are also disabled by the slot).',
  'adapters.openclaw.inspect.missingProfile':
    'Missing server URL and API key from kioku setup openclaw; plugin will not run: run kioku setup openclaw',
  'adapters.openclaw.inspect.noBin':
    'openclaw command not found; unable to inspect config: check with openclaw plugins inspect kioku',
  'adapters.openclaw.inspect.noBinReadonly':
    'openclaw command not found; read-only status inferred from {file} and extensions directory (OpenClaw desktop requires openclaw CLI or settings UI for install/changes)',
  'adapters.openclaw.inspect.pluginMissing':
    'OpenClaw kioku plugin is not installed: openclaw plugins install {source}',
  'adapters.openclaw.inspect.pluginOk': 'OpenClaw kioku plugin is installed',
  'adapters.openclaw.inspect.pluginDisabledDisk':
    'OpenClaw kioku plugin is disabled: enable in desktop UI or via openclaw plugins enable kioku',
  'adapters.openclaw.inspect.slotOk':
    'OpenClaw memory slot is set to kioku; built-in memory tools are disabled',
  'adapters.openclaw.inspect.slotOther':
    'OpenClaw memory slot is not set to kioku: run kioku setup openclaw',
  'adapters.openclaw.inspect.accessOk':
    'OpenClaw allows kioku to read conversations (required for recall and session summaries)',
  'adapters.openclaw.inspect.accessMissing':
    'OpenClaw does not allow kioku to read conversations; recall and session summaries will not work: run kioku setup openclaw',
  'adapters.openclaw.inspect.localOnlyNote':
    'Active in local entrypoints only; messages from external channels do not inject, report, or expose tools',
  'adapters.openclaw.inspect.memoryMdNote':
    'If workspace MEMORY.md has content, OpenClaw still injects it: migrate via kioku import --from openclaw and clear it',
  'adapters.openclaw.inspect.pluginCheckFailed':
    'Unable to inspect OpenClaw plugin status (openclaw plugins inspect failed): check with openclaw plugins inspect kioku',
  'adapters.openclaw.inspect.pluginNotLoaded':
    'OpenClaw kioku plugin is not enabled or failed to load: check reason with openclaw plugins inspect kioku',
  'adapters.openclaw.inspect.accessCheckFailed':
    'Unable to inspect OpenClaw conversation access setting (openclaw config get failed)',

  'adapters.opencode.pluginNotArray': 'plugin in {file} is not an array; left untouched',
  'adapters.opencode.undoRemovePlugin': '{file}: remove {plugin} from plugin list',
  'adapters.opencode.undoNoPlugin': 'Kioku plugin is not registered in {file}; no changes needed',
  'adapters.opencode.addPlugin': '{file}: add {plugin} to plugin list',
  'adapters.opencode.setupDone': 'OpenCode configured; restart OpenCode to apply.',
  'adapters.opencode.inspect.missingProfile':
    'Missing server URL and API key from kioku setup opencode; plugin will not run: run kioku setup opencode',
  'adapters.opencode.inspect.pluginOk': 'OpenCode kioku plugin is registered',
  'adapters.opencode.inspect.pluginMissing':
    'OpenCode kioku plugin is not registered: run kioku setup opencode or add {plugin} to opencode.json',
  'adapters.opencode.inspect.mcpShadowing':
    '{file} manually defines mcp.kioku, which overrides the server URL and API key registered by the plugin: remove it',
  'adapters.opencode.inspect.noBuiltinMemory':
    'OpenCode has no built-in long-term memory to disable',

  'adapters.pi.undoUninstallHint': 'Uninstall the extension separately: pi remove {source}',
  'adapters.pi.setupDone': 'pi configured; takes effect in new sessions (or /reload).',
  'adapters.pi.installExtensionHint': 'Next, install the extension: pi install {source}',
  'adapters.pi.inspect.missingProfile':
    'Missing server URL and API key from kioku setup pi; extension will not run: run kioku setup pi',
  'adapters.pi.inspect.extensionOk': 'pi kioku extension is installed',
  'adapters.pi.inspect.extensionMissing':
    'pi kioku extension is not installed: pi install {source}',
  'adapters.pi.inspect.mcpShadowing':
    '{files} defines a kioku MCP server that overrides the one registered by the extension: remove it',
  'adapters.pi.inspect.mcpRegistered': 'MCP server is registered by the extension at session start',
  'adapters.pi.inspect.noBuiltinMemory': 'pi has no built-in long-term memory to disable',

  'adapters.omp.undoUninstallHint':
    'To uninstall the extension directory: remove {dir} (or run kioku uninstall omp)',
  'adapters.omp.setupDone': 'Oh My Pi configured; start a new session to apply.',
  'adapters.omp.installExtensionHint':
    'Next, install the managed extension: run kioku connect omp (or kioku upgrade omp)',
  'adapters.omp.inspect.missingProfile':
    'Missing server URL and access key from kioku setup omp; extension will not run: run kioku setup omp',
  'adapters.omp.inspect.extensionOk': 'Oh My Pi kioku extension is installed',
  'adapters.omp.inspect.extensionMissing':
    'Oh My Pi kioku extension is not installed: run kioku connect omp (or kioku upgrade omp) to install it',
  'adapters.omp.inspect.mcpShadowing':
    '{files} manually defines a kioku MCP server, duplicating native tools bridged by the extension: remove it',
  'adapters.omp.inspect.toolsBridged':
    'Extension bridges native tools via local tool cache without storing plaintext credentials in omp config',
  'adapters.omp.inspect.builtinMemoryOn':
    'Oh My Pi built-in memory is enabled in {file} (memory.backend: {backend}); set it to off to avoid duplicate recording with Kioku',
  'adapters.omp.inspect.builtinMemoryOff':
    'Oh My Pi built-in memory is disabled (memory.backend: off)',
  'adapters.omp.inspect.sharedPiAgentDir':
    'PI_CODING_AGENT_DIR causes Oh My Pi and pi to share directory {dir}; use PI_CONFIG_DIR or OMP_PROFILE to isolate',

  'adapters.zcode.installHintLocal':
    'Run kioku connect zcode to auto-enable, add local path {path} in the ZCode desktop plugin marketplace, or run manually:\n  zcode plugins marketplace add {quotedPath}\n  zcode plugins install kioku@kioku\n  zcode plugins enable kioku@kioku',
  'adapters.zcode.installHintGeneric':
    'Run kioku connect zcode to auto-install and enable the plugin (desktop-only users can add the local plugin directory in ZCode plugin marketplace, or clone lonelyman0108/kioku-plugins and run zcode plugins marketplace add / install / enable on plugins/zcode)',
  'adapters.zcode.undoUninstallHint':
    'Uninstall the plugin separately: zcode plugins uninstall kioku@kioku && zcode plugins marketplace remove kioku (desktop-only users can uninstall in ZCode plugin manager)',
  'adapters.zcode.undoCleanedCache': 'Cleaned managed ZCode plugin cache directory {dir}',
  'adapters.zcode.setupDone': 'ZCode configured; restart ZCode or start a new session to apply.',
  'adapters.zcode.installPluginHint': 'Next, install and enable the plugin: {hint}',
  'adapters.zcode.inspect.missingProfile':
    'Missing server URL and API key from kioku setup zcode; plugin will not run: run kioku setup zcode',
  'adapters.zcode.inspect.pluginOk': 'ZCode kioku plugin is enabled',
  'adapters.zcode.inspect.pluginMissing': 'ZCode kioku plugin is not enabled: {hint}',
  'adapters.zcode.inspect.workspaceMemoryNote':
    'If built-in workspace memory is enabled in ZCode settings, disable it to avoid duplicate recording with Kioku',

  'adapters.common.emptyFileRemoved':
    'Removed empty config file {file} (did not exist before setup)',
  'adapters.common.undoBackupHint':
    'Original backup remains at {file}.kioku-backup (compare or remove manually if unneeded)',
  'adapters.common.undoMarketplaceRemoveHint':
    'Could not remove plugin marketplace automatically; run manually: {cmd}',
  'adapters.claude.undoKeptDisabled':
    'Claude Code auto memory was already disabled before setup; leaving {file} unchanged',
  'adapters.codex.undoMemoriesRestored': '  features.memories: false → true',
  'adapters.codex.undoMemoriesRestoredNote':
    'Restored Codex built-in Memories to its previous state (true).',
  'adapters.gemini.undoRemoveMcpOnly':
    '{file}: remove mcpServers.kioku (keep pre-existing save_memory exclusion)',
  'adapters.agy.undoRestorePluginConfig': '{file}: restored plugins.kioku to its previous state',
  'adapters.agy.undoRestorePluginConfigPlan': '{file}: restore plugins.kioku to its previous state',
  'adapters.hermes.undoRestoredExact': 'Restored Hermes memory settings to their previous state.',
  'adapters.openclaw.undoRestoredSlot':
    'Restored OpenClaw memory slot to {slot}; restart the gateway to apply.',
  'adapters.openclaw.undoSlotCheckFailedTarget':
    'Unable to inspect OpenClaw memory slot (openclaw plugins inspect failed): check with openclaw config get {slot} and if still kioku, run\n  openclaw config set {slot} {target}',
  'adapters.opencode.undoRemovePluginJsonc':
    '{file}: remove {plugin} from plugin list (rewriting JSONC strips comments and trailing commas)',
  'adapters.opencode.undoCacheResidue':
    'Detected leftover OpenCode plugin cache directory: {dir} (removed automatically on uninstall, or delete manually)',
} as const satisfies Record<keyof typeof zhCN, string>
