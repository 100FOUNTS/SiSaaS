#!/usr/bin/env node
/**
 * SiSaaS — documents that assert a value for a `state.json` field
 *
 * A document is allowed to name a state field. What it is not allowed to do is assert what that
 * field *contains*, and be wrong — which is invisible to everything else the harness runs.
 * `gate verify` seals bytes, so a document whose claim went stale still hashes correctly.
 * `facts verify` compares quotes against `facts.json`, and a boolean like `mvp_backlog_frozen`
 * is not a fact — it has no id, no unit and no owner, so nothing ever looked at it.
 *
 * **Measured:** `backlog.md` carried `**Frozen on:** 2026-08-12 (state.json.mvp_backlog_frozen:
 * true)` while `state.json` held `false`. It was true when written; the freeze then moved to the
 * transition gate, and the flag became derived from `backlog_state`. The document was not wrong
 * when it was signed and became wrong afterwards, without changing a byte — which is exactly the
 * failure mode a hash cannot see. Two consecutive `viability` runs flagged it in prose and
 * nothing turned that into a failing check.
 *
 * Exit 0 = every asserted value matches. Exit 1 = a document asserts something state.json denies.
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

// No `state.json` means this is not a project — the harness repo itself, or a bare checkout.
// That is a legitimate absence, not an empty scan, so it exits 0 and says which of the two it
// is. The §125 guard below still fires on the case that matters: a PROJECT whose documents
// stopped being found.
if (!fs.existsSync(statePath)) {
  console.log('')
  console.log('SiSaaS — state claim check')
  console.log('─'.repeat(46))
  console.log('  No state.json here — not a SiSaaS project, nothing to check.')
  console.log('  (This check runs over a project directory. In the harness repo that is expected.)')
  console.log('')
  process.exit(0)
}
const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'))

function docFiles(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) docFiles(full, acc)
    else if (e.name.endsWith('.md')) acc.push(full)
  }
  return acc
}

/**
 * The live surfaces outside `docs/` that a phase agent reads as INPUT.
 *
 * `progress/current.md` is the first file every phase agent is told to open, and `HANDOFF.md`
 * carries entries each agent is told are inputs rather than suggestions. Scanning `docs/` alone
 * left both outside every verifier the harness owns — `gate verify` seals declared phase
 * OUTPUTS, and neither of these is one. That is the cheapest place in the project to be wrong:
 * guaranteed to be read, checked by nothing.
 *
 * `progress/history.md` and `progress/sessions/` are deliberately absent. They are append-only
 * archives, where a claim that has since gone stale is the record doing its job.
 */
const PROGRESS_REL = fs.existsSync(path.join(ROOT, '.sisaas', 'progress')) ? '.sisaas/progress' : 'progress'
const HANDOFF_REL  = fs.existsSync(path.join(ROOT, '.sisaas', 'HANDOFF.md')) ? '.sisaas/HANDOFF.md' : 'HANDOFF.md'
const LIVE_SURFACES = [`${PROGRESS_REL}/current.md`, HANDOFF_REL]

/** Resolve `a.b.c` against the state object, or undefined. */
function resolve(obj, dotted) {
  return dotted.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj)
}

/**
 * `state.json.some.field: <value>` — the assertion form. A bare mention with no value
 * (`state.json.skipped_tools` in prose) asserts nothing and is left alone; this check exists for
 * claims that can be false, not for references.
 */
const CLAIM = /state\.json\.([a-z_][a-z0-9_.]*)`?\s*:\s*`?(true|false|-?\d+(?:\.\d+)?|'[^']*'|"[^"]*")/gi

/**
 * The SECOND claim form, and the one that actually appears: a bold prose label.
 *
 * **Measured on the field run, 2026-09-11: this check scanned 39 documents and verified ZERO claims.** It
 * was not that the documents were clean — it was that nobody writes `state.json.current_phase:
 * implementation` in prose. What they write, because it is what the template writes, is the
 * header of `progress/current.md`:
 *
 *     **Phase:** `implementation` · **mode:** `autonomous` · **rigor:** light
 *
 * Same assertion, same ability to be false, invisible to the form above. A check that checks
 * nothing is the failure class this project keeps finding in its own tests, and here it was in
 * the checker whose whole job is catching documents that quietly stopped being true.
 *
 * The case it would have caught, which really happened five days earlier: that header read
 * **"Phase: legal — Legal & Compliance"** while `state.json.current_phase` said `implementation`
 * the whole time — written by a `gate approve` that rewrote the line with the next UNSIGNED
 * phase. Nothing reported it; a reader noticed.
 *
 * Scoped to the live surfaces on purpose. In `docs/` a bold `**Mode:**` is as likely to label a
 * product concept as a state field, and a check that guesses is a check that gets switched off
 * the first time it is wrong. On `current.md` and `HANDOFF.md` this header IS the convention.
 */
