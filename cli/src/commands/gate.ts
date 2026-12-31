import { Command } from 'commander'
import { progressDir, checkpointsPath, evidencePath, openQuestionsPath } from '../lib/layout'
import { captureLearning } from '../lib/learning'
import chalk from 'chalk'
import { createHash } from 'crypto'
import { execSync } from 'child_process'
import { existsSync,
         readFileSync, appendFileSync, writeFileSync,
         statSync } from 'fs'
import { join, isAbsolute } from 'path'
import { readState, writeState, parsePhaseArg, nextPhase, LAST_PHASE, ALWAYS_HUMAN_GATES,
         PhaseId, TRANSITION_GATE, phaseList, legacyHint, isPhaseId, PHASE_ORDER, gateLogPhase,
         GateApprovalEntry, GateLogEntry, isGateApproval, gateLedger, CRITERIA_FILE, RECORD_FILE, harnessVersion,
         PHASE_LABELS, SiSaaSState, NON_BUILDING_RIGOR } from '../lib/state'
import { projectDocs, relPath, readFacts, Fact } from '../lib/facts'
import { outstandingWork, positionsAcceptedAtCrossing, unpositionedQuestions } from './ask'
import { personaRoster, personaLeaks } from '../lib/persona'
import { headCommit } from '../lib/review-git'

export const gateCommand = new Command('gate')
  .description('Manage phase gates')

// Known output documents per phase — used to build the witness manifest.
// Only files that exist at approval time are hashed; missing ones are skipped.
//
// These paths MUST match the phase map in AGENTS.md. They were left pointing at
// the pre-Sprint-13 root locations, so `existsSync` never matched and every
// gate_log entry was silently written empty — a witness manifest that witnessed
// nothing. If a phase's output moves, update it here too.
export const PHASE_OUTPUTS: Record<PhaseId, string[]> = {
  preflight: ['docs/operations/Environment Setup.md'],
  // 'Project Audit.md' only exists when project_source === 'existing'. Listing it
  // unconditionally is safe — hashOutputs skips what does not exist — and listing it
  // is required: intake's own checklist demands it for existing projects, so leaving
  // it out meant every brownfield project signed a gate over half its evidence.
  intake: ['docs/strategy/Idea Description.md', 'Project Audit.md'],
  market: ['docs/strategy/Market Intelligence.md'],
  definition: ['docs/strategy/Project Definition.md', 'docs/strategy/PRD.md'],
  // arch-boundaries.json is sealed because the pre-commit hook and the project CI ENFORCE
  // it — a config that drifts after the signature changes what gets blocked without anyone
  // signing that, and its own error message routes edits through an ADR. Safe to list
  // before it exists: hashOutputs skips absent paths.
  // stack-verification.json is deliberately NOT sealed: it is a cache of the registry that
  // `check-stack-freshness --verify` legitimately REWRITES when the snapshot expires —
  // sealing it would report every honest re-verification as drift. Its own check governs it.
  // 'Development Environment.md' is architecture's own environment file — `ss-architecture` used
  // to append a "Development Environment" section to preflight's 'Environment Setup.md' AFTER
  // preflight was signed, so `gate verify` reported an entirely correct append as drift on
  // somebody else's seal (the field run, refinement, 2026-08-28). Its own file fixed that.
  // It is deliberately NOT sealed, for the same reason 'stack-verification.json' is not: its
  // Status column is LIVE. Every ❌ becomes ✅ as the founder provisions the account, the key or
  // the domain — work that happens BETWEEN architecture's signature and the Transition Gate.
  // Sealing it made two criteria of that gate mutually unsatisfiable: `gate verify` exits 0 AND
  // 'Development Environment.md': ALL items ✅ cannot both hold, because satisfying the second is
  // what breaks the first. Found at the field run's transition gate on 2026-09-07, which had to be signed
  // with that criterion honestly unticked because there was no way to tick it.
  // Mutable state does not live inside a sealed artifact.
  architecture: ['docs/operations/Architecture.md', 'docs/operations/Architecture Decisions.md',
      'AGENTS.md', 'docs/operations/conventions.md', 'docs/operations/arch-boundaries.json'],
  // DESIGN.md is optional (only when `impeccable` is installed) — listing it costs
  // nothing when absent and means a gate witnesses it when present.
  // 'Design Decisions.md' is design's own decisions file. It exists because `ss-design`
  // Step 6 legitimately APPENDS ADRs to architecture's 'Architecture Decisions.md' after
  // architecture's gate is signed — a correct append that `gate verify` had to report as
  // drift. Giving design its own file makes the append land inside design's own seal.
  // Safe to list before any project has one: hashOutputs skips paths that do not exist.
  design: ['docs/strategy/Brand Guidelines.md', 'docs/operations/Design System.md',
      'docs/operations/Design Decisions.md', 'DESIGN.md', '.impeccable/design.json'],
  backlog: ['docs/operations/backlog.md', 'docs/strategy/Feature Tier Audit.md'],
  business: ['docs/strategy/One Pager.md', 'docs/strategy/Lean Canvas.md',
      'docs/strategy/Business Plan.md', 'docs/strategy/Risk Register.md',
      'docs/strategy/Pitch Deck Outline.md'],
  legal: ['docs/strategy/Legal Checklist.md', 'docs/strategy/R&D Register.md'],
  marketing: ['docs/strategy/Marketing GTM.md', 'docs/strategy/Video Scripts.md',
      'docs/strategy/Launch Content.md', 'docs/strategy/SEO Audit.md'],
  viability: ['docs/strategy/Viability Assessment.md'],
  // 'Open Questions.md' is where Step 3b puts the assumed position for every founder-only fact
  // the founder did not answer. It has to be sealed by this gate for the same reason the frozen
  // backlog is: the freeze is signed ON those assumptions, and a position that can drift after
  // the signature makes the signature mean less than it looks. Safe to list before any project
  // has one — hashOutputs skips paths that do not exist.
  refinement: ['docs/operations/backlog.md', 'docs/strategy/Open Questions.md'],
  implementation: [],
  testing: ['docs/operations/Testing Plan.md'],
  security: ['docs/operations/Security Audit.md'],
  // 'SUPABASE_BACKUP_PROD.md' is the written restore procedure. It is sealed here for the same
  // reason the launch checklist is: a tested procedure nobody wrote down is a procedure exactly
  // one person can run, and a written one that drifts after the gate is worse than none —
  // somebody follows it during an incident. Safe to list before it exists; hashOutputs skips
  // paths that are absent.
  deploy: ['docs/operations/Launch Checklist.md', 'SUPABASE_BACKUP_PROD.md'],
  delivery: ['Client Handoff.md', 'Operational Runbook.md', 'Client Portal.md'],
  growth: ['Growth Strategy.md', 'Growth Metrics.md'],
}


/**
 * The hard cap every phase agent states for the `## Brief` of a document it writes.
 *
 * It was a rule with no reader. Eleven agent files declare the cap; nothing measured it,
 * so two Briefs in a real project sat at 3.2 KB and 2.8 KB and were only found when an
 * agent counted by hand. The cap is the single defence against the Brief becoming the
 * document — the exact failure the convention exists to prevent — and a rule nothing
 * enforces is a rule that has already stopped applying.
 */
const BRIEF_CAP_BYTES = 2048

/** `'absent'` is a distinct result from a size, and a worse one — see `briefBytes`. */
type BriefSize = { bytes: number } | 'absent'

/**
 * Bytes of the `## Brief` section: everything between that heading and the next `## `
 * heading **or horizontal rule**, blank edges trimmed. `###` does NOT close the section — a
 * Brief may carry sub-headings, and stopping at one would under-report the very number being
 * capped.
 *
 * **The horizontal rule was missing and it over-reported by an order of magnitude.** These
 * documents separate major sections with `---`, and a `## `-only terminator walks straight
 * past it. Two documents in one run were measured as the WHOLE FILE — one at 12,520 B against
 * a 2 KB cap whose real Brief was 571 B — because after the Brief they carried only `###`
 * headings and never another `## `. Both were "fixed" by inserting a cosmetic `## ` heading
 * the author did not want, which is the tell that the measurement was wrong rather than the
 * document.
 *
 * Frontmatter is safe: its `---` delimiters sit above `## Brief` and are never reached.
 *
 * BOM and CRLF are normalised first, the same treatment `checklistFor` gives
 * CHECKPOINTS.md: otherwise the same Brief measures differently on Windows, and a size
 * that depends on who wrote the file cannot be compared against a fixed cap.
 *
 * Returns `'absent'` when there is no Brief at all. That is reported separately and more
 * loudly than an over-cap one: an over-cap Brief is a document that needs splitting,
 * while a missing Brief means every downstream reader pays full price for the document
 * and the whole read-cost convention is simply not in effect.
 */
function briefBytes(full: string): BriefSize {
  const lines = readFileSync(full, 'utf-8')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .split('\n')

  let i = lines.findIndex(l => /^##\s+Brief\b/i.test(l))
  if (i === -1) return 'absent'

  const body: string[] = []
  for (i++; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) break
    if (/^\s{0,3}(-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i])) break
    body.push(lines[i])
  }
  return { bytes: Buffer.byteLength(body.join('\n').trim(), 'utf-8') }
}

/**
 * Documents other documents treat as authoritative that no gate ever signed.
 *
 * **The instance.** Four documents in one project — `Harness Coverage.md`,
 * `Customer Segment Research.md`, `Agency Segment Research.md`, `Mobile Strategy.md` — are
 * cited by up to eleven other documents each, and appear in no gate's `sha256`. Later phases
 * read them as settled; `gate verify` cannot tell you if one changed under them, because
 * nothing sealed them in the first place.
 *
 * **Why this and not four more lines in `PHASE_OUTPUTS`.** Those four filenames are one
 * project's research side-products. Hardcoding them into the harness would be S5 in miniature
 * — a scar of this project shipped as a general rule — and the next project produces four
 * different ones that nothing would catch. The general fact is *"a document is being cited as
 * authoritative and nobody signed it"*, and that is computable in any project from what is
 * already on disk: the citations are in the documents and the signatures are in `gate_log`.
 * So `gate review` reports it, at the moment somebody is deciding whether to sign.
 *
 * A document with no citations is NOT reported: an unread file nobody depends on is not a
 * missing signature, it is a file. What makes the absence matter is that something reads it.
 */
interface UnsignedDoc {
  path: string
  /** Documents that name it. What makes an unsigned file a load-bearing one. */
  citedBy: string[]
}

function unsignedButCited(state: { gate_log?: GateLogEntry[] }, cwd: string): UnsignedDoc[] {
  const sealed = new Set<string>()
  for (const e of state.gate_log ?? []) {
    for (const p of Object.keys(isGateApproval(e) ? e.sha256 ?? {} : {})) sealed.add(p.replace(/\\/g, '/'))
  }
  // A declared output whose gate is simply not approved yet is a different fact — it has a
  // phase that will sign it. Only documents no phase even claims are reported.
  for (const list of Object.values(PHASE_OUTPUTS)) for (const p of list) sealed.add(p)

  const docs = projectDocs(cwd)
  const texts = docs.map(full => ({ rel: relPath(full, cwd), body: (() => {
    try { return readFileSync(full, 'utf-8') } catch { return '' }
  })() }))

  const out: UnsignedDoc[] = []
  for (const { rel } of texts) {
    if (sealed.has(rel)) continue
    const base = rel.split('/').pop() as string
    const citedBy = texts.filter(t => t.rel !== rel && t.body.includes(base)).map(t => t.rel)
    if (citedBy.length === 0) continue
    out.push({ path: rel, citedBy })
  }
  return out.sort((a, b) => b.citedBy.length - a.citedBy.length)
}

