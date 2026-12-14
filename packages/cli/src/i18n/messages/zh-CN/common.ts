// CLI 公共文案（简体中文）

export const commonMessages = {
  'common.listSeparator': '、',
  'common.cancelled': '操作已取消',
  'common.yes': '是',
  'common.no': '否',
  'common.none': '无',
  'common.unknown': '未知',
  'common.auto': '跟随系统',
  'common.locale.zh-CN': '简体中文',
  'common.locale.zh-TW': '繁體中文',
  'common.locale.en': 'English',
  'common.localeWithCode': '{name}（{code}）',
  'common.errorPrefix': 'kioku：{message}',
  'common.subcommandErrorPrefix': 'kioku {name}：{message}',
  'common.unknownSubcommand': 'kioku：不认识的子命令 {sub}',
  'common.invalidLocale': '不支持的语言 {value}（可选：auto、zh-CN、zh-TW、en）',
  'common.missingLangValue': '{flag} 后面要写语言代码（auto、zh-CN、zh-TW、en）',

  // index.ts
  'common.index.overview': `用法：kioku <子命令> [参数…]

日常记忆读写：
  search      召回相关记忆，支持交互展开详情与 --json
  get         按短 ID 或标题读取单条记忆与关联双链
  ls          按主题、项目、环境、场域、客户端或类型分组浏览记忆目录
  add         写入新正式记忆（支持管道输入、编辑器与场景标签）
  edit        修改记忆属性、正文或场景标签
  delete      软删除单条记忆（别名 rm）
  boot        预览会话启动加载的常驻记忆与近期会话摘要

客户端与接入管理：
  status      查看服务端连接状态与本机各客户端接入概况（支持 --check-update / --json）
  connect     一站式接入：浏览器授权、配置写入、安装插件与 MCP 握手测试
  disconnect  断开一个或多个客户端的配置接入（保留插件，加 --purge 一并卸载）
  uninstall   完整卸载一个或多个客户端的插件与 Kioku 配置（支持 --all / --dry-run）
  upgrade     检查或升级已安装插件、同步托管配置并刷新 MCP 缓存（--check [--json]）
  migrate     识别并迁移旧版插件来源、缓存与已失效访问密钥
  doctor      诊断地址、访问密钥权限与各客户端配置（支持 --all / --json）
  clean       检测并卸载冲突的记忆工具（Lore 及常见记忆 MCP）

自动化、本机服务与凭据：
  login       用浏览器授权签发访问密钥并配好单个客户端
  setup       停用客户端自带的长期记忆，由 Kioku 接管
  install     批量接入多个客户端，访问密钥从环境变量读（脚本用）
  import      把客户端自带的本地长期记忆迁进 Kioku
  local       使用 Docker Compose 管理本机 Kioku 服务（up / down / status / logs）
  open        在默认浏览器中打开 Kioku 管理界面
  cred        列出、创建或更新托管加密凭据（ls / set）
  run         向 Kioku 取凭据的值，放进环境变量交给命令
  lang        查看或设置命令行与插件的显示语言（zh-CN / zh-TW / en / auto）

常用全局参数：--lang / --locale 临时指定显示语言，--version / -v 查看版本号，--help / -h 查看帮助。
在终端里不带参数运行 kioku 是交互式控制台：浏览各客户端现状并按需完成接入、诊断与迁移。
各子命令的说明：kioku <子命令> --help
`,

  // api.ts
  'common.api.notKioku': '不像 Kioku（HTTP {status}）',
  'common.api.unknownVersion': '版本未知',
  'common.api.olderServer':
    '服务端版本过旧（{version}），当前命令行需要新版服务端：先升级服务端，或者改用旧版命令行',
  'common.api.newerServer':
    '服务端的接口是第 {generation} 代，比当前命令行新：升级命令行（npx @kioku-memory/cli@latest）',
  'common.api.unavailable': 'Kioku 的数据库暂时无法连接：稍后再试，或者让管理员查看服务端日志',
  'common.api.databaseFailed':
    'Kioku 的数据库检查未通过（配置、扩展或主密钥异常）：前往管理界面查看诊断详情或检查服务端日志',
  'common.api.httpStatus': 'Kioku 返回 HTTP {status}',
  'common.api.invalidResponse': 'Kioku 的响应格式不对',

  // files.ts
  'common.files.readFailed': '无法读取 {file}（{kind}）',
  'common.files.notJsonObject': '{file} 不是 JSON 对象，没有改动它',
  'common.files.changedConcurrently': '{file} 刚被别的程序改过，没有写入：重新运行一次',
  'common.files.writeFailed': '无法写入 {file}（{kind}）',

  // target.ts
  'common.target.missingServerUrl': '要给服务地址：--server-url https://kioku.example.com',
  'common.target.missingApiKey': '没有给访问密钥：设置 KIOKU_API_KEY，或者从标准输入给',
  'common.target.keyValid': '✓ 访问密钥可用：{name}（{prefix}），运行时 {family}',
  'common.target.keyFamilyMismatch':
    '! 这个访问密钥的运行时不是 {expectedFamily}，注入的内容不按 {platformName} 的格式：在管理界面「设置 → 终端与密钥」为 {platformName} 另建一个访问密钥',

  // secret.ts
  'common.secret.subjectApiKey': '访问密钥',
  'common.secret.inputTooLarge': '{subject}输入超出大小上限（{kib} KiB）',
  'common.secret.cancelled': '已取消',
  'common.secret.inputInterrupted': '输入中断了，没有读到{subject}',
  'common.secret.readTerminalFailed': '无法从终端读取{subject}',
  'common.secret.promptSaved': '访问密钥（不回显；直接回车沿用上次的）：',
  'common.secret.promptLogin': '访问密钥（不回显；直接回车改用浏览器授权）：',
  'common.secret.promptPlain': '访问密钥（不回显）：',

  // identity.ts
  'common.identity.platformOptionInvalid': '不认识的 --platform 参数；支持的平台：{supported}',
  'common.identity.platformOptionInvalidWithConfigured':
    '不认识的 --platform 参数；本机已配置的客户端：{configured}（支持的所有平台：{supported}）',
  'common.identity.envPlatformInvalid':
    '环境变量 KIOKU_PLATFORM 的值 {platform} 不可识别；支持的平台：{supported}',
  'common.identity.envPlatformInvalidWithConfigured':
    '环境变量 KIOKU_PLATFORM 的值 {platform} 不可识别；本机已配置的客户端：{configured}（支持的所有平台：{supported}）',
  'common.identity.platformNotConfigured': '尚未配置 {platform}：先运行 kioku connect {platform}',
  'common.identity.serverSetNoClient':
    '已设置服务地址（{url}），但尚未接入客户端：运行 kioku 或 kioku connect 完成授权，或设置 KIOKU_API_KEY',
  'common.identity.notConfigured':
    '尚未配置 Kioku 服务与客户端：运行 kioku 完成配置，或运行 kioku connect / 设置 KIOKU_SERVER_URL 与 KIOKU_API_KEY',
  'common.identity.multipleClients':
    '检测到多个已配置客户端（{clients}），请用 --platform <平台> 指定',
  'common.identity.selectPrompt': '选择要使用的客户端身份',
  'common.identity.platformConfigMissing': '未找到 {platform} 的配置',

  // detection.ts
  'common.detection.surfaceCli': 'CLI',
  'common.detection.surfaceDesktop': '桌面端',
  'common.detection.surfaceIde': 'IDE 扩展',
  'common.detection.surfaceSession': '当前会话',
  'common.detection.surfaceDesktopEmbedded': '桌面端（内置 CLI）',
  'common.detection.surfaceIdeEmbedded': 'IDE 扩展（内置 CLI）',
  'common.detection.surfaceNoteDsh': '按 profile 隔离',
  'common.detection.surfaceNoteShared': '共用配置',
  'common.detection.surfaceWithNote': '{labels}（{note}）',

  // platforms.ts install guides
  'common.platforms.claudeCode.where':
    '在 Claude Code 会话（终端 / IDE 扩展 / 桌面端 Code 标签页）里',
  'common.platforms.claudeCode.after':
    '地址与访问密钥已写入 ~/.config/kioku/claude-code.json（也可在 /plugin 里另填），新开会话生效',
  'common.platforms.codex.after':
    '打开 Codex，在 /hooks（桌面端在 Settings > Hooks）里信任 kioku 的三个钩子，新开会话生效',
  'common.platforms.pi.after': '新开 pi 会话（或 /reload）生效',
  'common.platforms.omp.after': '新开 Oh My Pi 会话生效（无需写入明文密钥到 omp 配置）',
  'common.platforms.hermes.after': '新开 Hermes 会话生效',
  'common.platforms.openclaw.after': '重启网关之后生效',
  'common.platforms.dsh.after':
    '<profile> 换成要用的 profile（桌面端用 desktop，CLI 用 web、tui 等各装一次），重启 dsh 生效',
  'common.platforms.opencode.after':
    '确认 opencode.json 的 plugin 已包含 @kioku-memory/plugin-opencode（kioku setup opencode 会写入），新开会话生效',
  'common.platforms.gemini.after':
    '重启 Gemini CLI 生效（MCP 与停用 save_memory 已由 kioku setup gemini 配好）',
  'common.platforms.agy.after': '新开会话生效（MCP 服务已由 kioku setup agy 写进 mcp_config.json）',
  'common.platforms.zcode.after':
    '重启 ZCode 或新开会话生效（MCP 桥接已随插件内置，地址与访问密钥保存在本机配置）',

  // clean.ts
  'common.clean.usage': `用法：kioku clean [平台] [--tool <工具>] [--dry-run] [-y|--yes]

检测并卸载与 Kioku 冲突的记忆工具（Lore 及常见记忆 MCP）。
只清理目标平台上的接入配置或插件挂载，不删服务端数据目录。

  [平台]         {platforms}；不写时扫描全部平台
  --tool <工具>  只清理指定工具：{tools}
  --dry-run      只列出发现的冲突，不修改文件
  -y, --yes      不问，直接清理（不在终端里运行时要带上）
`,
  'common.clean.missingTool': '--tool 后面要写工具名',
  'common.clean.unknownTool': '不认识的工具 {tool}，可以用的：{tools}',
  'common.clean.unknownOption': '不认识的选项 {arg}',
  'common.clean.tooManyPlatforms': '最多写一个平台',
  'common.clean.unknownPlatform': '不认识的平台 {platform}，可以用的：{platforms}',
  'common.clean.noneFoundPlatform': '{name}：没有发现冲突的记忆工具',
  'common.clean.noneFoundAll': '没有发现冲突的记忆工具',
  'common.clean.foundHeader': '发现以下冲突或疑似项：',
  'common.clean.dryRunDone': '没有改动（--dry-run）',
  'common.clean.noneRemovable': '没有可自动卸载的项，请按上面的提示手动处理。',
  'common.clean.nonTtyRequiresYes': '不在终端里运行时要带 --yes 才清理；先用 --dry-run 看计划',
  'common.clean.confirmPrompt': '清理以上 {count} 项冲突？[y/N] ',
  'common.clean.noChanges': '没有改动',
  'common.clean.done': '清理完成，重启对应平台后生效。',
  'common.clean.remainingWarnings': '另有 {count} 项需按上方提示手动处理。',

  // setup.ts
  'common.setup.usage': `用法：kioku setup <平台> [--dry-run] [--undo] [--server-url <地址>] [--no-check] [--remove-conflicts]

把平台交给 Kioku 接管：停用平台自带的长期记忆，并写下服务地址与访问密钥（{setupPlatforms}）。

  <平台>               {platforms}
  --dry-run            只显示要改什么，不写文件
  --undo               改回去：重新启用平台自带的长期记忆，删掉写下的地址与访问密钥
  --server-url <地址>  Kioku 的服务地址，例如 https://kioku.example.com（也可以用 KIOKU_SERVER_URL）
  --no-check           不先连一次 Kioku 核对地址与访问密钥
  --remove-conflicts   先卸载平台上已有的冲突记忆工具（Lore 及常见记忆 MCP）再继续

访问密钥不写在命令行上：从 KIOKU_API_KEY 读，或者从标准输入读；在终端里运行时会提示输入（不回显），
直接回车就改用浏览器授权（同 kioku login）。
Claude Code 不带 --server-url 运行时仅停用自动记忆。
只改平台设置里和 Kioku 有关的几项，第一次改之前把原来的文件备份成同目录下的 <文件名>.kioku-backup（已有备份时不覆盖）。
改完新开会话生效。本地已有的记忆文件不会被删掉。
`,
  'common.setup.missingServerUrlValue': '--server-url 后面要写地址',
  'common.setup.needOnePlatform': '要写一个平台',
  'common.setup.pluginManagedConfig':
    '{name} 的地址与访问密钥在它自己的插件配置里填，不用 --server-url、--no-check',
  'common.setup.unsupported': '平台 {id} 不支持自动配置',

  // doctor.ts
  'common.doctor.usage': `用法：kioku doctor [平台] [--all] [--json]

检查 Kioku 的地址与访问密钥、访问密钥的权限，以及客户端的配置（插件是否启用、自带的长期记忆是否已停用）。

  [平台]  {platforms}；不写时按当前所在的会话认，否则检查全部已安装或已配过的客户端
  --all   检查全部受支持的客户端
  --json  以 JSON 格式输出结果（不含访问密钥）

有问题的项以 ✗ 开头，这时退出码为 1。
`,
  'common.doctor.allConflictWithPlatform': '--all 不能和具体平台名一起写',
  'common.doctor.claudeNotConfigured':
    '尚未配置 Claude Code：运行 kioku login claude-code 或 kioku setup claude-code，或在 /plugin 里填写',
  'common.doctor.platformNotConfigured': '尚未配置 {name}：运行 kioku setup {id}',
  'common.doctor.envKeyNotConfigured':
    '尚未配置 Kioku 访问密钥或客户端：运行 kioku 打开控制台或 kioku connect，或设置 KIOKU_API_KEY',
  'common.doctor.envNotConfigured':
    '尚未配置 Kioku 服务地址与客户端：运行 kioku 打开控制台配置，或运行 kioku connect / 设置 KIOKU_SERVER_URL 与 KIOKU_API_KEY',
  'common.doctor.address': '地址 {url}',
  'common.doctor.addressWithFile': '地址 {url}（{file}）',
  'common.doctor.keyValid': '访问密钥可用：{name}（{prefix}），运行时 {family}',
  'common.doctor.serverBuild': '服务端构建：{build}',
  'common.doctor.serverLocale': '服务端语言：{locale}',
  'common.doctor.account': '账号：{account}',
  'common.doctor.writePermission': '写入权限：{value}',
  'common.doctor.writable': '可写',
  'common.doctor.readonly': '只读',
  'common.doctor.credPermission': '凭据权限：{value}',
  'common.doctor.credInjectOnly': '仅注入',
  'common.doctor.credReveal': '注入与读取明文',
  'common.doctor.credInstanceDisabled': '实例已停用',
  'common.doctor.denied': '禁止',
  'common.doctor.defaultEnvs': '默认环境：{envs}',
  'common.doctor.realmScope': '场域范围：{value}',
  'common.doctor.realmUnlimited': '不限',
  'common.doctor.realmNone': '无（仅通用）',
  'common.doctor.keyFamilyMismatch':
    '这个访问密钥的运行时不是 {expectedFamily}，注入的内容不按 {platformName} 的格式：在管理界面「设置 → 终端与密钥」为 {platformName} 另建一个访问密钥',
  'common.doctor.unidentifiedClient':
    '没有认出客户端，只查了地址与访问密钥；要查具体配置，写上平台：{platforms}',
  'common.doctor.legacySource': '旧插件来源：{detail}（运行 kioku migrate 迁移）',
  'common.doctor.outdatedPlugin':
    '插件过旧：{detail}（运行 kioku migrate 或 kioku upgrade {id} 更新）',
  'common.doctor.conflictFound': '发现冲突的记忆工具（{tool}）：{summary}',
  'common.doctor.conflictFoundWithHint': '发现冲突的记忆工具（{tool}）：{summary}（{hint}）',
  'common.doctor.cleanConflictHint': '清理冲突：运行 kioku clean {id}',

  // install.ts
  'common.install.usage': `用法：kioku install --platforms <平台,…> [--server-url <地址>] [-y] [--dry-run]

把几个平台一起接到 Kioku（给脚本用；在终端里直接运行 kioku 是交互式的向导）。
每个平台的访问密钥从它的环境变量读，没给的平台跳过：

{envVars}

  --platforms <平台,…>  逗号分隔：{platforms}
  --server-url <地址>   Kioku 的服务地址（也可以用 KIOKU_SERVER_URL）
  -y, --yes             不问，直接写（在终端里运行时默认先列计划再确认）
  --dry-run             只列计划，不写
  --remove-conflicts    接入前先卸载各平台上已有的冲突记忆工具（Lore 及常见记忆 MCP）

各平台照 kioku setup 写下地址与访问密钥、停用自带的长期记忆。
插件需另行安装：最后列出要运行的命令，装好之后运行 kioku doctor <平台> 检查。
`,
  'common.install.missingOptionValue': '{arg} 后面要写值',
  'common.install.unknownArg': '不认识的参数 {arg}',
  'common.install.missingPlatforms': '要写平台：--platforms codex,pi',
  'common.install.missingEnvVar': '没有 {name}',
  'common.install.invalidEnvVar': '{name}：{problem}',
  'common.install.serverLine': 'Kioku：{url}',
  'common.install.planSkip': '  跳过  {name}（{reason}）',
  'common.install.planConnect': '  接入  {name}：写下地址与访问密钥，停用自带的长期记忆',
  'common.install.conflictRemoveFirst': '先卸载再接入',
  'common.install.conflictCleanHint': '需先清理：运行 kioku clean {id} 或加 --remove-conflicts',
  'common.install.planConflict': '  冲突  {name}：发现 {tools}（{action}）',
  'common.install.planWarning': '  提示  {name}：{tool} {summary}',
  'common.install.dryRunDone': '没有写入（--dry-run）',
  'common.install.noneToConnect': '没有要接入的平台：按上面的变量名给出访问密钥',
  'common.install.confirmWithConflicts': '先卸载发现的冲突并接入这 {count} 个平台？[y/N] ',
  'common.install.confirmConnect': '接入这 {count} 个平台？[y/N] ',
  'common.install.notWritten': '没有写入',
  'common.install.conflictBlocked':
    '存在冲突（{tools}）：运行 kioku clean {id}，或加 --remove-conflicts',
  'common.install.conflictCleanIncomplete': '清理冲突没有全部成功',

  // connect.ts
  'common.connect.orphanClientSuffix': '（客户端 {name}）',
  'common.connect.orphanHint':
    '访问密钥已经签发、但没有写下：到管理界面的「设置 → 终端与密钥」吊销它{client}，解决上面的问题后重新运行',
  'common.connect.unsupportedConfigure': '平台 {id} 不支持自动写入配置',
  'common.connect.batchNotice': '一次最多申请 {max} 个平台：分 {batches} 批，每批确认一次',
  'common.connect.batchRequest': '这次申请 {count} 个平台：{names}',
  'common.connect.notSelectedOnPage': '确认页上没有勾选',
  'common.connect.legacyPlatformAuth': '{name}：浏览器授权',
  'common.connect.status.connected': '已接入',
  'common.connect.status.manual': '待完成',
  'common.connect.status.skipped': '跳过',
  'common.connect.status.failed': '失败',
  'common.connect.resultClient': '客户端 {name}',
  'common.connect.resultWithDetail': '{name}（{detail}）',
  'common.connect.resultLine': '{status}：{names}',
  'common.connect.defaultWhere': '在终端里',
  'common.connect.dshWhereInstallCmd':
    '先在 DeepSeek Harness 桌面端菜单点击「Manage dsh Command…」安装命令，退出桌面端后在终端里',
  'common.connect.dshWhereQuitDesktop': '先退出 DeepSeek Harness 桌面端后在终端里',
  'common.connect.codexWhereIde': '在终端里（使用 IDE 扩展内置 CLI）',
  'common.connect.codexWhereDesktop': '在终端里（使用桌面端内置 CLI）',
  'common.connect.zcodeDesktopAfter':
    '纯桌面端也可在 ZCode 插件市场添加本地路径 {path} 安装并启用 kioku@kioku；{after}',
  'common.connect.stepHeader': '{name}（{where}运行）',
  'common.connect.stepServerUrl': '  服务地址填：{url}',
  'common.connect.stepAfter': '  然后：{after}',
  'common.connect.pluginStepsHeader': '接下来自己装插件，装好之后再运行 kioku 看状态：',

  // login.ts
  'common.login.usage': `用法：kioku login <平台> [--server-url <地址>] [--no-browser] [--remove-conflicts]

用浏览器授权给这个平台签发一个访问密钥并配好，不用手动复制：终端显示一个确认码，
在 Kioku 管理界面的确认页输入它，选好场域、环境与权限后确认。

  <平台>               {platforms}
  --server-url <地址>  Kioku 的服务地址，例如 https://kioku.example.com（也可以用 KIOKU_SERVER_URL；配过的沿用上次的）
  --no-browser         不自动打开浏览器，只显示地址
  --remove-conflicts   先卸载平台上已有的冲突记忆工具（Lore 及常见记忆 MCP）再继续

只在自己刚运行了这条命令时确认：确认之后，这台机器会拿到一个能按所选权限读写记忆的访问密钥。
`,
  'common.login.orphanHint':
    '如果确认页上已经点了确认，可能已经签发了一个没被取走的访问密钥：到管理界面的「设置 → 终端与密钥」吊销它，再重新运行',
  'common.login.legacyServer': '服务端版本较旧，需要逐个确认',
  'common.login.rejected': 'Kioku 拒绝了这次申请',
  'common.login.rejectedWithReason': 'Kioku 拒绝了这次申请：{reason}',
  'common.login.unsupportedRuntimeFamily':
    '当前 Kioku 服务端暂不支持 {name}（runtimeFamily: {family}）：请升级 Kioku 服务端后重试',
  'common.login.unsupportedByServer':
    '这个 Kioku 还不支持浏览器授权：升级服务端，或者用 kioku setup 手动填访问密钥',
  'common.login.tooManyPending': '待确认的申请太多，稍后再试',
  'common.login.denied': '申请被拒绝了，或者确认之后确认人的权限变了：没有签发访问密钥',
  'common.login.expiredAfterMissed': '申请已经不在了，没有取到访问密钥。{hint}',
  'common.login.expired': '申请过期了，没有等到确认：重新运行 kioku login',
  'common.login.withHint': '{message}。{hint}',
  'common.login.approvedClient': '✓ 已确认：客户端 {name}（{slug}）',
  'common.login.batchLimit': '一次申请 1 到 {max} 个平台',
  'common.login.approvedMany': '✓ 已确认，签发了 {count} 个访问密钥',
  'common.login.approvedNone': '✗ 已确认，但没有签发访问密钥',
  'common.login.pluginManagedKey': '{name} 的访问密钥在它自己的插件配置里填，不走 kioku login',

  // local.ts
  'common.local.unrecognizedVersion': '版本号认不出',
  'common.local.timeout': '超时',
  'common.local.networkError': '网络错误',
  'common.local.tagNoteEdge':
    '# 没取到最新的正式版，用的是 main 上最新的提交（edge），不保证稳定；改成版本号（如 0.1.0）固定下来',
  'common.local.tagNoteRelease':
    '# 固定在 {imageTag}（生成时的最新正式版）。升级时改这里，再 docker compose pull && docker compose up -d',
  'common.local.targetExistsUnreadable': '无法写入 {file}（目标已存在且不可读取）',
  'common.local.downloadFailed': '下载 {url} 失败（{reason}）',
  'common.local.mkdirFailed': '无法创建目录 {dir}（{kind}）',
  'common.local.dockerNotFound': '没有找到 docker 命令',
  'common.local.composeUpFailed': 'docker compose up 没有成功：\n{tail}',

  // sources.ts
  'common.sources.emptyContent': '没有内容',
  'common.sources.contentTooLong': '正文超过 {max} 个字，拆开后再导入',
  'common.sources.untitledMemory': '未命名记忆',
  'common.sources.isSymlink': '是符号链接，不读',
  'common.sources.notRegularFile': '不是普通文件',
  'common.sources.fileTooLarge': '文件太大，不读',
  'common.sources.unreadableFile': '无法读取这个文件',
  'common.sources.notTextFile': '不是文本文件',
  'common.sources.unterminatedFrontmatter': '文件头没有结尾的 ---，分不清哪些是正文',
  'common.sources.sectionSuffix': '{source}（第 {index} 段）',
  'common.sources.hermesMemoryTitle': 'Hermes 的记忆',
  'common.sources.hermesUserTitle': 'Hermes 记下的个人偏好',
  'common.sources.openclawDailyWithSuffix': '{date} 的笔记（{suffix}）',
  'common.sources.openclawDaily': '{date} 的笔记',
  'common.sources.openclawMemoryTitle': 'OpenClaw 的记忆',
  'common.sources.openclawUserTitle': 'OpenClaw 记下的个人偏好',
  'common.sources.name.claudeCode': 'Claude Code 的自动记忆',
  'common.sources.name.hermes': 'Hermes 的记忆文件',
  'common.sources.name.openclaw': 'OpenClaw 工作区的记忆文件',
  'common.sources.unsupported.codex':
    'Codex 自带的 Memories 存在它自己的数据库里，格式未公开，无法迁移；它在本地默认处于关闭状态',
  'common.sources.unsupported.pi': 'pi 没有自带的长期记忆',
  'common.sources.unsupported.omp': 'Oh My Pi 内置记忆默认关闭，暂不支持直接迁移其内部存储',
  'common.sources.unsupported.dsh': 'DeepSeek Harness 没有自带的长期记忆',
  'common.sources.unsupported.opencode': 'OpenCode 没有自带的长期记忆文件',
  'common.sources.unsupported.gemini': 'Gemini CLI 没有自带的独立长期记忆目录',
  'common.sources.unsupported.agy': 'Antigravity 没有自带的长期记忆文件',
  'common.sources.unsupported.zcode': 'ZCode 没有自带的可迁移长期记忆文件',

  // import.ts
  'common.import.usage': `用法：kioku import --from <来源> [--path <目录>] [--platform <平台>]
                [--dry-run] [-y|--yes] [--select] [--overwrite]

把客户端自带的本地长期记忆迁进 Kioku：先列出每条将写入的标题与场景标签，确认之后才写。

  --from <来源>      {sources}
  --path <目录>      不用默认的位置时指明（Claude Code 是 projects 目录或某个项目的 memory 目录）
  --platform <平台>  使用已配置客户端的地址与访问密钥（{platforms}）；省略时自动解析身份或环境变量
  --dry-run          只列出计划，不写
  -y, --yes          不问，直接写（不在终端里运行时要带上）
  --select           在交互式终端里逐条勾选本次要写入的记忆子集
  --overwrite        Kioku 里同名记忆已经有、内容不一样的也覆盖（默认跳过）

本地的文件不删、不改。重复运行不会重复写：已经迁过、内容没变的会跳过。
未指定 --platform 时按环境变量 KIOKU_SERVER_URL/KIOKU_API_KEY 或本机已配置的默认客户端身份解析。
指令文件（AGENTS.md、CLAUDE.md）不是记忆，不迁。
`,
  'common.import.missingFrom': '要写来源：--from <来源>',
  'common.import.unknownSource': '不认识的来源 {from}，可以用的：{sources}',
  'common.import.invalidPlatform': '--platform 只收本机保存了配置的客户端，可以用的：{platforms}',
  'common.import.readonlyKey': '当前访问密钥为只读，无法写入记忆',
  'common.import.readFailed': '读取失败',
  'common.import.writeFailed': '写入失败',
  'common.import.kind.new': '新建',
  'common.import.kind.same': '已有，内容一样',
  'common.import.kind.differs': '已有，内容不一样',
  'common.import.pendingReadFailed': '{count} 条读取失败',
  'common.import.headerTarget': 'Kioku：{url}，账号 {account}，访问密钥 {keyName}（{prefix}）',
  'common.import.sourceNotFound': '未找到{name}：{root} 不是目录，用 --path 指明位置',
  'common.import.sourceHeader': '来源：{name}（{root}）',
  'common.import.noMemories': '没有可以迁的记忆',
  'common.import.duplicateTitle': '和前面的一条重名 {title}',
  'common.import.readFailedKind': '读取失败（{reason}）',
  'common.import.skippedItem': '不迁  {source}\n    {reason}',
  'common.import.overwriteNote': '覆盖',
  'common.import.skipOverwriteNote': '跳过，要覆盖加 --overwrite',
  'common.import.summary':
    '新建 {created} 条，已有且一样 {same} 条，已有但不一样 {differs} 条（{overwriteNote}），不迁 {skipped} 条',
  'common.import.writtenCount': '写入 {count} 条',
  'common.import.failedItem': '没有写入  {title}\n    ← {source}\n    {reason}',
  'common.import.stoppedNote':
    '{reason}：还有 {left} 条没有写，重新运行会接着写（已经写进去的会跳过）',
  'common.import.localUntouched': '本地的文件没有动。',
  'common.import.nothingToWrite': '没有要写的',
  'common.import.selectRequiresTty': '--select 需要在交互式终端中运行',
  'common.import.selectRequiresNode': '--select 需要 Node.js 20.12 以上版本',
  'common.import.selectPrompt': '选择本次要写入的记忆',
  'common.import.nonTtyRequiresYes': '不在终端里运行时要带 --yes 才写；先用 --dry-run 看计划',
  'common.import.confirmWrite': '写入这 {count} 条？[y/N] ',

  // legacy.ts
  'common.legacy.opencodeSource': '旧插件来源 {entry}',
  'common.legacy.opencodeOutdated': '旧版本 OpenCode 插件',
  'common.legacy.dshSource': '旧 DeepSeek Harness 插件来源 {spec}',
  'common.legacy.dshOutdated': '重构前的 DeepSeek Harness 插件',
  'common.legacy.piSource': '旧扩展来源 {pkg}',
  'common.legacy.piOutdated': '重构前的 pi 插件',
  'common.legacy.oldMarketplace': '旧插件市场来源 lonelyman0108/kioku',
  'common.legacy.claudeOutdated': '重构前的 Claude Code 插件',
  'common.legacy.codexOutdated': '重构前的 Codex 插件',
  'common.legacy.agyOutdated': '重构前的 Antigravity 插件',
  'common.legacy.agyVersionOutdated': '旧版本 Antigravity 插件（{version}）',
  'common.legacy.ompOutdated': '旧版本 Oh My Pi 扩展',
  'common.legacy.ompVersionOutdated': '旧版本 Oh My Pi 扩展（{version}）',
  'common.legacy.geminiOutdated': '重构前的 Gemini CLI 扩展',
  'common.legacy.hermesOutdated': '重构前的 Hermes 记忆插件',
  'common.legacy.openclawOutdated': '旧版本 OpenClaw 插件',
  'common.legacy.zcodeVersionOutdated': '旧版本 ZCode 插件（{version}）',
  'common.legacy.openclawStaleCache': '包含旧版工具清单的 OpenClaw 插件缓存',
  'common.legacy.ompStaleCache': '包含旧版工具清单的 Oh My Pi 扩展缓存',
  'common.legacy.claudeRemoved': '已移除 Claude Code 旧插件市场来源（{names}）',
  'common.legacy.claudeRemoveFailed': '未能自动移除 Claude Code 旧插件市场来源，请在会话内手动移除',
  'common.legacy.claudeNoCmd': '未找到 claude 命令，请在 Claude Code 会话内先移除旧插件市场来源',
  'common.legacy.codexRemoved': '已移除 Codex 旧插件市场来源（{names}）',
  'common.legacy.codexRemoveFailed': '未能自动移除 Codex 旧插件市场来源，请手动执行移除命令',
  'common.legacy.codexNoCmd': '未找到 codex 命令，请手动移除旧插件市场来源',
  'common.legacy.opencodeReplaced': '已将 {file} 中的旧插件来源替换为 {plugin}',
  'common.legacy.piRemoved': '已移除 pi 旧版扩展来源',
  'common.legacy.piRemoveFailed': '未能自动移除 pi 旧版扩展，请手动执行',
  'common.legacy.piNoCmd': '未找到 pi 命令，请手动移除旧版扩展',

  // installer.ts
  'common.installer.labelAgy': ' Antigravity 插件',
  'common.installer.labelGemini': ' Gemini CLI 扩展',
  'common.installer.labelZcode': ' ZCode 插件',
  'common.installer.labelOmp': ' Oh My Pi 扩展',
  'common.installer.manualDirExists': '{label}目录已存在（手动管理：{dir}）',
  'common.installer.alreadyInstalledVersion': '{label}已安装（版本 {version}）',
  'common.installer.bundleInstalled': '已安装{label}到 {dir}',
  'common.installer.bundleUpgraded': '已更新{label}到 {dir}',
  'common.installer.agyReenabled': '已重新启用 Antigravity 插件（已解除 config.json 中的禁用状态）',
  'common.installer.agyEnabledSuffix': '{message}（并已在 config.json 中启用）',
  'common.installer.agyT3Synced':
    '已同步 kioku 插件链接到 {count} 个 T3 Code 的 Antigravity 配置目录',
  'common.installer.agyT3SyncedSuffix': '{message}（并已同步 {count} 个 T3 Code 配置目录）',
  'common.installer.unknownPlatform': '不认识的平台 {id}',
  'common.installer.alreadyInstalled': '{name} 插件已安装',
  'common.installer.opencodeUpgraded': '已更新 {count} 处 OpenCode 插件配置为 {plugin}',
  'common.installer.opencodeUpgradedWithCache':
    '已更新 {count} 处 OpenCode 插件配置为 {plugin}，并已清理旧缓存',
  'common.installer.opencodeCacheCleared':
    '已清理旧版 OpenCode 插件缓存，重启 OpenCode（桌面端或 CLI）后将自动拉取最新版',
  'common.installer.opencodeRegistered':
    'OpenCode 已在 opencode.json 中登记插件（重启桌面端或 CLI 生效）',
  'common.installer.opencodeRunConnect':
    '运行 kioku connect opencode（或 kioku setup opencode）自动写入 opencode.json',
  'common.installer.claudeInstalled': '已安装 Claude Code 插件',
  'common.installer.claudeUpgraded': '已更新 Claude Code 插件',
  'common.installer.claudeAutoInstallFailed':
    '未能自动安装 Claude Code 插件，请在 Claude Code 会话内手动执行',
  'common.installer.claudeAutoUpgradeFailed':
    '未能自动更新 Claude Code 插件，请在 Claude Code 会话内手动执行',
  'common.installer.claudeNoCmdApp':
    '未找到可执行 claude 命令，请在 Claude Code（IDE 扩展或桌面端 Code 标签页）会话内运行以下命令',
  'common.installer.claudeNoCmd': '未找到 claude 命令，请在 Claude Code 会话内运行以下命令',
  'common.installer.codexInstalled':
    '已安装 Codex 插件（打开 Codex 在 /hooks 或桌面端 Settings > Hooks 中信任钩子）',
  'common.installer.codexUpgraded':
    '已更新 Codex 插件（打开 Codex 在 /hooks 或桌面端 Settings > Hooks 中信任钩子）',
  'common.installer.codexEmbeddedIdeInstallFailed':
    '未能通过 IDE 扩展内置 Codex CLI 自动安装插件，请手动运行',
  'common.installer.codexEmbeddedIdeUpgradeFailed':
    '未能通过 IDE 扩展内置 Codex CLI 自动更新插件，请手动运行',
  'common.installer.codexEmbeddedDesktopInstallFailed':
    '未能通过桌面端内置 Codex CLI 自动安装插件，请手动运行',
  'common.installer.codexEmbeddedDesktopUpgradeFailed':
    '未能通过桌面端内置 Codex CLI 自动更新插件，请手动运行',
  'common.installer.codexAutoInstallFailed': '未能自动安装 Codex 插件，手动运行',
  'common.installer.codexAutoUpgradeFailed': '未能自动更新 Codex 插件，手动运行',
  'common.installer.codexNoCmdDesktop':
    '未找到可用的 codex 命令（桌面端未检出内置 CLI），请安装 Codex CLI 后手动运行',
  'common.installer.codexNoCmdIde':
    '未找到可用的 codex 命令（IDE 扩展未检出内置 CLI），请安装 Codex CLI 后手动运行',
  'common.installer.codexNoCmd': '未找到 codex 命令，手动运行',
  'common.installer.geminiLinked': '已链接 Gemini CLI 扩展（{dir}）',
  'common.installer.geminiRelinked': '已重新链接 Gemini CLI 扩展（{dir}）',
  'common.installer.geminiInPlaceUpgraded': '已原地更新 Gemini CLI 扩展（{dir}）',
  'common.installer.geminiWinAfter':
    '{after}（Windows 下创建目录链接需开启系统「开发者模式」或改用目录复制）',
  'common.installer.geminiLinkFailed': '未能自动链接 Gemini CLI 扩展，手动运行',
  'common.installer.geminiNoCmd': '未找到 gemini 命令，手动运行',
  'common.installer.piInstalled': '已安装 pi 扩展',
  'common.installer.piUpgraded': '已更新 pi 扩展',
  'common.installer.piInstallFailed': '未能自动安装 pi 扩展，请手动运行',
  'common.installer.piNoCmd': '未找到 pi 命令，请手动运行',
  'common.installer.hermesInstalled': '已安装 Hermes 记忆提供方',
  'common.installer.hermesUpgraded': '已更新 Hermes 记忆提供方',
  'common.installer.hermesInstallFailed': '未能自动安装 Hermes 插件，手动运行',
  'common.installer.hermesNoCmdDesktop':
    '未找到 hermes 命令（Hermes 桌面端安装记忆提供方需使用 hermes CLI，安装后手动运行）',
  'common.installer.hermesNoCmd': '未找到 hermes 命令，手动运行',
  'common.installer.openclawRestarted': '并重启网关',
  'common.installer.openclawRestartHint': '（若网关正在运行，手动执行 openclaw gateway restart）',
  'common.installer.openclawInstalled': '已安装 OpenClaw 插件{note}',
  'common.installer.openclawUpgraded': '已更新 OpenClaw 插件{note}',
  'common.installer.openclawInstallFailed': '未能自动安装 OpenClaw 插件，手动运行',
  'common.installer.openclawNoCmdDesktop':
    '未找到 openclaw 命令（OpenClaw 桌面端需通过 openclaw 命令行安装插件，安装后手动运行）',
  'common.installer.openclawNoCmd': '未找到 openclaw 命令，手动运行',
  'common.installer.zcodeNoCmdDesktop':
    '未找到 zcode 命令（已准备本地插件目录 {dir}）：可在 ZCode 桌面端插件市场添加该本地路径并启用 kioku，或安装 zcode CLI 后手动运行',
  'common.installer.zcodeNoCmd': '未找到 zcode 命令，手动运行',
  'common.installer.zcodeAfterDesktop':
    '纯桌面端可在 ZCode「插件市场」添加本地路径 {dir} 安装并启用 kioku@kioku；{after}',
  'common.installer.zcodeAfterCli':
    '也可在 ZCode 桌面端插件市场添加本地路径 {dir} 安装并启用 kioku；{after}',
  'common.installer.zcodeMarketFailed': '未能自动注册 ZCode 插件市场，手动运行',
  'common.installer.zcodeInstalled': '已安装并启用 ZCode 插件（{dir}）',
  'common.installer.zcodeUpgraded': '已更新并启用 ZCode 插件（{dir}）',
  'common.installer.zcodeInstallFailed': '未能自动安装或启用 ZCode 插件，手动运行',
  'common.installer.dshAlready': 'DeepSeek Harness 插件已安装（profile：{profiles}）',
  'common.installer.dshInstalled': '已安装 DeepSeek Harness 插件（profile：{profiles}）',
  'common.installer.dshUpgraded': '已更新 DeepSeek Harness 插件（profile：{profiles}）',
  'common.installer.dshDoneNote': '（已完成：{profiles}）',
  'common.installer.dshLockHint': '；若桌面端正在运行，请先退出 DeepSeek Harness 桌面端后重试',
  'common.installer.dshAutoInstallFailed':
    '未能自动安装 DeepSeek Harness 的 {profiles} profile 插件{doneNote}{lockHint}',
  'common.installer.dshAutoUpgradeFailed':
    '未能自动更新 DeepSeek Harness 的 {profiles} profile 插件{doneNote}{lockHint}',
  'common.installer.dshDesktopAfter': '请先退出 DeepSeek Harness 桌面端，运行上述命令后重启生效',
  'common.installer.dshNoCmdDesktop':
    '未找到 dsh 命令，请在 DeepSeek Harness 桌面端菜单点击「Manage dsh Command…」安装命令行后，退出桌面端再运行',
  'common.installer.dshNoCmdDesktopAfter':
    '桌面端使用 desktop profile（执行前请先退出桌面端避免锁冲突），CLI 使用 web、tui 等 profile',
  'common.installer.dshNoCmd': '未找到 dsh 命令，请安装 dsh 后在目标 profile 上运行',
  'common.installer.dshPerProfile':
    'DeepSeek Harness 需按 profile 分别安装扩展，请在要使用的 profile 上运行',
  'common.installer.handshakeFailed': '✗ 连通测试失败：{problem}',
  'common.installer.unknownError': '未知错误',
  'common.installer.credInject': '仅凭据注入',
  'common.installer.credReveal': '凭据注入与读取明文',
  'common.installer.credDenied': '禁止凭据',
  'common.installer.credDisabled': '凭据已停用',
  'common.installer.allRealms': '全部场域',
  'common.installer.someRealms': '场域 {realms}',
  'common.installer.generalOnly': '仅通用记忆',
  'common.installer.envNote': ' · 环境 {envs}',
  'common.installer.mcpNote': ' · MCP 工具 {count} 个',
  'common.installer.handshakeOk': '✓ 握手成功：{name}（{prefix}） · 账号 {account}{mcpNote}',

  // conflicts.ts
  'common.conflicts.unknownMemoryTool': '疑似记忆 MCP',
  'common.conflicts.unknownMemoryHint': '未命中已知记忆服务包名，确认不需要后可手动删除',
  'common.conflicts.readFailedSimple': '无法读取 {file}',
  'common.conflicts.jsoncHint': '清理 .jsonc 时会按标准 JSON 重排并去除注释',
  'common.conflicts.jsoncDoneNote': '（已按标准 JSON 重排并去除注释）',
  'common.conflicts.removedFromFile': '已从 {file} 移除 {label}{note}',
  'common.conflicts.missingInFile': '{file} 里的 {name} 已不在',
  'common.conflicts.hookSummary': '{file} 里的 {tool} 钩子',
  'common.conflicts.noHooksInFile': '{file} 已无 hooks',
  'common.conflicts.hookAlreadyGone': '{tool} 钩子已不在',
  'common.conflicts.hookRemoved': '已从 {file} 移除 {tool} 钩子',
  'common.conflicts.symlinkRemoved': '已移除符号链接 {target}',
  'common.conflicts.uninstalledTarget': '已卸载 {target}',
  'common.conflicts.targetGone': '{target} 已不在',
  'common.conflicts.removeFailedTarget': '无法移除 {target}',
  'common.conflicts.dirRemoved': '已移除目录 {target}',
  'common.conflicts.dirUnmanaged': '{summary}（不是符号链接且缺少托管标记，未自动删除）',
  'common.conflicts.unexpectedFileType': '{summary}（非预期文件类型，未自动删除）',
  'common.conflicts.pluginCache': '插件缓存 {path}',
  'common.conflicts.namedHookSummary': '钩子 {hook}（{file}）',
  'common.conflicts.namedHookGone': '{file} 里的钩子 {hook} 已不在',
  'common.conflicts.namedHookRemoved': '已从 {file} 移除钩子 {hook}',
  'common.conflicts.toolNamedHookSummary': '{file} 里的 {tool} 钩子（{hook}）',
  'common.conflicts.toolNamedHookRemoved': '已从 {file} 移除 {tool} 钩子（{hook}）',
  'common.conflicts.fieldEntrySummary': '{file} 的 {field} 里的 {entry}',
  'common.conflicts.fieldGone': '{file} 的 {field} 已不在',
  'common.conflicts.entryGone': '{entry} 已不在',
  'common.conflicts.fieldEntryRemoved': '已从 {file} 移除 {field} 里的 {entry}',
  'common.conflicts.includeOnlySummary': '{file} 的 {field}（{entry}）的 include_only 里的 {item}',
  'common.conflicts.includeOnlyRemoved': '已从 {file} 的 {field} 移除 include_only 里的 {item}',
  'common.conflicts.pluginDir': '插件目录 {dir}',
  'common.conflicts.pluginConfig': '插件配置 plugins.{key}（{file}）',
  'common.conflicts.pluginConfigRemoved': '已从 {file} 移除 plugins.{key}',
  'common.conflicts.pluginConfigGone': '{file} 里的 plugins.{key} 已不在',
  'common.conflicts.geminiExt': 'Gemini 扩展 {dir}',
  'common.conflicts.pluginInFile': '插件 {pluginId}（{file}）',
  'common.conflicts.claudeUninstalled': '已卸载 Claude Code 插件 {pluginId}',
  'common.conflicts.envKeysSummary': '{file} 里的环境变量 {keys}',
  'common.conflicts.envSectionGone': '{file} 里的 env 已不在',
  'common.conflicts.envCleaned': '环境变量已清理',
  'common.conflicts.envRemoved': '已从 {file} 移除 Lore 环境变量',
  'common.conflicts.installedPluginInFile': '已安装插件 {pluginId}（{file}）',
  'common.conflicts.guidanceFile': '指引文件 {file}',
  'common.conflicts.deletedFile': '已删除 {file}',
  'common.conflicts.loreImportLine': '{file} 里的 lore-guidance.md 导入行',
  'common.conflicts.importLineGone': '导入行已不在',
  'common.conflicts.loreImportRemoved': '已从 {file} 移除 lore-guidance.md 导入行',
  'common.conflicts.manualLoreGuidance': '{file} 里仍有手写的 Lore 指引（未自动修改）',
  'common.conflicts.codexPluginUninstalled': '已卸载 Codex 插件 {name}',
  'common.conflicts.codexMarketplaceRemoved': '已移除 Codex 插件市场 {name}',
  'common.conflicts.codexMcpRemoved': '已移除 Codex MCP {name}',
  'common.conflicts.sectionGone': '[{section}] 已不在',
  'common.conflicts.sectionRemoved': '已从 {file} 移除 [{section}]',
  'common.conflicts.codexInlineToml':
    '{file} 里用行内表或带点键定义了 {name}（未自动修改，需手动删掉）',
  'common.conflicts.codexInlineHint': '可运行 {cmd} mcp remove {name}，或手动编辑 config.toml',
  'common.conflicts.marketEntrySummary': '插件市场条目 {name}（{file}）',
  'common.conflicts.noPluginsInFile': '{file} 已无 plugins',
  'common.conflicts.marketEntryRemoved': '已从 {file} 移除插件市场条目 {name}',
  'common.conflicts.localMarketplace': '本地插件市场 {path}',
  'common.conflicts.hooksDir': '钩子目录 {path}',
  'common.conflicts.pluginFile': '插件文件 {target}',
  'common.conflicts.missingManagedMarker': '{target} 没有 {label}托管标记（未自动删除）',
  'common.conflicts.opencodePluginEntry': '{file} 的 plugin 里的 {entry}',
  'common.conflicts.opencodeCompatState': 'OpenCode 兼容回滚状态 {path}',
  'common.conflicts.opencodeCompatRestoreFailed': '恢复 {path} 失败',
  'common.conflicts.opencodeCompatRestored': '已恢复 OpenCode 兼容配置',
  'common.conflicts.opencodeCompatMissingPython':
    '发现 {path}（缺少 python 或辅助脚本，请检查 oh-my-openagent 配置）',
  'common.conflicts.openclawPlugin': 'OpenClaw 插件 {id}（{file}）',
  'common.conflicts.openclawPluginGone': 'OpenClaw 插件 {id} 已不在',
  'common.conflicts.openclawRestartGateway': '（若 OpenClaw 网关或桌面端正在运行，请重启生效）',
  'common.conflicts.openclawRestartDesktop': '（若 OpenClaw 桌面端或网关正在运行，请重启生效）',
  'common.conflicts.openclawCleaned': '已清理 OpenClaw 插件 {id}{note}',
  'common.conflicts.extDir': '扩展目录 {dir}',
  'common.conflicts.piExt': 'pi 扩展 {target}',
  'common.conflicts.piPackageEntry': '{file} 的 packages 里的 {source}',
  'common.conflicts.piExtRemoved': '已移除 pi 扩展 {source}',
  'common.conflicts.ompExt': 'Oh My Pi 扩展 {target}',
  'common.conflicts.ompPluginDup': '{file} 里通过 omp plugin 重复安装了 {pkg}',
  'common.conflicts.ompPluginThirdParty': '{file} 里通过 omp plugin 安装了记忆插件 {pkg}',
  'common.conflicts.ompPluginDupHint': '运行 omp plugin uninstall {pkg} 避免冲突或重复加载',
  'common.conflicts.ompManualDir': '手动维护的 Oh My Pi 扩展目录 {dir}（缺少托管标记）',
  'common.conflicts.ompManualDirHint':
    'kioku upgrade omp 不会覆盖手动目录，如需托管更新请移除后重装',
  'common.conflicts.ompSharedPiDir':
    'PI_CODING_AGENT_DIR 使 Oh My Pi 与 pi 共用目录 {dir}，两边扩展可能互相加载',
  'common.conflicts.ompSharedPiDirHint': '建议改用 PI_CONFIG_DIR 或 OMP_PROFILE 隔离 Oh My Pi 目录',
  'common.conflicts.ompBuiltinMemoryTool': 'Oh My Pi 内置记忆',
  'common.conflicts.ompBuiltinMemorySummary': '{file} 中启用了 memory.backend: {backend}',
  'common.conflicts.ompBuiltinMemoryHint': '建议将 memory.backend 设为 off，避免与 Kioku 重复记录',
  'common.conflicts.packagesGone': 'packages 已不在',
  'common.conflicts.alreadyGone': '已不在',
  'common.conflicts.dshManagedBlock': '{file} 里的 Lore 托管块',
  'common.conflicts.dshManagedBlockGone': 'Lore 托管块已不在',
  'common.conflicts.dshManagedBlockRemoved': '已从 {file} 移除 Lore 托管块',
  'common.conflicts.dshUnmanagedServer': '{file} 里有非托管的 serverName: {name}（未自动修改）',
  'common.conflicts.dshProfilePlugin': 'profile {profile} 插件 {pkg}（{file}）',
  'common.conflicts.dshLockDesktopHint':
    '：若 DeepSeek Harness 桌面端正在运行，请先完全退出后再重试，或手动运行 ',
  'common.conflicts.dshManualHint': '，可手动运行 ',
  'common.conflicts.dshUninstallFailed':
    '卸载 DeepSeek Harness 插件 {pkg}（{profile} profile）没有成功{hint}{cmd}',
  'common.conflicts.dshUninstalled': '已从 DeepSeek Harness（{profile} profile）卸载 {pkg}',
  'common.conflicts.dshNoCmdDesktop':
    '未找到 dsh 命令：在 DeepSeek Harness 桌面端菜单启用 Manage dsh Command，或退出桌面端后运行 {cmd}',
  'common.conflicts.dshNoCmd': '未找到 dsh 命令，手动运行 {cmd}',
  'common.conflicts.hermesSkill': 'Hermes 技能 {target}',
  'common.conflicts.hermesPlugin': 'Hermes 插件 {target}',
  'common.conflicts.hermesEnvKeys': '{file} 里的 {keys}',
  'common.conflicts.hermesProvider': 'Hermes 当前记忆提供方为 {provider}',
  'common.conflicts.hermesClearFailed': '清除 Hermes 的 memory.provider 没有成功',
  'common.conflicts.hermesCleared': '已清除 Hermes 的 memory.provider（原为 {provider}）',
  'common.conflicts.hermesYamlProvider': '{file} 里的记忆提供方为 {provider}',
  'common.conflicts.hermesNoCmdHint':
    '未找到 hermes 命令：请在 Hermes 桌面端设置或 {file} 中修改记忆提供方，或重新接入',
  'common.conflicts.hermesYamlMcp': '{file} 的 mcp_servers.{name}（未自动修改 YAML）',
  'common.conflicts.hermesYamlMcpHint': '手动从 {file} 的 mcp_servers 中移除 {name}',
  'common.conflicts.zcodeDisabledFallback':
    '已从配置禁用 ZCode 插件 {pluginId}（未找到 zcode 命令，请在 ZCode 桌面端插件管理界面彻底卸载）',
  'common.conflicts.zcodeUninstalled': '已卸载 ZCode 插件 {pluginId}',
  'common.conflicts.zcodeUninstallFailed': '卸载 ZCode 插件 {pluginId} 没有成功',
  'common.conflicts.zcodeNoCmdHint':
    '未找到 zcode 命令：可在 ZCode 桌面端插件管理界面卸载 {pluginId}，或安装 CLI 后运行 zcode plugins uninstall {pluginId}',
  'common.conflicts.cleanFailed': '清理失败：{summary}',
  'common.conflicts.prefixClean': '  清理',
  'common.conflicts.prefixNote': '  提示',
  'common.conflicts.formatLine': '{prefix}  [{platform}] {tool}：{summary}{hint}',
  'common.conflicts.ensureFound': '发现冲突的记忆工具（{platformName}）：',
  'common.conflicts.ensureDryRunRemove': '将先清理以上 {count} 项冲突',
  'common.conflicts.ensureDryRunWarn':
    '注意：存在冲突，写入前需先清理（运行 kioku clean {platformId}，或加 --remove-conflicts）',
  'common.conflicts.ensureBlocked':
    '{platformName} 存在冲突的记忆工具，未继续：先运行 kioku clean {platformId}，或加上 --remove-conflicts',
  'common.conflicts.ensureConfirm': '先卸载这些冲突再继续？[y/N] ',
  'common.conflicts.ensureIncomplete': '清理 {platformName} 上的冲突没有全部成功，已停下',
} as const
