#!/usr/bin/env node
/**
 * SiSaaS — nothing credential-shaped reaches the cross-project learning store
 *
 * **The defect.** `hooks/ss-learn-capture.js` appends to `~/.claude/ss-learning/observations.jsonl` —
 * GLOBAL, shared by every project, never pruned per project — text copied straight out of project
 * files: a correction's `what` / `pattern` / `updates_required`, the lines around a BLOCKER in a
 * phase-11 session note, a security audit's findings (which by nature QUOTE the secret they found),
 * a deploy incident. Nothing sanitized any of it. One audit line "AWS key AKIA… is committed in
 * config.ts" became a live credential in a home-directory file that outlives the project, is read by
 * every later /ss-learn, and is one `cat` from any transcript. (engram v3.7.1 #2361: redact BEFORE
 * persisting.) `cli/src/lib/learning.ts` writes nothing itself — it spawns this same hook — so the
 * hook is the single write point; this check also proves that stays true.
 *
 * Drives the REAL hook as Claude Code does (a PostToolUse event on stdin, cwd = the project, HOME
 * pointed at a scratch dir) through all four capture paths, with an AWS key, a GitHub token, a JWT,
 * an `sk-` key, a private-key block, a named `password=` value and a `<private>` block planted in
 * each, and requires that:
 *   · every capture path produced an observation (a silent hook must not pass this);
 *   · no planted value, nor any slice of one, appears in observations.jsonl;
 *   · the sentence around each value survives, with a `[REDACTED:<kind>]` marker in its place;
 *   · ordinary text (`${API_KEY}` references, short words after `token:`) is not touched;
 *   · when the redactor is missing, returns null, or THROWS, the free-text field is dropped or
 *     marked unavailable — never written raw — and the hook still exits 0;
 *   · the credential-shape list has one home (hooks/lib/secret-shapes.js), and no other file under
 *     hooks/, scripts/ or cli/src appends to the store.
 *
 * Also exercises concurrent writers, bounded contention and killed-owner recovery (§159).
 * Exit 0 = nothing raw reaches the store · Exit 1 = something does
 */
'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawnSync } = require('child_process')

const ROOT = path.join(__dirname, '..')
const HOOK = path.join(ROOT, 'hooks', 'ss-learn-capture.js')
const errors = []
const fail = (m) => errors.push(m)

// Built from fragments so this file is not itself a credential for a secret scanner. Each value's
// TAIL is the part a leak would carry; the whole and every slice of the tail are searched for.
const A = (...p) => p.join('')
const SECRETS = {
  aws:     A('AKIA', 'QWERTYUIOPASDFGH'),
  github:  A('ghp_', 'Zx9Yw8Vv7Uu6Tt5Ss4Rr3Qq2Pp1Oo0Nn9Mm8'),
  jwt:     A('eyJ', 'hbGciOiJIUzI1NiJ9', '.', 'eyJzdWIiOiJwbGFudGVkLXVzZXIifQ', '.', 'c2lnbmF0dXJlcGxhbnRlZA'),
  sk:      A('sk-', 'proj-Lm3Kj8Hg2Fd9Sa7Pq4Wz1Xc6Vb5Nn0Mm'),
  pem:     A('MIIEvQIBADANBgkqhkiG9w0BAQEFAASC', 'PLANTEDPEMBODYLINE0123456789abcdef'),
  named:   A('hunter2Plant', 'edValue9876543210zz'),
  private: A('the-founders-', 'private-note-do-not-store'),
}
const PEM_BLOCK = `-----BEGIN PRIVATE KEY-----\n${SECRETS.pem}\n-----END PRIVATE KEY-----`
const PRIVATE_BLOCK = `<private>${SECRETS.private}</private>`

const TEXT = {
  correction_what:    `Rotated the key ${SECRETS.aws} committed in config.ts`,
  correction_pattern: `leaked token ${SECRETS.github} in a fixture`,
  correction_cascade: `.env.example had ${SECRETS.sk} pasted in`,
  blocker:            `BLOCKER: login failed with bearer ${SECRETS.jwt} in the test setup\n${PRIVATE_BLOCK} and a ordinary tail\n${PEM_BLOCK}`,
  security:           `critical: password = ${SECRETS.named} is hardcoded in db.ts\n${PEM_BLOCK}`,
  incident:           `deploy failed: rollback after ${SECRETS.aws} appeared in logs ${PRIVATE_BLOCK}`,
}
const KEPT = ['committed in config.ts', 'in a fixture', 'pasted in', 'in the test setup', 'is hardcoded in db.ts', 'appeared in logs', 'a ordinary tail']
const MARKERS = ['[REDACTED:aws-key]', '[REDACTED:github-token]', '[REDACTED:jwt]', '[REDACTED:api-key]', '[REDACTED:private-key]', '[REDACTED:secret]', '[REDACTED:private]']

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-learn-redact-'))
process.on('exit', () => { try { fs.rmSync(scratch, { recursive: true, force: true }) } catch { /* best effort */ } })

