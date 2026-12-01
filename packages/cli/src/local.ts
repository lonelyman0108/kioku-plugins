// 向导里的「本机起一个 Kioku」：在一个目录里放好 compose.yaml 与 .env，用 Docker 起服务，等它就绪，
// 再等用户在管理界面建好第一个管理员。已有的文件不覆盖；端口被占时只说明，不动别的进程

import { randomBytes } from 'node:crypto'
import { chmod, lstat, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { connect, createServer } from 'node:net'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

import { probeServer, type ServerProbe } from './api.ts'
import { KiokuFailure, capture, errorKind, plain } from './core.ts'
import {
  acceptLanguageHeader,
  getLocale,
  resolveCliLocale,
  tFor,
  type Locale,
} from './i18n/index.ts'
import type { Env } from './types.ts'

const REPO = 'lonelyman0108/kioku'
export const LATEST_RELEASE_URL = `https://api.github.com/repos/${REPO}/releases/latest`

// 仓库里某个版本（tag 或分支）的文件
export function rawUrl(ref: string, file: string): string {
  return `https://raw.githubusercontent.com/${REPO}/${ref}/${file}`
}

export interface ReleaseInfo {
  ref: string
  imageTag: string
  release: boolean
  problem?: string
}

// 用哪个版本：最新的正式版，compose.yaml、.env.example 从它的 tag 取，镜像固定在这个版本号；
// 取不到时退回 main 上的文件与 edge 镜像（main 上最新的提交），problem 写明原因。
// 返回 { ref, imageTag, release, problem? }
export async function latestRelease({
  fetchImpl = fetch,
  locale = getLocale(),
}: { fetchImpl?: typeof fetch; locale?: Locale } = {}): Promise<ReleaseInfo> {
  const tr = tFor(locale)
  let problem: string
  try {
    const res = await fetchImpl(LATEST_RELEASE_URL, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'kioku-cli' },
      signal: AbortSignal.timeout(10_000),
    })
    const data = res.ok
      ? ((await res.json().catch(() => null)) as { tag_name?: unknown } | null)
      : null
    const tag = typeof data?.tag_name === 'string' ? data.tag_name : ''
    const match = /^v?(\d+\.\d+\.\d+)$/.exec(tag)
    if (match) return { ref: tag, imageTag: match[1], release: true }
    problem = res.ok ? tr('common.local.unrecognizedVersion') : `HTTP ${res.status}`
  } catch (err) {
    problem = networkReason(err, locale)
  }
  return { ref: 'main', imageTag: 'edge', release: false, problem }
}

// fetch 失败的原因：超时、错误码，或者笼统的网络错误
function networkReason(err: unknown, locale: Locale = getLocale()): string {
  const tr = tFor(locale)
  const e = err as { name?: string; cause?: { code?: unknown } } | null
  const code = e?.cause?.code
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return tr('common.local.timeout')
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]*$/.test(code)
    ? code
    : tr('common.local.networkError')
}

export const LOCAL_PORT = 18920
export const LOCAL_URL = `http://127.0.0.1:${LOCAL_PORT}`

export function defaultLocalDir(env: Env): string {
  return join(env.HOME || env.USERPROFILE || homedir(), 'kioku')
}

// 目录：~ 开头的换成主目录
export function expandDir(dir: string, env: Env): string {
  const home = env.HOME || env.USERPROFILE || homedir()
  return resolve(dir === '~' ? home : dir.replace(/^~(?=[/\\])/, home))
}

// .env 里要生成的几项：两个数据库密码是 24 字节的十六进制，
// 主密钥是 32 字节的 base64，初始化码是 16 字节的十六进制
export function generateSecrets(random = randomBytes): Record<string, string> {
  return {
    POSTGRES_PASSWORD: random(24).toString('hex'),
    KIOKU_DB_PASSWORD: random(24).toString('hex'),
    KIOKU_MASTER_KEY: random(32).toString('base64'),
    KIOKU_SETUP_CODE: random(16).toString('hex'),
  }
}

// 只在本机用的设置：管理界面走 http://127.0.0.1，登录 Cookie 不能要求 HTTPS；端口只发布在本机
export const LOCAL_SETTINGS = { KIOKU_COOKIE_SECURE: 'false', KIOKU_BIND: '127.0.0.1' }

