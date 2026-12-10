# Project cores — what the project fundamentally IS

> Read by `market`, `definition`, `architecture`, `design`, `backlog`, `viability`, `implementation`, `testing` and `deploy` via `state.json.core`.
> `core` is **orthogonal** to `archetype_hint`: `core` says what the project *is*,
> `archetype_hint` says what kind of software it carries.

> ## Read this file, then **one** other
>
> This is the index: the principle, the cross-core matrix, how to choose a core,
> and what SiSaaS does not build. Everything below applies to every project.
>
> **Your core's own guidance is in `.sisaas/process/cores/<core>.md`** — read yours
> and none of the others:
>
> | `state.json.core` | Read |
> |---|---|
> | `software` | `.sisaas/process/cores/software.md` (the default — no overrides) |
> | `hardware` | `.sisaas/process/cores/hardware.md` |
> | `model` | `.sisaas/process/cores/model.md` |
> | `research` | `.sisaas/process/cores/research.md` |
> | `business` | `.sisaas/process/cores/business.md` |
> | `concept` | `.sisaas/process/cores/concept.md` |
>
> **Why it is split.** This file used to carry all six cores inline, ~7.5k tokens,
> and eight phase agents opened it to follow **one row** — measured at ≈56k tokens
> across a full run, of which five sixths were other people's cores. The matrix
> stays here because it is the only part that is genuinely cross-core: it is what
> you read to know how *your* column differs from the rest.

---

## The principle

**The 18 phases are invariant.** Every project — a SaaS, a physical device, a
research question, a bakery — needs a market picture, a business model, legal
exposure, an architecture, a build, a test pass and a handoff. Splitting the
harness into per-domain "phase packs" was considered and rejected: it assumed
research/hardware/ML projects skip market/business/legal/GTM, which is false. A
research project still needs a funding landscape (that is what `ss-grants` has
always been), IP and ethics review, a state-of-the-art scan, and a data pipeline
architecture. A hardware product needs *more* legal, not less — certification is
compliance.

What varies is **what each phase produces**.

And critically: **`implementation` almost never disappears.** It changes role. A hardware
project still builds the companion app. A model project still builds the product
around the model. A research project still builds its analysis tooling. A physical
business still needs its web presence, dashboards and automations. Software is
almost always *part* of the answer, even when it is not the *centre*.

This is the same mechanism `archetype_hint` already uses in `backlog` (read the hint
→ pick the epic template → customise). It is extended, not replaced.

---

## The matrix

| Phase | `software` (default) | `hardware` | `model` | `research` | `business` | `concept` |
|---|---|---|---|---|---|---|
| **2 Market** | competitors + TAM/SAM/SOM | + suppliers, input cost, MOQ, lead times, regulatory regime | + existing models, benchmarks, public datasets, licences | state of the art + papers + active groups + funding landscape | local competition + catchment area | who else has tried this and what happened |
| **3 Definition** | UVP + pricing + flows | + product spec (function, physical constraints) + **target unit cost at a stated volume** | + target metric (accuracy / latency / cost per inference) and its floor | hypotheses + research questions + what would falsify them | operating model + value proposition | the single riskiest assumption and how to test it |
| **4 Architecture** | stack | bill of materials (BOM / formula / tech pack) + domain design + companion stack | **data architecture first** + pipeline + training + serving + product stack | experimental design + data pipeline + compute + reproducibility plan | processes + systems + digital presence stack | what to build to validate — the cheapest possible instrument |
| **4.5 Design** | product UI: brand + tokens + components + states + wireframes | companion app UI + device-side interaction if it has a display | product surface **plus** low-confidence / no-result / partial-streaming / user-correction states | minimal brand; the deliverable is figure conventions + a plotting standard | digital-presence surface (site, dashboards, internal tools) | **skip** — throwaway prototypes carry no design system |
| **5 Backlog** | user stories (EARS) | input/subsystem specs + **stage-gate stories** + companion stories | datasets + experiments + product stories | experiments + analyses + tooling stories | processes to automate + software stories | validation experiments, each with a kill criterion |
| **9 Viability** | 7 product/market criteria | + manufacturability + unit economics at volume + **cash cycle** + regulatory path + specialist access | + model feasibility (data availability, training cost, is the metric reachable) | + scientific feasibility + data access + ethics clearance | + operational viability (staff, premises, licences) | **is there enough signal to pick a real core yet?** |
| **11 Build** | code | validation builds + firmware + **companion app** | training runs + evals + **the product around the model** | experiments + analysis + **tooling** | automations + **web + dashboards** | throwaway prototypes — optimise for learning, not durability |
| **12 Testing** | unit / mutation / e2e / perf | + physical validation (drop/IP/thermal · stability & shelf-life · wash & fit) + certification | + model eval + drift + fairness + calibration | + **reproducibility** (rerun from raw data, same result) | + process validation with real staff | did the experiment answer the question? |
| **14 Deploy** | production | tooling/setup + pilot run + RMA & warranty path | serving + monitoring + retraining trigger | publication / dataset release / preprint | operational rollout | decision: commit to a core, pivot, or stop |

