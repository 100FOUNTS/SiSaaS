---
phase: viability
generated_by: ss-viability
---
<!--
  SINGLE SOURCE for the Viability Assessment shape. ss-viability fills THIS file —
  it no longer carries an inline copy. It did until 2026-08-23: the inline copy had
  grown four sections (How to read this score · evidence grades · Scoping implication ·
  the quality ledger) that this shipped file never received, so every generated project
  got the stale shape while the agent described the rich one. Two copies of one truth,
  the shipped one behind — §117. Bracketed text is instruction to the filling agent
  and is replaced, never printed.
-->
# Viability Assessment

## How to read this score
**Evidence tier:** [`pre_revenue` / `traction`, from `state.json`] — [one line on what this
project can and cannot know, and therefore which question this score answers]

[The ≥ 75 threshold is a convention that has never been calibrated against a completed
project. State that here, every time. Give the band the score falls in AND the fact that the
ruler is unvalidated — the reader weighs both.]

## Scores

### Market Size (15%)
**Score:** [0-100]
**Weighted:** [score × 0.15]
**Evidence:** [specific citation from Market Intelligence.md]
**Evidence grade:** [sourced / derived / asserted / self-labelled unvalidated — and where that
label came from. A criterion resting on a figure its own source marks provisional caps at 60 —
in the **evidence-state column**; state which kind of cap it is every time you apply one]
**Reasoning:** [why this score]
**Main risk:** [what could make this worse]
**Scoping implication:** [what a buyer should DO about this score when quoting or planning
work — narrow the first phase, add a discovery step, raise the contingency, stage the
commitment, or nothing. Required on every criterion. One sentence, actionable, and it must
name the action rather than restate the risk.]

[repeat for all 7 criteria]

**Why `Scoping implication` is mandatory and not a nicety.** The same composite score reads as
a verdict to one reader and as a risk input to another: a founder asks "should I build this?",
while an agency quoting the work asks "how do I scope and price this?" — and the second reader
cannot act on a number alone. Without this field the agency-facing readout has nothing to show
per criterion, which is exactly the gap `backlog` hit when it could not write the story for it and
had to flag the dependency upward instead of inventing the content. Write it for every criterion
regardless of the project's mode: it costs one sentence, and a founder benefits from it too —
"what do I do about this" is a better prompt than "here is your grade."

**Better evidence may LOWER a score, and that is the system working.** The example above shows
a citation raising confidence, which is the easy direction and the one everybody expects. The
other direction has to be shown too, because an agent that has only ever seen the first one
reads "improve the evidence" as "justify the number".

The real instance, from a run of this harness: **Market Size fell 60 → 45 while the evidence
improved.** A modelled chain (total market × a share × a share) became a *counted list* of the
firms that actually exist and are contactable — and the counted answer was roughly a third of
the modelled one. Nothing got worse; a number stopped being a projection. The composite fell
with it, and the fall is the most reliable part of the assessment.

**So: never reconcile a new score against the old one, and never explain the delta.** A score
is a measurement of the project as it is described *today*. If a prior score measured a
different buyer, a different market or a different price, it is not a baseline — it is a
measurement of something else, and treating it as an anchor imports the retired project into
the new number.

## Business Model — the 5 required elements
| Element | Value | Source | Grade |
|---|---|---|---|
| Revenue projection | | | |
| LTV:CAC | | | |
| Break-even month | | | |
| MER target (break-even, and at 3:1 LTV:CAC) | | | |
| Paid acquisition signal | | | |

[Elements no upstream phase was instructed to produce are derived here and labelled derived.
Say which, rather than scoring the criterion as though they were cited.]

