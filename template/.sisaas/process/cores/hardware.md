# `core: hardware` — any physical product

> One of six per-core files. The cross-core matrix, how to choose a core, and what
> SiSaaS does not build are in `.sisaas/process/cores.md`. **Read that one for the
> matrix row; read this one for your core.** You do not need the other five.

**The core is something you manufacture and ship.** Software, if any, is the
companion. Despite the name, this core is **not only electronics**: a device, a
beverage, a cosmetic, a garment and a piece of furniture all share the property
that separates this core from every other one — **iteration has a floor cost and
a lead time you cannot compress.**

A software bug is a redeploy. A moulding mistake is $30k–$200k of steel and 8–16
weeks. A failed stability test is a reformulation and another 90-day clock. A
wrong fabric order is an MOQ you already paid for.

> **Scope boundary.** SiSaaS covers the *decision structure* — stage gates,
> bill-of-materials discipline, regulatory planning, supplier qualification, unit
> economics, and the companion software. It does **not** do the domain
> engineering: PCB layout, RF tuning, tolerance analysis, food formulation,
> cosmetic chemistry and pattern-making are the job of the corresponding
> specialist. If nobody on the project has that expertise, that is a **`viability`
> finding**, not something the harness compensates for.

## The universal shape

Every physical product family runs the same three questions in the same order,
with different names:

| Question | Electronics | Food / beverage / cosmetics | Apparel / textiles |
|---|---|---|---|
| Does it work at all? | POC → **EVT** | Bench formulation → prototype batch | **Proto sample** |
| Is the *design* right and legal? | **DVT** (production tooling, certification testing) | **Stability / shelf-life testing**, sensory panel, regulatory review | **Fit sample**, wash/wear testing, grading |
| Can the *line* make it repeatably? | **PVT** (pilot batch at line speed) | Co-packer trial run | **PP sample** (pre-production), then bulk |

And the same rule at the same point: **the specification locks before you commit
the expensive, irreversible step.**

- Electronics: **BOM locks at the end of EVT** — do not cut tooling before it.
  Tooling is slow, costly, and encodes the BOM.
- Food/cosmetics: **the formula locks before stability testing** — a reformulation
  restarts a 90-day clock and invalidates the regulatory file.
- Apparel: **the tech pack locks before bulk fabric** — fabric is the MOQ you
  cannot return.

If you take nothing else from this core, take that: identify your irreversible
step and what has to be frozen before it.

## The electronics stage model in detail

Where SiSaaS content is deepest. Other families map onto the table above.

| Stage | What it proves | Typical units |
|---|---|---|
| **POC** | The idea works at all — breadboard, dev kit, ugly | 1–5 |
| **EVT** — Engineering Validation | Function. Hand-assembled "works-like" units. **BOM locks at the end** | 5–50 |
| **DVT** — Design Validation | Design. Built with *production* tooling and moulds. Certification testing happens here | 50–500 |
| **PVT** — Production Validation | The assembly *line*, not the product. Pilot batch at real line speed | 100–1000 |

## What changes by family

**Food, beverage, supplements, cosmetics**
- `market` adds: co-packer landscape and their **MOQs (typically 500–5,000 units
  for a first run)**, ingredient sourcing and seasonality, shelf-space economics.
- `architecture`'s BOM becomes the **formula/recipe + packaging spec**. Packaging is not
  a detail here: it drives shelf life, MOQ and line compatibility.
- `testing`'s physical testing becomes **stability and shelf-life testing** under
  controlled temperature/humidity/light, plus a sensory panel. Retailers and
  regulators frequently require stability data *before* they will list you — so
  it gates distribution, not just quality.
- Regulatory: food safety regime (HACCP and local equivalent), labelling and
  nutrition/INCI declarations, claims substantiation. **Claims are the trap** —
  an unsupportable health or efficacy claim is a legal problem, not a marketing one.

**Apparel, textiles, soft goods**
- `architecture`'s BOM is the **tech pack**: materials, trims, construction, grading
  across sizes.
- Sampling runs proto → fit → PP; **the size run is the hidden scope** — one
  design is N products once graded.
- `market` adds fabric MOQs and lead times, and the returns rate implied by fit.

**Furniture, homewares, rigid goods**
- Closest to electronics minus the certification load. Freight and packaging
  dominate landed cost far more than in other families — a product that ships
  badly loses its margin in transit.

*Whatever the family, if the specifics below do not match it, say so in
`.sisaas/progress/current.md` and adapt rather than forcing the electronics vocabulary
onto it.*

## Phase by phase

**`market` — Market.** Everything in the `software` column, plus:
- **Suppliers and inputs** — for every non-trivial part, ingredient or material:
  lead time, MOQ, second source. A single-sourced input with a 26-week lead time
  is a business risk, not a procurement detail.
- **Landed cost**, not unit cost — inputs + assembly/co-packing + tooling
  amortisation + shipping + duties + regulatory cost amortised over the run.
