import { execFileSync } from 'child_process'
import type { AddedFile, DiffEntry } from './risk'

/**
 * Every git read `sisaas review` makes, in one place, so `lib/risk.ts` can stay pure.
 *
 * **Argument arrays, never a shell string.** `receipt.ts` runs git through `execSync`, which on
 * Windows means cmd.exe — where `^` is the escape character, so `rev-parse <ref>^{commit}` lost
 * its caret before git ever saw it and every explicit `--base` failed with "Needed a single
 * revision". `execFileSync('git', [...])` passes each argument to git untouched on every
 * platform, so the caret, a path with spaces, or a `(auth)` route group mean what they say.
 *
 * `core.quotepath=false` everywhere, for the reason `receipt-hash.ts` gives: a non-ASCII path
 * must come back literal, not `\303\251`-escaped, or it names a file that does not exist. The
 * `-z` forms do not quote at all; the patch form still C-quotes a path carrying `"` or `\`,
 * which `unquoteGitPath` undoes.
 */

const MAX_BUFFER = 512 * 1024 * 1024

/** A git call that failed. Distinct from a refusal: the assessment fails CLOSED on it. */
export class GitError extends Error {}

export function gitBuf(args: string[], opts: { cwd?: string; input?: string } = {}): Buffer {
  try {
    return execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
      cwd: opts.cwd,
      input: opts.input,
      maxBuffer: MAX_BUFFER,
      // Piped, not inherited: git's warnings ("LF will be replaced by CRLF", "inexact rename
      // detection was skipped") must not land in the middle of a --json envelope.
      stdio: ['pipe', 'pipe', 'pipe'],
    })
  } catch (e) {
    const err = e as { stderr?: Buffer; message?: string }
    const first = (err.stderr?.toString('utf8').trim() || err.message || 'failed').split('\n')[0]
    throw new GitError(`git ${args.filter(a => !a.startsWith('-')).slice(0, 2).join(' ')}: ${first}`)
  }
}

export function git(args: string[], opts: { cwd?: string; input?: string } = {}): string {
  return gitBuf(args, opts).toString('utf8')
}

function tryGit(args: string[], cwd?: string): string | null {
  try { return git(args, { cwd }).trim() || null } catch { return null }
}

/** The repository root, or null outside a git work tree. */
export function toplevel(cwd = process.cwd()): string | null {
  return tryGit(['rev-parse', '--show-toplevel'], cwd)
}

/** A ref resolved to its full commit sha, or null when it names no commit. */
export function resolveCommit(ref: string, cwd?: string): string | null {
  return tryGit(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], cwd)
}

export function headCommit(cwd?: string): string | null {
  return resolveCommit('HEAD', cwd)
}

/**
 * The merge-base with the default branch — the same rule as `receipt.ts` resolveBase, including
 * skipping a result equal to `head`: on a repo that works straight on `main` the merge-base IS
 * HEAD, and an empty range assessed as "nothing changed" would read as a pass.
 */
export function defaultMergeBase(head: string, cwd?: string): string | null {
  for (const ref of ['origin/main', 'main', 'origin/master', 'master']) {
    const merged = tryGit(['merge-base', head, ref], cwd)
    if (merged && merged !== head) return merged
  }
  return null
}

/** The oldest root commit reachable from `head` — a concrete guess for a first baseline. */
export function firstCommit(head: string, cwd?: string): string | null {
  const out = tryGit(['rev-list', '--max-parents=0', head], cwd)
  return out ? out.split('\n').map(s => s.trim()).filter(Boolean).pop() ?? null : null
}

export function isAncestor(a: string, b: string, cwd?: string): boolean {
  try { git(['merge-base', '--is-ancestor', a, b], { cwd }); return true } catch { return false }
}

export function mergeBase(a: string, b: string, cwd?: string): string | null {
  return tryGit(['merge-base', a, b], cwd)
}

/** ISO date of a commit, or null. */
export function commitDate(sha: string, cwd?: string): string | null {
  return tryGit(['log', '-1', '--format=%cI', sha], cwd)
}

