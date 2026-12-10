#!/usr/bin/env node
// SubagentStop hook — a subagent's closing report is capped at 40 lines, and the full one stays
// recoverable.
//
// THE GAP THIS CLOSES. "Hard cap: 40 lines" sits in every ss-* agent as prose, and
// scripts/check-shared-blocks.js checks only that each agent CONTAINS the sentence. Nothing looked
// at the report an agent actually returned, so a 300-line report landed whole in the leader's
// context — the exact cost the rule exists to prevent, paid by the one context that has to run the
// remaining phases. Adopted from gentle-shell's agents-report-cap (the child report that enters
// the parent is capped; the full report stays recoverable), shaped to what a Claude Code hook can do.
//
// WHAT A HOOK CAN DO HERE (measured against the 2.1.289 binary this repo pins — see
// hooks/README.md): SubagentStop fires when a subagent is about to finish, carrying
// `last_assistant_message` (the text that would be returned to the parent), `agent_type`,
// `agent_id`, `agent_transcript_path` and `stop_hook_active`. Exit 2 keeps the subagent running and
// hands stderr back to IT; the message it produces next is the one the parent receives. A hook
// cannot edit or truncate the report in transit — so the mechanism is the only honest one: ask the
// subagent to shorten it, once, after saving the full text where it can be found.
//
// WHAT IT DOES, in order:
//   1. `stop_hook_active` set → never block again (the loop guard, checked before anything else).
//      The Claude Code host also caps consecutive blocks (CLAUDE_CODE_STOP_HOOK_BLOCK_CAP, 8).
//   2. Not a SiSaaS project (no state.json) or not a SiSaaS agent (`ss-*`) → exit 0, untouched.
//   3. Count the lines of the final message (non-blank lines: the cap is on content, not on
//      the spacing between sections). At or under the cap → exit 0.
//   4. Over the cap: write the report VERBATIM to .sisaas/progress/reports/ FIRST — the hook does it,
//      not the subagent, so the full text survives even if the subagent never complies — and exit 2
//      with the path, asking for a summary of at most 40 lines that ends by naming it.
//   5. On the retry (`stop_hook_active`), a report still over the cap is saved the same way and let
//      through: it enters the parent's context anyway, but nothing is lost.
//
// WHAT IT DOES NOT GUARANTEE, declared rather than left implicit:
//   · It cannot shorten a report itself. A subagent that ignores the request and repeats the long
//     report is let through — the cap is enforced by asking once, not by truncation.
//   · It sees the final message only. Tool results and intermediate messages are not capped here.
//   · It governs `ss-*` agents. A general-purpose subagent in a SiSaaS project is not held to a
//     SiSaaS rule; a report whose agent_type the host did not send is not held either.
//   · The line count is physical: a report in 40 enormous lines passes. It is a bound on shape.
//   · It fails open on every error — a SubagentStop hook that traps a subagent is worse than a long
//     report.
//
// Exit 0 = let the subagent finish  |  Exit 2 = keep it running once, stderr goes back to the subagent

'use strict';
const fs = require('fs');
const path = require('path');

let recordBlock = () => {};
try { ({ recordBlock } = require('./lib/record-block.js')); } catch { /* Logging is optional. */ }
const crypto = require('crypto');

const CAP_LINES = 40;
const REPORT_DIR = ['.sisaas', 'progress', 'reports'];

// One hook, one run — a plugin copy defers to the project's own registered copy (lib/defer-to-project.js).
function deferredToProject(text, eventName) {
  try { return require('./lib/defer-to-project.js').deferredToProject(__filename, JSON.parse(text), eventName); } catch { return null; }
}

/** Non-blank lines: the cap bounds content, not the whitespace between sections. */
function countLines(text) {
  return String(text).split(/\r?\n/).filter(l => l.trim() !== '').length;
}

