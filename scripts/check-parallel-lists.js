#!/usr/bin/env node
/**
 * SiSaaS — parallel lists check
 *
 * The repo's recurring failure, named by its own doctrine and measured by the
 * 2026-08-22 audit: two (or five) copies of one truth with no check between
 * them. HANDOFF.md missing from both copy lists; `.gitignore` in one and not
 * the other; UPGRADE_DIRS missing `.github` and `scripts` so fixes never
 * reached living projects; `sisaas skills list` blind to two real skills;
 * template/state.json drifted for weeks while a verifier read it as truth.
 * Every instance was fixed by hand. This is the guard for the CLASS.
 *
 * Everything here is parsed from the SOURCES (regex over the .ts/.js files),
 * never re-declared — a list restated inside a checker is the defect wearing
 * a badge.
 *
 * Exit 0 = the parallel lists agree. Exit 1 = a new instance of the oldest bug.
 */
'use strict'
const fs = require('fs')
const path = require('path')
const { requireScope } = require('./lib/scope')

const ROOT = path.resolve(__dirname, '..')
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf-8')

const errors = []

/** Extract a `const NAME = [ 'a', 'b', ... ]` string-array literal from source text. */
function stringArray(src, name, file) {
  const m = src.match(new RegExp(`const ${name}\\s*(?::[^=]+)?=\\s*\\[([\\s\\S]*?)\\]`))
  if (!m) { errors.push(`${file} — const ${name} not found; the extraction regex went stale`); return null }
  return [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1])
}

const initTs     = read('cli/src/commands/init.ts')
const upgradeTs  = read('cli/src/lib/upgrade-scope.ts')
const copyJs     = read('cli/scripts/copy-template.js')
const stateTs    = read('cli/src/lib/state.ts')
const skillsTs   = read('cli/src/commands/skills.ts')
const doctorTs   = read('cli/src/commands/doctor.ts')

const TEMPLATE_COPY_DIRS  = stringArray(initTs, 'TEMPLATE_COPY_DIRS', 'init.ts') || []
const TEMPLATE_COPY_FILES = stringArray(initTs, 'TEMPLATE_COPY_FILES', 'init.ts') || []
const UPGRADE_DIRS        = stringArray(upgradeTs, 'UPGRADE_DIRS', 'upgrade-scope.ts') || []
const UPGRADE_FILES       = stringArray(upgradeTs, 'UPGRADE_FILES', 'upgrade-scope.ts') || []
const COPY_DIRS           = stringArray(copyJs, 'COPY_DIRS', 'copy-template.js') || []
const COPY_FILES          = stringArray(copyJs, 'COPY_FILES', 'copy-template.js') || []

requireScope('entries in the six copy/upgrade lists',
  TEMPLATE_COPY_DIRS.length + TEMPLATE_COPY_FILES.length + UPGRADE_DIRS.length +
  UPGRADE_FILES.length + COPY_DIRS.length + COPY_FILES.length, 20)

// ── 1. upgrade may only refresh what init delivers ───────────────────────────
// An UPGRADE entry with no TEMPLATE_COPY counterpart refreshes a path existing
// projects never received — or, in the inverse failure that actually shipped,
// a dir init delivers but upgrade skips means fixes reach new projects only.
for (const d of UPGRADE_DIRS) {
  const covered = TEMPLATE_COPY_DIRS.some(t => d === t || d.startsWith(t + '/'))
  if (!covered) errors.push(`UPGRADE_DIRS has '${d}' but TEMPLATE_COPY_DIRS delivers no such dir — upgrade would refresh what init never gave`)
}
for (const f of UPGRADE_FILES) {
  if (!TEMPLATE_COPY_FILES.includes(f)) {
    errors.push(`UPGRADE_FILES has '${f}' but TEMPLATE_COPY_FILES does not deliver it`)
  }
}
// The known, DELIBERATE asymmetries the other way (init delivers, upgrade
// skips) each carry a reason in upgrade-scope.ts — verify the reason is still
// written rather than re-litigating it here.
for (const d of TEMPLATE_COPY_DIRS) {
  const covered = UPGRADE_DIRS.some(u => u === d || u.startsWith(d + '/'))
  if (!covered && !upgradeTs.includes(`'${d}'`) && !upgradeTs.includes(d)) {
    errors.push(`TEMPLATE_COPY_DIRS delivers '${d}' and upgrade-scope.ts neither refreshes nor mentions why not — fixes there will never reach living projects`)
  }
}

