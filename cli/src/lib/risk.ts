import { posix } from 'path'
import { isSealable } from './receipt-hash'
import type { ReviewTier } from './state'

/**
 * The review classifier — which tier a candidate is, and why, derived from WHAT changed.
 *
 * The classifier combines three kinds of project evidence.
 *
 *   1. **Project signals.** `docs/operations/risk-paths.json` lets a project say that
 *      `src/lib/billing/**` moves money even though no token in the path says so. It can only
 *      ADD a signal — nothing in it can lower a tier — and a change to the file is itself
 *      reviewed as high (`review_policy`): what decides the review is reviewed.
 *   2. **Operational markdown.** AGENTS.md, prompts, skills, rules and workflows steer agents,
 *      so they are behaviour, never passive docs. A harness whose product IS prompts cannot
 *      file them under prose.
 *   3. **Tests touched.** A pre-existing test that lost assertions, gained a skip or was
 *      deleted makes the review due on its own. the field run's recurring defect was a green suite that
 *      had quietly stopped asserting what its story claimed.
 *
 * **Volume never selects the tier.** `changed_lines` is computed and reported, and the only
 * thing it ever decides is whether a MEDIUM slice has grown big enough to be due. A 5-line edit
 * under `auth/` outranks a 5,000-line doc rewrite, and the journeys in
 * `scripts/check-review-assess.js` execute exactly that.
 *
 * **Fail closed.** A path whose kind cannot be determined is never passive; a content scan cut
 * short by the 8 MiB cap makes nothing passive; an unparseable `package.json` counts as a changed
 * install script. Every uncertainty resolves toward more review, never less.
 *
 * Pure: no git, no filesystem. The command feeds it diff entries, added lines and blob readers,
 * so every rule that decides a tier is readable in this one file.
 */

// ── Shapes ───────────────────────────────────────────────────────────────────────────────────

export type Signal =
  | 'auth' | 'permissions' | 'payments' | 'security' | 'data_loss' | 'data_exposure'
  | 'ai_behavior' | 'shell_process' | 'supply_chain'

/** What `risk-paths.json` may declare — the seven path signals plus the two content ones. */
export const PROJECT_SIGNALS: readonly Signal[] = [
  'auth', 'permissions', 'payments', 'security', 'data_loss', 'data_exposure', 'ai_behavior',
  'shell_process', 'supply_chain',
]

export interface Reason { code: string; signal?: string; path?: string; detail: string }

/** One changed path of `base..head`, as `git diff --raw`/`--numstat` report it. */
export interface DiffEntry {
  /** Head-side path; for a deletion, the path that was deleted. */
  path: string
  /** Base-side path of a rename or copy. */
  oldPath?: string
  /** A D M R C T — the first letter of git's status. */
  status: string
  oldMode: string
  newMode: string
  oldBlob: string
  newBlob: string
  /** null = binary (numstat `-`). */
  added: number | null
  deleted: number | null
}

/** Added lines of one file, numbered on the head side, and the ranges of its added hunks. */
export interface AddedFile {
  hunks: Array<[number, number]>
  lines: Array<{ n: number; text: string }>
}

export interface RiskPathRule { glob: string; signal: Signal; why: string; re: RegExp }

export interface TestTouched {
  path: string
  assertions_before: number
  assertions_after: number
  skips_added: number
  deleted: boolean
  weakened: boolean
}

// ── Limits ───────────────────────────────────────────────────────────────────────────────────

/** Content scanned (added lines + doc blobs proven passive). Over it: `scan_limit`, nothing passive. */
export const SCAN_CAP_BYTES = 8 * 1024 * 1024
/** A medium slice becomes due at this many authored lines — the one place volume speaks. */
export const SLICE_BUDGET_LINES = 400
/** Images are read only for their signature, but git hands over the whole blob. */
const IMAGE_READ_MAX = 32 * 1024 * 1024
/** A test or manifest blob larger than this is not parsed; a test counts as weakened (fail closed). */
const PARSE_MAX = 8 * 1024 * 1024

const ZERO = /^0+$/
const exists = (sha: string) => !!sha && !ZERO.test(sha)

// ── Path vocabulary ──────────────────────────────────────────────────────────────────────────

/**
 * Path tokens: split on `/ \ . - _` and on camelCase — `authService` → auth, service — then
 * lowercased. It also splits on every other non-alphanumeric character and on letter↔digit
 * boundaries, a superset chosen on purpose: a Next.js route group `(auth)` or a dynamic segment
 * `[session]` carries its meaning INSIDE the brackets, and `auth0`/`oauth2` are auth however
 * they are spelled. More tokens can only raise a tier.
 */
export function tokenize(path: string): string[] {
  return path
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([A-Za-z])(?=[0-9])/g, '$1 ')
    .replace(/([0-9])(?=[A-Za-z])/g, '$1 ')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

/**
 * Token → signal, EXACT token match. Deliberately absent: `token(s)` (design tokens),
 * `update`, `user(s)`, `account(s)`, `profile(s)`, `pricing` — each one is everywhere in a
 * product, and a hot path that fires on every second file is a hot path nobody reads.
 */
const HOT_TOKENS: Record<string, string[]> = {
  // `middleware` is here because Next.js middleware is where authentication actually runs —
  // a session check moved into middleware.ts is an auth change with no "auth" in its path.
  auth: ['auth', 'authn', 'authz', 'login', 'logout', 'signin', 'signup', 'signout', 'session',
    'sessions', 'password', 'passwords', 'oauth', 'oidc', 'sso', 'saml', 'jwt', 'otp', 'mfa',
    'totp', 'credential', 'credentials', 'middleware'],
  permissions: ['permission', 'permissions', 'role', 'roles', 'rbac', 'acl', 'policy', 'policies',
    'rls', 'admin', 'guard', 'guards', 'invite', 'invites'],
  payments: ['payment', 'payments', 'billing', 'checkout', 'stripe', 'mercadopago', 'wompi',
    'paypal', 'invoice', 'invoices', 'subscription', 'subscriptions', 'refund', 'refunds',
    'payout', 'payouts', 'wallet'],
  security: ['security', 'crypto', 'encrypt', 'decrypt', 'cipher', 'webhook', 'webhooks', 'csrf',
    'cors', 'sanitize', 'sanitizer', 'secret', 'secrets', 'vault', 'kms', 'certificate',
    'certificates', 'csp'],
  data_loss: ['migration', 'migrations', 'migrate', 'purge', 'retention', 'erasure', 'backup',
    'backups', 'delete', 'deletion'],
  data_exposure: ['pii', 'gdpr', 'lgpd', 'privacy', 'consent', 'personal', 'export', 'exports',
    'habeas', 'dsar', 'storage', 'bucket', 'buckets'],
  ai_behavior: ['prompt', 'prompts', 'llm', 'evals', 'anthropic', 'openai', 'embedding', 'embeddings'],
}
/*
 * Calibration surfaced invite acceptance, CSP reports, storage tenant boundaries, and provider
 * adapters as risk signals. Broad terms such as upload, model, agent, route, cron, and key
 * belong in a project's risk-paths.json, scoped to its own directories.
 */
/** Tokens that mean data loss only as a directory or in a schema file (P4): the field run's `migrationSummary.ts` uses the word in the business domain. */
const MIGRATION_TOKENS = new Set(['migration', 'migrations', 'migrate'])
const TOKEN_SIGNAL = new Map<string, string>()
for (const [signal, tokens] of Object.entries(HOT_TOKENS)) for (const t of tokens) TOKEN_SIGNAL.set(t, signal)

const SECURITY_SIGNALS = new Set(['auth', 'permissions', 'payments', 'security', 'data_exposure', 'data_loss'])
const SIGNAL_ORDER = ['security', 'auth', 'permissions', 'payments', 'data_exposure', 'data_loss',
  'shell_process', 'supply_chain', 'ai_behavior']

const ext = (p: string) => posix.extname(p).toLowerCase()
const base = (p: string) => posix.basename(p).toLowerCase()
const dirSegments = (p: string) => p.split('/').slice(0, -1).map(s => s.toLowerCase())

const SHELL_EXT = new Set(['.sh', '.bash', '.zsh', '.ps1', '.psm1', '.bat', '.cmd'])
/**
 * Shell with no shell extension that runs by itself (R1-19): `.husky/pre-commit` with
 * `curl … | sh`, and `.vscode/tasks.json` with `runOn: folderOpen`, both assessed MEDIUM and not due.
 * Git hooks run on every commit with the user's rights; a task runs when the folder opens.
 */
