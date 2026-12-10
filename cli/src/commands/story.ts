import { Command } from 'commander'
import chalk from 'chalk'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { readState } from '../lib/state'
import { formatStoryTokens, storyTokens } from '../lib/cost'
import { installDrift } from '../lib/install-drift'
import { auditProjectGates, reportGateGaps } from '../lib/workflow-gates'
import { overlapsInFlight, undeclaredDependants } from '../lib/contracts'
import { pathsUnder } from '../lib/spec-scope'
import { headCommit } from '../lib/review-git'

/**
 * `sisaas story` — the two questions a leader asks between stories, and the one edit it makes.
 *
 * **Why this exists.** Handing a story to an implementer requires flipping one field in
 * `specs/feature_list.json` from `spec_ready` to `in_progress`, because `check-spec-freeze.js`
 * only admits writes for a story that has been started. Nothing in the CLI did that, so it was a
 * hand edit, and a hand edit is a step that gets skipped.
 *
 * Measured 2026-09-09 on the field run: a leader dispatched an implementer against a `spec_ready`
 * story, the scope guard correctly refused its first write, and the agent — correctly — stopped
 * and reported rather than editing `feature_list.json` to unblock itself. It had the entire
 * module-by-module design worked out. **214k tokens, no code.** The guard's message was improved
 * the same day to name that case, but a better error for a step nobody should have to remember
 * is a smaller fix than removing the step.
 *
 * `start` refuses more than it permits, on purpose: a story with no spec, a story already
 * running, a story whose dependencies are open. Each refusal is a thing the leader would
 * otherwise discover from an agent's failure report, an hour and a hundred thousand tokens later.
 *
 * There is deliberately no `story done`. Closing needs gates — trace, prove-red, a green build —
 * and a command that flips a status without them would make "done" cheaper than it is, which is
 * the one direction this harness must never make easier.
 */

type Story = {
  id?: string
  story_id?: string
  title?: string
  status?: string
  effort?: number
  depends_on?: string[]
  outcome_cause?: 'wrong_test' | 'wrong_hypothesis' | 'missing_context' | 'environment' | 'real_blocker'
  outcome_evidence?: string
  [k: string]: unknown
}

export const FEATURE_LIST_PATH = 'specs/feature_list.json'

export function parseFeatureList(text: string, forImport = false): { raw: unknown; stories: Story[] } {
  let raw: unknown
  try { raw = JSON.parse(text.replace(/^\uFEFF/, '')) }
  catch { throw new Error(`Invalid JSON in ${FEATURE_LIST_PATH}.`) }
  const wrapper = raw as { stories?: unknown; features?: unknown } | null
  const stories = Array.isArray(raw) ? raw : wrapper?.stories ?? wrapper?.features ?? (forImport ? null : [])
  if (!Array.isArray(stories)) throw new Error('Expected an array of stories in specs/feature_list.json.')
  if (forImport) {
    const problems = importStoryProblems(stories)
    if (problems.length) throw new Error(problems.join('\n'))
  }
  return { raw, stories }
}

export function readFeatureList(cwd: string) {
  const path = join(cwd, FEATURE_LIST_PATH)
  return existsSync(path) ? { path, ...parseFeatureList(readFileSync(path, 'utf-8')) } : null
}

// Existing ledgers can predate inline acceptance criteria. Imports must carry their own.
function importStoryProblems(stories: unknown[]): string[] {
  if (stories.length === 0) return ['Expected at least one story.']
  const problems: string[] = []
  const ids = new Set<string>()
  stories.forEach((value, index) => {
    const row = `Story ${index + 1}`
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      problems.push(`${row}: expected an object.`)
      return
    }
    const story = value as Story
    const id = idOf(story)
    if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) {
      problems.push(`${row}: id (or story_id) must be a non-empty identifier.`)
    } else if (ids.has(id)) problems.push(`${row}: duplicate id.`)
    else ids.add(id)
    if (typeof story.title !== 'string' || !story.title.trim()) problems.push(`${row}: title must be non-empty text.`)
    const acceptance = acceptanceOf(story)
    if (!acceptance.length || acceptance.some(item => typeof item !== 'string' || !item.trim())) {
      problems.push(`${row}: acceptance criteria must contain non-empty text.`)
    }
    if (!['pending', 'spec_ready', 'in_progress', 'done', 'blocked', 'deferred', 'partial'].includes(story.status ?? '')) {
      problems.push(`${row}: status must be a recognized story status (use pending for unstarted work).`)
    }
    if (story.depends_on !== undefined &&
        (!Array.isArray(story.depends_on) || story.depends_on.some(id => typeof id !== 'string'))) {
      problems.push(`${row}: depends_on must be an array of story IDs.`)
    }
  })
  return problems
}

export function acceptanceOf(story: Story): unknown[] {
  const criteria = story.acceptance ?? story.acceptance_criteria
  return Array.isArray(criteria) ? criteria : typeof criteria === 'string' ? [criteria] : []
}

function loadList(cwd: string) {
  const list = readFeatureList(cwd)
  if (list) return list
  console.log('')
  console.log(chalk.red('❌ No specs/feature_list.json here.'))
  console.log(chalk.gray('   Run this from a SiSaaS project root.'))
  console.log('')
  // refusal:by-design operator-knowledge: only the operator knows where their project root is
  process.exit(1)
}

export const idOf = (s: Story) => s.id || s.story_id || ''

const OUTCOME_CAUSES = ['wrong_test', 'wrong_hypothesis', 'missing_context', 'environment', 'real_blocker'] as const

