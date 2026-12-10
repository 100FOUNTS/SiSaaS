import { Command } from 'commander'
import chalk from 'chalk'
import { existsSync, readFileSync, appendFileSync } from 'fs'
import { join, isAbsolute, resolve as resolvePath, dirname } from 'path'
import { createHash } from 'crypto'
import { readState, writeState, SiSaaSState, ReviewRecord, ReviewTier, ReviewOutcome, OpenReviewSlice } from '../lib/state'
import { statePath } from '../lib/layout'
import { identity } from '../lib/receipt-hash'
import { profileLabel } from '../lib/profile'
import { questionIds } from './ask'
import {
  classify, scanPlan, blobsNeeded, parseRiskPaths, reviewDue, planFor, isBookkeeping,
  RAISE_ITEMS, RaiseItem, Raised, TIER_RANK, PROJECT_SIGNALS, Reason, TestTouched, Plan, RiskPathRule,
} from '../lib/risk'
import * as rg from '../lib/review-git'

/**
 * `sisaas review` — the review of a CANDIDATE: a range of committed work, `base..head`.
 *
 * **Where it comes from.** gentle-ai v4.0.0 (Receipt-Driven Development): the tier comes from
 * WHAT changed, never from how much; the candidate is frozen as commits before anyone reviews
 * it; a review with findings buys ONE bounded correction, after which the slice is approved or
 * escalated to the founder. Re-implemented natively — the rules live in `lib/risk.ts`, the git
 * reads in `lib/review-git.ts`, and this file is the slice lifecycle.
 *
 * **Why the CLI decides and the leader follows.** Reviewer count chosen by the agent that wants
 * the work closed drifts toward zero under time pressure; reviewer rounds chosen by nobody drift
 * toward infinity. the field run measured both: stories closed on a self-review that the three clean
 * reviewers then took apart (feedback 2026-09-15), and INF stories that ran nine, eleven and six
 * rounds. A tier computed from the diff, a plan printed from the tier, and a budget that refuses
 * the second round are the mechanism; the prose in the agents is the explanation.
 *
 * Every refusal names a `sisaas …` command that resolves it.
 */

const CONTRACT = 'sisaas.review-assessment/v1'
const LEDGER_CONTRACT = 'sisaas.review-ledger/v1'
const RISK_PATHS = 'docs/operations/risk-paths.json'
const CLOSING: ReviewOutcome[] = ['approved', 'passive', 'declined', 'escalated']

/** A refusal: printed as text, exit 1. Distinct from a git failure, which fails CLOSED. */
class Refusal extends Error {
  constructor(readonly head: string, readonly body: string[]) { super(head) }
}

function refuse(head: string, ...body: string[]): never {
  throw new Refusal(head, body)
}

let jsonMode = false

function printRefusal(r: Refusal): void {
  // Under --json the refusal goes to stderr so stdout stays empty rather than half-parseable;
  // the exit code is what a caller acts on, and the text is what a human reads.
  const out = jsonMode ? console.error : console.log
  out('')
  out(chalk.red(r.head))
  for (const l of r.body) out(l.trimStart().startsWith('sisaas ') ? chalk.cyan(l) : chalk.gray(l))
  out('')
}

/** Refusals print and exit 1; anything else is re-thrown to the caller's fail-closed path. */
function guarded(fn: () => void): void {
  try { fn() } catch (e) {
    if (e instanceof Refusal) { printRefusal(e); process.exit(1) }
    throw e
  }
}

const short = (sha: string) => sha.slice(0, 7)

/**
 * The escalation way out, with the CONCRETE range it closes (R2-02). A bare `--outcome escalated`
 * resolved its base and head from defaults — HEAD among them — and on a first slice with no base
 * recorded it refused "No base"; after a correction that turned into new work, it swallowed that
 * work (R2-01). The caller passes the range that is safe to close.
 */
function askWayOut(base: string, head: string): string[] {
  return [
    'Register each remaining finding for the founder:',
    '   sisaas ask add --id <slug> --question "…" --phase implementation --closable-by founder',
    'then close the slice naming them:',
    `   sisaas review record --outcome escalated --base ${base} --head ${head} --note "ask:<id> ask:<id>"`,
  ]
}

// ── State, repository, base and head ────────────────────────────────────────────────────────

/**
 * The project's state when there is one. `review assess` must work in ANY git repository, and
 * `readState()` exits the process when state.json is absent — so it is only called when the
 * file exists.
 */
function stateIfAny(): SiSaaSState | null {
  return existsSync(statePath()) ? readState() : null
}

function repoRoot(): string {
  const root = rg.toplevel()
  if (!root) {
    refuse('❌ Not a git repository — a review candidate is a range of commits, base..head.',
      'Run it inside the project\'s repository once the work is committed (`git init`, then `git commit`).')
  }
  return root
}

function resolveHead(root: string, opt: string | undefined, cmd: string): string {
  const h = opt ? rg.resolveCommit(opt, root) : rg.headCommit(root)
  if (!h) {
    refuse(opt ? `❌ --head ${opt} does not resolve to a commit.` : '❌ This repository has no commit yet — there is no candidate.',
      'The candidate is committed work; commit it, or name the commit it ends at:',
      `   ${cmd} --head <commit>`)
  }
  return h
}

/**
 * `record` and `status` have no envelope to fail closed into, so a git failure there is a plain
 * refusal with the cause — never a stack trace that reads like the harness crashed.
 */
function gitFailureToRefusal(fn: () => void): void {
  try { fn() } catch (e) {
    if (e instanceof rg.GitError) {
      printRefusal(new Refusal(`❌ ${e.message}`, [
        'git could not read the repository, so nothing was written to state.json.',
        'See what git sees (git status; git fsck), repair it, then re-run the same command.',
      ]))
      // refusal:by-design world-action: a repository git cannot read is repaired by hand, and what to repair depends on what broke
      process.exit(1)
    }
    throw e
  }
}

/**
 * `--base` → (record, slice open: the slice's base) → `review_boundary` → (assess/status, before
 * any slice closed: the open slice's base) → `transition_sha` → the merge-base with the default
 * branch, skipping one equal to head. A recorded sha that no
 * longer resolves is REFUSED, never skipped: falling through to the next source would quietly
 * assess a different range from the one the record says was reviewed up to.
 */
function resolveBase(root: string, head: string, opt: string | undefined, state: SiSaaSState | null,
  slice: boolean, cmd: string): { base: string; from: string } {
  if (opt) {
    const b = rg.resolveCommit(opt, root)
    if (!b) refuse(`❌ --base ${opt} does not resolve to a commit.`, `   ${cmd} --base <commit>`)
    return { base: b, from: '--base' }
  }
  // `record` measures an open slice from its own base, first. `assess` and `status` keep the
  // boundary first, and fall back to the open slice's base only when no slice has closed yet —
  // the first slice, opened with an explicit --base, has a known base and a null boundary, and
  // refusing "no base" while showing that slice would contradict the line above it.
  const open = state?.review_open?.base
  const sources: Array<[string | null | undefined, string]> = slice
    ? [[open, 'the open slice'], [state?.review_boundary, 'review_boundary'], [state?.transition_sha, 'transition_sha']]
    : [[state?.review_boundary, 'review_boundary'], [open, 'the open slice'], [state?.transition_sha, 'transition_sha']]
  for (const [sha, from] of sources) {
    if (!sha) continue
    const b = rg.resolveCommit(sha, root)
    if (!b) {
      refuse(`❌ state.json ${from} ${sha.slice(0, 12)} does not resolve to a commit — was history rewritten?`,
        'Name the base the candidate starts from:', `   ${cmd} --base <commit>`)
    }
    return { base: b, from }
  }
  const mb = rg.defaultMergeBase(head, root)
  if (mb) return { base: mb, from: 'the merge-base with the default branch' }
  // R2-07: "pass --base once" was advice nothing remembered, so the NEXT assess refused again. In a
  // project the base can be recorded once; the repository's first commit is the concrete guess
  // printed (a real sha, runnable as is) — the commit the build started from is the right one.
  const first = state ? rg.firstCommit(head, root) : null
  refuse('❌ No base to assess from.',
    'Nothing records one yet: no review_boundary (no slice has closed), no transition_sha (the',
    'transition gate was not signed through the CLI), and no default branch to take a merge-base',
    'with — on a repository that works straight on main, the merge-base IS HEAD.',
    'Name the commit the candidate starts from:',
    `   ${cmd} --base <commit>`,
    ...(state ? [
      'or record it ONCE, so every later assess starts there (first commit shown; use the commit the build started from):',
      `   sisaas review record --outcome baseline --head ${first ?? '<commit>'} --reason "<why the build starts there>"`,
    ] : []))
}

function requireAncestor(root: string, base: string, head: string, from: string, cmd: string): void {
  if (base === head || rg.isAncestor(base, head, root)) return
  const mb = rg.mergeBase(base, head, root)
  refuse(`❌ ${short(base)} (${from}) is not an ancestor of ${short(head)} — a candidate is a range of commits, not two unrelated trees.`,
    'Assess from a commit the head actually descends from:',
    `   ${cmd} --base ${mb ?? '<an ancestor of head>'}`)
}

