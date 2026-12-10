#!/usr/bin/env node
/**
 * Does `sisaas keys check` answer "is this key configured?" without the value ever leaving the file?
 *
 * Why this exists (2026-10-04). `hooks/check-secret-read.js` refuses `cat .env.local`, Read of
 * `~/.ssh/id_ed25519`, `env`, `grep -r` over env files — and every one of those refusals names this
 * command as the way out. A refusal whose way out leaks is the original hole with an extra step, so
 * the property under test is not "it works" but "it works AND the value is absent": every case
 * below plants a unique secret string and asserts it appears nowhere in stdout or stderr — no value,
 * no prefix of one (the planted strings are long enough that any slice would match), no length.
 *
 * It drives the BUILT CLI, like the smoke: a bundle older than its sources is refused, because a
 * stale dist passes every case here while testing last week's code.
 *
 *   · set / empty / absent per source, per name, and the exit code (0 only if every name is set)
 *   · names-only listing, and a value that merely LOOKS like `NAME=` inside a multi-line quoted
 *     value is not listed as a name (that would print part of the secret)
 *   · a private key handed to --file lists nothing
 *   · --env with names; --env without names refused
 *   · works with no state.json (no readState() exit); the `sisaas keys available` hint inside one
 *   · --json is parseable and carries no banner
 *
 * Exit 0 = the answer never needs the value · Exit 1 = it does, or it leaks
 */
'use strict'
const { spawnSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')

const root = path.join(__dirname, '..')
const CLI = path.join(root, 'cli', 'dist', 'index.js')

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
  const src = newest(path.join(root, 'cli', 'src'))
  const built = fs.statSync(CLI).mtimeMs
  if (src > built) {
    console.error('✗ cli/dist/index.js is OLDER than cli/src — the bundle does not contain your change')
    console.error(`  src newest: ${new Date(src).toISOString()}`)
    console.error(`  dist built: ${new Date(built).toISOString()}`)
    console.error('')
    console.error('  Re-run `npm run build` in cli/ and READ its output — tsup builds the bundle and the')
    console.error('  types separately, and a tail of the last lines can show a success that did not happen.')
    process.exit(1)
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-keys-'))
const plant = (tag) => `${tag}-${crypto.randomBytes(12).toString('hex')}`
const P = {
  stripe: plant('sk_live_planted'), quoted: plant('quoted'), single: plant('single'), multi: plant('multi'),
  db: plant('postgres'), resend: plant('re_planted'), env: plant('envtoken'), crlf: plant('crlf'),
  aws: plant('awssecret'), comment: plant('commented'), key: plant('pemkey'), inline: plant('inline'),
  stray: `Zx9${crypto.randomBytes(12).toString('hex')}Qw7`,
  // R1-18/R4-15: value lines that LOOK like NAME= — a lowercase hex fragment and a lowercase key body.
  hexfrag: crypto.randomBytes(18).toString('hex'),
  lowbody: 'plantedbody' + crypto.randomBytes(16).toString('hex'),
}
const ALL = Object.values(P)

const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); return file }

