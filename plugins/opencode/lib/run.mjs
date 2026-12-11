// kioku run：向 Kioku 取凭据的值，放进环境变量交给要跑的命令，命令的输出打过码再写出：
// 命令行、对话记录与发给模型的内容里只有变量名。
// 报错的文字都不带值和访问密钥：spawn 的参数错误会带出环境变量的值，fetch 的错误会带出请求头，
// 所以这两处只取错误类别

import { spawn } from 'node:child_process'
import { constants } from 'node:os'
import { isatty } from 'node:tty'

import { killTree, launch } from './command.mjs'
import { loadConfig } from './config.mjs'
import {
  DatabaseUnavailable,
  errorKind,
  failureText,
  fetchFailure,
  isRedirect,
  KeyRejected,
  KiokuFailure,
  redirectError,
  rejectionOf,
} from './http.mjs'
import { acceptLanguageHeader, getLocale, resolveLocale, tCore } from './i18n.mjs'
import { createRedactor, MIN_REDACT_CHARS, redactable } from './redact.mjs'
import { plain } from './text.mjs'
import { UsageError } from './usage.mjs'

// 等 Kioku 取值的上限（毫秒）
const TIMEOUT = 15_000
// 与服务端的上限一致
const MAX_REFS = 32
const MAX_PURPOSE = 200
const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/
const SLUG = /^[a-z0-9][a-z0-9._-]{0,63}$/
const FIELD = /^[a-z0-9][a-z0-9_-]{0,63}$/
const CONTROL = /\p{Cc}/u
// 不给命令留这两个变量，免得它把访问密钥或文件的位置顺手打印出来。这不是隔离：
// 访问密钥文件和命令属于同一个用户，命令照样读得到
const KEY_VARIABLES = ['KIOKU_API_KEY', 'KIOKU_API_KEY_FILE']
// 收到这些信号时转给命令。有终端时 SIGINT 除外：终端的 Ctrl-C 发给整个前台进程组，命令和 kioku 在同一个组里，
// 已经收到了，再转一次就成了两次（有的工具连按两次会跳过清理）；SIGINT 照样接住，kioku 才能等命令处理完。
// 没有终端时（例如 Claude Code 的 Bash 工具）SIGINT 是单独发来的，照样转发。
// 发给整个进程组的 SIGTERM、SIGHUP（没有终端时还有 SIGINT），命令会收到两次，这是已知的限制
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP']
// 标准输入、输出或错误有一个是终端，就当作在终端里运行。用 isatty 查文件描述符，不碰 process.stdin：
// 那会建出读标准输入的流
const FROM_TERMINAL = isatty(0) || isatty(1) || isatty(2)
// 不发给自己的信号，退回 128 + 信号编号：SIGUSR1 会打开 Node 的调试端口，SIGPIPE 被 Node 忽略；
// 其余的会让 Node 自己转储，崩溃报告也算到 kioku 头上
const NOT_RERAISED = new Set([
  'SIGUSR1',
  'SIGPIPE',
  'SIGSEGV',
  'SIGABRT',
  'SIGBUS',
  'SIGILL',
  'SIGFPE',
  'SIGQUIT',
  'SIGTRAP',
  'SIGSYS',
  'SIGXCPU',
  'SIGXFSZ',
])

export function runUsage(locale = getLocale()) {
  return tCore('core.run.usage', { minRedact: MIN_REDACT_CHARS, maxPurpose: MAX_PURPOSE }, locale)
}

export const USAGE = runUsage('zh-CN')

export { UsageError }

