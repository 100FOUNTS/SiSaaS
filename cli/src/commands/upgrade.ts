import {
  writeUpgradeJournal, clearUpgradeJournal, recoverUpgrade, flushUpgradeDestinations,
  discardUpgradeBackup, hasUpgradeJournal, ignoreUpgradeBackups, safeUpgradeOutput, UPGRADE_BACKUP_NAME,
} from '../lib/upgrade-journal'
import { Command } from 'commander'
import chalk from 'chalk'
import { existsSync,
         readFileSync, writeFileSync, cpSync, readdirSync, lstatSync, mkdirSync, rmSync, rmdirSync } from 'fs'
import { join, resolve, dirname } from 'path'
import { spawnSync } from 'child_process'
import ora from 'ora'
import { readState, RECORD_FILE, harnessVersion } from '../lib/state'
import { SISAAS_DIR, isV2Layout, statePath as layoutStatePath, evidencePath } from '../lib/layout'
import {
  fileHash, installedManifestContent, installedManifestTemp, INSTALLED_MANIFEST,
  readInstalledHashes, UPGRADE_BACKUPS, writeInstalledManifest,
} from '../lib/installed-manifest'
import {
  blockedParent, CRITERIA_REL, DEAD_ROSTER, findTemplateDir, inUpgradeScope, MCP_MIGRATION_PATHS,
  relativePath, SIDECAR_FILES, UPGRADE_DIRS, UPGRADE_DOCS, UPGRADE_FILES,
} from '../lib/upgrade-scope'
import shipped from '../data/shipped-hashes.json'

const shippedHashes: Record<string, string[]> = shipped

/**
 * How this project's `CHECKPOINTS.md` may be treated — asked of the project, not assumed.
 *
 * **`refresh`** — the project keeps its record in `EVIDENCE.md`, so `CHECKPOINTS.md` is a
 * template and nothing else. It refreshes like every other harness file, which is what the
 * split was FOR: the sidecar mitigation stopped the destruction and froze the criteria on
 * every live project in exchange, and reconciling two 1,200-line files by hand is a task
 * nobody performs.
 *
 * **`sidecar`** — no record file, so the ticks are still inside `CHECKPOINTS.md` and it is
 * the most expensive file in the repo. The new template lands beside it and reconciling stays
 * a human decision, because merging someone's evidence is not a thing a script should guess
 * at. This is the branch every project mid-run takes, and it needs nothing done to it.
 */
type CheckpointsPlan = 'refresh' | 'sidecar'

function checkpointsPlan(projectDir: string): CheckpointsPlan {
  if (!existsSync(evidencePath(projectDir))) return 'sidecar'
  // `refresh` assumes that a project with EVIDENCE.md keeps no ticks in CHECKPOINTS.md. That is
  // the convention, and it is a proxy — the decision was made from "does the record file exist?"
  // instead of from the data about to be overwritten. Measured 2026-10-05 on the dogfood project
  // (commit 6ac99b9): EVIDENCE.md existed, a leader had nonetheless ticked eight implementation
  // items with their evidence straight into CHECKPOINTS.md, and `refresh` took them from 7 to 0
  // without a word. The tick was in the wrong file — and destroying it was still the worse of
  // the two errors, because an unticked box reads exactly like an unchecked one to whoever signs.
  // So the data decides: one tick in the template and it is treated as a record, not refreshed.
  try {
    const criteria = readFileSync(join(projectDir, CRITERIA_REL), 'utf8')
    if (/^\s*[-*]\s*\[[xX~]\]/m.test(criteria)) return 'sidecar'
  } catch { /* no criteria file to protect — refresh lays it down */ }
  return 'refresh'
}

type Classification = 'new' | 'current' | 'stale' | 'modified'
interface UpgradeFile {
  rel: string
  src: string
  dest: string
  hash: string
  before: string | null
  kind: Classification
}

