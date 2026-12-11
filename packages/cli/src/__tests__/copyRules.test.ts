import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { CORE_MESSAGES } from '../core.ts'
import { CLI_MESSAGES, SUPPORTED_LOCALES } from '../i18n/index.ts'

const SRC_DIR = dirname(dirname(fileURLToPath(import.meta.url)))

function collectTsFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === '__tests__' || name === 'dist' || name === 'node_modules') continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...collectTsFiles(full))
    else if (name.endsWith('.ts')) out.push(full)
  }
  return out.sort()
}

function stripComments(text: string): string {
  let out = ''
  let i = 0
  let inBlock = false
  let quote: '"' | "'" | '`' | null = null
  let inRegex = false
  let inRegexClass = false
  let prevSig = ''

  while (i < text.length) {
    const ch = text[i]
    const next = text[i + 1]

    if (inBlock) {
      if (ch === '*' && next === '/') {
        inBlock = false
        i += 2
        continue
      }
      if (ch === '\n') out += '\n'
      i++
      continue
    }

    if (quote) {
      out += ch
      if (ch === '\\' && i + 1 < text.length) {
        out += text[i + 1]
        i += 2
        continue
      }
      if (ch === quote) {
        quote = null
        prevSig = '"'
      }
      i++
      continue
    }

    if (inRegex) {
      out += ch
      if (ch === '\\' && i + 1 < text.length) {
        out += text[i + 1]
        i += 2
        continue
      }
      if (ch === '[') inRegexClass = true
      else if (ch === ']' && inRegexClass) inRegexClass = false
      else if (ch === '/' && !inRegexClass) {
        inRegex = false
        prevSig = '/'
      } else if (ch === '\n') {
        inRegex = false
        inRegexClass = false
      }
      i++
      continue
    }

    if (ch === '/' && next === '*') {
      inBlock = true
      i += 2
      continue
    }
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch
      out += ch
      i++
      continue
    }
    if (
      ch === '/' &&
      (!prevSig || '(=,:[!&|?{};\n'.includes(prevSig) || /[+\-*%<>^~!]/.test(prevSig))
    ) {
      inRegex = true
      inRegexClass = false
      out += ch
      i++
      continue
    }
    out += ch
    if (!/[\t ]/.test(ch)) prevSig = ch
    i++
  }
  return out
}

const ALLOWED_URL_HOSTS = new Set([
  '127.0.0.1',
  'localhost',
  'example.com',
  'github.com',
  'api.github.com',
  'raw.githubusercontent.com',
  'registry.npmjs.org',
  'docs.astral.sh',
])

const SHARED_SECURITY_RULES: Array<[RegExp, string]> = [
  [
    /kioku_(?!(?:list_credentials|save_credential|reveal_credential|credential_delete|credential_save)\b)[a-zA-Z0-9_-]{16,}/,
    '源码中不得硬编码访问密钥样例',
  ],
]

const ZH_CN_BANNED_RULES: Array<[RegExp, string]> = [
  ...SHARED_SECURITY_RULES,
  [/[一这那每几]把|共 ?\S* ?把|\d\s*把/, '访问密钥的量词应使用「个」而非「把」'],
  [/(?:私人|基础)层|个人画像|分区|情节/, '已废弃的旧模型术语'],
  [/设备码|设备授权/, '对用户显示的文案应写「浏览器授权」「确认码」'],
  [/接入实例/, '应使用「客户端」而非旧词「接入实例」'],
  [/物种/, '应使用「类型」而非旧词「物种」'],
  [/正式词条|词条/, '应使用「正式记忆」或「记忆」而非旧词「词条」'],
  [/切片|变体/, '扁平模型不再使用「切片」「变体」'],
  [/切面|默认语境|透镜/, '扁平模型不再使用「切面」「默认语境」「透镜」'],
  [/主场|客场|记忆圈|主圈|关联圈|个人圈|独立圈/, '单人扁平架构不再使用记忆圈术语'],
  [/独立人格|人格配置/, '单人扁平架构不再使用独立人格术语'],
  [/敏感级|机密记忆/, '单人扁平架构不再使用敏感级与机密记忆术语'],
  [/联系人事实/, '单人扁平架构不再使用联系人事实术语'],
  [/地层/, '不再使用旧版地层视觉模型术语'],
  [
    /「客户端」页|legacy-upgrade|连接与终端/,
    '管理界面应引导至「设置 → 终端与密钥」，无旧升级页与旧标签名',
  ],
  [/召回说明|触发条件/, '应使用「触发场景」而非「召回说明」「触发条件」'],
  [/记忆 ?provider/i, '应使用「记忆提供方」'],
  [/启动上下文/, '应使用「启动加载」而非「启动上下文」'],
  [/宿主/, '对用户显示的文案应使用「客户端」而非「宿主」'],
  [/你/, '不使用第二人称「你」'],
  [/还没/, '应写「暂无」或「尚未」'],
  [/占着|用不了|读不了|拿不到|看得到|读得到|查不了|查不到/, '应使用正式产品用语替代口语'],
  [/坐标/, '不再使用旧坐标体系'],
  [/(?<!提示|弹出|外|组件|底)层(?!次|叠)/, '不再把记忆分类称为「层」'],
  [/(?<![\w/`.])Keys?(?![\w`])/, '对外术语应为「访问密钥」而非「Key」'],
  [/(?:所属|这个|该)应用|「应用」/, '服务端客户端实体应称「客户端」'],
  [/直读/, '凭据明文读取权限应使用「读取明文」或「注入与读取明文」，避免简称「直读」'],
]

