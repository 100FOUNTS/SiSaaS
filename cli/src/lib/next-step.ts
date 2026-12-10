import {
  ALWAYS_HUMAN_GATES, HARNESS_1, PHASE_ORDER, TRANSITION_GATE,
} from './state'
import type { GateStatus, ReviewTier } from './state'

/**
 * `sisaas status` in one word, and the one command that moves the project.
 *
 * **Where it comes from.** gentle-ai v4.0.0 reports only four public states to the person running
 * it — Working, Checking, Ready, Needs your decision — and its binary returns "the only valid next
 * transition": a model that guesses the next step guesses differently tomorrow. `sisaas status`
 * printed about twelve sections in a fixed order and no next step at all; the only "Next step"
 * text in the harness was the line `gate approve` rewrites into progress/current.md.
 *
 * **Pure: facts in, decision out.** Every fact is gathered in `commands/status.ts`, from the same
 * functions the commands that act on it use — `gateReadiness` (what `gate approve` would refuse
 * on, asked without signing), `assessSinceBoundary` (what `review assess` computes for
 * boundary..HEAD), the ask registry's own readers. So the rules below decide and never re-derive,
 * and they read in one place.
 *
 * **Every `next` is a command that exists, with flags that exist** — wave 3's rule, adopted from
 * gentle-ai: a message may name a command only if running it resolves the block.
 * `scripts/check-status-states.js` runs each one in the fixture that printed it.
 */

export type PublicState = 'Working' | 'Checking' | 'Ready' | 'Needs your decision'
export type Harness = 'strategy' | 'build'
export const PUBLIC_STATES: readonly PublicState[] = ['Working', 'Checking', 'Ready', 'Needs your decision']

/** Gates in the order a run meets them — the crossing sits between the two harnesses. */
export const GATE_ORDER: readonly string[] = [
  ...HARNESS_1, TRANSITION_GATE, ...PHASE_ORDER.filter(p => !HARNESS_1.includes(p)),
]

/** The gate the project is working toward right now. */
export interface AtHand {
  /** A phase name, or `transition` once Harness 1 is closed and the crossing is not signed. */
  key: string
  /** That gate was sent back (`needs_revision` / `revising`) and is being redone. */
  revision: boolean
  /** Every gate through `growth` is approved or skipped — nothing is at hand. */
  complete: boolean
}

/**
 * The first gate, in run order, that is neither approved nor skipped.
 *
 * Not simply `current_phase`, for two reasons measured in the CLI itself: `gate approve` moves
 * `current_phase` with `nextPhase`, which walks straight onto a phase `rigor: reduced` skipped at
 * `init` (`legal` after `design`); and the Transition Gate is not a phase at all, so once
 * `viability` is signed `current_phase` reads `implementation` while the crossing is still the
 * thing waiting to be signed. A gate a correction sent back is reached first because it comes
 * earlier — ss-leader's "revisions take priority over advancing", by construction.
 */
export function gateAtHand(gates: Record<string, GateStatus | string | undefined>): AtHand {
  for (const key of GATE_ORDER) {
    const s = gates[key] ?? 'pending'
    if (s === 'approved' || s === 'skipped') continue
    return { key, revision: s === 'needs_revision' || s === 'revising', complete: false }
  }
  return { key: GATE_ORDER[GATE_ORDER.length - 1], revision: false, complete: true }
}

/**
 * Whether a HUMAN signs this gate under the current gate_mode.
 *
 * The always-human floor in every mode; every gate under `human` and `assisted` (in `assisted` an
 * agent pre-checks and the human still signs — ss-leader's gate_mode table); and `implementation`
 * under build-first, whose one pause is "CLOSE (the ONE pause, in every gate_mode)". Any value that
 * is not exactly `auto` reads as human: a control that fails, fails toward the human.
 *
 * WHO signs, not WHEN a question is asked: under auto a build-first run's founder questions still
 * wait for CLOSE (`deriveStatus`, rule a), even though a human signs what CLOSE presents.
 */
export function humanSigned(key: string, gateMode: string, buildShape: string): boolean {
  if (ALWAYS_HUMAN_GATES.includes(key)) return true
  if (key === 'implementation' && buildShape === 'build-first') return true
  return gateMode !== 'auto'
}

// ── Facts ────────────────────────────────────────────────────────────────────────────────────