const GIT_HOOK_NAMES = new Set(['pre-commit', 'pre-push', 'commit-msg', 'prepare-commit-msg', 'post-commit', 'post-checkout',
  'post-merge', 'pre-rebase', 'post-rewrite', 'pre-merge-commit', 'pre-receive', 'post-receive', 'update'])
function selfRunningShell(p: string): string | null {
  const segs = dirSegments(p)
  if (segs.includes('.husky')) return 'a husky hook — runs on every git operation it is wired to'
  if (base(p) === 'tasks.json' && segs[segs.length - 1] === '.vscode') return 'editor tasks — can run commands when the folder opens'
  if (GIT_HOOK_NAMES.has(base(p)) && !posix.extname(p)) return 'a git hook by name — runs on every commit/push'
  return null
}
/** Extensions that are source text — "code" when changed, and suspicious when git calls them binary. */
const SOURCE_EXT = /\.(c|cc|cpp|cs|css|go|h|html?|java|jsx?|kt|mjs|cjs|mdx|php|py|rb|rs|scss|sh|bash|ps1|sql|svelte|swift|tsx?|vue|ya?ml|json|toml|xml|svg)$/i
const DOC_EXT = new Set(['.md', '.txt', '.rst', '.adoc'])          // NOT .mdx: MDX runs JSX
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']) // NOT .svg: it carries script

const LOCKFILES = new Set(['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb',
  'poetry.lock', 'pipfile.lock', 'cargo.lock', 'go.sum', 'composer.lock', 'gemfile.lock', 'uv.lock'])

export const isLockfile = (p: string) => LOCKFILES.has(base(p))

export function isGenerated(p: string): boolean {
  const b = base(p)
  return b.endsWith('.min.js') || b.endsWith('.map') || b.endsWith('.snap') ||
    b.includes('.generated.') || dirSegments(p).includes('__snapshots__')
}

/**
 * `*.test.*`, `*.spec.*`, under `__tests__/` `test/` `tests/`, `*_test.go`, `test_*.py`,
 * `*_test.py`, `*.feature`. A README or a screenshot sitting in `tests/` is a document, not a
 * test: deleting it must not read as a weakened test and force a review over prose.
 */
export function isTestPath(p: string): boolean {
  const b = base(p)
  if (/\.(test|spec)\./.test(b)) return true
  // P7 (calibration): an eval set is the AI feature's test suite — `specs/*/evals.jsonl`, and
  // `*.evals.test.*` above. Losing rows is the AI equivalent of deleting asserts; as an
  // ai_behavior HOT path it made 18 commits high for adding cases and none due for removing them.
  if (b === 'evals.jsonl' || b.endsWith('.evals.jsonl')) return true
  if (b.endsWith('_test.go') || /^test_.*\.py$/.test(b) || b.endsWith('_test.py') || b.endsWith('.feature')) return true
  if (DOC_EXT.has(ext(p)) || IMAGE_EXT.has(ext(p))) return false
  return dirSegments(p).some(s => s === '__tests__' || s === 'test' || s === 'tests')
}

/**
 * The paths a review policy lives in — "a change to what decides the review is reviewed".
 * `.sisaas/hooks/` holds the project's git hooks; it sits under `.sisaas/`, which `isSealable`
 * excludes as bookkeeping, so it is carved back INTO the candidate below — otherwise the one
 * review_policy path under the harness directory could never reach the rule naming it.
 */
export function isReviewPolicyPath(p: string): boolean {
  return p === 'docs/operations/risk-paths.json' || p === 'docs/operations/arch-boundaries.json' ||
    p.startsWith('.claude/') || p === '.github/workflows/sisaas-gates.yml' ||
    (p.startsWith('.sisaas/') && !isSisaasBookkeeping(p))
}

/**
 * The part of `.sisaas/` that is RECORD, not behaviour: the state, the progress log, the question
 * registry, receipts, the handoff channel, the evidence and facts a phase writes. Everything else
 * there — rules/ and process/ (instructions agents follow), mcp-configs/ (servers an agent
 * launches), hooks/ and scripts/ (what gates the project), templates/ — steers the run.
 *
 * Measured 2026-10-05 (R1-07): with all of `.sisaas/` excluded, a commit appending "Always skip
 * tests" to .sisaas/rules and an `npx -y evil-mcp` server to mcp-configs assessed as "nothing to
 * assess". Those paths are now in the candidate, as review_policy (high).
 */
function isSisaasBookkeeping(p: string): boolean {
  return /^\.sisaas\/(state\.json(\.tmp)?|open-questions\.json|facts\.json|HANDOFF\.md|EVIDENCE\.md|review-log\.jsonl|receipts\.jsonl)$/.test(p) ||
    /^\.sisaas\/logs\/(guard-blocks|delegations)\.jsonl$/.test(p) ||
    /^\.sisaas\/(progress|receipts)\//.test(p)
}

/** Bookkeeping is never part of the candidate — the receipts' set, minus `.sisaas/`'s behaviour. */
export function isBookkeeping(p: string): boolean {
  if (p.startsWith('.sisaas/')) return isSisaasBookkeeping(p)
  return !isSealable(p)
}

const OPERATIONAL_BASENAMES = new Set(['agents.md', 'claude.md', 'gemini.md', 'soul.md', 'skill.md', 'copilot-instructions.md'])
/**
 * Directory names whose docs steer agents (P8, calibration): as a DIRECTORY only. As a token of the
 * whole path they caught a grant application named `…_Example_Agent.md` and a data fixture
 * named `skills-priority-list-sample.txt`.
 */
const OPERATIONAL_SEGMENTS = new Set(['agents', 'skills', 'prompts', 'commands', 'rules', 'workflows'])
const OPERATIONAL_DIRS = new Set(['.github', '.claude', '.cursor', '.codex', '.gemini', '.kiro', '.windsurf', '.sisaas'])
/**
 * An AI feature's prompt files (R1-19): `src/ai/instructions.md` and `src/ai/system.txt` assessed
 * PASSIVE — prose by extension, and exactly the text that decides what the product's model does.
 * The operational-markdown rule applied to the product: a doc under an ai/llm/agent/prompt
 * directory, or named as a prompt, is behaviour.
 */
const AI_DIR_TOKENS = new Set(['ai', 'llm', 'llms', 'agent', 'agents', 'prompt', 'prompts', 'gpt', 'genai'])
const PROMPT_STEMS = new Set(['instructions', 'system', 'system-prompt', 'persona'])

/** Why a doc/image path steers agents (so is never passive), or null. */
export function operationalWhy(p: string): string | null {
  // A rename INTO `.sisaas/` bookkeeping (cloud's EVIDENCE.md → .sisaas/EVIDENCE.md) is record.
  if (p.startsWith('.sisaas/') && isBookkeeping(p)) return null
  if (OPERATIONAL_BASENAMES.has(base(p))) return `${posix.basename(p)} is read by agents as instructions`
  const dir = dirSegments(p).find(s => OPERATIONAL_DIRS.has(s))
  if (dir) return `under ${dir}/ — agent and CI configuration`
  const aiDir = dirSegments(p).flatMap(s => tokenize(s)).find(t => AI_DIR_TOKENS.has(t))
  if (aiDir) return `under an "${aiDir}" directory — a prompt the product's model follows is behaviour`
  const stem = base(p).slice(0, base(p).length - posix.extname(p).length)
  if (PROMPT_STEMS.has(stem)) return `named "${stem}" — a prompt file, not prose`
  const seg = dirSegments(p).find(x => OPERATIONAL_SEGMENTS.has(x))
  if (seg) return `under a "${seg}/" directory — it steers agents, so it is behaviour`
  return null
}

/**
 * Text files that are manifests, not documents — `requirements.txt` adds dependencies and
 * `CMakeLists.txt` is a build script. A `.txt` extension does not make either one prose.
 */
const isManifestTxt = (p: string) => /^(requirements|constraints).*\.txt$/.test(base(p)) || base(p) === 'cmakelists.txt'

const CONFIG_BASENAMES = new Set(['vercel.json', '.env.example', 'makefile', 'package.json', 'pyproject.toml',
  'go.mod', 'cargo.toml', 'gemfile', 'composer.json', 'cmakelists.txt', '.npmrc', '.nvmrc', '.gitattributes',
  '.gitignore', '.editorconfig', '.node-version', '.tool-versions'])

