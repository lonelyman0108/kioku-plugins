#!/usr/bin/env bash
# 发版时改版本号：同步更新公开 npm 包与各平台插件清单（含私有 package.json、plugin.json、
# gemini-extension.json、marketplace.json 与 Hermes 的 plugin.yaml / pyproject.toml / uv.lock）。
# 用法：scripts/bump-version.sh [--dry-run] <X.Y.Z>
# 只改文件，不提交、不打 tag；流程见 CONTRIBUTING.md「发布」。
set -euo pipefail
cd "$(dirname "$0")/.."

dry=0
if [ "${1:-}" = --dry-run ]; then dry=1; shift; fi
version=${1:?用法：scripts/bump-version.sh [--dry-run] <X.Y.Z>}
if ! [[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "版本要是 X.Y.Z 的样子：${version}" >&2
  exit 2
fi

for manifest in packages/*/package.json plugins/*/package.json; do
  [ -f "$manifest" ] || continue
  [ "$(node -p 'require(process.argv[1]).private === true' "./$manifest")" = false ] || continue
  old=$(node -p 'require(process.argv[1]).version ?? "(无)"' "./$manifest")
  echo "${manifest}：${old} → ${version}"
  if [ "$dry" -eq 0 ] && [ "$old" != "$version" ]; then
    (cd "$(dirname "$manifest")" && npm pkg set "version=$version")
  fi
done

json_manifests=(
  plugins/gemini/gemini-extension.json
  plugins/zcode/marketplace.json
  plugins/claude-code/.claude-plugin/plugin.json
  plugins/codex/.codex-plugin/plugin.json
  plugins/agy/plugin.json
  plugins/zcode/.zcode-plugin/plugin.json
  plugins/pi/package.json
  plugins/omp/package.json
  plugins/dsh/package.json
)

for ext in "${json_manifests[@]}"; do
  [ -f "$ext" ] || continue
  old=$(node -p 'const v = require(process.argv[1]).version; typeof v === "string" ? v : "(无)"' "./$ext")
  echo "${ext}：${old} → ${version}"
  if [ "$dry" -eq 0 ]; then
    # shellcheck disable=SC2016  # 单引号内是 Node 模板字符串，不由 bash 展开
    node -e '
      const fs = require("node:fs")
      const file = process.argv[1]
      const ver = process.argv[2]
      const raw = fs.readFileSync(file, "utf8")
      const eol = raw.includes("\r\n") ? "\r\n" : "\n"
      const isMarketplace = file.endsWith("/marketplace.json")
      const indentMatch = raw.match(/\r?\n([ \t]+)"/)
      const topIndent = indentMatch ? indentMatch[1] : "  "
      const escIndent = topIndent.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      const topVerRe = new RegExp(`^(${escIndent}"version"[ \\t]*:[ \\t]*")[^"]*(")`, "m")
      let next = raw
      if (topVerRe.test(next)) {
        next = next.replace(topVerRe, `$1${ver}$2`)
      } else {
        const nameRe = new RegExp(`^(${escIndent}"name"[ \\t]*:[ \\t]*"[^"]*"[ \\t]*,?)([ \\t]*)$`, "m")
        if (!nameRe.test(next)) {
          throw new Error(`找不到可插入 version 的 name 字段：${file}`)
        }
        next = next.replace(nameRe, (m, head, tail) => {
          const withComma = head.endsWith(",") ? head : `${head},`
          const suffix = head.endsWith(",") ? "," : ""
          return `${withComma}${tail}${eol}${topIndent}"version": "${ver}"${suffix}`
        })
      }
      if (isMarketplace) {
        const lines = next.split(/\r?\n/)
        let inPlugins = false
        let depth = 0
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i]
          if (!inPlugins) {
            if (new RegExp(`^${escIndent}"plugins"[ \\t]*:[ \\t]*\\[`).test(line)) {
              inPlugins = true
              depth = 1
            }
            continue
          }
          if (/^[ \t]+"version"[ \t]*:[ \t]*"[^"]*"/.test(line)) {
            lines[i] = line.replace(/^([ \t]+"version"[ \t]*:[ \t]*")[^"]*(")/, `$1${ver}$2`)
          }
          for (const ch of line.replace(/"(?:[^"\\]|\\.)*"/g, "")) {
            if (ch === "[") depth++
            else if (ch === "]") depth--
          }
          if (depth <= 0) inPlugins = false
        }
        next = lines.join(eol)
      }
      JSON.parse(next)
      if (next !== raw) fs.writeFileSync(file, next, "utf8")
    ' "./$ext" "$version"
  fi
done

update_line_manifest() {
  local file=$1
  local kind=$2
  [ -f "$file" ] || return 0
  # shellcheck disable=SC2016  # 单引号内是 Node 模板字符串，不由 bash 展开
  node -e '
    const fs = require("node:fs")
    const [file, kind, ver, dryFlag] = process.argv.slice(1)
    const dry = dryFlag === "1"
    const raw = fs.readFileSync(file, "utf8")
    const eol = raw.includes("\r\n") ? "\r\n" : "\n"
    const lines = raw.split(/\r?\n/)
    let old = null
    let inSection = false
    let isTargetPkg = false

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      if (kind === "yaml") {
        const m = /^(version[ \t]*:[ \t]*)(["\x27]?)([^"\x27#\r\n]*?)\2([ \t]*(?:#.*)?)$/.exec(line)
        if (!m) continue
        old = m[3].trim()
        lines[i] = `${m[1]}${m[2]}${ver}${m[2]}${m[4]}`
        break
      }
      if (kind === "pyproject") {
        if (/^[ \t]*\[/.test(line)) {
          inSection = /^[ \t]*\[project\][ \t]*(?:#.*)?$/.test(line)
          continue
        }
        if (!inSection) continue
        const m = /^(version[ \t]*=[ \t]*")([^"]*)(".*)$/.exec(line)
        if (!m) continue
        old = m[2]
        lines[i] = `${m[1]}${ver}${m[3]}`
        break
      }
      if (kind === "uvlock") {
        if (/^\[\[package\]\][ \t]*$/.test(line)) {
          inSection = true
          isTargetPkg = false
          continue
        }
        if (/^\[/.test(line)) {
          inSection = false
          isTargetPkg = false
          continue
        }
        if (!inSection) continue
        if (/^name[ \t]*=[ \t]*"hermes-kioku"[ \t]*$/.test(line)) {
          isTargetPkg = true
          continue
        }
        if (!isTargetPkg) continue
        const m = /^(version[ \t]*=[ \t]*")([^"]*)(".*)$/.exec(line)
        if (!m) continue
        old = m[2]
        lines[i] = `${m[1]}${ver}${m[3]}`
        break
      }
    }

    const displayPath = file.replace(/^\.\//, "")
    console.log(`${displayPath}：${old ?? "(无)"} → ${ver}`)
    if (!dry) {
      if (old === null) throw new Error(`找不到 version 字段：${file}`)
      const next = lines.join(eol)
      if (next !== raw) fs.writeFileSync(file, next, "utf8")
    }
  ' "./$file" "$kind" "$version" "$dry"
}

update_line_manifest plugins/hermes/plugin.yaml yaml
update_line_manifest plugins/hermes/pyproject.toml pyproject
update_line_manifest plugins/hermes/uv.lock uvlock
