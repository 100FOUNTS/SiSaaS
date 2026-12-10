---
name: ss-market-research
description: >
  Competitor analysis, TAM/SAM/SOM estimation, and market positioning for any product.
  Identifies switching costs, analyzes competitor weaknesses, and validates market size.
  Trigger: "research competitors", "analyze market", "who else does this", "market size".
model: sonnet
standalone: true
---

# Skill: SS Market Research

## Trigger conditions

Activate this skill when:
- Researching competitors for any product or startup (SiSaaS or not)
- Estimating TAM/SAM/SOM for a market
- Analyzing market trends for a B2B or B2C product
- Validating market opportunity before building
- Working on SiSaaS `market` (Market Intelligence)

**Standalone mode:** Works without a SiSaaS project.
Provide the product idea and target market → get structured market intelligence.

## Patterns and rules

### Competitor research
- Always research BOTH direct (same solution) and indirect (same problem, different solution) competitors — minimums per the agent (`ss-market.md`)
- Ceilings are as binding as the minimums: ≤5 tool calls per competitor · one source per fact unless two sources disagree · when every minimum field is filled, STOP
- Complaints are the opportunity map — they reveal what the market wants that doesn't exist yet
- Always check funding status (Crunchbase): VC-backed competitors indicate validated market, bootstrapped competitors indicate margin opportunity

### TAM/SAM/SOM
- TAM: cite a named source (IBISWorld, Statista, industry report, government data)
- SAM: apply a geographic and segment filter to TAM — show the math
- SOM: 1–5% of SAM in year 1 for a new entrant with no brand — show the assumption
- Never invent numbers — if no source exists, use bottom-up estimation (users × price × frequency)

### A count you cannot re-count is not evidence — record the frame

**Whenever you count or sample a population, record what would let someone repeat it**, in the
same place as the number: **source URL · the category or filter applied · the date · the
inclusion criterion, declared before counting**. For a sample, add `n` and how the draw was made.

**A prose source is not a frame.** A real project carried an agency count as *"GoodFirms 553 +
DesignRush 363 + NZ 81, counted directly"* and five documents cited it as top-tier evidence.
Nobody recorded which category or filter produced those numbers. When someone finally tried to
reconcile it — the components sum to **997** and the recorded figure was **631–781** — **it could
not be done at all.** Opening the same directory a year later proves nothing when the filter is
unknown. That figure is not unverified; it is **unverifiable, permanently**, and every downstream
estimate rests on it.

**Two habits that cost nothing and would have caught it:**

- **Add up your own components.** If a figure is stated as `A + B + C`, do the arithmetic and say
  where the difference went. A dedup is a fine reason for the sum to exceed the total — an
  undocumented one is not.
- **State the confidence level of any interval you quote.** "roughly 10–35%" on a sample of 20
  reads as far more precise than the sample supports: the Wilson 95% interval on 4/20 is
  **8.1%–41.6%**, nearly twice as wide. A range without its level invites every reader to supply
  their own.

And when a figure is **derived** from others, record the expression, not just the inputs. In one
full run **every** arithmetic error that reached a deliverable was in a derived figure and none
was in a cited one — including a factor-of-two error that travelled through five phases into a
signed document, because knowing *which* numbers something came from does not let anyone check
*how*.

### Market trend signals
- Search volume trends (Google Trends or DataForSEO)
- Funding rounds in the space (last 12 months)
- New entrants (ProductHunt launches in the category)
- Regulatory changes affecting the space

### Parallelization
- Split parallel research by topic, not by direct/indirect — classification is an output of the research, not an input to it
- Never research all competitors sequentially in one session

## Code examples

### Bottom-up TAM estimation
```
TAM = [addressable users in geography] × [annual spend per user on this problem category]
SAM = TAM × [% of market accessible with this product's constraints]
SOM = SAM × [realistic first-year penetration %]

Example:
TAM = 50,000 councils globally × $12,000/year waste management software spend = $600M
SAM = 700 AU councils × $12,000 = $8.4M
SOM = 700 × 2% penetration × $12,000 = $168K year 1
```

### Competitor analysis table format
```markdown
| Competitor | URL | Pricing | Does well | Does NOT do | Funding | Top complaint |
|-----------|-----|---------|-----------|-------------|---------|---------------|
```

## Anti-patterns

- ❌ Researching only direct competitors — indirect competitors reveal the real problem space
- ❌ Accepting pricing estimates without checking the actual pricing page
- ❌ TAM/SAM/SOM numbers without a cited source or explicit methodology
- ❌ Positive competitor analysis only — user complaints are more valuable than features
- ❌ Running all competitor research in a single long session — parallelize
- ❌ Market trend assertions without data ("AI is growing" without citing evidence)
