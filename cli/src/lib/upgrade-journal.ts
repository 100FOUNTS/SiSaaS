/** Interrupted upgrades are rolled back before any command reads the mixed tree.
 * Keep the journal until restoration finishes; replay is safe after another death.
 * Missing images are not permission to guess. Concurrent upgrades are not supported.
 */
import { existsSync, readFileSync, writeFileSync, renameSync, openSync, fsyncSync, closeSync, rmSync, cpSync, rmdirSync, lstatSync, readdirSync, realpathSync } from 'fs'
import { join, dirname, resolve, basename, isAbsolute } from 'path'
import { tmpdir } from 'os'
import { spawnSync } from 'child_process'
import { UPGRADE_BACKUPS, UPGRADE_BACKUP_IGNORE } from './installed-manifest'
import { blockedParent, findTemplateDir, isUpgradeDestination, relativePath } from './upgrade-scope'

const { redact } = require('../../../hooks/lib/secret-shapes.js') as { redact(text: string): string | null }
export const safeUpgradeOutput = (text: string) => (redact(text) ?? '[redacted]').replace(/[\x00-\x1f\x7f]/g, c => JSON.stringify(c).slice(1, -1))
export const UPGRADE_BACKUP_NAME = /^upgrade-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z$/

export interface UpgradeJournal {
  version: 1
  backup: string
  images: Array<[string, string | null]>
  parents: string[]
  createdBackupRoot?: boolean
}
const journalPath = (cwd: string) => join(cwd, '.sisaas', 'upgrade-journal.json')
export const hasUpgradeJournal = (cwd: string) => !!lstatSync(journalPath(cwd), { throwIfNoEntry: false })

