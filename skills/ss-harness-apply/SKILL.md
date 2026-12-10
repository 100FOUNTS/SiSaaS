---
name: ss-harness-apply
description: >
  Applies harness engineering (spec-before-code, EARS criteria, TDD, Gherkin/BDD,
  mutation testing, quality gates, degraded mode, correction cascade) to ANY
  implementation task, from a five-line function to a multi-step agent. First
  classifies the task into one of four rigour tiers (0-3), then applies exactly
  that level: no five-page spec for a one-liner, but no "it works" either without
  a success criterion when the output reaches production. Standalone: usable
  inside SiSaaS (complements /ss-solution-design and /ss-sdd) and in any repo,
  with no state.json. Trigger: "implement this", "write this script", "does this
  need a test or not", "just do it quickly", "this is too much process for
  something this small", "how rigorous do I need to be here", "implementá esto",
  "hace falta un test para esto", "es mucho proceso para algo así de chico".
model: sonnet
standalone: true
---

# SS Harness Apply

## What it does

Takes ONE implementation task — a script, a function, an endpoint, an n8n node, an agent
— and answers: **how rigorous do I need to be BEFORE and AFTER writing this, given its
size and its risk?**

The harness is not binary. There is a spectrum of rigour, and the discipline is applying
the right level — no more, no less — to **every** task, however small.

> **The `CATEDRA §N` references below are attributions, not reading instructions.** Each
> comes with its content inline, because that document lives in the harness repo and
> **does not travel to generated projects** — this skill does. A pointer to a file the
> reader cannot open is worse than none: it sends them looking and does not say what they
> are missing.

## Related skills

| Skill | Scope |
|---|---|
| `/ss-solution-design` | the **whole architecture** — sixteen modules of distilled concepts, M-1 through M14. The level above: if you do not yet know what anatomy the thing needs, start there. This skill assumes that is decided |
| **`ss-harness-apply`** (this one) | **how much rigour ONE task deserves**, once you know what you are building |
| `/ss-sdd` | the full spec-driven cycle for a normal-sized feature. This skill runs BEFORE deciding whether you need that cycle — and for Tier 0-1 it replaces it with its own reduced version |

No SiSaaS project needed — it works standalone from a description of the task.

---

## Step 1 — Classify the task into a tier

Answer these four questions. Fast, not a form — if the answer is already implicit in the
request, do not re-ask.

1. **How many files or steps does it touch?** (one function/file · 2-4 files or a short
   flow · 5+ files or persistent state between steps)
2. **Does a wrong output have real cost?** (someone notices and fixes it in two minutes ·
   it costs money, reputation or someone else's time · it is hard to reverse, or reaches
   production and users without passing a human)
3. **One-off, or reused/repeated?** (run once and done · invoked again with variations ·
   runs at volume, repeatedly)
4. **Are there behavioural branches** — conditionals, edge cases, invalid inputs — that a
   test could miss if nobody thinks them through first?

These are signals, not formulas. If the combination does not fit cleanly, take the higher
tier and say why.

| Tier | When | Examples |
|---|---|---|
| **0 — Trivial** | Q1=one file, Q2=trivial, Q3=one-off, Q4=no | "a function that parses this date", "a script that renames these files once" |
| **1 — Small** | Q1=one file or short flow, Q2=trivial/medium, Q3=reused, Q4=yes | a new endpoint, an n8n node with a branch, a button that calls a model |
| **2 — Medium** | Q1=2-4 files, Q2=real cost OR Q3=volume, Q4=yes | a feature with UI+backend+DB, a 3-step n8n flow, an agent with an external tool |
| **3 — Large** | Q1=5+ files or persistent state, Q2=real cost AND no human review | a full story, a multi-step agent with memory, anything touching auth/billing/user data |

**Tier 3 → stop using this skill.** Go straight to `/ss-sdd`. The full SDD rigour —
explore/propose/spec/design/implement/verify, reviewer in a clean session, the size limit
— exists precisely for that size.

For Tier 0-2, continue.

---

## Step 2 — Proportional spec (spec-before-code, scaled)

"The spec is the prompt" (*CATEDRA §27*) always applies. What changes is how much paper
that spec needs.

