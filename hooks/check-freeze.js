#!/usr/bin/env node
// PreToolUse hook — Frozen Paths Guard
//
// Blocks Write/Edit/MultiEdit/NotebookEdit on any path listed in
// state.json.frozen_paths[] (optional field — absent or empty means no-op).
// Used to protect files the founder has explicitly marked as "done, do not
// touch" (e.g. after a signed-off design or a finished story).
//
// Exit 0 = allow  |  Exit 2 = block (stderr shown to user as reason)

'use strict';
const fs   = require('fs');
const path = require('path');
const { controlOwner, GUIDANCE, hardlinkOwner, relativeTo, stateFile, findProjectRootsForTarget } = require('./lib/protected-paths');

let recordBlock = () => {};
try { ({ recordBlock } = require('./lib/record-block.js')); } catch { /* Logging is optional. */ }

// A3 (2026-10-05): a blocking guard never defers to the project's copy — it runs from the plugin AND
// from the project, and a refusal may arrive twice with the same verdict. Deferring could not see
// whether Claude Code loaded the project settings at all (untrusted workspace, --setting-sources):
// a guard that stepped aside for a copy that never ran guarded nothing. See hooks/lib/defer-to-project.js.

// ── The harness's own control files (R4-01/R4-05, 2026-10-05) ──────────────────────────────────
//
// An adversarial review switched every guard off with one tool call each: Write `process.exit(0)`
// over `.claude/hooks/check-secret-read.js`, Edit `.claude/settings.json` so the command became
// `echo …`, and Edit `.sisaas/state.json` to empty `frozen_paths` — no hook protected the files the
// hooks themselves are made of. The CLI writes them through the filesystem, not through a tool
// call, so refusing the tools leaves every `sisaas` command working.
//
//   · `.claude/hooks/**`, `.claude/settings.json` — any agent write. `sisaas upgrade` restores them.
//   · `.claude/settings.local.json` — any agent write; the founder's own file.
//   · the project's state.json — the fields the GUARDS read, through any of Write/Edit/MultiEdit:
//     the new text is computed and compared field by field. Phase agents still record their own
//     facts there (viability_score, core, context_doc …) as their prose tells them to; a change to
//     frozen_paths, gates, gate_log, current_phase, the profile, the direct lane or the review
//     record is refused, naming the command that owns it. A write that leaves the file unparseable
//     is refused too — every guard fails open on a state.json it cannot read.
// check-bash-write.js refuses shell writes to the same files (whole file: a shell has no diff).
const STATE_OWNERS = {
  frozen_paths: 'sisaas freeze add <path> --reason "…" / sisaas freeze list (thawing is the founder\'s: sisaas freeze remove)',
  gates: 'sisaas gate review|approve|reject|revised --phase <phase>',
  gate_log: 'sisaas gate approve|reject|revised --phase <phase>',
  current_phase: 'sisaas gate approve --phase <phase> (or sisaas phase skip <name>)',
  rigor: 'sisaas profile set', gate_mode: 'sisaas profile set', build_shape: 'sisaas profile set', profile: 'sisaas profile set',
  implementation_mode: 'sisaas mode set',
  direct_lane: 'sisaas tweak start',
  review_log: 'sisaas review record', review_boundary: 'sisaas review record', review_open: 'sisaas review record',
  transition_sha: 'sisaas gate approve --phase transition',
  harness_version: 'sisaas upgrade',
  receipts: 'sisaas receipt seal (for a direct lane: sisaas tweak done)',
};

function applyEdits(text, tool, input) {
  if (tool === 'Write') return typeof input.content === 'string' ? input.content : null;
  const edits = tool === 'MultiEdit' ? (Array.isArray(input.edits) ? input.edits : []) : [input];
  let t = text;
  for (const e of edits) {
    if (!e || typeof e.old_string !== 'string' || typeof e.new_string !== 'string') return null;
    if (!t.includes(e.old_string)) return null;                       // the tool will fail it anyway
    t = e.replace_all ? t.split(e.old_string).join(e.new_string) : t.replace(e.old_string, () => e.new_string);
  }
  return t;
}

