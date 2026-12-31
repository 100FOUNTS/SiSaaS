#!/usr/bin/env node
/**
 * SiSaaS — Phase knowledge and Stage 0 (CATEDRA §187)
 *
 * Two failures with one cause: text nobody executes goes on saying what stopped being true.
 *
 *   1. **Phase files nobody reads.** Seventeen files under `.sisaas/process/phases/` described
 *      phases whose agents had moved on: one froze the backlog a gate early, one sent `viability`
 *      back to `refinement`, one gave the wrong breach deadline. No agent opened thirteen of
 *      them, so nothing contradicted them, and AGENTS.md still sent every session there. A phase
 *      file now ships only while an agent or a skill names it, and a pointer to a phase file must
 *      resolve on the path a project really has.
 *   2. **A Stage 0 nothing waited for.** `backlog` designed the cheap experiment and no gate, hook
 *      or later phase mentioned it, so an MVP could be built with the experiment never run. The
 *      commands the agents are given are extracted from their prompts and run here against the
 *      built CLI. How it holds follows `gate_mode`: under `human` the crossing refuses until the
 *      founder answers; under `assisted` and `auto` the assumed position is enough to sign, so
 *      there is no extra stop, but the review and the signature must both say what is accepted.
 *   3. **A prompt that stops in a mode that said not to.** `ss-run` told `auto` to sign and go on
 *      while `ss-leader` told every mode to wait. The sentences that stop a run must name the mode.
 *
 * What this does not prove: that an agent obeys its prompt, or that a phase file is right.
 *
 * Exit 1 = an orphan or unresolvable phase file, or the Stage 0 commands do not hold the gate.
 */
'use strict'

const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { requireScope } = require('./lib/scope')
const { CLI, distProblem } = require('./lib/cli-surface')

const ROOT = path.join(__dirname, '..')
const PROCESS = 'template/.sisaas/process'
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const errors = []

// ── 1. Phase files ───────────────────────────────────────────────────────────────────────────

const shipped = fs.readdirSync(path.join(ROOT, PROCESS, 'phases')).filter(f => f.endsWith('.md'))
requireScope('phase knowledge files', shipped.length)

const sources = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--', 'agents', 'skills', 'hooks', 'template'],
  { cwd: ROOT, encoding: 'utf8' }).split('\n')
  .filter(f => /\.(md|js|json|ya?ml|sh)$/.test(f) && fs.existsSync(path.join(ROOT, f)))
requireScope('prompts, hooks and template files', sources.length, 50)