/**
 * The project's declared risk, read from the CANDIDATE'S COMMITS — its head and its base, unioned —
 * never from the working tree (R1-04, 2026-10-05). Read from disk, an UNCOMMITTED `{ "paths": [] }`
 * lowered a project_path high to a medium nobody had to review: an edit that was not part of the
 * candidate, so review_policy never saw it, removing a signal the file promises can only be ADDED.
 * The union keeps the same promise inside the candidate: removing an entry there lowers nothing
 * either (and the removal itself is review_policy, high).
 */
function loadRiskPaths(root: string, base: string, head: string): RiskPathRule[] {
  const rules: RiskPathRule[] = []
  for (const [rev, side] of [[head, 'head'], [base, 'base']] as const) {
    const buf = rg.blobAt(rev, RISK_PATHS, root)
    if (!buf) continue
    const parsed = parseRiskPaths(buf.toString('utf-8'))
    // A malformed file at the BASE was already somebody's committed past: the head governs the
    // refusal, the base only adds what it can still be read to declare.
    if ('error' in parsed && side === 'base') continue
    if (!('error' in parsed)) { rules.push(...parsed.rules); continue }
    refuse(`❌ ${RISK_PATHS}: ${parsed.error}`,
      ...(parsed.entry ? [`   entry: ${parsed.entry}`] : []),
      `Valid signals: ${PROJECT_SIGNALS.join(' | ')}`,
      'Shape: { "paths": [ { "glob": "src/lib/billing/**", "signal": "payments", "why": "…" } ] }',
      'A declared risk that is silently skipped is the failure this file exists to prevent, so a',
      'bad entry stops the assessment. Fix the file (it can only ADD signals), COMMIT it, then:',
      '   sisaas review assess')
  }
  return rules
}

function uncommittedCount(root: string): number {
  return rg.uncommittedPaths(root).filter(p => !isBookkeeping(p)).length
}

// ── The assessment core: assess, record and status all go through here ─────────────────────

interface RaiseRequest { to: ReviewTier; because: RaiseItem; reason: string }

interface Assessment {
  base: string
  head: string
  changed_files: number
  changed_lines: number
  tier: ReviewTier
  /** The tier the classifier computed, before any --raise. */
  computed: ReviewTier
  reasons: Reason[]
  /** Every HIGH reason, whatever the final tier — what a correction is compared against. */
  high: Reason[]
  raised: Raised | null
  review_due: boolean
  review_due_reason: string
  plan: Plan
  tests_touched: TestTouched[]
}

const RAISE_HELP = [
  'the tier can only be raised. What counts as risky is declared in docs/operations/risk-paths.json (changes to it are reviewed as high).',
  `--because ${RAISE_ITEMS.join(' | ')}`,
  '  data (data or irreversible effects) · security · contract (an interface others consume)',
  '  concurrency · delivery (environment, deploy, infra) · untestable (no test would catch a regression)',
  '   sisaas review assess --raise high --because security --reason "<10–500 characters: what the diff cannot show>"',
]

function computeAssessment(root: string, base: string, head: string, state: SiSaaSState | null,
  raise: RaiseRequest | null, opts: { allowEmpty?: boolean } = {}): Assessment | null {
  const entries = rg.diffEntries(base, head, root)
    .filter(e => !isBookkeeping(e.path) || (e.oldPath !== undefined && !isBookkeeping(e.oldPath)))
  if (entries.length === 0) {
    if (opts.allowEmpty) return null
    refuse(`❌ nothing to assess between ${short(base)} and ${short(head)}`,
      'No authored change in that range — only bookkeeping (state.json, progress/, .sisaas/), or nothing.',
      'See where the boundary is and what the last slice recorded:',
      '   sisaas review status')
  }
  const riskPaths = loadRiskPaths(root, base, head)
  const added = rg.diffAddedLines(base, head, root)
  const sizes = rg.blobSizes(entries.flatMap(e => [e.oldBlob, e.newBlob]), root)
  const size = (sha: string) => sizes.get(sha) ?? null
  const blobs = rg.readBlobs(blobsNeeded(scanPlan(entries, added, size)), root)
  const cls = classify({ entries, added, blob: sha => blobs.get(sha) ?? null, size, riskPaths })

  let tier = cls.tier
  let reasons = tier === 'high' ? cls.high : cls.medium
  let raised: Raised | null = null
  if (raise) {
    if (TIER_RANK[raise.to] <= TIER_RANK[cls.tier]) {
      refuse(`❌ --raise ${raise.to}: this candidate is already ${cls.tier} — ${RAISE_HELP[0]}`, ...RAISE_HELP.slice(1))
    }
    raised = { from: cls.tier, to: raise.to, because: raise.because, reason: raise.reason }
    tier = raise.to
    reasons = [...reasons, { code: 'agent_escalation', detail: `${raise.because}: ${raise.reason}` }]
  }

  // R4-03 (2026-10-05): ONLY state.json closes a range. The B3 mirror used to count too, and one
  // forged line appended to that gitignored file — no hash, no signature, any process can write it
  // — made an unreviewed HIGH range read `already_reviewed`. The mirror now only warns (review
  // status: "state rolled back?"); recovering a lost record is `review record` again, reviewed.
  const alreadyClosed = !!state && state.review_log.some(r =>
    r.base === base && r.head === head && CLOSING.includes(r.outcome))
  const due = reviewDue(tier, cls.tests_touched, cls.changed_lines, alreadyClosed)
  const strict = !!state && profileLabel(state).startsWith('strict')
  return {
    base, head,
    changed_files: cls.changed_files,
    changed_lines: cls.changed_lines,
    tier, computed: cls.tier, reasons, high: cls.high, raised,
    review_due: due.due,
    review_due_reason: due.reason,
    plan: planFor(tier, due, reasons, raised, strict),
    tests_touched: cls.tests_touched,
  }
}

/**
 * `boundary..HEAD`, assessed — what `review status` prints as "current", and what `sisaas status`
 * reads to say a build-first slice is Checking. One implementation, so the two cannot disagree.
 *
 * No base is a STATE, not a failure (`note`): a project before its first closed slice and without
 * a CLI-signed transition has nothing to measure from yet. An assessment that RAN and failed is
 * `error` — and fails closed in every reader: treated as due, never as low risk.
 */
export interface SinceBoundary {
  current: {
    base: string; head: string; tier: ReviewTier; changed_files: number; changed_lines: number
    review_due: boolean; review_due_reason: string
  } | null
  error: { base: string; head: string; message: string } | null
  /** Why nothing was assessed — empty when something was. */
  note: string
  /** HEAD of the repository, or null outside git / before the first commit. */
  head: string | null
}

/**
 * For `sisaas status` (R1-16): the problems that make the work after an open slice NEW work
 * rather than its correction — the same verdict `review record --outcome approved` refuses on —
 * or [] when there is none or nothing follows the slice.
 */
export function openSliceNewWork(state: SiSaaSState): string[] {
  const root = rg.toplevel()
  const open = state.review_open
  const head = root ? rg.headCommit(root) : null
  if (!root || !open || !head) return []
  return correctionVerdict(root, open, head).problems
}

export function assessSinceBoundary(state: SiSaaSState): SinceBoundary {
  const root = rg.toplevel()
  if (!root) return { current: null, error: null, note: 'not a git repository', head: null }
  const head = rg.headCommit(root)
  if (!head) return { current: null, error: null, note: 'no commit yet', head: null }
  let b: { base: string; from: string }
  try { b = resolveBase(root, head, undefined, state, false, 'sisaas review assess') } catch (e) {
    if (!(e instanceof Refusal)) throw e
    return { current: null, error: null, note: `${e.head.replace(/^❌\s*/, '')} Name one: sisaas review assess --base <commit>`, head }
  }
  if (b.base === head) return { current: null, error: null, note: 'nothing new since the boundary', head }
  try {
    requireAncestor(root, b.base, head, b.from, 'sisaas review assess')
    const a = computeAssessment(root, b.base, head, state, null, { allowEmpty: true })
    if (!a) return { current: null, error: null, note: 'nothing authored since the boundary', head }
    return {
      current: {
        base: a.base, head: a.head, tier: a.tier, changed_files: a.changed_files, changed_lines: a.changed_lines,
        review_due: a.review_due, review_due_reason: a.review_due_reason,
      },
      error: null, note: '', head,
    }
  } catch (e) {
    const message = e instanceof Refusal ? e.head.replace(/^❌\s*/, '') : e instanceof Error ? e.message : String(e)
    return { current: null, error: { base: b.base, head, message }, note: '', head }
  }
}

/**
 * Is `open.head..head` a correction, or new work? The ONE place the rule lives: `approved` refuses
 * new work, and an escalation without --head uses the same verdict to close the slice at its own
 * head instead of swallowing that work (R2-01). `empty` = nothing authored since the slice opened.
 */
