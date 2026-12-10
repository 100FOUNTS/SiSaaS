import {
         Command } from 'commander'
import chalk from 'chalk'
import { execSync } from 'child_process'
import { existsSync,
         readFileSync } from 'fs'
import { join } from 'path'
import { appendReceipt, readState, StoryReceipt, ReceiptStatus, SampledClaim } from '../lib/state'
import { contractOf, loadStories, idOfStory } from '../lib/contracts'
import { openQuestionsPath } from '../lib/layout'
// One definition of what a receipt hash is — see receipt-hash.ts. `tweak done` seals a lane
// receipt with the same map, and two hand-maintained answers to "what is the hash of this
// file" is two incompatible ledgers that agree until they do not.
import { git, hashFile, identity, isSealable, reviewedBy } from '../lib/receipt-hash'

/**
 * Story receipts — the witness manifest, applied to code.
 *
 * `sisaas gate approve` already seals a phase's output documents with sha256 and
 * `sisaas gate verify` re-checks them. Phase 11 had no equivalent, so the window
 * between REVIEW PASS and the commit was unguarded: the scope guard releases the
 * moment a story is marked done, and nothing afterwards compares what ships
 * against what was actually reviewed.
 *
 * The receipt is a one-time seal. Delivery gates validate the SAME receipt
 * rather than re-deriving the answer — a re-derived check can disagree with the
 * review, and then nobody knows which one was right.
 *
 * Explicitly NOT a signature: a sha256 over file bytes proves the content did
 * not change, not who approved it. `sealed_by` comes from git config and is a
 * label, not an identity claim. Anyone with write access can forge the whole
 * entry. That is the same trust model as `gate_log`, and it is enough for what
 * this is for — catching accidental drift, not defeating a motivated attacker.
 */


/**
 * The base a story's diff is measured against.
 *
 * `--base` wins when given. Otherwise fall back to the merge-base with the
 * default branch, which is the honest answer for a story built on a branch. If
 * neither resolves we return null and refuse to seal rather than silently
 * measuring against HEAD — a diff against HEAD is empty by definition once
 * session-checkpoint.js has committed, and an empty diff seals nothing.
 */
function resolveBase(explicit?: string): string | null {
  if (explicit) {
    // `git log -1 --format=%H`, not `rev-parse <ref>^{commit}`: execSync spawns
    // cmd.exe on Windows, where `^` is the escape character, so the caret is
    // eaten before git sees it and every explicit --base fails with "Needed a
    // single revision". This form resolves a ref to its commit with no caret.
    try { return git(`log -1 --format=%H ${explicit}`) } catch { return null }
  }
  for (const ref of ['origin/main', 'main', 'origin/master', 'master']) {
    try {
      const merged = git(`merge-base HEAD ${ref}`)
      if (merged && merged !== git('rev-parse HEAD')) return merged
    } catch { /* ref does not exist — try the next */ }
  }
  return null
}

function changedFiles(base: string, head?: string): string[] {
  // A pinned --head means "the story is these commits": the working tree is somebody
  // else's business. 2026-08-27: in a shared tree, AUTH-01's receipt sealed 99 files
  // instead of ~36 because INFRA-03 landed mid-review and INFRA-04's WIP was untracked.
  if (head) return git(`diff --name-only ${base} ${head}`).split('\n').filter(Boolean).filter(isSealable).sort()

  const tracked = git(`diff --name-only ${base}...HEAD`).split('\n')

  // Files written but not yet committed still belong to the story being reviewed.
  // A rename shows as `R  old -> new`; only the destination exists to be hashed.
  const pending = git('status --porcelain --untracked-files=all').split('\n')
    .map(l => l.slice(3).trim())
    .map(p => (p.includes(' -> ') ? p.split(' -> ')[1] : p))
    .filter(Boolean)

  // git always reports forward slashes on every platform. Keeping them verbatim
  // means a receipt sealed on Windows verifies on macOS and in CI — `join()`
  // handles the separator when actually opening the file.
  return [...new Set([...tracked, ...pending])].filter(Boolean).filter(isSealable).sort()
}

/**
 * The harness's own ledger is appended by design after every approval — progress notes,
 * HANDOFF bullets, state.json (which holds the receipt itself). Sealing those files makes
 * every receipt "broken" the moment the next story starts, which is how all six receipts
 * of the dogfood project read ✗ on 2026-08-27 with not one line of reviewed code changed.
 * A receipt seals what the reviewer approved: code, tests, specs, product docs.
 */

/**
 * A file under `specs/<id>/` belongs to story `<id>` and to nobody else.
 *
 * Before `--head` existed, a seal took the whole working tree, so a story sealed whatever other
 * stories' spec files happened to be uncommitted at that moment — AUTH-05 sealed AUTH-01's
 * design.md and tasks.md, INFRA-03 sealed three more. Those entries can never verify again and no
 * review can fix them: they were never that story's content. A receipt polices its own spec.
 */
/**
 * The review records a receipt may treat as "somebody reviewed these bytes": every `approved` one,
 * plus an `escalated` one once the FOUNDER has answered every `ask:<id>` it carried.
 *
 * An escalation closes a slice whose findings went to the founder instead of a correction — on
 * the dogfood project (2026-10-07) a slice whose security fix the CLI classed as new work. Its bytes were
 * reviewed (that is how the findings exist), but until someone with authority accepts the outcome
 * they are not approved. The founder's answer is that acceptance; an `assume`d or still-open question
 * is not. Twin of the same rule in template/.sisaas/scripts/verify-receipts.js.
 */
function reviewRecordsForReceipts(log: ReadonlyArray<{ base?: string; head?: string; outcome?: string; note?: string }>) {
  let answered = new Set<string>()
  try {
    const path = openQuestionsPath()
    if (existsSync(path)) {
      const raw = JSON.parse(readFileSync(path, 'utf-8'))
      const items: Array<{ id?: string; status?: string }> = Array.isArray(raw) ? raw : (raw.questions ?? raw.items ?? [])
      // An id counts only if EVERY entry with it is answered: a duplicate left open is not an answer
      // (review 2026-10-07, F1).
      answered = new Set(items.filter(q => q.status === 'answered' && q.id &&
        items.every(o => o.id !== q.id || o.status === 'answered')).map(q => q.id as string))
    }
  } catch { /* unreadable registry: no escalation counts */ }
  return log.map(r => {
    if (r.outcome !== 'escalated') return r
    const asks = [...(r.note ?? '').matchAll(/\bask:([A-Za-z0-9_-]+)/g)].map(m => m[1])
    return asks.length > 0 && asks.every(a => answered.has(a)) ? { ...r, outcome: 'approved' } : r
  })
}

