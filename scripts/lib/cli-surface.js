'use strict'
/**
 * The CLI's REAL surface — commands, subcommands and flags — read from the BUILT binary's
 * `--help`, never from its source. Shared by `check-refusals.js` (does a refusal name a command
 * that exists?) and `check-named-commands.js` (does every command the docs and messages name
 * exist, with those flags?).
 *
 * **Why the help text and not the exit code.** The rule this serves is gentle-ai v4.0.0's: "a
 * message may name a command only if running that command resolves the block". The first
 * draft of this file asked commander the obvious question — does `sisaas <verb> <sub> --help`
 * exit 0? — and measured the answer before trusting it: `sisaas nope --help` exits 0 and prints
 * the TOP-level help; `sisaas ask nope --help` exits 0 and prints the `ask` group's help.
 * commander answers `--help` before it resolves the command, so an exit code would have passed
 * every name ever written. What this reads instead is the `Usage:` line, which names the command
 * the help is actually FOR, and the `Commands:` / `Options:` sections under it.
 *
 * **Why the built binary and not cli/src.** The source can declare a command the bundle does not
 * contain (2026-09-10: a CJS build failed under `npm run build | tail -3`, the .d.ts build
 * succeeded, and the next command ran last week's bundle). What an agent runs is cli/dist, so
 * that is what is asked — and a dist older than its sources is refused up front, the smoke's
 * stale-bundle guard.
 *
 * Probing is lazy and cached per command, so a check pays one spawn per command it actually
 * meets.
 */
const { spawnSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')

const ROOT = path.join(__dirname, '..', '..')
const CLI = path.join(ROOT, 'cli', 'dist', 'index.js')

/** null when cli/dist is usable; otherwise the lines to print before exiting 1. */
function distProblem() {
  if (!fs.existsSync(CLI)) return ['✗ cli/dist/index.js missing — run `npm run build` in cli/ first']
  const newest = (dir) => {
    let t = 0
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === 'dist') continue
      const p = path.join(dir, e.name)
      t = Math.max(t, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs)
    }
    return t
  }
  const src = newest(path.join(ROOT, 'cli', 'src'))
  const built = fs.statSync(CLI).mtimeMs
  if (src <= built) return null
  return [
    '✗ cli/dist/index.js is OLDER than cli/src — the surface read here would be last build\'s',
    `  src newest: ${new Date(src).toISOString()}`,
    `  dist built: ${new Date(built).toISOString()}`,
    '  Re-run `npm run build` in cli/ and READ its output (tsup builds the bundle and the types',
    '  separately; a tail of the last lines can show a success that did not happen).',
  ]
}

/**
 * The TypeScript compiler from cli/node_modules — the parser both checks walk hooks/*.js and
 * cli/src/**\/*.ts with. Not a dependency of this repo's root on purpose: the CLI already ships it.
 */
function loadTypeScript() {
  try {
    return require(require.resolve('typescript', { paths: [path.join(ROOT, 'cli')] }))
  } catch {
    return null
  }
}

/** The production sources: every hook script, and every CLI source file. */
function productionSources() {
  const out = []
  for (const f of fs.readdirSync(path.join(ROOT, 'hooks')).sort()) {
    if (f.endsWith('.js')) out.push(`hooks/${f}`)
  }
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = `${rel}/${e.name}`
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.ts') && !e.name.endsWith('.d.ts')) out.push(p)
    }
  }
  walk('cli/src')
  return out
}

function parseSource(ts, rel, text) {
  const kind = rel.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS
  return ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, kind)
}

/**
 * Every string a source file can print: string literals, no-substitution templates, and template
 * expressions with each `${…}` written as `<x>` — and a `+` chain of them as ONE string, because
 * a message wrapped across source lines (`'… \`sisaas review ' + 'assess\` lists …'`) is one
 * sentence to its reader and two halves of a command to anything reading the parts. Returned with
 * the 1-based line it starts on.
 */
