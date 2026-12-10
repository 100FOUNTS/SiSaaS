#!/usr/bin/env node
// Prompt-size ratchet — an agent or skill prompt may not grow past the size recorded for it.
//
// Adopted from gentle-ai v4.5.0, which declares a byte ceiling for its orchestrator's core
// sections and loads the rest on demand. Here the problem was measured instead of declared:
// agents/ss-leader.md reached 55 KB and agents/ss-reviewer.md 46 KB, loaded whole on every
// invocation, and nothing measured it — every addition was reasonable on the day it was made and
// the sum was a prompt nobody could read in one pass. A prompt that grows without anyone
// choosing it is the same drift every other ratchet in this repo exists for.
//
// WHAT IS MEASURED: the byte length of every `agents/*.md` and every `skills/**/SKILL.md`.
//
// THE BASELINE (`scripts/prompt-size-baseline.txt`, `<path>\t<bytes>`, one line per file):
//   - a file ABOVE its line + TOLERANCE fails;
//   - a file BELOW its line passes, and says "lower the baseline" — a ratchet that is only
//     tightened by remembering to do it would loosen again the first time someone shrinks a prompt
//     and the room they made is spent on something else;
//   - a file with no line fails ("add it") — a new agent or skill must enter with a recorded size,
//     not slip past because nobody listed it; a line with no file fails as STALE.
//
// RAISING A CEILING is an explicit edit of the baseline file WITH A REASON, never a quiet number:
//     allow<TAB><path><TAB>+<bytes><TAB><why this prompt must be bigger — at least 15 characters>
// The ceiling is `<bytes> + the sum of that file's allow lines`. The number on the file's own line
// is not raised: the growth is a separate, named line, so a diff shows who bought how much room
// and for what. An allow line for a file at or under its line is STALE too (it buys nothing).
//
// TOLERANCE is 256 bytes, flat — not a percentage. A sentence fixed in a typo pass must not need a
// ceremony; a new paragraph (a 5-line addition is ~400 bytes) must. A percentage would give the
// 55 KB orchestrator 550 bytes and a 5 KB agent 50: the wrong way round, since the big prompt is
// the one that has to stay small. The tolerance does not accumulate: the baseline is fixed, so
// the room is 256 bytes in total until someone lowers or raises the line.
//
// WHAT THIS DOES NOT PROVE: that a SMALL prompt is a good one. Bytes are a proxy — moving a
// protocol into a file that is read on demand lowers the number and the context cost only if the
// trigger really fires only when needed. That is the author's judgement and the reviewer's
// (prose-as-contract), not this script's. It also cannot tell a silent edit of a baseline number
// from a legitimate one without git history; the `allow` line exists so that a legitimate raise
// has a place to say why, and a raise without one is what a reviewer looks for in the diff.
//
// Usage:  node scripts/check-prompt-size.js              (self-test, then the repository)
//         node scripts/check-prompt-size.js --self-test  (the self-test only)
//         node scripts/check-prompt-size.js --update     (rewrite the baseline to the measured sizes — only
//                                                         valid when nothing grew; keeps allow lines
//                                                         that still buy something)
//
// Exit 0 = nothing grew past its ceiling | Exit 1 = otherwise

'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')

const TOLERANCE = 256
const MIN_REASON = 15
const BASELINE_NAME = 'scripts/prompt-size-baseline.txt'

function listPrompts(root) {
  const out = []
  const agents = path.join(root, 'agents')
  if (fs.existsSync(agents)) {
    for (const f of fs.readdirSync(agents).sort()) if (f.endsWith('.md')) out.push(`agents/${f}`)
  }
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (e.isDirectory()) walk(path.join(dir, e.name), `${rel}/${e.name}`)
      else if (e.name === 'SKILL.md') out.push(`${rel}/${e.name}`)
    }
  }
  const skills = path.join(root, 'skills')
  if (fs.existsSync(skills)) walk(skills, 'skills')
  return out.sort()
}