// ── 2. everything in template/ must be claimed by the bundle lists ───────────
// copy-template.js warns-and-continues on a missing entry (exit 0), so a file
// added to template/ and forgotten in the lists ships to NOBODY, silently —
// the exact shape of the HANDOFF.md incident.
const claimed = new Set([...COPY_DIRS, ...COPY_FILES])
for (const entry of fs.readdirSync(path.join(ROOT, 'template'))) {
  if (!claimed.has(entry)) {
    errors.push(`template/${entry} exists but neither COPY_DIRS nor COPY_FILES claims it — it reaches no project`)
  }
}
// And the inverse: a claimed entry that no longer exists is a warn-and-continue
// away from a bundle quietly missing a file.
for (const entry of claimed) {
  if (!fs.existsSync(path.join(ROOT, 'template', entry))) {
    errors.push(`copy-template.js claims template/${entry}, which does not exist — the generator will warn and ship without it`)
  }
}

// ── 3. the four copies of the Harness-1 phase list must be one list ─────────
const phaseOrder = (stateTs.match(/export const PHASE_ORDER: PhaseId\[\] = \[([\s\S]*?)\]/) || [, ''])[1]
  .split(',').map(s => s.trim().replace(/'/g, '')).filter(Boolean)
const harness1 = stringArray(stateTs, 'HARNESS_1', 'state.ts') || []
const rigorBlock = stateTs.match(/const RIGOR_PHASES[\s\S]*?\{([\s\S]*?)\n\}/)
if (rigorBlock) {
  const level = (name) => {
    const m = rigorBlock[1].match(new RegExp(`${name}:\\s*\\[([\\s\\S]*?)\\]`))
    return m ? [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]) : null
  }
  const light = level('light'), full = level('full')
  const first12 = phaseOrder.slice(0, harness1.length)
  if (JSON.stringify(harness1) !== JSON.stringify(first12)) {
    errors.push(`HARNESS_1 is not PHASE_ORDER.slice(0, ${harness1.length}) — reordering PHASE_ORDER left the copy behind`)
  }
  for (const [name, list] of [['light', light], ['full', full]]) {
    if (list && JSON.stringify(list) !== JSON.stringify(harness1)) {
      errors.push(`RIGOR_PHASES.${name} differs from HARNESS_1 — the four copies of the Harness-1 list have split`)
    }
  }
} else {
  errors.push('state.ts — RIGOR_PHASES block not found; the extraction regex went stale')
}

// ── 3b. the pre-commit hook's embedded phase order is a copy of PHASE_ORDER ──
// The hook cannot import the CLI (a project may never install it), so it carries its own
// ORDER array — the exact shape of duplication this check exists for. The numeric dialect
// this copy replaced survived the name migration unnoticed and computed 'phase_NaN' as a
// gate key, blocking every protected-branch commit while the Harness-2 test never fired.
{
  const hook = fs.readFileSync(path.join(ROOT, 'template', '.sisaas', 'hooks', 'pre-commit'), 'utf-8')
  const m = hook.match(/const ORDER = \[([\s\S]*?)\]/)
  if (!m) {
    errors.push('template/.sisaas/hooks/pre-commit — embedded ORDER array not found; the extraction regex went stale or the copy was removed')
  } else {
    const hookOrder = [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1])
    if (JSON.stringify(hookOrder) !== JSON.stringify(phaseOrder)) {
      errors.push('template/.sisaas/hooks/pre-commit ORDER ≠ state.ts PHASE_ORDER — the hook is enforcing a different phase sequence than the CLI')
    }
    const pairs = hook.match(/const PAIRS = \[([\s\S]*?)\];/)
    const hookPairs = pairs ? [...pairs[1].matchAll(/'([^']+)'/g)].map(x => x[1]) : []
    const statePairs = [...((stateTs.match(/export const PARALLEL_PAIRS[^=]*=\s*\[([\s\S]*?)\n\]/) || [, ''])[1]).matchAll(/'([^']+)'/g)].map(x => x[1])
    if (JSON.stringify(hookPairs) !== JSON.stringify(statePairs)) {
      errors.push('template/.sisaas/hooks/pre-commit PAIRS ≠ state.ts PARALLEL_PAIRS — the hook disagrees with the CLI on which phases run in parallel')
    }
  }
}

