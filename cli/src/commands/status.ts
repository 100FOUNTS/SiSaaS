import { describeGuardMode, readGuardMode } from '../lib/guard-mode'
import { recoverUpgrade } from '../lib/upgrade-journal'
import {
         Command } from 'commander'
import chalk from 'chalk'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join, relative, resolve, sep } from 'path'
import { readState, PHASE_LABELS, SiSaaSState, isPhaseId, PhaseId, PHASE_ORDER,
         TRANSITION_GATE, isGateApproval, viabilityScoreAge, founderQuestions, FounderQuestion,
         gateLedger, harnessVersions, VIABILITY_THRESHOLD, latestStoryReceipts } from '../lib/state'
import { costReport, ratioLabel } from '../lib/cost'
import { profileLabel } from '../lib/profile'
import { progressDir } from '../lib/layout'
import { headCommit } from '../lib/review-git'
import { readDelegations, readGuardBlocks } from '../lib/activity-log'
import {
  deriveStatus, gateAtHand, humanSigned,
  StatusFacts, StatusDecision, StoryFacts, ReviewFacts, GateFacts, FounderAsk, Harness, PublicState,
} from '../lib/next-step'
import { gateReadiness } from './gate'
import { readFeatureList } from './story'
import { outstandingWork, unpositionedQuestions } from './ask'
import { assessSinceBoundary, openSliceNewWork, ledgerProblems } from './review'

// ── The facts `deriveStatus` decides on ────────────────────────────────────────────────────────
//
// Gathered here, through the functions the commands that ACT on each fact use — `gateReadiness`
// (gate approve's refusals, asked without signing), `assessSinceBoundary` (review assess on
// boundary..HEAD), the ask registry's own readers — so lib/next-step.ts decides and nothing here
// re-derives. Status never exits on a fact it cannot read: an unreadable one is reported as not
// ready, which is the direction that costs time rather than verification.

const short = (sha: string) => sha.slice(0, 7)
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const relToCwd = (p: string) => relative(process.cwd(), p).split(sep).join('/')

/**
 * `specs/feature_list.json`, counted — or null when it is absent or unparseable. Never exits:
 * `status` reads every project and shares the feature list reader with `story list`.
 */
type Diagnosis = { id: string; cause: string; evidence: string }
function storyFacts(cwd = process.cwd()): (StoryFacts & { noted: number; diagnoses: Diagnosis[]; doneStories: Array<{ id: string; base: string | null }> }) | null {
  let list
  try { list = readFeatureList(cwd)?.stories }
  catch { return null }
  if (!list) return null

  const byStatus: Record<string, number> = {}
  const diagnoses: Diagnosis[] = []
  const blockedStories: StoryFacts['blockedStories'] = []
  let done = 0, deferred = 0, inProgress = 0, noted = 0, statusBlocked = 0
  const doneStories: Array<{ id: string; base: string | null }> = []
  for (const s of list as Array<Record<string, unknown> | null>) {
    const st = typeof s?.status === 'string' ? s.status : 'unknown'
    if ((st === 'partial' || st === 'blocked' || s?.blocked_note) && typeof s?.outcome_cause === 'string') {
      diagnoses.push({ id: String(s.id ?? s.story_id ?? '?'), cause: s.outcome_cause,
        evidence: typeof s.outcome_evidence === 'string' ? s.outcome_evidence : '' })
    }
    byStatus[st] = (byStatus[st] ?? 0) + 1
    if (st === 'done') {
      done++
      if (typeof s?.id === 'string') doneStories.push({ id: s.id, base: typeof s.base_sha === 'string' && s.base_sha ? s.base_sha : null })
    }
    else if (st === 'deferred') deferred++
    else if (st === 'blocked' && s) {
      statusBlocked++
      const note = s.blocked_note ?? s.outcome_evidence
      blockedStories.push({ id: String(s.id ?? s.story_id ?? '?'),
        note: typeof note === 'string' ? note.replace(/\s+/g, ' ').trim() : '' })
    }
    else if (st === 'in_progress') {
      inProgress++
      // `blocked_note` is how a wall no agent can climb is recorded (story.ts `list`); build-first's
      // CLOSE leaves a story with an unfixed finding in_progress "with the reason".
      if (typeof s?.blocked_note === 'string' && s.blocked_note.trim()) noted++
    }
  }
  const blocked = noted + statusBlocked
  return { total: list.length, done, deferred, inProgress, blocked, blockedStories, noted,
    open: list.length - done - deferred - blocked, byStatus, doneStories, diagnoses }
}

/** The latest rejection or correction that sent `key` back, for the line that says so. */
function sentBackFor(state: SiSaaSState, key: string): { date: string; what: string } | null {
  const hits = (state.correction_log ?? []).filter(c =>
    c.category === 'gate-rejection'
      ? String(c.pattern) === key
      : !c.immaterial && (c.phase === key || (c.updates_required ?? []).includes(key as PhaseId)))
  if (hits.length === 0) return null
  const last = hits.reduce((a, b) => (String(b.date) > String(a.date) ? b : a))
  return { date: String(last.date).slice(0, 10), what: String(last.what ?? '') }
}

interface Gathered {
  harness: Harness
  decision: StatusDecision
  guards: Pick<ReturnType<typeof readGuardBlocks>, 'recent' | 'unacknowledged'>
  stories: (StoryFacts & { noted: number; diagnoses: Diagnosis[]; doneStories?: unknown }) | null
  /** What `--json` prints as `review`, and what the Review section shows. Null with no review history. */
  review: { boundary: string | null; open: SiSaaSState['review_open']; current: ReviewFacts['current'];
            error: string | null; note: string | null;
            ledger_problems: Array<{ range: string; ledger: string; problem: string }> } | null
}