function correctionVerdict(root: string, open: OpenReviewSlice, head: string): { empty: boolean; problems: string[] } {
  if (head === open.head) return { empty: true, problems: [] }
  const corr = computeAssessment(root, open.head, head, null, null, { allowEmpty: true })
  if (!corr) return { empty: true, problems: [] }
  const slice = computeAssessment(root, open.base, open.head, null, null)!
  const same = (x: Reason, y: Reason) => x.code === y.code && x.signal === y.signal && x.path === y.path
  const newHigh = corr.high.filter(r => !slice.high.some(s => same(s, r)))
  const problems: string[] = []
  if (corr.changed_lines > open.budget_lines) problems.push(`${corr.changed_lines} > ${open.budget_lines} lines`)
  if (newHigh.length) problems.push(`new high-risk paths: ${[...new Set(newHigh.map(r => r.path))].join(', ')}`)
  return { empty: false, problems }
}

/** The head an escalation of `open` may close at: `head`, unless what follows the slice is new work. */
function safeEscalationHead(root: string, open: OpenReviewSlice, head: string): { head: string; problems: string[] } {
  const v = correctionVerdict(root, open, head)
  return v.problems.length ? { head: open.head, problems: v.problems } : { head, problems: [] }
}

function nextFor(a: Assessment, state: SiSaaSState | null): string {
  const open = state?.review_open
  if (open && a.base === open.base) {
    return a.head === open.head
      ? 'fix ONLY the open slice\'s findings and commit — then sisaas review record --outcome approved --findings-file <re-check ledger.json>'
      : `sisaas review record --outcome approved --findings-file <re-check ledger.json> --head ${a.head}`
  }
  // R2-06: per story (or with no project at all) the record is the story's RECEIPT and every
  // story gets a reviewer whatever review_due says (ss-leader STEP 6). Printing `review record …`
  // or "keep building" there contradicted the leader's own procedure; the assessment's job per
  // story is the DEPTH. build-first is where the slice is the record, and keeps the slice path.
  if (!state || state.build_shape !== 'build-first') {
    const focus = a.plan.focus?.length ? a.plan.focus
      : [...new Set(a.reasons.map(r => r.signal ?? r.code))].slice(0, 4)
    return `per story: every story gets a reviewer whatever review_due says — dispatch ss-reviewer at this depth ` +
      `(tier ${a.tier}${focus.length ? `, focus ${focus.join(', ')}` : ''}); the record is sisaas receipt seal --story <id> …`
  }
  if (a.review_due_reason === 'already_reviewed') {
    return 'nothing to record — this exact range is already closed; keep building and assess again after the next commit'
  }
  if (!a.review_due) {
    return a.tier === 'passive'
      ? `sisaas review record --base ${a.base} --head ${a.head} --outcome passive`
      : 'keep building; assess again after the next commit'
  }
  return `sisaas review record --base ${a.base} --head ${a.head} --outcome approved|findings --findings-file <ledger.json>`
}

function planText(p: Plan): string {
  if (p.reviewers === 0) return 'no reviewer now'
  const parts = [`${p.reviewers} reviewer`]
  if (p.focus && p.focus.length) parts.push(`focus ${p.focus.join(', ')}`)
  if (p.security) parts.push('security pass')
  if (p.dual) parts.push('dual blind review (profile strict)')
  if (p.refute) parts.push('refuter on each blocking finding, before the correction')
  return parts.join(' · ')
}

function tierColor(t: ReviewTier): string {
  return t === 'high' ? chalk.red.bold('HIGH') : t === 'medium' ? chalk.yellow.bold('MEDIUM') : chalk.green.bold('PASSIVE')
}

function printAssessment(a: Assessment, uncommitted: number, next: string, state: SiSaaSState | null): void {
  console.log('')
  console.log(chalk.bold('SiSaaS — Review assessment'))
  console.log(chalk.gray('─'.repeat(64)))
  console.log(`  candidate   ${short(a.base)}..${short(a.head)}  ·  ${a.changed_files} file(s) · ${a.changed_lines} authored line(s)`)
  console.log(chalk.gray('              (lines are reported, never a tier input)'))
  console.log(`  tier        ${tierColor(a.tier)}` +
    (a.raised ? chalk.yellow(`  — raised from ${a.raised.from} (${a.raised.because})`) : ''))
  if (a.reasons.length) {
    console.log('  reasons')
    for (const r of a.reasons) {
      console.log(`    · ${r.code}${r.signal ? ` [${r.signal}]` : ''}${r.path ? ` ${r.path}` : ''}`)
      console.log(chalk.gray(`        ${r.detail}`))
    }
  } else if (a.tier === 'passive') {
    console.log(chalk.gray('  reasons     none — every authored path was proven passive by its bytes'))
  }
  console.log(`  review due  ${a.review_due ? chalk.yellow('yes') : 'no'} — ${a.review_due_reason}`)
  console.log(`  plan        ${planText(a.plan)}`)
  if (a.tests_touched.length) {
    console.log('  tests touched')
    for (const t of a.tests_touched) {
      const what = t.deleted ? 'deleted' : `assertions ${t.assertions_before}→${t.assertions_after}` +
        (t.skips_added ? ` · ${t.skips_added} skip(s) added` : '')
      console.log(`    · ${t.path}  ${what}${t.weakened ? chalk.yellow('  ⚠ weakened') : ''}`)
    }
  }
  if (uncommitted > 0) {
    console.log('')
    console.log(chalk.yellow(`  ⚠ ${uncommitted} uncommitted file(s) are not part of the candidate — commit first to include them`))
  }
  const open = state?.review_open
  if (open && a.base === open.base) {
    console.log('')
    console.log(chalk.yellow(`  A slice is open: ${short(open.base)}..${short(open.head)} · ${open.findings} blocking finding(s) · correction ${open.corrections}/1 · budget ${open.budget_lines} line(s)`))
  }
  console.log('')
  console.log(chalk.cyan(`  next: ${next}`))
  console.log('')
}

function failClosed(e: unknown, base: string | null, head: string | null, uncommitted: number): never {
  const msg = e instanceof Error ? e.message : String(e)
  if (jsonMode) {
    // A failed assessment never reads as low risk: the envelope says HIGH and due.
    console.log(JSON.stringify({
      contract: CONTRACT, base, head, changed_files: 0, changed_lines: 0, tier: 'high',
      reasons: [{ code: 'unassessable', detail: msg }], raised: null,
      review_due: true, review_due_reason: 'unassessable',
      plan: { reviewers: 1, focus: ['unassessable'], security: true, dual: false, refute: true },
      tests_touched: [], uncommitted,
      next: 'fix the cause and re-run sisaas review assess — until it runs, treat this candidate as HIGH',
    }, null, 2))
  } else {
    console.log('')
    console.log(chalk.red(`❌ The assessment failed: ${msg}`))
    console.log(chalk.gray('   A failed assessment never reads as low risk — treat this candidate as HIGH until it runs.'))
    console.log(chalk.cyan('   Fix the cause, then: sisaas review assess'))
    console.log('')
  }
  process.exit(1)
}

// ── The command ─────────────────────────────────────────────────────────────────────────────

export const reviewCommand = new Command('review')
  .description('Review a candidate (base..head of commits): assess its risk tier, record the outcome, see the slice')

reviewCommand
  .command('assess')
  .description('Classify base..head — passive, medium or high — from WHAT changed, and print the plan')
  .option('--base <ref>', 'Commit the candidate starts from. Default: review_boundary → transition_sha → merge-base with the default branch')
  .option('--head <ref>', 'Commit the candidate ends at (default: HEAD). Only committed work is part of a candidate.')
  // The help IS the choice list (medium | high): check-named-commands reads it to judge values (R1-17).
  .option('--raise <tier>', 'medium | high')
  .option('--because <item>', `Why the diff cannot show the risk: ${RAISE_ITEMS.join(' | ')}`)
  .option('--reason <text>', 'For --raise: what the classifier cannot see, 10–500 characters')
  .option('--json', `Print only the ${CONTRACT} envelope`)
  .action((opts: { base?: string; head?: string; raise?: string; because?: string; reason?: string; json?: boolean }) => {
    jsonMode = !!opts.json
    let base: string | null = null
    let head: string | null = null
    let uncommitted = 0
    try {
      guarded(() => {
        // ── Argument checks first: a refusal here is a usage error, not an assessment ────────
        let raise: RaiseRequest | null = null
        if (!opts.raise) {
          if (opts.because || opts.reason) {
            refuse('❌ --because and --reason only accompany --raise.', ...RAISE_HELP)
          }
        } else {
          if (opts.raise !== 'medium' && opts.raise !== 'high') {
            refuse(`❌ --raise ${opts.raise}: ${RAISE_HELP[0]}`, 'It moves passive→medium|high or medium→high, nothing else.', ...RAISE_HELP.slice(1))
          }
          if (!opts.because) {
            refuse('❌ --raise needs --because <item>: the thing a path-and-content classifier cannot see.', ...RAISE_HELP)
          }
          if (!(RAISE_ITEMS as readonly string[]).includes(opts.because)) {
            refuse(`❌ --because ${opts.because} is not one of the escalation items.`, ...RAISE_HELP)
          }
          const reason = (opts.reason ?? '').trim()
          if (reason.length < 10 || reason.length > 500) {
            refuse('❌ --raise needs --reason: what the diff cannot show, in 10–500 characters.', ...RAISE_HELP)
          }
          raise = { to: opts.raise as ReviewTier, because: opts.because as RaiseItem, reason }
        }

        const state = stateIfAny()
        const root = repoRoot()
        head = resolveHead(root, opts.head, 'sisaas review assess')
        const b = resolveBase(root, head, opts.base, state, false, 'sisaas review assess')
        base = b.base
        requireAncestor(root, base, head, b.from, 'sisaas review assess')
        uncommitted = uncommittedCount(root)

        const a = computeAssessment(root, base, head, state, raise)!
        const next = nextFor(a, state)
        if (jsonMode) {
          console.log(JSON.stringify({
            contract: CONTRACT, base: a.base, head: a.head,
            changed_files: a.changed_files, changed_lines: a.changed_lines,
            tier: a.tier, reasons: a.reasons, raised: a.raised,
            review_due: a.review_due, review_due_reason: a.review_due_reason,
            plan: a.plan, tests_touched: a.tests_touched, uncommitted, next,
          }, null, 2))
        } else {
          printAssessment(a, uncommitted, next, state)
        }
      })
    } catch (e) {
      failClosed(e, base, head, uncommitted)
    }
  })

