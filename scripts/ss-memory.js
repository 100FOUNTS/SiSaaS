#!/usr/bin/env node
/**
 * SiSaaS — cross-project memory, queried instead of re-read
 *
 * **The defect.** `~/.claude/ss-learning/observations.jsonl` accumulates every correction,
 * blocker, security finding and deploy incident from every project — and the only consumer
 * read it start to finish, once, inside /ss-learn. Nothing could ask it a question. A new
 * e-commerce project started with zero memory of what the last e-commerce project paid to
 * learn, while the lesson sat on disk twelve lines up from the end of a file nobody queried.
 *
 * Age previously had no effect on retrieval: year-old lessons competed with last week.
 * Freshness is now derived per event at read time, without changing capture or storage.
 *
 * **What this is.** A query tool over the existing store. `ss-preflight` runs it when a
 * project starts (prior lessons for this core/archetype, before any work); `/ss-learn` runs
 * it for tag-based retrieval instead of a linear pass. The capture hook remains the only
 * observations writer; resolve appends to a separate resolution ledger joined at read time.
 *
 * **Why not SQLite.** The concept adopted here is retrieval, not an engine. At the current
 * scale (tens of entries, 5 MB rotation cap) an in-memory scan with field-weighted scoring
 * answers any query in milliseconds, with zero native dependencies — a floor this harness
 * keeps deliberately. The revisit threshold is written down: at 15–20 completed projects,
 * if queries are slow or recall is poor, THEN an index earns its dependency. Building it
 * now would be the "service added for future scale without a story" anti-pattern the
 * architecture phase checks everyone else for.
 *
 * Usage:
 *   node scripts/ss-memory.js query [--phase p] [--category c] [--pattern pat]
 *        [--archetype a] [--core co] [--text "free words"] [--include-own]
 *        [--fresh-only] [--include-resolved] [--limit N] [--json]
 *   node scripts/ss-memory.js resolve --pattern pat --by instinct-id
 *
 *   node scripts/ss-memory.js suggest-pattern "<candidate name or words>" [--json]
 *
 * Scope: reads only the live observations file. Rotated generations (.1) are out of the
 * analysis window by the same doctrine as /ss-learn — patterns old enough to have rotated
 * are patterns nobody acted on.
 */
'use strict'

const fs = require('fs')
const path = require('path')
const os = require('os')
const crypto = require('crypto')

const LEARNING_DIR = path.join(os.homedir(), '.claude', 'ss-learning')
const OBS_FILE = path.join(LEARNING_DIR, 'observations.jsonl')
const RESOLUTIONS_FILE = path.join(LEARNING_DIR, 'resolutions.jsonl')
const META_FILE = path.join(LEARNING_DIR, 'projects.json')

// Review intervals in days (fixed durations, not variable calendar months). These are
// retrieval heuristics, not proof that a lesson is wrong or a security issue resolved.
const REVIEW_AFTER_DAYS = Object.freeze({
  correction: 180,       // Process lessons survive several iterations, but practices evolve.
  gate_revision: 90,     // Gate expectations can change each quarter.
  project_complete: 365, // Whole-project outcomes remain useful over a yearly portfolio cycle.
  phase11_blocker: 30,   // Delivery dependencies and temporary blockers change quickly.
  security_finding: 90,  // Dependencies and mitigations need quarterly reassessment.
  deploy_incident: 90,  // Infrastructure and release procedures change frequently.
})
const now = Date.now()
function freshness(e) {
  const ts = typeof e.ts === 'string' ? Date.parse(e.ts) : NaN
  const days = Object.hasOwn(REVIEW_AFTER_DAYS, e.event) ? REVIEW_AFTER_DAYS[e.event] : 30
  // Unknown event kinds get the shortest interval; missing/invalid/future dates
  // cannot establish freshness. Never rewrite an observation to record this state.
  return Number.isFinite(ts) && ts <= now && now - ts < days * 86400000
    ? 'fresh' : 'needs_review'
}

// Separate from query scoring: naming consults ALL live observations, including own/stale.
function patternWords(value) {
  return [...new Set(value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])]
}

function patternDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1]
    for (let j = 0; j < b.length; j++) {
      next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + (a[i] !== b[j])))
    }
    row = next
  }
  return row[b.length]
}

