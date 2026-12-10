#!/usr/bin/env node
// Status states — `sisaas status` says one of four states and the exact next command, executed.
//
// gentle-ai v4.0.0 reports only four public states to the person running it — Working, Checking,
// Ready, Needs your decision — and its binary returns "the only valid next transition": a model
// that guesses the next step guesses differently tomorrow. `sisaas status` printed about twelve
// sections in a fixed order and no next step at all; the only "Next step" text in the harness was
// rewritten into progress/current.md by `gate approve`. And three of the things it was documented
// to show it did not (found by the read-only map, 2026-10-04): the direct lane (state.ts and
// tweak.ts both say "it is what `status` prints"), the stories and receipts, and the founder
// questions — which listed harness work and post-build items as if the founder owed them.
//
// So every rule of `deriveStatus` (cli/src/lib/next-step.ts) runs here against a temp fixture and
// the BUILT CLI, and every `next` it prints is held to the rule wave 3 adopted from gentle-ai — a
// message may name a command only if running it resolves the block:
//   1. the command exists as written — its Usage line and flags, read the way
//      check-named-commands.js reads them (scripts/lib/cli-surface.js), and `--help` exits 0;
//   2. it is RUN in the fixture that printed it, and does what the state promised: a Ready gate's
//      `gate approve --by-agent` signs, a founder question's `ask list --blocking` lists it, a due
//      review's record call closes the slice and the state moves on.
//
// Exit 0 = every fixture says the state its facts imply, and every next command works there
// Exit 1 = one does not (or the bundle is older than its sources)

'use strict'
const { spawnSync, execFileSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const S = require('./lib/cli-surface')

const CLI = S.CLI

// The smoke's stale-bundle guard, through the shared surface library: a bundle older than its
// sources passes every fixture below while testing last week's code (2026-09-10 shipped exactly
// that — `npm run build | tail -3` showed the .d.ts build succeeding over a CJS build that failed).
{
  const p = S.distProblem()
  if (p) { for (const l of p) console.error(l); process.exit(1) }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-status-'))
const fakeHome = path.join(tmp, 'home')
fs.mkdirSync(fakeHome, { recursive: true })

// The same isolation as check-review-assess.js: an empty HOME (no installed plugin, no global git
// config to sign or rewrite a fixture commit), no system git config (Git for Windows' autocrlf),
// no colour — assertions read text, not ANSI escapes.
const ENV = {
  ...process.env,
  HOME: fakeHome,
  USERPROFILE: fakeHome,
  XDG_CONFIG_HOME: path.join(fakeHome, '.config'),
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
  FORCE_COLOR: '0',
  NO_COLOR: '1',
}

const failures = []
const passes = []
const nexts = []   // every `next` printed, with the fixture that printed it

function cli(args, cwd) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: ENV, timeout: 120_000 })
  const stdout = r.stdout || ''
  return { code: r.status === null ? 1 : r.status, stdout, out: stdout + (r.stderr || '') }
}

// The banner is box-drawing art and a tagline in front of every human-readable command.
const BANNER_LINE = /[█╗╔╚╝]|^\s*An idea goes in\. A production-ready product comes out\.\s*$/
const meaningful = (out) => out.split(/\r?\n/).filter(l => l.trim() && !BANNER_LINE.test(l))
const excerpt = (out, n = 16) => meaningful(out).slice(0, n).map(l => '      ' + l).join('\n')

function expect(label, ok, detail) {
  if (ok) passes.push(label)
  else failures.push(`${label}${detail ? `\n      ${detail}` : ''}`)
  return ok
}

/** `status --json`, parsed. `json` is null when stdout is not exactly one JSON document. */
function status(dir) {
  const r = cli(['status', '--json'], dir)
  let json = null
  try { json = JSON.parse(r.stdout) } catch { /* reported by the caller */ }
  if (json && typeof json.next === 'string') nexts.push({ dir, next: json.next, state: json.state })
  return { ...r, json }
}

/** Asserts the decision; returns the parsed envelope (or null) so a journey can continue from it. */
function expectState(label, dir, want, more = () => true) {
  const r = status(dir)
  const j = r.json
  let ok = false
  try {
    ok = r.code === 0 && j !== null && j.state === want.state &&
      (want.next === undefined || j.next === want.next) &&
      (want.nextHas === undefined || (typeof j.next === 'string' && j.next.includes(want.nextHas))) &&
      (want.whyHas === undefined || [].concat(want.whyHas).every(s => j.why.join('\n').includes(s))) &&
      (want.whyLacks === undefined || [].concat(want.whyLacks).every(s => !j.why.join('\n').includes(s))) &&
      more(j)
  } catch { ok = false }
  expect(label, ok, `exit ${r.code} · wanted ${JSON.stringify(want)}\n      got ${j ? JSON.stringify(j, null, 2).split('\n').join('\n      ') : '(not JSON)\n' + excerpt(r.out)}`)
  return j
}

/** Runs a command and asserts its exit code (and optional text); returns the result. */
function run(label, dir, args, wantCode, mustContain = []) {
  const r = cli(args, dir)
  const problems = []
  if (r.code !== wantCode) problems.push(`exit ${r.code}, wanted ${wantCode}`)
  for (const s of mustContain) if (!r.out.includes(s)) problems.push(`missing "${s}"`)
  expect(label, problems.length === 0, `${problems.join('; ')}\n      ─ output ─\n${excerpt(r.out)}`)
  return r
}

/**
 * The argv of the first `sisaas …` command a `next` names — the command a reader would run. A
 * placeholder holding a space (`<re-check ledger.json>`) is one argument to a reader, so the
 * tokenizer's two halves are joined back into it.
 */
function argvOf(next) {
  const m = S.mentionsIn(next)[0]
  if (!m) return null
  const out = []
  for (const t of m.tokens) {
    const w = t.quoted ? t.w.slice(1, -1) : t.w
    const last = out[out.length - 1]
    if (!t.quoted && last !== undefined && last.startsWith('<') && !last.endsWith('>')) out[out.length - 1] = `${last} ${w}`
    else out.push(w)
  }
  return out
}

// ── Fixture helpers ─────────────────────────────────────────────────────────────────────────

const ORDER = ['preflight', 'intake', 'market', 'definition', 'architecture', 'design', 'legal',
  'backlog', 'marketing', 'business', 'refinement', 'viability', 'transition',
  'implementation', 'testing', 'security', 'deploy', 'delivery', 'growth']

/** Every gate before `key` (in execution order, the crossing included) approved. */
function gatesBefore(key) {
  const g = {}
  for (const k of ORDER) { if (k === key) break; g[k] = 'approved' }
  return g
}

const g = (dir, args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: ENV, stdio: ['ignore', 'pipe', 'pipe'] }).trim()

function write(dir, rel, content) {
  const full = path.join(dir, rel)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, content)
}

const readState = (dir) => JSON.parse(fs.readFileSync(path.join(dir, '.sisaas', 'state.json'), 'utf8'))
function patchState(dir, patch) {
  const st = { ...readState(dir), ...patch }
  write(dir, '.sisaas/state.json', JSON.stringify(st, null, 2) + '\n')
}