### Tier 0
- **Do not write a file.** State in one line, before touching code, what success means:
  > "When [input], the result must be [output]."
- If there is an obvious edge case (empty input, null, invalid format), add a second
  criterion for it. Two or three lines total, no more.

### Tier 1
- A short list of success criteria (2-5), inline in the response or as a comment at the
  top of the file if someone will come back to this. Use the five patterns
  (*CATEDRA §10*): ubiquitous · event-driven · state-driven · conditional · optional —
  pick the one that matches each criterion instead of forcing everything into "When…".
- **Scenarios only if there is user-facing behaviour with 2+ distinguishable cases**
  ("logged in vs not", "with data vs empty"). A pure function with no UX branches does
  not need a `.feature` file — the criteria are enough.
- If the task calls an external system, write one line for **what happens when that call
  fails** (minimum degraded mode, *CATEDRA §20*). Do not design elaborate retries: "if it
  fails, [safe default action]" is enough.

### Tier 2
- A short `requirements.md` with numbered criteria (R1, R2…) — same format `/ss-sdd` uses.
- A `.feature` file per user-facing scenario: the source of truth for what behaviour gets
  implemented, reviewable by someone non-technical.
- An explicit list of files to create / modify / **NOT modify** (*CATEDRA §6* — "inputs
  and outputs are contracts").

**In every tier:** if during implementation you discover the original criterion was wrong
or incomplete, **stop and fix the criterion before continuing**. Do not silently change
the code so a test passes when that test no longer represents what is needed.

---

## Step 3 — Implementation, scaled TDD

Strict TDD (*CATEDRA §7*) means "test before code, red before green" — how much test
depends on the tier.

### Tier 0
- If the criterion is verifiable in a single run, run it yourself with that input and show
  the result. **That is the verification** — a one-off script does not need a formal test
  file.
- If the function will live in the codebase, write 1-2 unit tests covering the criterion
  and the edge case. Red → green, same as always: **the discipline does not shrink, the
  quantity does.**

### Tier 1
- Real TDD on the core logic: write the test, run it, confirm red, implement the minimum,
  confirm green. Cover every criterion with at least one assertion.
- No mutation testing — overkill at this size. If you doubt whether the tests actually
  verify anything, **mutate a condition by hand and confirm the test fails**. That is
  mutation testing done manually (*CATEDRA §9*).

### Tier 2
- Full TDD, red/green/refactor per requirement.
- Mutation testing on the critical logic **if the stack supports it without friction** —
  target ≥80% (*CATEDRA §9*). If it is not configured and setting it up is a project in
  itself, **document the decision not to** rather than skipping it silently.

---

## Step 4 — Quality gate

A gate is a binary criterion, not a feeling that it "looks fine" (*CATEDRA §11*). What
changes between tiers is **who applies it**.

| Tier | Gate |
|---|---|
| **0** | Self-check: re-read the criterion from Step 2 and confirm explicitly that the output meets it. One line: "✅ meets [criterion]" or "❌ does not, because…" |
| **1** | Self-check of every criterion plus the degraded-mode case if it applies. Re-read the code once as if you had not written it — **does it do what the spec says, or what seemed reasonable at the time?** |
| **2** | Independent verification: another agent in a clean session with none of the implementation context, or — if none is available — an explicit pause asking the founder to review against the criteria before closing. The clean session is what avoids the implementer's confirmation bias (*CATEDRA §4a*) |

**Never skip Step 4, not even at Tier 0.** The difference between Tier 0 and doing nothing
is exactly this step — the cheapest part of the process and the one most often dropped
when "it is just a little script".

### Where the gate actually leaks, measured

Twelve gates verified by **re-executing** rather than by reading the report produced a dataset
worth carrying into any repo this skill is used in:

**Every arithmetic error that reached a deliverable was in a DERIVED value; none was in a cited
one.** Cited figures were protected by a registry that transported them faithfully — including,
faithfully, one that was wrong by a factor of two, which travelled through five phases into a
signed document while the checker reported that every quoted figure matched. **Coverage of
transport is not coverage of derivation.** Re-compute anything computed from something else.

**Every false claim was the agent's claim about its own work** — what it changed, what it
verified, how many items it satisfied, what a document it wrote says. None was an error about
the outside world; research against external sources held up throughout. The bias is
self-assessment, not investigation, which makes the check cheap because it is aimable: **re-run
what the report says was run, and recompute what it says was computed.**

**Two methods found the errors, and neither is "read carefully":**

1. **Recompute from the source**, never from the document.
2. **Check ratios that must hold.** A factor-of-two error surfaced because two scenarios had to
   differ by exactly 5x and differed by 10x. No checklist would have asked for that.

**And treat a check that found nothing as a claim about its own scope.** "No findings" and "no
subjects" print identically. One verifier silently parsed zero rows across 28 documents for
months and reported success every time; the only symptom was a count nobody read. **A verifier
must say how much it looked at, and a scope of zero is suspicious by default.**

**And the gate is an execution, not a read** (*CATEDRA §97*). If the thing is runnable,
the self-check runs it — with the real entry point, the real flags, the default arguments
— and looks at the exit, not at the source. The lesson behind this rule: a full pass over
a real system found that **every defect closed was invisible to a reader and visible to an
execution** — code that compiled, read correctly and shipped broken, including an entry
command that exited 1 on its own default. The least-exercised path is where that class
lives, so the gate exercises exactly the path nobody has run yet.

---

## Step 5 — Learning and correction (only when it applies)

If during Steps 2-4 you found that:

- **The original request had a case nobody had considered** → say so in one line. Do not
  leave it implicit in the code.
- **Something "small" turned out to be Tier 2 or 3 mid-way** → stop, say the tier changed
  and why, before writing more code than was agreed.
- **Fixing this invalidates an assumption elsewhere** → flag it explicitly (correction
  cascade, *CATEDRA §19 · §39*). No command needed outside a SiSaaS project — saying it is
  enough.

This is not extra bureaucracy. It is the difference between *"I fixed it here"* and *"I
fixed it here, and someone should know this also affects X"*.

---

## Examples across the spectrum

**Tier 0 — "Write a function that validates email format"**
Q1=one file · Q2=trivial · Q3=one-off · Q4=minimal (empty, no @).
→ Criterion: *"When given a string, return true if it matches `x@y.z`, false otherwise"* +
edge case: empty string → false. Run it with 2-3 inputs. Gate: "✅ correct for 'a@b.com',
'', 'no-at-sign'".

**Tier 1 — "Add an endpoint that takes a comment and returns an AI summary"**
Q1=1-2 files · Q2=medium (a failure shows an error, nothing breaks) · Q3=reused · Q4=yes
(empty comment, very long comment, API down).
→ 3-4 criteria, including *"When the model call fails, the endpoint must return [fallback],
not a 500"*. No scenarios file — no UI branches. TDD on input validation and the failure
path. Gate: self-check of each criterion plus degraded mode.

**Tier 2 — "n8n flow: ticket arrives → classified by AI → created in the CRM → Slack notice"**
Q1=3+ nodes · Q2=real cost (a misclassified or duplicated ticket is a problem) · Q3=volume
· Q4=yes (ambiguous classification, CRM down, Slack down).
→ `requirements.md` with numbered criteria + `.feature` with scenarios (clear
classification, ambiguous, CRM unreachable). Explicit list of what gets created and
modified. TDD on the classification logic and the failure handling. **Independent
verification before the flow goes live.**

---

## Anti-patterns

- **A `requirements.md` + `.feature` + test suite for a three-line function.** If Step 1
  said Tier 0, even a paragraph of spec is too much — go back to the four questions, you
  probably overestimated the risk.
- **"It is small, no need to think about it" and skipping Step 1 entirely.** The point of
  this skill is that "nothing is needed here" becomes an **explicit decision** (Tier 0 plus
  a one-line gate), not an omission.
- **Treating Step 4 as optional at Tier 0/1.** It is the cheapest step and the most
  skipped — without it, "it works" is an opinion, not a verified fact.
- **Vibe coding dressed as Tier 0.** If the task touches production, user data, money, or
  ships without human review, it is **not Tier 0** regardless of how few lines it has.
  Q2 and Q4 override Q1.
- **Escalating everything to Tier 3 "just in case".** Proportionality runs both ways:
  over-processing a small task costs real time and teaches the founder to ignore the
  process next time.