// 照着 .env.example 填：示例里有这一项就在原处填上；只有注释掉的（「# 名字=」）才填在注释那一行，
// 免得说明里举的例子被填上、真正的那一行还空着（后出现的那行生效）。示例里没有的加在最后
export function fillEnv(template: string, values: Record<string, string>): string {
  const lines = template.split(/\r?\n/)
  const nameOf = (line: string, commented: boolean) =>
    (commented ? /^\s*#\s*([A-Z][A-Z0-9_]*)=/ : /^\s*([A-Z][A-Z0-9_]*)=/).exec(line)?.[1]
  const done = new Set<string>()
  const next = [...lines]
  for (const commented of [false, true]) {
    next.forEach((line, index) => {
      const name = nameOf(line, commented)
      if (!name || !Object.hasOwn(values, name) || done.has(name)) return
      done.add(name)
      next[index] = `${name}=${values[name]}`
    })
  }
  while (next.length && next.at(-1) === '') next.pop()
  for (const [name, value] of Object.entries(values)) {
    if (!done.has(name)) next.push(`${name}=${value}`)
  }
  return `${next.join('\n')}\n`
}

// .env 里写的一项的值；没有为 null
export function envValue(text: string, name: string): string | null {
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([A-Z][A-Z0-9_]*)=(.*)$/.exec(line)
    if (match?.[1] === name) return match[2].trim().replace(/^(["'])(.*)\1$/, '$2')
  }
  return null
}

// .env 里 KIOKU_TAG 上面的说明
function tagNote(imageTag: string, locale: Locale = getLocale()): string {
  const tr = tFor(locale)
  return imageTag === 'edge'
    ? tr('common.local.tagNoteEdge')
    : tr('common.local.tagNoteRelease', { imageTag })
}

// 写 .env：只给本人读写，已有的不覆盖。imageTag 给了时 KIOKU_TAG 写成它，上面加一行说明。
// 返回 { written, file, setupCode }：已有的文件不动，初始化码取它里面写的（没写为 null，要看日志）
export async function writeEnvFile(
  dir: string,
  template: string,
  {
    random,
    imageTag,
    locale = getLocale(),
  }: { random?: typeof randomBytes; imageTag?: string; locale?: Locale } = {},
): Promise<{ written: boolean; file: string; setupCode: string | null }> {
  const tr = tFor(locale)
  const file = join(dir, '.env')
  const existing = await readFile(file, 'utf8').catch((err: unknown) => {
    if ((err as NodeJS.ErrnoException | null)?.code === 'ENOENT') return null
    throw new KiokuFailure(
      tr('common.files.readFailed', { file: plain(file), kind: errorKind(err, locale) }),
    )
  })
  if (existing !== null) {
    return { written: false, file, setupCode: envValue(existing, 'KIOKU_SETUP_CODE') || null }
  }
  const secrets = generateSecrets(random)
  let body = fillEnv(template, {
    ...secrets,
    ...LOCAL_SETTINGS,
    ...(imageTag ? { KIOKU_TAG: imageTag } : {}),
  })
  if (imageTag) body = body.replace(/^KIOKU_TAG=/m, `${tagNote(imageTag, locale)}\nKIOKU_TAG=`)
  try {
    // wx：写的这一刻别人刚建了也不覆盖
    await writeFile(file, body, { mode: 0o600, flag: 'wx' })
    await chmod(file, 0o600)
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code === 'EEXIST') {
      const info = await lstat(file).catch(() => null)
      if (!info || info.isSymbolicLink() || !info.isFile()) {
        throw new KiokuFailure(tr('common.local.targetExistsUnreadable', { file: plain(file) }))
      }
      const retried = await readFile(file, 'utf8').catch((readErr: unknown) => {
        throw new KiokuFailure(
          tr('common.files.readFailed', { file: plain(file), kind: errorKind(readErr, locale) }),
        )
      })
      return { written: false, file, setupCode: envValue(retried, 'KIOKU_SETUP_CODE') || null }
    }
    await rm(file, { force: true }).catch(() => {})
    throw new KiokuFailure(
      tr('common.files.writeFailed', { file: plain(file), kind: errorKind(err, locale) }),
    )
  }
  return { written: true, file, setupCode: secrets.KIOKU_SETUP_CODE }
}

// 下载一个文件放进目录；已有的不覆盖，返回 'kept'，下载了返回 'downloaded'。失败时抛 KiokuFailure
export async function download(
  url: string,
  file: string,
  { fetchImpl = fetch, locale = getLocale() }: { fetchImpl?: typeof fetch; locale?: Locale } = {},
): Promise<'kept' | 'downloaded'> {
  const tr = tFor(locale)
  if (
    await readFile(file).then(
      () => true,
      () => false,
    )
  ) {
    return 'kept'
  }
  let text: string
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(20_000) })
    if (!res.ok) {
      throw new KiokuFailure(
        tr('common.local.downloadFailed', { url, reason: `HTTP ${res.status}` }),
      )
    }
    text = await res.text()
  } catch (err) {
    if (err instanceof KiokuFailure) throw err
    throw new KiokuFailure(
      tr('common.local.downloadFailed', { url, reason: networkReason(err, locale) }),
    )
  }
  try {
    await writeFile(file, text, { flag: 'wx' })
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code === 'EEXIST') return 'kept'
    throw new KiokuFailure(
      tr('common.files.writeFailed', { file: plain(file), kind: errorKind(err, locale) }),
    )
  }
  return 'downloaded'
}