function controlFileVerdict(root, statePath, abs, tool, input, redact) {
  const rel = relativeTo(root, abs);
  const head = (what, why, way) => '\n⛔  HARNESS CONTROL FILE — writing blocked\n\n' +
    `"${redact(rel) ?? '[redacted]'}" ${what}\n\n${why}\n\n${way}\n`;
  const owner = controlOwner(rel);
  if (owner) return head('is a harness control path.', 'Project agents cannot change it directly.', GUIDANCE[owner]);
  if (path.resolve(abs) !== path.resolve(statePath)) return null;
  if (tool === 'NotebookEdit') return head('is the project\'s state.', 'It is not a notebook.', 'Use the sisaas CLI: sisaas status shows it.');
  let before;
  try { before = JSON.parse(fs.readFileSync(statePath, 'utf-8')); } catch { return null; }
  const text = applyEdits(fs.readFileSync(statePath, 'utf-8'), tool, input);
  if (text === null) return null;
  let after;
  try { after = JSON.parse(text); } catch {
    return head('would no longer parse as JSON after this write.',
      'Every guard reads this file and fails open on one it cannot parse — a broken state.json is\n' +
      'every guard switched off at once.',
      'Make the edit keep valid JSON, or record the fact through the CLI (sisaas facts set, sisaas status).');
  }
  if (!after || typeof after !== 'object') return null;
  const changed = Object.keys(STATE_OWNERS).filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
  if (!changed.length) return null;
  return head(`— this write changes ${changed.join(', ')}, which the guards read.`,
    'These fields are the harness\'s record of what was decided and signed. An agent writing them\n' +
    'directly is the guard deciding for itself; the CLI records who did it and why.',
    'Use the command that owns each field:\n' + changed.map(k => `    ${k}:  ${STATE_OWNERS[k]}`).join('\n') +
    '\nOther fields your phase records (viability_score, core, context_doc …) stay writable with Edit.');
}

let raw = '';
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', () => {
  try {
    const { frozenPathMatch } = require('./lib/frozen-paths');
    const { redact } = require('./lib/secret-shapes');
    const event   = JSON.parse(raw);
    const tool    = event.tool_name || event.tool || '';
    const input   = event.tool_input || event.input || {};
    const filePath = input.file_path || input.path || input.notebook_path || '';

    if (!['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
      process.exit(0);
    }
    if (!filePath) process.exit(0);

    const cwd = event.cwd || process.cwd();
    const targets = findProjectRootsForTarget(cwd, filePath);
    const alias = hardlinkOwner(targets, cwd);
    if (alias) {
      const reason = '\n⛔  HARNESS CONTROL FILE — writing blocked\n\n' +
        'This path shares an inode with a protected file. Ask the founder to make the change.\n' +
        GUIDANCE[alias.owner] + '\n';
      process.stderr.write(reason);
      recordBlock({ hook: 'check-freeze', tool, reason, target: filePath, projectRoot: alias.root });
      process.exit(2);
    }

    let projectRoot, rel, hit;
    for (const { abs, root } of targets) {
      if (!root) continue;
      const statePath = stateFile(root);
      const control = controlFileVerdict(root, statePath, abs, tool, input, redact);
      if (control) {
        process.stderr.write(control);
        recordBlock({ hook: 'check-freeze', tool, reason: control, target: filePath, projectRoot: root });
        process.exit(2);
      }
      let state;
      try { state = JSON.parse(fs.readFileSync(statePath, 'utf-8')); } catch { continue; }
      rel = relativeTo(root, abs);
      hit = frozenPathMatch(state.frozen_paths, rel);
      if (hit) { projectRoot = root; break; }
    }
    if (!hit) process.exit(0);
    const safeRel = redact(rel) ?? '[redacted]';
    const safeHit = redact(hit) ?? '[redacted]';

    const reason =
      '\n⛔  FROZEN PATH — writing blocked\n\n' +
      `"${safeRel}" is inside a path listed in state.json.frozen_paths: "${safeHit}"\n\n` +
      'This path was marked frozen by the founder and cannot be modified by\n' +
      'an agent. This is a deterministic guard — agent instructions cannot\n' +
      'override it.\n\n' +
      // B1 (2026-10-05): the way out used to be "remove the path from state.json.frozen_paths" —
      // a hand edit of the project's record. It is a command now, and the command is the
      // founder's: check-destructive-command.js refuses `sisaas freeze remove` to every agent tool.
      'What is frozen, when, by whom and why:  sisaas freeze list\n\n' +
      'If this file really must change, stop and say why. The founder runs it in their own terminal:\n' +
      `    sisaas freeze remove ${/^[\w./@:-]+$/.test(safeHit) ? safeHit : `"${safeHit}"`} --reason "<why it may change now>"\n`;
    process.stderr.write(reason);
    recordBlock({ hook: 'check-freeze', tool, reason, target: filePath, projectRoot });
    process.exit(2);

  } catch {
    process.exit(0); // Fail open on any error
  }
});
