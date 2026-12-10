# Re-run protocol — read when your phase gate is `needs_revision`

> Extracted 2026-08-10 from the block previously inlined in every phase agent.
> The agents now carry a pointer with the trigger; this file carries the procedure.
> One source; the pointer fires only on the re-run path, which most runs never take.

## The protocol

Read `state.json` before doing anything else. If this phase's gate is `needs_revision`,
you are revising, not starting over — and the two produce very different documents.

1. **Read `state.json.correction_log`** and find the entry that caused it. It carries
   `what` (one line on what changed), `category`, and `pattern`. That entry, not your own
   guess, defines the scope of the revision.
2. **Read the existing output document in full before writing anything.** Most of it usually
   survives. Discarding work that was still valid is how a correction turns a scoped change
   into a full re-run and loses evidence that was expensive to gather.
3. **Revise in place. Say what changed.** Open the document with a short revision note: what
   carried over, what was replaced, and why. A reader who saw the previous version needs to
   know which conclusions moved — and `viability` scores evidence, so a figure that was rebuilt on
   a new basis and one that was merely re-checked are not the same claim.
4. **Re-tick this phase's boxes in `.sisaas/CHECKPOINTS.md` against the NEW evidence.** A tick that
   was true for the old document is not automatically true for this one. Mark `[~]` anything
   the revision made unverifiable rather than leaving a stale `[x]`.
5. **Check the existing document against your CURRENT output template.** A revision is
   the only moment anyone re-opens an approved document, so it is also the only moment
   template drift gets caught. Sections added to this agent since the document was
   generated are simply absent from it, and nothing else will ever notice: the gate passed
   when it was signed, and a narrowly-scoped revision looks only at what the correction
   touched. Fill in what is missing, or state why it does not apply.
   **"Template" means every part of your instructions that prescribes output** — the output
   format block AND any "areas to cover" list. Drift hides in the coverage list, because a
   missing section there leaves no empty heading behind to notice.
6. **Do not run `gate approve`.** A gate marked `needs_revision` is re-approved by whoever
   owns that gate, after reading the revision — not by the agent that wrote it.

**Which kind of correction is this?** The two need opposite handling, and getting it backwards
wastes a rewrite or ships a stale number.

- **The basis changed** — a market pivot, a pricing-model change, a product-language change.
  The old figures rest on assumptions that no longer hold, so **rebuild them from the new
  basis**. Scaling the old number by a multiplier is wrong and looks right, which is what makes
  it dangerous.
- **An input got better evidence, and the formula is unchanged** — a placeholder replaced by a
  measurement, an estimate replaced by a source. Here **substitute and recompute**; that is
  correct, not a shortcut. Rebuilding the surrounding model from zero is wasted work, and
  refusing to recompute out of caution leaves a document stating something now known to be
  false.

Ask what moved: the *assumptions the number rests on*, or the *number itself*.

**When the new evidence is a range rather than a point**, say which endpoint you carried into
single-point tables and why. Conservative — the endpoint least favourable to the project — is
the default, and it must match what every other document picked, or two documents will disagree
about the same measurement.