function stringLiterals(ts, sf) {
  const out = []
  const lineOf = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1
  const isStr = (n) => ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n)
  const strText = (n) => {
    if (ts.isTemplateExpression(n)) {
      let t = n.head.text
      for (const s of n.templateSpans) t += '<x>' + s.literal.text
      return t
    }
    return n.text
  }
  const isPlus = (n) => ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken
  // The operands of a `+` chain, left to right; non-string operands become `<x>`.
  const flatten = (n, acc) => {
    if (isPlus(n)) { flatten(n.left, acc); flatten(n.right, acc) }
    else if (ts.isParenthesizedExpression(n) && isPlus(n.expression)) flatten(n.expression, acc)
    else acc.push(n)
    return acc
  }
  const visit = (n) => {
    if (isPlus(n) && !(n.parent && isPlus(n.parent))) {
      const parts = flatten(n, [])
      if (parts.some(isStr)) {
        out.push({ text: parts.map(p => (isStr(p) ? strText(p) : '<x>')).join(''), line: lineOf(n) })
        // Strings nested INSIDE a non-string operand (a ternary, a call) are still their own.
        for (const p of parts) {
          if (!isStr(p)) visit(p)
          else if (ts.isTemplateExpression(p)) for (const s of p.templateSpans) visit(s.expression)
        }
        return
      }
    }
    if (isStr(n)) {
      out.push({ text: strText(n), line: lineOf(n) })
      if (ts.isTemplateExpression(n)) for (const s of n.templateSpans) visit(s.expression)
      return
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return out
}

// ── The surface ─────────────────────────────────────────────────────────────────────────────

/**
 * The values an option's help offers as a closed list, or null. Two shapes exist in this CLI:
 * a description that IS the list (`passive | findings | approved | escalated | declined`) and
 * commander's own `(choices: "a", "b")`. A description that merely mentions a `|` in prose
 * (`required for findings and approved`) is not a list — the whole description must be one.
 *
 * Why values and not only flags (2026-10-05): the sweep checked that `--outcome` existed and
 * passed `sisaas review record --outcome baseline` while the CLI refused that value — a named
 * command that does not resolve, past the check written to catch exactly that.
 */
function choicesIn(desc) {
  const d = desc.replace(/\s+/g, ' ').trim()
  const cm = /\(choices: ([^)]*)\)/.exec(d)
  if (cm) return new Set([...cm[1].matchAll(/"([^"]+)"/g)].map(x => x[1]))
  if (/^[a-z][\w-]*(?: \| [a-z][\w-]*)+$/.test(d)) return new Set(d.split(' | '))
  return null
}

/** A help screen, parsed: the command it is for, its subcommands, its long options, their choices. */
function parseHelp(out) {
  const usage = (/^Usage: (.*)$/m.exec(out) || [])[1] || ''
  const subs = new Set()
  const flags = new Set()
  const desc = new Map()   // flag → its description, wrapped lines joined
  let sec = null
  let cur = null
  for (const l of out.split(/\r?\n/)) {
    if (/^Options:/.test(l)) { sec = 'o'; continue }
    if (/^Commands:/.test(l)) { sec = 'c'; continue }
    if (/^\S/.test(l)) { sec = null; continue }
    // Exactly two spaces: commander indents a TERM by two and wraps descriptions much deeper,
    // so a `--flag` mentioned inside another option's wrapped description is not read as one.
    if (sec === 'c') { const m = /^ {2}([a-z][\w-]*)/.exec(l); if (m && m[1] !== 'help') subs.add(m[1]) }
    if (sec === 'o') {
      const m = /^ {2}(?:-[A-Za-z], )?(--[a-z][\w-]*)(?: <[^>]*>| \[[^\]]*\])?(?:\s{2,}(.*))?$/.exec(l)
      if (m) { flags.add(m[1]); cur = m[1]; desc.set(cur, m[2] || ''); continue }
      if (cur && /^ {3,}\S/.test(l)) desc.set(cur, `${desc.get(cur)} ${l.trim()}`)
    }
  }
  const choices = new Map()
  for (const [f, d] of desc) { const c = choicesIn(d); if (c) choices.set(f, c) }
  return { usage, subs, flags, choices }
}