// 解析 kioku run 的参数。要看说明时返回 { help: true }；否则返回 refs（要取的标识与可选字段，同一项只取一次）、
// variables（[变量名, 值在 refs 里的下标]）、platform、purpose、command 与 args
export function parseRunArgs(argv, locale = getLocale()) {
  const refs = []
  const refIndex = new Map()
  const variables = new Map()
  let platform
  let platformGiven = false
  let purpose
  let purposeGiven = false
  let i = 0
  for (; i < argv.length && argv[i] !== '--'; i++) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') return { help: true }
    if (arg === '-e') {
      if (++i >= argv.length) {
        throw new UsageError(tCore('core.run.missingEnvValue', undefined, locale))
      }
      const { name, identifier, field } = parseVariable(argv[i], locale)
      if (variables.has(name)) {
        throw new UsageError(tCore('core.run.duplicateVar', { name }, locale))
      }
      const ref = `${identifier}#${field ?? ''}`
      if (!refIndex.has(ref)) {
        refIndex.set(ref, refs.length)
        refs.push(field === undefined ? { identifier } : { identifier, field })
      }
      variables.set(name, refIndex.get(ref))
    } else if (arg === '--platform' || arg.startsWith('--platform=')) {
      if (platformGiven) {
        throw new UsageError(tCore('core.run.duplicatePlatform', undefined, locale))
      }
      platformGiven = true
      if (arg === '--platform' && ++i >= argv.length) {
        throw new UsageError(tCore('core.run.missingPlatform', undefined, locale))
      }
      const rawPlatform = (arg === '--platform' ? argv[i] : arg.slice('--platform='.length)).trim()
      if (!rawPlatform || rawPlatform.startsWith('-')) {
        throw new UsageError(tCore('core.run.missingPlatform', undefined, locale))
      }
      platform = rawPlatform
    } else if (arg === '--purpose' || arg.startsWith('--purpose=')) {
      if (purposeGiven) throw new UsageError(tCore('core.run.duplicatePurpose', undefined, locale))
      purposeGiven = true
      if (arg === '--purpose' && ++i >= argv.length) {
        throw new UsageError(tCore('core.run.missingPurpose', undefined, locale))
      }
      purpose = parsePurpose(arg === '--purpose' ? argv[i] : arg.slice('--purpose='.length), locale)
    } else {
      throw new UsageError(
        arg.startsWith('-')
          ? tCore('core.run.unknownArg', { arg }, locale)
          : tCore('core.run.missingSeparator', undefined, locale),
      )
    }
  }
  if (i >= argv.length) throw new UsageError(tCore('core.run.missingSeparator', undefined, locale))
  const command = argv[i + 1]
  if (!command) throw new UsageError(tCore('core.run.missingCommand', undefined, locale))
  if (variables.size === 0) throw new UsageError(tCore('core.run.missingEnv', undefined, locale))
  if (refs.length > MAX_REFS) {
    throw new UsageError(tCore('core.run.tooManyRefs', { max: MAX_REFS }, locale))
  }
  return { refs, variables: [...variables], platform, purpose, command, args: argv.slice(i + 2) }
}

// 等号后面写错时只说格式，不复述写的内容：那里可能误填了值本身
function parseVariable(spec, locale) {
  const eq = spec.indexOf('=')
  if (eq <= 0) throw new UsageError(tCore('core.run.invalidEnvSpec', undefined, locale))
  const name = spec.slice(0, eq)
  if (!VARIABLE.test(name)) {
    throw new UsageError(tCore('core.run.invalidVarName', { name }, locale))
  }
  const raw = spec.slice(eq + 1)
  const hash = raw.indexOf('#')
  if (hash === -1) {
    if (!SLUG.test(raw)) {
      throw new UsageError(tCore('core.run.invalidSlug', { name }, locale))
    }
    return { name, identifier: raw, field: undefined }
  }
  const [identifier, field, ...rest] = raw.split('#')
  if (rest.length > 0 || !SLUG.test(identifier) || !FIELD.test(field ?? '')) {
    throw new UsageError(tCore('core.run.invalidSlugField', { name }, locale))
  }
  return { name, identifier, field }
}

// 与服务端的规则一致：去掉首尾空白后不超过上限，不含控制字符，只有空白的当作没写
function parsePurpose(value, locale) {
  const text = value.trim()
  if (text.length > MAX_PURPOSE) {
    throw new UsageError(tCore('core.run.purposeTooLong', { max: MAX_PURPOSE }, locale))
  }
  if (CONTROL.test(text)) {
    throw new UsageError(tCore('core.run.purposeControlChars', undefined, locale))
  }
  return text || undefined
}

// 服务端的错误文字原样给出，去掉控制与格式字符；万一带着访问密钥也盖掉
function serverError(data, status, key, locale) {
  const text = typeof data?.error === 'string' ? data.error : ''
  const clean = plain(key ? text.split(key).join('***') : text)
  return clean || tCore('core.http.httpStatus', { status }, locale)
}

// 已到期的凭据：服务端照常给值，在 expired 里列出标识与到期时间。旧的服务端没有这一项，按没有处理；
// 格式不对的项跳过，不因为提示让整次失败。打印之前去掉控制字符
function expiredOf(data) {
  if (!Array.isArray(data?.expired)) return []
  return data.expired.flatMap((item) =>
    typeof item?.identifier === 'string' && typeof item.expiresAt === 'string'
      ? [{ identifier: plain(item.identifier), expiresAt: plain(item.expiresAt) }]
      : [],
  )
}

// 按 refs 的顺序取出响应里的值；对不上时为 null。
// 请求省略 field 时服务端回 field: 'value'；同一个标识同时请求裸标识与 #value 时按响应顺序依次取出
function valuesOf(data, refs) {
  if (!Array.isArray(data?.values) || data.values.length !== refs.length) return null
  const queues = new Map()
  for (const item of data.values) {
    if (typeof item?.identifier !== 'string' || typeof item.field !== 'string') return null
    if (typeof item.value !== 'string') return null
    const key = `${item.identifier}#${item.field}`
    const list = queues.get(key)
    if (list) list.push(item.value)
    else queues.set(key, [item.value])
  }
  const values = []
  for (const r of refs) {
    const list = queues.get(`${r.identifier}#${r.field ?? 'value'}`)
    if (!list || list.length === 0) return null
    values.push(list.shift())
  }
  return values
}