/** A project dir with the planted files, a HOME for the store, and a way to fire the hook. */
function fixture(name, hookFile) {
  const home = path.join(scratch, name, 'home')
  const proj = path.join(scratch, name, 'proj')
  fs.mkdirSync(home, { recursive: true })
  fs.mkdirSync(path.join(proj, 'progress', 'sessions'), { recursive: true })
  const state = {
    project: 'redact-fixture', current_phase: 'deploy',
    correction_log: [{ phase: 'implementation', what: TEXT.correction_what, category: 'security',
      pattern: TEXT.correction_pattern, updates_required: [TEXT.correction_cascade] }],
    gates: {},
  }
  fs.writeFileSync(path.join(proj, 'state.json'), JSON.stringify(state))
  const files = {
    state: path.join(proj, 'state.json'),
    session: path.join(proj, 'progress', 'sessions', '2026-06-02-story-01.md'),
    audit: path.join(proj, 'security-audit.md'),
    history: path.join(proj, 'history.md'),
  }
  fs.writeFileSync(files.session, TEXT.blocker + '\n')
  fs.writeFileSync(files.audit, TEXT.security + '\n')
  fs.writeFileSync(files.history, `# History\n## 2026-06-10\n${TEXT.incident}\n`)
  const env = { ...process.env, HOME: home, USERPROFILE: home }
  const obs = path.join(home, '.claude', 'ss-learning', 'observations.jsonl')
  const fire = (file) => spawnSync(process.execPath, [hookFile || HOOK], {
    cwd: proj, env, encoding: 'utf8', timeout: 20000,
    input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: file } }),
  })
  const fireAll = () => Object.values(files).map(fire)
  const read = () => (fs.existsSync(obs) ? fs.readFileSync(obs, 'utf8') : '')
  return { fire, fireAll, read, proj }
}

/** Every planted value and every 8-char slice of it: a prefix-only leak is still a leak. */
function leaked(store) {
  const hits = []
  for (const [k, v] of Object.entries(SECRETS)) {
    if (store.includes(v)) hits.push(`${k} (whole)`)
    else for (let i = 0; i + 10 <= v.length; i += 3) if (store.includes(v.slice(i, i + 10))) { hits.push(`${k} (slice at ${i})`); break }
  }
  return hits
}

// ── 1. The real hook, all four capture paths ─────────────────────────────────────────────────
{
  const f = fixture('real')
  const runs = f.fireAll()
  runs.forEach((r, i) => { if (r.status !== 0) fail(`hook exited ${r.status} on capture path ${i} — a recording hook must exit 0 always`) })
  const store = f.read()
  const events = store.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l).event } catch { return null } })
  for (const ev of ['correction', 'phase11_blocker', 'security_finding', 'deploy_incident']) {
    if (!events.includes(ev)) fail(`no "${ev}" observation was written — this path was not exercised, so a clean store proves nothing`)
  }
  const rows = store.trim().split('\n').map(JSON.parse)
  const kinds = { correction: 'correction_log', phase11_blocker: 'blocker_file', security_finding: 'security_audit', deploy_incident: 'deploy_history' }
  for (const row of rows) {
    const p = row.provenance
    if (!p || p.source_kind !== kinds[row.event] || !p.source_path || path.isAbsolute(p.source_path) || p.source_path.split('/').includes('..') || !/^[a-f0-9]{64}$/.test(p.source_record) || p.pid_resolution !== 'directory') fail('missing or invalid provenance for ' + row.event)
  }
  const hits = leaked(store)
  if (hits.length) fail(`observations.jsonl holds planted credential material: ${hits.join(', ')}`)
  for (const k of KEPT) if (!store.includes(k)) fail(`the text around a redacted value was lost ("${k}") — redaction must keep the lesson readable`)
  for (const m of MARKERS) if (!store.includes(m)) fail(`no ${m} marker in the store — that kind of value was not recognized`)
}

