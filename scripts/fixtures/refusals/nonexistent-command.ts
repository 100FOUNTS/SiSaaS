// Fixture for check-refusals.js — names a `sisaas` command that does not exist, which is not a
// way out at all. Never executed.
import chalk from 'chalk'

export function run(ok: boolean): void {
  if (!ok) {
    console.log(chalk.red('❌ Not ready.'))
    console.log(chalk.cyan('   Fix it with: sisaas nope --now'))
    process.exit(1)
  }
}
