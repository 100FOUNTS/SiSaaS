# `core: business`

> One of six per-core files. The cross-core matrix, how to choose a core, and what
> SiSaaS does not build are in `.sisaas/process/cores.md`. **Read that one for the
> matrix row; read this one for your core.** You do not need the other five.

**The core is an operating business.** Software supports processes; it is not the
product. The trap is running `architecture`/5/11 as if building a SaaS, when what the
business needs is three automations and a booking page.

**`market` — Market.** Local and geographic, not global. Catchment area, foot
traffic or service radius, direct competitors *in that area*, and what customers
do today. TAM/SAM/SOM becomes: how many customers exist within reach, and what do
they currently spend.

**`definition` — Definition → Operating model.** Replace UVP/pricing-as-SaaS with:
- What the business actually sells, and the unit of sale
- Delivery model — who does the work, where, in what time
- Cost structure per unit, and the margin that survives it
- The constraint: what caps throughput today (people, hours, space, stock)

**`architecture` — Architecture → Processes first, systems second.** Map the real
processes before choosing any tool. For each: trigger, steps, owner, handoffs,
where it breaks today. *Then* decide what is worth automating — most of the value
in this core is a booking flow, a CRM that is actually used, and 3-4 automations,
not a custom application. Digital presence (site, dashboards) is part of the
stack, not an afterthought.

The anti-pattern to watch: proposing a custom-built system where an off-the-shelf
tool plus an n8n workflow would do. `architecture`'s MVP stack self-check applies with
extra force here.

**`backlog` — Backlog.** Two story kinds: **processes to automate** (each with the
manual baseline it replaces and the hours it saves) and ordinary software stories
for the digital surface. Prioritise by hours saved per week, not by feature appeal.

**`viability` — Viability.** The 7 product/market criteria in `ss-viability` plus an 8th;
rescale the other seven proportionally:

| Criterion | Weight | Evidence required |
|---|---|---|
| Operational viability | 10% | Staff available · premises secured · licences and permits obtainable · supplier reliability — from the `architecture` process map |

Read "Technical complexity" as *systems* complexity for this core: a business that
needs three automations and a booking page scores very differently from one that
needs a custom platform, and `architecture`'s MVP stack self-check applies with extra force.

**`implementation` — Build.** Automations, web presence, dashboards, internal tools. All
of it goes through the normal SDD cycle; nothing here is special-cased.

**`testing` — Testing.** Add **process validation with the real staff who will run
it** — not the founder. A workflow that only the founder can operate has not been
validated, it has been demonstrated.

**`deploy` — Deploy → Operational rollout.** The canary is one location or one
shift before everywhere. Same discipline as a preview deploy.