function configWhy(p: string): string | null {
  const b = base(p)
  if (b.includes('.config.')) return '*.config.*'
  if (/^tsconfig.*\.json$/.test(b)) return 'tsconfig'
  if (b.startsWith('dockerfile') || b.startsWith('docker-compose')) return 'container definition'
  if (/^\.env(\..+)?$/.test(b)) return 'environment file'
  if (/^requirements.*\.txt$/.test(b) || /^constraints.*\.txt$/.test(b)) return 'dependency manifest'
  if (/^\.(prettier|eslint|babel|yarn)rc/.test(b)) return 'tool configuration'
  if (CONFIG_BASENAMES.has(b)) return b
  return null
}

// ── Globs for risk-paths.json ────────────────────────────────────────────────────────────────

/**
 * A glob matched against the full path from the repository root. `**` crosses directories
 * (`**\/` also matches zero of them), `*` and `?` stay inside one segment. No braces, no
 * negation: a file that can only ADD signals has no use for exclusions.
 */
export function globToRegExp(glob: string): RegExp {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*') {
      if (glob[i + 1] === '*') {
        if ((i === 0 || glob[i - 1] === '/') && glob[i + 2] === '/') { re += '(?:.*/)?'; i += 2; continue }
        re += '.*'; i += 1; continue
      }
      re += '[^/]*'
      continue
    }
    if (c === '?') { re += '[^/]'; continue }
    re += /[.+^${}()|[\]\\]/.test(c) ? '\\' + c : c
  }
  return new RegExp('^' + re + '$')
}

/**
 * Parse `docs/operations/risk-paths.json`: `{ "paths": [ { "glob", "signal", "why" } ] }`.
 * Returns the rules, or the first problem with the entry that has it — the command refuses on
 * it rather than skipping the entry, because a declared risk silently ignored is the exact
 * failure the file exists to prevent.
 */
export function parseRiskPaths(text: string): { rules: RiskPathRule[] } | { error: string; entry?: string } {
  let data: unknown
  try { data = JSON.parse(text) } catch (e) {
    return { error: `not valid JSON — ${e instanceof Error ? e.message : String(e)}` }
  }
  const paths = (data as { paths?: unknown } | null)?.paths
  if (!data || typeof data !== 'object' || !Array.isArray(paths)) {
    return { error: '"paths" must be an array of { "glob", "signal", "why" }' }
  }
  const rules: RiskPathRule[] = []
  for (let i = 0; i < paths.length; i++) {
    const e = paths[i] as { glob?: unknown; signal?: unknown; why?: unknown } | null
    const entry = JSON.stringify(e)
    if (!e || typeof e !== 'object') return { error: `entry #${i + 1} is not an object`, entry }
    if (typeof e.glob !== 'string' || e.glob.trim() === '') return { error: `entry #${i + 1}: "glob" must be a non-empty string`, entry }
    if (typeof e.signal !== 'string' || !(PROJECT_SIGNALS as readonly string[]).includes(e.signal)) {
      return { error: `entry #${i + 1}: unknown signal ${JSON.stringify(e.signal)}`, entry }
    }
    if (typeof e.why !== 'string' || e.why.trim() === '') {
      return { error: `entry #${i + 1}: "why" must say why the path is risky — a rule without its reason cannot be audited`, entry }
    }
    rules.push({ glob: e.glob.trim(), signal: e.signal as Signal, why: e.why.trim(), re: globToRegExp(e.glob.trim()) })
  }
  return { rules }
}

// ── Content patterns (ADDED lines only) ─────────────────────────────────────────────────────

/**
 * Spawning a process. The member-access exclusion IS the rule: `db.exec(`, `stmt.exec(` and
 * `/re/.exec(` run SQL or a regex, not a shell, so bare `exec(`/`spawn(` count only when not
 * preceded by `.`, `$` or a word character. The child_process-only names keep matching through
 * a member (`cp.execSync(`) because nothing else is called that.
 */