/** Readiness of the gate at hand, for whoever signs it — see `gateReadiness` in commands/gate.ts. */
export interface GateFacts {
  ready: boolean
  /** Why it is not ready, one line each, in the order `gate approve` would refuse. */
  missing: string[]
  /** Ids of open harness-closable work this gate's approval refuses on. */
  work: string[]
}

/** An open founder-closable question with no answer and no assumed position. */
export interface FounderAsk {
  id: string
  question: string
  blocks?: string
  /** `base..head` (short) of the escalated review slice whose note names this ask. */
  escalatedFrom?: string
}

export interface StoryFacts {
  total: number
  done: number
  deferred: number
  inProgress: number
  /** Walls no agent can climb: `in_progress` with a `blocked_note`, or status `blocked`. */
  blocked: number
  /** Stories explicitly marked blocked in the backlog. */
  blockedStories: Array<{ id: string; note: string }>
  /** Neither done, deferred nor blocked — what keeps build-first from CLOSE. */
  open: number
  byStatus: Record<string, number>
  /**
   * Per story only: stories marked `done` whose latest receipt is not `approved` (or that have
   * none), with the base `story start` recorded. Per story the receipt is the record (B4c).
   */
  unsealed?: Array<{ id: string; base: string | null }>
}

export interface ReviewFacts {
  boundary: string | null
  open: { base: string; head: string; findings: number; corrections: number; budget_lines: number } | null
  /** boundary..HEAD as `review assess` computes it; null when nothing was assessed. */
  current: {
    base: string; head: string; tier: ReviewTier; changed_files: number; changed_lines: number
    review_due: boolean; review_due_reason: string
  } | null
  /** The assessment ran and failed. Fail closed: treated as due, never as low risk. */
  error: string | null
  /** Why nothing was assessed: not a git repository, no commit, no base, nothing new. */
  note: string | null
  /** HEAD, to tell an open slice whose fix is committed from one whose fix is not. */
  head: string | null
  /** Range of the latest verdict when it sent the slice back with findings. */
  rejected: string | null
  /**
   * Why what follows an open slice is new work, not its correction (over budget, a new high-risk
   * path) — the CLI's own verdict. Empty when it is a correction, or nothing follows. R1-16: status
   * told the leader to record the re-check, and the CLI refused that record as new work.
   */
  newWork?: string[]
}

export interface StatusFacts {
  at: AtHand
  harness: Harness
  gateMode: string
  buildShape: string
  /** `rigor: reduced` — plans, never builds (`hooks/check-transition-gate.js`). */
  nonBuilding: boolean
  gate: GateFacts
  founderAsks: FounderAsk[]
  stories: StoryFacts | null
  /**
   * The recorded boundary and open slice when the project has review history or is building;
   * boundary..HEAD is assessed (`current`/`error`) only for build-first `implementation` — per
   * story the receipt is the record and the boundary never moves. Only read for `implementation`.
   */
  review: ReviewFacts | null
  /** Paths (as printed) of the build-first CLOSE artefacts, or null when absent. */
  close: { reviewReport: string | null; decisionsLog: string | null }
  /** The latest rejection or correction that sent the gate at hand back. */
  sentBack: { date: string; what: string } | null
  guardBlocks: ReadonlyMap<string, number>
}

export interface DecisionNeed {
  kind: 'question' | 'gate' | 'story_blocked' | 'review_rejected' | 'guard_block'
  summary: string
  ref: string
}

interface StatusStep {
  state: PublicState
  /** `why[0]` is the headline; the rest are details, most important first. */
  why: string[]
  /** The exact next command, or a short instruction ending in one. */
  next: string
  needsGate?: boolean
}

export interface StatusDecision extends Omit<StatusStep, 'needsGate'> {
  needsYou: DecisionNeed[]
}

// ── The rules ────────────────────────────────────────────────────────────────────────────────

const short = (sha: string) => sha.slice(0, 7)
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const gateName = (key: string) => (key === TRANSITION_GATE ? 'the Transition Gate' : key)
const clip = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

const RECORD_FIX = 'sisaas review record --outcome approved --findings-file <re-check ledger.json>'