function ownsSpecOf(story: string, rel: string): boolean {
  const m = /^specs\/([^/]+)\//.exec(rel)
  return !m || m[1] === story
}

export const receiptCommand = new Command('receipt')
  .description('Seal and verify story receipts — the witness manifest applied to code')

/**
 * How many claims an approved review has to have settled by execution.
 *
 * Two, because `ss-reviewer` Step 4b says "2–3" and a mechanism that accepts one is a
 * mechanism that renames "I checked something" as compliance. Not more than two, because
 * the point of sampling is that it is small enough to actually happen: "everything checked"
 * is the claim least likely to have been.
 *
 * A review that genuinely could not sample anything is not an approval — it is
 * `--status inconclusive`, which the receipt already models and which costs the reviewer
 * one flag and one reason.
 */
const MIN_SAMPLED_CLAIMS = 2

/** The separator between the three parts of `--sampled`. Deliberately not a character that
 *  shows up inside a shell command or a test name. */
const SAMPLE_SEP = '::'

function collect(value: string, previous: string[]): string[] {
  return [...previous, value]
}

function parseSampled(raw: string[]): SampledClaim[] {
  return raw.map(entry => {
    const parts = entry.split(SAMPLE_SEP).map(s => s.trim())
    if (parts.length !== 3 || parts.some(p => p === '')) {
      console.log(chalk.red(`✗ --sampled could not be read: ${entry}`))
      console.log(chalk.gray(`  Expected three parts separated by ${SAMPLE_SEP} — claim, command, result:`))
      console.log(chalk.gray('    --sampled "design.md says src/auth/token.ts exists :: ls src/auth/token.ts :: file listed"'))
      console.log(chalk.gray('  The command is the part that cannot be left out: a claim and a result with'))
      console.log(chalk.gray('  nothing run between them is a second opinion, not a verification.'))
      console.log(chalk.cyan(`  Re-run with each claim in that shape: sisaas receipt seal --story <id> --sampled "<claim> ${SAMPLE_SEP} <command> ${SAMPLE_SEP} <result>" …`))
      process.exit(1)
    }
    return { claim: parts[0], command: parts[1], result: parts[2] }
  })
}

