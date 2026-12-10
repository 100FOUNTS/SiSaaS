#!/usr/bin/env node
/**
 * SiSaaS — Gate output coverage check
 *
 * Cross-checks two lists that drift apart silently and cost a whole phase when they do:
 *   1. `PHASE_OUTPUTS` in cli/src/commands/gate.ts — what a gate hashes into its
 *      witness manifest when it is approved
 *   2. The documents each phase's own checklist in template/CHECKPOINTS.md demands
 *
 * A document a checklist requires but the gate does not witness is a gate that signs
 * half its evidence. `sisaas gate verify` then cannot detect that document being
 * edited after the signature — which is the entire point of the manifest.
 *
 * This check exists because three separate bugs of exactly this shape shipped and were
 * only found by running the harness end to end:
 *   - PHASE_OUTPUTS[1] omitted `Project Audit.md`, required by Phase 1 for every
 *     `project_source: existing` project
 *   - PHASE_OUTPUTS had no entry for Phase 10 at all — the phase that FREEZES the MVP
 *     backlog, so `mvp_backlog_frozen: true` recorded which backlog was frozen: none
 *   - The agent doc and the gate disagreed on a filename (`Business Plan Draft.md` vs
 *     `Business Plan.md`), so the gate reported a document missing while it sat on disk
 *
 * Exit 0 = every required document is witnessed. Exit 1 = at least one is not.
 * Run from the SiSaaS repo root.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const GATE_TS     = path.join('cli', 'src', 'commands', 'gate.ts');
const CHECKPOINTS = path.join('template', '.sisaas', 'CHECKPOINTS.md');

// Files that appear in checklists but are not phase output documents: harness
// machinery, config, and scaffolding that no gate is meant to witness.
const NOT_AN_OUTPUT = new Set([
  'CHECKPOINTS.md', 'state.json', 'init.sh', 'dev.sh', 'README.md',
  'skills-manifest.json', 'package.json', '.env.local', '.env',
  'specs/feature_list.json', 'progress/current.md', 'progress/history.md',
  // Layout v2 (2026-08-26): the same machinery, at its .sisaas/ addresses. The
  // checklist prose now names these paths; they are still not phase outputs.
  '.sisaas/CHECKPOINTS.md', '.sisaas/state.json', '.sisaas/skills-manifest.json',
  '.sisaas/HANDOFF.md', '.sisaas/progress/current.md', '.sisaas/progress/history.md',
  '.sisaas/process/transferable-patterns.md',
  // HANDOFF.md is a shared channel, not any phase's output — every phase reads it and
  // appends to it, like state.json. Sealing it into one phase's witness manifest would
  // make that gate drift every time a LATER phase writes a finding, which is normal
  // operation, not tampering. What the gate witnesses is the document a phase produced;
  // what HANDOFF carries is traffic between phases.
  'HANDOFF.md',
  // Harness agent definitions. A checklist line may legitimately CITE one — the model-routing
  // item points at where the routing table lives — and a citation is not a deliverable the
  // phase produces. Added 2026-09-07, when that citation made `implementation` look like it
  // owed a document that belongs to the harness itself.
  'ss-leader.md', 'ss-spec-author.md', 'ss-implementer.md', 'ss-reviewer.md', 'ss-mutation.md',
  // 'Development Environment.md' IS architecture's own document, but its Status column is live:
  // every ❌ becomes ✅ as the founder provisions the Supabase project, the API key, the domain —
  // between architecture's signature and the Transition Gate. Sealing it made two criteria of
  // that gate mutually unsatisfiable: `gate verify` exit 0 AND "ALL items ✅" cannot both hold,
  // because satisfying the second breaks the first (the field run, 2026-09-07). Same reason
  // 'stack-verification.json' is not sealed — a document something legitimately rewrites is
  // state, not signed content. CATEDRA §135.
  'docs/operations/Development Environment.md',
  // Phase 'implementation' produces artifacts PER STORY, not per phase: a spec set
  // lives under specs/<story-id>/ and there are dozens. The gate witnesses the frozen
  // backlog, not each story's paperwork — listing them would make the manifest a moving
  // target that changes with every story merged.
  'requirements.md', 'design.md', 'tasks.md', 'archive-report.md',
  'specs/[story-id]/mutation-notes.md',
  // Deploy-platform config the phase writes but no gate needs to witness — these
  // are inputs to a platform, not evidence a human signs.
  'vercel.json', 'railway.json', 'fly.toml', 'Dockerfile',
]);

// Harness reference material a phase READS. `docs/process/` is the methodology that
// ships with every project; it is never a phase's own output.
const IS_REFERENCE = (p) => p.startsWith('docs/process/');

function die(msg) { console.error(`✗ ${msg}`); process.exit(1); }

for (const f of [GATE_TS, CHECKPOINTS]) {
  if (!fs.existsSync(f)) die(`${f} not found — run this from the SiSaaS repo root`);
}

// ── 1. Parse PHASE_OUTPUTS out of the TypeScript source ──────────────────────
const gateSrc = fs.readFileSync(GATE_TS, 'utf8');
const objMatch = gateSrc.match(/const PHASE_OUTPUTS[^=]*=\s*\{([\s\S]*?)\n\}/);
if (!objMatch) die('could not locate the PHASE_OUTPUTS object in gate.ts');

const declared = new Map(); // phase (string) -> Set<path>
{
  // Strip comments so a commented-out path is never counted as declared.
  const body = objMatch[1].replace(/\/\/[^\n]*/g, '');
  const entryRe = /([a-z][a-z0-9]*)\s*:\s*\[([\s\S]*?)\]/g;
  let m;
  while ((m = entryRe.exec(body)) !== null) {
    const paths = [...m[2].matchAll(/'([^']+)'/g)].map(x => x[1]);
    declared.set(m[1], new Set(paths));
  }
}

