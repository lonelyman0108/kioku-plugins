// kioku 命令的地址与访问密钥：从环境变量与访问密钥文件读

import { readFile, utimes } from 'node:fs/promises'

import { errorKind, keyFormatError, KiokuFailure } from './http.mjs'
import { resolveLocale, tCore } from './i18n.mjs'
import { serverUrlProblem } from './profile.mjs'

// 地址或访问密钥根本没有配（区别于配了但不对）
export class NotConfigured extends KiokuFailure {}

// 地址与访问密钥。访问密钥先读插件在会话开始时配好的 KIOKU_API_KEY_FILE，读不到再用 KIOKU_API_KEY；
// 两样都没有才报错，报错只写文件的位置与错误类别
export async function loadConfig(env, locale = undefined) {
  const loc = resolveLocale(env, locale)
  const url = (env.KIOKU_SERVER_URL ?? '').trim().replace(/\/+$/, '')
  const file = env.KIOKU_API_KEY_FILE
  let key = ''
  let fileProblem
  if (file) {
    try {
      key = (await readFile(file, 'utf8')).trim()
      if (!key) fileProblem = tCore('core.config.emptyKeyFile', undefined, loc)
    } catch (err) {
      fileProblem = errorKind(err, loc)
    }
    // 用的时候更新修改时间：会话开始时会删掉很久没用过的访问密钥文件
    if (key) await utimes(file, new Date(), new Date()).catch(() => {})
  }
  if (!key) key = (env.KIOKU_API_KEY ?? '').trim()
  if (!url) throw new NotConfigured(tCore('core.config.notConfigured', undefined, loc))
  if (!key) {
    if (!fileProblem) throw new NotConfigured(tCore('core.config.notConfigured', undefined, loc))
    throw new KiokuFailure(
      tCore('core.config.readKeyFileFailed', { file, problem: fileProblem }, loc),
    )
  }
  const urlProblem = serverUrlProblem(url, loc)
  if (urlProblem) {
    const subject = tCore('core.profile.urlSubject', undefined, loc)
    const replacement = tCore('core.config.urlSubjectReplacement', undefined, loc)
    throw new KiokuFailure(
      urlProblem.startsWith(subject)
        ? `${replacement}${urlProblem.slice(subject.length)}`
        : urlProblem,
    )
  }
  const problem = keyFormatError(key, loc)
  if (problem) throw new KiokuFailure(problem)
  return { url, key }
}
