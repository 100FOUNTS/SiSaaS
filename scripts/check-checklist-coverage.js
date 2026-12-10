#!/usr/bin/env node
/**
 * Does the checklist ask for everything the agent was told to do?
 *
 * **The instance.** `ss-refinement.md` lists `- [ ] All document revenue projections match
 * Phase 3 numbers` among its cross-alignment items. The `refinement` section of CHECKPOINTS.md
 * had no box for it. So the agent did the work, wrote the evidence, and `gate review` reported
 * that evidence as an **orphan** — an answer to no question. The phase was signed with one of
 * its own requirements proven and uncounted.
 *
 * Two lists that must agree: what the agent is instructed to do, and what the gate asks it to
 * prove. Nothing compared them. Same shape as `check-phase-contract` (order vs prose
 * prerequisites) and `check-skill-contract` (declared skills vs manifest) — this repo's
 * recurring failure is two copies of one truth with no check between them.
 *
 * **Scope, stated honestly.** Only agents that write their requirements as `- [ ]` markdown
 * checkboxes can be compared — five of them today. The rest state requirements in prose with
 * no anchor to extract from, and guessing at prose produces the wall of false positives that
 * makes a control get switched off. Those are listed as UNCHECKED rather than silently passed:
 * a check that quietly covers a third of its subject reports success like one that covers all
 * of it, which is how `briefRows` verified nothing for months.
 *
 * Exit 0 = every extractable agent item has a box · Exit 1 = an agent requirement nobody grades
 */
'use strict'
const { readFileSync, readdirSync, existsSync } = require('fs')
const { join, resolve, basename } = require('path')
const { requireScope } = require('./lib/scope')

const ROOT = resolve(__dirname, '..')
const CRITERIA = join(ROOT, 'template', '.sisaas', 'CHECKPOINTS.md')