// ── A: a SiSaaS project that still records STRIPE_SECRET_KEY as missing ─────────────────────
const A = path.join(tmp, 'project')
put(path.join(A, '.sisaas', 'state.json'), JSON.stringify({ current_phase: 'implementation', missing_keys: { STRIPE_SECRET_KEY: 'missing', OPENAI_API_KEY: 'missing' } }))
put(path.join(A, '.env.local'), [
  '# local secrets',
  `STRIPE_SECRET_KEY=${P.stripe}`,
  'OPENAI_API_KEY=',
  `export QUOTED="${P.quoted}"`,
  `SINGLE='${P.single}'`,
  `# COMMENTED=${P.comment}`,
  'EMPTY_QUOTES=""',
  'ONLY_COMMENT= # filled in by the founder',
  `INLINE=${P.inline} # with a trailing comment`,
  'MULTI="-----BEGIN PRIVATE KEY-----',
  `FAKE_NAME_INSIDE_VALUE=${P.multi}`,
  '-----END PRIVATE KEY-----"',
  'AFTER_MULTI=yes',
  // A key body pasted OUTSIDE quotes: base64 padding makes the line look like `NAME=`. Listing that
  // "name" would print the secret itself.
  `MIIEvQIBADANBgkqhkiG9w0BAQEFAASC${P.stray}==`,
  '',
].join('\n'))
put(path.join(A, '.env'), `DATABASE_URL=${P.db}\nSTRIPE_SECRET_KEY=\n`)
put(path.join(A, 'crlf.env'), `CRLF_SET=${P.crlf}\r\nCRLF_EMPTY=\r\n`)
// Windows editors save a BOM; it must not become part of the first NAME. Built from its char code:
// an escape typed through a tool that JSON-decodes parameters lands as the invisible character itself.
put(path.join(A, 'bom.env'), `${String.fromCharCode(0xfeff)}BOM_FIRST=${P.crlf}\n`)
put(path.join(A, 'aws-credentials'), `[default]\naws_access_key_id = AKIA${P.aws}\naws_secret_access_key =\n`)
put(path.join(A, 'id_test'), `-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAAB${P.key}==\n-----END OPENSSH PRIVATE KEY-----\n`)

// ── D: R1-18 / R4-15 — an UNQUOTED value continued on the next lines. The continuation lines
// end in `=` (base64 padding), so each one looks like `name=`; listing that "name" prints the value.
const D = path.join(tmp, 'multiline')
put(path.join(D, '.env.x'), ['WEBHOOK_SECRET=', `${P.hexfrag}=`, 'GCP_KEY=-----BEGIN PRIVATE KEY-----', `${P.lowbody}=`, '-----END PRIVATE KEY-----', 'AFTER_BLOCK=yes', ''].join(String.fromCharCode(10)))

// ── B: no state.json at all ─────────────────────────────────────────────────────────────────
const B = path.join(tmp, 'plain')
put(path.join(B, '.env'), `RESEND_API_KEY=${P.resend}\n`)

// ── C: nothing here ─────────────────────────────────────────────────────────────────────────
const C = path.join(tmp, 'empty')
fs.mkdirSync(C, { recursive: true })

const fakeHome = path.join(tmp, 'home')
fs.mkdirSync(fakeHome, { recursive: true })
const ENV = {
  ...process.env,
  HOME: fakeHome, USERPROFILE: fakeHome, FORCE_COLOR: '0',
  SISAAS_KEYS_TEST_TOKEN: P.env,
  SISAAS_KEYS_EMPTY_TOKEN: '',
}
delete ENV.SISAAS_KEYS_ABSENT_TOKEN

function run(args, cwd) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: ENV, timeout: 60_000 })
  const stdout = r.stdout || ''
  const stderr = r.stderr || ''
  return { code: r.status === null ? 1 : r.status, stdout, out: stdout + stderr }
}

const failures = []
let n = 0
const excerpt = (out) => out.split('\n').filter(l => !/[█╗╔╚╝]/.test(l)).slice(0, 16).map(l => '      ' + l).join('\n')

function check(label, args, cwd, { code, has = [], hasNot = [], lines = [] } = {}) {
  n++
  const r = run(args, cwd)
  const problems = []
  if (code !== undefined && r.code !== code) problems.push(`exit ${r.code}, wanted ${code}`)
  for (const s of has) if (!r.out.includes(s)) problems.push(`missing "${s}"`)
  for (const s of hasNot) if (r.out.includes(s)) problems.push(`unexpected "${s}"`)
  // A line carrying BOTH strings: "the .env.local row says set", not "set appears somewhere".
  for (const [a, b] of lines) if (!r.out.split('\n').some(l => l.includes(a) && new RegExp(`\\b${b}\\b`).test(l))) problems.push(`no line with "${a}" … "${b}"`)
  for (const s of ALL) {
    // Any 12-character slice of a planted value is a leak: a prefix, a suffix, a fragment.
    for (let i = 0; i + 12 <= s.length; i += 6) {
      if (r.out.includes(s.slice(i, i + 12))) { problems.push(`LEAKED part of a planted value (${s.slice(0, 6)}…)`); break }
    }
  }
  if (problems.length) failures.push(`${label}\n      ${problems.join('\n      ')}\n      ─ output ─\n${excerpt(r.out)}`)
  return r
}

