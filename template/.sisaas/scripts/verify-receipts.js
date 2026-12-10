#!/usr/bin/env node
/**
 * Standalone receipt verifier — no dependencies, no sisaas CLI required.
 *
 * `sisaas receipt verify` does the same job, but the CLI is private: it cannot be
 * installed from a public registry, so a CI runner cannot rely on it. And CI is
 * the one enforcement layer that survives everything else being absent — the
 * plugin uninstalled, the CLI never installed, the receiving team not using
 * Claude Code at all. A gate that only works with the factory attached is not
 * inherited by the product.
 *
 * So this file duplicates the hashing rule on purpose. The rule it must match is
 * in cli/src/commands/receipt.ts → hashFile():
 *
 *   - text files are normalised CRLF → LF before hashing
 *   - binary files (a NUL byte in the first 8KB) are hashed as-is
 *
 * Change one, change the other, or a receipt sealed locally will fail in CI for
 * no reason and the gate gets switched off within a week.
 *
 * Usage:  node scripts/verify-receipts.js
 * Exit:   0 = every approved receipt matches · 1 = at least one broken
 */

const { createHash } = require('crypto')
const { existsSync, readFileSync } = require('fs')
const { join } = require('path')
const { readReceipts } = require('./lib/receipts.cjs')

// Layout v2 (`.sisaas/state.json`) first, the v1 root location as fallback — the same resolution
// order `check-db-write-errors.js` has always used.
//
// **This file only ever looked at the root**, and every SiSaaS project since layout v2 keeps its
// state under `.sisaas/`. So inside a real project the very first `existsSync` failed, and this
// printed "not a SiSaaS project, nothing to verify" and **exited 0** — from the repository root of
// a project holding sealed receipts. Found 2026-09-10 by a spec author running it in the field run, on a
// day when nine receipts had been sealed and not one of them had ever been checked by this script.
//
// It is the failure class the receipts themselves exist to prevent, in the tool that verifies
// them: a question that could not be asked, reported as an answer of yes. A verifier that cannot
// find its subject must say so loudly, not pass quietly — which is why the message below now
// distinguishes "there is no project here" from "there is a project and I could not read it".
const STATE = [join(process.cwd(), '.sisaas', 'state.json'), join(process.cwd(), 'state.json')]
  .find(p => existsSync(p))

if (!STATE) {
  // A directory carrying `specs/` or `.sisaas/` IS a SiSaaS project with unreadable state, and
  // saying "nothing to verify" there is the bug above wearing a different path.
  if (existsSync(join(process.cwd(), '.sisaas')) || existsSync(join(process.cwd(), 'specs'))) {
    console.error('✗ This looks like a SiSaaS project, but no state.json was found at')
    console.error('  .sisaas/state.json or ./state.json — so no receipt could be verified.')
    console.error('  Run from the project root. An absence of evidence is not evidence.')
    process.exit(1)
  }
  console.log('state.json not found — not a SiSaaS project, nothing to verify')
  process.exit(0)
}

let state
try {
  state = JSON.parse(readFileSync(STATE, 'utf-8'))
} catch (e) {
  console.error('✗ state.json is not valid JSON:', e.message)
  process.exit(1)
}

function hashFile(rel) {
  const full = join(process.cwd(), rel)
  if (!existsSync(full)) return null
  let buf
  try { buf = readFileSync(full) } catch { return null }
  const isBinary = buf.subarray(0, 8192).includes(0)
  const content = isBinary
    ? buf
    : Buffer.from(buf.toString('utf-8').replace(/\r\n/g, '\n'), 'utf-8')
  return createHash('sha256').update(content).digest('hex')
}

// Twins of isSealable (cli/src/lib/receipt-hash.ts) and ownsSpecOf (cli/src/commands/receipt.ts).
// The CLI skipped these files and this script did not, so on the dogfood project (2026-10-07) the CLI
// verified 41 of 41 while CI failed 2 — over a ledger file and another story's spec that early seals
// caught by accident. Two verifiers on one tree must give one answer.
function isSealable(rel) {
  if (/^(docs\/run\/|test-results\/|playwright-report\/|coverage\/|\.next\/)/.test(rel)) return false
  return !/^(\.sisaas\/|state\.json$|progress\/|HANDOFF\.md$|specs\/feature_list\.json$|next-env\.d\.ts$)/.test(rel)
}
function ownsSpecOf(story, rel) {
  const m = /^specs\/([^/]+)\//.exec(rel)
  return !m || m[1] === story
}

