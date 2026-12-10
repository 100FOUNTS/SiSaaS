#!/usr/bin/env node
// Named-command sweep — every `sisaas <verb> [<sub>] [--flag …]` the harness tells anyone to run
// must exist in the BUILT CLI, with those flags.
//
// gentle-ai v4.0.0's maintainer, on the defect that produced their rule: "There was a message
// telling you 'to get out of this, run this command'. There were tests. They verified the message
// was emitted, with its exact text. All green. Nobody had ever run the command the message named."
// The rule SiSaaS adopts from it: a message may name a command only if running that command
// resolves the block. This file is the structural half — the command must at least EXIST as
// written; `check-refusal-journeys.js` runs a set of them and requires the block to clear.
//
// What it had already cost here before it existed, found by reading (wave 1, 2026-10-04): the
// reviewer's documented `sisaas receipt seal` lacked `--leaves-behind`, which the CLI requires,
// and the README listed `sisaas ask` — a command group that, alone, prints help and exits 1.
//
// WHERE IT LOOKS. Every string literal of hooks/*.js and cli/src/**/*.ts (parsed, not grepped:
// a regex over source cannot tell a string from a comment), and the CODE of agents/*.md,
// skills/**/SKILL.md, template/.sisaas/process/**/*.md, README.md and docs/GUIA-IMPLEMENTACION.md
// — fenced code lines and inline code spans. Markdown prose outside code is not read: "the sisaas
// review subsystem" is a sentence, not an invocation, and every command these documents mean to
// be run is set as code.
//
// SKIP RULE, the only one: a line containing `retired`, `ya no existe` or `was renamed` is
// explicitly historical — it names a command in order to say it is gone.
//
// HOW IT VERIFIES. Against `node cli/dist/index.js <verb> [<sub>] --help`, cached per command,
// read by its `Usage:` line — never by its exit code, because commander exits 0 on
// `sisaas nope --help` (it prints the top-level help; measured). A bare command group is a
// violation: commander prints its help and exits 1. Placeholders (`<id>`, `…`) are fine as values.
//
// Exit 0 = every named command exists as written | Exit 1 = one does not (or the sweep is broken)

'use strict'
const fs = require('fs')
const path = require('path')
const S = require('./lib/cli-surface')

const ROOT = S.ROOT
const HISTORICAL = /retired|ya no existe|was renamed/i

{
  const p = S.distProblem()
  if (p) { for (const l of p) console.error(l); process.exit(1) }
}
const ts = S.loadTypeScript()
if (!ts) {
  console.error('✗ typescript not found under cli/node_modules — run `npm ci` in cli/ first')
  process.exit(1)
}

const surface = S.createSurface()

// ── Self-test: the sweep must be able to fail ────────────────────────────────────────────────
//
// Each case is checked against the REAL surface. A sweep that passes `sisaas nope` is a sweep
// that reads nothing, and it would print exactly what a clean sweep prints.
const SELF = [
  ['sisaas nope', false, 'an unknown command'],
  ['sisaas ask', false, 'a bare command group (help + exit 1)'],
  ['sisaas facts register --id x', false, 'an unknown subcommand'],
  ['sisaas review record --nope', false, 'an unknown flag'],
  ['sisaas review assess|record --findings-file x', false, 'a flag one alternative lacks'],
  ['sisaas review record --outcome nope', false, 'a value outside the option\'s listed choices'],
  ['sisaas review record --outcome=nope', false, 'the same, written --flag=value'],
  ['sisaas review record --outcome approved|nope --findings-file x', false, 'one alternative value that does not exist'],
  ['sisaas review record --outcome approved|findings --findings-file <ledger.json>', true, 'alternative values that all exist'],
  ['sisaas review record --outcome <outcome>', true, 'a placeholder value'],
  ['sisaas ask list', true, 'a real subcommand'],
  ['sisaas story start <id>', true, 'a placeholder argument'],
  ['sisaas review record --outcome escalated --note "ask:<id> ask:<id>"', true, 'flags and a quoted value'],
  ['sisaas keys check <NAME> --file <path>   (or --env for a variable)', true, 'an annotation column ends the command'],
  ['sisaas --version', true, 'a top-level flag'],
]
function selfTest() {
  const bad = []
  for (const [text, want, what] of SELF) {
    const ms = S.mentionsIn(text)
    if (ms.length !== 1) { bad.push(`${what}: found ${ms.length} mention(s) in "${text}"`); continue }
    const r = S.checkMention(surface, ms[0])
    if (r.ok !== want) bad.push(`${what}: "${text}" judged ${r.ok ? 'valid' : 'invalid'}${r.problems.length ? ` (${r.problems.join('; ')})` : ''}`)
  }
  // The prose filter: a sentence in a hook literal is still a mention, and an uppercase product
  // name never is.
  if (S.mentionsIn('the SiSaaS plugin, and sisaas.review-ledger/v1').length !== 0) bad.push('prose: "SiSaaS" or a contract id was read as a command')
  return bad
}

