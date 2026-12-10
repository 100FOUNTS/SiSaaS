# The distilled concepts — generalised for any product

> **What this is.** The index of the engineering concepts of the harness, each restated so
> it applies to **any product**: software, a process, a platform, an automation, a physical
> product, a model, or another harness. Deliberately not numbered in this title — a count
> restated in prose is a fact waiting to drift from the file it describes.
>
> **Where they come from.** From building a system that takes an idea to a finished
> product, and from the mistakes that system made while building itself. The proper nouns
> of that origin — files, phases, commands — were deliberately left out. What remains is
> the statement.
>
> **How to read it.** **One file per module, in `principles/`.** Read this index plus the
> module you need; read every module the first time. Each concept carries **what it says ·
> when it applies · when it does not** and, where there is one, **⚠ how it breaks** — the
> mistake that taught it. That last part is what you cannot reconstruct from anywhere else.
>
> **Why it is split.** It was one 45 KB file, and three callers wanted **one module** each:
> demand, capture, stop. Every reader paid for all sixteen to use one. The split is
> mechanical — nothing was rewritten, only moved — with one exception stated where it
> happened: **the master principle moved out of M0 and into this index**, because every
> reader of every module gets it from here and a second copy of the rule that orders the
> other fifteen is the drift M7 is about.

---

## The master principle

> **Probabilistic compliance** ("follow these rules", "remember to check") vs
> **deterministic constraint** (something that makes the error **impossible**).

Everything else follows from this. The operative question, applicable to any requirement:

**Is this going to be written in a guide, or wired so it cannot happen?**

| Written | Wired |
|---|---|
| "validate before saving" | the database rejects the invalid record |
| "the query filters by client" | row-level security |
| "do not approve without the documentation" | the state transition does not exist without it |
| "confirm before deleting" | soft delete + explicit confirmation |

**It does not require software.** In a manual process, "wired" is a form that **cannot be
submitted** incomplete, or a signature the next step **requires** before it unlocks.

**Always applies.** There is no solution where this question is not worth asking.

---

## The module map

Sixteen modules, in walk order. **This table is the same sixteen as the Step 2 walk table
in `SKILL.md`, in the same order**, and each row is one file with one `## M…` heading.

| Module | The question it asks | File |
|---|---|---|
| **M0** Foundation | what is the non-negotiable principle of this solution? | `principles/M0.md` |
| **M1** Substrate | where does state live, and is it explicit? | `principles/M1.md` |
| **M2** Guards | what must be impossible, not merely discouraged? | `principles/M2.md` |
| **M3** Control | who approves what, and what can no machine approve? | `principles/M3.md` |
| **M4** Orchestration | who does what, and what information is deliberately withheld? | `principles/M4.md` |
| **M5** Decision | how is it decided what to build, and whether it is worth it? | `principles/M5.md` |
| **M6** Construction | how is it verified that what was built is correct? | `principles/M6.md` |
| **M7** Contracts | what checks that the system does not lie to itself? | `principles/M7.md` |
| **M8** Learning | how does this improve with use? | `principles/M8.md` |
| **M9** Stack | on what concrete technology? | `principles/M9.md` |
| **M-1** Platform | what do we depend on that can change underneath? | `principles/M-1.md` |
| **M10** Demand | who is it for, how many are there, and does anyone pay today? | `principles/M10.md` |
| **M11** Capture | how is it charged, what is free and why, and where does it launch first? | `principles/M11.md` |
| **M12** Stop | how will we know it worked, and what result ends it? | `principles/M12.md` |
| **M13** Truthfulness | what asserts something that could silently stop being true? | `principles/M13.md` |
| **M14** Stage identity | is identity separate from position, is order data, and do findings that invalidate *another* stage's work have a channel? | `principles/M14.md` |

**M0–M9 and M-1 are the original eleven.** **M13 and M14 were added 2026-08-10** from one
long run of the harness against a real project and from the harness rebuilding itself —
they are the errors a system of this shape makes **by default**. **M10, M11 and M12 —
demand, capture, stop — were split out of M5 on 2026-08-11**, because a walk once covered
eleven of sixteen modules and read exactly like a complete one: three of the walk's
questions had no heading of their own and sat folded inside M5.

### The check anyone can run

```
grep -h '^## M' principles/*.md      # sixteen headings, one per file
```

The three lists that must agree are **this map**, **the sixteen files**, and **the Step 2
walk table in `SKILL.md`**. A module the walk names and this directory does not have is a
hole invisible from either side — which is exactly how eleven of sixteen once passed for a
complete walk. If you open a module and find no file for it, that is a finding: report it,
do not fill the gap from memory.

---

## How to use this

**Do not apply all of them.** Almost no project needs the full set, and forcing it
produces complexity with no failure scenario behind it.

**The walk:** module by module, in order. For each: does it apply? which concepts? what do
they look like in this domain?

**"Does not apply" with its reason is a complete answer.** Silence is not.

**And read the ⚠ of everything you mark as applying.** Knowing you need something is the
easy part. Knowing how it breaks is what separates a design from a wish list.

---
