# `core: research`

> One of six per-core files. The cross-core matrix, how to choose a core, and what
> SiSaaS does not build are in `.sisaas/process/cores.md`. **Read that one for the
> matrix row; read this one for your core.** You do not need the other five.

**The core is a question, not a product.** Software exists to instrument the
question. The trap is running `market`/`definition`/`viability` as if selling something.

**`market` — Market → State of the art.** Competitors become prior work: papers,
preprints, existing datasets, active research groups. TAM/SAM/SOM becomes: who
needs this answer, and what do they do today without it. Keep the funding
landscape here — it feeds `ss-grants`, which already runs in parallel from `definition`.

**`definition` — Definition → Hypotheses.** Replace UVP/pricing with:
- The research question in one sentence
- Hypotheses, each stated so it **could be falsified**
- What result would change your mind
- Why this has not been answered already

A hypothesis you cannot imagine failing is not a hypothesis. Record it or drop it.

**`architecture` — Architecture → Experimental design.** Still an architecture, of a
different object: experimental design (controls, sample size, confounders), data
pipeline (provenance, cleaning, versioning), compute budget, and — the item most
often skipped — the **reproducibility plan**: what has to be true for someone else
to rerun this from raw data and get the same number.

**`backlog` — Backlog → Experiments.** Each experiment is a story: hypothesis it
tests, method, expected result, what would falsify it, effort. Tooling stories
(pipeline, analysis scripts, visualisation) sit alongside as regular software
stories — they still go through `implementation` normally.

**`viability` — Viability.** The 7 product/market criteria do not transfer. Score this
set instead:

| Criterion | Weight | Evidence required |
|---|---|---|
| Answerability | 25% | Is the question answerable with data that is available or acquirable — `architecture` data pipeline |
| Data access | 20% | Sources secured, licences permit the intended use, ethics/IRB path identified |
| Compute budget | 15% | `architecture` compute estimate against actual runway |
| Value if negative | 20% | Is the answer worth having if the hypothesis is **rejected**? A question only worth asking if it confirms your prior is not a research question |
| Prior work gap | 10% | `market` state of the art — this has genuinely not been answered |
| Researcher fit | 10% | Access, expertise, institutional support |

Keep the ≥ 75 threshold as a *convention*, and note it is uncalibrated for this core.

**`testing` — Testing → Reproducibility.** The gate is: wipe the outputs, rerun
from raw data, get the same result. Record versions of everything, seeds included.
A result that does not reproduce on your own machine will not reproduce anywhere.

**`deploy` — Deploy → Publication.** Preprint, dataset release, or an internal
report. The `deploy` discipline still applies: a canary (does someone else's
machine run it?) before you promote.