receiptCommand
  .command('seal')
  .description('Freeze the reviewed state of a story. Run this at REVIEW PASS, before the story is marked done.')
  .requiredOption('--story <id>', 'Story id, matching specs/<id>/')
  .option('--base <ref>', 'Commit the story started from. Defaults to the merge-base with the default branch.')
  .option('--head <ref>', 'Commit the story ends at. Pins the seal to base..head as committed — use it in a shared working tree, where HEAD and untracked files belong to other stories.')
  .option('--status <status>', 'approved | failed | inconclusive', 'approved')
  .option('--reason <text>', 'Why — required for failed and inconclusive')
  .option('--sampled <claim::command::result>',
          'A claim you settled by running something. Repeat it — an approved receipt needs at least two.',
          collect, [] as string[])
  .option('--leaves-behind <text>',
          'What this story leaves running that nobody will finish — or the literal word "nothing". Required to approve.')
  .option('--deletes <path>',
          'A declared file this story DELETED on purpose. Repeat it. Without this, a reviewed deletion breaks every earlier receipt that owned the file, forever — ownership transfers by hash match, and a deleted file has no hash to match.',
          collect, [] as string[])
  .action((opts: { story: string; base?: string; head?: string; status: string; reason?: string; sampled: string[]; leavesBehind?: string; deletes: string[] }) => {
    const status = opts.status as ReceiptStatus
    if (!['approved', 'failed', 'inconclusive'].includes(status)) {
      console.log(chalk.red(`✗ Unknown status '${opts.status}' — expected approved, failed or inconclusive`))
      console.log(chalk.cyan(`  Re-run with one of them, e.g.: sisaas receipt seal --story ${opts.story} --status failed --reason "…"`))
      process.exit(1)
    }
    if (status !== 'approved' && !opts.reason) {
      console.log(chalk.red(`✗ --reason is required for status '${status}'`))
      console.log(chalk.gray('  A receipt that records a failure without saying why teaches nobody anything.'))
      console.log(chalk.cyan(`  Re-run with it: sisaas receipt seal --story ${opts.story} --status ${status} --reason "<what the review found>"`))
      process.exit(1)
    }

    // R4-12 (2026-10-05): an id nobody specced is refused before anything else is asked of it.
    // The refusal below printed a copy-pasteable example, and following it sealed an APPROVED
    // receipt for a story that did not exist — a receipt nothing can ever hold to its contract.
    // A story exists when the ledger lists it or its spec directory is on disk (either is enough:
    // a ledger is sometimes written after the first spec, and receipts predate some ledgers).
    const known = loadStories(process.cwd()).some(s => idOfStory(s) === opts.story)
      || existsSync(join(process.cwd(), 'specs', opts.story))
    if (!known) {
      console.log(chalk.red(`✗ No story ${opts.story} — it is not in specs/feature_list.json and specs/${opts.story}/ does not exist`))
      console.log(chalk.gray('  A receipt binds a review to a story contract; an id with no contract has nothing to bind to.'))
      console.log(chalk.cyan('  The ids that exist: sisaas story list — re-run with one of them (a typo is the usual cause).'))
      process.exit(1)
    }

    const sampled = parseSampled(opts.sampled)
    if (status === 'approved' && sampled.length < MIN_SAMPLED_CLAIMS) {
      console.log(chalk.red(`✗ An approved receipt records at least ${MIN_SAMPLED_CLAIMS} sampled claims — got ${sampled.length}`))
      console.log('')
      console.log(chalk.gray('  Step 4b of the review is to pick 2–3 claims and settle them by EXECUTING:'))
      console.log(chalk.gray('  run the command, read the line, count the thing. Record each one here.'))
      console.log('')
      console.log(chalk.gray('    sisaas receipt seal --story ' + opts.story + ' \\'))
      // R4-12: the example used to carry invented results ("14 passed, 0 failed"); copied verbatim it
      // sealed claims nobody had run. Each part is now the slot the reviewer fills from THIS story.
      console.log(chalk.gray(`      --sampled "<a claim from the ${opts.story} implementer report> :: <the command you ran> :: <what it printed>" \\`))
      console.log(chalk.gray(`      --sampled "<a file specs/${opts.story}/design.md declares> :: <the command that lists it> :: <what it printed>" \\`))
      console.log(chalk.gray('      --leaves-behind "<what it leaves running that nobody will finish, or: nothing>"'))
      console.log('')
      console.log(chalk.gray('  Why it is enforced and not asked for: of ~19 findings agents reported in one'))
      console.log(chalk.gray('  run, two were false, and both were caught only by running the command instead'))
      console.log(chalk.gray('  of believing the sentence. Nothing could tell a reviewer who sampled from one'))
      console.log(chalk.gray('  who wrote the heading — this is what makes the difference visible.'))
      console.log('')
      console.log(chalk.gray('  If the review could not sample anything, it did not pass:'))
      console.log(chalk.gray(`    sisaas receipt seal --story ${opts.story} --status inconclusive --reason "..."`))
      process.exit(1)
    }

    const state = readState()

    let head: string
    try { head = git('rev-parse HEAD') } catch {
      console.log(chalk.red('✗ Not a git repository — a receipt binds to commits, so this cannot be sealed'))
      console.log(chalk.cyan('  Run it from the project root, inside its repository (`git rev-parse --show-toplevel` names it), with the story committed.'))
      process.exit(1)
    }
    const pinned = opts.head ? resolveBase(opts.head) : null
    if (opts.head && !pinned) {
      console.log(chalk.red(`✗ --head ${opts.head} does not resolve to a commit`))
      console.log(chalk.cyan(`  The commits it could be: \`git log --oneline -10\` — re-run with one, or without --head to seal HEAD.`))
      process.exit(1)
    }
    if (pinned) head = pinned

    const files: Record<string, string> = {}
    /** Declared paths this story deleted on purpose — see the --deletes block below. */
    const deletedPaths: string[] = []
    let base = ''

    // Only an approved receipt needs a content seal. A failed or inconclusive
    // one records that the attempt happened and why — there is no approved
    // content to bind it to.
    if (status === 'approved') {
      const resolved = resolveBase(opts.base)
      if (!resolved) {
        console.log(chalk.red('✗ Could not resolve a base commit for this story'))
        console.log(chalk.gray('  Pass it explicitly:  sisaas receipt seal --story ' + opts.story + ' --base <sha>'))
        console.log(chalk.gray(''))
        console.log(chalk.gray('  Refusing to fall back to HEAD on purpose: session-checkpoint.js commits'))
        console.log(chalk.gray('  work in progress every 15 minutes, so a diff against HEAD is empty and'))
        console.log(chalk.gray('  would seal an empty change set while reporting success.'))
        process.exit(1)
      }
      base = resolved

      const changed = changedFiles(base, pinned ?? undefined)
      if (changed.length === 0) {
        console.log(chalk.yellow(`⚠️  No files changed between ${base.slice(0, 8)} and ${pinned ? pinned.slice(0, 8) : 'the working tree'}`))
        console.log(chalk.gray('  Either the base is wrong or this story changed nothing. Both are worth checking'))
        console.log(chalk.gray('  before sealing — an empty receipt passes every downstream gate for free.'))
        console.log(chalk.cyan(`  Where the story's commits start: \`git log --oneline -15\` — re-run with --base <the commit before them>.`))
        process.exit(1)
      }
      // ── Seal the story's OWN files, not everything in the range ──────────────────────────
      //
      // `changedFiles(base, head)` answers "what moved between two commits", and that is not the
      // same question as "what did this story ship". Two things pull them apart, and both are
      // ordinary rather than exotic.
      //
      // The base default is the merge-base with the default branch. On a repo that works straight
      // on `main` — which is most of them, and every SiSaaS run so far — that resolves to the root
      // commit, so the range is the entire history. the field run's first seal, 2026-09-10, sealed 918
      // files for a story that declared 26.
      //
      // And a shared working tree puts three stories' files in one commit by necessity. the field run's
      // PDF-03, INF-08 and UI-03 could not commit apart: PDF-03 shared `package.json` with INF-08
      // and both i18n catalogues with UI-03. `--head` was built for exactly that case and fixes
      // WHEN the content is read — as committed, not from a dirty tree — but not WHICH files.
      //
      // The scope guard already answers the real question: a story may only write what its
      // contract declares, so contract ∩ changed IS its footprint. Sealing more than that makes
      // every receipt invalidate on every unrelated edit, and a seal that breaks constantly is one
      // that gets ignored — the same way a guard that cries wolf gets switched off.
      const contract = contractOf(process.cwd(), opts.story)
      const own = contract.size > 0 ? changed.filter(rel => contract.has(rel)) : changed
      if (contract.size === 0) {
        console.log(chalk.yellow(`⚠️  ${opts.story} declares no file contract, so the whole ${base.slice(0, 8)}..${(pinned ?? head).slice(0, 8)} range is being sealed.`))
        console.log(chalk.gray('   That is ' + changed.length + ' file(s), and it will invalidate on any edit to any of them.'))
        console.log(chalk.gray('   A design.md with "Files to CREATE"/"Files to MODIFY" is what narrows this.'))
        console.log('')
      } else if (own.length === 0) {
        console.log(chalk.red(`✗ None of the ${changed.length} changed file(s) is declared by ${opts.story}.`))
        console.log(chalk.gray('  Either the base is wrong, or this story’s work is not in that range.'))
        console.log(chalk.gray('  Sealing nothing would pass every downstream gate for free, so it stops here.'))
        console.log(chalk.cyan(`  What the story declares: sisaas story contract ${opts.story} · what the range changed: \`git diff --stat ${base.slice(0, 12)}\``))
        process.exit(1)
      } else if (own.length < changed.length) {
        console.log(chalk.gray(`  ${own.length} of ${changed.length} changed file(s) are declared by ${opts.story}; the rest belong to other stories or to the leader.`))
      }

      // ── A declared file that fell through changedFiles()'s two-read union ────────────────
      //
      // `changedFiles()` (above) answers "what changed" by unioning two separate git reads taken
      // moments apart — a committed-diff read, then a working-tree-status read — and a commit
      // landing in that gap (a concurrent session-checkpoint, or another story sharing this tree)
      // can leave a genuinely modified file invisible to both: too early for the first read,
      // already clean for the second. INF-23's first seal sealed 1 of its 2 declared files this
      // way. It raised no error — it sealed, printed a smaller number, and moved on — and the
      // file that fell out was left unsigned forever, which is the exact hole receipts exist to
      // close, opened up inside receipts.
      //
      // The check below asks the question a different way for exactly the files `own` did not
      // already answer for: does this declared file's content actually differ between `base` and
      // now? One hash of the base blob, one hash of the current content — the same two reads
      // `own`'s files already get on the way to being sealed (line below), just pointed at the
      // files that did NOT make it. A file that was simply never touched (R3 — declaring a file
      // never obliges touching it) hashes the same both times and stays silent; only a genuine,
      // unseen difference gets named.
      if (contract.size > 0) {
        const own_ = new Set(own)
        const missed = [...contract]
          // A declared DIRECTORY (`public/`, `supabase/migrations/`) is not a file: `git show
          // base:public/` prints a tree listing and the working-tree read returns null, so it always
          // "differed" and the seal refused with a race nobody ran (INFRA-01, PIPE-01, 2026-10-07).
          .filter(rel => !rel.endsWith('/'))
          .filter(rel => !own_.has(rel) && isSealable(rel))
          .filter(rel => hashFile(rel, base) !== hashFile(rel, pinned ?? undefined))
          .sort()
        if (missed.length > 0) {
          // Three doors land here with the identical symptom — a declared file whose content
          // differs from `base` but never made it into `changed` — and only ONE of them is the
          // timing race the message below was written for (INF-25). For the other two, retrying
          // the same command against the same inputs fails identically, forever:
          //
          //   (1) `base` is not an ancestor of this seal's head. changedFiles()'s tracked half is
          //       a three-dot diff, walking from merge-base(base, head) forward — not from `base`
          //       itself — so a file that differs from `base` but matches the merge-base is
          //       invisible to it every time this `base` is used. INF-25's own SMOKE-01 fixture
          //       IS this door, mislabelled as a race.
          //   (2) A declared file was renamed. Content is unchanged, only the path moved; git
          //       reports that as the new path appearing, not the old path changing — so the old
          //       path the contract still names never shows up as "changed" at all. Retrying
          //       reruns the identical, already-committed rename.
          //
          // INF-27: an instruction that cannot be obeyed is worse than none — it spends the
          // reader's time and then makes them doubt their own reading, worse still in a rejection
          // where the reader is already blocked. So each door gets told what is actually true of
          // it, and "retry" is said ONLY where retrying is the fix.
          let baseIsAncestor = true
          try { git(`merge-base --is-ancestor ${base} ${head}`) } catch { baseIsAncestor = false }

          if (!baseIsAncestor) {
            const headLabel = pinned ? pinned.slice(0, 8) : 'HEAD'
            console.log(chalk.red(`✗ ${missed.length} declared file(s) differ from ${base.slice(0, 8)} but did not make it into this seal:`))
            for (const f of missed) console.log(chalk.red(`    ${f}`))
            console.log('')
            console.log(chalk.gray(`  ${base.slice(0, 8)} is not an ancestor of ${headLabel} — the three-dot diff this seal reads`))
            console.log(chalk.gray('  walks from their merge-base forward, not from --base itself, so a file that differs'))
            console.log(chalk.gray('  from --base but matches the merge-base never shows up as changed. The same --base'))
            console.log(chalk.gray('  always resolves to the same merge-base, so running this exact command again changes'))
            console.log(chalk.gray('  nothing.'))
            console.log('')
            console.log(chalk.gray('  Pass a --base that is actually an ancestor of this story\'s tip, or a --head that'))
            console.log(chalk.gray('  points at the commit --base was meant to be measured against.'))
            console.log(chalk.cyan(`  The ancestors of this tip: \`git log --oneline ${headLabel} -15\` — re-run with one as --base.`))
            process.exit(1)
          }

          // `base` IS an ancestor: separate a genuine rename (deterministic, already settled in
          // history — `git diff --name-status` marks it `R`) from whatever is left, which is the
          // real race this check exists to catch.
          let renameOut = ''
          try {
            renameOut = pinned
              ? git(`diff --name-status -M ${base} ${pinned}`)
              : git(`diff --name-status -M ${base}`)
          } catch { renameOut = '' }
          const renameOf = new Map<string, string>()
          for (const line of renameOut.split('\n')) {
            const m = /^R\d*\t(.+)\t(.+)$/.exec(line)
            if (m) renameOf.set(m[1], m[2])
          }

          const renamed = missed.filter(f => renameOf.has(f))
          const raced = missed.filter(f => !renameOf.has(f))

          if (renamed.length > 0) {
            console.log(chalk.red(`✗ ${renamed.length} declared file(s) were renamed since ${base.slice(0, 8)} — that is not a race, it is a mismatch:`))
            for (const f of renamed) console.log(chalk.red(`    ${f} -> ${renameOf.get(f)}`))
            console.log('')
            console.log(chalk.gray('  Content is unchanged; only the path moved. A rename never appears as "changed" —'))
            console.log(chalk.gray('  the old path is simply gone, not modified, so no read of what changed was ever'))
            console.log(chalk.gray('  going to catch it, race or no race.'))
            console.log('')
            console.log(chalk.gray('  The contract and the file need to agree on one name: update design.md to declare'))
            console.log(chalk.gray('  the new path, or move the file back to the one it declares.'))
            console.log('')
          }

          if (raced.length > 0) {
            console.log(chalk.red(`✗ ${raced.length} declared file(s) differ from ${base.slice(0, 8)} but did not make it into this seal:`))
            for (const f of raced) console.log(chalk.red(`    ${f}`))
            console.log('')
            console.log(chalk.gray('  The tree moved while this seal was measuring it — a concurrent commit can land'))
            console.log(chalk.gray('  between the committed-diff read and the working-tree read. Retrying is the fix:'))
            console.log(chalk.gray('  the race window is the width of two git calls, not the width of a review.'))
            console.log('')
            console.log(chalk.gray(`    sisaas receipt seal --story ${opts.story} ...`))
          }

          process.exit(1)
        }
      }

      // ── A declared file that no longer exists at head: deleted, or a rename git's own -M
      // (50% similarity by default) does not recognise as one (INF-28) ────────────────────
      //
      // `own` is already `changed` narrowed to the contract, and `changedFiles()`'s
      // `git diff --name-only` reports a deleted path exactly like any other changed path — so a
      // declared file that was DELETED, or renamed with content rewritten past git's default
      // rename threshold (reported as D+A, not R), makes it all the way into `own`. It used to
      // reach the hashing loop below with nothing guarding it: `hashFile` of a gone path returns
      // null, `if (h)` silently dropped it, and the comment that stood there — "deleted files
      // carry no content to seal" — is true about the hash and was being read as license for the
      // silence too. `own.length === changed.length` whenever nothing else in the diff is
      // undeclared, so even the "N of M declared" line elsewhere in this function never fired:
      // exit 0, and not one word.
      // A deletion the reviewer DECLARED is not a contract/tree disagreement — it is the
      // change under review. Without a way to say so, a legitimate reviewed deletion breaks
      // every earlier receipt that owned the file for the rest of the project's life:
      // `verify` transfers ownership by hash match, and a deleted file has no hash to match,
      // so it reports "deleted after approval" against a story that did nothing wrong. Found
      // 2026-09-16 in the field run, where SEO-01 removed an orphaned `opengraph-image.png` that two
      // earlier receipts still owned, and no incantation could make the board green.
      //
      // It stays narrow: a path only counts as a declared deletion if the CONTRACT declares
      // it (it has to be in `own` to reach here at all) AND the seal names it explicitly.
      // Saying it twice is the point — a deletion nobody typed out is a deletion nobody read.
      const declaredDeletes = new Set(opts.deletes.map(p => p.replace(/\\/g, '/')))
      const gone = own.filter(rel => hashFile(rel, pinned ?? undefined) === null && !declaredDeletes.has(rel))

      // Named on the command line but not actually gone: the reviewer believes they deleted
      // something they did not. Louder than silence, because the belief is the dangerous part.
      const notActuallyGone = [...declaredDeletes].filter(rel => hashFile(rel, pinned ?? undefined) !== null)
      if (notActuallyGone.length > 0) {
        console.log(chalk.red(`✗ --deletes names ${notActuallyGone.length} file(s) that are still on disk:`))
        for (const f of notActuallyGone) console.log(chalk.red(`    ${f}`))
        console.log('')
        console.log(chalk.gray('  Either the deletion did not happen, or the path is wrong. A receipt that'))
        console.log(chalk.gray('  records a deletion that did not occur hands the file to a story that never'))
        console.log(chalk.gray('  touched it, and the real owner stops being asked about it.'))
        console.log(chalk.cyan('  Is it deleted in the sealed tree? `git status --short` — re-run without the --deletes of a file that is still there.'))
        process.exit(1)
      }

      // Against the CONTRACT, not against `own`. `own` is the contract narrowed to the
      // base..head diff, and a file created after base and deleted before head nets to no
      // change in that diff — it is absent at both ends. That is exactly the shape of a
      // legitimate declared deletion of something a recent story introduced, and checking
      // `own` refused it. Measured on SEO-01, whose base predates the file's creation.
      const undeclaredDeletes = [...declaredDeletes].filter(rel => contract.size > 0 && !contract.has(rel))
      if (undeclaredDeletes.length > 0) {
        console.log(chalk.red(`✗ --deletes names ${undeclaredDeletes.length} file(s) this story's contract does not declare:`))
        for (const f of undeclaredDeletes) console.log(chalk.red(`    ${f}`))
        console.log('')
        console.log(chalk.gray('  Declare the path in design.md first. Deleting a file the contract never'))
        console.log(chalk.gray('  named is the same class of move the scope guard exists to refuse — doing it'))
        console.log(chalk.gray('  through a receipt flag would be a way around it, not a way through it.'))
        console.log(chalk.cyan(`  What the contract declares now: sisaas story contract ${opts.story} — add the row to design.md, then re-run this.`))
        process.exit(1)
      }

      for (const rel of declaredDeletes) deletedPaths.push(rel)

      if (gone.length > 0) {
        // git's own rename detector defaults to 50% line similarity; a heavy rewrite of the same
        // file can fall under that and still be a rename, not a deletion. A much lower floor
        // (1%) still pairs a rewrite that IS the same file moved — separate that from a path
        // that has no plausible new location at all, which is a real deletion.
        let laxOut = ''
        try {
          laxOut = pinned
            ? git(`diff --name-status -M1% ${base} ${pinned}`)
            : git(`diff --name-status -M1% ${base}`)
        } catch { laxOut = '' }
        const candidateOf = new Map<string, string>()
        for (const line of laxOut.split('\n')) {
          const m = /^R\d*\t(.+)\t(.+)$/.exec(line)
          if (m) candidateOf.set(m[1], m[2])
        }

        const rewritten = gone.filter(f => candidateOf.has(f))
        const deleted = gone.filter(f => !candidateOf.has(f))
        const headLabel = pinned ? pinned.slice(0, 8) : 'the working tree'

        console.log(chalk.red(`✗ ${own.length - gone.length} of ${own.length} declared file(s) actually sealed — ${gone.length} no longer exist at ${headLabel}:`))
        console.log('')

        if (rewritten.length > 0) {
          console.log(chalk.red(`  ${rewritten.length} declared file(s) look like a rename git does not recognise as one:`))
          for (const f of rewritten) console.log(chalk.red(`    ${f} -> ${candidateOf.get(f)}`))
          console.log('')
          console.log(chalk.gray('  git\'s rename detector requires 50% line similarity by default; this content'))
          console.log(chalk.gray('  changed past that, so git reports the old path deleted and the new path added'))
          console.log(chalk.gray('  instead of a rename. The contract and the tree need to agree on one name:'))
          console.log(chalk.gray('  update design.md to declare the new path, or move the file back to the one'))
          console.log(chalk.gray('  it declares.'))
          console.log('')
        }

        if (deleted.length > 0) {
          console.log(chalk.red(`  ${deleted.length} declared file(s) were deleted, with no plausible new location:`))
          for (const f of deleted) console.log(chalk.red(`    ${f}`))
          console.log('')
          console.log(chalk.gray('  The contract still declares this path and the tree no longer has it. The'))
          console.log(chalk.gray('  contract and the tree need to agree: update design.md if the deletion was'))
          console.log(chalk.gray('  intentional, or restore the file if it was not.'))
          console.log(chalk.cyan(`  A deletion the review signed off: sisaas receipt seal --story ${opts.story} --deletes ${deleted[0]} … (repeat per file)`))
          console.log('')
        }
        console.log(chalk.cyan(`  The contract as the guard reads it: sisaas story contract ${opts.story}`))

        process.exit(1)
      }

      for (const rel of own) {
        const h = hashFile(rel, pinned ?? undefined)
        if (h) files[rel] = h
      }

      // ── A re-seal never polices LESS than the receipt it replaces, silently ──────────────
      //
      // The latest approved receipt governs, so a re-seal that drops a file stops anyone from
      // watching it. Measured 2026-10-07 on the dogfood project: re-sealing AUTH-01 after a review of
      // its drift sealed 27 files where the old receipt had 36. Three were UI components AUTH-01
      // itself created, dropped because its contract row abbreviates siblings
      // ("`src/components/ui/Button.tsx` · `Input.tsx` · `Label.tsx`") and the parser keeps only
      // the full path. Nothing said so, and those components were left watched by nobody. A file
      // the previous receipt sealed is carried forward at the current bytes when it still exists
      // and is sealable, and the carry is printed so it is a decision, not a side effect.
      // Every earlier approved receipt of the story, not only the latest: a re-seal that already
      // shrank (the AUTH-01 one above, before this existed) must not launder the loss onward.
      const previousFiles = new Set(
        (state.receipts ?? []).filter(r => r.story === opts.story && r.status === 'approved').flatMap(r => Object.keys(r.files ?? {}))
      )
      const carried: string[] = []
      for (const rel of previousFiles) {
        if (rel in files || !isSealable(rel) || !ownsSpecOf(opts.story, rel)) continue
        const h = hashFile(rel, pinned ?? undefined)
        if (!h) continue
        files[rel] = h
        carried.push(rel)
      }
      if (carried.length) {
        console.log(chalk.gray(`  ${carried.length} file(s) the previous ${opts.story} receipt sealed are carried forward (not in this range ∩ contract):`))
        for (const rel of carried) console.log(chalk.gray(`    ${rel}`))
      }
    }

    // An approved receipt has to answer what it leaves running. "nothing" is an answer;
    // silence is not.
    //
    // CHECKED HERE, LAST, AND EL ORDEN ES DELIBERADO: las refusals estructurales —tu
    // contrato no cuadra con el árbol, un archivo declarado se renombró, no hay base
    // resoluble— son más urgentes y tienen que hablar primero. Poniendo esta validación
    // arriba, cuatro checks del smoke dejaron de poder llegar a su propia aserción: el
    // sello refusaba por el flag antes de mirar los archivos. Un guard que se adelanta a
    // uno más específico esconde el problema real.
    //
    // MEASURED, and this is the whole reason the flag exists: a story deleted MOCK_CASE
    // and left MOCK_USER alive — the next declaration in the same file. That story SAW
    // it: its own comment reasons about why a written-once value rendered as a live
    // figure is dangerous. It could not touch it (the file was not in its contract, and
    // the scope guard refused, correctly) and it had NOWHERE TO WRITE IT DOWN. The
    // fabricated identity — a name and an email belonging to nobody — then shipped to
    // every signed-in screen for weeks, and was found by the founder opening the product
    // and reading someone else's name in their own profile.
    //
    // The knowledge existed. The form did not.
    if (status === 'approved' && !opts.leavesBehind) {
      console.log(chalk.red('✗ --leaves-behind is required to approve'))
      console.log('')
      console.log(chalk.gray('  What does this story leave running that nobody will finish? Scaffolding'))
      console.log(chalk.gray('  still wired up, a control with no destination yet, a mock a later story'))
      console.log(chalk.gray('  has to retire, a guard you could not extend because the file was not yours.'))
      console.log('')
      console.log(chalk.gray('    sisaas receipt seal --story ' + opts.story + ' \\'))
      console.log(chalk.gray('      --leaves-behind "MOCK_USER still feeds the sidebar — out of contract, needs its own story"'))
      console.log('')
      console.log(chalk.gray('  If it leaves nothing, say so — it is recorded as a claim, not as silence:'))
      console.log(chalk.gray('    --leaves-behind nothing'))
      console.log('')
      console.log(chalk.gray('  Why it is a required field and not a question: one story deleted a mock and'))
      console.log(chalk.gray('  left the one on the next line alive. It SAW it — its own comment reasons'))
      console.log(chalk.gray('  about the danger — and could not touch it, because the file was not in its'))
      console.log(chalk.gray('  contract. The knowledge existed; the form did not. That fabricated identity'))
      console.log(chalk.gray('  shipped to every signed-in screen for weeks.'))
      process.exit(1)
    }

    const receipt: StoryReceipt = {
      story: opts.story,
      status,
      base_sha: base,
      head_sha: head,
      files,
      sealed_at: new Date().toISOString(),
      sealed_by: identity(),
      ...(opts.reason ? { reason: opts.reason } : {}),
      ...(sampled.length ? { sampled } : {}),
      ...(opts.leavesBehind ? { leaves_behind: opts.leavesBehind } : {}),
      ...(deletedPaths.length ? { deleted: [...new Set(deletedPaths)].sort() } : {}),
    }

    // Append-only, exactly like gate_log and progress/archive/. A story that goes
    // through review twice has two receipts; the latest approved one governs, and
    // the earlier attempts are the record of what it took to get there.
    const history = appendReceipt(receipt)

    console.log('')
    if (status === 'approved') {
      console.log(chalk.green(`✅ Receipt sealed — ${chalk.bold(opts.story)}`))
      console.log(chalk.gray(`   base ${base.slice(0, 8)} → head ${head.slice(0, 8)}`))
      console.log(chalk.gray(`   ${Object.keys(files).length} file(s) sealed · by ${receipt.sealed_by}`))
      console.log(chalk.gray(`   ${sampled.length} claim(s) settled by execution:`))
      for (const s of sampled) {
        console.log(chalk.gray(`     · ${s.claim}`))
        console.log(chalk.gray(`       ${s.command}  →  ${s.result}`))
      }
      console.log('')
      console.log(chalk.gray('   Delivery gates now validate against this receipt. Editing any sealed file'))
      console.log(chalk.gray('   invalidates it — the story goes back through review, it is not re-approved.'))
    } else {
      console.log(chalk.yellow(`📋 Receipt recorded — ${chalk.bold(opts.story)} · ${status}`))
      console.log(chalk.gray(`   ${opts.reason}`))
      if (status === 'inconclusive') {
        console.log('')
        console.log(chalk.gray('   Not counted as a review iteration: the review could not run, which is'))
        console.log(chalk.gray('   not the same fact as the implementation being wrong.'))
      }
      // ── The correction budget, said out loud ───────────────────────────────────────────
      //
      // One bounded correction per review, then approval or the founder — the rule `sisaas
      // review` enforces for slices, applied here to the per-story loop. It was always the
      // intent and never a mechanism: the field run's INF stories ran nine, eleven and six review rounds,
      // each one "just fix what the reviewer found", and the founder lived the sum as weeks
      // without finishing. The failure is still recorded either way — refusing to record a
      // failure would only hide the count this message is made from. Counted INCLUDING the
      // receipt just appended, so the first failure reads "1 of 1" and the second reads spent.
      if (status === 'failed') {
        const failures = history.filter(r => r.story === opts.story && r.status === 'failed').length
        console.log('')
        if (failures <= 1) {
          console.log(chalk.yellow('   Correction 1 of 1: fix ONLY the reviewer\'s findings, then review again. A second FAIL is not another round.'))
        } else {
          console.log(chalk.red(`   ⛔ correction budget exhausted for ${opts.story}: register the remaining findings for the founder`))
          console.log(chalk.red('      (`sisaas ask add --id <slug> --question "…" --phase implementation --closable-by founder`)'))
          console.log(chalk.red('      instead of dispatching another implementer round.'))
        }
      }
    }
    console.log('')
  })

