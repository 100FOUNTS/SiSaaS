#!/usr/bin/env node
// Distribution — the plugin and the CLI can be INSTALLED by someone who is not in this repo.
//
// docs/INTERFAZ.md §6: SiSaaS reached users only through `git clone` + `install.sh`. Three things
// stood between that and `/plugin marketplace add` / `npm i -g sisaas` / `brew` / `scoop`:
//   1. no `.claude-plugin/marketplace.json`, so `/plugin marketplace add <owner>/SiSaaS` had
//      nothing to read;
//   2. a plugin that could not reach the CLI (`mcpServers`) and had no command that opens the
//      panel — which must be run by the founder, in their own terminal, because the signing code
//      is printed only there (a command that ran it through Bash would show the code to the agent);
//   3. a package.json that could not be published, and no formula/manifest for brew/scoop.
// And one plain contradiction found on the way: plugin.json said "17-phase harness" while README.md
// said "18-phase" — the truth is PHASE_ORDER in cli/src/lib/state.ts, so every claim of a phase
// COUNT in a shipped surface is held to the length of that array. (docs/ narrates the past and is
// not scanned.)
//
// Everything here is static except the pack listing, which runs only when cli/dist exists (the
// workflow builds it earlier; a bare checkout skips that one assertion, loudly).
//
// Exit 0 = installable as declared · Exit 1 = a claim or file is missing/wrong

'use strict'
const fs = require('fs')
const path = require('path')
const { execFileSync, spawnSync } = require('child_process')

const ROOT = path.resolve(__dirname, '..')
const rel = (...p) => path.join(ROOT, ...p)
const failures = []
const fail = (m) => failures.push(m)
const read = (f) => fs.readFileSync(rel(f), 'utf8')
const json = (f) => {
  try { return JSON.parse(read(f)) } catch (e) { fail(`${f}: missing or not valid JSON (${e.message})`); return null }
}

const REPO_URL = 'https://github.com/100FOUNTS/SiSaaS'

// ── 1. marketplace.json ──────────────────────────────────────────────────────
const plugin = json('.claude-plugin/plugin.json')
const market = json('.claude-plugin/marketplace.json')
if (market) {
  // Schema: code.claude.com/docs/en/plugin-marketplaces — name, owner.name and plugins[] required;
  // a relative source starts with "./"; name charset is letters, digits, . _ -.
  const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
  if (typeof market.name !== 'string' || !NAME.test(market.name) || market.name.includes('..')) fail('marketplace.json: `name` missing or invalid')
  if (/^(claude|anthropic|agent-skills|knowledge-work)/i.test(market.name || '')) fail('marketplace.json: `name` collides with a reserved official marketplace prefix')
  if (!market.owner || typeof market.owner.name !== 'string') fail('marketplace.json: `owner.name` is required')
  if (!Array.isArray(market.plugins) || market.plugins.length !== 1) fail('marketplace.json: `plugins` must hold exactly the one plugin that lives at the repo root')
  else {
    const e = market.plugins[0]
    if (plugin && e.name !== plugin.name) fail(`marketplace.json: plugin entry "${e.name}" must equal plugin.json name "${plugin && plugin.name}" (that is the install id)`)
    if (e.source !== './') fail('marketplace.json: the plugin lives at the repo root — `source` must be "./"')
    if (typeof e.description !== 'string' || !e.description) fail('marketplace.json: plugin entry needs a description')
    // strict:false plus component fields makes "conflicting manifests"; keep the entry minimal.
    for (const k of ['commands', 'agents', 'skills', 'hooks', 'mcpServers']) {
      if (k in e) fail(`marketplace.json: plugin entry must not declare \`${k}\` — plugin.json owns components`)
    }
    // A version in both files is two sources for one number; plugin.json's wins at load time.
    if (plugin && e.version && e.version !== plugin.version) fail(`marketplace.json version ${e.version} != plugin.json version ${plugin.version}`)
  }
}

// ── 2. plugin.json: MCP server and the panel command ─────────────────────────
if (plugin) {
  const s = plugin.mcpServers && plugin.mcpServers.sisaas
  if (!s) fail('plugin.json: `mcpServers.sisaas` is not declared')
  else {
    if (s.command !== 'sisaas') fail('plugin.json: mcpServers.sisaas.command must be "sisaas" (the installed CLI)')
    if (JSON.stringify(s.args) !== JSON.stringify(['mcp'])) fail('plugin.json: mcpServers.sisaas.args must be ["mcp"]')
  }
  if (plugin.repository !== REPO_URL) fail(`plugin.json: repository must be ${REPO_URL}`)
  if (plugin.homepage !== REPO_URL) fail(`plugin.json: homepage must be ${REPO_URL}`)
  if (plugin.commands !== undefined) fail('plugin.json: do not set `commands` — it replaces the default commands/ scan')
}

