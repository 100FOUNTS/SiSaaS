#!/usr/bin/env node
/**
 * SiSaaS — surface docs claims check
 *
 * The 2026-08-22 audit measured an asymmetry: the two documents with checks on
 * them (CATEDRA, ROADMAP) were sound, and the surface documents without any
 * (README, SOUL, ARQUITECTURA) had ALL drifted — in the same direction, toward
 * the pre-2026-08-12 harness: "17 phases", "two rigor levels", a phantom agent
 * roster, the retired ss-NN naming. The repo had fifteen mechanisms to stop an
 * agent lying about the code and none to stop the README lying about the
 * harness.
 *
 * Same design as check-doctrine-claims: a CURATED list of claims, each anchored
 * by a pattern and compared against the measured source. A generic numeric
 * sweep was tried first and drowned in § references ("§62 cores", "§25 skills")
 * — curation is what keeps zero false positives, at the cost that new claims
 * must be added here when the docs gain them.
 *
 * A claim whose anchor no longer matches is an ERROR, not a skip: a reworded
 * sentence silently un-verifies itself otherwise, which is how check-transition
 * comparisons died (§125).
 *
 * Exit 0 = every anchored claim matches the measurement and no banned dialect
 * survives. Exit 1 = a surface doc is lying about the harness again.
 */
'use strict'
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf-8')

// ── Measurements — from the sources that execute ─────────────────────────────
const stateTs = read('cli/src/lib/state.ts')