receiptCommand
  .command('verify')
  .description('Re-hash the files a receipt sealed and compare. Exits 1 if anything changed after approval.')
  .option('--story <id>', 'Verify one story. Default: every story with an approved receipt.')
  .action((opts: { story?: string }) => {
    const state = readState()
    const all = state.receipts ?? []

    // The latest approved receipt per story is the one that governs.
    const governing = new Map<string, StoryReceipt>()
    for (const r of all) {
      if (r.status !== 'approved') continue
      if (opts.story && r.story !== opts.story) continue
      governing.set(r.story, r)
    }

    console.log('')
    console.log(chalk.bold('SiSaaS — Receipt verification'))
    console.log(chalk.gray('─'.repeat(60)))

    if (governing.size === 0) {
      if (opts.story) {
        console.log(chalk.red(`\n✗ No approved receipt for story '${opts.story}'`))
        console.log(chalk.gray('  The story was never sealed, so there is nothing authorising it to ship.'))
        console.log(chalk.gray('  After REVIEW PASS, fill these slots from two claims you actually checked:'))
        console.log(chalk.gray(`  sisaas receipt seal --story ${opts.story} --base <base> --sampled "<claim> :: <command> :: <result>" --sampled "<second claim> :: <second command> :: <second result>" --leaves-behind "<remaining work or nothing>"`))
        process.exit(1)
      }
      console.log(chalk.yellow('\n⚠️  No approved receipts yet — nothing to verify\n'))
      return
    }

    let broken = 0

    let unsampled = 0

    // A file's owner is the story whose receipt records THE HASH THAT IS ON DISK. Shared files
    // (package.json, a lockfile, a runbook every story appends to) are legitimately re-sealed by
    // each later story; the earlier receipt keeps its record but no longer polices that file —
    // otherwise every done story reads ✗ as soon as the next one ships, and a gate that always
    // fails gets ignored (2026-08-27, six of six).
    //
    // OWNERSHIP TRANSFERS BY DEMONSTRATED MATCH, NOT BY TIMESTAMP. This loop used to hand the
    // file to whichever receipt was sealed LAST, and that is wrong whenever a seal is taken
    // retroactively: the field run's AGT-09 was sealed from a base and head reconstructed out of the
    // commit log after the fact, so its `sealed_at` is later than AGT-11's while its content is
    // older. Ordering by timestamp therefore made AGT-09 police two files AGT-11 had already
    // re-sealed, and `receipt verify` reported it broken against bytes another approved receipt
    // covers exactly. The same bug was found and fixed in `template/.sisaas/scripts/
    // verify-receipts.js` on 2026-09-10 and never ported here; found 2026-09-11 by running both
    // verifiers on one tree and getting two different answers — six broken against nine, each
    // list containing stories the other cleared.
    //
    // A hash match is not a claim about who sealed most recently. It is the observation that the
    // bytes on disk are bytes some approved review signed, which is the only question this
    // command actually asks. Files whose hash matches no receipt keep their last sealer, so drift
    // is still reported by exactly one story rather than by none.
    // Hash match ONLY — there is deliberately no fall-back to "whoever sealed last". A file whose
    // content matches no approved receipt has an owner of `undefined`, and every story that
    // claimed it then reports it broken. That is not duplicated noise: the number of receipts a
    // single unsigned file invalidates is exactly how much approved review it silently undid, and
    // one arbitrary story carrying the report hides the other claims instead of answering them.
    const owner = new Map<string, string>()
    for (const r of governing.values()) {
      for (const [rel, expected] of Object.entries(r.files)) {
        if (hashFile(rel) === expected) owner.set(rel, r.story)
      }
      // A DELETION a review signed off on, claimed the same way a hash match claims a file.
      // Without this, the transfer above can never fire for a removed path — there are no
      // bytes to match — so a legitimate deletion reports "deleted after approval" against
      // every earlier receipt that owned the file, for the rest of the project's life.
      //
      // Still checked against the tree rather than trusted: a receipt claiming to have
      // deleted a file that is sitting right there claims nothing. `seal` refuses to write
      // such an entry; this is the second look, because state.json is hand-editable and the
      // whole point of `verify` is to not take the ledger's word for it.
      for (const rel of r.deleted ?? []) {
        if (hashFile(rel) === null) owner.set(rel, r.story)
      }
    }

    for (const [story, r] of [...governing].sort()) {
      const drifted: string[] = []
      const missing: string[] = []
      const superseded: string[] = []

      for (const [rel, expected] of Object.entries(r.files)) {
        if (!isSealable(rel)) continue           // ledger file caught by a pre-2026-08-27 seal
        if (!ownsSpecOf(story, rel)) continue    // another story's spec — never this one's to police
        const actual = hashFile(rel)
        if (actual === expected) continue
        // Not ours any more: a later approved receipt records the hash that is on disk, so the
        // bytes there now WERE reviewed and that story is the one answerable for them. Named at
        // the end rather than skipped in silence — an invisible transfer is how "verified" stops
        // meaning anything. `owner` is set by hash match only, so an unsigned file transfers to
        // nobody and is reported here, against every receipt that claimed it.
        const holder = owner.get(rel)
        if (holder && holder !== story) {
          // Say WHICH kind of transfer: re-sealed with new bytes, or deleted outright. They
          // read identically in a list and they are not the same event — one means somebody
          // reviewed a change to this file, the other means the file is gone and a review
          // said so. A reader chasing "where did my file go" needs the difference.
          superseded.push(hashFile(rel) === null ? `${rel} → ${holder} (deleted)` : `${rel} → ${holder}`)
          continue
        }
        // No later receipt holds these bytes — but an approved slice review may have read them
        // (build-first reviews slices, not stories). See reviewedBy in lib/receipt-hash.ts.
        const review = reviewedBy(rel, reviewRecordsForReceipts(state.review_log ?? []))
        if (review) {
          superseded.push(actual === null ? `${rel} → review ${review} (deleted)` : `${rel} → review ${review}`)
          continue
        }
        if (actual === null) missing.push(rel)
        else drifted.push(rel)
      }

      if (drifted.length === 0 && missing.length === 0) {
        const note = superseded.length ? `, ${superseded.length} since re-sealed or reviewed` : ''
        console.log(chalk.green(`  ✓ ${chalk.bold(story.padEnd(24))} ${Object.keys(r.files).length} file(s) intact${note}`))
        console.log(chalk.gray(`    sealed ${r.sealed_at.slice(0, 10)} by ${r.sealed_by} · base ${r.base_sha.slice(0, 8)}`))
      } else {
        broken++
        console.log(chalk.red(`  ✗ ${chalk.bold(story.padEnd(24))} receipt no longer matches the tree`))
        for (const f of drifted) console.log(chalk.red(`      modified after approval:  ${f}`))
        for (const f of missing) console.log(chalk.red(`      deleted after approval:   ${f}`))
      }
      for (const f of superseded) console.log(chalk.gray(`      ownership transferred:    ${f}`))

      // A passed review that recorded no sampled claim is the case this half exists for.
      // The hashes above prove the CODE did not move since the review; they say nothing
      // about whether the review checked anything. `seal` refuses to write such a receipt,
      // so one can only arrive here two ways: sealed by a CLI from before the field
      // existed, or hand-edited into state.json. Both are worth stopping on, and neither
      // is repaired by re-sealing — that would approve a review nobody performed.
      const claims = r.sampled ?? []
      if (claims.length === 0) {
        unsampled++
        console.log(chalk.red(`    ✗ approved with no sampled claims recorded`))
      } else {
        for (const s of claims) {
          console.log(chalk.gray(`    ↳ ${s.claim}`))
          console.log(chalk.gray(`      ${s.command}  →  ${s.result}`))
        }
      }
    }

    console.log('')
    console.log(chalk.gray('─'.repeat(60)))

    if (unsampled > 0) {
      console.log(chalk.red(`❌ ${unsampled} approved receipt(s) record no claim settled by execution`))
      console.log('')
      console.log(chalk.gray('Step 4b of a review is to sample 2–3 claims and settle them by running'))
      console.log(chalk.gray('something. Agent reports carry a measured error rate above 10%, so a review'))
      console.log(chalk.gray('that only read is a review that inherits it. A receipt without those claims'))
      console.log(chalk.gray('cannot tell you whether the sampling happened.'))
      console.log('')
      console.log(chalk.gray('The fix is a fresh review, then a new receipt — not re-sealing this one:'))
      console.log('')
      console.log(chalk.gray('    sisaas receipt seal --story <id> \\'))
      console.log(chalk.gray('      --sampled "<claim> :: <command> :: <result>" \\'))
      console.log(chalk.gray('      --sampled "<claim> :: <command> :: <result>"'))
      console.log('')
      process.exit(1)
    }

    if (broken === 0) {
      console.log(chalk.green(`✅ ${governing.size} receipt(s) verified`))
      console.log('')
    } else {
      console.log(chalk.red(`❌ ${broken} receipt(s) broken`))
      console.log('')
      console.log(chalk.gray('A broken receipt means code changed after it was reviewed. The fix is not'))
      console.log(chalk.gray('to re-seal — that would approve the change without anyone reading it. Send'))
      console.log(chalk.gray('the story back through review, then seal the new state:'))
      console.log('')
      console.log(chalk.gray('    sisaas receipt seal --story <id>   (after a fresh REVIEW PASS)'))
      console.log('')
      process.exit(1)
    }
  })