function projectHash(cwd: string, dest: string): string | null {
  // A project-owned link or directory is never evidence of an old harness file.
  if (blockedParent(cwd, dest)) return 'blocked'
  const stat = lstatSync(dest, { throwIfNoEntry: false })
  return stat ? (stat.isFile() ? fileHash(dest) : 'blocked') : null
}

function classifyFiles(templateDir: string, projectDir: string, installed: Record<string, string>): UpgradeFile[] {
  const files: UpgradeFile[] = []

  function checkFile(source: string, rel = source) {
    if (!inUpgradeScope(rel)) return
    const src = join(templateDir, source)
    const dest = join(projectDir, rel)
    if (!lstatSync(src, { throwIfNoEntry: false })?.isFile()) return
    const hash = fileHash(src)
    const before = projectHash(projectDir, dest)
    let kind: Classification = 'modified'
    if (before === null) kind = 'new'
    else if (before === hash) kind = 'current'
    else if (before === installed[rel] || shippedHashes[rel]?.includes(before.slice(0, 16))) kind = 'stale'
    files.push({ rel, src, dest, hash, before, kind })
  }

  function walkDir(rel: string) {
    const src = join(templateDir, rel)
    if (!lstatSync(src, { throwIfNoEntry: false })?.isDirectory()) return
    for (const entry of readdirSync(src, { withFileTypes: true })) {
      const entryRel = `${rel}/${entry.name}`
      if (entryRel === DEAD_ROSTER) continue
      if (entry.isDirectory()) walkDir(entryRel)
      else if (entry.isFile()) checkFile(entryRel)
    }
  }

  if (checkpointsPlan(projectDir) === 'refresh') {
    checkFile(CRITERIA_REL)
  } else {
    for (const [src, dest] of Object.entries(SIDECAR_FILES)) checkFile(src, dest)
  }
  for (const dir  of UPGRADE_DIRS)  walkDir(dir)
  for (const file of UPGRADE_FILES) checkFile(file)
  for (const file of UPGRADE_DOCS)  checkFile(file)
  return files
}

export function collectChanges(templateDir: string, projectDir: string): UpgradeFile[] {
  return classifyFiles(templateDir, projectDir, readInstalledHashes(projectDir)).filter(file => file.kind !== 'current')
}