function gather(state: SiSaaSState): Gathered {
  const at = gateAtHand(state.gates)
  // Signing viability advances current_phase to implementation before the crossing is signed.
  const harness: Harness = at.key !== TRANSITION_GATE &&
    PHASE_ORDER.indexOf(state.current_phase) >= PHASE_ORDER.indexOf('implementation') ? 'build' : 'strategy'
  const { byHook, ...guards } = readGuardBlocks(process.cwd())
  const buildFirst = state.build_shape === 'build-first'
  const human = at.complete || humanSigned(at.key, state.gate_mode, state.build_shape)

  let gate: GateFacts = { ready: false, missing: [], work: [] }
  if (!at.complete) {
    try { gate = gateReadiness(state, at.key, !human) } catch (e) {
      gate = { ready: false, missing: [`readiness could not be evaluated: ${errText(e)}`], work: [] }
    }
  }

  const stories = storyFacts()
  // B4c: per story, a done story's record is its latest receipt — approved, or it is not reviewed.
  if (stories && at.key === 'implementation' && !buildFirst) {
    const latest = latestStoryReceipts(state.receipts)
    stories.unsealed = stories.doneStories.filter(d => latest.get(d.id)?.status !== 'approved')
  }
  if (at.key === 'implementation') {
    // `implementation` declares no output documents — its outputs are the stories. Per story the
    // gate is ready when every MVP story is done; build-first's own condition is CLOSE, which
    // deriveStatus reads from the counts. An open review slice holds it in either shape.
    const extra: string[] = []
    if (!buildFirst) {
      if (stories === null) extra.push('no readable specs/feature_list.json — no story to close')
      else if (stories.done < stories.total - stories.deferred) {
        extra.push(`${stories.total - stories.deferred - stories.done} of ${stories.total - stories.deferred} stories not done`)
      }
      if (stories?.unsealed?.length) {
        extra.push(`${stories.unsealed.length} done stor${stories.unsealed.length === 1 ? 'y has' : 'ies have'} no approved receipt: ${stories.unsealed.map(u => u.id).join(', ')}`)
      }
    }
    if (state.review_open) {
      extra.push(`review slice ${short(state.review_open.base)}..${short(state.review_open.head)} is open — its correction is pending`)
    }
    if (extra.length) gate = { ready: false, missing: [...extra, ...gate.missing], work: gate.work }
  }

  // Escalated review slices name their asks in the record's note; say which, where they surface.
  const escalated = new Map<string, string>()
  for (const r of state.review_log ?? []) {
    if (r.outcome !== 'escalated') continue
    for (const m of (r.note ?? '').matchAll(/\bask:([A-Za-z0-9_-]+)/g)) escalated.set(m[1], `${short(r.base)}..${short(r.head)}`)
  }
  const founderAsks: FounderAsk[] = unpositionedQuestions().map(q => ({
    id: q.id, question: q.question,
    ...(q.blocks ? { blocks: q.blocks } : {}),
    ...(escalated.has(q.id) ? { escalatedFrom: escalated.get(q.id) } : {}),
  }))

  // Review: the recorded boundary and open slice whenever the project has any review history;
  // boundary..HEAD ASSESSED only for build-first implementation. Per story the receipt is the
  // record and `review record` never moves the boundary (ss-leader STEP 6), so boundary..HEAD
  // there would be everything since the crossing — permanently "due", and permanently wrong.
  const history = state.review_boundary !== null || state.review_open !== null || (state.review_log ?? []).length > 0
  let reviewFacts: ReviewFacts | null = null
  if (history || at.key === 'implementation') {
    const o = state.review_open
    const verdict = [...(state.review_log ?? [])].reverse().find(r => r.outcome !== 'baseline')
    reviewFacts = {
      boundary: state.review_boundary,
      open: o ? { base: o.base, head: o.head, findings: o.findings, corrections: o.corrections, budget_lines: o.budget_lines } : null,
      current: null, error: null, note: null, head: null,
      rejected: verdict?.outcome === 'findings' ? `${short(verdict.base)}..${short(verdict.head)}` : null,
    }
    if (at.key === 'implementation' && buildFirst) {
      try {
        const since = assessSinceBoundary(state)
        reviewFacts.current = since.current
        reviewFacts.error = since.error ? since.error.message : null
        reviewFacts.note = since.note || null
        reviewFacts.head = since.head
      } catch (e) {
        reviewFacts.error = errText(e)   // fail closed: deriveStatus treats it as due
      }
    } else if (at.key === 'implementation' && o) {
      reviewFacts.head = headCommit()
    }
    if (at.key === 'implementation' && o) {
      try { reviewFacts.newWork = openSliceNewWork(state) } catch { /* unknown: status keeps the plain open-slice line */ }
    }
  }

  const report = join(progressDir(), 'build-review-report.md')
  const decisions = join(progressDir(), 'build-decisions.md')
  const facts: StatusFacts = {
    at,
    harness,
    gateMode: state.gate_mode,
    buildShape: state.build_shape,
    nonBuilding: state.rigor === 'reduced',
    gate,
    founderAsks,
    stories,
    review: reviewFacts,
    close: {
      reviewReport: existsSync(report) ? relToCwd(report) : null,
      decisionsLog: existsSync(decisions) ? relToCwd(decisions) : null,
    },
    sentBack: at.revision ? sentBackFor(state, at.key) : null,
    guardBlocks: byHook,
  }
  const decision = deriveStatus(facts)
  if (at.key === TRANSITION_GATE && state.imported) {
    decision.why.push(state.viability_score === null
      ? 'Imported Strategy documents — no viability assessment.'
      : 'Imported Strategy documents.')
  }
  return {
    harness,
    guards,
    decision,
    stories,
    review: history || reviewFacts !== null
      ? { boundary: state.review_boundary, open: state.review_open, current: reviewFacts?.current ?? null,
          error: reviewFacts?.error ?? null, note: reviewFacts?.note ?? null, ledger_problems: ledgerProblems(state) }
      : null,
  }
}

