# Handoff — findings that belong to another phase

> **What this file is.** The channel for "I found something **you** need to change."
>
> Every phase already passes its output forward: `market` writes `Market Intelligence.md`,
> `definition` reads it. That channel only runs **forward**, and only carries *conclusions*.
> This file carries the other traffic — a finding that invalidates an **earlier** phase's
> work, a number an **earlier** phase left for you to fill, or a constraint a **later**
> phase must honour.
>
> Before this file existed, that traffic lived in the agent's closing report: a chat
> message that no document captured, which a human had to carry into the next phase's
> brief by hand. When nobody carried it, the finding was simply lost — and the harness
> had a structural dependency on whoever was reading the reports.

## Rules

1. **Every phase reads this file before starting.** Entries addressed to you are inputs,
   not suggestions.
2. **Every phase appends what it found for others.** Never edit another phase's entry;
   append a reply beneath it.
3. **An entry names a phase, not "someone".** `→ definition` is actionable; "this should be
   revisited" is not. **Name it, never number it** — a number tells you where a phase runs,
   and the order has already changed twice: `legal` before `business`, `refinement` before
   `viability`. An entry addressed to `→ `viability`` names whichever phase used to be ninth.
4. **Resolved entries are struck through, not deleted**, with what resolved them. The
   history of what nearly went wrong is worth more than a tidy file.
5. **`refinement` consumes this file whole** during cross-alignment, and must account for
   every open entry — resolve it, or record why it survives.
6. If an entry invalidates an **already-approved gate**, say so explicitly. That is a
   `sisaas correct`, not a note.

## Entry format

```markdown
### [OPEN] architecture → definition · Confirm the applicable card rate
**Found:** 2026-08-09 by `architecture`
**What:** The rate in `Architecture.md` came from a fee schedule for a different market.
Check the applicable pricing page for domestic, international, and conversion fees.
**Why it is yours:** `definition` computes contribution margin, and this is its largest
variable cost.
**What it invalidates:** `Project Definition.md` → Unit economics. `definition`'s gate is
approved over it.
**Needs:** `sisaas correct --phase definition --category pricing`
```

Status is one of `[OPEN]` · `[ANSWERED]` · `[RESOLVED]` · `[WONTFIX]`.
`[WONTFIX]` requires a reason — an entry closed without one is an entry nobody read.

---

## Open

*(nothing yet)*

## Resolved

*(nothing yet)*
