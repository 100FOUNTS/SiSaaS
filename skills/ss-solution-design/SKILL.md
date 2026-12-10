---
name: ss-solution-design
description: >
  Designs the architecture of any solution that has to work reliably — a process,
  a platform, an automation, an agent, a physical product, an ML system, or another
  harness. Walks sixteen modules of distilled engineering concepts (M-1 and M0–M14)
  to decide what the solution needs, then sizes each capability at Full / Lite /
  Not applicable. Carries the failures that taught each concept, not just their
  definitions. Works with or without AI: six of the fifteen capabilities have
  nothing to do with models. Standalone — usable at the architecture phase for a
  whole product, per story in the implementation phase, or with no SiSaaS project
  at all. Trigger: "design the architecture for", "what does this solution need",
  "how do I structure this project", "scope this AI feature", "diseñá la
  arquitectura de", "qué necesita esta solución", "armar el harness para", "how
  robust does this need to be", "is this too much process for something small".
model: sonnet
standalone: true
---

# SS Solution Design

## What it does

Takes one case — a backlog story, a client's whole process, the architecture of an entire
product — and answers three questions in order:

1. **What anatomy does this need?** The modules, one at a time
2. **Which concepts of each module apply, and which do not?** With the reason for both
3. **At what level?** Full / Lite / Not applicable, per capability

**Not a best-practices checklist.** Every concept carries **how it breaks** — the mistake
that taught it. Knowing you need a guard is easy. Knowing that a badly framed guard holds
*always* and blocks legitimate work is what costs years.

### It is not only for AI

The origin was AI automation, but **six of the fifteen capabilities have nothing to do with
models**: stage machine, artefacts, constraints, gates, degraded mode, correction cascade.
They apply just as well to an approval process that never calls a model.

The question this skill answers is not *"how much AI?"* but **"what does this need in order
to be reliable?"**

### The criterion that orders everything

> **Probabilistic compliance** ("follow these rules") vs **deterministic constraint**
> (something that makes the error impossible).

No module gets decided without that question on top: **is this going to be written in a
guide, or wired so it cannot happen?** A capability marked Full and then implemented as
documentation is a capability marked "Not applicable" with extra steps.

## Reference documents

Bundled in `references/` — read them if they are not already in context:

- **`principles.md`** — the **index**: the master principle, the module map, and how to
  walk it. Always read this one.
- **`principles/M….md`** — **one file per module**, sixteen of them: M-1 and M0–M9, the
  2026-08-10 additions **M13/M14** (the errors a system of this shape makes by default),
  and **M10/M11/M12**, split out of M5 on 2026-08-11 so the walk and the reference name the
  same set. Each with: domain-agnostic statement · when it applies · when it does not ·
  **⚠ how it breaks**. Read all sixteen the first time; after that, read the index plus the
  module you need — which is the whole reason they are separate files, since a caller that
  wants M10 used to pay for all sixteen.
- `n8n-implementation.md` — only when the implementation target is specifically n8n.

## Related skills

| Skill | Scope |
|---|---|
| **`ss-solution-design`** (this one) | **the architecture** — what the solution needs and at what level |
| `ss-harness-apply` | how much rigour **one implementation task** deserves, once the architecture is decided |
| `ss-sdd` | the full spec-driven cycle for a normal-sized feature |

**If the case is one small task** — a function, a script, a two-step automation — go
straight to `ss-harness-apply`. This skill is for designing a system.

---

## Step 0 — Understand the case

Before asking anything:

1. **What is "the case"?** One feature, a multi-step process, or a whole product.
2. **What exists at the end if this goes well?** A system · a process that runs · a
   physical product · a model · a business operating · another factory.
3. **What domain is it?** The modules say *where* a gate goes, not *what gets approved*.
   See "Domain knowledge" below — and note the dense case: **if what you are building is
   itself a harness or an orchestrator**, what would otherwise be internal machinery
   becomes your domain.
4. **What is the implementation target?** The framework is stack-agnostic. Only if the
   target is specifically n8n do you also read `n8n-implementation.md`.

