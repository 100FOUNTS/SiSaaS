# `refinement` — Refinement

## Purpose

Cross-align all documents, refine the backlog story by story, and formally freeze the MVP backlog.

**`refinement` runs before `viability`, not after** (`PHASE_ORDER`). It cross-aligns and freezes; `viability` then scores that frozen, self-consistent set, and is the last phase of Harness 1. Scoring first scores a document set already known to disagree with itself. So there is normally **no `viability_score` yet** when this phase runs — that is correct, not a missing input.

## Session inputs
All previous documents (cross-review session)

## Process (4 steps, in order)

### Step 1 — Refinement conversation
Present a summary of the complete project. Ask:
- What feels wrong or unclear?
- What has changed since `intake`?
- Which assumptions have already been invalidated?

Incorporate feedback and update relevant documents.

### Step 2 — Backlog refinement (story by story)
For each MVP story: review acceptance criteria, adjust effort based on architecture, confirm dependencies, remove out-of-scope stories.

### Step 3 — Cross-alignment checklist
ALL must pass before continuing:
- [ ] `docs/operations/Architecture.md` stack supports ALL MVP backlog stories
- [ ] `docs/strategy/Legal Checklist.md` does not block any MVP story
- [ ] `docs/strategy/Marketing GTM.md` assumes the same user as `docs/strategy/Idea Description.md`
- [ ] Pricing model from `definition` reflected in `docs/strategy/Marketing GTM.md` landing page copy
- [ ] `docs/strategy/Risk Register.md` covers the technical risks from the backlog
- [ ] `docs/strategy/Feature Tier Audit.md` consistent with `docs/operations/backlog.md`
- [ ] All document revenue projections match `definition` numbers

### Step 4 — Formal backlog freeze
After all cross-alignment items pass:
- Add freeze declaration to `docs/operations/backlog.md` (date + founder name + frozen story IDs)
- Update `state.json`: `mvp_backlog_frozen: true`

No new story enters the MVP after freeze without an explicit change process approved by the founder.

## Output
Final version of all previous documents updated

## Gate
Cross-alignment checklist 100% complete ✅ · MVP backlog frozen and signed ✅ · `state.json` updated ✅

## Transition Gate — after `viability`, not after this phase
It separates Harness 1 from Harness 2, and `viability` runs between this phase and it. Verify:
- `viability_score` in `state.json`, **against the assessment it came from.** ≥ 75 is a convention, not a calibrated threshold: a below-bar score is a decision for the human who signs this gate, and `viability`'s own file says to report it as a decision aid. What is *not* a decision is a score computed on a superseded thesis — that one is stale, not low, and must be re-run rather than debated
- `mvp_backlog_frozen: true` in `state.json`
- `docs/operations/Environment Setup.md` development section: ALL items ✅
- `init.sh` runs without errors

Founder signs the Transition Gate explicitly. Without this, `implementation` cannot start.

## Skills to activate
Primary: `brainstorming`, `obsidian-markdown`
Conditional: `writing-plans`
