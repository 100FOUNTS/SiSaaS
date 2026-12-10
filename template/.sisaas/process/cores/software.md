# `core: software`

> One of six per-core files. The cross-core matrix, how to choose a core, and what
> SiSaaS does not build are in `.sisaas/process/cores.md`. **Read that one for the
> matrix row; read this one for your core.** You do not need the other five.

**This file exists so that "open `.sisaas/process/cores/<core>.md`" is a valid
instruction for every value of `core`.** It has no per-phase overrides, and that
is the whole content: `software` is the **default**, and the harness's own
instructions — the phase agents, `.sisaas/CHECKPOINTS.md`, the templates — already
describe it in full. There is nothing here that the rest of the harness does not
already say.

| Phase | What it produces under `software` |
|---|---|
| 2 Market | competitors + TAM/SAM/SOM |
| 3 Definition | UVP + pricing + flows |
| 4 Architecture | stack |
| 4.5 Design | product UI: brand + tokens + components + states + wireframes |
| 5 Backlog | user stories (EARS) |
| 9 Viability | the 7 product/market criteria |
| 11 Build | code |
| 12 Testing | unit / mutation / e2e / perf |
| 14 Deploy | production |

That column is the `software` column of the matrix in `.sisaas/process/cores.md`,
repeated here **only** so that an agent reading its own core file finds an answer
instead of an empty page. If it ever disagrees with the matrix, the matrix wins —
it is the one every other core is defined against.

**What varies inside this core is `archetype_hint`, not the phases.** `core` says
what the project *is*; `archetype_hint` says what kind of software it carries
(SaaS, marketplace, marketing site, mobile, API backend, internal tool…). `backlog`
reads the hint and picks the epic template; the phases themselves do not change.