function buildDecisions(f: StatusFacts): Array<DecisionNeed & { next: string }> {
  if (f.harness !== 'build') return []
  const needs: Array<DecisionNeed & { next: string }> = []
  if (f.at.revision) {
    needs.push({ kind: 'review_rejected', ref: f.at.key, summary: sentBackLine(f.at.key, f.sentBack),
      next: `sisaas gate review --phase ${f.at.key}` })
  }
  if (f.review?.rejected) {
    needs.push({ kind: 'review_rejected', ref: f.review.rejected,
      summary: `Review slice ${f.review.rejected} was rejected and sent back with findings`, next: 'sisaas review status' })
  }
  for (const story of f.stories?.blockedStories ?? []) {
    needs.push({ kind: 'story_blocked', ref: story.id,
      summary: `Story ${story.id} is blocked${story.note ? ` — ${clip(story.note)}` : ''}`, next: 'sisaas story list' })
  }
  for (const [hook, count] of f.guardBlocks) {
    needs.push({ kind: 'guard_block', ref: hook, summary: `${plural(count, 'unacknowledged guard refusal')} from ${hook}`,
      next: 'sisaas guards' })
  }
  return needs
}

/**
 * The four states, first match wins — the order is the order of who is waiting on whom:
 *
 *   Needs your decision — (a) an open founder question the gate at hand cannot be signed over,
 *     (d) among them the asks an escalated review slice named; `rigor: reduced` at the crossing;
 *     (c) build-first at CLOSE; (b) a human-signed gate that is ready.
 *   Checking — `testing` / `security` still verifying; build-first `implementation` with an open
 *     review slice, a review due on boundary..HEAD, or an assessment that failed.
 *   Needs your decision — outstanding Build decisions once the existing human pauses and checks
 *     are accounted for.
 *   Ready — the gate is ready and gate_mode lets an agent sign it.
 *   Working — everything else, with the command that shows what is still missing.
 */
export function deriveStatus(f: StatusFacts): StatusDecision {
  const { needsGate, ...d } = decide(f)
  // B4b (2026-10-05): a founder question that blocks a LATER gate is not the headline — the run
  // proceeds, and under auto it must not stop for it — but it is the line right under the
  // headline, so whoever reads the first two lines meets it before its gate comes up. Asks the
  // decision already names are not repeated.
  const named = d.why.join(' ')
  const later = f.at.complete ? [] :
    f.founderAsks.filter(q => q.blocks && q.blocks !== f.at.key && !named.includes(`ask:${q.id}`))
  const why = later.length ? [d.why[0], 'also waiting on you, for a later gate: ' +
    later.map(q => `ask:${q.id} (blocks ${q.blocks}) — ${clip(q.question, 60)}`).join(' · '), ...d.why.slice(1)] : d.why

  const needsYou: DecisionNeed[] = f.founderAsks.map(q => ({
    kind: 'question', summary: clip(q.question), ref: q.id,
  }))
  if (needsGate) needsYou.push({ kind: 'gate', summary: d.why[0], ref: f.at.key })

  const build = buildDecisions(f)
  const lines = build.map(({ summary }) => summary).filter(summary => !why.includes(summary))
  needsYou.push(...build.map(({ kind, summary, ref }) => ({ kind, summary, ref })))
  if (build.length && (d.state === 'Working' || d.state === 'Ready')) {
    const first = build[0]
    return { state: 'Needs your decision', why: [first.summary, ...lines.filter(l => l !== first.summary),
      ...why.filter(l => l !== first.summary)], next: first.next, needsYou }
  }
  return { ...d, why: [...why, ...lines], needsYou }
}

