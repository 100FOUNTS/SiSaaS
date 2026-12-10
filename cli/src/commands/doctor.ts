import { recoverUpgrade } from '../lib/upgrade-journal'
import { Command } from 'commander'
import { statePath as layoutStatePath } from '../lib/layout'
import chalk from 'chalk'
import { execSync, spawnSync } from 'child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'fs'
import { join, relative } from 'path'
import { homedir, freemem } from 'os'
import { createHash } from 'crypto'
import { harnessRoot } from '../lib/state'
import { installDrift } from '../lib/install-drift'
import { clients, clientTarget, registration } from '../lib/setup-config'
import { collectChanges, modifiedGuard, printModifiedGuards } from './upgrade'
import { findTemplateDir } from '../lib/upgrade-scope'

/** Every file under `dir`, as paths relative to it. Skips nothing — a roster is all of its files. */
function walk(dir: string, base = dir): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...walk(p, base))
    else if (statSync(p).isFile()) out.push(relative(base, p).split('\\').join('/'))
  }
  return out
}

function sha(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

/**
 * `failWord` exists because "missing" is the wrong word for half the rows. A drifted file is
 * present and wrong, which is a different problem from an absent one and points at a different
 * fix — the two sync rows below said "missing 16 file(s) differ" until 2026-09-10.
 */
function check(label: string, ok: boolean, detail?: string, failWord = 'missing'): void {
  const icon   = ok ? chalk.green('✓') : chalk.red('✗')
  const status = ok ? chalk.green('ok') : chalk.red(failWord)
  const suffix = detail ? chalk.gray(`  ${detail}`) : ''
  console.log(`  ${icon}  ${chalk.white(label.padEnd(30))} ${status}${suffix}`)
}

function warn(label: string, detail?: string): void {
  const suffix = detail ? chalk.gray(`  ${detail}`) : ''
  console.log(`  ${chalk.yellow('⚠')}  ${chalk.white(label.padEnd(30))} ${chalk.yellow('warning')}${suffix}`)
}

function runCmd(cmd: string): string | null {
  try {
    return execSync(cmd, { stdio: ['pipe','pipe','pipe'] }).toString().trim()
  } catch { return null }
}

// check-parallel-lists.js verifies this against skills/ on disk — doctor
// omitted five real skills (discover, audit, clean-arch, solution-design,
// harness-apply) and reported a complete installation while blind to them.
const NATIVE_SKILLS = [
  'ss-new', 'ss-run', 'ss-status', 'ss-sdd',
  'ss-architecture', 'ss-backlog', 'ss-market-research',
  'ss-security', 'ss-seo', 'ss-learn', 'ss-discover', 'ss-audit',
  'ss-clean-arch', 'ss-solution-design', 'ss-harness-apply',
]

const ECOSYSTEM_SKILLS = [
  'n8n-workflow-patterns', 'n8n-node-configuration', 'n8n-code-javascript', 'n8n-expression-syntax',
  'odoo-19', 'odoo-development',
  'fastapi-python', 'golang-backend-development',
  'rag-implementation', 'stripe-payments',
  'devops-engineer', 'legacy-modernizer', 'process-mapping',
  'domain-iot',
  'brand-identity', 'copywriting', 'meta-ads', 'google-ads',
  'public-relations', 'press-release', 'social-media-marketing',
]

export const doctorCommand = new Command('doctor')
  .description('Check that your environment is ready for SiSaaS')
  .action(() => {
    if (!recoverUpgrade(process.cwd())) return
    const skillsDir = join(homedir(), '.claude', 'skills')
    const cwd = process.cwd()

    console.log('')
    console.log(chalk.bold.white('  SiSaaS — Environment check'))
    console.log(chalk.gray('  ' + '─'.repeat(44)))
    console.log('')

    const registrations = clients.filter(client => [false, true].some(global =>
      registration(clientTarget(client, cwd, global), cwd) === 'registered'))
    console.log(`  MCP clients registered for this project: ${registrations.join(', ') || 'none'}`)
    console.log('')

    // ── Runtime ──────────────────────────────────────────────────────────────
    console.log(chalk.bold('  Runtime'))

    const nodeVersion = runCmd('node --version')
    const nodeOk = !!nodeVersion && parseInt(nodeVersion.replace('v','')) >= 18
    check('Node.js ≥ 18', nodeOk, nodeVersion ?? undefined)

    // Headroom, in the same units `hooks/check-heavy-command.js` refuses on. That guard is
    // right to refuse — but it refuses an AGENT, mid-turn, and the orchestrator who decides
    // whether to launch agents at all never sees the number until one comes back empty.
    // the field run, 2026-09-07: an implementer sat on that refusal for two hours while a browser and
    // an IDE held 7.6 GB. `doctor` is where a leader looks before spending an hour of work.
    const freeMb = Math.round(freemem() / (1024 * 1024))
    const FLOOR = Number(process.env.SISAAS_HEAVY_MIN_FREE_MB ?? 1536)
    if (freeMb >= FLOOR) check('machine headroom', true, `${freeMb} MB free (floor ${FLOOR} MB)`)
    else warn('machine headroom',
      `${freeMb} MB free, below the ${FLOOR} MB floor — heavy commands WILL be refused. ` +
      'Close what is holding memory before launching agents; it is usually a browser or an IDE, ' +
      'not this harness.')

    const gitName  = runCmd('git config user.name')
    const gitEmail = runCmd('git config user.email')
    check('git user.name', !!gitName, gitName ?? undefined)
    check('git user.email', !!gitEmail, gitEmail ?? undefined)

    // ── SiSaaS native skills ─────────────────────────────────────────────────
    console.log('')
    console.log(chalk.bold('  SiSaaS native skills (required)'))

    // Native skills ship as ONE plugin directory — `~/.claude/skills/sisaas/skills/<name>/` —
    // and postinstall deletes the legacy per-skill copies (`~/.claude/skills/ss-run/`) on
    // purpose, because two editable copies is the drift this project keeps paying for. This
    // check looked only at the legacy location, so a correct installation reported all 15
    // native skills missing and told the founder to run install.sh, which would have changed
    // nothing. Plugin location first; the legacy one is accepted for a pre-plugin install.
    const pluginDir = join(skillsDir, 'sisaas')
    let nativeMissing = 0
    for (const skill of NATIVE_SKILLS) {
      const present = existsSync(join(pluginDir, 'skills', skill, 'SKILL.md')) || existsSync(join(skillsDir, skill))
      if (!present) nativeMissing++
      check(skill, present)
    }
    if (nativeMissing > 0) {
      console.log(chalk.yellow(`\n  ${nativeMissing} skill(s) missing — run: node scripts/postinstall.js (or bash install.sh) in the SiSaaS repo`))
    }

    // ── Installed copy vs the harness repo this CLI runs from ───────────────
    //
    // Claude Code invokes phase agents from the INSTALLED plugin, never from the repo. When the
    // CLI is linked to a checkout (`npm link`), the two can silently diverge: the repo moved on,
    // the installed roster stayed. Found frozen seven weeks once; found four days behind — across
    // a layout change — on the first project after that. A version stamp cannot see it: both
    // sides said 1.0.0. Content can. Only meaningful when the repo is reachable from the CLI.
    const repo = harnessRoot()
    // One implementation, shared with `story start`, which refuses on this rather than reporting
    // it — the drift is only expensive at the moment an agent is dispatched.
    const installed = installDrift(process.cwd())
    if (installed) {
      const { files: drift, repo } = installed
      console.log('')
      console.log(chalk.bold('  Installed plugin vs harness repo'))
      if (drift.length === 0) {
        check('agents/ skills/ hooks/ in sync', true, repo)
      } else {
        check('agents/ skills/ hooks/ in sync', false, `${drift.length} file(s) differ`, 'stale')
        for (const d of drift.slice(0, 8)) console.log(chalk.gray(`       ${d}`))
        if (drift.length > 8) console.log(chalk.gray(`       … and ${drift.length - 8} more`))
        console.log(chalk.yellow(`\n  The phase agents Claude Code runs are the INSTALLED ones. Sync: node scripts/postinstall.js`))
      }
    }

    // ── The project's own harness files, against the template ────────────────
    //
    // The section above compares the INSTALLED plugin against the harness repo — the agent briefs
    // Claude Code loads. This asks the other half: is the copy INSIDE this project current?
    //
    // A project carries its own `.sisaas/scripts/`, `.claude/hooks/` and gates workflow, copied at
    // `init` and refreshed only by `sisaas upgrade`. Nothing refreshes them on its own, and nothing
    // reports the gap unless somebody runs upgrade — which is the same "nobody ran the command"
    // failure that let the installed plugin sit two days stale.
    //
    // Measured 2026-09-10 on the field run: FIVE shipped project checks were absent —
    // check-db-write-errors, check-ingestion-floors, check-migration-numbers, check-spec-complete
    // and check-story-counts — alongside a stale check-bash-write.js, which had been strengthened
    // that morning precisely because an agent had walked through the gap it left. Every one of
    // those exists because something broke once, and none of them was running here.
    let modifiedGuardCount = 0
    if (existsSync(layoutStatePath(cwd))) {
      const templateDir = findTemplateDir()
      if (templateDir) {
        console.log('')
        console.log(chalk.bold('  This project vs the template'))
        let changes: ReturnType<typeof collectChanges> = []
        try { changes = collectChanges(templateDir, cwd) } catch { changes = [] }
        const guards = changes.filter(modifiedGuard)
        modifiedGuardCount = guards.length
        if (modifiedGuardCount) {
          printModifiedGuards(guards)
          console.log(chalk.gray('  Preview all harness changes with sisaas upgrade --dry-run.'))
          process.exitCode = 1
        }
        const missing = changes.filter(c => c.kind === 'new')
        if (changes.length === 0) {
          check('.sisaas/ .claude/ + gates workflow', true, templateDir)
        } else {
          check('.sisaas/ .claude/ + gates workflow', false,
                `${changes.length} file(s) differ, ${missing.length} absent entirely`, 'stale')
          for (const c of changes.slice(0, 8)) {
            console.log(chalk.gray(`       ${(c.kind === 'new' ? 'ABSENT' : c.kind).padEnd(8)} ${c.rel}`))
          }
          if (changes.length > 8) console.log(chalk.gray(`       … and ${changes.length - 8} more`))
          console.log('')
          console.log(chalk.yellow('  A check that is absent cannot fail. Refresh: sisaas upgrade'))
        }
      }
    }

    // ── Optional extras ──────────────────────────────────────────────────────
    console.log('')
    console.log(chalk.bold('  Optional (used only by specific phases or skills)'))
    console.log(chalk.gray('  Not required to get started — install on demand when a phase needs them.'))
    console.log('')

    let pythonBin: string | null = null
    for (const bin of ['python3', 'python']) {
      const v = runCmd(`${bin} --version`)
      if (v) { pythonBin = bin; break }
    }
    check('Python 3.9+ (Phase 11+)', !!pythonBin, pythonBin ? runCmd(`${pythonBin} --version`) ?? undefined : 'install python3')

    if (pythonBin) {
      const insaits = spawnSync(pythonBin, ['-c', 'import insa_its'], { stdio: 'pipe' })
      const hasInsaits = insaits.status === 0
      check('insa-its (Phase 11+)', hasInsaits, hasInsaits ? undefined : 'run: pip install insa-its')
    }

    let ecoMissing = 0
    for (const skill of ECOSYSTEM_SKILLS) {
      const present = existsSync(join(skillsDir, skill))
      if (!present) ecoMissing++
      check(skill, present)
    }
    if (ecoMissing > 0) {
      console.log(chalk.gray(`\n  ${ecoMissing} optional skill(s) not installed — run: bash install.sh (or npx skills add <repo>@<skill> -g -y)`))
    }

    // ── Project state ────────────────────────────────────────────────────────
    const statePath = layoutStatePath(cwd)
    if (existsSync(statePath)) {
      console.log('')
      console.log(chalk.bold('  Project (current directory)'))
      try {
        const state = JSON.parse(require('fs').readFileSync(statePath, 'utf-8'))
        check('state.json valid', true, `phase ${state.current_phase} — ${state.project || 'unnamed'}`)
        // Raw read (deliberate — doctor diagnoses the file as it sits on disk),
        // so accept both the current key and the pre-rename one a legacy
        // project may still carry. Reading only the old key reported the gate
        // as pending in 100% of projects, including ones long past it.
        const tGate = state.gates?.transition ?? state.gates?.transition_harness_2 ?? 'pending'
        const insaitsReady = tGate === 'approved' || tGate === 'skipped'
        if (insaitsReady) {
          check('Transition Gate', true, 'code writing enabled')
        } else {
          warn('Transition Gate', `${tGate} — code writing blocked until approved`)
        }

        // Is the scope guard actually armed? `check-spec-freeze` enforces a story's
        // CREATE/MODIFY lists only against stories marked `in_progress`. With specs
        // written and nothing marked, it warns at write time and lets the write
        // through — so the guard is off precisely while code is being produced.
        //
        // The hook already says so, but it says it to the AGENT, mid-write, after the
        // file is on disk. The leader — who sets the status and is the only one who
        // can arm it — finds out only when an implementer trips over it. the field run,
        // 2026-09-07: two implementers ran against unarmed contracts because the
        // leader told them not to touch the shared ledger and then did not set the
        // status itself. This is the line that would have said so beforehand.
        if (state.current_phase === 'implementation') {
          try {
            const list = JSON.parse(require('fs').readFileSync(join(cwd, 'specs', 'feature_list.json'), 'utf-8'))
            const s = list.stories ?? []
            const running = s.filter((x: any) => x.status === 'in_progress').length
            const ready   = s.filter((x: any) => x.status === 'spec_ready').length
            if (running > 0) check('scope guard armed', true, `${running} story(ies) in_progress`)
            else if (ready > 0) warn('scope guard NOT armed',
              `${ready} spec_ready, 0 in_progress — CREATE/MODIFY lists are not enforced`)
          } catch { /* no story list to judge */ }
        }
      } catch {
        check('state.json valid', false, 'parse error')
      }

      // ── The project's own guards vs the harness's ─────────────────────────
      //
      // A project carries ITS OWN copies under `.claude/hooks/`, and its
      // `.claude/settings.json` is what decides which of them ever run. Nothing
      // compared either against the harness. The block above only checks the
      // installed plugin, which is a different directory entirely.
      //
      // the field run, 2026-09-07: `check-bash-write.js` and `check-heavy-command.js` were
      // declared in the harness's `hooks.json` and present in neither the project's
      // hooks directory nor its settings — the project was initialised before those
      // guards existed and nothing re-synced them. So the shell-write guard was
      // absent on the run where an implementer wrote source through the shell, and
      // the heavy-command governor was absent on the machine that froze once from
      // parallel heavy commands, which is the reason that governor exists.
      //
      // Two failures, reported apart, because they are not equally bad: a missing
      // FILE is visible the moment anyone looks in the directory. A file that is
      // present but WIRED TO NOTHING reads as protection and is none.
      if (repo && existsSync(join(cwd, '.claude'))) {
        const declared: { event: string; file: string }[] = []
        try {
          const man = JSON.parse(require('fs').readFileSync(join(repo, 'hooks', 'hooks.json'), 'utf-8'))
          for (const [event, groups] of Object.entries<any>(man.hooks ?? man)) {
            for (const g of groups as any[]) {
              for (const h of g.hooks ?? []) {
                const file = String(h.command).split(/[\\/]/).pop()!.replace(/["']/g, '')
                if (file.endsWith('.js')) declared.push({ event, file })
              }
            }
          }
        } catch { /* no manifest to compare against */ }

        let wiring = ''
        try { wiring = require('fs').readFileSync(join(cwd, '.claude', 'settings.json'), 'utf-8') } catch {}

        const absent: string[] = []
        const unwired: string[] = []
        const stale: string[] = []
        for (const d of declared) {
          const src = join(repo, 'hooks', d.file)
          const dst = join(cwd, '.claude', 'hooks', d.file)
          if (!existsSync(dst)) absent.push(`${d.file} — declared for ${d.event}, not in .claude/hooks/`)
          else if (existsSync(src) && sha(src) !== sha(dst)) stale.push(`${d.file} — differs from the harness copy`)
          if (!wiring.includes(d.file)) unwired.push(`${d.file} — present but .claude/settings.json never calls it`)
        }

        const broken = absent.length + unwired.length
        if (declared.length === 0) {
          // nothing to say
        } else if (broken === 0 && stale.length === 0) {
          check('project guards match the harness', true, `${declared.length} hook(s)`)
        } else {
          check('project guards match the harness', broken === 0,
            `${absent.length} absent · ${unwired.length} unwired · ${stale.length} stale`)
          for (const d of [...absent, ...unwired, ...stale].slice(0, 8)) console.log(chalk.gray(`       ${d}`))
          console.log(chalk.yellow('\n  A guard the project never calls is not a guard, and this drift is'))
          console.log(chalk.yellow('  silent: a project initialised before a guard existed never gets it.'))
          console.log(chalk.gray(`       copy:  ${join(repo, 'hooks')}  →  .claude/hooks/`))
          console.log(chalk.gray(`       wire:  the matching entry in ${join(repo, 'template', '.claude', 'settings.json')}`))
          console.log(chalk.gray('       Merge the wiring by hand — settings.json may hold local choices'))
          console.log(chalk.gray('       that a wholesale copy would discard.'))
        }
      }
    }

    // ── Summary ──────────────────────────────────────────────────────────────
    console.log('')
    console.log(chalk.gray('  ' + '─'.repeat(44)))

    const totalMissing = modifiedGuardCount + nativeMissing + (!nodeOk ? 1 : 0) + (!gitName ? 1 : 0)
    if (totalMissing === 0) {
      console.log(chalk.bold.green('  ✓ Environment ready'))
      if (ecoMissing > 0) {
        console.log(chalk.gray(`  (${ecoMissing} optional skill(s) not installed — see above)`))
      }
    } else {
      console.log(chalk.bold.yellow(`  ⚠  ${totalMissing} required item(s) need attention — see above`))
    }
    console.log('')
  })