function validateBackup(cwd: string, backup: string): { path: string; project: boolean } {
  if (typeof backup !== 'string' || !isAbsolute(backup) || resolve(backup) !== backup ||
      !lstatSync(backup, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error('Backup must be a regular upgrade directory.')
  }

  const name = basename(backup)
  const path = realpathSync(backup)
  if (dirname(backup) === join(cwd, UPGRADE_BACKUPS) &&
      path === backup && !blockedParent(cwd, backup) && UPGRADE_BACKUP_NAME.test(name)) {
    return { path, project: true }
  }
  const temp = realpathSync(tmpdir())
  if (dirname(path) === temp && (dirname(backup) === temp || dirname(backup) === resolve(tmpdir())) &&
      /^sisaas-upgrade-before-[A-Za-z0-9]{6}$/.test(name) && basename(path) === name) {
    return { path, project: false }
  }
  throw new Error('Backup is outside the allowed upgrade backup locations.')
}

function validateJournal(cwd: string, journal: UpgradeJournal) {
  if (!journal || journal.version !== 1 || !Array.isArray(journal.images) || !journal.images.length ||
      !Array.isArray(journal.parents) ||
      (journal.createdBackupRoot !== undefined && typeof journal.createdBackupRoot !== 'boolean')) {
    throw new Error('Invalid journal schema.')
  }
  const backup = validateBackup(cwd, journal.backup)
  if (journal.createdBackupRoot && !backup.project) throw new Error('Invalid project backup root.')

  const template = findTemplateDir()
  const destinations = new Set<string>()
  const possibleParents = new Set<string>()
  for (const [index, entry] of journal.images.entries()) {
    if (!Array.isArray(entry) || entry.length !== 2) throw new Error('Invalid journal image entry.')
    const [dest, image] = entry
    if (typeof dest !== 'string' || resolve(dest) !== dest) throw new Error('Invalid journal destination.')
    const rel = relativePath(cwd, dest)
    if (!rel || rel === '..' || rel.startsWith('../') || isAbsolute(rel) ||
        !isUpgradeDestination(rel, template) || destinations.has(dest) || blockedParent(cwd, dest)) {
      throw new Error(`Invalid upgrade destination: ${dest}`)
    }
    const stat = lstatSync(dest, { throwIfNoEntry: false })
    if (stat && !stat.isFile()) throw new Error(`Destination is not a regular file: ${dest}`)
    destinations.add(dest)

    if (image === null) {
      // Only a destination absent before the upgrade can have newly created parents.
      for (let parent = dirname(dest); parent !== cwd && parent !== dirname(journalPath(cwd)); parent = dirname(parent))
        possibleParents.add(parent)
    } else {
      if (image !== join(journal.backup, backup.project ? rel : String(index))) {
        throw new Error(`Invalid before-image path for ${rel}`)
      }
      if (blockedParent(backup.path, join(backup.path, backup.project ? rel : String(index))) ||
          !lstatSync(image, { throwIfNoEntry: false })?.isFile()) {
        throw new Error(`Before-image is missing or not a regular file: ${image}`)
      }
    }
  }
  const parents = new Set<string>()
  for (const parent of journal.parents) {
    if (!possibleParents.has(parent) || parents.has(parent)) throw new Error('Invalid journal parent directory.')
    const stat = lstatSync(parent, { throwIfNoEntry: false })
    if (stat && !stat.isDirectory()) throw new Error(`Parent is not a regular directory: ${parent}`)
    parents.add(parent)
  }
}

function sync(path: string) {
  const windows = process.platform === 'win32'
  if (windows && lstatSync(path).isDirectory()) return
  // Windows flushes file buffers only through a handle with write access.
  const fd = openSync(path, windows ? 'r+' : 'r')
  try { fsyncSync(fd) } finally { closeSync(fd) }
}
// Flush bytes before publishing the journal or declaring the transaction complete.
function syncTree(path: string) {
  const st = lstatSync(path)
  if (st.isSymbolicLink()) return
  if (st.isDirectory()) for (const name of readdirSync(path)) syncTree(join(path, name))
  sync(path)
}
export function flushUpgradeDestinations(destinations: string[]) {
  const parents = new Set<string>()
  for (const dest of destinations) {
    if (existsSync(dest)) syncTree(dest)
    for (let p = dirname(dest); ; p = dirname(p)) {
      if (existsSync(p)) parents.add(p)
      if (p === process.cwd() || p === dirname(p)) break
    }
  }
  for (const p of [...parents].sort((a, b) => b.length - a.length)) sync(p)
}
export function ignoreUpgradeBackups(cwd: string) {
  // Existing projects need the ignore too, without changing their tracked tree.
  const git = spawnSync('git', ['rev-parse', '--git-path', 'info/exclude'], { cwd, encoding: 'utf8' })
  if (git.status === 0) {
    const exclude = resolve(cwd, git.stdout.trim())
    const text = existsSync(exclude) ? readFileSync(exclude, 'utf8') : ''
    const patterns = ['/.sisaas/upgrade-journal.json', '/.sisaas/upgrade-journal.json.tmp', UPGRADE_BACKUP_IGNORE]
    const missing = patterns.filter(pattern => !text.split(/\r?\n/).includes(pattern))
    if (missing.length) writeFileSync(exclude, text.replace(/\n*$/, '\n') + missing.join('\n') + '\n')
  }
}
export function writeUpgradeJournal(cwd: string, journal: UpgradeJournal) {
  syncTree(journal.backup)
  sync(dirname(journal.backup))
  const file = journalPath(cwd)
  // A previous interruption may have left a temp entry. Unlink it before opening.
  rmSync(file + '.tmp', { force: true })
  writeFileSync(file + '.tmp', JSON.stringify(journal), { mode: 0o600, flag: 'wx' })
  sync(file + '.tmp')
  renameSync(file + '.tmp', file)
  sync(dirname(file))
}
export function clearUpgradeJournal(cwd: string) {
  rmSync(journalPath(cwd), { force: true })
  sync(dirname(journalPath(cwd)))
}
export function discardUpgradeBackup(cwd: string, backup: string, createdBackupRoot?: boolean) {
  const validated = validateBackup(cwd, backup)
  rmSync(validated.path, { recursive: true })
  if (createdBackupRoot && validated.project) {
    const root = dirname(validated.path)
    const ignore = join(root, '.gitignore')
    // A first upgrade may leave its own ignore file beside the before-images.
    if (readdirSync(root).every(name => name === '.gitignore')) {
      const stat = lstatSync(ignore, { throwIfNoEntry: false })
      if (stat?.isFile() && stat.size === 2 && readFileSync(ignore, 'utf8') === '*\n') rmSync(ignore)
      if (readdirSync(root).length === 0) rmdirSync(root)
    }
  }
}
export function recoverUpgrade(cwd: string): boolean {
  const file = journalPath(cwd)
  try {
    if (!hasUpgradeJournal(cwd)) return true
    if (blockedParent(cwd, file) || !lstatSync(file).isFile()) {
      throw new Error('The upgrade journal must be a regular file inside the project.')
    }
    const journal: UpgradeJournal = JSON.parse(readFileSync(file, 'utf8'))
    validateJournal(cwd, journal)
    for (const [dest, image] of [...journal.images].reverse()) {
      rmSync(dest, { force: true })
      if (image) cpSync(image, dest, { preserveTimestamps: true })
    }
    for (const p of [...journal.parents].sort((a, b) => b.length - a.length)) {
      // Keep unrelated files added after the interruption.
      if (existsSync(p) && readdirSync(p).length === 0) rmdirSync(p)
    }
    flushUpgradeDestinations(journal.images.map(([dest]) => dest))
    clearUpgradeJournal(cwd)
    discardUpgradeBackup(cwd, journal.backup, journal.createdBackupRoot)
    console.error('Interrupted upgrade recovered: original files restored.')
    return true
  } catch (err) {
    console.error(`Interrupted upgrade: recovery refused: ${safeUpgradeOutput((err as Error).message)}`)
    console.error(`Journal retained: ${safeUpgradeOutput(file)}`)
    console.error('For a legitimate upgrade, restore missing before-images from a verified backup and run sisaas upgrade. For an invalid journal, verify the project files against git or a trusted backup, move the invalid journal aside, then run sisaas upgrade.')
    process.exitCode = 1
    return false
  }
}