If the description already answers the Step 1 questions, do not re-ask — confirm your
reading and ask only what is missing.

## Step 1 — Six scoping questions

The input for everything that follows. Ask them together if the case is simple, one at a
time if it is ambiguous.

1. **More than one step over time, or a single input→output pass?** Does it "remember"
   anything between runs?
2. **Does a bad output have real cost?** Money, reputation, something hard to reverse — vs
   "at worst someone notices and fixes it in two minutes".
3. **Does the output reach the end user WITHOUT a human reviewing it first?**
4. **Once, occasionally, or repeatedly at volume?** (dozens+ per week)
5. **Does it read or write in external systems?**
6. **Do different parts of the work need very different expertise?** The kind of thing an
   expert would delegate to different people.

## Step 1b — The floor: what does NOT get automated

Before deciding anything, list the decisions in this case that sit on **the floor** — the
ones no maturity level ever automates:

| Criterion | Why |
|---|---|
| **The exposure cannot be reversed** | a fine, a dismissal, a payment sent |
| **It is the decision to continue or stop** | whoever decides cannot be whoever produced the argument |
| **It is the premise everything rests on** | decide it wrong and everything after is well built on a false base |

**The floor has to be structural, not written.** A rule in a manual gets skipped under
pressure, and pressure is exactly when it counts.

If the case has none, say so: *"no floor — nothing here is irreversible"* is valid and
common. What is not valid is silence, because a scoping that omits its floor is proposing
that everything is automatable.

## Step 2 — Walk the modules

For each one: **does it apply? which of its concepts? what does it look like here?**

| Module | The question it asks |
|---|---|
| **M0** Foundation | what is the non-negotiable principle of this solution? |
| **M1** Substrate | where does state live, and is it explicit? |
| **M2** Guards | what must be impossible, not merely discouraged? |
| **M3** Control | who approves what, and what can no machine approve? |
| **M4** Orchestration | who does what, and what information is deliberately withheld? |
| **M5** Decision | how is it decided what to build, and whether it is worth it? |
| **M6** Construction | how is it verified that what was built is correct? |
| **M7** Contracts | what checks that the system does not lie to itself? |
| **M8** Learning | how does this improve with use? |
| **M9** Stack | on what concrete technology? |
| **M-1** Platform | what do we depend on that can change underneath? |
| **M10** Demand | who is it for, how many are there, and does anyone pay today? |
| **M11** Capture | how is it charged, what is free and why, and where does it launch first? |
| **M12** Stop | how will we know it worked, and what result ends it? |
| **M13** Truthfulness | what asserts something that could silently stop being true — flags, seals, derived figures, deferred items? |
| **M14** Stage identity | if this has stages: is identity separate from position, is order data, and do findings that invalidate *another* stage's work have a channel? |

**M10–M12 are why this skill now belongs to more than one stage.** The first eleven
modules design a *solution*; these three decide whether it is worth building and how it
reaches anyone. **Each has its own file — `principles/M10.md`, `principles/M11.md`,
`principles/M12.md` — carved out of M5, where their concepts used to sit folded in** — they
were split out on 2026-08-11 because a run once covered eleven of these sixteen modules and
looked exactly like a complete walk. Same treatment as every other module: they apply, they
apply Lite, or they explicitly do not.

> **Every row of this table is one file in `principles/`, with one `## M…` heading, and the
> two lists are the same sixteen in the same order.** The check is
> `grep -h '^## M' principles/*.md`, which has to print sixteen. If you open a module and
> find no file for it, that is a finding — report it; do not fill the gap from memory.

**M13–M14 (added 2026-08-10) are the default-error catalog.** They came from one long run
of the harness against a real project, and from the harness rebuilding itself. **M13
applies whenever the solution carries state, signatures or derived figures; M14 whenever
it has stages or a pipeline** — which is to say, mark them "does not apply" only with a
reason, because the systems this skill designs are exactly the shape that makes these
errors by default.

