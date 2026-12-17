#!/usr/bin/env node
// CLI smoke check — the only check that RUNS the CLI.
//
// Every other check in this directory reads files. That is why `sisaas init <name>` shipped
// exiting 1 on its own default value: `--from-phase` defaulted to '0', `parsePhaseArg` rejects
// numbers by design, and the harness's entry command answered "phases are named, not numbered"
// to somebody who typed nothing. `tsc` was happy — '0' is a valid string. Six checks passed.
//
// A file-reading check cannot catch a default that is wrong. Only execution can.
//
// Exit 0 = every command behaved | Exit 1 = one did not

'use strict'
const { execFileSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { readReceipts } = require('../template/.sisaas/scripts/lib/receipts.cjs')

const root = path.join(__dirname, '..')
const CLI = path.join(root, 'cli', 'dist', 'index.js')

// How many project-scoped gates a fresh project should run. DERIVED from the list, not pinned.
//
// It was pinned as the literal 14, in three assertions, and adding a fifteenth check turned all
// three red while the thing they assert — that a fresh project runs every declared gate, that
// removing one is caught, that restoring it returns to full — was still perfectly true. That is
// a total that other work legitimately moves, coupling every future check to this file; the field run's
// INF-36 closed the same shape on 2026-09-15 (a census pinned at "28 integration test file(s)"
// that a legitimate new test turned red, breaking a sealed receipt in the process). Fixing it
// there and leaving it here would have been the harness telling projects to do something it
// does not do itself.
const PROJECT_GATE_COUNT = require('./lib/project-checks').PROJECT_CHECKS.length

if (!fs.existsSync(CLI)) {
  console.error('✗ cli/dist/index.js missing — run `npm run build` first')
  process.exit(1)
}

// A bundle OLDER than its sources is the one failure this file cannot smoke out by running
// commands: every command behaves, and behaves like last week.
//
// 2026-09-10, in the harness itself. `npm run build` was piped to `tail -3`, so the shell
// reported tail's exit code and the visible last lines were the .d.ts build, which succeeds on
// its own even when the bundle does not. The CJS build had failed on one unescaped apostrophe.
// The change was in src, absent from dist, and the next command ran the previous bundle without
// a word. It took a grep for the new string to notice, and only because the feature visibly did
// nothing — a change to an EXISTING message would have been invisible.
//
// Comparing mtimes is crude and that is the point: it needs no build system cooperation, and the
// question it answers — is what I am testing what I wrote? — has to be answerable before any of
// the assertions below mean anything.
{
  const newest = (dir) => {
    let t = 0
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === 'dist') continue
      const p = path.join(dir, e.name)
      t = Math.max(t, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs)
    }
    return t
  }
  const src = newest(path.join(root, 'cli', 'src'))
  const built = fs.statSync(CLI).mtimeMs
  if (src > built) {
    console.error('✗ cli/dist/index.js is OLDER than cli/src — the bundle does not contain your change')
    console.error(`  src newest: ${new Date(src).toISOString()}`)
    console.error(`  dist built: ${new Date(built).toISOString()}`)
    console.error('')
    console.error('  Re-run `npm run build` in cli/ and READ its output. tsup builds the bundle and')
    console.error('  the types separately; the types can succeed while the bundle fails, so a tail of')
    console.error('  the last lines shows a success that did not happen.')
    process.exit(1)
  }
}

const failures = []
const passes = []

/** Runs the CLI in `cwd`. Returns { code, out } — never throws on a non-zero exit. */
function run(args, cwd) {
  try {
    const out = execFileSync(process.execPath, [CLI, ...args], {
      cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000,
    })
    return { code: 0, out }
  } catch (e) {
    return { code: e.status ?? 1, out: (e.stdout || '') + (e.stderr || '') }
  }
}