function parseBaseline(text) {
  const sizes = new Map()
  const allows = new Map() // path → [{ bytes, reason }]
  const errors = []
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/\r$/, '')
    if (!line.trim() || line.startsWith('#')) return
    const cols = line.split('\t')
    const at = `${BASELINE_NAME}:${i + 1}`
    if (cols[0] === 'allow') {
      const m = /^\+(\d+)$/.exec(cols[2] || '')
      const reason = (cols[3] || '').trim()
      if (cols.length !== 4 || !cols[1] || !m) {
        errors.push(`${at}  malformed allow line — expected: allow<TAB><path><TAB>+<bytes><TAB><reason>`)
      } else if (reason.length < MIN_REASON) {
        errors.push(`${at}  allow line for ${cols[1]} has no real reason (${reason.length} < ${MIN_REASON} characters) — say why this prompt must grow`)
      } else {
        if (!allows.has(cols[1])) allows.set(cols[1], [])
        allows.get(cols[1]).push({ bytes: Number(m[1]), reason })
      }
      return
    }
    if (cols.length !== 2 || !/^\d+$/.test(cols[1])) {
      errors.push(`${at}  malformed line — expected: <path><TAB><bytes>`)
    } else if (sizes.has(cols[0])) {
      errors.push(`${at}  ${cols[0]} appears twice — one line per file`)
    } else {
      sizes.set(cols[0], Number(cols[1]))
    }
  })
  return { sizes, allows, errors }
}

/** Pure judgement: returns { failures: string[], notes: string[] }. */
function judge(measured, baseline) {
  const failures = [...baseline.errors]
  const notes = []
  for (const [file, size] of measured) {
    if (!baseline.sizes.has(file)) {
      failures.push(`${file}  ${size} bytes — no baseline line. A new prompt enters with its size recorded: add "${file}\t${size}" to ${BASELINE_NAME}`)
      continue
    }
    const base = baseline.sizes.get(file)
    const extra = (baseline.allows.get(file) || []).reduce((a, x) => a + x.bytes, 0)
    const ceiling = base + extra + TOLERANCE
    if (size > ceiling) {
      failures.push(`${file}  ${size} bytes > ceiling ${ceiling} (baseline ${base}${extra ? ` + allowed ${extra}` : ''} + tolerance ${TOLERANCE}); grew ${size - base - extra} past its line.\n` +
        `      Shrink it — move a rarely-needed protocol to an on-demand file (see ss-leader.md "Loaded on demand") — or, if it must be this big, add:\n` +
        `        allow\t${file}\t+${size - base - extra}\t<why — at least ${MIN_REASON} characters>`)
    } else if (size < base) {
      notes.push(`${file}  ${size} bytes < baseline ${base} (−${base - size}): lower the baseline to ${size} so the room is not spent by accident — node scripts/check-prompt-size.js --update`)
    }
  }
  for (const file of baseline.sizes.keys()) {
    if (!measured.has(file)) failures.push(`${file}  STALE baseline line — no such prompt any more: delete the line (and its allow lines)`)
  }
  for (const [file, list] of baseline.allows) {
    if (!measured.has(file)) { failures.push(`${file}  STALE allow line — no such prompt: delete it`); continue }
    if (!baseline.sizes.has(file)) continue
    const base = baseline.sizes.get(file)
    if (measured.get(file) <= base) {
      failures.push(`${file}  STALE allow line (+${list.reduce((a, x) => a + x.bytes, 0)}) — the prompt is at ${measured.get(file)} ≤ baseline ${base}, so the allowance buys nothing: delete it`)
    }
  }
  return { failures, notes }
}

function measure(root) {
  const m = new Map()
  for (const rel of listPrompts(root)) m.set(rel, fs.readFileSync(path.join(root, rel)).length)
  return m
}