- **M10 Demand** — ICP · Jobs To Be Done · TAM/SAM/SOM · unit economics · CAC
- **M11 Capture** — the freemium boundary (*the core value proposition never goes in Free*)
  · product-led vs partner-led vs sales-led · feature tiering · price discovery
  (Van Westendorp) · merchant of record · **territory-first sequencing: launch where the
  cost of being present is lowest, and name the trigger that opens the next territory**
- **M12 Stop** — the hypothesis this build tests · thresholds with a number, a date and a
  source · the three outcomes *continue · pivot · stop*

> **M12 is the one most often skipped, and skipping it is not neutral.** Why, and what it
> costs, is the **⚠ How it breaks** of `principles/M12.md` — not repeated here, because a
> reason restated in two files drifts in one of them.

**"Does not apply" is a complete and frequent answer.** A landing page needs neither M4 nor
M8. What is not acceptable is silence: a module with no decision is a gap that surfaces
later.

> **Order matters.** M0 first — the principle orders the rest — and M9 last, because
> choosing technology before knowing what the system needs is how you end up with a stack
> that does not hold the design.

## Step 3 — Size each capability

For every module that applies, decide its capabilities at **Full / Lite / Not applicable**,
with one line of justification from the Step 1 answers. These are signals, not formulas —
if the case asks for something else, say why you are departing.

| Capability | Full when… | Lite when… | Not applicable when… |
|---|---|---|---|
| **M1 · Stage map** | Q1=yes and 3+ distinguishable stages with conditional logic | Q1=yes but two simple stages ("draft → approved") | Q1=no — a single pass, nothing to remember |
| **M1 · State record** | follows the stage map: a structured table per case | the record is one row in a sheet | stage map = not applicable |
| **M2 · Constraints** | Q2=yes AND Q3=yes → instrument before, after and on close | Q5=yes or Q2=yes → at least the "before" moment | Q2=no AND Q5=no — nothing irreversible or external to block |
| **M3 · Quality gates** | Q2=yes AND Q3=yes — needs an explicit, visible approval point | human review already exists naturally in the flow | Q2=no — the cost of an error is trivial |
| **M3 · Propose before executing** | Q2=yes and target autonomy is low — the default pattern to start with | Q2=no but the action has some external effect (record, not send) | Q2=no and the action is purely internal |
| **M6 · Success criteria** | Q4=high volume — exhaustive criteria so nobody reviews case by case | **always at minimum** — 2-3 lines of "what correct means" | **never** — every case needs to define a good output |
| **M4 · Capabilities** | Q6=yes — separate capabilities, one per kind of task | one cohesive prompt or procedure | **never** — there is always at least one |
| **M4 · Independent review** | Q3=yes AND Q2=yes — output unreviewed and errors are expensive | human review exists (gates already cover verification) | Q2=no AND Q3=no — low risk and someone sees it anyway |
| **M4 · Multi-actor topology** | Q6=yes AND capabilities=Full — each runs as its own specialist | one actor invokes several capabilities in sequence | capabilities = Lite |
| **M8 · Observability** | Q4=volume — periodic aggregates of cost and error | **always at minimum** — log the outcome of every run | **never** — cost per case is the metric that connects everything |
| **M8 · Correction cascade** | M1=Full AND Q4=volume — a reprocessing path is worth building | — | M1 not Full, or the volume does not justify it |
| **M-1 · Connectors** | Q5=yes and 2+ systems with writes, or any needs a knowledge base — inventory + least privilege | Q5=yes but one system, or read-only | Q5=no |
| **M5 · Weighted rubric** | real automatic branching: some cases resolve alone, others escalate | — | everything passes through a human, or there are no branches |
| **M-1 · Degraded mode** | Q4=high volume AND Q2=yes — classify each node blocking/degradable/optional | **always when Q5=yes** — define what happens if the external system fails | Q5=no — nothing external can fail |
| **M7 · Verified contracts** | more than one source declares the same thing | one source consumed in several places | everything lives in one file someone reads whole |

**Two rules that do not depend on the table:**

