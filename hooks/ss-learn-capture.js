#!/usr/bin/env node
// PostToolUse hook — SiSaaS Continuous Learning capture
//
// Pipeline 1 — Harness learning (from state.json):
//   Captures correction_log entries and gate changes → proposes phase file improvements
//
// Pipeline 2 — Playbook learning (from implementation/security/deploy files):
//   Captures implementation blockers, security-phase findings, deploy incidents
//   → proposes additions to docs/operations/playbook.md
//
// Provenance records source kind, project-relative real path, a fingerprint of the exact
// idempotency input, and evidenced pid resolution. Legacy cache ids resolve as unknown.
// Replay safety: a kill between append and cursor write used to duplicate observations.
// Source ids in the retained log make that replay a no-op; the cursor still prevents
// replay of state history older than the two retained generations.
// A global directory lock serializes read/decide/append/rotation/cursor and registry writes.
// Publish a PREPOPULATED directory by rename: unlike an expiring O_EXCL file, stale
// reclaimers cannot unlink a replacement lock (rmdir only removes EMPTY directories).
// Owner filename = OS pid, creation time and nonce; never evict a live/unknown pid.
// Dead owners are recoverable immediately; empty locks age out after 30 s.
// Contention waits at most 200 ms, then skips without advancing a cursor; next event retries.
// Exit 0 always — advisory, bounded lock wait. Local filesystems, cooperating hook copies;
// deleting both logs and cursors still destroys replay evidence. No native dependencies.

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

const fs     = require('fs');
const path   = require('path');
const os     = require('os');
const crypto = require('crypto');

const LEARNING_DIR = path.join(os.homedir(), '.claude', 'ss-learning');
const OBS_FILE     = path.join(LEARNING_DIR, 'observations.jsonl');
const META_FILE    = path.join(LEARNING_DIR, 'projects.json');

const LOCK_DIR = path.join(LEARNING_DIR, 'capture.lock');
const LOCK_WAIT_MS = 200;
const LOCK_STALE_MS = 30000;

function acquireCaptureLock() {
  ensureDir(LEARNING_DIR);
  const owner = `${process.pid}-${Date.now()}-${crypto.randomBytes(12).toString('hex')}`;
  const candidate = path.join(LEARNING_DIR, `.capture-${owner}`);
  fs.mkdirSync(candidate);
  let published = false;
  try {
    fs.writeFileSync(path.join(candidate, owner), '', { flag: 'wx' });
    const deadline = performance.now() + LOCK_WAIT_MS;
    const sleeper = new Int32Array(new SharedArrayBuffer(4));
    do {
      try {
        // POSIX cannot replace a nonempty directory; Windows also refuses existing
        // targets. Each owner file is unique, including across PID reuse.
        fs.renameSync(candidate, LOCK_DIR);
        published = true;
        return () => {
          fs.unlinkSync(path.join(LOCK_DIR, owner));
          try { fs.rmdirSync(LOCK_DIR); } catch { /* already replaced by a new owner */ }
        };
      } catch (err) {
        if (!['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes(err.code)) throw err;
      }
      try {
        const names = fs.readdirSync(LOCK_DIR);
        for (const name of names) {
          const match = /^(\d+)-(\d+)-[a-zA-Z0-9]+$/.exec(name);
          if (!match || Number(match[1]) <= 0) continue;
          let dead = false;
          try { process.kill(Number(match[1]), 0); }
          catch (err) { dead = err.code === 'ESRCH'; } // EPERM means unknown, not dead
          if (dead) {
            // Only this dead owner's unique name; NEVER recursively remove a lock.
            try { fs.unlinkSync(path.join(LOCK_DIR, name)); } catch {}
          }
        }
        if (names.length || Date.now() - fs.statSync(LOCK_DIR).mtimeMs >= LOCK_STALE_MS) {
          try { fs.rmdirSync(LOCK_DIR); } catch { /* live owner or concurrent recovery */ }
        }
      } catch { /* disappeared, or unreadable: retry within the same budget */ }
      const remaining = deadline - performance.now();
      if (remaining <= 0) break;
      Atomics.wait(sleeper, 0, 0, Math.min(10, remaining));
    } while (performance.now() < deadline);
    return null;
  } finally {
    if (!published) {
      try { fs.unlinkSync(path.join(candidate, owner)); } catch {}
      try { fs.rmdirSync(candidate); } catch {}
    }
  }
}

const BLOCKER_RE    = /BLOCKER|blocker|could not implement|cannot be implemented|workaround:/i;
const SECURITY_RE   = /critical|high|vulnerability|exposed|injection|missing.*auth|no.*rls/i;
const INCIDENT_RE   = /deploy.*fail|failed.*deploy|rollback|incident|down\b|production.*error/i;

function ensureDir(p) {
  if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
}

const ID_CACHE_FILE = path.join(LEARNING_DIR, 'id-cache.json');

// Computing the project id spawns `git remote get-url` — too expensive to pay
// on every Write/Edit. Cache the cwd→id mapping in a small file so the git
// spawn happens once per project, not once per event.
function projectId(cwd) {
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(ID_CACHE_FILE, 'utf-8')); } catch {}
  if (cache[cwd]) {
    const evidence = cache.__resolution && cache.__resolution[cwd];
    return { id: cache[cwd], method: evidence && evidence.id === cache[cwd] && ['remote', 'directory'].includes(evidence.method) ? evidence.method : 'unknown' };
  }

  let id;
  let method = 'directory';
  try {
    const { execSync } = require('child_process');
    const remote = execSync('git remote get-url origin', { cwd, stdio: ['pipe','pipe','pipe'] })
      .toString().trim();
    if (remote) { id = crypto.createHash('sha256').update(remote).digest('hex').slice(0, 12); method = 'remote'; }
  } catch {}
  if (!id) id = crypto.createHash('sha256').update(cwd).digest('hex').slice(0, 12);

  try {
    ensureDir(LEARNING_DIR);
    cache[cwd] = id;
    cache.__resolution = cache.__resolution || {};
    cache.__resolution[cwd] = { id, method };
    fs.writeFileSync(ID_CACHE_FILE, JSON.stringify(cache, null, 2), 'utf-8');
  } catch {}
  return { id, method };
}

