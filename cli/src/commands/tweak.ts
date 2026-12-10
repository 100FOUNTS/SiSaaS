import { Command } from 'commander'
import chalk from 'chalk'
import { execFileSync } from 'child_process'
import { appendReceipt, readState, writeState } from '../lib/state'
import type { ClosedDirectLane, StoryReceipt } from '../lib/state'
import { hashFile, identity, isSealable } from '../lib/receipt-hash'

/**
 * `sisaas tweak` — the direct lane.
 *
 * **What this removes, and why it had to be removed.** Every write during the implementation
 * phase passes `check-spec-freeze.js`, which admits a path only when an `in_progress` story's
 * spec declared it in advance. That guard is correct and has caught real scope creep. But it
 * charges the same toll regardless of size, so the smaller the change the worse the ratio —
 * and the changes a founder asks for while LOOKING at his product are almost all small.
 *
 * Measured on the field run (2026-09-16), the day the founder first used the product end to
 * end: nine of his ten requests were one-screen fixes — a logo colour, a duplicated notice, a
 * label nobody wanted, a dead toggle. Each one cost a story registration, a requirements.md,
 * a file-by-file contract written before the work, and a status flip. His verdict was not that
 * the guard was wrong; it was *"siento que hay algo que está limitando el potencial"*.
 *
 * **What the lane does NOT do.** It lifts one gate and no others. Frozen paths still refuse
 * (`check-freeze.js`), shell writes still refuse (`check-bash-write.js`), NUL bytes and
 * destructive commands still refuse, and the suite still has to be green before anything is
 * committed. The lane suspends the requirement to have PREDICTED which files a change would
 * touch — nothing about whether the change is correct.
 *
 * **Why this is not a hole in the record.** A story's traceability comes from its receipt: a
 * declared contract, sealed, and verified against the diff. The lane keeps the second half and
 * drops the first. It records its base commit on open, and on close writes the real changed-file
 * list into `direct_lane_log`. For a change of this size that is *better* evidence, because a
 * prediction can be wrong about what it will touch and a diff cannot.
 *
 * **Why it is one lane and not many.** Two open at once and neither can say which diff is
 * whose. `start` refuses while one is open, and names it.
 */

function git(args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf-8', maxBuffer: 32 * 1024 * 1024 }).trim()
}

/**
 * Untrimmed, because `git status --porcelain` encodes meaning in column 0.
 *
 * The first version called `git()` here and the trim ate the leading space of the FIRST line
 * only, so `" M .sisaas/state.json"` lost one character and the fixed-width slice below
 * reported `sisaas/state.json` — a path that does not exist. Caught on this command's own
 * first real run: the lane it was testing named a file wrong in the record it exists to keep.
 */
function gitRaw(args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf-8', maxBuffer: 32 * 1024 * 1024 })
}

/**
 * The harness's own bookkeeping, which the lane writes by existing.
 *
 * Listing it as a change made UNDER the lane would be false in the way that matters: the
 * record would say a lane that changed nothing had touched a file.
 */
const HARNESS_BOOKKEEPING = /^\.sisaas\/(state\.json|receipts\.jsonl)(\..+)?$/

function headSha(): string | null {
  try {
    return git(['rev-parse', 'HEAD'])
  } catch {
    return null
  }
}

function nextId(count: number): string {
  return `TWK-${String(count + 1).padStart(4, '0')}`
}

export const tweakCommand = new Command('tweak')
  .description('the direct lane — a founder-requested change that needs no spec, only a trace')