function hashOutputs(phaseNum: PhaseId, root = process.cwd()): Record<string, string> {
  const hashes: Record<string, string> = {}
  for (const rel of PHASE_OUTPUTS[phaseNum] ?? []) {
    const full = join(root, rel)
    if (existsSync(full)) {
      hashes[rel] = createHash('sha256').update(readFileSync(full)).digest('hex')
    }
  }
  return hashes
}

function approverIdentity(root = process.cwd()): string {
  try {
    return execSync('git config user.name', { cwd: root, stdio: 'pipe' }).toString().trim() || 'unknown'
  } catch {
    return 'unknown'
  }
}

/**
 * Records the approval in progress/current.md and progress/history.md.
 *
 * AGENTS.md tells the agent that keeping progress/ current is "your
 * responsibility" — which is a reminder, and this harness replaces reminders with
 * mechanisms everywhere else. A gate approval is the single most important event
 * in a phase, so it writes itself rather than depending on someone remembering.
 */
/**
 * Ids of founder questions still open in the registry — the ones a `[NEEDS CLARIFICATION:
 * ask:<id> …]` marker may point at. Read here rather than exported from `ask.ts` so the marker
 * rule keeps one dependency on the registry (the path), not on the registry's internals.
 */
/**
 * Ids of questions the registry has CLOSED.
 *
 * A marker naming one is not an open decision — it is text nobody updated when the answer
 * arrived. `intake` refused its own re-seal over `ask:differentiation-reverify` five days after
 * `market` closed that question with evidence, and the refusal said "the founder answers it",
 * which the founder had (the field run, 2026-08-28). Blocking is still right — the document asserts a gap
 * that no longer exists — but the instruction has to be the one that actually applies: fold the
 * recorded answer in.
 */
function closedQuestions(root = process.cwd()): Map<string, string> {
  const p = openQuestionsPath(root)
  if (!existsSync(p)) return new Map()
  try {
    const qs = (JSON.parse(readFileSync(p, 'utf-8')).questions ?? []) as
      Array<{ id: string; status?: string; closed_with?: string; answer?: string;
              assumed_position?: string }>
    // Every terminal status, not only `closed`: `ask answer` writes `answered`, `ask assume`
    // writes `assumed`, `ask close` writes `closed`. Reading one of the three is how this
    // check would pass over the exact case it was built for — `differentiation-reverify` was
    // `closed`, but the five markers beside it in the same document were `answered`.
    const done = new Set(['closed', 'answered', 'assumed'])
    return new Map(qs.filter(q => done.has(q.status ?? ''))
      .map(q => [q.id, (q.closed_with ?? q.answer ?? q.assumed_position ?? '').slice(0, 160)]))
  } catch { return new Map() }
}

function openFounderQuestionIds(root = process.cwd()): Set<string> {
  const p = openQuestionsPath(root)
  if (!existsSync(p)) return new Set()
  try {
    const qs = (JSON.parse(readFileSync(p, 'utf-8')).questions ?? []) as
      Array<{ id: string; closable_by?: string; status?: string }>
    // Any registered, still-open question carries — the registry blocks where each kind
    // must: `founder` at the next human gate (unpositioned), `harness` at its owner's gate
    // (outstanding work), `post_build` nowhere, by definition. A marker pointing at one of
    // them is a pointer to a tracked item, not a buried guess.
    return new Set(qs.filter(q => q.status !== 'closed').map(q => q.id))
  } catch { return new Set() }
}

/**
 * The `[NEEDS CLARIFICATION` markers in a phase's declared outputs, sorted the way `gate approve`
 * acts on them: `carried` (with `--by-agent`, naming a registered open founder question — the next
 * human gate carries it), `stale` (naming a question the registry already closed) and `open`.
 *
 * Lifted out of `gate approve` unchanged so `gateReadiness` asks the same question with the same
 * code: two copies of "which markers block a signature" would be the two-readers defect this file
 * already fixed once for the gate_log phase keys.
 */
