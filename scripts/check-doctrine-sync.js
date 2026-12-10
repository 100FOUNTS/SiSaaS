#!/usr/bin/env node
// Doctrine sync check.
//
// docs/CATEDRA.md and skills/ss-solution-design/references/principles.md describe how the
// harness works. Nothing kept them honest, so they could drift from the code and nobody
// would notice — which is exactly the failure they document elsewhere: an artifact that
// keeps asserting something that stopped being true.
//
// This does NOT check prose. It checks the handful of claims that are mechanically
// verifiable, because those are the ones that silently rot when the code moves.
//
// Exit 0 = pass | Exit 1 = drift

'use strict'
const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..')
const read = p => fs.readFileSync(path.join(root, p), 'utf8')

const errors = []
const warnings = []

const stateTs = read('cli/src/lib/state.ts')
// Both halves of the 2026-08-23 split: the phrases this check hunts (§120's dissent
// among them) live in bodies that moved to CATEDRA-APLICADA.md. Reading only the
// index half would report every doctrine phrase as missing.
const catedra = read('docs/CATEDRA.md') + '\n' + read('docs/CATEDRA-APLICADA.md')

// --- 1. The always-human gates named in doctrine must match the code -------------
const humanMatch = stateTs.match(/export const ALWAYS_HUMAN_GATES: string\[\] = \[([^\]]+)\]/)
if (!humanMatch) {
  errors.push('state.ts: ALWAYS_HUMAN_GATES not found — this check needs updating')
} else {
  const codeGates = humanMatch[1].match(/'([^']+)'/g).map(s => s.replace(/'/g, ''))
  // Doctrine states these by their phase name, so map to what it should say. `legal` and
  // `viability` LEFT this list on 2026-08-10 and are deliberately absent here: a stale entry
  // would keep passing forever, since CATEDRA still discusses both at length in the dissent.
  const expect = {
    definition: /`definition`/, refinement: /`refinement`/, transition: /Transition Gate/i,
  }
  for (const g of codeGates) {
    const re = expect[g]
    if (!re) { warnings.push(`ALWAYS_HUMAN_GATES has "${g}" with no known doctrine phrasing — add it here`); continue }
    if (!re.test(catedra)) errors.push(`CATEDRA.md never mentions ${g} (expected /${re.source}/) but the code makes it always-human`)
  }
  const claimed = catedra.match(/Tres nunca los puede firmar un agente/)
  if (claimed && codeGates.length !== 3) {
    errors.push(`CATEDRA.md says "Tres nunca los puede firmar un agente" but ALWAYS_HUMAN_GATES has ${codeGates.length}`)
  }

  // --- 1b. A human floor only holds if its phase always runs (CATEDRA §103) -------
  //
  // The rule was written as prose after `light` was found omitting `legal`, and prose is
  // what let the omission live. This is the mechanical form: every always-human PHASE must
  // appear in every rigor level's phase list. `transition` is exempt because it is not a
  // phase — it is the boundary gate, and no level lists it.
  const rigorMatch = stateTs.match(/export const RIGOR_PHASES: Record<Rigor, PhaseId\[\]> = \{([\s\S]*?)\n\}/)
  if (!rigorMatch) {
    warnings.push('state.ts: RIGOR_PHASES not found — the §103 floor-vs-level check cannot run')
  } else {
    for (const line of rigorMatch[1].split('\n')) {
      const m = line.match(/^\s*(\w+):\s*\[([^\]]*)\]/)
      if (!m) continue
      const [, level, body] = m
      const phases = (body.match(/'([^']+)'/g) || []).map(s => s.replace(/'/g, ''))
      for (const g of codeGates) {
        if (g === 'transition') continue   // a gate, not a phase — no level lists it
        if (!phases.includes(g)) {
          errors.push(`rigor "${level}" does not run "${g}", which is in ALWAYS_HUMAN_GATES — ` +
            `a phase that never runs has no gate to sign, so that level deletes the floor rather ` +
            `than softening it (CATEDRA §103)`)
        }
      }
    }
  }
}

