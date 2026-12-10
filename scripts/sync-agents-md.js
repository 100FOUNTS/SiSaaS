#!/usr/bin/env node
// AGENTS.md is a generated copy of CLAUDE.md — one source, one generated destination.
//
// Claude Code loads `CLAUDE.md`, Codex loads `AGENTS.md`; contributors need the same conventions
// in both. Two hand-kept copies is the oldest failure this repo has (check-parallel-lists.js), so
// CLAUDE.md is the source and AGENTS.md is the HEADER line below plus its bytes, unchanged.
//
// Usage:  node scripts/sync-agents-md.js              write AGENTS.md from CLAUDE.md
//         node scripts/sync-agents-md.js --check      exit 1 if AGENTS.md is not exactly that (CI)
//         node scripts/sync-agents-md.js --self-test  prove --check can fail (CI runs it too)
//         --root <dir>                                operate on <dir> instead of the repo (the self-test's seam)
//
// Exit 0 = in sync (or written) · Exit 1 = AGENTS.md differs, is missing, or CLAUDE.md is missing.
'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')

const HEADER = '<!-- Generated from CLAUDE.md by `node scripts/sync-agents-md.js` — edit CLAUDE.md, not this file. -->\n'

function expected(root) {
  const src = path.join(root, 'CLAUDE.md')
  if (!fs.existsSync(src)) return null
  // Bytes, not strings: "byte-identical" is the promise, so no decoding or newline handling in between.
  return Buffer.concat([Buffer.from(HEADER, 'utf8'), fs.readFileSync(src)])
}

function check(root) {
  const want = expected(root)
  if (!want) return ['CLAUDE.md is missing — it is the source AGENTS.md is generated from']
  const dest = path.join(root, 'AGENTS.md')
  if (!fs.existsSync(dest)) return ['AGENTS.md is missing — run: node scripts/sync-agents-md.js']
  if (!fs.readFileSync(dest).equals(want)) {
    return ['AGENTS.md differs from CLAUDE.md — edit CLAUDE.md, then run: node scripts/sync-agents-md.js']
  }
  return []
}

function write(root) {
  const want = expected(root)
  if (!want) return false
  fs.writeFileSync(path.join(root, 'AGENTS.md'), want)
  return true
}

// A check that has only ever passed has not been shown to check anything: each defect is planted
// in its own temp tree and --check must refuse it, and the synced tree must pass.
function selfTest() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-agents-'))
  const fail = []
  try {
    const t = (name) => { const d = path.join(tmp, name); fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'CLAUDE.md'), '# Rules\n\nOne.\n'); return d }
    const synced = t('synced'); write(synced)
    if (check(synced).length) fail.push('a freshly synced tree was refused')
    const edited = t('edited'); write(edited); fs.appendFileSync(path.join(edited, 'AGENTS.md'), 'drift\n')
    if (!check(edited).length) fail.push('a hand-edited AGENTS.md passed')
    const stale = t('stale'); write(stale); fs.writeFileSync(path.join(stale, 'CLAUDE.md'), '# Rules\n\nTwo.\n')
    if (!check(stale).length) fail.push('a CLAUDE.md edited after the sync passed')
    const absent = t('absent')
    if (!check(absent).length) fail.push('a missing AGENTS.md passed')
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  return fail
}

const args = process.argv.slice(2)
const ri = args.indexOf('--root')
const root = ri >= 0 && args[ri + 1] ? path.resolve(args[ri + 1]) : path.resolve(__dirname, '..')

if (args.includes('--self-test')) {
  const fail = selfTest()
  if (fail.length) { for (const f of fail) console.error(`✗ self-test: ${f}`); process.exit(1) }
  console.log('✅ sync-agents-md --check refuses a stale, edited or missing AGENTS.md and accepts a synced one.')
} else if (args.includes('--check')) {
  const problems = check(root)
  if (problems.length) { for (const p of problems) console.error(`✗ ${p}`); process.exit(1) }
  console.log('✅ AGENTS.md is CLAUDE.md, byte for byte, under its header.')
} else if (write(root)) {
  console.log('AGENTS.md written from CLAUDE.md.')
} else {
  console.error('✗ CLAUDE.md is missing — nothing to generate AGENTS.md from.')
  process.exit(1)
}
