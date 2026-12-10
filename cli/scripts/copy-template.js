// Copies the SiSaaS template into cli/template/ so it gets bundled with the npm package.
// Runs after tsup build: "build": "tsup ... && node scripts/copy-template.js"
const { cpSync, mkdirSync, existsSync, rmSync } = require('fs')
const { resolve, join } = require('path')

const SRC      = resolve(__dirname, '../../template')
const REPO     = resolve(__dirname, '../..')
const DEST     = resolve(__dirname, '../template')

// Layout v2 (2026-08-26): template/ itself is shaped like the project it
// produces — machinery under `.sisaas/`, deliverable scaffolding in docs/,
// specs/ at the root. The bundle mirrors it 1:1.
const COPY_DIRS  = ['.claude', '.github', '.sisaas', 'docs', 'specs']
// `HANDOFF.md` is here because it was NOT, and a project created by `sisaas init` shipped
// without it. Every phase agent opens with "Read HANDOFF.md first — entries addressed to
// this phase are inputs, not suggestions", so on a fresh project each one was told to read
// a file that did not exist. The seed carries the header, the six rules and the entry
// format, which is what makes the first entry look like the others.
//
// It is not a cosmetic omission: in the first real project the file was created ad hoc,
// stayed untracked, and was later truncated to zero bytes by a patch script, destroying
// ~70 entries with no git object to restore from. A file the harness ships is a file the
// project's first commit tracks.
//
// `state.json` is deliberately NOT here — `init` writes it from the in-memory default, so
// bundling a copy would be a second source for the same truth.
//
// `.gitignore` is deliberately not here either, for two stacked reasons: npm NEVER
// publishes a file named .gitignore in a tarball, so the bundled copy could not reach an
// npm-installed user — the entry was inoperative in the only distribution channel
// package.json declares. And `init` writes the project's .gitignore from its own list
// (unconditionally, since 2026-08-22 — it used to live inside `if (!skipGit)` and
// `--skip-git` projects shipped with none). One source, and it is the one that executes.
const COPY_FILES = ['AGENTS.md', 'README.md', 'init.sh', '.gitattributes']

// Repo-root files that every project needs but that are NOT duplicated inside
// template/ — one source of truth, bundled in at build time.
//
// The project-scoped checks are appended from their own declaration rather than listed here,
// because listing them here is precisely what nobody did: both existed, both were wired into
// the HARNESS's CI where there is no project to examine, and both therefore exited 0 forever.
// `scripts/check-project-checks-ship.js` fails the build if an entry in that declaration is not
// shipped here AND named in the project's own workflow. See scripts/lib/project-checks.js.
const { PROJECT_CHECKS } = require('../../scripts/lib/project-checks')

const REPO_FILES = [
  ['skills-manifest.json',              '.sisaas/skills-manifest.json'],
  ['scripts/check-skill-contract.js',   '.sisaas/scripts/check-skill-contract.js'],
  // Not a check — the query tool over ~/.claude/ss-learning/. ss-preflight runs it at
  // project start (prior lessons for this core/archetype); /ss-learn uses it for
  // tag-based retrieval. Ships so a project can ask its own questions without the CLI.
  ['scripts/ss-memory.js',              '.sisaas/scripts/ss-memory.js'],
  ['scripts/check-mcp-contract.js',     '.sisaas/scripts/check-mcp-contract.js'],
  // A finding had no LIFECYCLE until this shipped: a reviewer named a surviving mutant, the
  // coordinator wrote it into a closed story's record, and nothing ever asked about it again.
  // Five measured defects sat as prose for a day on 2026-09-11 until the founder asked twice.
  // Reads specs/feature_list.json, so it needs nothing else.
  ['scripts/check-open-findings.js',    '.sisaas/scripts/check-open-findings.js'],
  // A "ceiling" is a declared limit, and it is the easiest place in the method to hide work:
  // the word makes an unfixed finding read as a considered decision. the field run 2026-09-15, six
  // ceilings reviewed after the founder asked whether they were really unfixable — five were
  // not, and one was hiding a hole the shell's own no-op walked through. A sixth had expired
  // silently when its blocking story sealed. Reads specs/feature_list.json, nothing else.
  ['scripts/check-ceilings.js',         '.sisaas/scripts/check-ceilings.js'],
  // The SDD flow builds UI before the data exists, so a mock is the bridge — and that is
  // correct. What was missing is the other half: nothing ever scheduled the bridge's removal.
  // the field run 2026-09-16, found by the founder opening the product:
  // their own profile showed someone else's name and email, and the public landing carried
  // three invented customers claiming verified outcomes, for a business that declares
  // in eight places that it cannot give migration advice. One story had even deleted a
  // NEIGHBOURING mock for this exact reason and left this one alive, because the file was not
  // in its contract. The knowledge existed and had nowhere to live. Reads specs/feature_list.json.
  ['scripts/check-scaffolding-expiry.js', '.sisaas/scripts/check-scaffolding-expiry.js'],
  // ss-architecture Step 6 tells the agent to scan every conditional skill it installs with
  // `node .sisaas/scripts/check-skill-security.js --dir ~/.claude/skills/<name>`. The script
  // existed only in the harness repo, so the first real run installed two third-party skills
  // unscanned and recorded the missing file as a finding (the field run, 2026-08-27). Needs lib/scope.js,
  // shipped above.
  ['scripts/check-skill-security.js',   '.sisaas/scripts/check-skill-security.js'],
  ['scripts/lib/scope.js',              '.sisaas/scripts/lib/scope.js'],
  // The credential-shape list check-mcp-secrets.js scans with. Its home is hooks/lib/ (the
  // learning-store redaction uses it too); the check reads it from ./lib/ once shipped.
  ['hooks/lib/secret-shapes.js',        '.sisaas/scripts/lib/secret-shapes.js'],
  ...PROJECT_CHECKS.map(c => [c.script, `.sisaas/${c.script}`]),
]

