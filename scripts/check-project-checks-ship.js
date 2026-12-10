#!/usr/bin/env node
/**
 * SiSaaS — every project-scoped check is installed where it can fire, and provably fires
 *
 * **The defect.** `check-state-claims.js` and `check-buyer-not-competitor.js` examine a PROJECT.
 * Both were wired into this repository's CI, which is not a project: the first found no
 * `state.json`, the second no `Market Intelligence.md`, and both printed an honest "nothing to
 * check" and exited 0 — on every run, since the day they were written. Neither was shipped into
 * generated projects by `copy-template.js`, and neither was named in
 * `template/.github/workflows/sisaas-gates.yml`, the workflow that is meant to outlive the
 * factory. Two mechanisms, correct in every line, installed exclusively where their subject
 * cannot exist.
 *
 * It reads as green diligence, which is what makes it expensive: an area a check paints green is
 * never looked at again (§125), and here the paint came from a check that had never once seen a
 * project.
 *
 * **What this asserts**, for every entry in `scripts/lib/project-checks.js`:
 *
 *   1. the script exists in this repo;
 *   2. the bundle `copy-template.js` GENERATES contains it, so a generated project HAS it;
 *   3. `template/.github/workflows/sisaas-gates.yml` names it, so the project RUNS it;
 *   4. run against its fixture, it exits **1**.
 *
 * (2) and (4) are the ones that cannot be faked, and (2) is executed rather than grepped for a
 * reason: the first version of this check searched `copy-template.js` for the path as a literal
 * string, which passed while the list was hand-written and started failing the moment the list
 * was generated from this same declaration — reporting a defect it had itself just fixed. A
 * check that reads the source of a generator is guessing at its output. So it runs the
 * generator and looks in the bundle. §124: an impossibility claim is where you write a check
 * that RUNS the thing.
 *
 * Exit 0 = every project-scoped check is shipped, invoked, and demonstrably capable of failing.
 */
'use strict'

const fs = require('fs')
const path = require('path')
const os = require('os')
const { spawnSync } = require('child_process')
const { requireScope } = require('./lib/scope')
const { PROJECT_CHECKS } = require('./lib/project-checks')

const ROOT = path.resolve(__dirname, '..')
const COPY_TEMPLATE = path.join(ROOT, 'cli', 'scripts', 'copy-template.js')
const PROJECT_CI = path.join(ROOT, 'template', '.github', 'workflows', 'sisaas-gates.yml')

const failures = []

console.log('')
console.log('SiSaaS — project-scoped checks are installed where they can fire')
console.log('─'.repeat(64))

requireScope('project-scoped checks declared in scripts/lib/project-checks.js', PROJECT_CHECKS.length, 1)

// The two files the wiring lives in. Their absence is a rename, not a pass — without them every
// assertion below would find nothing and report success, which is the exact failure this whole
// check exists to make impossible.
for (const [label, p] of [['cli/scripts/copy-template.js', COPY_TEMPLATE],
                          ['template/.github/workflows/sisaas-gates.yml', PROJECT_CI]]) {
  if (!fs.existsSync(p)) {
    console.log('')
    console.log(`❌ ${label} is missing — the wiring this check reads does not exist.`)
    console.log('   Not a pass: with the file gone, every assertion below would vacuously succeed.')
    console.log('')
    process.exit(1)
  }
}

const projectCI = fs.readFileSync(PROJECT_CI, 'utf-8')

// Generate the bundle and look inside it, rather than reading the generator's source and
// inferring. `cli/template/` is gitignored and regenerated on every build, so this is the same
// operation CI performs anyway, and it is the only way to observe what a project actually gets.
const BUNDLE = path.join(ROOT, 'cli', 'template')
{
  const gen = spawnSync(process.execPath, [COPY_TEMPLATE], { cwd: ROOT, encoding: 'utf-8' })
  if (gen.status !== 0) {
    console.log('')
    console.log('❌ copy-template.js failed — the bundle could not be generated, so nothing here is verifiable.')
    console.log((gen.stderr || gen.stdout || '').trim())
    console.log('')
    process.exit(1)
  }
}