tweakCommand
  .command('start')
  .argument('<what...>', 'what is being changed, in the founder\'s words where possible')
  .description('open the direct lane: writes stop needing a declared file contract')
  .action((what: string[]) => {
    const state = readState()

    if (state.direct_lane) {
      const open = state.direct_lane
      console.log(chalk.red('\n❌ A direct lane is already open.\n'))
      console.log(`   ${chalk.bold(open.id)} — ${open.what}`)
      console.log(chalk.gray(`   opened ${open.opened_at}`))
      console.log(
        chalk.gray(
          '\n   One at a time, on purpose: with two open, the closing diff cannot say which\n' +
          '   lane it belongs to. Close that one first (`sisaas tweak done`).\n',
        ),
      )
      process.exit(1)
    }

    const description = what.join(' ').trim()
    if (description.length < 8) {
      console.log(chalk.red('\n❌ Say what is being changed.\n'))
      console.log(
        chalk.gray(
          '   While the lane is open this sentence is the entire accountability surface —\n' +
          '   it is what `status` prints, what the scope guard quotes when it steps aside,\n' +
          '   and what the closing diff gets compared against. "fix" is not one.\n',
        ),
      )
      console.log(chalk.cyan('   Re-run with the sentence, e.g.: sisaas tweak start "logo takes the brand colour on every screen"\n'))
      process.exit(1)
    }

    const base = headSha()
    if (base === null) {
      console.log(chalk.red('\n❌ Not a git repository, or no commit yet.\n'))
      console.log(
        chalk.gray(
          '   The lane takes its trace from the diff against the commit it opened on.\n' +
          '   With no base commit there is nothing to diff, and the lane would lift the\n' +
          '   scope guard while recording nothing — which is the one thing it must not do.\n',
        ),
      )
      console.log(chalk.cyan('   Run it from inside the project\'s repository, with at least one commit (`git log -1` shows it), then re-run this.\n'))
      process.exit(1)
    }

    state.direct_lane = {
      id: nextId(state.direct_lane_log.length),
      what: description,
      opened_at: new Date().toISOString(),
      base_sha: base,
    }
    writeState(state)

    console.log(chalk.green(`\n✅ ${state.direct_lane.id} — direct lane open`))
    console.log(`   ${description}`)
    console.log(chalk.gray(`   base ${base.slice(0, 7)}\n`))
    console.log(chalk.bold('   Lifted while this lane is open:'))
    console.log(chalk.gray('     · the declared file contract (check-spec-freeze.js)\n'))
    console.log(chalk.bold('   Still on, and not negotiable:'))
    console.log(chalk.gray('     · frozen paths · shell-write guard · NUL bytes · destructive commands'))
    console.log(chalk.gray('     · and the suite, which must be green before you commit\n'))
    console.log(chalk.gray('   Close it with `sisaas tweak done` — that is what writes the trace.\n'))
  })

/** The separator inside `--verified`, matching `receipt seal --sampled`'s own. */
const CLAIM_SEP = '::'

