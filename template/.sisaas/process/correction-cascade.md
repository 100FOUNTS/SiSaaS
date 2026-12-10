# Correction Cascade — Phase Dependency Matrix

When a correction is made in Phase N, this matrix determines which other phases
must be reviewed. Corrections propagate both forward (what breaks downstream)
and backward (what was already wrong upstream).

---

## Dependency map — what each phase outputs and who consumes it

| Phase | Output document(s) | Consumed by phases |
|---|---|---|
| 1 — Intake | `Idea Description.md` | 2, 3, 5, 8, 9 |
| 2 — Market | `Market Intelligence.md` | 3, 6, 8, 9 |
| 3 — Definition | `Project Definition.md` · `PRD.md` | 4, 5, 6, 7, 8, 9 |
| 4 — Architecture | `docs/operations/Architecture.md` · `AGENTS.md` · `init.sh` | 5, 7, 11, 14 |
| 5 — Backlog | `docs/operations/backlog.md` · `docs/strategy/Feature Tier Audit.md` | 6, 9, 10, 11 |
| 6 — Business Docs | `One Pager.md` · `Lean Canvas.md` · `Business Plan.md` · `Risk Register.md` | 9 |
| 7 — Legal | `Legal Checklist.md` · `R&D Register.md` | 5 (may block stories), 9, 10 |
| 8 — Marketing | `Marketing GTM.md` | 9, 10 |
| 9 — Viability | `Viability Assessment.md` | 10, Transition Gate |
| 10 — Refinement | Final versions of all docs | Transition Gate, 11 |

---

## Correction cascade rules — by phase corrected

### `intake` correction (user, problem, JTBD, business model)
Downstream impact — HIGH:
- `market`: competitor research may target wrong segment → `Market Intelligence.md` review
- `definition`: UVP and pricing may need rewrite → `Project Definition.md` · `PRD.md`
- `backlog`: stories built for wrong user → `docs/operations/backlog.md` review
- `marketing`: landing copy targets wrong person → `Marketing GTM.md`
- `viability`: user pain score was based on wrong JTBD → re-score

Backward impact: none (`intake` is the first substantive phase)

### `market` correction (competitors, TAM/SAM/SOM, market trend)
Downstream impact — MEDIUM:
- `definition`: differentiation may change → `Project Definition.md`
- `business`: market size in business plan changes → `Business Plan.md`
- `marketing`: competitive positioning changes → `Marketing GTM.md`
- `viability`: market size score and timing score change → re-score

Backward impact:
- `intake`: if new competitors reveal a different user or problem → `Idea Description.md` review

### `definition` correction (UVP, pricing model, segments, revenue projection)
Downstream impact — HIGH:
- `architecture`: different pricing model may require different payments schema → `docs/operations/Architecture.md`
- `backlog`: tier classification of stories changes → `docs/operations/backlog.md` · `docs/strategy/Feature Tier Audit.md`
- `business`: financial projections use wrong model → all business docs
- `legal`: legal obligations may change (e.g. B2G adds DSA, per-seat adds consumer law) → `Legal Checklist.md`
- `marketing`: pricing page copy, email sequences → `Marketing GTM.md`
- `viability`: business model score changes → re-score

Backward impact:
- `intake`: if UVP change implies different user or problem → `Idea Description.md` review
- `market`: if segment changes, competitor landscape may be different → `Market Intelligence.md` review

### `architecture` correction (stack, schema, cost, build order)
Downstream impact — MEDIUM:
- `backlog`: build order changes → story ordering in `docs/operations/backlog.md`
- `legal`: stack change may add/remove compliance requirements → `Legal Checklist.md`
- `implementation`: docs/operations/Architecture.md is the primary input for SDD → any open story specs must be re-reviewed

Backward impact:
- `definition`: if cost exceeds 20% of runway → `Project Definition.md` revenue projection review

### `backlog` correction (stories, acceptance criteria, tiers, estimates)
Downstream impact — MEDIUM:
- `business`: MVP scope change affects financial projections → `Business Plan.md`
- `viability`: technical complexity score may change → re-score
- `refinement`: cross-alignment re-check required

Backward impact:
- `definition`: if story discovery reveals the PRD was incomplete → `PRD.md` update
- `architecture`: if new story requires a service not in the stack → `docs/operations/Architecture.md` update

### `business` correction (business plan, lean canvas, financial model)
Downstream impact — LOW:
- `viability`: business model score may change → re-score

Backward impact:
- `definition`: if financial model reveals revenue projection was wrong → `Project Definition.md`

### `legal` correction (legal structure, compliance, blocked stories)
Downstream impact — MEDIUM:
- `backlog`: if legal blocks a story, remove from MVP backlog → `docs/operations/backlog.md`
- `viability`: legal complexity may change viability score → re-score
- `refinement`: cross-alignment re-check on blocked stories

Backward impact: none (legal does not define product)

### `marketing` correction (GTM, messaging, launch sequence)
Downstream impact — LOW:
- `viability`: timing and differentiation scores may change → re-score

Backward impact:
- `definition`: if GTM reveals the UVP doesn't land with the market → `Project Definition.md`
- `intake`: if GTM reveals the user profile was wrong → `Idea Description.md`

### `viability` correction (viability score, pivot decision)
Downstream impact — HIGH (if score drops below 75):
- If score 50–74: identify lowest criterion → revisit corresponding phase
- If score < 50: document and discard — do NOT continue

Backward impact:
- Directly: identifies which prior phase to revisit (the lowest-scoring criterion maps to a phase)

---

## `backlog` and `refinement` — full refinement phases

These two phases are designed for full cross-alignment, not just their own deliverable:

**`backlog` (Backlog)** — light refinement:
Before writing stories, the agent reviews the outputs of `intake` through `architecture` and flags any inconsistency.
The human resolves the inconsistency before the backlog is written.

**`refinement` (Refinement)** — full refinement:
Explicit cross-alignment checklist across ALL phases.
The MVP backlog is frozen only after all inconsistencies are resolved.
This is the last opportunity to correct before the Transition Gate.

---

## How ss-leader uses this matrix

When the human requests a correction in Phase N:

```
1. Set gate N to "needs_revision" in state.json
2. Log the correction in state.json.correction_log
3. Re-invoke phase N agent with correction context
4. After correction: read this matrix → identify downstream + backward impacts
5. Present impact list to human:
   "Correction in Phase N affects:
     → Forward: Phase A (document X), Phase B (document Y)
     → Backward: Phase C (document Z) may also need updating
   Which of these do you want to review?"
6. For each selected: set that gate to "needs_revision" and repeat
7. Only when all affected gates are re-approved → allow proceeding
```

The agent NEVER auto-updates a downstream document without human selection.
The human decides which cascades to apply.