// Backticks are dropped, their CONTENT is kept. Stripping code spans wholesale deleted the only
// identifying words of requirements that are ABOUT a command or a path — `sisaas gate verify`
// reduced to "exits 0 see the note below", which matches nothing and is nobody's requirement.
const norm = (s) => s
  .replace(/[`*]/g, ' ')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim()

/** First `n` normalised words — the same identity `criterionKey` uses in gate review. */
const key = (s, n = 6) => norm(s).split(' ').filter(Boolean).slice(0, n).join(' ')

const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'is', 'are',
                      'that', 'this', 'with', 'by', 'it', 'its', 'as', 'at', 'be', 'no', 'not'])

/** Content words — what identifies a requirement once articles and glue are dropped. */
const words = (s) => norm(s).split(' ').filter(w => w && w.length > 2 && !STOP.has(w))

/**
 * Overlap, not prefix.
 *
 * A prefix comparison failed on this check's own first run: the agent says "…match Phase 3
 * numbers" and the criterion, written separately, says "…match **the** Phase 3 numbers". One
 * article at word six and two identical requirements stop matching. That is the same brittleness
 * that made `criterionKey` miss half of `preflight` — an identity that breaks on a word nobody
 * chose deliberately is not an identity.
 */
function covered(item, criteria) {
  const w = words(item)
  if (w.length < 3) return true                     // too generic to identify anything
  for (const c of criteria) {
    const cw = words(c)
    const set = new Set(cw)
    const hits = w.filter(x => set.has(x)).length
    // Measured against the SHORTER side. An agent item routinely restates a criterion and adds
    // a qualifier — "No secret in client-side code **— verified by the secret detection scan
    // above**" — and dividing by the longer text scored that 0.44 and called a covered
    // requirement a gap. What "covered" means is that one of the two is contained in the other,
    // not that they are the same length.
    if (hits / Math.min(w.length, cw.length || 1) >= 0.7) return true

    // Or: the opening words agree. Half of an agent item is often a cross-reference —
    // "`sisaas gate verify` exits 0 **— see the note below on Step 5**" — and those trailing
    // words belong to no criterion by design. The first three content words are the identity.
    if (w.length >= 3 && w.slice(0, 3).every(x => set.has(x))) return true
  }
  return false
}

/** `## <phase>` section of CHECKPOINTS.md, as its raw lines. */
function criteriaSection(md, phase) {
  // A leading BOM, compared by code point: the escape once typed in this regex was decoded into the invisible character itself.
  const lines = (md.charCodeAt(0) === 0xFEFF ? md.slice(1) : md).replace(/\r\n/g, '\n').split('\n')
  const i = lines.findIndex(l => new RegExp(`^##\\s+${phase}\\b`, 'i').test(l))
  if (i === -1) return null
  const out = []
  for (let j = i + 1; j < lines.length; j++) {
    if (/^##\s/.test(lines[j])) break
    out.push(lines[j])
  }
  return out
}

if (!existsSync(CRITERIA)) {
  console.log('❌ template/.sisaas/CHECKPOINTS.md not found'); process.exit(1)
}
const criteriaMd = readFileSync(CRITERIA, 'utf-8')

const gaps = []
const unchecked = []
let compared = 0, itemsSeen = 0

for (const file of readdirSync(join(ROOT, 'agents')).filter(f => /^ss-.*\.md$/.test(f)).sort()) {
  const phase = basename(file, '.md').replace(/^ss-/, '')
  const src = readFileSync(join(ROOT, 'agents', file), 'utf-8').replace(/\r\n/g, '\n')

  const agentItems = src.split('\n').filter(l => /^- \[ \]/.test(l)).map(l => l.replace(/^- \[ \]\s*/, ''))
  if (agentItems.length === 0) continue

  // ── Runbooks are not gate criteria, and conflating them was this check's own error ──
  //
  // `ss-deploy` carries 40 boxes; 26 have no criterion, and they should not. They are
  // per-provider steps — "Products and prices created in live mode", "Let's Encrypt certificate
  // issued", "Firebase FCM: VAPID key in prod" — while CHECKPOINTS states OUTCOMES that hold
  // whatever the stack is. Forcing them to match would fill a template every project inherits
  // with items most projects cannot satisfy, and the checklist would be read past instead of
  // read. The two lists are at different altitudes deliberately.
  //
  // So an agent may declare its boxes a runbook. That is a claim to be made in the open, in the
  // agent, not a silent exclusion here.
  if (/<!--\s*checklist-coverage:\s*runbook\s*-->/.test(src)) {
    unchecked.push(`${file} — ${agentItems.length} item(s), declared a runbook: operational steps, not gate criteria`)
    continue
  }

  const section = criteriaSection(criteriaMd, phase)
  if (section === null) {
    // No section at all is a different finding from a section missing one item, and it is not
    // this check's business — several of these agents are Harness 2 or sub-agents with no gate.
    unchecked.push(`${file} — ${agentItems.length} item(s), no "## ${phase}" section in CHECKPOINTS.md`)
    continue
  }

  compared++
  // Each criterion as its own string, plus the whole section: a requirement sometimes lands in
  // a criterion's explanatory tail rather than in its opening line, and one agent line can be
  // covered by two separate criteria.
  const criteria = section.filter(l => /^- \[/.test(l)).map(l => l.replace(/^- \[.\]\s*/, ''))
  criteria.push(section.join(' '))

  for (const item of agentItems) {
    itemsSeen++
    if (covered(item, criteria)) continue
    gaps.push(`${file}\n      "${item.slice(0, 96)}"`)
  }
}

console.log('')
console.log('SiSaaS — checklist coverage')
// The floor this check was missing: every agent extracts via /^- \[ \]/, and a
// reformat that stops that regex matching makes every agent `continue` — gaps
// stays empty and the check exits 0 printing "Agents compared: 0" as success.
// That is scripts/lib/scope.js's exact scenario, in the one extraction-based
// check that did not use it. Five agents carry checkbox items today (the
// header above says seven — measured before two agents moved to prose).
requireScope('agents with extractable checkbox requirements', compared, 5)

console.log('──────────────────────────────────────────────')
console.log(`Agents compared:   ${compared}`)
console.log(`Agent items read:  ${itemsSeen}`)
if (unchecked.length) {
  console.log('')
  console.log('  Not compared (no gate section):')
  for (const u of unchecked) console.log(`    · ${u}`)
}
console.log('')
console.log('  Agents stating requirements only in prose are NOT covered by this check —')
console.log('  they have no extractable anchor. Adding `- [ ]` items to an agent brings it in.')
console.log('')

if (gaps.length === 0) {
  console.log('✅ Every extractable agent requirement has a box in CHECKPOINTS.md.')
  console.log('')
  process.exit(0)
}

console.log('❌ AGENT REQUIREMENTS NOBODY GRADES')
for (const g of gaps) console.log(`  ✗ ${g}`)
console.log('')
console.log('  The agent will do this work and its evidence will answer no criterion —')
console.log('  `gate review` reports it as an orphan and the gate is signed without it.')
console.log('')
process.exit(1)