// Generated projects carry hooks without the CLI source tree.
{
  const hook = 'hooks/check-human-gate.js'
  const phases = stringArray(stateTs, 'ALWAYS_HUMAN_GATES', 'state.ts')
  const guarded = stringArray(read(hook), 'ALWAYS_HUMAN_GATES', hook)
  if (phases && guarded && JSON.stringify(phases) !== JSON.stringify(guarded)) {
    errors.push(`${hook} ALWAYS_HUMAN_GATES ≠ state.ts ALWAYS_HUMAN_GATES — the hook and CLI protect different gates`)
  }
}

// ── 4. the CLI's skill rosters must match skills/ on disk ────────────────────
const skillsOnDisk = fs.readdirSync(path.join(ROOT, 'skills'), { withFileTypes: true })
  .filter(d => d.isDirectory() && fs.existsSync(path.join(ROOT, 'skills', d.name, 'SKILL.md')))
  .map(d => d.name).sort()
requireScope('skills on disk', skillsOnDisk.length, 10)

const cliRoster = [
  ...(stringArray(skillsTs, 'entrySkills', 'skills.ts') || []),
  ...(stringArray(skillsTs, 'phaseSkills', 'skills.ts') || []),
  ...(stringArray(skillsTs, 'utilitySkills', 'skills.ts') || []),
].sort()
if (JSON.stringify(cliRoster) !== JSON.stringify(skillsOnDisk)) {
  const missing = skillsOnDisk.filter(s => !cliRoster.includes(s))
  const ghost = cliRoster.filter(s => !skillsOnDisk.includes(s))
  errors.push(`sisaas skills list roster ≠ skills/ on disk${missing.length ? ` — missing: ${missing.join(', ')}` : ''}${ghost.length ? ` — ghosts: ${ghost.join(', ')}` : ''}`)
}

const nativeSkills = (stringArray(doctorTs, 'NATIVE_SKILLS', 'doctor.ts') || []).sort()
if (JSON.stringify(nativeSkills) !== JSON.stringify(skillsOnDisk)) {
  const missing = skillsOnDisk.filter(s => !nativeSkills.includes(s))
  const ghost = nativeSkills.filter(s => !skillsOnDisk.includes(s))
  errors.push(`doctor NATIVE_SKILLS ≠ skills/ on disk${missing.length ? ` — missing: ${missing.join(', ')}` : ''}${ghost.length ? ` — ghosts: ${ghost.join(', ')}` : ''}`)
}

console.log('')
console.log('SiSaaS — parallel lists check')
console.log('─'.repeat(46))
console.log(`Copy lists: bundle ${COPY_DIRS.length}+${COPY_FILES.length} · init ${TEMPLATE_COPY_DIRS.length}+${TEMPLATE_COPY_FILES.length} · upgrade ${UPGRADE_DIRS.length}+${UPGRADE_FILES.length} · skills on disk: ${skillsOnDisk.length}`)
console.log('')

if (errors.length) {
  console.log('❌ TWO COPIES OF ONE TRUTH HAVE SPLIT')
  for (const e of errors) console.log(`  ✗ ${e}`)
  console.log('')
  process.exit(1)
}
console.log('✅ The copy lists, the phase-list copies and the skill rosters all agree.')
console.log('')
