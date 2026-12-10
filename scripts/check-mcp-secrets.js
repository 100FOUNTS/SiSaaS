#!/usr/bin/env node
/**
 * SiSaaS — an MCP config names its secrets, it never holds them
 *
 * **The defect.** `sisaas init` wrote `/.mcp.json` into every project's .gitignore, because a
 * founder might paste an API key into it. That made the file invisible to every review: an MCP
 * server is a command the agent launches with its own permissions on every session, `sisaas review
 * assess` grades a change to one as high review policy (285fee2) — and no commit range ever held
 * one, so the grading never met a diff. Ignoring the file protected the key by hiding the server.
 *
 * **The rule this encodes** (founder ruling, 2026-10-05). Claude Code expands `${VAR}` and
 * `${VAR:-default}` in a `.mcp.json`'s command, args, env, url and headers, from the environment it
 * is launched in. So the key lives in `.env.local` (ignored), the config says `${NAME}`, and the
 * config is committed and reviewed like code. This check fails any MCP config holding a value that
 * looks like a secret, and names the fix — never the value:
 *   · a field whose NAME says secret (`*_API_KEY`, `*TOKEN*`, `Authorization`, `--api-key` …) with a
 *     literal after the `${…}` references and a scheme word (`Bearer`) are taken out;
 *   · anywhere in a server (command, args, env, url, headers): a known key prefix (`sk-`, `ghp_`,
 *     `github_pat_`, `xox?-`, `AKIA`, `AIza`, `sk_live_`, a JWT …);
 *   · in env and header values: a long high-entropy token, letters and digits mixed;
 *   · a literal inside a `${VAR:-default}` — the default is a value, and it is committed.
 *
 * **Where it looks.** The root `.mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, any root file
 * named like an MCP config (`mcp*.json`, `.mcp.*.json` — the same shape `review assess` grades),
 * and the server catalogues `.sisaas/mcp-configs/*.json` (a project) / `template/.sisaas/mcp-configs/`
 * (this repository — its harness check). Never `scripts/fixtures/`, never node_modules.
 *
 * **Modes.**
 *   (default)   check the configs in the working tree.                      Exit 0 clean · 1 not
 *   --staged    check the STAGED content of staged MCP configs (pre-commit).  Exit 0 clean · 1 not
 *   --plan      what `--migrate` would do to the root `.mcp.json`, names only. Exit 0 can · 1 refused
 *   --migrate   move each literal of the root `.mcp.json` into `.env.local` (create or append), write
 *               `${NAME}` in its place, drop a `/.mcp.json` line from .gitignore, keep `.env.local`
 *               ignored. Refuses — and changes nothing — when `.env.local` already defines a NAME
 *               with a DIFFERENT value. `sisaas upgrade` runs `--plan` before it applies anything
 *               and `--migrate` when it applies.                                Exit 0 done · 1 refused
 * Values are never printed, in any mode — not whole, not a prefix, not a length.
 */
'use strict'

const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')

const ROOT = process.cwd()
const argv = process.argv.slice(2)
const MODE = argv.includes('--migrate') ? 'migrate' : argv.includes('--plan') ? 'plan' : argv.includes('--staged') ? 'staged' : 'check'

// ── What a secret looks like ─────────────────────────────────────────────────────────────────

/** Claude Code's expansion syntax: `${VAR}` and `${VAR:-default}`. */
const REF = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g
/** A field NAME (env key, header, flag, query param) that says it holds a secret. */
const SECRET_NAME = /(api[-_]?key|apikey|token|secret|passw(or)?d|passwd|\bpwd\b|_pwd$|credential|private[-_]?key|auth(orization)?$|^auth|bearer|cookie|session[-_]?key|access[-_]?key|client[-_]?secret|dsn$)/i
/** A scheme word that precedes a credential in a header: kept, not moved. */
const SCHEME = /^\s*(Bearer|Basic|Token|token|Bot|Key|key|ApiKey|Api-Key)\s+/
/**
 * Known key prefixes — anywhere in a server's strings. ONE list, shared with the learning-store
 * redaction (hooks/lib/secret-shapes.js): in this repository it is read from hooks/, in a project
 * from .sisaas/scripts/lib/, where copy-template.js ships it. Two lists would drift apart.
 */