/** The text of the last assistant message in a JSONL transcript, or '' when it cannot be read. */
function lastAssistantText(transcriptPath) {
  try {
    if (!transcriptPath || !fs.existsSync(transcriptPath)) return '';
    const lines = fs.readFileSync(transcriptPath, 'utf-8').split(/\r?\n/);
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].trim()) continue;
      let rec;
      try { rec = JSON.parse(lines[i]); } catch { continue; }
      if (rec.type !== 'assistant' && rec.role !== 'assistant') continue;
      const content = rec.message?.content ?? rec.content;
      const text = typeof content === 'string' ? content
        : Array.isArray(content) ? content.filter(p => p && p.type === 'text' && typeof p.text === 'string').map(p => p.text).join('\n')
          : '';
      if (text.trim()) return text;
    }
  } catch { /* fail open */ }
  return '';
}

/** Writes the report verbatim; returns the project-relative path, or null when it cannot. */
function saveReport(cwd, agentType, agentId, text) {
  try {
    const dir = path.join(cwd, ...REPORT_DIR);
    fs.mkdirSync(dir, { recursive: true });
    const safe = (s) => String(s || 'agent').replace(/^.*:/, '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'agent';
    const hash = crypto.createHash('sha256').update(text).digest('hex').slice(0, 8);
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '');
    const name = `${stamp}-${safe(agentType)}-${safe(agentId).slice(0, 12)}-${hash}.md`;
    const file = path.join(dir, name);
    // The name ends in a hash of the text: the same report saved twice (both copies of the hook
    // running, or the retry) is one file.
    const existing = fs.readdirSync(dir).find(f => f.endsWith(`-${hash}.md`));
    if (existing) return [...REPORT_DIR, existing].join('/');
    fs.writeFileSync(file, text.endsWith('\n') ? text : text + '\n');
    return [...REPORT_DIR, name].join('/');
  } catch { return null; }
}

let raw = '';
process.stdin.on('data', c => { raw += c; });
process.stdin.on('end', () => {
  let event = {};
  try { event = JSON.parse(raw || '{}'); } catch { process.exit(0); }
  if (deferredToProject(raw, 'SubagentStop')) process.exit(0);

  const cwd = event.cwd || process.cwd();
  try {
    if (require('./lib/guard-mode.js').isSkipped('check-report-cap', cwd)) process.exit(0);
  } catch { /* A stale copy keeps the advisory on. */ }

  // Self-guard: the plugin is enabled globally, so this fires in every project.
  if (!fs.existsSync(path.join(cwd, '.sisaas', 'state.json')) && !fs.existsSync(path.join(cwd, 'state.json'))) process.exit(0);

  // Only SiSaaS agents carry the rule (`ss-leader`, or `sisaas:ss-leader` when the plugin namespaces it).
  const agentType = typeof event.agent_type === 'string' ? event.agent_type : '';
  if (!/(^|:)ss-[a-z0-9-]+$/.test(agentType)) process.exit(0);

  const message = typeof event.last_assistant_message === 'string' && event.last_assistant_message.trim()
    ? event.last_assistant_message
    : lastAssistantText(event.agent_transcript_path);
  const lines = countLines(message);
  if (lines <= CAP_LINES) process.exit(0);

  const saved = saveReport(cwd, agentType, event.agent_id, message);

  // Already continuing because of a stop hook: never block twice (the loop guard). A report that
  // is still long is saved above and let through.
  if (event.stop_hook_active) process.exit(0);

  const where = saved || '(the full report could not be saved — keep it in a file yourself)';
  const reason =
    `REPORT CAP: your closing report is ${lines} lines and the cap is ${CAP_LINES}. It would enter your parent's context whole.\n` +
    `\n` +
    `The full report is already saved, verbatim, at ${where} — you do not need to write it again.\n` +
    `Reply now with ONLY a summary of at most ${CAP_LINES} lines, and end it with the line:\n` +
    `  Full report: ${saved || '<path to a file you wrote>'}\n` +
    `\n` +
    `Keep the three things nobody should have to dig for: a finding that contradicts an approved gate,\n` +
    `a decision waiting on the founder, and anything you could not verify. Cut the narration.\n` +
    `This hook asks once and will not ask again.\n`;
  process.stderr.write(reason);
  recordBlock({ hook: 'check-report-cap', tool: 'SubagentStop', reason, target: '', cwd });
  // refusal:by-design world-action: the way out is replying again with the shorter summary, which the message says in full
  process.exit(2);
});