function scanMarkers(phaseNum: PhaseId | null, byAgent: boolean, root = process.cwd()): {
  open: string[]; carried: string[]; stale: Array<{ entry: string; id: string; answer: string }>
} {
  const open: string[] = []
  const carried: string[] = []
  const stale: Array<{ entry: string; id: string; answer: string }> = []
  const registered = byAgent ? openFounderQuestionIds(root) : new Set<string>()
  const closed = closedQuestions(root)
  // phaseNum is null for the transition gate, which has no output documents of its
  // own — the phases behind it already refused their own markers one by one.
  for (const rel of (phaseNum == null ? [] : PHASE_OUTPUTS[phaseNum] ?? [])) {
    const full = join(root, rel)
    if (!existsSync(full)) continue
    readFileSync(full, 'utf-8').split('\n').forEach((line, i) => {
      const at = line.indexOf('[NEEDS CLARIFICATION')
      // A backtick immediately before USED to exempt the marker outright, as "the
      // convention quoting itself". A real phase agent then wrapped four live markers in
      // backticks and the gate stopped seeing them. Only the convention's own placeholders
      // are quotes — `ask:<id>` or "the question" verbatim; anything else is an open marker
      // wearing backticks.
      const quoted = line[at - 1] === '`' && /^\[NEEDS CLARIFICATION: (ask:<id>|the question)/.test(line.slice(at))
      if (at >= 0 && !quoted) {
        const entry = `${rel}:${i + 1}  ${line.trim().slice(0, 100)}`
        const ref = line.slice(at).match(/\bask:([A-Za-z0-9_-]+)/)
        if (ref && registered.has(ref[1])) carried.push(entry)
        else if (ref && closed.has(ref[1])) stale.push({ entry, id: ref[1], answer: closed.get(ref[1]) ?? '' })
        else open.push(entry)
      }
    })
  }
  return { open, carried, stale }
}

/**
 * The registered facts of kind `score`, and the one holding `state.viability_score` — or null when
 * there is nothing to check (no score, or a project without facts.json, which opted out of the
 * registry entirely). Shared by `gate approve --phase viability` and `gateReadiness`.
 */
function viabilityScoreCheck(state: SiSaaSState, root = process.cwd()): { scored: Fact[]; match: Fact | undefined } | null {
  if (typeof state.viability_score !== 'number') return null
  const registry = readFacts(root)
  if (!registry) return null
  const scored = registry.facts.filter(f => f.kind === 'score')
  return { scored, match: scored.find(f => Number(f.value) === Number(state.viability_score)) }
}

function recordApproval(root: string, label: string, phaseNum: PhaseId | null, reason?: string, advanced = true): void {
  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16)
  const who   = approverIdentity(root)
  const line  = `\n- ${stamp} — GATE APPROVED: ${label} (by ${who})` +
                (reason ? ` — ${reason}` : '')

  // ── progress/current.md ──────────────────────────────────────────────────────
  //
  // Appending was not enough, and the gap had teeth. `ss-run` opens every session with
  // "read progress/current.md to avoid repeating completed work" — so the file has to say
  // where the project IS, not only what happened to it. Appending alone left the header
  // reading `**Phase:** preflight` and "Next step when resuming: Run Phase preflight" on a
  // phase that had just been approved, with the gate line stranded at the bottom outside
  // every section. A session following the rule is walked straight back into work already
  // done — the exact failure the rule exists to prevent.
  //
  // So: rewrite the two lines that state position, then append the audit line. Both edits
  // are surgical; nothing else in the file is touched, because the rest is the human's.
  // ONLY when the project actually moved. Re-signing an EARLIER phase after `sisaas correct`
  // is not a forward step: the position header would then announce a phase the project left
  // weeks ago, in the one file every session is told to read first.
  //
  // Measured 2026-09-10 on the field run. A correction to `design` — a component had shipped a fourth
  // state its Design System table did not list — was re-approved from `implementation`. This
  // block rewrote the header to `**Phase:** legal — Legal & Compliance` while
  // `state.json.current_phase` said `implementation` the whole time, and dropped `mode`,
  // `rigor` and `testing_mode` off the same line. The caller had the correct guard already
  // (`phaseNum === state.current_phase`) and used it to decide whether to ADVANCE the state;
  // this function never received the answer.
  //
  // `check-state-claims.js` scanned 39 documents and checked ZERO claims: a phase written as
  // prose is not the `state.json.field: value` shape it looks for. Nothing else was going to
  // catch it either.
  try {
    const cur = join(progressDir(root), 'current.md')
    if (existsSync(cur) && advanced) {
      const nextId    = phaseNum === null ? null : nextPhase(phaseNum)
      const nextLabel = phaseNum === null ? 'implementation — Implementation (SDD)'
                      : nextId === null   ? 'none — Harness 1 complete'
                      : `${nextId} — ${PHASE_LABELS[nextId]}`

      let text = readFileSync(cur, 'utf-8')

      // The position header — the phase token only. Everything after the first ` · ` is the
      // project's own axis record (`mode`, `rigor`, `testing_mode`) and replacing the whole
      // line silently deleted it.
      text = text.split('\n').map(l => {
        if (!l.startsWith('**Phase:**')) return l
        const dot = l.indexOf('·')
        return dot === -1 ? `**Phase:** ${nextLabel}` : `**Phase:** ${nextLabel} ${l.slice(dot)}`
      }).join('\n')

      // The resume pointer: replace the section body, keep the heading and whatever follows.
      text = text.replace(
        /(^##\s+Next step when resuming\s*$)([\s\S]*?)(?=^##\s|\Z)/m,
        (_m, heading: string) =>
          `${heading}\n\nRun \`${nextId ?? 'implementation'}\` — ${nextLabel}. ` +
          `Read \`progress/handoff/\` first for entries addressed to it.\n\n`,
      )

      writeFileSync(cur, text + line, 'utf-8')
    }
  } catch { /* never block an approval on a logging failure */ }

  try {
    const hist = join(progressDir(root), 'history.md')
    if (existsSync(hist)) {
      const next = phaseNum === null ? 'Phase 11 (SDD)' : `Phase ${nextPhase(phaseNum)}`
      appendFileSync(hist,
        `\n## ${stamp.slice(0, 10)} — ${label} — gate approved\n` +
        `- Approved by: ${who}\n` +
        (reason ? `- Reason given: ${reason}\n` : '') +
        `- Next: ${next}\n`, 'utf-8')
    }
  } catch { /* same */ }
}

interface GateActionContext {
  root: string
  state: SiSaaSState
  log?: (message?: string) => void
  signedInPanel?: boolean
}

type ApprovalOptions = { phase: string; byAgent?: boolean; reason?: string }

function transitionScopeProblems(state: SiSaaSState): string[] {
  const missing: string[] = []
  const refinement = state.gates.refinement ?? 'pending'
  const lastRefinement = [...state.gate_log].reverse().find(entry => gateLogPhase(entry.phase) === 'refinement')
  const importedRefinement = state.imported && refinement === 'skipped' &&
    lastRefinement && !isGateApproval(lastRefinement) && lastRefinement.reason === 'imported'
  if (refinement !== 'approved' && !importedRefinement) missing.push(`refinement is ${refinement}, not approved`)
  if (state.backlog_state !== 'reconciled' && state.backlog_state !== 'frozen') {
    missing.push(`the backlog is ${state.backlog_state}, not reconciled`)
  }
  return missing
}

export function approveGate(opts: ApprovalOptions, context: GateActionContext): 'approved' | 'unchanged' | 'refused' {
    const { root, state, log = (message = '') => console.log(message) } = context

    // Did the PROJECT move, or was an earlier phase re-signed after a correction? Only the
    // first justifies rewriting the position header in progress/current.md.
    let advancedPosition = false
    let phaseNum: PhaseId | null = null
    if (opts.phase !== 'transition') {
      phaseNum = parsePhaseArg(opts.phase)
      if (phaseNum === null) {
        log(chalk.red(`❌ '--phase ${opts.phase}' — phases are named, not numbered.`))
                const hint = legacyHint(opts.phase)
                if (hint) log(chalk.yellow(`   Did you mean: sisaas gate approve --phase ${hint}`))
                else log(chalk.gray(`   ${phaseList()} · transition`))
                if (hint) log(chalk.gray('   (documents written before the rename say "Phase N"; that numbering is historical)'))
        return 'refused'
      }
    }

    const key = opts.phase === 'transition'
      ? TRANSITION_GATE
      : phaseNum

    if (key === null) {
      const hint = legacyHint(opts.phase)
      log(chalk.red(`❌ '--phase ${opts.phase}' — phases are named, not numbered.`))
      if (hint) log(chalk.yellow(`   Did you mean: sisaas gate approve --phase ${hint}`))
      else log(chalk.gray('   ' + phaseList()))
      return 'refused'
    }

    // An "Unknown gate" refusal stood here, and in `reject`, `review` and `phase skip`. It could
    // not fire: `key` is a phase name or `transition`, and readState builds `gates` from
    // migrateGateKeys, which starts from every gate in INITIAL_STATE. Found by the refusal
    // burn-down (B6, 2026-10-05) — a refusal with no way out that nothing can reach.

    // ── Harness-closable work blocks its owner's gate, and `refinement` absolutely ──────────
    //
    // Measured, in one run: three gaps this harness could have closed itself reached the final
    // gate. Each was recorded honestly — "open decision", "genuine gap", "the desk-research
    // pass is runnable by anyone" — and each honest record was indistinguishable from having
    // resolved it. Together they held the plan-quality composite roughly seven points below
    // where a free afternoon would have put it, and the founder could not tell which gaps were
    // closable without asking directly.
    //
    // Naming them at the end ("this could have been closed and was not") repeats the defect one
    // layer up: another honest record that forces nothing. So the block lands in two places.
    // The owner's gate is where closing is cheapest, with the phase's context still loaded.
    // `refinement` is the floor: scope freezes there, and a scope frozen over work nobody did
    // is frozen over a number nobody had to accept.
    //
    // The escape is `ask reclassify`, never a `--reason` flag, deliberately: a reason records
    // that somebody wanted through, while a reclassification records a claim about the world —
    // that this genuinely needs a human, or genuinely cannot be known before build — which is
    // reviewable later and wrong in a way that shows.
    {
      const outstanding = outstandingWork(root)
      const mine = outstanding.filter(w => w.owner === String(key))
      const hits = key === 'refinement' ? outstanding : mine
      if (hits.length) {
        const isFloor = key === 'refinement'
        log('')
        log(chalk.red(`❌ ${hits.length} item(s) of harness-closable work are still open.`))
        log('')
        for (const w of hits) {
          log(`   ${chalk.bold(w.id)}  ${chalk.gray(`owner: ${w.owner}`)}  ${chalk.cyan(w.cost ?? 'cost not recorded')}`)
          log(`     ${w.question}`)
        }
        log('')
        if (isFloor) {
          log(chalk.white('   `refinement` is the floor for all of it, not only its own: this is where'))
          log(chalk.white('   scope freezes, and a scope frozen over work nobody did is frozen over a'))
          log(chalk.white('   number nobody ever had to accept.'))
        } else {
          log(chalk.white('   This gate is where closing it is cheapest — the phase context is still loaded.'))
        }
        log('')
        log(chalk.cyan('   Do the work:   sisaas ask close --id <id> --with "<what was done, what came back>"'))
        log(chalk.cyan('   Or reclassify: sisaas ask reclassify --id <id> --closable-by founder --reason "..."'))
        log(chalk.gray('                  (post_build if it genuinely cannot be known before building)'))
        log('')
        log(chalk.gray('   There is no --reason override here on purpose. A reason records that somebody'))
        log(chalk.gray('   wanted through; a reclassification records a claim that can later be wrong.'))
        log('')
        return 'refused'
      }
    }

    // ── A founder question with NO position reaching a human gate ────────────────────────────
    //
    // Not answering is itself a decision: it decides the project proceeds without that fact. The
    // harness's job is to make that decision explicit and conservative, not to leave a blank
    // where a number belongs. `ask assume` exists for precisely this and nothing ever required
    // it — so once `closable_by: harness` began blocking, the category that genuinely needs a
    // human went on reaching the final gate as a bare open question. The original defect,
    // surviving inside its own fix.
    //
    // This binds only at the human gates, and that is the whole design: those are the moments
    // the founder is present, which is the only time a question can either be answered or
    // consciously assumed away. Blocking a phase gate would just stall an agent over something
    // no agent may decide.
    if ((ALWAYS_HUMAN_GATES as readonly string[]).includes(String(key))) {
      const blanks = unpositionedQuestions(root)
      if (blanks.length) {
        log('')
        log(chalk.red(`❌ ${blanks.length} founder question(s) reach this gate with no position at all.`))
        log('')
        for (const q of blanks) {
          log(`   ${chalk.bold(q.id)}  ${chalk.gray(`asked by ${q.askedBy}`)}` +
                      (q.blocks ? chalk.red(`  blocks ${q.blocks}`) : ''))
          log(`     ${q.question}`)
        }
        log('')
        log(chalk.white('   Signing here records that the project proceeds without these facts.'))
        log(chalk.white('   That is allowed. What is not allowed is proceeding without SAYING so:'))
        log(chalk.white('   a blank and a deliberate worst-case reading look identical downstream,'))
        log(chalk.white('   and only one of them can be audited later.'))
        log('')
        log(chalk.cyan('   Answer it:  sisaas ask answer --id <id> --answer "..."'))
        log(chalk.cyan('   Or assume:  sisaas ask assume --id <id> \\'))
        log(chalk.cyan('                 --position "<the branch taken>" --revisit "<what flips it>"'))
        log('')
        log(chalk.gray('   Take the branch that is WORSE for the project. A conservative position makes'))
        log(chalk.gray('   the worst case explicit and reversible; assuming a FACT nobody gave is'))
        log(chalk.gray('   inventing evidence, which is why this asks for a position and not a value.'))
        log('')
        return 'refused'
      }
    }

    // ── The score that decides the crossing must be IN the registry ─────────────────────────
    //
    // `state.json.viability_score` is the most consequential number a run produces: it is what
    // the founder weighs at the transition gate, and the only number a phase agent will quote
    // without re-deriving. It was also outside `facts.json` in every project measured — no
    // `kind` described a score until one was added — so `facts verify` never checked a single
    // quote of it, in any document, ever.
    //
    // What that cost, measured: `progress/current.md` briefed the next phase with **51.30**
    // while `state.json` held **68.45** after five re-runs. Seventeen points, in the file every
    // phase agent is told to read FIRST, past three verifiers — `gate verify` seals declared
    // phase outputs and that file is not one, `check-state-claims` reads assertions of the form
    // `state.json.x: v` and the briefing wrote it as prose, and `facts verify` had nothing to
    // compare against because the score was not a fact.
    //
    // Registering it is what puts every future quote of it under `value-mismatch`, which is an
    // error code. This blocks only when the project keeps a registry at all: a project without
    // `facts.json` has opted out of the mechanism entirely, and that is a different decision.
    if (key === 'viability') {
      const check = viabilityScoreCheck(state, root)
      if (check) {
        const { scored, match } = check
        if (!match) {
          log('')
          log(chalk.red(`❌ state.json.viability_score is ${state.viability_score} and no registered fact holds that value.`))
          log('')
          if (scored.length) {
            log(chalk.white('   Registered scores:'))
            for (const f of scored) log(chalk.gray(`     · ${f.id} = ${f.value}  (${f.label})`))
            log('')
            log(chalk.white('   One of them is presumably the headline. Say which, by making it match.'))
          } else {
            log(chalk.white('   The registry holds no fact of kind `score` at all.'))
          }
          log('')
          log(chalk.white('   This is the number the founder weighs at the crossing, and the one number a'))
          log(chalk.white('   later phase will quote without re-deriving. Outside the registry, nothing'))
          log(chalk.white('   compares a quote of it to anything — which is how a briefing carried a score'))
          log(chalk.white('   seventeen points stale through five re-runs, read by every agent that opened it.'))
          log('')
          log(chalk.cyan('   sisaas facts set --id viability_score --label "Viability score" \\'))
          log(chalk.cyan(`                    --kind score --unit "" --value ${state.viability_score} \\`))
          log(chalk.cyan('                    --owner viability --grade computed'))
          log('')
          log(chalk.gray('   Scoring two composites is fine — register both, and point this one at the'))
          log(chalk.gray('   headline. What is not fine is the headline existing only in state.json.'))
          log('')
          return 'refused'
        }
      }
    }

    if (state.gates[key] === 'approved') {
      // Already approved is not always "nothing to do". `gate verify` compares the
      // sealed hashes against disk and, when a document has moved, its remedy line
      // reads "re-approve the gate to re-sign it" — which this branch used to refuse,
      // so the tool forbade the fix it recommended and drift could never be cleared
      // honestly. Rejecting first is not the answer either: a rejection means the work
      // failed, not that a later phase legitimately amended the content.
      //
      // So: a re-approval is allowed **only when the seal no longer matches disk**,
      // and it says so. An approved gate whose documents are untouched still returns.
      const sealed = (state.gate_log ?? []).filter(isGateApproval).filter(e => gateLogPhase(e.phase) === String(key))
      const last   = sealed.length ? sealed[sealed.length - 1] : null
      const now    = phaseNum !== null ? hashOutputs(phaseNum, root) : {}
      const moved  = last
        ? Object.entries(now).filter(([f, h]) => last.sha256?.[f] !== h)
        : []
      // The other reason a seal can be stale: the manifest's COMPOSITION changed. When a
      // document leaves PHASE_OUTPUTS — because the harness decided it carries state rather
      // than signed content — the old manifest still holds its hash, and `gate verify` keeps
      // enforcing a seal the harness no longer intends. `moved` cannot see that: a dropped
      // file is absent from `now`, so it compares against nothing and looks unchanged.
      // Found at the field run on 2026-09-07: 'Development Environment.md' was unsealed (CATEDRA §135)
      // and the fix could not be applied to the one project that needed it, because this
      // branch reported "nothing to re-seal" over a manifest that was exactly wrong.
      const dropped = last ? Object.keys(last.sha256 ?? {}).filter(f => !(f in now)) : []

      // An approved gate with NO signature on record is the other stale seal: there is nothing
      // to compare, so this branch used to answer "already approved" and the missing signature
      // could never be added. Found 2026-10-07 on the dogfood project: `transition` read approved
      // with no gate_log entry and no transition_sha (it predates both), over a backlog that had
      // since grown an epic, and the founder's `gate approve --phase transition` did nothing.
      if (!last) {
        log(chalk.yellow(`↻ Gate ${key} reads approved, but no signature for it is on record.`))
        log(chalk.gray('   Signing now records one — who, when, and what it covers.'))
        log('')
      } else if (moved.length === 0 && dropped.length === 0) {
        log(chalk.yellow(`⚠️  Gate ${key} is already approved`))
        log(chalk.gray('   Its documents are unchanged since the signature — nothing to re-seal.'))
        return 'unchanged'
      }

      if (moved.length) {
        log(chalk.yellow(`↻ Gate ${key} is approved, and ${moved.length} of its documents moved since the signature:`))
        for (const [f] of moved) log(chalk.gray(`   · ${f}`))
      }
      if (dropped.length) {
        log(chalk.yellow(`↻ Gate ${key} is approved, and ${dropped.length} document(s) it sealed are no longer phase outputs:`))
        for (const f of dropped) log(chalk.gray(`   · ${f}`))
      }
      if (last) {
        log(chalk.gray('   Re-signing so the seal covers what is on disk. The previous signature stays in gate_log.'))
        log('')
      }
    }

    // The always-human floor. `gate_mode` reduces ceremony; it never removes these
    // three. Two are there for CASCADE — `definition` feeds six phases and `refinement`
    // is where every ruling lands, so a wrong signature on either is not a diff, it is
    // redoing four phases. The third, the Transition Gate, is there for a different
    // reason and is not a phase at all: it is the boundary the hook physically enforces,
    // and the premise of the whole harness.
    //
    // Changed 2026-08-10: `legal` and `viability` left this list by founder decision, with
    // the dissent recorded in CATEDRA §68/§103 and in `ALWAYS_HUMAN_GATES` itself. Both are
    // still human-signed under `supervised`, which is the default — this floor is what binds
    // in `auto` only.
    if (opts.byAgent && ALWAYS_HUMAN_GATES.includes(key)) {
      log('')
      log(chalk.red(`⛔  ${key} cannot be approved by an agent — in any mode`))
      log('')
      // Keyed by the CURRENT gate ids. They were `phase_07` / `phase_09` /
      // `transition_harness_2` until this was fixed, so every lookup missed and the
      // floor's whole justification printed as the literal word "undefined" — the
      // refusal still worked, it just stopped saying why, which is the half that
      // convinces anyone. The fallback exists so a future gate added to
      // ALWAYS_HUMAN_GATES without a reason here degrades to a sentence rather than
      // to `undefined` again.
      const why: Record<string, string> = {
        definition: 'definition feeds six phases — pricing, tiers, GTM, viability all rest on it. ' +
          'Correcting it later is not a diff, it is redoing four phases, so this is the gate ' +
          'where a human reading it early is worth the most.',
        refinement: 'refinement is where every ruling lands: it decides which of two disagreeing ' +
          'documents is right, and freezes the backlog everything after it builds from. An agent ' +
          'signing its own reconciliation settles the contradictions in its own favour.',
        [TRANSITION_GATE]: 'This gate is the premise of the harness: a human commits that the business is worth building.',
      }
      log(chalk.gray(`   ${why[key] ?? 'This gate is in ALWAYS_HUMAN_GATES: being wrong on it is not reversible with a commit.'}`))
      log(chalk.gray(`   Current gate_mode: ${state.gate_mode} — the floor applies regardless.`))
      log('')
      log(chalk.white('   A human must run this without --by-agent.'))
      log('')
      return 'refused'
    }

    if (key === TRANSITION_GATE && state.imported) {
      const missing = transitionScopeProblems(state)
      if (state.rigor === NON_BUILDING_RIGOR) missing.push('Reduced rigor does not build.')
      if (missing.length) {
        for (const problem of missing) log(chalk.red(`❌ ${problem}`))
        return 'refused'
      }
    }

    // ── A signature over a question nobody answered ──────────────────────────
    //
    // The Brief convention tells every phase agent: when evidence or a founder answer is
    // missing, write the plausible default AND mark it `[NEEDS CLARIFICATION: …]` inline.
    // This is where the mark cashes out. A gate signed over an open marker converts
    // "assumed" into "decided" with nobody deciding — and the resulting document READS
    // complete, which is what makes the quiet version of this failure expensive: the gaps
    // were filled with plausible guesses and nothing distinguishes them from decisions.
    //
    // No --reason escape, deliberately — unlike the unevaluated-section case below, where
    // a missing section can be legitimate, resolving a marker is never blocked: the founder
    // answers it, the stated default is confirmed in the text, or it becomes a written
    // non-goal. All three are edits to the document, available right now.
    //
    // One carve-out, for the signature an AGENT gives. Under `gate_mode: auto` the phase
    // agents are told to batch founder questions to the next human gate — and this block,
    // reading only the documents, blocked the agent's own gate over the marker that recorded
    // exactly that batching. The run stalled at `intake` over a question no agent may decide,
    // which is the case the founder-question block above explicitly declines to stall on.
    // So: with `--by-agent`, a marker that names a REGISTERED founder question — written
    // `[NEEDS CLARIFICATION: ask:<id> — …]`, the id from `sisaas ask add --closable-by founder`
    // — is carried, not blocking. The registry is what carries it: the next human gate refuses
    // an unpositioned founder question, so nothing is decided by nobody. A marker with no
    // registered id still blocks in every mode — that is a guess with no owner.
    {
      const { open, carried, stale } = scanMarkers(phaseNum, !!opts.byAgent, root)
      if (carried.length) {
        log('')
        log(chalk.yellow(`⚑ ${carried.length} [NEEDS CLARIFICATION] marker(s) carried by the registry, not signed over — each names a registered open question:`))
        for (const c of carried) log(chalk.gray(`   ${c}`))
        log(chalk.gray('   The human gate refuses to sign while any of them has no answer and no assumed position.'))
      }
      if (stale.length) {
        log('')
        log(chalk.red(`❌ Not approved — ${stale.length} marker(s) name a question the registry has ALREADY CLOSED:`))
        for (const st of stale) {
          log(chalk.gray(`   ${st.entry}`))
          log(chalk.white(`     ${st.id} was answered: `) + chalk.gray(st.answer || '(no text recorded)'))
        }
        log('')
        log(chalk.white('   These are not open decisions — they are text nobody updated when the answer'))
        log(chalk.white('   arrived. Fold the recorded answer into the document and re-run this. Signing'))
        log(chalk.gray('   over one publishes a gap that was closed, which is the opposite defect from'))
        log(chalk.gray('   the one below and reads identically to a later phase.'))
        log(chalk.cyan(`   Replace each marker with its answer (the Edit tool, or by hand), then: sisaas gate approve --phase ${phaseNum}`))
        log('')
        return 'refused'
      }
      if (open.length) {
        log('')
        log(chalk.red(`❌ Not approved — ${open.length} open [NEEDS CLARIFICATION] marker(s) in this phase's outputs:`))
        for (const o of open) log(chalk.gray(`   ${o}`))
        log('')
        log(chalk.white('   Each closes one of three ways: the founder answers it, the stated default is'))
        log(chalk.white('   confirmed in the text, or it becomes a written non-goal. Then re-run this.'))
        log(chalk.gray('   Signing over an open one converts "assumed" into "decided" with nobody deciding.'))
        log(chalk.cyan('   A question only the founder can answer goes to the registry, and the marker names it:'))
        log(chalk.cyan(`   sisaas ask add --id <slug> --question "…" --phase ${phaseNum} --closable-by founder   →   [NEEDS CLARIFICATION: ask:<slug> — …]`))
        log(chalk.gray('   (an agent signature carries a registered one; the human gate waits for its answer or position)'))
        log('')
        return 'refused'
      }
    }

    // ── A signature over a section nobody evaluated ──────────────────────────
    //
    // This fired three times in one project: twice because an `upgrade` wiped the ticks
    // out of CHECKPOINTS.md before the gate was signed, once `--by-agent` from the start
    // with every box empty. **An unticked box is indistinguishable from a failed one to
    // whoever signs** — the two mean opposite things and render the same.
    //
    // Blocking would be wrong: a missing section and a legacy project are both legitimate,
    // and a control that refuses legitimate work gets bypassed rather than obeyed. So this
    // is the shape the rest of the harness uses for the same problem — warn loudly, and
    // ask for a reason that is recorded rather than printed.
    {
      const cl = checklistFor(phaseNum, root)
      const ticked  = cl ? cl.items.filter(i => i.startsWith('✓')).length : 0
      const partial = cl ? cl.items.filter(i => i.startsWith('~')).length : 0

      if (!cl || cl.items.length === 0 || ticked === 0) {
        log('')
        if (!cl) {
          log(chalk.yellow(`⚠️  Neither ${CRITERIA_FILE} nor ${RECORD_FILE} has a section for ${key} —`))
          log(chalk.yellow(`   this signature has no criteria behind it`))
        } else if (cl.items.length === 0) {
          log(chalk.yellow(`⚠️  The ${key} section of ${CRITERIA_FILE} holds no checklist items`))
        } else {
          log(chalk.yellow(`⚠️  The ${key} section holds ${cl.items.length} items and NONE is ticked` +
            (partial ? ` (${partial} marked ◐)` : '')))
        }
        log(chalk.gray('   An unticked box is indistinguishable from a failed one to whoever signs.'))
        log(chalk.gray('   Approving now records a signature over an unevaluated section.'))
        // Where the ticks were looked for, so "none is ticked" cannot be read as "the file
        // was not found". The two produce the same empty section and mean opposite things.
        log(chalk.gray(`   Read from: ${CRITERIA_FILE}` +
          (existsSync(evidencePath(root)) ? ` + ${RECORD_FILE}` : ` (no ${RECORD_FILE} in this project)`)))
        if (opts.reason) {
          log(chalk.white(`   Reason recorded: ${opts.reason}`))
          log('')
        } else {
          // Refuse, rather than warn and proceed.
          //
          // This block used to print "Re-run with --reason to record why it is being signed
          // anyway" and then approve on the same invocation, exit 0. The text reads as a
          // refusal with a retry instruction; the effect was a signature. Anyone who read the
          // warning and not the two lines under it believed the gate was still unsigned — and
          // re-running, the thing the message asks for, would have signed it a second time.
          //
          // A message that describes an outcome the command did not produce is worse than no
          // message. Either the sentence becomes true or it goes; it is true now.
          log(chalk.white(`   Re-run with --reason "<why>" to record why it is being signed anyway:`))
          log(chalk.cyan(`   sisaas gate approve --phase ${opts.phase} --reason "<why>"`))
          log('')
          log(chalk.red(`❌ Not approved — no reason given for signing over an unevaluated section.`))
          log(chalk.gray(`   Tick the items with their evidence in ${RECORD_FILE}, or pass --reason.`))
          return 'refused'
        }
      }
    }

    state.gates[key] = 'approved'

    // ── The commit the crossing was signed at ────────────────────────────────────────
    //
    // Build-first STAGE 3 reviews "the whole diff since the transition gate commit", and nothing
    // recorded that commit: whoever ran the review had to dig the base out of `git log`, and a
    // base reconstructed by hand is a base nobody can check. `sisaas review assess` falls back to
    // this before the first slice closes. Only a HUMAN signature reaches this line — `--by-agent`
    // on `transition` is refused above by the floor — and outside git there is no commit to
    // record, which `null` says rather than inventing one.
    if (key === TRANSITION_GATE) {
      state.transition_sha = headCommit(root)
    }

    // ── The freeze happens HERE, at the crossing, and nowhere earlier ────────────────
    //
    // It used to happen in `refinement`, four phases before anything scored whether the frozen
    // scope was the right scope. `viability` runs after `refinement`, so when it found the MVP
    // scoring below the idea — the standard reading of which is "the MVP is badly cut" — the
    // freeze rule already forbade acting on it. CATEDRA §122.
    //
    // Signing `transition` is the moment the scope must stop moving, because it is the moment
    // code starts. Freezing at that signature costs nothing and removes the ordering problem
    // entirely: `refinement` still reconciles and still binds the Change Process through
    // `reconciled`, and `viability` scores something consistent but still movable.
    if (key === TRANSITION_GATE && state.backlog_state !== 'frozen') {
      state.backlog_state = 'frozen'
      state.mvp_backlog_frozen = true
      state.mvp_backlog_frozen_at = new Date().toISOString()
      log('')
      log(chalk.bold('🔒 MVP backlog frozen'))
      log(chalk.gray('   Signing the crossing into build is what settles the scope.'))
      log(chalk.gray('   From here a story enters only through the backlog\'s Change Process.'))
    }

    // A crossing records the human decision even though it has no document manifest.
    const hashes = phaseNum === null ? {} : hashOutputs(phaseNum, root)
    const recordedReason = context.signedInPanel
      ? ['signed in panel', opts.reason].filter(Boolean).join(' — ')
      : opts.reason
    if (key === TRANSITION_GATE || Object.keys(hashes).length > 0) {
      const entry: GateApprovalEntry = {
        phase: key,
        sha256: hashes,
        approved_at: new Date().toISOString(),
        approved_by: approverIdentity(root),
        harness_version: harnessVersion(),
      }
      if (recordedReason) entry.reason = recordedReason
      state.gate_log = state.gate_log ?? []
      state.gate_log.push(entry)
    }

    if (phaseNum !== null) {
      // Advance current_phase if approving the current one.
      //
      // The guard was `phaseNum < LAST_PHASE`, which was a NUMERIC comparison and became
      // a lexicographic one the moment phases became names — with no error and no type
      // complaint, because comparing two strings is legal. 'preflight' < 'growth' is
      // false, so approving preflight, intake, market, legal, marketing, refinement,
      // viability, testing, security or implementation left `current_phase` exactly where
      // it was: eleven of eighteen phases, and `sisaas status` reporting the run had not
      // moved. There is no arithmetic to do on a name — `nextPhase` walks PHASE_ORDER and
      // already returns the same phase at the end of it, so all this guard owes is not
      // announcing an advance that did not happen.
      if (phaseNum === state.current_phase && phaseNum !== LAST_PHASE) {
        state.current_phase = nextPhase(phaseNum)
        advancedPosition = true
        log(chalk.gray(`→ Advancing to Phase ${state.current_phase}`))
      }
    }

    recordApproval(
      root,
      (opts.phase === 'transition' ? 'Transition Gate' : `Phase ${phaseNum}`) +
        (opts.byAgent ? ' [agent]' : ''),
      phaseNum, recordedReason, advancedPosition)

    writeState(state, root)
    captureLearning(root)
    log(chalk.green(`✅ Gate approved: ${key}`))
    if (key === TRANSITION_GATE) {
      log(chalk.gray(state.transition_sha
        ? `   transition_sha ${state.transition_sha.slice(0, 12)} — the base \`sisaas review assess\` measures the first build slice from`
        : '   transition_sha: null — not a git repository, so no commit marks the crossing'))
      for (const a of positionsAcceptedAtCrossing(root)) {
        log(chalk.yellow(`   Accepted without an answer: ${a.id} — ${a.position}`))
      }
    }
    log(chalk.gray(`   Run 'sisaas status' to see the full state.`))
    return 'approved'
}

gateCommand
  .command('approve')
  .description('Approve the gate for a phase')
  .requiredOption('--phase <name>', 'Phase name to approve (e.g. "definition", "viability", or "transition") — numbers are rejected')
  .option('--by-agent', 'Signal that an agent is approving, not a human (respects the always-human floor)')
  .option('--reason <text>', 'Why this gate is being signed. Recorded in gate_log and progress/history.md. Asked for when the checklist section has nothing ticked.')
  .action((opts: ApprovalOptions) => {
    if (approveGate(opts, { root: process.cwd(), state: readState() }) === 'refused') {
      console.log(chalk.gray("   Run 'sisaas status' to see the current gate and next command."))
      process.exit(1)
    }
  })

type RejectionOptions = { phase: string; reason: string }

export function rejectGate(opts: RejectionOptions, context: GateActionContext): 'rejected' | 'refused' {
    const { root, state, log = (message = '') => console.log(message) } = context

    let phaseNum: PhaseId | null = null
    if (opts.phase !== 'transition') {
      phaseNum = parsePhaseArg(opts.phase)
      if (phaseNum === null) {
        log(chalk.red(`❌ '--phase ${opts.phase}' — phases are named, not numbered.`))
                const hint = legacyHint(opts.phase)
                if (hint) log(chalk.yellow(`   Did you mean: sisaas gate reject --phase ${hint} --reason "…"`))
                else log(chalk.gray(`   ${phaseList()} · transition`))
                if (hint) log(chalk.gray('   (documents written before the rename say "Phase N"; that numbering is historical)'))
        return 'refused'
      }
    }
    const key = opts.phase === 'transition' ? TRANSITION_GATE : phaseNum

    if (key === null) {
      const hint = legacyHint(opts.phase)
      log(chalk.red(`❌ '--phase ${opts.phase}' — phases are named, not numbered.`))
      if (hint) log(chalk.yellow(`   Did you mean: sisaas gate reject --phase ${hint} --reason "…"`))
      else log(chalk.gray('   ' + phaseList()))
      return 'refused'
    }

    // (No "Unknown gate" check: see `approve` — every gate is in state.gates by construction.)

    // `needs_revision`, not `pending`. Both block the pre-commit hook, but they
    // are different facts: `pending` means nobody looked yet, `needs_revision`
    // means somebody looked and sent it back. The status existed in the type and
    // was never used — a rejected gate was indistinguishable from an untouched
    // one the moment the command finished printing.
    state.gates[key] = 'needs_revision'

    // The reason used to be a requiredOption that was printed and discarded. The
    // one thing worth keeping about a rejection is why, and it was the only thing
    // not kept. It goes into correction_log so ss-learn reads it with everything
    // else, tagged so it stays filterable.
    state.correction_log = state.correction_log ?? []
    state.correction_log.push({
      date: new Date().toISOString(),
      phase: phaseNum ?? 'refinement',   // the Transition Gate closes Harness 1
      what: opts.reason,
      category: 'gate-rejection',
      pattern: String(key),
      cascade_checked: [],
      updates_required: [],
    })

    const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16)
    const who   = approverIdentity(root)
    const label = opts.phase === 'transition' ? 'Transition Gate' : `Phase ${phaseNum}`

    try {
      const cur = join(progressDir(root), 'current.md')
      if (existsSync(cur)) {
        appendFileSync(cur, `\n- ${stamp} — GATE REJECTED: ${label} (by ${who}) — ${opts.reason}`, 'utf-8')
      }
    } catch { /* never block a rejection on a logging failure */ }

    try {
      const hist = join(progressDir(root), 'history.md')
      if (existsSync(hist)) {
        appendFileSync(hist,
          `\n## ${stamp.slice(0, 10)} — ${label} — gate rejected\n` +
          `- Rejected by: ${who}\n` +
          `- Reason: ${opts.reason}\n`, 'utf-8')
      }
    } catch { /* same */ }

    writeState(state, root)
    // A rejection is logged as a correction (category `gate-rejection`) — the same
    // observation class as `sisaas correct`, and it reached the store by the same
    // accident of a later Write/Edit, or not at all.
    captureLearning(root)

    const priors = (state.correction_log ?? [])
      .filter(c => c.category === 'gate-rejection' && c.pattern === key).length

    log('')
    log(chalk.yellow(`⬜ Gate sent back for revision: ${chalk.bold(key)}`))
    log(chalk.gray(`   Reason: ${opts.reason}`))
    log(chalk.gray(`   Recorded by ${who} in correction_log and progress/history.md`))
    if (priors > 1) {
      log('')
      log(chalk.yellow(`   ⚠️  This gate has now been rejected ${priors} times.`))
      log(chalk.gray(`   Run 'sisaas gate review --phase ${opts.phase}' to see the earlier reasons —`))
      log(chalk.gray(`   a gate that keeps coming back is usually a problem upstream of it.`))
    }
    log('')
    return 'rejected'
}