function suggestPatterns(candidate) {
  const words = patternWords(candidate)
  if (!words.length || !fs.existsSync(OBS_FILE)) return []
  const normalized = words.join('-')
  const groups = new Map()
  for (const line of fs.readFileSync(OBS_FILE, 'utf8').split('\n')) {
    let e
    try { e = JSON.parse(line) } catch { continue }
    if (!e || typeof e.pattern !== 'string' || !e.pattern.trim()) continue
    if (!groups.has(e.pattern)) groups.set(e.pattern, { count: 0, projects: new Set() })
    const group = groups.get(e.pattern)
    group.count++
    if (typeof e.pid === 'string' && e.pid) group.projects.add(e.pid)
  }
  const hits = []
  for (const [pattern, group] of groups) {
    const existing = patternWords(pattern)
    const name = existing.join('-')
    const shared = words.filter(w => existing.includes(w)).length
    const dice = 2 * shared / (words.length + existing.length)
    const length = Math.max(normalized.length, name.length)
    // Two shared tokens + Dice >= 1/2 catch gap-without-entry / gap-without-way-in
    // without suggesting every tag containing 'gap'. Edit <= 20% catches small typos;
    // short names (<5 chars) require equality, avoiding noisy one-letter neighbours.
    const overlap = shared >= 2 && dice >= 0.5
    const budget = Math.floor(length * 0.2)
    const edit = length >= 5 && Math.abs(normalized.length - name.length) <= budget &&
      patternDistance(normalized, name) <= budget
    if (normalized === name || overlap || edit) {
      hits.push({ pattern, count: group.count, projects: group.projects.size })
    }
  }
  return hits.sort((a, b) => b.count - a.count || a.pattern.localeCompare(b.pattern))
}

function runSuggestPattern(args) {
  if (args[1] === undefined || args[1].startsWith('--')) {
    console.error('Usage: node scripts/ss-memory.js suggest-pattern "<candidate name or words>" [--json]')
    process.exit(1)
  }
  const hits = suggestPatterns(args[1])
  if (args.includes('--json')) console.log(JSON.stringify(hits, null, 2))
  else if (!hits.length) console.log('No similar existing patterns.')
  else for (const hit of hits) {
    console.log(`${hit.pattern}: ${hit.count} observation(s), ${hit.projects} project(s)`)
  }
}

const args = process.argv.slice(2)
if (args[0] === 'resolve') {
  try { resolvePattern(); process.exit(0) }
  catch (e) { console.error(e.message); process.exit(1) }
}
if (args[0] === 'suggest-pattern') {
  runSuggestPattern(args)
  process.exit(0)
}
if (args[0] !== 'query') {
  console.log('Usage: node scripts/ss-memory.js query [--phase p] [--category c] [--pattern pat]')
  console.log('       [--archetype a] [--core co] [--text "..."] [--include-own] [--fresh-only] [--include-resolved] [--limit N] [--json]')
  console.log('       resolve --pattern pat --by instinct-id')
  console.log('       suggest-pattern "<candidate name or words>" [--json]')
  process.exit(args.length === 0 ? 1 : 1)
}

function opt(name) {
  const i = args.indexOf('--' + name)
  return i !== -1 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : null
}
// Separate ledger: never mutate capture evidence or share its lock/rotation lifecycle.
// Exact global pattern identity also resolves future occurrences of that named lesson.
// Last valid append wins; malformed/torn records cannot silently resolve a lesson.
function validResolution(r) {
  return r && typeof r.pattern === 'string' && r.pattern.trim() &&
    typeof r.by === 'string' && r.by.trim() && typeof r.ts === 'string' &&
    Number.isFinite(Date.parse(r.ts))
}
function readResolutions() {
  const result = new Map()
  let lines
  try { lines = fs.readFileSync(RESOLUTIONS_FILE, 'utf8').split('\n') }
  catch (e) { if (e.code === 'ENOENT') return result; throw e }
  for (const line of lines) {
    try { const r = JSON.parse(line); if (validResolution(r)) result.set(r.pattern, r) } catch {}
  }
  return result
}
function resolvePattern() {
  const pattern = opt('pattern')?.trim()
  const by = opt('by')?.trim()
  if (!pattern || !by) throw new Error('Usage: resolve --pattern pat --by instinct-id')
  fs.mkdirSync(LEARNING_DIR, { recursive: true })
  // A leading newline isolates any torn prior append. One append per invocation;
  // concurrent resolutions need no read/decide transaction or observation lock.
  fs.appendFileSync(RESOLUTIONS_FILE,
    '\n' + JSON.stringify({ pattern, by, ts: new Date().toISOString() }) + '\n', { mode: 0o600 })
  console.log(`Resolved ${pattern} by ${by}`)
}
const F = {
  phase: opt('phase'), category: opt('category'), pattern: opt('pattern'),
  archetype: opt('archetype'), core: opt('core'), text: opt('text'),
  limit: parseInt(opt('limit') || '5', 10),
  includeResolved: args.includes('--include-resolved'),
  includeOwn: args.includes('--include-own'),
  // Stale lessons stay IN by default, ranked after fresh ones: SiSaaS runs few projects, months
  // apart, and excluding them would empty the memory exactly when a new project starts.
  // `--include-stale` is the old opt-in and is still accepted as a no-op.
  freshOnly: args.includes('--fresh-only'),
  json: args.includes('--json'),
}

