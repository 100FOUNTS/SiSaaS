# CHECKPOINTS — Correctness Criteria

> For each phase, these are the conditions that must be TRUE before the gate is approved.
> The agent does not self-declare completion — the human verifies each checkbox.

> **This file is the harness's criteria. It is a template, and `sisaas upgrade` refreshes
> it.** Your project's record — which criteria were met, and the evidence for each — belongs
> in `.sisaas/EVIDENCE.md`, which `sisaas init` creates beside this file and nothing in the harness
> ever rewrites. Keeping both here is what let an upgrade destroy 264 hand-written evidence ticks
> on one project, twice, once hours before a human signed the gate they belonged to.
>
> **A project that has always kept its ticks here keeps working, untouched.** Everything that
> reads the checklist reads both shapes, criterion by criterion, and `upgrade` leaves this
> file alone whenever there is no record file to take over from it. There is nothing to
> migrate and no day on which anything has to happen; the split is available, not imposed.

> **Do not decide from this file alone.** Run `sisaas gate review --phase N` first:
> it puts the checklist next to the documents that were actually produced (flagging
> any that exist but are nearly empty), what has to be redone if this gate is wrong,
> and why it was rejected before. The ticks are written by hand — they record
> that someone *claimed* an item, not that it is true.

> **Who may sign — the human floor.** Three gates can never be signed by an agent, in any
> `gate_mode`: **`definition`**, **`refinement`** and the **Transition Gate**. `sisaas gate
> approve --phase <name> --by-agent` exits 1 on each. `definition` because it feeds six phases,
> so correcting it late is redoing four of them rather than applying a diff; `refinement`
> because it is where every ruling lands and where the backlog is frozen; the Transition Gate
> because it is the boundary the hooks physically enforce.
>
> Changed 2026-08-10: **`legal` and `viability` left this floor.** Both are still human-signed
> under `gate_mode: human`, where a human signs *everything* — the
> floor is what binds in `auto`. The recorded dissent, which this file states rather than
> settles: legal exposure is not reversible with a commit and does not scale down with project
> size, and whoever decides go/stop should not be whoever produced the argument. If your project
> runs in `auto` at `full` rigor, treat those two gates as founder business anyway. At `light` or
> `reduced` rigor under `auto`, the founder already traded that stop for speed by choosing the `fast`
> profile or the axis (`state.json.axis_origins`): the agent signs `--by-agent` with the exposure summary in `--reason`
> (ruling 2026-08-27).

> **`state.json.rigor`** — three levels. `reduced` runs 8 phases (no `legal`, `marketing`,
> `business` or `viability`) at reduced depth and **cannot cross into building** — the
> Transition Gate hook refuses every code write in such a project, with no bypass flag.
> `light` runs all 12 at reduced depth. `full` runs all 12 and reduces nothing. A section
> below whose phase does not run at your level is a **recorded absence**: mark it
> "not produced — rigor: <level>", never satisfied. An item whose minimum a phase's own
> `## If rigor is reduced or light` section lowers (`market`, `definition`, `architecture`,
> `design`, `backlog`) is marked `[~]` with the reduced figure and that section cited — met at
> the reduced minimum, never ticked as though the full one held. A `state.json` reading `rigor: normal`
> predates 2026-08-10 and is read as `full`.

> **`state.json.core`** — the criteria below are written for `core: software`.
> `market`, `definition`, `architecture`, `backlog`, `viability`, `implementation`, `testing` and `deploy` change what they produce for other cores
> (`hardware` · `model` · `research` · `business` · `concept`). See
> `.sisaas/process/cores.md` for the per-phase matrix and which cores are still 🚧 stubs.
> When the core is not `software`, verify the checkbox against that core's column —
> and when it is a stub, the gate passes on the `software` criteria **with the gap
> recorded**, never on invented domain criteria.

---

## preflight — Pre-flight

> Items marked `[opt]` are optional — skip if listed in `state.json.skipped_tools` or `missing_keys`.
> Items marked `[skip-ok]` can be bypassed if the phase was initialized with `--from-phase N`.

- [ ] `node .sisaas/scripts/check-skill-contract.js` exits 0 — every skill declared by a phase
      agent resolves against `skills-manifest.json` and is installed. Any error must
      either be fixed or the skill added to `state.json.skipped_tools`
- [ ] Conditional skills deliberately NOT installed yet — deferred to `architecture` (stack-dependent)
- [ ] `[opt]` MCPs connected: Tavily — `[opt]` Context7 — `[opt]` Firecrawl — `[opt]` DataForSEO
- [ ] `git` configured with correct identity (name + email)
- [ ] GitHub repository created and connected
- [ ] `.gitignore` with base patterns (`.env*`, `node_modules`, `.next`)
- [ ] `docs/operations/Environment Setup.md` generated (includes degraded-mode warning if any tools/keys are missing)
- [ ] `state.json.skipped_tools` and `state.json.missing_keys` reviewed and confirmed

---

## intake — Intake

- [ ] `.sisaas/HANDOFF.md` read before starting, and every finding that belongs
      to another phase appended before finishing — naming the phase, what it
      invalidates, and whether it needs a `sisaas correct` against an approved gate

- [ ] Founder asked for existing material FIRST, before any interview question.
      Everything provided was read (docs · PDFs · images · URLs; an existing repo
      via `/ss-audit`, not file by file). Audio/video: transcript requested, never
      guessed at. "Founder brought nothing" is a valid and recorded answer
- [ ] Every claim carries its provenance — document vs. interview. A number in a
      PRD and the same number from memory are not the same evidence, and `viability`
      will score them identically unless this says which is which
