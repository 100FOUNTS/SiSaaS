import { Command } from 'commander'
import { resolve } from 'node:path'
import { statSync } from 'node:fs'
import {
  SetupError, clients, clientTarget, display, launcher, planEdit, readConfig, redactOutput, registration, saveConfig,
} from '../lib/setup-config'

interface Options {
  project?: string
  list?: boolean
  dryRun?: boolean
  remove?: boolean
  global?: boolean
}

export const setupCommand = new Command('setup')
  .configureOutput({ writeErr: text => process.stderr.write(redactOutput(text)) })
  .description('Register the SiSaaS MCP server in a client')
  .argument('[agent]', `Client (${clients.join(', ')})`)
  .option('--project <dir>', 'Project directory (defaults to the current directory)')
  .option('--list', 'Show clients, config paths, and registration status')
  .option('--dry-run', 'Show the registration diff without writing files')
  .option('--remove', 'Remove this project registration')
  .option('--global', 'Use the user-level config for Claude Code or OpenCode')
  .action((agent: string | undefined, opts: Options, command: Command) => {
    const project = resolve(opts.project ?? process.cwd())
    const global = opts.global ?? false

    if (opts.list) {
      if (agent || opts.remove || opts.dryRun) {
        command.error('Use --list with --project or --global. See sisaas setup --help.')
      }
      for (const client of clients) {
        const target = clientTarget(client, project, global)
        console.log(`  ${client}  ${display(target.file)}  (${registration(target, project)})`)
      }
      return
    }

    const client = clients.find(client => client === agent)
    if (!client) command.error('Choose a supported client. See sisaas setup --list.')
    const target = clientTarget(client, project, global)
    const path = display(target.file)
    try {
      if (!opts.remove && !statSync(project, { throwIfNoEntry: false })?.isDirectory()) {
        throw new SetupError('Pass an existing directory with --project.')
      }
      const snapshot = readConfig(target.file)
      const selected = opts.remove ? undefined : launcher(project)
      const plan = planEdit(target, project, snapshot, selected?.launch)
      if (selected) console.log(`Launcher ${selected.launch.map(arg => JSON.stringify(arg)).join(' ')} (${selected.reason})`)
      if (!plan) {
        console.log(`No changes needed in ${path}`)
      } else if (opts.dryRun) {
        console.log(`--- ${snapshot ? path : '/dev/null'}\n+++ ${path}`)
        if (plan.replacing) console.log(`- ${display(target.key)} (previous entry values hidden)`)
        for (const line of plan.added.split(/\r?\n/).filter(Boolean)) console.log(`+${line}`)
      } else {
        saveConfig(target.file, snapshot, plan.next)
        console.log(`${opts.remove ? 'Removed registration from' : 'Registered SiSaaS in'} ${path}`)
      }
    } catch (error) {
      const message = error instanceof SetupError ? error.message : 'Check that the config and its directory are accessible.'
      command.error(`Setup could not update ${path}. ${message} See sisaas setup --help.`)
    }
  })