// ── The findings ledger ────────────────────────────────────────────────────────────────────

const SEVERITIES = ['blocker', 'major', 'minor', 'info']
const CAUSES = ['introduced', 'worsened', 'activated', 'pre-existing', 'unknown']
const CORROBORATIONS = ['confirmed', 'suspect', 'contradiction']
/**
 * What the refuter (a separate clean-session step, adoption #14) concluded about ONE severe finding,
 * written into the ledger by the leader — never by the reviewer. Additive and optional: a ledger
 * without it is exactly the v1 ledger. `refuted` stops the finding blocking; `confirmed` and
 * `inconclusive` change nothing — a refuter that cannot decide has not refuted anything.
 */
const REFUTATIONS = ['refuted', 'confirmed', 'inconclusive']
/** Whose ledger may carry a refutation: the one the leader wrote after the refuter ran. */
const REFUTING_LEDGERS = ['refuted', 'merged']

interface Refutation { verdict: string; command: string; observed: string }
interface LedgerFinding {
  id: string; severity: string; path: string; line: number | null; end_line: number | null
  cause: string; corroboration: string | null; refutation: Refutation | null; claim: string; evidence: string
}
interface Ledger { arg: string; base: string; head: string; reviewer: string; sha256: string; findings: LedgerFinding[] }

interface Verified { f: LedgerFinding; cause: string; downgraded: boolean; why?: string; bucket: 'blocking' | 'followup' | 'founder' | 'refuted' | 'noted' }
interface Verification { all: Verified[]; blocking: Verified[]; followups: number; forFounder: number; refuted: number; unverified: number }
/** What a ledger is read AGAINST: the candidate's tier, and whether its one correction is spent. */
interface VerifyContext { tier: ReviewTier | null; spent: boolean }

function loadLedger(root: string, arg: string, outcome: string, bytes?: Buffer): Ledger {
  const bad = (why: string): never => refuse(`❌ ${arg} is not a usable ${LEDGER_CONTRACT} ledger: ${why}`,
    `Shape: { "contract": "${LEDGER_CONTRACT}", "candidate": { "base": "<sha>", "head": "<sha>" }, "reviewer": "…",`,
    '        "findings": [ { "id", "severity", "path", "line", "end_line", "cause", "claim", "evidence" } ] }',
    'Have the reviewer write it again, then:',
    `   sisaas review record --outcome ${outcome} --findings-file ${arg}`)
  const full = isAbsolute(arg) ? arg : resolvePath(process.cwd(), arg)
  if (!existsSync(full)) bad('no such file')
  const content = bytes ?? readFileSync(full)
  const sha256 = createHash('sha256').update(content).digest('hex')
  let data: Record<string, unknown>
  try { data = JSON.parse(content.toString('utf8').replace(/^\uFEFF/, '')) } catch (e) {
    return bad(`not valid JSON — ${e instanceof Error ? e.message : String(e)}`)
  }
  if (!data || typeof data !== 'object') bad('not a JSON object')
  if (data.contract !== LEDGER_CONTRACT) bad(`"contract" is ${JSON.stringify(data.contract)}, not "${LEDGER_CONTRACT}"`)
  const cand = (data.candidate ?? {}) as { base?: unknown; head?: unknown }
  if (typeof cand.base !== 'string' || typeof cand.head !== 'string') bad('"candidate" must carry "base" and "head" commit shas')
  const lb = rg.resolveCommit(cand.base as string, root)
  const lh = rg.resolveCommit(cand.head as string, root)
  if (!lb || !lh) bad(`candidate ${String(cand.base)}..${String(cand.head)} does not resolve to commits in this repository`)
  if (!Array.isArray(data.findings)) bad('"findings" must be an array (empty when the review found nothing)')
  const findings: LedgerFinding[] = (data.findings as unknown[]).map((raw, i) => {
    const f = (raw ?? {}) as Record<string, unknown>
    const where = `finding #${i + 1}`
    if (typeof f.id !== 'string' || !f.id) bad(`${where}: "id" is required`)
    if (!SEVERITIES.includes(String(f.severity))) bad(`${where}: "severity" must be ${SEVERITIES.join(' | ')}`)
    if (typeof f.path !== 'string' || !f.path) bad(`${where}: "path" is required`)
    if (!CAUSES.includes(String(f.cause))) bad(`${where}: "cause" must be ${CAUSES.join(' | ')}`)
    if (f.corroboration !== undefined && !CORROBORATIONS.includes(String(f.corroboration))) {
      bad(`${where}: "corroboration" must be ${CORROBORATIONS.join(' | ')} when present`)
    }
    let refutation: Refutation | null = null
    if (f.refutation !== undefined) {
      const r = f.refutation as Record<string, unknown> | null
      if (!r || typeof r !== 'object' || Array.isArray(r)) bad(`${where}: "refutation" must be an object { verdict, command, observed }`)
      const rr = r as Record<string, unknown>
      if (!REFUTATIONS.includes(String(rr.verdict))) bad(`${where}: "refutation.verdict" must be ${REFUTATIONS.join(' | ')}`)
      const command = typeof rr.command === 'string' ? rr.command.trim() : ''
      const observed = typeof rr.observed === 'string' ? rr.observed.trim() : ''
      if (rr.verdict !== 'inconclusive' && !command) bad(`${where}: "refutation.command" — the isolated reproducer, as it ran — is required unless the verdict is inconclusive`)
      if (!observed) bad(`${where}: "refutation.observed" — what it returned, or why it could not decide — is required`)
      refutation = { verdict: String(rr.verdict), command, observed }
    }
    if (typeof f.claim !== 'string' || !f.claim.trim()) bad(`${where}: "claim" — one sentence of what is wrong — is required`)
    if (typeof f.evidence !== 'string' || !f.evidence.trim()) bad(`${where}: "evidence" — what shows it — is required`)
    const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : null)
    const line = int(f.line)
    return {
      id: f.id as string, severity: String(f.severity),
      path: (f.path as string).replace(/\\/g, '/').replace(/^\.\//, ''),
      line, end_line: int(f.end_line) ?? line,
      cause: String(f.cause), corroboration: f.corroboration === undefined ? null : String(f.corroboration), refutation,
      claim: (f.claim as string).trim(), evidence: (f.evidence as string).trim(),
    }
  })
  return { arg, base: lb as string, head: lh as string, reviewer: String(data.reviewer ?? ''), sha256, findings }
}

function requireCandidate(led: Ledger, accepted: Array<[string, string]>, outcome: string): void {
  if (accepted.some(([b, h]) => b === led.base && h === led.head)) return
  const [b, h] = accepted[0]
  // Only the ranges this record accepts are offered. Suggesting the ledger's own range sent the
  // leader into the boundary refusal when that range started after review_boundary (2026-10-06,
  // a re-check ledger that read only the second commit of a correction).
  refuse(`❌ this ledger reviewed a different candidate (${short(led.base)}..${short(led.head)})`,
    `This record is ${short(b)}..${short(h)}. A ledger is evidence about the bytes it read; findings about`,
    'another range say nothing about this one. Have the reviewer write a ledger whose candidate is one of:',
    ...accepted.map(([ab, ah]) => `   ${ab}..${ah}`),
    `then:   sisaas review record --outcome ${outcome} --base ${b} --head ${h} --findings-file ${led.arg}`)
}

/**
 * Causality, verified the way gentle-ai does it: a claim that the candidate `introduced` or
 * `worsened` something must point inside an ADDED hunk of the candidate; `activated` must point
 * at a line that exists at head. A claim that fails is downgraded to `unknown` — which still
 * BLOCKS when severe, because only `pre-existing` is excused: an unverifiable claim does not get
 * to dismiss itself.
 */