// Cached ids without resolution evidence must never be inferred from their digest.
{
  const f = fixture('provenance-cache')
  const home = path.join(scratch, 'provenance-cache', 'home')
  const dir = path.join(home, '.claude', 'ss-learning')
  fs.mkdirSync(dir, { recursive: true })
  const cwd = fs.realpathSync(f.proj)
  fs.writeFileSync(path.join(dir, 'id-cache.json'), JSON.stringify({ [cwd]: 'legacy-id' }))
  f.fire('state.json')
  const row = JSON.parse(f.read().trim())
  if (row.pid !== 'legacy-id' || row.provenance?.pid_resolution !== 'unknown') fail('legacy cache must preserve pid with unknown resolution')
  const query = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'ss-memory.js'), 'query', '--include-own', '--json'], {
    cwd: f.proj, env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8',
  })
  if (JSON.stringify(JSON.parse(query.stdout)[0]?.provenance) !== JSON.stringify(row.provenance)) fail('JSON reader must preserve provenance')
  const outside = path.join(scratch, 'outside-security-audit.md')
  fs.writeFileSync(outside, 'critical: outside lesson')
  const before = f.read()
  f.fire(outside)
  fs.symlinkSync(outside, path.join(f.proj, 'linked-security-audit.md'))
  f.fire('linked-security-audit.md')
  if (f.read() !== before) fail('outside files and symlink escapes must not be captured')
}

{
  const f = fixture('provenance-remote')
  for (const args of [['init', '-q'], ['remote', 'add', 'origin', 'https://example.test/provenance.git']]) {
    const r = spawnSync('git', args, { cwd: f.proj, encoding: 'utf8' })
    if (r.status !== 0) fail('git provenance fixture failed: ' + r.stderr)
  }
  f.fire('state.json')
  const row = JSON.parse(f.read().trim())
  const source = [0, JSON.parse(fs.readFileSync(path.join(f.proj, 'state.json'), 'utf8')).correction_log[0]]
  const hash = require('crypto').createHash('sha256').update(JSON.stringify(source)).digest('hex')
  if (row.provenance?.pid_resolution !== 'remote' || row.provenance.source_record !== hash) fail('remote evidence and exact source fingerprint must survive capture')
  const file = `security-audit-${SECRETS.aws}.md`
  fs.writeFileSync(path.join(f.proj, file), 'critical: provenance path secret')
  f.fire(file)
  if (leaked(f.read()).length || !f.read().includes('security-audit-[REDACTED:aws-key].md')) fail('source paths must pass through redaction')
}

