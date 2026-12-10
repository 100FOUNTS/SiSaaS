# Current Session — fixture

**Phase:** `legal` · **rigor:** light · **gate_mode:** auto

The header above is the SECOND claim form, and the one that actually appears in real projects.
Nobody writes `state.json.current_phase: refinement` in prose; everybody writes this, because it
is what the template writes. `state.json` here says `refinement`, so the bold label is false and
must be reported.

Measured on the field run 2026-09-11: this check scanned 39 documents and verified **zero** claims, because
it only knew the dotted form. It was not that the documents were clean — it was that the check was
blind to the shape they use. A check that checks nothing reports the same green as a check that
found nothing wrong.

`rigor` and `gate_mode` on that same line are NOT failures: this fixture's `state.json` does not
carry either field, and a field the project does not have is not this check's business. They are
here so that path stays exercised — if the check ever starts flagging them, it has begun asserting
things about state it cannot see.

> **Phase:** `legal` · quoted, because this is how the bad header looked when it was found.
> A blockquote reproduces a sentence that WAS wrong so the next reader learns from it. If this
> line is ever counted, the check has started reporting the record of a fix as the fault.

**The false claim lives HERE, on purpose, and in no `docs/` file.**

This is the shape measured in a real run: the briefing every phase agent is told to read first
carried a freeze that `state.json` denied, and the check that existed for it walked `docs/` only.
A fixture that fails through `docs/` would pass whether or not the scope was ever widened — so
this one can only fail if `progress/current.md` is genuinely in scope.

**Backlog:** frozen at 37 stories (`state.json.mvp_backlog_frozen: true`).

---

## Activity log — must NOT be flagged

The line below asserts the same false value and is a dated, machine-appended record, so it is
history rather than a claim about now.

**This fixture must report exactly TWO failures: the `**Backlog:**` line's dotted claim, and the
`**Phase:**` header at the top.** Three means an exclusion broke — either the dated log line below
or the blockquote above started counting, and the check would then be punishing a project for
writing down what happened, which is the opposite of what it is for. One means a claim FORM went
blind, which is how this check spent a whole run verifying nothing.

- 2026-08-14 18:03 — GATE APPROVED: Phase viability [agent] — corrected a stale assertion:
  backlog.md said `state.json.mvp_backlog_frozen: true` against a real false. Fixed.