function verifyLedger(root: string, led: Ledger, ctx: VerifyContext): Verification {
  const added = rg.diffAddedLines(led.base, led.head, root)
  const changed = new Set(rg.diffEntries(led.base, led.head, root).map(e => e.path))
  const all: Verified[] = led.findings.map(f => {
    let cause = f.cause
    let downgraded = false
    let why: string | undefined
    const file = added.get(f.path)
    const touchesAdded = f.line !== null && !!file &&
      file.hunks.some(([s, e]) => (f.line as number) <= e && (f.end_line ?? f.line as number) >= s)
    if (cause === 'introduced' || cause === 'worsened') {
      const lo = f.line, hi = f.end_line
      const inside = changed.has(f.path) && lo !== null && hi !== null && hi >= lo && !!file &&
        file.hunks.some(([s, e]) => lo >= s && hi <= e)
      if (!inside) { cause = 'unknown'; downgraded = true; why = 'is not inside an added hunk of the candidate' }
    } else if (cause === 'activated') {
      const buf = f.line === null ? null : rg.blobAt(led.head, f.path, root)
      const text = buf?.toString('utf8') ?? ''
      const count = text === '' ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
      if (buf === null || f.line === null || count < f.line) { cause = 'unknown'; downgraded = true; why = 'does not exist at head' }
    } else if (cause === 'pre-existing') {
      // Verified the other way round (R1-06, 2026-10-05): "pre-existing" is the one cause that
      // EXCUSES a finding, and it was taken on the ledger's word — a blocker on a file born in this
      // candidate, filed as pre-existing, approved a high slice as a follow-up. The path must
      // exist at the base and the cited lines must not be added ones; otherwise it is unknown, and
      // unknown blocks.
      if (rg.blobAt(led.base, f.path, root) === null) {
        cause = 'unknown'; downgraded = true; why = 'did not exist at the base — nothing there pre-exists'
      } else if (touchesAdded) {
        cause = 'unknown'; downgraded = true; why = 'cites lines this candidate added'
      }
    }
    // Corroboration is what a MERGED dual review writes; a single reviewer marking its own blocker
    // "suspect" moved it out of the blocking bucket with no second opinion (R1-06). From any other
    // ledger it is ignored — the finding is judged on severity and cause — and counted unverified.
    const claimsFounder = f.corroboration === 'suspect' || f.corroboration === 'contradiction'
    const founder = claimsFounder && led.reviewer === 'merged'
    if (claimsFounder && !founder) { downgraded = true; why = why ?? `claims "${f.corroboration}" but the ledger's reviewer is "${led.reviewer}", not "merged" — corroboration comes from a merged dual review only` }
    const severe = f.severity === 'blocker' || f.severity === 'major'
    let bucket: Verified['bucket'] = founder ? 'founder'
      : severe && cause !== 'pre-existing' ? 'blocking'
      : cause === 'pre-existing' ? 'followup' : 'noted'
    // A refutation (adoption #14) takes a BLOCKING finding out of the way, and is held to the same
    // standard as the claims above: the CLI cannot run the refuter, so it holds what it can see —
    // the ledger was written by the step that ran it (not by the reviewer whose finding it clears),
    // the correction is still unspent (a refuter runs BEFORE it; after, a re-check "refuted away"
    // would close a failed correction without the founder), and the candidate is not passive. A
    // refutation that fails any of these is ignored and counted unverified: the finding blocks.
    // `confirmed` and `inconclusive` are recorded and change nothing.
    if (bucket === 'blocking' && f.refutation?.verdict === 'refuted') {
      const no = !REFUTING_LEDGERS.includes(led.reviewer)
        ? `the ledger's reviewer is "${led.reviewer}" — only the ledger the leader wrote after the refuter ran ("refuted" or "merged") may carry one, never the reviewer's own`
        : ctx.spent ? 'the one correction is spent — the refuter runs before it, never on the re-check'
        : ctx.tier === 'passive' ? 'a passive candidate has no refuter'
        : null
      if (no) { downgraded = true; why = [why, `carries a refutation, not honoured: ${no}`].filter(Boolean).join('; ') }
      else bucket = 'refuted'
    }
    return { f, cause, downgraded, why, bucket }
  })
  return {
    all,
    blocking: all.filter(v => v.bucket === 'blocking'),
    followups: all.filter(v => v.bucket === 'followup').length,
    forFounder: all.filter(v => v.bucket === 'founder').length,
    refuted: all.filter(v => v.bucket === 'refuted').length,
    unverified: all.filter(v => v.downgraded).length,
  }
}

const where = (f: LedgerFinding) =>
  `${f.path}${f.line !== null ? `:${f.line}${f.end_line !== null && f.end_line !== f.line ? `-${f.end_line}` : ''}` : ''}`

function printVerification(v: Verification): void {
  for (const d of v.all.filter(x => x.downgraded)) {
    console.log(chalk.yellow(`   ↓ ${d.f.id} claimed ${d.f.cause}${d.cause !== d.f.cause ? ` → ${d.cause}` : ''}: ${where(d.f)} ${d.why ?? 'could not be verified'}`))
  }
  if (v.followups) console.log(chalk.gray(`   ${v.followups} pre-existing finding(s) → follow-ups, recorded, not blocking this candidate`))
  if (v.refuted) console.log(chalk.gray(`   ${v.refuted} finding(s) refuted by the refuter → informational: recorded with the reproducer, no longer blocking`))
  if (v.forFounder) console.log(chalk.gray(`   ${v.forFounder} suspect/contradicted finding(s) → for the founder, never auto-fixed`))
}

// ── record ──────────────────────────────────────────────────────────────────────────────────

const OUTCOMES: ReviewOutcome[] = ['passive', 'findings', 'approved', 'escalated', 'declined', 'baseline']

function ledgerFields(v: Verification | null, led: Ledger | null): Partial<ReviewRecord> {
  if (!v || !led) return {}
  return { findings: v.blocking.length, followups: v.followups, for_founder: v.forFounder,
    ...(v.refuted ? { refuted: v.refuted } : {}), unverified: v.unverified,
    ledger: led.arg.replace(/\\/g, '/'), ledger_sha256: led.sha256 }
}

/**
 * B2: every recorded ledger, re-hashed. A ledger that is gone, or whose bytes changed after the
 * record, is evidence that no longer says what the record says it said.
 */
export function ledgerProblems(state: SiSaaSState): Array<{ range: string; ledger: string; problem: string }> {
  const out: Array<{ range: string; ledger: string; problem: string }> = []
  for (const r of state.review_log) {
    if (!r.ledger || !r.ledger_sha256) continue
    const full = isAbsolute(r.ledger) ? r.ledger : resolvePath(process.cwd(), r.ledger)
    const range = `${short(r.base)}..${short(r.head)}`
    if (!existsSync(full)) { out.push({ range, ledger: r.ledger, problem: 'is missing' }); continue }
    const now = createHash('sha256').update(readFileSync(full)).digest('hex')
    if (now !== r.ledger_sha256) out.push({ range, ledger: r.ledger, problem: 'changed after it was recorded' })
  }
  return out
}

/**
 * B3: review_log mirrored, append-only, to `.sisaas/review-log.jsonl` — gitignored by `init`, so a
 * checkout that rolls state.json back (state.json is committed; the mirror is not) cannot roll back
 * the record of what was reviewed. Next to state.json, whatever the layout.
 */
const mirrorPath = () => join(dirname(statePath()), 'review-log.jsonl')

function appendMirror(record: ReviewRecord): void {
  try { appendFileSync(mirrorPath(), JSON.stringify(record) + '\n', 'utf-8') } catch { /* the state write is the record */ }
}

export function readMirror(): ReviewRecord[] {
  const p = mirrorPath()
  if (!existsSync(p)) return []
  const out: ReviewRecord[] = []
  for (const l of readFileSync(p, 'utf-8').split('\n')) {
    if (!l.trim()) continue
    try { out.push(JSON.parse(l) as ReviewRecord) } catch { /* a torn line is skipped, never trusted */ }
  }
  return out
}

/** Mirror entries state.json no longer has — what a rolled-back checkout lost. */
export function mirrorOnly(state: SiSaaSState): ReviewRecord[] {
  const key = (r: ReviewRecord) => `${r.recorded_at}|${r.base}|${r.head}|${r.outcome}`
  const have = new Set(state.review_log.map(key))
  return readMirror().filter(r => !have.has(key(r)))
}


