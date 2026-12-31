# SiSaaS

> An idea goes in. A production-ready product comes out.

**Stack:** defined in `architecture` — see `docs/operations/Architecture.md`
**Tests:** defined in `testing` — see `docs/operations/Testing Plan.md`
**Conventions:** `docs/operations/conventions.md`
**Architecture:** `.sisaas/process/architecture.md`
**Project core:** `state.json.core` → `.sisaas/process/cores.md`
**Transferable patterns:** `.sisaas/process/transferable-patterns.md` — considered at `architecture` Step 5b
**Tooling per phase:** `.sisaas/process/tooling-by-phase.md` — which MCP/skill/CLI each phase needs, when it installs, and what it costs
**Phase knowledge:** each phase's agent. `.sisaas/process/phases/` holds only the reference sections an agent sends you to
**Mutation testing:** `implementation` MUTATE step — `ss-mutation` — runs after IMPLEMENT, before VERIFY
**Handoff:** `delivery` — `ss-delivery` — runs after `deploy` for all projects
**Growth:** `growth` — `ss-growth` — optional post-launch growth strategy

---

## Shared context

Every agent in this project — the leader, each phase agent, every `implementation`
subagent — reads from the same two sources instead of carrying conversation
history between them:

- **`state.json`** — current phase, gate statuses, viability score, backlog
  freeze state, correction log, token usage, gate log, and **`core`**. The single
  source of truth for "where are we".
  - `core` (`software` · `hardware` · `model` · `research` · `business` · `concept`)
    says what the project fundamentally IS; `archetype_hint` says what kind of
    software it carries. They are orthogonal. The 18 phases are the same for every
    core — what changes is what `market`, `definition`, `architecture`, `backlog`, `viability`, `implementation`, `testing` and `deploy` produce.
    See `.sisaas/process/cores.md`.
- **The phase documents themselves** (`docs/strategy/Project Definition.md`, `docs/operations/Architecture.md`,
  `docs/operations/backlog.md`, `specs/[story-id]/*.md`, etc.) — the single source of truth for
  "what was decided and why".

This is the same role that a "shared context" or "shared memory" layer plays in
AI builder tools (Rocket.new, Bolt, etc.): any agent can pick up exactly where
another left off by reading `state.json` + the relevant documents, with no
hidden state and no need to replay the conversation. Because it's plain files
in the repo, it's also versioned, diffable, and reviewable by humans — not a
black box.

---

## Before every session

1. Run `./init.sh` — must pass without errors
2. Read `.sisaas/progress/current.md` — recover context from last session
3. Read `state.json` — confirm current phase and gate status

---

## Hard rules

- One phase per session. Do not carry phase history — only pass generated documents.
- Context management: Claude Code handles compaction automatically. Your responsibility
  is to keep `.sisaas/progress/current.md` current at all times — write every decision and next
  step there so it survives any compaction or session close. Use /compact manually when
  context feels noisy. Never rely on chat history as memory — only files persist.
- Activate 1–2 skills per task. Never load all skills simultaneously.
- Never advance past an unsigned gate. `gate_mode` says who signs: a person under `human` / `assisted`; under `auto`, only `definition`, `refinement` and the Transition Gate need one.
- Never write code before the Transition Gate (`viability` → `implementation`) is approved.
- Document blockers in `.sisaas/progress/current.md` — never improvise solutions.

## Token discipline

- Default model: Sonnet — use it for all phases unless the model routing table specifies otherwise.
- Thinking token cap: 10,000 — do not exceed this in any single turn.
- Compaction: run `/compact` manually at the start of each new phase, before the phase agent loads.
- Active MCPs: three to six is the working range; past ten, tool choice degrades. This is
  about the agent *choosing well among many tools*, not context — Claude Code loads MCP tool
  definitions on demand now. Disable servers whose phase has passed.
- Active tools: target under 80 tools active simultaneously. Disable IDE/browser tools when not needed.
- Context window signal: if the session feels slow or repetitive, compact before continuing — do not wait for auto-compaction at 95%.

---