// A kill after append but before the watermark must not duplicate on replay.
// Inject at the filesystem boundary, not a production-only test switch.
{
  const f = fixture('replay')
  const home = path.join(scratch, 'replay', 'home')
  const dir = path.join(home, '.claude', 'ss-learning')
  const stateFile = path.join(f.proj, 'state.json')
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
  state.gates = { testing: 'needs_revision', deploy: 'approved' }
  state.correction_log.push({ ...state.correction_log[0] }) // equal text, distinct source rows
  fs.writeFileSync(stateFile, JSON.stringify(state))
  const preload = path.join(scratch, 'kill-before-cursor.js')
  fs.writeFileSync(preload, `const fs = require('fs');
const write = fs.writeFileSync;
fs.writeFileSync = function(p, ...args) {
  if (/captured_.*\\.json$/.test(String(p))) process.exit(73);
  return write.call(this, p, ...args);
};`)
  const killed = spawnSync(process.execPath, ['--require', preload, HOOK], {
    cwd: f.proj, env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8',
    input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: stateFile } }),
  })
  if (killed.status !== 73) fail('crash fixture did not interrupt the cursor write')
  const before = f.read().trim().split('\n').map(JSON.parse)
  if (before.length !== 4) fail('crash fixture must persist two corrections, revision and completion')
  for (const row of before) {
    const kind = { correction: 'correction_log', gate_revision: 'gate_log', project_complete: 'project_complete' }[row.event]
    if (row.provenance?.source_kind !== kind || row.provenance.source_path !== 'state.json') fail('state provenance missing for ' + row.event)
  }
  f.fireAll()
  const after = f.read().trim().split('\n').map(JSON.parse)
  if (after.length !== 7) fail(`replay duplicated persisted events: expected 7 observations, got ${after.length}`)
  if (after.some(e => !e.id) || new Set(after.map(e => e.id)).size !== after.length) fail('every source event needs a distinct stable id')
  f.fireAll()
  if (f.read().trim().split('\n').length !== 7) fail('file-source replay must also be a no-op')

  // A lost cursor must also recognize an observation in the retained generation.
  const obs = path.join(dir, 'observations.jsonl')
  fs.renameSync(obs, obs + '.1')
  fs.writeFileSync(obs, JSON.stringify({ ts: '2026-11-17', pid: 'legacy', event: 'correction', what: 'legacy lesson' }) + '\n')
  for (const name of fs.readdirSync(dir)) if (/^captured_/.test(name)) fs.unlinkSync(path.join(dir, name))
  f.fireAll()
  if (f.read().trim().split('\n').length !== 1) fail('retained generation ids must suppress replay after rotation')
  const query = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'ss-memory.js'), 'query', '--text', 'legacy', '--include-own', '--json'], {
    cwd: f.proj, env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8',
  })
  if (query.status !== 0 || JSON.parse(query.stdout).length !== 1) fail('memory must still read legacy observations without ids')
  // Crossing 5 MB still replaces exactly one generation; replay never rotates by itself.
  fs.appendFileSync(obs, JSON.stringify({ event: 'legacy', content: 'x'.repeat(5 * 1024 * 1024) }) + '\n')
  const full = f.read()
  state.correction_log.push({ phase: 'testing', what: 'new source after rotation' })
  fs.writeFileSync(stateFile, JSON.stringify(state))
  f.fire(stateFile)
  if (fs.readFileSync(obs + '.1', 'utf8') !== full) fail('5 MB rotation must replace the single retained generation')
  if (fs.existsSync(obs + '.2')) fail('rotation must retain only one generation')
  if (f.read().trim().split('\n').length !== 1) fail('rotation must append the new source once')
  f.fire(stateFile)
  if (f.read().trim().split('\n').length !== 1) fail('post-rotation replay duplicated a source')

}

