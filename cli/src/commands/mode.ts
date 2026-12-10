import { Command } from 'commander'
import chalk from 'chalk'
import {
  readState, writeState, ImplementationMode, IMPLEMENTATION_MODES, BUILD_SHAPES, BuildShape,
  composeAxes, Rigor, GateMode, SiSaaSState,
} from '../lib/state'
import { inertAxes, profileLabel } from '../lib/profile'

const MODE_DESCRIPTIONS: Record<ImplementationMode, { label: string; interruptions: string; when: string }> = {
  supervised: {
    label: 'Supervised',
    interruptions: '3 per story (PROPOSE + SPEC + VERIFY)',
    when: 'New codebase, first time using SDD, high-risk stories',
  },
  semi: {
    label: 'Semi-autonomous',
    interruptions: '1 per story (VERIFY only)',
    when: 'Familiar codebase, well-defined backlog, moderate trust',
  },
  autonomous: {
    label: 'Autonomous',
    interruptions: '0 during execution (summary at end or on blocker)',
    when: 'High trust, simple stories, want maximum speed',
  },
}

function markExplicit(state: SiSaaSState, axis: string, value: string, reason?: string) {
  state.axis_origins = { ...state.axis_origins, [axis]: { value, origin: 'explicit' } }
  if (reason) state.axis_reasons = { ...state.axis_reasons, [axis]: reason }
}

/**
 * `sisaas mode set` — how often `implementation` stops per story. Kept for the habit; it is
 * `sisaas axis set implementation_mode`. `build-first` is accepted as an alias of
 * `sisaas axis set build_shape build-first`, because it shipped here first (2026-10-03).
 */
export const modeCommand = new Command('mode')
  .description('Pauses per story in implementation (supervised / semi / autonomous) — or build-first, alias of axis set build_shape')

modeCommand
  .command('set')
  .description('Set the pauses per story, or build-first')
  .argument('<mode>', [...IMPLEMENTATION_MODES, 'build-first'].join(' | '))
  .action((mode: string) => {
    const state = readState()
    if (mode === 'build-first' || mode === 'per-story') {
      const prev = state.build_shape
      state.build_shape = mode as BuildShape
      markExplicit(state, 'build_shape', mode)
      writeState(state)
      console.log('')
      console.log(chalk.green(`✅ build_shape: ${chalk.bold(mode)}`) + (prev !== mode ? chalk.gray(`  (was ${prev})`) : ''))
      console.log(chalk.gray(`   Profile: ${profileLabel(state)} — same as: sisaas axis set build_shape ${mode}`))
      console.log('')
      return
    }
    if (!(IMPLEMENTATION_MODES as readonly string[]).includes(mode)) {
      console.log(chalk.red(`❌ Mode must be: ${[...IMPLEMENTATION_MODES, 'build-first'].join(' | ')}`))
      console.log(chalk.cyan('   Re-run with one of them, e.g.: sisaas mode set supervised   (what each pauses for: sisaas mode show)'))
      process.exit(1)
    }

    const prev = state.implementation_mode
    state.implementation_mode = mode as ImplementationMode
    markExplicit(state, 'implementation_mode', mode)
    writeState(state)

    const info = MODE_DESCRIPTIONS[mode as ImplementationMode]
    console.log('')
    console.log(chalk.green(`✅ Implementation mode: ${chalk.bold(info.label)}`))
    console.log(chalk.gray(`   Interruptions: ${info.interruptions}`))
    console.log(chalk.gray(`   Best for:      ${info.when}`))
    if (prev !== mode) console.log(chalk.gray(`   Changed from:  ${prev}`))
    const inert = inertAxes(state).implementation_mode
    if (inert) console.log(chalk.yellow(`   ⚠ Inert right now: ${inert}`))
    console.log('')
  })