gateCommand
  .command('reject')
  .description('Reject a gate with feedback. The reason is recorded, not just printed.')
  .requiredOption('--phase <name>', 'Phase name to reject (e.g. "definition", "viability", or "transition") — numbers are rejected')
  .requiredOption('--reason <text>', 'Reason for rejection')
  .action((opts: RejectionOptions) => {
    if (rejectGate(opts, { root: process.cwd(), state: readState() }) === 'refused') {
      console.log(chalk.gray("   Run 'sisaas status' to see the current gate and next command."))
      process.exit(1)
    }
  })

/**
 * `gate revised` — the revision of a gate that was sent back is done (B4a, 2026-10-05).
 *
 * `gate reject` and `correct` set a gate to `needs_revision`, and nothing ever recorded that the
 * revision HAPPENED: the criteria a revision would rely on were ticked before the rejection, so a
 * revised gate and an untouched one looked identical on disk, and `status` correctly refused to
 * call either ready — forever. This is that fact, said by whoever did the revision, with what
 * changed. The gate goes back to `pending` and is judged on its outputs like any unsigned gate;
 * the founder (or, where gate_mode allows, an agent) still signs it with `gate approve`.
 */
gateCommand
  .command('revised')
  .description('Record that a gate sent back for revision has been revised — status judges it ready again on its outputs')
  .requiredOption('--phase <name>', 'the gate that was sent back (a phase name, or "transition")')
  .requiredOption('--reason <text>', 'what the revision changed — the answer to why it was sent back')
  .action((opts: { phase: string; reason: string }) => {
    const state = readState()
    const key = opts.phase === 'transition' ? TRANSITION_GATE : parsePhaseArg(opts.phase)
    if (key === null) {
      const hint = legacyHint(opts.phase)
      console.log(chalk.red(`❌ '--phase ${opts.phase}' is not a gate.`))
      console.log(chalk.gray(`   ${phaseList()} · transition`))
      console.log(chalk.yellow(`   Re-run with one of them, e.g.: sisaas gate revised --phase ${hint ?? 'market'} --reason "<what changed>"`))
      process.exit(1)
    }
    const from = state.gates[key]
    if (from !== 'needs_revision' && from !== 'revising') {
      console.log(chalk.red(`❌ ${key} was not sent back — it is ${from ?? 'pending'}, so there is no revision to record.`))
      console.log(chalk.gray('   What it needs before signing: sisaas gate review --phase ' + key))
      process.exit(1)
    }
    if (!opts.reason.trim()) {
      console.log(chalk.red('❌ --reason is empty. Say what the revision changed — it is the answer to why the gate was sent back.'))
      console.log(chalk.gray(`   Why it was sent back: sisaas gate review --phase ${key}`))
      process.exit(1)
    }
    state.gates[key] = 'pending'
    state.gate_revisions = [...(state.gate_revisions ?? []), {
      gate: String(key), reason: opts.reason, from, at: new Date().toISOString(), by: approverIdentity(),
    }]
    writeState(state)
    console.log('')
    console.log(chalk.green(`↻ Revision recorded: ${chalk.bold(key)} — ${opts.reason}`))
    console.log(chalk.gray('   The gate is pending again and judged on its outputs. When it is ready, it is signed:'))
    console.log(chalk.gray(`   sisaas gate approve --phase ${key}`))
    console.log('')
  })

