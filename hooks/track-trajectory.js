#!/usr/bin/env node
// PostToolUse hook — trajectory index (Sprint 14O)
//
// The twelfth harness-engineering primitive is observability of the PATH, not
// just the outcome. state.json records results — token_usage, gate_log,
// correction_log, retro metrics. None of them answer "what did the agent read
// before it decided that?", which is the question you actually have when a
// phase goes wrong.
//
// The obvious implementation is a hook that appends every tool call to a log.
// That is the wrong one, twice over:
//
//   1. Claude Code already writes the full trajectory — the session transcript
//      contains every tool_use with its input, in order. Re-recording it from a
//      hook duplicates data that already exists, which is the silent-drift
//      failure this project keeps paying for (see CATEDRA §69).
//
//   2. The PostToolUse matcher would have to widen to every tool to catch Read
//      and Grep — the two that matter most for "what did it look at" — and that
//      is a ~78ms Node cold start on every single tool call.
//
// So this hook records only what the transcript cannot know: WHICH PHASE was
// active while a given transcript was being written. That mapping lives nowhere
// else, is a few bytes, and is written at most once per phase per session.
// `sisaas trajectory` reads the transcript itself.
//
// Exit 0 always. Records nothing outside a SiSaaS project.

'use strict';
const { isSkipped } = require('./lib/guard-mode.js');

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

const fs   = require('fs');
const path = require('path');

const cwd       = process.cwd();
const statePath = resolveState(cwd) || path.join(cwd, 'state.json');
const indexPath = path.join(cwd, '.claude', '.trajectory-index.json');

function readIndex() {
  try { return JSON.parse(fs.readFileSync(indexPath, 'utf-8')); } catch { return {}; }
}

// Exported so post-write-dispatch.js runs this in-process alongside the other
// recording hooks.
function run(event) {
  if (isSkipped('track-trajectory', cwd)) return;
  try {
    const transcript = event.transcript_path || '';
    if (!transcript) return;
    if (!fs.existsSync(statePath)) return;   // not a SiSaaS project — do nothing

    const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
    const phase = state.current_phase;
    if (phase === null || phase === undefined) return;

    const index = readIndex();
    const entry = index[transcript];

    // One write per (transcript, phase) pair. A session that stays in one phase
    // writes this file exactly once no matter how many tool calls it makes.
    if (entry && entry.phase === phase) return;

    index[transcript] = {
      phase,
      // A session can cross a gate. Keeping the first and last phase seen means
      // `sisaas trajectory` can say so instead of silently attributing the whole
      // session to whichever phase happened to be current at the end.
      first_phase: entry ? entry.first_phase : phase,
      project: state.project || '',
      seen_at: new Date().toISOString(),
    };

    fs.mkdirSync(path.dirname(indexPath), { recursive: true });
    fs.writeFileSync(indexPath, JSON.stringify(index, null, 2), 'utf-8');

  } catch { /* fail open — never block a tool call */ }
}

module.exports = { run };

// Standalone entry — still works when invoked directly (older projects, testing)
if (require.main === module) {
  let raw = '';
  process.stdin.on('data', chunk => { raw += chunk; });
  process.stdin.on('end', () => {
    try { run(JSON.parse(raw)); } catch { /* fail open */ }
    process.exit(0);
  });
}
