import { existsSync, readdirSync, readFileSync, statSync } from 'fs'
import { join, sep } from 'path'
import { homedir } from 'os'
import { createHash } from 'crypto'
import { harnessRoot } from './state'

function walk(dir: string, base = dir): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...walk(p, base))
    else out.push(p.slice(base.length + 1).split(sep).join('/'))
  }
  return out
}

const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex')

export const pluginDir = () => join(homedir(), '.claude', 'skills', 'sisaas')

/**
 * Files where the INSTALLED harness differs from the repo — the agent briefs, skills and hooks
 * Claude Code actually loads, against the ones you have been editing.
 *
 * Returns `null` when the question cannot be asked: no repo reachable, or nothing installed.
 * `null` means unknown, never "in sync" — this is exactly the shape that must not answer a
 * question it did not check.
 */
export function installDrift(cwd?: string): { files: string[]; repo: string } | null {
  const repo = harnessRoot()
  const plugin = pluginDir()
  if (!repo || !existsSync(plugin)) return null
  const files: string[] = []

  // **The project keeps its OWN copy of the hooks, and nothing was comparing it.** A generated
  // project's `.claude/settings.json` registers `node .claude/hooks/<guard>.js` — the copy in the
  // project, not the one in `~/.claude/skills/sisaas/`. So this function could report a perfectly
  // synced installation while the guards Claude Code actually loads for that project were weeks
  // behind.
  //
  // Measured 2026-09-10 on the field run: `check-spec-freeze.js` and `check-bash-write.js` were both stale
  // there. The spec-freeze copy still exempted `scripts/` from the scope guard — a hole closed in
  // the repo hours earlier — and enforcement was correct only by accident, because the skill copy
  // also runs. A reviewer found it while answering a different question.
  //
  // It is the same failure the plugin-drift check exists for, one directory down: the thing that
  // enforces is not the thing you edited.
  if (cwd) {
    const projHooks = join(cwd, '.claude', 'hooks')
    const repoHooks = join(repo, 'hooks')
    if (existsSync(projHooks) && existsSync(repoHooks)) {
      for (const rel of walk(projHooks)) {
        const src = join(repoHooks, rel)
        if (!existsSync(src)) continue   // a project may carry guards of its own; not drift
        if (sha(join(projHooks, rel)) !== sha(src)) {
          files.push(`.claude/hooks/${rel} — this PROJECT's copy differs, and it is the one its settings.json runs`)
        }
      }
    }
  }

  for (const sub of ['agents', 'skills', 'hooks']) {
    const a = join(repo, sub), b = join(plugin, sub)
    if (!existsSync(a)) continue
    for (const rel of walk(a)) {
      const dst = join(b, rel)
      if (!existsSync(dst)) { files.push(`${sub}/${rel} — not installed`); continue }
      if (sha(join(a, rel)) !== sha(dst)) files.push(`${sub}/${rel} — differs`)
    }
    if (existsSync(b)) for (const rel of walk(b)) {
      if (!existsSync(join(a, rel))) files.push(`${sub}/${rel} — installed but gone from the repo`)
    }
  }
  return { files, repo }
}

/** Newest mtime under a directory, ignoring node_modules — used to date the drift. */
export function newestMtime(dir: string): number {
  let t = 0
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules') continue
    const p = join(dir, e.name)
    t = Math.max(t, e.isDirectory() ? newestMtime(p) : statSync(p).mtimeMs)
  }
  return t
}