/**
 * Every path that changed in `base..head`, with modes and blob ids from `--raw` and line counts
 * from `--numstat`. Both with `-M`, so a rename is ONE entry whose old path is kept — a file
 * moved out of `src/auth/` still carries its auth evidence.
 */
export function diffEntries(base: string, head: string, cwd?: string): DiffEntry[] {
  const raw = git(['diff', '--raw', '-z', '-M', '--no-abbrev', '--no-ext-diff', base, head], { cwd }).split('\0')
  const num = git(['diff', '--numstat', '-z', '-M', '--no-ext-diff', base, head], { cwd }).split('\0')

  // numstat -z: `a\td\tpath\0`, or for a rename `a\td\t\0old\0new\0`. `-` means binary.
  const counts = new Map<string, { added: number | null; deleted: number | null }>()
  for (let i = 0; i < num.length; i++) {
    const t = num[i]
    if (!t) continue
    const parts = t.split('\t')
    if (parts.length < 3) continue
    let p = parts.slice(2).join('\t')
    if (p === '') { i++; p = num[++i] ?? '' }
    counts.set(p, {
      added: parts[0] === '-' ? null : Number(parts[0]),
      deleted: parts[1] === '-' ? null : Number(parts[1]),
    })
  }

  // raw -z: `:om nm osha nsha S\0path\0`, or `…R087\0old\0new\0` for renames and copies.
  const out: DiffEntry[] = []
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i]
    if (!t.startsWith(':')) continue
    const [oldMode, newMode, oldBlob, newBlob, st] = t.slice(1).split(' ')
    const status = (st ?? 'M')[0]
    let path: string
    let oldPath: string | undefined
    if (status === 'R' || status === 'C') { oldPath = raw[++i]; path = raw[++i] }
    else path = raw[++i]
    if (!path) continue
    // A path numstat did not report is unknown — read as binary, which can never be passive.
    const c = counts.get(path) ?? { added: null, deleted: null }
    out.push({ path, ...(oldPath !== undefined ? { oldPath } : {}), status, oldMode, newMode, oldBlob, newBlob, ...c })
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/**
 * Undo git's C-quoting of a path in patch headers (`"b/pa\"th"`, `\303\251` octal bytes).
 * Escapes are reassembled as BYTES and decoded once, because an octal run is one UTF-8 character
 * split across several escapes.
 */
