// CLI 子命令文案（简体中文）

export const commandMessages = {
  'commands.noWizard': '交互式的向导需要 Node.js 20.12 以上版本。',

  // lang.ts
  'commands.lang.usage': `用法：kioku lang [auto | zh-CN | zh-TW | en] [--json]

查看或设置 Kioku 命令行与插件的显示语言（保存至 config.json）。

  kioku lang          查看当前语言与配置来源（终端下可交互选择）
  kioku lang zh-CN    设为简体中文
  kioku lang zh-TW    设为繁體中文
  kioku lang en       设为 English
  kioku lang auto     恢复跟随系统环境自动检测
  --json              以 JSON 格式输出结果
`,
  'commands.lang.current': '当前语言：{name}（{locale}）',
  'commands.lang.saved': '已将语言偏好设为 {name}（{value}），保存至 {file}',
  'commands.lang.savedAuto':
    '已将语言偏好设为跟随系统（auto），当前解析为 {name}（{locale}），保存至 {file}',
  'commands.lang.tooManyArgs': '最多指定一个语言选项',
  'commands.lang.selectPrompt': '选择显示语言',
  'commands.lang.preferenceAuto': '跟随系统（auto）',
  'commands.lang.preferenceExplicit': '{name}（{value}）',
  'commands.lang.preferenceLine': '已保存偏好：{preference}',
  'commands.lang.sourceLine': '当前来源：{source}',
  'commands.lang.configFileLine': '配置文件：{file}',
  'commands.lang.source.flag': '命令行参数（--lang / --locale）',
  'commands.lang.source.env': '环境变量（KIOKU_LANG / KIOKU_LOCALE）',
  'commands.lang.source.config': '本机配置文件（config.json）',
  'commands.lang.source.system': '系统环境自动检测',
  'commands.lang.source.default': '默认语言',

  // 子命令共用文案
  'commands.common.missingServerUrl': '--server-url 后面要写地址',
  'commands.common.unknownOption': '不认识的选项 {arg}',
  'commands.common.unknownArg': '不认识的参数 {arg}',
  'commands.common.unknownPlatform': '不认识的平台 {arg}，可以用的：{platforms}',
  'commands.common.serverUrlRequired': '要给服务地址：--server-url https://kioku.example.com',
  'commands.common.unknownError': '未知错误',
  'commands.common.httpStatus': 'Kioku 返回 HTTP {status}',
  'commands.common.invalidResponse': 'Kioku 的响应格式不对',
  'commands.common.missingPlatformFlag': '--platform 后面要写客户端名',
  'commands.common.mcpToolsRefreshed': '已刷新 MCP 工具清单（{count} 个工具）',
  'commands.common.mcpHandshakeOk': 'MCP 握手正常（{count} 个工具）',
  'commands.common.mcpToolsFailed': '无法获取 MCP 工具清单（{reason}）',

  // status.ts
  'commands.status.usage': `用法：kioku status [--server-url <地址>] [--check-update] [--json]

查看 Kioku 服务端连接状态与本机各客户端的接入、插件、自带记忆停用现状。

  --server-url <地址>  指定要核对的 Kioku 地址
  --check-update       向 npm 仓库核对 CLI 与各插件最新版本
  --json               以 JSON 格式输出（不含访问密钥）
`,
  'commands.status.noServerUrl':
    '尚未配置服务地址（运行 kioku 进入控制台配置、kioku local up 本机启动，或传入 --server-url）',
  'commands.status.unreachable': '无法连接（{problem}）',
  'commands.status.reachable': '可连接',
  'commands.status.version': '版本 {version}',
  'commands.status.needsSetup': '尚未初始化（在管理界面建立第一个管理员）',
  'commands.status.noPlatforms': '暂未检测到已安装或已配置的受支持客户端',
  'commands.status.connected': '已接入',
  'commands.status.configOnly': '未找到程序',
  'commands.status.absent': '客户端不在',
  'commands.status.surface': '形态 {surfaces}',
  'commands.status.canWrite': '可写',
  'commands.status.readOnly': '只读',
  'commands.status.credentialsInject': '仅凭据注入',
  'commands.status.credentialsReveal': '凭据注入与读取明文',
  'commands.status.credentialsDenied': '禁止凭据',
  'commands.status.credentialsDisabled': '凭据已停用',
  'commands.status.credentialsFeatureDisabled': '托管凭据：已停用',
  'commands.status.envs': '环境 {envs}',
  'commands.status.allRealms': '全部场域',
  'commands.status.realms': '场域 {realms}',
  'commands.status.generalOnly': '仅通用记忆',
  'commands.status.pendingDreamCount': '待整理建议 {count} 条',
  'commands.status.configOnlyTag': '{name}（仅配置）',
  'commands.status.uninstalledSummary': '未检测到客户端（{count} 个）：{names}',
  'commands.status.boxTitle': 'Kioku 状态',
  'commands.status.sectionServer': '服务端',
  'commands.status.sectionClients': '本机客户端',
  'commands.status.sectionUpdates': '更新检查',

  // manage.ts: connect
  'commands.connect.usage': `用法：kioku connect [平台…] [--server-url <地址>] [--no-browser] [--no-install] [--remove-conflicts]

一站式把平台接入 Kioku：浏览器授权签发访问密钥、写入本机配置与停用自带长期记忆、
自动尝试安装对应平台插件，并完成 whoami 与 MCP 工具清单握手验证。

  [平台…]             {platforms}；在终端里不写时交互式多选已安装的平台
  --server-url <地址>  Kioku 的服务地址（也可以用 KIOKU_SERVER_URL；配过的沿用上次的）
  --no-browser         不自动打开浏览器，只显示确认码与地址
  --no-install         跳过自动安装插件步骤，仅写入配置与停用自带记忆
  --remove-conflicts   先卸载平台上已有的冲突记忆工具（Lore 及常见记忆 MCP）再继续
`,
  'commands.connect.missingPlatform':
    '要指定要接入的客户端（{platforms}），或在终端里运行以交互选择',
  'commands.connect.wizardUnavailable': '交互式向导不可用',
  'commands.connect.serverUrlPrompt': 'Kioku 的服务地址',
  'commands.connect.selectPlatformsPrompt': '接入哪些平台',
  'commands.connect.hintConfigOnly': '仅发现配置，未找到程序',
  'commands.connect.hintAbsent': '本机未检测到',
  'commands.connect.verifyHeader': '插件与连通性验证：',

  // manage.ts: disconnect
  'commands.disconnect.usage': `用法：kioku disconnect <平台…|--all> [--purge] [--dry-run] [-y|--yes]

断开一个或多个平台与 Kioku 的配置接入：恢复自带长期记忆设置并删除本机凭据配置，默认保留已安装插件。
如需一并卸载插件，请加 --purge 或改用 kioku uninstall。

  <平台…>    {platforms}
  --all      断开全部已接入或残留 Kioku 配置的平台
  --purge    同时卸载已安装的 Kioku 插件
  --dry-run  只预览要清理的配置，不修改文件
  -y, --yes  跳过交互确认直接执行
`,
  'commands.disconnect.tooManyPlatforms': '每次只写一个平台',
  'commands.disconnect.missingPlatform': '要写至少一个平台或 --all（{platforms}）',
  'commands.disconnect.nonInteractiveRequiresYes':
    '不在终端里运行时要带 --yes 才断开；先用 --dry-run 预览',
  'commands.disconnect.confirmPrompt': '确认断开 {name} 与 Kioku 的连接？[y/N] ',
  'commands.disconnect.noChanges': '没有改动',
  'commands.disconnect.removedManagedAgy': '已移除托管安装的 Antigravity 插件目录',

  // manage.ts: uninstall
  'commands.uninstall.usage': `用法：kioku uninstall <平台…|--all> [--keep-plugin] [--keep-config] [--dry-run] [-y|--yes]

完整卸载一个或多个平台的 Kioku 插件与配置，并恢复平台自带长期记忆设置。
已在服务端签发的访问密钥不会自动吊销；首次修改前生成的 .kioku-backup 原始备份文件会保留。

  <平台…>        {platforms}
  --all          卸载全部已接入或已安装 Kioku 插件的平台
  --keep-plugin  只撤销配置，保留插件
  --keep-config  只卸载插件，保留本机配置
  --dry-run      只预览计划，不修改文件
  -y, --yes      跳过交互确认直接执行
`,
  'commands.uninstall.keepBothConflict': '--keep-plugin 与 --keep-config 不能同时使用',
  'commands.uninstall.missingPlatform': '要写至少一个平台或 --all（{platforms}）',
  'commands.uninstall.noTargets': '没有找到需要清理的 Kioku 配置或插件',
  'commands.uninstall.nonInteractiveRequiresYes':
    '不在终端里运行时要带 --yes 才卸载；先用 --dry-run 预览',
  'commands.uninstall.confirmPrompt': '确认卸载 {names} 的 Kioku 插件与配置？[y/N] ',
  'commands.uninstall.dryRunPlugin': '  卸载插件：{name}',
  'commands.uninstall.revokeKeyWithPrefix':
    '{name} 的访问密钥（{prefix}）未自动吊销，可前往 {url} 吊销',
  'commands.uninstall.revokeKeyNoPrefix': '{name} 的访问密钥未自动吊销，可前往 {url} 吊销',
  'commands.uninstall.backupHint': '原始备份文件已保留：{files}',

  // manage.ts: upgrade
  'commands.upgrade.usage': `用法：kioku upgrade [平台…] [--all] [--check] [--no-sync-config] [--dry-run] [--json]

检查或升级已接入平台的 Kioku 插件，默认幂等同步托管配置，并刷新本机 MCP 工具清单缓存。

  [平台…]           {platforms}；不写时处理所有已接入或已安装插件的平台
  --all             包含全部受支持平台
  --check           强制联网检查 CLI 与插件最新版本，不执行安装
  --no-sync-config  升级插件时不同步托管配置
  --dry-run         只预览计划步骤，不修改文件
  --json            以 JSON 格式输出（仅可配合 --check 使用）
`,
  'commands.upgrade.noTargets': '没有找到已接入或已安装 Kioku 插件的平台',
  'commands.upgrade.noMcpTools': '未获取到任何 MCP 工具',
  'commands.upgrade.jsonRequiresCheck': '--json 只能与 --check 一起使用',
  'commands.upgrade.neverChecked': '尚未检查',
  'commands.upgrade.checkedJustNow': '刚刚',
  'commands.upgrade.checkedMinutesAgo': '{count} 分钟前',
  'commands.upgrade.checkedHoursAgo': '{count} 小时前',
  'commands.upgrade.errTimeout': '请求超时',
  'commands.upgrade.errAborted': '请求已中止',
  'commands.upgrade.errRedirect': '仓库发生跳转（HTTP {status}），已拒绝跟随',
  'commands.upgrade.errHttp': '仓库返回 HTTP {status}',
  'commands.upgrade.errInvalidResponse': '仓库返回格式无效',
  'commands.upgrade.errInvalidRegistry': '仓库地址无效',
  'commands.upgrade.errNetwork': '网络错误',
  'commands.upgrade.checkHeader': '版本检查（{time}）：',
  'commands.upgrade.checkFailed': '更新检查失败：{reason}',
  'commands.upgrade.cliOutdated': 'CLI 有新版本：v{current} → v{target}',
  'commands.upgrade.cliUpToDate': 'CLI 已是最新（v{current}）',
  'commands.upgrade.cliAhead': 'CLI 版本高于公开版（v{current}）',
  'commands.upgrade.cliUnknown': 'CLI 当前 v{current}（未取得远端版本）',
  'commands.upgrade.cliUpgradeCmd': '升级 CLI：{cmd}',
  'commands.upgrade.cliBehindHint': '内置插件随 CLI 打包，请先升级 CLI：{cmd}',
  'commands.upgrade.cliBehindHintWithVer': 'CLI 有新版本（v{target}），升级命令：{cmd}',
  'commands.upgrade.itemOutdated': 'v{installed} → v{target}（可更新）',
  'commands.upgrade.itemUpToDate': 'v{installed}（已是最新）',
  'commands.upgrade.itemAhead': 'v{installed}（高于公开版）',
  'commands.upgrade.itemNotInstalled': '未安装插件',
  'commands.upgrade.itemUnknown': '版本未知',
  'commands.upgrade.itemLegacy': '检测到旧版插件或缓存',
  'commands.upgrade.itemDrift': '托管配置待同步',
  'commands.upgrade.itemT3Sync': '{count} 个 T3 Code 配置目录尚未同步插件',
  'commands.upgrade.allUpToDate': 'CLI 与已检出插件均为最新版本',
  'commands.upgrade.dryRunSyncConfig': '同步托管配置',
  'commands.upgrade.dryRunRemoveLegacy': '移除旧版插件来源',
  'commands.upgrade.dryRunPlugin': '更新或安装插件',
  'commands.upgrade.dryRunMcp': '刷新 MCP 工具清单并握手',
  'commands.upgrade.syncConfigWarn': '同步托管配置未完成：{reason}',

  // manage.ts: open
  'commands.open.usage': `用法：kioku open [--server-url <地址>]

在默认浏览器中打开 Kioku 管理界面（地址取自 --server-url、KIOKU_SERVER_URL 或已接入平台配置）。

  --server-url <地址>  指定要打开的 Kioku 地址
`,
  'commands.open.hintSuffix': '（{hint}）',
  'commands.open.noServerUrl':
    '尚未配置 Kioku 服务地址：运行 kioku 设置服务地址、用 --server-url 指定，或先运行 kioku connect{suffix}',
  'commands.open.opening': '正在浏览器打开 {url}',

  // manage.ts: local
  'commands.local.usage': `用法：kioku local [up|down|status|logs] [--dir <目录>]

使用 Docker Compose 在本机运行与管理 Kioku 服务端（只监听 127.0.0.1:{port}）。

  up      准备 compose.yaml / .env 并后台启动服务，等待健康检查通过（不带子命令时默认为 up）
  down    停止本机 Docker Compose 服务
  status  查看容器运行、健康检查与管理员初始化状态
  logs    查看 kioku 容器最近 50 行日志
  --dir   指定部署目录（默认为 ~/kioku）
`,
  'commands.local.missingDir': '--dir 后面要写目录',
  'commands.local.tooManyActions': '最多写一个动作',
  'commands.local.unknownAction': '不认识的动作 {arg}（支持 up、down、status、logs）',
  'commands.local.versionUnknown': '版本未知',
  'commands.local.statusOlderGen': '旧版服务端（{version}），需要先升级服务端镜像',
  'commands.local.statusNewerGen': '服务端接口（第 {generation} 代）比当前命令行新，需升级命令行',
  'commands.local.statusDbUnavailable': '数据库暂时无法连接',
  'commands.local.statusReady': '{url}（就绪）',
  'commands.local.statusNotReady': '未就绪',
  'commands.local.boxTitle': '本机 Kioku 服务',
  'commands.local.fieldDir': '目录：{dir}',
  'commands.local.fieldContainer': '容器：{state}',
  'commands.local.containerRunning': '运行中',
  'commands.local.containerStopped': '已停止',
  'commands.local.containerNone': '未创建',
  'commands.local.fieldHealth': '健康：{health}',
  'commands.local.fieldVersion': '版本：{version}',
  'commands.local.fieldInit': '初始化：{state}',
  'commands.local.initDone': '已完成',
  'commands.local.initPending': '待建立第一个管理员',
  'commands.local.noCompose': '没有找到 docker compose',
  'commands.local.noComposeFile': '{dir} 里没有 compose.yaml',
  'commands.local.downFailed': 'docker compose down 没有成功',
  'commands.local.stopped': '已停止 {dir} 中的 Kioku',
  'commands.local.logsFailed': '读取 logs 失败',
  'commands.local.alreadyRunning': '本机 {port} 端口上已经有 Kioku 在运行：{url}',
  'commands.local.noComposeInstallHint':
    '没有找到 docker compose：先装好 Docker（含 compose 插件）再来',
  'commands.local.portBusy':
    '端口 {port} 被别的程序占用：先停掉它，或者改 compose.yaml 里的端口后启动',
  'commands.local.preparedDir': '已准备目录 {dir}（版本 {tag}）',
  'commands.local.starting': '正在运行 docker compose up -d…',
  'commands.local.startTimeout':
    'Kioku 在 3 分钟内没有就绪：运行 kioku local logs --dir {dir} 查看原因',
  'commands.local.ready': 'Kioku 已就绪：{url}',
  'commands.local.setupPendingTitle': '待完成初始化',
  'commands.local.setupCodeLine': '初始化码：{code}',
  'commands.local.setupOpenLine': '在浏览器中打开 {url} 完成初始化',
  'commands.local.setupLogsHint': '查看初始化码日志：kioku local logs --dir {dir}',

  // memory.ts
  'commands.memory.dim.topic': '主题',
  'commands.memory.dim.project': '项目',
  'commands.memory.dim.env': '环境',
  'commands.memory.dim.realm': '场域',
  'commands.memory.dim.runtime': '客户端',
  'commands.memory.dim.kind': '类型',
  'commands.memory.kind.entry': '正式记忆',
  'commands.memory.kind.episode': '会话摘要',
  'commands.memory.kind.episodeAlt': '会话摘要',
  'commands.memory.clearKeyword': '清除',
  'commands.memory.via.semantic': '语义',
  'commands.memory.via.fulltext': '全文',
  'commands.memory.via.link': '双链',
  'commands.memory.via.exact': '精确',
  'commands.memory.bootMode.none': '按需召回',
  'commands.memory.bootMode.index': '目录常驻',
  'commands.memory.bootMode.full': '全文常驻',
  'commands.memory.missingTopic': '--topic 后面要写主题标签',
  'commands.memory.invalidTopic': '主题标签格式不对：{value}',
  'commands.memory.missingSceneTag': '{flag} 后面要写标签标识',
  'commands.memory.invalidSceneTag': '{flag} 标签格式不对：{value}',
  'commands.memory.expectedVersionInt': '--expected-version 须为整数',
  'commands.memory.expectedVersionPositive': '--expected-version 须为正整数',
  'commands.memory.invalidValidTo':
    '--valid-to 须为带时区的 ISO 8601 时间（例如 2026-12-31T23:59:00+08:00 或 2026-12-31T15:59:00Z）',
  'commands.memory.errForbidden': '当前访问密钥无权执行此操作',
  'commands.memory.errReadOnly': '当前访问密钥为只读，没有写入权限',
  'commands.memory.errNotFound': '记忆不存在，或当前访问密钥无权读取',
  'commands.memory.errConflict': '版本已变更或发生冲突，请重新读取后再试',
  'commands.memory.errFailed': '操作未能完成',
  'commands.memory.missingFlagValue': '{flag} 后面要写值',
  'commands.memory.tooManyIds': '每次只指定一个记忆短 ID 或标题',
  'commands.memory.missingId': '要指定记忆短 ID 或标题，例如 m-234567',
  'commands.memory.stdinTooLarge': '标准输入超出 {kb} KB 限制',
  'commands.memory.editorLaunchFailed': '无法启动编辑器：{editor}',
  'commands.memory.editorNonZeroExit': '编辑器未正常退出，已取消操作',
  'commands.memory.sceneInline.project': '项目 {values}',
  'commands.memory.sceneInline.env': '环境 {values}',
  'commands.memory.sceneInline.realm': '场域 {values}',
  'commands.memory.sceneInline.runtime': '客户端 {values}',
  'commands.memory.pinned': '常驻',
  'commands.memory.card.pinnedPart': ' · 常驻',
  'commands.memory.card.bootModeFullPart': ' · 全文常驻',
  'commands.memory.card.bootModeIndexPart': ' · 目录常驻',
  'commands.memory.card.bootModeNonePart': ' · 按需召回',
  'commands.memory.card.metaLine': '短 ID：{shortId} · 类型：{kind}{pinnedPart} · 版本：v{version}',
  'commands.memory.card.projects': '项目：{values}',
  'commands.memory.card.envs': '环境：{values}',
  'commands.memory.card.realms': '场域：{values}',
  'commands.memory.card.runtimes': '客户端：{values}',
  'commands.memory.card.topics': '主题：{values}',
  'commands.memory.card.disclosure': '触发场景：{value}',
  'commands.memory.card.validTo': '有效期：{value}',
  'commands.memory.card.createdAt': '创建 {value}',
  'commands.memory.card.updatedAt': '更新 {value}',
  'commands.memory.card.sectionProps': '属性',
  'commands.memory.card.sectionBody': '正文',
  'commands.memory.card.sectionLinks': '双链',
  'commands.memory.card.linkRelation': '（{relation}）',
  'commands.memory.card.unresolvedLink':
    '未解析断链：[[{shortId}]]（目标不存在、已删除或不在当前范围）',
  'commands.memory.card.untitled': '未命名记忆',

  'commands.memory.search.usage': `用法：kioku search <查询> [--exact | --mode <hybrid|exact>] [--offset <0..5000>]
                    [--env <环境>] [--realm <场域>] [--project <项目>]
                    [--runtime <客户端>] [--limit <条数>] [--platform <平台>] [--json]

从 Kioku 召回与查询相关的记忆（默认 hybrid 综合语义、全文、场景亲和与双链；exact 做精确字面匹配并支持分页）。交互式终端中可直接选择某条记忆展开详情。

  <查询>                 要检索的关键词或问题
  --exact                精确字面匹配模式（等价于 --mode exact）
  --mode <hybrid|exact>  检索模式：hybrid（默认）或 exact（精确字面子串匹配）
  --offset <0..5000>     分页偏移量（仅 exact 模式可用）
  --env <环境>           环境条件（hybrid 调制排序，exact 精确过滤）
  --realm <场域>         场域条件（hybrid 调制排序，exact 精确过滤）
  --project <项目>       项目条件（hybrid 调制排序，exact 精确过滤）
  --runtime <客户端>     客户端条件（hybrid 调制排序，exact 精确过滤）
  --limit <条数>         最多返回的条数（1 到 50，默认沿用服务端设置）
  --platform <平台>      指定使用哪个已配置客户端的身份（默认自动识别）
  --json                 以 JSON 格式输出候选列表
`,
  'commands.memory.search.missingMode': '--mode 后面要写检索模式（hybrid 或 exact）',
  'commands.memory.search.invalidMode': '--mode 只收 hybrid 或 exact',
  'commands.memory.search.exactModeConflict': '--exact 不能与 --mode hybrid 同时传入',
  'commands.memory.search.missingOffset': '--offset 后面要写偏移量',
  'commands.memory.search.invalidOffset': '--offset 须为 0 到 {max} 之间的整数',
  'commands.memory.search.offsetRequiresExact':
    '--offset 仅在精确检索模式下可用，请配合 --exact 或 --mode exact 使用',
  'commands.memory.search.missingEnv': '--env 后面要写环境标识',
  'commands.memory.search.missingRealm': '--realm 后面要写场域标识',
  'commands.memory.search.missingProject': '--project 后面要写项目标识',
  'commands.memory.search.missingRuntime': '--runtime 后面要写客户端标识',
  'commands.memory.search.missingLimit': '--limit 后面要写条数',
  'commands.memory.search.invalidLimit': '--limit 须为 1 到 50 之间的整数',
  'commands.memory.search.missingQueryExample': '要指定检索内容，例如 kioku search 部署流程',
  'commands.memory.search.missingQuery': '要指定检索内容',
  'commands.memory.search.promptMessage': '检索记忆',
  'commands.memory.search.promptPlaceholder': '输入关键词或问题',
  'commands.memory.search.emptyQueryValidation': '检索内容不能为空',
  'commands.memory.search.emptyBoxTitle': '检索：{query}',
  'commands.memory.search.exactEmptyBoxTitle': '精确检索：{query}',
  'commands.memory.search.noMatches': '暂无匹配记忆',
  'commands.memory.search.exactOutOfRange':
    '精确匹配共 {total} 条，当前偏移 --offset {offset} 已超出结果范围',
  'commands.memory.search.metaScore': '{kind}{pinnedPart} · 相关度 {score}',
  'commands.memory.search.metaExact': '{kind}{pinnedPart}',
  'commands.memory.search.snippetLine': '摘录：{snippet}',
  'commands.memory.search.disclosureLine': '触发场景：{value}',
  'commands.memory.search.viaNote': ' · 命中 {via}',
  'commands.memory.search.shortIdLine': '短 ID：{shortId}{viaNote}',
  'commands.memory.search.sceneLine': '场景：{scene}',
  'commands.memory.search.cuesLine': '线索：{cues}',
  'commands.memory.search.boxTitle': '检索：{query}（{count} 条）',
  'commands.memory.search.exactBoxTitle': '精确检索：{query}（第 {start}–{end} / 共 {total} 条）',
  'commands.memory.search.sectionCandidates': '候选记忆（{count}）',
  'commands.memory.search.exactMoreHint':
    '还有 {remaining} 条匹配，可传 --offset {nextOffset} 查看下一页',
  'commands.memory.search.exactOffsetCapHint':
    '还有 {remaining} 条匹配，已达分页上限（{max}），请收窄检索词或加场景筛选条件',
  'commands.memory.search.selectPrompt': '选择一条记忆查看正文',
  'commands.memory.search.exitView': '退出查看',

  'commands.memory.get.usage': `用法：kioku get <短ID或标题> [--platform <平台>] [--json]

读取单条记忆的完整正文、属性与关联双链。

  <短ID或标题>         例如 m-234567 或记忆标题
  --platform <平台>    指定使用哪个已配置客户端的身份
  --json               以 JSON 格式输出记忆详情对象
`,

  'commands.memory.ls.usage': `用法：kioku ls [分组维度] [--group-by <维度>] [--kind <类型>] [--topic <主题>]
                [--project <项目>] [--env <环境>] [--realm <场域>] [--runtime <客户端>]
                [--pinned] [--query <关键词>] [--limit <条数>] [--platform <平台>] [--json]

按维度分组浏览可见的记忆目录，默认按主题（topic）分组。

  [分组维度]         topic / project / env / realm / runtime / kind（也收中文名）
  --group-by <维度>  指定分组维度（与位置参数二选一）
  --kind <类型>      只看 正式记忆 / 会话摘要（entry / episode）
  --topic <主题>     按主题标签过滤
  --project <项目>   按项目标签过滤
  --env <环境>       按环境标签过滤
  --realm <场域>     按场域标签过滤
  --runtime <客户端> 按客户端标签过滤
  --pinned           只看常驻记忆
  --query <关键词>   按标题或短 ID 关键词过滤
  --limit <条数>     最多返回的记忆数（1 到 200）
  --platform <平台>  指定使用哪个已配置客户端的身份
  --json             以 JSON 格式输出分组结果
`,
  'commands.memory.ls.unknownGroupBy': '不认识的分组维度 {raw}，可选：{choices}',
  'commands.memory.ls.missingGroupBy': '--group-by 后面要写分组维度',
  'commands.memory.ls.tooManyGroupBy': '最多指定一个分组维度',
  'commands.memory.ls.missingKind': '--kind 后面要写类型',
  'commands.memory.ls.invalidKind': '--kind 只收 entry、episode（或 正式记忆、会话摘要）',
  'commands.memory.ls.missingQuery': '--query 后面要写关键词',
  'commands.memory.ls.invalidLimit': '--limit 须为 1 到 200 之间的整数',
  'commands.memory.ls.noMemories': '暂无记忆',
  'commands.memory.ls.noVisibleMemories': '暂无可见记忆',
  'commands.memory.ls.boxTitleGrouped': '记忆目录（按 {groupBy} 分组）',
  'commands.memory.ls.boxTitle': '记忆目录',
  'commands.memory.ls.groupHeader': '{title}（{count}）',
  'commands.memory.ls.truncated': '（结果已截断，可加 --project / --topic / --query 缩小范围）',

  'commands.memory.add.usage': `用法：kioku add [标题] [--title <标题>] [--content <正文>] [--topic <标签>...]
                [--env <环境>...] [--realm <场域>...] [--project <项目>...]
                [--runtime <客户端>...] [--pinned] [--disclosure <说明>]
                [--valid-to <时间>] [--platform <平台>] [--json]

写入一条新正式记忆（也可以经标准输入管道传入正文，或在交互式终端打开编辑器填写）。

  [标题]               记忆标题（也可改用 --title；省略时取正文首个一级标题或短 ID）
  --content <正文>     记忆正文；省略时读取管道标准输入或打开编辑器
  --topic <标签>       主题标签（可重复传入或逗号分隔）
  --env <环境>         适用环境或自定义主机标识，如 mac、linux、win、home-24（可重复或逗号分隔；多标签任一命中，单机隔离仅标主机标识）
  --realm <场域>       适用场域标签，例如 work、personal（可重复或逗号分隔）
  --project <项目>     适用项目标识（可重复或逗号分隔）
  --runtime <客户端>   适用客户端标识（可重复或逗号分隔）
  --pinned             设为常驻记忆（会话启动时自动加载）
  --disclosure <说明>  触发场景：说明何时需要想起这条记忆
  --valid-to <时间>    有效期（带时区 ISO 8601，例如 2026-12-31T23:59:00+08:00）
  --platform <平台>    指定使用哪个已配置客户端的身份
  --json               以 JSON 格式输出创建的记忆
`,
  'commands.memory.add.tooManyTitles': '最多指定一个标题',
  'commands.memory.add.duplicateTitle': '不能同时传入位置标题和 --title',
  'commands.memory.add.promptTitle': '记忆标题（留空则自动生成）',
  'commands.memory.add.promptTitlePlaceholder': '可留空，自动取正文一级标题或短 ID',
  'commands.memory.add.cancelled': '已取消写入',
  'commands.memory.add.missingContentFlag': '要用 --content 指定记忆正文',
  'commands.memory.add.promptContent': '记忆正文',
  'commands.memory.add.emptyContentValidation': '正文不能为空',
  'commands.memory.add.emptyContent': '记忆正文不能为空（可用 --content 传入或经标准输入管道提供）',
  'commands.memory.add.created': '已创建记忆  {label}',
  'commands.memory.add.createdWithId': '已创建记忆  {label}（{shortId}）',

  'commands.memory.edit.usage': `用法：kioku edit <短ID或标题> [--title <标题>]
                  [--content <正文> | --stdin | --replace <旧> <新>... | --delete-text <旧>...
                    | --insert-under <小节> <文本>... | --append <文本>...]
                  [--change-summary <说明>] [--topic <标签>...] [--env <环境>...]
                  [--realm <场域>...] [--project <项目>...] [--runtime <客户端>...]
                  [--boot-mode <none|index|full> | --pinned | --unpinned]
                  [--disclosure <说明|clear>] [--valid-to <时间|clear>]
                  [--expected-version <版本号>] [--platform <平台>] [--json]

修改单条记忆的标题、正文（支持整篇替换或原子局部补丁）、场景标签、启动加载方式或有效期。

  <短ID或标题>                  例如 m-234567 或记忆标题
  --title <标题>                更新记忆标题
  --content <正文>              整篇替换正文（与 --stdin、局部补丁互斥）
  --stdin                       从管道标准输入读取新正文（与 --content、局部补丁互斥）
  --replace <旧> <新>           局部精确替换（可重复，最多 10 处按序原子生效；<新> 传 "" 可删行）
  --delete-text <旧>            局部删除匹配片段（可重复，与其余局部补丁合算最多 10 处）
  --insert-under <小节> <文本>  在指定二级小节末尾插入文本（可重复）
  --append <文本>               在正文末尾追加文本（可重复）
  --change-summary <说明>       记录本次变更内容与原因（单行，写入版本历史）
  --topic <标签>                覆盖主题标签列表（可重复或逗号分隔，传 clear 清空）
  --env <环境>                  覆盖环境或自定义主机标识列表（如 mac、home-24；可重复或逗号分隔，传 clear 清空）
  --realm <场域>                覆盖场域标签列表（可重复或逗号分隔，传 clear 清空）
  --project <项目>              覆盖项目标签列表（可重复或逗号分隔，传 clear 清空）
  --runtime <客户端>            覆盖客户端标签列表（可重复或逗号分隔，传 clear 清空）
  --boot-mode <模式>            启动加载方式：none（按需召回）/ index（目录常驻）/ full（全文常驻）
  --pinned / --unpinned         兼容开关：等价于 --boot-mode full / none（与 --boot-mode 互斥）
  --disclosure <说明>           更新触发场景说明，传入 clear 清空
  --valid-to <时间>             更新有效期（ISO 8601），传入 clear 设为长期有效
  --expected-version <号>       乐观锁版本号
  --platform <平台>             指定使用哪个已配置客户端的身份
  --json                        以 JSON 格式输出更新后的记忆
`,
  'commands.memory.edit.pinnedConflict': '--pinned 与 --unpinned 不能同时传入',
  'commands.memory.edit.bootModePinnedConflict':
    '--boot-mode 不能与 --pinned / --unpinned 同时传入',
  'commands.memory.edit.invalidBootMode': '--boot-mode 只收 none、index 或 full',
  'commands.memory.edit.contentStdinConflict': '--content 与 --stdin 不能同时传入',
  'commands.memory.edit.contentPatchConflict':
    '--content / --stdin 不能与局部补丁选项（--replace、--delete-text、--insert-under、--append）同时传入',
  'commands.memory.edit.missingReplaceArgs':
    '--replace 后面须依次传入原文本与替换文本（替换文本传空串 "" 可删行）',
  'commands.memory.edit.emptyReplaceOld': '--replace 的待替换文本不能为空',
  'commands.memory.edit.whitespaceReplaceNew':
    '--replace 的替换文本不能仅包含空白字符（如需删除请传空串 "" 或改用 --delete-text）',
  'commands.memory.edit.missingDeleteText': '--delete-text 后面要写待删除文本',
  'commands.memory.edit.emptyDeleteText': '--delete-text 的待删除文本不能为空',
  'commands.memory.edit.missingInsertUnderArgs':
    '--insert-under 后面须依次传入二级小节标题与要插入的文本',
  'commands.memory.edit.emptyInsertUnderHeading':
    '--insert-under 的目标小节标题不能为空，且最多 200 个字符',
  'commands.memory.edit.emptyInsertUnderText': '--insert-under 要插入的文本不能为空',
  'commands.memory.edit.missingAppendText': '--append 后面要写追加文本',
  'commands.memory.edit.emptyAppendText': '--append 要追加的文本不能为空',
  'commands.memory.edit.tooManyPatches': '单次最多传入 {max} 处局部补丁',
  'commands.memory.edit.emptyChangeSummary': '--change-summary 不能为空',
  'commands.memory.edit.changeSummaryTooLong': '--change-summary 最多 {max} 个字符',
  'commands.memory.edit.invalidChangeSummary': '--change-summary 不能含控制字符',
  'commands.memory.edit.stdinRequiresPipe': '--stdin 只能配合管道或重定向标准输入使用',
  'commands.memory.edit.cancelled': '已取消更新',
  'commands.memory.edit.noFields':
    '至少指定一项要修改的内容（如 --title、--content、--replace、--boot-mode、--topic 等）',
  'commands.memory.edit.updated': '已更新记忆  {label}',
  'commands.memory.edit.updatedWithId': '已更新记忆  {label}（{shortId}{verNote}）',

  'commands.memory.delete.usage': `用法：kioku delete <短ID或标题> [--expected-version <版本号>]
                    [--yes | -y] [--platform <平台>] [--json]
别称：kioku rm

软删除单条记忆（移入回收站，可在管理界面恢复）。

  <短ID或标题>            例如 m-234567 或记忆标题
  --expected-version <号> 乐观锁版本号
  --yes, -y               免交互确认（非终端且未传 --json 时必需）
  --platform <平台>       指定使用哪个已配置客户端的身份
  --json                  以 JSON 格式输出删除结果
`,
  'commands.memory.delete.missingExpectedVersion': '--expected-version 后面要写整数',
  'commands.memory.delete.nonInteractiveRequiresYes': '不在终端里运行时要加 --yes 才删除记忆',
  'commands.memory.delete.noPromptsRequiresYes': '无法打开确认提示：加 --yes 确认删除',
  'commands.memory.delete.confirmPrompt': '确认删除记忆 {id}？',
  'commands.memory.delete.cancelled': '已取消删除',
  'commands.memory.delete.deleted': '已删除记忆  {id}',
  'commands.memory.delete.affectedBacklinksHeader':
    '提醒：以下 {count} 条记忆仍引用该记忆，删除后将形成断链，建议清理或改链：',
  'commands.memory.delete.affectedBacklinksMore':
    '…其余 {count} 条已省略，可用 kioku search --exact 按短 ID 定位',

  'commands.memory.boot.usage': `用法：kioku boot [--project <项目>] [--env <环境>] [--realm <场域>] [--runtime <客户端>]
                  [--device-key <设备标识>] [--budget <1000..20000>] [--episode-limit <0..10>]
                  [--platform <平台>] [--json]

预览会话启动时自动加载的常驻记忆、常驻目录、近期会话摘要与正文引用的关联记忆。

  --project <项目>           按指定项目标识预览（省略时按当前访问密钥默认焦点编译）
  --env <环境>               临时覆盖环境焦点（如 mac、linux、win）
  --realm <场域>             临时覆盖场域焦点（仅作启动聚焦，不放宽访问密钥授权范围）
  --runtime <客户端>         临时覆盖客户端标识
  --device-key <设备标识>    按指定设备标识拉取近期会话摘要
  --budget <1000..20000>     全文展开字数预算（1000 到 20000）
  --episode-limit <0..10>    近期会话摘要条数上限（0 到 10）
  --platform <平台>          指定使用哪个已配置客户端的身份
  --json                     以 JSON 格式输出启动加载内容
`,
  'commands.memory.boot.extraArg': '多余的参数 {arg}',
  'commands.memory.boot.missingDeviceKey': '--device-key 后面要写设备标识',
  'commands.memory.boot.invalidDeviceKey': '--device-key 不能含控制字符，且最多 128 个字符',
  'commands.memory.boot.missingBudget': '--budget 后面要写字数预算',
  'commands.memory.boot.invalidBudget': '--budget 须为 {min} 到 {max} 之间的整数',
  'commands.memory.boot.missingEpisodeLimit': '--episode-limit 后面要写摘要条数',
  'commands.memory.boot.invalidEpisodeLimit': '--episode-limit 须为 {min} 到 {max} 之间的整数',
  'commands.memory.boot.emptyBoxTitle': '启动加载',
  'commands.memory.boot.emptyBody': '暂无启动加载内容',
  'commands.memory.boot.sectionPinned': '常驻记忆（{count}）',
  'commands.memory.boot.sectionCatalog': '常驻目录（{count}）',
  'commands.memory.boot.sectionEpisodes': '近期会话摘要（{count}）',
  'commands.memory.boot.sectionOverflow': '字数预算外（{count}）',
  'commands.memory.boot.sectionLinkedTitles': '引用的关联记忆（{count}）',
  'commands.memory.boot.reasonOversized': '单条超限',
  'commands.memory.boot.reasonBudget': '预算外',
  'commands.memory.boot.titlePinned': '启动加载预览 · 常驻记忆（{count}）',
  'commands.memory.boot.titleCatalog': '启动加载预览 · 常驻目录（{count}）',
  'commands.memory.boot.titleEpisodes': '启动加载预览 · 近期会话摘要（{count}）',
  'commands.memory.boot.titleOverflow': '启动加载预览 · 字数预算外（{count}）',
  'commands.memory.boot.titleLinkedTitles': '启动加载预览 · 引用的关联记忆（{count}）',
  'commands.memory.boot.titleDefault': '启动加载预览',

  // migrate.ts
  'commands.migrate.usage': `用法：kioku migrate [平台…] [--server-url <地址>] [-y|--yes] [--no-browser] [--dry-run]

将旧版客户端插件、旧缓存与失效访问密钥迁移到新版 Kioku：
  1. 核对服务端代际与连接状态（旧代服务端会直接给出下一步指引）
  2. 扫描本机已失效的访问密钥、旧插件市场来源、过旧插件与旧工具清单缓存
  3. 卸载旧来源、清理缓存、升级/重装插件，并在浏览器内一次批量重新签发访问密钥
  4. 刷新 MCP 工具清单缓存并运行 doctor 验证

  [平台…]             {platforms}；不写时扫描全部已配置或装有旧插件的平台
  --server-url <地址>  Kioku 的服务地址（也可以用 KIOKU_SERVER_URL；配过的沿用上次的）
  -y, --yes            跳过交互确认直接执行
  --no-browser         不自动打开浏览器，只显示确认码与地址
  --dry-run            只扫描并打印迁移计划，不修改本机配置与插件
`,
  'commands.migrate.reasonInvalidKey': '访问密钥已失效',
  'commands.migrate.reasonBrokenConfig': '本机配置格式有误',
  'commands.migrate.reasonStaleToolCache': '包含旧版 MCP 工具清单缓存',
  'commands.migrate.stepRemoveLegacySource': '卸载旧插件来源',
  'commands.migrate.stepClearCache': '清理工具清单缓存',
  'commands.migrate.stepReinstallPlugin': '重新安装新版插件',
  'commands.migrate.stepUpgradePlugin': '更新新版插件',
  'commands.migrate.stepReauth': '浏览器批量重新授权',
  'commands.migrate.stepManualReplace': '手动替换目录 {dir}',
  'commands.migrate.planSummary': '待处理 {count} 个客户端：{names}',
  'commands.migrate.planReason': '原因：{reasons}',
  'commands.migrate.planSteps': '步骤：{steps}',
  'commands.migrate.planTitle': '旧版客户端迁移计划（{url}）',
  'commands.migrate.unreachable': '无法连接 Kioku（{problem}）',
  'commands.migrate.upToDate': '本机已接入客户端均已是最新，无需迁移',
  'commands.migrate.dryRunNotice': '没有写入（--dry-run）',
  'commands.migrate.nonInteractiveRequiresYes':
    '非交互终端未指定 -y，只打印迁移计划；确认无误后加 -y 执行',
  'commands.migrate.confirmPrompt': '确认执行以上迁移计划？[y/N] ',
  'commands.migrate.cancelled': '已取消迁移',
  'commands.migrate.phaseCleanup': '清理旧来源与更新插件：',
  'commands.migrate.clearedCache': '已清理旧工具清单缓存',
  'commands.migrate.skippedReinstall': '旧插件来源尚未移除，跳过插件重装以免冲突',
  'commands.migrate.manualDirNotice':
    '插件目录为手动维护（{dir}），需手动替换为新版 kioku-plugins/plugins/agy',
  'commands.migrate.manualDirNoticeOmp':
    '扩展目录为手动维护（{dir}），需手动替换为新版 kioku-plugins/plugins/omp',
  'commands.migrate.phaseReauth': '批量重新授权：',
  'commands.migrate.reauthIssued': '已签发新访问密钥',
  'commands.migrate.reauthSkipped': '确认页未勾选',
  'commands.migrate.reauthFailed': '授权失败',
  'commands.migrate.phaseVerify': '刷新缓存并验证：',

  // cred.ts
  'commands.cred.template.secret.label': '通用密文',
  'commands.cred.template.secret.hint': '单值密文，如令牌或密钥',
  'commands.cred.template.secret.field.value': '值',
  'commands.cred.template.login.label': '账号与密码',
  'commands.cred.template.login.hint': 'url / username / password / recovery_codes',
  'commands.cred.template.login.field.url': '登录地址',
  'commands.cred.template.login.field.username': '用户名',
  'commands.cred.template.login.field.password': '密码',
  'commands.cred.template.login.field.recovery_codes': '恢复码',
  'commands.cred.template.api.label': 'API / 服务凭据',
  'commands.cred.template.api.hint': 'endpoint / token / api_secret',
  'commands.cred.template.api.field.endpoint': '接口地址',
  'commands.cred.template.api.field.token': '访问令牌',
  'commands.cred.template.api.field.api_secret': '密钥',
  'commands.cred.template.database.label': '数据库连接',
  'commands.cred.template.database.hint': 'url / host / port / database / username / password',
  'commands.cred.template.database.field.url': '连接串',
  'commands.cred.template.database.field.host': '主机',
  'commands.cred.template.database.field.port': '端口',
  'commands.cred.template.database.field.database': '数据库名',
  'commands.cred.template.database.field.username': '用户名',
  'commands.cred.template.database.field.password': '密码',
  'commands.cred.template.ssh.label': 'SSH / 密钥对',
  'commands.cred.template.ssh.hint': 'host / username / public_key / private_key / passphrase',
  'commands.cred.template.ssh.field.host': '主机',
  'commands.cred.template.ssh.field.username': '用户名',
  'commands.cred.template.ssh.field.public_key': '公钥',
  'commands.cred.template.ssh.field.private_key': '私钥',
  'commands.cred.template.ssh.field.passphrase': '私钥口令',

  'commands.cred.ls.usage': `用法：kioku cred ls [--kind <类型>] [--realm <场域>] [--tag <标签>] [--platform <平台>] [--json]

列出当前访问密钥可见的托管凭据目录（仅元数据，不含任何明文值）。

  --kind <类型>      按预设类型筛选：secret / login / api / database / ssh
  --realm <场域>     按允许场域筛选（可重复或逗号分隔）
  --tag <标签>       按标签筛选（可重复或逗号分隔）
  --platform <平台>  指定使用哪个已配置客户端的身份
  --json             以 JSON 格式输出凭据目录
`,
  'commands.cred.set.usage': `用法：kioku cred set <标识> [选项]

创建或局部更新托管加密凭据；在终端下省略全部属性与字段选项时进入交互式引导。

  <标识>                     凭据唯一标识（小写字母、数字与 ._-，以字母或数字开头）
  --kind <类型>              可选字段预设：secret / login / api / database / ssh
  --label <名称>             显示名称（新建时必填，最多 {labelMax} 字）
  --desc <说明>              可选说明（最多 {descMax} 字）
  --clear-desc               清空说明
  --primary <字段名>         设置默认注入字段
  --realm <场域>             设置允许场域（可重复或逗号分隔）
  --unscoped                 设为不限场域（允许场域置空）
  --tag <标签>               设置分类标签（可重复或逗号分隔，最多 16 个）
  --clear-tags               清空分类标签
  -f, --field <键>[=<值>]    设置字段（可重复；省略 = 时在终端不回显输入）
  --plain-field <键>=<值>    设置非机密展示属性字段（服务端仍加密存储）
  --secret-field <键>[=<值>] 设置机密字段（可重复；省略 = 时在终端不回显输入）
  --field-stdin <键>         从标准输入管道读取单字段密文（上限 16 KiB，拒含空字符）
  --remove-field <键>        移除指定字段（可重复或逗号分隔）
  --platform <平台>          指定使用哪个已配置客户端的身份
  --json                     以 JSON 格式输出保存后的凭据元数据
`,
  'commands.cred.usage': `用法：kioku cred <操作> [参数…]

管理 Kioku 加密托管凭据（所有机密值仅在传输时写入，绝不回显或落盘明文）。

操作：
  ls    列出可见的托管凭据目录、字段结构与允许场域
  set   创建或局部更新托管加密凭据（支持多字段键值对、标准输入与交互式引导）

{lsUsage}

{setUsage}
`,
  'commands.cred.unsupportedServer': '当前服务端暂不支持命令行凭据管理，请升级服务端',
  'commands.cred.serverEndpointNotFound': '接口不存在',
  'commands.cred.errForbidden': '当前访问密钥缺少凭据访问或写入权限',
  'commands.cred.invalidKind': '--kind 只收 {kinds}',
  'commands.cred.invalidSlug':
    '标识只用小写字母、数字、.、_ 和 -，以字母或数字开头，最长 64 个字符',
  'commands.cred.invalidFieldHidden':
    '{flag} 格式不对：字段名只用小写字母、数字、_ 和 -，以字母或数字开头，最长 64 个字符',
  'commands.cred.invalidFieldName':
    '{flag} 的字段名格式不对：只用小写字母、数字、_ 和 -，以字母或数字开头，最长 64 个字符',
  'commands.cred.emptyLabel': '--label 不能为空',
  'commands.cred.labelTooLong': '--label 最多 {max} 个字符',
  'commands.cred.labelControlChars': '--label 不能含换行等控制字符',
  'commands.cred.descTooLong': '--desc 最多 {max} 个字符',
  'commands.cred.missingRealm': '--realm 后面要写场域标识',
  'commands.cred.invalidRealm': '--realm 场域格式不对：{value}',
  'commands.cred.tooManyRealms': '--realm 最多 {max} 个',
  'commands.cred.missingTag': '--tag 后面要写标签标识',
  'commands.cred.invalidTag': '--tag 标签格式不对：{value}',
  'commands.cred.tooManyTags': '--tag 最多 {max} 个',
  'commands.cred.tagsConflict': '--tag 与 --clear-tags 不能同时指定',
  'commands.cred.emptyFieldValue': '字段 {name} 的值不能为空',
  'commands.cred.nulFieldValue': '字段 {name} 的值不能包含空字符',
  'commands.cred.fieldTooLarge': '字段 {name} 的值超出大小上限（16 KiB）',
  'commands.cred.missingFlagValue': '{flag} 后面要写参数值',
  'commands.cred.duplicateField': '字段 {name} 写了两次',
  'commands.cred.plainFieldFormat': '--plain-field 须写成 <字段名>=<值>',
  'commands.cred.descConflict': '--desc 与 --clear-desc 不能同时指定',
  'commands.cred.realmConflict': '--realm 与 --unscoped 不能同时指定',
  'commands.cred.duplicateStdinField': '--field-stdin 最多指定一次',
  'commands.cred.missingRemoveField': '--remove-field 后面要写字段名',
  'commands.cred.tooManySlugs': '每次只指定一个凭据标识',
  'commands.cred.missingSlug': '要指定凭据标识，例如 kioku cred set db-prod --label 生产库',
  'commands.cred.tooManyFields': '字段最多 {max} 个',
  'commands.cred.tooManyRemoveFields': '--remove-field 最多 {max} 个',
  'commands.cred.stdinPromptConflict': '--field-stdin 不能与交互式字段输入同时使用',
  'commands.cred.fieldSetAndRemove': '字段 {name} 不能同时设置与移除',
  'commands.cred.primaryAndRemove': '默认字段 {name} 不能同时被移除',
  'commands.cred.stdinContainsNul': '字段 {name} 的标准输入包含空字符，已拒绝读取',
  'commands.cred.stdinTooLarge': '字段 {name} 的标准输入超出大小上限（16 KiB）',
  'commands.cred.stdinReadFailed': '无法从标准输入读取字段 {name}',
  'commands.cred.stdinEmpty': '字段 {name} 的标准输入为空',
  'commands.cred.missingSetOptions':
    '请至少指定一个要设置的字段或属性（例如 --label、--field、--field-stdin 或 --remove-field）',
  'commands.cred.featureDisabled':
    '当前实例已停用托管凭据功能，请先在管理界面「设置 → 系统功能」重新启用',
  'commands.cred.noCredPermission': '当前访问密钥未开启凭据权限，无法写入托管凭据',
  'commands.cred.readOnlyKey': '当前访问密钥为只读，无法写入托管凭据',
  'commands.cred.genericOnlyKey': '当前访问密钥仅限通用记忆，无法写入托管凭据',
  'commands.cred.noPrompts': '当前 Node.js 版本不支持交互式引导，请通过参数传入字段与属性',
  'commands.cred.stdinRequiresPipe':
    '--field-stdin 须配合管道或重定向标准输入使用；在终端安全输入请改用 -f <键> 或 --secret-field <键>',
  'commands.cred.nonInteractiveFieldFormat':
    '非交互终端中须写成 <字段名>=<值>，或使用 --field-stdin <字段名> 从标准输入读取',
  'commands.cred.promptHiddenField': '字段 {name}（不回显）：',
  'commands.cred.fieldSubject': '字段 {name}',
  'commands.cred.missingAction': '请指定凭据操作：ls 或 set',
  'commands.cred.unknownAction': '不认识的凭据操作 {action}（支持 ls、set）',
  'commands.cred.fieldLabelParen': '（{label}）',
  'commands.cred.tagPrimary': '[默认]',
  'commands.cred.tagSecret': '[机密]',
  'commands.cred.fieldsPrefix': '字段：',
  'commands.cred.realmsUnscoped': '不限场域',
  'commands.cred.realmsEmpty': '未分配场域',
  'commands.cred.filterKind': '类型 {kind}',
  'commands.cred.filterRealms': '场域 {realms}',
  'commands.cred.filterTags': '标签 {tags}',
  'commands.cred.listTitle': '托管凭据（{count} 条{filterSuffix}）',
  'commands.cred.emptyFiltered': '暂无符合筛选条件的凭据',
  'commands.cred.emptyList': '暂无托管凭据',
  'commands.cred.urlsLine': '网址：{urls}',
  'commands.cred.usernameLine': '用户名：{username}',
  'commands.cred.descLine': '说明：{desc}',
  'commands.cred.tagsLine': '标签：{tags}',
  'commands.cred.realmsLine': '允许场域：{realms}',
  'commands.cred.lastUsedLine': '最近取值：{value}',
  'commands.cred.fieldsLine': '字段：{fields}',
  'commands.cred.savedCreated': '已创建加密凭据',
  'commands.cred.savedUpdated': '已更新加密凭据',
  'commands.cred.savedHeader': '{action}  {label}（{slug} · {kind}）',
  'commands.cred.runExamplePair':
    '运行示例：kioku run -e CRED={slug} -e FIELD={slug}#{field} -- <命令>',
  'commands.cred.runExampleSingle': '运行示例：kioku run -e CRED={slug} -- <命令>',
  'commands.cred.interactive.intro': '配置加密凭据 · {slug}',
  'commands.cred.interactive.selectKind': '选择凭据类型模板',
  'commands.cred.interactive.labelPrompt': '凭据名称',
  'commands.cred.interactive.labelEmpty': '名称不能为空',
  'commands.cred.interactive.labelTooLong': '名称最多 {max} 个字符',
  'commands.cred.interactive.labelControlChars': '名称不能含控制字符',
  'commands.cred.interactive.descPrompt': '说明（可选，直接回车跳过）',
  'commands.cred.interactive.descTooLong': '说明最多 {max} 个字符',
  'commands.cred.interactive.fieldTitle': '{label}（{name}）',
  'commands.cred.interactive.optionalSuffix': '（可选，直接回车跳过）',
  'commands.cred.interactive.secretEmpty': '凭据值不能为空',
  'commands.cred.interactive.fieldEmpty': '字段值不能为空',
  'commands.cred.interactive.nulChar': '不能包含空字符',
  'commands.cred.interactive.tooLarge': '超出大小上限（16 KiB）',
  'commands.cred.interactive.atLeastOneField': '至少填写一个凭据字段值',
  'commands.cred.interactive.realmsPrompt':
    '允许场域（逗号分隔，例如 work,personal；直接回车沿用默认或保持原样）',
  'commands.cred.interactive.realmsEmptyInvalid': '请输入有效的场域标识，或直接回车跳过',
  'commands.cred.interactive.realmsInvalid': '场域格式不对：{value}',
  'commands.cred.interactive.realmsTooMany': '允许场域最多 {max} 个',

  // clean.ts
  'commands.clean.usage': `用法：kioku clean [平台…] [--all] [--tool <工具>] [--no-legacy] [--dry-run] [-y|--yes]

检测并清理与 Kioku 冲突的记忆工具、旧版 Kioku 遗留来源/缓存以及重复遮蔽的 MCP 配置；
仅改动客户端侧配置，不删服务端数据目录。

  [平台…]       {platforms}（可写多个；不写时默认扫描全部）
  --all         显式扫描全部平台（不可与平台名同时使用）
  --tool <工具> 只处理指定工具：{tools}
  --no-legacy   跳过旧版 Kioku 插件来源与旧工具清单缓存检测
  --dry-run     只预览检测结果，不修改文件
  -y, --yes     跳过交互确认直接执行
`,
  'commands.clean.allConflictWithPlatform': '指定了平台名称时不能同时传 --all',
  'commands.clean.noneFoundPlatforms': '{names}：没有发现冲突的记忆工具或遗留项',
  'commands.clean.manualStepsHeader': '需手动处理的项：',
  'commands.clean.manualStepLine': '  - [{platform}] {tool}：{summary} → {action}',
  'commands.clean.manualStepDefault': '请检查并手动移除该条目',
  'commands.clean.legacyCacheSummary': '旧版 MCP 工具清单缓存（{file}）',
  'commands.clean.legacyCacheCleared': '已清理 {name} 的旧版工具清单缓存',
  'commands.clean.legacyCacheGone': '{name} 的工具清单缓存已不在',
  'commands.clean.legacyDshHint':
    '请运行 dsh plugin --profile <profile> remove 移除旧来源后重新安装',
  'commands.clean.legacyOutdatedHint': '运行 kioku upgrade {id} 或 kioku migrate {id} 更新插件',
  'commands.clean.legacyRemovedDefault': '已清理 {name} 的旧版插件来源',
  'commands.clean.legacyRemoveFailed': '未能自动移除 {name} 的旧版来源：{detail}',
  'commands.clean.selfShadowOpencode': '{file} 中手动配置的 {label} 会遮蔽插件自动注册的 MCP 服务',
  'commands.clean.selfShadowPi': '{file} 中手动配置的 {label} 会遮蔽扩展自动注册的 MCP 服务',
  'commands.clean.selfShadowOmp': '{file} 中手动配置的 {label} 与扩展原生工具桥接重复',
  'commands.clean.selfShadowAgyLegacy': '旧版 Antigravity 配置 {file} 中残留重复的 {label}',
  'commands.clean.selfShadowClaude': '{file} 中手动配置的 {label} 与插件内置 MCP 重复',

  // installer.ts: uninstallPlugin
  'commands.uninstall.pluginAbsent': '{name} 未安装 Kioku 插件，无需卸载',
  'commands.uninstall.agyRemoved': '已移除托管安装的 Antigravity 插件目录',
  'commands.uninstall.agyConfigCleared': '已清理 Antigravity 配置中的 plugins.kioku 条目',
  'commands.uninstall.agyT3LinksCleared': '已清理 {count} 个 T3 Code 的 Antigravity 插件链接',
  'commands.uninstall.agyManualDir': '检测到手动管理的 Antigravity 插件目录，未自动删除：{dir}',
  'commands.uninstall.ompRemoved': '已移除托管安装的 Oh My Pi 扩展目录',
  'commands.uninstall.ompManualDir': '检测到手动管理的 Oh My Pi 扩展目录，未自动删除：{dir}',
  'commands.uninstall.opencodeRemoved': '已从 {count} 处 OpenCode 配置移除 Kioku 插件',
  'commands.uninstall.opencodeRemovedWithCache':
    '已从 {count} 处 OpenCode 配置移除 Kioku 插件并清理本地缓存',
  'commands.uninstall.opencodeCacheRemoved': '已清理 OpenCode 本地插件缓存目录',
  'commands.uninstall.opencodeJsoncNote': '改写 JSONC 文件时已移除其中的注释与尾随逗号',
  'commands.uninstall.claudeDone': '已卸载 Claude Code 插件',
  'commands.uninstall.claudeFailed': '未能自动卸载 Claude Code 插件，请在会话内手动运行',
  'commands.uninstall.claudeNoCmd': '未找到 claude 命令，请在 Claude Code 会话内手动运行',
  'commands.uninstall.claudeNoCmdApp':
    '未找到 claude 命令行（桌面端或 IDE 扩展请在会话内手动运行）',
  'commands.uninstall.codexDone': '已卸载 Codex 插件',
  'commands.uninstall.codexFailed': '未能自动卸载 Codex 插件，请手动运行',
  'commands.uninstall.codexNoCmd': '未找到 codex 命令，请手动运行',
  'commands.uninstall.geminiDone': '已卸载 Gemini CLI 扩展',
  'commands.uninstall.geminiDoneWithCache': '已卸载 Gemini CLI 扩展并清理托管目录（{dir}）',
  'commands.uninstall.geminiCacheOnly': '已清理托管的 Gemini CLI 扩展目录（{dir}）',
  'commands.uninstall.geminiFailed': '未能自动卸载 Gemini CLI 扩展，请手动运行',
  'commands.uninstall.geminiNoCmd': '未找到 gemini 命令，请手动运行',
  'commands.uninstall.geminiProjectNote': '项目级扩展目录 {dir} 需手动移除',
  'commands.uninstall.zcodeDone': '已卸载 ZCode 插件',
  'commands.uninstall.zcodeDoneWithCache': '已卸载 ZCode 插件并清理托管目录（{dir}）',
  'commands.uninstall.zcodeDesktopDone':
    '未找到 zcode 命令，已清理本地配置文件中的插件登记项，请重启 ZCode 桌面端生效',
  'commands.uninstall.zcodeDesktopDoneWithCache':
    '未找到 zcode 命令，已清理本地配置文件中的插件登记项与托管目录（{dir}），请重启 ZCode 桌面端生效',
  'commands.uninstall.zcodeCacheOnly': '已清理托管的 ZCode 插件目录（{dir}）',
  'commands.uninstall.zcodeFailed': '未能自动卸载 ZCode 插件，请手动运行',
  'commands.uninstall.openclawDone': '已卸载 OpenClaw 插件{note}',
  'commands.uninstall.openclawDesktopDone':
    '未找到 openclaw 命令，已清理本地 openclaw.json 登记项与扩展目录，请重启 OpenClaw 桌面端或网关生效',
  'commands.uninstall.openclawFailed': '未能自动卸载 OpenClaw 插件，请手动运行',
  'commands.uninstall.piDone': '已卸载 pi 扩展',
  'commands.uninstall.piFailed': '未能自动卸载 pi 扩展，请手动运行',
  'commands.uninstall.piNoCmd': '未找到 pi 命令，请手动运行',
  'commands.uninstall.piProjectNote': '项目配置 {file} 中仍包含 kioku 扩展，请按需手动移除',
  'commands.uninstall.hermesDone': '已卸载 Hermes 记忆提供方',
  'commands.uninstall.hermesFailed': '未能自动卸载 Hermes 记忆提供方，请手动运行',
  'commands.uninstall.hermesNoCmd': '未找到 hermes 命令，config.yaml 保持只读，请手动运行',
  'commands.uninstall.hermesNoCmdDesktop':
    '未找到 hermes 命令，config.yaml 保持只读；如仅使用 Hermes 桌面端，请在桌面端移除插件并调整 memory 配置',
  'commands.uninstall.dshDone': '已从 DeepSeek Harness（{profiles}）卸载插件',
  'commands.uninstall.dshFailed':
    '未能自动卸载 DeepSeek Harness 插件（{profiles}）{doneNote}{lockHint}',
  'commands.uninstall.dshNoCmd': '未找到 dsh 命令，请手动运行',
  'commands.uninstall.dshNoCmdDesktop':
    '未找到 dsh 命令；卸载 desktop profile 前请先退出 DeepSeek Harness 桌面端并运行',
} as const