// 下载失败时让用户自己运行的命令（PowerShell 下 curl 是 Invoke-WebRequest 别名，需写 curl.exe）
export function manualDownload(dir: string, ref = 'main', platform = process.platform): string {
  if (platform === 'win32') {
    return [
      `New-Item -ItemType Directory -Force "${dir}" | Out-Null; Set-Location "${dir}"`,
      `curl.exe -fsSLO ${rawUrl(ref, 'compose.yaml')}`,
      `curl.exe -fsSL -o .env.example ${rawUrl(ref, '.env.example')}`,
    ].join('\n')
  }
  return [
    `mkdir -p ${dir} && cd ${dir}`,
    `curl -fsSLO ${rawUrl(ref, 'compose.yaml')}`,
    `curl -fsSL -o .env.example ${rawUrl(ref, '.env.example')}`,
  ].join('\n')
}

// 准备目录：建目录、从 release.ref 下载 compose.yaml 与 .env.example、生成 .env（镜像固定在 release.imageTag）。
// 返回 { files, env }
export async function prepareDir(
  dir: string,
  release: ReleaseInfo,
  {
    fetchImpl,
    random,
    locale = getLocale(),
  }: { fetchImpl?: typeof fetch; random?: typeof randomBytes; locale?: Locale } = {},
) {
  const tr = tFor(locale)
  try {
    await mkdir(dir, { recursive: true })
  } catch (err) {
    throw new KiokuFailure(
      tr('common.local.mkdirFailed', { dir: plain(dir), kind: errorKind(err, locale) }),
    )
  }
  const fetchFile = (name: string, file: string) =>
    download(rawUrl(release.ref, name), file, { fetchImpl, locale })
  const compose = await fetchFile('compose.yaml', join(dir, 'compose.yaml'))
  const example = await fetchFile('.env.example', join(dir, '.env.example'))
  const examplePath = join(dir, '.env.example')
  let template: string
  try {
    template = await readFile(examplePath, 'utf8')
  } catch (err) {
    throw new KiokuFailure(
      tr('common.files.readFailed', { file: plain(examplePath), kind: errorKind(err, locale) }),
    )
  }
  const env = await writeEnvFile(dir, template, { random, imageTag: release.imageTag, locale })
  return { files: { compose, example }, env }
}

// 这个目录里的 .env 写的初始化码；没有为 null
export async function setupCodeIn(dir: string): Promise<string | null> {
  const text = await readFile(join(dir, '.env'), 'utf8').catch(() => null)
  return (text && envValue(text, 'KIOKU_SETUP_CODE')) || null
}

// 这个目录的 compose 项目里有没有 kioku 服务：'none'（没有 compose.yaml，或者没建过容器）、
// 'stopped'（建过、没在运行）、'running'。无法查看的按 'none' 算
export async function composeState(dir: string, env: Env): Promise<'none' | 'stopped' | 'running'> {
  if (!(await stat(join(dir, 'compose.yaml')).catch(() => null))) return 'none'
  const base = ['compose', '-f', join(dir, 'compose.yaml'), '--project-directory', dir, 'ps']
  const services = async (args: string[]) => {
    const result = await capture('docker', [...base, ...args], env, { timeout: 30_000 })
    return result.found && result.ok ? result.stdout.split(/\r?\n/).map((line) => line.trim()) : []
  }
  if (!(await services(['-a', '--services'])).includes('kioku')) return 'none'
  return (await services(['--services', '--status', 'running'])).includes('kioku')
    ? 'running'
    : 'stopped'
}

