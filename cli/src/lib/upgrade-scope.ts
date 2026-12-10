import { existsSync, lstatSync } from 'fs'
import { dirname, join, relative, resolve, sep } from 'path'
import { SISAAS_DIR } from './layout'
import { CRITERIA_FILE } from './state'
import { INSTALLED_MANIFEST } from './installed-manifest'
import shipped from '../data/shipped-hashes.json'

// Files / dirs the upgrade NEVER touches — project-specific content
const PROTECTED = new Set([
  `${SISAAS_DIR}/state.json`,
  `${SISAAS_DIR}/progress`,
  'state.json',
  'progress',
  'specs',
  'docs/strategy',
  'docs/operations/conventions.md',
  'docs/operations/Architecture.md',
  'docs/operations/Architecture Decisions.md',
  'docs/operations/backlog.md',
])

// Harness dirs and files that ARE safe to upgrade
// `docs/process` is walked as a directory, not enumerated file by file. It is harness
// machinery by convention (Sprint 13: strategy/ = founder-facing, operations/ = this
// project's dev reference, process/ = the harness itself), so everything in it must
// refresh. Enumerating it was a hand-maintained list that had to be edited whenever a
// process doc was added — and when `rerun-protocol.md` was added, it was not: eleven
// agents pointed at a file that reached new projects (init copies `docs/` whole) and
// never reached existing ones. Same shape as the two copy lists that shipped a project
// with no HANDOFF.md. Walking the directory removes the list that can go stale.
// `.claude` is walked for its hooks and settings, but **not** for `.claude/agents`.
// Until 2026-08-11 a project carried its own copy of the 24 phase agents and this
// command kept it current — maintaining, on every upgrade, a roster nothing executes.
// The plugin's roster is the one that runs (`sisaas:<name>`); a project's copy was a
// second executable answer to the same question with nothing declaring which won.
// Refreshing it made the stale half look maintained, which is worse than leaving it
// visibly old. Projects created since do not have the directory at all.
// `.github` and `scripts` were missing from this list, and nothing said why —
// which meant the project's CI workflow (the file this repo calls "the only
// enforcement layer that outlives the factory") and the project-scoped checks
// it invokes could reach NEW projects and never a living one: a fix to
// check-state-claims.js shipped to nobody who already existed. Both are harness
// machinery by the same convention that admits docs/process and hooks.
// Layout v2 (2026-08-26): the machinery lives under `.sisaas/`, and upgrade
// requires that layout — a v1 project is told to run `sisaas migrate-layout`
// first, because refreshing v2-shaped template files into a v1 tree would
// create BOTH layouts at once, which is worse than either.
// Plain string literals, not `${SISAAS_DIR}/…` templates — check-parallel-lists
// extracts these arrays by regex from the SOURCE, and a template literal is
// invisible to it: the guard would silently verify two entries out of eight.
export const UPGRADE_DIRS  = ['.claude', '.github', '.sisaas/process', '.sisaas/rules',
                       '.sisaas/mcp-configs', '.sisaas/scripts',
                       '.sisaas/templates', '.sisaas/hooks']
export const DEAD_ROSTER   = '.claude/agents'
// `CHECKPOINTS.md` is not in this list unconditionally, and that is the whole point. It was
// two things at once: the harness's criteria template AND the project's hand-written record
// of which criteria were met, with the evidence beside each tick. Overwriting it refreshes
// the first and destroys the second — measured twice on one project: 264 evidence ticks the
// first time, and on the second pass the ticks a phase had just written for a gate signed
// hours later, so a human signed over a section that read as if nobody had looked. An
// unticked box is indistinguishable from a failed one to whoever signs.
//
// Which of the two it is depends on the project, so the decision is made per project below
// (`checkpointsPlan`) and never as a constant here.
export const UPGRADE_FILES = ['init.sh', '.gitattributes']

export const CRITERIA_REL = `${SISAAS_DIR}/${CRITERIA_FILE}`
export const SIDECAR_FILES: Record<string, string> = { [CRITERIA_REL]: 'CHECKPOINTS.upgrade.md' }
// Only files OUTSIDE the walked directories belong here. `docs/operations/` is the
// project's own dev reference and is not walked; `playbook.md` is the one file in it the
// harness ships.
export const UPGRADE_DOCS  = ['docs/operations/playbook.md']

export function findTemplateDir(): string | null {
  if (process.env.SS_TEMPLATE_DIR && existsSync(process.env.SS_TEMPLATE_DIR)) {
    return process.env.SS_TEMPLATE_DIR
  }
  const bundled = resolve(__dirname, '..', 'template')
  if (existsSync(bundled)) return bundled
  const sibling = resolve(__dirname, '..', '..', 'template')
  return existsSync(sibling) ? sibling : null
}

export const MCP_MIGRATION_PATHS = ['.mcp.json', '.env.local', '.gitignore']
const MANIFEST_TEMP_SUFFIX = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.tmp$/

export function relativePath(cwd: string, dest: string): string {
  return relative(cwd, dest).split(sep).join('/')
}

export function blockedParent(cwd: string, dest: string): boolean {
  let parent = cwd
  for (const part of relative(cwd, dirname(dest)).split(sep).filter(Boolean)) {
    parent = join(parent, part)
    const stat = lstatSync(parent, { throwIfNoEntry: false })
    if (!stat) return false
    if (!stat.isDirectory()) return true
  }
  return false
}

export function inUpgradeScope(rel: string): boolean {
  return !PROTECTED.has(rel) && rel !== DEAD_ROSTER && !rel.startsWith(DEAD_ROSTER + '/') &&
    (rel === CRITERIA_REL || Object.values(SIDECAR_FILES).includes(rel) ||
      UPGRADE_FILES.includes(rel) || UPGRADE_DOCS.includes(rel) ||
      UPGRADE_DIRS.some(dir => rel.startsWith(dir + '/')))
}

export function isUpgradeDestination(rel: string, template: string | null): boolean {
  if (MCP_MIGRATION_PATHS.includes(rel) || rel === INSTALLED_MANIFEST ||
      (rel.startsWith(INSTALLED_MANIFEST + '.') && MANIFEST_TEMP_SUFFIX.test(rel.slice(INSTALLED_MANIFEST.length + 1)))) return true
  if (!inUpgradeScope(rel)) return false
  // Recovery may run after the installed bundle has moved on to a new version.
  if (Object.hasOwn(shipped, rel)) return true
  if (!template) return false
  const source = Object.entries(SIDECAR_FILES).find(([, dest]) => dest === rel)?.[0] ?? rel
  const file = join(template, source)
  return !blockedParent(template, file) && !!lstatSync(file, { throwIfNoEntry: false })?.isFile()
}
