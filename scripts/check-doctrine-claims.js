#!/usr/bin/env node
/**
 * Claims the doctrine makes about the code, verified against the code.
 *
 * **The lesson this encodes.** CATEDRA §120 asserted an impossibility — *"it is impossible to
 * write code before validating"* — and it was false for months while reading perfectly. §124
 * records the cause; the rule it produced is broader: **when a document asserts something about
 * the implementation, that assertion is a test that has not been written yet.**
 *
 * Each claim below is a sentence that lives somewhere in prose and something in the tree that
 * makes it true or false. A refactor that breaks the mechanism fails here instead of leaving a
 * confident paragraph describing a system that no longer behaves that way.
 *
 * Deliberately narrow: only claims with a mechanical witness. "Definition feeds six phases" is
 * doctrine and stays doctrine; "ss-run reads gate_mode" is a grep.
 *
 * Exit 0 = every claim still holds · Exit 1 = the doctrine has drifted from the code
 */
'use strict'
const { readFileSync, existsSync } = require('fs')
const { join, resolve } = require('path')

const ROOT = resolve(__dirname, '..')
const read = (p) => { try { return readFileSync(join(ROOT, p), 'utf-8') } catch { return null } }

/**
 * Source with comments removed.
 *
 * Needed because the fixes in this repo are documented by QUOTING the defective code they
 * replaced — `check-transition-gate.js` carries the old `path.join(process.cwd(), 'state.json')`
 * inside the comment explaining why it is gone. Grepping raw source then reports the very fix as
 * the defect, which this check did on its first run. A claim-checker that cannot tell code from
 * prose about code is not checking claims.
 */
const code = (src) => src === null ? null
  : src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

const failures = []
let checked = 0

function claim(name, where, ok, why) {
  checked++
  if (!ok) failures.push(`${name}\n      ${where}\n      ${why}`)
}

// ── 1 · `ss-run` reads gate_mode ──────────────────────────────────────────────
// It did not, and the skill drove all twelve phases of Harness 1 blind to the axis deciding
// who signs. A founder on `auto` corrected the same behaviour three times in one session.
const ssRun = read('skills/ss-run/SKILL.md')
claim('ss-run reads gate_mode',
  'skills/ss-run/SKILL.md',
  ssRun !== null && /gate_mode/.test(ssRun),
  'the skill that runs every phase must read the axis that decides who signs the gate')

claim('ss-run branches Step 6 on gate_mode',
  'skills/ss-run/SKILL.md',
  ssRun !== null && /auto/.test(ssRun) && /supervised/.test(ssRun),
  'reading the axis is not enough — the approval step has to behave differently per mode')

