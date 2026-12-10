# `viability` — Viability Assessment

## Purpose

Score the project on 7 criteria with evidence from previous phases. The most critical gate in the system — determines whether to proceed, pivot, or discard.

## Session inputs
Executive summaries of: `docs/strategy/Idea Description.md`, `docs/strategy/Market Intelligence.md`, `docs/strategy/Project Definition.md`, `docs/operations/Architecture.md`

## The 7 criteria

| Criterion | Weight | Evidence source |
|-----------|--------|----------------|
| Market size | 15% | TAM/SAM/SOM from `market` |
| User pain | 20% | JTBD + pay signal from `intake` |
| Differentiation | 15% | Competitive analysis from `market` |
| Technical complexity | 15% | Stack + cost from `architecture` |
| Business model | 15% | Revenue projection + LTV:CAC + break-even + MER from `definition` & 6 |
| Timing | 10% | Market trend from `market` |
| Founder fit | 10% | Critical assumptions from `definition` |

## Scoring rule
Every score must cite specific evidence. "I estimate 70" is rejected. "Based on [specific data from phase doc], I score this [N]" is accepted.

Final score = Σ (criterion score × weight)

## Decision matrix

| Score | Decision | Process |
|-------|----------|---------|
| ≥ 75 | Proceed to `refinement` | Continue |
| 50–74 | Pivot | Identify lowest criterion → revisit that phase → re-score |
| < 50 | Discard or archive | Document reasoning for future reference |

## Founder sign-off
The founder must explicitly sign the Viability Assessment — name + date. No sign-off = gate not approved.

## Output
`docs/strategy/Viability Assessment.md`

## Gate
All 7 criteria scored with cited evidence ✅ · Total score ≥75 OR pivot/discard decision documented ✅ · Founder sign-off present ✅

## Skills to activate
Primary: `writing-plans`, `obsidian-markdown`
Conditional: `brainstorming`
