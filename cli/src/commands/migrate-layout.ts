import { Command } from 'commander'
import chalk from 'chalk'
import { existsSync, mkdirSync, renameSync, readFileSync, writeFileSync, readdirSync } from 'fs'
import { execSync } from 'child_process'
import { join } from 'path'
import { SISAAS_DIR, isV2Layout } from '../lib/layout'

/**
 * Converts a v1 project (machinery at the root) to layout v2 (machinery under
 * `.sisaas/`) — in place, with plain renames, touching nothing the phases
 * produced: `docs/strategy`, `docs/operations`, `specs/`, `src/`
 * and the git history stay exactly where they are. Renames do not change file
 * content, so every gate seal (sha256 over document BYTES) still verifies —
 * the sealed documents live in docs/, which does not move.
 *
 * Idempotent by construction: each entry moves only if the source exists and
 * the destination does not, so a migration interrupted halfway resumes by
 * running the command again.
 */
const MOVES: Array<[string, string]> = [
  ['state.json',            `${SISAAS_DIR}/state.json`],
  ['CHECKPOINTS.md',        `${SISAAS_DIR}/CHECKPOINTS.md`],
  ['EVIDENCE.md',           `${SISAAS_DIR}/EVIDENCE.md`],
  ['CHECKPOINTS.upgrade.md',`${SISAAS_DIR}/CHECKPOINTS.upgrade.md`],
  ['HANDOFF.md',            `${SISAAS_DIR}/HANDOFF.md`],
  ['facts.json',            `${SISAAS_DIR}/facts.json`],
  ['open-questions.json',   `${SISAAS_DIR}/open-questions.json`],
  ['skills-manifest.json',  `${SISAAS_DIR}/skills-manifest.json`],
  ['progress',              `${SISAAS_DIR}/progress`],
  ['docs/process',          `${SISAAS_DIR}/process`],
  ['templates',             `${SISAAS_DIR}/templates`],
  ['rules',                 `${SISAAS_DIR}/rules`],
  ['mcp-configs',           `${SISAAS_DIR}/mcp-configs`],
  ['scripts',               `${SISAAS_DIR}/scripts`],
  ['hooks',                 `${SISAAS_DIR}/hooks`],
]

export const migrateLayoutCommand = new Command('migrate-layout')
  .description(`Move harness machinery under ${SISAAS_DIR}/ (layout v2) — deliverables and code stay put`)
  .option('--dry-run', 'Show what would move without moving anything')
  .action((opts: { dryRun?: boolean }) => {
    const cwd = process.cwd()

    if (isV2Layout(cwd)) {
      console.log(chalk.green(`  ✓ Already layout v2 — machinery is under ${SISAAS_DIR}/, nothing to do`))
      return
    }
    if (!existsSync(join(cwd, 'state.json'))) {
      console.log(chalk.red('  ✗ No state.json here — run this at the root of a SiSaaS project'))
      // refusal:by-design operator-knowledge: only the operator knows where their project root is
      process.exit(1)
    }

    console.log('')
    console.log(chalk.bold.white('  SiSaaS — migrate to layout v2'))
    console.log(chalk.gray(`  Machinery moves under ${SISAAS_DIR}/ · docs/, specs/, src/ and git history do not move`))
    console.log('')

    if (!opts.dryRun) mkdirSync(join(cwd, SISAAS_DIR), { recursive: true })

    let moved = 0
    for (const [from, to] of MOVES) {
      const src = join(cwd, from)
      const dest = join(cwd, to)
      if (!existsSync(src)) continue
      if (existsSync(dest)) {
        console.log(chalk.yellow(`  ⚠ ${to} already exists — ${from} left in place, reconcile by hand`))
        continue
      }
      if (opts.dryRun) {
        console.log(chalk.gray(`  would move ${from} → ${to}`))
      } else {
        renameSync(src, dest)
        console.log(chalk.gray(`  moved ${from} → ${to}`))
      }
      moved++
    }

    // The project's own CI invokes the shipped checks by path — repoint it.
    const wfDir = join(cwd, '.github', 'workflows')
    if (existsSync(wfDir)) {
      for (const f of readdirSync(wfDir).filter(f => /\.ya?ml$/.test(f))) {
        const p = join(wfDir, f)
        const before = readFileSync(p, 'utf-8')
        const after = before.replace(/(node\s+)scripts\//g, `$1${SISAAS_DIR}/scripts/`)
        if (after !== before) {
          if (opts.dryRun) console.log(chalk.gray(`  would repoint scripts/ paths in .github/workflows/${f}`))
          else { writeFileSync(p, after); console.log(chalk.gray(`  repointed scripts/ paths in .github/workflows/${f}`)) }
        }
      }
    }

    // Same reason as in `init`: on Windows the dot does not hide anything —
    // the attribute does.
    if (!opts.dryRun && process.platform === 'win32') {
      for (const entry of [SISAAS_DIR, '.claude', '.github', '.gitignore', '.gitattributes']) {
        try { execSync(`attrib +h "${join(cwd, entry)}"`) } catch { /* cosmetic */ }
      }
    }

    console.log('')
    if (opts.dryRun) {
      console.log(chalk.bold(`  ${moved} item(s) would move. Run without --dry-run to apply.`))
    } else {
      console.log(chalk.green(`  ✓ Layout v2 — ${moved} item(s) moved.`))
      console.log(chalk.gray('    Verify the seals survived the move (they must — documents did not move):'))
      console.log(chalk.cyan('      sisaas gate verify'))
      console.log(chalk.gray('    Then commit the rename as its own commit, so history stays legible.'))
    }
    console.log('')
  })
