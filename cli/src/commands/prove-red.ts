import { Command } from 'commander'
import chalk from 'chalk'
import { existsSync, readFileSync, writeFileSync, unlinkSync, mkdirSync } from 'fs'
import { join, dirname } from 'path'
import { createHash } from 'crypto'
import { spawnSync, execSync } from 'child_process'
import { readState } from '../lib/state'
import { overlapsInFlight, invariantTests } from '../lib/contracts'
import { declaredPaths, TEST_FILE } from '../lib/spec-scope'

/**
 * `sisaas prove-red` — every test a story ships must be capable of failing.
 *
 * **The defect this exists for.** `rigor: light` buys speed by switching mutation testing off.
 * It replaces it with nothing. So the cheap mode is not a cheaper PROOF of the same claim — it
 * is the same run with less verification, and the claim "these tests protect this story" stops
 * being checked at all.
 *
 * What that costs, measured (the field run, 2026-09-07): six ingestion routes awaited a database write
 * and never read its error. Every unit test passed — before the defect existed, while it
 * existed, and after it was repaired — because a mocked write never fails. Three stories were
 * closed as `done` on that green. `sisaas trace` reported their requirements 6/6 and 7/7
 * covered, correctly: it measures whether a test CITES a requirement, and a test that cannot
 * fail cites exactly as well as one that can.
 *
 * **What this does instead.** It puts the story's implementation back to what it was before the
 * story wrote it, runs each of the story's test files separately, and requires every one of them
 * to go red. A test file that stays green without the code it is supposed to be testing is not
 * protecting anything, and the story does not close on it.
 *
 * It costs about a second of CPU and zero model tokens. That is the whole argument: it is not
 * mutation testing, it is the floor beneath it, and a floor that runs is worth more than a
 * ceiling that is always deferred.
 *
 * **It is not a substitute for mutation testing.** Mutation asks "would this test notice a
 * SUBTLE change in behaviour?". This asks the far weaker question "would this test notice the
 * code being GONE?". Weak — and six routes' worth of tests would have failed it, which is the
 * point. Do not let a green here be read as "the suite is good"; read it as "no test here is
 * vacuous".
 *
 * **Safety.** The working tree is modified, so every original is written to
 * `.sisaas/prove-red-backup.json` BEFORE anything is touched, restoration is verified by sha256
 * rather than assumed, and an interrupted run is detected and rolled back on the next
 * invocation. A verification tool that can lose work is not a verification tool.
 */

interface Backup {
  ref: string
  story: string
  created_at: string
  /** path → original content, or null when the file did not exist before the run. */
  files: Record<string, string | null>
}

const BACKUP_REL = join('.sisaas', 'prove-red-backup.json')

// Declared paths that must never be removed, whatever a design.md lists: taking these away
// breaks the RUNNER rather than the code under test, and a red for that reason proves nothing.
//
// `\.env(?!.*\.example)[^/]*` deliberately excludes `.env.example` / `.env.local.example`
// from that protection — found 2026-09-08 by AGT-07 (field run), whose design.md declares
// `.env.example` under "Files to MODIFY" with its own dedicated test
// (`scripts/check-env-docs.test.ts`). The original bare `\.env[^/]*` matched those reference
// files too, so `implFiles` silently dropped `.env.example` from every prove-red run, and
// check-env-docs.test.ts came back GREEN not because it was vacuous but because the file it
// asserts on could structurally never be reverted — the exact ambiguity T77-style reporting
// exists to catch, except here the fix was the tool, not the test. `.env`, `.env.local`,
// `.env.test` etc. — the files an actual test RUN loads — stay protected; only the
// `*.example` reference variants, which no runner reads, do not.
//
// `next\.config\.[a-z]+` was removed from this list entirely — found 2026-09-09 by INF-05
// (field run), whose design.md declares `next.config.ts` under "Files to MODIFY" (a CSP
// header directive, `connect-src`) with its own dedicated test (`next.config.test.ts`).
// Unlike `vitest.config.*`/`jest.config.*`/`tsconfig*.json`, which vitest itself must load to
// run ANY test at all, `next.config.ts` configures Next's own build/dev-server — vitest never
// reads it, and reverting it to a prior commit does not touch the test runner in any way (the
// R9 test in `next.config.ts:src/lib/observability`'s own story ran perfectly normally
// against the reverted file when checked by hand). Grouping it with the genuine runner-config
// entries above was the same mistake `.env.example` was: a plausible-looking name protected by
// analogy rather than by what it actually does to a test RUN, and it produced the identical
// symptom — a story's own test reported GREEN with the code removed, not because the
// assertion was vacuous but because the file it exercises could structurally never be
// reverted. If a future project genuinely cannot run vitest with `next.config.ts` missing
// (e.g. an import chain through it), that is a property of THAT project's test setup, not a
// fact about `next.config.ts` in general — solve it there rather than reintroducing a
// blanket exclusion here.
const NEVER_REMOVE =
  /(^|\/)(package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|tsconfig[^/]*\.json|\.env(?!.*\.example)[^/]*|vitest\.config\.[a-z]+|jest\.config\.[a-z]+|pyproject\.toml|go\.mod)$/i

