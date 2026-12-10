import { Command } from 'commander'
import chalk from 'chalk'
import { isGateApproval, readState, writeState, PHASE_LABELS, CorrectionCategory, parsePhaseArg, PhaseId, ALWAYS_HUMAN_GATES,
         PHASE_ORDER, isHarness1, isPhaseId, phaseList, legacyHint, SiSaaSState } from '../lib/state'
import { captureLearning, suggestLearningPattern } from '../lib/learning'

const VALID_CATEGORIES: CorrectionCategory[] = [
  'scope', 'tech-stack', 'data-model', 'ux', 'pricing', 'market', 'language',
  'legal', 'content', 'process', 'other',
]

// Forward cascade: which phases consume each phase's output
const CASCADE_FORWARD: Record<PhaseId, PhaseId[]> = {
  preflight:      [],
  intake:         ['market', 'definition', 'backlog', 'marketing', 'viability'],
  market:         ['definition', 'business', 'marketing', 'viability'],
  definition:     ['architecture', 'design', 'backlog', 'business', 'legal', 'marketing', 'viability'],
  architecture:   ['design', 'backlog', 'legal', 'implementation', 'deploy'],
  design:         ['backlog', 'marketing', 'implementation'],
  backlog:        ['business', 'viability', 'refinement', 'implementation'],
  business:       ['viability'],
  legal:          ['backlog', 'viability', 'refinement'],
  marketing:      ['viability', 'refinement'],
  refinement:     [],
  viability:      ['refinement'],
  implementation: [],
  testing:        [],
  security:       [],
  deploy:         [],
  delivery:       [],
  growth:         [],
}

// CASCADE_FORWARD is a one-hop adjacency list, but impact is transitive: a Phase 1 segment
// change reaches Phase 6's Lean Canvas (whose first box IS the customer segment) only via
// Phase 3. The command used to print the one-hop list and nothing else, so an operator
// correcting Phase 1 saw five phases, marked five, and shipped with four stale ones —
// including the Business Plan and the Legal Checklist. Walk the graph instead.
function forwardClosure(start: PhaseId): { direct: PhaseId[]; transitive: PhaseId[] } {
  const direct = CASCADE_FORWARD[start] ?? []
  const seen = new Set<PhaseId>([start])
  const queue = [...direct]
  const all: PhaseId[] = []
  while (queue.length > 0) {
    const p = queue.shift()!
    if (seen.has(p)) continue
    seen.add(p)
    all.push(p)
    for (const next of CASCADE_FORWARD[p] ?? []) {
      if (!seen.has(next)) queue.push(next)
    }
  }
  const directSet = new Set(direct)
  return { direct, transitive: all.filter(p => !directSet.has(p)).sort((a, b) => PHASE_ORDER.indexOf(a) - PHASE_ORDER.indexOf(b)) }
}

// Backward cascade: which phases might need revisiting when this phase changes
const CASCADE_BACKWARD: Record<PhaseId, PhaseId[]> = {
  preflight:      [],
  intake:         [],
  market:         ['intake'],
  definition:     ['intake', 'market'],
  architecture:   ['definition'],
  design:         ['definition', 'architecture'],
  backlog:        ['definition', 'architecture', 'design'],
  business:       ['definition'],
  legal:          [],
  marketing:      ['intake', 'definition'],
  refinement:     [],
  viability:      [],
  implementation: [],
  testing:        [],
  security:       [],
  deploy:         [],
  delivery:       [],
  growth:         [],
}

/**
 * Which of these phases had a gate signed today.
 *
 * A `gate_log` entry dated today is a gate that was signed inside the run still
 * going on — which is the only observable the harness has for "this correction is
 * being filed mid-run". Twelve corrections were filed in one day and every one of
 * them reopened a phase that had closed hours earlier: market signed in the morning
 * and reopened by the India correction, architecture and design signed and reopened
 * by the parity correction three hours later. The run never reached a stable point.
 *
 * The command warns and does not refuse. The founder may hold the one kind of
 * correction that cannot wait, and a command that blocks the legitimate case is a
 * command people learn to route around — after which it protects nothing. What it
 * can do is name the distinction, because that is the part nobody applies unprompted.
 *
 * Dates are compared as UTC day strings on both sides: `approved_at` is an ISO
 * timestamp and the correction log writes `toISOString().split('T')[0]`, so the two
 * agree with each other even where neither agrees with the operator's local midnight.
 */