tweakCommand
  .command('done')
  .option(
    '--verified <command::result>',
    'how you know the tree is green — e.g. "npm test::367 files, 4604 tests". This is the lane\'s one claim.',
  )
  .option('--not-verified', 'close without stating how the tree was checked (see what that costs, below)')
  .description('close the lane, write what actually changed, and seal it so no earlier receipt rots')
  .action((opts: { verified?: string; notVerified?: boolean }) => {
    const state = readState()
    const lane = state.direct_lane

    if (!lane) {
      console.log(chalk.yellow('\n⚠️  No direct lane is open.\n'))
      console.log(chalk.gray('   `sisaas tweak start "<what>"` opens one.\n'))
      process.exit(1)
    }

    const head = headSha()
    if (head === null) {
      console.log(chalk.red('\n❌ Cannot read HEAD — the lane stays open rather than closing untraced.\n'))
      console.log(chalk.cyan(`   Run it from inside the repository the lane opened in (base ${lane.base_sha.slice(0, 7)}; \`git log -1\` must work), then re-run this.\n`))
      process.exit(1)
    }

    // The diff, including anything still uncommitted: a lane that closed before the commit
    // would otherwise record an empty file list and read as "nothing happened".
    let files: string[] = []
    try {
      const committed = git(['diff', '--name-only', `${lane.base_sha}..HEAD`])
      // `-uall`, because plain `--porcelain` collapses an untracked DIRECTORY to one row.
      // Caught on this command's second real run: a lane that created two files recorded
      // `src/app/llms-full.txt/` and named neither of them. The lane's whole claim is that the
      // trace comes from what changed — a trace that says "something under here" does not make
      // that claim, it evades it.
      const fromStatus = gitRaw(['status', '--porcelain', '-uall'])
        .split('\n')
        // `XY PATH`, fixed width. A rename arrives as `R  old -> new`; the new name is what
        // exists on disk now, so that is the one recorded.
        .map(l => l.slice(3).trim())
        .map(p => (p.includes(' -> ') ? p.split(' -> ')[1]! : p))
        .filter(Boolean)
      files = [...new Set([...committed.split('\n'), ...fromStatus])]
        .filter(Boolean)
        .filter(f => !HARNESS_BOOKKEEPING.test(f))
        .sort()
    } catch {
      files = []
    }

    // ── The lane's receipt ───────────────────────────────────────────────────────────────
    //
    // Ownership of a sealed file transfers between receipts BY HASH MATCH: `receipt verify`
    // hands a file to whichever approved receipt records the bytes that are on disk. Without a
    // receipt of its own, a lane that touches a sealed file leaves those bytes matching
    // NOTHING — and every earlier receipt that owned the file reports ✗ forever, with no
    // incantation that clears it short of sending a closed story back through review. That is
    // not a hypothetical: `src/i18n/messages/es.json` alone is sealed by fifteen receipts on
    // the field run, and one label change would have broken all fifteen.
    //
    // So the lane seals what it actually changed. It has no declared contract to verify
    // against — that is the whole point of the lane — so the receipt binds the one thing the
    // lane does claim: that the tree is green, and how the closer knows.
    //
    // ONE sampled claim, not the two an approved story receipt requires, and the difference is
    // not a discount. A story's two claims sample a REVIEW of a declared contract: that the
    // design's files exist, that the tests the implementer reported actually pass. A lane
    // declared nothing and was reviewed by nobody, so there is exactly one claim to settle and
    // inventing a second would be theatre.
    const verified = opts.notVerified !== true && Boolean(opts.verified)
    const sealedFiles: Record<string, string> = {}
    for (const rel of files) {
      if (!isSealable(rel)) continue
      const h = hashFile(rel)
      if (h !== null) sealedFiles[rel] = h
    }

    if (opts.verified && opts.notVerified) {
      console.log(chalk.red('\n❌ --verified and --not-verified say opposite things.\n'))
      console.log(chalk.cyan(`   Re-run with the one that is true: sisaas tweak done --verified "${opts.verified}"   — or —   sisaas tweak done --not-verified\n`))
      process.exit(1)
    }

    let receipt: StoryReceipt
    if (verified) {
      const [command, result] = opts.verified!.split(CLAIM_SEP)
      if (!command?.trim() || !result?.trim()) {
        console.log(chalk.red('\n❌ --verified needs both halves: "<command>::<result>"\n'))
        console.log(chalk.gray('   e.g.  sisaas tweak done --verified "npm test::367 files, 4604 tests"\n'))
        console.log(chalk.gray('   A command with no result is an intention; a result with no command is a\n' +
                               '   sentence. The receipt records what settles the claim, not what was meant.\n'))
        process.exit(1)
      }
      receipt = {
        story: lane.id,
        status: 'approved',
        base_sha: lane.base_sha,
        head_sha: head,
        files: sealedFiles,
        sealed_at: new Date().toISOString(),
        sealed_by: identity(),
        sampled: [{ claim: `the tree is green after ${lane.id}`, command: command.trim(), result: result.trim() }],
        leaves_behind: 'nothing — a direct lane that leaves work behind is a story, not a lane',
      }
    } else {
      // `inconclusive` does NOT govern, so it transfers no ownership — and that is the honest
      // outcome, not a punishment. A lane closed without saying how the tree was checked has
      // not established that the bytes it left behind are bytes anybody verified, so the
      // earlier receipts it disturbed go on reporting the disturbance. The cost is visible and
      // the repair is one command: state how it was checked and close again.
      receipt = {
        story: lane.id,
        status: 'inconclusive',
        base_sha: lane.base_sha,
        head_sha: head,
        files: sealedFiles,
        sealed_at: new Date().toISOString(),
        sealed_by: identity(),
        reason: 'closed without stating how the tree was verified — no ownership transfers',
      }
    }

    const closed: ClosedDirectLane = {
      ...lane,
      closed_at: new Date().toISOString(),
      head_sha: head,
      files,
      verified,
    }

    // Publish the witness first so a failed ledger write leaves the lane open for retry.
    appendReceipt(receipt)
    state.direct_lane_log.push(closed)
    state.direct_lane = null
    writeState(state)

    console.log(chalk.green(`\n✅ ${lane.id} closed`))
    console.log(`   ${lane.what}`)
    console.log(chalk.gray(`   ${lane.base_sha.slice(0, 7)}..${head.slice(0, 7)} — ${files.length} file(s)`))
    for (const f of files.slice(0, 20)) console.log(chalk.gray(`     · ${f}`))
    if (files.length > 20) console.log(chalk.gray(`     … and ${files.length - 20} more`))
    if (files.length === 0) {
      console.log(
        chalk.yellow(
          '\n   Nothing changed under this lane. That is recorded as it stands — an empty\n' +
          '   lane is a fact about the run, not an error.\n',
        ),
      )
    }
    if (!verified) {
      console.log(chalk.yellow(`\n   ${lane.id} sealed INCONCLUSIVE — it transfers ownership of nothing.`))
      console.log(
        chalk.gray(
          '   Any earlier receipt that owned a file you touched will keep reporting it broken,\n' +
          '   because nothing has established that these bytes were checked. Not a punishment —\n' +
          '   the honest reading. Repair it by saying how you checked and closing again:\n\n' +
          '       sisaas tweak start "<the same thing>"\n' +
          '       sisaas tweak done --verified "npm test::<what came back>"\n',
        ),
      )
    } else {
      console.log(
        chalk.gray(
          `\n   ${lane.id} sealed — ${Object.keys(sealedFiles).length} file(s), on your claim that the tree is green.\n` +
          '   Labelled as a claim, and it is what keeps an earlier receipt from rotting: the\n' +
          '   bytes you left behind now match a receipt, so ownership transfers instead of\n' +
          '   matching nothing.\n',
        ),
      )
    }
  })

tweakCommand
  .command('status')
  .description('whether a lane is open, and what has gone through the lane before')
  .action(() => {
    const state = readState()

    if (state.direct_lane) {
      const l = state.direct_lane
      console.log(chalk.green(`\n● ${l.id} — OPEN`))
      console.log(`  ${l.what}`)
      console.log(chalk.gray(`  opened ${l.opened_at} · base ${l.base_sha.slice(0, 7)}\n`))
    } else {
      console.log(chalk.gray('\n○ no direct lane open\n'))
    }

    const log = state.direct_lane_log
    if (log.length === 0) {
      console.log(chalk.gray('  nothing has gone through the direct lane yet\n'))
      return
    }
    console.log(chalk.bold(`  ${log.length} closed:\n`))
    for (const l of log.slice(-10)) {
      const mark = l.verified ? chalk.green('✓') : chalk.yellow('unverified')
      console.log(`  ${mark} ${chalk.bold(l.id)} ${l.what}`)
      console.log(chalk.gray(`      ${l.files.length} file(s) · ${l.closed_at.slice(0, 10)}`))
    }
    console.log('')
  })
