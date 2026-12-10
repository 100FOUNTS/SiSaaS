#!/usr/bin/env node
/**
 * Is a project's `.mcp.json` committable — and does `sisaas upgrade` make an old one so without a
 * value ever leaving the files it belongs in?
 *
 * Why this exists (A1-item, founder ruling 2026-10-05). `sisaas init` used to write `/.mcp.json`
 * into the project's .gitignore, because a founder might paste an API key into it. The price was
 * that no commit range ever contained an MCP server change: `sisaas review assess` grades MCP
 * configs as high review policy (285fee2), and that grading never met a diff. Claude Code expands
 * `${VAR}` and `${VAR:-default}` in a `.mcp.json`'s command, args, env, url and headers, so the
 * keys can live in `.env.local` (ignored) and the file that names the servers can be reviewed like
 * code. This drives the BUILT CLI and the shipped check over temp projects:
 *
 *   · `init --no-gh` writes a `.mcp.json` git does not ignore, and the shipped check passes it;
 *   · a planted literal — by a secret-looking NAME, by a known key prefix, by a `--api-key` flag, in
 *     a header, in a `${VAR:-default}` — fails the check, which names the fix and never the value;
 *   · `sisaas upgrade -y` moves each literal into `.env.local`, rewrites it as `${NAME}`, drops the
 *     ignore line, keeps `.env.local` ignored, reports names only, and is idempotent;
 *   · a `.env.local` that already defines a NAME with a DIFFERENT value refuses the upgrade and
 *     changes no byte of any file; the SAME value is reused, not duplicated;
 *   · the harness's own MCP configs (root `.mcp.json`, the template's server catalogue) pass.
 * Every planted value is asserted absent from every stdout and stderr.
 *
 * Exit 0 = every case held · Exit 1 = one did not
 */
'use strict'
const { spawnSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')

const root = path.join(__dirname, '..')
const CLI = path.join(root, 'cli', 'dist', 'index.js')
const CHECK = path.join(root, 'scripts', 'check-mcp-secrets.js')

if (!fs.existsSync(CLI)) {
  console.error('✗ cli/dist/index.js missing — run `npm run build` in cli/ first')
  process.exit(1)
}
// The smoke's stale-bundle guard, copied rather than shared (scripts here are standalone).
{
  const newest = (dir) => {
    let t = 0
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === 'dist') continue
      const p = path.join(dir, e.name)
      t = Math.max(t, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs)
    }
    return t
  }
  if (newest(path.join(root, 'cli', 'src')) > fs.statSync(CLI).mtimeMs) {
    console.error('✗ cli/dist/index.js is OLDER than cli/src — the bundle does not contain your change')
    console.error('  Re-run `npm run build` in cli/ and READ its output.')
    process.exit(1)
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-mcp-'))
const plant = (tag) => `${tag}${crypto.randomBytes(14).toString('hex')}`
const P = {
  named: plant('plantedname'),                       // by NAME: TAVILY_API_KEY
  prefixed: 'ghp_' + crypto.randomBytes(18).toString('hex'),   // by prefix, in a header
  flag: plant('plantedflag'),                        // by a --api-key flag in args
  dflt: plant('planteddefault'),                     // inside ${VAR:-…}
  other: plant('plantedother'),                      // the conflicting .env.local value
}
const ALL = Object.values(P)

let failures = 0
let cases = 0
function ok(label, pass, detail) {
  cases++
  if (pass) { console.log(`  ✓ ${label}`); return }
  failures++
  console.log(`  ✗ ${label}`)
  if (detail) console.log(`      ${String(detail).split('\n').slice(0, 12).join('\n      ')}`)
}
const env = () => {
  const e = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', GIT_AUTHOR_NAME: 'mcp-check', GIT_AUTHOR_EMAIL: 'mcp@example.invalid',
    GIT_COMMITTER_NAME: 'mcp-check', GIT_COMMITTER_EMAIL: 'mcp@example.invalid', GIT_TERMINAL_PROMPT: '0' }
  for (const k of Object.keys(e)) if (/^SISAAS_/.test(k)) delete e[k]
  return e
}
const run = (args, cwd, input) => {
  const r = spawnSync(process.execPath, args, { cwd, env: env(), encoding: 'utf8', timeout: 120000, input: input || '' })
  return { code: r.status, out: String(r.stdout || '') + String(r.stderr || '') }
}
const cli = (args, cwd) => run([CLI, ...args], cwd)
const leaks = (out) => ALL.filter(v => out.includes(v) || out.includes(v.slice(0, 16)))
const read = (p) => { try { return fs.readFileSync(p, 'utf8') } catch { return null } }
const ignoresMcp = (gi) => String(gi || '').split(/\r?\n/).some(l => /^\/?\.mcp\.json$/.test(l.trim()))
const gitIgnored = (cwd, rel) => spawnSync('git', ['check-ignore', '-q', rel], { cwd, env: env() }).status === 0

