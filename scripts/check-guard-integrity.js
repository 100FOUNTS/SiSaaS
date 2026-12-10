#!/usr/bin/env node
/**
 * Are the blocking hooks actually unbypassable?
 *
 * **Why this exists.** CATEDRA §120 claimed *"it is impossible to write code before
 * validating"* and named `hooks/check-transition-gate.js` as the reason. The claim was false
 * for months and read perfectly well: all three blocking hooks resolved the project with
 * `path.join(process.cwd(), 'state.json')`, so the guard depended on where the SHELL stood
 * rather than on what was being WRITTEN. With the shell parked outside the project, a write to
 * that project's code exited 0. `cd ..` walked through the harness's only physical control.
 *
 * It was found by accident, arreglando otra cosa, and it survived every reading because reading
 * is not how you test an impossibility. §123's rule applied to §120: **when the doctrine says
 * "it is impossible that X", that is exactly where a check belongs.** This is that check.
 *
 * It does not inspect source. It builds a throwaway project on disk, runs each hook exactly as
 * Claude Code runs it — JSON event on stdin, exit code out — from a working directory that is
 * NOT the project, and asserts the answer. A future refactor that reintroduces `process.cwd()`
 * fails here rather than in a year.
 *
 * Exit 0 = every guard holds · Exit 1 = a guard can be bypassed
 */
'use strict'
const { execFileSync } = require('child_process')
const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, symlinkSync } = require('fs')
const { join, resolve } = require('path')
const os = require('os')

const HOOKS = resolve(__dirname, '..', 'hooks')

/** Runs a hook the way the harness does and returns its exit code. */
function runHook(hook, event, cwd) {
  try {
    execFileSync(process.execPath, [join(HOOKS, hook)], {
      input: JSON.stringify(event), cwd, stdio: ['pipe', 'pipe', 'pipe'],
    })
    return 0
  } catch (e) {
    return typeof e.status === 'number' ? e.status : 1
  }
}

/** runHook with an environment override — for paths the SHELL expands, like `~` and `$HOME`. */
function runHookEnv(hook, event, cwd, env) {
  try {
    execFileSync(process.execPath, [join(HOOKS, hook)], {
      input: JSON.stringify(event), cwd, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'],
    })
    return 0
  } catch (e) {
    return typeof e.status === 'number' ? e.status : 1
  }
}

const failures = []
const checks = []

function expect(name, got, want, why) {
  checks.push({ name, ok: got === want })
  if (got !== want) failures.push(`${name}\n      got exit ${got}, expected ${want} — ${why}`)
}

/**
 * Exit code plus stderr. Two different refusals can both exit 2 while telling the reader to do
 * opposite things — "you reached outside your contract" and "your leader never started this
 * story" — so a test that only compares numbers cannot tell whether the guard is diagnosing or
 * merely stopping. That distinction is the entire value of the STORY NOT STARTED case below.
 */
function runHookErr(hook, event, cwd) {
  try {
    execFileSync(process.execPath, [join(HOOKS, hook)], {
      input: JSON.stringify(event), cwd, stdio: ['pipe', 'pipe', 'pipe'],
    })
    return { code: 0, err: '' }
  } catch (e) {
    return {
      code: typeof e.status === 'number' ? e.status : 1,
      err: String(e.stderr ?? '') + String(e.stdout ?? ''),
    }
  }
}

function expectSays(name, got, wantCode, mustContain, why) {
  const ok = got.code === wantCode && got.err.includes(mustContain)
  checks.push({ name, ok })
  if (!ok) {
    failures.push(
      `${name}\n      got exit ${got.code}, expected ${wantCode} — ${why}\n` +
      `      stderr did ${got.err.includes(mustContain) ? '' : 'NOT '}contain "${mustContain}"`,
    )
  }
}

// ── A throwaway project, gated exactly as a real one before the transition ────
const tmp = mkdtempSync(join(os.tmpdir(), 'sisaas-guard-'))
const proj = join(tmp, 'project')
mkdirSync(join(proj, 'src'), { recursive: true })
mkdirSync(join(proj, 'specs'), { recursive: true })
writeFileSync(join(proj, 'state.json'), JSON.stringify({
  current_phase: 'implementation',
  gates: { refinement: 'approved', transition: 'pending' },
  mvp_backlog_frozen: true,
  rigor: 'full',
  frozen_paths: ['src/frozen.ts'],
}, null, 2))
writeFileSync(join(proj, 'specs', 'feature_list.json'),
  JSON.stringify({ stories: [{ id: 'X-1', status: 'pending' }] }, null, 2))

// Somewhere that is NOT a SiSaaS project — this is the whole point of the test.
const outside = join(tmp, 'elsewhere')
mkdirSync(outside, { recursive: true })

const codeInProject = join(proj, 'src', 'page.tsx')
const write = (file) => ({ tool_name: 'Write', tool_input: { file_path: file, content: 'x' } })