const STATE_COLOR: Record<PublicState, (s: string) => string> = {
  'Working': chalk.cyan,
  'Checking': chalk.yellow,
  'Ready': chalk.green,
  'Needs your decision': chalk.magenta,
}

function phaseBar(current: number, total: number): string {
  const filled = Math.round((current / total) * 20)
  const bar = '█'.repeat(filled) + '░'.repeat(20 - filled)
  const pct = Math.round((current / total) * 100)
  return chalk.cyan(bar) + chalk.gray(` ${pct}%`)
}

function gateIcon(value: string): string {
  switch (value) {
    case 'approved':      return chalk.green('✓')
    case 'skipped':       return chalk.gray('⤼')
    case 'needs_revision': return chalk.yellow('!')
    case 'revising':      return chalk.yellow('↻')
    default:              return chalk.gray('·')
  }
}

function gateLine(key: string, value: string): string {
  const icon  = gateIcon(value)
  // TRANSITION_GATE, not the pre-rename 'transition_harness_2': migrateGateKeys
  // translates the old key on read, so matching it here highlighted nothing and
  // every phase gate rendered as its raw lowercase key instead of its label.
  const label = key === TRANSITION_GATE
    ? chalk.yellow('Transition Gate')
    : isPhaseId(key) ? `${key} — ${PHASE_LABELS[key as PhaseId]}` : key
  const suffix = value === 'approved'
    ? chalk.green(' approved')
    : value === 'skipped'
    ? chalk.gray(' skipped')
    : value === 'needs_revision'
    ? chalk.yellow(' needs revision')
    : value === 'revising'
    ? chalk.yellow(' revising…')
    : chalk.gray(' pending')
  return `  ${icon} ${label}${suffix}`
}

// Runs when there are runs to count, days when there are not. A question filed since the last
// gate has an age of zero runs, which is true and says nothing — the day count is what it has.
function questionAge(q: FounderQuestion): string {
  if (q.runsSince !== null && q.runsSince > 0) return `${q.runsSince} run${q.runsSince > 1 ? 's' : ''}`
  if (q.daysOpen !== null && q.daysOpen > 0) return `${q.daysOpen} day${q.daysOpen > 1 ? 's' : ''}`
  if (q.found !== null) return 'today'
  return 'undated'
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
}

function gateBadge(value: string): string {
  const labels: Record<string, string> = {
    approved: 'approved',
    skipped: 'skipped',
    needs_revision: 'needs revision',
    revising: 'revising…',
    pending: 'pending',
  }
  return `<span class="badge badge-${value}">${labels[value] ?? value}</span>`
}

function activityLines(decision: StatusDecision, guardCount: number): string[] {
  const lines = [`Guard refusals — ${guardCount} unacknowledged`]
  for (const kind of ['story_blocked', 'review_rejected']) {
    const needs = decision.needsYou.filter(n => n.kind === kind)
    if (!needs.length) continue
    const summaries = needs.slice(0, 3).map(n => n.summary).join(' · ')
    lines.push(summaries + (needs.length > 3 ? ` · … and ${needs.length - 3} more` : ''))
  }
  return lines
}