for (const check of PROJECT_CHECKS) {
  const name = path.basename(check.script)
  const abs = path.join(ROOT, check.script)
  const fixture = path.join(ROOT, 'scripts', 'fixtures', check.fixture)
  const problems = []

  if (!fs.existsSync(abs)) problems.push(`${check.script} does not exist in this repo`)

  // Shipped: the bundle must carry it, or the project's CI has nothing to run.
  // v2 bundle ships them under .sisaas/ — that is the path a project runs.
  if (!fs.existsSync(path.join(BUNDLE, '.sisaas', check.script))) {
    problems.push(`the generated bundle has no .sisaas/${check.script} — a project created by ` +
                  `\`sisaas init\` would not have the file its own CI invokes`)
  }

  // Invoked: shipping it and never running it is the same green as not shipping it.
  if (!projectCI.includes(name)) {
    problems.push(`template/.github/workflows/sisaas-gates.yml never names ${name} — ` +
                  `shipped and never run is the same green as absent`)
  }

  // Capable of failing: the only assertion here that reading files cannot fake.
  if (!fs.existsSync(fixture)) {
    problems.push(`fixture scripts/fixtures/${check.fixture}/ is missing — ` +
                  `nothing proves this check can still fail`)
  } else if (fs.existsSync(abs)) {
    let run
    if (check.invocation === 'staged') {
      // Git checks need a real index; escaped fixture data must not itself pollute our diff.
      const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-staged-'))
      try {
        const init = spawnSync('git', ['init', '-q'], { cwd: temp, encoding: 'utf8' })
        if (init.status !== 0) throw new Error(init.stderr)
        for (const [file, content] of Object.entries(JSON.parse(fs.readFileSync(path.join(fixture, 'staged.json'), 'utf8')))) {
          fs.writeFileSync(path.join(temp, file), content)
        }
        const add = spawnSync('git', ['add', '-A'], { cwd: temp, encoding: 'utf8' })
        if (add.status !== 0) throw new Error(add.stderr)
        run = spawnSync(process.execPath, [abs, '--staged'], { cwd: temp, encoding: 'utf8' })
      } finally {
        fs.rmSync(temp, { recursive: true, force: true })
      }
    } else {
      run = check.invocation === 'argv'
        ? spawnSync(process.execPath, [abs, fixture], { cwd: ROOT, encoding: 'utf-8' })
        : spawnSync(process.execPath, [abs], { cwd: fixture, encoding: 'utf-8' })
    }

    if (run.status !== 1) {
      problems.push(`run against its fixture it exited ${run.status}, not 1 — ` +
                    `the check no longer detects the defect it was written for`)
    }

    // A check that fails on its fixture has proved it can say NO. It has not proved it says no
    // to the RIGHT thing. `mustNotName` is the other half: a compliant file inside the same
    // fixture that the run must not mention. Optional, because not every check has an innocent
    // neighbour worth planting — but where one exists, a false positive is worse than a miss:
    // a guard that names compliant code teaches its readers to triage its output, and the next
    // real finding gets triaged away with it. (2026-09-10: check-db-write-errors named a
    // compliant write through a parenthesised type assertion and held a project's CI red.)
    if (check.mustNotName) {
      const planted = path.join(fixture, check.mustNotName)
      const out = (run.stdout || '') + (run.stderr || '')
      if (!fs.existsSync(planted)) {
        problems.push(`its mustNotName file ${check.mustNotName} is not in the fixture — ` +
                      `the negative control does not exist, so nothing proves the check ` +
                      `leaves compliant code alone`)
      } else if (out.includes(check.mustNotName)) {
        problems.push(`it named ${check.mustNotName}, which is the fixture's COMPLIANT file — ` +
                      `a false positive. A guard that names compliant code gets its output ` +
                      `triaged, and the next real finding goes with it`)
      }
    }
  }

  if (problems.length) {
    failures.push({ name, why: check.why, problems })
    console.log(`  ✗ ${name}`)
    for (const p of problems) console.log(`      ${p}`)
  } else {
    console.log(`  ✓ ${name}  ·  shipped · invoked by the project CI · exits 1 on its fixture`)
  }
}

console.log('')

if (failures.length) {
  console.log('❌ A PROJECT-SCOPED CHECK IS NOT INSTALLED WHERE IT CAN FIRE')
  console.log('')
  for (const f of failures) console.log(`   ${f.name} — exists for: ${f.why}`)
  console.log('')
  console.log('   A check that examines a project and runs only in this repository passes forever:')
  console.log('   there is no state.json here and no Market Intelligence.md, so it reports an')
  console.log('   honest "nothing to check" and exits 0. That is not a weaker version of working.')
  console.log('   It is a green light over an area nobody will look at again.')
  console.log('')
  console.log('   Fix by wiring, not by deleting the entry:')
  console.log('     · add the script to REPO_FILES in cli/scripts/copy-template.js')
  console.log('     · add a step naming it to template/.github/workflows/sisaas-gates.yml')
  console.log('     · keep scripts/fixtures/<name>/ failing it')
  console.log('')
  process.exit(1)
}

console.log(`✅ ${PROJECT_CHECKS.length} project-scoped check(s) shipped, invoked, and proven to fail on demand.`)
console.log('')
