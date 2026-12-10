#!/usr/bin/env node
// Shared-block drift check.
//
// Five blocks are inlined verbatim across the phase agents — the Brief convention, the
// Handoff protocol, the re-run protocol, the closing-report cap, and the both-scales rule
// (that one only in the six phases between `definition` and `viability`, which are the ones
// that emit a cost, an effort, an obligation or a scope). Roughly 12% of all agent text.
//
// Inlining is deliberate and should NOT be deduplicated: an agent already loads its own
// file, so a pointer to a shared document would cost an extra read at runtime. The cost of
// duplication here is not tokens — it is DRIFT. Change the Brief rule and eleven copies
// must change together, with nothing comparing them.
//
// That is the same failure this harness has hit repeatedly: duplicated truth that can
// diverge, with no mechanism watching. CATEDRA claimed 18 gates against a template holding
// 19 for exactly this reason.
//
// Exit 0 = every copy identical | Exit 1 = drift

'use strict'
const fs = require('fs')
const path = require('path')
const { requireScope } = require('./lib/scope')

const root = path.join(__dirname, '..')
const AGENTS = path.join(root, 'agents')

// Heading → the heading that terminates it. A block runs from its own heading to the next.
const BLOCKS = [
  '## Every document you produce opens with a Brief',
  '## Handoff — read before starting, write before finishing',
  '## If this phase is being re-run',
  '## Your closing report is short. The documents are the report.',
  '## Every cost, effort, obligation and scope is emitted at both scales',
  // Six identical copies that nothing kept identical until 2026-08-13. Found by extending it:
  // `check-duplication` flagged the new paragraphs as an unguarded duplicate, which is exactly
  // what they were. A block inlined six times and unguarded is six versions waiting to happen,
  // and this one carries the rules for `--formula` and `--provenance` — the two fields whose
  // absence let a factor-2 error travel five phases into a signed document.
  '## Register the figures a later phase will consume',
]

function extract(text, heading) {
  const start = text.indexOf(heading)
  if (start === -1) return null
  const after = text.slice(start + heading.length)
  const nextIdx = after.search(/\n## /)
  return (heading + (nextIdx === -1 ? after : after.slice(0, nextIdx))).trim()
}

const files = fs.readdirSync(AGENTS).filter(f => f.endsWith('.md'))
requireScope('agent files in agents/', files.length, 10)
const errors = []
const info = []

for (const heading of BLOCKS) {
  const seen = new Map() // normalised body -> [files]
  for (const f of files) {
    const body = extract(fs.readFileSync(path.join(AGENTS, f), 'utf8'), heading)
    if (body === null) continue
    const key = body.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '')
    if (!seen.has(key)) seen.set(key, [])
    seen.get(key).push(f)
  }
  if (seen.size === 0) { info.push(`${heading} — present in no agent`); continue }
  const total = [...seen.values()].reduce((n, a) => n + a.length, 0)
  if (seen.size === 1) { info.push(`${heading} — identical across ${total} agent(s)`); continue }

  // Majority wins; report the odd ones out, which is what a reader needs.
  const variants = [...seen.entries()].sort((a, b) => b[1].length - a[1].length)
  const [, majority] = variants[0]
  const odd = variants.slice(1).flatMap(([, fs_]) => fs_)
  errors.push(
    `${heading}\n      ${seen.size} variants across ${total} agents.` +
    `\n      Majority (${majority.length}): ${majority.slice(0, 3).join(', ')}${majority.length > 3 ? ' …' : ''}` +
    `\n      Diverged: ${odd.join(', ')}`
  )
}

console.log('SiSaaS — Shared block drift')
console.log('─'.repeat(46))
for (const i of info) console.log(`  ✓ ${i}`)
if (errors.length === 0) { console.log('\n✓ Every shared block is identical in every agent that carries it.'); process.exit(0) }
console.log('')
for (const e of errors) console.error(`  ✗ ${e}`)
console.error(`\n${errors.length} block(s) have diverged between agents.`)
console.error('A shared block edited in one agent and not the others is a rule that now')
console.error('means different things depending on which phase is reading it.')
process.exit(1)