/** A spec the scope guard can actually read: file lists live in design.md, or requirements.md at light rigor. */
function specState(cwd: string, id: string): 'none' | 'partial' | 'complete' {
  const dir = join(cwd, 'specs', id)
  if (!existsSync(dir)) return 'none'
  const hasContract = ['design.md', 'requirements.md'].some(f => {
    const p = join(dir, f)
    return existsSync(p) && /^##+\s*(?:\d+(?:\.\d+)*[.)]?\s+)?Files to (CREATE|MODIFY)/im.test(readFileSync(p, 'utf-8'))
  })
  if (!hasContract) return 'partial'
  if (existsSync(join(dir, 'tasks.md'))) return 'complete'

  // A merged light-rigor spec puts the TASKS in requirements.md too, and this check did not know.
  //
  // Found 2026-09-10 on the field run. A spec author wrote four specs in one pass, merged design AND the
  // numbered TDD steps into `requirements.md` under the light-rigor allowance, and produced
  // 18–25 `- [ ] T<n>.` rows per story. `check-spec-freeze.js` reads the merged file lists
  // happily — the scope guard has fallen back to requirements.md since 2026-09-03 — but this
  // function still demanded a physical `tasks.md`, so `story start` refused all four with "no
  // spec an implementer can work from (partial)" over specs that were complete.
  //
  // The inconsistency is the defect, not the missing file: one half of the harness accepts the
  // merged form and the other half does not, so a spec author following the documented allowance
  // produces work the dispatcher rejects. The bar stays exactly what it was — there must be
  // numbered steps somewhere an implementer can follow — it is only no longer a claim about
  // which FILE they live in.
  const req = join(dir, 'requirements.md')
  if (existsSync(req) && /^\s*[-*+]\s*\[[ xX]\]\s*T\d+[.)]/m.test(readFileSync(req, 'utf-8'))) {
    return 'complete'
  }
  return 'partial'
}

export const storyCommand = new Command('story')
  .description('Inspect what is startable, and hand one story to an implementer')

storyCommand
  .command('outcome')
  .argument('<id>', 'story id')
  .argument('<outcome>', 'partial or blocked')
  .option('--cause <cause>', OUTCOME_CAUSES.join(' | '))
  .option('--evidence <line>', 'one line of observed evidence')
  .description('Record a diagnosed partial or blocked story')
  .action((id: string, outcome: string, opts: { cause?: string; evidence?: string }) => {
    readState()
    const { path, raw, stories } = loadList(process.cwd())
    const story = stories.find(s => idOf(s) === id)
    if (!story) {
      console.log(chalk.red(`Unknown story ${id}. Find its id: sisaas story list`))
      process.exit(1)
    }
    if (!['partial', 'blocked'].includes(outcome) ||
        !OUTCOME_CAUSES.includes(opts.cause as NonNullable<Story['outcome_cause']>) ||
        !opts.evidence?.trim() || /[\r\n]/.test(opts.evidence)) {
      console.log(chalk.red('partial/blocked requires a diagnosed cause and one nonempty line of evidence.'))
      console.log(`Causes: ${OUTCOME_CAUSES.join(' | ')}`)
      console.log(`Retry: sisaas story outcome ${id} ${outcome === 'blocked' ? 'blocked' : 'partial'} --cause <cause> --evidence "<evidence>"`)
      process.exit(1)
    }
    story.status = outcome
    story.outcome_cause = opts.cause as Story['outcome_cause']
    story.outcome_evidence = opts.evidence.trim()
    if (outcome === 'blocked') story.blocked_note = story.outcome_evidence
    else delete story.blocked_note
    writeFileSync(path, JSON.stringify(raw, null, 2) + '\n')
    console.log(`${id}: ${outcome} — ${story.outcome_cause}: ${story.outcome_evidence}`)
  })

storyCommand
  .command('list')
  .description('Which stories can be built right now, and what each blocked one is waiting for')
  .action(() => {
    const cwd = process.cwd()
    const state = readState()
    const { stories } = loadList(cwd)
    const byId = new Map(stories.map(s => [idOf(s), s]))
    // `deferred` is a decision, not a state of the work, and it is the ONLY status besides `done`
    // that keeps a story out of every actionable list. It exists because of the failure that
    // produced it (the field run, 2026-09-11): ten of twelve open stories had been opened by agents during
    // the run — every implementer and reviewer sweep found something real, and every real finding
    // became a scheduled row. The backlog grew in hours while stories closed. The founder called
    // it, three rows were deferred, and without this branch the very next `story list` offered
    // them back under "No usable spec yet" — which reads as "write the spec and go", and the loop
    // restarts on the next session that trusts this command.
    //
    // A deferred story keeps its full record; what it loses is its place in the queue.
    const deferred = stories.filter(s => s.status === 'deferred')
    const open = stories.filter(s => s.status !== 'done' && s.status !== 'deferred')

    const ready: Story[] = []
    const inFlight: Story[] = []
    const blocked: Story[] = []
    const waiting: { s: Story; on: string[] }[] = []
    const unspecced: Story[] = []

    for (const s of open) {
      const id = idOf(s)
      if (s.status === 'blocked') { blocked.push(s); continue }
      // An `in_progress` story is not startable — it has been started. Listing it as available
      // was this command's own first bug, found by running it: on the project that motivated the
      // command, two stories that are BUILT and stuck behind an account-level blocker showed up
      // under "Startable now". A tool that answers "what can I pick up" must not hand back work
      // already in someone's hands.
      if (s.status === 'in_progress') {
        // `blocked_note` is how this project records a wall no agent can climb — a missing
        // credential, an unapplied migration, a provider nobody has configured. The status field
        // cannot express it, so the note is the only place it lives.
        if (typeof s.blocked_note === 'string' && s.blocked_note.length > 0) blocked.push(s)
        else inFlight.push(s)
        continue
      }
      if (specState(cwd, id) !== 'complete') { unspecced.push(s); continue }
      const on = (s.depends_on ?? []).filter(d => byId.get(d) && byId.get(d)!.status !== 'done')
      if (on.length === 0) ready.push(s)
      else waiting.push({ s, on })
    }

    const hours = (xs: Story[]) => xs.reduce((t, x) => t + (x.effort ?? 0), 0)
    const line = (s: Story, tail = '') => {
      const id = idOf(s)
      const tokens = storyTokens(state, id)
      const cost = tokens === null ? '' : `  ${formatStoryTokens(tokens)}`
      return `   ${id.padEnd(10)}${String(s.effort ?? '?').padStart(3)}h  ${(s.status ?? '?').padEnd(11)} ${String(s.title ?? '').slice(0, 46)}${cost}${tail}`
    }

    console.log('')
    console.log(chalk.bold('Startable now'))
    console.log('')
    if (ready.length === 0) console.log(chalk.gray('   (nothing — every open story is waiting on something)'))
    for (const s of ready) console.log(chalk.green(line(s)))
    console.log('')
    console.log(chalk.gray(`   ${ready.length} story(ies), ${hours(ready)}h`))

    if (inFlight.length > 0) {
      console.log('')
      console.log(chalk.bold('In flight'))
      console.log('')
      for (const s of inFlight) console.log(chalk.cyan(line(s)))
    }

    if (blocked.length > 0) {
      console.log('')
      console.log(chalk.bold('Blocked stories — diagnose before routing'))
      console.log('')
      for (const s of blocked) {
        console.log(chalk.magenta(line(s)))
        const note = String(s.outcome_evidence ?? s.blocked_note ?? 'No diagnosis recorded (legacy)').replace(/\s+/g, ' ').trim()
        if (s.outcome_cause) console.log(chalk.magenta(`               cause: ${s.outcome_cause}`))
        console.log(chalk.gray(`               ${note.slice(0, 150)}${note.length > 150 ? '…' : ''}`))
      }
      console.log('')
      console.log(chalk.gray(`   ${blocked.length} story(ies), ${hours(blocked)}h — route by cause and evidence.`))
    }

    if (unspecced.length > 0) {
      console.log('')
      console.log(chalk.bold('No usable spec yet'))
      console.log(chalk.gray('   The scope guard reads "Files to CREATE/MODIFY" from design.md (or'))
      console.log(chalk.gray('   requirements.md at light rigor), plus a tasks.md. These have neither.'))
      console.log('')
      for (const s of unspecced) console.log(chalk.yellow(line(s)))
    }

    if (waiting.length > 0) {
      console.log('')
      console.log(chalk.bold('Waiting on another story'))
      console.log('')
      for (const { s, on } of waiting.sort((a, b) => a.on.length - b.on.length)) {
        console.log(chalk.gray(line(s, `  ← ${on.join(', ')}`)))
      }
    }

    if (deferred.length > 0) {
      console.log('')
      console.log(chalk.bold('Deferred — a decision was taken, not work waiting to be picked up'))
      console.log(chalk.gray('   Named so nobody rediscovers them as new findings. The finding is kept'))
      console.log(chalk.gray('   in full on the row; what it lost is its place in the queue. Re-measure'))
      console.log(chalk.gray('   before reviving one — its numbers are from the day it was written.'))
      console.log('')
      for (const s of deferred) console.log(chalk.gray(line(s)))
      console.log(chalk.gray(`\n   ${deferred.length} deferred · ${hours(deferred)}h NOT counted above`))
    }
    const measuredDone = stories.filter(s => s.status === 'done' && storyTokens(state, idOf(s)) !== null)
    if (measuredDone.length > 0) {
      console.log('')
      console.log(chalk.bold('Completed stories with measured tokens'))
      for (const s of measuredDone) console.log(chalk.gray(line(s)))
    }
    console.log('')
  })