let receipts
try {
  receipts = readReceipts(process.cwd(), state.receipts)
} catch (e) {
  console.error('✗', e.message)
  process.exit(1)
}

// The latest approved receipt per story is the one that governs. Earlier
// attempts are history, not authorisation.
const governing = new Map()
for (const r of receipts) {
  if (r.status === 'approved') governing.set(r.story, r)
}

if (governing.size === 0) {
  console.log('No approved receipts yet — nothing to verify')
  process.exit(0)
}

/**
 * Which story's receipt is the CURRENT authority for each file.
 *
 * Stories share files. A later story lawfully declares a file an earlier one sealed, gets
 * reviewed, and seals it again — and until now that left the earlier receipt permanently broken
 * over a change that had in fact been reviewed. Measured on the field run, 2026-09-10: sixteen approved
 * receipts, eleven of them "broken", and every single break was a later story's reviewed work.
 * A wall of eleven is not a finding, it is wallpaper, and the twelfth — a real one — would have
 * been read past.
 *
 * So a file drifting from an OLD receipt is only reported against the receipt that owns it now.
 * The earlier story's claim is SUPERSEDED, not violated: somebody did review the change, and the
 * newer receipt is where that review is recorded.
 *
 * What this deliberately does NOT excuse: a file that drifted with no later receipt over it. That
 * is still a break, and it is the one this tool exists to catch. Transfer requires a successor —
 * it is not a general amnesty for change.
 *
 * **Ownership is DEMONSTRATED, not declared, and the first draft got that wrong.** It picked the
 * most recently *sealed* receipt by wall-clock time, which is a proxy, and a proxy failed within
 * the hour: two receipts were sealed retroactively for stories that had closed without one, so a
 * story from midday carried a timestamp from midnight and "owned" a file a later story had
 * rewritten. The rule that needs no clock is the one that answers the actual question — **a
 * receipt owns a file when the hash it recorded MATCHES the tree**, because that is precisely the
 * statement "somebody reviewed the bytes that are there now". If no receipt matches the current
 * content, nobody reviewed it, and every claimant is genuinely broken. Order of sealing never
 * enters into it.
 */
const ownerOf = new Map()
for (const [story, r] of governing) {
  for (const [rel, expected] of Object.entries(r.files || {})) {
    if (hashFile(rel) === expected) ownerOf.set(rel, story)
  }
}

/**
 * Which approved slice review read the bytes a drifted file holds now — the twin of `reviewedBy`
 * in cli/src/lib/receipt-hash.ts. Change one, change the other.
 *
 * `build-first` reviews slices (`sisaas review record`), not stories, and seals no new receipt for
 * a slice that rewrites a file an earlier story sealed. Without this every such file reads
 * "modified after approval" forever: 36 of 39 receipts on the dogfood project after one epic, all of
 * them reviewed work. Strict on purpose: the working tree must equal HEAD for the path, and the
 * LAST commit that touched it must sit inside an APPROVED record's base..head. Passive records do
 * not count. Needs git history (CI checks out with fetch-depth: 0); without it, nothing transfers.
 */