/**
 * What each gate feeds. Used by `gate review` to answer the question the
 * checklist never does: what breaks downstream if this is approved wrong.
 *
 * Taken from the real dependency map (CATEDRA §75), not intuition. Phase 3
 * feeding six phases is why batching all validation to the end was rejected:
 * correcting it at Phase 10 is not a diff, it is redoing four phases.
 */
const FEEDS: Record<PhaseId, PhaseId[]> = {
  preflight: ['intake'],
  intake: ['market'],
  market: ['definition'],
  definition: ['architecture', 'design', 'backlog', 'business', 'legal', 'marketing', 'viability'],
  architecture: ['design', 'backlog', 'implementation'],
  design: ['backlog', 'marketing', 'implementation'],
  backlog: ['business', 'legal', 'marketing', 'refinement', 'implementation'],
  business: ['viability', 'refinement'],
  legal: ['backlog', 'viability', 'refinement'],
  marketing: ['viability', 'refinement', 'growth'],
  viability: ['refinement'],
  refinement: ['implementation'],
  implementation: ['testing'],
  testing: ['security'],
  security: ['deploy'],
  deploy: ['delivery'],
  delivery: ['growth'],
  growth: [],
}

/**
 * Which gate a `## …` heading in CHECKPOINTS.md belongs to — in either header form.
 *
 * The rename moved `template/CHECKPOINTS.md` to named sections (`## legal — Legal`), but
 * **every existing project carries its own copy of that file**, and nothing migrated them.
 * `migrateGateKeys` does this for `state.json` on read; there was no equivalent here, so on
 * any project not migrated by hand `gate review` reported "CHECKPOINTS.md has no section for
 * this gate" — a tool failing silently in the direction of looking fine, over a file that was
 * complete and correct.
 *
 * Reading tolerantly is the fix; rewriting a user's file on read is not. The legacy number is
 * translated through LEGACY_NUMBERS, the same table the CLI already uses to tell someone what
 * the number they typed used to mean.
 *
 * Returns null for a heading that is not a gate section — which is how the scanner knows the
 * previous section ended.
 */
