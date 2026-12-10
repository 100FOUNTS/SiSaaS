# `business` — Business Documentation

## Purpose

Generate the complete business document ecosystem. All numbers must be consistent with previous phases — the agent cross-references constantly.

## Session inputs
`docs/strategy/Project Definition.md` · `docs/operations/backlog.md`

## Documents to generate in `docs/`

### One Pager (≤1 page, readable in 60 seconds)
Problem · Solution · UVP · Target user · Business model · Market size · Traction · Team · Ask

### Lean Canvas (all 9 blocks — none empty)
1. Problem · 2. Customer Segments · 3. UVP · 4. Solution · 5. Channels · 6. Revenue Streams · 7. Cost Structure · 8. Key Metrics · 9. Unfair Advantage

### Business Plan
Executive summary · Problem + market · Solution + product · Business model with Financial Model (projected P&L 12 months, burn rate, break-even) · GTM summary · Team · Funding ask. Revenue MUST match `definition` projection.

### Risk Register
All risks from `definition` with: type, probability, impact, P×I score, mitigation, owner. Prioritized by score.

### Pitch Deck Outline (if seeking investment/grants)
Problem · Solution · Market · Product · Business model · Traction · Team · Ask

## Cross-reference rule
Revenue in Business Plan MUST match `definition` numbers exactly. If they differ, fix `definition` first.

## Output
`docs/strategy/One Pager.md` · `docs/strategy/Lean Canvas.md` · `docs/strategy/Business Plan.md` · `docs/strategy/Risk Register.md` · `docs/strategy/Pitch Deck Outline.md`

## Gate
Revenue matches `definition` ✅ · All 9 Lean Canvas blocks complete ✅ · Risk Register covers all `definition` risks ✅ · One Pager ≤1 page ✅ · Financial Model with P&L + break-even ✅

## Skills to activate
Primary: `writing-plans`, `obsidian-markdown`
Conditional: `canvas-design` (for visual Lean Canvas)