/**
 * `sisaas story tier` — record the Step 0 decision that phase-11 requires and nothing enforced.
 *
 * The `implementation` phase opens with a tier check: Tier 3 gets the full explore/propose/spec/
 * implement/verify cycle, Tier 0-2 gets `ss-harness-apply`'s scaled version instead, "to avoid
 * writing a full requirements/design/tasks set for a single endpoint or function".
 *
 * Measured on the field run 2026-09-10: **6 of 54 stories carried a tier.** The step was documented, had a
 * skill behind it, and was skipped 48 times — because nothing asked.
 *
 * Worth stating plainly, because it changes what this command is for: when the tiers were finally
 * checked by hand, **every sampled story was genuinely Tier 3** (9-28 declared files against a
 * threshold of 5, in a product with real cost and no human review). The step would not have saved
 * a minute on this backlog. What it saves is the NEXT backlog — and what it buys here is the
 * difference between a decision made and a step skipped, which is invisible afterwards and reads
 * identically in the record.
 *
 * There is no automatic tier. `ss-harness-apply` calls its four questions "signals, not formulas"
 * and says to take the higher tier and say why when they do not fit cleanly. A command that
 * computed a tier from effort and file count would replace that judgement with arithmetic and
 * quietly get it wrong on the story where it mattered. So this records a human's answer and
 * requires the reason.
 */
storyCommand
  .command('tier')
  .argument('<id>', 'story id, e.g. AGT-04')
  .argument('<tier>', 'rigor tier 0-3, from ss-harness-apply\'s four signals')
  .requiredOption('--why <reason>', 'why this tier — the signals that decided it')
  .description('Record the Step 0 rigor tier for a story (phase-11 requires it before the cycle)')
  .action((id: string, tier: string, opts: { why: string }) => {
    const cwd = process.cwd()
    readState()
    const { path, raw, stories } = loadList(cwd)
    const story = stories.find(s => idOf(s) === id)
    console.log('')
    if (!story) {
      console.log(chalk.red(`❌ No story "${id}" in specs/feature_list.json.`))
      console.log(chalk.cyan('   Every story id: sisaas story list — then re-run with one of them.'))
      console.log('')
      process.exit(1)
    }
    if (!/^[0-3]$/.test(tier)) {
      console.log(chalk.red(`❌ Tier must be 0, 1, 2 or 3 — got "${tier}".`))
      console.log(chalk.cyan(`   Re-run with one of them: sisaas story tier ${id} 2 --why "${opts.why}"`))
      console.log('')
      process.exit(1)
    }
    story.rigor_tier = Number(tier)
    story.rigor_tier_why = opts.why
    story.rigor_tier_at = new Date().toISOString()
    writeFileSync(path, JSON.stringify(raw, null, 2) + '\n')
    console.log(chalk.green(`✅ ${id} recorded as Tier ${tier}.`))
    console.log(chalk.gray(`   ${opts.why}`))
    console.log('')
    if (Number(tier) < 3) {
      console.log(chalk.yellow('   Tier 0-2 does NOT take the full SDD cycle.'))
      console.log(chalk.gray('   Use ss-harness-apply\'s scaled process instead — a one-line EARS'))
      console.log(chalk.gray('   criterion plus a self-check at Tier 0, up to requirements.md and a'))
      console.log(chalk.gray('   .feature at Tier 2. Writing four spec files for a single function is'))
      console.log(chalk.gray('   the cost this tier exists to avoid.'))
      console.log('')
    }
  })

