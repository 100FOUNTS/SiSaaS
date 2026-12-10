#!/usr/bin/env node
// PostToolUse hook — Session checkpoint
//
// Periodically commits a WIP snapshot so session continuity survives a crash
// or a context reset, without the agent having to remember to do it. Throttled
// to at most one checkpoint commit every 15 minutes. These commits are meant
// to be squashed when the story/phase closes (the human does this, same as
// any other commit — this hook never force-pushes or rewrites history).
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

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const THROTTLE_MS = 15 * 60 * 1000; // 15 minutes
const cwd = process.cwd();

// ── Machine-log trim for progress/current.md ─────────────────────────────────
//
// The implementation phase appends a timestamped entry to current.md on every
// Write, and nothing pruned the file on disk — session-start already truncates
// what it INJECTS, so the cost was disk and diff noise, growing forever.
//
// The format decision that unblocked automating this: **only machine-appended
// log entries are trimmable** — the `- YYYY-MM-DD HH:MM …` shape (plus indented
// continuations) that check-state-claims already canonicalized as "the log".
// Everything else in the file is the human's: headers, briefing prose, notes
// between entries. A trim that cannot tell those apart eats a founder note, so
// this one moves ONLY log-entry blocks, and moves them to progress/history.md —
// the append-only archive whose whole job is holding what current.md sheds.
const LOG_LINE = /^\s*[-*]\s*\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/;
const KEEP_LOG_ENTRIES = 120;

function trimCurrentLog(projectCwd) {
  try {
    const curPath = path.join(projectCwd, 'progress', 'current.md');
    if (!fs.existsSync(curPath)) return;
    const lines = fs.readFileSync(curPath, 'utf-8').split('\n');

    // Collect log-entry blocks: a timestamped line plus its indented
    // continuations (same wrap handling as check-state-claims — a wrapped
    // entry's tail lines are indented and carry no timestamp of their own).
    const blocks = []; // { start, end } inclusive line indices
    for (let i = 0; i < lines.length; i++) {
      if (!LOG_LINE.test(lines[i])) continue;
      let end = i;
      while (end + 1 < lines.length && /^\s+\S/.test(lines[end + 1]) && !LOG_LINE.test(lines[end + 1])) end++;
      blocks.push({ start: i, end });
      i = end;
    }
    if (blocks.length <= KEEP_LOG_ENTRIES) return;

    const toMove = blocks.slice(0, blocks.length - KEEP_LOG_ENTRIES);
    const moved = [];
    const removeIdx = new Set();
    for (const b of toMove) {
      for (let i = b.start; i <= b.end; i++) { moved.push(lines[i]); removeIdx.add(i); }
    }

    const histPath = path.join(projectCwd, 'progress', 'history.md');
    const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
    fs.appendFileSync(histPath,
      `\n## Log trimmed from current.md — ${stamp} (${toMove.length} entries)\n\n` +
      moved.join('\n') + '\n', 'utf-8');

    const kept = lines.filter((_, i) => !removeIdx.has(i));
    fs.writeFileSync(curPath, kept.join('\n'), 'utf-8');
  } catch { /* a failed trim must never block the checkpoint */ }
}

// Exported so post-write-dispatch.js can run this in-process. Original matcher:
// Write|Edit|MultiEdit|NotebookEdit — the tool check below preserves it.
function run(event) {
  if (isSkipped('session-checkpoint', cwd)) return;
  try {
    // Scope guard — this hook ships inside the SiSaaS plugin and MAKES GIT
    // COMMITS. Without this check it would create WIP commits in every git repo
    // the user opens with the plugin enabled. Only act inside a SiSaaS project.
    // A state.json with `_fixture` is a test asset, not a project: this hook
    // once ran from scripts/fixtures/state-claims-fail/ and its `git add -u`
    // (whole-tree since Git 2.0) committed the harness repo from there. The
    // dispatcher also guards this, but the destructive hook guards itself.
    const spGuard = resolveState(cwd);
    if (!spGuard) return;
    try {
      const s = JSON.parse(fs.readFileSync(spGuard, 'utf-8'));
      if (Object.prototype.hasOwnProperty.call(s, '_fixture')) return;
      // build-first commits at the end of each epic it builds; a WIP commit every 15 minutes on
      // top of that is noise (the field run carried 29 "session checkpoint" commits in two days).
      if (s.build_shape === 'build-first' || s.implementation_mode === 'build-first') return;
    } catch { /* unparseable — fall through, later reads fail open too */ }

    const tool = event.tool_name || event.tool || '';

    if (!['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(tool)) return;

    // Throttle via marker file — checked BEFORE any git spawn, so the common
    // case (throttled) costs no subprocess at all.
    const markerPath = path.join(cwd, '.claude', '.session-checkpoint-last');
    const now = Date.now();
    if (fs.existsSync(markerPath)) {
      const last = parseInt(fs.readFileSync(markerPath, 'utf-8').trim(), 10) || 0;
      if (now - last < THROTTLE_MS) return;
    }

    // Only inside a git repo
    try {
      execSync('git rev-parse --is-inside-work-tree', { cwd, stdio: 'pipe' });
    } catch {
      return;
    }

    // Trim the machine log in progress/current.md BEFORE the status check, so the
    // trimmed state travels inside this same checkpoint commit.
    trimCurrentLog(cwd);

    // Anything to commit? (tracked changes only — untracked files are never
    // swept into a checkpoint, see `git add -u` below)
    const status = execSync('git status --porcelain', { cwd, stdio: 'pipe' }).toString();
    const trackedChanges = status.split('\n').filter(l => l.trim() && !l.startsWith('??'));
    if (trackedChanges.length === 0) return;

    // Build commit body from state.json + progress/current.md
    let phaseLine = 'Phase: unknown';
    try {
      const state = JSON.parse(fs.readFileSync(resolveState(cwd), 'utf-8'));
      phaseLine = `Phase: ${state.current_phase}`;
    } catch { /* no state.json — fine */ }

    let nextSteps = '';
    try {
      const current = fs.readFileSync(path.join(resolveProgress(cwd), 'current.md'), 'utf-8');
      const lines = current.trim().split('\n');
      nextSteps = lines.slice(-5).join('\n');
    } catch { /* no progress/current.md — fine */ }

    const ts = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const body = [
      `chore: session checkpoint (${ts})`,
      '',
      phaseLine,
      '',
      'Recent activity (progress/current.md, last 5 lines):',
      nextSteps || '(none recorded)',
      '',
      'This is a WIP checkpoint — squash when the story/phase closes.',
    ].join('\n');

    fs.mkdirSync(path.join(cwd, '.claude'), { recursive: true });
    const msgPath = path.join(cwd, '.claude', '.session-checkpoint-msg.txt');
    fs.writeFileSync(msgPath, body, 'utf-8');

    // -u (tracked files only): a WIP checkpoint must not sweep in unrelated
    // untracked files the user never intended to commit.
    execSync('git add -u', { cwd, stdio: 'pipe' });
    execSync(`git commit -F "${msgPath}"`, { cwd, stdio: 'pipe' });

    fs.unlinkSync(msgPath);
    fs.writeFileSync(markerPath, String(now), 'utf-8');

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