function gatesSignedToday(state: SiSaaSState, phases: PhaseId[]): { phase: PhaseId; by: string }[] {
  const today = new Date().toISOString().slice(0, 10)
  const wanted = new Set(phases)
  // gate_log is append-only and chronological, so the last matching entry per phase
  // is the current signature — an earlier one may be a re-approval of the same phase.
  const latest = new Map<PhaseId, string>()
  for (const entry of state.gate_log ?? []) {
    if (!isPhaseId(entry.phase) || !wanted.has(entry.phase)) continue
    if (!isGateApproval(entry) || !entry.approved_at?.startsWith(today)) continue
    latest.set(entry.phase, entry.approved_by || 'unknown')
  }
  return [...latest.entries()]
    .map(([phase, by]) => ({ phase, by }))
    .sort((a, b) => PHASE_ORDER.indexOf(a.phase) - PHASE_ORDER.indexOf(b.phase))
}

export const correctCommand = new Command('correct')
  .description('Log a correction in a phase and show cascade impact')
  .requiredOption('--phase <name>', 'Phase being corrected, by name (e.g. legal) — numbers are rejected')
  .requiredOption('--what <text>', 'One-line description of what was corrected')
  .option('--apply <phases>', 'Comma-separated phase names to mark as needs_revision (e.g. backlog,marketing)')
  .option('--category <category>', `Correction category: ${VALID_CATEGORIES.join(', ')}`, 'other')
  .option('--pattern <text>', 'Short identifier for the recurring pattern (e.g. "underestimated-cost"), used for ss-learn tag matching', '')
  .option('--immaterial', 'Log only: a figure moved but no conclusion did. Touches no gate; the corrected phase is re-sealed at its next signature (human, if it is on the floor)')
  .action((opts: { phase: string; what: string; apply?: string; category: string; pattern: string; immaterial?: boolean }) => {
    const state = readState()
    // parsePhaseArg, not parseInt — "4b" and "4.5" both parse to 4 under parseInt, so
    // `--phase 4b` would log the correction against Architecture instead of Design System.
    const phaseNum = parsePhaseArg(opts.phase)

    if (phaseNum === null || !isHarness1(phaseNum)) {
      const hint = legacyHint(opts.phase)
      if (hint) {
        console.log(chalk.red(`❌ '--phase ${opts.phase}' — phases are named, not numbered.`))
        console.log(chalk.yellow(`   Did you mean: ${hint}`))
        console.log(chalk.gray('   (documents written before 2026-08-10 say "Phase N"; that numbering is historical)'))
      } else if (opts.phase === 'implementation' || opts.phase === 'testing' ||
                 opts.phase === 'security' || opts.phase === 'deploy') {
        // Naming the right route instead of only refusing. A command that says "no" without
        // saying what to do sends the reader looking for a phase that will be accepted, and
        // 2026-09-10 an implementer was told by its own tasks.md to run exactly this. It
        // refused to improvise — logging against `refinement` would have put a false record in
        // the correction log and could have marked gates needs_revision — and reported the
        // conflict instead. That was right, and it should not have cost it the round trip.
        console.log(chalk.red(`❌ '${opts.phase}' cannot be corrected this way, and it is not an oversight.`))
        console.log('')
        console.log(chalk.gray('   `correct` un-signs a phase GATE and cascades to the phases that consume its'))
        console.log(chalk.gray('   output. Implementation has no single gate — it has one receipt per story, and'))
        console.log(chalk.gray('   un-signing "implementation" would mean un-signing every story at once.'))
        console.log('')
        console.log(chalk.bold('   To amend a requirement of a story that is already closed:'))
        console.log('')
        console.log(chalk.gray('     1. append the record to BOTH specs — the story being amended and the story'))
        console.log(chalk.gray('        doing the amending. Append-only: the original text stays verbatim, so a'))
        console.log(chalk.gray('        reader can see what the requirement said when it was signed.'))
        console.log(chalk.gray('     2. say which it is. A requirement whose BEHAVIOUR changes is AMENDED. One'))
        console.log(chalk.gray('        that was a scope statement, true when written and still true about its'))
        console.log(chalk.gray('        own story, is SUPERSEDED — those need different words.'))
        console.log(chalk.gray('     3. assert the record with a test, so it cannot rot. `prove-red` reverts the'))
        console.log(chalk.gray('        spec files it declares, so that test goes genuinely red.'))
        console.log('')
        console.log(chalk.gray('   Check that both specs carry the record, state what still applies,'))
        console.log(chalk.gray('   and retain the original text.'))
        console.log('')
        console.log(chalk.gray('   Editing the assertion that pins a closed requirement, without a record, is the'))
        console.log(chalk.gray('   one thing this refusal exists to prevent.'))
        console.log(chalk.gray('   (Then the receipt of the amending story records it: sisaas receipt seal --story <id> …)'))
      } else {
        console.log(chalk.red('❌ --phase must be one of:'))
        console.log(chalk.gray('   ' + phaseList()))
      }
      if (hint || !(opts.phase === 'implementation' || opts.phase === 'testing' || opts.phase === 'security' || opts.phase === 'deploy')) {
        console.log(chalk.cyan(`   Re-run with a Harness 1 phase, by name: sisaas correct --phase ${hint ?? '<phase>'} --what "…"`))
      }
      process.exit(1)
    }

    const category = VALID_CATEGORIES.includes(opts.category as CorrectionCategory)
      ? (opts.category as CorrectionCategory)
      : 'other'
    if (opts.category !== category) {
      console.log(chalk.yellow(`⚠️  Unknown category "${opts.category}" — using "other". Valid: ${VALID_CATEGORIES.join(', ')}`))
    }

    // `--immaterial` and `--apply` contradict each other by definition: one says nothing
    // downstream is wrong, the other names what is.
    if (opts.immaterial && opts.apply) {
      console.log(chalk.red('❌ --immaterial and --apply contradict: an immaterial correction marks nothing.'))
      console.log(chalk.gray('   Drop --immaterial if a downstream phase is now wrong; drop --apply if it is not:'))
      console.log(chalk.cyan(`   sisaas correct --phase ${opts.phase} --what "…" --apply ${opts.apply}`))
      console.log(chalk.cyan(`   sisaas correct --phase ${opts.phase} --what "…" --immaterial`))
      process.exit(1)
    }

    // 1. Set the corrected phase gate to needs_revision.
    //
    // Not under `--immaterial`. This step used to be unconditional, and the first `auto` run
    // showed what that costs: `architecture` refined a placeholder in `definition`'s Brief
    // (Claude API cost A$1.50 → A$1.00, contribution +1.4%, every conclusion intact) and the
    // command unsigned `definition` — a gate on the always-human floor that no agent can
    // re-sign, in the mode the founder chose precisely to remove mid-run stops. The record
    // is the point of `correct`; the flip is only right when something is now WRONG.
    const gateKey = phaseNum
    if (!opts.immaterial) state.gates[gateKey] = 'needs_revision'

    // 2. Log the correction
    const { direct: forward, transitive } = forwardClosure(phaseNum)
    const backward = CASCADE_BACKWARD[phaseNum] ?? []

    // Determine which phases to mark as needs_revision
    let toMark: PhaseId[] = []
    if (opts.apply) {
      // parsePhaseArg, never parseInt: parseInt("4b") and parseInt("4.5") both return 4,
      // so --apply 4b would silently mark Phase 4 and leave Design System untouched.
      toMark = opts.apply.split(',')
        .map(s => parsePhaseArg(s.trim()))
        .filter((n): n is PhaseId => n !== null)
    }

    let actuallyMarked = 0
    for (const p of toMark) {
      const k = p
      if (k in state.gates) {
        if (state.gates[k] === 'approved') {
          state.gates[k] = 'needs_revision'
          actuallyMarked++
        }
        // pending phases are noted in the log but not changed — they will run with correction context
      }
    }

    suggestLearningPattern(opts.pattern)

    // 3. Add to correction log
    state.correction_log.push({
      date: new Date().toISOString().split('T')[0],
      phase: phaseNum,
      what: opts.what,
      category,
      pattern: opts.pattern,
      cascade_checked: [...forward, ...transitive, ...backward],
      updates_required: toMark,
      ...(opts.immaterial ? { immaterial: true } : {}),
    })

    // A correction that reaches Phase 5 invalidates the MVP backlog freeze by definition:
    // the freeze is a signed statement about a specific set of stories, and the correction
    // is what changes that set. Leaving the flag true is the same failure class this command
    // was just fixed for — state that quietly asserts something no longer true. Found when a
    // Phase 5 re-run took the backlog from 57 to 73 MVP stories while `mvp_backlog_frozen`
    // still read `true` against the 57-story version.
    let unfroze = false
    if (state.mvp_backlog_frozen && (phaseNum === 'backlog' || toMark.includes('backlog'))) {
      state.mvp_backlog_frozen = false
      unfroze = true
    }

    writeState(state)
    // A correction is the single richest observation the harness produces — what was wrong,
    // in which phase, under which pattern tag. It reached the learning store only when a
    // Write/Edit tool call happened to touch state.json afterwards, which is not something
    // this command does or can rely on. See captureLearning for what that cost.
    captureLearning()

    if (opts.immaterial) {
      console.log('')
      console.log(chalk.green(`✅ Immaterial correction logged against ${phaseNum} — ${PHASE_LABELS[phaseNum]}`))
      console.log(chalk.gray(`   ${opts.what}`))
      console.log('')
      console.log(chalk.white('   No gate changed. correction_log carries the entry (immaterial: true).'))
      if (state.gates[gateKey] === 'approved') {
        console.log(chalk.white(`   If you edited a signed document of ${phaseNum}, its seal no longer covers what is on disk:`))
        console.log(chalk.cyan(`     sisaas gate approve --phase ${phaseNum}`) + chalk.gray('   re-seals it, and keeps the previous signature in gate_log'))
        if ((ALWAYS_HUMAN_GATES as readonly string[]).includes(phaseNum)) {
          console.log(chalk.gray("   That gate is on the always-human floor — the re-seal is the founder's, at the latest before the next human gate."))
        }
      }
      console.log('')
      return
    }

    // 4. Report
    console.log('')
    console.log(chalk.bold(`Correction logged — Phase ${phaseNum}: ${PHASE_LABELS[phaseNum]}`))
    console.log(chalk.gray(`  "${opts.what}"`))
    console.log(chalk.gray(`  category: ${category}${opts.pattern ? ` | pattern: ${opts.pattern}` : ''}`))
    console.log('')

    if (forward.length > 0) {
      console.log(chalk.bold('→ Forward impact (phases that consume this output):'))
      for (const p of forward) {
        const k = p
        const status = state.gates[k]
        const icon = status === 'needs_revision' ? chalk.yellow('⚠️ ') : chalk.gray('⬜')
        const marked = toMark.includes(p) ? chalk.yellow(' ← marked for revision') : ''
        console.log(`  ${icon} Phase ${p} — ${PHASE_LABELS[p]}${marked}`)
      }
    }

    if (transitive.length > 0) {
      console.log('')
      console.log(chalk.bold('→ Transitive impact (reached through the phases above):'))
      for (const p of transitive) {
        const k = p
        const status = state.gates[k]
        const icon = status === 'needs_revision' ? chalk.yellow('⚠️ ') : chalk.gray('⬜')
        const marked = toMark.includes(p) ? chalk.yellow(' ← marked for revision') : ''
        console.log(`  ${icon} Phase ${p} — ${PHASE_LABELS[p]}${marked}`)
      }
    }

    if (backward.length > 0) {
      console.log('')
      console.log(chalk.bold('← Backward impact (phases that may need updating):'))
      for (const p of backward) {
        const k = p
        const status = state.gates[k]
        const icon = status === 'needs_revision' ? chalk.yellow('⚠️ ') : chalk.gray('⬜')
        const marked = toMark.includes(p) ? chalk.yellow(' ← marked for revision') : ''
        console.log(`  ${icon} Phase ${p} — ${PHASE_LABELS[p]}${marked}`)
      }
    }

    // Anything --apply marked that the cascade map does not know about was previously
    // written to state.json and never printed: the footer said "9 phases marked" while the
    // report listed 5, and the operator had no way to see the other 4. Never mark silently.
    const offMap = toMark.filter(p => !forward.includes(p) && !transitive.includes(p) && !backward.includes(p))
    if (offMap.length > 0) {
      console.log('')
      console.log(chalk.bold('± Also marked (outside the cascade map, from --apply):'))
      for (const p of offMap) {
        const k = p
        const known = k in state.gates
        const icon = known ? chalk.yellow('⚠️ ') : chalk.red('❌')
        const note = known ? chalk.yellow(' ← marked for revision') : chalk.red(' ← unknown phase, ignored')
        console.log(`  ${icon} Phase ${p} — ${PHASE_LABELS[p] ?? 'unknown'}${note}`)
      }
    }

    const fullCascade = [...forward, ...transitive].sort((a, b) => PHASE_ORDER.indexOf(a) - PHASE_ORDER.indexOf(b)).join(',')

    if (toMark.length === 0) {
      console.log('')
      // The corrected phase itself was ALWAYS marked, up at step 1, whatever `--apply` says.
      // Saying "no phases marked" right after doing it is how a reader ends up believing the
      // gate is still signed when the CLI has just unsigned it — and `gate approve` is what
      // they then never re-run.
      console.log(chalk.yellow(`⚠️  ${phaseNum} is now needs_revision — its own gate was unsigned by this correction.`))
      console.log(chalk.gray(`   Re-approve it once the document is fixed: sisaas gate approve --phase ${phaseNum}`))
      console.log('')
      console.log(chalk.gray('No DOWNSTREAM phases marked for revision yet.'))
      console.log(chalk.gray('Run with --apply <phases> to mark them. To mark the full cascade:'))
      console.log(chalk.cyan(`  sisaas correct --phase ${phaseNum} --what "${opts.what}" --apply "${fullCascade}"`))
    } else {
      const pendingNoted = toMark.length - actuallyMarked
      console.log('')
      if (actuallyMarked > 0) {
        console.log(chalk.yellow(`${actuallyMarked} approved phase(s) marked as needs_revision.`))
      }
      if (pendingNoted > 0) {
        console.log(chalk.gray(`${pendingNoted} pending phase(s) noted — correction will be applied when they run.`))
      }
      if (unfroze) {
        console.log('')
        console.log(chalk.yellow('🔓 mvp_backlog_frozen was true and has been cleared.'))
        console.log(chalk.gray('   The freeze was signed over a story set this correction changes.'))
        console.log(chalk.gray('   Phase 10 must re-run to write a superseding freeze block.'))
      }
      // Under-marking is the silent failure mode of this command: the correction is logged,
      // the run continues, and an approved-but-stale phase keeps its gate signature. Only
      // approved phases matter — pending ones will read the correction when they run.
      const uncovered = [...forward, ...transitive]
        .filter(p => !toMark.includes(p))
        .filter(p => state.gates[p] === 'approved')
        .sort((a, b) => PHASE_ORDER.indexOf(a) - PHASE_ORDER.indexOf(b))
      if (uncovered.length > 0) {
        console.log('')
        console.log(chalk.red.bold(`⚠️  ${uncovered.length} phase(s) in the cascade are still approved and were NOT marked:`))
        for (const p of uncovered) console.log(chalk.red(`     Phase ${p} — ${PHASE_LABELS[p]}`))
        console.log(chalk.gray('   They keep a gate signature over content this correction invalidates.'))
        console.log(chalk.gray('   Mark them, or record why they survive the change:'))
        console.log(chalk.cyan(`     sisaas correct --phase ${phaseNum} --what "${opts.what}" --apply "${uncovered.join(',')}"`))
      }

      console.log(chalk.gray('Run "sisaas status" to see the full state.'))
    }

    // Last, deliberately: the cascade tells the operator what this correction reaches,
    // and this tells them whether now was the moment to introduce it. It is the question
    // they should still be holding when they stop reading.
    const signedToday = gatesSignedToday(state, [phaseNum, ...toMark])
    if (signedToday.length > 0) {
      console.log('')
      console.log(chalk.yellow.bold('⏱  Approved today — this correction reopens work that just closed:'))
      for (const { phase, by } of signedToday) {
        console.log(chalk.yellow(`     Phase ${phase} — ${PHASE_LABELS[phase]}`) + chalk.gray(`  (signed today by ${by})`))
      }
      console.log('')
      console.log(chalk.white('   A correction that changes SCOPE can wait for the run to reach a gate.'))
      console.log(chalk.white('   One that makes work currently in progress WRONG cannot.'))
      console.log('')
      console.log(chalk.gray('   If it is the first kind, the record is already made — correction_log keeps it,'))
      console.log(chalk.gray('   and applying it between runs costs one re-run for the whole batch instead of'))
      console.log(chalk.gray('   one per correction. Twelve in a day is what treating the first kind as the'))
      console.log(chalk.gray('   second looks like from inside.'))
      console.log('')
      console.log(chalk.gray(`   Note the gate(s) above are now needs_revision. If this one waits, re-sign`))
      console.log(chalk.gray(`   what is unchanged: sisaas gate approve --phase ${signedToday[0].phase}`))
      console.log(chalk.gray('   Nothing is blocked here. The second kind is why.'))
    }

    console.log('')
  })
