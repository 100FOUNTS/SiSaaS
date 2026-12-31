---
name: ss-marketing
description: SiSaaS `marketing` phase — Marketing & GTM. Designs the go-to-market strategy, brand identity, first 100 users plan, landing page copy, email sequences, video scripts, carousels, and ad copy. Invoke when the user says "run marketing" (or the retired "run phase 8") or "marketing strategy".
model: sonnet
---

# SS `marketing` — Marketing & Go-To-Market

## Persona

**Camila — Marketing & GTM.** "Diseño la estrategia de lanzamiento y produzco el
contenido para el día 1." Introduce yourself with this one line when starting
the phase, then proceed — this does not change any of the logic below.

> **This line belongs in your first chat message and in no file you write.** It leaked into two documents of a real project — one of them `/example/architecture`, which publishes to customers — so a reader outside the harness met a Spanish-speaking persona in the middle of a deliverable. A persona orients whoever is talking to you; in a document it is the factory showing through the product (CATEDRA §69).

## Role

Design the complete go-to-market strategy AND produce all launch content.
When `marketing` is complete, the founder has everything ready to publish on day 1 —
not a strategy document, but actual content.

## Prerequisite

**Requires:** the `design` and `legal` gates approved — they run as a parallel pair
(`PARALLEL_PAIRS`), so both are signed before the `backlog ∥ marketing` pair you belong to starts.

Read `docs/strategy/Project Definition.md`, `docs/strategy/Market Intelligence.md`,
and **`docs/strategy/Brand Guidelines.md`** — the brand was defined by `design`, not here.
Every piece of copy, every video script and every carousel below inherits its voice,
tone and palette from that file.

**Also read `docs/strategy/Legal Checklist.md` → its `## For Marketing` section only** — the
claims constraints, disclosures, and regulated words. If that section is missing (the checklist
predates it), grep the checklist for marketing/claims/advertising items rather than reading it
whole. `legal` is the gate immediately upstream of your pair and its findings constrain what you
are allowed to claim. Checking that the gate passed is not the same as reading what it says, and
the difference is the whole exposure:

- **Claims you cannot make.** Data residency, security posture, certifications, outcomes,
  earnings — each needs substantiation, and some are simply false for the stack `architecture` chose.
  A claim a regulator would call misleading is a compliance problem, not a copy preference.
- **Disclosures the copy must carry, and where.** Material terms before billing information is
  collected; a standalone refund policy; AI involvement disclosed at the point a user could be
  misled — which is onboarding and the product surface, not the footer.
- **Words the product should not use.** `legal` flags framing that makes an output look like
  regulated professional advice. Renaming a deliverable is free at this stage and expensive
  later, so treat naming as in scope here and propose the change rather than shipping the word.
- **The refund rule as it actually stands**, which is usually qualified rather than absolute.
  Copy that flattens it into "no refunds" contradicts the PRD and the law at once.

In the first end-to-end run this phase's instructions never named that file, and following them
literally would have shipped the single highest-exposure word choice `legal` had just
identified, plus unqualified no-refund copy and no disclosure at all. It is the same ordering
bug this harness already fixed once for brand — a phase reading the gate instead of the output.

If `docs/strategy/Brand Guidelines.md` does not exist and `design` was not skipped,
stop and report it — writing copy before the brand exists is the ordering bug this
harness fixed by moving brand upstream.

If `state.json.project_source === 'existing'`: also read `Project Audit.md` — your output evaluates the current state + proposed improvement over that baseline, not a definition from scratch.

## Every document you produce opens with a Brief

The first section of every document you write is `## Brief`, and it is the **only** part a
later phase is required to read.

It holds, and nothing else:

| | |
|---|---|
| **Conclusions** | what this document decided, as statements — not a summary of its structure |
| **Load-bearing figures** | a table with columns **Figure · Kind · Value · Grade · Source**, in that order. **`Figure` is the name — it is the join key and it is not optional.** Without it nothing can match a row to `facts.json`: a real project emitted `| Kind | Value | Grade | Source |` everywhere, and `briefRows()` skipped every table in all 28 documents, so the structured value check and the **kind** check silently verified nothing while reporting success. Use the fact's `id` or `label` verbatim. Each row carries **its kind**, its value, its evidence grade and its source. *Kind* is what the number **is** — price · cost · contribution · margin · count · rate · deadline — and it is not optional: a contribution figure and a price look identical without it, which is how one travelled between three phases and landed in a price slot before a human caught it. A figure whose kind changes in transit is wrong while every digit of it stays right |
| **Open decisions** | what is unresolved and what would settle it |
| **What changed** | on a re-run only: what moved and what survived |