Phases **0, 1, 6, 7, 8, 10, 15, 16** and the `ss-grants` parallel track are the
same for every core. Their inputs change because the upstream documents change,
but their instructions do not.

---

## Choosing the core

Ask: **if this project succeeds, what is the thing that exists at the end?**

- A running application → `software`
- Something you manufacture and ship — a device, a food or drink, a cosmetic, a
  garment, a piece of furniture → `hardware`
- A trained model with a measurable metric → `model`
- An answer to a question, publishable → `research`
- An operating business with customers walking in → `business`
- You genuinely do not know yet → `concept`

Two rules:

1. **When the answer is "both", pick the one that is harder to change later.**
   A device with an app is `hardware` — you can rewrite the app in a week and
   retool an injection mould in a quarter. A product wrapping a fine-tuned model
   is `model` — swapping the UI is cheap, swapping the model invalidates the evals.
2. **`concept` is a real answer, not a cop-out** — but it is temporary. `viability`
   for `concept` asks exactly one question: is there enough signal to pick a real
   core? If yes, set `state.json.core` and re-run `architecture` onward with it. If no,
   that is a stop, not a pivot.

---

## Status of each core

All six cores now have authored per-phase content. If a future core is added and
left unwritten, mark it 🚧 *stub* here: the agent must then say so explicitly,
name what is missing, fall back to the `software` column, and record the gap in
`.sisaas/progress/current.md` rather than inventing domain guidance it does not have.

| Core | Status | Notes |
|---|---|---|
| `software` | ✅ complete | The existing 18 phases, unchanged — `cores/software.md` |
| `research` | ✅ complete | `cores/research.md` |
| `model` | ✅ complete | `cores/model.md`. Reuses the `ai: true` eval machinery from `implementation`/12 |
| `business` | ✅ complete | `cores/business.md`. Processes before systems; the anti-pattern is building custom software where a tool + automation would do |
| `concept` | ✅ complete | `cores/concept.md`. Kill criteria decided up front; `viability` answers one question and `design` is skipped |
| `hardware` | ✅ complete | `cores/hardware.md`. **Any physical product**, not only electronics — device, food/beverage, cosmetics, apparel, furniture. Deepest on electronics; the universal shape and per-family differences are documented |

---

## Per-core guidance lives in its own file

Each core keeps its phase-by-phase overrides in `.sisaas/process/cores/<core>.md` — see the
table at the top of this file. **Open only yours.** Reading a core that is not the
project's costs tokens and, worse, invites applying its vocabulary: the `hardware`
stage-gate language read by a `business` project is how a booking flow acquires an EVT.

---

## Qué NO construye SiSaaS

Los cores dicen qué **sí**. Esto dice qué no, y es igual de necesario: un founder
que pide algo de esta lista en `intake` merece un "no, y por qué" en la primera
sesión, no en la cuarta.

**Fuera de alcance, con su razón:**

| No se construye | Por qué |
|---|---|
| **Desktop apps** (Electron, Tauri, nativas) | El harness está construido alrededor de deploy web y móvil: `deploy` promueve a una URL y verifica con un canary. Firmar, distribuir y actualizar un binario de escritorio es otra disciplina entera |
| **Browser extensions** | Mismo motivo, más el ciclo de revisión de cada store |
| **CLIs y librerías** para publicar | El producto acá tiene usuarios, no consumidores de API. `market`, `marketing` y `growth` —mercado, GTM, growth— no aplican a un paquete de npm |
| **Web3 / on-chain** | Ni el stack ni `security` tienen nada sobre auditoría de contratos, y fingir que sí es peor que decir que no |
| **Change management y política interna** del cliente | `core: business` automatiza procesos; convencer a una organización de adoptarlos es consultoría, no harness |
| **Observación directa de procesos** (estar en planta) | `/ss-discover` entrevista; no reemplaza a alguien mirando cómo se trabaja |

**Lo que sí entró y antes no:**

| Antes fuera | Ahora | Desde |
|---|---|---|
| Hardware físico | `core: hardware` — cualquier producto físico, no solo electrónica | Sprint 14D / 14I |
| Firmware | dentro de `core: hardware`, junto con la app companion | Sprint 14I |
| Operación de negocio | `core: business` — procesos, automatizaciones, presencia digital | Sprint 14D |

> Esa segunda tabla existe porque la lista de exclusiones **contradecía al harness
> durante dos sprints**: seguía diciendo "hardware físico fuera de alcance" mientras
> `core: hardware` ya lo cubría. Una restricción que sobrevive a su razón bloquea
> trabajo legítimo, exactamente como en CATEDRA §81 — y acá el que la leía era un
> agente que iba a rechazar un proyecto perfectamente construible.

**Cuando algo cae fuera:** decilo en `intake`, nombrá qué parte *sí* es construible
(un producto de escritorio casi siempre tiene una web y un backend que sí entran),
y registralo en `Idea Description.md`. No lo descubras en `architecture`.