## Delegation rule

Delegation is not a judgement call — these are budgets, and crossing one is the
trigger. The point is not ceremony; it is that once a task stops being small,
continuing inline is how a session turns into an undocumented multi-area diff.

| Trigger | Action |
|---|---|
| Reading 4+ files to understand something | Launch a **read-only scout** subagent; keep the findings, not the file contents |
| Touching 2+ non-trivial code files | Delegate **one writer**. Do not continue inline |
| ~20 tool calls, or 5 exploratory reads, on one task | **Pause and delegate** the remainder — the context is already spent |
| Multi-file change | One writer agent. **Never two agents on the same file** |

The third row is a *context* budget, not a file-count budget: a task can burn a
session on twenty greps without touching anything. When you notice you are past
it, stop and hand off rather than pushing through.

---

## Model routing

| Phase / Step | Model |
|---|---|
| `preflight`–`market` (research) | Sonnet |
| `definition`–`viability` (strategy) | Sonnet |
| `implementation` EXPLORE + PROPOSE | Haiku |
| `implementation` SPEC + DESIGN | Opus |
| `implementation` IMPLEMENT | Sonnet |
| `implementation` VERIFY (Reviewer) | Sonnet |
| `testing`–`deploy` | Sonnet |

---

## Session closure

Before closing any session:
1. Append to `.sisaas/progress/history.md`: date, phase, decisions made, output generated, next step.
2. Update `.sisaas/progress/current.md`: set "Next step when resuming".
3. In `implementation`: save session snapshot to `.sisaas/progress/sessions/[timestamp]-[story-id].md`.

---

## Phase map

In execution order — `PHASE_ORDER` in the CLI is the single authority. Two inversions are
deliberate (`legal` before `business`, `refinement` before `viability`), and two pairs run
in parallel (`design` ∥ `legal`, `backlog` ∥ `marketing`).

| Phase | Agent | Gate document |
|-------|-------|---------------|
| `preflight` | `ss-preflight` | `docs/operations/Environment Setup.md` |
| `intake` | `ss-intake` | `docs/strategy/Idea Description.md` |
| `market` | `ss-market` | `docs/strategy/Market Intelligence.md` |
| `definition` | `ss-definition` | `docs/strategy/Project Definition.md` + `docs/strategy/PRD.md` |
| `architecture` | `ss-architecture` | `docs/operations/Architecture.md` |
| `design` ∥ `legal` | `ss-design` · `ss-legal` | `docs/operations/Design System.md` + `docs/strategy/Brand Guidelines.md` · `docs/strategy/Legal Checklist.md` |
| `backlog` ∥ `marketing` | `ss-backlog` · `ss-marketing` + `ss-seo` | `docs/operations/backlog.md` + `docs/strategy/Feature Tier Audit.md` · `docs/strategy/Marketing GTM.md` + `docs/strategy/SEO Audit.md` (brand comes from `design`) |
| `business` | `ss-business` | `docs/` folder |
| `refinement` | `ss-refinement` | all docs aligned + backlog reconciled |
| `viability` | `ss-viability` | `docs/strategy/Viability Assessment.md` (below 75, the founder decides) |
| ⚠️ TRANSITION GATE | human signs — freezes the backlog | see `.sisaas/CHECKPOINTS.md` |
| `implementation` | `ss-leader` → `ss-spec-author` → `ss-implementer` → `ss-reviewer` | passing tests |
| `testing` | `ss-testing` | `docs/operations/Testing Plan.md` |
| `security` | `ss-security` | `docs/operations/Security Audit.md` |
| `deploy` | `ss-deploy` | `docs/operations/Launch Checklist.md` |
| `delivery` | `ss-delivery` | `Client Handoff.md` + `Operational Runbook.md` |
| `growth` (optional) | `ss-growth` | `Growth Strategy.md` + `Growth Metrics.md` |
| ∥ Grants | `ss-grants` | `grants.md` (parallel — starts from `definition`) |

What each phase must deliver is in `.sisaas/CHECKPOINTS.md`; how it works is in its agent.