- **Success criteria and observability are never "Not applicable".** Every case, however
  small, needs a minimum definition of *what correct means* and a minimum record of what
  happened. They are the floor of the framework.
- **Degraded mode is decided per capability, not once.** The question is not "do I include
  it?" but "what happens to *each* capability when its dependency fails?"

## Step 4 — Coherence check

Before reporting, verify:

1. **Dependencies.** Did you mark something Full whose dependency is "Not applicable"?
   State record ← stage map · topology ← capabilities · cascade ← observability · rubric ←
   gates. If so, **go back**: that is not a judgement call, it is a scoping that does not
   hold.
2. **The bus.** Did the state record end up at Lite? Then gates cannot record
   content-bound approvals and contracts have nothing to compare against. **Say so
   explicitly** — it is the decision with the largest second-order effect.
3. **The floor.** Did you name what does not get automated? "Nothing" is valid; silence is
   not.
4. **Independent review.** If you marked it Full but the reviewer shares context with
   whoever did the work, Full is "Not applicable" with extra steps.

## Step 5 — Output

```markdown
# Solution design — [name]

## What this is
[type · who operates it · what happens if it fails · new or existing]

## The non-negotiable principle
[M0 — the sentence that orders every other decision]

## Modules

### M1 · Substrate — APPLIES
**Concepts:** [which]
**In this domain:** [what it concretely looks like]
**Level:** [Full / Lite, per capability]
**How it breaks here:** [the specific risk]

### M4 · Orchestration — DOES NOT APPLY
**Why:** [reason]
**Revisit if:** [what would change the decision]

[... every module, M-1 through M14 ...]

## What does not get automated
[floor decisions, with their criterion]

## Design risks
[the "how it breaks" notes that most apply to this case]

## Build order
[what first, and why that order]
```

**Close with what you left out.** A design that only lists what it includes looks complete
and is not: in six months the unanswerable question will not be *"why is this here?"* but
**"why is this not here?"**

---

## Domain knowledge — what to bring in

The modules are domain-agnostic on purpose: they say where a gate goes, not what gets
approved. That second half lives elsewhere:

| If the solution… | Bring | Where it lives |
|---|---|---|
| has a business model, pricing or segments | jobs-to-be-done · ideal customer · market sizing · pricing sensitivity · tiers · acquisition cost · growth model | `principles/M5.md` + `principles/M10.md`–`M12.md`, and the `intake` → `market` → `definition` phases of the harness |
| is software on a concrete stack | isolation between tenants · secrets · known vulnerability lists · retrieval techniques · analytics | `.sisaas/process/stacks.md`, `principles/M9.md` |
| is a physical product | validation stages with unit counts and exit criteria · specification freeze | `.sisaas/process/cores/hardware.md`, `principles/M5.md` |
| **is itself a harness or a factory** | **the densest case** — see below | |

### The recursive case

If what is being designed **is another system that orchestrates agents, phases or
processes**, the modules apply **twice**: to the system you are building, and to what
that system produces.

M8 (learning) stops being optional there: a factory that does not improve with each project
that passes through it is a template, not a factory.

**And M13–M14 stop being optional too — read them first, not last.** They are, literally,
the catalog of errors a harness made while rebuilding itself: identifiers that encoded
position, order as control flow, findings with no channel between stages, state that kept
asserting something no longer true, checks that could not fail, doctrine that drifted from
implementation. A recursive build that walks them up front inherits those failures as
warnings instead of re-living them — which is the point of this skill existing at all: the
next factory built through it should be **this one, minus its surprises**.

> **And it will have to pass its own viability criterion.** If the system cannot justify
> building itself under the rules it imposes, that is not a design failure — **it is the
> design working.**

## What I NEVER do

- Mark a module as applying without saying what it looks like in this domain — that is
  copying a checklist, not designing
- Propose a guard without verifying it is **satisfiable** (see M2, how it breaks)
- Assume something gets automated because it technically can
- Recommend technology before finishing M0–M8
- Invent the content of a concept that is not in `principles/`