function createSurface() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-surface-'))
  // An empty HOME and cwd: nothing the machine has installed, and no project, can change what
  // the help says — and a bare group run below can touch nothing.
  const env = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', HOME: tmp, USERPROFILE: tmp }
  const cache = new Map()
  let spawns = 0

  const run = (args) => {
    spawns++
    const r = spawnSync(process.execPath, [CLI, ...args], { cwd: tmp, encoding: 'utf8', env, timeout: 60_000 })
    return { code: r.status === null ? 1 : r.status, out: (r.stdout || '') + (r.stderr || '') }
  }

  /**
   * The help node for a command path (`[]`, `['ask']`, `['ask', 'list']`), or null when the
   * path is not a command. Null is decided by the Usage line, never by the exit code.
   */
  function node(words) {
    const key = words.join(' ')
    if (cache.has(key)) return cache.get(key)
    const r = run([...words, '--help'])
    const h = parseHelp(r.out)
    const want = ['sisaas', ...words].join(' ')
    const usageFor = h.usage.replace(/\s+\[options\].*$|\s+\[command\].*$|\s+<.*$|\s+\[.*$/, '').trim()
    const value = r.code === 0 && usageFor === want ? { ...h, words, code: r.code } : null
    cache.set(key, value)
    return value
  }

  /** commander prints a group's help and exits 1 when no subcommand is given. Measured, not assumed. */
  const bareCache = new Map()
  function bareRunnable(verb) {
    if (bareCache.has(verb)) return bareCache.get(verb)
    const r = run([verb])
    const runnable = !(r.code !== 0 && /^Usage: sisaas /m.test(r.out))
    bareCache.set(verb, runnable)
    return runnable
  }

  return { node, bareRunnable, spawns: () => spawns, cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }) }
}

// ── Mentions ────────────────────────────────────────────────────────────────────────────────

const PLACEHOLDER = /^<[^>]*>$|^\.\.\.$|^…$|^\[[^\]]*\]$/
const STOP_TOKEN = /^(?:\(|#|←|→|—|–|·|\|\||&&|\||;|>|<<)/

/** Words of a mention, quoting-aware, stopping where the command visibly ends. */
function tokensAfter(text) {
  const toks = []
  let i = 0
  const n = text.length
  while (i < n) {
    while (i < n && /\s/.test(text[i])) i++
    if (i >= n) break
    const c = text[i]
    if (c === '"' || c === "'") {
      const j = text.indexOf(c, i + 1)
      const e = j < 0 ? n : j
      toks.push({ t: text.slice(i, e + 1), quoted: true })
      i = e + 1
      continue
    }
    let j = i
    while (j < n && !/\s/.test(text[j])) {
      if ((text[j] === '"' || text[j] === "'") && j > i && text[j - 1] === '=') {
        const k = text.indexOf(text[j], j + 1)
        j = k < 0 ? n : k + 1
        continue
      }
      j++
    }
    toks.push({ t: text.slice(i, j), quoted: false })
    i = j
  }
  const out = []
  for (const { t, quoted } of toks) {
    if (!quoted && STOP_TOKEN.test(t)) break
    let w = t
    let last = false
    if (!quoted && /[,.:;)]$/.test(w) && !/\.\.\.$|…$/.test(w)) { w = w.replace(/[,.:;)]+$/, ''); last = true }
    if (w) out.push({ w, quoted })
    if (last) break
  }
  return out
}

/**
 * Every `sisaas <verb> …` in a piece of text, each cut where it ends: at a closing quote or
 * backtick when the mention opened right after one, at a shell separator, at an annotation column.
 */