function check(label, { args, cwd, wantCode, mustContain = [], mustNotContain = [] }) {
  const { code, out } = run(args, cwd)
  const problems = []
  if (code !== wantCode) problems.push(`exit ${code}, wanted ${wantCode}`)
  for (const s of mustContain) if (!out.includes(s)) problems.push(`missing "${s}"`)
  for (const s of mustNotContain) if (out.includes(s)) problems.push(`unexpected "${s}"`)
  if (problems.length) {
    failures.push(`${label}\n      ${problems.join('\n      ')}\n      ─ output ─\n${out.split('\n').slice(0, 12).map(l => '      ' + l).join('\n')}`)
  } else {
    passes.push(label)
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-smoke-'))
try {
  // ── init with NO flags. This is the case that shipped broken. ───────────────
  // init creates ./<name>/ under the cwd it is run in — so it runs in tmp, and everything
  // after it runs inside the project it made.
  //
  // `--no-gh` is the ONE flag allowed here, and it is not optional: without it `init` runs
  // `gh repo create`, and on a machine where gh is authenticated the smoke would create a real
  // private GitHub repository on every run (found 2026-10-05). The default under test is every
  // other flag's — `--from-phase` among them, the one that shipped exiting 1.
  const proj = path.join(tmp, 'smoke-project')
  check('init <name>, no flags but --no-gh — the entry command, and the one that shipped exiting 1', {
    args: ['init', 'smoke-project', '--no-gh'], cwd: tmp, wantCode: 0,
    mustContain: ['preflight'],
    mustNotContain: ['phases are named, not numbered'],
  })

  // Layout v2: state lives under .sisaas/ in every project init creates.
  const hasState = fs.existsSync(path.join(proj, '.sisaas', 'state.json'))
  if (!hasState) failures.push('init produced no state.json — nothing below is meaningful')

  // A late start may reuse ordinary phase work, but it still needs the floor's signatures.
  const late = path.join(tmp, 'late-start')
  check('init can start at implementation', {
    args: ['init', 'late-start', '--no-gh', '--skip-git', '--from-phase', 'implementation'],
    cwd: tmp, wantCode: 0,
  })
  const lateStatePath = path.join(late, '.sisaas', 'state.json')
  if (fs.existsSync(lateStatePath)) {
    const lateState = JSON.parse(fs.readFileSync(lateStatePath, 'utf8'))
    const floor = ['definition', 'refinement', 'transition']
    if (lateState.current_phase === 'implementation' && lateState.gates.market === 'skipped' &&
        floor.every(gate => lateState.gates[gate] === 'pending')) {
      passes.push('a late start leaves the always-human gates pending')
    } else {
      failures.push('a late start must leave definition, refinement, and transition pending')
    }
  } else {
    failures.push('late start produced no state.json')
  }

  // ── What a project must CONTAIN, not only that the command exited 0. ─────────
  //
  // `init` shipped without `HANDOFF.md` — the inter-phase findings channel that every
  // phase agent's instructions open by telling it to read. On a fresh project each one
  // was told to read a file that did not exist. Nothing could see it: the exit code was
  // 0, and the two lists that decide what gets copied (`COPY_FILES` in
  // copy-template.js, `TEMPLATE_COPY_FILES` in init.ts) are two correct-looking lines
  // in different files with nothing comparing them.
  //
  // Each entry below is load-bearing for a *different* reason, which is why the list is
  // named rather than "the template copied N files".
  const MUST_EXIST = [
    ['.sisaas/HANDOFF.md',     'the inter-phase findings channel every agent is told to read first'],
    ['.sisaas/CHECKPOINTS.md', 'the gate criteria — the template half, refreshable by `upgrade`'],
    ['.sisaas/EVIDENCE.md', 'the project record — which criteria were met, on what evidence. Split from CHECKPOINTS.md 2026-08-11: one file being both meant refreshing the criteria destroyed the evidence, twice'],
    ['AGENTS.md',         'the project conventions every implementation agent loads'],
    ['.sisaas/process',   'the phase process docs the agents cite by path'],
    ['.claude/sandbox-secrets.json', 'the optional shell sandbox profile, loaded only by --settings'],
    ['.claude/SECRET-SANDBOX.md', 'activation instructions and native Windows limitation'],
    ['.claude/settings.json', 'the project hook registration — `.claude/` still ships, only its agents/ does not'],
  ]
  for (const [rel, why] of MUST_EXIST) {
    if (fs.existsSync(path.join(proj, rel))) passes.push(`init ships ${rel} — ${why}`)
    else failures.push(`init produced no ${rel}\n      ${why}\n      ` +
      `Check BOTH lists: COPY_FILES in cli/scripts/copy-template.js (into the bundle) and ` +
      `TEMPLATE_COPY_FILES in cli/src/commands/init.ts (out of it).`)
  }

  const logIgnore = '.sisaas/logs/'
  const ignoresLogs = (dir) => fs.readFileSync(path.join(dir, '.gitignore'), 'utf8').split(/\r?\n/).includes(logIgnore)
  if (ignoresLogs(proj)) passes.push('init ignores guard and delegation logs')
  else failures.push('init must ignore ' + logIgnore)

  // ── One executable copy of the phase agents, and a version that says which ───
  //
  // `.claude/agents` was in MUST_EXIST above, with the reason "the pinned agent copies that
  // make a run reproducible". **That reason was false.** The 24 files existed twice — in the
  // installed plugin, invoked as `sisaas:ss-backlog`, and here at 448 KB, invoked as
  // `ss-backlog` — both executable, with nothing declaring which one runs. In the last full
  // run the orchestrator invoked the plugin's, so these never participated and were stale
  // before the run ended. A copy nobody guarantees is executed reproduces nothing.
  //
  // So the assertion is inverted rather than deleted: the contract is now that `init`
  // produces NO roster and records the VERSION instead. Both halves are checked, because
  // either alone is a project that cannot be reproduced — no agents and no stamp is strictly
  // worse than what was there before.
  if (fs.existsSync(path.join(proj, '.claude/agents'))) {
    failures.push('init created .claude/agents — it must not\n' +
      '      Phase agents are invoked as `sisaas:<name>` from the installed plugin, the only\n' +
      '      executable copy. A second copy nothing runs is what this change removed.\n' +
      '      Check BOTH lists: REPO_DIRS in cli/scripts/copy-template.js (into the bundle) and\n' +
      '      AGENT_ROSTER_DIR / baseDirs in cli/src/commands/init.ts (out of it).')
  } else {
    passes.push('init creates no .claude/agents — one executable copy, in the plugin')
  }

  if (hasState) {
    let stamp
    try {
      stamp = JSON.parse(fs.readFileSync(path.join(proj, '.sisaas', 'state.json'), 'utf8')).harness_version
    } catch { /* reported as missing below */ }
    if (typeof stamp === 'string' && stamp.trim()) {
      passes.push(`state.json carries harness_version: ${stamp} — what reproduces the run now`)
    } else {
      failures.push('state.json carries no harness_version\n' +
        '      This is what replaced the per-project agent copy: the version someone installs\n' +
        '      to repeat the run. Written by init from .claude-plugin/plugin.json — see\n' +
        '      harnessVersion() in cli/src/lib/state.ts.')
    }
  }

  if (hasState) {
    // Keep naming integration after the build; the standalone reader check needs no CLI.
    {
      const label = 'correct pattern suggestions are advisory, counted before capture, and preserve the chosen name'
      try {
        const home = path.join(tmp, 'pattern-home')
        // Seed through the sole production writer, including real provenance/redaction.
        for (const [project, count] of [['a', 2], ['b', 1]]) {
          const source = path.join(tmp, 'pattern-project-' + project)
          fs.mkdirSync(source, { recursive: true })
          fs.writeFileSync(path.join(source, 'state.json'), JSON.stringify({
            correction_log: Array.from({ length: count }, (_, i) => ({
              ts: new Date(Date.now() + i).toISOString(), phase: 'market',
              what: 'pattern fixture ' + i, pattern: 'gap-without-entry', category: 'other',
            })),
          }))
          execFileSync(process.execPath, [path.join(root, 'hooks', 'ss-learn-capture.js')], {
            cwd: source, encoding: 'utf8',
            input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: 'state.json' } }),
            env: { ...process.env, HOME: home, USERPROFILE: home },
          })
        }
        const correct = pattern => execFileSync(process.execPath, [CLI, 'correct', '--phase',
          'market', '--what', 'pattern fixture', '--pattern', pattern, '--immaterial'], {
          cwd: proj, encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home },
        })
        const output = correct('gap-without-way-in')
        const assert = require('assert/strict')
        assert.match(output, /Similar existing patterns/)
        assert.match(output, /gap-without-entry.*3 observation.*2 project/)
        const state = JSON.parse(fs.readFileSync(path.join(proj, '.sisaas/state.json'), 'utf8'))
        assert.equal(state.correction_log.at(-1).pattern, 'gap-without-way-in')
        assert.doesNotMatch(correct('gap-without-entry'), /Similar existing patterns/)
        passes.push(label)
      } catch (e) { failures.push(`${label}: ${e.message}`) }
    }

    check('status — reads a fresh project without throwing', {
      args: ['status'], cwd: proj, wantCode: 0,
    })

    check('gate review --phase intake — a named phase resolves', {
      args: ['gate', 'review', '--phase', 'intake'], cwd: proj, wantCode: 0,
    })

    // A number must be REJECTED, and must be translated rather than merely refused.
    // Refusing without the translation would leave every pre-rename document unreadable.
    check('correct --phase 7 — a number is rejected AND translated', {
      args: ['correct', '--phase', '7', '--what', 'smoke'], cwd: proj, wantCode: 1,
      mustContain: ['legal'],
    })

    // `--immaterial` records without unsigning. The unconditional flip cost a real run its
    // `definition` signature — a floor gate no agent can re-sign — over a +1.4% refinement.
    // Asserted by reading state after the call, not by trusting the message — and BEFORE the
    // plain `correct --phase legal` below, which flips legal to needs_revision whatever it was.
    check('correct --immaterial — logged, no gate touched', {
      args: ['correct', '--phase', 'legal', '--what', 'smoke immaterial', '--immaterial'], cwd: proj, wantCode: 0,
      mustContain: ['Immaterial correction logged', 'No gate changed'],
    })
    {
      const st = JSON.parse(fs.readFileSync(path.join(proj, '.sisaas', 'state.json'), 'utf8'))
      const last = st.correction_log[st.correction_log.length - 1]
      const ok = last && last.immaterial === true && last.updates_required.length === 0 && st.gates.legal === 'pending'
      const label = 'correct --immaterial — state: entry flagged, legal gate not unsigned'
      if (ok) passes.push(label)
      else failures.push(`${label}
      gates.legal=${st.gates.legal} last=${JSON.stringify(last)}`)
    }
    check('correct --immaterial with --apply — contradiction rejected', {
      args: ['correct', '--phase', 'legal', '--what', 'x', '--immaterial', '--apply', 'backlog'], cwd: proj, wantCode: 1,
      mustContain: ['contradict'],
    })

    check('correct --phase legal — the name is accepted', {
      args: ['correct', '--phase', 'legal', '--what', 'smoke test entry'], cwd: proj, wantCode: 0,
    })

    // A phase that does not exist must fail loudly, not silently pass.
    check('gate approve --phase nonsense — an unknown phase fails', {
      args: ['gate', 'approve', '--phase', 'nonsense'], cwd: proj, wantCode: 1,
    })

    // ── The stamp on the signature, not only on the project ──────────────────
    //
    // The project-level stamp says which version created the directory; this says which one
    // signed a given gate, and they differ the moment anyone upgrades mid-run. Checked by
    // EXECUTION rather than by reading gate.ts, because an entry is only written when the
    // phase's declared outputs exist on disk — a file-reading check would have passed over an
    // empty gate_log and reported the contract as met. The document is created for exactly
    // that reason: it is what makes the entry get written at all.
    //
    // Runs last: approving preflight advances current_phase, and the checks above describe a
    // freshly created project.
    fs.mkdirSync(path.join(proj, 'docs', 'operations'), { recursive: true })
    fs.writeFileSync(path.join(proj, 'docs', 'operations', 'Environment Setup.md'),
      '# Environment Setup\n\n## Brief\n\nSmoke test fixture.\n')

    // Two assertions, because there are two behaviours and this used to test the wrong one.
    //
    // It asserted that a bare `gate approve --phase preflight` exits 0. That stopped being true
    // when `gate approve` began REFUSING a signature over a checklist section where nothing is
    // ticked — an unticked box and a failed one are indistinguishable to whoever signs, so the
    // refusal is the correct behaviour and the assertion was the stale half. Nobody updated it,
    // so the harness's own CI sat red on `main`, and a red suite that is expected to be red
    // stops being read at all: every check added after it inherits the same silence.
    //
    // A freshly created project has an empty checklist by construction, which is precisely the
    // case the refusal exists for. So: the bare form must be REFUSED, and `--reason` must sign.
    check('gate approve --phase preflight, no reason — refused over an unevaluated section', {
      args: ['gate', 'approve', '--phase', 'preflight'], cwd: proj, wantCode: 1,
      mustContain: ['unevaluated section'],
    })

    check('gate approve --phase preflight --reason — a gate signs', {
      args: ['gate', 'approve', '--phase', 'preflight', '--reason', 'smoke test fixture: no evidence to tick'],
      cwd: proj, wantCode: 0,
    })

    // ── An approved gate with NO signature on record can be signed, and records one ─────────
    //
    // the dogfood project, 2026-10-07: `transition` read approved with no gate_log entry (it predates
    // the log), and the founder's `gate approve --phase transition` answered "already approved"
    // and did nothing — a missing signature could never be added. The control: a gate whose
    // signature IS on record and whose documents are unchanged still declines to re-sign.
    check('gate approve — signed and unchanged: declines to re-sign (control)', {
      args: ['gate', 'approve', '--phase', 'preflight', '--reason', 'smoke: control'],
      cwd: proj, wantCode: 0, mustContain: ['already approved'],
    })
    {
      const statePath = path.join(proj, '.sisaas', 'state.json')
      const s = JSON.parse(fs.readFileSync(statePath, 'utf8'))
      s.gate_log = (s.gate_log ?? []).filter(e => !/preflight/.test(String(e.phase)))
      fs.writeFileSync(statePath, JSON.stringify(s, null, 2))
      check('gate approve — approved with no signature on record: signs and records it', {
        args: ['gate', 'approve', '--phase', 'preflight', '--reason', 'smoke: recording a missing signature'],
        cwd: proj, wantCode: 0, mustContain: ['no signature for it is on record'],
      })
      const after = JSON.parse(fs.readFileSync(statePath, 'utf8'))
      if ((after.gate_log ?? []).some(e => /preflight/.test(String(e.phase)))) {
        passes.push('gate approve — the missing signature is now in gate_log')
      } else {
        failures.push('gate approve printed that it signed, but gate_log holds no preflight entry')
      }
    }

    // ── The viability score must be IN the registry before its gate signs ────────────────
    //
    // `state.json.viability_score` is what the founder weighs at the crossing and the one number
    // a later phase quotes without re-deriving — and it was outside `facts.json` in every
    // project measured, so `facts verify` never checked a single quote of it. One run briefed
    // the next phase with a score seventeen points stale, through five re-runs, in the file
    // every agent opens first.
    //
    // Executed rather than read, because "the gate blocks this" is an impossibility claim and
    // §124 is what those cost when nobody runs them: the three physical guards read perfectly
    // for months while a `cd ..` walked past all of them.
    {
      const statePath = path.join(proj, '.sisaas', 'state.json')
      const s = JSON.parse(fs.readFileSync(statePath, 'utf8'))
      s.viability_score = 68.45
      s.gates.viability = 'pending'
      fs.writeFileSync(statePath, JSON.stringify(s, null, 2))
      fs.writeFileSync(path.join(proj, '.sisaas', 'facts.json'), JSON.stringify({
        version: 1, authority: 'smoke fixture', facts: [],
      }, null, 2))

      check('gate approve --phase viability — blocked while the score is not a registered fact', {
        args: ['gate', 'approve', '--phase', 'viability', '--reason', 'smoke fixture'],
        cwd: proj, wantCode: 1,
        mustContain: ['no registered fact holds that value'],
      })

      // And it clears once the score is registered — a block that cannot be satisfied is a
      // different bug, and the half nobody tests.
      fs.writeFileSync(path.join(proj, '.sisaas', 'facts.json'), JSON.stringify({
        version: 1, authority: 'smoke fixture', facts: [{
          id: 'viability_score', label: 'Viability score', value: 68.45, kind: 'score', unit: '',
          owner_phase: 'viability', evidence_grade: 'computed', derived_from: [],
          recorded_at: new Date().toISOString(),
        }],
      }, null, 2))

      check('gate approve --phase viability — clears once the score is registered', {
        args: ['gate', 'approve', '--phase', 'viability', '--reason', 'smoke fixture'],
        cwd: proj, wantCode: 0,
        mustNotContain: ['no registered fact holds that value'],
      })
    }

    let entry
    try {
      const log = JSON.parse(fs.readFileSync(path.join(proj, '.sisaas', 'state.json'), 'utf8')).gate_log
      entry = (log || []).find(e => e.phase === 'preflight')
    } catch { /* reported as missing below */ }
    if (entry && typeof entry.harness_version === 'string' && entry.harness_version.trim()) {
      passes.push(`gate_log entry carries harness_version: ${entry.harness_version} — what the signature was made with`)
    } else {
      failures.push('gate_log entry carries no harness_version\n' +
        '      The entry records who signed and when; the version records what they signed\n' +
        '      WITH — which phase agents, which checklists. Written in `gate approve`,\n' +
        '      cli/src/commands/gate.ts. ' +
        (entry ? 'The entry exists but has no version.' : 'No preflight entry was written at all.'))
    }
  }

  // ── init --in-place: the harness INSIDE an existing project ──────────────────────────
  //
  // Every doc for an existing codebase said "run sisaas init <name> --source existing", and
  // init refused any directory that existed — the command could only make a sibling next to
  // the code it was meant to onboard. Executed, not read, because the first working version
  // of --in-place died on Windows with EPERM: it hid .gitignore with attrib +h and then tried
  // to append to it. tsc was happy. Only running it showed it.
  {
    const host = path.join(tmp, "existing-host")
    fs.mkdirSync(path.join(host, "docs"), { recursive: true })
    fs.writeFileSync(path.join(host, "README.md"), "# The founder's own README\n")
    const gitignore = path.join(host, ".gitignore")
    const existingRules = "node_modules/\r\n.env\r\n"
    fs.writeFileSync(gitignore, existingRules)
    if (process.platform === 'win32') execFileSync('attrib', ['+h', gitignore])
    fs.writeFileSync(path.join(host, "docs", "old-notes.md"), "kept\n")

    check("init <name> on an existing directory, no --in-place — refused, and told how", {
      args: ["init", "existing-host", "--no-gh"], cwd: tmp, wantCode: 1,
      mustContain: ["already exists", "--in-place"],
    })

    check("init --in-place --dir <existing> — merges the harness in beside the founder's files", {
      args: ["init", "existing-host", "--dir", host, "--in-place", "--skip-git", "--no-gh"], cwd: tmp, wantCode: 0,
      mustContain: ["kept yours, not the template's: README.md", "in place"],
    })

    const readme = fs.existsSync(path.join(host, "README.md")) ? fs.readFileSync(path.join(host, "README.md"), "utf8") : ""
    if (readme.includes("The founder's own README")) passes.push("in-place keeps the founder's README.md — the template's never replaces it")
    else failures.push("in-place overwrote README.md — a file that was already there must never be replaced")

    const ign = fs.existsSync(gitignore) ? fs.readFileSync(gitignore, "utf8") : ""
    if (ign.startsWith(existingRules) && ign.includes(".ss-work/\r\n")) passes.push("in-place appends the harness block to an existing .gitignore, keeping the founder's lines")
    else failures.push("in-place .gitignore is wrong — expected the founder's lines AND the harness block (.ss-work/)\n      got: " + JSON.stringify(ign.slice(0, 120)))

    if (fs.existsSync(path.join(host, "docs", "old-notes.md")) && fs.existsSync(path.join(host, "docs", "operations"))) passes.push("in-place merges docs/ — the founder's files and the template's scaffolding coexist")
    else failures.push("in-place docs/ merge lost a side — expected docs/old-notes.md AND docs/operations/")

    let src
    try { src = JSON.parse(fs.readFileSync(path.join(host, ".sisaas", "state.json"), "utf8")).project_source } catch { /* below */ }
    if (src === "existing") passes.push("in-place records project_source: existing without being told — the artifact exists by construction")
    else failures.push("in-place wrote project_source " + JSON.stringify(src) + " — expected 'existing' when --source is not given")

    check("init --in-place twice — refused, it is already a SiSaaS project", {
      args: ["init", "existing-host", "--dir", host, "--in-place", "--skip-git", "--no-gh"], cwd: tmp, wantCode: 1,
      mustContain: ["already a SiSaaS project"],
    })
  }

  {
    const host = path.join(tmp, 'existing-ignore')
    fs.mkdirSync(host)
    const gitignore = path.join(host, '.gitignore')
    fs.writeFileSync(gitignore, 'node_modules/\n.ss-work/\n')
    if (process.platform === 'win32') execFileSync('attrib', ['+h', gitignore])
    check('init --in-place with the existing harness ignore sentinel', {
      args: ['init', 'existing-ignore', '--dir', host, '--in-place', '--skip-git', '--no-gh'], cwd: tmp, wantCode: 0,
    })
    if (ignoresLogs(host)) passes.push('in-place ignores logs beside the existing ignore sentinel')
    else failures.push('in-place must ignore ' + logIgnore + ' even when .ss-work/ is already present')
  }

  // ── trace's undeclared-dependant advisory: a declared .json is a source file ─────────
  //
  // UI-12 (the field run, 2026-09-10). The advisory ran, named `assertConsent.ts`'s dependants
  // correctly, and said nothing about the two message catalogues — which is where it bit. The
  // implementer added one key to `src/i18n/messages/{es,en}.json`, `ChatConversation.test.tsx`
  // went red against a set-equality assertion pinned at eleven keys, that file was in neither
  // of UI-12's lists, the scope guard refused the write, and the story stopped on a leader
  // ruling. The advisory exists to have said this before a line was written.
  //
  // The cause was one character class in `undeclaredDependants`: declared paths were filtered
  // to `ts|tsx|js|jsx|mts|mjs` before anything was matched, so a declared `.json` never
  // reached the import walk. The extension list was describing what an implementer WRITES
  // rather than what a test READS.
  //
  // Executed rather than read, because the whole failure was that a file-shaped question was
  // never asked. The discrimination was checked by reverting the character class and
  // re-running this fixture: the advisory line disappears and the run still exits 0, which is
  // exactly how the defect presented in the wild — nothing fails, an advisory is simply silent.
  {
  // ---------------------------------------------------------------------------
  // A wrapped contract row: the continuation line's annotation may be a parenthesis
  // ---------------------------------------------------------------------------
  //
  // 2026-09-16. A story declared four generated rasters on one row that wrapped, and the
  // fourth — the one carrying `*(regenerated by the script)*` on the continuation line — was
  // silently NOT in the contract. `story contract` said 13 where the spec declared 14, and
  // nothing went red: the file was outside the scope guard while its author believed it was
  // inside, and the receipt sealed 13, so `receipt verify` blamed the PREVIOUS story for the
  // change. An em-dash annotation was already read; a parenthesis was not, and no contract
  // author can be expected to know which of the two the parser likes.
  //
  // Both directions here, because the narrowness is the point: the row that DECLARES must be
  // admitted AND the path cited mid-prose must stay out. Without the second, the fix would be
  // "read every backticked token on any indented line", which is the hole this parser was
  // narrowed to close in the first place.
  {
    const proj = path.join(tmp, "wrapped-row")
    fs.mkdirSync(path.join(proj, "specs", "WRAP-01"), { recursive: true })
    fs.mkdirSync(path.join(proj, ".sisaas"), { recursive: true })
    fs.writeFileSync(path.join(proj, ".sisaas", "state.json"), JSON.stringify({ project: "wrapped-row" }, null, 2))
    fs.writeFileSync(path.join(proj, "specs", "feature_list.json"),
      JSON.stringify([{ id: "WRAP-01", status: "in_progress" }], null, 2))
    fs.writeFileSync(path.join(proj, "specs", "WRAP-01", "requirements.md"),
      "## Files to MODIFY\n\n" +
      "- `src/a.ts`, `src/b.ts`,\n" +
      "  `src/c.ts` *(generated, not hand-edited)*\n" +
      "- `src/d.ts` — its reason after an em-dash\n" +
      "\n> Esta nota cita `src/cited-in-prose.ts` en medio de una oración y NO lo declara.\n")
    // Los cuatro existen en disco, para que lo único que este caso mida sea el PARSER y no la
    // advertencia de "declarado y no está en el disco".
    fs.mkdirSync(path.join(proj, "src"), { recursive: true })
    for (const f of ["a.ts", "b.ts", "c.ts", "d.ts"]) fs.writeFileSync(path.join(proj, "src", f), "export {}\n")

    const out = run(["story", "contract", "WRAP-01"], proj).out
    // Read the rendered rows, not a regex over the whole page: `story contract` prints one
    // `~ path` per declared file, and matching that exact row is what distinguishes a
    // DECLARED path from one merely echoed back inside a diagnostic.
    const rows = out.split("\n").map(l => l.trim()).filter(l => /^[~+-]\s/.test(l)).map(l => l.slice(2).trim())
    const declared = (p) => rows.includes(p)
    const cases = [
      ["a path on the continuation line, annotated with a PARENTHESIS, is declared", () => declared("src/c.ts")],
      ["the em-dash annotation still works", () => declared("src/d.ts")],
      ["the paths on the first line are unaffected", () => declared("src/a.ts") && declared("src/b.ts")],
      ["a path cited mid-prose is NOT declared", () => !declared("src/cited-in-prose.ts")],
      // Control positivo del NO de arriba: sin esto, "no está declarado" sería cierto de un
      // parser que no declara nada. Los cuatro de arriba prueban que la lista no está vacía,
      // y esta línea prueba que el barrido de filas encontró filas.
      ["the row sweep found rows at all", () => rows.length === 4],
    ]
    for (const [label, ok] of cases) {
      if (ok()) passes.push(`story contract wrapped row: ${label}`)
      else failures.push(`story contract wrapped row: ${label}\n      ─ output ─\n${out.split("\n").map(l => "      " + l).join("\n")}`)
    }
  }

    const proj = path.join(tmp, "json-dependant")
    fs.mkdirSync(path.join(proj, "specs", "UI-X"), { recursive: true })
    fs.mkdirSync(path.join(proj, "src", "i18n", "messages"), { recursive: true })
    fs.mkdirSync(path.join(proj, "src", "components"), { recursive: true })
    fs.mkdirSync(path.join(proj, "src", "lib"), { recursive: true })
    fs.writeFileSync(path.join(proj, "specs", "feature_list.json"),
      JSON.stringify([{ id: "UI-X", status: "in_progress" }], null, 2))
    fs.writeFileSync(path.join(proj, "specs", "UI-X", "requirements.md"),
      "## Files to MODIFY\n\n" +
      "- `src/i18n/messages/es.json` — one new key\n" +
      "- `package.json` — a script\n\n" +
      "## Files that MUST NOT be modified\n\n" +
      "- `src/components/Other.tsx`\n")
    fs.writeFileSync(path.join(proj, "package.json"), '{"name":"json-dependant"}\n')
    fs.writeFileSync(path.join(proj, "src", "i18n", "messages", "es.json"), "{}\n")
    // Imports the declared catalogue: must be reported.
    fs.writeFileSync(path.join(proj, "src", "components", "Catalogue.test.tsx"),
      'import es from "@/i18n/messages/es.json"\nit("pins the namespace", () => { expect(Object.keys(es)).toHaveLength(11) })\n')
    // Imports nothing this story declares, and imports a path ENDING in `/package` — the
    // control for the two-segment minimum. `package.json`'s stem is one segment, so no
    // slashed import tail can end with it, and declaring it must not drag the tree in.
    fs.writeFileSync(path.join(proj, "src", "lib", "other.test.ts"),
      'import cfg from "./vendor/package.json"\nimport x from "@/lib/other"\n')

    const { code, out } = run(["trace", "--story", "UI-X"], proj)
    const advisory = out.slice(out.indexOf("Tests this contract does not cover"))
    if (out.includes("Tests this contract does not cover") && advisory.includes("src/components/Catalogue.test.tsx")) {
      passes.push("trace advisory reports a test that imports a declared .json — a catalogue is a source file")
    } else {
      failures.push('trace advisory did not report src/components/Catalogue.test.tsx\n' +
        '      UI-X declares src/i18n/messages/es.json and that test imports it, so editing the\n' +
        '      catalogue can turn the test red inside a contract that does not admit repairing it.\n' +
        '      Check the extension class in undeclaredDependants, cli/src/lib/contracts.ts.\n' +
        `      exit ${code}\n      ─ output ─\n${out.split("\n").slice(-14).map(l => "      " + l).join("\n")}`)
    }
    // ── `Enforced by:` — a requirement discharged by a guard the story may not touch ──────
    //
    // PDF-08 (the field run, 2026-09-10) had three requirements genuinely discharged by tree-wide guards
    // that all sat on its OWN forbidden list, so it could not put a `covers` marker in any of
    // them. Its implementer wrote the id in a comment instead, and `trace` harvested
    // `PDF-08-R11` out of a sentence explaining why the test had been REMOVED — a tag claiming
    // coverage from a sentence saying the opposite. De-tagged, the requirement went back to a
    // permanent `NO TEST` that everyone had agreed to ignore, which is indistinguishable from
    // one nobody has looked at.
    //
    // The citation is CHECKED rather than believed, because "the behaviour lives in a file this
    // story does not declare" is also an exact description of a vacuous test. All four cases
    // below are asserted, and the third is the load-bearing one: citing a file the story DOES
    // declare is dodging a marker it could have written, and must be refused.
    {
      const proj = path.join(tmp, "enforced-by")
      fs.mkdirSync(path.join(proj, "specs", "GUARD-01"), { recursive: true })
      fs.mkdirSync(path.join(proj, "scripts"), { recursive: true })
      fs.mkdirSync(path.join(proj, "docs"), { recursive: true })
      fs.writeFileSync(path.join(proj, "specs", "feature_list.json"),
        JSON.stringify([{ id: "GUARD-01", status: "in_progress" }], null, 2))
      fs.writeFileSync(path.join(proj, "scripts", "check-tree.test.ts"), "// somebody else's guard\n")
      fs.writeFileSync(path.join(proj, "scripts", "check-mine.test.ts"), "// this story declares this one\n")
      fs.writeFileSync(path.join(proj, "docs", "runbook.md"), "not a test file\n")
      fs.writeFileSync(path.join(proj, "specs", "GUARD-01", "requirements.md"),
        "## Functional Requirements\n\n" +
        "**[GUARD-01-R1]** *(derived)* A tree-wide property this story cannot tag.\n" +
        "**Enforced by:** `scripts/check-tree.test.ts`\n\n" +
        "**[GUARD-01-R2]** *(derived)* Cites a file that does not exist.\n" +
        "**Enforced by:** `scripts/check-absent.test.ts`\n\n" +
        "**[GUARD-01-R3]** *(derived)* Cites a file this story declares.\n" +
        "**Enforced by:** `scripts/check-mine.test.ts`\n\n" +
        "**[GUARD-01-R4]** *(derived)* Cites something that is not a test.\n" +
        "**Enforced by:** `docs/runbook.md`\n\n" +
        // A citation with a LINE RANGE is the most useful form — it points a reviewer at the
        // assertion, not at a file — and it was the one form that could never work: the range was
        // resolved as part of the filename, so `trace` answered "no such file" about a file that
        // was right there (the field run's PDF-16-R11, 2026-09-15, 11 KB on disk, story stuck at exit 1).
        // R6 is the half nobody would have found by reading the error: the same un-normalised
        // string was compared against the contract, which no path with a range can equal, so
        // gluing `:1` onto a DECLARED file turned R3's refusal into an acceptance. One missing
        // normalisation produced a false refusal and a real bypass at the same time, which is why
        // both directions are asserted here and not just the one that was visible.
        "**[GUARD-01-R5]** *(derived)* Cites a guard outside the contract WITH a line range.\n" +
        "**Enforced by:** `scripts/check-tree.test.ts:174-195`\n\n" +
        "**[GUARD-01-R6]** *(derived)* Cites a DECLARED file with a line range glued on.\n" +
        "**Enforced by:** `scripts/check-mine.test.ts:1`\n\n" +
        "## Files to MODIFY\n\n- `scripts/check-mine.test.ts`\n\n" +
        "## Files that MUST NOT be modified\n\n- `scripts/check-tree.test.ts`\n")

      const eb = run(["trace", "--story", "GUARD-01"], proj).out
      const line = (id) => (eb.split("\n").find(l => l.includes(id) && (l.includes("INVARIANT") || l.includes("NO TEST"))) || "")
      const after = (id) => {
        const ls = eb.split("\n")
        const i = ls.findIndex(l => l.includes(id) && l.includes("NO TEST"))
        return i === -1 ? "" : ls.slice(i + 1, i + 4).join(" ")
      }
      const cases = [
        ["R1 — a guard outside the contract is accepted as an INVARIANT",
          () => line("GUARD-01-R1").includes("INVARIANT") && line("GUARD-01-R1").includes("check-tree.test.ts")],
        ["R2 — a citation naming a file that does not exist is refused, and says so",
          () => line("GUARD-01-R2").includes("NO TEST") && after("GUARD-01-R2").includes("no such file")],
        ["R3 — a citation naming a file the story DECLARES is refused: it could have used a marker",
          () => line("GUARD-01-R3").includes("NO TEST") && after("GUARD-01-R3").includes("covers marker")],
        ["R4 — a citation naming something that is not a test file is refused",
          () => line("GUARD-01-R4").includes("NO TEST") && after("GUARD-01-R4").includes("not a test file")],
        ["R5 — a citation carrying a LINE RANGE resolves to the file, and is accepted",
          () => line("GUARD-01-R5").includes("INVARIANT") && line("GUARD-01-R5").includes("check-tree.test.ts")],
        ["R6 — a line range glued onto a DECLARED file does not buy an exemption from R3",
          () => line("GUARD-01-R6").includes("NO TEST") && after("GUARD-01-R6").includes("covers marker")],
      ]
      for (const [label, ok] of cases) {
        if (ok()) passes.push(`trace Enforced by: ${label}`)
        else failures.push(`trace Enforced by: ${label}\n      ─ output ─\n${eb.split("\n").filter(l => l.includes("GUARD-01-R") || l.includes("Enforced by")).map(l => "      " + l).join("\n")}`)
      }
    }

    if (advisory.includes("src/lib/other.test.ts")) {
      failures.push('trace advisory reported src/lib/other.test.ts, which depends on nothing UI-X declares\n' +
        '      It imports "./vendor/package.json" and UI-X declares "package.json". A one-segment\n' +
        '      stem must never match a slashed import tail — that guard is what keeps an advisory\n' +
        '      from listing half the tree, and an advisory nobody reads protects nobody.')
    } else {
      passes.push("trace advisory stays quiet on package.json — a one-segment stem matches no slashed import tail")
    }
  }

  // ── receipt show: the iteration count ss-learn eats was short by exactly one, always ────
  //
  // It counted only FAILED receipts, so a story reviewed once and passed read as ZERO iterations
  // — it took one — and the field run's INF-12, which failed a first review and passed a second, read as 1
  // against a real 2. A run where every story reads as zero iterations looks like nothing was
  // ever sent back, which is the inverse of the signal the number exists to carry.
  {
    const statePath = path.join(proj, '.sisaas', 'state.json')
    const st = JSON.parse(fs.readFileSync(statePath, 'utf8'))
    const receipt = (story, status, at) => ({
      story, status, sealed_at: at, sealed_by: 'smoke', base_sha: '0'.repeat(40),
      files: {}, sampled: [{ claim: 'x', settled_by: 'smoke' }],
      ...(status === 'approved' ? {} : { reason: 'smoke fixture' }),
    })
    st.receipts = [
      receipt('ONCE-01', 'approved', '2026-09-11T01:00:00.000Z'),
      receipt('TWICE-02', 'failed', '2026-09-11T01:00:00.000Z'),
      receipt('TWICE-02', 'approved', '2026-09-11T02:00:00.000Z'),
      receipt('STUCK-03', 'inconclusive', '2026-09-11T01:00:00.000Z'),
      receipt('STUCK-03', 'approved', '2026-09-11T02:00:00.000Z'),
    ]
    fs.writeFileSync(statePath, JSON.stringify(st, null, 2))

    const iters = (story) => {
      const out = run(['receipt', 'show', '--story', story], proj).out
      const m = out.match(/(\d+) review iteration/)
      return m ? Number(m[1]) : -1
    }
    check('receipt show — a story passed on the first review counts as ONE iteration, not zero', {
      args: ['receipt', 'show', '--story', 'ONCE-01'], cwd: proj, wantCode: 0,
      mustContain: ['1 review iteration'], mustNotContain: ['0 review iteration'],
    })
    const two = iters('TWICE-02')
    if (two === 2) passes.push('receipt show — failed-then-approved counts as TWO, which is what ss-learn must read')
    else failures.push(`receipt show reported ${two} iterations for a failed-then-approved story\n` +
      '      The approved receipt IS the final, successful iteration. Counting only failures\n' +
      '      makes every clean story read as zero and every retried one read as one short.')
    const stuck = iters('STUCK-03')
    if (stuck === 1) passes.push('receipt show — an inconclusive attempt stays OUT of the count')
    else failures.push(`receipt show counted an inconclusive receipt (reported ${stuck}, wanted 1)\n` +
      '      That exclusion is doctrine, not arithmetic: the review could not run, so nothing\n' +
      '      was attempted — the same reason `seal` prints when it writes one.')
  }

  // ── receipt seal: an approved receipt has to answer what it leaves running ──────────────
  //
  // MEASURED, and it is why this field exists at all: a field-run story deleted `MOCK_CASE` and
  // left `MOCK_USER` alive — the next declaration in the same file. That story SAW it; its
  // own comment reasons about why a written-once value rendered as a live figure is
  // dangerous. It could not touch it, because the file was not in its contract and the
  // scope guard refused, correctly. It had NOWHERE TO WRITE IT DOWN.
  //
  // The fabricated identity — a name and an email belonging to nobody — then shipped to
  // every signed-in screen for weeks, and was found by the founder opening the product and
  // reading someone else's name in their own profile.
  //
  // The knowledge existed and the form did not. Both directions are checked here: silence
  // is refused, and `nothing` is accepted, because a story that genuinely leaves nothing
  // must be able to say so in one word rather than invent a debt.
  {
    const sealArgs = (extra) => [
      'receipt', 'seal', '--story', 'LB-01', '--status', 'approved',
      '--sampled', 'a claim :: a command :: a result',
      '--sampled', 'another claim :: another command :: another result',
      ...extra,
    ]

    // El ORDEN, que es lo que esta validación tuvo mal y se midió: las refusals
    // estructurales hablan PRIMERO. Cuando `--leaves-behind` se validaba arriba de todo,
    // CUATRO checks de este mismo archivo dejaron de poder llegar a su propia aserción —
    // el sello refusaba por el flag antes de mirar los archivos, así que el problema real
    // quedaba escondido detrás del recordatorio.
    const structuralFirst = run(sealArgs([]), proj)
    if (structuralFirst.code !== 0 && !structuralFirst.out.includes('--leaves-behind is required')) {
      passes.push('receipt seal — una refusal estructural habla primero; --leaves-behind no se le adelanta')
    } else {
      failures.push('receipt seal reportó --leaves-behind antes que el problema estructural\n' +
        '      Un guard que se adelanta a uno más específico esconde el problema real.\n' +
        `      ─ salida ─\n${structuralFirst.out.split('\n').slice(0, 10).map(l => '      ' + l).join('\n')}`)
    }

    // Y el discriminante: con el flag puesto, ESA refusal no aparece. Sin esta mitad, un
    // `seal` que refusara siempre —por cualquier motivo— pasaría igual y se leería como
    // el guard funcionando.
    const withFlag = run(sealArgs(['--leaves-behind', 'nothing']), proj)
    if (!withFlag.out.includes('--leaves-behind is required')) {
      passes.push('receipt seal — pasar --leaves-behind levanta ESA refusal (no es un seal que refuse siempre)')
    } else {
      failures.push('receipt seal siguió pidiendo --leaves-behind después de recibirlo\n' +
        '      Un guard que refusa con el flag puesto no es un guard: es un seal roto.')
    }

    // LO QUE ESTE ARCHIVO NO PRUEBA, dicho en vez de fingido: que un sello que pasa TODAS
    // las comprobaciones estructurales sea refusado sin el flag. Este smoke no tiene una
    // fixture de sello exitoso — cada bloque de `receipt seal` existe para probar una
    // rechazo distinto— y fabricar una sólo para esto sería inventar un proyecto que no
    // se parece a ninguno. La exigencia en sí se cubre en el árbol real: cada recibo
    // sellado desde hoy lleva el campo, y `receipt verify` lo lee.
  }

  // ── receipt verify: ownership transfers by HASH MATCH, never by seal timestamp ──────────
  //
  // Two approved receipts claim one shared file. The one sealed LATER records a hash that no
  // longer matches; the one sealed EARLIER records the hash that is on disk right now. That is
  // not a contrived ordering: a receipt sealed RETROACTIVELY for a story that closed without one
  // carries a reconstructed timestamp, and the field run produced exactly this pair — AGT-09 sealed after
  // AGT-11 for content that predates it.
  //
  // Under the old "latest sealed wins" rule the stale receipt owned the file and reported it
  // `modified after approval`, against bytes another approved review covers exactly. The fix and
  // this case were found the same way: two verifiers, one tree, two different answers — the CLI
  // said six broken, `template/.sisaas/scripts/verify-receipts.js` said nine, and each list held
  // stories the other cleared. A leader acting on the wrong one re-reviews work nobody changed.
  {
    const sha = (s) => require('crypto').createHash('sha256').update(Buffer.from(s.replace(/\r\n/g, '\n'), 'utf-8')).digest('hex')
    fs.mkdirSync(path.join(proj, 'src'), { recursive: true })
    fs.writeFileSync(path.join(proj, 'src', 'shared.ts'), 'export const shared = 2\n')

    const statePath = path.join(proj, '.sisaas', 'state.json')
    const st = JSON.parse(fs.readFileSync(statePath, 'utf8'))
    st.receipts = [
      { story: 'OLD-01', status: 'approved', sealed_at: '2026-09-11T00:00:00.000Z', sealed_by: 'smoke',
        base_sha: '0'.repeat(40), files: { 'src/shared.ts': sha('export const shared = 1\n') },
        sampled: [{ claim: 'sealed when the file said 1', settled_by: 'smoke fixture' }] },
      { story: 'NEW-02', status: 'approved', sealed_at: '2026-09-10T00:00:00.000Z', sealed_by: 'smoke',
        base_sha: '1'.repeat(40), files: { 'src/shared.ts': sha('export const shared = 2\n') },
        sampled: [{ claim: 'sealed when the file said 2', settled_by: 'smoke fixture' }] },
    ]
    fs.writeFileSync(statePath, JSON.stringify(st, null, 2))

    const { code, out } = run(['receipt', 'verify'], proj)
    const line = (id) => out.split('\n').find(l => l.includes(id)) || ''
    if (line('OLD-01').includes('✗') || out.includes('modified after approval')) {
      failures.push('receipt verify reported the stale receipt broken over a file another approved receipt matches\n' +
        '      OLD-01 sealed LATER with an old hash; NEW-02 sealed EARLIER with the hash on disk.\n' +
        '      Ownership must follow the hash that is actually there — "somebody reviewed these\n' +
        '      bytes" is the only question this command asks, and a clock cannot answer it.\n' +
        `      ─ output ─\n${out.split('\n').slice(0, 14).map(l => '      ' + l).join('\n')}`)
    } else if (!out.includes('ownership transferred') || !out.includes('src/shared.ts → NEW-02')) {
      failures.push('receipt verify cleared the stale receipt SILENTLY — it must name the transfer\n' +
        '      An invisible transfer is how "verified" stops meaning anything: the reader cannot\n' +
        '      tell a file that moved owner from a file nobody is policing.\n' +
        `      ─ output ─\n${out.split('\n').slice(0, 14).map(l => '      ' + l).join('\n')}`)
    } else if (code !== 0) {
      failures.push(`receipt verify exited ${code} with nothing broken`)
    } else {
      passes.push('receipt verify — ownership follows the hash on disk, not the seal timestamp, and the transfer is named')
    }

    // The other direction, and it is the half that makes the case above mean something: when NO
    // receipt matches the bytes, nobody reviewed them and every claimant is genuinely broken.
    // Transfer requires a successor — it is not a general amnesty for change.
    fs.writeFileSync(path.join(proj, 'src', 'shared.ts'), 'export const shared = 3\n')
    const unsigned = run(['receipt', 'verify'], proj)
    const brokenLines = unsigned.out.split('\n').filter(l => l.includes('modified after approval'))
    if (unsigned.code === 0 || brokenLines.length !== 2) {
      failures.push('receipt verify did not report an UNSIGNED file against both claimants\n' +
        '      With the file at a third value, neither receipt matches, so both OLD-01 and NEW-02\n' +
        '      are broken. The number of receipts one unsigned file invalidates is exactly how\n' +
        '      much approved review it silently undid — reporting it once hides the other claim.\n' +
        `      ─ output ─\n${unsigned.out.split('\n').slice(0, 14).map(l => '      ' + l).join('\n')}`)
    } else {
      passes.push('receipt verify — a file no receipt matches is reported against EVERY claimant, not just one')
    }
  }

  // ── receipt seal — R1/R3 (INF-25): a declared+modified file that `changedFiles()` misses
  // must reject the seal by name; a declared file that was simply never touched must stay quiet.
  //
  // INF-23's receipt sealed 1 of its 2 declared files, silently, because `changedFiles()` unions
  // two separate git reads taken moments apart (a committed-diff read, then a working-tree-status
  // read) and a commit landing between them can leave a genuinely modified file invisible to
  // both: too early for the first read, already clean for the second by the time of the last.
  //
  // That exact timing race cannot be reproduced deterministically from outside the process — it
  // needs a second commit landing in the width of two subprocess calls. But `changedFiles()` has
  // a SECOND, deterministic way to miss a file with the identical externally-visible symptom: its
  // tracked half is `git diff --name-only base...HEAD` (triple-dot), which walks from
  // merge-base(base,HEAD) forward, not from `base` itself. When `base` is not an ancestor of HEAD
  // (an explicit `--base` on a divergent branch — exactly what a shared, concurrently-committing
  // tree produces), a file that differs between `base` and HEAD but is UNCHANGED between
  // merge-base and HEAD is invisible to the diff and clean in the working tree — never seen by
  // either read, while still genuinely differing from `--base`. That is what this fixture builds.
  {
    const g = (args) => execFileSync('git', args, { cwd: proj, encoding: 'utf8' }).trim()
    const writeFile = (rel, content) => {
      const full = path.join(proj, rel)
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, content)
    }
    const commit = (msg) => { g(['add', '-A']); g(['-c', 'user.name=smoke', '-c', 'user.email=smoke@example.com', 'commit', '-m', msg]) }
    const sampledArgs = [
      '--sampled', 'the fixture declares two files :: cat specs/SMOKE-01/design.md :: two `- ` bullets',
      '--sampled', 'the seal output is read, not assumed :: cat the run() output :: matched the assertion',
    ]

    // ROOT: both declared files exist, contract is in place.
    writeFile('specs/SMOKE-01/design.md', '## Files to CREATE\n\n- `src/smokeA.ts`\n- `src/smokeB.ts`\n')
    writeFile('src/smokeA.ts', 'orig-a\n')
    writeFile('src/smokeB.ts', 'orig-b\n')
    commit('smoke: root — both declared files present')
    const root = g(['rev-parse', 'HEAD'])

    // BASE: a sibling commit where A changes. This becomes --base. B is untouched here.
    writeFile('src/smokeA.ts', 'base-a\n')
    commit('smoke: base moves A only')
    const base = g(['rev-parse', 'HEAD'])

    // STORY: branches from ROOT, not from BASE — so BASE is not an ancestor of this tip.
    // B changes here; A is left exactly as it was at ROOT ("orig-a"), which still differs
    // from BASE's "base-a".
    g(['checkout', '-b', 'smoke-story', root])
    writeFile('src/smokeB.ts', 'story-b\n')
    commit('smoke: story moves B only — A is untouched since root, not since base')

    const sealArgs = ['receipt', 'seal', '--story', 'SMOKE-01', '--base', base, '--status', 'approved', ...sampledArgs]
    const sealMissing = run(sealArgs, proj)

    if (sealMissing.code === 0) {
      failures.push('receipt seal — sealed with exit 0 over a declared file changedFiles() missed\n' +
        '      src/smokeA.ts differs between --base ("base-a") and the current tree ("orig-a"),\n' +
        '      but `git diff base...HEAD` never reports it: base is not an ancestor of HEAD here,\n' +
        '      so the diff walks from merge-base(base,HEAD) — the root commit, where A already\n' +
        '      reads "orig-a" on both ends. This is INF-23\'s race, reproduced deterministically.\n' +
        `      ─ output ─\n${sealMissing.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else if (!sealMissing.out.includes('src/smokeA.ts')) {
      failures.push('receipt seal rejected but never named src/smokeA.ts — the file that fell through\n' +
        `      ─ output ─\n${sealMissing.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else if (/retry/i.test(sealMissing.out)) {
      // INF-27-R1: this is the merge-base door, not the race — `base` is NOT an ancestor of
      // this branch's tip (it comes from a sibling commit off the same root). Retrying the exact
      // same command resolves the exact same merge-base and fails identically forever. Saying
      // "retry" here is the instruction that cannot be obeyed: INF-25 built this fixture and
      // labelled it a race; it is door (2) from INF-27's spec, mislabelled.
      failures.push('receipt seal — INF-27-R1: --base is not an ancestor of HEAD, but the message still says "retry"\n' +
        '      Retrying re-resolves the identical --base to the identical merge-base and fails the\n' +
        '      same way forever. The message must say the base is not an ancestor and propose\n' +
        '      --base or --head — never that retrying fixes it.\n' +
        `      ─ output ─\n${sealMissing.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else if (!/ancestor/i.test(sealMissing.out)) {
      failures.push('receipt seal — INF-27-R1: rejected but never said --base is not an ancestor of HEAD\n' +
        `      ─ output ─\n${sealMissing.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else if (!/--base/.test(sealMissing.out) || !/--head/.test(sealMissing.out)) {
      failures.push('receipt seal — INF-27-R1: rejected the non-ancestor base but never proposed --base or --head\n' +
        `      ─ output ─\n${sealMissing.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else {
      passes.push('receipt seal — INF-27-R1: a non-ancestor --base is named as such, with --base/--head proposed, and never told to retry')
    }

    // No receipt should have been written by the rejected attempt.
    const stAfterReject = JSON.parse(fs.readFileSync(path.join(proj, '.sisaas', 'state.json'), 'utf8'))
    if (readReceipts(proj, stAfterReject.receipts).some(r => r.story === 'SMOKE-01')) {
      failures.push('receipt seal wrote a receipt for SMOKE-01 even though it rejected the seal\n' +
        '      A rejected seal must not become a sealed receipt — that would silently launder\n' +
        '      the exact defect this check exists to catch.')
    } else {
      passes.push('receipt seal — a rejected R1 seal writes no receipt at all')
    }

    // R3, the direction that keeps R1 bearable: a SECOND declared file that was genuinely never
    // touched must not block the seal, and must not appear in the output at all.
    writeFile('specs/SMOKE-02/design.md', '## Files to CREATE\n\n- `src/smokeC.ts`\n- `src/smokeD.ts`\n')
    writeFile('src/smokeC.ts', 'orig-c\n')
    writeFile('src/smokeD.ts', 'orig-d\n')
    commit('smoke: SMOKE-02 root — two declared files, neither touched yet')
    const base2 = g(['rev-parse', 'HEAD'])
    writeFile('src/smokeC.ts', 'touched-c\n')
    commit('smoke: SMOKE-02 — only C moves; D is declared and never touched')

    // Este es el único sello de este archivo que DEBE tener éxito, así que es el que
    // prueba de verdad la exigencia de `--leaves-behind`: acá todas las comprobaciones
    // estructurales pasan, y lo único que puede detenerlo es el campo.
    const sealWithoutAnswer = run(['receipt', 'seal', '--story', 'SMOKE-02', '--base', base2, '--status', 'approved', ...sampledArgs], proj)
    if (sealWithoutAnswer.code !== 0 && sealWithoutAnswer.out.includes('--leaves-behind is required')) {
      passes.push('receipt seal — un sello que pasa TODO lo demás igual se detiene sin decir qué deja andando')
    } else {
      failures.push('receipt seal aprobó sin responder qué deja andando\n' +
        '      Es el agujero por el que MOCK_USER llegó a produccion: la historia que borró\n' +
        '      MOCK_CASE lo vio en la línea de al lado, no podía tocarlo, y no tenía dónde\n' +
        '      anotarlo.\n' +
        `      ─ salida ─\n${sealWithoutAnswer.out.split('\n').slice(0, 10).map(l => '      ' + l).join('\n')}`)
    }

    const sealQuiet = run(['receipt', 'seal', '--story', 'SMOKE-02', '--base', base2, '--status', 'approved',
      '--leaves-behind', 'nothing', ...sampledArgs], proj)
    if (sealQuiet.code !== 0) {
      failures.push('receipt seal — R3: rejected a seal where the untouched declared file was simply never modified\n' +
        '      Declaring a file never obliges touching it — this is the direction that keeps R1\n' +
        '      from becoming unbearable, and it regressed.\n' +
        `      ─ output ─\n${sealQuiet.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else if (sealQuiet.out.includes('src/smokeD.ts')) {
      failures.push('receipt seal — R3: mentioned the untouched declared file src/smokeD.ts at all\n' +
        '      A file that was declared and never modified must seal without a word about it.\n' +
        `      ─ output ─\n${sealQuiet.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else if (!sealQuiet.out.includes('src/smokeC.ts') && !/1 of 1|1 file\(s\) sealed/.test(sealQuiet.out)) {
      failures.push('receipt seal — R3: the one truly-changed file does not look sealed\n' +
        `      ─ output ─\n${sealQuiet.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else {
      passes.push('receipt seal — R3: a declared-but-untouched file seals quietly, no complaint, no mention')
    }
  }

  // ── receipt seal — INF-27: two more doors give the identical "missed" symptom as INF-25's
  // race, and for both of them "retrying is the fix" is false — retrying replays the same git
  // reads against the same commits and fails the same way forever. INF-25 only falsified R1
  // (the merge-base door, reused above as SMOKE-01) and R3 (the untouched-file door, SMOKE-02);
  // the rename door was never built, which is exactly why the gap survived to review.
  {
    const g = (args) => execFileSync('git', args, { cwd: proj, encoding: 'utf8' }).trim()
    const writeFile = (rel, content) => {
      const full = path.join(proj, rel)
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, content)
    }
    const commit = (msg) => { g(['add', '-A']); g(['-c', 'user.name=smoke', '-c', 'user.email=smoke@example.com', 'commit', '-m', msg]) }
    const sampledArgs = [
      '--sampled', 'the fixture declares two files :: cat design.md :: two `- ` bullets',
      '--sampled', 'the seal output is read, not assumed :: cat the run() output :: matched the assertion',
    ]

    // ── INF-27-R2: a declared file RENAMED between --base and now. Content is untouched, only
    // the path moved — one linear commit, single-threaded, --base a direct ancestor. `git diff`
    // reports a rename as the NEW path appearing, not the old path changing, so the contract's
    // old path never shows up as "changed" at all. This is the door the reviewer built and the
    // spec says nobody had built before: falsify it first, because it is the one most likely to
    // still be missing.
    writeFile('specs/SMOKE-03/design.md', '## Files to CREATE\n\n- `src/smokeE.ts`\n- `src/smokeF.ts`\n')
    writeFile('src/smokeE.ts', 'orig-e\nsecond line so the rename similarity is unambiguous\n')
    writeFile('src/smokeF.ts', 'orig-f\n')
    commit('smoke: SMOKE-03 root — two declared files, linear history from here on')
    const base3 = g(['rev-parse', 'HEAD'])

    g(['mv', 'src/smokeE.ts', 'src/smokeE2.ts'])
    writeFile('src/smokeF.ts', 'touched-f\n')
    commit('smoke: SMOKE-03 — E renamed (content intact), F genuinely modified — one commit, linear')

    const sealRenamed = run(['receipt', 'seal', '--story', 'SMOKE-03', '--base', base3, '--status', 'approved', ...sampledArgs], proj)

    if (sealRenamed.code === 0) {
      failures.push('receipt seal — INF-27-R2: sealed with exit 0 over a declared file that was renamed away\n' +
        '      src/smokeE.ts (the declared path) no longer exists — it was renamed to src/smokeE2.ts\n' +
        '      with content unchanged — so it can never be hashed and sealed under the name the\n' +
        '      contract declares.\n' +
        `      ─ output ─\n${sealRenamed.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else if (!sealRenamed.out.includes('src/smokeE.ts') || !sealRenamed.out.includes('src/smokeE2.ts')) {
      failures.push('receipt seal — INF-27-R2: rejected but did not name BOTH the old and new path of the rename\n' +
        `      ─ output ─\n${sealRenamed.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else if (/retry/i.test(sealRenamed.out)) {
      failures.push('receipt seal — INF-27-R2: named the rename but still said retrying is the fix\n' +
        '      The rename is already committed to history — retrying the identical command replays\n' +
        '      the identical rename and fails the identical way, forever. The message has to say the\n' +
        '      contract and the file need to agree on a name, not "try again".\n' +
        `      ─ output ─\n${sealRenamed.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else if (!/rename/i.test(sealRenamed.out)) {
      failures.push('receipt seal — INF-27-R2: rejected the renamed file without ever calling it a rename\n' +
        `      ─ output ─\n${sealRenamed.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else {
      passes.push('receipt seal — INF-27-R2: a declared file that was RENAMED (content intact) is named by old and new path, told to reconcile the contract, and never told to retry')
    }

    // ── INF-27-R3: the direction that keeps the R1/R2 fix from destroying the ONE message that
    // is actually true. `base` IS an ancestor, there is NO rename, and the declared file's real
    // content still differs from `base` without showing up in `changedFiles()` — the genuine
    // race INF-25 built this check for. The real race needs a second commit landing in the width
    // of two git calls, which cannot be forced deterministically from outside the process — but
    // `git update-index --assume-unchanged` reproduces the identical externally-visible symptom
    // without any concurrency: git stops comparing the file's working-tree content against the
    // index, so a local edit differs from `base` while both the tracked diff (nothing committed
    // changed it) and the working-tree status (assumed unchanged) stay silent about it. Same
    // shape as the timing race — a real one would look no different from the outside — reached
    // deterministically instead of by chance.
    writeFile('specs/SMOKE-04/design.md', '## Files to CREATE\n\n- `src/smokeG.ts`\n- `src/smokeH.ts`\n')
    writeFile('src/smokeG.ts', 'orig-g\n')
    writeFile('src/smokeH.ts', 'orig-h\n')
    commit('smoke: SMOKE-04 root — two declared files')
    const base4 = g(['rev-parse', 'HEAD'])

    g(['update-index', '--assume-unchanged', 'src/smokeG.ts'])
    writeFile('src/smokeG.ts', 'sneaky-g — differs from base, invisible to diff AND status\n')
    writeFile('src/smokeH.ts', 'touched-h\n')
    g(['add', 'src/smokeH.ts'])
    g(['-c', 'user.name=smoke', '-c', 'user.email=smoke@example.com', 'commit', '-m', 'smoke: SMOKE-04 — only H committed; G silently diverges under assume-unchanged'])

    let sealRaced
    try {
      sealRaced = run(['receipt', 'seal', '--story', 'SMOKE-04', '--base', base4, '--status', 'approved', ...sampledArgs], proj)
    } finally {
      g(['update-index', '--no-assume-unchanged', 'src/smokeG.ts'])
    }

    if (sealRaced.code === 0) {
      failures.push('receipt seal — INF-27-R3: sealed with exit 0 over a declared file the race check exists to catch\n' +
        `      ─ output ─\n${sealRaced.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else if (!sealRaced.out.includes('src/smokeG.ts')) {
      failures.push('receipt seal — INF-27-R3: rejected but never named src/smokeG.ts\n' +
        `      ─ output ─\n${sealRaced.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else if (!/retry/i.test(sealRaced.out)) {
      // This is the direction R1/R2's fix can break: base IS an ancestor and there is NO
      // rename, so this is the one case where "retrying is the fix" is actually true. Losing
      // this message trades one wrong answer for another.
      failures.push('receipt seal — INF-27-R3: base is an ancestor, there is no rename, yet the race message (with "retry") is gone\n' +
        '      This is the one door where retrying genuinely is the fix — the R1/R2 discrimination\n' +
        '      must not swallow it.\n' +
        `      ─ output ─\n${sealRaced.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else if (/rename|ancestor/i.test(sealRaced.out)) {
      failures.push('receipt seal — INF-27-R3: the pure race case mentions rename or ancestor language that does not apply to it\n' +
        `      ─ output ─\n${sealRaced.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else {
      passes.push('receipt seal — INF-27-R3: base ancestor, no rename — the race message survives intact, retry named as the fix')
    }
  }

  // ── receipt seal — INF-28: a fourth door, found by ATTACK against INF-27's own three. A
  // declared file that is DELETED, or renamed with content rewritten past git's default rename
  // threshold (reported as D+A, not R), makes it all the way into `own` — `changedFiles()`'s
  // `git diff --name-only` reports a deleted path exactly like any other changed one, contract ∩
  // changed puts it in `own`, and the OLD hashing loop (`if (h) files[rel] = h`) silently drops it
  // because `hashFile` of a gone path returns null. Exit 0, zero mention — not even the "N of M
  // declared" line, because `own.length === changed.length` when nothing else in the diff is
  // undeclared. That silence is the part the spec calls the gravest: not just no rejection, no
  // trace that there was ever anything to look at.
  {
    const g = (args) => execFileSync('git', args, { cwd: proj, encoding: 'utf8' }).trim()
    const writeFile = (rel, content) => {
      const full = path.join(proj, rel)
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, content)
    }
    const commit = (msg) => { g(['add', '-A']); g(['-c', 'user.name=smoke', '-c', 'user.email=smoke@example.com', 'commit', '-m', msg]) }
    const sampledArgs = [
      '--sampled', 'the fixture declares two files :: cat design.md :: two `- ` bullets',
      '--sampled', 'the seal output is read, not assumed :: cat the run() output :: matched the assertion',
    ]

    // ── INF-28-R1: a declared path DELETED, the other declared path genuinely modified. Linear
    // history, base a direct ancestor — no non-ancestor door, no race, nothing but a deletion.
    writeFile('specs/SMOKE-05/design.md', '## Files to CREATE\n\n- `src/smokeI.ts`\n- `src/smokeJ.ts`\n')
    writeFile('src/smokeI.ts', 'orig-i\n')
    writeFile('src/smokeJ.ts', 'orig-j\n')
    commit('smoke: SMOKE-05 root — two declared files, linear history')
    const base5 = g(['rev-parse', 'HEAD'])

    fs.rmSync(path.join(proj, 'src', 'smokeI.ts'))
    writeFile('src/smokeJ.ts', 'touched-j\n')
    commit('smoke: SMOKE-05 — I deleted, J genuinely modified')

    const sealDeleted = run(['receipt', 'seal', '--story', 'SMOKE-05', '--base', base5, '--status', 'approved', ...sampledArgs], proj)

    if (sealDeleted.code === 0) {
      failures.push('receipt seal — INF-28-R1: sealed with exit 0 and zero mention over a declared file that was DELETED\n' +
        '      src/smokeI.ts is declared and no longer exists; the old loop drops it silently because\n' +
        '      hashFile() of a gone path returns null and `if (h)` skips it without a word.\n' +
        `      ─ output ─\n${sealDeleted.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else if (!sealDeleted.out.includes('src/smokeI.ts')) {
      failures.push('receipt seal — INF-28-R1: rejected but never named src/smokeI.ts, the deleted declared file\n' +
        `      ─ output ─\n${sealDeleted.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else if (/retry/i.test(sealDeleted.out)) {
      failures.push('receipt seal — INF-28-R1: named the deletion but still said retrying is the fix\n' +
        '      A deleted declared file will read identically deleted on every retry — the message\n' +
        '      has to say the contract and the tree need to agree, never "try again".\n' +
        `      ─ output ─\n${sealDeleted.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else if (!/agree/i.test(sealDeleted.out)) {
      failures.push('receipt seal — INF-28-R1: rejected the deletion without saying the contract and the tree need to agree\n' +
        `      ─ output ─\n${sealDeleted.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else if (!/\d+ of \d+ declared file/i.test(sealDeleted.out)) {
      failures.push('receipt seal — INF-28-R3: no "N of M declared file(s)" summary line for the deletion door\n' +
        '      This is the gravest part per the spec: not just no rejection, no trace at all that\n' +
        '      there was ever a declared file to look at.\n' +
        `      ─ output ─\n${sealDeleted.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
    } else {
      passes.push('receipt seal — INF-28-R1/R3: a DELETED declared file is named, told to agree (not retry), and the "N of M declared" summary line fires')
    }

    const stAfterDel = JSON.parse(fs.readFileSync(path.join(proj, '.sisaas', 'state.json'), 'utf8'))
    if (readReceipts(proj, stAfterDel.receipts).some(r => r.story === 'SMOKE-05')) {
      failures.push('receipt seal wrote a receipt for SMOKE-05 even though it rejected the seal over a deletion')
    } else {
      passes.push('receipt seal — a rejected INF-28-R1 seal writes no receipt at all')
    }

    // ── INF-28-R2: a declared path renamed with content rewritten enough that git's DEFAULT
    // rename detector (50% similarity) reports it as D+A, not R — the exact door INF-27's rename
    // fixture (SMOKE-03) does not cover, because SMOKE-03's rename is content-identical and git
    // detects that one by default. This fixture keeps ~37% of the original lines (below the 50%
    // default) but enough that a much lower similarity floor (-M1%) still pairs it — verified
    // against this git first: `git diff --name-status -M <base>` on this exact fixture reports
    // `D src/smokeK.ts` / `A src/smokeK2.ts`, never `R`.
    const keptLines = Array.from({ length: 15 }, (_, i) => `original line ${i} filler content baseline`)
    const rewrittenLines = Array.from({ length: 25 }, (_, i) => `TOTALLY DIFFERENT rewritten line ${i} nothing shared`)
    writeFile('specs/SMOKE-06/design.md', '## Files to CREATE\n\n- `src/smokeK.ts`\n- `src/smokeL.ts`\n')
    writeFile('src/smokeK.ts', keptLines.join('\n') + '\n')
    writeFile('src/smokeL.ts', 'orig-l\n')
    commit('smoke: SMOKE-06 root — two declared files, one about to be renamed with a partial rewrite')
    const base6 = g(['rev-parse', 'HEAD'])

    g(['mv', 'src/smokeK.ts', 'src/smokeK2.ts'])
    writeFile('src/smokeK2.ts', keptLines.join('\n') + '\n' + rewrittenLines.join('\n') + '\n')
    writeFile('src/smokeL.ts', 'touched-l\n')
    commit('smoke: SMOKE-06 — K renamed + rewritten past the default similarity threshold, L genuinely modified')

    // Verify the premise first, exactly as the spec insists: does THIS git really report D+A
    // under the default -M here, and not R? If it reports R, this fixture is not exercising
    // what its name says and the assertions below would be meaningless.
    const defaultRenameStatus = g(['diff', '--name-status', '-M', base6])
    if (/^R\d*\t/.test(defaultRenameStatus.split('\n').find(l => l.includes('smokeK')) || '')) {
      failures.push('receipt seal — INF-28-R2 fixture premise FAILED: this git reports the K rename as R under default -M, not D+A\n' +
        '      The fixture does not exercise what its name says. Per the spec: say this, do not\n' +
        '      adjust the fixture until it happens to pass.\n' +
        `      git diff --name-status -M output:\n${defaultRenameStatus.split('\n').map(l => '      ' + l).join('\n')}`)
    } else {
      passes.push('receipt seal — INF-28-R2 fixture premise verified: default -M reports the partial rewrite as D+A, not R')

      const sealRewritten = run(['receipt', 'seal', '--story', 'SMOKE-06', '--base', base6, '--status', 'approved', ...sampledArgs], proj)

      if (sealRewritten.code === 0) {
        failures.push('receipt seal — INF-28-R2: sealed with exit 0 over a declared file renamed+rewritten past the default similarity threshold\n' +
          `      ─ output ─\n${sealRewritten.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
      } else if (!sealRewritten.out.includes('src/smokeK.ts') || !sealRewritten.out.includes('src/smokeK2.ts')) {
        failures.push('receipt seal — INF-28-R2: rejected but did not name BOTH the old declared path and the new candidate path\n' +
          `      ─ output ─\n${sealRewritten.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
      } else if (!/50%|similarity/i.test(sealRewritten.out) || !/content/i.test(sealRewritten.out)) {
        failures.push('receipt seal — INF-28-R2: did not say git does not recognise this as a rename because the content changed too much\n' +
          `      ─ output ─\n${sealRewritten.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
      } else if (/retry/i.test(sealRewritten.out)) {
        failures.push('receipt seal — INF-28-R2: named the rewrite-rename but still said retrying is the fix\n' +
          `      ─ output ─\n${sealRewritten.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
      } else if (!/\d+ of \d+ declared file/i.test(sealRewritten.out)) {
        failures.push('receipt seal — INF-28-R3: no "N of M declared file(s)" summary line for the rewrite-rename door\n' +
          `      ─ output ─\n${sealRewritten.out.split('\n').slice(0, 16).map(l => '      ' + l).join('\n')}`)
      } else {
        passes.push('receipt seal — INF-28-R2/R3: a declared file renamed past the default similarity threshold is named old+new, told git does not recognise it as a rename because the content changed too much, never told to retry, and the "N of M declared" summary line fires')
      }

      const stAfterRew = JSON.parse(fs.readFileSync(path.join(proj, '.sisaas', 'state.json'), 'utf8'))
      if (readReceipts(proj, stAfterRew.receipts).some(r => r.story === 'SMOKE-06')) {
        failures.push('receipt seal wrote a receipt for SMOKE-06 even though it rejected the seal over the rewrite-rename')
      } else {
        passes.push('receipt seal — a rejected INF-28-R2 seal writes no receipt at all')
      }
    }
  }

  // ── INF-29: the gates a PROJECT runs, against the gates the harness declares ────────────────
  //
  // R5 in one sentence: a detector that reports zero over an already-correct project proves
  // nothing. So this runs the positive control FIRST — a freshly created project must come back
  // clean, because `copy-template.js` ships all fourteen and the template workflow names all
  // fourteen — and only then breaks it in each of the two ways a real project was measured broken
  // on 2026-09-15:
  //
  //   the field run            the check file was ON DISK and its workflow never named it (13 of 14)
  //   the dogfood project nine checks were never shipped there at all (5 of 14), and its workflow
  //                   named exactly the five it had — self-consistent, and nine gates short
  //
  // Reporting only the first kind would have called cloud-v2 clean while it ran five gates out of
  // fourteen: the vacuous pass this story exists to close, reproduced inside the fix for it.
  {
    const wfPath = path.join(proj, '.github', 'workflows', 'sisaas-gates.yml')
    const gatePath = path.join(proj, '.sisaas', 'scripts', 'check-open-findings.js')
    if (!fs.existsSync(wfPath)) {
      failures.push('INF-29 — `init` produced no .github/workflows/sisaas-gates.yml, so a project is born with no gates at all')
    } else if (!fs.existsSync(gatePath)) {
      failures.push('INF-29 — `init` shipped no .sisaas/scripts/check-open-findings.js, so the fixture below cannot mean anything')
    } else {
      const wfOriginal = fs.readFileSync(wfPath, 'utf8')
      const gateOriginal = fs.readFileSync(gatePath)

      check('story gates — a project fresh from the template runs every declared gate (R5 positive control)', {
        args: ['story', 'gates'], cwd: proj, wantCode: 0,
        mustContain: [`All ${PROJECT_GATE_COUNT} project gate(s)`],
        mustNotContain: ['never names it', 'never shipped'],
      })

      // the field run's shape: the file is here, the workflow forgot it.
      fs.writeFileSync(wfPath, wfOriginal.split(/\r?\n/)
        .filter(l => !l.includes('check-open-findings.js')).join('\n'))
      check('story gates — a check that is SHIPPED and unnamed is caught, named, and the step to paste is printed', {
        args: ['story', 'gates'], cwd: proj, wantCode: 1,
        mustContain: [
          '.sisaas/scripts/check-open-findings.js',
          "workflow never names it",
          'Paste into',
          // THE PROJECT'S OWN path, absolute — not the relative suffix. A review mutant proved
          // why: point `Paste into` at the TEMPLATE's workflow instead, and an assertion on
          // `.github/workflows/sisaas-gates.yml` still passes, because both paths end in it. The
          // message would then send a reader to paste the step into another repository, and the
          // smoke would stay 53/53 green. R3 says "exactly what to add AND WHERE"; half of the
          // "where" was unmeasured.
          path.join(proj, '.github', 'workflows', 'sisaas-gates.yml'),
          // The headline count, for the same reason one directory over: it is the first line an
          // implementer reads, it is printed only on the red path, and no fixture looked at it.
          // An off-by-one — or a zero — went unnoticed by every case here.
          `${PROJECT_GATE_COUNT - 1} of ${PROJECT_GATE_COUNT} project gates`,
          // The REAL step block from the template, comments and all — not a bare `- run:` line.
          // This assertion was written the wrong way first and a mutant proved it: asserting
          // `run: node .sisaas/scripts/check-open-findings.js` passed even with the template
          // lookup stubbed out, because the fallback one-liner contains that same substring. An
          // assertion that both the working code and its mutant satisfy measures nothing. The
          // `- name:` line exists ONLY in the block lifted from the template, so it is the part
          // that tells the two apart — and it is also the part that makes the paste obeyable,
          // since a step with no name and no reason is not what anyone would want pasted into
          // their CI.
          '- name: Open findings point at live work',
          'run: node .sisaas/scripts/check-open-findings.js',
        ],
        // R3, and the reason INF-27 exists: an instruction that cannot be obeyed is worse than
        // none. "Ship it first" is the wrong remedy for a file that is already on disk.
        mustNotContain: ['npx sisaas upgrade'],
      })
      fs.writeFileSync(wfPath, wfOriginal)

      // cloud-v2's shape: the workflow is self-consistent and the check never arrived.
      fs.rmSync(gatePath)
      fs.writeFileSync(wfPath, wfOriginal.split(/\r?\n/)
        .filter(l => !l.includes('check-open-findings.js')).join('\n'))
      check('story gates — a check that was never SHIPPED is caught too, with the remedy that actually ships it', {
        args: ['story', 'gates'], cwd: proj, wantCode: 1,
        mustContain: [
          '.sisaas/scripts/check-open-findings.js',
          'never shipped to this project',
          'npx sisaas upgrade',
        ],
      })
      fs.writeFileSync(gatePath, gateOriginal)
      fs.writeFileSync(wfPath, wfOriginal)

      // And back to clean — the control that proves the two fixtures above were the cause, and
      // that this block left the project as it found it.
      check('story gates — restoring the file and the step returns the project to 14 of 14', {
        args: ['story', 'gates'], cwd: proj, wantCode: 0,
        mustContain: [`All ${PROJECT_GATE_COUNT} project gate(s)`],
      })
    }
  }

  // ── trajectory names what a PowerShell or Monitor call ran (B5, 2026-10-05) ──────────────
  // describe() had a case for Bash and none for the two other shells, so `trajectory --full`
  // printed a PowerShell `Remove-Item` or a Monitor `tail -f` as a bare tool name with nothing
  // after it — the one column that says what was done, blank for a whole class of calls.
  {
    const T = path.join(tmp, 'trajectory-shells')
    fs.mkdirSync(path.join(T, '.claude'), { recursive: true })
    const transcript = path.join(T, 'session.jsonl')
    const call = (name, input) => JSON.stringify({ timestamp: '2026-10-05T10:00:00.000Z',
      message: { content: [{ type: 'tool_use', name, input }] } })
    fs.writeFileSync(transcript, [
      call('PowerShell', { command: 'Get-ChildItem src -Recurse | Measure-Object\nWrite-Output done' }),
      call('Monitor', { command: 'tail -f logs/app.log | grep --line-buffered ERROR', description: 'watch errors' }),
      call('Bash', { command: 'npm test' }),
    ].join('\n') + '\n')
    fs.writeFileSync(path.join(T, '.claude', '.trajectory-index.json'), JSON.stringify({
      [transcript]: { phase: 11, first_phase: 11, project: 'trajectory-shells', seen_at: '2026-10-05T10:00:00.000Z' },
    }))
    check('trajectory --full — a PowerShell call shows its command line, as a Bash call does', {
      args: ['trajectory', '--full'], cwd: T, wantCode: 0,
      mustContain: ['Get-ChildItem src -Recurse | Measure-Object', 'npm test'],
      mustNotContain: ['Write-Output done'],   // first line only, like Bash
    })
    check('trajectory --full — a Monitor call shows the command it streams', {
      args: ['trajectory', '--full'], cwd: T, wantCode: 0,
      mustContain: ['tail -f logs/app.log | grep --line-buffered ERROR'],
    })
  }

  // ── sisaas freeze (B1, 2026-10-05): frozen_paths without a hand edit ──────────────────────
  // The journey (check-refusal-journeys.js) proves blocked → `freeze remove` → admitted; these are
  // the command's own edges: what it stores is exactly what check-freeze compares.
  if (fs.existsSync(path.join(proj, '.sisaas', 'state.json'))) {
    const frozen = () => JSON.parse(fs.readFileSync(path.join(proj, '.sisaas', 'state.json'), 'utf8')).frozen_paths
    check('freeze list — nothing frozen in a fresh project', {
      args: ['freeze', 'list'], cwd: proj, wantCode: 0, mustContain: ['Nothing is frozen'],
    })
    check('freeze add ./src/core/ — stored project-relative, no ./, no trailing slash', {
      args: ['freeze', 'add', './src/core/', '--reason', 'signed off by the founder'], cwd: proj, wantCode: 0, mustContain: ['Frozen: src/core'],
    })
    const after = frozen()
    if (JSON.stringify(after) !== JSON.stringify(['src/core'])) failures.push(`freeze add stored ${JSON.stringify(after)}, wanted ["src/core"]`)
    else passes.push('freeze add — state.json.frozen_paths is exactly ["src/core"]')
    check('freeze add the same path again — idempotent, nothing doubled', {
      args: ['freeze', 'add', 'src/core'], cwd: proj, wantCode: 0, mustContain: ['already frozen'],
    })
    check('freeze add a path OUTSIDE the project — refused (the guard could never match it)', {
      args: ['freeze', 'add', '../elsewhere'], cwd: proj, wantCode: 1, mustContain: ['not inside this project', 'sisaas freeze add src/core'],
    })
    check('freeze list — the path, who froze it and why', {
      args: ['freeze', 'list'], cwd: proj, wantCode: 0, mustContain: ['src/core', 'signed off by the founder'],
    })
    check('freeze remove a path that is not frozen — refused, naming `sisaas freeze list`', {
      args: ['freeze', 'remove', 'src/other'], cwd: proj, wantCode: 1, mustContain: ['not a frozen path', 'sisaas freeze list'],
    })
    check('freeze remove src/core — thawed', {
      args: ['freeze', 'remove', 'src/core', '--reason', 'v2 of the engine'], cwd: proj, wantCode: 0, mustContain: ['Thawed: src/core'],
    })
    const log = JSON.parse(fs.readFileSync(path.join(proj, '.sisaas', 'state.json'), 'utf8')).freeze_log || []
    if (frozen().length === 0 && log.map(e => e.action).join(',') === 'add,remove' && log[1].reason === 'v2 of the engine') {
      passes.push('freeze remove — frozen_paths empty, freeze_log holds add then remove with its reason')
    } else failures.push(`freeze remove left frozen_paths=${JSON.stringify(frozen())} freeze_log=${JSON.stringify(log)}`)
  } else failures.push('freeze: the init project has no .sisaas/state.json — the freeze checks did not run')
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log('SiSaaS — CLI smoke')
console.log('─'.repeat(46))
for (const p of passes) console.log(`  ✓ ${p}`)
if (failures.length === 0) {
  console.log('\n✓ Every command behaved as specified.')
  process.exit(0)
}
console.log('')
for (const f of failures) console.error(`  ✗ ${f}`)
console.error(`\n${failures.length} command(s) misbehaved.`)
console.error('This check exists because six file-reading checks and tsc all passed over a')
console.error('default value that made the entry command exit 1.')
process.exit(1)