const PREFIXES = require(fs.existsSync(path.join(__dirname, 'lib', 'secret-shapes.js'))
  ? './lib/secret-shapes.js'
  : '../hooks/lib/secret-shapes.js').PREFIXES

function entropy(s) {
  const f = {}
  for (const c of s) f[c] = (f[c] || 0) + 1
  let h = 0
  for (const k in f) { const p = f[k] / s.length; h -= p * Math.log2(p) }
  return h
}
/** Long, high-entropy, letters AND digits: what a generated key looks like and a word does not. */
function highEntropyTokens(text) {
  const out = []
  if (/^\s*https?:\/\//i.test(text)) return out          // a URL's host and path are not keys; its query is read apart
  const re = /[A-Za-z0-9+/_=-]{24,}/g
  let m
  while ((m = re.exec(text))) {
    const t = m[0]
    if (/[A-Za-z]/.test(t) && /[0-9]/.test(t) && entropy(t) >= 3.5) out.push({ start: m.index, end: m.index + t.length })
  }
  return out
}

/** The parts of `text` outside `${…}` references, with their offsets. */
function literalSegments(text) {
  const segs = []
  let last = 0
  for (const m of text.matchAll(REF)) {
    if (m.index > last) segs.push({ start: last, end: m.index })
    last = m.index + m[0].length
  }
  if (last < text.length) segs.push({ start: last, end: text.length })
  return segs
}

const upper = (s) => String(s).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase()

/**
 * Every literal secret in one string. `field` is how the finding is named; `secretName` says the
 * field's own name marks it as a secret; `name` is the variable a migration would move it to;
 * `entropyToo` turns the high-entropy rule on (env and header values).
 * A finding is { start, end, name, why, whole?: [start,end] } — `whole` replaces a `${VAR:-x}`.
 */
function scanString(text, { secretName, name, entropyToo }) {
  const found = []
  const add = (f) => { if (!found.some(g => g.start < f.end && f.start < g.end)) found.push(f) }
  // A literal default inside ${VAR:-default}: committed like any literal.
  for (const m of text.matchAll(REF)) {
    const dflt = m[2]
    if (dflt === undefined || dflt === '') continue
    const looks = secretName || PREFIXES.some(r => r.test(dflt)) || (entropyToo && highEntropyTokens(dflt).length)
    if (looks) {
      const s = m.index + m[0].indexOf(':-') + 2
      add({ start: s, end: s + dflt.length, name: m[1], why: 'a literal default inside ${' + m[1] + ':-…}', whole: [m.index, m.index + m[0].length] })
    }
  }
  if (secretName) {
    for (const seg of literalSegments(text)) {
      let s = seg.start
      let e = seg.end
      const piece = text.slice(s, e)
      const scheme = s === 0 ? SCHEME.exec(piece) : null
      if (scheme) s += scheme[0].length
      while (s < e && /\s/.test(text[s])) s++
      while (e > s && /\s/.test(text[e - 1])) e--
      if (e - s >= 4 && !/^[\s:;,@/|.-]*$/.test(text.slice(s, e))) add({ start: s, end: e, name, why: 'a literal in a field named as a secret' })
    }
  }
  for (const seg of literalSegments(text)) {
    const piece = text.slice(seg.start, seg.end)
    for (const r of PREFIXES) {
      const g = new RegExp(r.source, 'g')
      let m
      while ((m = g.exec(piece))) add({ start: seg.start + m.index, end: seg.start + m.index + m[0].length, name, why: 'a known key prefix' })
    }
    if (entropyToo) for (const t of highEntropyTokens(piece)) add({ start: seg.start + t.start, end: seg.start + t.end, name, why: 'a long high-entropy token' })
  }
  return found.sort((a, b) => a.start - b.start)
}

/** The server map of a parsed config: Claude Code's `mcpServers`, VS Code's `servers`. */
function serversOf(json) {
  if (!json || typeof json !== 'object') return {}
  if (json.mcpServers && typeof json.mcpServers === 'object') return json.mcpServers
  if (json.servers && typeof json.servers === 'object') return json.servers
  if (json.mcp && json.mcp.servers && typeof json.mcp.servers === 'object') return json.mcp.servers
  return {}
}

/**
 * Every finding in a parsed config, as { server, field, holder, key, start, end, name, why, whole }.
 * `holder[key]` is the string — so a migration can rewrite it in place. Keys starting with `_` are
 * the catalogue's documentation (`_note`, `_cost`), not something Claude Code reads.
 */
function scanConfig(json) {
  const out = []
  for (const [server, def] of Object.entries(serversOf(json))) {
    if (!def || typeof def !== 'object' || server.startsWith('_')) continue
    const S = upper(server)
    const push = (holder, key, field, opts) => {
      if (typeof holder[key] !== 'string') return
      for (const f of scanString(holder[key], opts)) out.push({ server, field, holder, key, ...f })
    }
    push(def, 'command', `${server}.command`, { secretName: false, name: `${S}_SECRET`, entropyToo: false })
    push(def, 'url', `${server}.url`, { secretName: false, name: `${S}_SECRET`, entropyToo: false })
    // A URL's query parameters named as secrets: ?api_key=…
    if (typeof def.url === 'string') {
      for (const m of def.url.matchAll(/[?&]([^=&#]+)=([^&#]*)/g)) {
        if (!SECRET_NAME.test(m[1]) || !m[2]) continue
        const start = m.index + m[0].indexOf('=') + 1
        for (const f of scanString(m[2], { secretName: true, name: `${S}_${upper(m[1])}`, entropyToo: true })) {
          if (!out.some(o => o.holder === def && o.key === 'url' && o.start < start + f.end && start + f.start < o.end)) {
            out.push({ server, field: `${server}.url ?${m[1]}=`, holder: def, key: 'url', ...f, start: start + f.start, end: start + f.end,
              whole: f.whole ? [start + f.whole[0], start + f.whole[1]] : undefined })
          }
        }
      }
    }
    if (Array.isArray(def.args)) {
      def.args.forEach((a, i) => {
        if (typeof a !== 'string') return
        // `--api-key=x`, or `--api-key` followed by its value in the next element.
        const inline = /^(--?[A-Za-z][\w-]*)=/.exec(a)
        const prev = i > 0 && typeof def.args[i - 1] === 'string' && /^--?[A-Za-z][\w-]*$/.test(def.args[i - 1]) ? def.args[i - 1] : null
        const flag = inline ? inline[1] : (!a.startsWith('-') ? prev : null)
        const isSecret = !!flag && SECRET_NAME.test(flag.replace(/^-+/, ''))
        const name = isSecret ? `${S}_${upper(flag)}` : `${S}_SECRET`
        if (inline && isSecret) {
          const off = inline[0].length
          for (const f of scanString(a.slice(off), { secretName: true, name, entropyToo: true })) {
            out.push({ server, field: `${server}.args[${i}] ${flag}=`, holder: def.args, key: i, ...f, start: off + f.start, end: off + f.end,
              whole: f.whole ? [off + f.whole[0], off + f.whole[1]] : undefined })
          }
        } else {
          push(def.args, i, `${server}.args[${i}]${isSecret ? ` (after ${flag})` : ''}`, { secretName: isSecret, name, entropyToo: isSecret })
        }
      })
    }
    for (const [k, v] of Object.entries(def.env && typeof def.env === 'object' ? def.env : {})) {
      if (typeof v === 'string') push(def.env, k, `${server}.env.${k}`, { secretName: SECRET_NAME.test(k), name: upper(k) || `${S}_SECRET`, entropyToo: true })
    }
    for (const [k, v] of Object.entries(def.headers && typeof def.headers === 'object' ? def.headers : {})) {
      if (typeof v !== 'string') continue
      const name = /^authorization$/i.test(k) ? `${S}_TOKEN` : `${S}_${upper(k)}`
      push(def.headers, k, `${server}.headers.${k}`, { secretName: SECRET_NAME.test(k), name, entropyToo: true })
    }
  }
  return out
}

function parseJsonc(text) {
  try { return JSON.parse(text) } catch { /* try without comments */ }
  try {
    return JSON.parse(text.replace(/("(?:[^"\\]|\\.)*")|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m, str) => str || '').replace(/,(\s*[}\]])/g, '$1'))
  } catch { return undefined }
}

// ── Which files ──────────────────────────────────────────────────────────────────────────────

const MCP_NAME = /^\.?mcp(?:[._-][\w.-]*)?\.jsonc?$/
function configFiles() {
  const rels = new Set()
  const tryAdd = (rel) => { try { if (fs.statSync(path.join(ROOT, rel)).isFile()) rels.add(rel) } catch { /* absent */ } }
  for (const e of safeList('.')) if (MCP_NAME.test(e)) tryAdd(e)
  for (const rel of ['.cursor/mcp.json', '.vscode/mcp.json', '.claude/mcp.json']) tryAdd(rel)
  for (const dir of ['.sisaas/mcp-configs', 'template/.sisaas/mcp-configs']) {
    for (const e of safeList(dir)) if (/\.jsonc?$/.test(e)) tryAdd(`${dir}/${e}`)
  }
  return [...rels].sort()
}
function safeList(dir) { try { return fs.readdirSync(path.join(ROOT, dir)) } catch { return [] } }

function stagedConfigs() {
  const r = spawnSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR'], { cwd: ROOT, encoding: 'utf8' })
  if (r.status !== 0) return []
  return String(r.stdout).split(/\r?\n/).filter(Boolean)
    .filter(p => MCP_NAME.test(path.posix.basename(p)) || /(^|\/)\.sisaas\/mcp-configs\/[^/]+\.jsonc?$/.test(p))
}

// ── .env.local and .gitignore ───────────────────────────────────────────────────────────────

/** NAME → value, for simple `NAME=value` lines (export, quotes, a trailing comment on bare values). */
function readEnv(text) {
  const map = new Map()
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line)
    if (!m) continue
    let v = m[2]
    if (/^"/.test(v)) { const q = /^"((?:[^"\\]|\\.)*)"/.exec(v); v = q ? q[1].replace(/\\(["\\])/g, '$1').replace(/\\n/g, '\n') : v }
    else if (/^'/.test(v)) { const q = /^'([^']*)'/.exec(v); v = q ? q[1] : v }
    else v = v.replace(/\s+#.*$/, '').trim()
    map.set(m[1], v)
  }
  return map
}
function envLine(name, value) {
  if (/^[A-Za-z0-9_\-.:/+=@,]*$/.test(value)) return `${name}=${value}`
  if (!value.includes("'") && !value.includes('\n')) return `${name}='${value}'`
  return `${name}="${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`
}
/**
 * Write in place. `init` hides .gitignore on Windows (`attrib +h`), and Windows refuses to open a
 * HIDDEN file for truncating creation — writeFileSync throws EPERM (measured on the first run of
 * this migration). Opening the existing file read-write and truncating it keeps the attribute.
 */
function rewrite(p, body) {
  if (!fs.existsSync(p)) { fs.writeFileSync(p, body); return }
  const fd = fs.openSync(p, 'r+')
  try { fs.ftruncateSync(fd, 0); fs.writeSync(fd, body, 0, 'utf8') } finally { fs.closeSync(fd) }
}
const IGNORE_MCP = /^\/?\.mcp\.json$/
const ENV_IGNORED = /^(\.env\*|\.env\.local|\.env\*\.local|\*\.local|\.env\.\*|\/\.env\*|\/\.env\.local)$/

// ── Run ──────────────────────────────────────────────────────────────────────────────────────

const FIX = (names) => [
  `      fix: move the value to .env.local (ignored) — ${names.map(n => `${n}=…`).join(', ')} — and write`,
  `           ${names.map(n => '"${' + n + '}"').join(', ')} in its place; Claude Code expands it from the environment`,
  '           it is launched in. In a SiSaaS project `sisaas upgrade` does both for the root .mcp.json.',
]

if (MODE === 'check' || MODE === 'staged') {
  console.log('')
  console.log('SiSaaS — MCP configs reference their secrets, they never hold one')
  console.log('─'.repeat(64))
  const subjects = MODE === 'staged'
    ? stagedConfigs().map(rel => {
        const r = spawnSync('git', ['show', `:${rel}`], { cwd: ROOT, encoding: 'utf8' })
        return { rel, text: r.status === 0 ? r.stdout : null }
      })
    : configFiles().map(rel => ({ rel, text: fs.readFileSync(path.join(ROOT, rel), 'utf8') }))
  if (!subjects.length) {
    console.log(MODE === 'staged' ? '  No MCP config staged — nothing to check.' : '  No MCP config here (.mcp.json, .cursor/.vscode mcp.json, mcp-configs/) — nothing to check.')
    console.log('')
    process.exit(0)
  }
  let bad = 0
  for (const { rel, text } of subjects) {
    const json = text === null ? undefined : parseJsonc(text)
    if (json === undefined) {
      bad++
      console.log(`  ✗ ${rel} — does not parse, so nothing can say it holds no secret. Fix the JSON, then re-run.`)
      continue
    }
    const found = scanConfig(json)
    if (!found.length) { console.log(`  ✓ ${rel} — ${Object.keys(serversOf(json)).filter(k => !k.startsWith('_')).length} server(s), references only`); continue }
    bad++
    console.log(`  ✗ ${rel} — ${found.length} literal secret(s):`)
    for (const f of found) console.log(`      ${f.field} — ${f.why}`)
    for (const l of FIX([...new Set(found.map(f => f.name))])) console.log(l)
  }
  console.log('')
  if (bad) {
    console.log('❌ An MCP config holds a secret. It is committed so its servers get reviewed — the key must not ride along.')
    console.log('')
    process.exit(1)
  }
  console.log('✅ Every MCP config names its secrets as ${VAR} references.')
  console.log('')
  process.exit(0)
}

// --plan / --migrate: the root .mcp.json only — the file `init` used to ignore.
const MCP = path.join(ROOT, '.mcp.json')
const ENVF = path.join(ROOT, '.env.local')
const GI = path.join(ROOT, '.gitignore')
const gi = fs.existsSync(GI) ? fs.readFileSync(GI, 'utf8') : null
const giLines = gi === null ? [] : gi.split(/\r?\n/)
const dropIgnore = giLines.some(l => IGNORE_MCP.test(l.trim()))

let json = null
let found = []
if (fs.existsSync(MCP)) {
  json = parseJsonc(fs.readFileSync(MCP, 'utf8'))
  if (json === undefined) {
    console.log('  ✗ .mcp.json does not parse — nothing was moved and nothing changed. Fix the JSON, then run `sisaas upgrade` again.')
    process.exit(1)
  }
  found = scanConfig(json)
}

// Assign each literal a NAME; one NAME never carries two values.
const assign = new Map()      // name → value
for (const f of found) {
  const value = f.holder[f.key].slice(f.start, f.end)
  let name = f.name
  for (let n = 2; assign.has(name) && assign.get(name) !== value; n++) name = `${f.name}_${n}`
  assign.set(name, value)
  f.assigned = name
}
const existing = readEnv(fs.existsSync(ENVF) ? fs.readFileSync(ENVF, 'utf8') : '')
const conflicts = [...assign].filter(([n, v]) => existing.has(n) && existing.get(n) !== v).map(([n]) => n)
const toAppend = [...assign].filter(([n]) => !existing.has(n))
const reused = [...assign].filter(([n, v]) => existing.has(n) && existing.get(n) === v).map(([n]) => n)
const envIgnored = giLines.some(l => ENV_IGNORED.test(l.trim()))

if (conflicts.length) {
  console.log('')
  console.log(`  ✗ MCP: .env.local already defines ${conflicts.join(', ')} with a DIFFERENT value than .mcp.json holds.`)
  console.log('    Nothing was moved and no file changed — picking one of two keys is not this command\'s call.')
  console.log('    Reconcile them in .env.local yourself (keep the live key, or rename one and point .mcp.json at')
  console.log('    the new name), then run `sisaas upgrade` again.')
  console.log('')
  // refusal:by-design operator-knowledge: only the founder knows which of two keys is the live one
  process.exit(1)
}

if (!found.length && !dropIgnore) process.exit(0)   // nothing to migrate — and nothing to say

if (MODE === 'plan') {
  console.log('  MCP — .mcp.json becomes committable:')
  if (found.length) console.log(`    · ${found.length} literal(s) move to .env.local as ${[...assign.keys()].join(', ')}; .mcp.json gets \${NAME} in their place`)
  if (reused.length) console.log(`      (${reused.join(', ')} already in .env.local with the same value — reused)`)
  if (dropIgnore) console.log('    · the /.mcp.json line leaves .gitignore, so MCP server changes reach review')
  if (found.length && !envIgnored) console.log('    · .env.local is added to .gitignore')
  process.exit(0)
}

// --migrate. .env.local first: if the config were rewritten and the values not saved, they would be lost.
if (toAppend.length) {
  const cur = fs.existsSync(ENVF) ? fs.readFileSync(ENVF, 'utf8') : ''
  const block = [`# Moved from .mcp.json by \`sisaas upgrade\` (${new Date().toISOString().slice(0, 10)}) — .mcp.json now says \${NAME}`,
    ...toAppend.map(([n, v]) => envLine(n, v))].join('\n') + '\n'
  rewrite(ENVF, cur ? cur.replace(/\n*$/, '\n') + '\n' + block : block)
}
if (found.length) {
  // Right to left inside each string, so earlier offsets stay valid.
  const byString = new Map()
  for (const f of found) {
    const k = f.holder
    if (!byString.has(k)) byString.set(k, new Map())
    const m = byString.get(k)
    if (!m.has(f.key)) m.set(f.key, [])
    m.get(f.key).push(f)
  }
  for (const [holder, keys] of byString) {
    for (const [key, fs_] of keys) {
      let s = holder[key]
      for (const f of fs_.sort((a, b) => b.start - a.start)) {
        const [a, b] = f.whole || [f.start, f.end]
        s = s.slice(0, a) + '${' + f.assigned + '}' + s.slice(b)
      }
      holder[key] = s
    }
  }
  rewrite(MCP, JSON.stringify(json, null, 2) + '\n')
}
if (gi !== null && (dropIgnore || (found.length && !envIgnored))) {
  let body = giLines.filter(l => !IGNORE_MCP.test(l.trim())).join('\n')
  if (found.length && !envIgnored) body = body.replace(/\n*$/, '\n') + '.env.local\n'
  rewrite(GI, body)
} else if (gi === null && found.length) {
  rewrite(GI, '.env.local\n')
}
console.log('  MCP — .mcp.json is committable now:')
if (found.length) {
  console.log(`    ✓ moved to .env.local: ${[...assign.keys()].join(', ')} (values not shown)`)
  console.log('    ✓ .mcp.json references them as ${NAME}')
  console.log('    Claude Code expands ${NAME} from the environment it is launched in, and fails to load a')
  console.log('    config naming an unset variable: export these before starting it (load .env.local into the shell).')
}
if (dropIgnore) console.log('    ✓ /.mcp.json removed from .gitignore — commit .mcp.json so MCP server changes reach review')
process.exit(0)
