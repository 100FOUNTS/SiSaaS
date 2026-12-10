import {
         Command } from 'commander'
import chalk from 'chalk'
import ora from 'ora'
import { execSync } from 'child_process'
import { existsSync,
         mkdirSync, writeFileSync, readFileSync, cpSync, lstatSync } from 'fs'
import { join,
         relative, resolve, sep } from 'path'
import { Command as CommanderCommand } from 'commander'
import { INITIAL_STATE, SiSaaSState, ArchetypeHint, ARCHETYPE_HINTS, ProjectSource, ProjectCore,
         PROJECT_CORES, PHASE_LABELS, Rigor, GateMode, TestingMode, RIGOR_PHASES, Profile, PROFILE_NAMES, DEFAULT_PROFILE,
         DEPTH_REDUCED, NON_BUILDING_RIGOR,
         parsePhaseArg, PHASE_ORDER, HARNESS_1, phaseList, legacyHint, ALWAYS_HUMAN_GATES,
         composeAxes, TESTING_MODE_APPLIES, RECORD_FILE, CRITERIA_FILE, recordSeed,
         harnessVersion, UNKNOWN_HARNESS_VERSION, writeState } from '../lib/state'
import { PROFILES, PROFILE_AXES, inertAxes } from '../lib/profile'
import { SISAAS_DIR } from '../lib/layout'
import { fileHash, installedManifestContent, UPGRADE_BACKUP_IGNORE, writeInstalledManifest } from '../lib/installed-manifest'

function findTemplateDir(): string | null {
  if (process.env.SS_TEMPLATE_DIR && existsSync(process.env.SS_TEMPLATE_DIR)) {
    return process.env.SS_TEMPLATE_DIR
  }
  const bundled = resolve(__dirname, '..', 'template')
  if (existsSync(bundled)) return bundled
  const sibling = resolve(__dirname, '..', '..', 'template')
  return existsSync(sibling) ? sibling : null
}

function box(lines: string[]): void {
  const width = Math.max(...lines.map(l => stripAnsi(l).length)) + 4
  const top    = chalk.gray('╭' + '─'.repeat(width) + '╮')
  const bottom = chalk.gray('╰' + '─'.repeat(width) + '╯')
  console.log(top)
  for (const line of lines) {
    const pad = width - stripAnsi(line).length - 2
    console.log(chalk.gray('│') + ' ' + line + ' '.repeat(pad) + ' ' + chalk.gray('│'))
  }
  console.log(bottom)
}