// Concurrency is driven in a child coordinator so the existing synchronous checks stay intact.
// Delay the append boundary to make the old read/decide race deterministic.
{
  const f = fixture('concurrent')
  const home = path.join(scratch, 'concurrent', 'home')
  const dir = path.join(home, '.claude', 'ss-learning')
  const stateFile = path.join(f.proj, 'state.json')
  const preload = path.join(scratch, 'slow-append.js')
  fs.writeFileSync(preload, `const fs = require('fs');
const append = fs.appendFileSync;
fs.appendFileSync = function(...args) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  return append.apply(this, args);
};`)
  const copy = path.join(scratch, 'project-copy')
  fs.mkdirSync(path.join(copy, 'lib'), { recursive: true })
  fs.copyFileSync(HOOK, path.join(copy, 'ss-learn-capture.js'))
  fs.copyFileSync(path.join(ROOT, 'hooks', 'lib', 'secret-shapes.js'), path.join(copy, 'lib', 'secret-shapes.js'))
  const coordinator = path.join(scratch, 'concurrent.js')
  fs.writeFileSync(coordinator, `const {spawn} = require('child_process');
const children = Array.from({length: 12}, (_, i) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, ['--require', process.argv[2], i % 2 ? process.argv[5] : process.argv[3]], {stdio: ['pipe','ignore','inherit']});
  child.on('error', reject);
  child.on('exit', code => code === 0 ? resolve() : reject(new Error('exit '+code)));
  child.stdin.end(JSON.stringify({tool_name:'Write',tool_input:{file_path:process.argv[4]}}));
}));
Promise.all(children).catch(e => { console.error(e); process.exitCode = 1 });`)
  const concurrent = spawnSync(process.execPath, [coordinator, preload, HOOK, stateFile, path.join(copy, 'ss-learn-capture.js')], {
    cwd: f.proj, env: { ...process.env, HOME: home, USERPROFILE: home }, timeout: 10000, encoding: 'utf8',
  })
  if (concurrent.status !== 0) fail('concurrent children failed: ' + concurrent.stderr)
  const rows = f.read().trim().split('\n').filter(Boolean).map(JSON.parse)
  if (rows.length !== 1) fail(`12 concurrent writers: expected exactly one correction, got ${rows.length}`)
  if (leaked(f.read()).length) fail('concurrent capture leaked a credential')

  // Exercise each file pipeline under the same contention, through both hook copies.
  for (const file of [path.join(f.proj, 'progress', 'sessions', '2026-06-02-story-01.md'), path.join(f.proj, 'security-audit.md'), path.join(f.proj, 'history.md')]) {
    const result = spawnSync(process.execPath, [coordinator, preload, HOOK, file, path.join(copy, 'ss-learn-capture.js')], {
      cwd: f.proj, env: { ...process.env, HOME: home, USERPROFILE: home }, timeout: 10000, encoding: 'utf8',
    })
    if (result.status !== 0) fail('concurrent file pipeline failed: ' + result.stderr)
  }
  const all = f.read().trim().split('\n').map(JSON.parse)
  if (all.length !== 4 || new Set(all.map(e => e.id)).size !== 4) fail('concurrent capture must retain exactly one observation per source event across all pipelines')
  if (leaked(f.read()).length) fail('concurrent file capture leaked a credential')

  // A live owner must cause a bounded skip, with no cursor or registry writes.
  const lock = path.join(dir, 'capture.lock')
  fs.mkdirSync(lock, { recursive: true })
  const owner = `${process.pid}-${Date.now() - 120000}-test`
  fs.writeFileSync(path.join(lock, owner), '')
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
  state.correction_log.push({ phase: 'testing', what: 'retry after contention' })
  fs.writeFileSync(stateFile, JSON.stringify(state))
  const snapshot = fs.readdirSync(dir).filter(n => n !== 'capture.lock').map(n => [n, fs.readFileSync(path.join(dir, n), 'utf8')])
  const start = Date.now()
  const busy = f.fire(stateFile)
  if (busy.status !== 0 || Date.now() - start > 2000) fail('busy lock did not exit 0 within two seconds')
  if (snapshot.some(([n, bytes]) => fs.readFileSync(path.join(dir, n), 'utf8') !== bytes)) fail('busy lock wrote store/cursor instead of skipping')
  fs.unlinkSync(path.join(lock, owner))
  fs.rmdirSync(lock)
  f.fire(stateFile)
  if (f.read().trim().split('\n').length !== 5) fail('skipped event was not captured on retry')

  // An actual killed owner leaves an aged lock. Concurrent reclaimers must stay exclusive.
  const dead = spawnSync(process.execPath, ['-e', `
    const fs = require('fs');
    fs.mkdirSync(process.argv[1]);
    fs.writeFileSync(require('path').join(process.argv[1], process.pid+'-'+(Date.now()-120000)+'-killed'), '');
    process.kill(process.pid, 'SIGKILL');
  `, lock])
  if (!fs.existsSync(lock) || dead.status === 0) fail('killed-owner fixture did not leave a lock')
  state.correction_log.push({ phase: 'testing', what: 'recovered dead owner' })
  fs.writeFileSync(stateFile, JSON.stringify(state))
  const recovered = spawnSync(process.execPath, [coordinator, preload, HOOK, stateFile, path.join(copy, 'ss-learn-capture.js')], {
    cwd: f.proj, env: { ...process.env, HOME: home, USERPROFILE: home }, timeout: 10000, encoding: 'utf8',
  })
  if (recovered.status !== 0 || f.read().trim().split('\n').length !== 6) fail('concurrent stale-lock recovery must capture the new event exactly once')
  if (fs.existsSync(lock)) {
    fail('capture lock was not released')
    fs.rmSync(lock, { recursive: true, force: true }) // fixture cleanup after failure
  }
  const cursors = fs.readdirSync(dir).filter(n => /^captured_/.test(n))
  if (cursors.length !== 1 || JSON.parse(fs.readFileSync(path.join(dir, cursors[0]), 'utf8')).corrections !== 3) fail('concurrent cursor did not record all three corrections')
  // A crash can also leave an empty directory; age it beyond the 30-second grace.
  fs.mkdirSync(lock)
  const aged = new Date(Date.now() - 60000)
  fs.utimesSync(lock, aged, aged)
  f.fire(stateFile)
  if (fs.existsSync(lock) || f.read().trim().split('\n').length !== 6) fail('empty stale lock was not recovered without replay duplicates')
}