const readers = new Map(shipped.map(f => [f, []]))
for (const file of sources) {
  read(file).split('\n').forEach((line, i) => {
    for (const [, dir, name] of line.matchAll(/([\w./-]*\/)?(phase-(?:\d{2}b?|grants)[\w-]*\.md)/g)) {
      const where = `${file}:${i + 1}`
      // With a directory it must be the installed path; bare, the name must exist in either place.
      const candidates = dir ? [path.posix.join('template', dir, name)] : [`${PROCESS}/phases/${name}`, `${PROCESS}/${name}`]
      if (!candidates.some(c => fs.existsSync(path.join(ROOT, c)))) {
        errors.push(`${where} points at ${dir || ''}${name}, which no project has`)
      } else if (/^(agents|skills)\//.test(file)) readers.get(name)?.push(where)
    }
  })
}
for (const [file, by] of readers) {
  // Skills are bound by agents; a declaration here is one check-skill-contract never sees.
  if (/^\s*(?:Primary|Secondary|Conditional):/m.test(read(`${PROCESS}/phases/${file}`))) errors.push(`${PROCESS}/phases/${file} declares skills: only an agent's "Skills to activate" does`)
  if (!by.length) errors.push(`${PROCESS}/phases/${file} is named by no agent or skill: move what is unique into the phase's agent, or point the agent at it`)
}

// ── 2. Stage 0 holds the crossing ────────────────────────────────────────────────────────────

const words = command => [...command.matchAll(/"([^"]*)"|(\S+)/g)].map(m => m[1] ?? m[2])

/** The one-line `sisaas ask <verb> --id stage-0-result …` this prompt gives, as argv. */
function stage0Command(file, verb) {
  const found = read(file).match(new RegExp(`sisaas (ask ${verb} --id stage-0-result[^\`\\n]*)`))
  if (!found) errors.push(`${file} never gives \`sisaas ask ${verb} --id stage-0-result …\``)
  return found && words(found[1])
}

const commands = {
  register: stage0Command('agents/ss-backlog.md', 'add'),
  assume: stage0Command('agents/ss-refinement.md', 'assume'),
  reopen: stage0Command('agents/ss-leader.md', 'add'),
  answer: stage0Command('agents/ss-leader.md', 'answer'),
}

if (Object.values(commands).every(Boolean)) {
  const stale = distProblem()
  if (stale) { console.error([].concat(stale).join('\n')); process.exit(1) }

  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-stage0-'))
  try {
    const env = { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: home, GIT_CONFIG_NOSYSTEM: '1', NO_COLOR: '1' }
    const cli = (cwd, args) => {
      const r = spawnSync(process.execPath, [CLI, ...args], { cwd, env, encoding: 'utf8' })
      return { code: r.status, out: `${r.stdout}${r.stderr}` }
    }
    // The default profile is the fast one: it stops only where no agent may sign, and init says so.
    const fast = cli(home, ['init', 'fast', '--skip-git', '--no-gh'])
    const chosen = fast.code === 0 ? JSON.parse(fs.readFileSync(path.join(home, 'fast', '.sisaas', 'state.json'), 'utf8')) : {}
    if (chosen.profile !== 'fast' || chosen.gate_mode !== 'auto') errors.push(`the default init gives profile ${chosen.profile}, gate_mode ${chosen.gate_mode}: expected fast, auto`)
    if (!/an agent signs[^\n]*legal/i.test(fast.out)) errors.push('the default init does not say that an agent signs gates such as legal')
    // Asking for MORE human signatures than the profile needs no defence.
    const stricter = cli(home, ['init', 'stricter', '--skip-git', '--no-gh', '--gate-mode', 'assisted'])
    if (stricter.code !== 0) errors.push('init --gate-mode assisted demands a --reason for adding human signatures')
    for (const mode of ['human', 'assisted', 'auto']) {
      const expect = (what, ok, r) => { if (!ok) errors.push(`Stage 0 (${mode}): ${what}\n      exit ${r.code}: ${r.out.trim().slice(0, 600)}`) }
      const init = cli(home, ['init', mode, '--skip-git', '--no-gh', '--profile', 'balanced'])
      expect('the fixture project was not created', init.code === 0, init)
      if (init.code !== 0) continue
      const project = path.join(home, mode)
      const sisaas = path.join(project, '.sisaas')
      const statePath = path.join(sisaas, 'state.json')
      const state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
      for (const gate of Object.keys(state.gates)) {
        if (gate === 'transition') break
        state.gates[gate] = 'approved'
      }
      state.gates.refinement = 'approved'
      state.gates.viability = 'approved'
      state.backlog_state = 'reconciled'
      state.gate_mode = mode
      fs.writeFileSync(statePath, JSON.stringify(state, null, 2))
      // Only the question may decide this fixture, so the checklist itself is already evaluated.
      fs.rmSync(path.join(sisaas, 'EVIDENCE.md'), { force: true })
      fs.writeFileSync(path.join(sisaas, 'CHECKPOINTS.md'),
        '# Checkpoints\n\n## Transition Gate — the crossing into build\n\n- [x] Backlog reconciled\n')

      const cross = () => cli(project, ['gate', 'approve', '--phase', 'transition'])
      const run = name => { const r = cli(project, commands[name]); expect(`the ${name} command failed`, r.code === 0, r) }
      const held = when => { const r = cross(); expect(`the crossing was not held ${when}`, r.code === 1 && r.out.includes('stage-0-result'), r) }

      run('register')
      held('after backlog registered it')
      run('assume')
      if (mode === 'human') {
        // `refinement` had to assume a position to be signed; here that must not answer the crossing.
        run('reopen')
        held('after the leader asked again')
        run('answer')
        const signed = cross()
        expect('the crossing still refuses after the founder answered', signed.code === 0, signed)
      } else {
        // One stop, not two: the signature is the decision, so it must show what it accepts.
        const position = commands.assume[commands.assume.indexOf('--position') + 1]
        const review = cli(project, ['gate', 'review', '--phase', 'transition'])
        expect('the review does not show the assumed position being accepted', review.out.includes(position), review)
        const signed = cross()
        expect('the assumed position still stops the crossing', signed.code === 0, signed)
        expect('the signature does not say what it accepted', signed.out.includes(position), signed)
      }
    }
  } finally { fs.rmSync(home, { recursive: true, force: true }) }
}

// ── 3. A sentence that stops the run names the mode it stops ─────────────────────────────────

const STOPS = [
  ['agents/ss-leader.md', /^.*(?:Every phase requires explicit human approval|WAIT for human approval).*$/gm],
  ['agents/ss-leader.md', /^.*PAUSE in ALL modes.*$/gm],
  ['agents/ss-spec-author.md', /^.*(?:Do not continue until ss-leader reports human approval|without human approval of every spec file).*$/gm],
  ['template/AGENTS.md', /^.*Never advance to the next phase without the human approving the gate\..*$/gm],
]
for (const [file, stop] of STOPS) {
  for (const [line] of read(file).matchAll(stop)) {
    if (!/`(?:human|assisted|auto|supervised|semi|autonomous)`/.test(line)) errors.push(`${file} stops in every mode: "${line.trim()}"`)
  }
}

console.log('SiSaaS — Phase knowledge and Stage 0')
if (errors.length) {
  for (const e of errors) console.error(`  ❌ ${e}`)
  console.error(`\n${errors.length} problem(s). CATEDRA §187.`)
  process.exit(1)
}
console.log(`✓ ${shipped.length} phase files, each named by an agent or skill; Stage 0 holds the crossing under human and adds no stop under assisted or auto.`)