function takeCommand(rel: string): string {
  const safe = safeUpgradeOutput(rel)
  const arg = /^[a-zA-Z0-9_./-]+$/.test(safe) ? safe : "'" + safe.replace(/'/g, "'\\''") + "'"
  return `sisaas upgrade --take ${arg}`
}

export function modifiedGuard(file: UpgradeFile): boolean {
  return file.kind === 'modified' && file.before !== 'blocked' &&
    (file.rel.startsWith('.claude/hooks/') || /^\.claude\/settings[^/]*\.json$/.test(file.rel))
}

export function printModifiedGuards(files: UpgradeFile[]): void {
  if (!files.length) return
  console.log(chalk.bold.yellow('  ⚠ A guard file differs from every version SiSaaS shipped'))
  console.log(chalk.yellow('    If you did not change it on purpose, restore it with:'))
  for (const file of files) console.log(`    ${takeCommand(file.rel)}`)
}

export const upgradeCommand = new Command('upgrade')
  .description('Update harness files from the installed SiSaaS version')
  .option('-y, --yes', 'Apply planned changes without confirmation')
  .option('--take <path>', 'Replace this modified file (repeatable)', (path: string, paths: string[]) => [...paths, path], [])
  .option('--force', 'Replace all modified harness files')
  .option('--dry-run', 'List classifications without writing any files')
  .action((opts: { yes?: boolean; take: string[]; force?: boolean; dryRun?: boolean }) => {
    const cwd = process.cwd()
    if (opts.dryRun && hasUpgradeJournal(cwd)) {
      console.error('  Interrupted upgrade pending. Run sisaas upgrade to recover before previewing changes.')
      process.exitCode = 1
      return
    }
    if (!opts.dryRun && !recoverUpgrade(cwd)) return

    if (!existsSync(layoutStatePath(cwd))) {
      console.log(chalk.red('  ✗ No state.json found — run this inside a SiSaaS project'))
      // refusal:by-design operator-knowledge: only the operator knows where their project is
      process.exit(1)
    }
    if (!isV2Layout(cwd)) {
      console.log(chalk.red('  ✗ This project uses the pre-2026-08-26 layout (machinery at the root).'))
      console.log(chalk.gray('    Run `sisaas migrate-layout` first — it moves the harness files under'))
      console.log(chalk.gray(`    ${SISAAS_DIR}/ in place, without touching docs/, specs/ or your code.`))
      process.exit(1)
    }

    const state       = readState()
    const templateDir = findTemplateDir()

    if (!templateDir) {
      console.log(chalk.red('  ✗ Template not found — reinstall SiSaaS: bash install.sh'))
      // The bundle is cli/template, assembled by the build (cli/scripts/copy-template.js).
      console.log(chalk.gray('    Or rebuild the bundle in the harness checkout: `npm run build` (in its cli/), then re-run this.'))
      process.exit(1)
    }

    console.log('')
    console.log(chalk.bold.white('  SiSaaS — Upgrade harness'))
    console.log(chalk.gray('  Project: ') + chalk.cyan(safeUpgradeOutput(state.project || '(unnamed)')))
    console.log(chalk.gray('  Template: ') + chalk.gray(safeUpgradeOutput(templateDir)))
    console.log('')

    const installed = readInstalledHashes(cwd)
    const files = classifyFiles(templateDir, cwd, installed)
    const takes = new Set(opts.take.map(path => relativePath(cwd, resolve(cwd, path))))
    for (const rel of takes) {
      if (files.some(file => file.rel === rel)) continue
      console.error(`  Path is outside this upgrade's scope: ${safeUpgradeOutput(rel)}`)
      console.error('  Run sisaas upgrade --dry-run to find the paths you can take.')
      process.exitCode = 1
      return
    }
    const modified = files.filter(file => file.kind === 'modified')
    const blocked = modified.filter(file => file.before === 'blocked')
    const kept = modified.filter(file => file.before === 'blocked' || (!opts.force && !takes.has(file.rel)))
    const changes = files.filter(file => file.kind !== 'current' && !kept.includes(file))
    console.log('  ' + (['new', 'stale', 'modified', 'current'] as const)
      .map(kind => `${files.filter(file => file.kind === kind).length} ${kind}`).join(' · '))
    const ordinary = kept.filter(file => file.before !== 'blocked' && !modifiedGuard(file))
    if (ordinary.length) {
      console.log(chalk.yellow('  Kept — this project changed it'))
      for (const file of ordinary) console.log(`    ${safeUpgradeOutput(file.rel)} — ${takeCommand(file.rel)}`)
    }
    printModifiedGuards(kept.filter(modifiedGuard))
    if (blocked.length) {
      console.log(chalk.yellow('  Kept — non-regular destination or parent'))
      for (const file of blocked) console.log(`    ${safeUpgradeOutput(file.rel)}`)
    }
    if (opts.dryRun) {
      for (const file of modified.filter(file => !kept.includes(file)))
        console.log(`    Would replace modified file: ${safeUpgradeOutput(file.rel)}`)
      return
    }

    // .mcp.json used to be gitignored by `init`; it is committed now, with ${NAME} references
    // (founder ruling 2026-10-05). Planned BEFORE anything is applied: a refusal here — .env.local
    // already holding a NAME with a different value — must leave every file as it was.
    const mcp = mcpMigration(templateDir, cwd, 'plan')
    // refusal:by-design operator-knowledge: only the founder knows which of two keys is the live one (the script names `sisaas upgrade` after reconciling .env.local)
    if (mcp.refused) process.exit(1)
    const mcpWork = mcp.work

    // Said before anything is applied, because it is the one decision in this command that
    // can cost a project its evidence. It is decided by what the files hold, not by a flag.
    if (checkpointsPlan(cwd) === 'refresh') {
      const action = kept.some(file => file.rel === CRITERIA_REL) ? 'kept' : 'refreshed in place'
      console.log(chalk.gray(`  ${CRITERIA_REL}: ${action} — this project keeps its record in ${RECORD_FILE}`))
    } else if (existsSync(evidencePath(cwd))) {
      // The case refresh used to destroy: a record file exists, AND the template carries ticks.
      console.log(chalk.yellow(`  ${CRITERIA_REL}: NOT touched — it carries ticks, although this project keeps its`))
      console.log(chalk.yellow(`  record in ${RECORD_FILE}. Ticks belong there: copy each ticked item, with its evidence,`))
      console.log(chalk.yellow(`  into the matching section of ${RECORD_FILE}, then re-run upgrade to refresh the template.`))
      console.log(chalk.gray('  The new template lands as CHECKPOINTS.upgrade.md meanwhile.'))
    } else {
      console.log(chalk.gray(`  ${CRITERIA_REL}: NOT touched — no ${RECORD_FILE} here, so it still holds this`))
      console.log(chalk.gray(`  project's ticks and evidence. The new template lands as CHECKPOINTS.upgrade.md;`))
      console.log(chalk.gray('  merging it is a human decision.'))
    }
    console.log('')

    // Keep the old baseline for edited files, including those from earlier upgrades.
    for (const file of [...files.filter(file => file.kind === 'current'), ...changes])
      installed[file.rel] = file.hash
    const manifestPath = join(cwd, INSTALLED_MANIFEST)
    const manifest = installedManifestContent(harnessVersion(), installed)
    const manifestBefore = projectHash(cwd, manifestPath)
    const updateManifest = manifestBefore === null || manifestBefore === 'blocked' ||
      readFileSync(manifestPath, 'utf8') !== manifest
    const extra = mcpWork ? MCP_MIGRATION_PATHS.map(p => join(cwd, p)) : []
    const apply = () => applyChanges(changes, () => {
      if (mcpWork && mcpMigration(templateDir, cwd, 'migrate').refused) throw new Error('MCP migration refused')
    }, extra, updateManifest ? manifest : undefined)

    if (changes.length === 0 && !mcpWork) {
      if (updateManifest) {
        // A standalone manifest rename needs no rollback journal or before-images.
        try {
          if (manifestBefore === 'blocked') throw new Error('Destination is not a regular file.')
          writeInstalledManifest(cwd, manifest)
        } catch (error) {
          console.error(safeUpgradeOutput(`Cannot update ${INSTALLED_MANIFEST}: ${(error as Error).message}`))
          console.error('Fix the path and run sisaas upgrade.')
          process.exitCode = 1
        }
      }
      if (!process.exitCode) console.log(chalk.green(kept.length
        ? '  ✓ No harness files to replace'
        : '  ✓ Harness is up to date — nothing to upgrade'))
      return
    }

    if (changes.length) console.log(chalk.bold(`  ${changes.length} file(s) to install:\n`))
    for (const c of changes) {
      const tag = c.kind === 'new' ? chalk.green('  + new') : chalk.yellow('  ~ update')
      console.log(`${tag}  ${safeUpgradeOutput(c.rel)}`)
    }

    console.log('')
    console.log(chalk.gray('  Protected (never touched): state.json · progress/ · specs/ · docs/strategy/ · docs/operations/conventions.md · docs/operations/Architecture*.md · docs/operations/backlog.md'))

    if (existsSync(join(cwd, DEAD_ROSTER))) {
      console.log('')
      console.log(chalk.yellow(`  ⚠ This project carries its own ${DEAD_ROSTER}/ and nothing executes it.`))
      console.log(chalk.gray('    Phase agents run from the installed plugin, invoked as `sisaas:<name>`.'))
      console.log(chalk.gray('    It is no longer refreshed — a maintained copy of an unused roster reads as'))
      console.log(chalk.gray('    the roster. Delete it when you are between runs; nothing depends on it.'))
    }
    console.log('')

    if (!opts.yes) {
      const readline = require('readline').createInterface({ input: process.stdin, output: process.stdout })
      readline.question(chalk.white('  Apply these changes? (y/N) '), (answer: string) => {
        readline.close()
        if (answer.toLowerCase() !== 'y') {
          console.log(chalk.gray('  Upgrade cancelled.'))
          return
        }
        apply()
      })
    } else {
      apply()
    }
  })

/**
 * Runs the template's check-mcp-secrets.js over the project in `--plan` or `--migrate` mode. One
 * implementation — the same script the project's CI and pre-commit run — so what upgrade moves and
 * what the check refuses cannot drift apart. It prints names only, never a value. `work` is true
 * when the plan has something to do (literals to move, or an ignore line to lift).
 */
function mcpMigration(templateDir: string, cwd: string, mode: 'plan' | 'migrate'): { refused: boolean; work: boolean } {
  const script = join(templateDir, SISAAS_DIR, 'scripts', 'check-mcp-secrets.js')
  if (!existsSync(script)) return { refused: false, work: false }
  const r = spawnSync(process.execPath, [script, `--${mode}`], { cwd, encoding: 'utf-8' })
  const out = String(r.stdout || '') + String(r.stderr || '')
  if (out.trim()) process.stdout.write(out.replace(/\n*$/, '\n') + (mode === 'plan' ? '\n' : ''))
  return { refused: r.status !== 0, work: r.status === 0 && /becomes committable|is committable now/.test(out) }
}

function makeBackup(root: string): string {
  for (let timestamp = Date.now(); ; timestamp++) {
    // ISO UTC sorts newest-first and omitting colons keeps the name portable to Windows.
    const backup = join(root, 'upgrade-' + new Date(timestamp).toISOString().replace(/:/g, '-'))
    try {
      mkdirSync(backup, { mode: 0o700 })
      return backup
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
    }
  }
}

function pruneBackups(cwd: string, root: string) {
  const names = readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && UPGRADE_BACKUP_NAME.test(entry.name))
    .map(entry => entry.name).sort().reverse()
  for (const older of names.slice(3)) discardUpgradeBackup(cwd, join(root, older))
}

