# SiSaaS — Methodology Architecture

> Reference document for the Reviewer agent and any agent that needs to understand the system structure.

## What SiSaaS is

An 18-phase harness for building software products. An idea goes in. A production-ready product comes out.

```
Agent = Model + Harness
```

The harness controls context, tools, verification loops, and human approval gates. Improving the harness on the same model outperforms switching to a more capable model.

## Three harnesses

### General Harness — infrastructure (all phases)
The infrastructure layer that makes the system a harness and not just a collection of phases.

| Component | File | What it does |
|-----------|------|-------------|
| State machine | `state.json` | Gates × 5 statuses + correction_log |
| Gate criteria | `.sisaas/CHECKPOINTS.md` | Verifiable conditions per phase |
| Session rules | `AGENTS.md` | 40% rule, one phase/session, inputs |
| Env validator | `init.sh` | Runs before every session |
| Memory | `progress/` | current + history + sessions |
| Correction cascade | `.sisaas/process/correction-cascade.md` | Bidirectional dependency matrix |
| **Quality gates** | `.claude/hooks/` | **Deterministic — cannot be bypassed** |
| Plugin | CLI + skills + install | Init, status, correct, tools, keys |

The General Harness enforces the two rules that cannot be probabilistic:
- `check-transition-gate.js` — zero code before Transition Gate
- `check-spec-freeze.js` — zero code in `implementation` without active spec

### Harness 1 — Strategy (`preflight`–`viability`)
Guarantees you are building the right thing before writing a single line of code.

| Level | Phases | What it prevents |
|-------|--------|-----------------|
| Research harness | 0 | Wrong research tools |
| Business harness | 1–3 | Building the wrong thing |
| Product harness | 4–8 | Building the wrong way |
| Viability harness | 9–10 | Moving forward with no future |

### Harness 2 — Execution (`implementation`–`deploy`)
Guarantees you are building the right way once strategy is validated.

| Level | Phases | What it prevents |
|-------|--------|-----------------|
| Code harness (SDD) | 11 | Invisible technical debt |
| Quality harness | 12–13 | Bugs, vulnerabilities, broken SEO |
| Deployment harness | 14 | Configuration errors in production |

**Transition Gate:** `refinement` → 11. Without this gate approved, zero code.

## State machine

```
state.json tracks:
  current_phase:    0–14
  start_phase:      N (when initialized with --from-phase)
  skipped_tools:    ["Firecrawl", ...]
  missing_keys:     { "STRIPE_SECRET_KEY": "missing" | "available" }
  correction_log:   [{ date, phase, what, cascade_checked, updates_required }]

  gates.phase_XX:             pending | approved | skipped | needs_revision | revising
  gates.transition_harness_2: pending | approved | skipped
  viability_score:            null | 0–100
  mvp_backlog_frozen:         false | true
```

Gate statuses:
- `pending`        — not yet started
- `approved`       — human explicitly approved
- `skipped`        — bypassed via --from-phase (founder takes responsibility)
- `needs_revision` — human requested a correction (gate re-opened)
- `revising`       — correction in progress

## Agent hierarchy

```
ss-leader (orchestrator)
├── ss-00 through ss-10 (strategy phases)
├── ss-spec-author (SDD — writes specs, never code)
├── ss-implementer (SDD — writes code, never specs)
├── ss-reviewer (SDD — verifies, never implements)
├── ss-testing
├── ss-security
└── ss-deploy

ss-marketing runs ss-seo as part of `marketing` (SEO Audit.md)
```

## Session rules

- One phase = one session (clean context)
- Context management: Claude Code compacts automatically. Write to `.sisaas/progress/current.md`
  continuously — not just at 40%. The file is the guarantee, not the chat history.
  Use /compact manually when context feels noisy or before a complex step.
- 1–2 skills per task, never all skills simultaneously
- Human is the orchestrator — approves every gate
- Session handoff: update `.sisaas/progress/current.md` + append to `.sisaas/progress/history.md` before closing

## Minimum inputs per session

| Phase | Inputs |
|-------|--------|
| 0 | none |
| 1 | none |
| 2 | `docs/strategy/Idea Description.md` |
| 3 | `docs/strategy/Idea Description.md`, `docs/strategy/Market Intelligence.md` |
| 4 | `docs/strategy/Project Definition.md` |
| 5 | `docs/strategy/Project Definition.md`, `docs/operations/Architecture.md`, `docs/strategy/PRD.md` |
| 6 | `docs/strategy/Project Definition.md`, `docs/operations/backlog.md` |
| 7 | `docs/strategy/Project Definition.md`, `docs/operations/Architecture.md` |
| 8 | `docs/strategy/Project Definition.md`, `docs/strategy/Market Intelligence.md` |
| 9 | executive summary of all previous docs |
| 10 | all docs (cross-review) |
| 11 | `docs/operations/Architecture.md`, `docs/operations/backlog.md`, `AGENTS.md`, `docs/operations/Environment Setup.md` |
| 12 | `docs/operations/backlog.md` |
| 13 | `docs/operations/Architecture.md` |
| 14 | `docs/operations/Launch Checklist.md`, `docs/operations/Environment Setup.md` |

## Scientific foundations

| Principle | Source | Application |
|-----------|--------|-------------|
| Lost in the Middle | Stanford/MIT, Liu et al. 2023 | 40% rule, clean sessions, external memory |
| Tool Overloading | Vercel D0 | 1–2 skills per task, not all simultaneously |
| ReAct | Princeton/Google, Yao et al. 2022 | Verify by execution, not text declaration |
| Orchestrator-Workers | Anthropic 2024 | Separate agents per role, clean context |
| EARS notation | IEEE 2009, Mavin | Unambiguous requirements → direct test mapping |