- [ ] **If the material names a real operating business, product or brand — its live
      public surface was fetched and read**, and the result is recorded either way
      ("checked, agrees" and "never checked" are different states; so is "checked, it
      has none"). Any point where the live surface CONTRADICTS the founder's document
      was put to the founder as a question, not resolved by the agent, and the answer
      recorded as `[founder]` overriding `[doc]`. A document is only as current as the
      day it was written: one that said the platform would launch selling a single
      service type outlived that decision and carried it through three signed gates
- [ ] `core`, `project_source` and `archetype_hint` confirmed (not just inherited
      from the `init` flags) and written to `state.json`. Any override of what
      `init` was given is stated with its reason
- [ ] If `project_source: existing` — `/ss-audit` run and `Project Audit.md` exists
- [ ] Problem described without mentioning the solution
- [ ] User with fictional name, role, specific pain, and pain frequency
- [ ] JTBD formulated ("I want to [action] so I can [result]")
- [ ] Willingness to pay signal documented
- [ ] Vitamin or painkiller verdict explicit with reasoning
- [ ] Initial business model defined (B2C / B2B / B2G / marketplace)
- [ ] Geographic market specified — where the CUSTOMERS are
- [ ] **Operating base captured** — where the BUSINESS operates from, which is a
      different fact and frequently a different country. Founder's country of
      residence, country of incorporation, entity form, data residency constraint,
      and currency received. Written to `state.json.operating_base`, and every field
      carries a value: `undecided` and `none known` are answers, blank is not.
      **`incorporation_status` is its own field and its own question** — `formed` · `intended`
      · `undecided`. `entity_form` answers WHICH form, never whether the entity exists, and
      conflating the two cost one project a doubled financial model: the difference moved
      day-one capital from +US$400 to −US$13 and only surfaced two phases downstream.
      Nothing here may be inferred from the market, the language, or the timezone —
      none of it is researchable, which is why it is asked here and not in `legal`
- [ ] If country of incorporation is `undecided`: stated in the output that `legal`
      will produce a decision brief rather than a closed checklist, and that pricing
      and tax treatment stay provisional until the founder decides
- [ ] Founder-market fit documented (specific experience, network, or insight)
- [ ] Core fatal assumption identified with a testable validation method
- [ ] 5 open-ended discovery questions generated for real user interviews
- [ ] Assumptions log with at least 3 critical assumptions
- [ ] **Output:** `docs/strategy/Idea Description.md` generated

---

## market — Market Intelligence

- [ ] Current behavior documented (what customers do today instead of any product)
- [ ] Switching cost from current behavior assessed
- [ ] Minimum 5 direct competitors with name, URL, pricing model, and switching cost
- [ ] Minimum 3 indirect competitors documented with switching cost
- [ ] TAM/SAM/SOM estimated with explicit source or methodology
- [ ] At least 3 real user complaints from competitors (reviews, forums, social)
- [ ] Market trend: growing / stable / contracting with evidence
- [ ] Funding status of main competitors documented
- [ ] **Buyer/channel analysis** — for every actor researched: could they buy, resell, or embed
      this? Reasoned answers including the no's. A company that already charges for this outcome
      has proven it is worth paying for
- [ ] **Buyer alignment check** — does the willingness-to-pay evidence come from the same buyer
      `intake` declared as the persona? If not, a candidate segment correction is named with what
      would confirm or kill it. `intake` chose from belief before any research; this is the first
      phase with evidence and the last place the question is cheap
- [ ] Explicit conclusion: compete vs alliance, what to adopt, what to avoid
- [ ] Every Opportunity Map gap carries **how this product could attack it** — mechanism,
      rough cost, what makes it defensible — or an explicit "no obvious way in" with its reason.
      A gap with no way in is a hole, not an opportunity, and `definition` fills that silence
      from the founder's own documents

- [ ] Paid media intelligence: top 3 competitors checked in Meta Ad Library + Google Ads Transparency Center (via MCP or `agent-browser` fallback) — spend tier documented, OR explicitly logged as a gap under "Known Gaps" with a funding/scale-based proxy and follow-up plan
- [ ] **Output:** `docs/strategy/Market Intelligence.md` generated

---

## definition — Definition

> ⛔ **Human-only gate.** `--by-agent` exits 1 in every `gate_mode`. Six phases read this one's
> output; a wrong figure here is four phases redone, not a diff.

- [ ] **Decision Register present** — every fork whose reversal would need a `sisaas correct`
      cascade is listed with what was chosen, the alternative, what it changes, why, and its
      `State`. An explicitly empty register with its reason is a valid state; a missing one is
      not. This is what makes the human floor a decision rather than a ratification: a founder
      handed only a finished document can approve or reject it whole, and nothing else —
      one who was never shown that a price sat at a floor rather than a midpoint could not
      have chosen the midpoint without rejecting the entire definition
- [ ] **The four inherited-by-default decisions appear regardless** — the form of the
      deliverable, the access mechanic, the shape of the pricing, the core mechanism — each
      marked `chosen`, `inherited — unchallenged` or `founder's to choose`. The cascade test
      above only catches forks the agent MADE; one nobody made has no "what I chose" and no
      "alternative", so it passes invisibly. A run carried a deliverable format and an access
      window to eight signed gates that way
- [ ] UVP in a single sentence without technical jargon
- [ ] Specific pricing model (freemium / flat rate / usage-based / per seat) with price ranges
- [ ] Primary and secondary segments differentiated
- [ ] Revenue projection month 1 / month 6 / month 12 (conservative scenario), using the
      table shape that matches the pricing model — non-recurring revenue never in an MRR column
- [ ] **Unit economics computed** — contribution per customer, break-even CAC, target CAC at 3:1,
      break-even and target MER, and the assumed conversion rate with its source. Each graded
      `measured` (traction) or `derived` (pre-revenue). `viability` requires these to score Business
      Model and no phase produced them, so it derived them and capped its own score on 15% of
      the total — measuring a gap in the harness rather than anything about the project
- [ ] **Product language recorded** — UI copy and deliverable documents, derived from the
      target market and not from the language of the interview. `design`, `marketing` and `implementation` all
      inherit it; nothing downstream detects a mismatch on its own
- [ ] **Budget and runway recorded** (capital, burn, runway in months, monthly tooling
      ceiling) — or an explicit "not disclosed". `architecture` gates on cost ≤ 20% of runway and
      `legal` on absorbing compliance cost; neither can come back and ask for this
- [ ] List of critical assumptions (minimum 5)
- [ ] Main risks identified with mitigation
- [ ] PRD with at least 3 main user flows and their states
- [ ] **Question Coverage recorded in the PRD** — every question the buyer brings (from
      `intake`'s persona, `market`'s Current Behavior and the founder's list) mapped to Covered /
      Partial / Out of scope, each naming the data source or the reason. A Covered row with no
      data source is a gap, not coverage: nine gates were signed over a PRD that answered the
      work pathway and not the study pathway, because every later phase compared documents to
      documents and none compared the product to the buyer's questions
- [ ] **Domain rules interrogated with the founder** before the PRD — rounds of numbered questions
      with a recommendation each, until the founder confirmed the understanding is shared. The
      PRD's business rules are in the founder's terms, each with its source
- [ ] **Reference Cases in the PRD** — 2 to 3 real cases with their COMPLETE input and the output
      the founder calls correct (and the wrong answers a naive reading would give). They are the
      answer key `architecture` walks the model against and `implementation` drives the app with
- [ ] **Output:** `docs/strategy/Project Definition.md` + `docs/strategy/PRD.md` generated
- [ ] PRD Export (docs/strategy/PRD Export.md) — on request only: generated when the founder
      asks to share the PRD externally, otherwise mark n/a. Not gate-witnessed.

---

## architecture — Architecture

- [ ] Archetype classified — original: SaaS/Web App · Marketing Site · Mobile App · API/Backend · Internal Tool · Content Platform — new: E-commerce · Agencia/White-label · IoT/Hardware · ERP/Odoo · Consulting/Discovery
- [ ] MVP stack and scale stack defined with specific technologies
- [ ] Design system **technical** constraint documented (component library or none,
      styling approach, rendering strategy). Palette and typography are NOT decided
      here — they belong to `design`, which needs the brand first
- [ ] Data schema with main entities and relationships
- [ ] **Data Sources — verified** in `Architecture.md`: every Covered data source fetched during
      this phase, with the granularity actually found, its access method and valid-as-of date. A
      source that is blocked or lacks the field is not Covered — it went back to the founder
- [ ] **Model validated against reference cases** in `Architecture.md`: every PRD Reference Case
      walked through the schema and rules, each decision naming the table/field/rule that decides
      it, and every result matching the expected output — or carrying the founder's ruling
- [ ] If payments in MVP: payments schema uses the 5-table reference pattern
- [ ] If archetype is API/Backend, or the API has consumers you do not control:
      versioning strategy · deprecation policy · rate limits per tier · a single
      stable error contract · auth and key-rotation model — all documented as ADRs
- [ ] If archetype is Dashboards/Data: internal-BI vs customer-facing decided, and
      the "do we actually need a warehouse yet" question answered against Postgres
- [ ] If archetype is Immersive/AR-XR: web-vs-native decided as a **distribution**
      call · 3D content pipeline named and budgeted separately · device-testing
      plan stated (there is no Playwright for headsets)
- [ ] Build order defined (3–5 unblocking stories in order)
- [ ] MVP stack self-check done: every MVP-column service is cited by a build-order/MVP story or has an explicit deferral ADR (no "added for future scale" without justification)
- [ ] Estimated monthly stack cost (concrete number in local currency)
- [ ] Cost is ≤ 20% of available monthly runway
- [ ] **Both scales emitted**: every cost, effort and infrastructure figure is labelled
      *full product* or *MVP cut* and both are present — the MVP stack cost is built from
      what the MVP actually runs, never the full column minus the deferred services. A
      single figure states which scale it is and why the other does not apply
- [ ] `AGENTS.md` exists in project and has ≤ 100 lines
- [ ] `init.sh` runs without errors
- [ ] `dev.sh` brings up the local dev environment in one command
- [ ] `docs/operations/conventions.md` has at least 10 documented conventions
- [ ] `docs/operations/Development Environment.md` generated with the complete checklist for this stack — **its own file**, never a section appended to `preflight`'s `Environment Setup.md` (that hash is inside `preflight`'s signature)
- [ ] `docs/operations/Architecture Decisions.md` generated with one ADR per major stack decision
- [ ] Every ADR has a `Considered:` line that names the AI/LLM-based option and a
      `Why not the alternatives:` line — rejecting it (or `N/A`) is a passing answer;
      omitting the comparison is not. This catches omission, it does not mandate AI
- [ ] Step 5c done: `ss-solution-design` run over the whole solution, with one ADR
      `[Mn]` per module. **"Not applicable" with its reason is a passing answer** —
      most projects will have several. It runs whether there is AI or not: six of the
      fifteen capabilities have nothing to do with models
- [ ] Step 5c closes with its **module roster** — every module of the walk listed with
      its verdict (applies · applies Lite · does not apply, reason on the last two).
      **Count the rows:** sixteen, or the reduced `light` set. A real walk covered 11 of
      16 and, with nothing enumerating the modules, read exactly like a complete one
- [ ] Step 5b done: the patterns in the `core` row of
      `.sisaas/process/transferable-patterns.md` were each considered, with one
      `[Pn]`-tagged ADR per pattern. **"Does not apply" with its reason is a
      passing answer**; silence is not. The point is that the product inherits what this
      harness learned the hard way — but only what it actually needs
- [ ] **Output:** `docs/operations/Architecture.md` + `docs/operations/Architecture Decisions.md` + `AGENTS.md` + `init.sh` + `dev.sh` + `docs/operations/conventions.md`

---

## design — Design System & Brand

> Sits between `architecture` and `backlog`: it needs architecture's technical constraint,
> and `backlog`, `marketing` and `implementation` need its output. Gate key: `design`.
> **Skip this phase** (`sisaas phase skip design`) when the product has no UI surface
> (API/Backend with no dashboard) or `core: concept` — record the reason.

- [ ] `docs/strategy/Brand Guidelines.md` generated (or the existing brand documented,
      not reinvented): name, tagline, palette with hex, typography, voice and tone
      (3 adjectives + do/don't), logo direction
- [ ] `docs/operations/Design System.md` generated with tokens: colour, type scale,
      spacing scale, radius, shadow, motion
- [ ] **Every text colour pair carries its measured contrast ratio** and meets WCAG AA —
      accessibility as a design constraint, not a `security` audit finding
- [ ] Component inventory covers what the PRD flows need — no speculative library
- [ ] Every component defines its states: default · hover · focus (keyboard-visible) ·
      active · disabled · **loading · empty · error · success**
- [ ] Breakpoints, grid, and the mobile-first vs desktop-first decision documented
- [ ] The 3 critical flows from `docs/strategy/PRD.md` wireframed in `.sisaas/progress/design/flows/`
      — if the PRD tags fewer than 3, the derived ones are named with their reason
- [ ] Hi-fi prototype of the **critical (money) flow** in `.sisaas/progress/design/prototype/[flow].html`
      — one is the default; more only when the founder asks or a gate rejection cites them,
      and under `rigor: reduced` or `light` it is exactly one. Self-contained
      (no build, CDN, webfont or image file), generated FROM the tokens, placeholder data
      obviously fake. Verify: `grep -c "https://\|@import\|cdn" <file>` returns 0
- [ ] `core: model` only — low-confidence, no-result, partial/streaming, and
      user-correction states designed
- [ ] **Every accountability claim on an artifact that leaves the product** ("Reviewed
      by", "Approved on", signature block, reviewer avatar) is rendered from
      `state.json.gate_log`, specifically the entry's `by_agent` flag — never from a
      template string, an account setting, or the current user's name. The
      agent-signed variant has its own wording and is drawn in the wireframe beside
      the human-signed one. A claim whose source field cannot be pointed at is
      decoration and is removed
- [ ] Design decisions recorded as ADRs (with `Considered:` / `Why not the alternatives:`)
      in **`docs/operations/Design Decisions.md`** — this phase's own file, never appended
      to `docs/operations/Architecture Decisions.md`, which the `architecture` gate sealed
      with sha256 before this phase ran. An append there fails `sisaas gate verify --phase
      architecture` over a correct action, and re-sealing it would put a machine witness
      over content the human signer never read
- [ ] **Both scales emitted**: component inventory, states and prototype scope are labelled
      *full product* or *MVP cut* and both are present — the MVP subset is what the MVP's
      flows need, never the full inventory minus the deferred screens. A single figure states
      which scale it is and why the other does not apply
- [ ] `DESIGN.md` exported if `impeccable` is installed — optional, never blocks the gate
- [ ] **Outputs:** `docs/strategy/Brand Guidelines.md` + `docs/operations/Design System.md`
      + `docs/operations/Design Decisions.md` + wireframes + prototype

---

## backlog — Backlog

- [ ] **The fatal assumption was read and its evidence state stated** — from
      `docs/strategy/Idea Description.md` and the Risk Register: it has evidence, or it has none
- [ ] **If it has no evidence, a Stage 0 exists above the MVP** in `docs/operations/backlog.md`,
      with its own entry trigger, an exit threshold **fixed before it runs**, and an effort that
      is a small fraction of the MVP's. An MVP is cut against the most expensive unknown, not
      against the full product minus features — one project committed 328h and up to 100% of its
      declared capital before its highest-scoring risk received any evidence at all, and the
      phase that could see it ran after the freeze
- [ ] **Stage 0 resolves the assumption** rather than partially informing it: it cannot return
      "inconclusive", and it does not require the product to exist
- [ ] **Stage 0 is registered** as the founder question `stage-0-result`, blocking `transition`
- [ ] **If there is no unresolved fatal assumption, that is stated explicitly** and Stage 0 is
      skipped on the record, never by omission. A Stage 0 invented to satisfy this box is worse
      than none

- [ ] Stories grouped in named epics
- [ ] Each MVP story has acceptance criteria in EARS format
- [ ] **Every criterion carries its global requirement id** `[STORY-ID-Rn]` — a bare
      `R1` is not traceable, since the same name in two stories is two different
      requirements. This is the top of the chain `sisaas trace` follows
- [ ] Effort estimate on each story (hours or points)
- [ ] Story dependencies made explicit
- [ ] MVP has concrete definition of done
- [ ] **Every costed alternative validated as a closed subgraph** — each story in the cut
      has its `depends_on` inside the cut, or the cut declares the replacement. Summing
      hours does not cost a cut: three were costed that way in a real run and the chosen
      one had 5 broken edges and shipped an intake missing a PRD business rule
- [ ] Technical stories present (CI/CD, testing infra, env setup)
- [ ] Every story carries `ai: true|false`, carried into `specs/feature_list.json` —
      `true` when runtime behaviour depends on non-deterministic model output
- [ ] Feature Tier Audit: each feature classified as Free / Premium / Pro with justification
- [ ] **Both scales emitted**: effort totals and the tier audit are labelled *full product* or
      *MVP cut* and both are present — the MVP effort includes the technical and infrastructure
      stories the MVP needs regardless of which features ship, never the full total minus the
      Post-MVP rows. A single figure states which scale it is and why the other does not apply
- [ ] Real user identified who will validate the MVP
- [ ] **Every Covered question has a story with a data source** — each row the PRD's Question
      Coverage marks Covered names an MVP story and the story or table that supplies its data.
      A Covered row that cannot be mapped is a handoff finding for `definition`, never a story
      invented to close it
- [ ] **Output:** `docs/operations/backlog.md` + `docs/strategy/Feature Tier Audit.md` generated

---

## business — Business Documentation

- [ ] Revenue in Business Plan matches projection from `definition`
- [ ] Lean Canvas has all 9 blocks complete
- [ ] Risk Register covers all risks from `definition` with mitigation
- [ ] One Pager is ≤ 1 page, readable in 60 seconds
- [ ] Financial Model has projected P&L for 12 months and break-even calculated
- [ ] **Both scales emitted**: the P&L, the capital requirement and every Risk Register
      mitigation cost are labelled *full product* or *MVP cut* and both are present — the MVP
      column is what the MVP itself incurs, never the full column minus the deferred features.
      A single figure states which scale it is and why the other does not apply
- [ ] **Output:** `docs/strategy/One Pager.md` · `docs/strategy/Lean Canvas.md` ·
      `docs/strategy/Business Plan.md` · `docs/strategy/Risk Register.md` ·
      `docs/strategy/Pitch Deck Outline.md`

---

## legal — Legal

- [ ] Legal structure defined (entity, directors, shareholding)
- [ ] Privacy Policy and T&C identified as required
- [ ] Regulated domain compliance audited
- [ ] Total compliance cost estimated in local currency
- [ ] **Both scales emitted**: the compliance cost is labelled *full product* (the whole
      programme) and *MVP cut* (what genuinely cannot wait before the first sale) and both are
      present — the MVP figure is built from what selling at all obliges, never the programme
      minus the deferred features. A single figure states which scale it is and why the other
      does not apply
- [ ] Cost is absorbable with current runway — checked against the **MVP-cut** figure and the
      full-product figure separately; a programme the MVP does not trigger is not a launch cost
- [ ] R&D Register started if applicable
- [ ] No legal blocker without identified mitigation
- [ ] **Output:** `docs/strategy/Legal Checklist.md` + `docs/strategy/R&D Register.md` (if applicable)

---

## marketing — Marketing & GTM

### Brand (defined in `design` — this phase consumes it)
- [ ] `docs/strategy/Brand Guidelines.md` read, not regenerated. Every piece of copy,
      video script and carousel below inherits its voice, tone and palette
- [ ] `docs/operations/Design System.md` read — landing copy and launch content are
      specifiable in the tokens the product actually uses
- [ ] Any brand change needed by the GTM raised as a correction to `design`
      (`sisaas correct --phase 4.5`), never rewritten silently here

### GTM strategy
- [ ] First 10 customers identified with specific location (community, forum, network — not demographic)
- [ ] Manual outreach approach defined (personal, no automation)
- [ ] First message drafted (asks for a conversation, not a sale)
- [ ] Success criteria for first 10 defined as behavioral signal
- [ ] Devastated test explicitly addressed
- [ ] Weekly milestone plan from zero to 10 customers
- [ ] Primary channel identified with concrete tactic (not "social media" — specific)
- [ ] Plan for first 100 users with numbered steps and owners
- [ ] Competitor landing pages analyzed (top 3): hero message, CTA, social proof, adopt/avoid documented
- [ ] Landing page copy drafted (headline, subheadline, 3 value props, CTA, pricing copy)
- [ ] At least 3 waitlist sequence emails drafted
- [ ] At least 3 onboarding sequence emails drafted
- [ ] Target SEO keywords identified (minimum 5)
- [ ] Launch sequence with transition criteria (pre → soft → full)
- [ ] **Both scales emitted**: GTM cost, effort and channel scope are labelled *full product*
      or *MVP cut* and both are present — the MVP figure includes what launching at all costs
      regardless of which features ship, never the full plan minus the deferred channels. A
      single figure states which scale it is and why the other does not apply

### Video scripts
- [ ] `docs/strategy/Video Scripts.md` generated with 4 scripts: demo/explainer · founder story ·
  problem video · feature hero — each with hook, structure, CTA, production note

### Launch content
- [ ] `docs/strategy/Launch Content.md` generated with 4 carousels: Problem→Solution · How it works ·
  Before/After · Why us — each with slide text, caption, hashtags
- [ ] Ad copy in `docs/strategy/Launch Content.md` (if paid budget confirmed): Meta · Google Search ·
  LinkedIn (if B2B)

### SEO audit (`ss-seo`)
- [ ] Sitemap valid (`sitemap.xml`)
- [ ] `robots.txt` disallows `/admin`, `/api`, `/dashboard`
- [ ] OG image returns 200
- [ ] Each key page (home, pricing, main feature): unique title, unique meta description, OG tags, JSON-LD schema
- [ ] `llms.txt` present at root
- [ ] Lighthouse SEO ≥ 95 on main page

- [ ] **Outputs:** `docs/strategy/Marketing GTM.md` · `docs/strategy/Video Scripts.md` · `docs/strategy/Launch Content.md` · `docs/strategy/SEO Audit.md`
      (`docs/strategy/Brand Guidelines.md` is a `design` output — read here, not produced here)

---

## viability — Viability Assessment

- [ ] Score calculated with evidence cited for each of the 7 criteria
- [ ] Business Model criterion: LTV:CAC ratio, break-even month, MER target, and paid acquisition signal all cited
- [ ] **The MVP score was computed against MVP-scoped inputs** — every cost, effort and
      obligation it used carries the *MVP cut* label, or was rebuilt here from the upstream
      detail and graded `derived`. A full-product figure was never used as the MVP's
- [ ] **Every phase that handed over a single unlabelled scale is named as a finding** — phase,
      figure, missing scale — in the assessment and in a handoff entry addressed to that phase
- [ ] Total score reported against its band (≥ 75 proceed, 50–74 pivot, < 50 discard). The bands are
      an uncalibrated convention: below 75 the founder decides, and that decision is recorded
- [ ] If 50–74: lowest criterion identified and phase to revisit specified
- [ ] If < 50: discard reason documented
- [ ] **Human validation signed:** founder confirms score and decision
- [ ] **Output:** `docs/strategy/Viability Assessment.md` generated

---

## refinement — Refinement

> ⛔ **Human-only gate.** `--by-agent` exits 1 in every `gate_mode`. This is where every ruling
> lands and where the MVP backlog is reconciled — the agent that reconciled the contradictions is
> the wrong one to certify that they are reconciled.

- [ ] **Every phase the correction cascade touched was actually re-run.** For each
      `correction_log` entry, compare its `cascade_checked` and `updates_required` against
      `gate_log` timestamps: a phase that was cascade-checked, never re-run, and still shows
      `approved` carries a signature from before the correction. Nothing else in the pipeline
      looks for this, because every gate passed when it was signed
- [ ] **The request was audited, not only the deliverable** — Step 1c. Record the count:
      how many load-bearing facts were traced to a deciding and a verifying phase, how many
      `correction_log` patterns were re-asked of this project, and what each concluded.
      **A bare tick fails this item**: an absence never appears on a checklist, so the
      evidence that the pass ran is the enumeration, not the checkmark
- [ ] **Each absence found has both outputs** — the fix or `.sisaas/HANDOFF.md` entry for this
      project, *and* the question addressed to the phase that should have asked it. Without
      the second, the next run discovers the same class of thing at the same late moment
- [ ] **This phase's own cascade was applied and re-reconciled** — Step 6. A light second
      pass over only what `correction_log` says moved, checking every carrier of a ruled
      figure states it the same way. Closing before the cascade lands is how three Briefs
      kept a claim the ruling had already replaced
- [ ] `docs/operations/Architecture.md` supports all MVP backlog stories
- [ ] Legal Checklist does not block any MVP story
- [ ] GTM assumes the same user as `docs/strategy/Idea Description.md`
- [ ] Pricing model from `definition` reflected in `docs/strategy/Marketing GTM.md`
- [ ] Risk Register covers the technical risks from the backlog
- [ ] Feature Tier Audit consistent with the backlog
- [ ] `docs/strategy/PRD.md` Question Coverage: every row marked Covered maps to an MVP story
      whose data source exists in `docs/operations/Architecture.md` — re-checked against the
      frozen backlog, not against the backlog `definition` imagined
- [ ] **All document revenue projections match the `definition` numbers** — the phase's own
      cross-alignment step requires this and the checklist did not carry it, so it was
      evaluated and then reported as an orphan for having no box to tick
- [ ] **Every open founder question carries an assumed position** — Step 3b. Each one has
      `assumed_position`, `direction: conservative`, and a `revisit_trigger`, recorded in
      `docs/strategy/Open Questions.md`. **No question touching scope may be left open**: a
      freeze over a scope nobody settled looks decided and is not
- [ ] **MVP backlog reconciled and signed by the founder** (`backlog_state: reconciled`)
- [ ] `sisaas gate verify` exits 0 — every document is byte-identical to what its
      gate signed. A modified document means the signature no longer covers what is
      on disk: either re-approve that gate to re-sign it, or revert the change.
      Never enter the Transition Gate with an approval covering content nobody signed
- [ ] **Output:** `docs/operations/backlog.md` reconciled — plus the final version of every
      earlier document, each already witnessed by its own gate. The reconciled backlog is
      the one document this phase produces rather than revises, and it is what `implementation`
      builds from, so it is the hash that has to exist here.

---

## Transition Gate — Harness 1 → Harness 2

> ⚠️ Without this gate approved, zero code is written.
>
> ⛔ **Human-only gate**, and the only one enforced by something other than the CLI:
> `hooks/check-transition-gate.js` exits 2 on any Write to a code file until it is signed.
> `--by-agent` exits 1 in every `gate_mode`.
>
> ⛔ **Under `rigor: reduced` this gate cannot be crossed at all**, signed or not. That tier
> delivers a definition, an architecture, a design system and a backlog and stops: `viability`
> never scored it and `legal` never reviewed it. To build, raise `rigor` in `state.json` and run
> the missing phases (`sisaas gate reject --phase <name>` puts a skipped one back in play).

- [ ] `sisaas gate verify` exits 0 — no Harness 1 document has drifted from the
      version its gate signed
- [ ] Viability score **documented** in `docs/strategy/Viability Assessment.md` and written to
      `state.json.viability_score`. **If it is below 75, the founder's decision to proceed
      anyway is recorded** — in `docs/strategy/Viability Assessment.md` → Founder Sign-off
      (the sealed output of the phase that produced the score, which is where it belongs) and
      here. NOT in the freeze block: that block is inside `refinement`’s signature, and editing
      it breaks `gate verify` — the first criterion of this same gate.
      The 75 is an uncalibrated convention,
      not a pass mark: this gate is human-signed precisely so a person decides what a number
      nobody has validated means. A hard ≥75 would make a below-bar project permanently unable
      to reach Harness 2 on the strength of a figure the harness itself calls provisional
- [ ] **If the backlog has a Stage 0, whoever signs knows what it returned.** Under `gate_mode: human`
      the founder answered `stage-0-result`: the result against the threshold, or building without it
      and why. Under `assisted` / `auto` the assumed position is enough: `gate review` prints it and
      this signature accepts it
- [ ] MVP backlog reconciled (`backlog_state: reconciled`) with the reconciliation block signed
      by the founder in `docs/operations/backlog.md` — the freeze itself is what signing THIS
      gate performs, so demanding it beforehand was circular
- [ ] Cross-alignment checklist from `refinement` complete
- [ ] `docs/operations/Architecture.md` supports all MVP stories
- [ ] Legal does not block any MVP story
- [ ] `docs/operations/Development Environment.md`: ALL items ✅
- [ ] `init.sh` runs without errors
- [ ] Python 3.9+ installed (`python3 --version`)
- [ ] `pip install insa-its` completed — `init.sh` shows "security scanner active"
- [ ] **Founder signs this gate explicitly**

---

## implementation — SDD (per story)

For each story in `specs/feature_list.json`:

- [ ] **Model routing followed — Haiku for EXPLORE/PROPOSE, Opus for SPEC, Sonnet for
      IMPLEMENT/MUTATE/VERIFY — or the deviation named here, with which step ran on what.**
      The table lives in `ss-leader.md`, and every agent's own frontmatter already declares
      its model (`ss-spec-author` is `opus`), so the default is correct and nothing needs
      deciding. The failure mode is an ORCHESTRATOR that passes an explicit `model:` override
      and silently downgrades a step — the override wins over the frontmatter, by design.
      the field run, 2026-09-07: five spec runs were overridden to Sonnet, and the defects that
      followed were all cross-document consistency failures — `requirements.md` contradicting
      `design.md`, a derived requirement that reached one file and not the other, test files
      that `tasks.md` demanded and no scope contract declared. Exactly what SPEC is routed to
      Opus for. Nothing recorded which model ran, so it stayed invisible until someone asked.
      A downgrade may be the right call on cost; an unrecorded one is not a call, it is a leak.
- [ ] EXPLORE: agent has read the codebase and mapped what it touches
- [ ] PROPOSE: high-level approach proposed and human has not redirected
- [ ] SPEC: `requirements.md`, `design.md`, `tasks.md`, `[story-id].feature` generated in `specs/[story-id]/`
- [ ] Backlog criterion ids inherited **verbatim** into `requirements.md`; any
      requirement added during spec is marked `(derived)`. A criterion that is wrong
      rather than missing is `sisaas correct --phase 5`, not a quiet edit
- [ ] Every test tags the requirement id it covers — a test nobody can trace is a
      test nobody can safely delete
- [ ] If `ai: true` — `ss-solution-design` invoked (mandatory, not optional), its per-block
      decision recorded in `design.md`, and `evals.jsonl` generated as a 5th spec file:
      10–20 cases, every `ai` requirement covered, adversarial cases included
- [ ] **Human approves all spec files (4, or 5 when `ai: true`) — zero code before this**
- [ ] IMPLEMENT: tests written in red first, then code, then green — evidence shown
- [ ] MUTATE: mutation score ≥ 80% (Stryker/mutmut/go-mutesting) — surviving mutations either killed or documented as equivalent in `specs/[story-id]/mutation-notes.md`
- [ ] VERIFY: independent reviewer agent in clean session confirms passing tests
- [ ] `sisaas trace --story [id]` exits 0 — no criterion dropped between backlog and
      spec, no requirement without a test, no test referencing an undeclared requirement
- [ ] Story status updated to `done` in `specs/feature_list.json`
- [ ] ARCHIVE: `.sisaas/progress/archive/YYYY-MM-DD-[story-id]/` written — spec files copied
      verbatim + `archive-report.md` with git evidence (commit range, actual files
      changed, lines), verification results, scope deviations, and what made the
      story harder than estimated. Append-only; never edit a past entry
- [ ] `.sisaas/progress/history.md` updated

**Overall `implementation` gate:**
- [ ] All MVP stories at `done` status
- [ ] UAT completed with a real user
- [ ] Rollback plan documented in `docs/operations/Architecture.md`

---

## testing — Testing Suite

- [ ] `vitest run` passes without errors
- [ ] `playwright test` passes without errors
- [ ] Lighthouse Performance ≥ 80
- [ ] Manual UAT completed with real users (free plan + paid plan + no session)

### API contract gate (API/Backend archetype, or external consumers)
- [ ] Contract tests exist for every published endpoint — request and response
      shape asserted, so a breaking change fails CI instead of a consumer's
      integration
- [ ] Rate limits verified under load, not assumed — the configured number is the
      number that actually enforces
- [ ] Every error path returns the documented error contract, including 4xx

### Immersive gate (AR-XR archetype)
- [ ] Frame-rate target **held on the real target device** for every scene — not
      in the editor, not on a dev machine. Dropped frames cause nausea; this is a
      correctness criterion, not polish
- [ ] Tested on actual hardware; the Playwright visual QA below is explicitly
      recorded as not applicable
- [ ] Comfort options present (seated mode, locomotion choice) and onboarding
      verified with someone who has not used the device before

### Data quality gate (Dashboards/Data archetype)
- [ ] `dbt test` passes — not null, unique, referential integrity, accepted values
- [ ] Every dataset has a freshness SLA and an alert that fires when it is missed
- [ ] Each metric is defined exactly once in the semantic layer; no dashboard
      redefines one locally

### Performance gate (concrete thresholds)
- [ ] p95 API response time < 500ms on core endpoints (measured, not estimated)
- [ ] Production JS bundle size ≤ 300KB gzipped for the main route
- [ ] No N+1 queries on list/dashboard endpoints (verified via query log or ORM debug output)
- [ ] Lighthouse Performance ≥ 80 (same as above, recorded as baseline)
- [ ] Core Web Vitals (LCP, CLS, INP) + page load time recorded via `sisaas perf-baseline`

### Eval gate (`ai: true` stories only — omit if none)
- [ ] Every `ai: true` story has `specs/[story-id]/evals.jsonl` — a missing one is a
      `implementation` defect, send the story back rather than writing it here
- [ ] Eval set run **3 times** against deployed behaviour, not a mock
- [ ] Non-`judge` cases ≥ 90% · `judge` cases ≥ 80% · adversarial cases **100%**
- [ ] Spread between runs ≤ 10 points — a wider swing means the feature is not stable enough to ship
- [ ] Cost per case and p95 latency per case recorded (`growth` baseline)
- [ ] Any failed adversarial case reported to `security` as a security finding, not a quality metric

### Visual QA
- [ ] Every critical flow from `docs/operations/backlog.md` (MVP epics) navigated with Playwright, screenshots captured in `progress/visual-qa/`
- [ ] No `console.error` during any critical flow

- [ ] **Output:** `docs/operations/Testing Plan.md` with documented results, including the performance gate table, CWV baseline, and visual QA results

---

## security — Security Audit

> SEO audit moved to `marketing` (`ss-seo`, `docs/strategy/SEO Audit.md`). This phase covers
> security only, executed by `ss-security`.

- [ ] All security headers present (X-Frame-Options, CSP, HSTS, etc.)
- [ ] Private routes block without auth (307 or 403)
- [ ] RLS active on all tables with user data
- [ ] No secret in client-side code
- [ ] API keys with spending caps configured — verified in the provider dashboard, not just documented
- [ ] Lighthouse Accessibility ≥ 90
- [ ] **CORS restricted to authorized domains** — not `*`, and not the default the framework ships
- [ ] **User-uploaded images: EXIF stripped, MIME validated** — EXIF carries GPS coordinates and
      device identifiers into a public asset; a trusted `Content-Type` header is attacker-supplied
- [ ] **Secrets absent from logs and error responses** — the leak path that survives every check
      of the code itself, because the secret is handled correctly and then printed
- [ ] **CI/CD workflows reviewed** — no injection vectors, third-party actions pinned to a SHA and
      not a moving tag
- [ ] **Lock file committed and intact** — supply chain verified
- [ ] **Webhook signature verification active** on every inbound webhook route
- [ ] **Every FK and hot filter column indexed, or its absence justified in writing** — the
      unindexed-FK query returned zero rows, or each row has a reason
- [ ] **No N+1 on MVP list views** — queries per page load counted, not assumed
- [ ] **Migrations read for production locks** — no bare `CREATE INDEX`, no `ALTER TYPE` or
      `NOT NULL` on populated tables without a written lock assessment
- [ ] **Connection pooler confirmed in the connection string** — or marked not verifiable
      pre-launch with the day-1 command recorded

### AI surface (`ai: true` stories only — omit if none)
- [ ] Prompt injection tested on every user-controlled input reaching a prompt
- [ ] PII sent to model providers **enumerated by field** and cross-checked against
      `docs/strategy/Legal Checklist.md` — "we don't send PII" without a field list is not evidence
- [ ] Rate limiting on AI endpoints specifically (one model call ≫ cost of one request)
- [ ] Model output sanitized before render; never passed to `eval`, shell, or raw SQL
- [ ] Tool/function-call scope least-privilege; destructive tools require confirmation
- [ ] Prompts and completions absent from logs and Sentry in plain text

- [ ] **Output:** `docs/operations/Security Audit.md` with status of each check

---

## deploy — Production Deploy

- [ ] Deploy config(s) generated matching `docs/operations/Architecture.md` targets (`vercel.json` / `fly.toml` / `railway.json`)
- [ ] `deploy.sh` generated, invoking the correct CLI(s) for the chosen target(s)
- [ ] Preview deploy verified — Playwright smoke test passes against preview URL before promotion
- [ ] Preview manual spot-check: auth · main feature · Stripe Checkout (test mode)
- [ ] Promoted to production only after preview checks green
- [ ] `scripts/canary.sh <prod-url>` passes (HTTP 200 + no console errors) — a failed canary blocks every remaining item below
- [ ] Playwright smoke test passes against production URL
- [ ] Sentry shows zero errors post-deploy
- [ ] Auth works in production
- [ ] Main feature loads
- [ ] Stripe Checkout opens
- [ ] No errors in Sentry dashboard
- [ ] Google Search Console: property verified and `sitemap.xml` submitted — the launch is
      not live to search until this exists, and nothing else in the deploy list notices
- [ ] PostHog dashboard live with DAU/MAU, conversion and retention — the metrics `growth`
      reads on day one; a dashboard built later has no history to read
- [ ] Supabase Point-in-Time Recovery configured
- [ ] Backup frequency and retention documented
- [ ] Restore procedure tested (not assumed — actually executed once)
- [ ] Backups configured for any database running on a self-managed VPS — a managed provider
      does this for you; a VPS does not, and nobody discovers that at restore time by accident
- [ ] `SUPABASE_BACKUP_PROD.md` generated with the exact recovery steps — a tested procedure
      nobody wrote down is a procedure one person can run
- [ ] Operational Playbook generated (incident, runbook, support, alerts)
- [ ] **Output:** `docs/operations/Launch Checklist.md` with status of each deploy item

---

## delivery — Handoff

Runs after `deploy` for ALL projects. Ensures anyone can operate the product independently.

- [ ] `Client Handoff.md` generated from template with all sections complete
- [ ] All accesses in Section 2 verified working (test login for each service)
- [ ] Runbook in Section 4 tested at least once (execute rollback, confirm it works)
- [ ] Costs in Section 6 match actual invoices
- [ ] Training plan in Section 8 scheduled or completed
- [ ] Sign-off in Section 9 obtained (mandatory for agency projects)
- [ ] If agency archetype: `Client Portal.md` shared with client
- [ ] `/ss-learn` invoked to capture cross-project learnings
- [ ] **Output:** `Client Handoff.md` + `Operational Runbook.md`

---

## growth — Growth (optional)

Invoke after `delivery` when real users are in the product and the founder is
ready to move from manual acquisition to systematic growth.
No mandatory gate — founder self-declares completion.

- [ ] Step 1 audit completed: current users, working channels, churn reasons, budget
- [ ] 8-week content calendar generated and scheduled in a tool
- [ ] Ads optimization loop documented (if paid budget confirmed)
- [ ] Ads actually running (if budget confirmed), with the weekly review ritual in a calendar —
      a documented loop nobody scheduled is a document, not a loop
- [ ] Community building plan defined for primary channel
- [ ] `Growth Metrics.md` generated and being tracked weekly
- [ ] Retention email sequence (day 7/14/30/60) configured in email tool
- [ ] **Output:** `Growth Strategy.md` + `Growth Metrics.md`
