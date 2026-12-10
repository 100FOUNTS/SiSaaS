import { Argument, Command, InvalidArgumentError } from 'commander'
import { ACTIVITY_LIMIT, acknowledgeGuardBlocks, readGuardBlocks } from '../lib/activity-log'
import {
  CONFIGURABLE, describeGuardMode, FLOOR, GuardMode, GuardModeError, GuardModeSettings,
  MODES, readGuardMode, updateGuardMode,
} from '../lib/guard-mode'

function parseLimit(raw: string): number {
  const limit = Number(raw)
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(limit) || limit < 1) {
    throw new InvalidArgumentError('Use a positive integer for the limit.')
  }
  return limit
}

export const guardsCommand = new Command('guards')
  .description('List recent guard refusals')
  .option('--json', 'Print only the JSON result')
  .option('--limit <n>', 'Maximum number of refusals to list', parseLimit, ACTIVITY_LIMIT)
  .action((opts: { json?: boolean; limit: number }) => {
    const { recent, unacknowledged } = readGuardBlocks(process.cwd(), opts.limit)
    if (opts.json) {
      console.log(JSON.stringify(recent, null, 2))
      return
    }
    console.log(`Guard refusals — ${unacknowledged} unacknowledged`)
    for (const r of recent) {
      console.log(`  ${r.ts} · ${r.hook} · ${r.tool} · ${r.reason}${r.target ? ` — ${r.target}` : ''}`)
    }
  })

guardsCommand
  .command('ack')
  .description('Acknowledge guard refusals through the current time')
  .action(() => {
    let seen: string
    try { seen = acknowledgeGuardBlocks(process.cwd()) } catch {
      return guardsCommand.error('Could not record the guard acknowledgement in .sisaas/logs.')
    }
    if (guardsCommand.opts().json) console.log(JSON.stringify({ seen }))
    else console.log(`Guard refusals acknowledged through ${seen}`)
  })

const modeCommand = guardsCommand
  .command('mode')
  .description('Show or set the project guard mode')
  .addArgument(new Argument('[mode]').choices(MODES))
  .option('--reason <why>', 'Reason for the change (at least 10 characters for light or off)')
  .allowExcessArguments(false)
  .action((mode: GuardMode | undefined, opts: { reason?: string }) => {
    const root = process.cwd()
    if (mode === undefined) {
      const current = readGuardMode(root)
      console.log(current.unreadable ? describeGuardMode(current) : `Guards: ${current.settings.mode}`)
      console.log(`Reason: ${current.settings.reason ? JSON.stringify(current.settings.reason) : '(none)'}`)
      console.log(`Set at: ${current.settings.set_at ?? '(never)'}`)
      console.log(`Disabled hooks: ${current.settings.disabled.join(', ') || '(none)'}`)
      console.log(`Floor guards (always on): ${FLOOR.map(name =>
        name === 'check-bash-write' ? name + ' (control files and frozen paths)' : name).join(', ')}`)
      return
    }

    const reason = opts.reason?.trim() ?? ''
    if (mode !== 'normal' && reason.length < 10) {
      return modeCommand.error('Supply --reason with at least 10 characters.')
    }
    update(modeCommand, current => ({ ...current, mode, reason }))
  })

function update(command: Command, change: (current: GuardModeSettings) => GuardModeSettings) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return command.error(`Changing guard settings requires the founder. Run sisaas guards ${command.name()} in your own terminal.`)
  }
  try {
    const saved = updateGuardMode(process.cwd(), change)
    console.log(describeGuardMode({ settings: saved, unreadable: false }))
  } catch (error) {
    command.error(error instanceof GuardModeError ? error.message :
      'Could not save guard mode and its audit record. Check write access to .sisaas and .sisaas/logs, then retry.')
  }
}

function canToggle(command: Command, hook: string) {
  if (FLOOR.includes(hook)) {
    command.error('This is a floor hook and is always on to protect project security, signatures, or integrity.')
  }
  if (!CONFIGURABLE.includes(hook)) {
    command.error('Use the name of a configurable hook. Run sisaas guards mode to see the floor guards.')
  }
}

const disableCommand = guardsCommand
  .command('disable <hook>')
  .description('Disable a configurable hook by file name without .js')
  .requiredOption('--reason <why>', 'Reason for disabling the hook')
  .allowExcessArguments(false)
  .action((hook: string, opts: { reason: string }) => {
    canToggle(disableCommand, hook)
    const reason = opts.reason.trim()
    if (!reason) return disableCommand.error('Supply a non-empty --reason for disabling the hook.')
    update(disableCommand, current => ({
      ...current,
      disabled: [...new Set([...current.disabled, hook])],
      disabled_reasons: { ...current.disabled_reasons, [hook]: reason },
    }))
  })

const enableCommand = guardsCommand
  .command('enable <hook>')
  .description('Remove a hook from the project disabled list')
  .allowExcessArguments(false)
  .action((hook: string) => {
    canToggle(enableCommand, hook)
    update(enableCommand, current => ({
      ...current, disabled: current.disabled.filter(name => name !== hook),
    }))
  })
