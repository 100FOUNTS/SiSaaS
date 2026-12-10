import { Command } from 'commander'
import chalk from 'chalk'
import { readState, writeState } from '../lib/state'

export const toolsCommand = new Command('tools')
  .description('Manage tool/MCP/skill opt-outs for this project')

toolsCommand
  .command('skip')
  .description('Opt out of a tool, MCP, or skill')
  .argument('<tool>', 'Tool name (e.g. Tavily, Firecrawl, DataForSEO, seo-dataforseo)')
  .action((tool: string) => {
    const state = readState()
    if (!state.skipped_tools.includes(tool)) {
      state.skipped_tools.push(tool)
      writeState(state)
      console.log(chalk.green(`✅ Skipped: ${tool}`))
      console.log(chalk.gray('   The leader agent will not require this tool.'))
    } else {
      console.log(chalk.yellow(`⚠️  Already skipped: ${tool}`))
    }
  })

toolsCommand
  .command('unskip')
  .description('Re-enable a previously skipped tool')
  .argument('<tool>', 'Tool name to re-enable')
  .action((tool: string) => {
    const state = readState()
    const idx = state.skipped_tools.indexOf(tool)
    if (idx !== -1) {
      state.skipped_tools.splice(idx, 1)
      writeState(state)
      console.log(chalk.green(`✅ Re-enabled: ${tool}`))
    } else {
      console.log(chalk.yellow(`⚠️  Not in skip list: ${tool}`))
    }
  })

toolsCommand
  .command('list')
  .description('List all skipped tools')
  .action(() => {
    const state = readState()
    if (state.skipped_tools.length === 0) {
      console.log(chalk.gray('No tools skipped. All tools are active.'))
    } else {
      console.log(chalk.bold('Skipped tools:'))
      for (const tool of state.skipped_tools) {
        console.log(chalk.yellow(`  ⬛ ${tool}`))
      }
      console.log('')
      console.log(chalk.gray('Run "sisaas tools unskip <tool>" to re-enable any of these.'))
    }
  })
