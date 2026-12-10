#!/usr/bin/env node
// PostToolUse sub-hook (runs inside post-write-dispatch) — visible disarm warning
//
// Why this exists (2026-08-28). `check-spec-freeze.js` only enforces against stories whose
// status is `in_progress`: `if (impls.length === 0) process.exit(0)`. That is correct — a
// story at `spec_ready` has not been handed to an implementer yet — but it means the scope
// guard is DISARMED whenever no story is marked in_progress, and it disarms *silently*.
//
// It bit on the day it was written. A follow-up moved ownership of
// `specs/feature_list.json` to the leader so two parallel agents could not overwrite each
// other's status rows. The leader then applied the new rule only at CLOSE, not at LAUNCH — so
// two full stories (BILL-03, 15 files; AUTH-03, 136 tasks) were implemented with the guard
// asleep. Nothing bad shipped: the reviewer's post-hoc `git diff` against design.md is the
// backstop and both passed. But for those two stories the "cannot write outside scope"
// guarantee was convention, not mechanism — which is the exact distinction the harness exists
// to keep.
//
// A guard that turns itself off should say so out loud. This reports through the dispatcher's
// feedback channel, so the writing agent — and the leader reading its report — learns on the
// next turn that the write was unguarded, and can set the row and re-check.
//
// It never blocks: the disarm is legitimate (the leader edits code between stories, a repair
// happens outside any story). What it removes is the silence.

'use strict';
const { isSkipped } = require('./lib/guard-mode.js');

const fs = require('fs');
const path = require('path');

const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts|sql|py|go|rs|java|rb|php|css|scss)$/i;

// Mirrors check-spec-freeze's own exemption: harness surfaces are not story-scoped.
function isHarnessPath(rel) {
  return /^(specs|progress|docs|templates|rules|scripts|mcp-configs|\.sisaas)\//.test(rel)
      || /^\.claude\//.test(rel)
      || rel === 'state.json';
}

function findProjectRoot(fromFile) {
  let dir = path.dirname(path.resolve(fromFile));
  for (let i = 0; i < 40; i++) {
    const v2 = path.join(dir, '.sisaas', 'state.json');
    const v1 = path.join(dir, 'state.json');
    if (fs.existsSync(v2) || fs.existsSync(v1)) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

// `sisaas mode set build-first` builds without per-story specs on purpose, so a write with no
// story in_progress is the mode working, not the scope guard asleep. Warning on it would fire on
// every write of the phase.
function isBuildFirst(root) {
  for (const p of [path.join(root, '.sisaas', 'state.json'), path.join(root, 'state.json')]) {
    try {
      if (fs.existsSync(p)) { const st = JSON.parse(fs.readFileSync(p, 'utf-8')); return st.build_shape === 'build-first' || st.implementation_mode === 'build-first'; }
    } catch { return false; }
  }
  return false;
}

// An open direct lane (`sisaas tweak start`) lifts the spec freeze ON PURPOSE — that is the lane —
// and `sisaas tweak done` records the real diff. Calling every write inside it "DISARMED" warned on the
// mechanism working, which is how a warning stops being read (found 2026-10-05: this hook never
// read state.direct_lane). Same state.json resolution as isBuildFirst above.
function laneOpen(root) {
  for (const p of [path.join(root, '.sisaas', 'state.json'), path.join(root, 'state.json')]) {
    try {
      if (fs.existsSync(p)) { const st = JSON.parse(fs.readFileSync(p, 'utf-8')); return !!st.direct_lane; }
    } catch { return false; }
  }
  return false;
}

function readStories(projectRoot) {
  for (const rel of [path.join('specs', 'feature_list.json'), 'feature_list.json']) {
    const p = path.join(projectRoot, rel);
    if (!fs.existsSync(p)) continue;
    try {
      const j = JSON.parse(fs.readFileSync(p, 'utf-8'));
      const list = j.stories || j.features || j.items;
      if (Array.isArray(list)) return list;
    } catch { return null; }   // unparseable — say nothing rather than guess
  }
  return null;
}

function run(event) {
  const tool = event.tool_name || event.tool || '';
  if (!/^(Write|Edit|MultiEdit)$/.test(tool)) return;

  const input = event.tool_input || event.input || {};
  const file = input.file_path;
  if (!file || typeof file !== 'string' || !CODE_EXT.test(file)) return;

  const root = findProjectRoot(file);
  if (isSkipped('warn-unguarded-write', root)) return null;
  if (!root) return;                      // not a SiSaaS project

  const rel = path.relative(root, path.resolve(file)).replace(/\\/g, '/');
  if (isHarnessPath(rel)) return;         // never story-scoped anyway
  if (isBuildFirst(root)) return;         // build-first has no story scope to be disarmed
  if (laneOpen(root)) return;             // the direct lane lifts the freeze deliberately

  const stories = readStories(root);
  if (!stories) return;
  if (stories.some(s => s && s.status === 'in_progress')) return;   // guard is armed

  const ready = stories.filter(s => s && s.status === 'spec_ready').map(s => s.id).join(', ');
  return {
    feedback:
      `Scope guard DISARMED for this write: ${rel} was written while no story is marked ` +
      '`in_progress`, and check-spec-freeze only enforces against in_progress stories.\n' +
      (ready ? `Stories at spec_ready: ${ready}.\n` : '') +
      'If you are implementing one of them, stop and tell ss-leader to set its status before ' +
      'you continue — the CREATE/MODIFY lists are not being enforced right now, so "I stayed ' +
      'in scope" is your word rather than a guarantee. If this write is deliberate leader or ' +
      'repair work between stories, ignore this.',
  };
}

module.exports = { run };

if (require.main === module) {
  let raw = '';
  process.stdin.on('data', c => { raw += c; });
  process.stdin.on('end', () => {
    let r;
    try { r = run(JSON.parse(raw)); } catch { process.exit(0); }
    if (r && r.feedback) process.stderr.write(r.feedback + '\n');
    process.exit(0);
  });
}