storyCommand
  .command('start')
  .argument('<id>', 'story id, e.g. AGT-04')
  .option('--force', 'start anyway when dependencies are open (say why in the commit)')
  .option('--overlap <reason>', 'start anyway when another in-flight story declares the same file — the reason is recorded in the ledger')
  .description('Mark a story in_progress so the scope guard will admit its implementer\'s writes')
  .action((id: string, opts: { force?: boolean; overlap?: string }) => {
    const cwd = process.cwd()
    const buildFirst = readState().build_shape === 'build-first'
    const { path, raw, stories } = loadList(cwd)
    const story = stories.find(s => idOf(s) === id)

    console.log('')
    if (!story) {
      console.log(chalk.red(`❌ No story "${id}" in specs/feature_list.json.`))
      const near = stories.map(idOf).filter(x => x.startsWith(id.split('-')[0])).slice(0, 8)
      if (near.length) console.log(chalk.gray(`   Did you mean: ${near.join(', ')}`))
      console.log(chalk.cyan('   Every story id, and which can start now: sisaas story list'))
      console.log('')
      process.exit(1)
    }

    if (story.status === 'in_progress') {
      console.log(chalk.yellow(`ℹ  ${id} is already in_progress — nothing to do.`))
      console.log('')
      process.exit(0)
    }
    if (story.status === 'done') {
      console.log(chalk.red(`❌ ${id} is done. Reopening is a decision, not a status flip.`))
      console.log(chalk.gray('   Record why it is being reopened, then edit the file deliberately.'))
      console.log('')
      // refusal:by-design human-authority: reopening a done story is a decision someone owns and writes down; no command may flip it
      process.exit(1)
    }

    // ── The brief this implementer will actually read ────────────────────────
    //
    // Claude Code loads the agent definitions from ~/.claude/skills/sisaas, NOT from the repo.
    // Editing agents/ss-implementer.md changes nothing until `node scripts/postinstall.js` runs,
    // and nothing in the dispatch path says so.
    //
    // `sisaas doctor` has detected this since the first time it bit — found frozen seven weeks
    // once, four days behind on the next project. It happened AGAIN on 2026-09-10: ss-implementer,
    // ss-reviewer and ss-spec-author were all two days stale, so every agent dispatched in that
    // window ran without the reviewer's build gate and without the spec author's
    // integration-test naming rule — two doctrines written PRECISELY BECAUSE they had each cost
    // a story. Three occurrences, one working check, and the common factor every time is that
    // nobody ran the command that would have said so.
    //
    // So it is asked here, where the cost lands: one step before an agent reads the brief.
    // Refusing rather than warning, because the remedy is a single command with no judgement in
    // it, and because a warning printed above "✅ in_progress" is a warning nobody reads.
    const drift = installDrift(process.cwd())
    if (drift && drift.files.length > 0) {
      console.log(chalk.red(`❌ The installed harness is ${drift.files.length} file(s) behind the repo.`))
      console.log('')
      for (const d of drift.files.slice(0, 10)) console.log(chalk.red(`   ${d}`))
      if (drift.files.length > 10) console.log(chalk.gray(`   … and ${drift.files.length - 10} more`))
      console.log('')
      console.log(chalk.gray('   The agent about to be dispatched reads the INSTALLED brief, not the one'))
      console.log(chalk.gray('   in the repo. Doctrine you wrote after the last defect will not reach it,'))
      console.log(chalk.gray('   and nothing in its report will look wrong.'))
      console.log('')
      // Two kinds of drift, two different remedies, and naming the wrong one is how a refusal
      // becomes a wall. `postinstall.js` syncs the PLUGIN; it does not touch a project's own
      // `.claude/hooks/`, which is the copy that project's `settings.json` actually runs.
      const projectHooks = drift.files.filter(f => f.startsWith('.claude/hooks/'))
      if (projectHooks.length < drift.files.length) {
        console.log(chalk.gray(`   For the installed plugin:  node ${join(drift.repo, 'scripts', 'postinstall.js')}`))
      }
      if (projectHooks.length > 0) {
        console.log(chalk.gray('   For this project\'s own guards, copy them in — postinstall does NOT:'))
        for (const f of projectHooks.slice(0, 4)) {
          const rel = f.split(' — ')[0].replace('.claude/hooks/', '')
          console.log(chalk.gray(`     cp "${join(drift.repo, 'hooks', rel)}" ".claude/hooks/${rel}"`))
        }
        if (projectHooks.length > 4) console.log(chalk.gray(`     … and ${projectHooks.length - 4} more`))
      }
      console.log('')
      process.exit(1)
    }

    // ── The gates this project actually RUNS, asked here and not in CI ──────────────────────
    //
    // A gate that detects missing gates cannot be gated by what it detects. `copy-template.js`
    // ships all 14 project checks and `template/.github/workflows/sisaas-gates.yml` names all 14
    // — but an EXISTING project's workflow is a copy made the day it was born and nobody edits it
    // again, so a check added afterwards lands on disk and never runs. Measured 2026-09-15: the field run
    // shipped `check-open-findings.js`, proved it red against its own fixture, and never ran it in
    // CI once; the two times it caught something, a human had run it by hand.
    //
    // `check-project-checks-ship.js` exists for exactly this and is green, because it asserts
    // about the TEMPLATE — which is perfect. The subject of "does the project run it?" is the
    // project.
    //
    // So the detection cannot be a fifteenth project check: that file would reach both live
    // projects and their workflows would not name it either, and the detector would be switched
    // off by the very defect it was written for. It runs HERE, one step before an agent is
    // dispatched, for the same reason the drift check above does — this path always runs, nobody
    // can forget it, and the cost lands where the decision is made.
    const gates = auditProjectGates(cwd)
    // `null` is UNKNOWN — the declaration could not be read, so nothing was checked. `workflow-
    // gates.ts` says in so many words that it "means UNKNOWN, never all good", and `story gates`
    // honours that; the first version of THIS call site did not, and let the dispatch through in
    // silence. A review caught it as a latent defect (today `harnessRoot()` always resolves,
    // because the installed CLI is a symlink to the repo) — but reading an unknown as a pass at
    // the one point that blocks is the exact shape this whole story exists to close, reproduced
    // inside the fix for it.
    if (!gates) {
      console.log(chalk.red('❌ Cannot tell which project gates this project runs — and that is UNKNOWN, not "fine".'))
      console.log('')
      console.log(chalk.gray('   No harness repo reachable, or no scripts/lib/project-checks.js to read.'))
      // Written with forward slashes on purpose: node takes them on every OS, and the refusal
      // ratchet reads `node <x>` (a joined path, all runtime value) as naming no command at all.
      console.log(chalk.gray('   Run: `node <harness-repo>/scripts/postinstall.js`'))
      console.log('')
      process.exit(1)
    }
    if (gates.unnamed.length > 0 || gates.absent.length > 0) {
      reportGateGaps(gates, (s) => console.log(s))
      console.log(chalk.cyan(gates.absent.length > 0
        ? '   Ship the missing ones (sisaas upgrade), add every step above with the Edit tool, then confirm: sisaas story gates'
        : '   Add the steps above to the workflow with the Edit tool, then confirm: sisaas story gates'))
      process.exit(1)
    }

    // build-first builds every story first and reviews the whole once: there are no per-story
    // specs or tiers BY DESIGN, so both refusals below were false in that mode and STAGE 1's
    // "mark the stories in_progress" became an unnamed hand edit of feature_list.json (R2-11,
    // 2026-10-05). The refusals that stay true in every mode — done, drift, gates — ran above.
    const spec = specState(cwd, id)
    if (!buildFirst && spec !== 'complete') {
      console.log(chalk.red(`❌ ${id} has no spec an implementer can work from (${spec}).`))
      console.log('')
      console.log(chalk.gray('   The scope guard reads "Files to CREATE" / "Files to MODIFY" from'))
      console.log(chalk.gray('   specs/' + id + '/design.md — or requirements.md at light rigor — and'))
      console.log(chalk.gray('   blocks every write to a file not listed there. Starting without one'))
      console.log(chalk.gray('   means the implementer is refused on its very first edit.'))
      console.log(chalk.cyan(`   Write the spec first (ss-spec-author), then re-run: sisaas story start ${id}`))
      console.log(chalk.gray(`   What it declares so far, read as the guard reads it: sisaas story contract ${id}`))
      console.log('')
      process.exit(1)
    }

    // Step 0 of the implementation phase, finally asked out loud. Refusing here rather than
    // warning, because a warning printed above a success message is a warning nobody reads — and
    // this step was skipped 48 times out of 54 while sitting documented in the phase file.
    if (!buildFirst && (story.rigor_tier === undefined || story.rigor_tier === null)) {
      console.log(chalk.red(`❌ ${id} has no rigor tier recorded, and the implementation phase opens with one.`))
      console.log('')
      console.log(chalk.gray('   Tier 3 takes the full cycle — explore, propose, spec, implement,'))
      console.log(chalk.gray('   verify in a clean session. Tier 0-2 takes ss-harness-apply\'s scaled'))
      console.log(chalk.gray('   process instead, which exists so a single endpoint does not get four'))
      console.log(chalk.gray('   spec files.'))
      console.log('')
      console.log(chalk.gray('   Four signals decide it, and they are signals rather than a formula —'))
      console.log(chalk.gray('   if they do not fit cleanly, take the higher tier and say why:'))
      console.log('')
      console.log(chalk.gray('     1. how many files, and is there persistent state?'))
      console.log(chalk.gray('     2. does a wrong output have real cost, or does someone fix it in two minutes?'))
      console.log(chalk.gray('     3. one-off, or reused and run at volume?'))
      console.log(chalk.gray('     4. are there behavioural branches a test could miss?'))
      console.log('')
      console.log(chalk.gray('   Tier 3 is 5+ files or persistent state, OR real cost with no human review.'))
      console.log('')
      console.log(`     sisaas story tier ${id} 3 --why "..."`)
      console.log('')
      process.exit(1)
    }

    const byId = new Map(stories.map(s => [idOf(s), s]))
    // build-first keeps every story `in_progress` until CLOSE — its protocol says so in as many
    // words ("They stay in_progress until CLOSE") — so a dependency that is `in_progress` in that
    // mode is not open work, it is the normal state of something already built, committed and
    // reviewed. Reading it as open refused every epic after the first: measured on
    // the dogfood project, 2026-10-06, where PAR-04/09/10 had to be started with --force because
    // PAR-01..03 were built and review-approved. The spec and tier refusals above were carved out
    // for the same reason on 2026-10-05; this third one was missed. A dependency still `pending`
    // or `blocked` has NOT been built, and that one keeps blocking.
    const notYetBuilt = (d: string) => {
      const st = byId.get(d)!.status
      return st !== 'done' && !(buildFirst && st === 'in_progress')
    }
    const open = (story.depends_on ?? []).filter(d => byId.get(d) && notYetBuilt(d))
    if (open.length > 0 && !opts.force) {
      console.log(chalk.red(`❌ ${id} depends on ${open.length} story(ies) that are not done:`))
      console.log('')
      for (const d of open) console.log(chalk.red(`   ${d} — ${byId.get(d)!.status}`))
      console.log('')
      console.log(chalk.gray('   Sometimes this is fine: a dependency can be built-but-blocked, and the'))
      console.log(chalk.gray('   story may degrade to a named `unavailable` rather than wait. That is a'))
      console.log(chalk.gray('   judgement, so it is stated rather than assumed — re-run with --force'))
      console.log(chalk.gray('   and say why in the commit that follows:'))
      console.log('')
      console.log(`     sisaas story start ${id} --force`)
      console.log('')
      process.exit(1)
    }

    // ── The file two stories both declare ────────────────────────────────────
    //
    // Parallelism on this harness is bounded by file contracts, not by RAM. Two implementers
    // writing the same file do not corrupt each other — the scope guard admits both, because both
    // declared it — they collide at the END, when neither can commit. A receipt seals the files a
    // story declared; if a file in that list also carries another story's in-flight edits, the
    // commit either drags work that has not been verified or leaves the story's own change behind.
    //
    // Measured 2026-09-10: PDF-03 and INF-08 both finished green and both stalled, sharing
    // `package.json`. Earlier the same day PDF-04, UI-02 and UI-03 all declared the two i18n
    // catalogues. Neither case was visible at dispatch, and both cost a serialisation that could
    // have been chosen deliberately an hour earlier.
    //
    // The sharper hazard is not the commit, and UI-03's implementer named it on its own the same
    // day: `prove-red` REVERTS the tree. It snapshots each declared file, overwrites it with the
    // pre-story version, runs each test file, then writes the snapshot back. For minutes, a shared
    // file holds the wrong content — and the restore replaces whatever the other agent saved in
    // that window with a copy taken before it wrote. Silent, immediate, and absent from both
    // reports, because each agent's own files verify by sha256 exactly as expected.
    //
    // A warning, not a refusal. Sharing a file is often correct and sometimes unavoidable — a
    // dependency added to `package.json`, a message key added to a catalogue — and a gate that
    // fires on every parallel dispatch is a gate that gets passed --force by reflex. What the
    // leader needs is the fact, at the moment the order is still cheap to change.
    // Same computation `prove-red` runs one line before it overwrites these files, from one copy.
    const clashes = overlapsInFlight(cwd, id)

    // And the tests this contract does not cover but its own files can break. `sisaas trace`
    // reports these too, across every open story — but reading trace is a step somebody has to
    // remember, and on 2026-09-10 PDF-04's exposure was found only because the leader happened to
    // run it fifteen minutes after dispatch. That is a coincidence, not a control. Asked here, it
    // is asked at the one moment the answer is still free.
    const dependants = undeclaredDependants(cwd, id)

    // **This used to be a warning, and it printed AFTER the flip.** By the time a leader read it,
    // the story was already `in_progress` and the agent already dispatched — so the one moment the
    // answer was still free had passed before the answer appeared.
    //
    // What that cost, 2026-09-10 on the field run: INF-10 and PDF-06 both declared
    // `src/lib/caseLink/acceptInvite.ts`, both were `in_progress`, and the scope guard admitted
    // both by design. INF-10's reviewer verified all nine requirements and sealed its receipt at
    // 22:02. PDF-06 then deleted the compensated path those requirements assert over, mid-review.
    // Four requirements went to `NO TEST`, the receipt broke within seconds, and the reviewer had
    // to withdraw it as inconclusive. The leader — me — had explicitly ruled on the sequencing and
    // still got it wrong, by resuming the second story when the first had finished IMPLEMENTING
    // rather than when it had sealed.
    //
    // So it refuses, and the override carries a reason. Overlap is sometimes right — a leader who
    // has genuinely decided to serialise the commits should be able to proceed — but a bare flag
    // is a keystroke, and the point of this gate is the deliberation, not the permission. The
    // reason is written into the ledger so the next reader finds the decision rather than
    // inferring it from a collision.
    if (clashes.length > 0 && !opts.overlap) {
      console.log(chalk.red(`❌ ${id}'s contract overlaps ${clashes.length} story(ies) already in flight.`))
      console.log('')
      for (const c of clashes) {
        console.log(chalk.red(`   ${c.other}`))
        for (const f of c.files) console.log(chalk.red(`     ${f}`))
      }
      console.log('')
      console.log(chalk.gray('   Both would be ADMITTED to write these — both declared them — and nothing'))
      console.log(chalk.gray('   refuses at write time. What collides is everything after: `prove-red`'))
      console.log(chalk.gray('   OVERWRITES a shared file twice and silently replaces anything the other'))
      console.log(chalk.gray('   agent saved inside that window, and a receipt seals bytes the other'))
      console.log(chalk.gray('   story wrote and nobody reviewed.'))
      console.log('')
      console.log(chalk.gray('   Measured: two stories sharing one file cost a completed nine-requirement'))
      console.log(chalk.gray('   review and a sealed receipt, withdrawn seconds after it was written.'))
      console.log('')
      console.log(chalk.gray('   Wait for the other story to SEAL — not to finish implementing; that is'))
      console.log(chalk.gray('   the distinction that failed — or proceed deliberately:'))
      console.log('')
      console.log(chalk.gray(`     sisaas story start ${id} --overlap "why the collision is acceptable"`))
      console.log('')
      process.exit(1)
    }

    story.status = 'in_progress'
    if (clashes.length > 0 && opts.overlap) {
      story.overlap_accepted = {
        at: new Date().toISOString(),
        reason: opts.overlap,
        with: clashes.map(c => ({ story: c.other, files: c.files })),
      }
    }
    story.implementation_started_at = new Date().toISOString()
    // The commit this story's review diff is measured from. `ss-reviewer` has always said the
    // start commit "is recorded when the story moved to in_progress" — and nothing recorded it,
    // so a story built straight on the default branch left its reviewer asking the leader for a
    // base the leader had to reconstruct from the log. `session-checkpoint.js` commits every 15
    // minutes, which is exactly why a bare `git diff` at review time compares nothing; this is
    // the base it should have compared against. `null` outside git: no commit, and it says so.
    story.base_sha = headCommit(cwd)
    writeFileSync(path, JSON.stringify(raw, null, 2) + '\n')

    console.log(chalk.green(`✅ ${id} is in_progress.`))
    if (buildFirst) console.log(chalk.gray('   build-first: no per-story spec or rigor tier was required — the whole build is reviewed once.'))
    console.log(chalk.gray(story.base_sha
      ? `   base_sha ${String(story.base_sha).slice(0, 12)} — the commit its review diff is measured from`
      : '   base_sha: null — not a git repository, so no commit marks where this story starts'))
    console.log('')
    console.log(chalk.gray(`   ${story.title ?? ''}`))
    if (open.length > 0) {
      console.log('')
      console.log(chalk.yellow(`   Started over ${open.length} open dependency(ies): ${open.join(', ')}`))
      console.log(chalk.yellow('   Tell the implementer what to do when it reaches them — degrade to a'))
      console.log(chalk.yellow('   named unavailable, or stop and report. Do not let it decide silently.'))
    }
    if (clashes.length > 0) {
      console.log('')
      console.log(chalk.yellow(`   ⚠  Its contract overlaps ${clashes.length} story(ies) already in flight:`))
      console.log('')
      for (const c of clashes) {
        console.log(chalk.yellow(`      ${c.other}`))
        for (const f of c.files) console.log(chalk.yellow(`        ${f}`))
      }
      console.log('')
      console.log(chalk.gray('   Both will be ADMITTED to write these — both declared them. They collide'))
      console.log(chalk.gray('   at the end: a receipt seals the files its story declared, and a shared'))
      console.log(chalk.gray('   file carries the other story’s unverified edits. Whichever finishes'))
      console.log(chalk.gray('   first cannot commit until the other lands.'))
      console.log('')
      console.log(chalk.yellow('   And before that, `sisaas prove-red` OVERWRITES them, twice.'))
      console.log(chalk.gray('   It snapshots every declared file, writes the pre-story version over it,'))
      console.log(chalk.gray('   runs each test, then writes the snapshot back. Anything the other agent'))
      console.log(chalk.gray('   saves to a shared file inside that window is gone — replaced by a copy'))
      console.log(chalk.gray('   taken before it wrote, with no error and nothing in either report.'))
      console.log('')
      console.log(chalk.gray('   Sometimes that is fine and you serialise the commits. Sometimes the'))
      console.log(chalk.gray('   cheaper move is to run this story after, and you now know that before'))
      console.log(chalk.gray('   spending the tokens rather than after.'))
    }
    if (dependants.size > 0) {
      console.log('')
      console.log(chalk.yellow(`   ⚠  ${dependants.size} declared file(s) have tests outside this contract:`))
      console.log('')
      for (const [source, tests] of dependants) {
        console.log(chalk.yellow(`      ${source}`))
        for (const t of tests.slice(0, 3)) console.log(chalk.gray(`        ${t}`))
        if (tests.length > 3) console.log(chalk.gray(`        … and ${tests.length - 3} more`))
      }
      console.log('')
      console.log(chalk.gray('   Each sits beside one of those files or imports it. If the change alters what'))
      console.log(chalk.gray('   one checks, the implementer cannot repair it — the scope guard refuses,'))
      console.log(chalk.gray('   correctly — and the story stalls at a red suite until someone extends the'))
      console.log(chalk.gray('   contract. That cost three stories on this run before it was measurable.'))
      console.log('')
      console.log(chalk.gray('   Often none of them breaks, and only the spec author knows which. Naming a'))
      console.log(chalk.gray('   file anywhere in the spec — even to say it must NOT be modified — answers'))
      console.log(chalk.gray('   this and silences it.'))
    }
    console.log('')
    console.log(chalk.gray('   The scope guard will now admit writes to the files its design.md declares,'))
    console.log(chalk.gray('   and refuse everything else.'))
    console.log('')
  })