try {
  check('R4-15 — continuation lines of an unquoted multi-line value are never listed as names', ['keys', 'check', '--file', '.env.x'], D,
    { code: 0, has: ['WEBHOOK_SECRET', 'GCP_KEY', 'AFTER_BLOCK'] })
  // ── Names, per source ─────────────────────────────────────────────────────────────────────
  check('a set key exits 0 and says set for .env.local, empty for .env', ['keys', 'check', 'STRIPE_SECRET_KEY'], A,
    { code: 0, lines: [['.env.local', 'set'], ['.env', 'empty']] })
  check('a key empty everywhere exits 1 and says empty', ['keys', 'check', 'OPENAI_API_KEY'], A,
    { code: 1, lines: [['.env.local', 'empty']] })
  check('an unknown key exits 1 and says absent', ['keys', 'check', 'NOPE_KEY'], A,
    { code: 1, lines: [['.env.local', 'absent'], ['.env', 'absent']] })
  check('one set + one empty → exit 1', ['keys', 'check', 'STRIPE_SECRET_KEY', 'OPENAI_API_KEY'], A, { code: 1 })
  check('export NAME="…" and NAME=\'…\' are set', ['keys', 'check', 'QUOTED', 'SINGLE'], A, { code: 0 })
  check('a commented-out key is absent', ['keys', 'check', 'COMMENTED'], A, { code: 1, lines: [['.env.local', 'absent']] })
  check('NAME="" is empty', ['keys', 'check', 'EMPTY_QUOTES'], A, { code: 1, lines: [['.env.local', 'empty']] })
  check('NAME= # comment is empty', ['keys', 'check', 'ONLY_COMMENT'], A, { code: 1, lines: [['.env.local', 'empty']] })
  check('NAME=value # comment is set', ['keys', 'check', 'INLINE'], A, { code: 0 })
  check('a multi-line quoted value is one key, and the line after it parses', ['keys', 'check', 'MULTI', 'AFTER_MULTI'], A, { code: 0 })
  check('a NAME= line INSIDE a multi-line value is not a key', ['keys', 'check', 'FAKE_NAME_INSIDE_VALUE'], A, { code: 1 })

  // ── The project hint ─────────────────────────────────────────────────────────────────────
  check('inside a project, a key recorded missing but set names `sisaas keys available`', ['keys', 'check', 'STRIPE_SECRET_KEY'], A,
    { has: ['sisaas keys available STRIPE_SECRET_KEY'] })
  check('no hint for a key recorded missing that really is not set', ['keys', 'check', 'OPENAI_API_KEY'], A,
    { hasNot: ['sisaas keys available OPENAI_API_KEY'] })

  // ── Sources ──────────────────────────────────────────────────────────────────────────────
  check('--file limits the sources to that file', ['keys', 'check', 'STRIPE_SECRET_KEY', '--file', '.env'], A,
    { code: 1, lines: [['.env', 'empty']], hasNot: ['.env.local'] })
  check('--file is repeatable', ['keys', 'check', 'STRIPE_SECRET_KEY', '--file', '.env', '--file', '.env.local'], A,
    { code: 0, lines: [['.env.local', 'set']] })
  check('a --file that does not exist reads as absent, exit 1', ['keys', 'check', 'X', '--file', 'nope.env'], A,
    { code: 1, has: ['not found'] })
  check('CRLF: a value is set, an empty value is empty (not "\\r")', ['keys', 'check', 'CRLF_SET', 'CRLF_EMPTY', '--file', 'crlf.env'], A,
    { code: 1, lines: [['crlf.env', 'set'], ['crlf.env', 'empty']] })
  check('a BOM at the start of the file is not part of the first name', ['keys', 'check', 'BOM_FIRST', '--file', 'bom.env'], A,
    { code: 0, lines: [['bom.env', 'set']] })
  check('INI-style `name = value` (an AWS credentials file) parses', ['keys', 'check', 'aws_access_key_id', 'aws_secret_access_key', '--file', 'aws-credentials'], A,
    { code: 1, lines: [['aws-credentials', 'set'], ['aws-credentials', 'empty']] })

  // ── Names only ───────────────────────────────────────────────────────────────────────────
  check('without names: lists every NAME per file with set/empty', ['keys', 'check'], A,
    { code: 0, has: ['STRIPE_SECRET_KEY', 'OPENAI_API_KEY', 'QUOTED', 'MULTI', 'AFTER_MULTI', 'DATABASE_URL'],
      hasNot: ['FAKE_NAME_INSIDE_VALUE', 'COMMENTED'] })
  check('a private key handed to --file lists nothing', ['keys', 'check', '--file', 'id_test'], A,
    { has: ['private key'] })
  check('no env file and no --file: says so and names --file', ['keys', 'check'], C, { code: 1, has: ['--file'] })

  // ── The process environment ──────────────────────────────────────────────────────────────
  check('--env with a set variable', ['keys', 'check', 'SISAAS_KEYS_TEST_TOKEN', '--env'], C,
    { code: 0, lines: [['environment', 'set']] })
  check('--env with an empty variable', ['keys', 'check', 'SISAAS_KEYS_EMPTY_TOKEN', '--env'], C,
    { code: 1, lines: [['environment', 'empty']] })
  check('--env with an absent variable', ['keys', 'check', 'SISAAS_KEYS_ABSENT_TOKEN', '--env'], C,
    { code: 1, lines: [['environment', 'absent']] })
  check('--env without names is refused', ['keys', 'check', '--env'], C,
    { code: 1, has: ['name the variables to check; listing the whole environment is not offered'] })

  // ── No state.json ────────────────────────────────────────────────────────────────────────
  check('works with no state.json (no readState exit)', ['keys', 'check', 'RESEND_API_KEY'], B,
    { code: 0, lines: [['.env', 'set']], hasNot: ['state.json not found', 'sisaas keys available'] })

  // ── --json ───────────────────────────────────────────────────────────────────────────────
  n++
  const j = run(['keys', 'check', 'STRIPE_SECRET_KEY', 'NOPE_KEY', '--json'], A)
  let env = null
  try { env = JSON.parse(j.stdout) } catch { /* reported below */ }
  const stripe = env && Array.isArray(env.keys) ? env.keys.find(k => k.name === 'STRIPE_SECRET_KEY') : null
  const nope = env && Array.isArray(env.keys) ? env.keys.find(k => k.name === 'NOPE_KEY') : null
  if (!env || env.contract !== 'sisaas.keys-check/v1' || !stripe || stripe.status['.env.local'] !== 'set' ||
      stripe.status['.env'] !== 'empty' || !nope || nope.set !== false || env.ok !== false || j.code !== 1) {
    failures.push(`--json: parseable envelope with per-source status and ok=false, exit 1\n      exit ${j.code}\n${excerpt(j.stdout)}`)
  }
  if (ALL.some(s => j.out.includes(s.slice(0, 12)) || j.out.includes(s.slice(-12)))) failures.push('--json: LEAKED a planted value')
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log('')
console.log('SiSaaS — keys check')
console.log('─'.repeat(46))
console.log(`Cases: ${n} · failed: ${failures.length}`)
console.log('')
if (failures.length) {
  console.log('❌ `sisaas keys check` NEEDS (OR LEAKS) THE VALUE IT EXISTS TO NOT READ')
  for (const f of failures) console.log(`  ✗ ${f}`)
  console.log('')
  process.exit(1)
}
console.log('✅ set / empty / absent per source, names only, and no planted value ever reaches the output.')
console.log('')
