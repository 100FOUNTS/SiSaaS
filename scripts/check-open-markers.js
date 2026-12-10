#!/usr/bin/env node
/**
 * SiSaaS — no signed gate stands over an open [NEEDS CLARIFICATION] marker
 *
 * **The convention this backstops.** The Brief block tells every phase agent: a gap filled
 * with a plausible default is MARKED, not buried — `[NEEDS CLARIFICATION: …]` inline, plus a
 * row under Open decisions. `sisaas gate approve` refuses to sign a phase while its outputs
 * carry one. That refusal lives in the CLI — and the project workflow is the enforcement
 * layer that outlives the factory: the plugin uninstalled, the CLI never installed, the
 * receiving team not using Claude Code at all. This check is the same rule with no CLI in it.
 *
 * **What it catches that the CLI cannot.** A marker added to a signed document AFTER the
 * signature. `gate verify` sees that as byte drift, which is true but generic; this says the
 * specific thing — the document a gate stands on now carries an unanswered question, and
 * whoever reads it downstream will take the filled-in guess as a decision.
 *
 * **No duplicated phase→outputs map, deliberately.** The CLI's `PHASE_OUTPUTS` is the only
 * copy of that mapping, and this repo's own history says what duplicated truth does. Instead
 * this reads `state.json.gate_log` — the witness manifest each approval writes — whose
 * sha256 keys ARE the outputs the gate actually sealed. A project with no signed gates has
 * nothing to audit here, and says so rather than passing quietly.
 *
 * Markers in UNSIGNED documents are work in progress and print as information, never failure
 * — flagging them would teach agents to stop writing markers, which inverts the convention.
 *
 * **Same rule as the CLI, or it is a different rule.** This script and `gate approve` had
 * drifted twice by 2026-08-29 (the field run). (1) The CLI exempts only the convention's own
 * placeholders behind a backtick — `[NEEDS CLARIFICATION: ask:<id> …]` and "the question" —
 * after a phase agent wrapped four live markers in backticks and the gate stopped seeing them;
 * this script still exempted ANY backtick-preceded marker, so the hatch the CLI closed stayed
 * open here. (2) The CLI reads `open-questions.json`: a marker naming a registered OPEN founder
 * question is carried to the human gate under `gate_mode: auto` (the agent may not decide it;
 * the registry keeps it from being decided by nobody), and a marker naming a question the
 * registry has CLOSED is text nobody updated when the answer arrived — a different defect with
 * a different fix, "fold the recorded answer in". This script called all three the same thing
 * and printed the CLI's refusal as the explanation, which was false for the carried ones and
 * unhelpful for the stale ones (five of the field run's six were stale).
 *
 * Exit 0 = no signed gate stands over an ownerless or stale marker (carried ones print as ⚑).
 * Exit 1 = at least one signed gate stands over a marker with no owner, or over a closed one.
 */
'use strict'

const fs = require('fs')
const path = require('path')
const { requireScope } = require('./lib/scope')

const ROOT = process.cwd()
// Layout v2 (2026-08-26): state.json lives under .sisaas/; the v1 root
// location is the fallback so unmigrated projects (and the fixtures, which
// stay v1 on purpose — they double as the fallback's regression test) work.
const statePath = [path.join(ROOT, '.sisaas', 'state.json'), path.join(ROOT, 'state.json')]
  .find(p => fs.existsSync(p)) || path.join(ROOT, 'state.json')

if (!fs.existsSync(statePath)) {
  console.log('')
  console.log('SiSaaS — open markers check')
  console.log('─'.repeat(46))
  console.log('  No state.json here — not a SiSaaS project, nothing to check.')
  console.log('  (This check runs over a project directory. In the harness repo that is expected.)')
  console.log('')
  process.exit(0)
}

const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'))
const gateLog = Array.isArray(state.gate_log) ? state.gate_log : []

console.log('')
console.log('SiSaaS — open markers check')
console.log('─'.repeat(46))

/**
 * Unquoted markers in one file. Only the convention's OWN placeholders count as quotes —
 * `[NEEDS CLARIFICATION: ask:<id> …]` or "the question" verbatim, behind a backtick. Anything
 * else behind a backtick is a live marker wearing one — the CLI's rule since a real phase
 * agent did exactly that; this script kept the older, wider exemption until 2026-08-29.
 */