storyCommand
  .command('gates')
  .description('Which project gates this project\'s own CI actually runs — the question the template cannot answer about it')
  .action(() => {
    const cwd = process.cwd()
    console.log('')
    const gates = auditProjectGates(cwd)
    // `null` is UNKNOWN and says so. The alternative — printing a green tick when the declaration
    // could not be read — is the exact shape this command exists to catch, one level up.
    if (!gates) {
      console.log(chalk.yellow('⚠  Cannot tell: no harness repo reachable, or no project-checks declaration to read.'))
      console.log(chalk.gray('   This is UNKNOWN, not "all good". Run it from a project, with the harness installed:'))
      console.log(chalk.gray('   `node <harness-repo>/scripts/postinstall.js`'))
      console.log('')
      process.exit(1)
    }
    if (gates.unnamed.length === 0 && gates.absent.length === 0) {
      console.log(chalk.green(`✅ All ${gates.declared} project gate(s) are shipped here and named in this project's own workflow.`))
      console.log(chalk.gray(`   ${gates.workflow}`))
      console.log('')
      return
    }
    reportGateGaps(gates, (s) => console.log(s))
    console.log(chalk.cyan(gates.absent.length > 0
      ? '   Ship the missing ones (sisaas upgrade), add every step above with the Edit tool, then re-run: sisaas story gates'
      : '   Add the steps above to the workflow with the Edit tool, then re-run: sisaas story gates'))
    process.exit(1)
  })

