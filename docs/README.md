# Documentation Index

| Document | Description |
|---|---|
| [SETUP.md](SETUP.md) | Repository and platform settings, secret names, runner labels, deployment notes, and rebuild steps |
| [plans/PLAN.md](plans/PLAN.md) | Plan template: copy and rename for each new topic, check off continuously across its lifecycle |
| [adr/0000-template.md](adr/0000-template.md) | ADR template for long-term architectural decisions (keep each record concise) |

## Source of Truth by Topic

| Question | Authoritative Document |
|---|---|
| What the project is, how to run it, and how to connect clients | `README.md` |
| How to commit, open PRs, and publish releases | `CONTRIBUTING.md` |
| Agent workflows, guardrails, and platform caveats | `AGENTS.md` (`CLAUDE.md` only references it) |
| How the repository, CI, and publishing platforms are configured and rebuilt | `docs/SETUP.md` |
| Why a design decision was made | `docs/adr/NNNN-*.md` |
| Active implementation plans and progress | `docs/plans/<topic>.md` |
| Release changes by version | `CHANGELOG.md`, plus `docs/release/vX.Y.Z.md` when applicable |

Move completed or superseded documents to `docs/archive/` with `git mv`, noting the archive date and reason on the first line.
