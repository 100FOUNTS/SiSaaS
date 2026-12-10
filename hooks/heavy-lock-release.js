#!/usr/bin/env node
// PostToolUse sub-hook (runs inside post-write-dispatch) — releases the heavy-command lock
// taken by check-heavy-command.js once the Bash call that took it has returned.
//
// Only the holder releases: the lock records the tool_use_id (or, when the runtime does not
// provide one, the command text) and this hook frees it only on a match. A background
// command keeps its lease — the tool call returns immediately while the process keeps
// running, so releasing on return would let a second vitest start next to it.
//
// Stale locks from a dead session are handled on the other side: the lease expires at the
// Bash call's own timeout, and the next acquirer reaps it. Nothing here ever blocks.

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

function lockPath() {
  return process.env.SISAAS_HEAVY_LOCK_PATH || path.join(os.tmpdir(), 'sisaas-heavy.lock');
}

function run(event) {
  const tool = event.tool_name || event.tool || '';
  // PowerShell takes the lock too (check-heavy-command.js, 2026-10-04). Releasing only on Bash
  // would leave every PowerShell run's lease standing until it expired — the next heavy command
  // on the machine waiting on a run that had already finished.
  // Monitor is NOT here, on purpose (R1-01): its call returns while its command keeps streaming,
  // so its lease is a background one, released by expiry or by the next acquirer's liveness check.
  if (tool !== 'Bash' && tool !== 'PowerShell') return;
  const input = event.tool_input || event.input || {};
  if (input.run_in_background) return;
  const p = lockPath();
  let held;
  try { held = JSON.parse(fs.readFileSync(p, 'utf-8')); } catch { return; }
  const id = event.tool_use_id || null;
  const mine = (id && held.tool_use_id && held.tool_use_id === id)
    || (!held.tool_use_id && typeof input.command === 'string' && held.command === input.command.slice(0, 300));
  if (!mine) return;
  try { fs.unlinkSync(p); } catch { /* already gone */ }
}

module.exports = { run };

if (require.main === module) {
  let raw = '';
  process.stdin.on('data', c => { raw += c; });
  process.stdin.on('end', () => { try { run(JSON.parse(raw)); } catch { /* fail open */ } process.exit(0); });
}