// 一次请求取全部值：任何一项取不到时整次失败，响应里不带值。连同已到期的凭据一起返回
async function resolveValues({ url, key }, refs, purpose, locale) {
  let res
  let text
  try {
    res = await fetch(`${url}/v1/credentials/resolve`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${key}`,
        ...acceptLanguageHeader(locale),
      },
      body: JSON.stringify(purpose === undefined ? { refs } : { refs, purpose }),
      // 不跟着跳转走：访问密钥只发给配置的地址
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT),
    })
    text = await res.text()
  } catch (err) {
    throw new KiokuFailure(fetchFailure(err, TIMEOUT, locale))
  }
  if (isRedirect(res.status)) {
    throw new KiokuFailure(redirectError(res.status, res.headers.get('location'), url, locale))
  }
  let data
  try {
    data = JSON.parse(text)
  } catch {
    // 不是 JSON 时按没有错误文字处理
  }
  // 401 与 503 database_unavailable 优先用这边的清晰提示（服务端原文若误带出当前密钥则留待打码）
  const rejected = res.ok ? null : rejectionOf(res.status, data, locale)
  if (rejected instanceof DatabaseUnavailable) throw rejected
  if (rejected instanceof KeyRejected) {
    const echoed = typeof data?.error === 'string' && data.error.includes(key)
    if (!echoed) throw rejected
  }
  if (!res.ok) throw new KiokuFailure(serverError(data, res.status, key, locale))
  const values = valuesOf(data, refs)
  if (!values) throw new KiokuFailure(tCore('core.http.invalidResponse', undefined, locale))
  return { values, expired: expiredOf(data) }
}

// 子进程的一路输出打过码写到本进程对应的输出，全部写出之后 resolve
function relay(source, target, values) {
  const redactor = createRedactor(values)
  source.pipe(redactor)
  redactor.pipe(target, { end: false })
  // 子进程这一路出错或没有正常结束就关了，也把留着的尾巴冲刷出去
  const finish = () => {
    if (!redactor.writableEnded) redactor.end()
  }
  source.once('error', finish)
  source.once('close', finish)
  target.on('error', () => {
    // 下游已经关了（例如后面接着 head）：关掉给命令的这一路输出，等命令自己结束，退出码按命令的结果。
    // 命令再写就会出错：Node 给子进程的输出是 UNIX 套接字对，macOS 上命令收到 SIGPIPE；Linux 上关的时候
    // 还有没读完的数据，连接被重置，命令拿到的是 ECONNRESET，收不到 SIGPIPE，多半自己报错退出
    redactor.unpipe(target)
    redactor.resume()
    source.destroy()
  })
  return new Promise((resolve) => redactor.once('end', resolve))
}

// 本进程的标准输出与标准错误都写完：之前写进去的都交给系统之后才回调。自己以信号结束之前要等这一步，
// 否则还排着队的输出就丢了
function flushed() {
  const flush = (stream) => new Promise((resolve) => stream.write('', () => resolve()))
  return Promise.all([flush(process.stdout), flush(process.stderr)])
}

// 以这个信号结束本进程：外层的 shell 据此决定要不要停下。例如循环里按了 Ctrl-C，
// kioku 按 128 + n 正常退出的话，shell 当作命令自己处理了 SIGINT，循环会接着跑。
// 发不出、或者发了进程还在的，退回 128 + 信号编号作为退出码
function exitBySignal(signal) {
  if (!NOT_RERAISED.has(signal)) {
    try {
      process.kill(process.pid, signal)
    } catch {
      // 认不出的信号名
    }
  }
  return 128 + (constants.signals[signal] ?? 0)
}

// 启动命令，等它结束、输出写完，返回退出码；命令被信号结束时本进程以同一个信号结束
function runCommand(command, args, env, values, locale) {
  return new Promise((resolve) => {
    let child
    let run
    try {
      // Windows 上 npm、pnpm 这类命令是 .cmd，要经 cmd.exe 起（launch 算好怎么起）
      run = launch(command, args, env, { locale })
      if (!run) {
        process.stderr.write(`${tCore('core.run.commandNotFound', { command }, locale)}\n`)
        resolve(127)
        return
      }
      // 不用 detached：命令留在 kioku 的进程组里，整组被结束时它不会变成带着值的孤儿进程
      child = spawn(run.file, run.args, {
        env,
        stdio: ['inherit', 'pipe', 'pipe'],
        ...run.options,
      })
    } catch (err) {
      process.stderr.write(
        `${tCore('core.run.spawnFailed', { command, reason: failureText(err, locale) }, locale)}\n`,
      )
      resolve(126)
      return
    }
    let failure
    child.once('error', (err) => {
      failure = err
    })
    // 命令结束之后、输出写完之前收到的信号：等输出写完，kioku 以它结束
    let late
    const stopListening = () => {
      for (const signal of SIGNALS) process.off(signal, onSignal)
    }
    const onSignal = (signal) => {
      if (child.exitCode === null && child.signalCode === null) {
        // 隔着 cmd.exe 时连它下面真正的命令一起结束，不留一个带着值的进程
        if (signal !== 'SIGINT' || !FROM_TERMINAL) killTree(child, signal, { shell: run.shell })
        return
      }
      if (late === undefined) {
        // 命令已经结束、输出还没写完：交给下面 close 的处理，写完再结束
        late = signal
        return
      }
      // 又收到一次：不再等（例如命令留下的后台进程一直占着输出），立刻以这个信号结束
      stopListening()
      process.kill(process.pid, signal)
    }
    for (const signal of SIGNALS) process.on(signal, onSignal)
    const outputs = [
      relay(child.stdout, process.stdout, values),
      relay(child.stderr, process.stderr, values),
    ]
    child.once('close', async (code, signal) => {
      await Promise.all(outputs)
      if (child.pid === undefined) {
        stopListening()
        // 没能启动：和 shell 一样，找不到命令为 127，别的为 126
        const notFound = failure?.code === 'ENOENT'
        process.stderr.write(
          notFound
            ? `${tCore('core.run.commandNotFound', { command }, locale)}\n`
            : `${tCore('core.run.spawnFailed', { command, reason: errorKind(failure, locale) }, locale)}\n`,
        )
        resolve(notFound ? 127 : 126)
        return
      }
      // 正常退出也先等输出写完、再去掉信号的处理：这期间收到的信号同样等写完再结束，
      // 否则 Node 还在往外写的时候被信号结束，排着队的输出就丢了
      await flushed()
      const ending = signal ?? late
      stopListening()
      resolve(ending ? exitBySignal(ending) : (code ?? 1))
    })
  })
}

export async function run(
  argv,
  {
    locale,
    env: baseEnv = process.env,
    out = process.stdout,
    err = process.stderr,
    bundledPlatform,
    resolveTarget,
  } = {},
) {
  const loc = resolveLocale(baseEnv, locale)
  const usage = runUsage(loc)
  let options
  try {
    options = parseRunArgs(argv, loc)
  } catch (error) {
    if (!(error instanceof UsageError)) throw error
    err.write(`${tCore('core.cli.errorPrefix', { message: error.message }, loc)}\n\n${usage}`)
    return 2
  }
  if (options.help) {
    out.write(usage)
    return 0
  }
  const { refs, variables, platform, purpose, command, args } = options
  let resolved
  try {
    const target = resolveTarget
      ? await resolveTarget({ platform, env: baseEnv, locale: loc })
      : await loadConfig(baseEnv, loc, { platform, bundledPlatform })
    resolved = await resolveValues(target, refs, purpose, loc)
  } catch (error) {
    if (error instanceof UsageError) {
      err.write(`${tCore('core.cli.errorPrefix', { message: error.message }, loc)}\n\n${usage}`)
      return 2
    }
    if (!(error instanceof KiokuFailure)) throw error
    err.write(`${tCore('core.cli.errorPrefix', { message: error.message }, loc)}\n`)
    return 2
  }
  const { values, expired } = resolved
  const withNul = refs.findIndex((_, i) => values[i].includes('\0'))
  if (withNul !== -1) {
    const { identifier, field } = refs[withNul]
    const label = field === undefined ? identifier : `${identifier}#${field}`
    err.write(`${tCore('core.run.valueContainsNul', { label }, loc)}\n`)
    return 2
  }
  const env = { ...baseEnv }
  if (process.platform === 'win32') {
    const blocked = new Set(KEY_VARIABLES.map((n) => n.toUpperCase()))
    for (const k of Object.keys(env)) {
      if (blocked.has(k.toUpperCase())) delete env[k]
    }
  } else {
    for (const name of KEY_VARIABLES) delete env[name]
  }
  for (const [name, index] of variables) env[name] = values[index]
  const short = variables.filter(([, index]) => !redactable(values[index])).map(([name]) => name)
  if (short.length > 0) {
    const vars = short.join(tCore('core.listSeparator', undefined, loc))
    err.write(`${tCore('core.run.shortValueWarning', { vars }, loc)}\n`)
  }
  // 已到期的照常交给命令，提示一句：值可能已失效，命令失败时先想到它
  for (const { identifier, expiresAt } of expired) {
    err.write(`${tCore('core.run.expiredWarning', { identifier, expiresAt }, loc)}\n`)
  }
  return runCommand(command, args, env, values, loc)
}