// ── Collect mentions ─────────────────────────────────────────────────────────────────────────

const sites = []   // { file, line, raw, mention }

function addFrom(file, line, text, sourceLine) {
  if (HISTORICAL.test(text) || (sourceLine && HISTORICAL.test(sourceLine))) return 0
  let n = 0
  for (const m of S.mentionsIn(text)) {
    const at = text.slice(0, m.index).split('\n').length - 1
    sites.push({ file, line: line + at, raw: m.raw, mention: m })
    n++
  }
  return n
}

let codeFiles = 0
for (const rel of S.productionSources()) {
  const text = fs.readFileSync(path.join(ROOT, rel), 'utf8')
  const lines = text.split(/\r?\n/)
  const sf = S.parseSource(ts, rel, text)
  for (const lit of S.stringLiterals(ts, sf)) {
    if (!lit.text.includes('sisaas')) continue
    addFrom(rel, lit.line, lit.text, lines[lit.line - 1])
  }
  codeFiles++
}

function markdownFiles() {
  const out = ['README.md', 'docs/GUIA-IMPLEMENTACION.md']
  for (const f of fs.readdirSync(path.join(ROOT, 'agents')).sort()) if (f.endsWith('.md')) out.push(`agents/${f}`)
  const walk = (rel, pick) => {
    const abs = path.join(ROOT, rel)
    if (!fs.existsSync(abs)) return
    for (const e of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = `${rel}/${e.name}`
      if (e.isDirectory()) walk(p, pick)
      else if (pick(e.name)) out.push(p)
    }
  }
  walk('skills', n => n === 'SKILL.md')
  walk('template/.sisaas/process', n => n.endsWith('.md'))
  // R1-17 (2026-10-05): the instruction file every project agent reads, and the project docs and
  // rules shipped with it, were never read — a planted `sisaas story begin` in template/AGENTS.md
  // passed green. They are read now, code spans and fences like every other document.
  out.push('template/AGENTS.md')
  walk('template/docs', n => n.endsWith('.md'))
  walk('template/.sisaas/rules', n => n.endsWith('.md'))
  return out
}

