#!/usr/bin/env node
/**
 * SiSaaS — an open finding may not outlive the story meant to close it
 *
 * **Why this exists (2026-09-11, the field run).** The harness could seal a receipt, trace a requirement,
 * catch a `[NEEDS CLARIFICATION]` marker and count review iterations. What it could not do is
 * notice that a reviewer had named a surviving mutant, that the coordinator had written it into a
 * closed story's record, and that nothing would ever ask about it again.
 *
 * A finding had no LIFECYCLE. It was written and it died there.
 *
 * That is the exact shape this run kept finding in the product all week — a record nobody
 * re-reads — sitting in the harness's own record. Five real defects were written down as
 * "ceilings" across five stories; every one was true, measured and honest, and none of them was
 * scheduled. It took the founder asking twice to turn them into work.
 *
 * And by this project's own doctrine: **an instruction becomes real when it has to leave a trace
 * in an artifact something else verifies.** "The coordinator queues findings" was an instruction.
 * This is the artifact.
 *
 * ── THE CONTRACT ─────────────────────────────────────────────────────────────────────────────
 *
 * A story row MAY carry `open_findings`, an array of:
 *
 *     { "what": "<one line: the defect, not the story>", "covered_by": "<STORY-ID>" }
 *
 * The rule has exactly one clause, and it is the one that cannot be satisfied by writing prose:
 *
 *     `covered_by` must name a story that EXISTS and is NOT `done`.
 *
 * So an open finding is always pointing at live work. When that work closes, whoever closes it
 * must remove the entry — and if they forget, this check fails, because the pointer now names a
 * `done` story. **Forgetting is the failure mode this exists for**, not malice.
 *
 * ── WHAT IT DELIBERATELY DOES NOT DO ─────────────────────────────────────────────────────────
 *
 * It does not read `leader_findings` prose looking for words like "survives" or "ceiling". A text
 * heuristic over a human record is precisely the kind of detector this run has caught being wrong
 * three times — a census by NAME found six hand-rolled comment strippers where a census by SHAPE
 * found twenty-one. If a finding is open, somebody says so in a field. The cost of that honesty is
 * one line of JSON.
 *
 * Exit 0 = every open finding points at live work | Exit 1 = one does not
 */
'use strict'

const fs = require('fs')
const path = require('path')

const ROOT = process.cwd()
const LIST = path.join(ROOT, 'specs', 'feature_list.json')

if (!fs.existsSync(LIST)) {
  console.log('')
  console.log('SiSaaS — open findings check')
  console.log('─'.repeat(52))
  console.log('  No specs/feature_list.json here — not a SiSaaS project, nothing to check.')
  console.log('')
  process.exit(0)
}

const raw = JSON.parse(fs.readFileSync(LIST, 'utf-8'))
const stories = Array.isArray(raw) ? raw : (raw.stories || raw.features || [])
const byId = new Map(stories.map(s => [s.id, s]))

const failures = []
let checked = 0
let carriers = 0

for (const s of stories) {
  const open = s.open_findings
  if (!Array.isArray(open) || open.length === 0) continue
  carriers++

  open.forEach((f, i) => {
    checked++
    const where = `${s.id}.open_findings[${i}]`

    if (!f || typeof f.what !== 'string' || f.what.trim().length < 12) {
      failures.push(`${where}\n      has no readable \`what\` — a finding nobody can read is a finding nobody can close`)
      return
    }
    if (typeof f.covered_by !== 'string' || !f.covered_by.trim()) {
      failures.push(`${where}  "${f.what.slice(0, 70)}"\n` +
        `      has no \`covered_by\`. Every open finding points at the story meant to close it;\n` +
        `      that pointer is what keeps it from being written once and never read again.`)
      return
    }
    const target = byId.get(f.covered_by)
    if (!target) {
      failures.push(`${where}  "${f.what.slice(0, 70)}"\n` +
        `      \`covered_by: ${f.covered_by}\` names no story in this backlog.`)
      return
    }
    if (target.status === 'done') {
      failures.push(`${where}  "${f.what.slice(0, 70)}"\n` +
        `      \`covered_by: ${f.covered_by}\` is DONE — so either the finding was closed and this\n` +
        `      entry should have been removed, or it was NOT closed and the story that was\n` +
        `      supposed to close it shipped without it. Both are worth stopping on, and the\n` +
        `      second is the one this check exists for.`)
    }
  })
}

console.log('')
console.log('SiSaaS — open findings check')
console.log('─'.repeat(52))
console.log(`Stories carrying open findings: ${carriers}`)
console.log(`Open findings checked:          ${checked}`)
console.log('')

if (failures.length) {
  console.log('❌ AN OPEN FINDING IS NOT POINTING AT LIVE WORK')
  for (const f of failures) console.log(`  ✗ ${f}`)
  console.log('')
  console.log('  A finding recorded in a closed story and never scheduled has no lifecycle: it is')
  console.log('  written once and read never. That is the same failure this project keeps finding')
  console.log('  in its own documents, one level up — and it is why five measured defects sat as')
  console.log('  prose for a day on 2026-09-11 until the founder asked twice.')
  console.log('')
  process.exit(1)
}

console.log('✅ Every open finding points at a story that is still open.')
console.log('')
