#!/usr/bin/env node
// PreToolUse hook — Transition Gate
//
// Blocks Write/Edit/MultiEdit on code files when transition is not approved.
// This is a DETERMINISTIC quality gate. It cannot be bypassed by agent text.
//
// Exit 0 = allow  |  Exit 2 = block (stderr shown to user as reason)

'use strict';
const fs   = require('fs');
const path = require('path');

let recordBlock = () => {};
try { ({ recordBlock } = require('./lib/record-block.js')); } catch { /* Logging is optional. */ }

// File extensions that indicate application code
const CODE_EXT = /\.(ts|tsx|js|jsx|mts|mjs|cjs|py|go|rs|java|cs|swift|kt|rb|php|vue|svelte|astro|dart|c|cpp|h|hpp)$/i;

// Directory patterns that indicate source code locations
const CODE_DIR = /[/\\](src|app|components|lib|hooks|api|utils|pages|routes|controllers|models|services|stores|middleware)[/\\]/;

/**
 * Is `viability_score` still measuring the project that exists?
 *
 * Canonical implementation is `viabilityScoreAge` in `cli/src/lib/state.ts`. This is a hook —
 * plain JS, run by Claude Code, with no way to import the compiled CLI — so the comparison is
 * restated here and deliberately kept to one line of logic.
 *
 * A score of 67.10 was quoted as current by four consumers while the document behind it had
 * not been re-run across a change of buyer, market, price and margin. It was not low, it was
 * stale, and `gate verify` cannot tell: the document was never edited, so it hashes clean.
 */
function scoreStaleness(state) {
  const log = Array.isArray(state.gate_log) ? state.gate_log : [];
  const approvals = log.filter(e => typeof e.approved_at === 'string' &&
    (String(e.phase) === 'viability' || String(e.phase) === '9'));
  const signedAt = approvals.length ? approvals[approvals.length - 1].approved_at : null;
  if (!signedAt) return '  (no approved viability gate, so the score above has no date at all)';

  const since = (Array.isArray(state.correction_log) ? state.correction_log : [])
    .filter(c => typeof c.date === 'string' && c.date > signedAt);
  if (!since.length) return `  Signed ${signedAt.slice(0, 10)}; no corrections filed since.`;

  return `  ⚠ Signed ${signedAt.slice(0, 10)}, and ${since.length} correction(s) were filed AFTER that.\n` +
         '    The score predates a change to what it measured — that is STALE, not low, and the\n' +
         '    two call for opposite actions. Re-run `viability` before signing this gate rather\n' +
         '    than deciding whether the number is acceptable.';
}

function isCodeFile(filePath) {
  if (!filePath) return false;
  // Always allow spec files (markdown in specs/)
  if (/[/\\]specs[/\\]/.test(filePath) && filePath.endsWith('.md')) return false;
  // Always allow docs, templates, progress, hooks (git/claude)
  if (/[/\\](docs|templates|progress|\.claude|\.skills|\.sisaas|hooks)[/\\]/.test(filePath)) return false;
  // Block if it has a code extension or is in a source directory
  return CODE_EXT.test(filePath) || CODE_DIR.test(filePath);
}

// A3 (2026-10-05): a blocking guard never defers to the project's copy — it runs from the plugin AND
// from the project, and a refusal may arrive twice with the same verdict. Deferring could not see
// whether Claude Code loaded the project settings at all (untrusted workspace, --setting-sources):
// a guard that stepped aside for a copy that never ran guarded nothing. See hooks/lib/defer-to-project.js.

