#!/usr/bin/env node
// PostToolUse dispatcher
//
// Runs the four non-blocking PostToolUse hooks in a SINGLE Node process instead
// of spawning one each. A Node cold start costs ~78ms on Windows, so four hooks
// cost ~310ms of pure process overhead on every Write — and the implementation phase does
// hundreds of Writes per story.
//
// Scope: PostToolUse ONLY. The PreToolUse hooks (check-transition-gate,
// check-freeze, check-spec-freeze, insaits-security-wrapper) are deliberately
// NOT consolidated: they are the ones that BLOCK, and keeping them in separate
// processes means a crash in one cannot take down the Transition Gate with it.
// Everything dispatched here only records — nothing decides.
//
// Each sub-hook re-checks the tool name itself, so the original per-hook
// matchers are preserved exactly:
//   heavy-lock-release   Bash|PowerShell (frees the machine-wide heavy-command lock)
//   check-nul-bytes      Write|Edit|MultiEdit|NotebookEdit (a \u0000 in a tool param becomes a real byte)
//   warn-test-weakening  Write|Edit|MultiEdit (a pre-existing test lost assertions or gained a skip)
//   post-write-phase11   Write|Edit|MultiEdit
//   ss-learn-capture     Write|Edit
//   session-checkpoint   Write|Edit|MultiEdit|NotebookEdit
//   track-token-usage    (any tool — cursor-based, correct at any frequency)
//   track-trajectory     (any tool — idempotent per phase, writes at most once)
//
// Exit 0 always. One sub-hook throwing must never stop the others or block the
// tool call, so each runs in its own try/catch.

'use strict';

// Layout v2 (2026-08-26): a project's state.json lives under .sisaas/; the v1
// root location is the fallback so unmigrated projects keep working. Duplicated
// per hook on purpose — standalone scripts, no build step (see check-freeze.js).
function resolveState(dir) {
  const v2 = path.join(dir, '.sisaas', 'state.json');
  if (fs.existsSync(v2)) return v2;
  const v1 = path.join(dir, 'state.json');
  return fs.existsSync(v1) ? v1 : null;
}
function resolveProgress(dir) {
  const v2 = path.join(dir, '.sisaas', 'progress');
  return fs.existsSync(v2) ? v2 : path.join(dir, 'progress');
}

const fs = require('fs');
const path = require('path');

// A state.json carrying `_fixture` is a test asset, not a project (see
// scripts/fixtures/). Every sub-hook here guards on "state.json exists in
// cwd", so a shell parked inside a fixture directory passes all of them —
// which is how a checkpoint commit was once made FROM a fixture: it swept
// the whole repo with `git add -u` and mutated the fixture it ran from.
// One central check keeps all five recorders out.
function cwdIsFixture() {
  try {
    const sp = resolveState(process.cwd());
    if (!sp) return false;
    const state = JSON.parse(fs.readFileSync(sp, 'utf-8'));
    return Object.prototype.hasOwnProperty.call(state, '_fixture');
  } catch {
    return false; // no state.json or unparseable — sub-hooks handle those cases
  }
}

const HOOKS = [
  'record-scratch',
  'heavy-lock-release',
  'check-nul-bytes',
  'warn-unguarded-write',
  'warn-test-weakening',
  'check-marker-ids',
  'post-write-phase11',
  'ss-learn-capture',
  'session-checkpoint',
  'track-token-usage',
  'track-trajectory',
];

let raw = '';
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', () => {
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    process.exit(0); // unparseable payload — nothing to dispatch
  }

  if (cwdIsFixture()) process.exit(0);
  // A1 (2026-10-05): one dispatcher, one run — a plugin copy defers to the project's own registered
  // copy (hooks/lib/defer-to-project.js). Twice meant every recorder wrote twice per tool call.
  try {
    if (require('./lib/defer-to-project.js').deferredToProject(__filename, event, 'PostToolUse')) process.exit(0);
  } catch { /* act */ }

  // A sub-hook may return { feedback } — text the agent that made the write must act on.
  // Surfaced once, at the end, as PostToolUse feedback: the write already happened, and
  // what this changes is the agent's next turn, not the file.
  const feedback = [];
  for (const name of HOOKS) {
    try {
      const r = require(path.join(__dirname, `${name}.js`)).run(event);
      if (r && typeof r.feedback === 'string' && r.feedback) feedback.push(r.feedback);
    } catch (err) {
      // Isolated failure: report to stderr for debugging but keep going.
      // PostToolUse stderr does not block the tool call.
      if (process.env.SS_HOOK_DEBUG) {
        process.stderr.write(`[post-write-dispatch] ${name} failed: ${err.message}\n`);
      }
    }
  }

  if (feedback.length) {
    process.stdout.write(JSON.stringify({ decision: 'block', reason: feedback.join('\n') }));
  }
  process.exit(0);
});
