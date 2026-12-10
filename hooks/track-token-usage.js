#!/usr/bin/env node
// PostToolUse hook — native cost tracking (Sprint 9A)
//
// After every tool call, reads any new assistant turns appended to the
// session transcript since the last check, sums their token usage, and
// accumulates it into state.json.token_usage[phase_NN] and, in Build,
// into state.json.token_usage_by_story.
//
// No external services, no API calls — reads the transcript Claude Code
// already writes locally. Exit 0 always, never blocks.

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

const cwd        = process.cwd();
const statePath  = resolveState(cwd) || path.join(cwd, 'state.json');
const cursorPath = path.join(cwd, '.claude', '.token_usage_cursor.json');

function phaseKey(state) {
  const p = state.current_phase;
  return p === null || p === undefined ? 'unknown' : `phase_${String(p).padStart(2, '0')}`
}

// Build is the suffix of PHASE_ORDER starting at implementation in cli/src/lib/state.ts.
const buildPhases = ['implementation', 'testing', 'security', 'deploy', 'delivery', 'growth'];

function isBuildPhase(phase) {
  if (buildPhases.includes(phase)) return true;
  // Legacy projects may still store a phase number (or its string equivalent).
  const legacy = Number(String(phase).trim().replace(/^phase[_-]?/i, ''));
  return Number.isInteger(legacy) && legacy >= 11 && legacy <= 16;
}

function storyKey() {
  try {
    // Match readFeatureList and idOf in cli/src/commands/story.ts.
    const raw = JSON.parse(fs.readFileSync(path.join(cwd, 'specs', 'feature_list.json'), 'utf-8').replace(/^\uFEFF/, ''));
    const stories = Array.isArray(raw) ? raw : raw?.stories ?? raw?.features ?? [];
    if (Array.isArray(stories)) {
      const active = stories.filter(story => story?.status === 'in_progress');
      if (active.length === 1) {
        const id = active[0].id || active[0].story_id;
        if (typeof id === 'string' && id) return id;
      }
    }
  } catch { /* An unreadable feature list leaves the delta unattributed. */ }
  return '_unattributed';
}

function readCursor() {
  try { return JSON.parse(fs.readFileSync(cursorPath, 'utf-8')); } catch { return {}; }
}

function writeCursor(cursor) {
  fs.mkdirSync(path.dirname(cursorPath), { recursive: true });
  fs.writeFileSync(cursorPath, JSON.stringify(cursor, null, 2), 'utf-8');
}

// Exported so post-write-dispatch.js can run this in-process.
//
// This hook is cursor-based: it counts tokens from the transcript since the last
// run, so it is correct at ANY invocation frequency — nothing is lost by firing
// it less often. That is why its matcher was narrowed from "*" (every single
// tool call, ~78ms each) to the write/bash tools.
function run(event) {
  if (isSkipped('track-token-usage', cwd)) return;
  try {
    const transcriptPath = event.transcript_path || '';

    if (!transcriptPath || !fs.existsSync(transcriptPath)) return;
    if (!fs.existsSync(statePath)) return;

    const cursor    = readCursor();
    const lastLines = cursor[transcriptPath] || 0;

    const lines = fs.readFileSync(transcriptPath, 'utf-8').split('\n').filter(Boolean);
    if (lines.length <= lastLines) return;

    let tokens = 0;
    for (const line of lines.slice(lastLines)) {
      try {
        const entry = JSON.parse(line);
        const usage = entry?.message?.usage;
        if (entry.type === 'assistant' && usage) {
          // ── `cache_read_input_tokens` is deliberately NOT summed ───────────────────
          //
          // It is the cached prefix re-read on every turn — the SAME context counted again
          // each time. Summing it makes the total grow with the square of the conversation
          // length rather than with the work done, which is not a cost metric, it is a
          // transcript-length metric wearing one.
          //
          // Measured on one phase: the counter went 163,878 → 3,966,897 while the subagent
          // that did the work reported 45,794. A ~47x inflation, and the number was used to
          // compare phases against baselines.
          //
          // What is summed is what the phase actually caused to be produced or newly cached:
          // fresh input, output, and cache creation. Cache reads are a saving, not a spend —
          // charging them here made an optimisation look like a regression.
          tokens += (usage.input_tokens || 0)
                  + (usage.output_tokens || 0)
                  + (usage.cache_creation_input_tokens || 0);
        }
      } catch { /* skip malformed line */ }
    }

    cursor[transcriptPath] = lines.length;
    writeCursor(cursor);

    if (tokens === 0) return;

    const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
    const key   = phaseKey(state);
    state.token_usage = state.token_usage || {};
    state.token_usage[key] = (state.token_usage[key] || 0) + tokens;
    if (isBuildPhase(state.current_phase)) {
      const id = storyKey();
      const usage = state.token_usage_by_story;
      const byStory = usage && typeof usage === 'object' && !Array.isArray(usage) ? usage : {};
      const previous = Object.hasOwn(byStory, id) ? byStory[id] : 0;
      state.token_usage_by_story = { ...byStory, [id]: (Number.isFinite(previous) ? previous : 0) + tokens };
    }
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf-8');

  } catch { /* fail open — never block */ }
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
