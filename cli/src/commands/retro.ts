import { Command } from 'commander'
import chalk from 'chalk'
import { readState, writeState } from '../lib/state'

export const retroCommand = new Command('retro')
  .description('Log per-story retro metrics from Phase 11 into correction_log (category: retro)')
  .requiredOption('--story <id>', 'Story ID (e.g. story-003)')
  .option('--lines-changed <number>', 'Total lines added + removed for this story', '0')
  .option('--iterations <number>', 'Number of VERIFY iterations until approval', '1')
  .option('--bugs-found <number>', 'Bugs found by ss-mutation / visual QA for this story', '0')
  .action((opts: { story: string; linesChanged: string; iterations: string; bugsFound: string }) => {
    const state = readState()

    const linesChanged = parseInt(opts.linesChanged, 10) || 0
    const iterations = parseInt(opts.iterations, 10) || 1
    const bugsFound = parseInt(opts.bugsFound, 10) || 0

    state.correction_log.push({
      date: new Date().toISOString().split('T')[0],
      phase: 'implementation',
      what: `retro: ${opts.story} — ${linesChanged} lines changed, ${iterations} iteration(s) to approval, ${bugsFound} bug(s) found`,
      category: 'retro',
      pattern: opts.story,
      cascade_checked: [],
      updates_required: [],
    })

    writeState(state)

    console.log('')
    console.log(chalk.bold(`Retro logged — ${opts.story}`))
    console.log(chalk.gray(`  lines changed: ${linesChanged} | iterations: ${iterations} | bugs found: ${bugsFound}`))
    console.log('')
  })
