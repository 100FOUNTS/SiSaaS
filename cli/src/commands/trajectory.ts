import { Command } from 'commander'
import chalk from 'chalk'
import { existsSync, readFileSync, statSync } from 'fs'
import { join } from 'path'

/**
 * Trajectory observability — the twelfth harness-engineering primitive.
 *
 * Everything else the harness records is an OUTCOME: token_usage, gate_log,
 * correction_log, retro metrics. When a phase produces something wrong, those
 * say what came out, never how it got there. The question you actually have is
 * "what did it read before deciding that?" — and no result field answers it.
 *
 * Claude Code already writes the answer: the session transcript holds every
 * tool_use with its input, in order. So this command reads that rather than
 * duplicating it into a log of our own — a second editable copy of the same
 * truth is the recurring failure of this project (CATEDRA §69).
 *
 * What the transcript cannot know is which PHASE was active while it was
 * written. `hooks/track-trajectory.js` records exactly that, and nothing else.
 *
 * Honest limits, stated because a half-blind instrument that looks complete is
 * worse than none:
 *   - Only sessions that ran at least one dispatched tool call are indexed.
 *   - Transcripts are Claude Code's files. It may rotate or remove them; a
 *     missing one is reported as missing, not silently skipped.
 *   - Reasoning is not recorded. This shows what was DONE, not what was thought.
 */

interface IndexEntry {
  phase: number
  first_phase: number
  project: string
  seen_at: string
}

interface Call {
  tool: string
  target: string
  ts: string
}

const INDEX = '.claude/.trajectory-index.json'

/** One-line summary of a tool call, chosen per tool so the output stays scannable. */
function describe(tool: string, input: Record<string, unknown>): string {
  const s = (v: unknown) => (typeof v === 'string' ? v : '')
  switch (tool) {
    case 'Read': case 'Write': case 'Edit': case 'MultiEdit': case 'NotebookEdit':
      return s(input.file_path).replace(process.cwd(), '').replace(/^[\\/]/, '')
    // The three shells (B5, 2026-10-05): Monitor runs its `command` in Bash and streams it; the
    // PowerShell tool is Windows' second shell. Without a case they printed a blank target.
    case 'Bash': case 'PowerShell': case 'Monitor':
      return s(input.command).split('\n')[0].slice(0, 72)
    case 'Grep':
      return `/${s(input.pattern).slice(0, 40)}/ ${s(input.path)}`
    case 'Glob':
      return s(input.pattern)
    case 'Task': case 'Agent':
      return s(input.subagent_type) || s(input.description)
    case 'WebFetch':
      return s(input.url).slice(0, 72)
    default:
      return ''
  }
}

function parseTranscript(path: string): Call[] {
  const calls: Call[] = []
  let text: string
  try { text = readFileSync(path, 'utf-8') } catch { return calls }

  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    let entry: any
    try { entry = JSON.parse(line) } catch { continue }
    const content = entry?.message?.content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (block?.type !== 'tool_use') continue
      calls.push({
        tool: block.name ?? 'unknown',
        target: describe(block.name ?? '', block.input ?? {}),
        ts: entry.timestamp ?? '',
      })
    }
  }
  return calls
}

export const trajectoryCommand = new Command('trajectory')
  .description('Reconstruct what agents actually did — the tool calls behind a phase, in order.')
  .option('--phase <n>', 'Only sessions whose active phase matched')
  .option('--full', 'Every call in order instead of the summary')
  .option('--limit <n>', 'Max calls to print with --full', '80')
  .action((opts: { phase?: string; full?: boolean; limit: string }) => {
    const indexPath = join(process.cwd(), INDEX)

    if (!existsSync(indexPath)) {
      console.log('')
      console.log(chalk.yellow('⚠️  No trajectory index yet'))
      console.log(chalk.gray('   It is written by hooks/track-trajectory.js on the first tool call'))
      console.log(chalk.gray('   of a session inside a SiSaaS project. Nothing has run yet, or this'))
      console.log(chalk.gray('   project predates the hook.'))
      console.log('')
      return
    }

    let index: Record<string, IndexEntry>
    try {
      index = JSON.parse(readFileSync(indexPath, 'utf-8'))
    } catch {
      console.log(chalk.red(`✗ ${INDEX} is not valid JSON — delete it and it will be rebuilt`))
      console.log(chalk.gray(`  (hooks/track-trajectory.js writes it again on the next tool call):  \`node -e "require('fs').rmSync('${INDEX}')"\``))
      process.exit(1)
    }

    const wanted = opts.phase ? Number(opts.phase) : null
    const sessions = Object.entries(index)
      .filter(([, e]) => wanted === null || e.phase === wanted || e.first_phase === wanted)
      .sort(([, a], [, b]) => a.seen_at.localeCompare(b.seen_at))

    console.log('')
    console.log(chalk.bold('SiSaaS — Trajectory'))
    console.log(chalk.gray('─'.repeat(66)))

    if (sessions.length === 0) {
      console.log(chalk.yellow(`\n  No sessions recorded${wanted !== null ? ` for phase ${wanted}` : ''}\n`))
      return
    }

    let missing = 0

    for (const [transcript, entry] of sessions) {
      const crossed = entry.first_phase !== entry.phase
      const label = crossed
        ? `phase ${entry.first_phase} → ${entry.phase}`
        : `phase ${entry.phase}`

      console.log('')
      console.log(`  ${chalk.bold(label)}  ${chalk.gray(entry.seen_at.slice(0, 16).replace('T', ' '))}`)

      if (!existsSync(transcript)) {
        missing++
        console.log(chalk.yellow(`    transcript no longer on disk — Claude Code rotated or removed it`))
        console.log(chalk.gray(`    ${transcript}`))
        continue
      }

      const calls = parseTranscript(transcript)
      if (calls.length === 0) {
        console.log(chalk.gray('    no tool calls recorded'))
        continue
      }

      if (opts.full) {
        const limit = Number(opts.limit)
        for (const c of calls.slice(0, limit)) {
          console.log(`    ${chalk.cyan(c.tool.padEnd(12))} ${chalk.gray(c.target)}`)
        }
        if (calls.length > limit) {
          console.log(chalk.gray(`    … and ${calls.length - limit} more (raise --limit)`))
        }
      } else {
        const byTool = new Map<string, number>()
        for (const c of calls) byTool.set(c.tool, (byTool.get(c.tool) ?? 0) + 1)
        const summary = [...byTool].sort((a, b) => b[1] - a[1])
          .map(([t, n]) => `${t} ${chalk.bold(String(n))}`).join(chalk.gray(' · '))
        console.log(`    ${summary}`)

        // The reads are the point. An agent that decided without reading is the
        // finding you are usually looking for when a phase output is wrong.
        const reads = calls.filter(c => c.tool === 'Read' && c.target)
        if (reads.length > 0) {
          const unique = [...new Set(reads.map(r => r.target))]
          console.log(chalk.gray(`    read: ${unique.slice(0, 6).join(', ')}` +
            (unique.length > 6 ? `, +${unique.length - 6} more` : '')))
        } else {
          console.log(chalk.yellow(`    read nothing — decisions in this session had no file input`))
        }
      }
    }

    console.log('')
    console.log(chalk.gray('─'.repeat(66)))
    console.log(chalk.gray(`${sessions.length} session(s)` +
      (missing > 0 ? ` · ${missing} transcript(s) no longer available` : '')))
    if (!opts.full) console.log(chalk.gray('Use --full to see every call in order.'))
    console.log('')
  })
