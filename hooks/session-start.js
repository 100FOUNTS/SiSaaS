#!/usr/bin/env node
// SessionStart hook — SiSaaS context injection
//
// Reads state.json + progress/current.md and injects them into the session
// so ss-leader starts every session already knowing phase, gates, and next step.
//
// Exit 0 always — this hook is informational, never blocking.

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

const fs   = require('fs');
const path = require('path');
const os   = require('os');

const cwd = process.cwd();

function readFile(filePath) {
  try { return fs.readFileSync(filePath, 'utf-8').trim(); }
  catch { return null; }
}

function loadHarnessInstincts() {
  const instinctsDir = path.join(os.homedir(), '.claude', 'ss-learning', 'instincts');
  if (!fs.existsSync(instinctsDir)) return '';

  const HIGH_CONFIDENCE = 0.65;
  const MAX_INSTINCTS   = 5;

  const instincts = [];
  try {
    for (const file of fs.readdirSync(instinctsDir)) {
      if (!file.endsWith('.md')) continue;
      const content = fs.readFileSync(path.join(instinctsDir, file), 'utf-8');
      // Parse frontmatter confidence and status
      const confMatch   = content.match(/^confidence:\s*([\d.]+)/m);
      const statusMatch = content.match(/^status:\s*(\w+)/m);
      const phaseMatch  = content.match(/^phase:\s*(\w+)/m);
      const idMatch     = content.match(/^id:\s*(.+)/m);
      const conf   = confMatch   ? parseFloat(confMatch[1])   : 0;
      const status = statusMatch ? statusMatch[1].trim()       : '';
      if (conf < HIGH_CONFIDENCE) continue;
      if (status === 'applied' || status === 'dismissed') continue;
      instincts.push({
        id:    idMatch    ? idMatch[1].trim()    : file,
        phase: phaseMatch ? phaseMatch[1] : null,
        conf,
        content,
      });
    }
  } catch { return ''; }

  if (instincts.length === 0) return '';

  instincts.sort((a, b) => b.conf - a.conf);
  const top = instincts.slice(0, MAX_INSTINCTS);

  const lines = [
    '## Harness learning signals (from /ss-learn)',
    'These patterns were detected across multiple projects. Apply them proactively.',
    '',
    ...top.map(i => {
      const body = i.content
        .replace(/^---[\s\S]*?---\n/m, '')   // strip frontmatter
        .trim()
        .split('\n').slice(0, 6).join('\n');  // first 6 lines of body
      return `### [${(i.conf * 100).toFixed(0)}%] ${i.id}\n${body}`;
    }),
  ];

  return lines.join('\n');
}

function formatGates(gates) {
  if (!gates) return '  (none)';
  return Object.entries(gates)
    .map(([k, v]) => {
      const icon = v === 'approved' ? '✅' : v === 'skipped' ? '⏭' : v === 'needs_revision' ? '⚠️' : '⏳';
      return `  ${icon} ${k}: ${v}`;
    })
    .join('\n');
}

// A1 (2026-10-05): one hook, one run — a plugin copy defers to the project's own registered copy.
// See hooks/lib/defer-to-project.js; any failure here means "act".
function deferredToProject(text, eventName) {
  try { return require('./lib/defer-to-project.js').deferredToProject(__filename, JSON.parse(text), eventName); } catch { return null; }
}