- **Regulatory regime by target market** — decide markets *now*, not after the
  design is frozen:
  - *Electronics:* CE + RED (EU), FCC (US), UL (safety), RoHS/REACH (materials),
    plus sector rules (medical, automotive, children's products). Running FCC
    alongside CE/RED as one campaign typically adds only ~20–30% over CE/RED
    alone.
  - *Food/cosmetics:* food-safety regime (HACCP or local equivalent), labelling
    and nutrition/INCI declarations, claims substantiation.
  - *Apparel:* fibre content and care labelling, flammability where it applies,
    origin marking.

**`definition` — Definition.** Add the **device functional spec**: what it does,
physical constraints (size, weight, IP rating, operating temperature), power
budget and battery life, connectivity, and the **target unit cost at a stated
volume**. Unit cost without a volume attached is meaningless.

**`architecture` — Architecture.** Three architectures, not one:
1. **The bill of materials** — whatever your family calls it: BOM (electronics),
   formula + packaging spec (food/cosmetics), tech pack (apparel). Every input,
   quantity, supplier, cost at target volume, lead time, MOQ, second source.
   **This is the central document of the core** — treat it the way `software`
   treats `Architecture.md`.
2. **The domain design** — electrical/mechanical, formulation, or pattern and
   construction. The specialist's deliverable. The harness records the decisions
   and their consequences as ADRs; it does not produce the schematics, the
   formula or the patterns.
3. **Companion software stack** — the normal `architecture`, unchanged.

Also decide **manufacturability constraints up front** and the **tooling /
setup plan**: what the irreversible spend is, what it costs, its lead time, and
whether a cheaper intermediate exists to get through validation.

- *Electronics (DFM):* part count, fastener strategy, draft angles, tolerance
  stack-up, test points for end-of-line testing. Soft/bridge tooling can carry
  you through DVT for a fraction of production steel.
- *Food/cosmetics:* line compatibility (can the co-packer actually run this
  viscosity, this fill, this closure?), allergen segregation, batch size.
- *Apparel:* construction complexity per unit of labour, and the size grade.

**`backlog` — Backlog.** Three story kinds:
- **Component/subsystem specs** — each with its acceptance test
- **Stage-gate stories** — POC, EVT, DVT, PVT builds, each with unit count,
  what it must prove, and its exit criteria
- **Companion app stories** — ordinary EARS stories through the normal SDD cycle

Dependencies matter more here than in any other core: a story that requires
tooling cannot start before the BOM is locked. Make that explicit in
`depends_on`.

**`viability` — Viability.** Any manufactured physical product — device, food/beverage,
cosmetic, garment. The 7 product/market criteria plus these five; rescale the
originals proportionally:

| Criterion | Weight | Evidence required |
|---|---|---|
| Manufacturability | 15% | Manufacturability review done · tooling/setup cost and lead time **quoted**, not estimated · a contract manufacturer or co-packer has actually seen the design |
| Unit economics at volume | 15% | Landed cost at target volume vs. price. Margin that survives **tooling amortisation**, not gross margin on inputs |
| Capital and cash cycle | 10% | Tooling and the first production run are paid **before** any revenue. Does runway cover the gap between paying the manufacturer and getting paid? |
| Regulatory path | 10% | Regime identified for every target market, cost estimated, no blocking requirement |
| Specialist access | 10% | Someone can actually do the domain work (EE/ME, formulation, pattern-making) or a firm is engaged |

**The cash cycle criterion is the one that kills physical-product businesses that
pass every other test** — profitable per unit and still insolvent, because tooling
and inventory are paid months before the first customer pays. Score it honestly:
a 90-day gap with 60 days of runway is a fail, not a risk to mitigate later.

**`implementation` — Build.** Firmware and the **companion app** go through the normal
SDD cycle. The physical builds do not — they are stage-gate stories tracked in
the backlog, with their exit criteria as acceptance criteria. Do not try to run
a DVT build through EXPLORE→SPEC→IMPLEMENT; it is not that shape.

**`testing` — Testing.** The companion app suite as usual, plus the physical
validation for your family:
- *Electronics:* drop, ingress (IP), thermal, vibration, environmental life,
  burn-in — plus **certification testing** (EMI/EMC, safety). **Book lab time
  early**: the slot is the constraint, not the test.
- *Food/cosmetics:* **stability and shelf-life testing** under controlled
  temperature/humidity/light, plus a sensory panel. This one **gates
  distribution**, not just quality — retailers and regulators routinely require
  stability data before they will list you.
- *Apparel:* wash and wear testing, fit across the full size run, colourfastness.
- **End-of-line test** — how each unit is verified on the line, and what the
  fixture is. If this is not designed, the pilot run finds out the hard way.

**`deploy` — Deploy → Tooling and pilot run.** The preview/promote split maps to
**pilot batch (PVT) before full production**. The canary is the pilot unit test
report. Add: packaging, labelling and regulatory marks, RMA and warranty process,
and spares strategy. Shipping a device without an RMA path is the hardware
equivalent of deploying without rollback.

**`design` — Design.** Companion app UI plus device-side interaction if it has a
display or indicators. Industrial design (enclosure aesthetics, materials, finish)
is out of harness scope — see the boundary note above.

*Content grounded in the standard POC/EVT/DVT/PVT new-product-introduction model
and public cost/lead-time references; see the sources noted in ROADMAP 14I.*