// docker compose 能不能用
export async function hasCompose(env: Env): Promise<boolean> {
  const result = await capture('docker', ['compose', 'version'], env, { timeout: 20_000 })
  return Boolean(result.found && result.ok)
}

// 端口有没有被别的程序占用：连得上，或者绑不上。只试绑 127.0.0.1 不够：别的程序听着 [::] 或 0.0.0.0 时
// 有的系统照样让绑更具体的地址
export async function portBusy(port: number, host = '127.0.0.1'): Promise<boolean> {
  const answers = await new Promise<boolean>((done) => {
    const socket = connect({ port, host })
    socket.setTimeout(1000)
    const finish = (value: boolean) => {
      socket.destroy()
      done(value)
    }
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
  if (answers) return true
  return new Promise<boolean>((done) => {
    const server = createServer()
    server.once('error', (err: NodeJS.ErrnoException) => done(err?.code === 'EADDRINUSE'))
    server.once('listening', () => server.close(() => done(false)))
    server.listen(port, host)
  })
}

// docker compose up -d：用这个目录的 compose.yaml 与 .env。失败时抛 KiokuFailure，输出只取最后几行
export async function composeUp(dir: string, env: Env): Promise<void> {
  const tr = tFor(resolveCliLocale(env))
  const result = await capture(
    'docker',
    ['compose', '-f', join(dir, 'compose.yaml'), '--project-directory', dir, 'up', '-d'],
    env,
    { timeout: 30 * 60_000 },
  )
  if (!result.found) throw new KiokuFailure(tr('common.local.dockerNotFound'))
  if (!result.ok) {
    const tail = plain(result.output.trim().split(/\r?\n/).slice(-5).join('\n'))
    throw new KiokuFailure(tr('common.local.composeUpFailed', { tail }))
  }
}

// 轮询直到 check 返回真，或者到时限或取消；返回有没有等到
export async function waitUntil(
  check: () => Promise<boolean>,
  {
    timeoutMs,
    intervalMs = 2000,
    sleep,
    now = () => Date.now(),
    signal,
  }: {
    timeoutMs: number
    intervalMs?: number
    sleep?: (ms: number) => Promise<void>
    now?: () => number
    signal?: AbortSignal
  },
): Promise<boolean> {
  const waitStep = (ms: number): Promise<boolean> => {
    if (signal?.aborted) return Promise.resolve(false)
    if (!signal) {
      const p = sleep ? sleep(ms) : new Promise<void>((done) => setTimeout(done, ms))
      return p.then(() => true)
    }
    return new Promise<boolean>((done) => {
      let timer: ReturnType<typeof setTimeout> | null = null
      const finish = (ok: boolean) => {
        if (timer) clearTimeout(timer)
        signal.removeEventListener('abort', onAbort)
        done(ok)
      }
      const onAbort = () => finish(false)
      signal.addEventListener('abort', onAbort, { once: true })
      if (sleep) {
        sleep(ms).then(
          () => finish(!signal.aborted),
          () => finish(false),
        )
      } else {
        timer = setTimeout(() => finish(!signal.aborted), ms)
      }
    })
  }
  const deadline = now() + timeoutMs
  while (now() < deadline) {
    if (signal?.aborted) return false
    if (await check().catch(() => false)) return true
    if (signal?.aborted) return false
    if (!(await waitStep(intervalMs))) return false
  }
  return false
}

// /v1/health 回 200
export async function healthy(url: string, locale: Locale = getLocale()): Promise<boolean> {
  try {
    const res = await fetch(`${url}/v1/health`, {
      headers: { ...acceptLanguageHeader(locale) },
      redirect: 'manual',
      signal: AbortSignal.timeout(3000),
    })
    return res.status === 200
  } catch {
    return false
  }
}

export function probeLocalHealth(url: string, locale: Locale = getLocale()): Promise<ServerProbe> {
  return probeServer(url, locale)
}

// 第一个管理员建好了没有（/v1/setup/status 的 needsSetup 变成 false）
export async function setupDone(url: string, locale: Locale = getLocale()): Promise<boolean> {
  try {
    const res = await fetch(`${url}/v1/setup/status`, {
      headers: { ...acceptLanguageHeader(locale) },
      redirect: 'manual',
      signal: AbortSignal.timeout(3000),
    })
    const data = (await res.json()) as { needsSetup?: unknown } | null
    return res.status === 200 && data?.needsSetup === false
  } catch {
    return false
  }
}