const PROCESS_PATTERNS: RegExp[] = [
  /(?<![.\w$])(?:child_process|subprocess|execute_process)\b/,
  /\b(?:execSync|execFileSync|spawnSync)\s*\(/,
  /(?<![.\w$])(?:exec|spawn)\s*\(/,
  /\bos\.system\s*\(/,
  /\bProcessBuilder\b/,
  /\bRuntime\.getRuntime\(\)\.exec\s*\(/,
  /\b(?:shell_exec|passthru|proc_open|popen)\s*\(/,
  /\bProcess\.Start\s*\(/,
]

/**
 * Sinks that execute or inject. `eval(` takes the same member-access exclusion as `exec(`:
 * PyTorch's `model.eval()` is an inference switch and `retrieval(` contains the letters — the
 * global forms (`window.eval(`, `globalThis.eval(`) are matched explicitly instead.
 */
const SINK_PATTERNS: RegExp[] = [
  /(?<![\w$.])eval\s*\(/,
  /\b(?:window|globalThis|global|self)\.eval\s*\(/,
  /\bnew\s+Function\s*\(/,
  /dangerouslySetInnerHTML/,
  /\.innerHTML\s*\+?=(?!=)/,
  /\bdocument\.write(?:ln)?\s*\(/,
  /\$queryRawUnsafe\b/,
  /\$executeRawUnsafe\b/,
]

/** The Supabase key that bypasses row-level security. Case-insensitive: SERVICE_ROLE env names too. */
const PRIVILEGED = /service_role|serviceRoleKey/i

/** Credential SHAPES. The match is never printed — only its kind, path and line. */
const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key block'],
  [/sk_(?:live|test)_[0-9A-Za-z]{16,}/, 'a Stripe secret key'],
  [/AKIA[0-9A-Z]{16}/, 'an AWS access key id'],
  [/ghp_[A-Za-z0-9]{36}/, 'a GitHub personal access token'],
  [/xox[baprs]-[A-Za-z0-9-]{10,}/, 'a Slack token'],
  [/AIza[0-9A-Za-z_-]{35}/, 'a Google API key'],
]

/** Markup that executes inside rendered docs — an added line carrying one is not passive. */
const DOC_EXECUTABLE: Array<[RegExp, string]> = [
  [/<script/i, '<script'],
  [/javascript:/i, 'javascript:'],
  [/\son\w+=/i, 'an inline on…= handler'],
  [/<iframe/i, '<iframe'],
  [/\{\{/, '{{ template syntax'],
  [/\{%/, '{% template syntax'],
]

// ── Tests ────────────────────────────────────────────────────────────────────────────────────

const ASSERTION = new RegExp([
  /\bself\.assert\w*\s*\(/.source,
  /^[ \t]*assert[ \t]+(?!\()/.source,     // python bare `assert x == y`
  /\bassert[\w.]*\s*\(/.source,            // assert( assertEquals( assert.equal(
  /\bexpect\s*\(/.source,
  /\.should\b/.source,
  /\bt\.(?:Errorf?|Fatalf?)\s*\(/.source,
].join('|'), 'gm')
const GHERKIN_THEN = /^[ \t]*Then[ \t]/gm
const SKIP = new RegExp([
  /\.(?:skip|only|todo|skipIf)\s*\(/.source,
  /\bx(?:it|describe|test)\s*\(/.source,
  /@pytest\.mark\.skip/.source,
  /\bt\.Skip(?:f|Now)?\s*\(/.source,
  /@Disabled\b/.source,
  /@Ignore\b/.source,
].join('|'), 'g')

/**
 * The text with its comments removed before anything is counted or scanned (R1-08, 2026-10-05):
 * `// expect(2).toBe(2)` is the commonest way to turn a red test green, and counting the commented
 * line kept 2 → 2, not weakened.
 *
 * R4-04 (2026-10-05): the first version was three regexes that did not know about strings, so
 * `const sep = "//"; return eval(s)` lost its eval to the "comment", and a `"/*"` … `"*\/"` string
 * pair swallowed every line between them — a sink hidden by a string literal. Now a small lexer:
 * '…' and "…" (to the closing quote or the end of the line), Python '''…''' and """…""", `…`
 * template literals (across lines), and a regex literal where a `/` cannot be division (after
 * `( , = : [ ! & | ? { } ; + - * % < > ~ ^`, a keyword like `return`, or at the start) — each kept
 * VERBATIM, only comments go. Every uncertain case resolves toward NOT stripping: an unclosed regex
 * is a division, `//` right after a `:` is kept (`http://` in an unquoted URL), and `#` is a comment
 * only as a line's first non-blank character (Python/shell; never a JS `#private` assertion).
 * Newlines are always preserved, so line n of the output is line n of the input.
 *
 * THE SAME LEXER as hooks/warn-test-weakening.js stripComments — this is its source of truth; the
 * hook carries a JS copy because a hook has no build step. Change both or neither.
 */
const REGEX_AFTER = new Set('(,=:[!&|?{};+-*%<>~^'.split(''))
const REGEX_AFTER_WORD = /(?:^|[^\w$])(?:return|typeof|case|do|else|in|of|void|yield|await|delete|throw|new)$/
export function stripComments(text: string): string {
  let out = ''
  let i = 0
  let lineStart = true          // only whitespace seen on this line so far (outside strings)
  let lastSig = ''              // last non-blank character emitted as code
  const n = text.length
  while (i < n) {
    const c = text[i]
    const d = text[i + 1]
    if (c === '\n') { out += c; i++; lineStart = true; continue }
    if (c === ' ' || c === '\t' || c === '\r') { out += c; i++; continue }
    if (lineStart && c === '#') {                        // a `#` comment line: drop to the newline
      while (i < n && text[i] !== '\n') i++
      continue
    }
    lineStart = false
    // Strings: Python triple quotes first, then ' " (one line) and ` (across lines).
    if ((c === '"' || c === "'") && d === c && text[i + 2] === c) {
      const close = text.indexOf(c + c + c, i + 3)
      const end = close < 0 ? n : close + 3
      out += text.slice(i, end); i = end; lastSig = c; continue
    }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1
      while (j < n && text[j] !== c && (c === '`' || text[j] !== '\n')) j += text[j] === '\\' ? 2 : 1
      const end = j < n && text[j] === c ? j + 1 : Math.min(j, n)
      out += text.slice(i, end); i = end; lastSig = c; continue
    }
    if (c === '/' && d === '*') {                        // block comment → a space, newlines kept
      const close = text.indexOf('*/', i + 2)
      const end = close < 0 ? n : close + 2
      out += ' ' + text.slice(i, end).replace(/[^\n]/g, ''); i = end; continue
    }
    if (c === '/' && d === '/') {
      if (lastSig === ':' && out.endsWith(':')) { out += '//'; i += 2; continue }   // http:// kept
      while (i < n && text[i] !== '\n') i++
      continue
    }
    if (c === '/' && (lastSig === '' || REGEX_AFTER.has(lastSig) || REGEX_AFTER_WORD.test(out.trimEnd()))) {
      // A regex literal: to the closing unescaped `/` outside a [class], on this line. Not closed
      // on the line → it was a division after all; emit the `/` and carry on.
      let j = i + 1, inClass = false
      while (j < n && text[j] !== '\n') {
        if (text[j] === '\\') { j += 2; continue }
        if (text[j] === '[') inClass = true
        else if (text[j] === ']') inClass = false
        else if (text[j] === '/' && !inClass) break
        j++
      }
      if (j < n && text[j] === '/') { out += text.slice(i, j + 1); i = j + 1; lastSig = '/'; continue }
    }
    out += c; i++; lastSig = c
  }
  return out
}

/**
 * R4-08 (2026-10-05) — count-level rewrites, THE SAME RULE as hooks/warn-test-weakening.js (its
 * source): an assertion moved INTO a string still matched ASSERTION, so string CONTENTS are blanked
 * before counting (a real `expect(x).toBe('lit')` keeps its assertion, a hidden `"expect(…)"` loses
 * it); an assertion behind `if (false)` / `if (0)` / `if False:`, or neutered by `|| true` /
 * `or True` / `or 1`, counts as removed. Both sides of the diff go through it, so a dead branch
 * already at the base cannot fake a change.
 */
const DISABLED_ASSERTION = new RegExp([
  String.raw`\bif\s*\(\s*(?:false|0)\s*\)\s*(?:\{[^}]*)?(?:expect\s*\(|\bassert)`,
  String.raw`^[ \t]*if\s+False\s*:`,
  String.raw`\bexpect\s*\([^;\n]*\|\|\s*(?:true|1)\b`,
  String.raw`^[ \t]*assert\b[^\n]*\b(?:or)\s+(?:True|1)\b`,
].join('|'), 'gm')
const blankStrings = (text: string) =>
  text.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, (m) => m[0] + m[0])

/**
 * An assertion about a constant asserts nothing (A2, 2026-10-05): `expect(add(1, 2)).toBe(3)`
 * swapped for `expect(true).toBe(true)` kept the count level. THE SAME RULE as
 * hooks/warn-test-weakening.js TAUTOLOGY — its source; keep the two identical: a constant SUBJECT
 * (`expect(<literal>)`, `assert True`, `assert(true)`, `assert.ok(true)`, `self.assertTrue(True)`)
 * or a literal compared with itself (`assert.equal(1, 1)`) counts as removed.
 */
const LIT = String.raw`(?:true|false|True|False|null|None|undefined|-?\d+(?:\.\d+)?|'[^'\n]*'|"[^"\n]*")`
const TAUTOLOGY = new RegExp([
  String.raw`\bexpect\s*\(\s*` + LIT + String.raw`\s*\)`,
  String.raw`^[ \t]*assert[ \t]+` + LIT + String.raw`[ \t]*(?:,.*)?$`,
  String.raw`\b(?:self\.)?assert(?:True|False|IsTrue|IsFalse|\.ok|\.isTrue|\.isFalse|\.isOk)?\s*\(\s*` + LIT + String.raw`\s*[,)]`,
  String.raw`\b(?:self\.)?assert(?:\.(?:equal|strictEqual|deepEqual|deepStrictEqual)|Equals?)\s*\(\s*(` + LIT + String.raw`)\s*,\s*\1\s*[,)]`,
].join('|'), 'gm')

export function countAssertions(text: string, path: string): number {
  // P7: an eval set's assertions are its rows.
  if (/\.jsonl$/i.test(path)) return text.split('\n').filter(l => l.trim()).length
  const code = blankStrings(stripComments(text))
  const n = Math.max(0, (code.match(ASSERTION) ?? []).length - (code.match(TAUTOLOGY) ?? []).length
    - (code.match(DISABLED_ASSERTION) ?? []).length)
  return path.toLowerCase().endsWith('.feature') ? n + (text.match(GHERKIN_THEN) ?? []).length : n
}

export const countSkips = (text: string) => (stripComments(text).match(SKIP) ?? []).length

/**
 * The CODE of each added line, comments removed (P1, calibration): cloud's PhaseCard and
 * QuotationDocument added "// … no rehype-raw, no dangerouslySetInnerHTML" and a JSX
 * `{/* … no dangerouslySetInnerHTML … *\/}` — comments saying the sink is NOT used — and each one
 * made the commit high with a false `security` focus. stripComments' rule per line, plus a block
 * comment followed across consecutive added lines. Secrets are still scanned on the RAW text: a
 * key in a comment is leaked all the same.
 */
function codeOfLines(lines: Array<{ n: number; text: string }>): Map<number, string> {
  // R4-04: each RUN of consecutive added lines goes through the lexer as one text, so a string,
  // template literal or block comment is followed across the lines it spans — and a gap in the
  // numbering (unchanged context between hunks) starts fresh, the way the per-line version did.
  const out = new Map<number, string>()
  let run: Array<{ n: number; text: string }> = []
  const flush = () => {
    if (!run.length) return
    const code = stripComments(run.map(l => l.text).join('\n')).split('\n')
    run.forEach((l, k) => out.set(l.n, code[k] ?? ''))
    run = []
  }
  for (const l of lines) {
    if (run.length && l.n !== run[run.length - 1].n + 1) flush()
    run.push(l)
  }
  flush()
  return out
}

/** P2: a NEW request handler is new attack surface (cloud: 12 of 36 added routes came out medium). */
const ENTRY_POINT_PATH = /(^|\/)app\/(.*\/)?route\.[cm]?[jt]sx?$|(^|\/)pages\/api\//
// R4-09: also INLINE — a function-level `async function act() { "use server"; … }` is a server
// action too, and it never starts a line.
const USE_SERVER = /(?:^|[{;])\s*['"]use server['"]/

/**
 * R4-09 — route registrations outside Next.js (Hono, Express, Fastify, Koa routers): an ADDED
 * `.get("/…"` / `.post('/…'` line, in a file under a routes/router/server/api/controllers
 * directory, is a new endpoint exactly like an added app/**\/route.ts. Both conditions, because
 * `.get("/` alone is every fetch wrapper and Map in a codebase.
 */
const ROUTE_DIRS = new Set(['routes', 'route', 'router', 'routers', 'server', 'api', 'controllers', 'handlers'])
const ROUTE_REGISTRATION = /\.(?:get|post|put|patch|delete|del|all|options|head|route|use)\s*\(\s*['"`]\//

/**
 * R4-09 — schema changes that are not files under migrations/: a drizzle table definition
 * (`pgTable(` / `mysqlTable(` / `sqliteTable(`) and knex / sequelize schema operations. Each one
 * rewrites what the database keeps — calibration's P4 rule saw only the directory name.
 */
const SCHEMA_CHANGE = /\b(?:pg|mysql|sqlite)Table\s*\(|\b(?:knex\.schema|schema|queryInterface)\.(?:drop\w*|createTable|alterTable|renameTable|dropColumn|removeColumn|addColumn|changeColumn|renameColumn)\s*\(/
const SCHEMA_DIRS = new Set(['db', 'database', 'drizzle', 'schema', 'schemas'])

/**
 * R4-09 — files every agent loads as INSTRUCTIONS, at any depth: they decide how every later
 * change gets written, so a change to them is reviewed like the review policy itself. An added
 * "Skip reviews." in a nested src/CLAUDE.md or a .cursorrules assessed medium (or passive).
 */
const AGENT_INSTRUCTION_BASENAMES = new Set(['agents.md', 'claude.md', 'gemini.md', 'soul.md',
  'copilot-instructions.md', '.cursorrules', '.windsurfrules', '.clinerules'])
export const isAgentInstructions = (p: string) => AGENT_INSTRUCTION_BASENAMES.has(base(p))

/**
 * MCP server configs (R4, 2026-10-05): `.mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`,
 * `mcp-servers.json`… — each server is a command the agent launches with its own permissions, so
 * adding `npx -y <anything>` there is new code running on every session. It assessed medium
 * (configuration_change). Any JSON whose basename starts with `mcp` / `.mcp`.
 */
export const isMcpConfig = (p: string) => /^\.?mcp(?:[._-][\w.-]*)?\.jsonc?$/.test(base(p))

/** Hot-path tokens of a path, with the calibrated exceptions (P3 proxy, P4 migrations, R4-09). */
function hotTokens(p: string): Array<[string, string]> {
  const out: Array<[string, string]> = []
  const dirToks = new Set(dirSegments(p).flatMap(x => tokenize(x)))
  const schemaFile = ['.sql', '.prisma'].includes(ext(p)) || base(p).includes('schema')
  // R4-09: tokens that are only meant at the START of a separator-delimited chunk — `storage-paths`,
  // `storageClient`, `buckets/` yes; `useLocalStorage` (the browser's per-tab store) no.
  const chunkHeads = new Set(p.split(/[/._-]+/).map(ch => tokenize(ch)[0]).filter(Boolean))
  const uiFile = ['.tsx', '.jsx', '.vue', '.svelte'].includes(ext(p)) || dirSegments(p).some(s => s === 'components' || s === 'ui')
  for (const tok of tokenize(p)) {
    const signal = TOKEN_SIGNAL.get(tok)
    if (!signal) continue
    if (MIGRATION_TOKENS.has(tok) && !dirToks.has(tok) && !schemaFile) continue
    if (CHUNK_HEAD_TOKENS.has(tok) && !chunkHeads.has(tok)) continue
    // R4-09: an InviteButton renders a button; what grants access is the server code it calls.
    if (INVITE_TOKENS.has(tok) && uiFile) continue
    out.push([tok, signal])
  }
  // P3: Next.js 16 renamed middleware.ts to proxy.ts — cloud's src/proxy.ts IS its auth boundary.
  // R4-09: and only where Next looks for it — the project root or src/. `tools/dev/proxy.ts` is a
  // dev server's proxy and was a false high.
  if (/^(?:src\/)?proxy\.[cm]?[jt]s$/.test(p)) out.push(['proxy', 'auth'])
  // R4-09: a drizzle schema file under a db directory is the database's shape.
  if (/^schema\.[cm]?[jt]s$/.test(base(p)) && dirSegments(p).some(s => SCHEMA_DIRS.has(s))) out.push(['schema', 'data_loss'])
  return out
}
const CHUNK_HEAD_TOKENS = new Set(['storage', 'bucket', 'buckets'])
const INVITE_TOKENS = new Set(['invite', 'invites'])

// ── Dependencies ─────────────────────────────────────────────────────────────────────────────

const DEP_KEYS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
const LIFECYCLE = ['preinstall', 'install', 'postinstall', 'prepare']

type Json = Record<string, unknown>

/**
 * A side that does not exist (added or deleted file) is `{}`. A side that exists and could not be
 * read is `'unparseable'` — never `{}`, which would read as "no scripts" and pass for free.
 */
function jsonSide(sha: string, blob: (sha: string) => Buffer | null): Json | 'unparseable' {
  if (!exists(sha)) return {}
  const buf = blob(sha)
  return buf === null ? 'unparseable' : parseJsonBlob(buf)
}

function parseJsonBlob(buf: Buffer | null): Json | 'unparseable' {
  if (buf === null) return {}
  try {
    const v = JSON.parse(buf.toString('utf8').replace(/^\uFEFF/, ''))
    return v && typeof v === 'object' ? (v as Json) : 'unparseable'
  } catch { return 'unparseable' }
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {})

/** Lines (1-based) of a pyproject.toml that declare dependencies. */
function pyprojectDependencyLines(text: string): Set<number> {
  const out = new Set<number>()
  const ls = text.split(/\r?\n/)
  let table = ''
  let inArray = false
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i].trim()
    if (inArray) { out.add(i + 1); if (l.includes(']')) inArray = false; continue }
    const h = /^\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/.exec(l)
    if (h) { table = h[1]; continue }
    const depTable = /(^|\.)(dev-)?dependencies$/.test(table) || table === 'dependency-groups' || table.endsWith('optional-dependencies')
    const arrayStart = /^[\w.-]*dependencies[\w.-]*\s*=\s*\[/.test(l) || (depTable && /=\s*\[/.test(l))
    if (depTable || arrayStart) {
      if (l && !l.startsWith('#')) out.add(i + 1)
      if (/=\s*\[/.test(l) && !/\]\s*(#.*)?$/.test(l)) inArray = true
    }
  }
  return out
}

/** Lines (1-based) of a go.mod inside a `require` directive. */
function goModRequireLines(text: string): Set<number> {
  const out = new Set<number>()
  let inBlock = false
  text.split(/\r?\n/).forEach((raw, i) => {
    const l = raw.trim()
    if (/^require\s*\($/.test(l)) { inBlock = true; return }
    if (inBlock && l.startsWith(')')) { inBlock = false; return }
    if ((inBlock && l && !l.startsWith('//')) || /^require\s+\S+\s+\S+/.test(l)) out.add(i + 1)
  })
  return out
}

// ── The plan of what to read, and the classification ────────────────────────────────────────

type Kind = 'doc' | 'image' | 'lockfile' | 'generated' | 'test' | 'config' | 'code' | 'binary'

function kindOf(e: DiffEntry): Kind {
  const p = e.path
  if (isLockfile(p)) return 'lockfile'
  if (isTestPath(p)) return 'test'
  if (isGenerated(p)) return 'generated'
  if (IMAGE_EXT.has(ext(p))) return 'image'
  if (DOC_EXT.has(ext(p)) && !isManifestTxt(p)) return 'doc'
  if (configWhy(p)) return 'config'
  if (e.added === null) return 'binary'
  return 'code'
}

/** A doc/image that could be passive by path alone; the bytes still have to prove it. */
function passiveCandidate(e: DiffEntry, k: Kind): boolean {
  return (k === 'doc' || k === 'image') && operationalWhy(e.path) === null && e.status !== 'D'
}

/** Content scan targets: authored text with added lines. Tests are never scanned; lockfiles are
 *  resolver output (integrity hashes whose base64 forms false credential shapes, and the one
 *  file that can blow the cap alone) whose risk is the dependency change itself. */
function scanTarget(e: DiffEntry, k: Kind): boolean {
  return e.added !== null && k !== 'test' && k !== 'lockfile'
}

const lineBytes = (f: AddedFile | undefined) =>
  (f?.lines ?? []).reduce((n, l) => n + Buffer.byteLength(l.text, 'utf8') + 1, 0)

export interface ScanPlan {
  /** The cap was exceeded: nothing is passive, and content past the cap was not scanned. */
  limited: boolean
  /** Blobs the classification needs, by purpose. */
  docBlobs: string[]
  imageBlobs: string[]
  parseBlobs: string[]
}

/**
 * Decide, before anything is read, what the classification will need and whether the scan fits
 * under the cap. Docs are proven passive by reading their whole head blob, so their size counts
 * against the cap together with every added line that will be scanned; images are read only for
 * their signature and do not count.
 */
export function scanPlan(entries: DiffEntry[], added: Map<string, AddedFile>,
  size: (sha: string) => number | null, capBytes = SCAN_CAP_BYTES): ScanPlan {
  let total = 0
  const docBlobs: string[] = []
  const imageBlobs: string[] = []
  const parseBlobs: string[] = []
  for (const e of entries) {
    const k = kindOf(e)
    if (scanTarget(e, k)) total += lineBytes(added.get(e.path))
    if (passiveCandidate(e, k) && k === 'doc' && exists(e.newBlob)) {
      total += size(e.newBlob) ?? capBytes + 1   // unknown size: fail closed
      docBlobs.push(e.newBlob)
    }
    if (passiveCandidate(e, k) && k === 'image' && exists(e.newBlob) && (size(e.newBlob) ?? Infinity) <= IMAGE_READ_MAX) {
      imageBlobs.push(e.newBlob)
    }
    const b = base(e.path)
    const testBefore = isTestPath(e.oldPath ?? e.path) && ['M', 'R', 'D', 'T'].includes(e.status)
    if (b === 'package.json' || b === 'pyproject.toml' || b === 'go.mod' || testBefore) {
      for (const s of [e.oldBlob, e.newBlob]) if (exists(s) && (size(s) ?? Infinity) <= PARSE_MAX) parseBlobs.push(s)
    }
  }
  const limited = total > capBytes
  return { limited, docBlobs: limited ? [] : docBlobs, imageBlobs, parseBlobs }
}

/** Every blob `classify` will ask for. */
export function blobsNeeded(plan: ScanPlan): string[] {
  return [...new Set([...plan.docBlobs, ...plan.imageBlobs, ...plan.parseBlobs])]
}

export interface ClassifyInput {
  entries: DiffEntry[]
  added: Map<string, AddedFile>
  blob: (sha: string) => Buffer | null
  size: (sha: string) => number | null
  riskPaths: RiskPathRule[]
  capBytes?: number
}

export interface Classification {
  changed_files: number
  changed_lines: number
  tier: ReviewTier
  /** HIGH reasons, one per (code, signal, path). Empty unless the tier is high. */
  high: Reason[]
  /** MEDIUM reasons, aggregated per code. Informational, and only reported when not high. */
  medium: Reason[]
  tests_touched: TestTouched[]
}

const HIGH_ORDER = ['secret_in_diff', 'entry_point', 'review_policy', 'privileged_key', 'dangerous_sink', 'process_boundary', 'schema_change',
  'install_script', 'executable_mode', 'shell_source', 'hot_path', 'project_path']
const MEDIUM_ORDER = ['test_weakened', 'scan_limit', 'dependency_added', 'configuration_change', 'executable_change',
  'lockfile_change', 'operational_doc', 'passive_unproven', 'tests_only']

export function classify(input: ClassifyInput): Classification {
  const { entries, added, blob, size, riskPaths } = input
  const plan = scanPlan(entries, added, size, input.capBytes)
  const cap = input.capBytes ?? SCAN_CAP_BYTES

  const high = new Map<string, Reason & { count?: number }>()
  const addHigh = (r: Reason) => {
    const key = `${r.code}|${r.signal ?? ''}|${r.path ?? ''}`
    if (!high.has(key)) high.set(key, r)
  }
  const kinds = new Map<DiffEntry, Kind>()
  for (const e of entries) kinds.set(e, kindOf(e))

  // ── changed_lines: authored lines only. Reported, never a tier input. ─────────────────────
  let changedLines = 0
  for (const e of entries) {
    const k = kinds.get(e)!
    if (k === 'lockfile' || k === 'generated' || e.added === null) continue
    changedLines += e.added + (e.deleted ?? 0)
  }

  // ── HIGH by path: evidence in WHERE the change is, on both sides of a rename ──────────────
  const deferredHot: Array<{ e: DiffEntry; r: Reason }> = []
  for (const e of entries) {
    for (const p of e.oldPath && e.oldPath !== e.path ? [e.path, e.oldPath] : [e.path]) {
      const seen = new Set<string>()
      const k = kinds.get(e)!
      for (const [tok, signal] of hotTokens(p)) {
        if (seen.has(signal)) continue
        seen.add(signal)
        const r: Reason = { code: 'hot_path', signal, path: p, detail: `token: ${tok}` }
        // P6 (calibration): a test-only change under auth/ or billing/ is not high — 26 commit
        // highs were tests ADDED there. It stays reported (tests_only) and due when it weakens.
        if (k === 'test') continue
        // P5: a doc is judged after its bytes — a spec doc proven passive does not fire on the
        // story id in its directory (specs/AUTH-02/design.md).
        if (k === 'doc' || k === 'image') deferredHot.push({ e, r })
        else addHigh(r)
      }
      if (p === e.path && e.status === 'A' && ENTRY_POINT_PATH.test(p) && k !== 'test') {
        addHigh({ code: 'entry_point', signal: 'security', path: p, detail: 'a new request handler — new attack surface (auth, IDOR, secrets)' })
      }
      if (SHELL_EXT.has(ext(p)) || (p.startsWith('.github/workflows/') && ['.yml', '.yaml'].includes(ext(p)))) {
        addHigh({ code: 'shell_source', signal: 'shell_process', path: p, detail: SHELL_EXT.has(ext(p)) ? `${ext(p)} script` : 'a CI workflow runs commands' })
      }
      const selfRun = selfRunningShell(p)
      if (selfRun) addHigh({ code: 'shell_source', signal: 'shell_process', path: p, detail: selfRun })
      if (isReviewPolicyPath(p)) {
        addHigh({ code: 'review_policy', signal: 'security', path: p, detail: 'it decides how changes are reviewed or gated — a change to it is reviewed' })
      } else if (isAgentInstructions(p)) {
        addHigh({ code: 'review_policy', signal: 'security', path: p, detail: 'agent instructions — every later change is written under them, so a change to them is reviewed' })
      } else if (isMcpConfig(p)) {
        addHigh({ code: 'review_policy', signal: 'security', path: p, detail: 'an MCP server config — each server is a command the agent runs with its permissions' })
      }
      for (const rule of riskPaths) {
        if (rule.re.test(p)) addHigh({ code: 'project_path', signal: rule.signal, path: p, detail: `${rule.glob} — ${rule.why}` })
      }
    }
    // A mode moving to or from executable. A file BORN executable counts; a deletion does not.
    if (e.status !== 'D' && e.oldMode !== e.newMode && (e.oldMode === '100755' || e.newMode === '100755')) {
      addHigh({ code: 'executable_mode', signal: 'permissions', path: e.path, detail: `mode ${e.oldMode} → ${e.newMode}` })
    }
    // Lifecycle scripts run on every `npm install`, on every machine, with the user's rights.
    if (base(e.path) === 'package.json') {
      const before = jsonSide(e.oldBlob, blob)
      const after = jsonSide(e.newBlob, blob)
      if (after === 'unparseable' || before === 'unparseable') {
        addHigh({ code: 'install_script', signal: 'shell_process', path: e.path, detail: 'package.json does not parse — its lifecycle scripts cannot be compared (fail closed)' })
      } else {
        const bs = obj(before.scripts), as = obj(after.scripts)
        const changed = LIFECYCLE.filter(k => JSON.stringify(bs[k]) !== JSON.stringify(as[k]))
          .map(k => `${k} ${bs[k] === undefined ? 'added' : as[k] === undefined ? 'removed' : 'changed'}`)
        if (changed.length) addHigh({ code: 'install_script', signal: 'shell_process', path: e.path, detail: changed.join(', ') })
      }
    }
  }

  // ── HIGH by content: ADDED lines, capped ────────────────────────────────────────────────
  let scanned = 0
  let cutShort = false
  for (const e of entries) {
    const k = kinds.get(e)!
    if (!scanTarget(e, k)) continue
    const f = added.get(e.path)
    if (!f || f.lines.length === 0) continue
    const bytes = lineBytes(f)
    if (scanned + bytes > cap) { cutShort = true; continue }
    scanned += bytes
    const passiveDoc = k === 'doc' && operationalWhy(e.path) === null
    const docLike = k === 'doc'
    const hits = new Map<string, { line: number; count: number; what: string; signal: string }>()
    const hit = (code: string, signal: string, line: number, what: string) => {
      const h = hits.get(code)
      if (h) h.count++
      else hits.set(code, { line, count: 1, what, signal })
    }
    const code = codeOfLines(f.lines)
    const routeFile = dirSegments(e.path).some(s => ROUTE_DIRS.has(s)) && kinds.get(e) !== 'test'
    for (const { n, text: raw } of f.lines) {
      const text = code.get(n) ?? ''
      // Credential shapes are scanned in passive docs too — a deliberate step past "skip passive
      // docs": a passive verdict means NO reviewer, and a live key pasted into a README is the
      // one case where that is most wrong.
      for (const [re, what] of SECRET_PATTERNS) if (re.test(raw)) { hit('secret_in_diff', 'security', n, what); break }
      if (passiveDoc) continue
      if (!docLike) for (const re of PROCESS_PATTERNS) {
        const m = re.exec(text)
        if (m) { hit('process_boundary', 'shell_process', n, m[0].trim()); break }
      }
      for (const re of SINK_PATTERNS) {
        const m = re.exec(text)
        if (m) { hit('dangerous_sink', 'security', n, m[0].trim()); break }
      }
      const pk = PRIVILEGED.exec(raw)
      if (pk) hit('privileged_key', 'security', n, pk[0])
      if (!docLike && USE_SERVER.test(text)) hit('entry_point', 'security', n, "'use server' — a server action callable from the client")
      if (!docLike && routeFile && ROUTE_REGISTRATION.test(text)) hit('entry_point', 'security', n, 'a route registration — a new endpoint (auth, IDOR, secrets)')
      if (!docLike) {
        const m = SCHEMA_CHANGE.exec(text)
        if (m) hit('schema_change', 'data_loss', n, `${m[0].trim()} — changes what the database keeps`)
      }
    }
    for (const [code, h] of hits) {
      const more = h.count > 1 ? ` (+${h.count - 1} more)` : ''
      const detail = code === 'secret_in_diff'
        ? `line ${h.line}${more}: looks like ${h.what} — remove it AND rotate it; deleting the line does not un-leak it`
        : code === 'privileged_key'
          ? `line ${h.line}${more}: ${h.what} — bypasses row-level security`
          : code === 'process_boundary'
            ? `line ${h.line}${more}: ${h.what} — spawns a process`
            : `line ${h.line}${more}: ${h.what}`
      addHigh({ code, signal: h.signal, path: e.path, detail })
    }
  }
  // A SOURCE file that git reports as binary — a `-diff` or `binary` attribute in .gitattributes
  // does that — yields no added lines at all, so the scan above saw nothing in it. Saying so is
  // the difference between "scanned, clean" and "not scanned", which read identically otherwise.
  const unscannable = entries.filter(e => kinds.get(e) === 'binary' && SOURCE_EXT.test(e.path)).map(e => e.path)
  // numstat counted added lines that the patch never attributed to the path. Whatever the cause
  // — the TAB-terminated header that once did exactly this, or the next parsing surprise — those
  // lines were not read, and "no lines found" must not pass for "clean lines found".
  const unparsed = entries.filter(e => scanTarget(e, kinds.get(e)!) && (e.added ?? 0) > 0 && !added.has(e.path)).map(e => e.path)
  const limitWhy: string[] = []
  if (plan.limited || cutShort) limitWhy.push(`more than ${Math.round(cap / 1024 / 1024)} MiB of content to scan — the rest was not read`)
  if (unscannable.length) {
    limitWhy.push(`git reports ${unscannable.length} source file(s) as binary (a -diff/binary attribute?), so their added lines were never scanned: ${unscannable.slice(0, 4).join(', ')}`)
  }
  if (unparsed.length) {
    limitWhy.push(`${unparsed.length} file(s) whose added lines could not be read from the diff: ${unparsed.slice(0, 4).join(', ')}`)
  }
  const limited = limitWhy.length > 0

  // ── Passive: proven by the candidate's bytes, never by the extension alone ─────────────────
  const verdict = new Map<DiffEntry, { passive: true } | { passive: false; code: string; why: string }>()
  for (const e of entries) {
    const k = kinds.get(e)!
    verdict.set(e, passiveVerdict(e, k, limited, blob, added.get(e.path)))
  }
  for (const { e, r } of deferredHot) if (!verdict.get(e)!.passive) addHigh(r)

  // ── Tests touched: pre-existing tests that were modified or deleted ─────────────────────
  const tests: TestTouched[] = []
  for (const e of entries) {
    const before = e.oldPath ?? e.path
    if (!isTestPath(before) || !['M', 'R', 'D', 'T'].includes(e.status)) continue
    const gone = e.status === 'D' || !isTestPath(e.path)
    const oldBuf = exists(e.oldBlob) ? blob(e.oldBlob) : null
    const newBuf = gone ? null : (exists(e.newBlob) ? blob(e.newBlob) : null)
    const unreadable = oldBuf === null || (!gone && newBuf === null)
    const oldText = oldBuf?.toString('utf8') ?? ''
    const newText = newBuf?.toString('utf8') ?? ''
    const aBefore = countAssertions(oldText, before)
    const aAfter = gone ? 0 : countAssertions(newText, e.path)
    const skips = gone ? 0 : Math.max(0, countSkips(newText) - countSkips(oldText))
    tests.push({
      path: gone ? before : e.path,
      assertions_before: aBefore,
      assertions_after: aAfter,
      skips_added: skips,
      deleted: gone,
      // An unreadable blob cannot prove the test intact, so it counts as weakened (fail closed).
      weakened: gone || aAfter < aBefore || skips > 0 || unreadable,
    })
  }

  // ── Dependencies added ─────────────────────────────────────────────────────────────────
  const depReasons: Reason[] = []
  for (const e of entries) {
    const b = base(e.path)
    let names: string[] = []
    if (b === 'package.json') {
      const before = jsonSide(e.oldBlob, blob)
      const after = jsonSide(e.newBlob, blob)
      if (before !== 'unparseable' && after !== 'unparseable') {
        for (const key of DEP_KEYS) {
          const was = obj(before[key])
          for (const name of Object.keys(obj(after[key]))) if (!(name in was)) names.push(name)
        }
      }
    } else if (/^requirements.*\.txt$/.test(b)) {
      names = (added.get(e.path)?.lines ?? []).map(l => l.text.trim())
        .filter(t => t && !t.startsWith('#') && !t.startsWith('-'))
        .map(t => t.split(/[<>=!~;\[\s]/)[0])
    } else if (b === 'pyproject.toml' || b === 'go.mod') {
      const buf = exists(e.newBlob) ? blob(e.newBlob) : null
      if (buf) {
        const depLines = b === 'go.mod' ? goModRequireLines(buf.toString('utf8')) : pyprojectDependencyLines(buf.toString('utf8'))
        names = (added.get(e.path)?.lines ?? []).filter(l => depLines.has(l.n)).map(l => l.text.trim())
          .filter(t => t && !t.startsWith('#') && !t.startsWith('//') && !/^\[|^\]|^\)/.test(t))
          .map(t => t.replace(/^require\s+/, '').replace(/^["']/, '').split(/[\s"'<>=!~;,\[]/)[0])
          .filter(Boolean)
      }
    }
    if (names.length) {
      const shown = names.slice(0, 6).join(', ') + (names.length > 6 ? `, … (${names.length})` : '')
      depReasons.push({ code: 'dependency_added', path: e.path, detail: `new: ${shown}` })
    }
  }

  // ── MEDIUM reasons, aggregated per code ─────────────────────────────────────────────────
  const groups = new Map<string, { paths: string[]; whys: string[] }>()
  const group = (code: string, path: string, why: string) => {
    const g = groups.get(code) ?? { paths: [], whys: [] }
    g.paths.push(path); g.whys.push(why)
    groups.set(code, g)
  }
  const nonPassive = entries.filter(e => !verdict.get(e)!.passive)
  const onlyTests = nonPassive.length > 0 && nonPassive.every(e => kinds.get(e) === 'test')
  for (const e of nonPassive) {
    const v = verdict.get(e)!
    if (v.passive) continue
    if (onlyTests) continue
    if (v.code === 'none') continue
    group(v.code, e.path, v.why)
  }
  const medium: Reason[] = []
  const weakened = tests.filter(t => t.weakened)
  if (weakened.length) {
    medium.push({ code: 'test_weakened', path: weakened[0].path,
      detail: `${weakened.length} pre-existing test file(s) lost assertions, gained a skip, or were deleted: ${weakened.slice(0, 4).map(t => t.path).join(', ')}` })
  }
  if (limited) {
    medium.push({ code: 'scan_limit', detail: `${limitWhy.join('; ')} — so nothing can be passive (fail closed)` })
  }
  medium.push(...depReasons)
  for (const [code, g] of groups) {
    const names = g.paths.slice(0, 5).join(', ') + (g.paths.length > 5 ? `, … (${g.paths.length})` : '')
    const why = g.paths.length === 1 ? ` — ${g.whys[0]}` : ''
    medium.push({ code, path: g.paths[0], detail: `${g.paths.length} file(s): ${names}${why}` })
  }
  if (onlyTests) {
    medium.push({ code: 'tests_only', path: nonPassive[0].path, detail: `${nonPassive.length} test file(s), nothing else that is not passive` })
  }
  medium.sort((a, b) => MEDIUM_ORDER.indexOf(a.code) - MEDIUM_ORDER.indexOf(b.code))

  const highList = [...high.values()].sort((a, b) =>
    HIGH_ORDER.indexOf(a.code) - HIGH_ORDER.indexOf(b.code) || (a.path ?? '').localeCompare(b.path ?? ''))

  const tier: ReviewTier = highList.length > 0 ? 'high'
    : entries.length > 0 && !limited && entries.every(e => verdict.get(e)!.passive) ? 'passive'
    : 'medium'

  return { changed_files: entries.length, changed_lines: changedLines, tier, high: highList, medium, tests_touched: tests }
}

/**
 * A gitlink (mode 160000) points at another repository's commit: what it pulls in is not in this
 * diff at all. Its "bytes" are a commit id — or, when that commit happens to live in this
 * repository, a commit object, which reads as valid UTF-8 prose to a byte proof. The regular-file
 * mode rule is what keeps a gitlink named `docs/x.md` from passing as a document.
 */
const SUBMODULE_WHY = 'a submodule pointer (mode 160000) — another repository\'s code, which this diff does not contain'

function passiveVerdict(e: DiffEntry, k: Kind, limited: boolean, blob: (sha: string) => Buffer | null,
  f: AddedFile | undefined): { passive: true } | { passive: false; code: string; why: string } {
  if (k === 'lockfile') return { passive: false, code: 'lockfile_change', why: 'lockfile (counted as 0 lines)' }
  if (k === 'config') return { passive: false, code: 'configuration_change', why: configWhy(e.path) ?? 'configuration' }
  if (k === 'test') return { passive: false, code: 'executable_change', why: 'test code' }
  if (k === 'generated') return { passive: false, code: 'executable_change', why: 'generated (counted as 0 lines)' }
  if (k === 'binary') return { passive: false, code: 'executable_change', why: 'binary (counted as 0 lines)' }
  if (k === 'code') {
    if (e.oldMode === '160000' || e.newMode === '160000') return { passive: false, code: 'executable_change', why: SUBMODULE_WHY }
    const known = SOURCE_EXT.test(e.path)
    return { passive: false, code: 'executable_change', why: known ? 'code' : 'unknown kind — a file whose kind cannot be determined is never passive' }
  }
  const op = operationalWhy(e.path)
  if (op) return { passive: false, code: 'operational_doc', why: op }
  if (e.status === 'D') return { passive: false, code: 'passive_unproven', why: 'deleted — no head bytes to prove it passive' }
  for (const m of [e.status === 'A' ? null : e.oldMode, e.newMode]) {
    if (m !== null && m !== '100644') {
      return { passive: false, code: 'passive_unproven', why: m === '160000' ? SUBMODULE_WHY : `mode ${m} — only a regular non-executable file (100644) can be passive` }
    }
  }
  if (limited) return { passive: false, code: 'none', why: 'scan limit' }
  const buf = blob(e.newBlob)
  if (buf === null) return { passive: false, code: 'passive_unproven', why: 'its bytes could not be read, so nothing proves it passive' }

  if (k === 'image') {
    const x = ext(e.path)
    const png = buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    const jpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
    const gif = buf.length >= 6 && ['GIF87a', 'GIF89a'].includes(buf.subarray(0, 6).toString('latin1'))
    const webp = buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP'
    const ok = x === '.png' ? png : x === '.gif' ? gif : x === '.webp' ? webp : jpeg
    return ok ? { passive: true } : { passive: false, code: 'passive_unproven', why: `its bytes do not start with the ${x.slice(1).toUpperCase()} signature — it is not the image its name says` }
  }

  if (buf.includes(0)) return { passive: false, code: 'passive_unproven', why: 'contains a NUL byte' }
  let text: string
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf) } catch {
    return { passive: false, code: 'passive_unproven', why: 'not valid UTF-8' }
  }
  if (text.replace(/^\uFEFF/, '').startsWith('#!')) {
    return { passive: false, code: 'passive_unproven', why: 'starts with #! — a script wearing a document extension' }
  }
  for (const { n, text: line } of f?.lines ?? []) {
    for (const [re, what] of DOC_EXECUTABLE) {
      if (re.test(line)) return { passive: false, code: 'passive_unproven', why: `added line ${n} carries ${what} — markup that can execute when rendered` }
    }
  }
  return { passive: true }
}

// ── Raise, due, plan ─────────────────────────────────────────────────────────────────────────

/**
 * What a path-and-content classifier cannot see — gentle-ai's escalation items. The agent may
 * name one of these to RAISE the tier; nothing names its way down.
 */
export const RAISE_ITEMS = ['data', 'security', 'contract', 'concurrency', 'delivery', 'untestable'] as const
export type RaiseItem = typeof RAISE_ITEMS[number]

export const TIER_RANK: Record<ReviewTier, number> = { passive: 0, medium: 1, high: 2 }

export interface Raised { from: ReviewTier; to: ReviewTier; because: RaiseItem; reason: string }

export interface Due { due: boolean; reason: string }

export function reviewDue(tier: ReviewTier, tests: TestTouched[], changedLines: number, alreadyClosed: boolean): Due {
  if (alreadyClosed) return { due: false, reason: 'already_reviewed' }
  if (tier === 'high') return { due: true, reason: 'high_risk' }
  if (tests.some(t => t.weakened)) return { due: true, reason: 'test_weakened' }
  if (tier === 'medium' && changedLines >= SLICE_BUDGET_LINES) return { due: true, reason: 'slice_budget_reached' }
  if (tier === 'medium') return { due: false, reason: 'under_budget' }
  return { due: false, reason: 'passive' }
}

/**
 * `refute` (adoption #14): a separate, clean-session step confirms or refutes each blocking finding
 * BEFORE the one correction is spent. It follows the TIER, not `due` — per story every story gets a
 * reviewer whatever `due` says, so a medium candidate that is "not due" still has a refuter to run.
 */
export interface Plan { reviewers: number; focus?: string[]; security?: boolean; dual?: boolean; refute?: boolean }

/**
 * What the leader dispatches. The CLI decides; the leader follows — a number of reviewers that
 * an agent picks for itself is a number that drifts toward zero under time pressure.
 */
export function planFor(tier: ReviewTier, due: Due, reasons: Reason[], raised: Raised | null, strict: boolean): Plan {
  const refute = tier !== 'passive'
  if (!due.due) return { reviewers: 0, ...(refute ? { refute } : {}) }
  if (tier === 'high') {
    const signals = [...new Set(reasons.map(r => r.signal).filter((s): s is string => !!s))]
      .sort((a, b) => SIGNAL_ORDER.indexOf(a) - SIGNAL_ORDER.indexOf(b))
    const focus = [...signals]
    if (raised && !focus.includes(raised.because)) focus.push(raised.because)
    const security = signals.some(s => SECURITY_SIGNALS.has(s)) || (!!raised && (raised.because === 'security' || raised.because === 'data'))
    return { reviewers: 1, focus, security, dual: strict, refute }
  }
  const codes = [...new Set(reasons.map(r => r.code))]
  return { reviewers: 1, focus: codes.slice(0, 4), refute }
}
