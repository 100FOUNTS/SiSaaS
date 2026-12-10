import { Command } from 'commander'
import chalk from 'chalk'
import { readState, writeState, Profile, PROFILE_NAMES, DEFAULT_PROFILE } from '../lib/state'
import { PROFILES, PROFILE_AXES, applyProfile, inertAxes, profileDrift, profileLabel } from '../lib/profile'

/**
 * `sisaas profile` — one word for the whole "how much process" decision.
 *
 * Before this, choosing how a project runs meant understanding seven axes and two commands
 * (`mode set`, `axis set`), with 216 combinations and nothing saying which knobs did nothing.
 * A profile sets them together and coherently; `axis set` stays for the one-off override.
 */
export const profileCommand = new Command('profile')
  .description(`How much process, in one word: ${PROFILE_NAMES.join(' | ')}`)

profileCommand
  .command('set')
  .description('Apply a profile — every axis at once. Mid-run it acts only on what has not run yet')
  .argument('<profile>', PROFILE_NAMES.join(' | '))
  .option('--reason <text>', 'Why, recorded in axis_reasons.profile', '')
  .action((name: string, opts: { reason: string }) => {
    if (!(PROFILE_NAMES as readonly string[]).includes(name)) {
      console.log(chalk.red(`❌ Profile must be one of: ${PROFILE_NAMES.join(' | ')}`))
      console.log(chalk.cyan('   Re-run with one of them, e.g.: sisaas profile set fast   (the default; what it sets: sisaas profile show)'))
      process.exit(1)
    }
    const state = readState()
    const change = applyProfile(state, name as Profile, opts.reason.trim() || `profile ${name} chosen`)
    writeState(state)

    console.log('')
    console.log(chalk.green(`✅ Profile: ${chalk.bold(name)}`) + chalk.gray(` — ${PROFILES[name as Profile].summary}`))
    if (change.axes.length === 0) console.log(chalk.gray('   Every axis already matched it.'))
    for (const c of change.axes) {
      console.log(`   ${c.axis.padEnd(20)} ${chalk.gray(c.from)} ${chalk.gray('→')} ${chalk.green(c.to)}`)
    }
    if (change.reopened.length) console.log(chalk.yellow(`   Reopened (were skipped by rigor: reduced): ${change.reopened.join(', ')}`))
    if (change.skipped.length) console.log(chalk.yellow(`   Skipped (reduced does not run them): ${change.skipped.join(', ')}`))
    if (change.keptApproved.length) console.log(chalk.gray(`   Already approved, left as is: ${change.keptApproved.join(', ')}`))
    if (state.current_phase === 'implementation' && change.axes.some(a => a.axis === 'build_shape')) {
      console.log(chalk.yellow('   implementation is in progress: the leader picks up the new shape the next time it starts or resumes it.'))
    }
    console.log('')
  })

profileCommand
  .command('show')
  .description('The profile, every axis with its effective value, and which knobs do nothing here')
  .action(() => {
    const state = readState()
    const inert = inertAxes(state)
    const drift = new Set(profileDrift(state))
    const base = state.profile ? PROFILES[state.profile] : null

    console.log('')
    console.log(chalk.bold('Profile: ') + chalk.cyan(profileLabel(state)) +
      (base ? chalk.gray(` — ${base.summary}`) : chalk.gray(` — run \`sisaas profile set ${DEFAULT_PROFILE}\` to adopt one`)))
    console.log('')
    for (const axis of PROFILE_AXES) {
      const value = String(state[axis])
      let note = ''
      if (inert[axis]) note = chalk.gray(`  inert — ${inert[axis]}`)
      else if (drift.has(axis)) note = chalk.yellow(`  override (profile says ${String(base![axis])})`)
      const shown = inert[axis] ? chalk.gray(value) : chalk.white(value)
      console.log(`  ${axis.padEnd(20)} ${shown}${note}`)
    }
    console.log('')
    console.log(chalk.gray('  Profiles:'))
    for (const p of PROFILE_NAMES) {
      const mark = p === state.profile ? chalk.green('→') : ' '
      console.log(`  ${mark} ${p.padEnd(9)} ${chalk.gray(PROFILES[p].summary)}`)
      console.log(`    ${' '.repeat(9)} ${chalk.gray('for: ' + PROFILES[p].when)}`)
    }
    console.log('')
    console.log(chalk.gray('  Always human, in every profile: definition · refinement · transition.'))
    console.log('')
  })