function markersIn(full) {
  const out = []
  const lines = fs.readFileSync(full, 'utf-8').split('\n')
  lines.forEach((line, i) => {
    const at = line.indexOf('[NEEDS CLARIFICATION')
    if (at < 0) return
    const quoted = line[at - 1] === '`' && /^\[NEEDS CLARIFICATION: (ask:<id>|the question)/.test(line.slice(at))
    if (quoted) return
    const ref = line.slice(at).match(/\bask:([A-Za-z0-9_-]+)/)
    out.push({ line: i + 1, text: line.trim().slice(0, 100), id: ref ? ref[1] : null })
  })
  return out
}

/**
 * The registry, read the way `gate approve` reads it: which founder questions are still open
 * (a marker naming one is CARRIED under `gate_mode: auto`, not signed over) and which are
 * closed, with what answer — `answered` · `assumed` · `closed`, all three terminal statuses,
 * since reading only `closed` is how the CLI once passed over five `answered` markers.
 */
function registry() {
  const open = new Set(), closed = new Map()
  const p = [path.join(ROOT, '.sisaas', 'open-questions.json'), path.join(ROOT, 'open-questions.json')]
    .find(f => fs.existsSync(f))
  if (!p) return { open, closed }
  try {
    const qs = JSON.parse(fs.readFileSync(p, 'utf-8')).questions ?? []
    for (const q of qs) {
      if (['closed', 'answered', 'assumed'].includes(q.status ?? '')) {
        closed.set(q.id, (q.closed_with ?? q.answer ?? q.assumed_position ?? '').slice(0, 160))
      } else if (q.closable_by === 'founder') open.add(q.id)
    }
  } catch { /* an unreadable registry registers nothing — every marker is then ownerless */ }
  return { open, closed }
}
// Under `auto` an agent signs the non-floor gates and carries founder questions to the next
// human gate. Under `supervised` a human signed, and the CLI blocks open markers for a human
// in every mode — so a marker behind a human-floor signature is never "carried".
const HUMAN_FLOOR = new Set(['definition', 'refinement', 'transition'])
const carriesToHumanGate = (phases) =>
  state.gate_mode === 'auto' && !phases.some(ph => HUMAN_FLOOR.has(ph))

if (gateLog.length === 0) {
  console.log('  No signed gates in gate_log yet — nothing is sealed, nothing to audit.')
  console.log('  (Markers in work-in-progress documents are the convention operating, not a finding.)')
  console.log('')
  process.exit(0)
}

// A document can be sealed by more than one gate (backlog.md by `backlog` and `refinement`);
// report it once, under every phase that signed it.
const sealedBy = new Map() // rel -> [phase, ...]
for (const e of gateLog) {
  for (const rel of Object.keys(e.sha256 ?? {})) {
    const norm = rel.replace(/\\/g, '/')
    if (!sealedBy.has(norm)) sealedBy.set(norm, [])
    sealedBy.get(norm).push(e.phase)
  }
}
requireScope('documents sealed by signed gates', sealedBy.size)

const { open: openFounder, closed } = registry()
const failures = []   // no registered owner — a guess nobody decided
const stale = []      // names a question the registry already closed — text nobody updated
const carried = []    // names an open founder question, behind an agent signature in `auto`
let sealedScanned = 0
for (const [rel, phases] of sealedBy) {
  const full = path.join(ROOT, rel)
  if (!fs.existsSync(full)) continue // a sealed-then-deleted doc is gate verify's finding, not this one's
  sealedScanned++
  for (const m of markersIn(full)) {
    const entry = `${rel}:${m.line} — sealed by gate(s): ${[...new Set(phases)].join(', ')}\n      ${m.text}`
    if (m.id && closed.has(m.id)) stale.push({ entry, id: m.id, answer: closed.get(m.id) })
    else if (m.id && openFounder.has(m.id) && carriesToHumanGate(phases)) carried.push(entry)
    else failures.push(entry)
  }
}

console.log(`Signed gates:      ${gateLog.length}`)
console.log(`Sealed documents:  ${sealedScanned} scanned`)
console.log('')

if (carried.length) {
  console.log(`⚑ ${carried.length} marker(s) carried to the next human gate — each names a registered open founder question:`)
  for (const c of carried) console.log(`  · ${c}`)
  console.log('  Not a finding: under `gate_mode: auto` the agent may not decide these, and the human')
  console.log('  gate refuses to sign while any has no answer and no assumed position.')
  console.log('')
}

if (stale.length) {
  console.log('❌ A SIGNED GATE STANDS OVER A MARKER WHOSE QUESTION THE REGISTRY ALREADY CLOSED')
  for (const st of stale) {
    console.log(`  ✗ ${st.entry}`)
    console.log(`      ${st.id} was answered: ${st.answer || '(no text recorded)'}`)
  }
  console.log('')
  console.log('  These are not open decisions — they are text nobody updated when the answer')
  console.log('  arrived. Fold the recorded answer into the document and re-seal the gate.')
  console.log('  Signing over one publishes a gap that was closed; a later phase reads it as open.')
  console.log('')
}

if (failures.length) {
  console.log('❌ A SIGNED GATE STANDS OVER AN OPEN [NEEDS CLARIFICATION] MARKER')
  for (const f of failures) console.log(`  ✗ ${f}`)
  console.log('')
  console.log('  `sisaas gate approve` refuses to sign over one of these, so either the marker')
  console.log('  was added after the signature, or the gate was signed without the CLI. Both end')
  console.log('  the same way: a downstream reader takes the filled-in guess for a decision.')
  console.log('  Close it — founder answer, confirmed default, or written non-goal — and re-seal')
  console.log('  through review; never by editing the record.')
  console.log('')
}

if (stale.length || failures.length) process.exit(1)

console.log('✅ No signed gate stands over an open or stale marker.')
console.log('')