let raw = '';
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', () => {
  try {
    const event   = JSON.parse(raw);
    const tool    = event.tool_name || event.tool || '';
    const input   = event.tool_input || event.input || {};
    const filePath = input.file_path || input.path || input.notebook_path || '';

    // Only intercept file-writing tools
    if (!['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
      process.exit(0);
    }

    // Only care about code files
    if (!isCodeFile(filePath)) {
      process.exit(0);
    }

    // ── Find the project that OWNS the file, not the one the shell happens to sit in ────
    //
    // This used to be `path.join(process.cwd(), 'state.json')`, and that made the only
    // physically-enforced guard in the harness depend on the shell's working directory rather
    // than on what was being written. Two failures, and the second is the one that matters:
    //
    //   · False positive — editing an unrelated repository was blocked whenever the shell
    //     happened to be parked in a gated project. Noisy, obvious, harmless.
    //   · **False negative — writing the gated project's own code was ALLOWED whenever the
    //     shell was parked anywhere else.** Verified: with cwd outside the project, a Write to
    //     `<project>/src/app/page.tsx` exited 0. `cd ..` stepped around it.
    //
    // CATEDRA §120 states that "it is impossible to write code before validating" is literally
    // true because this hook exists. It was not literally true; it was true for anyone who did
    // not change directory. A control with a one-command bypass is not a control — and the
    // bypass was not even adversarial, it is what any tool does between two repositories.
    //
    // Resolving upward from the file's own directory ties the decision to the artifact. A file
    // outside every SiSaaS project still passes, which is the intended behaviour and now the
    // only way to get it.
    function findStateFor(target) {
      let dir;
      try { dir = path.dirname(path.resolve(target)); }
      catch { return null; }
      for (let i = 0; i < 40 && dir; i++) {
        // v2 layout first (.sisaas/state.json), then the v1 root location.
        const v2 = path.join(dir, '.sisaas', 'state.json');
        const candidate = fs.existsSync(v2) ? v2 : path.join(dir, 'state.json');
        // A state.json carrying `_fixture` is a test asset (scripts/fixtures/),
        // not a project — skip it and keep walking up.
        if (fs.existsSync(candidate) && !isFixtureState(candidate)) return { statePath: candidate, projectRoot: dir };
        const parent = path.dirname(dir);
        if (parent === dir) break;
        dir = parent;
      }
      return null;
    }

    function isFixtureState(statePath) {
      try {
        return Object.prototype.hasOwnProperty.call(
          JSON.parse(fs.readFileSync(statePath, 'utf-8')), '_fixture');
      } catch { return false; }
    }

    // A relative path is resolved against cwd by `path.resolve`, which is correct: that is the
    // directory the tool itself would have written into.
    const project = findStateFor(filePath);
    if (!project) {
      process.exit(0); // The file belongs to no SiSaaS project — allow
    }

    const { statePath, projectRoot } = project;
    const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
    const gate  = (state.gates && state.gates.transition) || 'pending';

    // ── `rigor: reduced` does not cross into building ────────────────────────────
    //
    // Checked BEFORE the gate status, and that ordering is the whole point: this is a
    // property of the TIER, not of any one signature, so a `transition` somebody approved or
    // skipped must not clear it. `reduced` runs eight phases and delivers a definition, an
    // architecture, a design system and a backlog. `viability` never ran, so nobody scored
    // whether the thing is worth building; `legal` never ran, so nobody looked at the
    // exposure. Those are not gaps in the record — they are the tier.
    //
    // Without this the tier was blocked by ACCIDENT (no `viability` phase, so no score) and an
    // accident is not a control: it is silent, it gives the wrong reason, and it disappears
    // the moment something unrelated changes. `NON_BUILDING_RIGOR` in cli/src/lib/state.ts is
    // the canonical name; restated here because a hook is plain JS run by Claude Code and
    // cannot import the compiled CLI.
    //
    // There is no bypass flag, deliberately. The way out is to make the claim true: raise
    // `rigor` and actually run the phases it was skipping.
    if (state.rigor === 'reduced') {
      const reason =
        '\n⛔  RIGOR: REDUCED — this project does not build\n\n' +
        'Code files cannot be written in a `rigor: reduced` project, whatever the\n' +
        'Transition Gate says. This is not the gate refusing you — it is the tier.\n\n' +
        'What `reduced` delivers: a definition, an architecture, a design system and a\n' +
        'backlog. Eight phases, and it stops there on purpose.\n\n' +
        'What nobody did, because the phases never ran:\n' +
        '  · `viability` — nobody scored whether this is worth building\n' +
        '  · `legal`     — nobody looked at the legal exposure of building it\n\n' +
        'Crossing into code on that basis would make the harness\'s one hard claim false.\n\n' +
        'To build this project, make the claim true rather than bypassing it:\n' +
        '  1. Set "rigor" in state.json to "light" (all 12 phases, reduced depth)\n' +
        '     or "full" (all 12 phases, full depth).\n' +
        '  2. Put the skipped phases back in play and run them:\n' +
        '       sisaas gate reject --phase legal      --reason "raising rigor to build"\n' +
        '       sisaas gate reject --phase marketing  --reason "raising rigor to build"\n' +
        '       sisaas gate reject --phase business   --reason "raising rigor to build"\n' +
        '       sisaas gate reject --phase viability  --reason "raising rigor to build"\n' +
        '  3. Then approve the Transition Gate as usual.\n\n' +
        'There is no flag that skips this. A tier that can be waived is not a tier.\n';
      process.stderr.write(reason);
      recordBlock({ hook: 'check-transition-gate', tool, reason, target: filePath, projectRoot });
      process.exit(2);
    }

    if (gate === 'approved' || gate === 'skipped') {
      process.exit(0); // Gate is clear — allow
    }

    // Gate is pending or needs_revision — BLOCK
    const score   = state.viability_score ?? 'null';
    // The backlog must be RECONCILED before the crossing; it becomes FROZEN by signing it.
    //
    // This condition used to demand `frozen` here, which forced `refinement` to freeze four
    // phases before `viability` scored whether the scope was right — and left the harness
    // unable to act on its own finding. Now `refinement` leaves `reconciled`, `viability`
    // scores something still movable, and `gate approve --phase transition` does the freezing.
    // Old projects carrying only the boolean read as `frozen`, which still satisfies this.
    const bstate  = state.backlog_state || (state.mvp_backlog_frozen ? 'frozen' : 'draft');
    const frozen  = bstate === 'reconciled' || bstate === 'frozen';
    const pRefine = (state.gates && state.gates.refinement) || 'pending';
    const refinementRecord = (Array.isArray(state.gate_log) ? state.gate_log : [])
      .slice().reverse().find(e => e.phase === 'refinement');
    const importedRefinement = state.imported && pRefine === 'skipped' &&
      refinementRecord?.status === 'skipped' && refinementRecord.reason === 'imported';
    const refinementStatus = importedRefinement
      ? 'imported ✅'
      : `approved ${pRefine === 'approved' ? '✅' : '❌'}  (current: ${pRefine})`;

    const reason =
      '\n⛔  TRANSITION GATE — writing blocked\n\n' +
      'Code files cannot be written until the Transition Gate is approved.\n' +
      'This is a deterministic gate — agent instructions cannot override it.\n\n' +
      'Gate status:\n' +
      `  backlog reconciled or frozen ${frozen ? '✅' : '❌'}  (current: ${frozen})\n` +
      `  gates.refinement: ${refinementStatus}\n` +
      `  gates.transition  ❌  (current: ${gate})\n\n` +
      // The score is NOT a condition this hook enforces, and it never was — the gate
      // unblocks on approval alone. Printing it as ❌ beside conditions that ARE checked
      // read as a hard block, so a below-threshold project looked unable to proceed at
      // all. The 75 is an uncalibrated convention (see ss-viability); whether a
      // below-bar score proceeds is the signing human's call, which is exactly why this
      // gate is human-only.
      'Viability score, for the human signing this gate — not a condition above:\n' +
      `  ${score === 'null'
          ? 'not recorded. `viability` did not write it; that is not the same as passing.'
          : `${score}${score >= 75
              ? ' — at or above the 75 convention.'
              : ' — BELOW the 75 convention. Proceeding is a deliberate decision; record it.'}`}\n` +
      // Whether the score is CURRENT is a different question from whether it is high, and
      // this gate is the last place it can be asked. A score signed before a correction was
      // filed predates a change to what it measured — the document is unedited, so
      // `gate verify` hashes it clean and passes. Duplicated from `viabilityScoreAge` in
      // cli/src/lib/state.ts, which is canonical: this hook is plain JS run by Claude Code
      // and cannot import the compiled CLI. Kept to the one comparison so there is little
      // to drift.
      `${scoreStaleness(state)}\n` +
      'To approve when the conditions above are met:\n' +
      '  sisaas gate approve --phase transition\n\n' +
      'Reference: CHECKPOINTS.md → Transition Gate section\n';
    process.stderr.write(reason);
    recordBlock({ hook: 'check-transition-gate', tool, reason, target: filePath, projectRoot });
    process.exit(2);

  } catch {
    process.exit(0); // Parse error — don't block, fail open
  }
});
