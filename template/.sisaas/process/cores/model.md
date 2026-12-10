# `core: model`

> One of six per-core files. The cross-core matrix, how to choose a core, and what
> SiSaaS does not build are in `.sisaas/process/cores.md`. **Read that one for the
> matrix row; read this one for your core.** You do not need the other five.

**The core is a trained model with a measurable metric.** Distinct from
`core: software` with `ai: true` stories, which consumes a model API. Here the
model is the thing being built, and data architecture precedes product design.

**`market` — Market.** Add: models that already exist for this task and their
benchmark numbers, public datasets and their **licences** (a dataset you cannot
ship on is a blocker, not a detail), and what accuracy the incumbent achieves.
If an off-the-shelf API already hits your target metric, that is a finding — say
so in `viability` rather than training something to match it.

**`definition` — Definition.** The UVP is a metric. State it with a floor:
target metric, minimum acceptable value, how it is measured, and on what held-out
data. Add cost per inference and latency budget — a model that is accurate but too
slow or too expensive fails the same as one that is wrong.

**`architecture` — Architecture: data architecture FIRST.** This is the ordering that
distinguishes this core. Before any product stack:
- Data sources, volume, provenance, licence, PII exposure
- Labelling: who labels, to what guide, at what inter-annotator agreement
- Splits: train/val/**test**, and how leakage is prevented
- Experiment tracking and model registry
- Serving path and the retraining trigger

Then the product stack around it, as usual.

**`backlog` — Backlog.** Three story kinds: dataset stories (acquire, clean, label,
version), experiment stories (one hypothesis about the model per story), and
ordinary product stories. Mark the product stories that call the model `ai: true` —
they get the `implementation` eval set and the `testing` eval gate like any other AI story.

**`viability` — Viability.** The 7 product/market criteria do not transfer. Score this
set instead:

| Criterion | Weight | Evidence required |
|---|---|---|
| Metric reachability | 25% | Is the `definition` target metric plausibly achievable — **cite a comparable published result**, do not assert it |
| Data sufficiency | 20% | Volume, quality, and labelling cost from `architecture` data architecture |
| Licence viability | 15% | Every dataset and base model licence permits the intended commercial use. A blocker here is fatal, not a discount |
| Training + inference cost | 15% | Training cost within runway **and** cost per inference compatible with `definition` pricing |
| Beats the off-the-shelf option | 15% | If an existing API already hits the target metric, training is not justified — say so plainly |
| Founder fit | 10% | ML expertise, data access, infrastructure |

**`testing` — Testing.** Beyond the eval gate: performance on the **held-out test
set touched exactly once** · fairness across the segments `definition` named ·
calibration (are confidence scores meaningful) · a drift baseline to compare
against in production. A test set consulted during development is a validation
set wearing a disguise — say so and get a new one.

**`deploy` — Deploy.** Serving + monitoring + the retraining trigger defined as a
concrete threshold, not "when it degrades".