reviewCommand
  .command('record')
  .description('Record what happened to a candidate: passive | findings | approved | escalated | declined | baseline')
  .requiredOption('--outcome <outcome>', OUTCOMES.join(' | '))
  .option('--base <ref>', 'Default as in assess; with a slice open, the slice\'s base')
  .option('--head <ref>', 'Default: HEAD (baseline: required — the commit the build started from)')
  .option('--findings-file <path>', `The reviewer's ${LEDGER_CONTRACT} ledger — required for findings and approved ("findings": [] when the review found nothing)`)
  .option('--note <text>', 'escalated: names the asks that carry the remaining findings, as ask:<id>')
  .option('--reason <text>', 'declined: why the founder declined a due review; baseline: why the build starts there (10+ characters)')
  .action((opts: { outcome: string; base?: string; head?: string; findingsFile?: string; note?: string; reason?: string }) => {
    gitFailureToRefusal(() => guarded(() => {
      const outcome = opts.outcome as ReviewOutcome
      if (!OUTCOMES.includes(outcome)) {
        refuse(`❌ --outcome ${opts.outcome} is not an outcome.`, `Valid: ${OUTCOMES.join(' | ')}`,
          '   sisaas review record --outcome approved --findings-file <ledger.json>')
      }
      const state = readState()
      const root = repoRoot()
      const cmd = `sisaas review record --outcome ${outcome}`
      const open = state.review_open
      const reason = (opts.reason ?? '').trim()
      const stamp = { recorded_at: new Date().toISOString(), recorded_by: identity() }

      // ── baseline: where measuring starts, recorded ONCE (R2-07) ──────────────────────────
      //
      // "Pass --base once" was advice nothing remembered: after a first medium slice that was not
      // due, the next plain `assess` refused "No base" again. The baseline sets the boundary only
      // when none exists — afterwards the boundary moves only by closing slices, or a baseline
      // would be a way to skip unreviewed work by declaring it the starting point.
      if (outcome === 'baseline') {
        const form = '   sisaas review record --outcome baseline --head <commit> --reason "<why the build starts there>"'
        if (!opts.head) {
          refuse('❌ --outcome baseline needs --head <commit>: the commit the build started from, named — never defaulted to HEAD.', form)
        }
        if (reason.length < 10) refuse('❌ --outcome baseline needs --reason (10+ characters): why the build starts at that commit.', form)
        if (state.review_boundary || open) {
          refuse(`❌ the baseline is set once; the boundary moves only by closing slices (review_boundary ${state.review_boundary ? short(state.review_boundary) : 'unset'}${open ? `, slice ${short(open.base)}..${short(open.head)} open` : ''}).`,
            'See where it is and what is open:', '   sisaas review status',
            'and assess what came after it:', '   sisaas review assess')
        }
        const h = resolveHead(root, opts.head, cmd)
        state.review_log = [...state.review_log, { base: h, head: h, outcome, corrections: 0, reason, ...stamp }]
        state.review_boundary = h
        writeState(state)
        appendMirror(state.review_log[state.review_log.length - 1])
        console.log('')
        console.log(chalk.green(`✅ Baseline · review_boundary → ${short(h)} — every assessment starts here until a slice closes.`))
        console.log(chalk.gray(`   reason: ${reason}`))
        console.log('')
        return
      }

      // Base and head FIRST, so every refusal below can print the concrete range (R2-02).
      const headGiven = !!opts.head
      let head = resolveHead(root, opts.head, cmd)
      const b = resolveBase(root, head, opts.base, state, true, cmd)
      const base = b.base
      requireAncestor(root, base, head, b.from, cmd)

      // ── A record never jumps the boundary past unreviewed commits, nor reopens a closed range ──
      //
      // R1-05 (2026-10-05): after a slice was corrected and approved (1/1), recording its ORIGINAL
      // findings ledger with its own --base/--head opened it again as "Correction 1 of 1" — a
      // second round on a spent candidate. A head the boundary already reached is closed for good.
      const anchor = state.review_boundary ?? state.transition_sha
      if (state.review_boundary && rg.isAncestor(head, state.review_boundary, root)) {
        refuse(`❌ ${short(base)}..${short(head)} is already closed — review_boundary ${short(state.review_boundary)} is at or past its head, and a closed range is never reopened.`,
          'What is open for review is what came after the boundary:',
          '   sisaas review assess')
      }
      // R1-03: every closing record sets review_boundary = head, so a NARROW --base — one past the
      // boundary — closed everything before it unseen: an auth+eval commit, then a doc commit, and
      // `--outcome passive --base HEAD~1` recorded the doc as passive and jumped the boundary past
      // the auth work. From the boundary (or the crossing) on, a record covers from it.
      if (opts.base && anchor && base !== anchor && rg.isAncestor(anchor, base, root)) {
        const from = state.review_boundary ? 'review_boundary' : 'transition_sha'
        refuse(`❌ --base ${short(base)} starts after ${from} ${short(anchor)} — the commits between them were never reviewed, and this record would move the boundary past them.`,
          'A record covers from the boundary. See what that range is, then record it:',
          `   sisaas review assess --base ${anchor} --head ${head}`,
          `   ${cmd} --base ${anchor} --head ${head}`)
      }

      // An escalation or a decline closes the open slice. Given no --head, it closes at HEAD only
      // when what follows the slice is a correction; if it is new work, at the slice's own head —
      // closing at HEAD swallowed that work: the boundary jumped past it and neither `review
      // status` nor `assess` showed it again (R2-01, measured 2026-10-05).
      let swallowGuard: string[] = []
      if (open && (outcome === 'escalated' || outcome === 'declined') && !headGiven && base === open.base) {
        const safe = safeEscalationHead(root, open, head)
        if (safe.head !== head) { head = safe.head; swallowGuard = safe.problems }
      }
      const escHead = open ? safeEscalationHead(root, open, head).head : head

      // ── findings while a slice is open (R2-03) ─────────────────────────────────────────────
      if (outcome === 'findings' && open) {
        if (opts.findingsFile) {
          const l = loadLedger(root, opts.findingsFile, outcome)
          if (l.base === open.base && l.head === open.head) {
            const v0 = verifyLedger(root, l, { tier: open.tier, spent: false })
            const ids = v0.blocking.map(x => x.f.id).sort()
            const same = open.finding_ids
              ? ids.length === open.finding_ids.length && ids.every((id, i) => id === [...open.finding_ids!].sort()[i])
              : v0.blocking.length === open.findings
            if (same) {
              // The same findings, recorded again: nothing to do, and nothing to refuse — saying
              // "spent" here was false (status reads 0/1) and its way out escalated a correction
              // nobody had attempted.
              console.log('')
              console.log(chalk.yellow(`ℹ slice ${short(open.base)}..${short(open.head)} is already open with these findings — nothing recorded.`))
              console.log(chalk.white('   Make the correction, commit, have the reviewer re-check only the fix, then:'))
              console.log(chalk.cyan(`   sisaas review record --outcome approved --findings-file <re-check ledger.json> --base ${open.base}`))
              console.log('')
              return
            }
          }
        }
        if (head === open.head) {
          refuse(`❌ slice ${short(open.base)}..${short(open.head)} is open and its ONE correction is pending — not spent: nothing has been committed after it.`,
            'Make the correction, commit it, have the reviewer re-check only the fix, then:',
            `   sisaas review record --outcome approved --findings-file <re-check ledger.json> --base ${open.base}`,
            'or carry its findings to the founder now:', ...askWayOut(open.base, open.head))
        }
        refuse(`⛔ the one correction for slice ${short(open.base)}..${short(open.head)} is spent. A second round is not allowed.`,
          ...askWayOut(open.base, escHead))
      }
      if (outcome === 'passive' && open) {
        refuse(`❌ slice ${short(open.base)}..${short(open.head)} is open with ${open.findings} blocking finding(s) — a passive record cannot close it.`,
          'Close its ONE correction:', `   sisaas review record --outcome approved --findings-file <re-check ledger.json> --base ${open.base} --head ${head}`,
          'or carry what remains to the founder:', ...askWayOut(open.base, escHead))
      }
      if (outcome === 'findings' && !opts.findingsFile) {
        refuse('❌ --outcome findings needs the reviewer\'s ledger — evidence, not a count.',
          `The ledger (${LEDGER_CONTRACT}) is what lets each finding's causality be checked against the diff.`,
          `   sisaas review record --outcome findings --findings-file <ledger.json> --base ${base} --head ${head}`)
      }
      let note = ''
      if (outcome === 'escalated') {
        note = (opts.note ?? '').trim()
        const ids = [...note.matchAll(/\bask:([A-Za-z0-9_-]+)/g)].map(m => m[1])
        if (ids.length === 0) {
          refuse('❌ --outcome escalated needs --note naming the questions that carry the remaining findings, as ask:<id>.',
            'An escalation the founder cannot find in the registry is a finding dropped, not escalated.', ...askWayOut(base, head))
        }
        const known = questionIds()
        const missing = ids.filter(id => !known.has(id))
        if (missing.length) {
          refuse(`❌ --note names ${missing.map(m => `ask:${m}`).join(' ')} — not in .sisaas/open-questions.json.`, ...askWayOut(base, head))
        }
      }
      if (outcome === 'declined' && reason.length < 10) {
        refuse('❌ --outcome declined needs --reason: why the founder declined a due review, in at least 10 characters.',
          'Only the founder declines. The CLI cannot tell who runs it, so the reason is the record.',
          `   sisaas review record --outcome declined --reason "<why>" --base ${base} --head ${head}`)
      }

      const uncommitted = uncommittedCount(root)
      let led: Ledger | null = null
      let v: Verification | null = null
      let record: ReviewRecord
      let closesSlice = false

      if (outcome === 'passive') {
        const a = computeAssessment(root, base, head, state, null)!
        if (a.tier !== 'passive') {
          refuse(`❌ ${short(base)}..${short(head)} is not passive (tier: ${a.tier}) — a passive record needs every authored path proven passive by its bytes.`,
            ...a.reasons.slice(0, 6).map(r => `   · ${r.code}${r.path ? ` ${r.path}` : ''} — ${r.detail}`),
            'See the whole assessment, and record the review it calls for:',
            `   sisaas review assess --base ${base} --head ${head}`)
        }
        record = { base, head, tier: 'passive', outcome, corrections: 0, ...stamp }
      } else if (outcome === 'findings') {
        const a = computeAssessment(root, base, head, state, null)!
        led = loadLedger(root, opts.findingsFile as string, outcome)
        requireCandidate(led, [[base, head]], outcome)
        v = verifyLedger(root, led, { tier: a.tier, spent: false })
        if (v.blocking.length === 0) {
          printVerification(v)
          refuse(`❌ no candidate-caused blocking finding in ${led.arg} (${v.followups} pre-existing → follow-ups, ${v.refuted} refuted, ${v.forFounder} for the founder).`,
            'Nothing in it blocks this candidate, so there is nothing to correct.',
            `Record \`sisaas review record --outcome approved --findings-file ${led.arg} --base ${base} --head ${head}\`.`)
        }
        const budget = Math.max(2, Math.min(200, Math.ceil(a.changed_lines / 2)))
        state.review_open = {
          base, head, tier: a.tier, findings: v.blocking.length, corrections: 0, budget_lines: budget,
          opened_at: stamp.recorded_at, finding_ids: v.blocking.map(x => x.f.id),
        }
        record = { base, head, tier: a.tier, outcome, ...ledgerFields(v, led), corrections: 0, budget_lines: budget, ...stamp }
      } else if (outcome === 'approved') {
        // ── `approved` claims a review ran; the ledger is the evidence that it did ──────────
        //
        // `--findings-file` was optional here until the 2026-10-04 amendment, so a leader could
        // record approval of a due — even HIGH — slice with no reviewer ever having run: the one
        // shape this subsystem exists to make impossible, left open at its very last step. A review
        // that finds nothing still writes a ledger (`"findings": []`), and its candidate must be
        // this one. A PASSIVE candidate needs no reviewer at all and closes as `passive`, re-derived
        // from its bytes; accepting `approved` there with nothing to show would put two meanings —
        // "a reviewer looked" and "nobody needed to" — under one word in the log, so it is refused
        // too, naming both forms.
        const ledgerForm = (rb: string, rh: string, cb: string, ch: string) => [
          `   sisaas review record --outcome approved --findings-file <ledger.json> --base ${rb} --head ${rh}`,
          `   (an approving review still writes one: { "contract": "${LEDGER_CONTRACT}", "candidate": { "base": "${cb}", "head": "${ch}" }, "findings": [] })`,
        ]
        const approvalLedger = (accepted: Array<[string, string]>, ctx: VerifyContext): { led: Ledger; v: Verification } => {
          const l = loadLedger(root, opts.findingsFile as string, outcome)
          requireCandidate(l, accepted, outcome)
          const checked = verifyLedger(root, l, ctx)
          if (checked.blocking.length > 0) {
            printVerification(checked)
            if (open) {
              refuse(`⛔ the re-check still carries ${checked.blocking.length} blocking finding(s), and the one correction for slice ${short(open.base)}..${short(open.head)} is spent.`,
                ...askWayOut(open.base, escHead))
            }
            refuse(`❌ ${l.arg} carries ${checked.blocking.length} candidate-caused blocking finding(s) — that is not an approval.`,
              'Open the slice and its ONE correction:',
              `   sisaas review record --outcome findings --findings-file ${l.arg} --base ${base} --head ${head}`)
          }
          return { led: l, v: checked }
        }
        if (open) {
          // ── Closing the ONE correction: it must be a correction, not new work ────────────
          const verdict = correctionVerdict(root, open, head)
          if (verdict.empty) {
            refuse(`❌ nothing was committed since slice ${short(open.base)}..${short(open.head)} opened — the correction IS the commit that fixes its findings.`,
              'Commit the fix, have the reviewer re-check only it, then:',
              `   sisaas review record --outcome approved --findings-file <re-check ledger.json> --base ${open.base}`,
              'or carry the findings to the founder:', ...askWayOut(open.base, open.head))
          }
          if (verdict.problems.length) {
            // Named AT the slice's own head: the escalation closes the slice and leaves the new
            // work outside it, still due (R2-01).
            refuse(`❌ this is new work, not a correction (${verdict.problems.join(' | ')}).`,
              'Close the slice AT ITS OWN HEAD — the new work stays outside it — carrying its findings to the founder:',
              ...askWayOut(open.base, open.head),
              'then assess the new work on its own:',
              `   sisaas review assess --base ${open.head}`)
          }
          // Asked AFTER the correction's shape: if it is new work, no ledger would make it a correction.
          if (!opts.findingsFile) {
            refuse(`❌ closing the correction of slice ${short(open.base)}..${short(open.head)} needs the reviewer's re-check ledger — evidence the fix was looked at, not a promise that it was.`,
              `The re-check reads the fix alone (candidate ${short(open.head)}..${short(head)}) or the whole slice (${short(open.base)}..${short(head)}):`,
              ...ledgerForm(open.base, head, open.head, head),
              'or carry the findings to the founder:', ...askWayOut(open.base, head))
          }
          const whole = computeAssessment(root, open.base, head, state, null)!
          // The correction is being closed: it is spent, and no refutation can clear what it left.
          ;({ led, v } = approvalLedger([[open.base, head], [open.head, head]], { tier: whole.computed, spent: true }))
          record = { base: open.base, head, tier: whole.computed, outcome, ...ledgerFields(v, led), corrections: 1,
            budget_lines: open.budget_lines, ...stamp }
          closesSlice = true
        } else {
          const a = computeAssessment(root, base, head, state, null)!
          if (!opts.findingsFile) {
            if (a.computed === 'passive') {
              refuse(`❌ ${short(base)}..${short(head)} is passive — it closes as \`passive\`, which needs no reviewer. \`approved\` claims a review ran, and needs that review's ledger.`,
                `   sisaas review record --outcome passive --base ${base} --head ${head}`,
                'or, if a reviewer did read it, record what the reviewer wrote:',
                ...ledgerForm(base, head, base, head))
            }
            refuse(`❌ --outcome approved needs the reviewer's ledger — ${short(base)}..${short(head)} is ${a.computed}, and an approval nobody can show was reviewed is not one.`,
              ...ledgerForm(base, head, base, head))
          }
          ;({ led, v } = approvalLedger([[base, head]], { tier: a.computed, spent: false }))
          record = { base, head, tier: a.computed, outcome, ...ledgerFields(v, led), corrections: 0, ...stamp }
        }
      } else {
        // escalated | declined — both close whatever is open, and both are recorded honestly.
        const a = computeAssessment(root, base, head, state, null)!
        // A correction was consumed if anything was committed after the slice opened.
        const used = open && open.base === base && head !== open.head ? 1 : 0
        record = {
          base, head, tier: a.computed, outcome, corrections: used,
          ...(open ? { budget_lines: open.budget_lines } : {}),
          ...(outcome === 'escalated' ? { note } : { reason }),
          ...stamp,
        }
        closesSlice = !!open
      }

      state.review_log = [...state.review_log, record]
      if (outcome !== 'findings') {
        state.review_boundary = head
        if (closesSlice || outcome === 'escalated' || outcome === 'declined') state.review_open = null
      }
      writeState(state)
      appendMirror(record)

      // ── What was recorded ────────────────────────────────────────────────────────────────
      console.log('')
      if (outcome === 'findings') {
        const o = state.review_open!
        console.log(chalk.yellow(`⚑ Slice ${short(o.base)}..${short(o.head)} opened — ${o.findings} blocking finding(s):`))
        for (const x of v!.blocking) console.log(`   ${chalk.bold(x.f.id)}  ${where(x.f)}  ${x.f.claim}`)
        printVerification(v!)
        console.log('')
        console.log(chalk.white('Correction 1 of 1: fix ONLY these findings, commit, have the reviewer re-check only the fix,'))
        console.log(chalk.white('then `sisaas review record --outcome approved --findings-file <re-check ledger.json>` (or `escalated`).'))
        console.log(chalk.gray(`   Budget: ${o.budget_lines} line(s). A correction larger than that, or one that adds a high-risk`))
        console.log(chalk.gray('   path, is new work — and a second findings round on this slice is refused.'))
      } else {
        const label = { passive: 'Recorded passive', approved: 'Approved', escalated: 'Escalated to the founder', declined: 'Declined by the founder' }[outcome]
        console.log(chalk.green(`✅ ${label} · ${short(record.base)}..${short(record.head)} · ${record.tier}`))
        if (closesSlice && outcome === 'approved') console.log(chalk.gray('   The slice\'s ONE correction is used and accepted — corrections 1/1.'))
        if (v) printVerification(v)
        if (outcome === 'escalated') console.log(chalk.gray(`   carried by: ${note}`))
        if (outcome === 'declined') console.log(chalk.gray(`   reason: ${reason}`))
        if (swallowGuard.length) {
          console.log(chalk.yellow(`   Closed at the slice's own head ${short(head)}: what follows it is not a correction (${swallowGuard.join(' | ')}),`))
          console.log(chalk.yellow('   so it was NOT closed with this slice. It is still unreviewed — assess it on its own:'))
          console.log(chalk.cyan(`   sisaas review assess --base ${head}`))
        }
        console.log(chalk.gray(`   review_boundary → ${short(head)} — the next assessment starts here.`))
      }
      if (uncommitted > 0) {
        console.log(chalk.yellow(`   ⚠ ${uncommitted} uncommitted file(s) are not part of the candidate — commit first to include them`))
      }
      console.log('')
    }))
  })

