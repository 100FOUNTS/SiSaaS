#!/usr/bin/env node
// Stop hook — the machine must not go quiet with stories in flight.
//
// THE GAP THIS CLOSES. Every rule in this harness that survived has a gate: the scope contract
// has check-spec-freeze, the heavy-command ceiling has check-heavy-command, the write path has
// check-bash-write. The one rule left as prose is the one governing the LEADER — "dispatch before
// you report, because the turn ends when you write text" — and no gate could see it, because
// every other gate's subject is a tool call and the leader's failure is the ABSENCE of one.
//
// It is not hypothetical. On 2026-09-15 the founder measured the machine empty twice in one
// session, both times because the leader wrote a report instead of dispatching, and the second
// time asked the structural question: "que esta mal en el harness porque siempre pasa lo mismo".
// The answer was that there is no gate whose subject is the leader. This is that gate.
//
// WHAT IT ASSERTS, exactly: at the moment the session stops, if the project has stories marked
// in_progress and this turn dispatched nothing, say so — once — and let the model decide whether
// to dispatch or to state why not. Closing a story and starting the next one is ONE move.
//
// WHAT IT DOES NOT ASSERT, declared rather than left implicit:
//   · It cannot see whether a subagent is still running. It reads the transcript for a dispatch
//     in THIS turn, so a turn that correctly waits on three live agents is indistinguishable from
//     one that forgot. That is why it costs one sentence and not a refusal.
//   · "in_progress" is the backlog's word, not the truth. A story left in_progress by a crashed
//     session looks exactly like one being worked.
//   · It fires once per session (`stop_hook_active`), so it cannot loop, and cannot nag.
//
// Exit 0 = let the session stop  |  Exit 2 = block the stop once, stderr goes back to the model

'use strict';
const fs = require('fs');
const path = require('path');

let recordBlock = () => {};
try { ({ recordBlock } = require('./lib/record-block.js')); } catch { /* Logging is optional. */ }

// A1 (2026-10-05): one hook, one run — a plugin copy defers to the project's own registered copy.
// See hooks/lib/defer-to-project.js; any failure here means "act".
function deferredToProject(text, eventName) {
  try { return require('./lib/defer-to-project.js').deferredToProject(__filename, JSON.parse(text), eventName); } catch { return null; }
}

let raw = '';
process.stdin.on('data', c => { raw += c; });
process.stdin.on('end', () => {
  let event = {};
  try { event = JSON.parse(raw || '{}'); } catch { process.exit(0); }
  if (deferredToProject(raw, 'Stop')) process.exit(0);

  // Already continuing because of a stop hook: never block twice. This is the loop guard, and
  // it is the first thing checked so that no later bug can reach past it.
  if (event.stop_hook_active) process.exit(0);

  const cwd = event.cwd || process.cwd();
  try {
    if (require('./lib/guard-mode.js').isSkipped('check-leader-idle', cwd)) process.exit(0);
  } catch { /* A stale copy keeps the advisory on. */ }

  // Self-guard: the plugin is enabled globally, so this fires in every project. Only a SiSaaS
  // project has a state.json, and only there does "in_progress story" mean anything.
  const stateV2 = path.join(cwd, '.sisaas', 'state.json');
  const stateV1 = path.join(cwd, 'state.json');
  if (!fs.existsSync(stateV2) && !fs.existsSync(stateV1)) process.exit(0);

  // ── The stories ─────────────────────────────────────────────────────────────
  let inFlight = [];
  try {
    const listPath = path.join(cwd, 'specs', 'feature_list.json');
    if (!fs.existsSync(listPath)) process.exit(0);
    const doc = JSON.parse(fs.readFileSync(listPath, 'utf-8'));
    const rows = Array.isArray(doc) ? doc : (doc.stories || doc.features || []);
    inFlight = rows
      .filter(s => s && s.status === 'in_progress')
      .map(s => s.id)
      .filter(Boolean);
  } catch { process.exit(0); }

  if (inFlight.length === 0) process.exit(0);

  // ── Did this turn dispatch anything? ────────────────────────────────────────
  // Read back only as far as the last human message: what matters is whether THIS turn put work
  // on the machine, not whether the session ever did. A transcript we cannot read is treated as
  // "dispatched" — a gate that fires when it cannot see is a gate people turn off.
  if (dispatchedThisTurn(event.transcript_path)) process.exit(0);

  const list = inFlight.join(', ');
  const reason =
    `${inFlight.length} story/stories are in_progress (${list}) and this turn dispatched no agent.\n` +
    `\n` +
    `The turn ends when you write text, so reporting before dispatching leaves the machine empty —\n` +
    `closing a story and starting the next one is ONE move, not two turns.\n` +
    `\n` +
    `If agents are already running, or you are waiting on the founder, say which and stop: this\n` +
    `hook cannot see running subagents and will not ask twice.\n`;
  process.stderr.write(reason);
  recordBlock({ hook: 'check-leader-idle', tool: 'Stop', reason, target: '', cwd });
  // refusal:by-design world-action: the way out is dispatching the next agent, a tool call, or saying what the turn waits on
  process.exit(2);
});

// A dispatch is a Task/Agent tool_use recorded after the last human turn. The transcript is JSONL,
// one record per line, so this walks BACKWARDS and stops at the first human message — which keeps
// the read proportional to the turn rather than to the session.
function dispatchedThisTurn(transcriptPath) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return true;
  let lines;
  try { lines = fs.readFileSync(transcriptPath, 'utf-8').split(/\r?\n/); } catch { return true; }

  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line.trim()) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }

    // A human turn ends the walk. A `user` record carrying tool_result content is the harness
    // handing a result back, not a person typing — counting it as a turn boundary would make
    // every dispatch invisible, since the result always lands after the call.
    if (rec.type === 'user' || rec.role === 'user') {
      const content = rec.message?.content ?? rec.content;
      const isToolResult = Array.isArray(content)
        && content.some(p => p && (p.type === 'tool_result' || p.tool_use_id));
      if (!isToolResult) return false;
      continue;
    }

    const content = rec.message?.content ?? rec.content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (part && part.type === 'tool_use' && /^(Task|Agent)$/.test(part.name || '')) return true;
    }
  }
  return false;
}