const LABEL_FIELDS = new Map([
  ['phase', 'current_phase'],
  ['current_phase', 'current_phase'],
  ['mode', 'mode'],
  ['rigor', 'rigor'],
  ['testing_mode', 'testing_mode'],
  ['gate_mode', 'gate_mode'],
])
const LABEL_CLAIM = /\*\*\s*([A-Za-z_][A-Za-z_ ]{1,18}?)\s*:?\s*\*\*\s*:?\s*`?([A-Za-z0-9_.-]+)`?/g

/**
 * A blockquote is quoting something — usually the very sentence that WAS wrong, written down so
 * the next reader learns from it. Checking it would report the record of a fix as the fault, the
 * same reasoning that excludes dated log lines above. the field run's `current.md` opens with exactly
 * that: a quoted block reproducing the bad header, directly under the corrected one.
 */
const QUOTE_LINE = /^\s*>/

/**
 * A machine-appended, timestamped log line — `- 2026-08-14 18:03 — GATE APPROVED: …`,
 * `- 2026-08-13 17:09:10 → Edit: …`. Skipped, and the reason is not convenience.
 *
 * **A claim inside a dated record is historical by construction.** It says what was true at that
 * timestamp, which is the entire purpose of writing it down. The case that forced this: the tail
 * of a real `progress/current.md` carried a gate-approval entry whose text *described the very
 * defect this check exists for* — "backlog.md said `state.json.mvp_backlog_frozen: true` against
 * a real false … the new check-state-claims catches it". Flagging that is not a stricter check,
 * it is a wrong one: it reports the record of a fix as the fault, and the only way a project
 * could satisfy it would be to stop naming state fields when writing down what happened.
 *
 * The line is the same one `projectDocs` draws for `progress/history.md` — live surfaces are
 * checked, archives are not — applied one level down, because `progress/current.md` is both: a
 * live briefing at the top with an append-only log at the bottom.
 */
const LOG_LINE = /^\s*[-*]\s*\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/

const docs = docFiles(path.join(ROOT, 'docs'))
  .concat(LIVE_SURFACES.map(f => path.join(ROOT, f)).filter(f => fs.existsSync(f)))
requireScope('markdown documents under docs/ and the live surfaces', docs.length, 1)

const failures = []
let claimsChecked = 0

const LIVE_ABS = new Set(LIVE_SURFACES.map(f => path.join(ROOT, f)))

for (const full of docs) {
  const rel = path.relative(ROOT, full).replace(/\\/g, '/')
  const isLive = LIVE_ABS.has(full)
  const lines = fs.readFileSync(full, 'utf-8').split('\n')
  // A log entry may wrap. Its continuation lines are indented and carry no timestamp of their
  // own, so testing each line in isolation would skip the first and flag the rest — which is how
  // the first version of this exclusion behaved, reporting half of one record.
  let inLogEntry = false

  lines.forEach((line, i) => {
    if (LOG_LINE.test(line)) { inLogEntry = true; return }
    if (inLogEntry) {
      if (/^\s+\S/.test(line)) return            // indented continuation of the same entry
      if (!line.trim()) return                   // blank line inside the log block
      inLogEntry = false
    }
    const found = [...line.matchAll(CLAIM)].map(m => [m[1].replace(/\.$/, ''), m[2]])
    if (isLive && !QUOTE_LINE.test(line)) {
      for (const m of line.matchAll(LABEL_CLAIM)) {
        const field = LABEL_FIELDS.get(m[1].trim().toLowerCase().replace(/\s+/g, '_'))
        if (field) found.push([field, `'${m[2]}'`])
      }
    }

    for (const [field, claimedRaw] of found) {
      const actual = resolve(state, field)
      if (actual === undefined) continue // a field this project does not carry — not this check's business
      claimsChecked++

      let claimed
      if (claimedRaw === 'true') claimed = true
      else if (claimedRaw === 'false') claimed = false
      else if (/^['"]/.test(claimedRaw)) claimed = claimedRaw.slice(1, -1)
      else claimed = Number(claimedRaw)

      if (String(claimed) !== String(actual)) {
        failures.push(
          `${rel}:${i + 1}\n      asserts  state.json.${field} = ${JSON.stringify(claimed)}\n` +
          `      actual                    = ${JSON.stringify(actual)}`)
      }
    }
  })
}

console.log('')
console.log('SiSaaS — state claim check')
console.log('─'.repeat(46))
console.log(`Documents scanned: ${docs.length}`)
console.log(`Claims checked:    ${claimsChecked}`)
console.log('')

if (failures.length) {
  console.log('❌ A DOCUMENT ASSERTS A STATE VALUE THAT IS NOT TRUE')
  for (const f of failures) console.log(`  ✗ ${f}`)
  console.log('')
  console.log('  This is not caught anywhere else. A gate signature seals BYTES, so a claim that')
  console.log('  went stale after signing still hashes correctly and reports intact. And a state')
  console.log('  flag is not a registered fact, so `facts verify` never sees it.')
  console.log('')
  console.log('  Usually the document was right when written and the harness changed underneath')
  console.log('  it — which is the case worth catching, because nobody re-reads a signed document')
  console.log('  looking for sentences that became false while it sat still.')
  console.log('')
  process.exit(1)
}

console.log('✅ Every asserted state value matches state.json.')
console.log('')