function stripAnsi(str: string): string {
  return str.replace(/\x1B\[[0-9;]*m/g, '')
}

// '.github' carries the CI gates. They are the only enforcement that keeps
// working after the plugin and the CLI are gone, so every project gets them.
//
// `.claude` is still copied — settings.json and the hooks live there — but its `agents/`
// subdirectory is EXCLUDED, see AGENT_ROSTER_DIR below.
// Layout v2 (2026-08-26): the machinery travels inside `.sisaas/` — the bundle
// is already shaped that way, so the copy is 1:1. `docs` here is deliverable
// scaffolding only (operations/playbook.md + conventions.md); the process docs
// live in `.sisaas/process`.
const TEMPLATE_COPY_DIRS  = ['.claude', '.github', '.sisaas', 'docs']

/**
 * The one directory `init` deliberately does not produce.
 *
 * **Why.** The 24 phase-agent files existed twice: in the installed plugin (invoked as
 * `sisaas:ss-backlog`) and copied here (invoked as `ss-backlog`, 448 KB). Both were
 * executable and nothing declared which one runs — `ss-leader` said only "invoke the phase
 * agent named for it". In the last full run the orchestrator invoked the plugin's, so the
 * project's copies never participated and were stale before the run finished.
 *
 * The copy's stated purpose was reproducibility, and it never delivered it: copying files
 * reproduces nothing if nobody guarantees they are the ones executed. What reproduces a run
 * is a version stamp — `state.harness_version` plus `harness_version` on every `gate_log`
 * entry, written below — which is what the gate seal already does for documents.
 *
 * Excluded by FILTER as well as by not being in the bundle, because a fix applied to only one
 * of two lists is exactly how a project once shipped with no `HANDOFF.md`. `copy-template.js`
 * stops assembling them into the bundle; this stops copying them out of a bundle built before
 * that change. Neither alone is the contract.
 *
 * **Existing projects are untouched.** A project that already carries these 24 files keeps
 * them: nothing here deletes, migrates or rewrites anything, and `upgrade` no longer has a
 * template copy to refresh them from. Such a project is not broken — it simply carries a copy
 * nothing executes, which was already true before this change.
 */
const AGENT_ROSTER_DIR = /[\\/]\.claude[\\/]agents([\\/]|$)/
// `specs` is absent from TEMPLATE_COPY_DIRS on purpose — `init` seeds `specs/` itself from
// the bundle's `specs/feature_list.json` so the story schema has one source.
// CHECKPOINTS.md, HANDOFF.md and skills-manifest.json are gone from this list
// because they moved INTO `.sisaas/` and arrive with that directory — one entry
// instead of three is three fewer chances for the two-lists drift.
const TEMPLATE_COPY_FILES = ['AGENTS.md', 'README.md', 'init.sh', '.gitattributes']

export const initCommand = new Command('init')
  .description('Initialize a new SiSaaS project')
  .argument('<project-name>', 'Name of the project')
  // The default is a NAME, and it has to be: `parsePhaseArg` rejects numbers on purpose,
  // so a default of '0' made `sisaas init <name>` — the entry command of the whole harness,
  // with no flags — exit 1 on its own default value. It printed the rename's teaching
  // message ("phases are named, not numbered · did you mean: preflight") at someone who had
  // typed nothing at all. Nothing caught it because every check reads files and none runs
  // the CLI.
  .option('-f, --from-phase <name>', `Start from a specific phase (${phaseList()})`, 'preflight')
  .option('-s, --skip <tools>', 'Comma-separated tools to opt out of (e.g. Tavily,Firecrawl)', '')
  .option('-k, --missing-keys <keys>', 'Comma-separated API keys not yet available', '')
  .option('-m, --mode <type>', `Archetype hint: ${ARCHETYPE_HINTS.join(' | ')} (empty = Phase 4 classifies)`, '')
  .option('-c, --core <type>', 'What the project fundamentally is: software | hardware (any physical product) | model | research | business | concept', 'software')
  .option('--source <type>', 'Project source: new | existing', 'new')
  .option('--profile <name>', `How much process, in one word: ${PROFILE_NAMES.join(' | ')} (sisaas profile show explains each)`, DEFAULT_PROFILE)
  .option('--rigor <level>', 'Override the profile — how much of Harness 1 to run: reduced (8 phases, design-only, cannot build) | light (all 12, reduced depth) | full (all 12, full depth)')
  .option('--gate-mode <mode>', 'Override the profile — who signs Harness 1 gates: human | assisted | auto (definition, refinement and the Transition Gate are always human)')
  .option('--testing <mode>', 'Override the profile — mutation in per-story builds: full | batched | unit-only')
  // Required for any axis set below its default in a way that removes verification.
  // See the consideration gate below.
  .option('--reason <text>', 'Why the axes were set this way — required when a choice reduces verification', '')
  .option('--skip-git', 'Skip git initialization')
  .option('--no-gh', "Don't try to create a GitHub repo with the gh CLI")
  .option('--dir <path>', 'Target directory (defaults to ./<project-name>)')
  .option('--in-place', 'Initialise INSIDE an existing directory (a codebase, a docs folder). Never overwrites a file that is already there; implies --source existing unless --source is given')
  .action((
    projectName: string,
    opts: { fromPhase: string; skip: string; missingKeys: string; mode: string; source: string; core: string; profile: string; rigor: string; gateMode: string; testing: string; reason: string; skipGit?: boolean; dir?: string; gh?: boolean; inPlace?: boolean },
    // Commander's own record of where each option's value came from. It is the only way to
    // tell `--testing full` from the default `full`, and the whole point of deriving a value
    // is that an explicit one must win over it — silently overriding what somebody typed
    // would be a worse version of the defect this closes.
    command: CommanderCommand,
  ) => {
    const projectDir = opts.dir ? resolve(opts.dir) : join(process.cwd(), projectName)

    // `--in-place` is how an EXISTING project gets the harness. Without it, `init` refused
    // every directory that already existed — and `ss-audit`, `ss-intake` and the README all
    // told the founder of an existing codebase to run `sisaas init <name> --source existing`,
    // a command that could only ever create a sibling directory next to the code it was
    // meant to onboard. `--source existing` recorded the fact; nothing let it act on it.
    //
    // The contract in place: nothing that is already there is touched. Template files
    // merge in beside the founder's files, an existing `.gitignore` gets the harness block
    // appended, an existing git repository is left for the founder to commit — `git add .`
    // over somebody else's working tree would stage their half-finished changes under a
    // "chore: initialize" message.
    const inPlace = opts.inPlace === true
    if (existsSync(projectDir) && !inPlace) {
      console.log(chalk.red(`  ✗ Directory '${projectName}' already exists`))
      console.log(chalk.gray(`    To initialise the harness INSIDE it: sisaas init ${projectName} --dir "${projectDir}" --in-place`))
      process.exit(1)
    }
    if (inPlace && existsSync(join(projectDir, SISAAS_DIR, 'state.json'))) {
      console.log(chalk.red(`  ✗ '${projectDir}' is already a SiSaaS project (${SISAAS_DIR}/state.json exists)`))
      console.log(chalk.gray('    Use `sisaas upgrade` to refresh it, or `sisaas status` to see where it is.'))
      process.exit(1)
    }
    if (inPlace && existsSync(join(projectDir, 'state.json'))) {
      console.log(chalk.red(`  ✗ '${projectDir}' carries a layout-v1 state.json`))
      console.log(chalk.gray('    Run `sisaas migrate-layout` there instead of initialising over it.'))
      process.exit(1)
    }

    // parsePhaseArg, not parseInt: "4b" and "4.5" both become 4 under parseInt, so
    // --from-phase 4b would start at Architecture instead of Design System.
    const startPhase = parsePhaseArg(opts.fromPhase)
    if (startPhase === null) {
      const hint = legacyHint(opts.fromPhase)
      if (hint) {
        console.log(chalk.red(`  ✗ '--from-phase ${opts.fromPhase}' — phases are named, not numbered.`))
        console.log(chalk.yellow(`    Did you mean: ${hint}`))
      } else {
        console.log(chalk.red('  ✗ --from-phase must be one of:'))
        console.log(chalk.gray('    ' + phaseList()))
      }
      console.log(chalk.cyan(`    Re-run with the phase by name: sisaas init ${projectName} --from-phase ${hint ?? '<phase>'}`))
      process.exit(1)
    }

    // Validate every flag BEFORE touching the filesystem — a bad value must not
    // leave a half-created project directory behind. Each refusal names the re-run (B6,
    // 2026-10-05): nothing was created, so the same command with one value fixed is the way out.
    if (!PROJECT_CORES.includes(opts.core as ProjectCore)) {
      console.log(chalk.red(`  ✗ --core must be one of: ${PROJECT_CORES.join(' | ')} (got '${opts.core}')`))
      console.log(chalk.cyan(`    Re-run with one of them, e.g.: sisaas init ${projectName} --core software`))
      process.exit(1)
    }
    const core = opts.core as ProjectCore

    const validSources = ['new', 'existing']
    if (!validSources.includes(opts.source)) {
      console.log(chalk.red(`  ✗ --source must be: new | existing (got '${opts.source}')`))
      console.log(chalk.cyan(`    Re-run with one of them, e.g.: sisaas init ${projectName} --source existing`))
      process.exit(1)
    }
    // In place and nobody said otherwise → the artifact exists by construction. An explicit
    // `--source new` still wins: a founder initialising inside an empty folder they made for
    // the purpose has no existing artifact, and the flag is how they say so.
    const projectSource = (inPlace && command.getOptionValueSource('source') !== 'cli')
      ? 'existing'
      : opts.source as ProjectSource

    // ── The profile fills every axis the founder did not type ─────────────────
    //
    // Seven knobs answered "how much process" and `init` asked for them one by one. A profile
    // answers it in one word; a typed flag still wins and is recorded as `chosen`.
    if (!(PROFILE_NAMES as readonly string[]).includes(opts.profile)) {
      console.log(chalk.red(`  ✗ --profile must be one of: ${PROFILE_NAMES.join(' | ')} (got '${opts.profile}')`))
      console.log(chalk.cyan(`    Re-run with one of them, e.g.: sisaas init ${projectName} --profile fast`))
      process.exit(1)
    }
    const profile = opts.profile as Profile
    const prof = PROFILES[profile]
    const typed = (o: string) => command.getOptionValueSource(o) === 'cli'
    if (opts.gateMode === 'supervised') opts.gateMode = 'human'   // pre-2026-10-04 name
    opts.rigor    = opts.rigor    ?? prof.rigor
    opts.gateMode = opts.gateMode ?? prof.gate_mode
    opts.testing  = opts.testing  ?? prof.testing_mode

    const RIGORS = ['reduced', 'light', 'full']
    const GATE_MODES = ['human', 'assisted', 'auto']
    const TESTING = ['full', 'batched', 'unit-only']
    for (const [flag, val, allowed] of [
      ['--rigor', opts.rigor, RIGORS],
      ['--gate-mode', opts.gateMode, GATE_MODES],
      ['--testing', opts.testing, TESTING],
    ] as [string, string, string[]][]) {
      if (!allowed.includes(val)) {
        console.log(chalk.red(`  ✗ ${flag} must be one of: ${allowed.join(' | ')} (got '${val}')`))
        console.log(chalk.cyan(`    Re-run with one of them (or drop the flag: the profile sets it): sisaas init ${projectName} ${flag} ${allowed[allowed.length - 1]}`))
        process.exit(1)
      }
    }

    // `--mode` used to be the one flag that COERCED instead of rejecting: an unrecognised
    // value became `''` and the project was created, successfully, with no archetype. So
    // `--mode saas` — the harness's most common archetype — was thrown away in silence while
    // `--core nonsense` exited 1 with the list. Two policies for the same class of error, and
    // the quiet one lost information. Same policy for every flag now.
    const archetypeHint = opts.mode.trim() as ArchetypeHint
    if (archetypeHint !== '' && !ARCHETYPE_HINTS.includes(archetypeHint as Exclude<ArchetypeHint, ''>)) {
      console.log(chalk.red(`  ✗ --mode must be one of: ${ARCHETYPE_HINTS.join(' | ')} (got '${opts.mode}')`))
      console.log(chalk.gray('    Or omit it — an empty hint means Phase 4 classifies the archetype itself.'))
      console.log(chalk.cyan(`    Re-run with one of them, e.g.: sisaas init ${projectName} --mode saas`))
      process.exit(1)
    }

    // ── The consideration gate over the axes (CATEDRA §91, from §65) ───────────
    //
    // Deciding is fine; deciding silently is not. Skipping on purpose is an honest
    // decision — approving without looking is self-deception. The axes below buy speed by
    // removing verification, and until now a project that took them was indistinguishable
    // from one where nobody thought about the question: a reduced rigor reads exactly like
    // a default. `--reason` is what makes the difference legible six weeks later.
    //
    // Only the reducing direction is required. Choosing MORE verification than the default
    // needs no defence.
    const reason = opts.reason.trim()
    const needsReason: string[] = []
    if (typed('rigor') && opts.rigor !== prof.rigor && opts.rigor === 'reduced') {
      needsReason.push('--rigor reduced (8 phases — no legal, marketing, business or viability — ' +
        'at reduced depth, and it can never cross into building)')
    }
    if (typed('rigor') && opts.rigor !== prof.rigor && opts.rigor === 'light') {
      needsReason.push('--rigor light (all 12 phases, but market, definition, architecture, design and backlog run at reduced depth)')
    }
    if (typed('testing') && opts.testing !== prof.testing_mode && opts.testing !== 'full') {
      needsReason.push(`--testing ${opts.testing} (mutation testing ${opts.testing === 'unit-only' ? 'never runs' : 'is deferred to the end of the batch'})`)
    }
    if (typed('gateMode') && opts.gateMode !== prof.gate_mode && opts.gateMode !== 'human') {
      needsReason.push(`--gate-mode ${opts.gateMode} (${opts.gateMode === 'auto' ? 'an agent signs where permitted' : 'an agent pre-checks the gates'})`)
    }
    if (needsReason.length > 0 && !reason) {
      console.log(chalk.red('  ✗ --reason is required: these choices reduce verification.'))
      for (const c of needsReason) console.log(chalk.yellow(`    · ${c}`))
      console.log('')
      console.log(chalk.gray('    Skipping on purpose is an honest decision; approving without looking is'))
      console.log(chalk.gray('    self-deception (CATEDRA §65 — the consideration gate). Record the "on'))
      console.log(chalk.gray('    purpose" so the next reader can tell the two apart:'))
      console.log(chalk.cyan(`      sisaas init ${projectName} … --reason "throwaway prototype, discarded after the demo"`))
      process.exit(1)
    }

    // ── Composition over the axes that all answer "how much process" ───────────
    //
    // Four mechanisms answered that one question and none knew the others existed: `rigor`
    // (which Harness 1 phases run), the `If rigor is reduced or light` sections in the agents
    // (depth within a phase), `testing_mode` (mutation in Harness 2), `risk` per story
    // (ceremony per story). So `init` demanded four independent decisions and then applied
    // the software-shaped ones to the five cores that are not software — `testing_mode: full`
    // was the default on `core: business`, where there is no code to test.
    //
    // Deriving beats warning: a warning tells someone two answers disagree, a derivation
    // means the second answer did not have to be given. Every derived value is overridable
    // by typing the flag, and an override is recorded as `explicit` so it can never be
    // mistaken for this composition's work — nor this composition's work for a decision.
    const testingSource = command.getOptionValueSource('testing')
    const axes = composeAxes({
      core,
      rigor:   opts.rigor as Rigor,
      gateMode: opts.gateMode as GateMode,
      testing: opts.testing as TestingMode,
      testingExplicit: true,
    })
    // Every axis the founder did not type came from the profile — say so on the record, so a
    // profile's value never reads as somebody's decision nor as the harness's bare default.
    const typedAxis: Record<string, boolean> = {
      rigor: typed('rigor'), gate_mode: typed('gateMode'), testing_mode: testingSource === 'cli',
      build_shape: false, implementation_mode: false, story_risk_default: false,
    }
    const storyRisk = prof.story_risk_default
    for (const axis of PROFILE_AXES) {
      const value = axis === 'rigor' ? opts.rigor : axis === 'gate_mode' ? opts.gateMode
        : axis === 'testing_mode' ? axes.testing_mode : axis === 'story_risk_default' ? storyRisk
        : String(prof[axis])
      axes.origins[axis] = typedAxis[axis]
        ? { value, origin: 'explicit' }
        : { value, origin: 'derived', from: 'profile' }
    }
    const inertNow = inertAxes({ rigor: opts.rigor as Rigor, build_shape: prof.build_shape, core })
    for (const [axis, why] of Object.entries(inertNow)) {
      if (axes.origins[axis]) axes.origins[axis] = { ...axes.origins[axis], inert: true, why }
    }

    // The reason belongs to the axes that required it. A reason given with nothing to
    // defend is still recorded — under `init`, where it reads as what it is.
    const axisReasons: Record<string, string> = {}
    if (reason) {
      if (typed('rigor'))    axisReasons.rigor = reason
      if (typed('testing'))  axisReasons.testing_mode = reason
      if (typed('gateMode')) axisReasons.gate_mode = reason
      // A DERIVED reduction gets the reason of the axis that implied it. `--rigor light`
      // already had to be argued; making the founder argue the same decision one harness
      // down is what let the two axes contradict each other in the first place. The
      // provenance is not lost — `axis_origins.testing_mode.from` says where it came from.
      if (Object.keys(axisReasons).length === 0) axisReasons.profile = reason
    }

    // ── Coherence over the SET, not flag by flag ───────────────────────────────
    //
    // Every flag above validates alone, and a set of individually valid flags can still
    // contradict itself — the cheapest tier wearing the heaviest ceremony, a project defined
    // before anybody read the code it already has. Neither is wrong enough to block: each has
    // a legitimate reading, and refusing a
    // legitimate combination is worse than naming it. So this WARNS and proceeds. The one
    // thing that blocks is a missing reason, above, because that is not a combination — it is
    // a decision with no record.
    //
    // The two notes that used to live here — `concept + testing: full` and
    // `business|research + any testing_mode` — are gone because composition ANSWERS them.
    // A warning printed once at `init` and a flag recorded in `state.json` are not the same
    // control: the first scrolls past, the second is still there in six weeks.
    const coherence: [string, string][] = []
    if (opts.rigor !== 'full' && opts.gateMode === 'human' && profile !== 'explore') {
      coherence.push([
        `rigor: ${opts.rigor} + gate-mode: human`,
        'a deliberately cheap run with maximum human ceremony — a human signs every gate of it. Legitimate (a small project can still deserve real signatures), and worth seeing on purpose rather than by default.',
      ])
    }
    // `reduced` is the one level that cannot produce a build, and the place a founder will
    // discover it otherwise is a blocked Write three phases later. Said here, at the moment
    // it is chosen, and enforced in `hooks/check-transition-gate.js` — the notice is not the
    // control, it is the warning that the control exists.
    if (opts.rigor === 'reduced') {
      coherence.push([
        'rigor: reduced — this project cannot cross into building',
        'it delivers a definition, an architecture, a design system and a backlog, and stops. Nobody scores whether it is worth building (`viability` does not run) and nobody looks at legal exposure (`legal` does not run), so the Transition Gate hook refuses to let code be written. To build later: raise `rigor` in state.json and run the missing phases with `sisaas gate reject --phase <name>`.',
      ])
    }
    // Only when the start phase is PAST intake — `intake` is the phase that invokes `/ss-audit`
    // itself, so a project starting at `preflight` or `intake` has the audit on its path already.
    // The note used to fire on every `--source existing`, telling a founder starting at
    // preflight that "starting at definition" defines a project nobody has read.
    if (projectSource === 'existing' && PHASE_ORDER.indexOf(startPhase) > PHASE_ORDER.indexOf('intake')) {
      coherence.push([
        'source: existing',
        '`/ss-audit` runs BEFORE definition — it maps what is already there and files the continuation backlog. Starting at `definition` on an existing codebase defines a project nobody has read yet.',
      ])
    }
    if (coherence.length > 0) {
      console.log('')
      console.log(chalk.bold.yellow('  ⚠ Coherence notes — accepted, not blocked:'))
      for (const [pair, why] of coherence) {
        console.log(`    ${chalk.yellow('·')} ${chalk.white(pair)}`)
        console.log(chalk.gray(`      ${why}`))
      }
      console.log('')
    }

    const skippedTools  = opts.skip ? opts.skip.split(',').map(s => s.trim()).filter(Boolean) : []
    const missingKeyList = opts.missingKeys ? opts.missingKeys.split(',').map(s => s.trim()).filter(Boolean) : []
    const missingKeys: Record<string, 'missing' | 'available'> = {}
    for (const key of missingKeyList) missingKeys[key] = 'missing'

    // ── Steps ──────────────────────────────────────────────────────────────
    let spinner = ora({ text: 'Creating directory structure', color: 'cyan' }).start()

    // No '.claude/agents' — see AGENT_ROSTER_DIR. Creating it empty would be worse than
    // creating it full: a directory named for a roster, holding nothing, reads as a roster
    // that failed to copy.
    const baseDirs = ['', 'docs/strategy', 'docs/operations', 'specs',
                      `${SISAAS_DIR}/progress/sessions`]
    for (const dir of baseDirs) mkdirSync(join(projectDir, dir), { recursive: true })
    spinner.succeed(chalk.green('Directory structure created'))

    spinner = ora({ text: 'Copying template', color: 'cyan' }).start()
    const templateDir = findTemplateDir()
    const installedFiles: Record<string, string> = Object.create(null)
    if (templateDir) {
      for (const dir of TEMPLATE_COPY_DIRS) {
        const src = join(templateDir, dir)
        // Matches the .git directory only. `.includes('.git')` also matches
        // `.github`, which would drop the CI gates from every generated project.
        // `force: false` is the whole of the in-place contract at the file level: a founder's
        // README.md, docs/ or .claude/settings.json is never replaced by the template's.
        if (existsSync(src)) cpSync(src, join(projectDir, dir), {
          recursive: true, force: !inPlace, errorOnExist: false,
          filter: (source, dest) => {
            if (/[\\/]\.git([\\/]|$)/.test(source) || AGENT_ROSTER_DIR.test(source)) return false
            if (lstatSync(source).isFile() && !(inPlace && lstatSync(dest, { throwIfNoEntry: false }))) {
              installedFiles[relative(projectDir, dest).split(sep).join('/')] = fileHash(source)
            }
            return true
          },
        })
      }
      const kept: string[] = []
      for (const file of TEMPLATE_COPY_FILES) {
        const src = join(templateDir, file)
        if (!existsSync(src)) continue
        if (inPlace && existsSync(join(projectDir, file))) { kept.push(file); continue }
        cpSync(src, join(projectDir, file))
        installedFiles[file] = fileHash(src)
      }
      spinner.succeed(chalk.green('Docs, templates and hooks copied'))
      if (kept.length) console.log(chalk.gray(`    kept yours, not the template's: ${kept.join(', ')}`))
    } else {
      spinner.warn(chalk.yellow('Template not found — bare structure created'))
      console.log(chalk.gray('    Set SS_TEMPLATE_DIR or install via: npm install -g sisaas'))
    }

    spinner = ora({ text: 'Writing state and progress files', color: 'cyan' }).start()

    const gates = { ...INITIAL_STATE.gates }
    const startIdx = PHASE_ORDER.indexOf(startPhase)
    if (startIdx > 0) {
      // A later start can reuse earlier work. The floor still needs a signature.
      for (const earlier of PHASE_ORDER.slice(0, startIdx)) {
        if (!ALWAYS_HUMAN_GATES.includes(earlier)) gates[earlier] = 'skipped'
      }
    }

    // Rigor decides which Harness 1 phases run at all. Skipping a phase on
    // purpose is an honest decision; approving one without reading it is not —
    // this exists so nobody is pushed into the second.
    //
    // **This is the only place `rigor` is ever consumed.** After these lines the gates are
    // the state and the field is only the record of what was chosen — editing it in
    // `state.json` mid-run activates nothing and skips nothing. The summary below says so
    // out loud, because a field that looks live and is not is the kind of thing someone
    // discovers by having relied on it.
    //
    // Read unconditionally from `RIGOR_PHASES` rather than behind an `if (rigor !== default)`.
    // `light` and `full` both carry all twelve, so the loop marks nothing for either — and
    // getting that answer from the data is what stops the guard and the table from being two
    // places the level list has to agree.
    const rigorSkipped: string[] = []
    {
      const runs = RIGOR_PHASES[opts.rigor as Rigor]
      for (const ph of HARNESS_1) {
        if (!runs.includes(ph) && gates[ph] === 'pending') { gates[ph] = 'skipped'; rigorSkipped.push(ph) }
      }
    }

    // Read once, used twice — in `state.json` and in the summary. Reading it twice would let
    // the recorded value and the printed one disagree, which is a small version of the defect
    // this whole change closes.
    const installedVersion = harnessVersion()

    const state: SiSaaSState = {
      ...INITIAL_STATE,
      project: projectName,
      // What the per-project agent copy claimed to provide and did not. Recorded here at
      // `init`, and again per gate in `gate_log` — see `harness_version` in state.ts.
      harness_version: installedVersion,
      started_at: new Date().toISOString(),
      start_phase: startPhase,
      current_phase: startPhase,
      core,
      rigor: opts.rigor as Rigor,
      gate_mode: opts.gateMode as GateMode,
      profile,
      build_shape: prof.build_shape,
      implementation_mode: prof.implementation_mode,
      // The COMPOSED value, not the raw flag — `state.testing_mode` is what every downstream
      // reader consumes, so a derivation that did not land here would be a printed opinion.
      testing_mode: axes.testing_mode,
      story_risk_default: storyRisk,
      axis_reasons: axisReasons,
      axis_origins: axes.origins,
      archetype_hint: archetypeHint,
      project_source: projectSource,
      context_doc: '',
      skipped_tools: skippedTools,
      missing_keys: missingKeys,
      gates,
    }
    mkdirSync(join(projectDir, SISAAS_DIR), { recursive: true })
    // Windows Explorer does not hide dot-directories — that is a Unix shell
    // convention. The founder who asked for a clean root looks at Explorer,
    // where `.sisaas` and `.claude` read as two more folders of clutter. The
    // hidden attribute is what "starts with a dot" MEANS on this platform.
    if (process.platform === 'win32') {
      try { execSync(`attrib +h "${join(projectDir, SISAAS_DIR)}"`) } catch { /* cosmetic */ }
      try { execSync(`attrib +h "${join(projectDir, '.claude')}"`) } catch { /* cosmetic */ }
      // git and GitHub ignore the attribute entirely; only Explorer reads it.
      // `.gitignore` is NOT in this list: it is written (or appended to) further down, and on
      // Windows opening a hidden file for writing fails with EPERM — `init --in-place` over a
      // project that already had one died right there, half-initialised. It hides itself
      // after its own write, below.
      for (const dotfile of ['.github', '.gitattributes']) {
        try { execSync(`attrib +h "${join(projectDir, dotfile)}"`) } catch { /* cosmetic */ }
      }
    }
    writeState(state, projectDir)

    // The project's record of which criteria were met, in its own file (§88).
    //
    // Generated here rather than copied from the template bundle, so its sections come from
    // `PHASE_ORDER` and cannot drift from the phase list — and so that no `upgrade` has a
    // template version of this file to overwrite it with, which is the entire point.
    writeFileSync(join(projectDir, SISAAS_DIR, RECORD_FILE), recordSeed(projectName))

    const today = new Date().toISOString().split('T')[0]
    const phaseLabel = `${startPhase} — ${PHASE_LABELS[startPhase]}`

    writeFileSync(join(projectDir, SISAAS_DIR, 'progress', 'current.md'), [
      '# Current Session', '',
      `**Phase:** ${phaseLabel}`,
      `**Started:** ${today}`, '',
      '## Active decisions this session', '',
      '## Blocking issues', '',
      '## Next step when resuming', '',
      `Run Phase ${startPhase}: ${PHASE_LABELS[startPhase]}.`,
    ].join('\n'))

    writeFileSync(join(projectDir, SISAAS_DIR, 'progress', 'history.md'), [
      '# Session History', '',
      '<!-- Append-only. Format:',
      '## YYYY-MM-DD — Phase XX — [summary]',
      '- Decision: ...', '- Output: ...', '- Next: ...', '-->', '',
      `## ${today} — Phase ${startPhase} — Project initialized`,
      `- Decision: Starting from Phase ${startPhase}${skippedTools.length ? ` · Skipped: ${skippedTools.join(', ')}` : ''}`,
      `- Output: state.json, directory structure`,
      `- Next: Run Phase ${startPhase} — ${PHASE_LABELS[startPhase]}`,
    ].join('\n'))

    // Seed from template/specs/feature_list.json so the story schema (including the
    // `ai` field that drives the Phase 11 eval set and the Phase 12 eval gate) has
    // exactly one source of truth. Falls back to a minimal shape if the template
    // is unavailable.
    const featureListTemplate = templateDir
      ? join(templateDir, 'specs', 'feature_list.json')
      : null
    const featureList = featureListTemplate && existsSync(featureListTemplate)
      ? { ...JSON.parse(readFileSync(featureListTemplate, 'utf-8')), project: projectName }
      : {
          project: projectName,
          phase: 11,
          note: 'One story at a time. Statuses: pending, spec_ready, in_progress, done, blocked.',
          stories: [],
        }
    writeFileSync(join(projectDir, 'specs/feature_list.json'), JSON.stringify(featureList, null, 2))

    spinner.succeed(chalk.green('State and progress files written'))

    let githubRepoCreated = false
    let ghAvailable = false

    // The .gitignore is written unconditionally — it used to live inside the
    // `if (!opts.skipGit)` block below, so `init --skip-git` produced a project
    // with NO .gitignore at all, and the founder's own later `git init && git
    // add .` swept in `.env*` and the machine-local `.claude/` telemetry: the
    // exact files this list names as never-commit. The ignore file protects the
    // eventual repository, whichever command creates it.
    const GITIGNORE_BASE = ['.env*', '!.env.example', 'node_modules/', '.next/', 'dist/', '.DS_Store']
    // `/.mcp.json` was in this list until 2026-10-05: ignored because a founder might paste a key
    // into it, which also kept every MCP server change — a command the agent launches on every
    // session — out of every commit range `review assess` could grade. It is committed now and
    // holds `${NAME}` references only; the values live in `.env.local` (ignored by `.env*` above),
    // and `.sisaas/scripts/check-mcp-secrets.js` fails a literal in CI and pre-commit.
    //
    // One exception: an EXISTING repository's own .mcp.json, which nobody here has read. It may
    // hold a key, and un-ignoring it would hand that key to the founder's next `git add`. It stays
    // ignored; `sisaas upgrade` moves its literals into .env.local and lifts the ignore line.
    const mcpPath = join(projectDir, '.mcp.json')
    const foreignMcp = existsSync(mcpPath)
    const LOG_IGNORE = '.sisaas/logs/'
    const GITIGNORE_HARNESS = [
      LOG_IGNORE,
      UPGRADE_BACKUP_IGNORE,
      '.sisaas/scratch-ledger.jsonl',
      ...(foreignMcp ? ['/.mcp.json'] : []),
      // A machine-local MCP override, if anyone keeps one with literal values in it.
      '/.mcp.local.json',
      '.claude/.token_usage_cursor.json',
      '.claude/.session-checkpoint-last',
      '.claude/.session-checkpoint-msg.txt',
      // Points at absolute transcript paths on this machine — meaningless
      // to anyone else, so it is local state rather than project history.
      '.claude/.trajectory-index.json',
      // The append-only mirror of review_log (B3): ignored ON PURPOSE, so a checkout that rolls
      // .sisaas/state.json back cannot roll the record of what was reviewed back with it.
      '.sisaas/review-log.jsonl',
      '',
      '# Parallel Phase 11 worktrees (docs/process/leader-protocols.md)',
      '.ss-work/',
      '',
    ]
    const gitignorePath = join(projectDir, '.gitignore')
    if (existsSync(gitignorePath)) {
      // In place: the founder's ignore file stays theirs. Only the harness's own local-state
      // entries are appended, and only once — `.ss-work/` is the sentinel for the block.
      const current = readFileSync(gitignorePath, 'utf-8')
      if (!current.includes('.ss-work/')) {
        writeFileSync(gitignorePath, current.replace(/\n*$/, '\n') +
          '\n# SiSaaS — machine-local state, never project history\n' + GITIGNORE_HARNESS.join('\n'))
      } else {
        const missing = [LOG_IGNORE, UPGRADE_BACKUP_IGNORE].filter(line => !current.split(/\r?\n/).includes(line))
        if (missing.length) writeFileSync(gitignorePath, current.replace(/\n*$/, '\n') + missing.join('\n') + '\n')
      }
    } else {
      writeFileSync(gitignorePath, [...GITIGNORE_BASE, ...GITIGNORE_HARNESS].join('\n'))
    }
    if (foreignMcp) {
      console.log(chalk.gray('  · An existing .mcp.json stays gitignored until `sisaas upgrade` moves any literal key in it to .env.local'))
    } else {
      // Committed from the first commit, so every server added later arrives as a reviewable diff.
      // Servers come from .sisaas/mcp-configs/sisaas-mcps.json, which references keys as ${NAME}.
      writeFileSync(mcpPath, JSON.stringify({ mcpServers: {} }, null, 2) + '\n')
    }
    // Hidden only AFTER every write to it — see the attrib pass above for why.
    if (process.platform === 'win32') {
      try { execSync(`attrib +h "${gitignorePath}"`) } catch { /* cosmetic */ }
    }

    writeInstalledManifest(projectDir, installedManifestContent(installedVersion, installedFiles))

    const existingRepo = existsSync(join(projectDir, '.git'))
    if (existingRepo) {
      console.log(chalk.gray('  · Existing git repository left as is — review and commit the harness files yourself:'))
      console.log(chalk.gray(`    git add ${SISAAS_DIR} .claude .github AGENTS.md init.sh specs docs .gitignore .gitattributes && git commit -m "chore: add SiSaaS harness"`))
    }
    if (!opts.skipGit && !existingRepo) {
      spinner = ora({ text: 'Initializing git repository', color: 'cyan' }).start()
      let gitReady = false
      try {
        execSync('git init', { cwd: projectDir, stdio: 'pipe' })
        execSync('git add .', { cwd: projectDir, stdio: 'pipe' })
        execSync('git commit -m "chore: initialize SiSaaS project"', { cwd: projectDir, stdio: 'pipe' })
        spinner.succeed(chalk.green('Git repository initialized'))
        gitReady = true
      } catch {
        spinner.warn(chalk.yellow('Git initialization failed — run git init manually'))
      }

      // 10A — `gh repo create` if the gh CLI is available (degraded mode otherwise)
      if (gitReady && opts.gh !== false) {
        try {
          execSync('gh --version', { stdio: 'pipe' })
          ghAvailable = true
        } catch { /* gh CLI not installed — skip silently, degraded mode */ }

        if (ghAvailable) {
          spinner = ora({ text: 'Creating GitHub repository (gh repo create)', color: 'cyan' }).start()
          try {
            execSync('gh repo create -- "' + projectName + '" --private --source=. --remote=origin', { cwd: projectDir, stdio: 'pipe' })
            spinner.succeed(chalk.green('GitHub repository created (private) and added as "origin"'))
            githubRepoCreated = true
          } catch {
            spinner.warn(chalk.yellow('gh repo create failed — create the remote manually (gh auth status?)'))
          }
        }
      }
    }

    // ── Summary box ────────────────────────────────────────────────────────
    console.log('')

    const summaryLines = [
      chalk.bold.green(`✓ Project '${projectName}' ready`),
      '',
      `${chalk.gray('Phase:')}   ${chalk.cyan(startPhase)} — ${chalk.white(PHASE_LABELS[startPhase])}`,
      `${chalk.gray('Path:')}    ${chalk.white(opts.dir ? projectDir : './' + projectName)}${inPlace ? chalk.gray('  (in place — existing files kept)') : ''}`,
    ]
    // What the founder types next. With --dir the project is not ./<name>, and "cd <name>"
    // would send them to a directory that does not exist.
    const cdTarget = opts.dir ? `"${projectDir}"` : projectName
    if (projectSource === 'existing') {
      summaryLines.push(`${chalk.gray('Source:')}  ${chalk.cyan('existing')}`)
    }
    if (core !== 'software') {
      summaryLines.push(`${chalk.gray('Core:')}    ${chalk.cyan(core)} ${chalk.gray('— see docs/process/cores.md')}`)
    }
    if (archetypeHint) {
      summaryLines.push(`${chalk.gray('Mode:')}    ${chalk.cyan(archetypeHint)}`)
    }
    if (skippedTools.length > 0) {
      summaryLines.push(`${chalk.gray('Skipped:')} ${chalk.yellow(skippedTools.join(', '))}`)
    }
    if (Object.keys(axisReasons).length > 0) {
      summaryLines.push(`${chalk.gray('Reason:')}  ${chalk.white(reason)}`)
      summaryLines.push(`         ${chalk.gray('recorded in state.json → axis_reasons: ' + Object.keys(axisReasons).join(', '))}`)
    }
    if (Object.keys(missingKeys).length > 0) {
      summaryLines.push(`${chalk.gray('Keys:')}    ${chalk.yellow(Object.keys(missingKeys).join(', '))} (deferred)`)
    }
    if (startIdx > 0) {
      summaryLines.push('')
      summaryLines.push(chalk.yellow(`⚠ Skipped: ${PHASE_ORDER.slice(0, startIdx).join(' · ')}`))
    }

    // `rigor` decides which phases run HERE and nowhere else — say so where somebody will
    // read it. The field stays in state.json as the record of the choice, which is exactly why
    // it looks editable: changing it later moves the record and not the run.
    //
    // Two things it still reaches after `init`, and both are stated because a field described
    // as inert that is not is the failure this paragraph exists to prevent: the phase agents
    // read it for DEPTH on every run, and the transition hook reads it to refuse `reduced`.
    summaryLines.push('')
    summaryLines.push(`${chalk.gray('Rigor:')}   ${chalk.cyan(opts.rigor)} ${chalk.gray('— which phases run; it moves only through sisaas profile set')}`)
    if (rigorSkipped.length > 0) {
      summaryLines.push(chalk.yellow(`         it marked as skipped: ${rigorSkipped.join(' · ')}`))
    } else {
      summaryLines.push(chalk.gray('         it skipped nothing — all 12 Harness 1 phases run'))
    }
    if (DEPTH_REDUCED.includes(opts.rigor as Rigor)) {
      summaryLines.push(chalk.gray('         Depth: market, definition, architecture, design and backlog run'))
      summaryLines.push(chalk.gray('         their reduced sections — read on every run, so this part is NOT inert.'))
    } else {
      summaryLines.push(chalk.gray('         Depth: nothing is reduced anywhere. That is what full means.'))
    }
    if (opts.rigor === NON_BUILDING_RIGOR) {
      summaryLines.push(chalk.red('         ⛔ This tier does not build. The Transition Gate hook refuses'))
      summaryLines.push(chalk.red('            to let code be written: nobody scored viability and nobody'))
      summaryLines.push(chalk.red('            reviewed legal exposure. To build, raise rigor and run them.'))
    }
    summaryLines.push(chalk.gray('         Editing the field in state.json moves nothing. To change which phases run:'))
    summaryLines.push(`         ${chalk.cyan('sisaas profile set <name>')} ${chalk.gray('(acts only on what has not run) · one phase:')} ${chalk.cyan('sisaas phase skip <name>')}`)

    // ── What the axes decided between themselves ───────────────────────────
    //
    // Printed for every project, including the one where nothing was derived, because the
    // absence of a derivation is also a fact worth being able to see. The origin is on every
    // line: a derived default nobody can tell from a decision is the defect this closes, and
    // it would be a poor joke to close it by introducing a new kind of unmarked default.
    summaryLines.push('')
    summaryLines.push(`${chalk.gray('Profile:')} ${chalk.cyan(profile)} ${chalk.gray('— ' + prof.summary)}`)
    summaryLines.push(chalk.gray('         change it any time: sisaas profile set <' + PROFILE_NAMES.join('|') + '> · see it: sisaas profile show'))
    summaryLines.push(chalk.gray('Axes:') + chalk.gray('    what the profile set, and what you overrode'))
    const originTag = (o: string) => o === 'derived'  ? chalk.magenta('derived')
                                   : o === 'explicit' ? chalk.cyan('chosen')
                                   : chalk.gray('default')
    for (const [axis, d] of Object.entries(axes.origins)) {
      const inert = d.inert ? chalk.yellow('  ← INERT, recorded but never applied') : ''
      summaryLines.push(`         ${chalk.white(axis.padEnd(21))}${chalk.cyan(d.value.padEnd(13))}` +
        `${originTag(d.origin)}${d.from ? chalk.gray(` from ${d.from}`) : ''}${inert}`)
      if (d.why) summaryLines.push(chalk.gray(`           ${d.why}`))
    }
    if (!TESTING_MODE_APPLIES[core]) {
      summaryLines.push(chalk.gray('         Said out loud rather than left to look like a decision: a'))
      summaryLines.push(chalk.gray('         `testing_mode` in state.json reads identically whether somebody'))
      summaryLines.push(chalk.gray('         chose it or nobody could have.'))
    }
    summaryLines.push(chalk.gray('         All of it is in state.json → axis_origins, with its origin.'))
    // ── Which roster this project runs, and how that is recorded ───────────
    //
    // Printed because the project no longer contains the agents, and a founder who reads
    // "Agents copied" for months has to be told once that it stopped — and what took its place.
    summaryLines.push('')
    summaryLines.push(`${chalk.gray('Harness:')} ${chalk.cyan(installedVersion)} ` +
      chalk.gray('— recorded in state.json, and on every gate it signs'))
    if (installedVersion === UNKNOWN_HARNESS_VERSION) {
      summaryLines.push(chalk.yellow('         the plugin manifest was not reachable from this CLI, so the'))
      summaryLines.push(chalk.yellow('         version could not be read. Recorded as "unknown", not guessed.'))
    }
    summaryLines.push(chalk.gray('         Phase agents are invoked as ') + chalk.cyan('sisaas:<name>') +
      chalk.gray(' from the installed'))
    summaryLines.push(chalk.gray('         plugin — the only executable copy. This project carries no'))
    summaryLines.push(chalk.gray('         .claude/agents/: a copy nothing runs reproduces nothing, and the'))
    summaryLines.push(chalk.gray('         version above is what lets someone repeat this run.'))

    summaryLines.push('')
    summaryLines.push(`${chalk.gray('Record:')}  ${chalk.cyan(`${SISAAS_DIR}/${RECORD_FILE}`)} ${chalk.gray('— your ticks and evidence go here')}`)
    summaryLines.push(chalk.gray(`         ${SISAAS_DIR}/${CRITERIA_FILE} holds the criteria and is refreshed by 'sisaas upgrade'.`))
    if (githubRepoCreated) {
      summaryLines.push(`${chalk.gray('GitHub:')}  ${chalk.cyan('repo created (private) — remote "origin"')}`)
    } else if (!opts.skipGit && opts.gh !== false && !ghAvailable) {
      summaryLines.push(`${chalk.gray('GitHub:')}  ${chalk.yellow('gh CLI not found — run "gh repo create" manually if desired')}`)
    }
    summaryLines.push('')
    summaryLines.push(`${chalk.gray('Next:')}    ${chalk.cyan(`cd ${cdTarget}`)}`)
    summaryLines.push(`          ${chalk.cyan('sisaas status')}`)
    summaryLines.push(`          ${chalk.gray('Open Claude Code → "run phase ' + startPhase + '"')}`)

    box(summaryLines)
    console.log('')
  })
