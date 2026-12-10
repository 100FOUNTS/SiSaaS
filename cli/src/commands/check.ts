import { Command } from 'commander'
import { statePath as layoutStatePath, checkpointsPath, progressDir } from '../lib/layout'
import chalk from 'chalk'
import { execSync } from 'child_process'
import { existsSync } from 'fs'
import { join, relative } from 'path'

function pass(msg: string) { console.log(chalk.green(`  ✅ ${msg}`)) }
function fail(msg: string) { console.log(chalk.red(`  ❌ ${msg}`)); return true }
function warn(msg: string) { console.log(chalk.yellow(`  ⚠️  ${msg}`)) }

export const checkCommand = new Command('check')
  .description('Validate the environment for the current phase')
  .action(() => {
    let hasFailures = false
    const cwd = process.cwd()

    console.log('')
    console.log(chalk.bold('SiSaaS — Environment Check'))
    console.log(chalk.gray('─'.repeat(40)))

    // Required files
    console.log(chalk.bold('\nRequired files:'))
    // Layout-resolved: v2 keeps machinery under .sisaas/, v1 at the root —
    // check the file wherever THIS project keeps it, and report that path.
    const required: [string, string][] = [
      [relative(cwd, layoutStatePath(cwd)) || 'state.json', layoutStatePath(cwd)],
      ['AGENTS.md', join(cwd, 'AGENTS.md')],
      [relative(cwd, checkpointsPath(cwd)), checkpointsPath(cwd)],
      [join(relative(cwd, progressDir(cwd)), 'current.md'), join(progressDir(cwd), 'current.md')],
    ]
    for (const [label, p] of required) {
      if (existsSync(p)) pass(label)
      else hasFailures = fail(label + ' missing')
    }

    // Git
    console.log(chalk.bold('\nGit:'))
    try {
      const name = execSync('git config user.name', { stdio: 'pipe' }).toString().trim()
      const email = execSync('git config user.email', { stdio: 'pipe' }).toString().trim()
      if (name) pass(`user.name: ${name}`)
      else hasFailures = fail('git user.name not configured')
      if (email) pass(`user.email: ${email}`)
      else hasFailures = fail('git user.email not configured')
    } catch {
      hasFailures = fail('git not found or not configured')
    }

    // Node
    console.log(chalk.bold('\nRuntime:'))
    try {
      const nodeVersion = execSync('node --version', { stdio: 'pipe' }).toString().trim()
      const major = parseInt(nodeVersion.replace('v', '').split('.')[0], 10)
      if (major >= 18) pass(`Node ${nodeVersion}`)
      else hasFailures = fail(`Node ${nodeVersion} — requires v18+`)
    } catch {
      hasFailures = fail('Node.js not installed')
    }

    // Skills directory
    console.log(chalk.bold('\nSkills:'))
    const skillsDir = join(cwd, '.skills')
    if (existsSync(skillsDir)) pass('.skills/ directory exists')
    else warn('.skills/ not found — run `sisaas skills install` to set up skills')

    // .env file (if dev phase)
    console.log(chalk.bold('\nEnvironment:'))
    if (existsSync(join(cwd, '.env.local'))) pass('.env.local exists')
    else if (existsSync(join(cwd, '.env'))) pass('.env exists')
    else warn('No .env file found — required for Phase 11+')

    // init.sh
    if (existsSync(join(cwd, 'init.sh'))) pass('init.sh exists')
    else warn('init.sh not found')

    // Result
    console.log('')
    console.log(chalk.gray('─'.repeat(40)))
    if (hasFailures) {
      console.log(chalk.red('❌ Blockers found — fix above before proceeding'))
      process.exit(1)
    } else {
      console.log(chalk.green('✅ Environment ready'))
    }
    console.log('')
  })