// Redact BEFORE persisting (engram v3.7.1 #2361). This store is global and cross-project, and every
// free-text field below is copied out of a project file — a security audit's findings quote the very
// secret they found. Credential shapes become `[REDACTED:<kind>]`, `<private>` blocks vanish, the
// sentence around stays readable. The shape list is hooks/lib/secret-shapes.js, shared with
// check-mcp-secrets.js. A hook that records must not break, so this never throws; and when the
// redactor is missing or fails, the field is DROPPED — a raw write on failure would make a broken
// redactor identical to none, and these fields are exactly where a secret would be.
const FREE_TEXT = ['what', 'pattern', 'cascade', 'content', 'findings', 'provenance'];
let redactText = null;
try { redactText = require('./lib/secret-shapes.js').redact; } catch { /* stale project copy without lib/ */ }

function scrub(v) {
  if (typeof v === 'string') {
    const r = redactText ? redactText(v) : null;
    return typeof r === 'string' ? r : '[REDACTED:unavailable]';
  }
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v)) o[k] = scrub(v[k]);
    return o;
  }
  return v;
}

function redactEntry(entry) {
  try {
    const out = {};
    for (const k of Object.keys(entry)) {
      // No redactor at all: drop the free text outright, keep the structural fields AS THEY ARE.
      // (Scrubbing them too would turn ts/pid/event into '[REDACTED:unavailable]' and leave an
      // observation nothing can attribute, filter or date.)
      if (!redactText) { if (!FREE_TEXT.includes(k)) out[k] = entry[k]; continue; }
      out[k] = scrub(entry[k]);
    }
    return out;
  } catch {
    // Could not even walk the entry — keep only its identity, none of its text.
    return { ts: entry && entry.ts, pid: entry && entry.pid, project: '[REDACTED:unavailable]', event: entry && entry.event, id: entry && entry.id };
  }
}

// Fingerprint the exact §159 source input, without copying its full (possibly secret) body.
function provenance(kind, file, source, method) {
  return { source_kind: kind, source_path: path.relative(fs.realpathSync(process.cwd()), fs.realpathSync(file)).replace(/\\/g, '/'),
    source_record: crypto.createHash('sha256').update(JSON.stringify(source)).digest('hex'), pid_resolution: method };
}

// Both lexical traversal and symlink escapes are excluded before any project data is read.
function insideProject(file) {
  const root = fs.realpathSync(process.cwd());
  if (file.split(/[\\/]/).includes('..')) return false;
  const rel = path.relative(root, fs.realpathSync(file));
  return !!rel && !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
}

function eventId(pid, kind, source) {
  return crypto.createHash('sha256').update(JSON.stringify([pid, kind, source])).digest('hex');
}