## Evidence quality ledger
[Every load-bearing claim, with its grade. The pattern this exposes is usually the finding:
which side of the argument rests on sourced evidence and which on the project's own estimates.]

## Three scores, not one

A single composite answers two different questions at once and therefore answers neither.
Report all three. **These are report rows, not candidates for the state field**: the number
that registers (`state.json.viability_score`, `sisaas facts`) is the weighted sum of the
criteria table — the MVP-experiment reading. The idea and full-product rows give the founder
the context that the one registered number cannot carry.

| Score | The question | What it is scored against |
|---|---|---|
| **The idea** | Does the problem exist, is it expensive to whoever has it, and does *anyone* already pay to solve it — **by any means, including badly**? | `market`'s market evidence |
| **The MVP** | Is this experiment worth running? | Cost to run it vs what it would settle |
| **The full product** | Does this become a business? | Everything, and mostly still unknown |

> **🔴 The idea score is NOT gated on anyone having paid for THIS product.** It cannot be:
> the product does not exist, so the answer is the same for every project that reaches this
> phase and the criterion discriminates nothing. Scored that way it measures how early the
> project is, which the tier already records.
>
> **What it asks instead:** does the problem exist, does it cost its owner something measurable,
> and is anyone already paying *anyone* to solve it — a consultant, an agency, an internal team,
> a spreadsheet and four hours a week. **An existing budget line spent badly is the strongest
> pre-revenue evidence there is**, and it is knowable without selling anything.
>
> "Nobody has bought this yet" belongs to the **evidence-state** reading, once, and nowhere else.
> Writing it into the idea score charges the same absence twice.

**The MVP score is usually high, and that is correct, not a flaw.** A cheap experiment
against a clear question is a good bet almost regardless of whether the business works. If
your MVP score is low, the MVP is badly cut — say so, and send it back to `definition` through a
handoff entry rather than lowering the verdict on the idea.

**The full-product score gets a band, not a point.** For a `pre_revenue` project, a point
estimate is false precision — there is no traction data, so the honest output is
pessimistic and optimistic bounds and what separates them. State the one or two variables
that move the band most; those are what the MVP should be testing.

Reporting one number is what made a previous run's composite unreadable: it scored the
full product against evidence that only existed for the MVP, and the founder could not tell
whether a mediocre number meant "bad idea" or "not enough data yet."

**Both scales are an input contract, not a convenience.** Every cost, effort, obligation and
scope you consume must arrive labelled *full product* or *MVP cut* — the phases between
`definition` and you are instructed to emit both. A single unlabelled scale is a **finding you
record**: name the phase that owes it, the figure, and which scale is missing. Never fill the
gap with the full-product number. Score the MVP against **what the MVP actually triggers** —
the obligations that fire on selling at all, plus those the cut features fire — build that
figure yourself from the upstream detail, and grade it `derived`. This is not hypothetical: a
full compliance programme of US$9,200–21,000 was scored as the MVP's cost and returned 45,
while the unavoidable minimum was US$2,600–5,600 against US$6,173 of Year-1 net cash.

## Stop criteria — write these before launch, because after launch nobody writes them

`viability` judges **before** building. Nothing in the harness measures **after** launching,
which means no project has a defined moment where someone asks whether reality matched the
plan. That is the gap this section closes, and it is the only place in the pipeline where
"when do we abandon this?" can be answered by someone who is still objective about it.

Take the hypothesis `definition` declared for the MVP and turn it into thresholds:

| Must be true | By when | Measured where | If not met |
|---|---|---|---|
| e.g. 20 paid runs | week 12 from launch | Stripe | continue · pivot · stop |

Rules:

- **Checkable or it does not count.** A number, a date, and a source. *"Get traction"* is
  not a criterion — it is a feeling with a deadline.
- **Three outcomes, always: continue · pivot · stop.** A pivot routes into `sisaas correct`,
  which already exists. A stop needs no machinery — it needs to have been written down.
- **Name the stop explicitly.** A table with only "continue" and "pivot" rows is a table
  that cannot end anything.
- **`deploy` starts the clock.** It is the only phase that knows the real launch date, so
  it stamps these review dates. Until deploy, they are relative.

For `project_source: existing`, apply the same test to the improvement itself: **could this
improvement fail to deliver value even if it were built perfectly?** If yes, it is a
hypothesis and it gets its own MVP cut and its own stop criteria. If the only risk is
execution, it is scope — build it, and skip this.

## Final Score
**Total:** [exact weighted sum — do not round. Near a threshold, 62.75 and 63 are different
answers, and rounding up to reach the bar is forbidden]

Write this figure to `state.json.viability_score`.

## Decision
[Proceed / Pivot / Discard — with the threshold caveat above applied]

## What would change this score
[Per weak criterion: the cheapest experiment that would move it, what it costs, how long it
takes, and **the decision rule set BEFORE running it** — which result means proceed, which
means re-price, which means stop. A rule written after seeing the number is not a rule.]

> 🔴 **Every item on this list that THIS HARNESS could run must be registered, not just
> listed.** For each one, before you finish:
>
> ```
> sisaas ask add --id <slug> --phase viability --closable-by harness \
>   --owner <phase that should do it> --cost "<what it takes>" --question "<the item>"
> ```
>
> **A line in this section forces nothing.** Its own wording proves it: a real assessment
> carried the item *"Discovery-selling proportion, n=20 → n=30–50 — Tier 1, desk research,
> **this harness can run it**"*, ranked third of six, through multiple re-runs — while
> `sisaas ask work` reported nothing outstanding. The list said the work was cheap and
> available; nothing anywhere turned that sentence into work anybody owed.
>
> Registered as `harness`, it blocks its owner's gate and `refinement` until it is done or
> reclassified. Registered as `founder` or `post_build`, it correctly blocks nothing. **The
> classification is the whole point: this section is where the harness discovers what it owes
> itself, and it was the one place that never told anyone.**

## If Pivot: What to Fix
**Lowest criterion:** [name]
**Phase to revisit:** [phase name]
**What to change:** [specific action]

## Founder Sign-off
> I confirm this score and this decision.
> Signed: [founder name] — [date]