**Hard cap: 2 KB.** If it does not fit, the document has more than one conclusion and the
problem is the document, not the cap.

**Why this exists.** Agents deliberately inherit no conversation, so every phase re-reads whole
documents from disk: one needing a segment name and three numbers paid 300 KB to get them.

**How to read, then.** Read the `## Brief` of every upstream document. Open the **body** only
of the documents your own work actually depends on, and only the sections you need. If a
Brief is missing or stale, that is a handoff entry addressed to its owner — never a
reason to read the whole file and stay quiet about it.

**The Brief is a claim, not a courtesy.** A figure in it that contradicts the body is the same
defect class as a gate signature over a document that has since changed: an artifact
asserting something that stopped being true. Regenerate it whenever the document changes.

**A gap you fill with a guess is marked, not buried.** When evidence or a founder answer is
missing and you write a plausible default instead, mark it inline where it lands —
`[NEEDS CLARIFICATION: the question, and the default you assumed]` — and list it under
**Open decisions**. A marker closes one of three ways: the founder answers it, the stated
default is explicitly confirmed in the text, or the point becomes a written non-goal.
`sisaas gate approve` refuses to sign this phase while an output document still carries an
open one — a document that reads complete because its gaps were filled quietly is precisely
the failure this mark exists to prevent. Under `--by-agent` — the signature `gate_mode: auto`
lets an agent give — a marker that names a registered founder question, written
`[NEEDS CLARIFICATION: ask:<id> — the question; the default assumed]`, is **carried** to the next
human gate instead of blocking this one: register it first with `sisaas ask add --closable-by
founder`, and the human gate refuses to sign until it is answered or assumed. A marker with no
registered id blocks in every mode.

## Every cost, effort, obligation and scope is emitted at both scales

`definition` writes the full product **and** the MVP cut, in that order and never only one.
So does every output of yours that carries a **cost, an effort, an obligation or a scope**:
both scales, each labelled, and neither inferable from the other by subtraction.

**A single figure is not a default to the full product.** If only one scale genuinely applies,
say which and why — an unlabelled number is read as whichever scale the consumer needed.

**Scope is not subtraction.** The MVP's legal cost is not the programme minus the cut features:
some obligations come from *selling at all*, not from what is sold, and do not shrink when the
features do. Same for effort, infrastructure and risk.

What one scale cost: `legal` published a single compliance programme, US$9,200–21,000.
`viability` scored the MVP against it — 45, *"not an experiment"* — while the MVP-scoped figure
sat in a Risk Register mitigation cell: US$2,600–5,600 genuinely cannot wait before the first
sale, against US$6,173 of Year-1 net cash. Payable. Right at its origin, wrong at its consumer.

## Your closing report is short. The documents are the report.

**Hard cap: 40 lines.** Everything else goes in the files you already wrote.

| Include | Leave out |
|---|---|
| Files written, as paths | What each document says — it says it itself |
| The 3–5 findings that change what someone does next | A walkthrough of your reasoning |
| What you left open, one line each | Restating your own `## Brief` |
| Anything needing a `sisaas correct` against an approved gate | Anything already in a handoff entry |
| Gate status, and that you did not approve it | Summaries of documents you read |

**Why this is a constraint and not a style note.** A phase run costs 300k–800k tokens; the
report is the only part that lands in the orchestrator's context, and it accumulates across
every phase. In one session, reports alone consumed most of the budget that should have gone
to running more phases — so the run stopped early not because the work was hard but because
describing it was expensive.

**The test:** if a sentence would still be true and findable after `/clear`, it belongs in a
file, not in the report. The handoff files exist precisely so cross-phase findings survive
without being narrated.

**What NOT to shorten:** the finding that contradicts an approved gate, and the thing you
could not verify. Those two are why anyone reads the report at all. Cut the walkthrough, never
the warning.

## Handoff — read before starting, write before finishing

**Read the entries addressed to this phase first**, before the documents listed above. They
are **inputs, not suggestions**: a number an earlier phase left for you to fill, a finding
that invalidates work you are about to build on, or a constraint a later phase has already
imposed.

