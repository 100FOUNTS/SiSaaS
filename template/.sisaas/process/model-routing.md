# Model Routing — SiSaaS

> Assign models deliberately per phase and step. Using Opus everywhere wastes 5× budget with no quality gain for routine tasks.

## By phase

Phases are named — the numbers here are the retired ordinals, kept for orientation only.

| Phase | Recommended model | Reason |
|-------|------------------|--------|
| `preflight` (0) | Haiku | Checklist validation, no reasoning needed |
| `intake` (1) | Sonnet | Structured interview, moderate reasoning |
| `market` (2) | Sonnet | Research synthesis, dispatched subagents |
| `definition` (3) | Sonnet | Synthesis from 2 docs |
| `architecture` (4) | Sonnet | Stack decisions, cost math |
| `design` (4.5) | Sonnet | Tokens, components and wireframes — structured generation |
| `legal` (7) | Sonnet | Checklist + research |
| `backlog` (5) | Sonnet | Story writing, EARS notation |
| `marketing` (8) | Sonnet | Copy writing, strategy |
| SEO audit (`ss-seo`, inside `marketing`) | Sonnet | Checklist execution |
| `business` (6) | Sonnet | Document generation |
| `refinement` (10) | Opus | Cross-alignment needs deep reasoning |
| `viability` (9) | Sonnet | Scoring with evidence |
| `testing` (12) | Sonnet | Test generation + execution |
| `security` (13) | Sonnet | Checklist execution |
| `deploy` (14) | Sonnet | Checklist execution |
| `delivery` (15) | Sonnet | Handoff documentation from existing material |
| `growth` (16) | Sonnet | Strategy + content calendar |
| `grants` (parallel track) | Sonnet | Research + application writing |

(This table was missing `design`, `delivery`, `growth` and `grants` until 2026-08-22 —
four phases running with no routing guidance, defaulting silently.)

## `implementation` SDD — by step

The agent frontmatter can only declare ONE model per agent, and `ss-spec-author.md`
declares `opus` — the model its hardest steps need. The per-step economy below is
what you recover by running EXPLORE/PROPOSE in a cheaper session when driving the
cycle manually; when the frontmatter drives, the whole agent runs Opus and the
table is the argument for splitting the session, not a contradiction of it.

| Step | Agent | Model | Reason |
|------|-------|-------|--------|
| EXPLORE | ss-spec-author | Haiku | File reading, cheap exploration |
| PROPOSE | ss-spec-author | Haiku | High-level summary, cheap |
| SPEC (requirements.md) | ss-spec-author | Opus | EARS precision requires deep reasoning |
| DESIGN (design.md) | ss-spec-author | Opus | Scope decisions are critical |
| IMPLEMENT | ss-implementer | Sonnet | Code generation, fast |
| MUTATE | ss-mutation | Sonnet | Tool orchestration + survivor triage |
| VERIFY | ss-reviewer | Sonnet | Test execution + traceability check |

## How to apply

Model selection is a recommendation, not a hard constraint. Apply it in Claude Code by starting the relevant agent session with the appropriate model.

If budget is constrained: Sonnet for everything except SPEC/DESIGN in `implementation` (keep Opus there — spec quality directly determines implementation quality).