export function unquoteGitPath(s: string): string {
  if (!(s.startsWith('"') && s.endsWith('"') && s.length >= 2)) return s
  const body = s.slice(1, -1)
  const chunks: Buffer[] = []
  const simple: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 }
  let i = 0
  while (i < body.length) {
    const j = body.indexOf('\\', i)
    if (j === -1) { chunks.push(Buffer.from(body.slice(i), 'utf8')); break }
    if (j > i) chunks.push(Buffer.from(body.slice(i, j), 'utf8'))
    const n = body[j + 1] ?? ''
    if (n in simple) { chunks.push(Buffer.from([simple[n]])); i = j + 2; continue }
    const oct = /^[0-7]{3}/.exec(body.slice(j + 1))
    if (oct) { chunks.push(Buffer.from([parseInt(oct[0], 8)])); i = j + 4; continue }
    chunks.push(Buffer.from(n, 'utf8')); i = j + 2
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * ADDED lines of `base..head`, per head path, with the head-side line ranges of every added hunk
 * (`@@ -a,b +c,d @@` → lines c..c+d-1). One `-U0 -M` read serves both the content scan and the
 * findings ledger's causal check, so "added" means the same thing to both: a renamed file's
 * untouched lines are moved, not introduced.
 */
export function diffAddedLines(base: string, head: string, cwd?: string): Map<string, AddedFile> {
  const patch = git(['diff', '-U0', '-M', '--no-color', '--no-ext-diff', '--no-textconv',
    '--src-prefix=a/', '--dst-prefix=b/', base, head], { cwd })
  return parseAddedLines(patch)
}

export function parseAddedLines(patch: string): Map<string, AddedFile> {
  const files = new Map<string, AddedFile>()
  let cur: AddedFile | null = null
  let inHunk = false
  let next = 0
  for (const line of patch.split('\n')) {
    if (line.startsWith('diff --git ')) { cur = null; inHunk = false; continue }
    // Headers only exist BEFORE the first hunk of a file: after it, a line reading `+++ x` is an
    // added line whose content begins with `++ `, and treating it as a header would end the file.
    if (!inHunk && line.startsWith('+++ ')) {
      // git ends this header with a TAB whenever the path holds a space, so GNU patch can tell
      // where the name stops. Kept, it became part of the key, and every such file lost its
      // added lines — measured 2026-10-04: a <script> added to `docs/strategy/Market
      // Intelligence.md` read as PASSIVE, and a child_process import in `src/run task.ts` was
      // never scanned. SiSaaS names its deliverables with spaces, so this was the common case.
      const target = line.slice(4).replace(/\r$/, '').replace(/\t$/, '')
      if (target === '/dev/null') { cur = null; continue }
      const p = unquoteGitPath(target).replace(/^b\//, '')
      cur = { hunks: [], lines: [] }
      files.set(p, cur)
      continue
    }
    if (line.startsWith('@@')) {
      const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line)
      inHunk = true
      if (m && cur) {
        const start = Number(m[1])
        const count = m[2] === undefined ? 1 : Number(m[2])
        if (count > 0) cur.hunks.push([start, start + count - 1])
        next = start
      }
      continue
    }
    if (inHunk && cur && line.startsWith('+')) {
      cur.lines.push({ n: next, text: line.slice(1).replace(/\r$/, '') })
      next++
    }
  }
  return files
}

const ZERO = /^0+$/

/** Blob sizes in one `cat-file --batch-check` call. Missing blobs are simply absent. */
export function blobSizes(shas: string[], cwd?: string): Map<string, number> {
  const uniq = [...new Set(shas.filter(s => s && !ZERO.test(s)))]
  const out = new Map<string, number>()
  if (uniq.length === 0) return out
  for (const line of git(['cat-file', '--batch-check'], { cwd, input: uniq.join('\n') + '\n' }).split('\n')) {
    const m = /^([0-9a-f]+) \S+ (\d+)$/.exec(line.trim())
    if (m) out.set(m[1], Number(m[2]))
  }
  return out
}

/** Blob contents in one `cat-file --batch` call: `<sha> <type> <size>\n<bytes>\n` per blob. */
export function readBlobs(shas: string[], cwd?: string): Map<string, Buffer> {
  const uniq = [...new Set(shas.filter(s => s && !ZERO.test(s)))]
  const out = new Map<string, Buffer>()
  if (uniq.length === 0) return out
  const buf = gitBuf(['cat-file', '--batch'], { cwd, input: uniq.join('\n') + '\n' })
  let pos = 0
  while (pos < buf.length) {
    const nl = buf.indexOf(0x0a, pos)
    if (nl === -1) break
    const header = buf.subarray(pos, nl).toString('utf8')
    pos = nl + 1
    const m = /^([0-9a-f]+) \S+ (\d+)$/.exec(header)
    if (!m) continue   // `<sha> missing`
    const size = Number(m[2])
    out.set(m[1], buf.subarray(pos, pos + size))
    pos += size + 1
  }
  return out
}

/** The bytes of `path` as committed at `rev`, or null when it does not exist there. */
export function blobAt(rev: string, path: string, cwd?: string): Buffer | null {
  try { return gitBuf(['cat-file', 'blob', `${rev}:${path}`], { cwd }) } catch { return null }
}

/**
 * Paths with uncommitted changes, tracked or not. `-z` porcelain: `XY path\0`, and a rename or
 * copy carries its original path as the NEXT record, which is skipped.
 */
export function uncommittedPaths(cwd?: string): string[] {
  const toks = git(['status', '--porcelain', '-z', '--untracked-files=all'], { cwd }).split('\0')
  const out: string[] = []
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]
    if (t.length < 4) continue
    out.push(t.slice(3))
    if (t[0] === 'R' || t[0] === 'C') i++
  }
  return [...new Set(out)]
}
