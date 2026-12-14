# kioku-plugins Platform & Environment Setup

Update this document in the same PR whenever repository or platform settings change. Record only secret **names** and purposes—never values—and omit private URLs, internal addresses, or personal account details (the repository is public).

## Repository Settings

| Setting | Value |
|---|---|
| Hosting | GitHub, public; license in `LICENSE` |
| Merge strategy | Squash-only, defaulting commit title to PR title and body to PR description; delete branch automatically on merge |
| Auto-merge | Enabled (`scripts/pr.sh` runs `gh pr merge --auto`) |
| Actions token permissions | Read-only by default; `release.yml` explicitly declares `contents: write` and `id-token: write` (for npm OIDC Trusted Publishing); `edge.yml` separates `publish` (`id-token: write`) and `release` (`contents: write`) jobs |
| Commit email | GitHub noreply address (configured in local `git config user.email`) with "Keep my email addresses private" enabled |

One-time merge configuration:

```bash
gh api -X PATCH repos/{owner}/{repo} -F allow_squash_merge=true -F allow_merge_commit=false -F allow_rebase_merge=false \
  -F allow_auto_merge=true -F delete_branch_on_merge=true -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=PR_BODY
```

Branch ruleset for `main` (only `gate` from `ci.yml` is required; `test-windows` and `E2E` are non-required because upstream platform releases can break them independently). Configured on 2026-11-12 to match the `kioku` server repository:

```bash
gh api repos/{owner}/{repo}/rulesets -X POST --input - <<'JSON'
{"name":"main","target":"branch","enforcement":"active",
 "conditions":{"ref_name":{"include":["~DEFAULT_BRANCH"],"exclude":[]}},
 "rules":[{"type":"deletion"},{"type":"non_fast_forward"},
  {"type":"pull_request","parameters":{"required_approving_review_count":0,"dismiss_stale_reviews_on_push":false,
   "require_code_owner_review":false,"require_last_push_approval":false,"required_review_thread_resolution":false,
   "allowed_merge_methods":["squash"]}},
  {"type":"required_status_checks","parameters":{"strict_required_status_checks_policy":true,
   "required_status_checks":[{"context":"gate"}]}}]}
JSON
```

If CI has not been run yet, omit `required_status_checks` initially and add it after the first PR produces the `gate` check. Private-repository rulesets require GitHub Pro; when inactive, `scripts/pr.sh` detects the missing required checks and skips scheduling auto-merge.

Protected release tags: ruleset `release-tags` matching `refs/tags/v*` blocks creation, updates, deletion, and force-pushes while allowing repository administrators to bypass, ensuring only maintainers can cut version tags:

```bash
gh api repos/{owner}/{repo}/rulesets -X POST --input - <<'JSON'
{"name":"release-tags","target":"tag","enforcement":"active",
 "conditions":{"ref_name":{"include":["refs/tags/v*"],"exclude":[]}},
 "bypass_actors":[{"actor_id":5,"actor_type":"RepositoryRole","bypass_mode":"always"}],
 "rules":[{"type":"creation"},{"type":"update"},{"type":"deletion"},{"type":"non_fast_forward"}]}
JSON
```

## Secrets & Variables

| Name | Scope | Purpose | Used In |
|---|---|---|---|
| — | — | No extra secrets required: GitHub Releases use `github.token` (`contents: write`) and npm publishing uses OIDC Trusted Publishing (`id-token: write`) | — |

## Runners

| Workflow | `runs-on` | Notes |
|---|---|---|
| `ci.yml` | `ubuntu-24.04` | Required check `gate` |
| `ci.yml` | `windows-2025` | `test-windows`: runs JS test suites on Windows (non-required) |
| `e2e.yml` | `ubuntu-24.04`, `windows-2025` | Installs real platforms for end-to-end checks (non-required); runs on plugin/core/e2e PRs, Mondays, and manual dispatch |
| `release.yml` | `ubuntu-24.04` | Triggered on `v*` tag push; publishes npm packages via OIDC (`scripts/ci/publish-npm.sh`) and creates the GitHub Release (`scripts/ci/release-page.sh`) |
| `edge.yml` | `ubuntu-24.04` | Triggered after `main` CI passes (or on manual dispatch): `publish` (`id-token: write`) publishes the npm `edge` dist-tag via OIDC, then `release` (`contents: write`) runs `scripts/ci/edge-release.sh` to update the rolling `edge` Pre-release and `refs/tags/edge` |

## Local Credentials

| Source | Purpose |
|---|---|
| `gh auth login` session | Opening PRs and enabling auto-merge via `scripts/pr.sh` |

## Deployment Targets

| Target | Location | Notes |
|---|---|---|
| npm Registry (`@kioku-memory`) | `@kioku-memory/cli`, `@kioku-memory/openclaw`, `@kioku-memory/plugin-opencode` | Published via OIDC Trusted Publishing (`latest` from `release.yml`, `edge` from `edge.yml`) |
| GitHub Releases | `https://github.com/lonelyman0108/kioku-plugins/releases` | Versioned releases from `release.yml` (`v*` tags) and rolling `edge` Pre-release from `edge.yml` (`refs/tags/edge`) |
| Repository-installed plugins | This repository's `main` branch | Claude Code, Codex, Gemini CLI, Antigravity, pi, Hermes, DeepSeek Harness, and ZCode plugins install directly from GitHub |

## External Dependency Expirations

None — npm publishing uses OIDC Trusted Publishing without long-lived tokens; GitHub Actions uses `github.token`.

## Rebuild Steps

1. Restore the repository from backup or any clone and push to the new remote.
2. Re-apply the repository settings, rulesets, and npm Trusted Publishers documented in this file.
3. Clone the repository and run `scripts/bootstrap.sh`, followed by `scripts/check.sh`.

## Drill Log

No rebuild drills recorded yet. After running a recovery or repository rebuild drill, append a dated entry here (`YYYY-MM-DD` / scope / result).

## npm Publishing

| Field | Value |
|---|---|
| Organization | `kioku-memory` (scope `@kioku-memory`), public packages |
| Packages | `@kioku-memory/cli` (`packages/cli`), `@kioku-memory/openclaw` (`plugins/openclaw`), `@kioku-memory/plugin-opencode` (`plugins/opencode`) |
| Authentication | Trusted Publishing (OIDC); no npm token and no corresponding repository secret |

Configure two GitHub Actions Trusted Publishers under **Settings › Trusted Publisher** on npmjs.com for each package (one for stable releases via `release.yml`, and one for main-branch previews via `edge.yml`):

| Field | Value |
|---|---|
| Organization or user | Owner of this repository |
| Repository | Name of this repository |
| Workflow filename | `release.yml` (first publisher), `edge.yml` (second publisher) |
| Environment name | Leave blank |
| Allowed actions | Enable `npm publish` (leaving only the default `npm stage publish` prevents the workflow from publishing) |

A package must already exist on npm before Trusted Publishing can be configured, so maintainers publish an initial placeholder version (`0.0.0`) locally for new packages:

```bash
node scripts/sync-core.mjs --check
cd <package-dir> && npm publish --access public
```

After Trusted Publishing is configured, `release.yml` publishes stable releases (`latest`) and `edge.yml` publishes `edge` previews whenever `main` CI succeeds. Trusted Publishing requires npm 11.5.1+ and Node.js 22.14+ on GitHub-hosted runners; `scripts/ci/publish-npm.sh` installs a pinned npm version when the runner's bundled npm is older.
