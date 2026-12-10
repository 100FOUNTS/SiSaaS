#!/usr/bin/env node
// Unintended duplication — the inverse of check-shared-blocks.
//
// `check-shared-blocks` verifies that blocks MEANT to be identical stay identical. Nothing
// looked for the opposite: the same content living in two places where neither declares the
// other as its source. That is not a drift risk in waiting — it has already cost:
//
//   - `template/docs/process/cores/hardware.md` carried a weighted criteria table that had
//     drifted from the one in `agents/ss-viability.md`. Two homes for one fact, nobody
//     comparing, and it surfaced only because somebody moved the content for another reason.
//   - The two copy lists — one in `init`, one in `upgrade` — that between them shipped a
//     project with no `HANDOFF.md` and left `rerun-protocol.md` out of every existing
//     project. Same shape: one fact, two places, no comparison.
//
// TUNED FOR SIGNAL, NOT RECALL — deliberately, and the repo has the reason written down
// (M8: a control that cries wolf gets switched off, and the system is then worse than
// before it existed). Everything here is biased toward reporting few things that are real:
//
//   - a block must be substantial (>= MIN_LINES substantive lines, >= MIN_CHARS)
//   - a pair must be strongly similar (>= SIMILARITY of their substantive lines shared)
//   - if either file names the other, they are NOT reported: a pointer IS a declared source,
//     and that is precisely the arrangement this check wants people to move to
//   - blocks governed by check-shared-blocks are excluded, read from that script rather than
//     re-listed, so a block placed under its governance leaves this one automatically
//
// KNOWN PAIRS carries the duplications already found and accepted, each with the reason and
// where the decision lives. A new one fails the build; a known one is a line of record. That
// is the baseline pattern: this check would otherwise be born red and get switched off on
// its first day, which is the failure it is written to avoid.
//
// Exit 0 = no undeclared duplication | Exit 1 = at least one new pair

'use strict'
const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..')

// ── Thresholds ───────────────────────────────────────────────────────────────
// Chosen by running against this repo and reading every pair the looser settings
// produced. See the header: the goal is a handful of true positives, not coverage.
const MIN_LINES = 5      // substantive lines; below this, matches are boilerplate
const MIN_CHARS = 240    // a block small enough to retype is not a maintenance risk
const SIMILARITY = 0.55  // shared substantive lines / union — see below
const MIN_SHARED = 4     // absolute floor, so two short blocks cannot hit 1.0 on 3 lines

// Why 0.55 and not something that sounds stricter. A pair that has ALREADY drifted scores
// low, and those are the ones worth finding: a seven-row weighted table with two rows
// changed — the exact historical defect — scores 0.55, so 0.65 reported the copies that had
// stayed identical and missed the one that had not. Measured on this corpus: at 0.5 with
// 4-line blocks the check reports six families and all six are real, so the noise floor is
// somewhere below anything worth running. The threshold is therefore set by "is this block
// big enough that two homes for it is a maintenance risk", not by false positives.

// ── Corpus ───────────────────────────────────────────────────────────────────
const ROOTS = ['agents', 'docs', 'template', 'skills']
const SKIP_DIR = new Set(['node_modules', '.git', 'dist', 'cli'])

function walk(dir, out) {
  let entries
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const e of entries) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) { if (!SKIP_DIR.has(e.name)) walk(p, out); continue }
    if (e.name.toLowerCase().endsWith('.md')) out.push(p)
  }
  return out
}

const files = ROOTS.flatMap(r => walk(path.join(root, r), []))
  .map(p => path.relative(root, p).replace(/\\/g, '/'))
  .sort()

// ── Blocks governed by check-shared-blocks ───────────────────────────────────
// Read from that script, not re-declared here. One fact, one source (M7) — and it means
// putting a block under shared-block governance removes it from this report for free.
const GOVERNED = (() => {
  const src = fs.readFileSync(path.join(__dirname, 'check-shared-blocks.js'), 'utf8')
  const m = src.match(/const BLOCKS = \[([\s\S]*?)\]/)
  if (!m) {
    console.error('✗ could not read BLOCKS out of check-shared-blocks.js')
    console.error('  Without it every governed block would be reported here as a new finding,')
    console.error('  which is the noise this check is built to avoid. Refusing to run half-blind.')
    process.exit(1)
  }
  return [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1])
})()