console.log('')
console.log('SiSaaS — .mcp.json is committed with ${VAR} references, and upgrade migrates an old one')
console.log('─'.repeat(78))

try {
  // ── A fresh project ───────────────────────────────────────────────────────────────────────
  const made = cli(['init', 'mcp-proj', '--no-gh'], tmp)
  const PRISTINE = path.join(tmp, 'mcp-proj')
  if (made.code !== 0 || !fs.existsSync(path.join(PRISTINE, '.sisaas', 'state.json'))) {
    console.log(`  ✗ sisaas init exited ${made.code} — nothing below would mean anything`)
    console.log(made.out.split('\n').slice(-12).join('\n'))
    process.exit(1)
  }
  const shipped = path.join(PRISTINE, '.sisaas', 'scripts', 'check-mcp-secrets.js')
  ok('init ships the check into the project (.sisaas/scripts/check-mcp-secrets.js)', fs.existsSync(shipped))
  ok('init no longer gitignores /.mcp.json', !ignoresMcp(read(path.join(PRISTINE, '.gitignore'))), read(path.join(PRISTINE, '.gitignore')))
  const mcp0 = read(path.join(PRISTINE, '.mcp.json'))
  let parsed0 = null
  try { parsed0 = JSON.parse(mcp0) } catch { /* reported below */ }
  ok('init writes a .mcp.json that parses and declares mcpServers', !!(parsed0 && parsed0.mcpServers && typeof parsed0.mcpServers === 'object'), mcp0)
  if (fs.existsSync(path.join(PRISTINE, '.git'))) {
    ok('git does not ignore .mcp.json in the new project', !gitIgnored(PRISTINE, '.mcp.json'))
    ok('git still ignores .env.local in the new project', gitIgnored(PRISTINE, '.env.local'))
  }
  if (fs.existsSync(shipped)) {
    const c0 = run([shipped], PRISTINE)
    ok('the shipped check passes the fresh project', c0.code === 0, c0.out)
  }

  const copy = (id) => { const d = path.join(tmp, id); fs.cpSync(PRISTINE, d, { recursive: true }); return d }
  const literalConfig = () => JSON.stringify({ mcpServers: {
    tavily: { command: 'npx', args: ['-y', 'tavily-mcp@0.1.4'], env: { TAVILY_API_KEY: P.named } },
    github: { type: 'http', url: 'https://api.githubcopilot.com/mcp/', headers: { Authorization: `Bearer ${P.prefixed}` } },
    context7: { command: 'npx', args: ['-y', '@upstash/context7-mcp@latest', '--api-key', P.flag] },
    firecrawl: { command: 'npx', args: ['-y', 'firecrawl-mcp'], env: { FIRECRAWL_API_KEY: `\${FIRECRAWL_API_KEY:-${P.dflt}}`, FIRECRAWL_RETRY_MAX_ATTEMPTS: '3' } },
    supabase: { command: 'npx', args: ['-y', '@supabase/mcp-server-supabase@latest', '--read-only'], env: { SUPABASE_ACCESS_TOKEN: '${SUPABASE_ACCESS_TOKEN}' } },
  } }, null, 2) + '\n'
  const plantOld = (d) => {
    fs.writeFileSync(path.join(d, '.mcp.json'), literalConfig())
    fs.appendFileSync(path.join(d, '.gitignore'), '\n/.mcp.json\n')
  }

  // ── The check refuses each kind of literal, naming the fix and never the value ────────────
  {
    const d = copy('check')
    plantOld(d)
    const c = run([CHECK], d)
    ok('the check fails a .mcp.json holding literals', c.code === 1, c.out)
    for (const name of ['TAVILY_API_KEY', 'Authorization', '--api-key', 'FIRECRAWL_API_KEY']) {
      ok(`  it names the field ${name}`, c.out.includes(name), c.out)
    }
    ok('  it does not flag the ${VAR} reference or the plain setting', !/SUPABASE_ACCESS_TOKEN|FIRECRAWL_RETRY_MAX_ATTEMPTS/.test(c.out), c.out)
    ok('  it names the fix: .env.local, a ${NAME} reference, and `sisaas upgrade`',
      c.out.includes('.env.local') && c.out.includes('${') && c.out.includes('sisaas upgrade'), c.out)
    ok('  no planted value (or a prefix of one) is in its output', leaks(c.out).length === 0, `leaked ${leaks(c.out).length}`)
  }

  // ── upgrade migrates ───────────────────────────────────────────────────────────────────────
  {
    const d = copy('migrate')
    plantOld(d)
    const u = cli(['upgrade', '-y'], d)
    ok('sisaas upgrade -y exits 0 on a project with literals in .mcp.json', u.code === 0, u.out)
    ok('  it reports the names it moved', ['TAVILY_API_KEY', 'FIRECRAWL_API_KEY'].every(n => u.out.includes(n)), u.out)
    ok('  no planted value (or a prefix of one) is in its output', leaks(u.out).length === 0, `leaked ${leaks(u.out).length}`)
    const mcp = read(path.join(d, '.mcp.json')) || ''
    ok('  .mcp.json holds none of the values any more', ALL.every(v => !mcp.includes(v)), '(values withheld)')
    ok('  .mcp.json references ${TAVILY_API_KEY} and ${FIRECRAWL_API_KEY}', mcp.includes('${TAVILY_API_KEY}') && mcp.includes('${FIRECRAWL_API_KEY}') && !mcp.includes(':-'), mcp)
    ok('  the header keeps its scheme: "Bearer ${…}"', /"Authorization": "Bearer \$\{[A-Z0-9_]+\}"/.test(mcp), mcp)
    const envl = read(path.join(d, '.env.local')) || ''
    const lines = envl.split(/\r?\n/)
    ok('  .env.local now carries every value, once', [P.named, P.prefixed, P.flag, P.dflt].every(v => lines.filter(l => l.includes(v)).length === 1), '(values withheld)')
    ok('  .env.local defines TAVILY_API_KEY', lines.some(l => l.startsWith('TAVILY_API_KEY=')), '(values withheld)')
    ok('  the /.mcp.json ignore line is gone', !ignoresMcp(read(path.join(d, '.gitignore'))))
    if (fs.existsSync(path.join(d, '.git'))) ok('  .env.local is still ignored by git', gitIgnored(d, '.env.local'))
    const c = run([CHECK], d)
    ok('  the check passes the migrated project', c.code === 0, c.out)
    const again = cli(['upgrade', '-y'], d)
    ok('  a second upgrade is a no-op for MCP: exit 0, .env.local byte-identical', again.code === 0 && read(path.join(d, '.env.local')) === envl, again.out)
  }

  // ── same value already in .env.local: reused, not duplicated ─────────────────────────────
  {
    const d = copy('same')
    plantOld(d)
    fs.writeFileSync(path.join(d, '.env.local'), `# mine\nTAVILY_API_KEY=${P.named}\n`)
    const u = cli(['upgrade', '-y'], d)
    const envl = read(path.join(d, '.env.local')) || ''
    ok('a NAME .env.local already defines with the SAME value is reused, not appended twice',
      u.code === 0 && envl.split(/\r?\n/).filter(l => l.includes(P.named)).length === 1 && envl.startsWith('# mine\n'), u.out)
    ok('  no planted value is in its output', leaks(u.out).length === 0)
  }

  // ── a DIFFERENT value: refuse, change nothing ─────────────────────────────────────────────
  {
    const d = copy('conflict')
    plantOld(d)
    fs.writeFileSync(path.join(d, '.env.local'), `TAVILY_API_KEY=${P.other}\n`)
    const before = ['.mcp.json', '.env.local', '.gitignore'].map(f => read(path.join(d, f)))
    const u = cli(['upgrade', '-y'], d)
    const after = ['.mcp.json', '.env.local', '.gitignore'].map(f => read(path.join(d, f)))
    ok('a .env.local defining TAVILY_API_KEY with a different value refuses the upgrade (exit 1)', u.code === 1, u.out)
    ok('  no byte of .mcp.json, .env.local or .gitignore changed', before.every((b, i) => b === after[i]))
    ok('  it names TAVILY_API_KEY and a way out', u.out.includes('TAVILY_API_KEY') && u.out.includes('sisaas upgrade'), u.out)
    ok('  neither value is in its output', leaks(u.out).length === 0, `leaked ${leaks(u.out).length}`)
  }

  // ── the harness's own configs ─────────────────────────────────────────────────────────────
  {
    const c = run([CHECK], root)
    ok('the harness\'s own MCP configs (root .mcp.json, the template catalogue) pass', c.code === 0, c.out)
    // The repo's root .mcp.json is gitignored on purpose (the founder's local dev config — and the
    // plugin would load a committed one as ITS OWN servers), so a CI checkout has none: demand it in
    // the output only where it exists. The tracked template catalogue must always be looked at.
    const rootMcp = fs.existsSync(path.join(root, '.mcp.json'))
    ok('  and it looked at them', (!rootMcp || /\.mcp\.json/.test(c.out)) && /sisaas-mcps\.json/.test(c.out), c.out)
  }
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* a Windows file lock; the OS cleans temp */ }
}

console.log('')
if (failures) {
  console.log(`❌ ${failures} of ${cases} case(s) failed — an MCP config can carry a key into a commit, or the migration leaks or loses one.`)
  console.log('')
  process.exit(1)
}
console.log(`✅ ${cases} case(s): .mcp.json is committable, literals are refused by name, and upgrade moves them without printing one.`)
console.log('')