function project(name, state, { git = false } = {}) {
  const dir = path.join(tmp, name)
  fs.mkdirSync(dir, { recursive: true })
  if (git) {
    g(dir, ['init', '-q', '-b', 'main'])
    g(dir, ['config', 'user.name', 'status-fixture'])
    g(dir, ['config', 'user.email', 'fixture@example.com'])
    g(dir, ['config', 'commit.gpgsign', 'false'])
  }
  write(dir, '.sisaas/state.json', JSON.stringify({ project: name, ...state }, null, 2) + '\n')
  return dir
}

function commit(dir, msg) {
  g(dir, ['add', '-A'])
  g(dir, ['commit', '-q', '-m', msg])
  return g(dir, ['rev-parse', 'HEAD'])
}

/** CHECKPOINTS.md with the named sections — the grammar `gate review` and `gate approve` parse. */
function checkpoints(dir, sections) {
  const body = ['# Checkpoints', '']
  for (const [heading, items] of Object.entries(sections)) {
    body.push(`## ${heading}`, '')
    for (const it of items) body.push(`- ${it}`)
    body.push('')
  }
  write(dir, '.sisaas/CHECKPOINTS.md', body.join('\n'))
}

const doc = (title) => `# ${title}\n\n## Brief\n\nStatus fixture — the document a phase produced.\n`

function asks(dir, questions) {
  write(dir, '.sisaas/open-questions.json', JSON.stringify({ version: 1, questions: questions.map(q => ({
    asked_by: 'market', status: 'open', recorded_at: '2026-10-01T00:00:00.000Z', ...q,
  })) }, null, 2) + '\n')
}

function stories(dir, list) {
  write(dir, 'specs/feature_list.json', JSON.stringify({ project: 'fixture', stories: list }, null, 2) + '\n')
}

function section(name, fn) {
  try { fn() } catch (e) {
    failures.push(`${name}: the fixture threw — the rest of this section was not checked\n      ` +
      (e && e.stack ? e.stack.split('\n').slice(0, 6).join('\n      ') : String(e)))
  }
}

const MARKET_SECTION = 'market — Market Intelligence'

