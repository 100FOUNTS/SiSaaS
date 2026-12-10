import { Command } from 'commander'
import chalk from 'chalk'
import { existsSync, mkdirSync, cpSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'

function getClaudeSkillsDir(): string {
  return join(homedir(), '.claude', 'skills')
}

export const skillsCommand = new Command('skills')
  .description('Manage SiSaaS skills')

skillsCommand
  .command('install')
  .description('Install SiSaaS skills to ~/.claude/skills/')
  .action(() => {
    console.log('')
    console.log(chalk.yellow('Skills are installed via install.sh, not the CLI.'))
    console.log('')
    console.log(chalk.gray('From the root of the SiSaaS repo, run:'))
    console.log(chalk.cyan('  ./install.sh'))
    console.log('')
    console.log(chalk.gray('This installs all 15 skills to ~/.claude/skills/ and'))
    console.log(chalk.gray('copies the project template to ~/.claude/plugins/sisaas/'))
    console.log('')
  })

skillsCommand
  .command('list')
  .description('List installed SiSaaS skills')
  .action(() => {
    const targetDir = getClaudeSkillsDir()

    // check-parallel-lists.js verifies these three arrays against skills/ on
    // disk — `sisaas skills list` omitted ss-harness-apply and
    // ss-solution-design for months: two real skills invisible to the one
    // command whose only job is listing them.
    const entrySkills = ['ss-new', 'ss-run', 'ss-status', 'ss-discover', 'ss-audit']
    const phaseSkills = ['ss-market-research', 'ss-architecture', 'ss-clean-arch', 'ss-backlog', 'ss-sdd', 'ss-security', 'ss-seo']
    const utilitySkills = ['ss-learn', 'ss-solution-design', 'ss-harness-apply']

    const printGroup = (label: string, skills: string[]) => {
      console.log(chalk.gray(`  ${label}:`))
      for (const skill of skills) {
        const installed = existsSync(join(targetDir, skill))
        const icon = installed ? chalk.green('✅') : chalk.gray('⬜')
        console.log(`    ${icon} ${skill}`)
      }
    }

    console.log('')
    console.log(chalk.bold('SiSaaS Skills:'))
    console.log('')
    printGroup('Entry', entrySkills)
    console.log('')
    printGroup('Phase', phaseSkills)
    console.log('')
    printGroup('Utility', utilitySkills)
    console.log('')
    console.log(chalk.gray('  Run ./install.sh to install all skills.'))
    console.log('')
  })
