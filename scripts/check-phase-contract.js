#!/usr/bin/env node
/**
 * SiSaaS — Phase contract check
 *
 * Two rules the harness already decided and then had no way to enforce:
 *
 *   1. **Order is data.** It lives in `PHASE_ORDER`, and every phase agent states in prose
 *      which gate it waits on. Those are two copies of the same fact and only one of them
 *      is executable.
 *   2. **A phase identity is a name, never a number.** `parsePhaseArg` rejects numbers at
 *      the input, and CATEDRA §68 states they are also never *emitted*.
 *
 * Both were violated across eleven agent files at once, and neither `tsc` nor any of the
 * seven existing checks could see it, because every violation is prose:
 *
 *   · `legal` required *"Phase 6 gate approved"* — `business`, which runs FOUR positions
 *     after it. `refinement` required *"Phase 9"* — `viability`, which runs after it. Two
 *     unsatisfiable prerequisites, not stale ones: an agent obeying the instruction stops
 *     and reports, and the only reason nobody hit it is that no run had reached those
 *     phases since the order changed.
 *   · `business` was moved downstream of `legal` specifically so it could read
 *     `Legal Checklist.md` and put a compliance figure in the P&L. The order moved; the
 *     instruction to read the file was never written. The change looked done because the
 *     mechanism moved, and the phase went on doing exactly what it did before.
 *   · All eleven phase agents told themselves to run `sisaas gate review --phase 7`, which
 *     the CLI refuses on purpose.
 *
 * So: PHASE_ORDER is read from `cli/src/lib/state.ts` — never restated here. Restating it
 * would let both copies drift together while this check reported clean, which is precisely
 * the failure it exists to catch.
 *
 * Exit 1 = a prerequisite disagrees with PHASE_ORDER, or an instruction emits a number.
 */

'use strict'
const fs = require('fs')
const path = require('path')
const { requireScope } = require('./lib/scope')

const ROOT = path.resolve(__dirname, '..')
const AGENTS = path.join(ROOT, 'agents')

function die(msg) {
  console.error(`\n✗ ${msg}`)
  process.exit(1)
}

// ── The two lists that own the truth, read from source ────────────────────────
//
// `check-gate-outputs.js` reads PHASE_ORDER the same way, for the same reason. If either
// regex stops matching, this dies rather than continuing with an empty list — an empty
// expectation makes every claim below pass vacuously, which is how `check-mcp-contract`
// spent an unknown number of runs verifying nothing.

const stateSrc = fs.readFileSync(path.join(ROOT, 'cli/src/lib/state.ts'), 'utf8')