// ── 2. Ordinary text is left alone ───────────────────────────────────────────────────────────
{
  let redact = null
  try { redact = require(path.join(ROOT, 'hooks', 'lib', 'secret-shapes.js')).redact } catch (e) { fail(`hooks/lib/secret-shapes.js cannot be loaded (${e.code || e.message}) — there is no redactor`) }
  if (redact) for (const t of ['read ${API_KEY} from the env', 'token: abc', 'the password field is required', 'sk-short', 'Bearer abc', 'see docs/security-audit.md line 12']) {
    if (redact(t) !== t) fail(`ordinary text was altered: ${JSON.stringify(t)} -> ${JSON.stringify(redact(t))}`)
  }
  if (redact) for (const bad of [undefined, null, 42, {}, Symbol.iterator]) {
    try { redact(bad) } catch (e) { fail(`redact() threw on ${String(bad)}: ${e.message}`) }
  }
}

// ── 3. When the redactor is absent, null, or throws, the field is dropped — never written raw ─
const variants = {
  'no lib/ beside the hook (stale project copy)': null,
  'redact() returns null': 'module.exports = { redact() { return null } }',
  'redact() throws': 'module.exports = { redact() { throw new Error("boom") } }',
}
for (const [label, libSrc] of Object.entries(variants)) {
  const dir = path.join(scratch, 'hookcopy-' + label.replace(/\W+/g, '-'))
  fs.mkdirSync(path.join(dir, 'lib'), { recursive: true })
  fs.copyFileSync(HOOK, path.join(dir, 'ss-learn-capture.js'))
  if (libSrc) fs.writeFileSync(path.join(dir, 'lib', 'secret-shapes.js'), libSrc)
  const f = fixture('fs-' + label.replace(/\W+/g, '-'), path.join(dir, 'ss-learn-capture.js'))
  const runs = f.fireAll()
  runs.forEach((r) => { if (r.status !== 0) fail(`[${label}] hook exited ${r.status} — a failing redactor must never block the hook`) })
  const hits = leaked(f.read())
  if (hits.length) fail(`[${label}] raw credential material reached the store: ${hits.join(', ')}`)
}

// ── 4. One list, one writer ──────────────────────────────────────────────────────────────────
{
  const SHAPE = /AKIA\[0-9A-Z\]/
  const walk = (dir, out) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', 'dist', 'fixtures', '.git'].includes(e.name)) continue
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p, out)
      else if (/\.(js|ts)$/.test(e.name)) out.push(p)
    }
    return out
  }
  const files = ['hooks', 'scripts', path.join('cli', 'src')].flatMap((d) => walk(path.join(ROOT, d), []))
  const home = path.join('hooks', 'lib', 'secret-shapes.js')
  // Known, accepted copies — the baseline pattern of check-duplication.js. A new one fails.
  const KNOWN = {
    [path.join('cli', 'src', 'lib', 'risk.ts')]: 'secret_in_diff: two patterns with a human label each, in the TypeScript bundle, '
      + 'which cannot require a hooks/ file; it DETECTS in a diff, it does not redact. Not a store writer.',
  }
  for (const p of files) {
    const rel = path.relative(ROOT, p)
    const src = fs.readFileSync(p, 'utf8')
    if (rel !== home && SHAPE.test(src) && /\bsk-ant-|ghp_|\\beyJ/.test(src) && !/check-learning-redaction|check-secret-read|check-keys-check/.test(rel) && !KNOWN[rel]) {
      fail(`${rel} carries its own copy of the credential-shape list — it belongs in ${home} only (doctrine §69)`)
    }
    if (rel !== path.join('hooks', 'ss-learn-capture.js') && /observations\.jsonl|OBS_FILE/.test(src)
        && /appendFile|writeFile/.test(src) && !/ss-memory/.test(rel) && rel !== path.join('scripts', 'check-learning-redaction.js')) {
      fail(`${rel} writes the learning store without going through ss-learn-capture.js's redaction`)
    }
  }
  const mcp = fs.readFileSync(path.join(ROOT, 'scripts', 'check-mcp-secrets.js'), 'utf8')
  if (!/secret-shapes\.js/.test(mcp)) fail('scripts/check-mcp-secrets.js does not read hooks/lib/secret-shapes.js — two lists will drift')
}

if (errors.length) {
  console.error(`✗ learning-store redaction — ${errors.length} problem(s)`)
  for (const e of errors) console.error('  · ' + e)
  process.exit(1)
}
console.log('✓ learning-store redaction and replay — crash before cursor, six event kinds, legacy reader, 5 MB rotation, three redactor failures, 12 concurrent writers per pipeline, bounded skip/retry, killed-owner recovery')
