#!/usr/bin/env node
/**
 * An Opportunity Map gap with no way in.
 *
 * **Why this has a name.** `ss-market.md` has said it since the run that taught it: *"A gap
 * with no way in is a hole, not an opportunity."* Its own **Why this exists** note records the
 * first failure — a run mapped a gap correctly, never proposed a way in, the founder's own
 * documents filled the silence, and four of the buyer's questions had no product behind them
 * until the founder asked nine gates later. The instruction was then written in full: for each
 * gap, the mechanism, roughly what it would take, and what makes it defensible — or an explicit
 * *"no obvious way in"* with the reason.
 *
 * It failed again anyway. A later run produced a five-gap Opportunity Map, at `full` rigor,
 * with a way in on none of them and no dead end declared either — and every gate downstream
 * passed, because nothing reads that section for the thing it was told to contain. **Prose that
 * has already failed twice does not need a third wording; it needs a mechanism.** That is the
 * whole argument for this file (CATEDRA §124: an impossibility claim is executed, not read).
 *
 * **What it does NOT do.** It does not judge whether a way in is any good — that is
 * `definition`'s call and the founder's. It checks presence: that each gap carries either a
 * direction or an honest dead end. A confident sentence and an empty one are indistinguishable
 * to a checker, and pretending otherwise would make this the kind of check people route around.
 *
 * **How it decides.** Inside `## Opportunity Map`, each top-level numbered item is one gap.
 * A gap passes when its body carries either an entry-direction signal (`way in`, `attack`,
 * `mechanism`, `how Wave/this product could`, Spanish `forma de entrar`, `cómo atacarlo`, …)
 * or an explicit dead-end declaration (`no obvious way in`, `sin forma de entrar`, …). Bilingual
 * on purpose: these documents are written in the founder's language, and an English-only matcher
 * would pass every Spanish document silently — the exact shape of failure this file exists for.
 *
 * Runs over a PROJECT, not the harness: `node scripts/check-opportunity-way-in.js [dir]`.
 * Exits 0 when there is no project to read, so it is safe in the harness's own CI.
 */
'use strict'
const { readFileSync, existsSync } = require('fs')
const { join, resolve } = require('path')

const DIR = resolve(process.argv[2] || process.cwd())
const DOC = join(DIR, 'docs', 'strategy', 'Market Intelligence.md')

const TITLE = 'SiSaaS — every Opportunity Map gap carries a way in'
const RULE = '──────────────────────────────────────────────────────'

function report(lines) {
  console.log('')
  console.log(TITLE)
  console.log(RULE)
  for (const l of lines) console.log(l)
  console.log('')
}

if (!existsSync(DOC)) {
  report(['  No Market Intelligence.md here — nothing to check.'])
  process.exit(0)
}

const md = readFileSync(DOC, 'utf-8').replace(/\r\n/g, '\n')
const lines = md.split('\n')

// The section, bounded by the next heading of the same or higher level.
let start = -1
for (let i = 0; i < lines.length; i++) {
  if (/^##\s+Opportunity\s+Map/i.test(lines[i])) { start = i + 1; break }
}

if (start === -1) {
  // Absence is not this check's business: check-gate-outputs owns whether the section exists.
  // Complaining here too would give one defect two voices that can disagree.
  report(['  No "## Opportunity Map" section — not this check\'s subject.'])
  process.exit(0)
}

let end = lines.length
for (let i = start; i < lines.length; i++) {
  if (/^##\s/.test(lines[i])) { end = i; break }
}
const body = lines.slice(start, end)

/**
 * Gaps are the top-level numbered items. A numbered line indented by two or more spaces is a
 * sub-point of the gap above it, not a new gap — flattening those would split one gap's body
 * across several entries and fail a document that is actually fine.
 */
const gaps = []
for (let i = 0; i < body.length; i++) {
  const m = /^(\s*)(\d+)\.\s+(.*)$/.exec(body[i])
  if (m && m[1].length < 2) {
    gaps.push({ n: m[2], title: m[3].trim(), line: start + i + 1, text: [] })
  } else if (gaps.length > 0) {
    gaps[gaps.length - 1].text.push(body[i])
  }
}

if (gaps.length === 0) {
  report(['  "## Opportunity Map" has no numbered gaps — nothing to check.'])
  process.exit(0)
}

// Spanish carries this idea in the reflexive/impersonal far more naturally than in the
// transitive — "cómo podría atacarse" and "cómo abordarlo" are what a Spanish-language run
// actually writes, and the first version of this pattern had only the transitive
// ("cómo atacarlo"), so a project that HAD done the work was told it had not. A presence
// check whose vocabulary is narrower than its subject's reports absence as failure, which is
// the one direction a check must never be wrong in.
const WAY_IN = /(way in|wedge|how (?:this|the) product could|how \w+ could attack|could attack it|attack it by|entry (?:point|direction)|mechanism (?:to|for) (?:close|attack|enter)|forma de entrar|c[óo]mo (?:se )?(?:ataca|aborda|entra)|c[óo]mo (?:podr[íi]a|se podr[íi]a) (?:atacar|abordar|entrar)|c[óo]mo (?:atacar|abordar)(?:lo|la|se)|manera de entrar|v[íi]a de entrada|punto de entrada|c[óo]mo explotarlo|c[óo]mo capturarlo)/i
const DEAD_END = /(no obvious way in|no way in|dead end|sin forma de entrar|no hay forma de entrar|sin v[íi]a de entrada|no hay entrada obvia)/i

const failures = []
for (const g of gaps) {
  const blob = [g.title, ...g.text].join('\n')
  if (DEAD_END.test(blob) || WAY_IN.test(blob)) continue
  failures.push(g)
}

if (failures.length === 0) {
  report([`  ${gaps.length} gap(s), each with a way in or a declared dead end. ✅`])
  process.exit(0)
}

const out = [
  `  ${failures.length} of ${gaps.length} gap(s) name an opportunity with no way in:`,
  '',
]
for (const g of failures) {
  const t = g.title.replace(/\*\*/g, '')
  out.push(`  ✗ Market Intelligence.md:${g.line}  gap ${g.n} — ${t.slice(0, 88)}${t.length > 88 ? '…' : ''}`)
}
out.push('')
out.push('  Each gap owes ONE of two things, and they are not the same answer:')
out.push('    · a way in — the mechanism, roughly what it would take, and what makes it')
out.push('      defensible. A direction for `definition` to work from, not a slogan.')
out.push('    · an explicit "no obvious way in", with the reason. An honest dead end is')
out.push('      worth more than an invented feature: it tells `definition` to stop')
out.push('      counting that gap as an asset.')
out.push('')
out.push('  A gap with neither is a hole the next phase will fill from whatever the')
out.push('  founder already wrote — which is the failure this check exists for, twice.')
out.push('')
out.push('  If you DID write one and this still fired, it is the wording, not the work.')
out.push('  Recognised: "way in" · "wedge" · "entry point" · "how it could attack" — and in')
out.push('  Spanish "cómo podría atacarse" · "cómo abordarlo" · "vía de entrada" · "forma de')
out.push('  entrar". Name it in those terms rather than rewording the analysis itself.')

report(out)
process.exit(1)