// Counts alone hid follow-ups and founder decisions. Project only the exact recorded bytes,
// then reuse the same validation/classification as record; never read the unauthenticated mirror.
interface FindingGroup { items: Array<LedgerFinding & { cause: string }>; omitted: number }
type NonBlockingDetail = { base: string; head: string; ledger: string; ledger_sha256: string } & (
  | { error: string }
  | { candidate: { base: string; head: string }; followups: FindingGroup; for_founder: FindingGroup; refuted: FindingGroup })

function nonBlockingDetails(root: string | null, records: ReviewRecord[]): NonBlockingDetail[] {
  if (!root) return []
  const clip = (text: string) => text.length > 500 ? `${text.slice(0, 500)}… [truncated; see ledger]` : text
  return records.flatMap((r): NonBlockingDetail[] => {
    if (!r.ledger || !r.ledger_sha256) return []
    const full = isAbsolute(r.ledger) ? r.ledger : resolvePath(process.cwd(), r.ledger)
    if (!existsSync(full)) return []
    const bytes = readFileSync(full)
    if (createHash('sha256').update(bytes).digest('hex') !== r.ledger_sha256) return []
    // `status` is a read: a ledger that no longer verifies (its commits gone after a rebase, git
    // failing) must not turn the whole status into a refusal. Say which one, and keep reporting.
    let led: Ledger, verified: Verification
    try {
      led = loadLedger(root, r.ledger, r.outcome, bytes)
      verified = verifyLedger(root, led, { tier: r.tier ?? null, spent: (r.corrections ?? 0) > 0 })
    } catch (e) {
      return [{ base: r.base, head: r.head, ledger: r.ledger, ledger_sha256: r.ledger_sha256,
        error: e instanceof Error ? e.message : String(e) }]
    }
    const bucket = (name: Verified['bucket']) => {
      const findings = verified.all.filter(v => v.bucket === name)
      return {
        items: findings.slice(0, 5).map(v => ({ ...v.f, cause: v.cause,
          id: clip(v.f.id), path: clip(v.f.path), claim: clip(v.f.claim), evidence: clip(v.f.evidence),
          refutation: v.f.refutation ? { ...v.f.refutation, command: clip(v.f.refutation.command), observed: clip(v.f.refutation.observed) } : null })),
        omitted: Math.max(0, findings.length - 5),
      }
    }
    return [{ base: r.base, head: r.head, ledger: r.ledger, ledger_sha256: r.ledger_sha256,
      candidate: { base: led.base, head: led.head }, followups: bucket('followup'), for_founder: bucket('founder'), refuted: bucket('refuted') }]
  })
}