modeCommand
  .command('show')
  .description('Show the shape of implementation and its pauses per story')
  .action(() => {
    const state = readState()
    const mode = state.implementation_mode ?? 'supervised'
    const inert = inertAxes(state).implementation_mode

    console.log('')
    console.log(chalk.bold('Build shape: ') + chalk.cyan(state.build_shape))
    console.log(chalk.bold('Pauses per story:') + (inert ? chalk.gray(`  (inert — ${inert})`) : ''))
    for (const [key, val] of Object.entries(MODE_DESCRIPTIONS)) {
      const active = key === mode
      const icon = active ? chalk.green('→') : chalk.gray(' ')
      const label = active ? chalk.bold(val.label) : chalk.gray(val.label)
      console.log(`  ${icon} ${label}  — ${chalk.gray(val.interruptions)}`)
    }
    console.log('')
  })

/**
 * Change `rigor` or `gate_mode` after `init`.
 *
 * **These were settable exactly once, at `init`, and nowhere else.** `sisaas mode set` reaches
 * only `implementation_mode`; the two axes a founder is most likely to want to change mid-run had no
 * command at all. The documented workaround was editing `state.json` by hand — which silently
 * skips `composeAxes()` and leaves the DERIVED axes stale. A founder who hand-edits `rigor` to
 * `light` keeps `testing_mode: full` and `story_risk_default: normal`, a combination the harness
 * would never produce on its own and nothing would ever flag.
 *
 * So this routes through the same `composeAxes()` that `init` uses, and prints what it derived.
 */
export const axisCommand = new Command('axis')
  .description('Override one axis of the profile (rigor, gate_mode, build_shape, implementation_mode)')