storyCommand
  .command('contract')
  .argument('<id>', 'story id, e.g. PDF-11')
  .description('Read a story\'s file contract exactly as the scope guard reads it, and name what will go wrong')
  .action((id: string) => {
    const cwd = process.cwd()
    readState()
    const dir = join(cwd, 'specs', id)
    if (!existsSync(dir)) {
      console.log('')
      console.log(chalk.red(`❌ No specs/${id}/ here.`))
      console.log(chalk.cyan('   Run it from the project root with a story id that has a spec — every id: sisaas story list'))
      console.log('')
      process.exit(1)
    }

    // Read from the same two files, in the same order, that `check-spec-freeze.js` reads.
    const text = ['design.md', 'requirements.md']
      .map(f => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf-8') : ''))
      .join('\n')
    if (text.trim() === '') {
      console.log('')
      console.log(chalk.red(`❌ specs/${id}/ has no design.md and no requirements.md.`))
      console.log(chalk.cyan(`   Write one (ss-spec-author, or the Write tool) with its Files to CREATE / MODIFY rows, then re-run: sisaas story contract ${id}`))
      console.log('')
      process.exit(1)
    }

    const create = pathsUnder(text, ['Files to CREATE'])
    const modify = pathsUnder(text, ['Files to MODIFY'])
    const forbid = pathsUnder(text, ['Files that MUST NOT be modified'])
    const allowed = new Set([...create, ...modify])

    console.log('')
    console.log(chalk.bold(`Scope contract — ${id}`))
    console.log(chalk.gray('─'.repeat(60)))
    console.log('')
    console.log(chalk.gray(`  ${create.size} to CREATE · ${modify.size} to MODIFY · ${forbid.size} forbidden`))
    console.log('')
    for (const p of [...create].sort()) console.log(chalk.green(`  + ${p}`))
    for (const p of [...modify].sort()) console.log(chalk.cyan(`  ~ ${p}`))
    for (const p of [...forbid].sort()) console.log(chalk.gray(`  ✗ ${p}`))

    const problems: string[] = []

    // A path in BOTH lists. The guard checks forbidden first, so the story is refused a file its
    // own author believed it had declared — and the refusal message names the MUST-NOT row, which
    // reads like another story's claim rather than the contradiction it is.
    for (const p of allowed) {
      if (forbid.has(p)) problems.push(`${p} — declared BOTH writable and forbidden; the guard refuses it`)
    }

    // A MODIFY path that is not on disk did not come from the author's intent. It came from prose.
    //
    // This is the shape that produced 39 harvested paths for 23 real files on 2026-09-08 —
    // `process.env` and `@anthropic-ai/sdk` among them, plus two files belonging to another story
    // that `prove-red` would have REVERTED, because that command edits the working tree from
    // exactly this list. The parser has been narrowed twice since; this asks the question the
    // parser cannot, which is whether the thing it harvested is a file at all.
    for (const p of [...modify].sort()) {
      if (!existsSync(join(cwd, p.replace(/\/?\*+$/, '')))) {
        problems.push(`${p} — declared under MODIFY and not on disk; either a typo, or prose the parser read as a declaration`)
      }
    }

    // A CREATE path that already exists is the opposite error and just as quiet: the story
    // believes it is writing a new file and is in fact overwriting somebody's.
    //
    // **Only asked BEFORE the story starts.** Once it is `in_progress` those files exist because
    // the story created them, which is the work succeeding — and a check that fires on correct
    // work is one whose output gets triaged, taking the next real finding with it. Caught by
    // running this command against an in-flight story on its first outing, which is the only
    // reason it is scoped rather than shipped.
    const status = loadList(cwd).stories.find(s => idOf(s) === id)?.status
    if (status !== 'in_progress' && status !== 'done') {
      for (const p of [...create].sort()) {
        if (existsSync(join(cwd, p))) problems.push(`${p} — declared under CREATE but already exists; this would overwrite, not create`)
      }
    }

    // A bare directory token. `check-spec-freeze.js` now requires explicit intent — a trailing
    // slash or a glob — before a declaration covers a subtree, precisely because one stray `src`
    // harvested from a prose reason would otherwise have authorised every write in the source
    // tree while `trace` still reported a tidy 14-file contract. It still matches by basename, so
    // it is worth naming.
    for (const p of [...allowed, ...forbid].sort()) {
      if (!/[./]/.test(p)) problems.push(`${p} — a bare token with no extension and no slash; did a prose word get harvested?`)
    }

    if (problems.length > 0) {
      console.log('')
      console.log(chalk.red(`  ${problems.length} problem(s) in the contract itself:`))
      console.log('')
      for (const p of problems) console.log(chalk.red(`    ✗ ${p}`))
    }

    const clashes = overlapsInFlight(cwd, id)
    if (clashes.length > 0) {
      console.log('')
      console.log(chalk.yellow(`  Overlaps ${clashes.length} story(ies) already in flight — \`story start\` will REFUSE:`))
      console.log('')
      for (const c of clashes) {
        console.log(chalk.yellow(`    ${c.other}`))
        for (const f of c.files) console.log(chalk.yellow(`      ${f}`))
      }
    }

    const dependants = undeclaredDependants(cwd, id)
    if (dependants.size > 0) {
      console.log('')
      console.log(chalk.yellow(`  ${dependants.size} declared file(s) have tests this contract does not cover:`))
      console.log('')
      for (const [source, tests] of dependants) {
        console.log(chalk.yellow(`    ${source}`))
        for (const t of tests.slice(0, 3)) console.log(chalk.gray(`      ${t}`))
        if (tests.length > 3) console.log(chalk.gray(`      … and ${tests.length - 3} more`))
      }
      console.log(chalk.gray('\n    Naming a file anywhere in the spec — even to say it must NOT be'))
      console.log(chalk.gray('    modified — answers this and silences it.'))
    }

    console.log('')
    console.log(chalk.gray('─'.repeat(60)))
    // AN EMPTY CONTRACT IS NOT A CLEAN CONTRACT, and this command used to say it was: with nothing
    // parsed it printed "✅ the guard reads 0 writable and 0 forbidden path(s), and every one is a
    // real file" — vacuously true of the empty set, and the single most reassuring sentence it can
    // produce at the moment it has understood nothing.
    //
    // Found 2026-09-11 by writing a spec with Spanish headings (`## Archivos a MODIFICAR`). The
    // parser reads the English headings only, so it matched none — and the tool congratulated the
    // author. A story started on that contract would have had the scope guard admit NOTHING, and
    // the failure would have surfaced as an unexplained refusal several minutes and one agent
    // later.
    //
    // It is the same class this run keeps finding in detectors — a check that finds nothing and a
    // check that is broken produce the same green — arriving in the tool whose whole job is to
    // tell an author what the guard will actually read.
    if (allowed.size === 0) {
      const partial = forbid.size > 0
      console.log(chalk.red(
        partial
          ? `❌ The guard reads NO WRITABLE path — ${forbid.size} forbidden, and nothing this story may touch.`
          : '❌ The guard reads NOTHING from this spec — no writable paths, no forbidden ones.'))
      console.log('')
      console.log(chalk.gray('   A story that may write nothing cannot be implemented. Every write would be'))
      console.log(chalk.gray('   refused, and the refusal would arrive minutes later looking like a different bug.'))
      if (partial) {
        console.log('')
        console.log(chalk.gray('   The forbidden list parsed and the writable one did not, which is the'))
        console.log(chalk.gray('   dangerous shape: enough was understood to look deliberate.'))
      }
      console.log('')
      console.log(chalk.gray('   The parser reads these headings, in English, at any level:'))
      console.log(chalk.gray('     ## Files to CREATE      ## Files to MODIFY      ## Files that MUST NOT be modified'))
      console.log(chalk.gray('   in design.md, or in requirements.md at light rigor. A translated heading'))
      console.log(chalk.gray('   ("## Archivos a MODIFICAR") matches none of them — the prose is yours, the'))
      console.log(chalk.gray('   headings are the machine\'s.'))
      console.log(chalk.cyan(`   Fix the headings (the Edit tool), then re-run: sisaas story contract ${id}`))
      console.log('')
      process.exitCode = 1
    } else if (problems.length === 0) {
      console.log(chalk.green(`✅ The guard reads ${allowed.size} writable and ${forbid.size} forbidden path(s), and every one is a real file.`))
      console.log('')
      console.log(chalk.gray('   This does NOT say the contract is complete — only that what it declares'))
      console.log(chalk.gray('   is what you meant. Whether it declares enough is still yours to judge.'))
      console.log('')
      process.exit(0)
    }
    // The empty-contract branch above already printed its own diagnosis and set exit 1. Falling
    // through to "0 problem(s)" would contradict it in the same breath — and a tool that reports
    // zero problems while exiting non-zero teaches the reader to stop reading either signal.
    if (problems.length === 0) { console.log(''); return }
    console.log(chalk.red(`❌ ${problems.length} problem(s). Fix the spec before dispatching.`))
    console.log('')
    console.log(chalk.gray('   Every one of these is invisible until an implementer is refused its first'))
    console.log(chalk.gray('   write, or until `prove-red` reverts a file the contract never meant to name.'))
    console.log(chalk.cyan(`   Fix each one in specs/${id}/ (the Edit tool), then re-run: sisaas story contract ${id}`))
    console.log('')
    process.exit(1)
  })