// ── status ──────────────────────────────────────────────────────────────────────────────────

reviewCommand
  .command('status')
  .description('Where the boundary is, the open slice, the last records, and boundary..HEAD assessed')
  .option('--json', 'Print { boundary, open, recent, current, non_blocking }')
  .action((opts: { json?: boolean }) => {
    jsonMode = !!opts.json
    gitFailureToRefusal(() => guarded(() => {
      const state = readState()
      const root = rg.toplevel()
      const closing = [...state.review_log].reverse().find(r => r.head === state.review_boundary && (CLOSING.includes(r.outcome) || r.outcome === 'baseline'))
      const boundary = state.review_boundary
        ? { sha: state.review_boundary, date: closing?.recorded_at ?? (root ? rg.commitDate(state.review_boundary, root) : null) }
        : null
      const recent = state.review_log.slice(-5)

      // boundary..HEAD through the one implementation `sisaas status` reads too. No base is a
      // state, not a failure; only an assessment that RAN and failed is reported as an error.
      const since = assessSinceBoundary(state)
      const current: Record<string, unknown> | null = since.current
        ? since.current
        : since.error ? { base: since.error.base, head: since.error.head, error: since.error.message } : null
      const currentNote = since.note
      const ledgers = ledgerProblems(state)
      const lost = mirrorOnly(state)
      const non_blocking = nonBlockingDetails(root, recent)

      if (jsonMode) {
        console.log(JSON.stringify({ boundary, open: state.review_open, recent, current, non_blocking, ledger_problems: ledgers, mirror_only: lost }, null, 2))
        return
      }
      console.log('')
      console.log(chalk.bold('SiSaaS — Review status'))
      console.log(chalk.gray('─'.repeat(64)))
      console.log(boundary
        ? `  boundary    ${short(boundary.sha)} · ${(boundary.date ?? '').slice(0, 10)}${closing ? ` (${closing.outcome})` : ''}`
        : chalk.gray('  boundary    none yet — no slice has closed'))
      const o = state.review_open
      console.log(o
        ? chalk.yellow(`  open slice  ${short(o.base)}..${short(o.head)} · ${o.findings} blocking finding(s) · corrections ${o.corrections}/1 · budget ${o.budget_lines} line(s)`)
        : chalk.gray('  open slice  none'))
      if (recent.length) {
        console.log('  recent')
        for (const r of recent) {
          const extra = [
            r.findings !== undefined ? `findings ${r.findings}` : '',
            r.corrections ? `corrections ${r.corrections}` : '',
            r.note ? r.note : '',
          ].filter(Boolean).join(' · ')
          console.log(chalk.gray(`    ${r.recorded_at.slice(0, 16).replace('T', ' ')}  ${r.outcome.padEnd(9)} ${short(r.base)}..${short(r.head)}  ${r.tier ?? '—'}${extra ? `  ${extra}` : ''}`))
        }
      }
      if (state.review_log.length > recent.length) console.log(chalk.gray('  Older findings: see review_log in state.json and its referenced ledgers.'))
      for (const d of non_blocking) {
        if ('error' in d) {
          console.log(chalk.gray(`  findings    ${short(d.base)}..${short(d.head)} · ${d.ledger}: cannot be shown — ${d.error}`))
          continue
        }
        for (const name of ['followups', 'for_founder', 'refuted'] as const) {
          const group = d[name]
          if (!group.items.length) continue
          console.log(`  ${name}  ${short(d.base)}..${short(d.head)} · ${d.ledger}`)
          for (const f of group.items) {
            console.log(`    ${f.id} [${f.severity}] ${where(f)}: ${f.claim}`)
            console.log(`      ${f.evidence}`)
            if (f.refutation) console.log(`      refuter (${f.refutation.verdict}): ${f.refutation.command || '—'} → ${f.refutation.observed}`)
          }
          if (group.omitted) console.log(chalk.gray(`    ${group.omitted} more — see ${d.ledger}`))
          console.log(chalk.gray('    Preview: first 5 items, text capped at 500 characters; full text in ledger.'))
        }
      }
      if (current && 'error' in current) {
        console.log(chalk.red(`  current     cannot be assessed: ${String(current.error)}`))
      } else if (current) {
        const c = current as { base: string; tier: string; changed_lines: number; review_due: boolean; review_due_reason: string }
        console.log(`  current     ${short(c.base)}..HEAD · ${c.tier} · ${c.changed_lines} authored line(s) · ` +
          `${c.review_due ? chalk.yellow('due') : 'not due'} (${c.review_due_reason})`)
      } else {
        console.log(chalk.gray(`  current     ${currentNote}`))
      }
      for (const l of ledgers) {
        console.log(chalk.red(`  ⚠ ledger    ${l.ledger} (record ${l.range}) ${l.problem} — the record's evidence no longer says what it said`))
      }
      if (lost.length) {
        console.log(chalk.yellow(`  ⚠ ${lost.length} record(s) in .sisaas/review-log.jsonl are missing from state.json — a checkout rolled the state back?`))
        for (const r of lost.slice(-5)) console.log(chalk.yellow(`      ${r.outcome} ${short(r.base)}..${short(r.head)} · ${r.recorded_at.slice(0, 16).replace('T', ' ')}`))
        console.log(chalk.gray('    The mirror is unauthenticated (gitignored, any process can append to it): it signals a'))
        console.log(chalk.gray('    possible rollback and closes nothing. To restore a lost review, re-run'))
        console.log(chalk.gray('    sisaas review record --outcome approved --findings-file <its ledger> --base <base> --head <head>'))
      }
      console.log('')
      console.log(chalk.cyan('  sisaas review assess') + chalk.gray('  — the full assessment and the next command'))
      console.log('')
    }))
  })
