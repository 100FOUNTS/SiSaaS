# `core: concept`

> One of six per-core files. The cross-core matrix, how to choose a core, and what
> SiSaaS does not build are in `.sisaas/process/cores.md`. **Read that one for the
> matrix row; read this one for your core.** You do not need the other five.

**Nothing is decided yet, and the core is deciding.** This is a real answer, not a
placeholder — but it is temporary by design. The whole point is to stop being
`concept`.

**`market` — Market.** Not competitors: **who else tried this and what happened to
them**. Failed attempts are the highest-value signal at this stage, and the one
most often skipped because it is discouraging.

**`definition` — Definition → The riskiest assumption.** One output only: the single
assumption that, if false, makes everything else pointless — plus the cheapest
test that could falsify it. Not a list of five. One. If you cannot pick one, that
is the finding.

**`architecture` — Architecture → The cheapest instrument.** What is the least you can
build to run that test? A landing page, a spreadsheet, a manual concierge process
with no software at all. Deliberately disposable.

**`backlog` — Backlog → Validation experiments.** Each with an explicit **kill
criterion** written before running it:

```
Experiment: [what you will do]
Assumption tested: [which one]
Success looks like: [specific, measurable, decided in advance]
KILL CRITERION: if [specific result], we stop / pivot — not "we iterate"
Cost: [hours + money]
```

A kill criterion written after seeing the result is not a kill criterion. `backlog`'s
gate for this core is that every experiment has one, decided up front.

**`viability` — Viability.** No score. One question: **is there enough signal to pick a
real core?**
- **Yes** → set `state.json.core` to the chosen core and re-run `architecture` onward
  with it. `concept` was scaffolding; drop it.
- **No** → that is a **stop, not a pivot**. Document what was learned and close.
  A concept that cannot pick a core after running its experiments has told you
  something — the failure mode here is looping on experiments forever because
  stopping feels like losing.

**`implementation` — Build.** Throwaway prototypes. Optimise for learning speed, not
durability — say so in `design.md` and skip mutation testing for anything marked
throwaway. Do not let SDD rigor slow down a probe you intend to delete.

**`testing` — Testing.** One question: **did the experiment answer the question it
was built to answer?** Not "does the code work".

**`deploy` — Deploy → The decision.** Commit to a core, pivot, or stop. This is
the gate that ends the `concept` phase of the project.

**`design` is skipped** for this core — throwaway prototypes carry no design system.