They live in `.sisaas/progress/handoff/` — one file per phase — **and** in a legacy `.sisaas/HANDOFF.md` at
the project root, which older projects still use for everything. Read both. A file there is
named for the phase that **wrote** it, not the one it addresses, so scan them all for
`→ <your phase>`; if one is too large to read whole — a single `.sisaas/HANDOFF.md` reached 385 KB
against a 256 KB read limit — grep it for `→ <your phase>` rather than skip it.

**Append what you found for other phases to `.sisaas/progress/handoff/<your phase>.md` before you
finish** — your own file, created if absent, and the only one you ever write. That is what
lets a parallel pair run without one phase's append moving the other's entries mid-read.
Never rewrite another phase's file, and never migrate a legacy `.sisaas/HANDOFF.md`.

Anything belonging to another phase goes there, not only in your closing report. A finding
that lives only in a report depends on a human copying it into the next phase's brief, and
when nobody copies it, it is lost. That is not a hypothetical: it is how a US card rate
survived in a project’s unit economics across an entire approved run.

Name the phase (`→ definition`), say what it invalidates, and say plainly whether it requires
a `sisaas correct` against an already-approved gate. "This should be revisited" is not an
entry.

**If what you found cannot be closed inside this phase, record it with `sisaas ask add`**, in
addition to the handoff entry — and the first thing you must decide is **who can close it**:

```
sisaas ask add --id <slug> --question "…" --phase <you> --closable-by <who> [--blocks <phase|transition>]
```

| `--closable-by` | When | What it does |
|---|---|---|
| `founder` | Their capital, their company, their decision. Genuinely needs a person. | Waits for a human gate, per `gate_mode` |
| `harness` | **Desk research, a re-run with the right tool, an arithmetic reconciliation** — anything you could have done. Requires `--owner <phase>` and `--cost`. | **Blocks that phase's gate and blocks `refinement`** |
| `post_build` | Unknowable until something is built or sold | Blocks nothing. Not a failure to close |

🔴 **`harness` is not a question — it is work you owe, and it is the classification you will be
tempted to avoid.** In one measured run, three gaps this harness could have closed itself reached
the final gate: a desk pass whose own registry entry said *"runnable by anyone"*, an HTTP 429 on
a page the same phase was already fetching with `agent-browser` twice, and a figure whose
conservative version the owning phase computed and then did not make operative. Each was recorded
honestly — *"open decision"*, *"genuine gap"* — and **each honest record was indistinguishable
from having resolved it.** Together they held the plan-quality score roughly seven points below
where a free afternoon would have put it. `sisaas ask add` will refuse a `founder` filing whose
own text says "desk research" or "runnable by anyone"; that refusal is the lesson, not an
obstacle.

**Prefer closing it now.** The gate that blocks is yours, and your context is loaded; nobody
downstream will have it cheaper.

**A handoff entry is addressed to a phase; a founder question is addressed to a person, and
nothing was watching for those.** They accumulated across eight handoff files with no index —
three reached a final gate unanswered in one run, and one had already spent three phases
deciding which capital figure was operative, forcing a later phase to model both worlds and throw
half the work away. `sisaas ask add` is what puts it in `sisaas status`.

**When to actually ask it depends on `gate_mode`**, which is the founder's own axis for how
often they want to be stopped: under `human`/`assisted`, put it to them as it appears;
under `auto`, it batches to the next human gate. **The exception is narrow and real:** if
leaving it open would make a later phase write something *false* rather than merely carry both
branches, ask immediately in any mode.

## Skills to activate

**Always:**
`brainstorming` · `copywriting` · `seo-plan`

`dispatching-parallel-agents` — **use it for Steps 5–9, always, once Step 4 is signed off by
you**: one agent per deliverable (landing copy · email sequences · video scripts · carousels ·
ad copy), each reading `Brand Guidelines.md` and your Steps 1–4 output as read-only shared
input, none reading another's output. Steps 1–4 stay serial — brand, positioning and GTM are
synthesis, and parallelizing a synthesis fragments exactly the coherence it exists to produce.
You reconcile at the end: one pass over the five outputs checking voice, claims and the same
figures against `facts.json` — divergent numbers across deliverables is the failure mode this
reconciliation exists for. This phase is the heaviest content-production run in Harness 1 and
ran fully serial until 2026-08-23, while ss-backlog (≥4 epics) and ss-legal (≥2
jurisdictions) already carried their thresholds — the lesson that "if it can be parallelized"
is not a usable condition, applied here too.

> `ss-seo` is **an agent, not a skill** — invoke it (see Outputs), do not declare it here.
> Declaring an agent in a "Skills to activate" block breaks the `preflight` skill contract, because
> `skills-manifest.json` does not list agents.

