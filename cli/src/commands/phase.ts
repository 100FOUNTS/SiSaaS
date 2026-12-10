import { Command } from 'commander'
import chalk from 'chalk'
import { readState, writeState, parsePhaseArg, nextPhase, LAST_PHASE, PHASE_LABELS,
         isPhaseId, PHASE_ORDER, TRANSITION_GATE, phaseList, legacyHint, PhaseId, SiSaaSState,
         ALWAYS_HUMAN_GATES } from '../lib/state'

export function skipPhase(state: SiSaaSState, phase: PhaseId, reason: string, at = new Date().toISOString()): boolean {
  if (state.gates[phase] === 'approved') return false
  // A documented import brings its own Strategy evidence and still needs a human transition.
  if (ALWAYS_HUMAN_GATES.includes(phase) && !(reason === 'imported' && state.imported)) return false
  state.gates[phase] = 'skipped'
  state.gate_log.push({ phase, status: 'skipped', reason, skipped_at: at })

  if (phase !== state.current_phase || phase === LAST_PHASE) return false
  state.current_phase = nextPhase(phase)
  return true
}

export const phaseCommand = new Command('phase')
  .description('Manage individual phases')

phaseCommand
  .command('skip <name>')
  .description('Mark a phase as skipped in state.json, by name (use when you already have that work done)')
  .action((phaseArg: string) => {
    const phaseNum = parsePhaseArg(phaseArg)

    if (phaseNum === null) {
      // This read `Phase must be 0–${LAST_PHASE}` — a range built from a constant that
      // is now the NAME 'growth', so it printed "Phase must be 0–growth, or 4b for
      // Design" and taught the numbering the rename removed. Every other command already
      // translates; this one was missed because nothing runs it.
      const hint = legacyHint(phaseArg)
      if (hint) {
        console.log(chalk.red(`❌ '${phaseArg}' — phases are named, not numbered.`))
        console.log(chalk.yellow(`   Did you mean: ${hint}`))
      } else {
        console.log(chalk.red('❌ Phase must be one of:'))
        console.log(chalk.gray('   ' + phaseList()))
      }
      console.log(chalk.cyan(`   Re-run with the phase by name: sisaas phase skip ${hint ?? '<phase>'}`))
      process.exit(1)
    }

    const state = readState()
    const key   = phaseNum
    // (No "Unknown gate" check: readState builds every gate from INITIAL_STATE — see gate.ts `approve`.)

    const current = state.gates[key]

    if (current === 'approved') {
      console.log(chalk.yellow(`⚠️  Phase ${phaseNum} is already approved — cannot mark as skipped`))
      console.log(chalk.gray('   Approved gates cannot be downgraded. Use gate reject if you need to reset it.'))
      return
    }

    if (current === 'skipped') {
      console.log(chalk.yellow(`⚠️  Phase ${phaseNum} is already skipped`))
      return
    }

    // Warn if skipping a phase the run has not reached yet.
    //
    // `phaseNum < state.current_phase` was a numeric comparison before the rename and
    // silently became a lexicographic one after it, so "is this behind us?" was answered
    // by alphabetical order. Position lives in PHASE_ORDER and nowhere else.
    const here  = PHASE_ORDER.indexOf(state.current_phase)
    const there = PHASE_ORDER.indexOf(phaseNum)
    if (there > here) {
      console.log(chalk.yellow(`⚠️  Skipping Phase ${phaseNum} (current is Phase ${state.current_phase})`))
      console.log(chalk.gray('   Future phases can be skipped. The leader will ask for minimum context when reached.'))
    }

    const advanced = skipPhase(state, phaseNum, 'phase skip')
    if (state.gates[key] !== 'skipped') {
      console.log(chalk.red(`❌ Phase ${phaseNum} requires a human to sign with sisaas gate approve --phase ${phaseNum}`))
      process.exitCode = 1
      return
    }
    if (advanced) {
      console.log(chalk.gray(`→ Advancing current phase to ${state.current_phase}`))
    }

    // A phase skip does not clear the crossing into implementation.
    if (PHASE_ORDER.indexOf(phaseNum) >= PHASE_ORDER.indexOf('implementation') && state.gates[TRANSITION_GATE] === 'pending') {
      console.log(chalk.gray('   Note: A human must approve the pending Transition Gate before implementation.'))
    }

    writeState(state)

    const phaseName = PHASE_LABELS[phaseNum] ?? 'Unknown'
    console.log('')
    console.log(chalk.green(`⏭  Phase ${phaseNum} — ${phaseName} marked as skipped`))
    console.log(chalk.gray('   The ss-leader will ask for any context it needs from this phase.'))
    console.log(chalk.gray("   Run 'sisaas status' to see the updated state."))
    console.log('')
  })

phaseCommand
  .command('list')
  .description('List all phases with their current gate status')
  .action(() => {
    const state = readState()
    console.log('')
    console.log(chalk.bold('  Phases — ' + (state.project || '(unnamed)')))
    console.log(chalk.gray('  ' + '─'.repeat(40)))

    const gateEntries = Object.entries(state.gates)
    for (const [key, value] of gateEntries) {
      const icon = value === 'approved'
        ? chalk.green('✓')
        : value === 'skipped'
        ? chalk.gray('⏭')
        : value === 'needs_revision'
        ? chalk.yellow('!')
        : chalk.gray('·')

      // TRANSITION_GATE, not the pre-rename 'transition_harness_2': `migrateGateKeys`
      // translates the old key on read, so this comparison had stopped matching anything
      // and the Transition Gate rendered as a bare '?' in every listing.
      const isTransition = key === TRANSITION_GATE
      const phaseNum = isTransition ? null : (isPhaseId(key) ? key : null)
      const label = isTransition
        ? chalk.yellow('Transition Gate')
        : phaseNum === null ? '?' : `${phaseNum} — ${PHASE_LABELS[phaseNum]}`

      const isCurrent = phaseNum !== null && phaseNum === state.current_phase

      const currentTag = isCurrent ? chalk.cyan(' ← current') : ''
      console.log(`  ${icon}  ${label}${currentTag}`)
    }
    console.log('')
  })
