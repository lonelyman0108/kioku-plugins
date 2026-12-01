// 读访问密钥，不经过命令行参数（会进 shell 的历史与进程列表）：先看 KIOKU_API_KEY，
// 标准输入不是终端时读它的全部内容，是终端时提示输入、不回显

import { StringDecoder } from 'node:string_decoder'

import { KiokuFailure } from './core.ts'
import { getLocale, resolveCliLocale, tFor, type Locale } from './i18n/index.ts'
import type { Env, Reader, Writer } from './types.ts'
import { registerRawRestore } from './ui/screen.ts'

const MAX_SECRET_BYTES = 64 * 1024

async function readAll(
  stream: AsyncIterable<Buffer | string>,
  locale: Locale = getLocale(),
): Promise<string> {
  const tr = tFor(locale)
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of stream) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk
    total += buf.byteLength
    if (total > MAX_SECRET_BYTES) {
      throw new KiokuFailure(
        tr('common.secret.inputTooLarge', {
          subject: tr('common.secret.subjectApiKey'),
          kib: Math.round(MAX_SECRET_BYTES / 1024),
        }),
      )
    }
    chunks.push(buf)
  }
  return Buffer.concat(chunks).toString('utf8')
}

// 终端发来的转义序列（方向键、粘贴的起止标记这类）：不是输入的内容
// eslint-disable-next-line no-control-regex
const ESCAPES = /\u001b(?:\[[0-9;?]*[ -/]*[@-~]|O.|.)?/g

// 把终端发来的一段字符并进已经输入的内容，返回 { value, done }：done 为 'enter' 是输完了，'cancel' 是取消。
// 回车结束，Ctrl-C、Ctrl-D 取消，退格删掉一个字，Ctrl-U 清空；别的控制字符与转义序列不算输入
export function applyKeys(
  value: string,
  text: string,
): { value: string; done: 'enter' | 'cancel' | null } {
  let chars = Array.from(value)
  for (const char of text.replace(ESCAPES, '')) {
    if (char === '\r' || char === '\n') return { value: chars.join(''), done: 'enter' }
    if (char === '\u0003' || char === '\u0004') return { value: '', done: 'cancel' }
    if (char === '\u007f' || char === '\b') chars.pop()
    else if (char === '\u0015') chars = []
    else if (!/\p{Cc}/u.test(char)) chars.push(char)
  }
  return { value: chars.join(''), done: null }
}

// 在终端里读一行，不回显。不管怎么结束都把终端改回原来的模式
export function readHidden(
  stdin: Reader,
  out: Writer,
  label: string,
  {
    maxBytes = MAX_SECRET_BYTES,
    subject,
    locale = getLocale(),
  }: { maxBytes?: number; subject?: string; locale?: Locale } = {},
): Promise<string> {
  const tr = tFor(locale)
  const resolvedSubject = subject ?? tr('common.secret.subjectApiKey')
  return new Promise((resolve, reject) => {
    let value = ''
    let finished = false
    const wasRaw = Boolean((stdin as { isRaw?: boolean }).isRaw)
    let unregisterRaw = () => {}
    // 一个字可能被切在两块里：按 UTF-8 接着解码
    const decoder = new StringDecoder('utf8')
    const finish = <T>(fn: (arg: T) => void, arg: T) => {
      if (finished) return
      finished = true
      unregisterRaw()
      stdin.off?.('data', onData)
      stdin.off?.('end', onEnd)
      stdin.off?.('error', onError)
      try {
        stdin.setRawMode?.(wasRaw)
      } catch {
        // 终端已经没了
      }
      stdin.pause?.()
      out.write('\n')
      fn(arg)
    }
    const onData = (chunk: unknown) => {
      const text = typeof chunk === 'string' ? chunk : decoder.write(chunk as Buffer)
      const result = applyKeys(value, text)
      value = result.value
      if (Buffer.byteLength(value, 'utf8') > maxBytes) {
        value = ''
        finish(
          reject,
          new KiokuFailure(
            tr('common.secret.inputTooLarge', {
              subject: resolvedSubject,
              kib: Math.round(maxBytes / 1024),
            }),
          ),
        )
        return
      }
      if (result.done === 'enter') finish(resolve, value)
      else if (result.done === 'cancel') {
        finish(reject, new KiokuFailure(tr('common.secret.cancelled')))
      }
    }
    // 终端挂断：按取消算，不拿半截的输入当有效值
    const onEnd = () =>
      finish(
        reject,
        new KiokuFailure(tr('common.secret.inputInterrupted', { subject: resolvedSubject })),
      )
    const onError = () =>
      finish(
        reject,
        new KiokuFailure(tr('common.secret.readTerminalFailed', { subject: resolvedSubject })),
      )
    out.write(label)
    try {
      stdin.setRawMode?.(true)
    } catch {
      // 忽略非原生 TTY
    }
    unregisterRaw = registerRawRestore(() => {
      stdin.setRawMode?.(wasRaw)
    })
    stdin.resume?.()
    stdin.on?.('data', onData)
    stdin.on?.('end', onEnd)
    stdin.on?.('error', onError)
  })
}

// 没有给访问密钥时返回空字符串
export async function readSecret({
  env = process.env,
  stdin = process.stdin,
  out = process.stderr,
  canLogin = false,
  hasSaved = false,
}: {
  env?: Env
  stdin?: Reader
  out?: Writer
  canLogin?: boolean
  hasSaved?: boolean
} = {}): Promise<string> {
  const locale = resolveCliLocale(env)
  const tr = tFor(locale)
  const fromEnv = (env.KIOKU_API_KEY ?? '').trim()
  if (fromEnv) return fromEnv
  if (!stdin.isTTY) return (await readAll(stdin, locale)).trim()
  const label = hasSaved
    ? tr('common.secret.promptSaved')
    : canLogin
      ? tr('common.secret.promptLogin')
      : tr('common.secret.promptPlain')
  return (await readHidden(stdin, out, label, { locale })).trim()
}