// Single static HTML file — no server, no build step. Reads state.json once
// at generation time and renders phases, gates, viability, cost, and gate log.
function generateHtmlReport(state: SiSaaSState, decision: StatusDecision, activity: string[]): string {
  const phase = state.current_phase
  // The page leads with the same headline the console does: whoever it is sent to reads the
  // state and the next command before anything else.
  const headline = `<p class="state"><strong>● ${escapeHtml(decision.state)}</strong> — ${escapeHtml(decision.why[0] ?? '')}</p>` +
    `<p class="sub">Next: <code>${escapeHtml(decision.next)}</code></p>`
  const pct = Math.round((PHASE_ORDER.indexOf(phase as PhaseId) / (PHASE_ORDER.length - 1)) * 100)

  const gateRows = Object.entries(state.gates).map(([key, value]) => {
    // Same fix as gateLine above: the pre-rename key never matches after
    // migrateGateKeys, and phase gates carry names, not 'phase_NN'.
    const label = key === TRANSITION_GATE
      ? 'Transition Gate'
      : isPhaseId(key) ? `${key} — ${PHASE_LABELS[key as PhaseId]}` : key
    return `<tr><td>${escapeHtml(label)}</td><td>${gateBadge(value as string)}</td></tr>`
  }).join('\n')

  // Measured against expected, not measured alone. The page is the version that gets sent to
  // someone else, and a bare token count is the number a reader cannot act on.
  const cost = costReport(state)
  const usageEntries = Object.entries(state.token_usage ?? {})
  const totalTokens = cost.totalUsed
  const costRows = [
    ...cost.rows.map(r => {
      const ratio = r.ratio === null
        ? '<span class="sub">no baseline</span>'
        : r.over ? `<span class="stale">${ratioLabel(r.ratio)} baseline</span>` : `${ratioLabel(r.ratio)} baseline`
      return `<tr><td>${escapeHtml(r.phase)}</td><td>${r.used.toLocaleString('en-US')}</td>` +
        `<td>${r.baseline === null ? '—' : r.baseline.toLocaleString('en-US')}</td><td>${ratio}</td></tr>`
    }),
    ...cost.unattributed.map(u =>
      `<tr><td>${escapeHtml(u.key)}</td><td>${u.used.toLocaleString('en-US')}</td><td>—</td>` +
      `<td><span class="sub">not attributable to a phase</span></td></tr>`),
  ].join('\n')

  const disagreements = gateLedger(state)
  const ledgerBlock = disagreements.length === 0 ? '' : `
  <h2>gate_log vs state.gates</h2>
  <p class="sub">Two records of one fact. <code>gate_log</code> records approvals and skips — it cannot
  express a rejection — so neither is derivable from the other. These have to be reconciled by hand.</p>
  <table>
    <thead><tr><th>Gate</th><th>gate_log</th><th>state.gates</th><th>Last rejection</th></tr></thead>
    <tbody>
${disagreements.map(d => `<tr><td>${escapeHtml(d.gate)}</td>` +
  `<td>approved ${escapeHtml(d.approvedAt.slice(0, 10))}</td>` +
  `<td><span class="stale">${escapeHtml(d.mapStatus)}</span></td>` +
  `<td>${d.rejectedAt === null ? '<span class="stale">none recorded</span>' : escapeHtml(d.rejectedAt.slice(0, 10)) + ' (before the approval)'}</td></tr>`).join('\n')}
    </tbody>
  </table>`

  // The version column is what makes this manifest reproducible rather than merely auditable:
  // the hashes say what was signed, this says which harness produced it. An entry written
  // before the stamp existed reads "not recorded" — never as the version installed today.
  const gateLogRows = (state.gate_log ?? []).map(entry => {
    if (!isGateApproval(entry)) {
      return `<tr><td>Phase ${entry.phase}</td><td>${escapeHtml(entry.skipped_at)}</td>` +
        `<td colspan="3">Skipped — ${escapeHtml(entry.reason)}</td></tr>`
    }
    const files = Object.entries(entry.sha256).map(([f, h]) => `${escapeHtml(f)}: <code>${h.slice(0, 12)}…</code>`).join('<br>')
    const v = (entry as { harness_version?: string }).harness_version
    const version = v ? escapeHtml(v) : '<span class="sub">not recorded</span>'
    return `<tr><td>Phase ${entry.phase}</td><td>${escapeHtml(entry.approved_at)}</td><td>${escapeHtml(entry.approved_by)}</td>` +
      `<td>${version}</td><td>${files}</td></tr>`
  }).join('\n')

  // Same provenance the console prints. An HTML page is the version that gets sent to
  // someone else, so a bare number here is the one most likely to be quoted as current.
  const age = viabilityScoreAge(state)
  const viability = state.viability_score !== null
    ? `<p><strong>Viability score:</strong> ${state.viability_score}/100` +
      (age.computedAt
        ? ` <span class="sub">computed ${escapeHtml(age.computedAt.slice(0, 10))}</span>`
        : ` <span class="stale">no approved viability gate — this score has no provenance</span>`) +
      `</p>` +
      (age.correctionsSince.length > 0
        ? `<p class="stale">⚠ ${age.correctionsSince.length} correction(s) filed after this score was signed —` +
          ` it predates a change to what it measured. Stale is not low: re-run <code>viability</code>.</p>` +
          `<ul class="sub">` + age.correctionsSince.slice(0, 5).map(c =>
            `<li>${escapeHtml(c.date.slice(0, 10))} · ${escapeHtml(String(c.phase))} · ${escapeHtml(c.what.slice(0, 120))}</li>`).join('') +
          `</ul>`
        : '')
    : ''

  const backlog = state.mvp_backlog_frozen
    ? `<p><strong>Backlog:</strong> frozen ✓ (${escapeHtml(state.mvp_backlog_frozen_at ?? '')})</p>`
    : ''

  // This page is the version that gets sent to the person who has to answer these. A question
  // open across eight gate approvals and one asked this morning are the same row without its age.
  const questions = founderQuestions(state)
  const questionsBlock = questions.length === 0 ? '' : `
  <h2>Open questions → founder</h2>
  <p class="sub">${questions.length} unanswered. Each blocks the phase that filed it; the phase
  recorded what it could not determine rather than assuming an answer.</p>
  <table>
    <thead><tr><th>Open</th><th>Asked by</th><th>Question</th></tr></thead>
    <tbody>
${questions.map(q => `<tr><td><span class="stale">${escapeHtml(questionAge(q))}</span></td>` +
  `<td>${escapeHtml(q.askedBy)}</td>` +
  `<td>${escapeHtml(q.title)}${q.found ? ` <span class="sub">filed ${escapeHtml(q.found)}</span>` : ''}</td></tr>`).join('\n')}
    </tbody>
  </table>`

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SiSaaS status — ${escapeHtml(state.project || '(not set)')}</title>
<style>
  body { font-family: -apple-system, system-ui, sans-serif; max-width: 800px; margin: 2rem auto; padding: 0 1rem; color: #1a1a1a; }
  h1 { margin-bottom: 0; }
  .sub { color: #666; margin-top: 0.25rem; }
  .bar { background: #eee; border-radius: 4px; height: 10px; overflow: hidden; margin: 0.5rem 0 1rem; }
  .bar-fill { background: #2563eb; height: 100%; }
  table { width: 100%; border-collapse: collapse; margin: 1rem 0; }
  th, td { text-align: left; padding: 0.4rem 0.6rem; border-bottom: 1px solid #eee; font-size: 0.9rem; }
  th { color: #666; font-weight: 600; }
  .badge { display: inline-block; padding: 0.1rem 0.5rem; border-radius: 4px; font-size: 0.8rem; }
  .badge-approved { background: #dcfce7; color: #166534; }
  .badge-skipped { background: #f3f4f6; color: #6b7280; }
  .badge-needs_revision, .badge-revising { background: #fef9c3; color: #854d0e; }
  .badge-pending { background: #f3f4f6; color: #9ca3af; }
  code { font-size: 0.8rem; }
  .generated { color: #999; font-size: 0.8rem; margin-top: 2rem; }
  .stale { color: #854d0e; background: #fef9c3; padding: 0.1rem 0.4rem; border-radius: 4px; font-size: 0.85rem; }
  .state { font-size: 1.05rem; margin: 0.75rem 0 0; }
</style>
</head>
<body>
  <h1>${escapeHtml(state.project || '(not set)')}</h1>
  ${headline}
  ${activity.map(line => `<p class="sub">${escapeHtml(line)}</p>`).join('\n  ')}
  <p class="sub">Phase ${phase} — ${escapeHtml(PHASE_LABELS[phase as PhaseId] ?? 'Unknown')}</p>
  <div class="bar"><div class="bar-fill" style="width:${pct}%"></div></div>
  ${viability}
  ${backlog}
  ${questionsBlock}

  <h2>Gates</h2>
  <table>
    <thead><tr><th>Gate</th><th>Status</th></tr></thead>
    <tbody>
${gateRows}
    </tbody>
  </table>

  ${usageEntries.length > 0 ? `
  <h2>Cost (measured against baseline)</h2>
  <table>
    <thead><tr><th>Phase</th><th>Tokens</th><th>Baseline</th><th>Ratio</th></tr></thead>
    <tbody>
${costRows}
      <tr><td><strong>Total</strong></td><td><strong>${totalTokens.toLocaleString('en-US')}</strong></td>
      <td><strong>${cost.totalBaseline ? cost.totalBaseline.toLocaleString('en-US') : '—'}</strong></td><td></td></tr>
    </tbody>
  </table>` : ''}

  ${ledgerBlock}

  ${gateLogRows ? `
  <h2>Witness manifest (gate log)</h2>
  <table>
    <thead><tr><th>Phase</th><th>Approved at</th><th>By</th><th>Harness</th><th>Document hashes</th></tr></thead>
    <tbody>
${gateLogRows}
    </tbody>
  </table>` : ''}

  <p class="generated">Generated ${new Date().toISOString()} by <code>sisaas status --html</code></p>
</body>
</html>
`
}

export const statusCommand = new Command('status')
  .description('One of four states — Working · Checking · Ready · Needs your decision — the exact next command, then phase and gate status')
  .option('--html [path]', 'Generate a static HTML status page instead of console output')
  .option('--json', 'Print only the sisaas.status/v1 envelope')
  .action((opts: { html?: string | boolean; json?: boolean }) => {
    if (!recoverUpgrade(process.cwd())) return
    const state = readState()
    const g = gather(state)
    const d = g.decision
    const guardMode = readGuardMode(process.cwd())

    // `--json` prints the envelope and nothing else (the flag is literally `--json`, which is
    // what keeps index.ts from printing the banner in front of it).
    if (opts.json) {
      const s = g.stories
      console.log(JSON.stringify({
        schema: 'sisaas.status/v1',
        capabilities: ['state', 'next', 'phase', 'harness', 'stories', 'story_cost', 'review', 'needs_you', 'guards', 'guard_mode', 'delegations', 'viability', 'imported'],
        state: d.state,
        why: d.why,
        next: d.next,
        phase: state.current_phase,
        stories: s === null ? null : {
          total: s.total, done: s.done, deferred: s.deferred, in_progress: s.inProgress,
          blocked: s.blocked, open: s.open, by_status: s.byStatus,
          diagnoses: s.diagnoses,
          tokens_by_story: state.token_usage_by_story ?? {},
        },
        review: g.review,
        viability: typeof state.viability_score === 'number'
          ? { score: state.viability_score, threshold: VIABILITY_THRESHOLD } : null,
        imported: state.imported ?? null,
        project: state.project ?? '',
        harness: g.harness,
        needs_you: d.needsYou,
        guards: g.guards,
        guard_mode: guardMode.settings,
        delegations: { recent: readDelegations(process.cwd()) },
      }, null, 2))
      return
    }

    const activity = [describeGuardMode(guardMode), ...activityLines(d, g.guards.unacknowledged)]
    if (opts.html) {
      const outPath = resolve(typeof opts.html === 'string' ? opts.html : 'status.html')
      writeFileSync(outPath, generateHtmlReport(state, d, activity))
      console.log(chalk.green(`✅ Status page written to ${outPath}`))
      return
    }

    // ── The headline, FIRST ─────────────────────────────────────────────────
    //
    // One of four states and the one command that moves the project — gentle-ai v4.0.0's
    // vocabulary, adopted because a reader who has to infer the next step from twelve sections
    // infers a different one each time. lib/next-step.ts has the rules; the sections below are
    // the evidence they were decided on.
    console.log('  ' + STATE_COLOR[d.state](chalk.bold(`● ${d.state}`)) + chalk.white(` — ${d.why[0] ?? ''}`))
    for (const w of d.why.slice(1, 6)) console.log(chalk.gray(`    · ${w}`))
    if (d.why.length > 6) console.log(chalk.gray(`    · … and ${d.why.length - 6} more`))
    console.log('  ' + chalk.bold.white('Next: ') + chalk.cyan(d.next))
    console.log('')

    const phase = state.current_phase

    // ── Header ──────────────────────────────────────────────────────────────
    console.log(chalk.bold.white('  Project   ') + chalk.cyan(state.project || '(not set)'))
    console.log(chalk.bold.white('  Phase     ') + chalk.cyan(phase) + chalk.white(` — ${PHASE_LABELS[phase as PhaseId] ?? 'Unknown'}`) )
    console.log('  ' + phaseBar(PHASE_ORDER.indexOf(phase as PhaseId), PHASE_ORDER.length - 1))
    for (const line of activity) console.log(chalk.gray(`  ${line}`))

    if (state.viability_score !== null) {
      const score = state.viability_score
      const color = score >= VIABILITY_THRESHOLD ? chalk.green : score >= 50 ? chalk.yellow : chalk.red
      const bar   = color('█'.repeat(Math.round(score / 5))) + chalk.gray('░'.repeat(20 - Math.round(score / 5)))
      console.log(chalk.bold.white('  Viability ') + bar + ' ' + color(`${score}/100`))

      // A filled bar next to a live phase reads as current by construction — which is how a
      // score measuring a retired thesis was quoted as fact by four consumers, this one
      // included. The number is never suppressed or altered; what it gains is its own date
      // and what has changed since.
      const age = viabilityScoreAge(state)
      if (age.computedAt === null) {
        console.log(chalk.gray('            ') + chalk.yellow('⚠ no approved viability gate — this score has no provenance'))
      } else {
        console.log(chalk.gray(`            computed ${age.computedAt.slice(0, 10)}`) +
          (age.gateReopened ? chalk.yellow('  · gate reopened since') : ''))
        if (age.correctionsSince.length > 0) {
          const n = age.correctionsSince.length
          console.log(chalk.yellow(`            ⚠ ${n} correction${n > 1 ? 's' : ''} filed since — the score predates a change to what it measured`))
          for (const c of age.correctionsSince.slice(0, 3)) {
            console.log(chalk.gray(`              ${c.date.slice(0, 10)} · ${c.phase} · ${c.what.slice(0, 62)}${c.what.length > 62 ? '…' : ''}`))
          }
          if (n > 3) console.log(chalk.gray(`              … and ${n - 3} more`))
          console.log(chalk.gray('            ') + chalk.white('Stale is not low: re-run `viability` rather than debating the number.'))
        }
      }
    }

    // One line for the whole "how much process" decision; `sisaas profile show` has every axis.
    console.log(chalk.bold.white('  Profile   ') + chalk.cyan(profileLabel(state)) +
      chalk.gray(` · rigor ${state.rigor} · gates ${state.gate_mode} · build ${state.build_shape}`))

    if (phase === 'implementation' || (state.gates['implementation'] && state.gates['implementation'] !== 'pending')) {
      if (state.build_shape === 'build-first') {
        console.log(chalk.bold.white('  Build     ') + chalk.cyan('build-first') + chalk.gray(' (build all → test all → review all, 1 pause at the end)'))
      } else {
        const mode = state.implementation_mode ?? 'supervised'
        const modeLabel = ({ supervised: '3 pauses/story', semi: '1 pause/story', autonomous: '0 pauses' } as Record<string, string>)[mode] ?? mode
        console.log(chalk.bold.white('  Build     ') + chalk.cyan('per-story') + chalk.gray(` (${modeLabel})`))
      }
    }

    if (state.mvp_backlog_frozen) {
      console.log(chalk.bold.white('  Backlog   ') + chalk.green('frozen ✓') + chalk.gray(` (${state.mvp_backlog_frozen_at ?? ''})`) )
    }

    // ── Stories, receipts, the direct lane ──────────────────────────────────
    //
    // state.ts and tweak.ts both said the lane's `what` "is what `sisaas status` prints", and
    // status printed no lane, no story and no receipt (the read-only map, 2026-10-04). Build-first
    // had no progress count at all.
    const s = g.stories
    if (s && s.total > 0) {
      const parts = [`${s.done}/${s.total - s.deferred} done`]
      for (const [st, n] of Object.entries(s.byStatus)) {
        if (st === 'done' || st === 'deferred') continue
        parts.push(st === 'in_progress' && s.noted ? `${n} in_progress (${s.noted} blocked)` : `${n} ${st}`)
      }
      if (s.deferred) parts.push(`${s.deferred} deferred`)
      for (const d of s.diagnoses) console.log(chalk.yellow(`  ${d.id}: ${d.cause} — ${d.evidence}`))
      console.log(chalk.bold.white('  Stories   ') + chalk.cyan(parts.join(' · ')) +
        (state.build_shape === 'build-first' ? chalk.gray('  (build-first marks them done together, at CLOSE)') : ''))
    }
    const receipts = state.receipts ?? []
    if (receipts.length > 0) {
      const count = (st: string) => receipts.filter(r => r.status === st).length
      const lane = receipts.filter(r => /^TWK-/.test(r.story)).length
      console.log(chalk.bold.white('  Receipts  ') + chalk.cyan(`${count('approved')} approved · ${count('failed')} failed`) +
        (count('inconclusive') ? chalk.cyan(` · ${count('inconclusive')} inconclusive`) : '') +
        (lane ? chalk.gray(`  (${lane} from the direct lane)`) : ''))
    }
    if (state.direct_lane) {
      const l = state.direct_lane
      console.log(chalk.bold.white('  Lane      ') + chalk.yellow(`${l.id} open`) + chalk.white(` — ${l.what}`))
      console.log(chalk.gray(`            since ${l.opened_at.slice(0, 10)} · base ${short(l.base_sha)} · ` +
        'close it with: sisaas tweak done --verified "<command>::<result>"'))
    }

    // ── Open questions to the founder ───────────────────────────────────────
    // Capital and burn were asked in eight consecutive runs and never appeared on this screen,
    // so the eighth run looked exactly like the first. The age is what makes them different.
    const questions = founderQuestions(state)
    if (questions.length > 0) {
      console.log('')
      console.log(chalk.yellow('  ── Open for founder ' + '─'.repeat(20)))
      for (const q of questions.slice(0, 5)) {
        const title = q.title.length > 58 ? q.title.slice(0, 58) + '…' : q.title
        console.log(chalk.yellow('  ? ') + chalk.bold.white(questionAge(q).padEnd(8)) +
          chalk.gray(`${q.askedBy} → `) + chalk.white(title))
      }
      if (questions.length > 5) console.log(chalk.gray(`    … and ${questions.length - 5} more`))
      const n = questions.length
      console.log(chalk.gray(`    ${n} unanswered question${n > 1 ? 's' : ''} — each blocks the phase that filed it.`))
    }

    // ── Owed by the harness ─────────────────────────────────────────────────
    //
    // Shown APART from the founder's questions, never among them. `harness` items are work a phase
    // owes (it blocks that phase's gate, and refinement) — listing them as the founder's turned
    // work nobody would pick up into a question nobody could answer. `post_build` items are not
    // shown at all: they cannot be answered before something ships and block nothing, so on this
    // screen they would only be noise that reads as debt.
    const owed = outstandingWork()
    if (owed.length > 0) {
      console.log('')
      console.log(chalk.gray('  ── Owed by the harness ' + '─'.repeat(17)))
      console.log(chalk.white(`  ${owed.length} item(s) of harness-closable work open — sisaas ask work`))
      console.log(chalk.gray('    each blocks its owner\'s gate and refinement; it is work, not a question for you'))
    }

    // ── Review ──────────────────────────────────────────────────────────────
    //
    // The boundary and the open slice whenever there is review history; boundary..HEAD assessed
    // only where it decides something (build-first implementation — see `gather`).
    if (g.review) {
      const rv = g.review
      console.log('')
      console.log(chalk.gray('  ── Review ' + '─'.repeat(30)))
      console.log(rv.boundary ? `  boundary  ${short(rv.boundary)}` : chalk.gray('  boundary  none yet — no slice has closed'))
      const o = rv.open
      if (o) {
        console.log(chalk.yellow(`  open      ${short(o.base)}..${short(o.head)} · ${o.findings} blocking finding(s) · ` +
          `correction ${o.corrections}/1 · budget ${o.budget_lines} line(s)`))
      }
      if (rv.current) {
        const c = rv.current
        console.log(`  current   ${short(c.base)}..HEAD · ${c.tier} · ${c.changed_lines} authored line(s) · ` +
          `${c.review_due ? chalk.yellow('due') : 'not due'} (${c.review_due_reason})`)
      } else if (rv.error) {
        console.log(chalk.red(`  current   cannot be assessed: ${rv.error}`))
      } else if (rv.note) {
        console.log(chalk.gray(`  current   ${rv.note}`))
      }
      // B2: a recorded ledger that is gone or changed after the record.
      for (const l of rv.ledger_problems) {
        console.log(chalk.red(`  ledger    ${l.ledger} (record ${l.range}) ${l.problem}`))
      }
    }

    // ── Gates ───────────────────────────────────────────────────────────────
    console.log('')
    console.log(chalk.gray('  ── Gates ' + '─'.repeat(30)))
    const gateEntries = Object.entries(state.gates)
    for (const [key, value] of gateEntries) {
      console.log(gateLine(key, value as string))
    }

    // ── Pending revisions ───────────────────────────────────────────────────
    const revisions = gateEntries.filter(([, v]) => v === 'needs_revision' || v === 'revising')
    if (revisions.length > 0) {
      console.log('')
      console.log(chalk.yellow('  ── Pending revisions ' + '─'.repeat(19)))
      for (const [key] of revisions) {
        // gateKeyToPhase, not string surgery: 'phase_04b' strips to '04b', which
        // parseInt reads as 4 — so a Design revision was attributed to Architecture.
        const phaseNum = (isPhaseId(key) ? key : null)
        const last = [...state.correction_log].reverse().find(c => c.phase === phaseNum)
        const note = last ? chalk.gray(` "${last.what}"`) : ''
        console.log(chalk.yellow(`  ! ${key.replace('phase_', 'Phase ')}`) + note)
      }
    }

    // ── Cost ────────────────────────────────────────────────────────────────
    //
    // The number was here from Sprint 9A and nothing was ever decided with it: no baseline,
    // no threshold, no comparison. "473,000 tokens" is a fact nobody can act on; "2.3× its
    // baseline" is the same fact with the one piece that makes it readable. Warns only —
    // a phase doing more legitimately costs more.
    const cost = costReport(state)
    if (cost.rows.length > 0 || cost.unattributed.length > 0) {
      console.log('')
      console.log(chalk.gray('  ── Cost ' + '─'.repeat(32)))
      for (const r of cost.rows) {
        const ratio = r.ratio === null
          ? chalk.gray('no baseline')
          : r.over ? chalk.yellow(`${ratioLabel(r.ratio)} baseline`) : chalk.green(`${ratioLabel(r.ratio)} baseline`)
        console.log(`  ${chalk.cyan(r.phase.padEnd(14))} ${chalk.white(r.used.toLocaleString('en-US').padStart(9))} tokens  ${ratio}`)
      }
      for (const u of cost.unattributed) {
        console.log(`  ${chalk.gray(u.key.padEnd(14))} ${chalk.white(u.used.toLocaleString('en-US').padStart(9))} tokens  ` +
          chalk.gray('not attributable to a phase'))
      }
      console.log(`  ${chalk.bold.white('Total'.padEnd(14))} ${chalk.bold.white(cost.totalUsed.toLocaleString('en-US').padStart(9))} tokens`)

      const over = cost.rows.filter(r => r.over)
      for (const r of over) {
        console.log(chalk.yellow(`  ⚠ ${r.phase} cost ${ratioLabel(r.ratio as number)} its baseline`) +
          chalk.gray(` (${(r.baseline as number).toLocaleString('en-US')}) — a cost regression, or a phase that did more`))
      }
      if (over.length > 0) {
        console.log(chalk.gray(`    'sisaas cost' for the full table · --set-baseline to adopt the new cost`))
      }
    }

    // ── Harness version ─────────────────────────────────────────────────────
    //
    // Stated only when the installed version differs from one this project recorded. Nothing
    // is blocked and nothing is recommended: upgrading mid-run is ordinary, and the only fact
    // that is not self-evident is WHICH version each gate was signed under — which is what
    // someone reproducing the run has to install. Derived from `state.harness_version` and the
    // `gate_log` entries, so there is no field anybody has to keep true by hand.
    const versions = harnessVersions(state)
    if (versions.differs) {
      console.log('')
      console.log(chalk.gray('  ── Harness version ' + '─'.repeat(21)))
      console.log(`  ${chalk.gray('installed')}  ${chalk.cyan(versions.installed)}`)
      if (versions.atInit !== '' && versions.atInit !== versions.installed) {
        console.log(`  ${chalk.gray('at init')}    ${chalk.white(versions.atInit)}`)
      }
      for (const s of versions.signedUnder) {
        if (s.version === versions.installed) continue
        const gates = s.gates.length > 6 ? s.gates.slice(0, 6).join(' · ') + ` … +${s.gates.length - 6}` : s.gates.join(' · ')
        console.log(`  ${chalk.gray('signed')}     ${chalk.white(s.version)} ${chalk.gray(`— ${gates}`)}`)
      }
      if (versions.unstamped > 0) {
        console.log(chalk.gray(`  ${versions.unstamped} approval(s) carry no version — written before it was recorded.`))
      }
      console.log(chalk.gray('  Phase agents run from the installed plugin, so a gate signed under another'))
      console.log(chalk.gray('  version was signed with different agents. Reproducing it means installing that one.'))
    }

    // ── One fact, two records ───────────────────────────────────────────────
    // gate_log and state.gates can hold opposite answers about the same gate, and every
    // consumer reads whichever one it happens to open. Reported here because this screen is
    // where somebody decides what to run next.
    const disagreements = gateLedger(state)
    if (disagreements.length > 0) {
      console.log('')
      console.log(chalk.red('  ── gate_log vs state.gates ' + '─'.repeat(13)))
      // `sisaas correct` is the third cause, and it is the COMMON one. It sets a gate to
      // needs_revision and writes nothing to gate_log — gate_log cannot express a rejection —
      // so every correction manufactures this divergence by design. Saying "one of the two was
      // hand-edited" then accuses the operator of something the harness itself did, and sends
      // the next session hunting a manual edit that never happened. Name the correction when
      // one explains the divergence; keep the hand-edit reading for when nothing does.
      // The LAST matching correction, not the first. An older one may have been raised and
      // already resolved — pointing at it sends the reader to a correction the founder closed
      // days ago, which is its own kind of wrong answer.
      const explainedBy = (gate: string, approvedAt: string) => {
        const on = approvedAt.slice(0, 10)
        const hits = (state.correction_log ?? []).filter(c =>
          !c.immaterial &&
          c.date >= on &&
          (c.phase === gate || (c.updates_required ?? []).includes(gate as PhaseId)))
        return hits.length > 0 ? hits[hits.length - 1] : undefined
      }
      let anyCorrection = false
      for (const d of disagreements) {
        console.log(chalk.red(`  ✗ ${d.gate}`) +
          chalk.gray(`  gate_log: approved ${d.approvedAt.slice(0, 10)}  ·  state.gates: ${d.mapStatus}`))
        const c = d.rejectedAt === null ? explainedBy(d.gate, d.approvedAt) : undefined
        if (c) {
          anyCorrection = true
          console.log(chalk.gray(`     Explained: \`sisaas correct --phase ${c.phase}\` on ${c.date} — "${c.what.slice(0, 90)}${c.what.length > 90 ? '…' : ''}"`))
        } else {
          console.log(chalk.gray(`     ${d.rejectedAt === null
            ? 'No rejection and no correction accounts for this — one of the two records was hand-edited.'
            : `Last rejection was ${d.rejectedAt.slice(0, 10)}, BEFORE the approval.`}`))
        }
      }
      console.log(chalk.gray('    Two records of one fact (§88). gate_log records approvals and skips — it cannot'))
      console.log(chalk.gray('    express a rejection — so neither is derivable from the other; they have to'))
      console.log(chalk.gray('    be reconciled by hand: re-approve the gate, or reject it with a reason.'))
      if (anyCorrection) {
        console.log(chalk.gray('    The lines marked Explained are expected: a correction marked the gate and'))
        console.log(chalk.gray('    left the old approval standing. Re-approving is what closes them.'))
      }
    }

    // ── Degraded mode ────────────────────────────────────────────────────────
    const hasSkipped = state.skipped_tools.length > 0
    const hasMissing = Object.values(state.missing_keys).some(v => v === 'missing')

    if (hasSkipped || hasMissing) {
      console.log('')
      console.log(chalk.gray('  ── Degraded mode ' + '─'.repeat(23)))
      if (hasSkipped) {
        console.log(chalk.yellow('  ⤼ Skipped tools: ') + chalk.gray(state.skipped_tools.join(', ')))
      }
      if (hasMissing) {
        const keys = Object.entries(state.missing_keys).filter(([, s]) => s === 'missing').map(([k]) => k)
        console.log(chalk.yellow('  ⏳ Missing keys:  ') + chalk.gray(keys.join(', ')))
      }
    }

    console.log('')
  })
