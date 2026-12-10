import { Command } from 'commander'
import { join } from 'path'

// Cleanup must only visit registered scratch artifacts; share the recorder's safety rules.
export const scratchCommand = new Command('scratch').description('List or clean registered session scratch artifacts')
for (const action of ['list', 'clean']) {
  scratchCommand.command(action).option('--json', 'Machine-readable output').action((opts: { json?: boolean }) => {
    const lib = require(join(__dirname, '../template/.claude/hooks/lib/scratch-ledger.js'))
    try {
      const result = action === 'list' ? lib.entries(process.cwd()) : lib.clean(process.cwd())
      console.log(opts.json ? JSON.stringify(result) : result.map((e: any) =>
        `${e.path} (${e.kind}, owner: ${e.owner})${action === 'clean' ? e.removed ? ': removed' : `: skipped: ${e.reason}. ${e.next}` : ''}`).join('\n'))
    } catch (error) {
      console.error('Cannot read scratch ledger. Inspect .sisaas/scratch-ledger.jsonl, then run sisaas scratch list.')
      process.exitCode = 1
    }
  })
}