axisCommand
  .command('set')
  .description('Set one axis; rigor and gate_mode re-derive testing_mode and story_risk_default')
  .argument('<axis>', 'rigor | gate_mode | build_shape | implementation_mode')
  .argument('<value>', 'rigor: reduced|light|full — gate_mode: human|assisted|auto — build_shape: per-story|build-first — implementation_mode: supervised|semi|autonomous')
  .requiredOption('--reason <text>', 'Why. Recorded in state.json.axis_reasons — a departure from the default without a reason is the thing this field exists to prevent')
  .action((axis: string, value: string, opts: { reason: string }) => {
    const state = readState()

    if (axis === 'build_shape' || axis === 'implementation_mode') {
      const allowed = axis === 'build_shape' ? BUILD_SHAPES : IMPLEMENTATION_MODES
      if (!(allowed as readonly string[]).includes(value)) {
        console.log(chalk.red(`❌ ${axis} must be one of: ${allowed.join(' | ')}`))
        console.log(chalk.cyan(`   Re-run with one of them: sisaas axis set ${axis} ${allowed[0]} --reason "${opts.reason}"`))
        process.exit(1)
      }
      const prev = String(state[axis])
      ;(state as unknown as Record<string, unknown>)[axis] = value
      markExplicit(state, axis, value, opts.reason)
      writeState(state)
      console.log('')
      console.log(chalk.green(`✅ ${axis} = ${chalk.bold(value)}`) + (prev !== value ? chalk.gray(`  (was ${prev})`) : ''))
      console.log(chalk.gray(`   Profile: ${profileLabel(state)} · reason recorded in axis_reasons.${axis}`))
      const inert = inertAxes(state)[axis]
      if (inert) console.log(chalk.yellow(`   ⚠ Inert right now: ${inert}`))
      console.log('')
      return
    }

    if (axis !== 'rigor' && axis !== 'gate_mode') {
      console.log(chalk.red(`❌ Axis must be: rigor | gate_mode | build_shape | implementation_mode`))
      console.log(chalk.cyan(`   Re-run with one of them: sisaas axis set <axis> ${value} --reason "${opts.reason}"   (every axis and its value: sisaas profile show)`))
      process.exit(1)
    }
    // 'supervised' is the pre-2026-10-04 name of 'human'; accept it so old habits still work.
    if (axis === 'gate_mode' && value === 'supervised') value = 'human'

    const RIGORS = ['reduced', 'light', 'full']
    const MODES  = ['human', 'assisted', 'auto']
    const valid  = axis === 'rigor' ? RIGORS : MODES
    if (!valid.includes(value)) {
      console.log(chalk.red(`❌ ${axis} must be one of: ${valid.join(' | ')}`))
      console.log(chalk.cyan(`   Re-run with one of them: sisaas axis set ${axis} ${valid[valid.length - 1]} --reason "${opts.reason}"`))
      process.exit(1)
    }

    const before = { rigor: state.rigor, gate_mode: state.gate_mode,
                     testing_mode: state.testing_mode, story_risk_default: state.story_risk_default }

    // `rigor` decides which phases run, and that decision was already spent at `init` — the
    // gates on disk ARE the phase list now. Moving between `light` and `full` is safe because
    // RIGOR_PHASES gives them the same twelve; anything involving `reduced` is not.
    if (axis === 'rigor' && (value === 'reduced' || state.rigor === 'reduced') && value !== state.rigor) {
      console.log('')
      console.log(chalk.red(`❌ Refusing: ${state.rigor} → ${value} changes WHICH phases run, and that is already on disk.`))
      console.log(chalk.gray(`   \`rigor\` is applied once, at init, to mark the phases a level does not run as skipped.`))
      console.log(chalk.gray(`   From then on the gates are the state. Editing this field activates no phase and skips none.`))
      console.log(chalk.gray(`   To change what runs: sisaas phase skip <name> · sisaas gate reject --phase <name>`))
      console.log('')
      process.exit(1)
    }

    // A DERIVED value must not survive a change to what it was derived from. `testing_mode:
    // batched` is what `light` produces; carrying it into `full` would leave the project with a
    // combination nobody chose and no origin explains — the same stale-derivation trap that
    // hand-editing state.json causes, reintroduced by the very command that exists to prevent
    // it. Caught by running this command against a real project and watching `batched` survive
    // a move back to `full`.
    //
    // So: a derived current value is discarded and re-derived. An EXPLICIT one is kept, because
    // the founder typed it and changing rigor is not a licence to overwrite that.
    const testingWasDerived = state.axis_origins?.testing_mode?.origin === 'derived'
    const testingExplicit   = state.axis_origins?.testing_mode?.origin === 'explicit'

    const next = composeAxes({
      core: state.core,
      rigor: (axis === 'rigor' ? value : state.rigor) as Rigor,
      gateMode: (axis === 'gate_mode' ? value : state.gate_mode) as GateMode,
      testing: testingWasDerived ? 'full' : state.testing_mode,
      testingExplicit,
    })

    if (axis === 'rigor') state.rigor = value as Rigor
    else                  state.gate_mode = value as GateMode
    state.testing_mode       = next.testing_mode
    state.story_risk_default = next.story_risk_default
    state.axis_origins       = { ...state.axis_origins, ...next.origins }
    state.axis_reasons       = { ...state.axis_reasons, [axis]: opts.reason }
    state.axis_origins       = { ...state.axis_origins, [axis]: { value, origin: 'explicit' } }
    writeState(state)

    const row = (k: string, a: string, b: string, derived = false) =>
      console.log(`  ${k.padEnd(20)} ${a === b ? chalk.gray(b) : chalk.gray(a) + chalk.gray(' → ') + chalk.green(b)}` +
                  (derived && a !== b ? chalk.gray('   (derived)') : ''))

    console.log('')
    console.log(chalk.green(`✅ ${axis} = ${chalk.bold(value)}`))
    row('rigor', before.rigor, state.rigor)
    row('gate_mode', before.gate_mode, state.gate_mode)
    row('testing_mode', before.testing_mode, state.testing_mode, true)
    row('story_risk_default', before.story_risk_default, state.story_risk_default, true)
    console.log('')
    console.log(chalk.gray(`  Reason recorded in axis_reasons.${axis} · profile: ${profileLabel(state)}`))
    if (axis === 'gate_mode' && value === 'auto') {
      console.log(chalk.gray(`  Under auto the agent signs where permitted. definition, refinement and`))
      console.log(chalk.gray(`  transition still require a human — --by-agent exits 1 on each.`))
    }
    console.log('')
  })