// ── 2 · The blocking hooks resolve from the file, not the shell ───────────────
// The full functional proof is check-guard-integrity.js. This is the cheap structural half, so
// a reviewer sees the intent in the source without running a subprocess.
for (const h of ['check-transition-gate.js', 'check-spec-freeze.js', 'check-freeze.js']) {
  const src = code(read(`hooks/${h}`))
  claim(`${h} does not resolve state from process.cwd()`,
    `hooks/${h}`,
    src !== null && /findStateFor|findProjectRoot/.test(src) &&
      !/path\.join\(process\.cwd\(\),\s*['"]state\.json['"]\)/.test(src),
    'a guard about a FILE must resolve upward from that file — cwd makes it bypassable with `cd` (CATEDRA §124)')
}

// ── 3 · ALWAYS_HUMAN_GATES is enforced, not just documented ──────────────────
const gateSrc = read('cli/src/commands/gate.ts')
claim('gate approve refuses --by-agent on the human floor',
  'cli/src/commands/gate.ts',
  gateSrc !== null && /ALWAYS_HUMAN_GATES\.includes/.test(gateSrc),
  'the floor is the reason the doctrine can claim an agent never signs these three')

// ── 4 · The Brief cap is measured to a real section end ──────────────────────
claim('brief size stops at a horizontal rule, not only at `## `',
  'cli/src/commands/gate.ts',
  gateSrc !== null && /\{3,\}/.test(gateSrc) && /briefBytes/.test(gateSrc),
  'documents separate sections with `---`; stopping only at `## ` measured whole files against a 2 KB cap')

// ── 5 · The registry verifies its own arithmetic ─────────────────────────────
const factsSrc = read('cli/src/lib/facts.ts')
claim('facts verify re-executes formulas',
  'cli/src/lib/facts.ts',
  factsSrc !== null && /checkFormulas/.test(factsSrc) && /formula-mismatch/.test(factsSrc),
  'every arithmetic error that reached a deliverable was in a DERIVED figure; transport checks cannot see them')

claim('facts verify demands provenance on counted figures',
  'cli/src/lib/facts.ts',
  factsSrc !== null && /checkProvenance/.test(factsSrc),
  'a `T1, counted` figure nobody can re-count is a claim of rigour the registry cannot back')

claim('briefRows survives a table with no Figure column',
  'cli/src/lib/facts.ts',
  factsSrc !== null && /iFigRaw === -1 \? iVal : iFigRaw/.test(factsSrc),
  'requiring a Figure column silently parsed zero rows on a real 28-document project, so the kind check never ran')

// ── 6 · Every ALWAYS_HUMAN_GATES phase actually runs at every rigor ──────────
// §103: a floor expressed as "a human always signs this" only holds if the phase producing it
// always runs. check-doctrine-sync covers the list; this covers the claim about it.
const stateSrc = read('cli/src/lib/state.ts')
claim('the human floor is named in one place',
  'cli/src/lib/state.ts',
  stateSrc !== null && /export const ALWAYS_HUMAN_GATES/.test(stateSrc),
  'two copies of a floor is a floor with a version that is wrong')

// ── 7 · The Brief spec names the Figure column ───────────────────────────────
// Requiring it in the agents is what lets `briefRows` join a row to a fact. If the instruction
// is dropped from an agent, projects start emitting nameless tables again and the kind check
// goes quiet WITHOUT failing — the exact silence CATEDRA §125 is about, and the reason this
// claim is worth a check rather than a paragraph.
{
  const dir = join(ROOT, 'agents')
  const files = require('fs').readdirSync(dir).filter(f => /^ss-.*\.md$/.test(f))
  const withBrief = files.filter(f => /Load-bearing figures/.test(read(`agents/${f}`) ?? ''))
  const naming = withBrief.filter(f => /Figure . Kind . Value . Grade . Source/.test(read(`agents/${f}`) ?? ''))
  claim('every agent specifying a Brief names the Figure column',
    'agents/*.md',
    withBrief.length > 0 && naming.length === withBrief.length,
    `${naming.length} of ${withBrief.length} agents name it — a nameless table has no join key to facts.json`)
}

// ── every score cap in ss-viability says WHICH of the two readings it binds ────────────────
// Step 0b splits the score in two at `pre_revenue`: a plan-quality reading and an
// evidence-state reading. A cap whose reason is "derived, not measured" belongs to the second
// and to nothing else — carrying it into the first charges the same absence twice and makes the
// two readings equal, which is the split silently undoing itself.
//
// This is checked mechanically because the prose version of this rule failed twice. Both times
// the rule was stated correctly near the top and then contradicted by an unqualified `capped at
// 60` under one criterion, which is the sentence the agent actually applies. A reader comparing
// the two readings cannot tell a deliberate cap from a leaked one, and the founder had to catch
// it three times from the output.
{
  const lines = (read('agents/ss-viability.md') ?? '').split('\n')
  const QUALIFIED = /evidence-state column|both readings|plan reading|kind of cap|does not touch the plan/
  const unqualified = []
  lines.forEach((line, i) => {
    if (!/cap(ped|s)? (at|both)\b/i.test(line)) return
    // The rule's own statement of itself is not an application of it.
    if (/^\s*[>|]/.test(line)) return
    const window = lines.slice(Math.max(0, i - 4), i + 6).join('\n')
    if (!QUALIFIED.test(window)) unqualified.push(i + 1)
  })
  claim('every score cap in ss-viability names which reading it binds',
    `agents/ss-viability.md${unqualified.length ? ' lines ' + unqualified.join(', ') : ''}`,
    unqualified.length === 0,
    'an unqualified cap leaks the evidence penalty into the plan score — the exact drift Step 0b exists to prevent')
}

// ── harness-closable work blocks a gate, it does not merely get listed ─────────────────────
// The whole point of `closable_by: harness` is that it is not a label. A run measured three
// gaps this harness could have closed itself reaching the final gate, each recorded honestly and
// each honest record indistinguishable from a resolution. Labelling them at the end ("could have
// been closed, was not") would have repeated the defect one layer up, so the doctrine claims a
// block — and a claimed block that is only prose is the same failure a third time.
{
  const ask  = code(read('cli/src/commands/ask.ts') ?? '')
  const gate = code(read('cli/src/commands/gate.ts') ?? '')
  claim('harness-closable work is refused a founder filing',
    'cli/src/commands/ask.ts',
    /HARNESS_SMELL/.test(ask) && /classifyGuard/.test(ask) && /process\.exit\(1\)/.test(ask),
    'without the refusal, the classification is advice and the registry keeps collecting work as questions')
  claim('an open harness item blocks its owner gate and refinement',
    'cli/src/commands/gate.ts',
    /function approveGate[\s\S]*?outstandingWork\(root\)[\s\S]*?key === 'refinement'[\s\S]*?return 'refused'/.test(gate),
    'a block that lives only in a doc comment lets the freeze happen over work nobody did')
  claim('the only way past the block is reclassification, not --reason',
    'cli/src/commands/ask.ts + gate.ts',
    /reclassify/.test(ask) && !/--reason.*override.*harness/i.test(gate),
    'a --reason records that somebody wanted through; a reclassification records a claim that can later be shown wrong')
}

// ── a superseded figure asserted in the present tense is an error, not a warning ────────────
// `severity` on a Finding is decorative in this codebase; `ERROR_CODES` decides what exits 1.
// The check was written with severity 'error', printed in yellow, and exited 0 — installed and
// gating nothing, which is the shape of every failure this file exists to catch.
{
  const facts = code(read('cli/src/lib/facts.ts') ?? '')
  claim('the superseded-quote check gates the run',
    'cli/src/lib/facts.ts',
    /'superseded-quote'/.test(facts) &&
    /ERROR_CODES[\s\S]{0,200}superseded-quote/.test(facts) &&
    /checkSupersededQuotes\(file, cwd\)/.test(facts),
    'a check absent from ERROR_CODES prints as advice and exits 0 — installed, and gating nothing')
  claim('superseded matching is anchored to currency and digit boundaries',
    'cli/src/lib/facts.ts',
    /\(\?<!\[\\\\d\.,\]\)/.test(facts) && /US\\\\\$\|USD/.test(facts),
    'matching bare digits flags an A$6,140 price as a stale US$6,140 cost, and finds 140 inside 3,140')
}

// ── a negative result carries a position, the same as an assumed founder fact ────────────────
// The assumed-position mechanism existed and fired only for founder-only facts, so the one class
// of gap that can never be answered — "we tried and got nothing" — was the class that never got
// an operative reading. A Google Trends 429 sat through four viability re-runs that way.
{
  const ask = code(read('cli/src/commands/ask.ts') ?? '')
  claim('closing with a negative result demands an operative reading',
    'cli/src/commands/ask.ts',
    /--negative/.test(ask) && /opts\.negative && \(!opts\.operative \|\| !opts\.flips\)/.test(ask),
    '"we tried and got nothing" reads as diligence and settles nothing about what stands meanwhile')
}

// ── viability turns its own "what would change this score" list into registered work ─────────
// The list named an item as "Tier 1, desk research, this harness can run it" and ranked it
// third of six, across multiple re-runs, while `ask work` reported nothing outstanding. A
// section that discovers what the harness owes itself, and tells no mechanism, is prose.
{
  const v = read('agents/ss-viability.md') ?? ''
  claim('viability registers the harness-runnable items it lists',
    'agents/ss-viability.md',
    /## What would change this score[\s\S]{0,2000}closable-by harness/.test(v),
    'a line saying "this harness can run it" forces nothing unless it becomes an `ask` entry')
  claim('every carrier must declare whether a pre-launch test exists',
    'agents/ss-viability.md',
    // Whitespace-tolerant: markdown wraps, and a phrase split across two lines is the same
    // phrase. A literal-space claim fails on a document that is correct, which teaches whoever
    // hits it that the check is wrong — the most expensive kind of false positive.
    /For every Carrier you name[\s\S]{0,400}threshold\s+fixed\s+in\s+advance/.test(v),
    'two carriers were treated identically for four re-runs; one had a US$0 pre-committed test and the other had nothing')
}

// ── new × pre_revenue swaps an instrument, not only a narrative ──────────────────────────────
// The per-cell table changed what viability SAYS and left the instrument identical: same seven
// criteria, same weights, for a project with customers and one with nothing built. User Pain's
// evidence reading answers the same way for every project in that cell — 20% of the weight
// subtracting a constant instead of discriminating.
{
  const v = read('agents/ss-viability.md') ?? ''
  claim('new × pre_revenue replaces a criterion rather than re-narrating it',
    'agents/ss-viability.md',
    /Validation Design/.test(v) && /is REPLACED, not merely narrated/.test(v) &&
    /Carry the weight over unchanged/.test(v),
    'a per-cell strategy that only changes wording leaves the same uninformative criterion carrying the same weight')
}

// ── a founder question with no position cannot pass a human gate ──────────────────────────────
// Not answering decides that the project proceeds without the fact. `ask assume` existed for
// this and nothing required it, so once harness-work began blocking, the category that needs a
// human went on reaching the final gate as a bare blank.
{
  const gate = code(read('cli/src/commands/gate.ts') ?? '')
  const ask  = code(read('cli/src/commands/ask.ts') ?? '')
  claim('an unpositioned founder question blocks the human gates',
    'cli/src/commands/gate.ts + ask.ts',
    /unpositionedQuestions/.test(ask) &&
    /ALWAYS_HUMAN_GATES[\s\S]{0,120}includes\(String\(key\)\)[\s\S]{0,100}unpositionedQuestions\(root\)/.test(gate),
    'a blank and a deliberate worst-case reading look identical downstream, and only one can be audited')
}

console.log('')
console.log('SiSaaS — doctrine claims check')
console.log('──────────────────────────────────────────────')
console.log(`Claims verified:  ${checked}`)
console.log('')

if (failures.length === 0) {
  console.log('✅ Every mechanical claim the doctrine makes still holds in the code.')
  console.log('')
  process.exit(0)
}

console.log('❌ DOCTRINE HAS DRIFTED FROM THE CODE')
for (const f of failures) console.log(`  ✗ ${f}`)
console.log('')
console.log('  A paragraph describing behaviour the code no longer has is worse than no')
console.log('  paragraph: it is trusted. Fix the code, or fix the claim — never leave both.')
console.log('')
process.exit(1)
