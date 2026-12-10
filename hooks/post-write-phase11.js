#!/usr/bin/env node
// PostToolUse hook — implementation-phase write tracker
//
// After every successful Write/Edit in the implementation phase, appends a timestamped entry
// to progress/current.md so the activity log stays current without the agent
// having to remember to write it manually.
//
// Exit 0 always — this hook is informational, never blocking.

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

const cwd = process.cwd();

// Exported so post-write-dispatch.js can run this in-process instead of paying
// a ~78ms Node cold start per hook. Original matcher: Write|Edit|MultiEdit —
// the tool check below preserves it when called from the dispatcher.
function run(event) {
  if (isSkipped('post-write-phase11', cwd)) return;
  try {
    const tool     = event.tool_name || event.tool || '';
    const input    = event.tool_input || event.input || {};
    const filePath = input.file_path || input.path || '';

    if (!['Write', 'Edit', 'MultiEdit'].includes(tool)) return;
    if (!filePath) return;

    const statePath = resolveState(cwd);
    if (!statePath) return;

    const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
    // Phase names are canonical; legacy projects may still carry numeric 11.
    if (state.current_phase !== 'implementation' && state.current_phase !== 11) return;
    // build-first logs per epic, not per write: hundreds of write lines would bury the build log.
    if (state.build_shape === 'build-first' || state.implementation_mode === 'build-first') return;

    // Find active story from feature_list.json
    let storyId = '';
    try {
      const fl = JSON.parse(fs.readFileSync(path.join(cwd, 'specs', 'feature_list.json'), 'utf-8'));
      const active = (fl.stories || fl).find(s => s.status === 'in_progress' || s.status === 'spec_ready');
      if (active) storyId = active.id || active.story_id || '';
    } catch { /* feature_list unreadable — log anyway */ }

    const currentPath = path.join(resolveProgress(cwd), 'current.md');
    if (!fs.existsSync(currentPath)) return;

    const ts      = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const rel     = path.relative(cwd, filePath).replace(/\\/g, '/');
    const story   = storyId ? ` [${storyId}]` : '';
    const entry   = `\n- ${ts}${story} → ${tool}: \`${rel}\``;

    fs.appendFileSync(currentPath, entry, 'utf-8');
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