const om = stateSrc.match(/export const PHASE_ORDER: PhaseId\[\] = \[([\s\S]*?)\n\]/)
if (!om) die('could not read PHASE_ORDER from cli/src/lib/state.ts — this check needs updating')
const ORDER = om[1].split(',').map(s => s.trim().replace(/'/g, '')).filter(Boolean)
if (ORDER.length < 2) die(`PHASE_ORDER parsed to ${ORDER.length} entries — refusing to check against it`)

const pm = stateSrc.match(/export const PARALLEL_PAIRS: \[PhaseId, PhaseId\]\[\] = \[([\s\S]*?)\n\]/)
if (!pm) die('could not read PARALLEL_PAIRS from cli/src/lib/state.ts — this check needs updating')
const PAIRS = [...pm[1].matchAll(/\['([a-z]+)',\s*'([a-z]+)'\]/g)].map(m => [m[1], m[2]])

/**
 * Mirrors `LEGACY_NUMBERS` in state.ts, which is `Object.freeze`d and documented as never
 * growing — new phases get names only. A frozen table is the one kind safe to restate: it
 * has nothing to drift into. Its values are also the complete set of phase names.
 */
const LEGACY_NUMBERS = {
  '0': 'preflight', '1': 'intake', '2': 'market', '3': 'definition',
  '4': 'architecture', '4.5': 'design', '4b': 'design', '04b': 'design',
  '5': 'backlog', '6': 'business', '7': 'legal', '8': 'marketing',
  '9': 'viability', '10': 'refinement', '11': 'implementation', '12': 'testing',
  '13': 'security', '14': 'deploy', '15': 'delivery', '16': 'growth',
}
const PHASE_NAMES = new Set(Object.values(LEGACY_NUMBERS))

/** Agent slug → phase. Mirrors `SLUG_ALIASES` in check-mcp-contract.js; same decisions. */
const SLUG_ALIASES = {
  'business-docs': 'business', 'handoff': 'delivery', 'seo': 'marketing',
  'spec-author': 'implementation', 'implementer': 'implementation',
  'reviewer': 'implementation', 'mutation': 'implementation',
}

function phaseOf(file) {
  const m = file.match(/^ss-(?:[\d.b]+-)?(.+)\.md$/)
  const slug = m ? m[1] : null
  if (slug && slug in SLUG_ALIASES) return SLUG_ALIASES[slug]
  if (slug && PHASE_NAMES.has(slug)) return slug
  const num = (file.match(/ss-(\d+(?:\.\d+)?b?)/) || [])[1]
  return (num && LEGACY_NUMBERS[num]) || null
}

/**
 * Agents with no gate to wait on. Each is a decision with a reason, so that an agent
 * missing from the check is visible rather than silently unverified:
 *
 *   preflight   first phase — nothing precedes it
 *   ss-11-*     four agents share the `implementation` phase and are invoked by
 *               ss-leader inside it, gated by spec approval, not by a phase gate
 *   ss-seo   NOT A PHASE. Runs inside `marketing`, before that gate exists
 *   ss-grants   parallel track with no slot in PHASE_ORDER. `definition` is a floor
 *               it may start from, not the phase that precedes it
 *   ss-leader   the orchestrator; owns no phase
 */
const NO_PREREQ = {
  'ss-preflight.md': 'first phase',
  'ss-implementer.md': 'invoked inside implementation',
  'ss-mutation.md': 'invoked inside implementation',
  'ss-reviewer.md': 'invoked inside implementation',
  'ss-spec-author.md': 'invoked inside implementation',
  'ss-seo.md': 'not a phase — runs inside marketing',
  'ss-grants.md': 'parallel track, no slot in PHASE_ORDER',
  'ss-leader.md': 'orchestrator, owns no phase',
}

// ── What a phase should be waiting on ────────────────────────────────────────
//
// A parallel pair shares one slot: neither member consumes the other's output, so neither
// may wait on the other. Both wait on whatever precedes the pair — and if THAT is itself
// the second member of a pair, both of its members must be signed.

const pairOf = p => PAIRS.find(pair => pair.includes(p))

function expectedGates(phase) {
  const pair = pairOf(phase)
  const slotStart = pair ? Math.min(...pair.map(p => ORDER.indexOf(p))) : ORDER.indexOf(phase)
  if (slotStart <= 0) return []
  const prev = ORDER[slotStart - 1]
  const prevPair = pairOf(prev)
  return prevPair ? [...prevPair].sort() : [prev]
}

// ── The checks ───────────────────────────────────────────────────────────────

const files = fs.readdirSync(AGENTS).filter(f => f.endsWith('.md')).sort()
requireScope('agent files in agents/', files.length, 10)
const errors = []
const info = []
let checked = 0

for (const f of files) {
  const text = fs.readFileSync(path.join(AGENTS, f), 'utf8')

  // 1 — every numeric --phase argument. The CLI rejects these, so an agent following its
  //     own instruction burns a failed call before finding the name itself.
  for (const m of text.matchAll(/--phase (\d[\d.]*b?)\b/g)) {
    const name = LEGACY_NUMBERS[m[1]]
    errors.push(`${f}: emits \`--phase ${m[1]}\` — the CLI rejects numbers` +
      (name ? `; it means \`--phase ${name}\`` : ''))
  }

  if (f in NO_PREREQ) { info.push(`${f} — no prerequisite (${NO_PREREQ[f]})`); continue }

  const phase = phaseOf(f)
  if (phase === null) {
    errors.push(`${f}: filename does not resolve to a phase, and it is not in NO_PREREQ. ` +
      `Either add it with a reason or fix the name.`)
    continue
  }

  // 2 — the prerequisite must name the gates PHASE_ORDER says precede it.
  const sec = text.match(/\n## Prerequisite\n([\s\S]*?)(?=\n## )/)
  if (!sec) { errors.push(`${f}: no \`## Prerequisite\` section`); continue }

  const first = sec[1].trim().split('\n\n')[0]
  const req = first.match(/\*\*Requires:\*\*([\s\S]*)/)
  if (!req) {
    errors.push(`${f}: \`## Prerequisite\` does not open with \`**Requires:**\`. ` +
      `That line is what makes the gate claim checkable instead of prose.`)
    continue
  }

  // The claim is the FIRST SENTENCE after `**Requires:**`, and everything after it is
  // explanation. Without that boundary the reasoning defeats the check: `design`'s
  // prerequisite legitimately explains that it runs in parallel with `legal` and that both
  // need `definition` — three phase names in a paragraph whose actual claim names one.
  const claim = req[1].split(/\.(?:\s|$)/)[0]
  const named = [...new Set([...claim.matchAll(/`([a-z]+)`/g)].map(m => m[1])
    .filter(n => PHASE_NAMES.has(n)))].sort()
  const want = expectedGates(phase)
  checked++

  if (named.join('+') !== want.join('+')) {
    const at = ORDER.indexOf(phase)
    const bad = named.filter(n => ORDER.indexOf(n) > at)
    errors.push(
      `${f} (\`${phase}\`, position ${at + 1}): requires ${named.map(n => `\`${n}\``).join(' + ') || '(none named)'}` +
      `\n      PHASE_ORDER says it should require ${want.map(n => `\`${n}\``).join(' + ') || '(nothing)'}` +
      (bad.length
        ? `\n      ⛔ UNSATISFIABLE: ${bad.map(n => `\`${n}\``).join(', ')} runs AFTER this phase. ` +
          `An agent obeying this stops and reports.`
        : '')
    )
  }
}

// ── 3 — skills must not speak the retired numeric dialect ────────────────────
//
// The 2026-08 rename made phase names the identity everywhere, but the skills are prose
// and no check read them: `--from-phase 2`, gate keys `phase_04`, `transition_harness_2`
// all survived the rename inside skills/*/SKILL.md and were emitted verbatim to users.
// This section is the gap that let that happen.

const SKILLS = path.join(ROOT, 'skills')
const NUMERIC_DIALECT = [
  { re: /phase_\d/, label: 'numeric gate key (`phase_<N>`) — gate keys are phase names' },
  { re: /--phase\s+\d/, label: 'numeric `--phase <N>` — the CLI rejects numbers' },
  { re: /transition_harness_2/, label: 'retired gate key `transition_harness_2` — the gate is `transition`' },
  { re: /--from-phase\s+\d/, label: 'numeric `--from-phase <N>` — the CLI rejects numbers' },
]

let skillFiles = []
if (fs.existsSync(SKILLS)) {
  for (const dir of fs.readdirSync(SKILLS)) {
    const skillMd = path.join(SKILLS, dir, 'SKILL.md')
    if (fs.existsSync(skillMd)) skillFiles.push(skillMd)
    const refs = path.join(SKILLS, dir, 'references')
    if (fs.existsSync(refs)) {
      for (const r of fs.readdirSync(refs)) {
        if (r.endsWith('.md')) skillFiles.push(path.join(refs, r))
      }
    }
  }
}

let skillsChecked = 0
for (const file of skillFiles) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/')
  const lines = fs.readFileSync(file, 'utf8').split('\n')
  skillsChecked++
  lines.forEach((line, i) => {
    for (const { re, label } of NUMERIC_DIALECT) {
      if (re.test(line)) {
        errors.push(`${rel}:${i + 1}: ${label}\n      ${line.trim()}`)
      }
    }
  })
}

console.log('')
console.log('SiSaaS — Phase contract')
console.log('──────────────────────────────────────────────')
console.log(`PHASE_ORDER:      ${ORDER.length} phases, read from state.ts`)
console.log(`PARALLEL_PAIRS:   ${PAIRS.map(p => p.join(' ∥ ')).join(', ') || 'none'}`)
console.log(`Prerequisites:    ${checked} checked, ${Object.keys(NO_PREREQ).length} exempt with a reason`)
console.log(`Skills scanned:   ${skillsChecked} files for the retired numeric dialect`)

if (checked === 0) {
  die('not one prerequisite was checked — every claim below would have passed vacuously.\n' +
      '  The `**Requires:**` convention or the filename resolver has changed.')
}

if (skillsChecked === 0) {
  die('not one skill file was scanned — skills/*/SKILL.md has moved, or the resolver broke.\n' +
      '  An empty scan makes the numeric-dialect check pass vacuously.')
}

if (errors.length === 0) {
  console.log('\n✓ Every prerequisite names the gate PHASE_ORDER puts before it, no')
  console.log('  instruction emits a phase number, and no skill speaks the retired')
  console.log('  numeric dialect.')
  process.exit(0)
}

console.log('')
for (const e of errors) console.error(`  ✗ ${e}`)
console.error(`\n${errors.length} violation(s).`)
console.error('A prerequisite is the first instruction a phase agent obeys. When it names the')
console.error('wrong gate the phase waits on the wrong thing; when it names a later one, the')
console.error('phase cannot start at all — and PHASE_ORDER, which actually runs, says nothing.')
process.exit(1)