const ZH_TW_BANNED_RULES: Array<[RegExp, string]> = [
  ...SHARED_SECURITY_RULES,
  [/[一這那每幾]把|共 ?\S* ?把|\d\s*把/, '存取金鑰的量詞應使用「個」而非「把」'],
  [/(?:私人|基礎)層|個人畫像|分區|情節/, '已廢棄的舊模型術語'],
  [/設備碼|設備授權|裝置碼|裝置授權/, '對用戶顯示的文案應寫「瀏覽器授權」「確認碼」'],
  [/接入實例/, '應使用「用戶端」而非舊詞「接入實例」'],
  [/物種/, '應使用「類型」而非舊詞「物種」'],
  [/正式詞條|詞條/, '應使用「正式記憶」或「記憶」而非舊詞「詞條」'],
  [/切片|變體/, '扁平模型不再使用「切片」「變體」'],
  [/切面|預設語境|透鏡/, '扁平模型不再使用「切面」「預設語境」「透鏡」'],
  [/主場|客場|記憶圈|主圈|關聯圈|個人圈|獨立圈/, '單人扁平架構不再使用記憶圈術語'],
  [/獨立人格|人格設定|人格配置/, '單人扁平架構不再使用獨立人格術語'],
  [/敏感級|機密記憶/, '單人扁平架構不再使用敏感級與機密記憶術語'],
  [/聯絡人事實|聯繫人事實/, '單人扁平架構不再使用聯絡人事實術語'],
  [/地層/, '不再使用舊版地層視覺模型術語'],
  [/召回說明|觸發條件/, '應使用「觸發場景」而非「召回說明」「觸發條件」'],
  [/啟動上下文/, '應使用「啟動載入」而非「啟動上下文」'],
  [/宿主/, '對用戶顯示的文案應使用「用戶端」而非「宿主」'],
  [/你/, '不使用第二人稱「你」'],
  [/還沒/, '應寫「暫無」或「尚未」'],
  [/座標/, '不再使用舊座標體系'],
  [/直讀/, '憑證明文讀取權限應使用「讀取明文」或「注入與讀取明文」，避免簡稱「直讀」'],
]

function rulesForFile(rel: string): Array<[RegExp, string]> {
  if (rel.startsWith('i18n/messages/zh-TW/')) return ZH_TW_BANNED_RULES
  if (rel.startsWith('i18n/messages/en/')) return SHARED_SECURITY_RULES
  return ZH_CN_BANNED_RULES
}

function placeholdersOf(text: string): string[] {
  const names = new Set<string>()
  for (const match of text.matchAll(/\{([A-Za-z0-9_]+)\}/g)) {
    if (match[1]) names.add(match[1])
  }
  return [...names].sort()
}

function assertCatalogParity(catalogs: Readonly<Record<string, Readonly<Record<string, string>>>>) {
  const baseKeys = Object.keys(catalogs['zh-CN'] ?? {}).sort()
  expect(baseKeys.length).toBeGreaterThan(0)
  for (const locale of SUPPORTED_LOCALES) {
    const table = catalogs[locale]
    expect(table, `missing locale ${locale}`).toBeDefined()
    expect(Object.keys(table).sort(), `keys mismatch for ${locale}`).toEqual(baseKeys)
    for (const key of baseKeys) {
      const text = table[key]
      expect(typeof text, `${locale}:${key}`).toBe('string')
      expect(text.trim().length, `${locale}:${key} should not be empty`).toBeGreaterThan(0)
      expect(placeholdersOf(text), `placeholders mismatch for ${locale}:${key}`).toEqual(
        placeholdersOf(catalogs['zh-CN'][key]),
      )
    }
  }
}

describe('CLI 文案与仓库公开信息规范', () => {
  const files = collectTsFiles(SRC_DIR)

  it('不出现禁用词、旧术语、测试访问密钥或私有部署地址', () => {
    const violations: string[] = []
    for (const file of files) {
      const rel = relative(SRC_DIR, file).replaceAll('\\', '/')
      const rules = rulesForFile(rel)
      const body = stripComments(readFileSync(file, 'utf8'))
      const lines = body.split('\n')

      lines.forEach((line, index) => {
        for (const [pattern, reason] of rules) {
          if (pattern.test(line)) {
            violations.push(`${rel}:${index + 1} [${reason}]: ${line.trim()}`)
          }
        }
        const urls = line.matchAll(/https?:\/\/([A-Za-z0-9.-]+)/g)
        for (const match of urls) {
          const host = (match[1] ?? '').replace(/\.+$/, '').toLowerCase()
          if (!host) continue
          if (!ALLOWED_URL_HOSTS.has(host) && !host.endsWith('.example.com')) {
            violations.push(`${rel}:${index + 1} [未在公开示例白名单中的地址 ${host}]: ${match[0]}`)
          }
        }
      })
    }

    expect(violations).toEqual([])
  })

  it('多语言词典在 zh-CN / zh-TW / en 间保持键与占位符完全一致', () => {
    assertCatalogParity(CLI_MESSAGES)
    assertCatalogParity(CORE_MESSAGES)
  })
})