receiptCommand
  .command('show')
  .description('Print the receipt history for a story, including failed and inconclusive attempts.')
  .requiredOption('--story <id>', 'Story id')
  .action((opts: { story: string }) => {
    const state = readState()
    const rs = (state.receipts ?? []).filter(r => r.story === opts.story)

    console.log('')
    if (rs.length === 0) {
      console.log(chalk.yellow(`No receipts for '${opts.story}'`))
      console.log('')
      return
    }

    console.log(chalk.bold(`Receipts — ${opts.story}`))
    console.log(chalk.gray('─'.repeat(60)))
    for (const r of rs) {
      const icon = r.status === 'approved' ? chalk.green('✓')
                 : r.status === 'failed'   ? chalk.red('✗')
                 : chalk.yellow('?')
      console.log(`  ${icon} ${r.sealed_at.slice(0, 16).replace('T', ' ')}  ${chalk.bold(r.status)}  ${chalk.gray(r.sealed_by)}`)
      if (r.reason) console.log(chalk.gray(`      ${r.reason}`))
      if (r.status === 'approved') {
        console.log(chalk.gray(`      base ${r.base_sha.slice(0, 8)} · ${Object.keys(r.files).length} file(s)`))
        for (const s of r.sampled ?? []) {
          console.log(chalk.gray(`      ↳ ${s.claim}`))
          console.log(chalk.gray(`        ${s.command}  →  ${s.result}`))
        }
      }
    }

    // Iterations that ss-learn should count, and the ones it should not.
    //
    // **This counted only the FAILED receipts, so it was short by exactly one, always.** A story
    // reviewed once and passed read as `0 review iteration(s)` — it took one — and the field run's INF-12,
    // which failed a first review and passed a second, read as 1 against a real 2. Its reviewer
    // spotted the symptom and misdiagnosed the cause, believing an `--iterations` it had passed
    // had not landed; the flag was fine, this arithmetic was not.
    //
    // It matters because `ss-learn` eats this number. A run where every story reads as zero
    // iterations is a run that looks like nothing was ever sent back — the exact signal the
    // count exists to carry, inverted.
    //
    // An APPROVED receipt is the final, successful iteration and is counted. `inconclusive` stays
    // out, and that is doctrine rather than arithmetic: the review could not run, so nothing was
    // attempted — the same reason `seal` prints when it writes one.
    const real = rs.filter(r => r.status === 'failed' || r.status === 'approved').length
    const skip = rs.filter(r => r.status === 'inconclusive').length
    console.log(chalk.gray('─'.repeat(60)))
    console.log(chalk.gray(`  ${real} review iteration(s)` +
      (skip > 0 ? ` · ${skip} inconclusive, not counted` : '')))
    console.log('')
  })