const phaseOrder = (stateTs.match(/export const PHASE_ORDER: PhaseId\[\] = \[([\s\S]*?)\]/) || [, ''])[1]
  .split(',').map(s => s.trim().replace(/'/g, '')).filter(Boolean)
const archetypes = (stateTs.match(/export const ARCHETYPE_HINTS[^=]*=\s*\[([\s\S]*?)\]/) || [, ''])[1]
  .split(',').map(s => s.trim().replace(/'/g, '')).filter(Boolean)

const agents = fs.readdirSync(path.join(ROOT, 'agents')).filter(f => f.endsWith('.md')).length
const skillDirs = fs.readdirSync(path.join(ROOT, 'skills'), { withFileTypes: true })
  .filter(d => d.isDirectory() && fs.existsSync(path.join(ROOT, 'skills', d.name, 'SKILL.md'))).length
const hooksJs = fs.readdirSync(path.join(ROOT, 'hooks')).filter(f => f.endsWith('.js')).length
const checks = fs.readdirSync(path.join(ROOT, 'scripts')).filter(f => /^check-.*\.js$/.test(f)).length
const commands = (read('cli/src/index.ts').match(/addCommand\(/g) || []).length

const manifest = JSON.parse(read('skills-manifest.json'))
const manifestExternal = ['required', 'base', 'conditional']
  .reduce((n, cat) => n + Object.keys(manifest[cat] || {}).filter(k => !k.startsWith('_')).length, 0)

// ── The claims ────────────────────────────────────────────────────────────────
// { file, anchor, expect, what } — `anchor` must match; its first capture group
// must equal String(expect).
const CLAIMS = [
  { file: 'README.md', anchor: /sequence of (\d+) named phases/, expect: phaseOrder.length, what: 'phase count in the intro' },
  { file: 'README.md', anchor: /\*\*(\d+)-phase harness\*\*/, expect: phaseOrder.length, what: 'phase count in "What you get"' },
  { file: 'README.md', anchor: /## The (\d+) phases/, expect: phaseOrder.length, what: 'phase table heading' },
  { file: 'README.md', anchor: /\*\*(\d+) product archetypes\*\*/, expect: archetypes.length, what: 'archetype count' },
  { file: 'README.md', anchor: /\*\*(\d+) ecosystem skills\*\*/, expect: manifestExternal, what: 'ecosystem skill count vs manifest' },
  { file: 'README.md', anchor: /Gate criteria for all (\d+) phases/, expect: phaseOrder.length, what: 'CHECKPOINTS description in project tree' },
  // The plugin layout moved from README.md to CONTRIBUTING.md (2026-12-09): it is contributor material.
  { file: 'CONTRIBUTING.md', anchor: /(\d+) harness checks/, expect: checks, what: 'check count in plugin layout' },
  { file: 'CONTRIBUTING.md', anchor: /(\d+) phase agents/, expect: agents, what: 'agent count in plugin layout' },
  { file: 'CONTRIBUTING.md', anchor: /(\d+) SiSaaS skills/, expect: skillDirs, what: 'skill count in plugin layout' },
  { file: 'docs/ARQUITECTURA.md', anchor: /"(\d+) agentes · \d+ hooks · \d+ skills"/, expect: agents, what: 'agent count in C4 diagram' },
  { file: 'docs/ARQUITECTURA.md', anchor: /"\d+ agentes · (\d+) hooks · \d+ skills"/, expect: hooksJs, what: 'hook count in C4 diagram' },
  { file: 'docs/ARQUITECTURA.md', anchor: /"\d+ agentes · \d+ hooks · (\d+) skills"/, expect: skillDirs, what: 'skill count in C4 diagram' },
  { file: 'docs/ARQUITECTURA.md', anchor: /"(\d+) comandos/, expect: commands, what: 'CLI command count in C4 diagram' },
]

// ── Banned dialect — strings that can only mean the doc regressed ────────────
const BANNED = [
  { re: /\bss-\d{2}\b/, why: 'the numbered agent naming was retired in Sprint 15' },
  { re: /transition_harness_2/, why: 'the pre-rename gate key — migrateGateKeys removes it on read' },
  { re: /\b17[\s-](fases|phases|phase\b)/i, why: `PHASE_ORDER has ${phaseOrder.length} phases` },
  { re: /[Ss]on dos niveles|two levels, not three/, why: 'rigor has three levels: reduced | light | full' },
  { re: /No phase advances without explicit human sign-off/, why: 'false under gate_mode: auto — the human floor is definition/refinement/transition' },
]
const SURFACE = ['README.md', 'CONTRIBUTING.md', 'SOUL.md', 'docs/ARQUITECTURA.md']

// ── Run ───────────────────────────────────────────────────────────────────────
const errors = []
let verified = 0

for (const c of CLAIMS) {
  const text = read(c.file)
  const m = text.match(c.anchor)
  if (!m) {
    errors.push(`${c.file} — anchor for "${c.what}" no longer matches (${c.anchor}). ` +
      `If the sentence was reworded, re-anchor it here — a claim that unhooks itself is unverified, not gone.`)
  } else if (Number(m[1]) !== c.expect) {
    errors.push(`${c.file} — ${c.what}: says ${m[1]}, measured ${c.expect}`)
  } else {
    verified++
  }
}

for (const file of SURFACE) {
  const lines = read(file).split('\n')
  for (const b of BANNED) {
    lines.forEach((l, i) => {
      if (b.re.test(l)) errors.push(`${file}:${i + 1} — banned dialect ${b.re}: ${b.why}\n      ${l.trim().slice(0, 100)}`)
    })
  }
}

console.log('')
console.log('SiSaaS — surface docs claims check')
console.log('─'.repeat(46))
console.log(`Measured: ${phaseOrder.length} phases · ${agents} agents · ${skillDirs} skills · ${hooksJs} hooks · ${checks} checks · ${commands} commands · ${archetypes.length} archetypes · ${manifestExternal} ecosystem skills`)
console.log(`Claims verified: ${verified}/${CLAIMS.length}`)
console.log('')

if (errors.length) {
  console.log('❌ A SURFACE DOC IS LYING ABOUT THE HARNESS')
  for (const e of errors) console.log(`  ✗ ${e}`)
  console.log('')
  process.exit(1)
}
console.log('✅ README, SOUL and ARQUITECTURA still tell the truth the code measures.')
console.log('')