// Journal the before-images, including absences, before making any project changes.
function applyChanges(changes: UpgradeFile[], migrate: () => void, extra: string[], manifest?: string) {
  const spinner = ora({ text: 'Applying changes…', color: 'cyan' }).start()
  const cwd = process.cwd()
  const root = join(cwd, UPGRADE_BACKUPS)
  const images = new Map<string, string | null>()
  const parents = new Set<string>()
  const attempted: string[] = []
  const manifestPath = join(cwd, INSTALLED_MANIFEST)
  const manifestTemp = manifest === undefined ? undefined : installedManifestTemp(cwd)
  let backup: string | undefined
  let createdBackupRoot = false
  let publishingJournal = false
  let failed = 'before-images'
  try {
    if (hasUpgradeJournal(cwd)) throw new Error('Another upgrade left a journal. Run upgrade again to recover.')
    for (const file of changes) {
      failed = file.rel
      if (projectHash(cwd, file.dest) !== file.before) throw new Error('File changed after planning. Run upgrade again.')
    }
    failed = UPGRADE_BACKUPS
    if (blockedParent(cwd, root)) throw new Error('Backup directory has a non-directory parent.')
    ignoreUpgradeBackups(cwd)
    if (!lstatSync(root, { throwIfNoEntry: false })) {
      mkdirSync(root, { mode: 0o700 })
      createdBackupRoot = true
      // This also keeps legacy projects without a git repository safe if one is created later.
      writeFileSync(join(root, '.gitignore'), '*\n', { flag: 'wx' })
    }
    if (!lstatSync(root).isDirectory()) throw new Error('Backup directory is not a directory.')
    backup = makeBackup(root)
    const destinations = [...changes.map(c => c.dest), ...extra]
    if (manifestTemp) destinations.push(manifestPath, manifestTemp)
    for (const dest of new Set(destinations)) {
      failed = relativePath(cwd, dest)
      if (blockedParent(cwd, dest)) throw new Error('A parent is not a regular directory.')
      const stat = lstatSync(dest, { throwIfNoEntry: false })
      if (stat && !stat.isFile()) throw new Error('Destination is not a regular file.')
      const image = stat ? join(backup, failed) : null
      if (image) cpSync(dest, image, { preserveTimestamps: true })
      images.set(dest, image)
      for (let p = dirname(dest); !existsSync(p); p = dirname(p)) parents.add(p)
    }
    publishingJournal = true
    writeUpgradeJournal(cwd, { version: 1, backup, images: [...images], parents: [...parents], createdBackupRoot })
    for (const c of changes) {
      failed = c.rel
      if (projectHash(cwd, c.dest) !== c.before) throw new Error('File changed after planning. Run upgrade again.')
      attempted.push(c.dest)
      // Unlink before copying so a project hard link cannot rewrite another file.
      rmSync(c.dest, { force: true })
      cpSync(c.src, c.dest)
    }
    failed = 'MCP migration (.mcp.json, .env.local, .gitignore)'
    attempted.push(...extra)
    migrate()
    if (manifestTemp && manifest !== undefined) {
      failed = INSTALLED_MANIFEST
      attempted.push(manifestPath, manifestTemp)
      writeInstalledManifest(cwd, manifest, manifestTemp)
    }
    flushUpgradeDestinations([...images.keys()])
  } catch (err: unknown) {
    const errors: string[] = []
    for (const dest of [...new Set(attempted)].reverse()) {
      try {
        rmSync(dest, { force: true })
        const image = images.get(dest)
        if (image) cpSync(image, dest, { preserveTimestamps: true })
      } catch (restoreErr) { errors.push(`${dest}: ${(restoreErr as Error).message}`) }
    }
    if (attempted.length) {
      for (const p of [...parents].sort((a, b) => b.length - a.length)) {
        try { if (existsSync(p)) rmdirSync(p) } catch (restoreErr) { errors.push(`${p}: ${(restoreErr as Error).message}`) }
      }
    }
    spinner.fail(chalk.red(safeUpgradeOutput(`Upgrade failed at ${failed}: ${(err as Error).message}`)))
    if (errors.length) {
      console.log(chalk.red(safeUpgradeOutput(`  Restoration failed: ${errors.join(', ')}`)))
      console.log(chalk.gray(safeUpgradeOutput(`  Before-images retained at ${backup}. Restore those paths, then run sisaas upgrade again.`)))
    } else if (backup) {
      if (attempted.length) flushUpgradeDestinations([...images.keys()])
      // If before-image capture failed, there may never have been a journal.
      if (publishingJournal && hasUpgradeJournal(cwd)) clearUpgradeJournal(cwd)
      discardUpgradeBackup(cwd, backup, createdBackupRoot)
      console.log(chalk.gray('  Original files restored. Fix the failed path or error above, then run `sisaas upgrade` again.'))
    }
    process.exitCode = 1
    return
  }
  clearUpgradeJournal(cwd)
  spinner.succeed(chalk.green(changes.length ? `${changes.length} file(s) updated` : 'MCP configuration migrated'))
  console.log(chalk.gray(`  Backup: ${relativePath(cwd, backup)}`))
  try { pruneBackups(cwd, root) } catch (err) {
    console.error(safeUpgradeOutput(`  Upgrade applied. Could not prune older backups: ${(err as Error).message}`))
  }
  if (changes.length) console.log(chalk.gray('  Restart Claude Code to activate updated agents and hooks.'))
  console.log('')
}