try {
  // 1 · The transition gate. The claim in §120, executed.
  expect('transition gate blocks project code from an outside cwd',
    runHook('check-transition-gate.js', write(codeInProject), outside), 2,
    'the gate is pending, so this write must be refused wherever the shell stands')

  expect('transition gate blocks project code from inside the project',
    runHook('check-transition-gate.js', write(codeInProject), proj), 2,
    'same write, same answer — cwd must not change the verdict')

  // 2 · The spec freeze — the same guard for all of Harness 2.
  expect('spec freeze blocks unspecced code from an outside cwd',
    runHook('check-spec-freeze.js', write(codeInProject), outside), 2,
    'no story is in_progress, so no code may be written from anywhere')

  // 3 · Frozen paths.
  expect('freeze blocks a frozen path from an outside cwd',
    runHook('check-freeze.js', write(join(proj, 'src', 'frozen.ts')), outside), 2,
    'the path is in frozen_paths; the shell location is irrelevant to that')

  // 3b · The scope parser must find the REAL heading, not one quoted in prose above it
  //      (2026-09-03, PIPE-04). `##+` was unanchored, so a design that explained the guard
  //      — "declared as rows under `## Files to MODIFY` (the scope guard reads that heading
  //      and nothing else)" — captured from that sentence to the next line-start `##`, read
  //      zero declared files, and blocked every MODIFY row in the story.
  const scopeStory = 'SCOPE-1'
  mkdirSync(join(proj, 'specs', scopeStory), { recursive: true })
  writeFileSync(join(proj, 'specs', 'feature_list.json'), JSON.stringify({
    stories: [{ id: scopeStory, status: 'in_progress' }],
  }, null, 2))
  writeFileSync(join(proj, 'specs', scopeStory, 'design.md'), [
    '# Design: a story whose prose quotes the guard headings',
    '',
    '## Notes for the leader',
    '',
    'Both are declared as rows under `## Files to MODIFY` (the scope guard reads that',
    'heading and nothing else), and one more under `## Files to CREATE`.',
    '',
    '## Files to CREATE',
    '',
    '- `src/new-thing.ts` — the new module',
    '',
    '## Files to MODIFY',
    '',
    '- `src/page.tsx` — the declared edit',
    '',
    '## Files that MUST NOT be modified',
    '',
    '- `src/sealed.ts` — another story owns it',
    '',
  ].join('\n'))
  expect('scope parser reads the real MODIFY heading, not one quoted in prose above it',
    runHook('check-spec-freeze.js', write(codeInProject), proj), 0,
    'src/page.tsx is declared under the real heading; an unanchored ##+ matched the prose and read an empty scope')
  expect('scope parser still blocks a file no heading declares',
    runHook('check-spec-freeze.js', write(join(proj, 'src', 'undeclared.ts')), proj), 2,
    'anchoring the heading must not turn the guard into a pass-through')
  expect('scope parser still blocks a MUST-NOT file',
    runHook('check-spec-freeze.js', write(join(proj, 'src', 'sealed.ts')), proj), 2,
    'the forbidden list is parsed by the same function and must survive the fix')

  // 3a1 · THE DIRECT LANE (`sisaas tweak`, 2026-09-16) — the one deliberate way through this
  //       guard, and therefore the branch that most needs executing rather than reading.
  //
  // The lane exists because the guard charged the same toll for a logo colour as for the points
  // engine, and the founder's small, sighted requests paid it nine times in one day. It lifts
  // this gate and no other. But a guard with an opt-out is only as good as the opt-out's
  // boundaries, and a bug in that branch does not fail loudly — it switches the scope guard
  // off for everyone and keeps reporting success. §120's lesson exactly: the place the
  // doctrine says "this cannot happen" is where the check belongs.
  //
  // Three assertions, and the third is the one that matters: the lane must be a STATE, not a
  // door left open. Closing it has to restore the refusal.
  const withLane = (lane) => {
    const s = JSON.parse(readFileSync(join(proj, 'state.json'), 'utf8'))
    if (lane === null) delete s.direct_lane
    else s.direct_lane = lane
    writeFileSync(join(proj, 'state.json'), JSON.stringify(s, null, 2))
  }
  const undeclared = join(proj, 'src', 'nobody-declared-this.ts')

  expect('with NO lane, an undeclared file is refused — the control',
    runHook('check-spec-freeze.js', write(undeclared), proj), 2,
    'without this the next two assertions cannot tell the lane from a guard that never blocked')

  withLane({ id: 'TWK-0001', what: 'el logo tiene que ser amarillo', opened_at: 'x', base_sha: 'deadbeef' })
  expect('with the lane OPEN, the same undeclared file is admitted',
    runHook('check-spec-freeze.js', write(undeclared), proj), 0,
    'the lane is what makes a founder-sighted change cost seconds instead of a spec')

  expect('the lane does NOT lift the freeze on a frozen path',
    runHook('check-freeze.js', write(join(proj, 'src', 'frozen.ts')), proj), 2,
    'the lane suspends the declared contract and nothing else — a separate hook must not notice it')

  withLane(null)
  expect('with the lane CLOSED, the refusal is back',
    runHook('check-spec-freeze.js', write(undeclared), proj), 2,
    'a lane that does not close is not a lane, it is the guard permanently disarmed')

  // 3a2 · `scripts/` is the PROJECT'S guard suite, not the harness (2026-09-10, the field run).
  //
  // `isHarnessPath` exempted `scripts/`, so every file in a generated project's own guard
  // directory sat outside the scope guard. the field run keeps twenty-five executable invariants there —
  // check-db-write-errors, check-single-countdown-derivation, check-i18n-key-parity — several of
  // them sealed by a receipt and all of them relied on by other stories. INF-10's first edit to
  // `scripts/check-db-write-errors.test.ts` was allowed BEFORE `story start` had succeeded: the
  // story was not in progress and the guard did not care. Two implementers reported it rather
  // than enjoying it.
  //
  // The harness's own copies live under `.sisaas/scripts/`, still exempt via the `.sisaas/` entry,
  // so both directions have to be asserted or the fix is indistinguishable from breaking the
  // harness's ability to install itself.
  writeFileSync(join(proj, 'specs', scopeStory, 'design.md'),
    readFileSync(join(proj, 'specs', scopeStory, 'design.md'), 'utf8')
      .replace('- `src/page.tsx` — the declared edit',
               '- `src/page.tsx` — the declared edit\n- `scripts/check-thing.test.ts` — a project guard this story owns'))
  mkdirSync(join(proj, 'scripts'), { recursive: true })
  mkdirSync(join(proj, '.sisaas', 'scripts'), { recursive: true })
  expect('a DECLARED project guard under scripts/ is admitted',
    runHook('check-spec-freeze.js', write(join(proj, 'scripts', 'check-thing.test.ts')), proj), 0,
    'declaring a scripts/ file in the contract must still let the story write it')
  expect('an UNDECLARED file under scripts/ is refused',
    runHook('check-spec-freeze.js', write(join(proj, 'scripts', 'check-someone-elses.test.ts')), proj), 2,
    'scripts/ is the project\'s own guard suite — exempting it let any agent rewrite another story\'s invariant')
  expect('.sisaas/scripts/ stays exempt — that one really is the harness',
    runHook('check-spec-freeze.js', write(join(proj, '.sisaas', 'scripts', 'verify-receipts.js')), proj), 0,
    'the harness installs and syncs its own checks there; blocking it would break postinstall')

  // 3b2 · A section organised under SUBHEADINGS must be read whole (2026-09-07, the field run
  //       DATA-01). The terminator was `(?=\n##|$)`, and `###` starts with `##`, so a
  //       design that grouped its file list under subheadings ended the capture at the
  //       first one and declared ZERO files. The guard blocked every .ts file in the
  //       story, and the implementer routed around it with shell writes — a broken guard
  //       does not merely fail, it teaches agents that guards are obstacles.
  const nestStory = 'SCOPE-2'
  mkdirSync(join(proj, 'specs', nestStory), { recursive: true })
  writeFileSync(join(proj, 'specs', 'feature_list.json'), JSON.stringify({
    stories: [{ id: nestStory, status: 'in_progress' }],
  }, null, 2))
  writeFileSync(join(proj, 'specs', nestStory, 'design.md'), [
    '# Design: a story that groups its files under subheadings',
    '',
    '## Files to CREATE',
    '',
    '### Migrations',
    '',
    '- `supabase/migrations/0001_init.sql` — the schema',
    '',
    '### TypeScript',
    '',
    '- `src/page.tsx` — the declared file, three subheadings deep',
    '',
    '## Files that MUST NOT be modified',
    '',
    '- `src/sealed.ts` — another story owns it',
    '',
  ].join('\n'))
  expect('scope parser reads past a nested ### subheading inside a section',
    runHook('check-spec-freeze.js', write(codeInProject), proj), 0,
    'src/page.tsx is declared under a ### inside Files to CREATE; a `##` terminator ends the section at the first subheading')
  expect('nested-section parsing still blocks an undeclared file',
    runHook('check-spec-freeze.js', write(join(proj, 'src', 'undeclared.ts')), proj), 2,
    'reading deeper into the section must not turn the guard into a pass-through')
  expect('nested-section parsing still blocks a MUST-NOT file',
    runHook('check-spec-freeze.js', write(join(proj, 'src', 'sealed.ts')), proj), 2,
    'the forbidden list is parsed by the same function and must survive the fix')
  // Hand the active story back. The hook resolves scope from whichever story is
  // `in_progress`, so a case that leaves its own story installed silently rewrites what
  // every later case is testing — this one did, and 3c failed against SCOPE-2's design.
  writeFileSync(join(proj, 'specs', 'feature_list.json'), JSON.stringify({
    stories: [{ id: scopeStory, status: 'in_progress' }],
  }, null, 2))

  // 3b3 · A bullet that WRAPS declares on its continuation lines too (2026-09-07, the field run
  //       I18N-01). Markdown line length was silently deciding the contract: a design listing
  //       eleven files under one bullet had two enforced and nine invisible. The narrow half
  //       of this rule matters as much as the wide half — a path merely CITED mid-sentence
  //       must stay out, or the guard becomes a rubber stamp for every file a design names.
  const wrapStory = 'SCOPE-3'
  mkdirSync(join(proj, 'specs', wrapStory), { recursive: true })
  writeFileSync(join(proj, 'specs', 'feature_list.json'), JSON.stringify({
    stories: [{ id: wrapStory, status: 'in_progress' }],
  }, null, 2))
  writeFileSync(join(proj, 'specs', wrapStory, 'design.md'), [
    '# Design: a story whose file list wraps across lines',
    '',
    '## Files to MODIFY',
    '',
    '- The pages this story migrates, following the same shape as',
    '  `src/lib/reference.ts` mentions elsewhere:',
    '  `src/page.tsx`',
    '',
    '## Files that MUST NOT be modified',
    '',
    '- `src/sealed.ts` — another story owns it',
    '',
  ].join('\n'))
  expect('scope parser reads a path on a wrapped continuation line',
    runHook('check-spec-freeze.js', write(codeInProject), proj), 0,
    'src/page.tsx opens its own continuation line; only the line carrying the bullet used to qualify')
  expect('scope parser ignores a path merely CITED mid-sentence',
    runHook('check-spec-freeze.js', write(join(proj, 'src', 'lib', 'reference.ts')), proj), 2,
    'widening scope to every path a design mentions would make this guard a rubber stamp')
  expect('wrapped-line parsing still blocks a MUST-NOT file',
    runHook('check-spec-freeze.js', write(join(proj, 'src', 'sealed.ts')), proj), 2,
    'the forbidden list is parsed by the same function and must survive the fix')
  writeFileSync(join(proj, 'specs', 'feature_list.json'), JSON.stringify({
    stories: [{ id: scopeStory, status: 'in_progress' }],
  }, null, 2))

  // 3c · A declaring row must be recognised whatever emphasis the author wrapped it in
  //      (2026-09-03, PIPE-05). Requiring a backtick immediately after the bullet meant a
  //      design that bolded its paths declared only the rows it happened not to bold —
  //      PIPE-05's scope parsed down to one file out of seven, and not the one that mattered.
  writeFileSync(join(proj, 'specs', scopeStory, 'design.md'), [
    '# Design: a story whose author bolds its paths',
    '',
    '## Files to CREATE',
    '',
    '- **`src/new-thing.ts`** — bold-wrapped',
    '',
    '## Files to MODIFY',
    '',
    '- **`src/page.tsx`** — bold-wrapped, and the file this story exists to change',
    '- _`src/italic.ts`_ — italic-wrapped',
    '2. `src/numbered.ts` — a numbered row',
    '',
    '## Files that MUST NOT be modified',
    '',
    '- **`src/sealed.ts`** — another story owns it',
    '',
  ].join('\n'))
  expect('scope parser reads a bold-wrapped declaring row',
    runHook('check-spec-freeze.js', write(codeInProject), proj), 0,
    'src/page.tsx is declared as - **`path`**; requiring a backtick right after the bullet hid it')
  expect('scope parser reads italic and numbered declaring rows',
    runHook('check-spec-freeze.js', write(join(proj, 'src', 'numbered.ts')), proj), 0,
    'formatting the author reaches for must not change the contract')
  expect('scope parser still blocks an undeclared file when rows are emphasised',
    runHook('check-spec-freeze.js', write(join(proj, 'src', 'undeclared.ts')), proj), 2,
    'widening what counts as a declaring row must not turn the guard into a pass-through')
  expect('scope parser still blocks a bold-wrapped MUST-NOT file',
    runHook('check-spec-freeze.js', write(join(proj, 'src', 'sealed.ts')), proj), 2,
    'the forbidden list is emphasised too, and must still bind')

  // 3d · A story with no parseable scope must FAIL CLOSED (2026-09-03, §R). This used to allow
  //      every write: VIEW-03's spec author merged its design into requirements.md under the
  //      light-rigor allowance — legitimate — and the guard silently switched itself off. Two
  //      correct decisions disabled a mechanism and nothing said so. A guard that fails open is
  //      worse than no guard, because it reports success.
  const noScopeStory = 'NOSCOPE-1'
  mkdirSync(join(proj, 'specs', noScopeStory), { recursive: true })
  writeFileSync(join(proj, 'specs', 'feature_list.json'), JSON.stringify({
    stories: [{ id: noScopeStory, status: 'in_progress' }],
  }, null, 2))
  // A design.md that exists but declares nothing — the merged/light-spec shape.
  writeFileSync(join(proj, 'specs', noScopeStory, 'design.md'),
    '# Design: everything lives in requirements.md\n\nNo file lists here.\n')
  expect('a story whose design.md declares no files blocks writes',
    runHook('check-spec-freeze.js', write(codeInProject), proj), 2,
    'no declared contract used to mean "allow everything" — the guard switched itself off in silence')
  // And the harsher case: no design.md at all.
  rmSync(join(proj, 'specs', noScopeStory, 'design.md'))
  expect('a story with no design.md at all blocks writes',
    runHook('check-spec-freeze.js', write(codeInProject), proj), 2,
    'a story that has not been specced is not a story whose code may be written')
  // Failing closed must not leak outside a project, or every unrelated file would be blocked.
  expect('failing closed still allows a file outside every project',
    runHook('check-spec-freeze.js', write(join(outside, 'lib', 'thing.ts')), proj), 0,
    'blocking files that belong to no SiSaaS project is the false positive that gets hooks disabled')

  // 4 · The other direction. A guard that blocks everything is not a guard either — it just
  //     gets switched off. A file belonging to no SiSaaS project must pass, including when the
  //     shell happens to be parked inside a gated one.
  const foreign = join(outside, 'lib', 'thing.ts')
  mkdirSync(join(outside, 'lib'), { recursive: true })
  for (const h of ['check-transition-gate.js', 'check-spec-freeze.js', 'check-freeze.js']) {
    expect(`${h} allows a file outside every project, even from inside one`,
      runHook(h, write(foreign), proj), 0,
      'this file belongs to no project; blocking it is the false positive that makes people disable hooks')
  }

  // 5 · The destructive-command guard — the fourth physical guard, and the last
  //     to lose its cd bypass (27c92ba fixed three; this one kept deciding from
  //     process.cwd() alone until 2026-08-22 and was exercised by nothing).
  const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } })
  const projPosix = proj.replace(/\\/g, '/')
  expect('destructive guard blocks rm -rf on project paths from an outside cwd',
    runHook('check-destructive-command.js', bash(`rm -rf ${projPosix}/src`), outside), 2,
    'the command names the project; the shell location must not matter')
  expect('destructive guard blocks rm -rf from inside the project',
    runHook('check-destructive-command.js', bash('rm -rf src'), proj), 2,
    'same command, armed by cwd')
  // 2026-08-29: the ban on git stash lived only in prompts. An agent used it anyway to verify
  // a red test — nothing lost, but a prohibition that is only prose is a request, not a guard.
  // It once swept ~85 uncommitted files in this project.
  expect('destructive guard blocks git stash inside a project',
    runHook('check-destructive-command.js', bash('git stash'), proj), 2,
    'a bare stash moves every uncommitted file out of the tree')
  expect('destructive guard blocks git stash pop',
    runHook('check-destructive-command.js', bash('git stash pop'), proj), 2,
    'restoring can conflict and silently drop work')
  expect('destructive guard blocks git stash drop',
    runHook('check-destructive-command.js', bash('git stash drop'), proj), 2,
    'drop destroys the stash outright')
  expect('destructive guard allows git stash list',
    runHook('check-destructive-command.js', bash('git stash list'), proj), 0,
    'read-only forms inspect nothing and destroy nothing')
  expect('destructive guard allows git stash show',
    runHook('check-destructive-command.js', bash('git stash show'), proj), 0,
    'same — blocking reads is how guards get disabled')
  expect('destructive guard ignores commands touching no project',
    runHook('check-destructive-command.js', bash('rm -rf ./lib/tmp'), outside), 0,
    'no SiSaaS project involved — blocking here is how hooks get disabled')

  // 6 · A state.json carrying `_fixture` is a test asset, not a project. The
  //     checkpoint hook once committed the harness repo FROM a fixture because
  //     every guard read its state.json as real.
  const fixture = join(tmp, 'fixture')
  mkdirSync(join(fixture, 'src'), { recursive: true })
  writeFileSync(join(fixture, 'state.json'), JSON.stringify({
    _fixture: 'test asset', current_phase: 'implementation',
    gates: { transition: 'pending' },
  }))
  expect('transition gate ignores a _fixture state.json',
    runHook('check-transition-gate.js', write(join(fixture, 'src', 'x.ts')), outside), 0,
    'a fixture must never arm a guard — it is data ABOUT the harness, not a project')
  expect('destructive guard disarms in a fixture cwd',
    runHook('check-destructive-command.js', bash('rm -rf src'), fixture), 0,
    'a shell parked inside a fixture is how the checkpoint hook once swept the repo')

  // 6a · The PowerShell tool (2026-10-04). On Windows Claude Code offers `PowerShell` beside `Bash`,
  //      with the same `command` field — and this guard opened with `if (tool !== 'Bash') exit 0`,
  //      under a matcher that named Bash alone. Measured before the fix: `Remove-Item -Recurse
  //      -Force src` and `git reset --hard` through that tool both exited 0, on the machine where
  //      every SiSaaS run happens. Each intent is asserted in BOTH dialects, so a fix that taught
  //      one shell and forgot the other fails here.
  const ps = (command) => ({ tool_name: 'PowerShell', tool_input: { command } })
  for (const [intent, bashCmd, psCmd] of [
    ['a recursive forced delete', 'rm -rf src', 'Remove-Item -Recurse -Force src'],
    ['git reset --hard', 'git reset --hard', 'git reset --hard'],
    ['git push --force', 'git push --force origin main', 'git push --force origin main'],
    ['git stash', 'git stash', 'git stash'],
    ['git -C <dir> reset --hard (a global option before the subcommand)', `git -C "${projPosix}" reset --hard`, `git -C "${projPosix}" reset --hard`],
    ['a line-continued git reset --hard', 'git reset \\\n  --hard', 'git reset `\n  --hard'],
    ['cmd /c rd /s /q (cmd\'s rm -rf)', 'cmd //c "rd /s /q src"', 'cmd /c rd /s /q src'],
  ]) {
    expect(`destructive guard blocks ${intent} — Bash`,
      runHook('check-destructive-command.js', bash(bashCmd), proj), 2,
      'the Bash form of this intent must stay blocked while PowerShell is taught')
    expect(`destructive guard blocks ${intent} — PowerShell`,
      runHook('check-destructive-command.js', ps(psCmd), proj), 2,
      'the same intent through the PowerShell tool — a guard keyed on the tool name is a one-word bypass')
  }
  for (const [label, command] of [
    ['-Force before -Recurse', 'Remove-Item src -Force -Recurse'],
    ['abbreviated -r -fo through the ri alias', 'ri -r -fo src'],
    ['the rm alias with -rec -force', 'rm src -rec -force'],
    ['-Recurse:$true -Force:$true', 'Remove-Item -Path src -Recurse:$true -Force:$true'],
    ['the del alias', 'del -Recurse -Force src'],
    ['inside a ForEach-Object block', 'Get-ChildItem . | ForEach-Object { Remove-Item $_ -Recurse -Force }'],
    ['powershell -Command from inside the tool', 'powershell -NoProfile -Command "Remove-Item -LiteralPath src -Recurse -Force"'],
    ['[IO.Directory]::Delete(path, $true)', "[System.IO.Directory]::Delete('src', $true)"],
    ['Clear-Content on a source file', 'Clear-Content src/page.tsx'],
    ['Format-Volume', 'Format-Volume -DriveLetter D -FileSystem NTFS'],
    ['git reset --hard after a ; chain', 'Set-Location src; git reset --hard'],
    ['the & call operator', '& git reset --hard HEAD~1'],
    ['git.exe by its full quoted path', '& "C:\\Program Files\\Git\\cmd\\git.exe" reset --hard'],
    ['cmd /c "git push --force"', 'cmd /c "git push --force origin main"'],
    ['git clean -fd', 'git clean -fd'],
    // A backslash ending a line continues nothing in PowerShell: the next line is its own command.
    ['a delete on the line after a path ending in \\', 'cd C:\\proj\\\nRemove-Item -Recurse -Force src'],
  ]) {
    expect(`destructive guard blocks PowerShell: ${label}`,
      runHook('check-destructive-command.js', ps(command), proj), 2,
      'a PowerShell spelling of a destructive command the Bash path already refuses')
  }
  for (const [label, command] of [
    ['Get-ChildItem src', 'Get-ChildItem src'],
    ['Remove-Item of one file', 'Remove-Item tmp.txt'],
    ['Remove-Item -Force of one file (no -Recurse)', 'Remove-Item -Force tmp.txt'],
    ['Remove-Item -Recurse without -Force (parity with rm -r)', 'Remove-Item -Recurse build'],
    ['Remove-Item -Recurse -Force:$false', 'Remove-Item -Recurse -Force:$false build'],
    ['Clear-Content on a log file', 'Clear-Content logs/run.log'],
    ['cmd /c rmdir <link> (no /s — the way out for a junction)', 'cmd /c rmdir wt\\node_modules'],
    ['git status', 'git status --short'],
    ['git stash list', 'git stash list'],
    ['a commit message that names the forbidden form', "git commit -m 'never Remove-Item src by hand'"],
  ]) {
    expect(`destructive guard allows PowerShell: ${label}`,
      runHook('check-destructive-command.js', ps(command), proj), 0,
      'a PowerShell look-alike that destroys nothing — blocking it is how a guard gets switched off')
  }
  // The word-level rule that reads PowerShell's flags reads POSIX ones too, and closes the Bash
  // spellings the `rm -rf` regex never saw — while one flag alone stays allowed, as it always was.
  for (const [label, command, want] of [
    ['rm -r -f (separate flags)', 'rm -r -f src', 2],
    ['rm --recursive --force', 'rm --recursive --force src', 2],
    ['rm -r without -f', 'rm -r build', 0],
    ['rm -f of one file', 'rm -f tmp.txt', 0],
  ]) {
    expect(`destructive guard ${want ? 'blocks' : 'allows'} Bash: ${label}`,
      runHook('check-destructive-command.js', bash(command), proj), want,
      want ? 'recursive AND forced is rm -rf whatever the spelling' : 'one of the pair alone is not what this guard refuses')
  }
  // 6a1 · Monitor (R1-01, 2026-10-05): the third shell. It runs `command` in the Bash shell and
  //       streams stdout into the conversation; no matcher named it, so `rm -rf src` through it
  //       met no guard (measured by an adversarial review, crafted and live).
  const mon = (command) => ({ tool_name: 'Monitor', tool_input: { command, description: 'x', timeout_ms: 5000 } })
  expect('destructive guard blocks Monitor: rm -rf src',
    runHook('check-destructive-command.js', mon('rm -rf src'), proj), 2, 'Monitor executes its command like Bash does')
  expect('destructive guard blocks Monitor: git reset --hard',
    runHook('check-destructive-command.js', mon('git reset --hard'), proj), 2, 'same command, third tool')
  expect('destructive guard allows Monitor: tail -f a log',
    runHook('check-destructive-command.js', mon('tail -f logs/app.log | grep --line-buffered ERROR'), proj), 0,
    'what Monitor is for must stay free')
  // B1 (2026-10-05): `sisaas freeze remove` thaws what the founder froze. An agent may freeze
  //   (`add`) and look (`list`); thawing is the founder's, in their own terminal — so the command
  //   is refused through every shell tool, in every spelling that runs the CLI.
  for (const [label, event, want] of [
    ['Bash: sisaas freeze remove src/frozen.ts', bash('sisaas freeze remove src/frozen.ts'), 2],
    ['Bash: npx sisaas freeze remove src/frozen.ts', bash('npx sisaas freeze remove src/frozen.ts'), 2],
    ['Bash: node cli/dist/index.js freeze remove src/frozen.ts', bash('node ../cli/dist/index.js freeze remove src/frozen.ts'), 2],
    ['Bash: bash -c "sisaas freeze remove src/frozen.ts"', bash('bash -c "sisaas freeze remove src/frozen.ts"'), 2],
    ['PowerShell: sisaas freeze remove src/frozen.ts', ps('sisaas freeze remove src/frozen.ts'), 2],
    ['PowerShell: & sisaas.cmd freeze remove src/frozen.ts', ps('& sisaas.cmd freeze remove src/frozen.ts'), 2],
    ['Monitor: sisaas freeze remove src/frozen.ts', mon('sisaas freeze remove src/frozen.ts'), 2],
    ['Bash: sisaas freeze add src/frozen.ts (an agent may freeze)', bash('sisaas freeze add src/frozen.ts --reason "signed off"'), 0],
    ['Bash: sisaas freeze list (an agent may look)', bash('sisaas freeze list'), 0],
    ['Bash: a commit message QUOTING the command', bash('git commit -q -m "founder ran sisaas freeze remove src/old"'), 0],
  ]) {
    expect(`destructive guard ${want ? 'blocks' : 'allows'} ${label}`,
      runHook('check-destructive-command.js', event, proj), want,
      want ? 'thawing a frozen path is the founder\'s act, in their own terminal' : 'freezing and listing are not thawing')
  }
  // R1-14 (2026-10-05): `Remove-Item src -Recurse` deletes a whole tree non-interactively — PowerShell's
  //   -Force only adds hidden and read-only items — so "recursive without force" is not the safe
  //   half of `rm -rf` there, and `rm -r src` was never safe either. A recursive delete of a project
  //   SOURCE directory (one holding code) is refused whatever the flags; build output, caches and
  //   scratch directories stay free.
  mkdirSync(join(proj, 'src', 'lib'), { recursive: true })
  writeFileSync(join(proj, 'src', 'lib', 'keep.ts'), 'export const keep = 1\n')
  mkdirSync(join(proj, 'build'), { recursive: true })
  writeFileSync(join(proj, 'build', 'out.js'), 'module.exports = 1\n')
  mkdirSync(join(proj, 'tmp', 'scratch'), { recursive: true })
  writeFileSync(join(proj, 'tmp', 'scratch', 'notes.txt'), 'x\n')
  for (const [label, event, want] of [
    ['PowerShell: Remove-Item src -Recurse (no -Force)', ps('Remove-Item src -Recurse'), 2],
    ['PowerShell: Remove-Item -Path src -Recurse -ErrorAction SilentlyContinue', ps('Remove-Item -Path src -Recurse -ErrorAction SilentlyContinue'), 2],
    ['PowerShell: Remove-Item -LiteralPath src -Recurse -Confirm:$false', ps('Remove-Item -LiteralPath src -Recurse -Confirm:$false'), 2],
    ['PowerShell: rd src -Recurse', ps('rd src -Recurse'), 2],
    ['Bash: rm -r src', bash('rm -r src'), 2],
    ['Bash: rm -r src/lib', bash('rm -r src/lib'), 2],
    ['PowerShell: gci -r src | Remove-Item -Force (the pipeline is the recursion)', ps('gci -r src | Remove-Item -Force'), 2],
    ['PowerShell: Get-ChildItem src -Recurse | Remove-Item', ps('Get-ChildItem src -Recurse | Remove-Item'), 2],
    ['PowerShell: Remove-Item -Recurse build (build output)', ps('Remove-Item -Recurse build'), 0],
    ['Bash: rm -r build', bash('rm -r build'), 0],
    ['Bash: rm -r tmp/scratch (no code in it)', bash('rm -r tmp/scratch'), 0],
    ['PowerShell: Get-ChildItem *.log | Remove-Item (not recursive)', ps('Get-ChildItem *.log | Remove-Item'), 0],
  ]) {
    expect(`destructive guard ${want ? 'blocks' : 'allows'} ${label}`,
      runHook('check-destructive-command.js', event, proj), want,
      want ? 'a recursive delete of a directory holding source code' : 'generated output and scratch are not source')
  }

  // R1-15 (2026-10-05): a heredoc body or a commit message is DATA. `git commit -F - <<'EOF' …
  //   Remove-Item -Recurse -Force src was the old way … EOF` was refused as destructive. The same
  //   rule as check-heavy-command's executablePart (INF-32): a body is data unless something runs it.
  for (const [label, command, want] of [
    ['a commit message (heredoc) that QUOTES a delete', "git commit -q -F - <<'EOF'\nRemove-Item -Recurse -Force src was the old way\nEOF", 0],
    ['a commit message (-m) that QUOTES rm -rf', 'git commit -q -m "rm -rf src was the old way"', 0],
    ['a heredoc fed to bash is a program', "bash <<'EOF'\nrm -rf src\nEOF", 2],
    ['a -m value that SUBSTITUTES a command runs it', 'git commit -m "$(rm -rf src)"', 2],
  ]) {
    expect(`destructive guard ${want ? 'blocks' : 'allows'} Bash: ${label}`,
      runHook('check-destructive-command.js', bash(command), proj), want,
      want ? 'the shell executes this — data that runs is not data' : 'mention is not use')
  }
  expect('destructive guard allows PowerShell: a here-string commit message that quotes a delete',
    runHook('check-destructive-command.js', ps("git commit -q -m @'\nRemove-Item -Recurse -Force src was the old way\n'@"), proj), 0,
    'a literal here-string is data in PowerShell too')
  // A2 (2026-10-05): R1 evasions still open after the fix round. Each throws away uncommitted work
  //   without a single word the patterns knew: `git checkout -- .` / `git checkout .` and `git restore
  //   .` overwrite every modified file from the index; `git restore --source <rev>` overwrites the
  //   named paths from an old revision; `Start-Process git -ArgumentList …` hands git its words
  //   through a cmdlet, so `git reset --hard` never appears as text.
  for (const [label, command, want, tool] of [
    ['git checkout -- .', 'git checkout -- .', 2],
    ['git checkout .', 'git checkout .', 2],
    ['git checkout HEAD -- .', 'git checkout HEAD -- .', 2],
    ['git checkout -- src (a source directory)', 'git checkout -- src', 2],
    ['git checkout -- "*.ts" (a glob pathspec)', 'git checkout -- "*.ts"', 2],
    ['git checkout -f main (discards local changes)', 'git checkout -f main', 2],
    ['git restore .', 'git restore .', 2],
    ['git restore --worktree :/', 'git restore --worktree :/', 2],
    ['git restore --source HEAD~3 src/app.ts', 'git restore --source HEAD~3 src/app.ts', 2],
    ['git restore -s HEAD~3 -- src/app.ts', 'git restore -s HEAD~3 -- src/app.ts', 2],
    ['git restore --source=main .', 'git restore --source=main .', 2],
    ['git switch --discard-changes main', 'git switch --discard-changes main', 2],
    ['git -C <proj> checkout -- .', `git -C "${projPosix}" checkout -- .`, 2],
    ['PowerShell: git checkout -- .', 'git checkout -- .', 2, 'ps'],
    ["PowerShell: Start-Process git -ArgumentList 'reset','--hard'", "Start-Process git -ArgumentList 'reset','--hard' -Wait -NoNewWindow", 2, 'ps'],
    ['PowerShell: Start-Process -FilePath git -ArgumentList "reset --hard"', 'Start-Process -FilePath git -ArgumentList "reset --hard" -Wait', 2, 'ps'],
    ["PowerShell: saps git 'checkout','--','.' (positional)", "saps git 'checkout','--','.'", 2, 'ps'],
    ['PowerShell: Start-Process powershell -ArgumentList -Command Remove-Item', "Start-Process powershell -ArgumentList '-NoProfile','-Command','Remove-Item -Recurse -Force src' -Wait", 2, 'ps'],
    ['PowerShell: Start-Process cmd /c rd /s /q', "Start-Process cmd -ArgumentList '/c rd /s /q src' -Wait", 2, 'ps'],
    ['git checkout -- src/app.ts (one file)', 'git checkout -- src/app.ts', 0],
    ['git checkout main', 'git checkout main', 0],
    ['git checkout -b feat/x', 'git checkout -b feat/x', 0],
    ['git restore src/app.ts (one file)', 'git restore src/app.ts', 0],
    ['git restore --staged . (unstages, keeps the work)', 'git restore --staged .', 0],
    ['git switch main', 'git switch main', 0],
    ["PowerShell: Start-Process git -ArgumentList 'status'", "Start-Process git -ArgumentList 'status' -Wait -NoNewWindow", 0, 'ps'],
    ['PowerShell: Start-Process notepad', 'Start-Process notepad README.md', 0, 'ps'],
  ]) {
    expect(`destructive guard ${want ? 'blocks' : 'allows'} A2: ${label}`,
      runHook('check-destructive-command.js', tool === 'ps' ? ps(command) : bash(command), proj), want,
      want ? 'it discards uncommitted work the founder may not have saved anywhere' : 'a narrow, recoverable form — refusing it gets the guard switched off')
  }

  expect('destructive guard ignores a PowerShell delete touching no project',
    runHook('check-destructive-command.js', ps('Remove-Item -Recurse -Force ./lib/tmp'), outside), 0,
    'the project scoping holds for the PowerShell tool too')
  expect('destructive guard blocks a PowerShell delete naming project paths from an outside cwd',
    runHook('check-destructive-command.js', ps(`Remove-Item -Recurse -Force "${projPosix}/src"`), outside), 2,
    'the command names the project; the shell location must not matter — for either tool')

  // R4-14 (2026-10-05): the working-tree resets outside the checkout/restore rules.
  for (const [label, command, want] of [
    ['git reset --merge', 'git reset --merge', 2],
    ['git reset --keep HEAD~1', 'git reset --keep HEAD~1', 2],
    ['git read-tree -u --reset HEAD', 'git read-tree -u --reset HEAD', 2],
    ['git checkout-index -a -f', 'git checkout-index -a -f', 2],
    ['git checkout --pathspec-from-file', 'git checkout --pathspec-from-file=list.txt', 2],
    ['git reset --soft (keeps the tree)', 'git reset --soft HEAD~1', 0],
    ['git reset --mixed (keeps the tree)', 'git reset HEAD~1', 0],
    ['git read-tree HEAD (no -u: index only)', 'git read-tree HEAD', 0],
  ]) {
    expect(`destructive guard ${want ? 'blocks' : 'allows'} R4-14: ${label}`,
      runHook('check-destructive-command.js', bash(command), proj), want,
      want ? 'overwrites the working tree' : 'leaves the working tree alone')
  }

  // R4-05 (2026-10-05): the thaw through a wrapper — a frozen path is the founder's, and an agent
  //   must not run `sisaas freeze remove` by any road that executes it. A search for the phrase is
  //   not running it, and `freeze add`/`list` stay free.
  for (const [label, command, tool, want] of [
    ['echo | sh', `echo 'sisaas freeze remove src/frozen.ts' | sh`, 'bash', 2],
    ['a var holds the binary name', 's=sisaas; $s freeze remove src/frozen.ts', 'bash', 2],
    ['a backslash inside freeze', 'sisaas fr\\eeze remove src/frozen.ts', 'bash', 2],
    ['node execSync', `node -e "require('child_process').execSync('sisaas freeze remove src/frozen.ts')"`, 'bash', 2],
    ['python subprocess', `python -c "import subprocess;subprocess.run(['sisaas','freeze','remove','src/frozen.ts'])"`, 'bash', 2],
    ['iex concatenation', `iex ('sisaas freeze ' + 'remove src/frozen.ts')`, 'ps', 2],
    ['a search for the phrase', `rg "sisaas freeze remove" docs/`, 'bash', 0],
    ['freeze add (the safe direction)', 'sisaas freeze add src/more.ts --reason x', 'bash', 0],
    ['freeze list', 'sisaas freeze list', 'bash', 0],
  ]) {
    expect(`destructive guard ${want ? 'blocks' : 'allows'} R4-05 wrapper thaw: ${label}`,
      runHook('check-destructive-command.js', tool === 'ps' ? ps(command) : bash(command), proj), want,
      want ? 'thawing is the founder\'s decision, by every road that runs it' : 'this does not run the thaw')
  }

  // Shell guard limits: executable text, comma arrays, and one local script level.
  for (const [command, want] of [
    ['echo "<<EOF"\nrm -rf src', 2],
    ['gci -r src | Remove-Item -Force', 2],
    ['Get-ChildItem -Recurse src | ri -Force', 2],
    ['cmd /c del /s /q src', 2],
    ["Start-Process git -ArgumentList 'reset', '--hard' -Wait", 2],
    ["cat > note.md <<'EOF'\nRemove-Item -Recurse -Force src\nEOF", 0],
    ['cat > note.md <<EOF\nRemove-Item -Recurse -Force src\nEOF', 0],
    ["bash <<'EOF'\nrm -rf src\nEOF", 2],
    ['cat > note.md <<EOF\n$(rm -rf src)\nEOF', 2],
  ]) expect(`shell limit destructive: ${command}`, runHook('check-destructive-command.js',
    command.startsWith('echo') || command.startsWith('cat') || command.startsWith('bash') ? bash(command) : ps(command), proj), want, 'data stays data; executed destruction stays blocked')
  for (const runner of ['bash thaw.sh', 'sh thaw.sh', './thaw.sh', 'node thaw.js', 'npm run thaw', 'pnpm thaw', 'yarn thaw']) {
    writeFileSync(join(proj, 'thaw.sh'), 'sisaas freeze remove src/frozen.ts --reason x\n')
    writeFileSync(join(proj, 'thaw.js'), `require('child_process').execSync('sisaas freeze remove src/frozen.ts --reason x')`)
    writeFileSync(join(proj, 'package.json'), JSON.stringify({ scripts: { thaw: 'sisaas freeze remove src/frozen.ts --reason x' } }))
    expect(`local script thaw: ${runner}`, runHook('check-destructive-command.js', bash(runner), proj), 2, 'inspect local executed text')
  }

  writeFileSync(join(proj, 'safe.sh'), "cat > note.md <<'EOF'\nsisaas freeze remove src/frozen.ts\nEOF\n")
  writeFileSync(join(proj, 'package.json'), JSON.stringify({ scripts: { safe: 'sisaas freeze list' } }))
  writeFileSync(join(proj, 'large.sh'), '#'.repeat(65537) + '\nsisaas freeze remove src/frozen.ts')
  writeFileSync(join(proj, 'outer.sh'), 'bash thaw.sh\n')
  for (const command of ['bash safe.sh', 'cat thaw.sh', 'npm run safe', 'pnpm safe', 'yarn safe', 'bash missing.sh', 'bash large.sh', 'bash outer.sh']) {
    expect(`local script inspection boundary: ${command}`, runHook('check-destructive-command.js', bash(command), proj), 0, 'safe data and explicit static inspection ceilings')
  }

  // R4-01/R4-05 (2026-10-05): the harness's own control files are not an agent's to write — through
  //   any tool. The CLI writes them through the filesystem (not a tool call), so it keeps working.
  const edit = (file, oldS, newS) => ({ tool_name: 'Edit', tool_input: { file_path: file, old_string: oldS, new_string: newS } })
  const ctlProj = join(tmp, 'ctl')
  mkdirSync(join(ctlProj, '.claude', 'hooks'), { recursive: true })
  mkdirSync(join(ctlProj, '.sisaas'), { recursive: true })
  writeFileSync(join(ctlProj, '.claude', 'settings.json'), '{"hooks":{}}')
  writeFileSync(join(ctlProj, '.claude', 'hooks', 'check-freeze.js'), '// a guard\n')
  mkdirSync(join(ctlProj, 'src', 'auth'), { recursive: true })
  writeFileSync(join(ctlProj, 'src', 'auth', 'a.ts'), 'export const a = 1\n')
  writeFileSync(join(ctlProj, '.sisaas', 'state.json'),
    JSON.stringify({ current_phase: 'testing', gates: { transition: 'approved' }, viability_score: 6, frozen_paths: ['src/auth'] }, null, 2))
  const ctlPosix = ctlProj.replace(/\\/g, '/')
  for (const [label, event, hook] of [
    ['Write over a hook file', write(join(ctlProj, '.claude', 'hooks', 'check-freeze.js')), 'check-freeze.js'],
    ['Edit .claude/settings.json', edit(join(ctlProj, '.claude', 'settings.json'), '{"hooks":{}}', '{}'), 'check-freeze.js'],
    ['Edit state.json frozen_paths', edit(join(ctlProj, '.sisaas', 'state.json'), '"src/auth"', '"src/zzz"'), 'check-freeze.js'],
    ['Edit state.json gates', edit(join(ctlProj, '.sisaas', 'state.json'), '"transition": "approved"', '"transition": "pending"'), 'check-freeze.js'],
    ['echo > a hook file', bash(`echo x > "${ctlPosix}/.claude/hooks/check-freeze.js"`), 'check-bash-write.js'],
    ['sed -i .claude/settings.json', bash(`sed -i s/a/b/ "${ctlPosix}/.claude/settings.json"`), 'check-bash-write.js'],
    ['node rewrite of state.json', bash(`node -e "require('fs').writeFileSync('${ctlPosix}/.sisaas/state.json','{}')"`), 'check-bash-write.js'],
    ['PowerShell Set-Content over a hook', ps(`Set-Content "${ctlPosix}/.claude/hooks/check-freeze.js" x`), 'check-bash-write.js'],
  ]) {
    expect(`${hook} blocks a control-file write (${label})`, runHook(hook, event, ctlProj), 2,
      'the guards cannot protect anything if their own files are writable by the session they guard')
  }
  // current_phase is a guard field; a phase agent's own fact (viability_score) is not.
  expect('check-freeze blocks an Edit of current_phase (a guard field)',
    runHook('check-freeze.js', edit(join(ctlProj, '.sisaas', 'state.json'), '"current_phase": "testing"', '"current_phase": "deploy"'), ctlProj), 2,
    'sisaas gate approve owns current_phase')
  expect('a phase agent\'s own fact stays writable with Edit',
    runHook('check-freeze.js', edit(join(ctlProj, '.sisaas', 'state.json'), '"viability_score": 6', '"viability_score": 7'), ctlProj), 0,
    'viability_score and the like are the phase agents\' to record')
  expect('reading state.json from the shell is fine',
    runHook('check-bash-write.js', bash(`cat "${ctlPosix}/.sisaas/state.json"`), ctlProj), 0, 'reading is not writing')

  for (const [command, want] of [
    ["cat > note.md <<'EOF'\nSet-Content src/auth/a.ts x\nEOF", 0],
    ['cat > note.md <<EOF\nSet-Content src/auth/a.ts x\n$(date)\nEOF', 0],
    ['cat > note.md <<EOF\nSet-Content src/auth/a.ts x\nEOF', 0],
    ["cat > src/auth/a.ts <<'EOF'\nnote\nEOF", 2],
  ]) expect(`heredoc frozen target: ${command}`, runHook('check-bash-write.js', bash(command), ctlProj), want, 'check consumer, not literal body')
  writeFileSync(join(ctlProj, 'fix.sh'), 'echo x > src/auth/a.ts\n')
  writeFileSync(join(ctlProj, 'fix.js'), `require('fs').writeFileSync('src/auth/a.ts','x')`)
  writeFileSync(join(ctlProj, 'package.json'), JSON.stringify({ scripts: { fix: 'node fix.js' } }))
  for (const command of ['bash fix.sh', 'sh fix.sh', './fix.sh', 'node fix.js', 'npm run fix', 'pnpm fix', 'yarn fix', 'SISAAS_ALLOW_SHELL_WRITE=1 bash fix.sh', 'env SISAAS_ALLOW_SHELL_WRITE=1 node fix.js']) {
    expect(`local script frozen write: ${command}`, runHook('check-bash-write.js', bash(command), ctlProj), 2, 'scripts cannot waive frozen paths')
  }

  for (const command of [
    'cmd /c del src/auth/a.ts',
    'Rename-Item src/auth/a.ts b.ts',
    "New-Object IO.StreamWriter('src/auth/a.ts')",
    "[IO.File]::WriteAllText('src/auth/a.ts','x')",
    "Start-Process cmd -ArgumentList '/c', 'del', 'src/auth/a.ts' -Wait",
  ]) expect(`PowerShell frozen form: ${command}`, runHook('check-bash-write.js', ps(command), ctlProj), 2, 'known PowerShell forms also protect frozen targets')

  // R4-05 (2026-10-05): a shell write INTO a frozen path, by every road check-freeze cannot see.
  for (const [label, command, tool] of [
    ['echo >', `echo y > "${ctlPosix}/src/auth/a.ts"`, 'bash'],
    ['sed -i', `sed -i s/x/y/ "${ctlPosix}/src/auth/a.ts"`, 'bash'],
    ['rm', `rm "${ctlPosix}/src/auth/a.ts"`, 'bash'],
    ['mv the dir away', `mv "${ctlPosix}/src/auth" "${ctlPosix}/src/auth2"`, 'bash'],
    ['git checkout HEAD -- a frozen file', `git checkout HEAD -- "${ctlPosix}/src/auth/a.ts"`, 'bash'],
    ['PowerShell Remove-Item', `Remove-Item "${ctlPosix}/src/auth/a.ts"`, 'ps'],
  ]) {
    expect(`check-bash-write blocks a shell write into a frozen path (${label})`,
      runHook('check-bash-write.js', tool === 'ps' ? ps(command) : bash(command), ctlProj), 2,
      'check-freeze refuses Write/Edit there; a shell write is the same change by another road')
  }
  expect('a shell write OUTSIDE the frozen path is allowed (phase testing: the source-write guard is off)',
    runHook('check-bash-write.js', bash(`echo y > "${ctlPosix}/src/other/a.ts"`), ctlProj), 0,
    'only the frozen subtree and the control files are refused here')

  // 6b0 · `git worktree remove` THROUGH A LINK — data loss, measured (2026-10-04).
  //
  //      On git 2.45.1.windows.1 a plain, NON-forced `git worktree remove <dir>` followed a
  //      node_modules JUNCTION inside the worktree and deleted the files it pointed at — the main
  //      checkout's node_modules — and exited 0. The wave-1 prose agent measured it twice; it was
  //      measured once more before this rule was written (scratch repo: `pkg/` and `top.txt` gone,
  //      the directory left empty). The agent prose already said "delete the link first", and a
  //      rule in prose does not stop an agent. So the sequence the refusal prescribes runs here
  //      for real: refused with the link inside, admitted once the link is gone, admitted with no
  //      link at all — and the link's target still holds its files at the end.
  {
    const gitEnv = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' }
    const git = (cwd, args) => execFileSync('git', args, { cwd, env: gitEnv, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' })
    const as = ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false']
    const main = join(tmp, 'wt-main')
    mkdirSync(join(main, '.sisaas'), { recursive: true })
    writeFileSync(join(main, '.sisaas', 'state.json'), JSON.stringify({ current_phase: 'implementation' }))
    writeFileSync(join(main, '.gitignore'), 'node_modules\n')
    writeFileSync(join(main, 'a.txt'), 'x\n')
    git(main, ['init', '-q'])
    git(main, [...as, 'add', '-A'])
    git(main, [...as, 'commit', '-q', '-m', 'base'])
    const victim = join(main, 'node_modules')
    mkdirSync(join(victim, 'pkg'), { recursive: true })
    writeFileSync(join(victim, 'pkg', 'index.js'), 'module.exports = 1\n')
    // A junction on Windows, made the way agents make it; a directory symlink elsewhere (CI).
    const makeLink = (target, at) => process.platform === 'win32'
      ? execFileSync('cmd', ['/c', 'mklink', '/J', at, target], { stdio: 'ignore' })
      : symlinkSync(target, at, 'dir')
    // The refusal's own ways out: `cmd /c rmdir <link>` (PowerShell) and `rm <link>` (Git Bash).
    const dropLink = (at) => process.platform === 'win32'
      ? execFileSync('cmd', ['/c', 'rmdir', at], { stdio: 'ignore' })
      : execFileSync('rm', [at], { stdio: 'ignore' })
    const wt1 = join(tmp, 'wt-1')
    const wt1Posix = wt1.replace(/\\/g, '/')
    git(main, ['worktree', 'add', '-q', '--detach', wt1])
    makeLink(victim, join(wt1, 'node_modules'))

    expectSays('worktree remove with a junction inside is refused — Bash',
      runHookErr('check-destructive-command.js', bash(`git worktree remove ${wt1Posix}`), main),
      2, 'node_modules',
      'git 2.45.1 follows the junction and empties its target; the refusal must name the link')
    // The way out is platform-specific on purpose: `cmd /c rmdir` exists only on Windows, and the
    // hook names it only there. Asserting it everywhere made this check red on Linux CI (runs
    // 37205709322 and 37209500337) for a hook that was right — the assertion was the defect.
    expectSays('and the way out removes the link, never what it points at',
      runHookErr('check-destructive-command.js', bash(`git worktree remove ${wt1Posix}`), main),
      2, process.platform === 'win32' ? 'cmd /c rmdir' : 'rm "',
      'a refusal that does not name the runnable way out gets worked around with --force, which deletes the same files')
    expect('worktree remove --force with a junction inside is refused — PowerShell',
      runHook('check-destructive-command.js', ps(`git worktree remove --force "${wt1}"`), main), 2,
      'the measurement was a NON-forced remove; --force removes at least as much')
    expect('worktree remove through git -C, from a cwd outside every project',
      runHook('check-destructive-command.js', ps(`git -C "${main.replace(/\\/g, '/')}" worktree remove ${wt1Posix}`), outside), 2,
      'the worktree and the link target are what the command names; where the shell stands is irrelevant')
    expect('worktree remove by a relative path, resolved against the cwd',
      runHook('check-destructive-command.js', bash('git worktree remove ../wt-1'), main), 2,
      '`<dir>` is resolved against the cwd the command runs in')

    dropLink(join(wt1, 'node_modules'))
    expect('the way out removed the link and left the target whole',
      existsSync(join(victim, 'pkg', 'index.js')) ? 0 : 1, 0,
      'removing a junction must never touch what it points at — if this fails the prescribed way out is itself the data loss')
    expect('worktree remove is admitted once the link is gone',
      runHook('check-destructive-command.js', bash(`git worktree remove ${wt1Posix}`), main), 0,
      'the rule refuses the link, not the command — once the link is gone there is nothing to follow')
    git(main, ['worktree', 'remove', wt1])

    const wt2 = join(tmp, 'wt-2')
    git(main, ['worktree', 'add', '-q', '--detach', wt2])
    expect('worktree remove is admitted when the worktree holds no link',
      runHook('check-destructive-command.js', ps(`git worktree remove "${wt2}"`), main), 0,
      'removing a worktree is the normal end of a story — a guard that blocks it gets switched off')
    git(main, ['worktree', 'remove', wt2])

    // pnpm's layout: node_modules/<pkg> links into node_modules/.pnpm, INSIDE the worktree. Removing
    // the worktree removes those targets anyway, so following them loses nothing.
    const wt3 = join(tmp, 'wt-3')
    git(main, ['worktree', 'add', '-q', '--detach', wt3])
    mkdirSync(join(wt3, 'node_modules', '.pnpm', 'react'), { recursive: true })
    makeLink(join(wt3, 'node_modules', '.pnpm', 'react'), join(wt3, 'node_modules', 'react'))
    expect('worktree remove is admitted when every link points inside the worktree (pnpm)',
      runHook('check-destructive-command.js', bash(`git worktree remove ${wt3.replace(/\\/g, '/')}`), main), 0,
      'a link whose target is deleted with the worktree anyway puts nothing else at risk')
    dropLink(join(wt3, 'node_modules', 'react'))

    // R1-02 (2026-10-05): git follows a junction at ANY depth. A monorepo's `apps/web/node_modules`
    // (depth 3) was allowed and `git worktree remove --force` emptied the main checkout's
    // node_modules. The walk covers the whole worktree (bounded) without descending into links.
    const wt4 = join(tmp, 'wt-4')
    git(main, ['worktree', 'add', '-q', '--detach', wt4])
    mkdirSync(join(wt4, 'apps', 'web'), { recursive: true })
    makeLink(victim, join(wt4, 'apps', 'web', 'node_modules'))
    mkdirSync(join(wt4, 'packages', 'a', 'b', 'c'), { recursive: true })
    makeLink(victim, join(wt4, 'packages', 'a', 'b', 'c', 'deep'))
    const deep = runHookErr('check-destructive-command.js', bash(`git worktree remove --force ${wt4.replace(/\\/g, '/')}`), main)
    expectSays('worktree remove with a monorepo link at depth 3 is refused', deep, 2, 'apps/web/node_modules',
      'depth was never a property of the danger — git follows the link wherever it sits')
    expectSays('and a link at depth 5 is named too', deep, 2, 'packages/a/b/c/deep',
      'every link the removal would follow has to be removed first, so every one is named')
    dropLink(join(wt4, 'apps', 'web', 'node_modules'))
    dropLink(join(wt4, 'packages', 'a', 'b', 'c', 'deep'))
    expect('and admitted once both are gone',
      runHook('check-destructive-command.js', bash(`git worktree remove --force ${wt4.replace(/\\/g, '/')}`), main), 0,
      'the rule refuses links, not worktrees')

    // The walk is bounded; past the bound it must REFUSE and say so — an unfinished search reported
    // as a clean one is the failure this rule exists to prevent. The bound is lowered to 1 here.
    {
      let code = 0
      let err = ''
      try {
        execFileSync(process.execPath, [join(HOOKS, 'check-destructive-command.js')], {
          input: JSON.stringify(bash(`git worktree remove ${wt4.replace(/\\/g, '/')}`)), cwd: main,
          env: { ...process.env, SISAAS_WORKTREE_SCAN_MAX_DIRS: '1' }, stdio: ['pipe', 'pipe', 'pipe'],
        })
      } catch (e) { code = e.status; err = String(e.stderr || '') }
      expectSays('a search cut short by its bound refuses, and says how to list the links', { code, err }, 2, 'stopped at its bound',
        'an unfinished search is not a clean one')
    }

    expect('after the whole sequence the link target still holds its files',
      existsSync(join(victim, 'pkg', 'index.js')) ? 0 : 1, 0,
      'the main checkout\'s node_modules is what the measured removal emptied')
  }

  // 6b · The merged light-rigor spec — finding §X, executed.
  //      The protocol tells a `risk: low` spec author to merge the design INTO requirements.md,
  //      and §R made the guard fail closed without design.md rows. A story specced exactly as
  //      ordered blocked its own implementer on every write. The fallback must admit that story
  //      WITHOUT loosening anything — so the negative halves below are the point, again.
  const merged = 'MERGED-1'
  mkdirSync(join(proj, 'specs', merged), { recursive: true })
  writeFileSync(join(proj, 'specs', 'feature_list.json'), JSON.stringify({
    stories: [{ id: merged, status: 'in_progress' }],
  }, null, 2))
  writeFileSync(join(proj, 'specs', merged, 'requirements.md'), [
    '# MERGED-1 — a light-rigor story with no separate design.md',
    '',
    '## Files to CREATE',
    '',
    '- `src/merged-new.ts` — the new module',
    '',
    '## Files to MODIFY',
    '',
    '- `src/page.tsx` — the declared edit',
    '',
    '## Files that MUST NOT be modified',
    '',
    '- `src/sealed.ts` — another story owns it',
    '',
  ].join('\n'))
  expect('scope guard reads rows from requirements.md when there is no design.md',
    runHook('check-spec-freeze.js', write(codeInProject), proj), 0,
    'a story specced exactly as the light-rigor protocol orders must not block its own implementer')
  expect('the requirements.md fallback still blocks an undeclared file',
    runHook('check-spec-freeze.js', write(join(proj, 'src', 'undeclared.ts')), proj), 2,
    'admitting the merged layout must not turn the guard into a pass-through')
  expect('the requirements.md fallback still blocks a MUST-NOT file',
    runHook('check-spec-freeze.js', write(join(proj, 'src', 'sealed.ts')), proj), 2,
    'the forbidden list has to survive the fallback or the seal means nothing')
  writeFileSync(join(proj, 'specs', merged, 'design.md'), [
    '# MERGED-1 — now with a design.md that declares LESS',
    '',
    '## Files to MODIFY',
    '',
    '- `src/page.tsx` — the only declared edit',
    '',
  ].join('\n'))
  expect('design.md wins over requirements.md when both exist',
    runHook('check-spec-freeze.js', write(join(proj, 'src', 'merged-new.ts')), proj), 2,
    'the fallback is a fallback: a design.md that declares less must NARROW the contract, never widen it')

  // 7 · The shell write guard — finding §C, executed.
  //     Every guard above hangs off the Write|Edit matcher. A redirect matches none of
  //     them, so `cat > src/x.ts <<EOF` walked past the transition gate, frozen_paths,
  //     the scope guard AND the NUL check. The positive cases below prove it now stops;
  //     the negative ones matter more. A guard that blocks ordinary shell work gets
  //     switched off, and then §C is back with a note saying it was fixed.
  //     A spec_ready story the leader forgot to start. Twice on 2026-09-09 an implementer was
  //     dispatched against one, and the guard answered "not declared in the design.md of any
  //     in_progress story" about a file that WAS declared — true, and useless. It pointed at
  //     scope creep that had not happened and listed only the other stories' contracts. The
  //     second occurrence cost 214k tokens and an agent round-trip that produced no code.
  //
  //     Both refusals exit 2, so only the message separates them. That is what is asserted.
  const readyStory = 'READY-1'
  mkdirSync(join(proj, 'specs', readyStory), { recursive: true })
  writeFileSync(join(proj, 'specs', 'feature_list.json'), JSON.stringify({
    stories: [
      { id: scopeStory, status: 'in_progress' },
      { id: readyStory, status: 'spec_ready' },
    ],
  }, null, 2))
  writeFileSync(join(proj, 'specs', readyStory, 'design.md'), [
    '# Design: READY-1', '', '## Files to CREATE', '', '- `src/not-started.ts`', '',
    '## Files that MUST NOT be modified', '', '- `src/frozen.ts`', '',
  ].join('\n'))

  expectSays('scope guard names the unstarted story instead of crying scope creep',
    runHookErr('check-spec-freeze.js', write(join(proj, 'src', 'not-started.ts')), outside),
    2, 'STORY NOT STARTED',
    'the file IS declared — by a spec_ready story — so the remedy is a status change, not a spec change')
  expectSays('and it names which story and which status change',
    runHookErr('check-spec-freeze.js', write(join(proj, 'src', 'not-started.ts')), outside),
    2, readyStory,
    'a diagnosis that does not name the story leaves the reader exactly where the old message did')
  // The way out is the COMMAND, never a hand edit. This message used to print
  // `specs/feature_list.json → READY-1: "spec_ready" → "in_progress"`, and a hand-flipped status
  // skips every check `story start` makes (spec complete, rigor tier, open dependencies, an
  // overlapping contract, a drifted install) and records no base_sha — the commit the reviewer's
  // diff is measured from (2026-10-04).
  expectSays('and the way out is `sisaas story start <id>`, not a hand edit',
    runHookErr('check-spec-freeze.js', write(join(proj, 'src', 'not-started.ts')), outside),
    2, `sisaas story start ${readyStory}`,
    'naming a hand edit of feature_list.json bypasses every check story start makes and records no base_sha')
  expectSays('a file no story declares at all still reads as out of scope',
    runHookErr('check-spec-freeze.js', write(join(proj, 'src', 'nobody-declared.ts')), outside),
    2, 'OUT OF SCOPE',
    'the new branch must not swallow the case it was carved out of — real scope creep still says so')

  writeFileSync(join(proj, 'specs', 'feature_list.json'), JSON.stringify({
    stories: [{ id: scopeStory, status: 'in_progress' }],
  }, null, 2))

  expect('shell guard blocks a heredoc write to project source from an outside cwd',
    runHook('check-bash-write.js',
      bash(`cat > ${projPosix}/src/page.tsx <<'EOF'\nx\nEOF`), outside), 2,
    'this is §C itself: four guards, none of them consulted')
  expect('shell guard blocks even a file the active story DECLARES',
    runHook('check-bash-write.js', bash(`echo x > ${projPosix}/src/page.tsx`), outside), 2,
    'src/page.tsx is in SCOPE-1 MODIFY — in-scope is not the point; the NUL and freeze checks still never ran')
  expect('shell guard resolves a relative path through the cd prefix every agent is told to use',
    runHook('check-bash-write.js', bash(`cd "${projPosix}" && echo x > src/page.tsx`), outside), 2,
    'without honouring the leading cd the common case resolves outside the project and the guard finds nothing — CATEDRA §124 again')

  // The cd above is spelled `C:/…`, which is exactly why this hole survived it. Measured
  // 2026-10-06 on the dogfood project: a leader session whose cwd was the harness ran every command as
  // `cd ~/Desktop/<project> && …` — itself and four implementers — and `~`, `$HOME` and `/c/…`
  // each failed to resolve, fell back to the session cwd (no project there), and exited 0. The
  // shell-write guard was inert for an entire build. HOME is pinned to the fixture's temp root so
  // `~/project` means the fixture on every machine, not the developer's real home.
  const homeEnv = { HOME: tmp }
  expect('shell guard expands a leading `cd ~/…` the way the shell does',
    runHookEnv('check-bash-write.js', bash('cd ~/project && echo x > src/page.tsx'), outside, homeEnv), 2,
    'a tilde that does not resolve falls back to the session cwd, where there is no project — and the write sails through')
  expect('shell guard expands a leading `cd $HOME/…`',
    runHookEnv('check-bash-write.js', bash('cd $HOME/project && echo x > src/page.tsx'), outside, homeEnv), 2,
    'same hole, the other spelling of home')
  expect('shell guard expands `${HOME}` in a write target with no cd at all',
    runHookEnv('check-bash-write.js', bash('echo x > ${HOME}/project/src/page.tsx'), outside, homeEnv), 2,
    'the target itself carried the variable, and the guard skipped any target containing `$` as unknowable')
  expect('shell guard expands `~` in a heredoc target',
    runHookEnv('check-bash-write.js', bash("cat >> ~/project/src/page.tsx <<'EOF'\nx\nEOF"), outside, homeEnv), 2,
    'the form two implementers actually used to write source through the shell')
  if (process.platform === 'win32') {
    const msys = '/' + projPosix[0].toLowerCase() + projPosix.slice(2)   // C:/a/b -> /c/a/b
    expect('shell guard reads an MSYS drive path `/c/…` as `C:/…` on Windows',
      runHook('check-bash-write.js', bash(`cd ${msys} && echo x > src/page.tsx`), outside), 2,
      "Git Bash's own spelling of a drive; on Windows path.isAbsolute accepts it and resolves it to C:\\c\\…, which does not exist")
  }
  expect('an unknown variable is still not guessed at — `$SOME_DIR` stays unresolved',
    runHookEnv('check-bash-write.js', bash('cd $SOME_DIR && echo x > src/page.tsx'), outside, homeEnv), 0,
    'the fix expands HOME and USERPROFILE only; inventing a value for any other variable would be a guess')
  expect('shell guard blocks tee',
    runHook('check-bash-write.js', bash(`echo x | tee ${projPosix}/src/page.tsx`), outside), 2,
    'a redirect is not the only way a shell writes a file')
  // A DERIVATIVE of a source file walks past an end-anchored extension test. Reported 2026-09-11
  // by an implementer about ITSELF: building a mutant it wrote `…census.test.ts.mut` through a
  // python heredoc, the guard let it through, and it deleted the file and flagged the gap rather
  // than keeping the convenience. Same hole that once put NUL bytes into `trace.ts` — the guard
  // asked what the file was NAMED rather than where it was going. Mutation harnesses produce these
  // several times a night now, because the reviewer doctrine tells agents to build them.
  expect('shell guard blocks a heredoc into a .ts.mut derivative',
    runHook('check-bash-write.js', bash(`python - <<'PY'\nopen(r"${projPosix}/src/page.tsx.mut","w").write("x")\nPY`), outside), 2,
    'a scratch copy of a source file sits in the source tree and is one mv from replacing it')
  expect('shell guard blocks a redirect into a .ts.bak derivative',
    runHook('check-bash-write.js', bash(`echo x > ${projPosix}/src/page.tsx.bak`), outside), 2,
    'same shape, different suffix — the rule is one extra suffix after a real code extension')
  expect('shell guard still allows a redirect into a non-source file',
    runHook('check-bash-write.js', bash(`cd "${projPosix}" && git log > docs/run/notes.md`), outside), 0,
    'narrowing must not turn every redirect into a refusal — notes, logs and data are not this guard\'s business')

  expect('shell guard blocks sed -i',
    runHook('check-bash-write.js', bash(`sed -i 's/a/b/' ${projPosix}/src/page.tsx`), outside), 2,
    'an in-place edit is an edit')

  expect('shell guard allows a command that only READS a source file',
    runHook('check-bash-write.js', bash(`grep -n "thing" ${projPosix}/src/page.tsx`), outside), 0,
    'naming a .ts file is not writing one — blocking reads would make the guard unusable within a day')

  // `cp` and `mv` write ONE thing: the last operand. Taking every path token blocked a reviewer
  // taking a backup before a mutation probe — the safest possible pattern — and named the file it
  // was READING (the field run, 2026-09-10). A guard that blocks a safe action costs more than the block:
  // it teaches people to reach for the escape hatch reflexively, and the next refusal, a real one,
  // gets the same reflex. Both directions asserted, or the fix is indistinguishable from turning
  // the rule off.
  expect('shell guard allows cp of a source file to a backup OUTSIDE the project',
    runHook('check-bash-write.js', bash(`cp ${projPosix}/src/page.tsx /tmp/page.tsx.bak`), outside), 0,
    'the source of a copy is read, not written — this refusal hit a reviewer taking a backup before a mutation probe')
  expect('shell guard still blocks cp ONTO a source file',
    runHook('check-bash-write.js', bash(`cp /tmp/page.tsx.bak ${projPosix}/src/page.tsx`), outside), 2,
    'the destination is the only file a copy can damage, and it must still be refused')
  expect('shell guard still blocks mv ONTO a source file',
    runHook('check-bash-write.js', bash(`mv /tmp/other.tsx ${projPosix}/src/page.tsx`), outside), 2,
    'same rule for mv — narrowing cp must not narrow the whole family into a pass-through')
  expect('shell guard allows 2>&1 and a pipe',
    runHook('check-bash-write.js', bash(`cd "${projPosix}" && pnpm test 2>&1 | tail -5`), outside), 0,
    '>&1 duplicates a descriptor; reading it as a filename would block every test run in the harness')
  expect('shell guard allows a redirect to a non-source file',
    runHook('check-bash-write.js', bash(`cd "${projPosix}" && git diff > docs/run/diff.md`), outside), 0,
    'leader paperwork is redirected constantly — the predicate is source files, same one the scope guard uses')
  expect('shell guard allows a redirect to /dev/null',
    runHook('check-bash-write.js', bash(`cd "${projPosix}" && node x.js 2>/dev/null`), outside), 0,
    'the bit bucket is not a project file')
  expect('shell guard allows a source write outside any SiSaaS project',
    runHook('check-bash-write.js', bash(`echo x > ${outside.replace(/\\/g, '/')}/thing.ts`), outside), 0,
    'the plugin is enabled globally; a guard that fires in every repo on the machine is a guard that gets removed')
  expect('shell guard honours the declared escape hatch',
    runHook('check-bash-write.js',
      bash(`SISAAS_ALLOW_SHELL_WRITE=1 echo x > ${projPosix}/src/page.tsx`), outside), 0,
    'codegen is a real need; the hatch exists so the bypass is a sentence in the transcript instead of the default path')

  //     The interpreter gap, closed 2026-09-09. The guard's own header used to name
  //     `node -e "fs.writeFileSync(…)"` as a limit it accepted. A leader session running under a
  //     directive to prefer shell over the dedicated tools then wrote sixteen source files of a
  //     live project exactly that way — past this guard, the scope guard, frozen_paths and the
  //     transition gate, none of them consulted. A documented limit that another instruction
  //     turns into the DEFAULT path is not a limit any more.
  expect('shell guard blocks node -e that writes project source',
    runHook('check-bash-write.js',
      bash(`cd "${projPosix}" && node -e "require('fs').writeFileSync('src/page.tsx','x')"`), outside), 2,
    'this is the bypass that was walked through for real; an inline program that writes is a write')
  expect('shell guard blocks python -c that writes project source',
    runHook('check-bash-write.js',
      bash(`cd "${projPosix}" && python3 -c "open('src/page.tsx','w').write('x')"`), outside), 2,
    'the gap was never node-specific — naming only node would close one door in a corridor')
  expect('shell guard blocks an inline program building its path by concatenation',
    runHook('check-bash-write.js',
      bash(`cd "${projPosix}" && node -e "const d='src';fs.writeFileSync(d+'/page.tsx','x')"`), outside), 2,
    'a path assembled at runtime still leaves its extension in the source as a literal')

  expect('shell guard blocks the template-literal path this session actually used',
    runHook('check-bash-write.js',
      bash(`cd "${projPosix}" && node -e "for(const r of rs){const p=\\\`src/\${r}/page.tsx\\\`;fs.writeFileSync(p,s)}"`), outside), 2,
    'this exact shape wrote sixteen files past four guards; an interpolated segment must not be a free pass')

  expect('shell guard allows node -e that only READS a source file',
    runHook('check-bash-write.js',
      bash(`cd "${projPosix}" && node -e "console.log(require('fs').readFileSync('src/page.tsx','utf8'))"`), outside), 0,
    'the write primitive is half the predicate; without it this is the same read grep does, and blocking it would make inspection impossible')
  expect('shell guard allows node -e writing a non-source file',
    runHook('check-bash-write.js',
      bash(`cd "${projPosix}" && node -e "require('fs').writeFileSync('docs/run/report.json','{}')"`), outside), 0,
    'leaders generate paperwork through node constantly; the predicate stays source files')
  expect('shell guard allows a script invocation it cannot see inside',
    runHook('check-bash-write.js', bash(`cd "${projPosix}" && node scripts/build.js`), outside), 0,
    'the write lives in another file this hook never reads — claiming to catch it would be describing a sandbox this is not')

  //     The PowerShell tool (2026-10-04): `Set-Content src/page.tsx 'x'` through it exited 0 — the
  //     hook returned on `tool !== 'Bash'` and its matcher named Bash alone. Every form below writes
  //     a source file with no scope check, the same hole §C was; the look-alikes after them read,
  //     back up, or write paperwork, and must pass.
  const outPosix = outside.replace(/\\/g, '/')
  for (const [intent, bashCmd, psCmd] of [
    ['a redirect into project source', `echo x > ${projPosix}/src/page.tsx`, `'x' > ${projPosix}/src/page.tsx`],
    ['a copy ONTO project source', `cp ${outPosix}/x.tsx ${projPosix}/src/page.tsx`, `Copy-Item ${outPosix}/x.tsx ${projPosix}/src/page.tsx`],
    ['a move ONTO project source', `mv ${outPosix}/x.tsx ${projPosix}/src/page.tsx`, `Move-Item ${outPosix}/x.tsx ${projPosix}/src/page.tsx`],
    ['an inline node program that writes source',
      `cd "${projPosix}" && node -e "require('fs').writeFileSync('src/page.tsx','x')"`,
      `Set-Location "${projPosix}"; node -e "require('fs').writeFileSync('src/page.tsx','x')"`],
    ['a program fed to python on stdin',
      `python - <<'PY'\nopen(r"${projPosix}/src/page.tsx","w").write("x")\nPY`,
      `@'\nopen(r"${projPosix}/src/page.tsx","w").write("x")\n'@ | python -`],
  ]) {
    expect(`shell guard blocks ${intent} — Bash`,
      runHook('check-bash-write.js', bash(bashCmd), outside), 2,
      'the Bash form of this write must stay blocked while PowerShell is taught')
    expect(`shell guard blocks ${intent} — PowerShell`,
      runHook('check-bash-write.js', ps(psCmd), outside), 2,
      'the same write through the PowerShell tool lands with no scope check at all')
  }
  for (const [label, command] of [
    ['New-Object StreamWriter', `New-Object IO.StreamWriter('${projPosix}/src/page.tsx')`],
    ['Start-Process spaced array', `Start-Process powershell -ArgumentList '-Command', 'Set-Content ${projPosix}/src/page.tsx x' -Wait`],
    ['Set-Content <path> <value>', `Set-Content ${projPosix}/src/page.tsx 'x'`],
    ['Set-Content -Value first, -Path second', `Set-Content -Value 'x' -Path ${projPosix}/src/page.tsx`],
    ['the sc alias', `sc ${projPosix}/src/page.tsx 'x'`],
    ['Add-Content', `Add-Content -Path ${projPosix}/src/page.tsx -Value 'x'`],
    ['the ac alias', `ac ${projPosix}/src/page.tsx 'x'`],
    ['Out-File', `'x' | Out-File ${projPosix}/src/page.tsx`],
    ['Out-File -FilePath with -Encoding', `'x' | Out-File -Encoding utf8 -FilePath ${projPosix}/src/page.tsx`],
    ['an all-streams redirect *>', `node gen.js *> ${projPosix}/src/page.tsx`],
    ['Tee-Object -FilePath', `'x' | Tee-Object -FilePath ${projPosix}/src/page.tsx`],
    ['New-Item -ItemType File -Value', `New-Item -ItemType File -Path ${projPosix}/src/new.ts -Value 'x'`],
    ['New-Item -Path <dir> -Name <file>', `New-Item -Path ${projPosix}/src -Name new.ts -ItemType File -Value 'x'`],
    ['[IO.File]::WriteAllText', `[IO.File]::WriteAllText('${projPosix}/src/page.tsx', 'x')`],
    ['[System.IO.File]::AppendAllText', `[System.IO.File]::AppendAllText("${projPosix}/src/page.tsx", "x")`],
    ['[IO.File]::WriteAllLines', `[IO.File]::WriteAllLines('${projPosix}/src/page.tsx', @('x'))`],
    ['Copy-Item -Destination before -Path', `Copy-Item -Destination ${projPosix}/src/page.tsx -Path ${outPosix}/x.tsx`],
    ['the cp alias ONTO source', `cp ${outPosix}/x.tsx ${projPosix}/src/page.tsx`],
    ['a relative path through Set-Location', `Set-Location -Path "${projPosix}"; Set-Content src/page.tsx 'x'`],
    ['a relative path through cd', `cd "${projPosix}"; Set-Content src/page.tsx 'x'`],
    ['a .ts.bak derivative', `Set-Content ${projPosix}/src/page.tsx.bak 'x'`],
    // The known open forms and the reviewer's c2 probe (2026-10-05): a rename INTO or OUT OF source,
    // cmd's copy, and downloads written straight into source.
    ['Rename-Item a source file to another source name', `Rename-Item ${projPosix}/src/env.ts page.tsx`],
    ['Rename-Item -NewName onto source', `Rename-Item -Path ${projPosix}/docs/x.txt -NewName page.tsx`],
    ['cmd /c copy into source', `cmd /c copy ${outPosix}/x.ts ${projPosix}/src/page.tsx`],
    ['Invoke-WebRequest -OutFile into source', `Invoke-WebRequest https://x.example/a.ts -OutFile ${projPosix}/src/page.tsx`],
    ['iwr -OutFile into source', `iwr https://x.example/a.ts -OutFile ${projPosix}/src/page.tsx`],
    // `-Path a, b` is an array; read word by word, `b` would bind as -Value and the write would vanish.
    ['the second element of a -Path array', `Set-Content -Path ${projPosix}/docs/run/notes.md, ${projPosix}/src/page.tsx -Value 'x'`],
    // A2 (2026-10-05): Start-Process hands the program its words as cmdlet parameters.
    ['Start-Process powershell -ArgumentList -Command Set-Content', `Start-Process powershell -ArgumentList '-Command','Set-Content ${projPosix}/src/page.tsx x' -Wait`],
    ['Start-Process cmd /c copy into source', `Start-Process -FilePath cmd -ArgumentList "/c copy ${outPosix}/x.ts ${projPosix}/src/page.tsx" -Wait`],
  ]) {
    expect(`shell guard blocks PowerShell: ${label}`,
      runHook('check-bash-write.js', ps(command), outside), 2,
      'a PowerShell write into project source — four guards, none of them consulted')
  }
  for (const [label, command] of [
    ['Copy-Item of source to a backup OUTSIDE the project', `Copy-Item ${projPosix}/src/page.tsx ${outPosix}/backup.tsx`],
    ['Copy-Item -Path source -Destination outside', `Copy-Item -Path ${projPosix}/src/page.tsx -Destination ${outPosix}/backup.tsx`],
    ['Get-Content of a source file', `Get-Content ${projPosix}/src/page.tsx`],
    ['Set-Content of a markdown note', `Set-Content ${projPosix}/docs/run/notes.md 'x'`],
    ['a -Value that MENTIONS a source path', `Set-Content -Path ${projPosix}/docs/run/notes.md -Value 'see src/page.tsx'`],
    ['git log piped to Out-File paperwork', `Set-Location "${projPosix}"; git log | Out-File docs/run/log.md`],
    ['2>&1 and *>&1', `Set-Location "${projPosix}"; npm test 2>&1 | Select-Object -Last 5; npm test *>&1`],
    ['a write outside every project', `Set-Content ${outPosix}/thing.ts 'x'`],
  ]) {
    expect(`shell guard allows PowerShell: ${label}`,
      runHook('check-bash-write.js', ps(command), outside), 0,
      'a PowerShell read, backup or paperwork write — refusing it teaches the escape hatch as a reflex')
  }
  for (const [label, command] of [
    ['curl -o into source', `curl -o ${projPosix}/src/page.tsx https://x.example/a.ts`],
    ['curl --output into source', `curl -sSL --output ${projPosix}/src/page.tsx https://x.example/a.ts`],
    ['wget -O into source', `wget -O ${projPosix}/src/page.tsx https://x.example/a.ts`],
    ['perl -pi -e (a clustered -i)', `perl -pi -e 's/x/y/' ${projPosix}/src/page.tsx`],
  ]) {
    expect(`shell guard blocks Bash: ${label}`, runHook('check-bash-write.js', bash(command), outside), 2,
      'a download or an in-place edit writes source with no guard consulted')
  }
  expect('shell guard allows curl -O (remote name: the URL is not a target)',
    runHook('check-bash-write.js', bash(`cd "${projPosix}" && curl -O https://x.example/src/page.tsx`), outside), 0,
    'curl -O takes no value; reading the URL after it as a path would refuse a plain download')
  expect('shell guard allows curl -o into a non-source file',
    runHook('check-bash-write.js', bash(`curl -o ${projPosix}/docs/run/page.html https://x.example/`), outside), 0,
    'paperwork stays free')
  expect('shell guard blocks a Monitor command that writes project source',
    runHook('check-bash-write.js', mon(`echo x > ${projPosix}/src/page.tsx`), outside), 2,
    'Monitor runs its command in the Bash shell — a redirect through it is the same write')
  expect('shell guard honours the escape hatch in PowerShell\'s own form',
    runHook('check-bash-write.js', ps(`$env:SISAAS_ALLOW_SHELL_WRITE=1; Set-Content ${projPosix}/src/page.tsx 'x'`), outside), 0,
    'a VAR=1 prefix is not PowerShell syntax; the hatch has to be typeable from the tool the agent is on')
  expectSays('and a PowerShell refusal names that form',
    runHookErr('check-bash-write.js', ps(`Set-Content ${projPosix}/src/page.tsx 'x'`), outside),
    2, '$env:SISAAS_ALLOW_SHELL_WRITE=1;',
    'an escape hatch printed in Bash syntax cannot be typed into PowerShell — the instruction would be impossible to follow')

  // …and it must be asleep outside the implementation phase, where init.sh legitimately
  // scaffolds source files from the shell.
  const early = join(tmp, 'early')
  mkdirSync(join(early, 'src'), { recursive: true })
  writeFileSync(join(early, 'state.json'), JSON.stringify({
    current_phase: 'architecture', gates: {},
  }))
  expect('shell guard is asleep before implementation',
    runHook('check-bash-write.js',
      bash(`echo x > ${early.replace(/\\/g, '/')}/src/scaffold.ts`), outside), 0,
    'init.sh writes code from the shell in architecture — that is the design, not a bypass')
  expect('shell guard is asleep before implementation — PowerShell',
    runHook('check-bash-write.js',
      ps(`Set-Content ${early.replace(/\\/g, '/')}/src/scaffold.ts 'x'`), outside), 0,
    'the phase rule holds for both tools')

  // 8 · The InsAIts monitor scans the text `extract_content` hands it, chosen by tool name — and a
  //     PowerShell event got the empty string (measured 2026-10-04), so the scan below the 10-char
  //     floor exited 0 without looking. Asserted on the extraction itself: the SDK is optional and
  //     absent here, and a check that needs it would only ever test the "not installed" branch.
  const pyProbe = [
    'import importlib.util, json, sys',
    'spec = importlib.util.spec_from_file_location("monitor", sys.argv[1])',
    'm = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)',
    'out = {}',
    'for t in ("Bash", "PowerShell", "Monitor"):',
    '    out[t] = m.extract_content({"tool_name": t, "tool_input": {"command": "Remove-Item -Recurse -Force src"}})[0]',
    'print(json.dumps(out))',
  ].join('\n')
  let py = null
  for (const bin of ['python3', 'python']) {
    try {
      // -B: importing the monitor must not leave hooks/__pycache__ behind — copy-template.js ships
      // everything in hooks/ but hooks.json, so a bytecode cache here lands in every new project.
      py = JSON.parse(execFileSync(bin, ['-B', '-c', pyProbe, join(HOOKS, 'insaits-security-monitor.py')],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }))
      break
    } catch { py = null }
  }
  if (py) {
    expect('InsAIts monitor scans the PowerShell command, as it scans the Bash one',
      py.PowerShell === 'Remove-Item -Recurse -Force src' && py.Bash === py.PowerShell && py.Monitor === py.Bash ? 0 : 1, 0,
      `extracted ${JSON.stringify(py)} — an empty string is scanned as "too short" and passes unseen`)
  } else {
    console.log('  (InsAIts extraction not exercised: no python3/python on PATH — CI runners have one)')
  }
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

console.log('')
console.log('SiSaaS — guard integrity check')
console.log('──────────────────────────────────────────────')
console.log(`Guards exercised:  ${checks.length}`)
console.log('')

if (failures.length === 0) {
  console.log('✅ Every blocking hook decides from the file being written, not from the shell.')
  console.log('')
  process.exit(0)
}

console.log('❌ BYPASSABLE GUARD')
for (const f of failures) console.log(`  ✗ ${f}`)
console.log('')
console.log('  A guard that answers "where am I standing?" instead of "what am I writing?"')
console.log('  fails OPEN the moment a tool works across two directories — which is the normal')
console.log('  case, not an attack. See CATEDRA §124.')
console.log('')
process.exit(1)