function decide(f: StatusFacts): StatusStep {
  if (f.at.complete) {
    return {
      state: 'Ready',
      why: ['every gate through growth is approved or skipped — nothing is left to sign',
        'what stays checkable is the seal: each signed document against its gate_log hash'],
      next: 'sisaas gate verify',
    }
  }

  const E = f.at.key
  const floor = ALWAYS_HUMAN_GATES.includes(E)
  const human = humanSigned(E, f.gateMode, f.buildShape)
  const buildFirstImpl = E === 'implementation' && f.buildShape === 'build-first'
  const s = f.stories
  const r = f.review

  // build-first CLOSE — "the ONE pause, in every gate_mode": every story built (done, or in
  // progress with a blocked_note) and STAGE 3's review report on disk. Computed first because it
  // is also WHEN an auto run's batched questions reach the founder.
  const reviewPending = r !== null && (r.open !== null || r.error !== null || r.current?.review_due === true)
  const allBuilt = s !== null && s.total - s.deferred > 0 && s.open === 0
  const atClose = buildFirstImpl && !f.at.revision && allBuilt && f.close.reviewReport !== null

  // ══ Needs your decision ═════════════════════════════════════════════════════════════════
  //
  // (a) + (d). A founder question counts when the gate at hand cannot be signed over it, or when
  // it is the founder's turn to hear it:
  //   · it `blocks` that gate;
  //   · the gate is on the floor, where `gate approve` refuses over EVERY unpositioned founder
  //     question, whatever it blocks;
  //   · it blocks nothing in particular and it is asked NOW by the registry's cadence (ask.ts, one
  //     knob): under human/assisted questions go to the founder as they appear; under auto they
  //     batch to the next human gate — a floor gate, or build-first's CLOSE.
  // A question that blocks a LATER gate is not the headline yet: the run proceeds, the question
  // stays in "Open for founder", and it heads the screen when its gate is the one at hand.
  // Escalated review asks carry no `blocks` (review.ts registers them `--closable-by founder`), so
  // they surface through the cadence branch — under auto at CLOSE, where ss-leader's one round of
  // numbered questions "carries every escalated finding".
  const askNow = f.gateMode !== 'auto' || floor || atClose
  const decisions = f.founderAsks.filter(q => q.blocks === E || floor || (!q.blocks && askNow))
  if (decisions.length) {
    const blocksIt = decisions.some(q => q.blocks === E)
    const head = `${plural(decisions.length, 'founder question')} waiting on you` +
      (floor ? ` — ${gateName(E)} is never signed over an unanswered one`
        : blocksIt ? ` — ${decisions.length === 1 ? 'it blocks' : 'they block'} ${gateName(E)}`
        : '')
    const lines = decisions.map(q => `ask:${q.id} — ${clip(q.question)}` +
      (q.blocks ? ` (blocks ${q.blocks})` : '') +
      (q.escalatedFrom ? ` (escalated from review slice ${q.escalatedFrom})` : ''))
    return {
      state: 'Needs your decision',
      why: [head, ...lines],
      // `--blocking` filters to exactly one gate's questions; it would hide any of the others.
      next: decisions.every(q => q.blocks === E) ? `sisaas ask list --blocking ${E}` : 'sisaas ask list',
    }
  }

  // `rigor: reduced` reached the crossing: the plan is the deliverable, and whether to build at
  // all is the founder's call — the transition hook refuses code in this tier whatever is signed.
  if (E === TRANSITION_GATE && f.nonBuilding) {
    return {
      state: 'Needs your decision',
      needsGate: true,
      why: ['rigor: reduced plans and never builds — the plan is complete, every planning gate is closed',
        'to build, choose a profile that runs the phases reduced skipped (legal · marketing · business · viability), then sign the crossing'],
      next: 'sisaas profile show',
    }
  }

  // (c) build-first at CLOSE, signable: also — ss-leader's "nothing reaches CLOSE unreviewed" — no
  // open slice and no review due. When a review IS pending the Checking rule below says so, which
  // is the step that unblocks CLOSE.
  if (atClose && !reviewPending && f.gate.ready && s) {
    const countable = s.total - s.deferred
    return {
      state: 'Needs your decision',
      needsGate: true,
      why: [
        `build-first reached CLOSE: ${s.done}/${countable} stories done` +
          (s.blocked ? `, ${s.blocked} in progress with a blocked_note` : '') + ' — the one pause',
        `review report: ${f.close.reviewReport}`,
        f.close.decisionsLog ? `decisions to confirm, one numbered question each: ${f.close.decisionsLog}`
          : 'no build-decisions.md — no decision was logged during the build',
      ],
      next: f.close.decisionsLog
        ? `answer the numbered questions in ${f.close.decisionsLog}, then sisaas gate approve --phase implementation`
        : 'sisaas gate approve --phase implementation',
    }
  }

  // (b) a human signs this gate, and it is ready.
  if (!buildFirstImpl && !f.at.revision && human && f.gate.ready) {
    return {
      state: 'Needs your decision',
      needsGate: true,
      why: [`${gateName(E)} is ready for your signature — its outputs are on disk and every criterion is evaluated`,
        floor ? `always human: no agent signs ${gateName(E)}, in any gate_mode`
          : `gate_mode ${f.gateMode}: a human signs every gate`],
      next: `sisaas gate approve --phase ${E}`,
    }
  }

  // ══ Checking ════════════════════════════════════════════════════════════════════════════
  //
  // `testing` and `security` ARE the checking. While their gate is not ready (or was sent back)
  // they are Checking; once ready they fall through to Ready / Needs your decision like any gate —
  // reading "Checking when the phase is testing" literally would never let an auto run say Ready
  // there, while a human-mode run already says "sign it" on the same facts.
  if ((E === 'testing' || E === 'security') && (!f.gate.ready || f.at.revision)) {
    const first = f.at.revision ? sentBackLine(E, f.sentBack) : f.gate.missing[0] ?? 'not ready'
    return {
      state: 'Checking',
      why: [`${E} is verifying: ${first}`, ...(f.at.revision ? [revisedLine(E)] : []), ...f.gate.missing.slice(f.at.revision ? 0 : 1)],
      next: f.gate.work.length ? `sisaas ask work --phase ${E}` : `sisaas gate review --phase ${E}`,
    }
  }

  if (E === 'implementation' && r?.open && r.newWork && r.newWork.length) {
    const o = r.open
    return {
      state: 'Checking',
      why: [
        `review slice ${short(o.base)}..${short(o.head)} is open, and what was committed after it is new work, not its correction (${r.newWork.join(' | ')})`,
        'close the slice AT ITS OWN HEAD, carrying its findings to the founder (sisaas ask add first), then assess the new work on its own:',
        `sisaas review assess --base ${o.head}`,
        ...(atClose ? ['CLOSE waits for it: nothing reaches the founder unreviewed'] : []),
      ],
      next: `sisaas review record --outcome escalated --base ${o.base} --head ${o.head} --note "ask:<id>"`,
    }
  }

  if (E === 'implementation' && r?.open) {
    const o = r.open
    const committed = r.head !== null && r.head !== o.head
    return {
      state: 'Checking',
      why: [
        `review slice ${short(o.base)}..${short(o.head)} is open: ${plural(o.findings, 'blocking finding')} — ` +
          `its ONE correction is pending (budget ${plural(o.budget_lines, 'line')})`,
        committed ? 'the fix is committed after the slice — have the reviewer re-check only it, then record that ledger'
          : 'fix ONLY those findings and commit, then have the reviewer re-check the fix',
        'or carry what remains to the founder: sisaas review record --outcome escalated --note "ask:<id>"',
        ...(atClose ? ['CLOSE waits for it: nothing reaches the founder unreviewed'] : []),
      ],
      next: committed ? RECORD_FIX : `commit the fix for the slice's findings, then ${RECORD_FIX}`,
    }
  }

  // B4c (2026-10-05): per story the receipt is the record — sealed at REVIEW PASS, before the
  // story is marked done. A `done` whose latest receipt is not approved is a story no review
  // signed; it was counted as finished work and the implementation gate offered over it.
  if (E === 'implementation' && !buildFirstImpl && s?.unsealed && s.unsealed.length) {
    const u = s.unsealed
    const first = u[0]
    return {
      state: 'Checking',
      why: [
        `${plural(u.length, 'story', 'stories')} marked done with no approved receipt: ${u.map(x => x.id).join(', ')} — per story the receipt is the record`,
        'review it (ss-reviewer); at REVIEW PASS seal it — the seal hashes the declared files as reviewed',
        'a story the review failed goes back to in_progress, not done',
      ],
      next: `sisaas receipt seal --story ${first.id}` + (first.base ? ` --base ${first.base}` : '') +
        ' --sampled "<claim::command::result>" --sampled "<claim::command::result>" --leaves-behind "<what it leaves running, or nothing>"',
    }
  }

  if (buildFirstImpl && r && (r.error !== null || r.current?.review_due)) {
    const c = r.current
    return {
      state: 'Checking',
      why: [
        r.error !== null
          ? `the review of boundary..HEAD could not be assessed: ${clip(r.error, 110)} — treated as due until it runs`
          : `${short(c!.base)}..${short(c!.head)} is ${c!.tier} — review due (${c!.review_due_reason}), ` +
            `${plural(c!.changed_lines, 'authored line')}`,
        'the assessment prints the plan (reviewers, focus) and the record command for the reviewer\'s ledger',
        ...(atClose ? ['CLOSE waits for it: nothing reaches the founder unreviewed'] : []),
      ],
      next: 'sisaas review assess',
    }
  }

  // ══ Ready ═══════════════════════════════════════════════════════════════════════════════
  if (!buildFirstImpl && !f.at.revision && !human && f.gate.ready) {
    return {
      state: 'Ready',
      why: [`${gateName(E)} is ready — its outputs are on disk and every criterion is evaluated`,
        `gate_mode ${f.gateMode}: an agent may sign it (only definition, refinement and the crossing are always human)`],
      next: `sisaas gate approve --phase ${E} --by-agent`,
    }
  }

  // ══ Working ═════════════════════════════════════════════════════════════════════════════
  return working(f, E, buildFirstImpl, allBuilt)
}