function sha(content: string): string {
  return createHash('sha256').update(content).digest('hex')
}

function gitShow(ref: string, relPath: string, root: string): string | null {
  const out = spawnSync('git', ['show', `${ref}:${relPath}`], { cwd: root, encoding: 'utf-8' })
  return out.status === 0 ? out.stdout : null
}

function restore(root: string, backup: Backup): string[] {
  const problems: string[] = []
  for (const [rel, original] of Object.entries(backup.files)) {
    const full = join(root, rel)
    try {
      if (original === null) {
        if (existsSync(full)) unlinkSync(full)
        continue
      }
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, original, 'utf-8')
      if (sha(readFileSync(full, 'utf-8')) !== sha(original)) problems.push(rel)
    } catch (err) {
      problems.push(`${rel} (${err instanceof Error ? err.message : String(err)})`)
    }
  }
  return problems
}

/**
 * The commit a story most likely starts at, for the one message that used to end in a placeholder.
 *
 * Twice on 2026-09-09 (DATA-13, DATA-11) a leader hit "nothing to remove", read
 * `--against <commit before this story>`, and had to work the answer out by hand — both times the
 * same way: find the earliest commit mentioning the story, take its parent. A hint that names the
 * shape of an answer but not the answer is a hint the reader still has to solve.
 *
 * It is a SUGGESTION and says so where it prints. Commit messages are prose and a story id can
 * appear in one that merely references it, so this can point at the wrong commit — which is
 * survivable, because the operator reads the subject line printed beside it and `--against` is
 * theirs to override. Guessing silently would not be survivable; that is why the subject is shown.
 */