try {
  // ═══ 1. Working → Ready → signed: a strategy phase under gate_mode auto ════════════════════
  section('1 (Working, Ready)', () => {
    const P = project('auto-market', { current_phase: 'market', gate_mode: 'auto', gates: gatesBefore('market') })

    expectState('Working — nothing produced yet; next is the gate review that shows what is missing', P,
      { state: 'Working', next: 'sisaas gate review --phase market' })
    run('Working next — `sisaas gate review --phase market` runs', P, ['gate', 'review', '--phase', 'market'], 0, ['Gate review'])

    // Every criterion evaluated but none of the phase's declared outputs on disk: gate review shows
    // ✗ on every line, so it is not ready.
    checkpoints(P, { [MARKET_SECTION]: ['[x] Competitors named with sources'] })
    expectState('Working — criteria ticked but no declared output exists', P,
      { state: 'Working', next: 'sisaas gate review --phase market', whyHas: 'declared output' })

    // A criterion nobody looked at (☐) keeps it Working: an unticked box is indistinguishable from
    // a failed one to whoever signs, and under auto the signer is an agent.
    write(P, 'docs/strategy/Market Intelligence.md', doc('Market Intelligence'))
    checkpoints(P, { [MARKET_SECTION]: ['[x] Competitors named with sources', '[ ] TAM/SAM/SOM estimated'] })
    expectState('Working — one criterion still ☐ (nobody looked)', P,
      { state: 'Working', next: 'sisaas gate review --phase market', whyHas: 'not evaluated' })

    // Harness-closable work owned by the phase: gate approve refuses on it, so it is not Ready —
    // and gate review cannot show it, so the next command is the one that does.
    checkpoints(P, { [MARKET_SECTION]: ['[x] Competitors named with sources', '[~] TAM/SAM/SOM estimated — no paid source, recorded in Known Gaps'] })
    asks(P, [{ id: 'desk-pass', question: 'Run the desk-research pass on segment B', closable_by: 'harness', owner: 'market', cost: '20 minutes' }])
    expectState('Working — harness work owned by market blocks its gate; next names it', P,
      { state: 'Working', next: 'sisaas ask work --phase market', whyHas: 'desk-pass' })
    run('Working next — `sisaas ask work --phase market` lists the work', P, ['ask', 'work', '--phase', 'market'], 0, ['desk-pass'])
    run('closing the work (`ask close`) — exit 0', P, ['ask', 'close', '--id', 'desk-pass', '--with', 'segment B sized from two public sources'], 0)

    const ready = expectState('Ready — outputs on disk, every criterion evaluated, gate_mode auto lets an agent sign', P,
      { state: 'Ready', next: 'sisaas gate approve --phase market --by-agent' })
    if (ready) {
      run('Ready next — `sisaas gate approve --phase market --by-agent` signs (exit 0)', P, argvOf(ready.next), 0, ['Gate approved: market'])
      expect('the signature landed — gates.market approved, current_phase moved to definition',
        readState(P).gates.market === 'approved' && readState(P).current_phase === 'definition',
        `gates.market=${readState(P).gates.market} current_phase=${readState(P).current_phase}`)
      expectState('after signing — Working on the next phase', P, { state: 'Working', next: 'sisaas gate review --phase definition' })
    }
  })

  // ═══ 2. Needs your decision (a): an open founder question blocks the gate at hand ═════════
  section('2 (Needs your decision: a)', () => {
    const P = project('ask-blocks', { current_phase: 'market', gate_mode: 'auto', gates: gatesBefore('market') })
    write(P, 'docs/strategy/Market Intelligence.md', doc('Market Intelligence'))
    checkpoints(P, { [MARKET_SECTION]: ['[x] Competitors named with sources'] })

    // A question that blocks a LATER gate does not stop this one: it surfaces when its gate is at hand.
    asks(P, [{ id: 'capital', question: 'How much capital is available for the first year?', closable_by: 'founder', blocks: 'viability' }])
    // B4b (2026-10-05): …but it is not invisible either. It was listed only far down, under "Open
    // for founder"; a reader of the headline and its Next line never met it until its gate came up.
    // Now it is the line right under the headline, and an auto run still does not stop for it.
    expectState('a founder question blocking a LATER gate is not the headline — Ready stands, and it is the line under it', P,
      { state: 'Ready', next: 'sisaas gate approve --phase market --by-agent' },
      (j) => /ask:capital/.test(j.why[1] || '') && /blocks viability/.test(j.why[1] || ''))

    asks(P, [{ id: 'segment', question: 'Which segment do you want to win first?', closable_by: 'founder', blocks: 'market' }])
    const a = expectState('Needs your decision — a founder question blocks market; next lists exactly it', P,
      { state: 'Needs your decision', next: 'sisaas ask list --blocking market', whyHas: 'segment' })
    if (a) run('next — `sisaas ask list --blocking market` lists the question', P, argvOf(a.next), 0, ['segment'])
    run('the founder answers (`ask answer`) — exit 0', P, ['ask', 'answer', '--id', 'segment', '--answer', 'Agencies in Australia first'], 0)
    expectState('answered — the decision is gone and the gate is Ready again', P,
      { state: 'Ready', next: 'sisaas gate approve --phase market --by-agent' })

    // A founder question with no `blocks`: under gate_mode human it is put to the founder as it
    // appears (the registry's cadence); under auto it batches to the next human gate.
    asks(P, [{ id: 'brand-name', question: 'Do you want to keep the working name?', closable_by: 'founder' }])
    expectState('no `blocks`, gate_mode auto, a non-floor gate — batched, not the headline', P,
      { state: 'Ready' })
    patchState(P, { gate_mode: 'human' })
    const c = expectState('no `blocks`, gate_mode human — Needs your decision; next is the whole list', P,
      { state: 'Needs your decision', next: 'sisaas ask list', whyHas: 'brand-name' })
    if (c) run('next — `sisaas ask list` shows it', P, argvOf(c.next), 0, ['brand-name'])
  })

  // ═══ 3. Needs your decision (b): a human-signed gate whose outputs are ready ═════════════
  section('3 (Needs your decision: b)', () => {
    // `definition` is on the always-human floor: even under auto, an agent cannot sign it.
    const P = project('floor-definition', { current_phase: 'definition', gate_mode: 'auto', gates: gatesBefore('definition') })
    write(P, 'docs/strategy/Project Definition.md', doc('Project Definition'))
    write(P, 'docs/strategy/PRD.md', doc('PRD'))
    checkpoints(P, { 'definition — Definition': ['[x] Problem statement', '[x] Buyer named', '[~] Pricing — deferred to business, recorded'] })

    // On the floor, `gate approve` refuses over EVERY unpositioned founder question — even one that
    // blocks another gate — so status names it, and running approve proves the refusal is real.
    asks(P, [{ id: 'runway', question: 'How many months of runway do you have?', closable_by: 'founder', blocks: 'viability' }])
    expectState('a floor gate with a founder question that blocks ANOTHER gate — Needs your decision, naming it', P,
      { state: 'Needs your decision', next: 'sisaas ask list', whyHas: 'ask:runway' })
    run('…and `gate approve --phase definition` does refuse over it (exit 1)', P,
      ['gate', 'approve', '--phase', 'definition'], 1, ['with no position'])
    run('the founder takes a position (`ask assume`) — exit 0', P,
      ['ask', 'assume', '--id', 'runway', '--position', 'assume 6 months', '--revisit', 'the founder states the real figure'], 0)

    const b = expectState('Needs your decision — definition is ready and only a human signs it', P,
      { state: 'Needs your decision', next: 'sisaas gate approve --phase definition' })
    if (b) run('next — `sisaas gate approve --phase definition` (no --by-agent) signs', P, argvOf(b.next), 0, ['Gate approved: definition'])
    expectState('signed — Working on architecture', P, { state: 'Working', next: 'sisaas gate review --phase architecture' })

    // The same readiness under gate_mode human, on a gate that is NOT on the floor.
    const H = project('human-market', { current_phase: 'market', gate_mode: 'human', gates: gatesBefore('market') })
    write(H, 'docs/strategy/Market Intelligence.md', doc('Market Intelligence'))
    checkpoints(H, { [MARKET_SECTION]: ['[x] Competitors named with sources'] })
    expectState('gate_mode human — a ready market gate is the founder\'s to sign, not an agent\'s', H,
      { state: 'Needs your decision', next: 'sisaas gate approve --phase market' })

    // A gate sent back is never reported ready: its marks were ticked before the rejection.
    run('`gate reject --phase market` — exit 0', H, ['gate', 'reject', '--phase', 'market', '--reason', 'the TAM uses a 2019 source'], 0)
    const back = expectState('sent back — Working, and the why says so, naming how a finished revision is recorded', H,
      { state: 'Working', next: 'sisaas gate review --phase market', whyHas: ['sent back', 'sisaas gate revised --phase market'] })

    // B4a (2026-10-05): nothing on disk told a revised gate from an untouched one, so a gate sent
    // back stayed "Working" forever — its marks were ticked before the rejection. `gate revised`
    // is that fact: whoever did the revision says so, with what changed, and the gate is judged on
    // its outputs again. Run exactly as the why line names it, with the reason filled in.
    const named = back && back.why.join('\n').match(/sisaas gate revised --phase market --reason "[^"]*"/)
    if (expect('the why names `sisaas gate revised --phase market --reason "…"` as written', named, back && back.why.join('\n'))) {
      run('`sisaas gate revised --phase market --reason …` — exit 0, recorded', H,
        ['gate', 'revised', '--phase', 'market', '--reason', 'TAM re-sourced from the 2025 census'], 0, ['market'])
      const st = readState(H)
      // Its own record, not gate_log (whose every reader treats an entry as an approval — viability's
      // score age among them) and not correction_log (a revision is not a change to the project:
      // there it would make the viability score and every fact read as stale).
      expect('the revision is recorded: gates.market back to pending, a gate_revisions entry with the reason',
        st.gates.market === 'pending' && (st.gate_revisions || []).some(r => r.gate === 'market' && r.reason.includes('2025 census')) &&
        !(st.correction_log || []).some(c => c.category !== 'gate-rejection'),
        `gates.market=${st.gates.market} gate_revisions=${JSON.stringify(st.gate_revisions)} correction_log=${JSON.stringify(st.correction_log)}`)
      const signed = expectState('revised — the ready gate is the founder\'s to sign again (Needs your decision), and says it was revised', H,
        { state: 'Needs your decision', next: 'sisaas gate approve --phase market' })
      if (signed) run('next — `sisaas gate approve --phase market` signs the revised gate', H, argvOf(signed.next), 0, ['Gate approved: market'])
    }
    run('`gate revised` on a gate that was never sent back — refused, naming `sisaas gate review`', H,
      ['gate', 'revised', '--phase', 'market', '--reason', 'nothing'], 1, ['was not sent back', 'sisaas gate review --phase market'])
  })

  // ═══ 3b. Readiness is gate approve's refusals: markers and the viability score ════════════
  section('3b (markers, viability score)', () => {
    // An open marker blocks every signature; under auto a marker naming a REGISTERED founder
    // question is carried by the registry (`--by-agent`), exactly as `gate approve` carries it.
    const M = project('markers', { current_phase: 'market', gate_mode: 'auto', gates: gatesBefore('market') })
    write(M, 'docs/strategy/Market Intelligence.md', doc('Market Intelligence') + '\nSegment: agencies [NEEDS CLARIFICATION: which country first]\n')
    checkpoints(M, { [MARKET_SECTION]: ['[x] Competitors named with sources'] })
    expectState('an open [NEEDS CLARIFICATION] marker — Working, the marker named', M,
      { state: 'Working', next: 'sisaas gate review --phase market', whyHas: 'NEEDS CLARIFICATION' })
    write(M, 'docs/strategy/Market Intelligence.md', doc('Market Intelligence') + '\nSegment: agencies [NEEDS CLARIFICATION: ask:first-country — which country first]\n')
    asks(M, [{ id: 'first-country', question: 'Which country do we launch in first?', closable_by: 'founder', blocks: 'refinement' }])
    const carried = expectState('the marker names a registered founder question — carried under auto: Ready', M,
      { state: 'Ready', next: 'sisaas gate approve --phase market --by-agent' })
    if (carried) run('next — `gate approve --by-agent` signs over the carried marker, as status said', M, argvOf(carried.next), 0, ['carried by the registry'])

    // The score that decides the crossing must be a registered fact (`gate approve --phase viability`).
    const V = project('viability', { current_phase: 'viability', gate_mode: 'auto', gates: gatesBefore('viability'), viability_score: 70 })
    write(V, 'docs/strategy/Viability Assessment.md', doc('Viability Assessment'))
    checkpoints(V, { 'viability — Viability Assessment': ['[x] Seven criteria scored with evidence'] })
    const fact = (value) => ({ version: 1, facts: [{ id: 'viability_score', label: 'Viability score', kind: 'score', unit: '', value, owner: 'viability', grade: 'computed' }] })
    write(V, '.sisaas/facts.json', JSON.stringify(fact(65), null, 2) + '\n')
    expectState('viability_score not a registered fact — Working, said so', V,
      { state: 'Working', next: 'sisaas gate review --phase viability', whyHas: 'not a registered fact' })
    write(V, '.sisaas/facts.json', JSON.stringify(fact(70), null, 2) + '\n')
    const v = expectState('registered — Ready', V, { state: 'Ready', next: 'sisaas gate approve --phase viability --by-agent' })
    expect('status/v1 — viability includes the measured score and CLI threshold',
      v?.viability?.score === 70 && v.viability.threshold === 75)
    if (v) run('next — `gate approve --phase viability --by-agent` signs', V, argvOf(v.next), 0, ['Gate approved: viability'])
  })

  // ═══ 4. The crossing: transition is the gate at hand once Harness 1 is closed ══════════════
  section('4 (transition)', () => {
    const T = project('transition', {
      current_phase: 'implementation', gate_mode: 'auto', gates: gatesBefore('transition'), backlog_state: 'reconciled',
    })
    checkpoints(T, { 'Transition Gate — Harness 1 → Harness 2': ['[x] Refinement signed and the backlog reconciled', '[x] The founder read the viability score'] })
    const t = expectState('Needs your decision — the Transition Gate, always human', T,
      { state: 'Needs your decision', next: 'sisaas gate approve --phase transition' })
    expect('status/v1 — the ready Transition Gate has a decision entry',
      t?.needs_you?.some(n => n.kind === 'gate' && n.ref === 'transition' && n.summary))
    if (t) run('next — `sisaas gate approve --phase transition` signs', T, argvOf(t.next), 0, ['Gate approved: transition'])

    // The conditions the transition hook prints as the ones to meet before approving.
    const T2 = project('transition-unmet', {
      current_phase: 'implementation', gate_mode: 'auto',
      gates: { ...gatesBefore('transition'), refinement: 'skipped' }, backlog_state: 'draft',
    })
    checkpoints(T2, { 'Transition Gate — Harness 1 → Harness 2': ['[x] The founder read the viability score'] })
    expectState('the crossing with refinement skipped and the backlog a draft — Working, both named', T2,
      { state: 'Working', next: 'sisaas gate review --phase transition', whyHas: ['refinement is skipped', 'not reconciled'] })

    // rigor reduced plans and never builds: at the crossing the decision is whether to build at all.
    const R = project('reduced', {
      current_phase: 'viability', rigor: 'reduced', gate_mode: 'human',
      gates: { ...gatesBefore('transition'), legal: 'skipped', marketing: 'skipped', business: 'skipped', viability: 'skipped' },
      backlog_state: 'reconciled',
    })
    const r = expectState('rigor reduced at the crossing — Needs your decision: the plan is complete', R,
      { state: 'Needs your decision', next: 'sisaas profile show', whyHas: 'reduced' })
    if (r) run('next — `sisaas profile show` runs', R, argvOf(r.next), 0, ['Profiles:'])
  })

  // ═══ 5. Checking: testing / security, and build-first review slices (git) ═════════════════
  section('5 (Checking)', () => {
    const Q = project('testing', { current_phase: 'testing', gate_mode: 'auto', gates: gatesBefore('testing') })
    const q = expectState('Checking — the testing phase is verifying (its plan is not written)', Q,
      { state: 'Checking', next: 'sisaas gate review --phase testing' })
    if (q) run('next — `sisaas gate review --phase testing` runs', Q, argvOf(q.next), 0, ['Gate review'])
    write(Q, 'docs/operations/Testing Plan.md', doc('Testing Plan'))
    checkpoints(Q, { 'testing — Testing Suite': ['[x] Every critical flow driven end to end'] })
    expectState('testing ready under auto — Ready, signed by an agent', Q,
      { state: 'Ready', next: 'sisaas gate approve --phase testing --by-agent' })

    // build-first: after each epic's commit the CLI decides whether the slice is reviewed now.
    const B = project('build-first-review', {
      current_phase: 'implementation', gate_mode: 'auto', build_shape: 'build-first',
      gates: gatesBefore('implementation'),
    }, { git: true })
    stories(B, [{ id: 'AUTH-01', title: 'Login', status: 'in_progress' }, { id: 'CART-01', title: 'Cart', status: 'pending' }])
    write(B, 'README.md', '# Fixture\n')
    const c0 = commit(B, 'c0: the crossing')
    patchState(B, { transition_sha: c0 })
    expectState('build-first, nothing committed since the crossing — Working, next is the story list', B,
      { state: 'Working', next: 'sisaas story list' })
    run('next — `sisaas story list` runs', B, ['story', 'list'], 0, ['CART-01'])

    write(B, 'src/auth/login.ts', 'export function login(user: string) {\n  return user.length > 0\n}\n')
    const c1 = commit(B, 'c1: epic AUTH (AUTH-01)')
    const due = expectState('Checking — boundary..HEAD touches auth: high, review due; next is the assessment', B,
      { state: 'Checking', next: 'sisaas review assess', whyHas: ['high', 'high_risk'] })
    if (due) run('next — `sisaas review assess` prints the plan for the due slice', B, argvOf(due.next), 0, ['review due  yes'])

    const ledgers = path.join(tmp, 'ledgers')
    fs.mkdirSync(ledgers, { recursive: true })
    const ledger = (name, base, head, findings) => {
      const p = path.join(ledgers, name)
      fs.writeFileSync(p, JSON.stringify({ contract: 'sisaas.review-ledger/v1', candidate: { base, head }, reviewer: 'ss-reviewer', findings }, null, 2))
      return p
    }
    run('the reviewer\'s ledger recorded (`review record --outcome approved`) — exit 0', B,
      ['review', 'record', '--base', c0, '--head', c1, '--outcome', 'approved', '--findings-file', ledger('l1.json', c0, c1, [])], 0)
    expectState('reviewed — the boundary moved, nothing is due, back to Working', B,
      { state: 'Working', next: 'sisaas story list' })

    // A slice with findings: its ONE correction is pending.
    write(B, 'src/auth/session.ts', Array.from({ length: 6 }, (_, i) => `export const s${i + 1} = ${i + 1}`).join('\n') + '\n')
    const c2 = commit(B, 'c2: epic AUTH, sessions (AUTH-01)')
    run('findings recorded (`review record --outcome findings`) — the slice opens', B,
      ['review', 'record', '--outcome', 'findings', '--findings-file', ledger('l2.json', c1, c2, [{
        id: 'F1', severity: 'major', path: 'src/auth/session.ts', line: 1, end_line: 1, cause: 'introduced',
        claim: 'the session constant is never rotated', evidence: 'read src/auth/session.ts:1',
      }])], 0, ['Correction 1 of 1'])
    // Exact, not a substring: the committed wording below CONTAINS this command, so a `nextHas`
    // here let a mutant that ignored HEAD survive (found by mutating the bundle, 2026-10-04).
    expectState('Checking — the open slice waits for its fix to be committed; next says commit, then record', B,
      { state: 'Checking', whyHas: 'blocking finding',
        next: 'commit the fix for the slice\'s findings, then sisaas review record --outcome approved --findings-file <re-check ledger.json>' })
    write(B, 'src/auth/session.ts', Array.from({ length: 6 }, (_, i) => `export const s${i + 1} = ${i === 0 ? 'rotate(1)' : i + 1}`).join('\n') + '\n')
    const c3 = commit(B, 'c3: correction for F1')
    const fix = expectState('Checking — the fix is committed; next is exactly the record command', B,
      { state: 'Checking', next: 'sisaas review record --outcome approved --findings-file <re-check ledger.json>' })
    if (fix) {
      const argv = argvOf(fix.next).map(w => (w === '<re-check ledger.json>' ? ledger('l3.json', c2, c3, []) : w))
      run('next — the record command, with the re-check ledger filled in, closes the slice', B, argv, 0, ['corrections 1/1'])
    }
    expectState('slice closed — Working again', B, { state: 'Working', next: 'sisaas story list' })

    // "Nothing reaches CLOSE unreviewed": at CLOSE, a due review is the headline, not the pause.
    stories(B, [{ id: 'AUTH-01', title: 'Login', status: 'done' }, { id: 'CART-01', title: 'Cart', status: 'done' }])
    write(B, '.sisaas/progress/build-review-report.md', '# Build review report\n')
    checkpoints(B, { 'implementation — SDD (per story)': ['[x] Every MVP story built'] })
    expectState('build-first at CLOSE with nothing due — Needs your decision (c)', B,
      { state: 'Needs your decision', next: 'sisaas gate approve --phase implementation', whyHas: 'CLOSE' })
    write(B, 'src/auth/logout.ts', 'export const logout = () => true\n')
    commit(B, 'c4: a seams fix after the review report')
    expectState('CLOSE with a review due — Checking, and CLOSE waits for it', B,
      { state: 'Checking', next: 'sisaas review assess', whyHas: 'CLOSE waits' })
  })

  // ═══ 5b. Per story: the implementation gate is ready when every MVP story is done ═════════
  section('5b (per-story implementation)', () => {
    // Every done story here carries its approved receipt — per story the receipt is the record
    // (5c is the story marked done without one).
    const receipt = (story) => ({ story, status: 'approved', base_sha: '0'.repeat(40), head_sha: '1'.repeat(40), files: {},
      sealed_at: '2026-10-01T00:00:00.000Z', sealed_by: 'f', sampled: [], leaves_behind: 'nothing' })
    const I = project('per-story', { current_phase: 'implementation', gate_mode: 'auto', gates: gatesBefore('implementation'),
      receipts: [receipt('P-01'), receipt('P-02')] })
    stories(I, [{ id: 'P-01', title: 'One', status: 'done' }, { id: 'P-02', title: 'Two', status: 'pending' }, { id: 'P-03', title: 'Three', status: 'deferred' }])
    checkpoints(I, { 'implementation — SDD (per story)': ['[x] Every MVP story at done'] })
    expectState('per story, criteria ticked but a story not done — Working, next is the story list', I,
      { state: 'Working', next: 'sisaas story list' })
    // The only unfinished story is BLOCKED (a second FAIL parks it in_progress with a blocked_note):
    // it is not done, and `story list` is where it shows, under "Blocked on something no agent can
    // resolve". The first draft read "every story is done" here and sent the reader to gate review.
    stories(I, [{ id: 'P-01', title: 'One', status: 'done' }, { id: 'P-02', title: 'Two', status: 'in_progress', blocked_note: 'ask:p02-rounding' }, { id: 'P-03', title: 'Three', status: 'deferred' }])
    expectState('per story, the one unfinished story is blocked — Working, not "every story is done"', I,
      { state: 'Working', next: 'sisaas story list', whyHas: '1 blocked', whyLacks: 'every story is done' })
    stories(I, [{ id: 'P-01', title: 'One', status: 'done' }, { id: 'P-02', title: 'Two', status: 'done' }, { id: 'P-03', title: 'Three', status: 'deferred' }])
    const i = expectState('every MVP story done (the deferred one is a decision, not work) — Ready under auto', I,
      { state: 'Ready', next: 'sisaas gate approve --phase implementation --by-agent' })
    if (i) run('next — `gate approve --phase implementation --by-agent` signs', I, argvOf(i.next), 0, ['Gate approved: implementation'])
  })

  // ═══ 5c. Per story: a story marked done with no approved receipt is Checking (B4c) ═══════════
  //
  // Per story the receipt is the record — sealed at REVIEW PASS, before the story is marked done.
  // A `done` with no approved receipt is a story nobody's review signed, and status counted it as
  // finished work and offered the implementation gate over it. Now it is Checking, and the next
  // command is the seal itself, with the base `story start` recorded — run here as printed.
  section('5c (per-story: done without a receipt)', () => {
    const R = project('per-story-receipt', { current_phase: 'implementation', gate_mode: 'auto', gates: gatesBefore('implementation') }, { git: true })
    write(R, 'README.md', '# Fixture\n')
    const c0 = commit(R, 'c0: the crossing')
    write(R, 'specs/R-01/design.md', '# R-01 design\n\n## Files to CREATE\n- `src/r1.ts`\n')
    stories(R, [{ id: 'R-01', title: 'One', status: 'done', base_sha: c0 }])
    checkpoints(R, { 'implementation — SDD (per story)': ['[x] Every MVP story at done'] })
    write(R, 'src/r1.ts', 'export const r1 = 1\n')
    commit(R, 'c1: R-01')
    const k = expectState('a story done with NO approved receipt — Checking, next is the seal from its recorded base', R,
      { state: 'Checking', whyHas: ['R-01', 'no approved receipt'], nextHas: `sisaas receipt seal --story R-01 --base ${c0}` })
    if (k) {
      run('next — the seal, run as printed (placeholders as typed), exits 0', R, argvOf(k.next), 0, ['R-01'])
      commit(R, 'c2: the receipt')
      expectState('sealed — the receipt is the record; the gate is Ready under auto', R,
        { state: 'Ready', next: 'sisaas gate approve --phase implementation --by-agent' })
    }
    // A later FAILED receipt supersedes the passing review for the status decision.
    run('re-review — record a failure', R, ['receipt', 'seal', '--story', 'R-01', '--status', 'failed', '--reason', 'review FAIL'], 0, ['Receipt recorded'])
    expectState('its latest receipt is failed — Checking again', R, { state: 'Checking', whyHas: 'R-01' })
  })

  // ═══ 6. Needs your decision (c): build-first reached CLOSE ════════════════════════════════
  section('6 (Needs your decision: c)', () => {
    const C = project('build-first-close', {
      current_phase: 'implementation', gate_mode: 'auto', build_shape: 'build-first',
      gates: gatesBefore('implementation'),
    }, { git: true })
    stories(C, [
      { id: 'A-01', title: 'One', status: 'done' },
      { id: 'A-02', title: 'Two', status: 'in_progress' },
      { id: 'A-03', title: 'Three', status: 'deferred' },
    ])
    write(C, 'README.md', '# Fixture\n')
    const c0 = commit(C, 'c0')
    patchState(C, { transition_sha: c0 })
    checkpoints(C, { 'implementation — SDD (per story)': ['[x] Every MVP story built', '[~] A-02 stays in_progress — finding escalated as ask:a02'] })
    expectState('build-first, a story still in_progress with no blocked_note — not CLOSE yet', C,
      { state: 'Working', next: 'sisaas story list' })

    stories(C, [
      { id: 'A-01', title: 'One', status: 'done' },
      { id: 'A-02', title: 'Two', status: 'in_progress', blocked_note: 'needs the payments key — ask:a02' },
      { id: 'A-03', title: 'Three', status: 'deferred' },
    ])
    expectState('every story done or blocked, but no review report — STAGE 3 has not run; next shows the review', C,
      { state: 'Working', next: 'sisaas review status' })
    run('next — `sisaas review status` runs', C, ['review', 'status'], 0, ['Review status'])

    write(C, '.sisaas/progress/build-review-report.md', '# Build review report\n\nNo seams finding left.\n')
    write(C, '.sisaas/progress/build-decisions.md', '# Build decisions\n\n1. A-02 · checkout copy · used the PRD wording · reverse: edit one string\n')
    const close = expectState('Needs your decision (c) — CLOSE: the numbered questions, then the implementation gate', C,
      { state: 'Needs your decision', nextHas: 'build-decisions.md', whyHas: 'CLOSE' })
    if (close) {
      expect('(c) next ends with the approval command', close.next.endsWith('sisaas gate approve --phase implementation'), close.next)
      run('next — `sisaas gate approve --phase implementation` signs (a human, after answering)', C, argvOf(close.next), 0, ['Gate approved: implementation'])
    }
    expectState('signed — the run moves to testing, which is Checking', C,
      { state: 'Checking', next: 'sisaas gate review --phase testing' })
  })

  // ═══ 7. An escalated review slice whose ask is still open → (a), naming the asks ═══════════
  section('7 (escalated asks)', () => {
    const E = project('escalated', {
      current_phase: 'implementation', gate_mode: 'assisted', build_shape: 'build-first',
      gates: gatesBefore('implementation'),
      review_log: [{ base: 'a'.repeat(40), head: 'b'.repeat(40), tier: 'high', outcome: 'escalated', corrections: 1,
        note: 'ask:round-cents', recorded_at: '2026-10-03T00:00:00.000Z', recorded_by: 'fixture' }],
    })
    stories(E, [{ id: 'C-01', title: 'Cart', status: 'in_progress' }])
    asks(E, [{ id: 'round-cents', question: 'Round line totals or the order total?', closable_by: 'founder', asked_by: 'implementation' }])
    expectState('an escalated slice\'s ask still open — Needs your decision, naming the ask and where it came from', E,
      { state: 'Needs your decision', next: 'sisaas ask list', whyHas: ['ask:round-cents', 'escalated'] })

    // gate_mode auto batches founder questions to the next human gate — for build-first, CLOSE —
    // so during the build the same ask is not the headline, and at CLOSE it is.
    patchState(E, { gate_mode: 'auto' })
    expectState('gate_mode auto, still building — the escalated ask waits for CLOSE', E,
      { state: 'Working', next: 'sisaas story list' })
    stories(E, [{ id: 'C-01', title: 'Cart', status: 'in_progress', blocked_note: 'escalated — ask:round-cents' }])
    write(E, '.sisaas/progress/build-review-report.md', '# Build review report\n')
    checkpoints(E, { 'implementation — SDD (per story)': ['[~] C-01 stays in_progress — ask:round-cents'] })
    expectState('gate_mode auto at CLOSE — the batched ask is now the headline, before the gate', E,
      { state: 'Needs your decision', next: 'sisaas ask list', whyHas: ['ask:round-cents', 'escalated'] })
  })

  // ═══ 8. The founder questions: harness work is not a founder question ════════════════════
  section('8 (founderQuestions)', () => {
    const F = project('founder-questions', { current_phase: 'definition', gate_mode: 'auto', gates: gatesBefore('definition') })
    asks(F, [
      { id: 'capital-q', question: 'FOUNDER-ONLY: how much capital is available?', closable_by: 'founder', blocks: 'viability' },
      { id: 'desk-q', question: 'HARNESS-WORK: size segment B from public sources', closable_by: 'harness', owner: 'market', cost: '1 hour' },
      { id: 'churn-q', question: 'POST-BUILD: what is month-3 churn?', closable_by: 'post_build' },
    ])
    const r = cli(['status'], F)
    const text = r.out
    // The section's body: from the line after its own `── Open for founder ───` header to the next
    // `──` header. (The first draft cut at the header's OWN trailing dashes, so the block was empty
    // and "harness work is not listed" passed against the build that listed it — caught on the red
    // run by reading the output, not the verdict.)
    const all = text.split(/\r?\n/)
    const h = all.findIndex(l => /──\s*Open for founder/.test(l))
    const end = h === -1 ? -1 : all.findIndex((l, i) => i > h && /^\s*──/.test(l))
    const block = h === -1 ? '' : all.slice(h + 1, end === -1 ? undefined : end).join('\n')
    expect('status — exit 0', r.code === 0, excerpt(text))
    expect('the "Open for founder" section exists and has a body', h !== -1 && block.trim().length > 0, excerpt(text, 40))
    expect('the founder\'s question is listed under "Open for founder"', block.includes('FOUNDER-ONLY'), excerpt(text, 40))
    expect('harness work is NOT listed as a founder question', !block.includes('HARNESS-WORK'), block)
    expect('a post_build item is NOT listed as a founder question', !block.includes('POST-BUILD'), block)
    expect('harness work is still shown, apart, naming `sisaas ask work`', /harness[^\n]*sisaas ask work/i.test(text), excerpt(text, 40))
  })

  // ═══ 9. The headline, the lines status claimed to print, and --json ═══════════════════════
  section('9 (headline, sections, --json)', () => {
    const L = project('sections', {
      current_phase: 'implementation', gate_mode: 'human', gates: gatesBefore('implementation'),
      receipts: [
        { story: 'S-01', status: 'approved', base_sha: '0'.repeat(40), head_sha: '1'.repeat(40), files: {}, sealed_at: '2026-10-01T00:00:00.000Z', sealed_by: 'f' },
        { story: 'S-02', status: 'approved', base_sha: '0'.repeat(40), head_sha: '1'.repeat(40), files: {}, sealed_at: '2026-10-01T00:00:00.000Z', sealed_by: 'f' },
        { story: 'S-03', status: 'failed', base_sha: '0'.repeat(40), head_sha: '1'.repeat(40), files: {}, sealed_at: '2026-10-01T00:00:00.000Z', sealed_by: 'f', reason: 'x' },
      ],
      direct_lane: { id: 'TWK-0001', what: 'logo takes the brand colour on every screen', opened_at: '2026-10-04T00:00:00.000Z', base_sha: '2'.repeat(40) },
      review_boundary: '3'.repeat(40),
    })
    stories(L, [
      { id: 'S-01', title: 'a', status: 'done' }, { id: 'S-02', title: 'b', status: 'done' },
      { id: 'S-03', title: 'c', status: 'in_progress', blocked_note: 'ask:s03' }, { id: 'S-04', title: 'd', status: 'pending' },
      { id: 'S-05', title: 'e', status: 'deferred' },
    ])
    const r = cli(['status'], L)
    const lines = meaningful(r.out)
    expect('status (text) — exit 0', r.code === 0, excerpt(r.out))
    expect('the headline is the FIRST thing status prints: "● <State> — <why>"',
      /^\s*● (Working|Checking|Ready|Needs your decision) — \S/.test(lines[0] || ''), excerpt(r.out, 6))
    const nextIdx = lines.findIndex(l => /^\s*Next: sisaas /.test(l))
    expect('"Next: <command>" follows the headline, before any other section', nextIdx > 0 && nextIdx <= 7 &&
      lines.slice(1, nextIdx).every(l => /^\s{3,}/.test(l)), excerpt(r.out, 10))
    expect('stories summary — counts by status', /Stories\s.*2\/4 done.*1 in_progress.*1 blocked.*1 pending.*1 deferred/.test(r.out), excerpt(r.out, 40))
    expect('receipts — approved and failed counted', /Receipts\s.*2 approved.*1 failed/.test(r.out), excerpt(r.out, 40))
    expect('the open direct lane — its id and its `what`, as state.ts and tweak.ts say status prints',
      /TWK-0001/.test(r.out) && r.out.includes('logo takes the brand colour on every screen'), excerpt(r.out, 40))
    expect('the review boundary', /boundary\s+3333333/.test(r.out), excerpt(r.out, 40))

    const j = status(L)
    const keys = j.json ? Object.keys(j.json) : []
    expect('--json — one document with schema first and all legacy fields',
      j.code === 0 && keys[0] === 'schema' && ['state', 'why', 'next', 'phase', 'stories', 'review'].every(k => keys.includes(k)),
      `exit ${j.code} keys=${JSON.stringify(keys)}\n${excerpt(j.out)}`)
    if (j.json) {
      expect('--json — state is one of the four, why is a non-empty array of strings, next a string',
        ['Working', 'Checking', 'Ready', 'Needs your decision'].includes(j.json.state) &&
        Array.isArray(j.json.why) && j.json.why.length > 0 && j.json.why.every(w => typeof w === 'string') &&
        typeof j.json.next === 'string', JSON.stringify(j.json))
      expect('--json — phase and stories carry the facts', j.json.phase === 'implementation' &&
        j.json.stories && j.json.stories.total === 5 && j.json.stories.done === 2 && j.json.stories.deferred === 1 &&
        j.json.stories.blocked === 1, JSON.stringify(j.json.stories))
      expect('--json — review carries the boundary', j.json.review && j.json.review.boundary === '3'.repeat(40), JSON.stringify(j.json.review))
      const text = lines.find(l => /^\s*Next: /.test(l)) || ''
      expect('text and --json name the same next', text.trim() === `Next: ${j.json.next}`, `${text.trim()} vs ${j.json.next}`)
    }

    const N = project('nothing', { current_phase: 'intake', gates: gatesBefore('intake') })
    const n = status(N)
    expect('--json with no feature list and no review history — stories and review are null',
      n.json && n.json.stories === null && n.json.review === null && n.json.phase === 'intake', JSON.stringify(n.json))

    // Every gate closed: nothing is at hand.
    const all = {}
    for (const k of ORDER) all[k] = 'approved'
    const D = project('complete', { current_phase: 'growth', gates: all })
    const d = expectState('every gate closed — Ready, next re-checks what was signed', D, { state: 'Ready', next: 'sisaas gate verify' })
    if (d) run('next — `sisaas gate verify` runs', D, argvOf(d.next), 0)
  })

  section('status/v1 and Build decisions', () => {
    const C = project('status-v1', { current_phase: 'implementation', gates: gatesBefore('implementation') })
    const hasNeed = (kind, ref) => j => j.needs_you?.some(n => n.kind === kind && n.ref === ref && n.summary)
    for (const phase of ORDER) {
      const current = phase === 'transition' ? 'implementation' : phase
      patchState(C, { current_phase: current, gates: gatesBefore(phase) })
      const j = status(C).json
      const expected = ORDER.indexOf(phase) < ORDER.indexOf('implementation') ? 'strategy' : 'build'
      expect(`status/v1 — ${phase} is ${expected}`, j?.harness === expected, JSON.stringify(j?.harness))
    }

    patchState(C, { current_phase: 'implementation', gates: gatesBefore('implementation') })
    const empty = status(C).json
    const sections = ['viability', 'state', 'next', 'phase', 'harness', 'stories', 'review', 'needs_you', 'guards', 'guard_mode', 'delegations']
    expect('status/v1 — schema, project and capabilities describe the envelope',
      empty?.schema === 'sisaas.status/v1' && empty.project === 'status-v1' &&
      sections.every(k => empty.capabilities?.includes(k)) &&
      empty.capabilities.includes('story_cost') &&
      empty.capabilities.every(k => k === 'story_cost' || Object.hasOwn(empty, k)), JSON.stringify(empty))
    expect('status/v1 — missing guard mode defaults to normal',
      empty?.guard_mode?.mode === 'normal' && empty.guard_mode.disabled?.length === 0, JSON.stringify(empty?.guard_mode))
    expect('status/v1 — missing logs and no pending decisions yield empty sections',
      empty?.viability === null && empty.needs_you?.length === 0 && empty.guards?.unacknowledged === 0 &&
      empty.guards?.recent?.length === 0 && empty.delegations?.recent?.length === 0)

    stories(C, [{ id: 'C2-01', title: 'Checkout', status: 'blocked', blocked_note: 'Choose <rounding>' }])
    expect('status/v1 — story_cost describes the nested token map',
      JSON.stringify(status(C).json?.stories?.tokens_by_story) === '{}')
    expectState('status/v1 — a blocked story needs a decision', C,
      { state: 'Needs your decision', next: 'sisaas story list', whyHas: 'C2-01' }, hasNeed('story_blocked', 'C2-01'))
    run('status/v1 — text shows the blocked story and guard count', C,
      ['status'], 0, ['Story C2-01 is blocked', '0 unacknowledged'])
    run('status/v1 — static HTML generates', C, ['status', '--html', 'fixture.html'], 0)
    const html = fs.readFileSync(path.join(C, 'fixture.html'), 'utf8')
    expect('status/v1 — HTML shows the guard count and escapes the story summary',
      html.includes('0 unacknowledged') && html.includes('Choose &lt;rounding&gt;') && !html.includes('Choose <rounding>'))

    stories(C, [{ id: 'C2-01', title: 'Checkout', status: 'pending' }])
    const base = 'a'.repeat(40), head = 'b'.repeat(40), range = 'aaaaaaa..bbbbbbb'
    const findings = { base, head, tier: 'high', outcome: 'findings', findings: 1, corrections: 0,
      recorded_at: '2026-10-03T00:00:00.000Z', recorded_by: 'fixture' }
    patchState(C, { review_log: [findings] })
    expectState('status/v1 — latest review findings need a decision', C,
      { state: 'Needs your decision', next: 'sisaas review status', whyHas: [range, 'rejected'] }, hasNeed('review_rejected', range))
    patchState(C, { review_log: [findings, { ...findings, outcome: 'approved' }] })
    expectState('status/v1 — a later approval clears the rejection', C,
      { state: 'Working', next: 'sisaas story list' }, j => j.needs_you?.length === 0)

    patchState(C, { gates: { ...gatesBefore('implementation'), implementation: 'needs_revision' },
      correction_log: [{ date: '2026-10-04', phase: 'implementation', category: 'gate-rejection',
        pattern: 'implementation', what: 'Revise checkout', updates_required: [] }] })
    expectState('status/v1 — Build gate sent back needs a decision and retains its revision guidance', C,
      { state: 'Needs your decision', whyHas: ['Revise checkout', 'sisaas gate revised'] }, hasNeed('review_rejected', 'implementation'))
    patchState(C, { gates: gatesBefore('implementation') })

    const lines = (entries) => ['{broken', 'null', '{"ts":"invalid"}', ...entries.map(e => JSON.stringify(e)), '{"unfinished"'].join('\n')
    const guards = Array.from({ length: 22 }, (_, i) => ({
      ts: new Date(Date.UTC(2025, 0, 1, 0, i)).toISOString(), hook: 'check-freeze',
      tool: 'Write', reason: 'Frozen path', target: `src/example-${i}.ts`,
    }))
    const delegations = guards.map(({ ts }, i) => ({ ts, subagent_type: 'ss-reviewer', description: `Slice ${i}` }))
    const duplicate = { ...guards[21], ts: new Date(Date.parse(guards[21].ts) + 1000).toISOString() }
    write(C, '.sisaas/logs/guard-blocks.jsonl', lines([...guards, duplicate]))
    write(C, '.sisaas/logs/delegations.jsonl', lines(delegations))
    const guard = expectState('status/v1 — guard refusals need a decision', C,
      { state: 'Needs your decision', next: 'sisaas guards', whyHas: '22 unacknowledged guard refusals' },
      hasNeed('guard_block', 'check-freeze'))
    expect('status/v1 — corrupt lines are skipped, counts are uncapped and histories hold the last 20 valid entries',
      guard?.guards?.unacknowledged === 22 && JSON.stringify(guard.guards.recent) === JSON.stringify(guards.slice(-20)) &&
      JSON.stringify(guard.delegations?.recent) === JSON.stringify(delegations.slice(-20)))
    const listing = run('guards --json --limit runs', C, ['guards', '--json', '--limit', '2'], 0)
    expect('guards --json lists just the requested records with no banner',
      listing.stdout.trim() === JSON.stringify(guards.slice(-2), null, 2), excerpt(listing.out))
    run('guards --limit rejects invalid input', C, ['guards', '--limit', '2x'], 1, ['positive integer'])

    const reviewOpen = { ...findings, budget_lines: 20 }
    patchState(C, { review_log: [findings], review_open: reviewOpen })
    stories(C, [{ id: 'C2-01', title: 'Checkout', status: 'blocked' }])
    expectState('status/v1 — an active correction retains its next command while all H2 triggers are visible', C,
      { state: 'Checking', nextHas: 'commit the fix', whyHas: ['C2-01', 'rejected', '22 unacknowledged guard refusals'] },
      j => hasNeed('review_rejected', range)(j) && hasNeed('story_blocked', 'C2-01')(j) && hasNeed('guard_block', 'check-freeze')(j))
    asks(C, [{ id: 'build-choice', question: 'Round totals?', closable_by: 'founder', blocks: 'implementation' }])
    expectState('status/v1 — a blocking founder question retains priority over review and all H2 triggers', C,
      { state: 'Needs your decision', next: 'sisaas ask list --blocking implementation', whyHas: 'ask:build-choice' },
      j => hasNeed('question', 'build-choice')(j) && hasNeed('guard_block', 'check-freeze')(j))
    asks(C, [])
    patchState(C, { review_log: [], review_open: null })
    stories(C, [{ id: 'C2-01', title: 'Checkout', status: 'pending' }])
    run('guards ack runs', C, ['guards', 'ack'], 0)
    const seenPath = path.join(C, '.sisaas/logs/guard-blocks.seen')
    const seen = fs.existsSync(seenPath) ? fs.readFileSync(seenPath, 'utf8').trim() : ''
    const seenTime = Date.parse(seen)
    expect('guards ack writes a current ISO timestamp', Number.isFinite(seenTime) &&
      new Date(seenTime).toISOString() === seen && Math.abs(Date.now() - seenTime) < 60_000)
    expectState('status/v1 — ack clears the trigger without erasing the history', C,
      { state: 'Working', next: 'sisaas story list' },
      j => j.guards?.unacknowledged === 0 && j.guards?.recent?.length === 20 && j.needs_you?.length === 0)
    const cutoff = Number.isFinite(seenTime) ? seenTime : Date.now()
    write(C, '.sisaas/logs/guard-blocks.jsonl', lines([...guards,
      { ...guards[0], ts: new Date(cutoff).toISOString() },
      { ...guards[1], ts: new Date(cutoff + 1).toISOString(), target: 'src/ghp_' + 'a1'.repeat(18) },
    ]))
    expectState('status/v1 — only refusals strictly newer than ack count', C,
      { state: 'Needs your decision', next: 'sisaas guards', whyHas: '1 unacknowledged guard refusal' },
      j => j.guards?.unacknowledged === 1 && hasNeed('guard_block', 'check-freeze')(j))
    const safe = cli(['guards', '--json', '--limit', '1'], C)
    expect('guards redacts credential-shaped values in targets', safe.code === 0 &&
      safe.stdout.includes('[REDACTED:') && !safe.stdout.includes('ghp_'))

    patchState(C, { current_phase: 'definition', gates: gatesBefore('definition') })
    const F = status(C).json
    expect('status/v1 — Strategy shows the guard count while leaving the Build trigger inactive',
      F?.guards?.unacknowledged === 1 && !hasNeed('guard_block', 'check-freeze')(F))
  })

  // ═══ 10. Every `next` printed above exists as written, and its --help exits 0 ══════════════
  section('10 (every next command)', () => {
    const surface = S.createSurface()
    try {
      const seen = new Set()
      for (const { next } of nexts) {
        if (seen.has(next)) continue
        seen.add(next)
        const ms = S.mentionsIn(next)
        if (!expect(`next names a sisaas command: "${next}"`, ms.length >= 1, 'no `sisaas …` in it')) continue
        for (const m of ms) {
          const v = S.checkMention(surface, m)
          expect(`exists as written (Usage line + flags): ${m.raw}`, v.ok, v.problems.join('; '))
          if (!v.ok) continue
          const h = cli([...v.path, '--help'], tmp)
          expect(`--help exits 0: sisaas ${v.path.join(' ')} --help`, h.code === 0, excerpt(h.out))
        }
      }
      const states = new Set(nexts.map(n => n.state))
      expect('all four states were produced by the fixtures', ['Working', 'Checking', 'Ready', 'Needs your decision'].every(s => states.has(s)),
        [...states].join(', '))
    } finally { surface.cleanup() }
  })
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log('SiSaaS — status states (four states, one next command, each one run)')
console.log('─'.repeat(64))
for (const p of passes) console.log(`  ✓ ${p}`)
if (failures.length === 0) {
  console.log(`\n✓ ${passes.length} checks — every fixture said the state its facts imply, and every next command worked there.`)
  process.exit(0)
}
console.log('')
for (const f of failures) console.error(`  ✗ ${f}`)
console.error(`\n${failures.length} check(s) failed (${passes.length} passed).`)
console.error('`sisaas status` is what a session reads first to decide what to run. A state that')
console.error('does not follow from the facts, or a next command that does not work, sends it the wrong way.')
process.exit(1)