function appendObs(entry) {
  // Check before rotation: the last append may have survived a lost watermark.
  // Old lines without ids remain valid; malformed/partial lines carry no identity.
  for (const file of [OBS_FILE, OBS_FILE + '.1']) {
    let text;
    try { text = fs.readFileSync(file, 'utf-8'); }
    catch (err) { if (err.code === 'ENOENT') continue; throw err; }
    for (const line of text.split('\n')) {
      let prior;
      try { prior = JSON.parse(line); } catch { continue; }
      if (entry.id && prior && prior.id === entry.id) return;
    }
  }
  entry = redactEntry(entry);
  ensureDir(LEARNING_DIR);
  // Rotation — this file grows with every correction, gate revision, blocker,
  // security finding and deploy incident, from EVERY project, forever; nothing
  // pruned it. At 5 MB the current file moves aside (one generation kept) and
  // a fresh one starts. /ss-learn reads only OBS_FILE, so rotated history is
  // still on disk for a human but out of the analysis window — patterns old
  // enough to have rotated twice are patterns nobody acted on.
  try {
    const st = fs.statSync(OBS_FILE);
    if (st.size > 5 * 1024 * 1024) fs.renameSync(OBS_FILE, OBS_FILE + '.1');
  } catch { /* no file yet — nothing to rotate */ }
  fs.appendFileSync(OBS_FILE, JSON.stringify(entry) + '\n', 'utf-8');
}

function updateProjectRegistry(id, name, cwd, state) {
  ensureDir(LEARNING_DIR);
  let reg = {};
  try { reg = JSON.parse(fs.readFileSync(META_FILE, 'utf-8')); } catch {}
  // archetype and core make the store queryable by project SHAPE — `ss-memory.js query
  // --archetype ecommerce` is how a new project inherits what the last one of its kind
  // paid to learn. Observations do not carry them (they are project facts, not event
  // facts); the registry is the join.
  const archetype = (state && (state.archetype || state.archetype_hint)) || '';
  const core      = (state && state.core) || '';
  // Only rewrite projects.json when something changed — rewriting it on
  // every Write/Edit event is wasted I/O for an already-registered project.
  const cur = reg[id];
  if (cur && cur.name === name && cur.cwd === cwd &&
      cur.archetype === archetype && cur.core === core) return;
  reg[id] = { name, cwd, archetype, core, last_seen: new Date().toISOString().slice(0, 10) };
  fs.writeFileSync(META_FILE, JSON.stringify(reg, null, 2), 'utf-8');
}

function readState(cwd) {
  try {
    const p = resolveState(cwd) || path.join(cwd, 'state.json');
    return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf-8')) : null;
  } catch { return null; }
}

// ── Pipeline 1: state.json ────────────────────────────────────────────────────
function captureStateChanges(state, pid, pname, ts, filePath, method) {
  const capturedPath = path.join(LEARNING_DIR, `captured_${pid}.json`);
  let captured = { corrections: 0, gates_revision: [], completed: false };
  try { captured = JSON.parse(fs.readFileSync(capturedPath, 'utf-8')); } catch {}

  const corrLog = state.correction_log || [];

  // New correction_log entries
  for (let i = captured.corrections; i < corrLog.length; i++) {
    const c = corrLog[i];
    appendObs({ ts, pid, project: pname, event: 'correction', id: eventId(pid, 'correction', [i, c]),
      provenance: provenance('correction_log', filePath, [i, c], method),
      phase: c.phase, what: c.what, category: c.category || 'other',
      pattern: c.pattern || '', cascade: c.updates_required || [] });
  }

  // Gate → needs_revision transitions
  const gates = state.gates || {};
  for (const [gate, status] of Object.entries(gates)) {
    if (status === 'needs_revision' && !captured.gates_revision.includes(gate)) {
      // Gate keys ARE phase names — store the name itself as the phase value.
      appendObs({ ts, pid, project: pname, event: 'gate_revision', id: eventId(pid, 'gate_revision', gate),
        provenance: provenance('gate_log', filePath, gate, method),
        gate, phase: gate });
      captured.gates_revision.push(gate);
    }
  }

  // Project completion
  if (gates.deploy === 'approved' && !captured.completed) {
    const corrsByPhase = {};
    for (const c of corrLog) corrsByPhase[c.phase] = (corrsByPhase[c.phase] || 0) + 1;
    appendObs({ ts, pid, project: pname, event: 'project_complete', id: eventId(pid, 'project_complete', 'deploy'),
      provenance: provenance('project_complete', filePath, 'deploy', method),
      viability_score: state.viability_score,
      corrections_by_phase: corrsByPhase,
      total_corrections: corrLog.length,
      skipped_tools: state.skipped_tools || [],
      start_phase: state.start_phase || 0 });
    captured.completed = true;
  }

  captured.corrections = corrLog.length;
  fs.writeFileSync(capturedPath, JSON.stringify(captured, null, 2), 'utf-8');
}

