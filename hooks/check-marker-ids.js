#!/usr/bin/env node
/**
 * PostToolUse sub-hook (run by post-write-dispatch.js) — a `[NEEDS CLARIFICATION]` marker
 * written without an `ask:<id>` is reported at WRITE time, to the agent that just wrote it.
 *
 * Why here and not only at the gate. The Brief block tells every phase agent: register the
 * question first (`sisaas ask add`), then write the marker as
 * `[NEEDS CLARIFICATION: ask:<id> — …]`. In the first auto-mode intake, 3 of 6 markers went
 * out without an id — and one of them was work owed to `market`, not a founder question. The
 * gate caught it hours later, in the orchestrator's context, with the phase agent gone. The
 * cheapest moment to fix a marker is the turn it was written, by the agent holding the reason.
 *
 * Returns `{ feedback }` for the dispatcher to surface, or null. Never throws, never blocks
 * the write — the file is already on disk; what changes is what the agent does next.
 */
'use strict';
const { isSkipped } = require('./lib/guard-mode.js');
const fs = require('fs');
const path = require('path');

const MARK = '[NEEDS CLARIFICATION';
const TAGGED = /^\[NEEDS CLARIFICATION:\s*ask:[A-Za-z0-9_-]+/;

// Whose file is this? Walk up from the file's own directory, never from cwd — the same
// resolution check-transition-gate.js and check-freeze.js use, duplicated because hooks are
// standalone scripts with no build step. A `_fixture` state is a test asset: keep walking.
//
// Why it is here: the feedback says an unregistered marker "blocks this phase's gate", which
// is only true for a file inside a SiSaaS project. On 2026-10-04 this fired on a Claude memory
// file under ~/.claude/projects/…/memory/ — no project, no phase, no gate. An advisory that
// fires where its own reason does not hold is the one people learn to skip.
function findProjectRoot(file) {
  let dir;
  try { dir = path.dirname(path.resolve(file)); } catch { return false; }
  for (let i = 0; i < 40 && dir; i++) {
    const v2 = path.join(dir, '.sisaas', 'state.json');
    const candidate = fs.existsSync(v2) ? v2 : path.join(dir, 'state.json');
    if (fs.existsSync(candidate)) {
      let fixture = false;
      try { fixture = Object.prototype.hasOwnProperty.call(JSON.parse(fs.readFileSync(candidate, 'utf-8')), '_fixture'); }
      catch { /* unparseable state is still a project — let the gate say what is wrong */ }
      if (!fixture) return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return false;
}

function run(event) {
  const input = event.tool_input || event.input || {};
  const file = input.file_path || input.path;
  if (!file || !/\.md$/i.test(file) || !fs.existsSync(file)) return null;
  const root = findProjectRoot(file);
  if (!root || isSkipped('check-marker-ids', root)) return null;
  // The harness's own process docs and templates QUOTE the convention; a marker there is
  // the convention describing itself, not a gap in a deliverable.
  // Both separators. On Windows the tool hands over `…\.sisaas\progress\history.md`, so a
  // forward-slash-only test never matched and this exemption silently did nothing there —
  // every append to the append-only history log re-reported the SAME historical marker,
  // quoted inside a 2026-08-29 entry about markers that were closed weeks ago (the field run,
  // 2026-09-07). Advisory noise that repeats forever is how an advisory stops being read.
  // Every other hook in this directory already writes `[/\\]`; this one was the outlier.
  if (/[/\\]\.sisaas[/\\]/.test(file)) return null;

  const bad = [];
  fs.readFileSync(file, 'utf-8').split('\n').forEach((line, i) => {
    const at = line.indexOf(MARK);
    // Only the convention's own placeholders count as quotes (same rule as gate.ts) — a live
    // marker wrapped in backticks is still a live marker.
    if (at < 0) return;
    if (line[at - 1] === '`' && /^\[NEEDS CLARIFICATION: (ask:<id>|the question)/.test(line.slice(at))) return;
    if (!TAGGED.test(line.slice(at))) bad.push(i + 1);
  });
  if (bad.length === 0) return null;

  return {
    feedback:
      `${file}: ${bad.length} [NEEDS CLARIFICATION] marker(s) with no ask id (line${bad.length > 1 ? 's' : ''} ${bad.join(', ')}). ` +
      'Register each one FIRST — sisaas ask add --id <slug> --question "…" --phase <this phase> ' +
      '--closable-by founder|harness|post_build — then rewrite it as [NEEDS CLARIFICATION: ask:<slug> — …]. ' +
      'An unregistered marker blocks this phase\'s gate in every mode; a registered one is carried to whoever can close it.',
  };
}

module.exports = { run };