// ── 2. Pull the documents each phase's checklist references ──────────────────
const cpLines = fs.readFileSync(CHECKPOINTS, 'utf8').split('\n');
const sections = new Map(); // phase (string) -> string[]  (section body lines)
{
  let cur = null;
  for (const line of cpLines) {
    const h = line.match(/^##\s+([a-z][a-z0-9-]*)\b/);
    if (h) { cur = h[1]; sections.set(cur, []); continue; }
    if (/^##\s/.test(line)) { cur = null; continue; }
    if (cur) sections.get(cur).push(line);
  }
}

// Anything declared by an EARLIER phase is that phase's output, not this one's —
// checklists legitimately cross-reference upstream documents.
// Execution order, read from state.ts rather than hardcoded — a numeric comparison used
// to work only because phase ids were numbers, and that stopped being true when they
// became names and the order stopped matching them.
const ORDER = (() => {
  const stateSrc = fs.readFileSync(path.join('cli','src','lib','state.ts'), 'utf8');
  const om = stateSrc.match(/export const PHASE_ORDER: PhaseId\[\] = \[([\s\S]*?)\]/);
  if (!om) die('could not read PHASE_ORDER from state.ts');
  return om[1].split(',').map(s => s.trim().replace(/'/g, '')).filter(Boolean);
})();

function ownedEarlier(phase) {
  const owned = new Set();
  const i = ORDER.indexOf(phase);
  for (const [p, paths] of declared) {
    const j = ORDER.indexOf(p);
    if (j !== -1 && i !== -1 && j < i) paths.forEach(x => owned.add(x));
  }
  return owned;
}

let problems = 0;
let unparseable = 0;

const phases = [...sections.keys()].sort((a, b) => parseFloat(a) - parseFloat(b));
for (const phase of phases) {
  const body = sections.get(phase).join('\n');
  const mine = declared.get(phase) ?? new Set();
  const earlier = ownedEarlier(phase);

  const referenced = new Set(
    [...body.matchAll(/`([^`]+\.(?:md|json))`/g)].map(m => m[1])
  );

  // A checklist may name an upstream document by its bare filename while
  // PHASE_OUTPUTS holds the full path. That is a naming inconsistency worth its own
  // report, not a missing output — resolve on basename before flagging.
  const earlierBase = new Set([...earlier].map(p => path.posix.basename(p)));
  const mineBase    = new Set([...mine].map(p => path.posix.basename(p)));

  const missing = [...referenced].filter(p =>
    !NOT_AN_OUTPUT.has(p) && !IS_REFERENCE(p) &&
    !mine.has(p) && !earlier.has(p) &&
    !mineBase.has(path.posix.basename(p)) && !earlierBase.has(path.posix.basename(p))
  );

  const inconsistent = [...referenced].filter(p =>
    !mine.has(p) && !earlier.has(p) &&
    (mineBase.has(path.posix.basename(p)) || earlierBase.has(path.posix.basename(p)))
  );
  if (inconsistent.length) {
    console.log(`⚠ Phase ${phase} — referenced by bare filename, declared with a full path:`);
    inconsistent.forEach(p => console.log(`    ${p}`));
    unparseable += inconsistent.length;
  }

  if (!declared.has(phase)) {
    // A phase with a checklist but no PHASE_OUTPUTS entry witnesses nothing at all.
    // Phase 11's outputs are per-story with variable paths, so it is exempt.
    if (phase !== '11') {
      console.log(`✗ Phase ${phase} — has a checklist but NO PHASE_OUTPUTS entry.`);
      console.log(`    Its gate hashes nothing: the approval witnesses no document.`);
      problems++;
    }
    continue;
  }

  if (missing.length) {
    console.log(`✗ Phase ${phase} — required by the checklist, not witnessed by the gate:`);
    missing.forEach(p => console.log(`    ${p}`));
    problems += missing.length;
  }

  // An Output line with no machine-readable path cannot be checked by anything.
  const outLine = body.split('\n').find(l => /\*\*Outputs?:\*\*/.test(l));
  if (outLine && !/`[^`]+\.(md|json)`/.test(outLine)) {
    console.log(`⚠ Phase ${phase} — the "Output" checklist line names no backticked path:`);
    console.log(`    ${outLine.trim().slice(0, 96)}`);
    unparseable++;
  }
}

console.log('');
console.log('SiSaaS — Gate output coverage');
console.log('──────────────────────────────────────────────');
console.log(`Phases with a checklist:  ${phases.length}`);
console.log(`PHASE_OUTPUTS entries:    ${declared.size}`);

if (unparseable) {
  console.log(`⚠ ${unparseable} phase(s) with an unparseable Output line (non-blocking).`);
}

if (problems) {
  console.log(`✗ ${problems} document(s) required by a checklist but never hashed at approval.`);
  process.exit(1);
}
console.log('✓ Every document a checklist requires is witnessed by its gate.');