function headingGate(line: string): string | null {
  const raw = line.replace(/^##\s+/, '').replace(/\s+/g, ' ').trim()
  if (/^transition gate\b/i.test(raw)) return TRANSITION_GATE

  // `## Phase 7 — Legal`, and `## Phase 4.5` / `## Phase 4b` for Design. Anchored on the
  // whole number token, never a prefix of it: a `\b` after "4" also matches inside "4.5",
  // which would map the Design section onto Architecture — the exact three-identity
  // collision the rename existed to kill.
  const legacy = raw.match(/^phase[ _-]*([0-9]+(?:\.[0-9]+)?b?)(?![0-9.a-z])/i)
  if (legacy) return legacyHint(legacy[1])

  const named = raw.split(/[ —-]+/)[0].toLowerCase()
  return isPhaseId(named) ? named : null
}

/**
 * Pull one gate's section out of a checklist-shaped file.
 *
 * `CHECKPOINTS.md` (the criteria) and `EVIDENCE.md` (the record) share one grammar on
 * purpose — `## <gate> — <label>` sections holding `- [x] …` items with indented
 * continuation lines — so one parser reads both and there is no second dialect to keep true.
 */
function sectionOf(file: string, wanted: string): { items: string[]; heading: string } | null {
  // Accepts an absolute path (layout-resolved callers) or a root-relative name.
  const path = isAbsolute(file) ? file : join(process.cwd(), file)
  if (!existsSync(path)) return null

  // Strip the UTF-8 BOM and normalise CRLF before splitting. Windows tooling writes both
  // by default — PowerShell's Set-Content did exactly this to CHECKPOINTS.md during a
  // Phase 4.5 run — and the failure mode is the worst kind: the parser still finds the
  // heading and reports "section found but no checklist items", which reads as "the agent
  // wrote nothing" rather than "the file has invisible bytes". An agent that trusts that
  // message rewrites work that was already correct.
  const lines = readFileSync(path, 'utf-8')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .split('\n')
  let heading = ''
  const items: string[] = []
  let inside = false

  for (const line of lines) {
    if (/^##\s/.test(line)) {
      if (inside) break                 // next section — done
      if (headingGate(line) === wanted) { inside = true; heading = line.replace(/^##\s+/, '').trim() }
      continue
    }
    if (!inside) continue
    // Accept ANY character between the brackets, not just space/x/X.
    //
    // A '[~]' line — the mark for "partially met, and here is why" — did not match, so it
    // fell through to the continuation branch below and was APPENDED to the previous item.
    // The result: the tilde item vanished, the count came out one high, and a reader was
    // shown 13 ✓ over a section holding 12 items of which one was explicitly not done.
    //
    // A checklist that renders a pending item as passed is worse than one that omits it,
    // because the omission is visible and the false tick is not.
    const m = line.match(/^\s*-\s*\[(.)\]\s*(.+)$/)
    if (m) {
      const c = m[1]
      const mark = c === 'x' || c === 'X' ? '✓' : c === ' ' ? ' ' : '~'
      items.push(`${mark}${m[2].trim()}`)
    }
    else if (items.length > 0 && /^\s{6,}\S/.test(line)) {
      // continuation of the previous item (CHECKPOINTS wraps long ones)
      items[items.length - 1] += ' ' + line.trim()
    }
  }
  return inside ? { items, heading } : null
}

/**
 * The identity of a criterion, for matching a record entry back to the item it answers.
 *
 * **A position would have been cheaper and is the one thing that must not be used.** Keyed by
 * index, an upgrade that inserts a criterion re-points every tick below it onto the wrong
 * item, silently, in the direction that reads as fine — the exact failure class this list
 * keeps finding.
 *
 * So the key is the criterion's opening words, normalised. Its OPENING words rather than all
 * of them, because a record entry carries the evidence appended to the item and the item
 * itself wraps across lines; a prefix survives both. Twelve words is long enough to be
 * distinctive and short enough to survive a copy that stopped at the end of the first line.
 * When two criteria in one section collide on that prefix the caller falls back to the whole
 * text — ambiguity is resolved by being stricter, never by picking one.
 */
function criterionKey(itemWithMark: string, words = 12): string {
  const norm = itemWithMark
    .slice(1)                          // drop the mark glyph
    .toLowerCase()
    .replace(/\*\([^)]*\)\*/g, ' ')    // the `*(evidence…)*` annotation, when it fits on one line
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  return words === 0 ? norm : norm.split(' ').slice(0, words).join(' ')
}

/**
 * The checklist for one gate, assembled from the criteria and the project's record.
 *
 * `source` says where the marks came from, and it is printed: a reader who cannot tell
 * whether a tick came from the harness's template or from the project's own record cannot
 * tell what the next `sisaas upgrade` is entitled to overwrite.
 */
interface Checklist {
  /** `${mark}${text}` per item — '✓' met, '~' evaluated and unmet, ' ' nobody looked. */
  items: string[]
  heading: string
  /** 'inline' — the legacy single-file shape · 'record' · 'mixed' — both contributed. */
  source: 'inline' | 'record' | 'mixed'
  /** Record entries matching no criterion. Reported, never dropped. */
  orphans: string[]
}

function checklistFor(phaseNum: PhaseId | null, root = process.cwd()): Checklist | null {
  const wanted: string = phaseNum === null ? TRANSITION_GATE : phaseNum

  const criteria = sectionOf(checkpointsPath(root), wanted)
  const record   = sectionOf(evidencePath(root), wanted)

  // No record file, or nothing written in it for this gate yet: the legacy shape, read
  // exactly as it was before the split existed. This is the branch every project mid-run
  // takes, and it is why adopting the record needs no migration and moves no data.
  if (criteria === null) {
    if (record === null || record.items.length === 0) return null
    return { items: record.items, heading: record.heading, source: 'record', orphans: [] }
  }
  if (record === null || record.items.length === 0) {
    return { ...criteria, source: 'inline', orphans: [] }
  }

  // ── Both exist: the criteria are the list, the record supplies the marks ────
  //
  // This direction and not the other, because the criteria file is the one that gets
  // refreshed. A criterion added by an upgrade has to appear as ☐ — nobody has looked at it
  // yet, which is true — rather than vanish because the record predates it.
  let words = 12
  const keysOf = (list: string[], w: number) => list.map(i => criterionKey(i, w))
  let critKeys = keysOf(criteria.items, words)
  if (new Set(critKeys).size !== critKeys.length) { words = 0; critKeys = keysOf(criteria.items, words) }

  // ── Matching is by PREFIX, not equality, and that is the whole fix ────────────
  //
  // Equality was wrong for every criterion shorter than `words`. A record entry carries the
  // evidence appended to the item, so its normalised text is `<criterion> <evidence…>`. Keyed
  // at a fixed 12 words, a 5-word criterion produced key `github repository created and
  // connected` while its own record entry produced `github repository created and connected
  // evaluated deliberately unmet founder decision` — seven words of evidence absorbed into the
  // key, two strings that could never be equal.
  //
  // It failed in the direction that reads as fine: no error, the item just rendered ☐, which
  // is "nobody looked" — the one state EVIDENCE.md exists to distinguish from "failed". Four of
  // eight criteria in one phase, and the same trap bit three separate phases of the same run
  // before anyone recomputed instead of reading (CATEDRA §123).
  //
  // Prefix matching is what the `criterionKey` comment above already claimed the key was for:
  // "a prefix survives both". It does now.
  const recNorms = record.items.map(i => ({ norm: criterionKey(i, 0), item: i }))
  const claimed = new Set<number>()
  const items: string[] = []
  let fromInline = 0, fromRecord = 0

  // Longest key first, so a short criterion cannot steal the entry of a longer one whose key
  // it happens to prefix. Deterministic, and the assignment is independent of criterion order.
  const order = criteria.items.map((_, i) => i).sort((a, b) => critKeys[b].length - critKeys[a].length)
  const matchFor = new Map<number, number>()   // criterion index → record index
  for (const i of order) {
    if (!critKeys[i]) continue
    const hit = recNorms.findIndex((e, j) => !claimed.has(j) && e.norm.startsWith(critKeys[i]))
    if (hit !== -1) { claimed.add(hit); matchFor.set(i, hit) }
  }

  for (let i = 0; i < criteria.items.length; i++) {
    const hit = matchFor.has(i) ? matchFor.get(i)! : -1
    if (hit !== -1) {
      items.push(recNorms[hit].item)   // the record's text is the one carrying the evidence
      fromRecord++
      continue
    }
    // Not answered by the record — so whatever the criteria file itself still says stands.
    // On a project that has been ticking CHECKPOINTS.md for weeks that is its 148 ticks, and
    // they keep counting, unmoved, while the record fills up beside them entry by entry.
    items.push(criteria.items[i])
    if (!criteria.items[i].startsWith(' ')) fromInline++
  }

  const orphans = recNorms.filter((_, j) => !claimed.has(j)).map(e => e.item)
  const source: Checklist['source'] =
    fromRecord === 0 ? 'inline' : fromInline > 0 ? 'mixed' : 'record'

  return { items, heading: criteria.heading, source, orphans }
}

/**
 * Whether a gate could be signed right now — `gate approve`'s refusals, asked without signing.
 *
 * `sisaas status` reads this to say Ready or Needs your decision, and it lives HERE, beside the
 * refusals it mirrors and calling the same functions in the same order, so the two cannot drift:
 * harness-closable work (`outstandingWork`), on the floor every unpositioned founder question
 * (`unpositionedQuestions`), the viability score's registration (`viabilityScoreCheck`), open or
 * stale markers (`scanMarkers`, with `byAgent` deciding what is carried), a checklist with nothing
 * ticked (`checklistFor`). `gate review` has no verdict of its own to reuse — it shows the facts
 * and always offers approve and reject — so two of ITS facts are added, and only these two:
 *
 *   · a criterion still ☐, which gate review renders "nobody looked". Approve signs once ONE item
 *     is ticked; a gate is not called ready over an unevaluated criterion, because under
 *     gate_mode auto the signer is an agent, and an unticked box reads to whoever signs exactly
 *     like a failed one (the checklist block in `approve` above exists for that reason);
 *   · a phase with NONE of its declared outputs on disk — gate review's ✗ on every line. One is
 *     enough: phases declare outputs only some projects produce (`Project Audit.md`, `DESIGN.md`,
 *     `SUPABASE_BACKUP_PROD.md`), and demanding all of them would hold those phases back forever.
 *
 * For the crossing it adds the conditions `hooks/check-transition-gate.js` prints as the ones to
 * meet before approving: `refinement` approved (or skipped by import) and the backlog
 * reconciled or frozen.
 *
 * Read-only. Imported projects share the scope checks with `gate approve`.
 */
export interface GateReadiness {
  ready: boolean
  /** Why it is not ready, one line each, in the order `gate approve` would refuse. */
  missing: string[]
  /** Ids of open harness-closable work the approval refuses on. */
  work: string[]
  importedWithoutViability?: boolean
}

export function gateReadiness(state: SiSaaSState, key: string, byAgent: boolean, root = process.cwd()): GateReadiness {
  const missing: string[] = []
  const phaseNum: PhaseId | null = key === TRANSITION_GATE ? null : isPhaseId(key) ? key : null
  if (phaseNum === null && key !== TRANSITION_GATE) {
    return { ready: false, missing: [`unknown gate: ${key}`], work: [] }
  }

  const outstanding = outstandingWork(root)
  const hits = key === 'refinement' ? outstanding : outstanding.filter(w => w.owner === key)
  const work = hits.map(w => w.id)
  if (hits.length) {
    missing.push(`${hits.length} item(s) of harness-closable work open: ${work.join(', ')} — approval refuses until each is closed`)
  }

  if (ALWAYS_HUMAN_GATES.includes(key)) {
    const blanks = unpositionedQuestions(root)
    if (blanks.length) {
      missing.push(`${blanks.length} founder question(s) with no answer and no position: ${blanks.map(q => q.id).join(', ')}`)
    }
  }

  if (key === 'viability') {
    try {
      const check = viabilityScoreCheck(state, root)
      if (check && !check.match) missing.push(`viability_score ${state.viability_score} is not a registered fact of kind score`)
    } catch (e) {
      missing.push(`facts.json could not be read: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const markers = scanMarkers(phaseNum, byAgent, root)
  if (markers.stale.length) {
    missing.push(`${markers.stale.length} [NEEDS CLARIFICATION] marker(s) name a question the registry already closed — ${markers.stale[0].entry}`)
  }
  if (markers.open.length) {
    missing.push(`${markers.open.length} open [NEEDS CLARIFICATION] marker(s) — ${markers.open[0]}`)
  }

  const cl = checklistFor(phaseNum, root)
  if (!cl) {
    missing.push(`no ${key} section in ${CRITERIA_FILE} or ${RECORD_FILE} — a signature with no criteria behind it`)
  } else if (cl.items.length === 0) {
    missing.push(`the ${key} section of ${CRITERIA_FILE} holds no checklist items`)
  } else {
    const met = cl.items.filter(i => i.startsWith('✓')).length
    const unevaluated = cl.items.filter(i => i.startsWith(' ')).length
    if (met === 0) missing.push(`nothing is ticked in the ${key} section (${cl.items.length} item(s))`)
    if (unevaluated > 0) missing.push(`${unevaluated} of ${cl.items.length} criteria not evaluated yet (☐ — nobody looked)`)
  }

  const declared = phaseNum === null ? [] : PHASE_OUTPUTS[phaseNum] ?? []
  if (declared.length > 0 && !declared.some(rel => existsSync(join(root, rel)))) {
    missing.push(`none of its ${declared.length} declared output(s) exists yet — ${declared[0]}${declared.length > 1 ? ', …' : ''}`)
  }

  if (key === TRANSITION_GATE) {
    missing.push(...transitionScopeProblems(state))
    if (state.imported && state.rigor === NON_BUILDING_RIGOR) missing.push('Reduced rigor does not build.')
  }

  return {
    ready: missing.length === 0, missing, work,
    ...(key === TRANSITION_GATE && state.imported && state.viability_score === null
      ? { importedWithoutViability: true } : {}),
  }
}

gateCommand
  .command('review')
  .description('Assemble everything needed to decide on a gate: checklist, outputs produced, what is missing, what depends on it, and prior rejections.')
  .requiredOption('--phase <name>', 'Phase name to review (e.g. "architecture", or "transition") — numbers are rejected')
  .action((opts: { phase: string }) => {
    const state = readState()

    let phaseNum: PhaseId | null = null
    if (opts.phase !== 'transition') {
      phaseNum = parsePhaseArg(opts.phase)
      if (phaseNum === null) {
        console.log(chalk.red(`❌ '--phase ${opts.phase}' — phases are named, not numbered.`))
                const hint = legacyHint(opts.phase)
                if (hint) console.log(chalk.yellow(`   Did you mean: sisaas gate review --phase ${hint}`))
                else console.log(chalk.gray(`   ${phaseList()} · transition`))
                if (hint) console.log(chalk.gray('   (documents written before the rename say "Phase N"; that numbering is historical)'))
        process.exit(1)
      }
    }
    const key = opts.phase === 'transition' ? TRANSITION_GATE : phaseNum
    if (key === null) {
      const hint = legacyHint(opts.phase)
      console.log(chalk.red(`❌ '--phase ${opts.phase}' — phases are named, not numbered.`))
      if (hint) console.log(chalk.yellow(`   Did you mean: sisaas gate review --phase ${hint}`))
      else console.log(chalk.gray('   ' + phaseList()))
      process.exit(1)
    }
    // (No "Unknown gate" check: see `approve` — every gate is in state.gates by construction.)

    const status = state.gates[key]
    const label  = opts.phase === 'transition' ? 'Transition Gate' : `Phase ${phaseNum}`

    console.log('')
    console.log(chalk.bold(`Gate review — ${label}`))
    console.log(chalk.gray('═'.repeat(64)))
    console.log('')
    console.log(`  status      ${status === 'approved' ? chalk.green(status)
                              : status === 'needs_revision' ? chalk.yellow(status)
                              : chalk.gray(status)}`)
    console.log(chalk.gray(`  gate_mode   ${state.gate_mode}     rigor  ${state.rigor}`))

    if (ALWAYS_HUMAN_GATES.includes(key)) {
      console.log('')
      console.log(chalk.yellow('  ⛔ Always-human gate — no agent can sign this, in any mode'))
    }

    const accepted = key === TRANSITION_GATE ? positionsAcceptedAtCrossing() : []
    if (accepted.length) {
      console.log('')
      console.log(chalk.bold('  Signing accepts these assumed positions'))
      for (const a of accepted) {
        console.log(chalk.yellow(`    ⚠ ${a.id}: ${a.position}`))
        if (a.revisit) console.log(chalk.gray(`      flips with: ${a.revisit}`))
      }
      console.log(chalk.gray('    Have the answer? sisaas ask answer --id <id> --answer "…"'))
    }

    // ── 1. What was produced ────────────────────────────────────────────────
    console.log('')
    console.log(chalk.bold('  Outputs'))
    const expected = phaseNum === null ? [] : (PHASE_OUTPUTS[phaseNum] ?? [])
    if (expected.length === 0) {
      console.log(chalk.gray('    no documents tracked for this gate'))
    } else {
      for (const rel of expected) {
        const full = join(process.cwd(), rel)
        if (!existsSync(full)) {
          console.log(`    ${chalk.red('✗')} ${rel} ${chalk.red('— missing')}`)
          continue
        }
        const st = statSync(full)
        const kb = (st.size / 1024).toFixed(1)
        const age = st.mtime.toISOString().slice(0, 10)
        // A document that exists but is nearly empty is the failure mode a
        // checklist tick never catches.
        const thin = st.size < 500
        // The Brief is only a markdown convention — measuring a .json output for one
        // would report every config file as missing a section it was never meant to have,
        // which is the kind of noise that gets a control switched off.
        const brief = rel.endsWith('.md') ? briefBytes(full) : null
        const ok = brief !== null && brief !== 'absent' && brief.bytes <= BRIEF_CAP_BYTES

        console.log(`    ${thin ? chalk.yellow('!') : chalk.green('✓')} ${rel} ` +
          chalk.gray(`${kb} KB · ${age}`) +
          (ok ? chalk.gray(` · Brief ${(brief as { bytes: number }).bytes} B ✓`) : '') +
          (thin ? chalk.yellow('  ← suspiciously small') : ''))

        if (brief === 'absent') {
          console.log(chalk.yellow(`      ✗ no '## Brief' section`) +
            chalk.gray(' — every reader of this document pays full price for it'))
        } else if (brief !== null && brief.bytes > BRIEF_CAP_BYTES) {
          console.log(chalk.yellow(`      ⚠ Brief ${brief.bytes} B`) +
            chalk.gray(` — ${brief.bytes - BRIEF_CAP_BYTES} B over the ${BRIEF_CAP_BYTES} B cap`))
          console.log(chalk.gray('        A Brief that does not fit is a document carrying more than one conclusion.'))
        }
      }
    }

    // ── 1b. What this phase leaned on that nobody signed ────────────────────
    const unsigned = unsignedButCited(state, process.cwd())
    if (unsigned.length > 0) {
      // The ones THIS phase's own outputs cite come first: they are what this signature is
      // implicitly vouching for. The rest are the project-wide count, because an unsigned
      // authority is a fact about the project, not about one gate.
      const mine = new Set<string>()
      for (const rel of expected) {
        const full = join(process.cwd(), rel)
        if (!existsSync(full) || !rel.endsWith('.md')) continue
        const body = readFileSync(full, 'utf-8')
        for (const u of unsigned) if (body.includes(u.path.split('/').pop() as string)) mine.add(u.path)
      }

      console.log('')
      console.log(chalk.bold('  Cited as authoritative, signed by nobody'))
      const shown = unsigned.filter(u => mine.has(u.path))
      for (const u of shown) {
        console.log(chalk.yellow(`    ⚠ ${u.path}`) +
          chalk.gray(`  cited by ${u.citedBy.length} document(s), including this phase's own output`))
      }
      const others = unsigned.length - shown.length
      if (shown.length === 0) {
        console.log(chalk.gray(`    none that this phase's outputs cite`))
      }
      if (others > 0) {
        console.log(chalk.gray(`    ${others} more elsewhere in the project: `) +
          chalk.gray(unsigned.filter(u => !mine.has(u.path)).slice(0, 4).map(u => u.path.split('/').pop()).join(' · ')) +
          (others > 4 ? chalk.gray(' …') : ''))
      }
      if (shown.length > 0) {
        console.log(chalk.gray('    In no gate\'s sha256 and in no phase\'s declared outputs, so `gate verify`'))
        console.log(chalk.gray('    cannot tell you if one changed under the documents that cite it. Either'))
        console.log(chalk.gray('    add it to the producing phase\'s outputs, or read it before signing this.'))
      }
    }

    // ── 1c. The factory showing through the product ─────────────────────────
    //
    // Runs here, not in a script somebody remembers to call, and not in the harness repo:
    // the leak happens in a PROJECT, against that project's own pinned personas, and
    // `gate review` is the one command already run in a project immediately before a
    // human signs. Reviewing any gate scans every document, not just this phase's — the
    // known instance sat in `architecture`'s output and would have been met, at the
    // earliest, by whoever next reviewed a gate.
    //
    // HANDOFF.md and CHECKPOINTS.md are deliberately out of scope: they are traffic
    // between phases, not deliverables, and the real project's HANDOFF carries a finding
    // ABOUT this leak, quoting it. Flagging that would be the check reporting its own
    // paperwork — exactly the noise that gets a control switched off.
    {
      const scanned = new Set(projectDocs(process.cwd()).map(f => f))
      for (const rel of expected) {
        if (!rel.endsWith('.md')) continue
        const full = join(process.cwd(), rel)
        if (existsSync(full)) scanned.add(full)
      }
      const leaks = personaLeaks(
        personaRoster(process.cwd()),
        [...scanned],
        f => relPath(f, process.cwd()),
      )
      if (leaks.length > 0) {
        const mine = new Set(expected.map(r => r.replace(/\\/g, '/')))
        console.log('')
        console.log(chalk.bold('  Agent personas inside documents'))
        for (const l of leaks) {
          const here = mine.has(l.doc)
          console.log(chalk[here ? 'red' : 'yellow'](`    ${here ? '✗' : '⚠'} ${l.doc}:${l.line}`) +
            chalk.gray(`  ${l.persona.name} — ${l.persona.role} (${l.persona.agent}${here ? ", this phase's own output" : ''})`))
          console.log(chalk.gray(`      ${l.excerpt}`))
        }
        console.log(chalk.gray("    A persona orients whoever is talking to the agent. In a document it is the"))
        console.log(chalk.gray('    factory showing through the product (§69) — one of these published to'))
        console.log(chalk.gray('    customers at /example/architecture. Delete the line; the document keeps its'))
        console.log(chalk.gray('    content. A first name with no role beside it is not matched, on purpose.'))
      }
    }

    // ── 1d. The two records of this gate ────────────────────────────────────
    const clash = gateLedger(state).find(d => d.gate === key)
    if (clash) {
      console.log('')
      console.log(chalk.red(`  ✗ gate_log and state.gates disagree about this gate`))
      console.log(chalk.gray(`    gate_log: approved ${clash.approvedAt.slice(0, 10)}  ·  state.gates: ${clash.mapStatus}`))
      console.log(chalk.gray(`    ${clash.rejectedAt === null
        ? 'No rejection is recorded between them — one of the two was hand-edited.'
        : `The last rejection (${clash.rejectedAt.slice(0, 10)}) predates the approval.`}`))
      console.log(chalk.gray('    One fact, two sources (§88). Reconcile before deciding on it.'))
    }

    // ── 2. The checklist ────────────────────────────────────────────────────
    const cl = checklistFor(phaseNum)
    console.log('')
    console.log(chalk.bold('  Checklist') + chalk.gray(cl ? `  (${cl.items.length} items)` : ''))
    if (cl) {
      // Which file the marks came from. The criteria are a refreshable template and the
      // record is the project's own; a reader deciding on a gate needs to know which of the
      // two he is looking at, and a reader deciding on an `upgrade` needs it more.
      const where = cl.source === 'record' ? `${RECORD_FILE} (criteria from ${CRITERIA_FILE})`
                  : cl.source === 'mixed'  ? `${RECORD_FILE} + ticks still in ${CRITERIA_FILE}`
                  : `${CRITERIA_FILE} — criteria and record in one file`
      console.log(chalk.gray(`    marks read from ${where}`))
    }
    if (!cl) {
      console.log(chalk.yellow(`    Neither ${CRITERIA_FILE} nor ${RECORD_FILE} has a section for this gate`))
    } else if (cl.items.length === 0) {
      console.log(chalk.gray('    section found but no checklist items'))
    } else {
      // Where a reader is sent for the full note and for the reason beside a ◐. Naming the
      // wrong one is worse than naming none: it sends somebody to look for a project's
      // evidence inside the harness's template.
      const marksFile = cl.source === 'inline' ? CRITERIA_FILE
                      : cl.source === 'record' ? RECORD_FILE
                      : `${RECORD_FILE} / ${CRITERIA_FILE}`
      for (const raw of cl.items) {
        const [mark, text] = raw.split('')
        // Three marks, three glyphs. '~' means evaluated and deliberately left
        // unmet, with its reason written next to it; '[ ]' means nobody looked.
        // Rendering both as the same empty box collapses the distinction the
        // '[~]' convention exists to carry — and it collapses it at the exact
        // moment a human is deciding whether to sign.
        const glyph = mark === '✓' ? chalk.green('✓')
                    : mark === '~'  ? chalk.yellow('◐')
                    : chalk.gray('☐')
        // A passed item's annotation is a record; an unmet or partial one is the
        // argument a human is about to weigh. Truncating the first keeps `gate
        // review` cheap without touching what the decision rests on — a
        // well-annotated section reached ~1,800 tokens a run, against the very
        // budget the "do not read all of CHECKPOINTS.md" rule protects.
        const shown = mark === '✓' && text.length > 140
          ? text.slice(0, 140).trimEnd() + chalk.gray(`… (full note in ${marksFile})`)
          : text
        console.log(`    ${glyph} ${chalk.gray(shown)}`)
      }
      if (cl.items.some(i => i.startsWith('~'))) {
        console.log('')
        console.log(chalk.yellow(`    ◐ = evaluated and left unmet on purpose, its reason beside it in ${marksFile}.`))
        console.log(chalk.gray('      Not the same as ☐, which is nobody looked. Read those reasons before signing.'))
      }
      console.log('')
      console.log(chalk.gray('    Ticks are written by hand — they record that someone'))
      console.log(chalk.gray('    claimed an item, not that it is true.'))
    }

    // ── 2b. Record entries that answer no criterion ─────────────────────────
    //
    // The failure mode of a split record is that the criteria move underneath it: a phase
    // reworded, an upgrade rewritten, an item deleted. The evidence for the old wording is
    // then evidence for a question nobody is asking any more — and re-pointing it at the
    // nearest surviving criterion would be a guess made in the direction that reads as fine.
    // So it is reported, in full, at the moment somebody is about to sign.
    if (cl && cl.orphans.length > 0) {
      console.log('')
      console.log(chalk.bold(`  In ${RECORD_FILE}, answering no current criterion`))
      for (const o of cl.orphans) {
        const text = o.slice(1)
        console.log(chalk.yellow('    ⚠ ') + chalk.gray(text.length > 100 ? text.slice(0, 100).trimEnd() + '…' : text))
      }
      console.log(chalk.gray(`    The criterion these answer was reworded or removed in ${CRITERIA_FILE}.`))
      console.log(chalk.gray('    Evidence is not re-pointed automatically — read it against the new wording.'))
    }

    // ── 3. What depends on this ─────────────────────────────────────────────
    console.log('')
    console.log(chalk.bold('  If this is wrong, what has to be redone'))
    const feeds = phaseNum === null ? [11] : (FEEDS[phaseNum] ?? [])
    if (feeds.length === 0) {
      console.log(chalk.gray('    nothing downstream'))
    } else {
      console.log(`    ${feeds.map(p => `Phase ${p}`).join(' · ')}`)
      if (feeds.length >= 4) {
        console.log('')
        console.log(chalk.yellow(`    ⚠️  ${feeds.length} phases consume this one.`))
        console.log(chalk.gray('    Correcting it later is not applying a diff — it is redoing them.'))
      }
    }

    // ── 4. Prior rejections ─────────────────────────────────────────────────
    const priors = (state.correction_log ?? [])
      .filter(c => c.category === 'gate-rejection' && c.pattern === key)
    if (priors.length > 0) {
      console.log('')
      console.log(chalk.bold(`  Previously rejected ${priors.length} time(s)`))
      for (const p of priors) {
        console.log(`    ${chalk.gray(p.date.slice(0, 10))}  ${p.what}`)
      }
    }

    // ── 5. What to run ──────────────────────────────────────────────────────
    console.log('')
    console.log(chalk.gray('─'.repeat(64)))
    if (status === 'approved') {
      console.log(chalk.green('  Already approved.') +
        chalk.gray(`  Re-check the documents with 'sisaas gate verify'.`))
    } else {
      console.log(`  ${chalk.green('approve')}  sisaas gate approve --phase ${opts.phase}`)
      console.log(`  ${chalk.yellow('reject')}   sisaas gate reject --phase ${opts.phase} --reason "..."`)
    }
    console.log('')
  })

gateCommand
  .command('verify')
  .description('Re-hash every approved phase output and compare against the gate_log witness manifest. Detects documents edited after their gate was signed.')
  .option('--phase <name>', 'Verify a single phase instead of all approved ones (by name)')
  .action((opts: { phase?: string }) => {
    const state = readState()
    const log   = (state.gate_log ?? []).filter(isGateApproval)

    if (log.length === 0) {
      console.log('')
      console.log(chalk.yellow('⚠️  gate_log is empty — nothing to verify'))
      console.log(chalk.gray('   Entries are written by `sisaas gate approve`. If phases were approved'))
      console.log(chalk.gray('   before this command existed, there is no baseline to compare against.'))
      console.log('')
      return
    }

    let only: PhaseId | null = null
    if (opts.phase) {
      only = parsePhaseArg(opts.phase)
      if (only === null) {
        console.log(chalk.red(`❌ Invalid --phase: '${opts.phase}'`))
        console.log(chalk.gray(`   ${phaseList()}`))
        console.log(chalk.cyan(`   Re-run with one of them, or without --phase to verify every signed gate: sisaas gate verify`))
        process.exit(1)
      }
    }

    console.log('')
    console.log(chalk.bold('SiSaaS — Gate witness verification'))
    console.log(chalk.gray('─'.repeat(52)))

    let drifted = 0, missing = 0, ok = 0

    // Latest entry per phase — a re-approval supersedes an earlier signature.
    //
    // Entries written before the rename carry the old key (`phase_07`, `phase_04b`,
    // `transition_harness_2`). Keyed raw, each of those stayed a phase of its own and
    // got verified as live, so a migrated project reported one warning per superseded
    // record — 27 of them on this project's first run, against 1 genuine break. A
    // control that cries wolf gets switched off, and this one was hiding the break it
    // exists to surface. Normalising through the same translation `migrateGateKeys`
    // uses collapses each old key onto its named phase, where the newest signature
    // wins on its own merits.
    const latest = new Map<PhaseId, typeof log[number]>()
    for (const e of log) {
      const key = gateLogPhase(e.phase) as PhaseId
      const prev = latest.get(key)
      if (!prev || e.approved_at > prev.approved_at) latest.set(key, { ...e, phase: key })
    }

    for (const [phase, entry] of [...latest].sort((a, b) => PHASE_ORDER.indexOf(a[0]) - PHASE_ORDER.indexOf(b[0]))) {
      if (only !== null && String(phase) !== String(only)) continue

      console.log('')
      console.log(chalk.bold(`Phase ${phase}`) + chalk.gray(`  signed ${entry.approved_at.slice(0, 10)} by ${entry.approved_by}`))

      for (const [rel, expected] of Object.entries(entry.sha256)) {
        const full = join(process.cwd(), rel)
        if (!existsSync(full)) {
          console.log(chalk.red(`  ✗ ${rel}`) + chalk.gray('  — file no longer exists'))
          missing++
          continue
        }
        const actual = createHash('sha256').update(readFileSync(full)).digest('hex')
        if (actual === expected) {
          console.log(chalk.green(`  ✓ ${rel}`))
          ok++
        } else {
          console.log(chalk.yellow(`  ⚠ ${rel}`) + chalk.gray('  — MODIFIED since the gate was signed'))
          drifted++
        }
      }
    }

    console.log('')
    console.log(chalk.gray('─'.repeat(52)))
    if (drifted === 0 && missing === 0) {
      console.log(chalk.green(`✅ ${ok} document(s) unchanged since their gate was signed`))
    } else {
      console.log(chalk.yellow(`⚠️  ${drifted} modified · ${missing} missing · ${ok} intact`))
      console.log('')
      console.log(chalk.gray('A modified document does not mean something is wrong — it means the'))
      console.log(chalk.gray('signature no longer covers what is on disk.'))
      console.log('')
      // ── The three ways this happens, because only two of them are legitimate ──────
      //
      // Nothing FORCES a re-seal when one phase edits another phase's document, and that was
      // filed as a gap. It is not one: auto-re-sealing would make the hash always match, and a
      // signature that always matches has stopped meaning "a human approved this content" and
      // started meaning "this is the current content" — which the file already tells you. This
      // report is the only thing that says somebody changed a signed document.
      //
      // What was actually missing is this: the reader is told there is drift and left to invent
      // a response. Both legitimate responses already exist as mechanisms; the third is the one
      // to refuse.
      console.log(chalk.bold('  Which of these is it?'))
      console.log('')
      console.log(chalk.white('  1 · You changed the document on purpose.'))
      console.log(chalk.gray('      Re-approve the gate — that re-signs it over the new content.'))
      console.log('')
      console.log(chalk.white('  2 · Another PHASE appended to it after its owner signed.'))
      console.log(chalk.gray('      Legitimate, and it should not land inside somebody else\'s seal. Give the'))
      console.log(chalk.gray('      appending phase its own file and list it under that phase in PHASE_OUTPUTS —'))
      console.log(chalk.gray('      the fix `design` got when it began appending ADRs to architecture\'s file.'))
      console.log('')
      console.log(chalk.white('  3 · The content is now WRONG, not merely newer.'))
      console.log(chalk.gray('      That is a correction, not a re-signature: `sisaas correct --phase <name>`'))
      console.log(chalk.gray('      so the cascade is checked, then re-approve.'))
      console.log('')
      console.log(chalk.gray('  What must not happen is the fourth: leaving the gate approved over content'))
      console.log(chalk.gray('  nobody signed. This report is the only place that is visible.'))
    }
    console.log('')
    process.exit(drifted > 0 || missing > 0 ? 1 : 0)
  })