let mdFiles = 0
for (const rel of markdownFiles()) {
  const abs = path.join(ROOT, rel)
  if (!fs.existsSync(abs)) continue
  mdFiles++
  const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/)
  let fence = null
  let para = []   // [lineIndex, text] of the prose paragraph being collected
  // Inline code is read per PARAGRAPH, not per line: Markdown wraps a span across a line break
  // (`sisaas review⏎status`), and reading lines alone cut that one to a bare group.
  const flushPara = () => {
    if (!para.length) return
    const text = para.map(([, t]) => t).join(' ')
    if (text.includes('sisaas')) {
      const starts = []
      let off = 0
      for (const [i, t] of para) { starts.push([off, i]); off += t.length + 1 }
      const lineAt = (pos) => { let ln = para[0][0]; for (const [o, i] of starts) if (o <= pos) ln = i; return ln }
      for (const span of text.matchAll(/(`+)([^`]+?)\1/g)) {
        if (!span[2].includes('sisaas')) continue
        const ln = lineAt(span.index)
        addFrom(rel, ln + 1, span[2], lines[ln])
      }
    }
    para = []
  }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const f = /^\s*(`{3,}|~{3,})/.exec(l)
    if (f) {
      flushPara()
      if (!fence) fence = f[1][0]
      else if (f[1][0] === fence) fence = null
      continue
    }
    if (fence) {
      // A fenced command continued with `\` is one command — and so is a backtick quote the
      // author wrapped inside a fenced block (`sisaas review⏎status`): an odd count of backticks
      // means the quote is still open.
      let joined = l
      let j = i
      const open = (s) => /\\\s*$/.test(s) || (s.split('`').length - 1) % 2 === 1
      while (open(joined) && j + 1 < lines.length && !/^\s*(`{3,}|~{3,})/.test(lines[j + 1])) {
        joined = joined.replace(/\\\s*$/, '') + ' ' + lines[++j].trim()
      }
      if (joined.includes('sisaas')) addFrom(rel, i + 1, joined, joined)
      i = j   // the joined lines are consumed: a line read twice opens a quote it closes
      continue
    }
    if (!l.trim()) { flushPara(); continue }
    // A span never crosses a block: a new list item, heading or table row starts fresh.
    if (/^\s*(?:[-*+]\s|\d+[.)]\s|#|\|)/.test(l)) flushPara()
    para.push([i, l.trim()])
  }
  flushPara()
}

// ── Judge ────────────────────────────────────────────────────────────────────────────────────

const violations = []
const distinct = new Set()
let placeholders = 0
let withFlags = 0
for (const s of sites) {
  const r = S.checkMention(surface, s.mention)
  if (r.placeholder) { placeholders++; continue }
  if (s.mention.tokens.some((t, i) => i > 0 && /^--[a-z]/.test(t.w))) withFlags++
  for (const p of r.paths || []) distinct.add(p.join(' '))
  if (!r.ok) violations.push({ ...s, problems: r.problems })
}
const selfBad = selfTest()
const fromSource = sites.filter(s => /^(hooks|cli)\//.test(s.file)).length

console.log('SiSaaS — named-command sweep (every `sisaas …` named must exist, as written)')
console.log('─'.repeat(72))
console.log(`  ${sites.length} mention(s): ${fromSource} in string literals of ${codeFiles} hook/CLI source file(s), ` +
  `${sites.length - fromSource} in the code of ${mdFiles} document(s)`)
console.log(`  ${distinct.size} distinct command(s) · ${withFlags} mention(s) with flags checked · ` +
  `${placeholders} placeholder verb(s) · ${surface.spawns()} CLI probe(s)`)
surface.cleanup()

let failed = false
if (selfBad.length) {
  failed = true
  console.error('\n✗ SELF-TEST FAILED — the sweep cannot fail, so its pass means nothing:')
  for (const b of selfBad) console.error(`    ${b}`)
}
// The floor: a sweep that suddenly finds a fraction of what it found when written is broken, not
// clean. Measured when written (2026-10-04): 497 mentions. This is ~70% of that, so a parser
// change that loses the markdown or the AST drops under it and says so, instead of printing a
// green line about nothing. Raise it as the corpus grows; never lower it to make a run pass.
const MIN_MENTIONS = 350
if (sites.length < MIN_MENTIONS) {
  failed = true
  console.error(`\n✗ only ${sites.length} mention(s) found — the floor is ${MIN_MENTIONS}. The walk is broken, not clean.`)
}
if (violations.length) {
  failed = true
  console.error(`\n✗ ${violations.length} named command(s) do not exist as written:\n`)
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line}`)
    console.error(`      ${v.raw.slice(0, 140)}`)
    for (const p of v.problems) console.error(`      → ${p}`)
  }
  console.error('\n  A message may name a command only if running it resolves the block. Fix the text to')
  console.error('  the command that exists (`node cli/dist/index.js <verb> --help` lists it), or, if the')
  console.error('  line is deliberately historical, say so on it ("retired", "was renamed").')
}
if (failed) process.exit(1)
console.log(`\n✓ every named command exists as written (self-test: ${SELF.length + 1} cases, all judged as expected).`)