function sentBackLine(E: string, sentBack: StatusFacts['sentBack']): string {
  return `${gateName(E)} was sent back` +
    (sentBack ? ` on ${sentBack.date}: ${clip(sentBack.what)}` : '') +
    ' — revise it; it is signed again from gate review'
}

/** B4a: the fact that ends a revision — said once the revision is done, never before. */
function revisedLine(E: string): string {
  return `when the revision is done, record it: sisaas gate revised --phase ${E} --reason "<what changed>" — then it is judged on its outputs again`
}

function working(f: StatusFacts, E: string, buildFirstImpl: boolean, allBuilt: boolean): StatusStep {
  const s = f.stories
  const why: string[] = []

  if (f.at.revision) {
    // Never reported ready while sent back: the marks a revision would rely on were ticked BEFORE
    // the rejection, so the marks alone cannot tell a revised gate from an untouched one. The fact
    // that can is `gate revised` (B4a): it returns the gate to pending, and from there it is judged
    // on its outputs like any unsigned gate.
    why.push(sentBackLine(E, f.sentBack), revisedLine(E), ...f.gate.missing)
  } else if (E === 'implementation') {
    if (s === null) {
      why.push('no readable specs/feature_list.json — refinement writes the MVP stories into it')
    } else if (s.total - s.deferred === 0) {
      why.push('specs/feature_list.json holds no MVP story to build (none, or every row deferred)')
    } else if (buildFirstImpl) {
      const countable = s.total - s.deferred
      why.push(allBuilt
        ? (f.close.reviewReport === null
          ? `every story is built or blocked — STAGE 2 and 3 (test all, review all) end in build-review-report.md, then CLOSE`
          : `CLOSE is not ready to sign: ${f.gate.missing[0] ?? 'see gate review'}`)
        : `build-first, building: ${s.open} of ${countable} stories still open · ${s.inProgress} in progress · ` +
          `${s.done} done — stories are marked done together at CLOSE`)
      if (allBuilt && f.close.reviewReport !== null) why.push(...f.gate.missing.slice(1))
    } else {
      // Per story the gate needs every MVP story DONE — a blocked one (a second FAIL parks it
      // in_progress with a blocked_note naming its asks) is not, and is not "open" either: an
      // agent cannot move it, a decision can.
      const countable = s.total - s.deferred
      why.push(s.done < countable
        ? `building story by story: ${s.done}/${countable} done · ${s.open} open` +
          (s.blocked ? ` · ${s.blocked} blocked — a decision moves it, not an agent` : '')
        : `every story is done — the implementation gate is not ready: ${f.gate.missing[0] ?? 'see gate review'}`)
      if (s.done >= countable) why.push(...f.gate.missing.slice(1))
    }
    if (f.review?.note && buildFirstImpl) why.push(`review: ${f.review.note}`)
  } else {
    why.push(`${gateName(E)} is not ready to sign: ${f.gate.missing[0] ?? 'see gate review'}`, ...f.gate.missing.slice(1))
  }

  // The command that SHOWS what is missing. `gate review` cannot show harness-closable work —
  // `gate approve` refuses on it, `ask work` lists it — so that gap names its own command.
  let next: string
  if (f.gate.work.length && E !== TRANSITION_GATE) next = `sisaas ask work --phase ${E}`
  else if (E === 'implementation') {
    // Unfinished: build-first is not built while a story is open (blocked ones wait for CLOSE);
    // per story, any story not done — `story list` is where a blocked one shows, with its note.
    const countable = s === null ? 0 : s.total - s.deferred
    const unfinished = s === null || countable === 0 || (buildFirstImpl ? s.open > 0 : s.done < countable)
    next = unfinished ? 'sisaas story list'
      : buildFirstImpl && f.close.reviewReport === null ? 'sisaas review status'
      : 'sisaas gate review --phase implementation'
  } else next = `sisaas gate review --phase ${E}`

  return { state: 'Working', why, next }
}