function suggestBaseline(story: string, root: string): { commit: string; parent: string; subject: string } | null {
  try {
    // `--reverse` with `-i --grep` gives the FIRST commit that mentions the story, which is where
    // its work began. Its parent is the last state of the tree without it.
    const log = execSync(
      `git log --reverse -i --grep="${story.replace(/["`$\\]/g, '')}" --format=%H%x00%s`,
      { cwd: root, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim()
    if (!log) return null
    const [commit, subject] = log.split('\n')[0].split('\0')
    if (!commit) return null
    // `~1`, not `^`. On Windows `cmd.exe` treats `^` as its escape character and eats it before
    // git ever sees it, so `<sha>^` resolves to `<sha>` and the "parent" printed is the commit
    // itself. Found by running this on Windows and noticing the same short SHA in both lines —
    // it compiles, it runs, it returns a real commit, and it is silently the wrong one.
    const parent = execSync(`git rev-parse --short ${commit}~1`, {
      cwd: root, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    const short = execSync(`git rev-parse --short ${commit}`, {
      cwd: root, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    return { commit: short, parent, subject: (subject ?? '').slice(0, 70) }
  } catch {
    // A repo with no such commit, a root commit with no parent, or no git at all. The caller
    // prints the generic form instead — a failed guess must not take the command down.
    return null
  }
}

export const proveRedCommand = new Command('prove-red')
  .description('Prove every test file a story ships can actually fail without the story\'s code')
  .argument('<story>', 'story id, e.g. DATA-06')
  .option('--against <ref>', 'git ref holding the code as it was BEFORE this story', 'HEAD')
  .option('--command <template>', 'how to run one test file; {file} is substituted', 'npm test -- {file}')
  .action((story: string, opts: { against: string; command: string }) => {
    const root = process.cwd()
    const state = readState() as unknown as Record<string, unknown> // fails loudly, and identically to every other command, when this is not a project

    // One runner does not run every test file, and assuming it does made the default silently
    // useless for a whole class of story. Measured 2026-09-09 on the field run: `npm test` excludes
    // `**/*.integration.test.ts` by glob, so the default `npm test -- {file}` can never run an
    // integration test — it returns "no test files found" for EVERY story that ships one. Before
    // the NORUN category existed that was scored as red and counted as proof; now it correctly
    // fails, which turns a silent wrong answer into a loud one but still leaves the operator
    // retyping `--command` by hand on every run.
    //
    // So a project may say once, in state.json, which runner reaches which files:
    //
    //     "prove_red_commands": [
    //       { "match": ".integration.test.", "command": "npx vitest run {file}" }
    //     ]
    //
    // `match` is a plain substring against the repo-relative path — deliberately not a glob.
    // A glob library here would be a dependency and a syntax to get wrong, and every real case
    // is "these files have a different suffix". First match wins; anything unmatched keeps the
    // default, and an explicit `--command` on the command line still overrides everything,
    // because a one-off investigation must not require editing project state.
    const overrides = Array.isArray(state.prove_red_commands)
      ? (state.prove_red_commands as { match?: string; command?: string }[]).filter(
          o => typeof o?.match === 'string' && typeof o?.command === 'string',
        )
      : []
    const explicitCommand = process.argv.includes('--command')
    const commandFor = (rel: string): string => {
      if (explicitCommand) return opts.command
      const hit = overrides.find(o => rel.includes(o.match as string))
      return hit ? (hit.command as string) : opts.command
    }

    console.log('')
    console.log(chalk.bold(`sisaas prove-red — ${story}`))
    console.log(chalk.gray('─'.repeat(64)))

    // ── Roll back an interrupted previous run before doing anything else ──────────────
    const backupPath = join(root, BACKUP_REL)
    if (existsSync(backupPath)) {
      const stale: Backup = JSON.parse(readFileSync(backupPath, 'utf-8'))
      console.log(chalk.yellow(`⚠  A previous prove-red run (${stale.story}, ${stale.created_at}) did not finish.`))
      const problems = restore(root, stale)
      if (problems.length > 0) {
        console.log(chalk.red('❌ Could not restore these files — DO NOT COMMIT until you check them:'))
        for (const p of problems) console.log(chalk.red(`   ${p}`))
        console.log(chalk.gray(`   The originals are still in ${BACKUP_REL}.`))
        process.exit(1)
      }
      unlinkSync(backupPath)
      console.log(chalk.gray('   Working tree restored from that run\'s backup.'))
      console.log('')
    }

    // ── Read the story's declared scope ───────────────────────────────────────────────
    const specDir = join(root, 'specs', story)
    const designPath = [join(specDir, 'design.md'), join(specDir, 'requirements.md')].find(existsSync)
    if (!designPath) {
      console.log(chalk.red(`❌ No specs/${story}/design.md (or requirements.md) — nothing declares this story's files.`))
      console.log(chalk.cyan(`   Declare them first (Files to CREATE / MODIFY rows), then re-run: sisaas prove-red ${story}`))
      console.log(chalk.gray(`   How the scope guard will read that contract: sisaas story contract ${story}`))
      process.exit(1)
    }

    const declared = [...declaredPaths(readFileSync(designPath, 'utf-8'))]
    const declaredTests = declared.filter(p => TEST_FILE.test(p))
    const testFiles = declaredTests.filter(p => existsSync(join(root, p)))

    // A DECLARED test file that does not resolve on disk gets NAMED, not filtered away.
    //
    // The first version quietly dropped it with an `existsSync` in the same expression that
    // built the list, and on its first real use (the field run DATA-03, 2026-09-08) that turned into the
    // exact failure this whole command exists to end: it proved five test files, reported
    // success for what it had checked, and said nothing at all about the two it never looked
    // at. A verification tool that skips its subject silently is worse than one that was never
    // written, because the green it prints is more convincing.
    //
    // The cause is usually the design, not a missing file: `DATA-03/design.md` wraps its list
    // as "`…/service-fees/route.test.ts`, `processing-times/route.test.ts`," where the second and
    // third entries carry no directory prefix. That is a spec defect worth failing over — the
    // scope guard reads paths literally too, so the same rows would block their own implementer.
    if (declaredTests.length !== testFiles.length) {
      const missing = declaredTests.filter(p => !existsSync(join(root, p)))
      console.log(chalk.red(`❌ ${story} declares ${missing.length} test file(s) that do not exist at that path:`))
      console.log('')
      for (const m of missing) console.log(chalk.red(`   ${m}`))
      console.log('')
      console.log(chalk.gray('   Nothing can be proven about a file that cannot be found, and proving the'))
      console.log(chalk.gray('   OTHERS and reporting success would be a lie by omission.'))
      console.log('')
      console.log(chalk.gray('   Usually the design wrapped a list and the continuation entries lost their'))
      console.log(chalk.gray('   directory prefix. Fix the rows in design.md — the scope guard reads them'))
      console.log(chalk.gray('   literally too, so the same rows would block this story\'s own implementer.'))
      console.log(chalk.cyan(`   The rows exactly as the guard reads them: sisaas story contract ${story} — fix them, then re-run this.`))
      console.log('')
      process.exit(1)
    }
    const implFiles = declared.filter(
      p => !TEST_FILE.test(p) && !NEVER_REMOVE.test(p) && existsSync(join(root, p)),
    )

    // §125: "no findings" and "no subjects" print identically and mean opposite things.
    if (testFiles.length === 0) {
      console.log(chalk.red(`❌ ${story} declares no test file that exists on disk.`))
      console.log(chalk.gray('   Nothing to prove. A story with no tests cannot pass this by having none.'))
      console.log(chalk.cyan(`   What the contract declares, and what is not on disk: sisaas story contract ${story}`))
      process.exit(1)
    }
    if (implFiles.length === 0) {
      console.log(chalk.red(`❌ ${story} declares no implementation file that exists on disk.`))
      console.log(chalk.gray('   Nothing to take away, so nothing can be proven.'))
      console.log(chalk.cyan(`   What the contract declares, and what is not on disk: sisaas story contract ${story}`))
      process.exit(1)
    }

    // ── Work out what "before this story" looks like ──────────────────────────────────
    const backup: Backup = { ref: opts.against, story, created_at: new Date().toISOString(), files: {} }
    const priorContent: Record<string, string | null> = {}
    let changed = 0

    for (const rel of implFiles) {
      const current = readFileSync(join(root, rel), 'utf-8')
      const before = gitShow(opts.against, rel, root)
      backup.files[rel] = current
      priorContent[rel] = before
      if (before !== current) changed++
    }

    if (changed === 0) {
      console.log(chalk.red(`❌ Nothing to remove: every implementation file already matches ${opts.against}.`))
      console.log('')
      console.log(chalk.gray('   This runs BEFORE the story is committed, or against a ref from before it started.'))
      console.log(chalk.gray('   A HARDENING story hits this every time: its code was committed by an earlier'))
      console.log(chalk.gray('   run, so reverting to HEAD reverts nothing and the whole run proves nothing.'))
      console.log('')
      const baseline = suggestBaseline(story, root)
      if (baseline) {
        console.log(chalk.gray(`   ${story} appears to start at ${chalk.cyan(baseline.commit)} — "${baseline.subject}"`))
        console.log(chalk.gray('   so the baseline you want is its parent:'))
        console.log('')
        console.log(`     sisaas prove-red ${story} --against ${baseline.parent}`)
      } else {
        console.log(chalk.gray('   No commit message mentions this story, so the baseline cannot be guessed:'))
        console.log('')
        console.log(chalk.gray(`     sisaas prove-red ${story} --against <commit before this story>`))
      }
      console.log('')
      process.exit(1)
    }

    // ── What this run is about to overwrite that is not only this story's ───────────────────
    //
    // The next few lines write the pre-story version over every declared file, run the tests, and
    // write the snapshot back. For as long as that takes, a file another in-flight story also
    // declared holds the WRONG content — and the restore at the end replaces whatever that story's
    // agent saved in the window with a copy taken before it wrote. No error, no diff, nothing in
    // either report: each agent's own files verify by sha256 exactly as expected, because the
    // snapshot is internally consistent. The work is simply gone.
    //
    // Named 2026-09-10 by UI-03's implementer, unprompted, about `es.json` and `en.json`: "if
    // either starts before UI-03 closes, prove-red will revert whichever ran second."
    //
    // A warning rather than a refusal — something is nearly always in flight on a real run, and a
    // gate that fires every time is a gate that gets switched off. But it is said HERE, one line
    // before the overwrite, and not only at dispatch.
    const invariants = invariantTests(root, story)
    const overlaps = overlapsInFlight(root, story)
    if (overlaps.length > 0) {
      console.log('')
      console.log(chalk.yellow('  ⚠  This run overwrites files another in-flight story also declares:'))
      console.log('')
      for (const o of overlaps) {
        console.log(chalk.yellow(`     ${o.other}`))
        for (const f of o.files) console.log(chalk.yellow(`       ${f}`))
      }
      console.log('')
      console.log(chalk.gray('     Each is taken back to the pre-story version, held there while the tests'))
      console.log(chalk.gray('     run, then restored from a snapshot taken just now. Anything that story'))
      console.log(chalk.gray('     saves to one of them in between is replaced by the snapshot and lost,'))
      console.log(chalk.gray('     silently — the sha256 check passes, because it checks the snapshot.'))
      console.log('')
      console.log(chalk.gray('     If its agent is running right now, wait for it.'))
      console.log('')
    }

    // Hash EVERYTHING declared, tests included, so restoration is verified rather than trusted.
    const beforeHashes: Record<string, string> = {}
    for (const rel of [...implFiles, ...testFiles]) beforeHashes[rel] = sha(readFileSync(join(root, rel), 'utf-8'))

    writeFileSync(backupPath, JSON.stringify(backup, null, 2), 'utf-8')

    console.log(`  Implementation files taken back to ${chalk.cyan(opts.against)}: ${changed} of ${implFiles.length}`)
    console.log(`  Test files to prove: ${testFiles.length}`)
    if (changed < implFiles.length) {
      // Saying "7 test files are vacuous" when only 3 of 8 implementation files moved would be a
      // bigger claim than the run made. The other 5 were still there; a test that passed may be
      // testing them perfectly well. What a green DOES mean here is narrower and still worth
      // knowing: this test is blind to everything those 3 files changed.
      console.log('')
      console.log(chalk.yellow(`  ⚠  ${implFiles.length - changed} implementation file(s) already matched ${opts.against} and stayed in place.`))
      console.log(chalk.gray('     So a green below means "blind to the changed files", not "vacuous".'))
      console.log(chalk.gray(`     For the whole story, use --against <commit before ${story} started>.`))
    }
    console.log('')

    const results: { file: string; red: boolean; weak: boolean; unresolved: boolean; exit: number; firstLine: string }[] = []

    try {
      for (const rel of implFiles) {
        const full = join(root, rel)
        const before = priorContent[rel]
        if (before === null) unlinkSync(full)
        else writeFileSync(full, before, 'utf-8')
      }

      for (const rel of testFiles) {
        const cmd = commandFor(rel).replace('{file}', rel)
        const run = spawnSync(cmd, { cwd: root, shell: true, encoding: 'utf-8' })
        const output = `${run.stdout ?? ''}${run.stderr ?? ''}`
        const failLine =
          output.split('\n').find(l => /FAIL|✗|×|AssertionError|Error:/.test(l))?.trim() ?? ''
        const red = run.status !== 0
        // Not every red is worth the same, and saying so is the difference between a useful
        // signal and a rubber stamp. Reverting a file the story CREATED deletes it, so its test
        // fails at import — which proves the test needs the file to exist, not that it checks
        // what the file does. A test asserting nothing at all fails exactly the same way.
        //
        // Flagged rather than failed: for a genuinely new module there is no other shape of red
        // available, and refusing it would make the command unusable on the stories that need it
        // most. What the flag buys is a reviewer knowing which files still owe a real assertion.
        // (Raised 2026-09-08 by the spec author for UI-02, which read this command's source
        // instead of trusting its output — the same move that has found three defects today.)
        // "No test files found" is NOT a weak red, and lumping it in with the import failures
        // above made this command say something false. A weak red means the runner loaded the
        // test and it died reaching for a deleted module — the test ran. "No test files found"
        // means the runner never selected the file at all, so nothing ran, and the line
        // "red only because the file it imports is gone" describes an import that was never
        // attempted.
        //
        // That is worse than a false green. A false green is a missing signal; this is a
        // non-signal printed in the shape of evidence, and it counted toward "all N test files
        // went red". Found 2026-09-09 by INF-08's spec author, who noticed that `npm test`
        // excludes `e2e/**`, so every `e2e/*.spec.ts` prove-red is ever pointed at would exit 1
        // with no test having been run and be scored as proof.
        //
        // So it fails the run. prove-red exists to produce evidence that a test is not vacuous,
        // and a file the runner declined to select produces none. The fix is at the call site —
        // a `--command` that can actually run that file, or a test file that belongs to the
        // suite — never a silent pass here.
        const unresolved = red && /no test files? found|no tests? found|matched no test files/i.test(output)
        const weak =
          red &&
          !unresolved &&
          /cannot find module|failed to resolve import|ERR_MODULE_NOT_FOUND|does not provide an export/i.test(
            output,
          )
        results.push({
          file: rel,
          red,
          weak,
          unresolved,
          exit: run.status ?? -1,
          firstLine: failLine.slice(0, 100),
        })
        const invariant = !red && !unresolved && invariants.has(rel)
        const label = unresolved
          ? chalk.red('NORUN')
          : red
            ? weak
              ? chalk.yellow('RED? ')
              : chalk.green('RED  ')
            : invariant
              ? chalk.cyan('INVAR')
              : chalk.red('GREEN')
        console.log(
          `  ${label}  ${rel}` +
            (unresolved
              ? chalk.red('  — the runner never selected this file; nothing ran')
              : weak
                ? chalk.yellow('  — red only because the file it imports is gone')
                : red
                  ? chalk.gray(`  — ${failLine.slice(0, 60)}`)
                  : invariant
                    ? chalk.cyan('  — declared: proves a tree-wide invariant')
                    : ''),
        )
      }
    } finally {
      const problems = restore(root, backup)
      console.log('')
      if (problems.length > 0) {
        console.log(chalk.red('❌ RESTORE FAILED — do not commit. Originals are in ' + BACKUP_REL + ':'))
        for (const p of problems) console.log(chalk.red(`   ${p}`))
        console.log(chalk.cyan(`   Re-running \`sisaas prove-red ${story}\` restores from that backup before anything else; \`git diff\` shows what differs.`))
        process.exit(1)
      }
      const drift = [...implFiles, ...testFiles].filter(
        rel => sha(readFileSync(join(root, rel), 'utf-8')) !== beforeHashes[rel],
      )
      if (drift.length > 0) {
        console.log(chalk.red('❌ Working tree did NOT come back byte-identical:'))
        for (const d of drift) console.log(chalk.red(`   ${d}`))
        console.log(chalk.gray(`   Originals are in ${BACKUP_REL}; it is deliberately not deleted.`))
        console.log(chalk.cyan(`   Re-running \`sisaas prove-red ${story}\` restores from that backup before anything else; \`git diff\` shows what differs.`))
        process.exit(1)
      }
      unlinkSync(backupPath)
      console.log(chalk.gray(`  Working tree restored — all ${implFiles.length + testFiles.length} files verified by sha256.`))
    }

    const exempt = results.filter(r => !r.red && !r.unresolved && invariants.has(r.file))
    const vacuous = results.filter(r => !r.red && !r.unresolved && !invariants.has(r.file))
    const unresolved = results.filter(r => r.unresolved)

    // An exemption that was not needed is a spec inaccuracy, and a quiet one: it would sit in the
    // design forever, teaching the next reader that this test cannot go red when it plainly did.
    // Said out loud, not enforced — a test that went red has done its job either way.
    const needless = results.filter(r => r.red && invariants.has(r.file))
    if (needless.length > 0) {
      console.log('')
      console.log(chalk.yellow(`⚠  ${needless.length} test file(s) are declared as proving a tree-wide invariant, and went RED anyway:`))
      for (const n of needless) console.log(chalk.yellow(`   ${n.file}`))
      console.log(chalk.gray('   The exemption is not doing anything. Remove it from design.md — an'))
      console.log(chalk.gray('   exemption nobody needs is one nobody re-examines.'))
    }

    if (exempt.length > 0) {
      console.log('')
      console.log(chalk.cyan(`ℹ  ${exempt.length} test file(s) passed WITHOUT the story's code, by declaration:`))
      console.log('')
      for (const e of exempt) {
        console.log(chalk.cyan(`   ${e.file}`))
        console.log(chalk.gray(`     ${invariants.get(e.file)}`))
      }
      console.log('')
      console.log(chalk.gray('   These prove a property of the REPOSITORY, not of this story’s code, so'))
      console.log(chalk.gray('   reverting the story cannot falsify them. That is the third of the three'))
      console.log(chalk.gray('   explanations for a green below — the only benign one — and it is accepted'))
      console.log(chalk.gray('   here ONLY because design.md says so in writing, with a reason, before the'))
      console.log(chalk.gray('   code was written.'))
      console.log('')
      console.log(chalk.gray('   It is printed every run on purpose. An exemption that becomes invisible is'))
      console.log(chalk.gray('   an exemption nobody re-reads, and this one has to stay arguable.'))
    }
    console.log('')

    // Reported before the vacuous check, and separately from it, because these two failures ask
    // the reader for different things. A vacuous test ran and proved nothing; an unresolved one
    // never ran, so there is nothing to judge and the fix is at the call site rather than in the
    // test. Collapsing them into one number would send someone to rewrite assertions in a file
    // the runner was never going to execute.
    if (unresolved.length > 0) {
      console.log(chalk.red(`❌ ${unresolved.length} test file(s) were never run at all:`))
      console.log('')
      for (const u of unresolved) console.log(chalk.red(`   ${u.file}`))
      console.log('')
      console.log(chalk.gray('   The runner reported "no test files found" and exited non-zero. Until'))
      console.log(chalk.gray('   2026-09-09 that exit code was read as a red and counted as proof, which'))
      console.log(chalk.gray('   is how a suite could be certified by files that never executed.'))
      console.log('')
      console.log(chalk.gray('   Almost always the file sits outside what the test command selects — an'))
      console.log(chalk.gray('   `e2e/**` or `*.integration.test.*` exclusion in the npm script is the'))
      console.log(chalk.gray('   common one. Fix it where the command is chosen, once, for the project:'))
      console.log('')
      console.log(chalk.gray('       // .sisaas/state.json'))
      console.log(chalk.gray('       "prove_red_commands": ['))
      console.log(chalk.gray('         { "match": ".integration.test.", "command": "npx vitest run {file}" }'))
      console.log(chalk.gray('       ]'))
      console.log('')
      console.log(chalk.gray('   `match` is a plain substring of the repo-relative path. Or override once:'))
      console.log('')
      console.log(chalk.gray('       sisaas prove-red <STORY> --command "npx playwright test {file}"'))
      console.log('')
      console.log(chalk.gray('   An absence of evidence is not evidence, and this command exists only to'))
      console.log(chalk.gray('   produce evidence — so it will not pass on files it could not run.'))
      console.log('')
      process.exit(1)
    }

    if (vacuous.length === 0) {
      const weak = results.filter(r => r.weak)
      const proven = results.length - exempt.length
      console.log(exempt.length === 0
        ? chalk.green(`✅ All ${results.length} test file(s) went red without the story's code.`)
        : chalk.green(`✅ ${proven} of ${results.length} test file(s) went red without the story's code, and the`)
          + chalk.green(`
   remaining ${exempt.length} is exempt by declaration, above.`))
      console.log(chalk.gray('   This proves no test here is vacuous. It does NOT prove the tests are sensitive'))
      console.log(chalk.gray('   to subtle changes — that is mutation testing, and it is a different claim.'))
      if (weak.length > 0) {
        console.log('')
        console.log(chalk.yellow(`   ${weak.length} of them went red only because an imported file was gone:`))
        for (const w of weak) console.log(chalk.yellow(`     ${w.file}`))
        console.log(chalk.gray('   That red proves the test NEEDS the file, not that it checks what the file does —'))
        console.log(chalk.gray('   a test asserting nothing fails identically. Unavoidable for a genuinely new'))
        console.log(chalk.gray('   module, so it does not fail the run; worth a reviewer\'s eye on whether those'))
        console.log(chalk.gray('   files carry an assertion that would die with a WRONG implementation, not just'))
        console.log(chalk.gray('   an absent one.'))
      }
      console.log('')
      process.exit(0)
    }

    console.log(chalk.red(`❌ ${vacuous.length} test file(s) passed WITHOUT the code they are supposed to test:`))
    console.log('')
    for (const v of vacuous) console.log(chalk.red(`   ${v.file}`))
    console.log('')
    console.log(chalk.gray('   A test that passes with the implementation removed is not testing the'))
    console.log(chalk.gray('   implementation. Usually one of three things:'))
    console.log(chalk.gray('     · it asserts on a mock, and never reaches the real code path;'))
    console.log(chalk.gray('     · its assertions hold for any input (`expect(result).toBeDefined()`);'))
    console.log(chalk.gray('     · the behaviour it covers lives in a file this story does not declare;'))
    console.log(chalk.gray('     · or the behaviour lives in the DATABASE, and reverting a migration'))
    console.log(chalk.gray('       file does not un-deploy the function or table it created.'))
    console.log('')
    console.log(chalk.gray('   That fourth one is not a defect and this command cannot see past it.'))
    console.log(chalk.gray('   Measured 2026-09-11: PDF-06 (the field run) moved five writes into a Postgres'))
    console.log(chalk.gray('   function; its Track B suite proves the rollback is real, 7/7 against a'))
    console.log(chalk.gray('   live database, and it reports GREEN here because reverting the .sql on'))
    console.log(chalk.gray('   disk leaves the deployed function exactly where it was. For a story'))
    console.log(chalk.gray('   whose deliverable IS a migration, this is not the gate that can answer.'))
    console.log('')
    console.log(chalk.gray('   Measured: six ingestion routes shipped a silently-failing database write with'))
    console.log(chalk.gray('   every unit test green in both directions (finding #65). This is that check.'))
    console.log('')
    console.log(chalk.cyan(`   Make each one assert on what the story's code DOES, then re-run: sisaas prove-red ${story}`))
    console.log('')
    process.exit(1)
  })