function mentionsIn(text) {
  const out = []
  const re = /(^|[^A-Za-z0-9_./:@-])sisaas[ \t]+(?=[a-z<\-[])/g
  let m
  while ((m = re.exec(text))) {
    const start = m.index + m[1].length
    const opener = m[1]
    let end = text.indexOf('\n', start)
    if (end < 0) end = text.length
    if (opener === '`' || opener === '"' || opener === "'") {
      const close = text.indexOf(opener, start)
      if (close >= 0 && close < end) end = close
    }
    let body = text.slice(start + 'sisaas'.length, end)
    // A column of spaces followed by an annotation ends the command; so does markup around it.
    body = body.replace(/\s{3,}\S.*$/, '').replace(/\s{2,}[(#].*$/, '').replace(/<\/[a-z].*$/i, '')
    out.push({ index: start, raw: ('sisaas' + body).trim(), tokens: tokensAfter(body) })
  }
  return out
}

/**
 * Checks one mention against the surface. Returns { ok, path, problems: [] }.
 * `path` is the command it resolved to, e.g. ['review', 'record'].
 */
function checkMention(surface, mention) {
  const problems = []
  const toks = mention.tokens.map(x => x.w)
  const top = surface.node([])
  if (!top) return { ok: false, path: [], problems: ['the CLI\'s own top-level help could not be read'] }
  if (!toks.length) return { ok: false, path: [], problems: ['`sisaas` with no command'] }
  const verb = toks[0]
  if (verb.startsWith('-')) {
    return /^--?(help|version|h|V)$/.test(verb) ? { ok: true, path: [], problems } : { ok: false, path: [], problems: [`unknown option ${verb}`] }
  }
  if (PLACEHOLDER.test(verb)) return { ok: true, path: [], problems, placeholder: true }
  // `review assess|record|status` names three commands; each must exist.
  const verbs = verb.split('|')
  const paths = []
  for (const v of verbs) {
    if (!top.subs.has(v)) { problems.push(`no command \`sisaas ${v}\``); continue }
    const vn = surface.node([v])
    if (!vn) { problems.push(`\`sisaas ${v} --help\` does not describe \`sisaas ${v}\``); continue }
    if (vn.subs.size === 0) { paths.push([v]); continue }
    const sub = toks[1]
    if (!sub || sub.startsWith('-') || PLACEHOLDER.test(sub)) {
      if (sub && /^--?(help|h)$/.test(sub)) { paths.push([v]); continue }
      if (sub && PLACEHOLDER.test(sub)) { paths.push([v]); continue }
      if (!surface.bareRunnable(v)) {
        problems.push(`\`sisaas ${v}\` is a command group: alone it prints help and exits 1 — name one of: ${[...vn.subs].join(', ')}`)
        continue
      }
      paths.push([v])
      continue
    }
    for (const s of sub.split('|')) {
      if (!vn.subs.has(s)) problems.push(`no command \`sisaas ${v} ${s}\` — \`sisaas ${v}\` has: ${[...vn.subs].join(', ')}`)
      else paths.push([v, s])
    }
  }
  // Flags are checked against the command they follow. With alternatives (`a|b --x`) a flag must
  // exist on every alternative, because the line offers each one as written.
  const flagToks = toks.filter((t, i) => i > 0 && /^--[a-z]/.test(t)).map(t => /^--[a-z][\w-]*/.exec(t)[0])
  for (const p of paths) {
    if (p.length === 1 && surface.node(p).subs.size > 0) continue   // bare group: already judged
    const n = surface.node(p)
    if (!n) { problems.push(`\`sisaas ${p.join(' ')} --help\` does not describe it`); continue }
    for (const f of flagToks) {
      if (f === '--help') continue
      if (!n.flags.has(f)) problems.push(`\`sisaas ${p.join(' ')}\` has no ${f} option (its options: ${[...n.flags].filter(x => x !== '--help').join(' ') || 'none'})`)
    }
    // The VALUE of an option whose help lists a closed set: `--outcome x`, `--outcome=x`, and
    // `--outcome a|b` (a line offering alternatives offers each one as written). Placeholders and
    // quoted values pass — `<outcome>` is the author saying "fill this in".
    for (let i = 1; i < toks.length; i++) {
      const fm = /^(--[a-z][\w-]*)(?:=(.*))?$/.exec(toks[i])
      if (!fm || !n.choices || !n.choices.has(fm[1])) continue
      const raw = fm[2] !== undefined ? fm[2] : toks[i + 1]
      const quoted = fm[2] === undefined && mention.tokens[i + 1] && mention.tokens[i + 1].quoted
      if (raw === undefined || raw.startsWith('-') || quoted || PLACEHOLDER.test(raw)) continue
      for (const v of raw.split('|')) {
        if (!n.choices.get(fm[1]).has(v)) {
          problems.push(`\`sisaas ${p.join(' ')}\` ${fm[1]} has no value "${v}" (its values: ${[...n.choices.get(fm[1])].join(' | ')})`)
        }
      }
    }
  }
  return { ok: problems.length === 0, path: paths[0] || [], paths, problems }
}

module.exports = {
  ROOT, CLI, distProblem, loadTypeScript, productionSources, parseSource, stringLiterals,
  createSurface, parseHelp, mentionsIn, checkMention, tokensAfter,
}