if (!fs.existsSync(OBS_FILE)) {
  if (F.json) { console.log('[]'); process.exit(0) }
  console.log('')
  console.log('SiSaaS — cross-project memory')
  console.log('─'.repeat(46))
  console.log('  No learning data yet — observations accumulate as projects run phases.')
  console.log('  (This is expected before the first project completes anything.)')
  console.log('')
  process.exit(0)
}

/** The current project's id, derived exactly the way the capture hook derives it. */
function ownPid() {
  const cwd = process.cwd()
  try {
    const cache = JSON.parse(fs.readFileSync(path.join(LEARNING_DIR, 'id-cache.json'), 'utf-8'))
    if (cache[cwd]) return cache[cwd]
  } catch {}
  try {
    const { execSync } = require('child_process')
    const remote = execSync('git remote get-url origin', { stdio: ['pipe', 'pipe', 'pipe'] }).toString().trim()
    if (remote) return crypto.createHash('sha256').update(remote).digest('hex').slice(0, 12)
  } catch {}
  return crypto.createHash('sha256').update(cwd).digest('hex').slice(0, 12)
}

let meta = {}
try { meta = JSON.parse(fs.readFileSync(META_FILE, 'utf-8')) } catch {}

const entries = fs.readFileSync(OBS_FILE, 'utf-8').split('\n').filter(Boolean).map(l => {
  try { return JSON.parse(l) } catch { return null }
}).filter(Boolean)

const self = F.includeOwn ? null : ownPid()
const tokens = F.text ? F.text.toLowerCase().split(/\W+/).filter(t => t.length > 3) : []
const anyFilter = F.phase || F.category || F.pattern || F.archetype || F.core || tokens.length

const resolutions = readResolutions()
const scored = []
for (const e of entries) {
  if (self && e.pid === self) continue
  const resolution = resolutions.get(e.pattern)
  if (resolution && !F.includeResolved) continue
  const state = freshness(e)
  if (F.freshOnly && state === 'needs_review') continue
  const m = meta[e.pid] || {}
  let score = 0
  if (F.phase && e.phase === F.phase) score += 3
  if (F.category && e.category === F.category) score += 3
  if (F.pattern && e.pattern === F.pattern) score += 4
  if (F.archetype && m.archetype === F.archetype) score += 3
  if (F.core && m.core === F.core) score += 2
  if (tokens.length) {
    // Narrative fields written by ss-learn-capture.js; the CLI delegates to that hook.
    // Match each token once across fields, keeping the five-point cap per observation.
    const text = [e.what || '', e.content || '', ...(e.findings || [])].join('\n').toLowerCase()
    score += Math.min(5, tokens.filter(t => text.includes(t)).length)
  }
  // With filters, an entry that matches none of them is noise, not a weak hit.
  if (anyFilter && score === 0) continue
  scored.push({ score, e, freshness: state, projectMeta: m, resolution })
}
// Even explicit historical retrieval keeps unreviewed lessons behind fresh ones.
scored.sort((a, b) => (a.freshness === 'needs_review') - (b.freshness === 'needs_review') || b.score - a.score || String(b.e.ts).localeCompare(String(a.e.ts)))
const top = scored.slice(0, Number.isFinite(F.limit) && F.limit > 0 ? F.limit : 5)

// The observation spread preserves optional provenance; legacy entries need no migration.
if (F.json) {
  console.log(JSON.stringify(top.map(s => ({ score: s.score, ...s.e, freshness: s.freshness, ...(s.resolution ? { status: 'resolved', resolution: s.resolution } : {}), archetype: s.projectMeta.archetype, core: s.projectMeta.core })), null, 2))
  process.exit(0)
}

console.log('')
console.log('SiSaaS — cross-project memory')
console.log('─'.repeat(46))
console.log(`Store: ${entries.length} observation(s), ${Object.keys(meta).length} project(s)` +
  (self ? ' · own entries excluded (--include-own to include)' : ''))
console.log('Resolved lessons hidden unless --include-resolved is supplied.')
console.log(F.freshOnly
  ? 'Only fresh lessons shown (drop --fresh-only to include needs_review observations).'
  : 'Fresh lessons first; needs_review observations after them (--fresh-only to hide them).')
console.log('')
if (top.length === 0) {
  console.log('  No matching observations. With few completed projects this is expected —')
  console.log('  it means no prior project paid for this lesson yet, not that none exists.')
  console.log('')
  process.exit(0)
}
for (const { score, e, freshness: state, resolution } of top) {
  console.log(`  [${String(e.ts).slice(0, 10)} · ${state}${resolution ? ` · resolved by ${resolution.by}` : ''} · ${e.project} · ${e.phase}${e.pattern ? ` · ${e.pattern}` : ''}]${anyFilter ? `  (score ${score})` : ''}`)
  const what = String(e.what || '')
  for (let i = 0; i < what.length; i += 92) console.log(`    ${what.slice(i, i + 92)}`)
  console.log('')
}