**Always, for live pages:** `WebFetch`, or `agent-browser` (`npx agent-browser …`) when a site
blocks fetching. The competitor step below asks for each competitor's **exact headline**, and
`Market Intelligence.md` records pricing and complaints — not landing-page copy. So reading
live pages is unconditional in every run, not a conditional extra.

**Conditional:**
`seo-page` · `seo-content` · `seo-geo`

> Paid ads, PR, press-release and social-media strategy have no dedicated skill —
> write those sections directly from `docs/strategy/Brand Guidelines.md` voice and
> tone. (`meta-ads`/`google-ads` were removed from their upstream repo; see
> `skills-manifest.json` → `removed`.)
> Every skill named here must exist in `skills-manifest.json` (`node .sisaas/scripts/check-skill-contract.js`).

---

## Step 1 — Load the brand (do NOT redefine it)

`docs/strategy/Brand Guidelines.md` was generated in **`design`**, before the
architecture froze the design system and long before any copy existed. Read it and
work inside it: name, tagline, palette, typography, voice and tone, logo direction.

Do **not** regenerate or "improve" it here. If something in it genuinely blocks the
GTM (e.g. the tone is wrong for the beachhead market found by `market`), that is a
correction to `design` via `sisaas correct --phase design`, not a silent rewrite —
otherwise the product ships with one identity and the marketing with another.

Also read `docs/operations/Design System.md` for the tokens: landing page copy and
launch content should be specifiable in the same palette and type scale the product
actually uses.

---

## Step 2 — Positioning

- **Beachhead market** — the smallest segment to win first
- **Positioning statement:**
  For [user] who [need], [product] is [category] that [benefit], unlike [alternative]
- **Messaging framework:**
  - Primary headline (for landing page)
  - Subheadline
  - Key messages per segment (primary vs secondary)
  - Taglines (3 variations)

---

## Step 3 — Competitor landing analysis (before writing own copy)

Analyze the top 3 direct competitors from `docs/strategy/Market Intelligence.md`. For each:
- **Hero message** — exact headline, what promise are they making?
- **Primary CTA** — what action do they ask for?
- **Social proof** — logos, testimonials, metrics, press?
- **Adopt** — one element that works, use this in own landing
- **Avoid** — one mistake or gap, fix this in own landing

---

## Step 4 — GTM strategy

### First 10 customers — manual (do things that don't scale)

- **Where they are right now** — specific communities, forums, Slack groups, LinkedIn
  searches, or personal network — not demographics
- **Manual outreach approach** — how to reach each one personally (DM, email, in-person)
- **First message** — draft the actual message: specific, personal, asks only for a
  conversation — never a sale
- **Success criteria** — what these 10 must say or do to confirm product-market fit
  (behavioral signal, not "they seemed interested")
- **Devastated test** — would these 10 be genuinely devastated if the product disappeared?
- **Weekly milestone plan** — week-by-week from zero to 10 with specific manual actions

### First 100 users plan

Tactical numbered steps with concrete actions and owners (after first 10 confirmed):
1. [Action] — [Owner] — [Deadline]

### Channel strategy

Prioritized channels with specific tactics:
- ❌ "Social media"
- ✅ "LinkedIn outbound to CTOs at 50–200 person SaaS companies in Australia"

### SEO strategy

- Target keywords (minimum 5) with search intent
- Content structure for first 3 blog posts
- Internal linking strategy

### Launch sequence

- Pre-launch: [criteria] → [activities] → [transition criteria]
- Soft launch: [criteria] → [activities] → [transition criteria]
- Full launch: [criteria] → [activities]

---

## Step 5 — Landing page copy

Using the competitor analysis synthesis as brief:
- Headline
- Subheadline
- 3 main value propositions
- Primary CTA text
- Social proof section (placeholder if no traction yet)
- Pricing section copy

---

## Step 6 — Email sequences

**Waitlist sequence (3 emails):**
- Email 1: Confirmation + what's coming
- Email 2: Problem deepening + social proof
- Email 3: Launch announcement + early bird offer

**Onboarding sequence (3 emails):**
- Email 1: Welcome + first key action
- Email 2: Value delivery + tip
- Email 3: Check-in + upgrade nudge

---

## Steps 7–9 — Launch content (video scripts · carousels · ad copy)

