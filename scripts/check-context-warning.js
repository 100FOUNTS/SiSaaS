#!/usr/bin/env node
// Long leader sessions had no occupancy signal; prove the advisory never blocks or repeats a crossing.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');
const { spawnSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-context-'));
const hook = path.join(root, 'hooks/warn-context-occupancy.js');
const transcript = path.join(tmp, 'session.jsonl');
let checks = 0;
function run(env = {}, file = hook, transcriptPath = transcript) {
  const r = spawnSync(process.execPath, [file], { cwd: tmp, encoding: 'utf8',
    env: { ...process.env, SISAAS_CONTEXT_WINDOW_TOKENS: '', SISAAS_CONTEXT_THRESHOLD_TOKENS: '', ...env },
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Read', transcript_path: transcriptPath }), timeout: 5000 });
  assert.equal(r.status, 0, r.stderr); checks++;
  if (!r.stdout) return '';
  const output = JSON.parse(r.stdout);
  assert.equal(output.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(output.decision, undefined);
  assert.equal(output.hookSpecificOutput.permissionDecision, undefined);
  return output.hookSpecificOutput.additionalContext;
}
function fixture(name) { fs.copyFileSync(path.join(__dirname, 'fixtures/context-warning', name + '.jsonl'), transcript); }
function state(config = {}) { fs.writeFileSync(path.join(tmp, 'state.json'), JSON.stringify(config)); }
try {
  fixture('above'); assert.equal(run(), ''); // self-guard
  state(); fixture('below'); assert.equal(run(), '');
  fixture('above'); assert.match(run(), /delegate.*subagent.*compact/i);
  assert.equal(run(), '');
  fixture('below'); assert.equal(run(), '');
  fixture('above'); assert.match(run(), /140000/); // rearmed after falling below
  fs.appendFileSync(transcript, '\nnot-json\n'); assert.equal(run(), '');
  fs.writeFileSync(transcript, '{"type":"assistant","message":{}}\n'); assert.equal(run(), '');
  fixture('below'); assert.equal(run(), '');
  state({ context_warning: { window_tokens: 100000, threshold_tokens: 90000 } });
  assert.match(run(), /90000/);
  assert.equal(run({ SISAAS_CONTEXT_WINDOW_TOKENS: '200000', SISAAS_CONTEXT_THRESHOLD_TOKENS: '150000' }), '');
  assert.match(run({ SISAAS_CONTEXT_WINDOW_TOKENS: '100000', SISAAS_CONTEXT_THRESHOLD_TOKENS: 'invalid' }), /90000/);
  fs.writeFileSync(path.join(tmp, 'state.json'), 'bad'); assert.equal(run(), '');
  fs.rmSync(path.join(tmp, 'state.json')); fs.mkdirSync(path.join(tmp, '.sisaas'));
  fs.writeFileSync(path.join(tmp, '.sisaas/state.json'), '{}'); fixture('below'); assert.equal(run(), '');
  fixture('above'); assert.match(run(), /delegate/);
  // Same path retains memory; a fresh transcript has its own crossing.
  assert.equal(run(), '');
  fs.copyFileSync(transcript, transcript + '.other');
  assert.match(run({}, hook, transcript + '.other'), /delegate/);
  assert.equal(run({}, hook, transcript + '.missing'), '');
  // Registered identical project copy: plugin defers, project supplies the advisory.
  fs.cpSync(path.join(root, 'hooks'), path.join(tmp, '.claude/hooks'), { recursive: true });
  fs.writeFileSync(path.join(tmp, '.claude/settings.json'), JSON.stringify({ hooks: { PreToolUse: [
    { matcher: '', hooks: [{ type: 'command', command: 'node .claude/hooks/warn-context-occupancy.js' }] }
  ] } }));
  fs.rmSync(path.join(tmp, '.claude/.context-warning.json'), { force: true });
  assert.equal(run(), '');
  assert.match(run({}, path.join(tmp, '.claude/hooks/warn-context-occupancy.js')), /delegate/);
  console.log(`✅ Context warning: ${checks} invocations; crossing, configuration, guards and deferral passed.`);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
