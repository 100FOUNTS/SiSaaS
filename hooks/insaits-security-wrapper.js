#!/usr/bin/env node
/**
 * InsAIts Security Wrapper — SiSaaS PreToolUse hook
 *
 * Receives stdin from Claude Code hooks infrastructure and delegates
 * to insaits-security-monitor.py for AI-powered security scanning.
 *
 * Enabled by: SS_ENABLE_INSAITS=1 (set automatically by init.sh
 * when Python 3.9+ and insa-its are detected).
 *
 * Fail-open by default: if Python or insa-its is missing, the tool
 * executes normally with a warning — it never blocks due to missing deps.
 *
 * Source: adapted from ECC (github.com/affaan-m/ecc)
 * Original: scripts/hooks/insaits-security-wrapper.js
 */

'use strict';

const path = require('path');

let recordBlock = () => {};
try { ({ recordBlock } = require('./lib/record-block.js')); } catch { /* Logging is optional. */ }
const { spawnSync } = require('child_process');

// Scope guard — this hook ships inside the SiSaaS plugin, which means it would
// otherwise fire in every project the user opens. Only act on SiSaaS projects.
//
// Armed by the FILE the event names, not only by where the shell stands — the
// same fix the three Write/Edit guards received: a session that `cd`s out of the
// project and edits project files by path used to skip this scan entirely. The
// cost of that bypass was lost telemetry rather than a permitted write (this
// wrapper records, it does not block), which is why it kept the weaker guard
// longer — but a monitor whose coverage depends on the shell's cwd is a monitor
// with a hole shaped exactly like the sessions that most need watching.
//
// The decision needs the event, so it happens in the 'end' handler below — not
// here at module top, where stdin has not been read yet.
const fsGuard = require('fs');

// A state.json carrying `_fixture` is a test asset (scripts/fixtures/), not a
// project — neither a shell parked in a fixture nor a write into one arms this.
function isProjectStateAt(dir) {
  // v2 layout keeps state under .sisaas/; v1 at the root. Either arms the wrapper.
  const v2 = path.join(dir, '.sisaas', 'state.json');
  const p = fsGuard.existsSync(v2) ? v2 : path.join(dir, 'state.json');
  if (!fsGuard.existsSync(p)) return false;
  try {
    return !Object.prototype.hasOwnProperty.call(
      JSON.parse(fsGuard.readFileSync(p, 'utf-8')), '_fixture');
  } catch { return true; /* unparseable — treat as a project and stay armed */ }
}

function insideProject(dir) {
  let d;
  try { d = path.resolve(dir); } catch { return false; }
  for (let i = 0; i < 40 && d; i++) {
    if (isProjectStateAt(d)) return true;
    const parent = path.dirname(d);
    if (parent === d) break;
    d = parent;
  }
  return false;
}

/** Armed when the shell stands in a project OR the event's file resolves into one. */
function eventArmsWrapper(rawEvent) {
  if (insideProject(process.cwd())) return true;
  try {
    const ev = JSON.parse(rawEvent);
    const input = ev.tool_input || ev.input || {};
    const fp = input.file_path || input.notebook_path || '';
    if (!fp) return false;
    return insideProject(path.dirname(path.resolve(process.cwd(), fp)));
  } catch { return false; }
}

const MAX_STDIN = 1024 * 1024;
const WINDOWS_SHELL_UNSAFE_PATH_CHARS = /[&|<>^%!]/;

function isEnabled(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').toLowerCase());
}

// A3 (2026-10-05): a blocking guard never defers to the project's copy — it runs from the plugin AND
// from the project, and a refusal may arrive twice with the same verdict. Deferring could not see
// whether Claude Code loaded the project settings at all (untrusted workspace, --setting-sources):
// a guard that stepped aside for a copy that never ran guarded nothing. See hooks/lib/defer-to-project.js.

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  if (raw.length < MAX_STDIN) {
    raw += chunk.substring(0, MAX_STDIN - raw.length);
  }
});

process.stdin.on('end', () => {
  // Only run when explicitly enabled by init.sh
  if (!isEnabled(process.env.SS_ENABLE_INSAITS)) {
    process.stdout.write(raw);
    process.exit(0);
  }

  // Scope: armed by the shell's project OR by the file the event names — see the
  // guard comment at the top. Not a SiSaaS project either way → pass through.
  if (!eventArmsWrapper(raw)) {
    process.stdout.write(raw);
    process.exit(0);
  }

  // Python script lives alongside this wrapper in .claude/hooks/
  const pyScript = path.join(__dirname, 'insaits-security-monitor.py');

  // Prefer real executables over .cmd shims on Windows
  const pythonCandidates = process.platform === 'win32'
    ? ['python3.exe', 'python.exe', 'python3.cmd', 'python.cmd', 'python3', 'python']
    : ['python3', 'python'];

  let result;

  for (const pythonBin of pythonCandidates) {
    const useWindowsShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(pythonBin);
    if (useWindowsShell && (
      WINDOWS_SHELL_UNSAFE_PATH_CHARS.test(pythonBin) ||
      WINDOWS_SHELL_UNSAFE_PATH_CHARS.test(pyScript)
    )) {
      result = { error: new Error(`Unsafe Windows Python shim path: ${pythonBin}`) };
      break;
    }

    result = spawnSync(pythonBin, [pyScript], {
      input: raw,
      encoding: 'utf8',
      env: process.env,
      cwd: process.cwd(),
      timeout: 14000,
      shell: useWindowsShell,
      windowsHide: true,
    });

    if (result.error && result.error.code === 'ENOENT') continue;
    break;
  }

  if (!result || (result.error && result.error.code === 'ENOENT')) {
    process.stderr.write('[InsAIts] python3/python not found. Install Python 3.9+ and: pip install insa-its\n');
    process.stdout.write(raw);
    process.exit(0);
  }

  if (result.error) {
    process.stderr.write(`[InsAIts] Security monitor failed to run: ${result.error.message}\n`);
    process.stdout.write(raw);
    process.exit(0);
  }

  if (!Number.isInteger(result.status)) {
    const signal = result.signal || 'unknown';
    process.stderr.write(`[InsAIts] Security monitor killed (signal: ${signal}). Tool execution continues.\n`);
    process.stdout.write(raw);
    process.exit(0);
  }

  // Only 0 (pass) and 2 (block) are expected. Other codes = fail-open.
  if (result.status !== 0 && result.status !== 2) {
    const detail = (result.stderr || result.stdout || '').trim();
    const suffix = detail ? `: ${detail}` : '';
    process.stderr.write(`[InsAIts] Security monitor exited with status ${result.status}${suffix}\n`);
    process.stdout.write(raw);
    process.exit(0);
  }

  if (result.stdout) {
    process.stdout.write(result.stdout);
  } else if (result.status === 0) {
    process.stdout.write(raw);
  }
  if (result.stderr) process.stderr.write(result.stderr);

  if (result.status === 2) {
    try {
      const event = JSON.parse(raw);
      const input = event.tool_input || event.input || {};
      const file = input.file_path || input.notebook_path;
      const targetDir = typeof file === 'string' ? path.dirname(path.resolve(file)) : undefined;
      recordBlock({
        hook: 'insaits-security-wrapper', tool: event.tool_name || event.tool,
        reason: result.stderr, target: input.command || file || input.path, cwd: event.cwd, targetDir,
      });
    } catch { /* Logging is optional. */ }
  }
  process.exit(result.status);
});
