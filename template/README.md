# SiSaaS

> An idea goes in. A production-ready product comes out.

SiSaaS is an **18-phase harness** for building software products with AI agents. Each phase has a gate with verifiable criteria — nothing advances until the human approves.

---

## Install

### Option A — Full template (recommended)

Use the GitHub template to get all agents, skills, templates, and knowledge bases:

1. Click **"Use this template"** on GitHub → creates your repo with all files
2. Clone your repo locally
3. Install the CLI: `npm install -g sisaas`
4. Run setup:

```bash
cd my-project
sisaas check          # validate environment
sisaas skills install # copy skills to ~/.claude/skills/
```

### Option B — CLI only (state scaffold)

Creates only the state structure (state.json, progress, specs). Use if you want to manage content manually.

```bash
npx sisaas init my-project
cd my-project
# Manually copy .claude/, templates/, docs/ from the template repo
sisaas check
sisaas skills install
```

---

## How it works

Open Claude Code at the project root and ask:

```
run the first phase
```

The `ss-leader` agent reads `state.json`, confirms the current phase, and invokes the appropriate specialist agent. You review the output, verify the checklist in `.sisaas/CHECKPOINTS.md`, and approve the gate:

```bash
sisaas gate approve --phase preflight
```

Then move to the next phase.

---

## The 18 phases

In execution order (`PHASE_ORDER` in the CLI is the single authority). Phases are named, not
numbered; `design ∥ legal` and `backlog ∥ marketing` may run as parallel pairs.

| Phase | Output |
|-------|--------|
| `preflight` | `docs/operations/Environment Setup.md` |
| `intake` | `docs/strategy/Idea Description.md` |
| `market` | `docs/strategy/Market Intelligence.md` |
| `definition` | `docs/strategy/Project Definition.md` + `docs/strategy/PRD.md` |
| `architecture` | `docs/operations/Architecture.md` + `AGENTS.md` + `init.sh` |
| `design` | `docs/operations/Design System.md` |
| `legal` | `docs/strategy/Legal Checklist.md` |
| `backlog` | `docs/operations/backlog.md` + `docs/strategy/Feature Tier Audit.md` |
| `marketing` | `docs/strategy/Marketing GTM.md` + `docs/strategy/SEO Audit.md` |
| `business` | One Pager, Lean Canvas, Business Plan, Risk Register |
| `refinement` | All docs aligned + MVP backlog reconciled |
| `viability` | `docs/strategy/Viability Assessment.md` (below 75, the founder decides) |
| ⚠️ | **Transition Gate** — human signs, zero code before this |
| `implementation` | Code + passing tests (SDD, per story) |
| `testing` | `docs/operations/Testing Plan.md` |
| `security` | `docs/operations/Security Audit.md` |
| `deploy` | `docs/operations/Launch Checklist.md` |
| `delivery` | Client Handoff + Operational Runbook |
| `growth` | Growth Strategy + Growth Metrics (optional) |

---

## CLI commands

```bash
sisaas init <project>     # scaffold new project
sisaas status             # current phase + gate status
sisaas gate approve --phase <name>   # approve a gate
sisaas gate reject --phase <name> --reason "..."
sisaas check              # validate environment
sisaas skills install     # copy skills to ~/.claude/skills/
sisaas skills list        # show installed skills
```

---

## Agents

Each phase has a dedicated Claude Code sub-agent, invoked as `sisaas:<name>` from the **installed plugin** — the one executable copy. Projects stopped carrying their own roster on 2026-08-11: two copies existed, both runnable, and nothing said which one ran. `state.json` records the harness version instead, and each signed gate records the version that produced it — which is what actually lets a run be repeated. The `ss-leader` orchestrates them based on `state.json`.

For `implementation` (SDD), three specialized agents handle separate roles:
- `ss-spec-author` — writes specs, NEVER writes code
- `ss-implementer` — writes code following approved specs, strict TDD
- `ss-reviewer` — verifies in a clean session, NEVER implements

---

## Session rules

- **One phase = one session.** Clean context, minimum inputs.
- **40% rule:** if context exceeds 40%, save progress and open a new session.
- **1–2 skills per task.** Never load all skills simultaneously.
- **You are the orchestrator.** No phase advances without your approval.

---

## Project structure after init

```
my-project/
├── AGENTS.md               ← orchestrator map
├── .sisaas/CHECKPOINTS.md          ← gate criteria
├── state.json              ← phase + gate tracking
├── init.sh                 ← environment validator
├── skills-manifest.json    ← skill dependency contract
├── .claude/
│   ├── agents/             ← 24 specialist agents (pinned copy from the plugin)
│   ├── hooks/              ← gate enforcement + security + learning
│   └── settings.json       ← hook registration for this project
├── scripts/                ← check-skill-contract.js
├── hooks/                  ← git hooks (pre-commit)
├── templates/              ← document templates
├── docs/
│   ├── strategy/           ← founder/investor-facing outputs
│   ├── operations/         ← dev reference for this project
│   └── process/            ← harness machinery (phases, stacks, cores)
├── specs/                  ← SDD specs (`implementation`)
└── progress/               ← session state + history
```

---

## License

MIT
