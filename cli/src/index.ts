#!/usr/bin/env node
import { Command } from 'commander'
import chalk from 'chalk'
import { initCommand } from './commands/init'
import { statusCommand } from './commands/status'
import { gateCommand } from './commands/gate'
import { checkCommand } from './commands/check'
import { skillsCommand } from './commands/skills'
import { toolsCommand } from './commands/tools'
import { keysCommand } from './commands/keys'
import { correctCommand } from './commands/correct'
import { retroCommand } from './commands/retro'
import { perfBaselineCommand } from './commands/perf-baseline'
import { docDriftCommand } from './commands/doc-drift'
import { traceCommand } from './commands/trace'
import { proveRedCommand } from './commands/prove-red'
import { receiptCommand } from './commands/receipt'
import { trajectoryCommand } from './commands/trajectory'
import { modeCommand, axisCommand } from './commands/mode'
import { profileCommand } from './commands/profile'
import { askCommand } from './commands/ask'
import { doctorCommand } from './commands/doctor'
import { setupCommand } from './commands/setup'
import { upgradeCommand } from './commands/upgrade'
import { storyCommand } from './commands/story'
import { tweakCommand } from './commands/tweak'
import { migrateLayoutCommand } from './commands/migrate-layout'
import { phaseCommand } from './commands/phase'
import { importCommand } from './commands/import'
import { factsCommand } from './commands/facts'
import { costCommand } from './commands/cost'
import { reviewCommand } from './commands/review'
import { freezeCommand } from './commands/freeze'
import { guardsCommand } from './commands/guards'

import { mcpCommand } from './commands/mcp'
import { panelCommand } from './commands/panel'
import { scratchCommand } from './commands/scratch'

const BANNER = `
${chalk.bold.white('  ██████╗ ██╗ ██████╗  █████╗  █████╗ ███████╗')}
${chalk.bold.white('  ██╔════╝██║██╔════╝ ██╔══██╗██╔══██╗██╔════╝')}
${chalk.bold.cyan('  ███████╗██║╚█████╗  ███████║███████║███████╗')}
${chalk.bold.cyan('  ╚════██║██║ ╚════██╗██╔══██║██╔══██║╚════██║')}
${chalk.bold.blue('  ███████║██║██████╔╝ ██║  ██║██║  ██║███████║')}
${chalk.bold.blue('  ╚══════╝╚═╝╚═════╝  ╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝')}
  ${chalk.gray('An idea goes in. A production-ready product comes out.')}
`

const program = new Command()

program
  .name('sisaas')
  .description('An idea goes in. A production-ready product comes out.')
  .version('0.2.0')
  .hook('preAction', (_program, command) => {
    // Don't show banner for --version or --help — nor for --json, whose whole point is that
    // something else parses the output. Six lines of ASCII art in front of a JSON document
    // makes it unparseable, which turns a machine-readable flag into a decorative one.
    const args = process.argv.slice(2)
    const quiet = ['--version', '-V', '--help', '-h', '--json']
    if (command.name() !== 'mcp' && !args.some(a => quiet.includes(a))) {
      console.log(BANNER)
    }
  })

program.addCommand(initCommand)
program.addCommand(statusCommand)
program.addCommand(gateCommand)
program.addCommand(checkCommand)
program.addCommand(skillsCommand)
program.addCommand(toolsCommand)
program.addCommand(keysCommand)
program.addCommand(correctCommand)
program.addCommand(retroCommand)
program.addCommand(perfBaselineCommand)
program.addCommand(docDriftCommand)
program.addCommand(traceCommand)
program.addCommand(proveRedCommand)
program.addCommand(receiptCommand)
program.addCommand(trajectoryCommand)
program.addCommand(profileCommand)
program.addCommand(modeCommand)
program.addCommand(axisCommand)
program.addCommand(askCommand)
program.addCommand(doctorCommand)
program.addCommand(setupCommand)
program.addCommand(upgradeCommand)
program.addCommand(storyCommand)
program.addCommand(tweakCommand)
program.addCommand(migrateLayoutCommand)
program.addCommand(phaseCommand)
program.addCommand(importCommand)
program.addCommand(factsCommand)
program.addCommand(costCommand)
program.addCommand(reviewCommand)
program.addCommand(freezeCommand)
program.addCommand(guardsCommand)

program.addCommand(scratchCommand)
program.addCommand(mcpCommand)
program.addCommand(panelCommand)

program.parse()