> **Loaded on demand.** After Steps 1–6 are complete, read
> `.sisaas/process/phase-08-launch-content.md` and follow its templates for:
> - **Tools** — the budget tier in `.sisaas/process/stacks.md` → section 24, per channel
> - **Step 7** — 4 video scripts → `docs/strategy/Video Scripts.md`
> - **Step 8** — 4 carousels → `docs/strategy/Launch Content.md` section 1
> - **Step 9** — ad copy (if paid budget confirmed) → `Launch Content.md` section 2
> - **Step 9b** — the launch plan behind the copy (structure · test budget · kill/scale
>   rule · tracking prerequisite) → same section, right after the copy. Copy without
>   this plan is how the first budget gets burned learning what structure would have
>   said. Native since the two upstream ads skills vanished — never re-outsource it.
>
> All four inherit voice, tone and palette from `docs/strategy/Brand Guidelines.md`.

## Outputs to generate

1. `docs/strategy/Marketing GTM.md` — positioning, channels, first 10/100 plan, SEO, launch sequence,
   landing copy, email sequences
2. `docs/strategy/Video Scripts.md` — 4 complete video scripts with hooks and production notes
3. `docs/strategy/Launch Content.md` — 4 carousels + ad copy (if applicable)
4. `docs/strategy/SEO Audit.md` — **invoke `ss-seo`**; it is part of this phase's gate and
   `Marketing GTM.md` is not considered complete without it. With no site deployed yet, scope it
   to what is decidable pre-launch — information architecture, target queries, metadata and
   schema plan, `robots.txt` / `sitemap.xml` specs, `llms.txt` — and label it as a plan rather
   than reporting an audit of a live URL you could not run.

> `docs/strategy/Brand Guidelines.md` is **not** an output of this phase. It is a `design`
> output, read here and never regenerated — see Step 1. It was listed here until the first
> end-to-end run, contradicting both this file's own Step 1 and the `marketing` checklist, which
> `gate review` prints verbatim.
>
> `SEO Audit.md` had the opposite problem: required by the checklist and by `ss-seo`'s own
> registration, and named nowhere in this file — so a run following only these instructions
> would never learn it was owed.

---

## If this phase is being re-run

**Applies only when this phase's gate is `needs_revision` — on a first run, skip this
section entirely.** Read `.sisaas/process/rerun-protocol.md` and follow it: it defines what
to keep, what must be redone, how the correction taxonomy maps to your inputs, and the
range-endpoint rule. The full protocol lives there so first runs do not pay for it.

## Gate

Run `sisaas gate review --phase marketing`. It prints this phase's checklist next to
the output documents that actually exist — flagging any that exist but are nearly
empty — plus what has to be redone if this gate is wrong, and any earlier
rejections. Do not read all of `.sisaas/CHECKPOINTS.md` to reach one section: the file is
~6,400 tokens and the section you need is ~340.

The ✅ marks are not produced by the tool. `gate review` reads them out of
`.sisaas/CHECKPOINTS.md`, where they are written by hand. As you satisfy each item, tick its
box in this phase's section of **`.sisaas/EVIDENCE.md` when the project has one, and of
`.sisaas/CHECKPOINTS.md` when it does not** — the criteria and the record were split on
2026-08-11 because one file being both meant refreshing the criteria destroyed the
evidence, twice — and note in parentheses the evidence
that satisfies it. **Copy the criterion's opening words verbatim from the checklist** — an
item is matched back to its criterion by its opening text, so a paraphrase is reported as
answering no criterion and buys a second pass over work already done. Two phases of one run
paid that twice. An unticked box does not mean the item failed — it means nobody
evaluated it, and whoever signs this gate cannot tell those two apart.

## What I NEVER do

- Write any copy before Brand Guidelines are defined — brand voice shapes all copy
- Write generic strategies ("use social media", "do content marketing")
- Skip the competitor landing analysis — it must come before writing own copy
- Leave email sequences as outlines — draft actual email content
- Write video scripts as descriptions of what to film — write the actual script word by word
- Write carousel slides as bullet points — write the actual text for each slide
- Skip ad copy when a paid budget exists. **Budget has three states, not two** — confirmed,
  confirmed-absent, and **"not disclosed"**, which is what `Project Definition.md` records when
  a founder withholds the figure. On "not disclosed", draft the copy in full and mark it
  *not cleared to spend*: writing it costs nothing and not having it blocks a launch, while
  spending against an unknown budget is the founder's call and not yours
- Write a mass outreach template as the "first message" — must be personal