{
  const f = 'commands/panel.md'
  if (!fs.existsSync(rel(f))) fail(`${f} is missing — /sisaas:panel does not exist`)
  else {
    const t = read(f)
    const fm = t.match(/^---\n([\s\S]*?)\n---\n/)
    if (!fm || !/^description:\s*\S/m.test(fm[1])) fail(`${f}: needs frontmatter with a description`)
    const body = fm ? t.slice(fm[0].length) : t
    if (!/`sisaas panel`/.test(body)) fail(`${f}: must tell the user to run \`sisaas panel\``)
    if (!/(own|propio|your) terminal/i.test(body)) fail(`${f}: must say it runs in the user's OWN terminal`)
    if (!/sign/i.test(body) || !/agent/i.test(body)) fail(`${f}: must give the one-line reason (the signing code is shown only there, so an agent cannot sign)`)
    // The command must not be able to run the panel itself: no Bash grant, and no `!`-prefixed
    // inline shell line that Claude Code would execute before the model sees the prompt.
    if (fm && /allowed-tools\s*:.*(Bash|PowerShell|Monitor)/i.test(fm[1])) fail(`${f}: must not grant Bash — an agent that runs the panel sees the signing code`)
    if (/^\s*!`?\s*sisaas/m.test(body) || /!`[^`]*sisaas panel[^`]*`/.test(body)) fail(`${f}: must not execute \`sisaas panel\` through an inline shell line`)
    if (!/do not run|don't run|no lo ejecutes|never run/i.test(body)) fail(`${f}: must instruct the model NOT to run it itself`)
  }
}

// ── 3. phase count: every claim equals PHASE_ORDER ───────────────────────────
const state = read('cli/src/lib/state.ts')
const order = state.match(/export const PHASE_ORDER: PhaseId\[\] = \[([\s\S]*?)\]/)
let N = 0
if (!order) fail('cli/src/lib/state.ts: PHASE_ORDER not found')
else N = (order[1].match(/'[a-z]+'/g) || []).length

if (N) {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean)
  // docs/ narrates history ("las siete supervivencias de 17 fases"); scripts/ quote the old claim
  // to detect it.
  const scanned = tracked.filter(f =>
    /^(README\.md|install\.sh|SOUL\.md|package\.json|\.claude-plugin\/|agents\/|skills\/|hooks\/|template\/|cli\/src\/|commands\/|packaging\/)/.test(f))
  // `cli/template 2/` was a Finder duplicate of the generated bundle, tracked by accident for weeks
  // and still claiming 17 phases. The bundle is generated (cli/template/ is ignored); any tracked
  // copy of it, under any name, is a second stale source.
  const strayBundles = [...new Set(tracked.filter(f => /^cli\/template[^/]+\//.test(f)).map(f => f.split('/').slice(0, 2).join('/')))]
  for (const d of strayBundles) fail(`${d}/ is a tracked copy of the generated bundle — delete it (cli/template/ is generated by copy-template.js)`)
  const CLAIM = /\b(\d{1,2})[- ](?:phases?|fases?)\b/gi
  for (const f of scanned) {
    let text
    try { text = fs.readFileSync(rel(f), 'utf8') } catch { continue }
    if (text.includes('\0')) continue
    let m
    CLAIM.lastIndex = 0
    while ((m = CLAIM.exec(text))) {
      const n = Number(m[1])
      // 15..21 only: "12 phases" (the strategy half) and "24 phase agents" are other, true numbers;
      // what drifted was the TOTAL, and every wrong total this repo ever carried was 15, 17 or 19.
      if (n >= 15 && n <= 21 && n !== N) fail(`${f}: says "${m[0]}" but PHASE_ORDER has ${N}`)
    }
  }
  if (plugin && !new RegExp(`\\b${N}-phase\\b`).test(plugin.description || '')) fail(`plugin.json description must state the ${N}-phase count`)
}

// ── 4. cli/package.json is publishable as `sisaas` ───────────────────────────
const cli = json('cli/package.json')
if (cli) {
  if (cli.name !== 'sisaas') fail('cli/package.json: name must be "sisaas"')
  if (cli.private) fail('cli/package.json: `private` blocks publishing')
  if (!cli.bin || cli.bin.sisaas !== 'dist/index.js') fail('cli/package.json: bin.sisaas must be dist/index.js')
  for (const f of ['dist', 'template']) if (!(cli.files || []).includes(f)) fail(`cli/package.json: files must include "${f}"`)
  const repo = cli.repository && (cli.repository.url || cli.repository)
  if (!/100FOUNTS\/SiSaaS/.test(String(repo))) fail('cli/package.json: repository must point at 100FOUNTS/SiSaaS')
  if (cli.repository && cli.repository.directory !== 'cli') fail('cli/package.json: repository.directory must be "cli" (the package is a subfolder)')
  if (cli.homepage !== REPO_URL + '#readme') fail(`cli/package.json: homepage must be ${REPO_URL}#readme`)
  if (!cli.bugs || cli.bugs.url !== REPO_URL + '/issues') fail('cli/package.json: bugs.url must be the repo issues page')
  if (!cli.engines || cli.engines.node !== '>=18') fail('cli/package.json: engines.node must be ">=18"')
  const pre = (cli.scripts || {}).prepublishOnly || ''
  if (!/tsc --noEmit/.test(pre) || !/npm run build/.test(pre)) fail('cli/package.json: prepublishOnly must run the typecheck and the build (a tarball without a fresh dist/template is the failure it prevents)')
  if (cli.version !== (plugin && plugin.version) && cli.version === undefined) fail('cli/package.json: version missing')
}

// ── 5. brew / scoop manifests ────────────────────────────────────────────────
{
  const f = 'packaging/homebrew/sisaas.rb'
  if (!fs.existsSync(rel(f))) fail(`${f} is missing`)
  else {
    const t = read(f)
    if (!/std_npm_args/.test(t)) fail(`${f}: must install with std_npm_args`)
    if (!/depends_on "node"/.test(t)) fail(`${f}: must depend_on "node"`)
    if (!/registry\.npmjs\.org\/sisaas\/-\/sisaas-/.test(t)) fail(`${f}: url must be the npm tarball of the sisaas package`)
    if (!/PLACEHOLDER/.test(t)) fail(`${f}: version/sha256 must be clearly marked PLACEHOLDER until a release fills them`)
  }
}
{
  const f = 'packaging/scoop/sisaas.json'
  const s = json(f)
  if (s) {
    if (!s.version || !/PLACEHOLDER/i.test(JSON.stringify(s))) fail(`${f}: needs a version and clearly marked PLACEHOLDER values`)
    if (!/registry\.npmjs\.org\/sisaas\/-\/sisaas-/.test(s.url || '')) fail(`${f}: url must be the npm tarball of the sisaas package`)
    if (!s.hash) fail(`${f}: needs a hash field`)
    if (!/nodejs/.test(JSON.stringify(s.depends || ''))) fail(`${f}: must depend on nodejs`)
    if (!s.bin) fail(`${f}: needs bin`)
  }
}
if (!fs.existsSync(rel('packaging/README.md'))) fail('packaging/README.md is missing (how a release fills the placeholders)')

// ── 6. README names the three ways in, and what is coming ────────────────────
{
  const t = read('README.md')
  if (/JCCO-CEO/.test(t)) fail('README.md: still points at the old GitHub owner (JCCO-CEO)')
  for (const [re, what] of [
    [/\/plugin marketplace add 100FOUNTS\/SiSaaS/, 'the marketplace add command'],
    [/\/plugin install sisaas@/, 'the plugin install command'],
    [/npm i(nstall)? -g sisaas/, 'the npm install'],
    [/brew install/, 'the brew install'],
    [/scoop install/, 'the scoop install'],
    [/bash install\.sh/, 'the clone + install.sh route'],
    [/`sisaas mcp`/, '`sisaas mcp`'],
    [/`sisaas setup <agent>`/, '`sisaas setup <agent>`'],
    [/`sisaas panel`/, '`sisaas panel`'],
    [/needs the `sisaas` CLI/i, 'that the MCP server needs the sisaas CLI installed'],
  ]) if (!re.test(t)) fail(`README.md: does not mention ${what}`)
}

// ── 7. the tarball really carries what `bin` runs ────────────────────────────
if (fs.existsSync(rel('cli/dist/index.js'))) {
  const r = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: rel('cli'), encoding: 'utf8', shell: process.platform === 'win32' })
  if (r.status !== 0) fail(`npm pack --dry-run failed: ${(r.stderr || '').slice(-400)}`)
  else {
    let files = []
    try { files = JSON.parse(r.stdout)[0].files.map(f => f.path) } catch { fail('npm pack --dry-run --json: unparseable output') }
    // README.md and LICENSE are what the npm page shows and what `license: MIT` refers to.
    for (const need of ['README.md', 'LICENSE', 'dist/index.js', 'dist/panel/index.html', 'package.json', 'template/AGENTS.md', 'template/.sisaas/CHECKPOINTS.md', 'template/.claude/hooks/check-transition-gate.js'])
      if (!files.includes(need)) fail(`tarball does not contain ${need}`)
    if (files.some(f => f.startsWith('src/') || f.includes('node_modules/'))) fail('tarball ships sources or node_modules')
  }
} else {
  console.log('note: cli/dist is absent — tarball listing not checked (build first)')
}

if (failures.length) {
  console.error(`distribution check FAILED (${failures.length}):`)
  for (const f of failures) console.error('  - ' + f)
  process.exit(1)
}
console.log(`distribution OK · ${N} phases, marketplace + plugin + CLI package + brew/scoop manifests consistent`)