// ── Pipeline 2a: implementation session snapshots ───────────────────────────────────
function capturePhase11Session(filePath, pid, pname, ts, method) {
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines   = content.split('\n');

  // Extract lines around BLOCKER markers (±3 lines context)
  const blockerLines = [];
  for (let i = 0; i < lines.length; i++) {
    if (BLOCKER_RE.test(lines[i])) {
      const start = Math.max(0, i - 1);
      const end   = Math.min(lines.length - 1, i + 3);
      blockerLines.push(...lines.slice(start, end + 1));
      blockerLines.push('---');
    }
  }

  if (blockerLines.length === 0) return;

  // Extract story id from filename (e.g. 2026-06-02-story-01.md → story-01)
  const storyMatch = path.basename(filePath).match(/(\w+-\d+)\.md$/);
  const storyId    = storyMatch ? storyMatch[1] : 'unknown';

  appendObs({
    ts, pid, project: pname,
    event:   'phase11_blocker', id: eventId(pid, 'phase11_blocker', [path.relative(process.cwd(), filePath).replace(/\\/g, '/'), content]),
    provenance: provenance('blocker_file', filePath, [path.relative(process.cwd(), filePath).replace(/\\/g, '/'), content], method),
    story:   storyId,
    content: blockerLines.slice(0, 30).join('\n').trim(),
  });
}

// ── Pipeline 2b: Security Audit (security phase) ───────────────────────────────────
function captureSecurityAudit(filePath, pid, pname, ts, method) {
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines   = content.split('\n');

  const findings = [];
  for (let i = 0; i < lines.length; i++) {
    if (SECURITY_RE.test(lines[i])) {
      const end = Math.min(lines.length - 1, i + 2);
      findings.push(lines.slice(i, end + 1).join('\n').trim());
    }
  }

  if (findings.length === 0) return;

  appendObs({
    ts, pid, project: pname,
    event:    'security_finding', id: eventId(pid, 'security_finding', [path.relative(process.cwd(), filePath).replace(/\\/g, '/'), content]),
    provenance: provenance('security_audit', filePath, [path.relative(process.cwd(), filePath).replace(/\\/g, '/'), content], method),
    findings: findings.slice(0, 10),
  });
}

// ── Pipeline 2c: deploy-phase history ─────────────────────────────────────
function capturePhase14History(filePath, pid, pname, ts, method) {
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines   = content.split('\n');

  // Find the last history entry (most recent)
  let lastEntry = [];
  let inEntry   = false;
  for (const line of lines) {
    if (/^## \d{4}-\d{2}-\d{2}/.test(line)) { inEntry = true; lastEntry = []; }
    if (inEntry) lastEntry.push(line);
  }

  if (lastEntry.length === 0) return;
  const entryText = lastEntry.join('\n');
  if (!INCIDENT_RE.test(entryText)) return;

  appendObs({
    ts, pid, project: pname,
    event:   'deploy_incident', id: eventId(pid, 'deploy_incident', [path.relative(process.cwd(), filePath).replace(/\\/g, '/'), entryText]),
    provenance: provenance('deploy_history', filePath, [path.relative(process.cwd(), filePath).replace(/\\/g, '/'), entryText], method),
    content: entryText.slice(0, 500),
  });
}

// ── Main ─────────────────────────────────────────────────────────────────────
// Exported so post-write-dispatch.js can run this in-process. Original matcher:
// Write|Edit — the tool check below preserves it when called from the dispatcher.
function run(event) {
  try {
    if (require('./lib/guard-mode.js').isSkipped('ss-learn-capture', process.cwd())) return;
  } catch { /* A stale copy still uses its existing capture and redaction rules. */ }
  let release = null;
  try {
    const tool     = event.tool_name || event.tool || '';
    const input    = event.tool_input || event.input || {};
    const filePath = input.file_path || input.path || '';

    if (!['Write', 'Edit'].includes(tool)) return;
    if (!filePath) return;

    const cwd = process.cwd();
    if (!resolveState(cwd) || !insideProject(filePath) || !insideProject(resolveState(cwd))) return;
    release = acquireCaptureLock();
    if (!release) return;

    const state = readState(cwd);
    if (!state) return;

    const { id: pid, method } = projectId(cwd);
    const pname = state.project || path.basename(cwd);
    const ts    = new Date().toISOString();

    updateProjectRegistry(pid, pname, cwd, state);

    const basename = path.basename(filePath);
    const relPath  = filePath.replace(/\\/g, '/');

    if (basename === 'state.json') {
      captureStateChanges(state, pid, pname, ts, resolveState(cwd), method);

    } else if (relPath.includes('progress/sessions/') && basename.endsWith('.md')) {
      capturePhase11Session(filePath, pid, pname, ts, method);

    } else if (/security.?audit/i.test(basename)) {
      captureSecurityAudit(filePath, pid, pname, ts, method);

    } else if (basename === 'history.md' && (state.current_phase === 'deploy' || state.current_phase === 14)) {
      capturePhase14History(filePath, pid, pname, ts, method);
    }

  } catch { /* fail open */ }
  finally { if (release) { try { release(); } catch { /* advisory cleanup */ } } }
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