// Hooks live at the PLUGIN root (repo `hooks/`) — that is their single source. They are
// assembled into the bundled template's `.claude/` so `sisaas init` drops them into each
// generated project, where they run against that project's own files.
//
// **`['agents', '.claude/agents']` was here and is deliberately gone.** The 24 phase-agent
// files existed twice — in the installed plugin, invoked as `sisaas:ss-backlog`, and in every
// project at 448 KB, invoked as `ss-backlog` — both executable, with nothing declaring which
// one runs. In the last full run the orchestrator invoked the plugin's, so the project's copies
// never participated and were stale by the time the run ended. The copy existed to make a run
// reproducible and could not: copying files reproduces nothing if nobody guarantees they are
// the ones executed.
//
// One executable copy now — the plugin's — and the project records the VERSION instead
// (`state.harness_version`, plus `harness_version` on every `gate_log` entry). That is the
// same mechanism the gate seal already uses for documents, and it is what someone actually
// needs to repeat a run: install that version.
//
// The removal is made in BOTH lists that decide what a project gets — here (into the bundle)
// and `TEMPLATE_COPY_DIRS` / the copy filter in `cli/src/commands/init.ts` (out of it) —
// because a fix to only one of them is how a project once shipped with no `HANDOFF.md`.
const REPO_DIRS = [
  ['hooks',  '.claude/hooks'],
]

// Excludes the .git directory itself, not any path containing the string ".git" —
// `.includes('.git')` also matches `.github`, `.gitignore` and `.gitattributes`,
// which silently dropped the CI workflows from every bundled template.
const isGitDir = (p) => /[\\/]\.git([\\/]|$)/.test(p)

// Interpreter caches are never source. 2026-10-04: a Python probe of the InsAIts monitor left
// `hooks/__pycache__/` behind and this generator shipped it into the bundle — every project
// `init`ed from that build would have received a stale bytecode cache of a hook.
const isCache = (p) => /[\\/]__pycache__([\\/]|$)/.test(p) || /\.py[co]$/.test(p)

const copySource = p => !isGitDir(p) && !isCache(p)
// hooks.json is the plugin's own hook registration; projects use .claude/settings.json
const copyHook = p => copySource(p) && !p.endsWith('hooks.json')

module.exports = { COPY_DIRS, COPY_FILES, REPO_FILES, REPO_DIRS, copySource, copyHook }

if (require.main !== module) return

if (!existsSync(SRC)) {
  console.warn('[copy-template] Source not found:', SRC, '— skipping bundle copy')
  process.exit(0)
}

// Clean and recreate destination
if (existsSync(DEST)) rmSync(DEST, { recursive: true, force: true })
mkdirSync(DEST, { recursive: true })

for (const dir of COPY_DIRS) {
  const src = join(SRC, dir)
  if (existsSync(src)) {
    cpSync(src, join(DEST, dir), {
      recursive: true,
      filter: copySource,
    })
  }
}

for (const file of COPY_FILES) {
  const src = join(SRC, file)
  if (existsSync(src)) cpSync(src, join(DEST, file))
}

for (const [from, to] of REPO_FILES) {
  const src = join(REPO, from)
  if (!existsSync(src)) {
    console.warn('[copy-template] Missing repo file:', from)
    continue
  }
  mkdirSync(resolve(join(DEST, to), '..'), { recursive: true })
  cpSync(src, join(DEST, to))
}

for (const [from, to] of REPO_DIRS) {
  const src = join(REPO, from)
  if (!existsSync(src)) {
    console.warn('[copy-template] Missing repo dir:', from)
    continue
  }
  cpSync(src, join(DEST, to), {
    recursive: true,
    filter: copyHook,
  })
}

console.log('[copy-template] Template bundled into cli/template/')

// MCP reads the published phase agent text from the CLI installation. Keep it
// outside the project template so init never installs a second executable agent.
const mcpAgents = join(REPO, 'cli', 'dist', 'phase-agents')
rmSync(mcpAgents, { recursive: true, force: true })
cpSync(join(REPO, 'agents'), mcpAgents, { recursive: true })

// The local panel is a static asset of the CLI, shipped by the dist package entry.
const panelDist = join(REPO, 'cli', 'dist', 'panel')
mkdirSync(panelDist, { recursive: true })
cpSync(join(REPO, 'cli', 'src', 'panel', 'index.html'), join(panelDist, 'index.html'))