// ── Reading ──────────────────────────────────────────────────────────────────
const text = new Map()   // rel -> raw text
for (const rel of files) {
  try { text.set(rel, fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n')) }
  catch { /* unreadable file is not a finding */ }
}

/** A line worth comparing: normalised, and long enough that matching it means something. */
function substantive(line) {
  const n = line.trim().replace(/\s+/g, ' ').toLowerCase()
  if (n.length < 12) return null
  // Table rules, horizontal rules and bare punctuation match everywhere and mean nothing.
  if (/^[|\-:\s—=*_#>]+$/.test(n)) return null
  return n
}

/**
 * Split a document into candidate blocks: runs of consecutive non-blank lines.
 *
 * A table, a list and a paragraph all come out as one block each, which is the unit a
 * person actually copies. Lines inside a governed shared block are dropped first, so those
 * eleven identical copies never reach the comparison.
 */
function blocks(rel) {
  const raw = text.get(rel)
  if (!raw) return []
  const lines = raw.split('\n')

  const masked = new Array(lines.length).fill(false)
  for (const heading of GOVERNED) {
    let i = lines.findIndex(l => l.trim() === heading || l.startsWith(heading))
    if (i === -1) continue
    for (let j = i; j < lines.length; j++) {
      if (j > i && /^## /.test(lines[j])) break
      masked[j] = true
    }
  }

  const out = []
  let cur = null
  for (let i = 0; i < lines.length; i++) {
    const blank = lines[i].trim() === ''
    if (blank || masked[i]) { if (cur) { out.push(cur); cur = null } ; continue }
    if (!cur) cur = { start: i + 1, lines: [], chars: 0 }
    cur.lines.push(lines[i])
    cur.chars += lines[i].length
  }
  if (cur) out.push(cur)

  return out
    .map(b => ({
      ...b,
      file: rel,
      keys: [...new Set(b.lines.map(substantive).filter(Boolean))],
      head: (b.lines.find(l => l.trim()) || '').trim().slice(0, 88),
    }))
    .filter(b => b.keys.length >= MIN_LINES && b.chars >= MIN_CHARS)
}

const all = []
for (const rel of files) all.push(...blocks(rel))

// ── Candidate pairs, via an inverted index on lines ──────────────────────────
// Comparing every block against every other is 4 million comparisons on this corpus and
// most of them share nothing. Blocks that share no substantive line cannot pass the
// threshold, so only blocks that co-occur on some line are ever compared.
const byLine = new Map()
all.forEach((b, i) => {
  for (const k of b.keys) {
    if (!byLine.has(k)) byLine.set(k, [])
    byLine.get(k).push(i)
  }
})

const shared = new Map()   // "i:j" -> count of shared lines
for (const idxs of byLine.values()) {
  // A line appearing in dozens of blocks is boilerplate ("**Output:**", a common bullet).
  // Pairs built from it are noise, and it is also where the cost blows up.
  if (idxs.length > 12) continue
  for (let a = 0; a < idxs.length; a++) {
    for (let b = a + 1; b < idxs.length; b++) {
      const i = idxs[a], j = idxs[b]
      if (i === j) continue
      const key = i < j ? `${i}:${j}` : `${j}:${i}`
      shared.set(key, (shared.get(key) ?? 0) + 1)
    }
  }
}

/**
 * Does either file point at the other? Then the duplication is declared, not silent.
 *
 * The reference must carry the extension (`hardware.md`) or be a path (`cores/hardware.md`).
 * Matching a bare basename was the first implementation and it was wrong in the direction
 * that matters: `hardware`, `concept` and `design` are ordinary words in these documents, so
 * a bare-name rule silences a pair because one file happened to use the word — including
 * the exact pair this check was written for. Verified by planting the historical defect: it
 * went undetected until this became extension-anchored.
 */
function declaresEachOther(a, b) {
  const refA = a.split('/').pop(), refB = b.split('/').pop()
  const ta = text.get(a) ?? '', tb = text.get(b) ?? ''
  return ta.includes(refB) || tb.includes(refA) || ta.includes(b) || tb.includes(a)
}

const pairs = []
for (const [key, count] of shared) {
  if (count < MIN_SHARED) continue
  const [i, j] = key.split(':').map(Number)
  const A = all[i], B = all[j]
  if (A.file === B.file) continue

  const union = new Set([...A.keys, ...B.keys]).size
  const sim = count / union
  if (sim < SIMILARITY) continue
  if (declaresEachOther(A.file, B.file)) continue

  pairs.push({ i, j, sim, count })
}

// ── One block in eleven files is ONE finding ─────────────────────────────────
//
// The first run of this check reported 53 pairs. They were one paragraph, inlined in
// eleven phase agents — the same content, reported 53 times because every copy pairs with
// every other. A reader scrolling 53 entries to discover there is one problem is a reader
// who switches the check off, so the pairs are collapsed into families: connected
// components over the pair graph, reported once, naming every file that carries the block.
const parent = new Map()
function find(x) {
  if (!parent.has(x)) parent.set(x, x)
  while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x) }
  return x
}
function union(a, b) { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb) }
for (const p of pairs) union(p.i, p.j)

const families = new Map()
for (const p of pairs) {
  const r = find(p.i)
  if (!families.has(r)) families.set(r, { members: new Set(), worst: 1, lines: 0 })
  const f = families.get(r)
  f.members.add(p.i); f.members.add(p.j)
  f.worst = Math.min(f.worst, p.sim)     // the least similar copy: where the drift already is
  f.lines = Math.max(f.lines, p.count)
}

const findings = [...families.values()].map(f => {
  const members = [...f.members].map(i => all[i]).sort((a, b) => a.file.localeCompare(b.file))
  return {
    members,
    files: [...new Set(members.map(m => m.file))].sort(),
    worst: f.worst,
    lines: f.lines,
    head: members[0].head,
  }
}).sort((x, y) => y.files.length - x.files.length || y.lines - x.lines)

// ── Known and accepted ───────────────────────────────────────────────────────
// A family listed here is a duplication somebody looked at and decided to keep, with the
// reason and where the decision is tracked.
//
// Identity is `anchor` + `files`, and it takes both. Paths alone are not enough: three of
// the families below live in overlapping sets of the same agent files, so a path-only rule
// would silence a block nobody has read because a DIFFERENT block in the same files was
// accepted. The anchor is a handful of words from the block, short on purpose — long enough
// to name which block this is, short enough that ordinary editing does not disturb it. It
// is not a fingerprint: fingerprinting the content would make every legitimate edit look
// like a new finding, and drifting content is the thing being watched for, not the key.
//
// A family whose files are all listed is accepted. A NEW file joining it is not: that is
// one more copy of something already known to have too many, and it fires.
const AGENT_GATE_BLOCK = [
  'agents/ss-architecture.md', 'agents/ss-backlog.md', 'agents/ss-business.md',
  'agents/ss-definition.md', 'agents/ss-design.md', 'agents/ss-intake.md',
  'agents/ss-legal.md', 'agents/ss-market.md', 'agents/ss-marketing.md',
  'agents/ss-refinement.md', 'agents/ss-viability.md',
]

const KNOWN = [
  {
    anchor: 'The ✅ marks are not produced by the tool',
    files: AGENT_GATE_BLOCK,
    why: 'The `## Gate` paragraph — that the ticks are written by hand, and into which file. ' +
         'Inlined in 11 phase agents on purpose (a pointer would cost a read at runtime), ' +
         'which is exactly the arrangement check-shared-blocks governs — and this block is ' +
         'not in its BLOCKS list. The fix is to add it there, not to delete a copy. Recorded ' +
         'as known so this check ships green, not because 11 ungoverned copies are fine.',
  },
  {
    anchor: 'It prints this phase\'s checklist next to',
    files: AGENT_GATE_BLOCK,
    why: 'The `sisaas gate review` instruction, same 11 agents. Sits at 67% rather than 100% ' +
         'because each copy names its own phase — which is the intended variation, and also ' +
         'why it cannot go under check-shared-blocks unchanged: that check compares bytes.',
  },
  {
    anchor: 'The registry is authoritative for the value',
    files: [
      'agents/ss-architecture.md', 'agents/ss-business.md', 'agents/ss-definition.md',
      'agents/ss-legal.md', 'agents/ss-market.md', 'agents/ss-viability.md',
    ],
    why: 'The `sisaas facts` rule — registry authoritative for the value, document for the ' +
         'argument — inlined in the six agents that produce load-bearing figures. Shipped ' +
         'with the facts registry itself (PENDING item 12) and never placed under a check.',
  },
]

function known(f) {
  const body = f.members.map(m => m.lines.join('\n')).join('\n')
  return KNOWN.find(k => k.files.length > 0 &&
    f.files.every(x => k.files.includes(x)) &&
    body.includes(k.anchor))
}

const fresh = findings.filter(f => !known(f))
const accepted = findings.filter(f => known(f))

// ── Report ───────────────────────────────────────────────────────────────────
console.log('SiSaaS — Unintended duplication')
console.log('─'.repeat(46))
console.log(`  ${files.length} documents · ${all.length} comparable blocks · ` +
            `threshold ${Math.round(SIMILARITY * 100)}% over ${MIN_LINES}+ lines`)

for (const f of accepted) {
  console.log(`  ○ known  ${f.files.length} copies · ${f.lines} lines · ` +
              `${Math.round(f.worst * 100)}% at its most drifted — ${f.head.slice(0, 52)}…`)
}

if (fresh.length === 0) {
  console.log('')
  console.log('✓ No undeclared duplication above the threshold.')
  process.exit(0)
}

console.log('')
for (const f of fresh) {
  console.log(`  ✗ ${f.files.length} copies · ${f.lines} shared lines · ` +
              `${Math.round(f.worst * 100)}% similar at the most drifted pair`)
  for (const m of f.members) console.log(`      ${m.file}:${m.start}`)
  console.log(`      ${f.head}`)
}
console.log('')
console.log(`${fresh.length} block(s) live in more than one place and none cites another.`)
console.log('Two homes for one fact and nothing comparing them: the copies drift, and the')
console.log('drift is found by whoever moves the content next, not by whoever reads it.')
console.log('')
console.log('Resolve it, or record it: make one the source and have the other point at it,')
console.log('put it under check-shared-blocks if both copies must stay verbatim, or add the')
console.log('pair to KNOWN in this file with the reason it stays.')
process.exit(1)