function render(rows) {
  const head = [
    '# Prompt-size baseline — see scripts/check-prompt-size.js. One line per agents/*.md and skills/**/SKILL.md.',
    '# <path><TAB><bytes>. A prompt may exceed its line by 256 bytes in total; past that the check fails.',
    '# When a prompt SHRINKS, lower its line (node scripts/check-prompt-size.js --update).',
    '# To RAISE a ceiling, add a named line below the table instead of editing a number:',
    '#   allow<TAB><path><TAB>+<bytes><TAB><why this prompt must be bigger — 15+ characters>',
  ]
  return head.concat(rows.map(([f, n]) => `${f}\t${n}`)).join('\n') + '\n'
}

// ═══ The self-test — a ratchet that cannot fail is decoration ═══════════════════════════════

function selfTest() {
  const bad = []
  const base = 'agents/a.md\t1000\nskills/s/SKILL.md\t500\n'
  const files = { 'agents/a.md': 1000, 'skills/s/SKILL.md': 500 }
  const cases = [
    ['equal sizes pass', base, files, 0, 0],
    ['growth inside the tolerance passes', base, { ...files, 'agents/a.md': 1000 + TOLERANCE }, 0, 0],
    ['growth one byte past the tolerance fails', base, { ...files, 'agents/a.md': 1000 + TOLERANCE + 1 }, 1, 0],
    ['a shrunk prompt passes and asks to lower the baseline', base, { ...files, 'agents/a.md': 900 }, 0, 1],
    ['a prompt with no baseline line fails', base, { ...files, 'agents/new.md': 10 }, 1, 0],
    ['a baseline line with no prompt fails as stale', base + 'agents/gone.md\t5\n', files, 1, 0],
    ['an allow line with a reason raises the ceiling', base + 'allow\tagents/a.md\t+400\tthe new section is the only copy of this rule\n', { ...files, 'agents/a.md': 1000 + 400 + TOLERANCE }, 0, 0],
    ['an allow line does not raise it past what it names', base + 'allow\tagents/a.md\t+400\tthe new section is the only copy of this rule\n', { ...files, 'agents/a.md': 1000 + 400 + TOLERANCE + 1 }, 1, 0],
    ['an allow line without a real reason fails', base + 'allow\tagents/a.md\t+400\tmore room\n', { ...files, 'agents/a.md': 1400 }, 1, 0],
    ['an allow line for a prompt that is under its line is stale', base + 'allow\tagents/a.md\t+400\tthe new section is the only copy of this rule\n', files, 1, 0],
    ['a malformed baseline line fails', 'agents/a.md 1000\n', { 'agents/a.md': 1000 }, 1, 0],
  ]
  for (const [name, text, sizes, wantFail, wantNotes] of cases) {
    const r = judge(new Map(Object.entries(sizes)), parseBaseline(text))
    if (r.failures.length < wantFail || (wantFail === 0 && r.failures.length !== 0) || r.notes.length !== wantNotes) {
      bad.push(`${name} — expected ${wantFail ? '≥1 failure' : '0 failures'} and ${wantNotes} note(s), got ${r.failures.length} failure(s), ${r.notes.length} note(s)`)
    }
  }
  // One real directory walk, so listPrompts is exercised on the shapes it claims to see.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prompt-size-'))
  try {
    fs.mkdirSync(path.join(tmp, 'agents')); fs.mkdirSync(path.join(tmp, 'skills', 'x', 'nested'), { recursive: true })
    fs.writeFileSync(path.join(tmp, 'agents', 'a.md'), 'abc')
    fs.writeFileSync(path.join(tmp, 'agents', 'ignore.txt'), 'zzzz')
    fs.writeFileSync(path.join(tmp, 'skills', 'x', 'SKILL.md'), 'abcd')
    fs.writeFileSync(path.join(tmp, 'skills', 'x', 'nested', 'SKILL.md'), 'abcde')
    fs.writeFileSync(path.join(tmp, 'skills', 'x', 'OTHER.md'), 'abcdef')
    const got = [...measure(tmp)].map(([f, n]) => `${f}=${n}`).join(',')
    if (got !== 'agents/a.md=3,skills/x/SKILL.md=4,skills/x/nested/SKILL.md=5') bad.push(`directory walk saw «${got}»`)
  } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
  return bad
}