const { execFileSync } = require('child_process')
// An `escalated` record counts once the FOUNDER has answered every `ask:<id>` it carries — twin of
// reviewRecordsForReceipts in cli/src/commands/receipt.ts. An assumed or open question does not.
function answeredAsks() {
  try {
    const p = join(process.cwd(), '.sisaas', 'open-questions.json')
    if (!existsSync(p)) return new Set()
    const raw = JSON.parse(readFileSync(p, 'utf-8'))
    const items = Array.isArray(raw) ? raw : (raw.questions || raw.items || [])
    return new Set(items.filter(q => q && q.status === 'answered' && q.id && items.every(o => !o || o.id !== q.id || o.status === 'answered')).map(q => q.id))
  } catch { return new Set() }
}
const ANSWERED = answeredAsks()
const reviewLog = (Array.isArray(state.review_log) ? state.review_log : []).map(r => {
  if (!r || r.outcome !== 'escalated') return r
  const asks = [...String(r.note || '').matchAll(/\bask:([A-Za-z0-9_-]+)/g)].map(m => m[1])
  return asks.length > 0 && asks.every(a => ANSWERED.has(a)) ? { ...r, outcome: 'approved' } : r
})
// git with an ARGUMENT VECTOR, no shell: receipt paths and review_log shas come from state.json,
// which a pull request controls, and a path like `$(touch x)` inside a quoted shell string runs
// under /bin/sh on CI (found by review 2026-10-07, against this function's first version).
function git(...args) { return execFileSync('git', ['-c', 'core.quotepath=false', ...args], { stdio: 'pipe' }).toString().trim() }
const SHA = /^[0-9a-f]{7,64}$/i
// Each approved range is listed ONCE (`git rev-list base..head`); a file then costs two git calls,
// not two per record. One file is claimed by many receipts (a runbook by eighteen).
let reviewedRanges = null
function ranges() {
  if (reviewedRanges) return reviewedRanges
  reviewedRanges = []
  for (const r of reviewLog) {
    if (!r || r.outcome !== 'approved' || !r.base || !r.head || r.base === r.head) continue
    if (!SHA.test(r.base) || !SHA.test(r.head)) continue   // a range that is not two shas transfers nothing
    try {
      const commits = new Set(git('rev-list', `${r.base}..${r.head}`).split('\n').filter(Boolean))
      reviewedRanges.push({ label: `${r.base.slice(0, 7)}..${r.head.slice(0, 7)}`, commits })
    } catch { /* a range git cannot resolve (shallow clone) transfers nothing */ }
  }
  return reviewedRanges
}
const reviewedCache = new Map()
function reviewedBy(rel) {
  if (!reviewedCache.has(rel)) reviewedCache.set(rel, reviewedByUncached(rel))
  return reviewedCache.get(rel)
}
function reviewedByUncached(rel) {
  try { git('diff', '--quiet', 'HEAD', '--', rel) } catch { return null }
  let last = ''
  try { last = git('log', '-1', '--format=%H', '--', rel) } catch { return null }
  if (!last) return null
  for (const range of ranges()) if (range.commits.has(last)) return range.label
  return null
}

console.log('')
console.log('SiSaaS — Receipt verification')
console.log('─'.repeat(60))

let broken = 0
let transferred = 0

for (const [story, r] of [...governing].sort()) {
  const drifted = []
  const missing = []
  const superseded = []

  for (const [rel, expected] of Object.entries(r.files || {})) {
    if (!isSealable(rel)) continue          // ledger file caught by an early seal
    if (!ownsSpecOf(story, rel)) continue   // another story's spec, never this one's to police
    const owner = ownerOf.get(rel)
    const actual = hashFile(rel)
    if (actual === expected) continue
    // Not ours any more: a later story sealed this file, so its state is that story's to answer
    // for. Counted and named at the end rather than silently skipped — an invisible transfer is
    // how "verified" stops meaning anything.
    if (owner && owner !== story) { superseded.push(`${rel} → ${owner}`); continue }
    const review = reviewedBy(rel)
    if (review) { superseded.push(`${rel} → review ${review}${actual === null ? ' (deleted)' : ''}`); continue }
    if (actual === null) missing.push(rel)
    else drifted.push(rel)
  }

  if (drifted.length === 0 && missing.length === 0) {
    transferred += superseded.length
    const n = Object.keys(r.files || {}).length
    const tail = superseded.length > 0 ? `, ${superseded.length} since re-sealed by a later story` : ''
    console.log(`  ✓ ${story.padEnd(24)} ${n} file(s) intact${tail}`)
    for (const f of superseded) console.log(`      ownership transferred:    ${f}`)
  } else {
    broken++
    console.log(`  ✗ ${story.padEnd(24)} receipt no longer matches the tree`)
    for (const f of drifted) console.log(`      modified after approval:  ${f}`)
    for (const f of missing) console.log(`      deleted after approval:   ${f}`)
    for (const f of superseded) console.log(`      ownership transferred:    ${f}`)
  }
}

console.log('')
console.log('─'.repeat(60))

const transferNote = transferred > 0
  ? ` · ${transferred} file(s) since re-sealed by a later story, which is ownership transferring, not drift`
  : ''

if (broken === 0) {
  console.log(`✅ ${governing.size} receipt(s) verified${transferNote}`)
  console.log('')
  process.exit(0)
}

console.log(`❌ ${broken} of ${governing.size} receipt(s) broken${transferNote}`)
console.log('')
console.log('Code changed after it was reviewed, and NO later receipt covers the bytes that')
console.log('are there now — that second half is what makes it a finding rather than a')
console.log('handover. Every file listed above is content nobody has signed off.')
console.log('')
console.log('The fix is not to re-seal: that approves a change nobody read. Send the story')
console.log('back through review, or — if a story is mid-flight over that file — seal ITS')
console.log('receipt when it closes, and this resolves on its own.')
console.log('')
process.exit(1)