let raw = '';
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', () => {
  if (deferredToProject(raw, 'SessionStart')) process.exit(0);
  const statePath   = resolveState(cwd) || path.join(cwd, 'state.json');
  const currentPath = path.join(resolveProgress(cwd), 'current.md');

  if (!fs.existsSync(statePath)) {
    // Not a SiSaaS project — inject nothing
    process.stdout.write(JSON.stringify({ context: '' }));
    process.exit(0);
  }

  let stateBlock = '';
  try {
    const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
    // A state.json carrying `_fixture` is a test asset (scripts/fixtures/),
    // not a project — inject nothing rather than a fixture's fake state.
    if (Object.prototype.hasOwnProperty.call(state, '_fixture')) {
      process.stdout.write(JSON.stringify({ context: '' }));
      process.exit(0);
    }
    const project  = state.project  || '(unnamed)';
    const phase    = state.current_phase ?? '?';
    const core     = state.core || 'software';
    const frozen   = state.mvp_backlog_frozen ? 'yes' : 'no';
    const score    = state.viability_score ?? 'null';
    const tGate    = (state.gates || {}).transition || 'pending';
    const skipped  = (state.skipped_tools || []).join(', ') || 'none';
    const missing  = Object.keys(state.missing_keys || {}).filter(k => state.missing_keys[k] === 'missing').join(', ') || 'none';
    const revising = Object.entries(state.gates || {}).filter(([,v]) => v === 'needs_revision').map(([k]) => k);

    stateBlock = [
      `## SiSaaS — Active Project: ${project}`,
      `- Current phase: ${phase}`,
      core !== 'software'
        ? `- Project core: ${core} — market/definition/architecture/backlog/viability/implementation/testing/deploy follow that column in docs/process/cores.md`
        : `- Project core: software`,
      `- Viability score: ${score}`,
      `- MVP backlog frozen: ${frozen}`,
      `- Transition Gate: ${tGate}`,
      `- Skipped tools: ${skipped}`,
      `- Missing keys: ${missing}`,
      revising.length ? `- ⚠️ Pending revision: ${revising.join(', ')}` : '',
      '',
      '### Gate status',
      formatGates(state.gates),
    ].filter(l => l !== '').join('\n');
  } catch {
    stateBlock = '## SiSaaS — state.json could not be parsed';
  }

  let currentMd = readFile(currentPath);
  if (currentMd) {
    // Long activity logs would flood the context window — keep the header
    // (first 15 lines) and the recent tail (last 40 lines) when it grows.
    const lines = currentMd.split('\n');
    if (lines.length > 80) {
      currentMd = [
        ...lines.slice(0, 15),
        '',
        '…truncated, read progress/current.md for the middle…',
        '',
        ...lines.slice(-40),
      ].join('\n');
    }
  }
  const currentBlock = currentMd
    ? `## Last session context (progress/current.md)\n\n${currentMd}`
    : '';

  // Inject active harness instincts from ss-learning
  const instinctsBlock = loadHarnessInstincts();

  // R4-02 (2026-10-05): a project's hook copies that differ from the plugin's — stale since an
  // upgrade, or edited — are no longer deferred to (hooks/lib/defer-to-project.js), so both run.
  // Said once per session, by the plugin copy only (a project copy cannot see the plugin's files).
  let driftBlock = '';
  try {
    const projHooks = path.resolve(cwd, '.claude', 'hooks');
    const own = path.resolve(__filename);
    if (!own.toLowerCase().startsWith(projHooks.toLowerCase() + path.sep)) {
      const drift = require('./lib/defer-to-project.js').projectCopyDrift(__dirname, process.env.CLAUDE_PROJECT_DIR || cwd);
      if (drift.length) {
        driftBlock = `## ⚠️ SiSaaS — this project's hook copies differ from the installed plugin's\n\n` +
          `${drift.length} hook(s) in .claude/hooks/ are not byte-identical to the plugin's: ${drift.slice(0, 8).join(', ')}` +
          `${drift.length > 8 ? ', …' : ''}. Stale or edited copies are not trusted, so the plugin's guards run beside them ` +
          '(each refusal may appear twice). Bring them in line: `sisaas upgrade` (then restart Claude Code). ' +
          'Never edit .claude/hooks/ by hand — the guards refuse it.';
      }
    }
  } catch { /* informational only */ }

  let guardLine = '';
  try {
    const { readGuardMode, describeGuardMode } = require('./lib/guard-mode.js');
    const guardMode = readGuardMode(cwd);
    if (guardMode.unreadable || guardMode.settings.mode !== 'normal' || guardMode.settings.disabled.length) {
      guardLine = describeGuardMode(guardMode);
    }
  } catch { /* A stale copy can still explain the project state. */ }
  const context = [driftBlock, stateBlock, guardLine, currentBlock, instinctsBlock].filter(Boolean).join('\n\n---\n\n');

  process.stdout.write(JSON.stringify({ context }));
  process.exit(0);
});
