#!/usr/bin/env node
// Long leader sessions had no occupancy signal: advise once per observed crossing, never refuse a tool.
// Matched on the tools that do work (writes, shell, delegation), not on Read/Grep/Glob: the advice is
// "delegate the next unit", and the moments that matter are the ones that start one.
'use strict';
const fs = require('fs');
const path = require('path');

function run(event) {
  const cwd = process.cwd();
  try {
    if (require('./lib/guard-mode.js').isSkipped('warn-context-occupancy', cwd)) return;
  } catch { /* A stale copy keeps the advisory on. */ }
  const statePath = [path.join(cwd, '.sisaas/state.json'), path.join(cwd, 'state.json')]
    .find(p => fs.existsSync(p));
  if (!statePath) return;
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  if (Object.prototype.hasOwnProperty.call(state, '_fixture')) return;
  const config = state.context_warning || {};
  const positive = value => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null;
  const window = positive(process.env.SISAAS_CONTEXT_WINDOW_TOKENS) || positive(config.window_tokens) || 200000;
  const threshold = Math.min(window, positive(process.env.SISAAS_CONTEXT_THRESHOLD_TOKENS) ||
    positive(config.threshold_tokens) || Math.floor(window * 0.7));
  if (typeof event.transcript_path !== 'string' || !event.transcript_path) return;
  const transcript = path.resolve(event.transcript_path);
  // Only the tail: the latest assistant usage is near the end, and a long session's transcript
  // runs to megabytes — reading it whole on every matched tool call is the cost hooks/README.md
  // already moved track-token-usage off the `*` matcher for.
  const TAIL = 1024 * 1024;
  const size = fs.statSync(transcript).size;
  const fd = fs.openSync(transcript, 'r');
  const buf = Buffer.alloc(Math.min(size, TAIL));
  try { fs.readSync(fd, buf, 0, buf.length, Math.max(0, size - buf.length)); } finally { fs.closeSync(fd); }
  const lines = buf.toString('utf8').split('\n'); // a cut first line fails JSON.parse and is skipped
  let usage;
  for (let i = lines.length - 1; i >= 0; i--) {
    let entry;
    try { entry = JSON.parse(lines[i]); } catch { continue; }
    if (entry.type !== 'assistant') continue;
    usage = entry.message && entry.message.usage;
    break; // Unknown latest usage must not resurrect an old measurement.
  }
  if (!usage || !Number.isFinite(usage.input_tokens) || usage.input_tokens < 0) return;
  const fields = ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'];
  if (fields.some(k => usage[k] !== undefined && (!Number.isFinite(usage[k]) || usage[k] < 0))) return;
  const occupied = fields.reduce((total, k) => total + (usage[k] || 0), 0);
  const cursorPath = path.join(cwd, '.claude/.context-warning.json');
  let cursor = {};
  try { cursor = JSON.parse(fs.readFileSync(cursorPath, 'utf8')); } catch { /* first observation */ }
  const above = occupied >= threshold;
  const previous = cursor[transcript] === true;
  cursor[transcript] = above;
  fs.mkdirSync(path.dirname(cursorPath), { recursive: true });
  fs.writeFileSync(cursorPath, JSON.stringify(cursor));
  if (!above || previous) return;
  return `Context advisory: ${occupied}/${window} input tokens (threshold ${threshold}). Please delegate the next bounded unit to a subagent, or compact the session before continuing. This tool call remains allowed.`;
}

let raw = '';
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', () => {
  try {
    const event = JSON.parse(raw);
    try {
      if (require('./lib/defer-to-project.js').deferredToProject(__filename, event, 'PreToolUse')) process.exit(0);
    } catch { /* missing helper: act */ }
    const feedback = run(event);
    if (feedback) process.stdout.write(JSON.stringify({ hookSpecificOutput: {
      hookEventName: 'PreToolUse', additionalContext: feedback,
    } }));
  } catch { /* advisory fails open, including unreadable transcript/state/cursor */ }
  process.exit(0);
});
