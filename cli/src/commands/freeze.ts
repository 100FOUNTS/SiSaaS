import { Command } from 'commander'
import chalk from 'chalk'
import { execSync } from 'child_process'
import { isAbsolute, relative, resolve, sep } from 'path'
import { readState, writeState } from '../lib/state'
import type { FreezeLogEntry } from '../lib/state'

/**
 * `sisaas freeze add|remove|list` — the founder's "done, do not touch", as a command.
 *
 * **Why it exists (B1, 2026-10-05).** `hooks/check-freeze.js` has refused agent writes under
 * `state.json.frozen_paths` since the field existed, and nothing wrote the field: freezing a path
 * and thawing it were both hand edits of the project's most expensive record. The refusal's way
 * out said "the founder must remove the path from state.json.frozen_paths", and the refusal
 * journeys (scripts/check-refusal-journeys.js) performed it by editing JSON — the one journey
 * of twelve whose continuation was not a command.
 *
 * **Who runs what.** `add` and `list` are anybody's: an agent freezing more is the safe direction.
 * `remove` is the founder's, in their own terminal — `hooks/check-destructive-command.js` refuses it
 * through Bash, PowerShell and Monitor, because a thaw an agent can run is a guard an agent can
 * switch off. The CLI cannot tell a human from an agent; the hook can, because hooks only see
 * agent tool calls.
 *
 * **Paths** are stored project-relative with forward slashes, exactly as check-freeze compares
 * them (`rel === fp || rel.startsWith(fp + '/')`). A path outside the project is refused: the
 * guard could never match it, so recording it would be a freeze that freezes nothing.
 */

function who(): string {
  try {
    return execSync('git config user.name', { stdio: 'pipe' }).toString().trim() || 'unknown'
  } catch {
    return 'unknown'
  }
}

/** Project-relative, forward slashes, no `./`, no trailing slash — or null when outside the project. */
export function normalizeFrozen(raw: string, root = process.cwd()): string | null {
  const abs = isAbsolute(raw) ? raw : resolve(root, raw)
  const rel = relative(root, abs).split(sep).join('/').replace(/\/+$/, '')
  if (!rel || rel === '.' || rel.startsWith('../') || rel === '..' || isAbsolute(rel)) return null
  return rel
}

function log(entry: Omit<FreezeLogEntry, 'at' | 'by'>): FreezeLogEntry {
  return { ...entry, at: new Date().toISOString(), by: who() }
}

export const freezeCommand = new Command('freeze')
  .description('Paths the founder marked "done, do not touch" — agents can freeze and list; only the founder thaws')

freezeCommand
  .command('add')
  .argument('<path>', 'file or directory, relative to the project root')
  .option('--reason <text>', 'why it is frozen — recorded in freeze_log')
  .description('Freeze a path: every agent write under it is refused by the frozen-path guard')
  .action((raw: string, opts: { reason?: string }) => {
    const state = readState()
    const p = normalizeFrozen(raw)
    if (p === null) {
      console.log(chalk.red(`❌ '${raw}' is not inside this project (${process.cwd()}).`))
      console.log(chalk.gray('   The guard compares project-relative paths, so it could never match this one.'))
      console.log(chalk.gray('   Run it from the project root with a path inside it, e.g.: sisaas freeze add src/core'))
      process.exit(1)
    }
    const frozen = state.frozen_paths ?? []
    if (frozen.includes(p)) {
      console.log(chalk.gray(`  ${p} is already frozen — nothing changed.`))
      return
    }
    state.frozen_paths = [...frozen, p]
    state.freeze_log = [...(state.freeze_log ?? []), log({ action: 'add', path: p, ...(opts.reason ? { reason: opts.reason } : {}) })]
    writeState(state)
    console.log(chalk.green(`🔒 Frozen: ${p}`) + (opts.reason ? chalk.gray(` — ${opts.reason}`) : ''))
    console.log(chalk.gray('   Agent writes under it are now refused. Only the founder thaws it, in their own terminal:'))
    console.log(chalk.gray(`   sisaas freeze remove ${p}`))
  })

freezeCommand
  .command('remove')
  .argument('<path>', 'a path exactly as `sisaas freeze list` prints it (or the same path relative to the project root)')
  .option('--reason <text>', 'why it may change now — recorded in freeze_log')
  .description('Thaw a frozen path — the founder\'s act, in their own terminal (refused to agents by the destructive-command guard)')
  .action((raw: string, opts: { reason?: string }) => {
    const state = readState()
    const p = normalizeFrozen(raw)
    const frozen = state.frozen_paths ?? []
    const hit = p === null ? undefined : frozen.find(f => String(f).replace(/\\/g, '/').replace(/\/+$/, '') === p)
    if (hit === undefined) {
      console.log(chalk.red(`❌ '${raw}' is not a frozen path — nothing to thaw.`))
      console.log(chalk.gray(frozen.length ? `   Frozen now: ${frozen.join(' · ')}` : '   Nothing is frozen in this project.'))
      console.log(chalk.gray('   See exactly what is frozen and why: sisaas freeze list'))
      process.exit(1)
    }
    state.frozen_paths = frozen.filter(f => f !== hit)
    state.freeze_log = [...(state.freeze_log ?? []), log({ action: 'remove', path: p!, ...(opts.reason ? { reason: opts.reason } : {}) })]
    writeState(state)
    console.log(chalk.yellow(`🔓 Thawed: ${p}`) + (opts.reason ? chalk.gray(` — ${opts.reason}`) : ''))
    console.log(chalk.gray('   Agent writes under it are admitted again (the other guards still apply).'))
  })

freezeCommand
  .command('list')
  .description('Every frozen path, and when, by whom and why it was frozen')
  .action(() => {
    const state = readState()
    const frozen = state.frozen_paths ?? []
    if (frozen.length === 0) {
      console.log(chalk.gray('  Nothing is frozen in this project.'))
      return
    }
    const logs = state.freeze_log ?? []
    console.log(chalk.bold(`Frozen paths (${frozen.length}) — agent writes under each are refused`))
    for (const f of frozen) {
      const last = [...logs].reverse().find(e => e.action === 'add' && e.path === f)
      const how = last ? chalk.gray(` — frozen ${last.at.slice(0, 10)} by ${last.by}${last.reason ? `: ${last.reason}` : ''}`)
        : chalk.gray(' — written by hand (no freeze_log entry)')
      console.log(`  🔒 ${f}${how}`)
    }
  })