// --- 2. Gate count claimed in doctrine must match the state the CLI writes -------
// This used to read `template/state.json` — a file `init` never copies (it writes
// state from INITIAL_STATE in memory; copy-template.js excludes it saying exactly
// that). The template copy had already drifted: pre-inversion gate order, 17 fields
// behind. A verifier reading a source nothing executes is §125 pointed at itself —
// it passed because both copies happened to hold 19 keys. Now it reads the gates
// block of INITIAL_STATE, the object every project is actually born from.
const gateCountClaim = catedra.match(/\*\*(\d+) gates en SiSaaS\*\*/)
if (gateCountClaim) {
  const gatesBlock = stateTs.match(/export const INITIAL_STATE[\s\S]*?gates:\s*\{([^}]*)\}/)
  if (!gatesBlock) {
    errors.push('INITIAL_STATE.gates not found in state.ts — the extraction regex went stale')
  } else {
    const actual = gatesBlock[1].split('\n').filter(l => /^\s*[a-z_]+:\s*'/.test(l)).length
    if (Number(gateCountClaim[1]) !== actual) {
      errors.push(`CATEDRA.md claims ${gateCountClaim[1]} gates; INITIAL_STATE has ${actual}`)
    }
  }
}

// --- 3. Execution order in doctrine must not contradict PHASE_ORDER --------------
const orderMatch = stateTs.match(/export const PHASE_ORDER: PhaseId\[\] = \[([\s\S]*?)\]/)
if (orderMatch) {
  const order = orderMatch[1].split(',')
    .map(s => s.trim().replace(/'/g, '')).filter(Boolean)
  // The two reorderings this harness deliberately made. If doctrine still describes the
  // old sequence anywhere as authoritative, it is now wrong.
  const idx = n => order.indexOf(n)
  if (idx('legal') > idx('business')) errors.push('PHASE_ORDER runs business before legal — the business plan needs the compliance cost')
  if (idx('refinement') > idx('viability')) errors.push('PHASE_ORDER runs viability before refinement — cross-alignment must precede scoring')
} else {
  warnings.push('state.ts: PHASE_ORDER not found — order is no longer explicit data')
}

// --- 4. Dead letters: doctrine concepts no agent references ---------------------
// Not an error. A concept nobody applies is either missing from the phases that need it,
// or is not doctrine. Reporting it is the point — this is what let territory-first and
// the freemium rule sit unused while both were re-derived by hand.
const CONCEPTS = [
  'Territory-First', 'Van Westendorp', 'Product-Led Growth', 'Merchant of Record',
  'Jobs To Be Done', 'Lean Canvas', 'Feature Tier Audit', 'Mutation Testing',
]
// A concept reached through a declared skill IS applied — the skill is how it gets there.
// So this scans agents AND skills; only a concept absent from both is a dead letter.
function collect(dir) {
  const base = path.join(root, dir)
  const out = []
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name)
      if (e.isDirectory()) walk(full)
      else if (e.name.endsWith('.md')) out.push(fs.readFileSync(full, 'utf8'))
    }
  }
  walk(base)
  return out.join('\n').toLowerCase()
}
const applied = collect('agents') + '\n' + collect('skills')
const dead = CONCEPTS.filter(c => catedra.toLowerCase().includes(c.toLowerCase()) && !applied.includes(c.toLowerCase()))
if (dead.length) warnings.push(`Dead letters — in CATEDRA, referenced by no agent: ${dead.join(' · ')}`)

// --- Report ---------------------------------------------------------------------
for (const w of warnings) console.log(`  ⚠ ${w}`)
if (errors.length === 0) {
  console.log('✓ doctrine in sync with code')
  process.exit(0)
}
for (const e of errors) console.error(`  ✗ ${e}`)
console.error(`\n${errors.length} doctrine drift error(s).`)
process.exit(1)