// ═══ Main ═══════════════════════════════════════════════════════════════════════════════════

if (require.main === module) {
  const args = process.argv.slice(2)
  const st = selfTest()
  if (st.length) {
    console.error(`✗ self-test: ${st.length} case(s) wrong — the ratchet cannot be trusted:\n`)
    for (const s of st) console.error(`  ${s}`)
    process.exit(1)
  }
  if (args.includes('--self-test')) {
    console.log('✓ prompt-size self-test: every case judged as written')
    process.exit(0)
  }

  const ROOT = path.resolve(__dirname, '..')
  const baselinePath = path.join(ROOT, BASELINE_NAME)
  const measured = measure(ROOT)

  if (args.includes('--update')) {
    const old = fs.existsSync(baselinePath) ? parseBaseline(fs.readFileSync(baselinePath, 'utf8')) : { sizes: new Map(), allows: new Map(), errors: [] }
    const grew = []
    for (const [f, n] of measured) {
      const ceiling = (old.sizes.get(f) ?? Infinity) + (old.allows.get(f) || []).reduce((a, x) => a + x.bytes, 0) + TOLERANCE
      if (n > ceiling) grew.push(`${f}  ${n} > ${ceiling}`)
    }
    if (grew.length) {
      console.error('✗ --update refuses to record growth — a ceiling is raised with an allow line and a reason, not regenerated:\n')
      for (const g of grew) console.error(`  ${g}`)
      process.exit(1)
    }
    // --update only LOWERS: a file inside its tolerance keeps its old line (writing the measured size
    // would raise a ceiling silently, which is the one thing this check exists to prevent).
    const rows = [...measured].sort(([x], [y]) => (x < y ? -1 : 1))
      .map(([f, n]) => [f, old.sizes.has(f) ? Math.min(old.sizes.get(f), n) : n])
    const written = new Map(rows)
    const keep = []
    for (const [f, list] of old.allows) {
      for (const a of list) if (measured.has(f) && measured.get(f) > written.get(f)) keep.push(`allow\t${f}\t+${a.bytes}\t${a.reason}`)
    }
    const text = render(rows).replace(/\n$/, '') + (keep.length ? '\n' + keep.join('\n') : '') + '\n'
    fs.writeFileSync(baselinePath, text)
    console.log(`✓ ${BASELINE_NAME} rewritten: ${measured.size} prompt(s)`)
    process.exit(0)
  }

  if (!fs.existsSync(baselinePath)) {
    console.error(`✗ ${BASELINE_NAME} is missing — create it: node scripts/check-prompt-size.js --update`)
    process.exit(1)
  }
  // The walk must see what it saw: a script that suddenly measures a fraction is broken, not clean.
  if (measured.size < 30) {
    console.error(`✗ only ${measured.size} prompt(s) found under agents/ and skills/ — the walk is broken (it saw 39 when written)`)
    process.exit(1)
  }
  const { failures, notes } = judge(measured, parseBaseline(fs.readFileSync(baselinePath, 'utf8')))
  let total = 0
  for (const n of measured.values()) total += n
  if (notes.length) {
    console.log(`ℹ ${notes.length} prompt(s) shrank — the room is free for anyone until the baseline is lowered:\n`)
    for (const n of notes) console.log(`  ${n}`)
    console.log('')
  }
  if (failures.length) {
    console.error(`✗ ${failures.length} prompt-size problem(s):\n`)
    for (const f of failures) console.error(`  ${f}`)
    process.exit(1)
  }
  console.log(`✓ ${measured.size} prompts, ${total} bytes — none above its recorded size (tolerance ${TOLERANCE} B)`)
}

module.exports = { judge, parseBaseline, measure, listPrompts }
