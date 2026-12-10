#!/usr/bin/env node
// Refusal ratchet — every production refusal names a way out, or says why none can exist.
//
// Adopted from gentle-ai v4.0.0 (`internal/cli/refusal_resolution_ratchet_test.go`), whose
// maintainer wrote the rule after a message that said "to get out of this, run this command"
// shipped with green tests that checked its exact text — and nobody had ever run the command.
// The rule: A MESSAGE MAY NAME A COMMAND ONLY IF RUNNING THAT COMMAND RESOLVES THE BLOCK. Three
// mechanisms enforce it, mirrored natively here: this ratchet (a refusal that names NOTHING is
// counted and frozen), `check-named-commands.js` (a refusal that names something that does not
// EXIST), and `check-refusal-journeys.js` (blocked → run the named continuation → resolved).
//
// WHAT COUNTS AS A REFUSAL SITE, read from the AST of hooks/*.js and cli/src/**/*.ts — never by
// regex, because `process.exit(2)` inside a string (check-nul-bytes.js builds one) is not a site:
//   1. `process.exit(<non-zero>)` and `process.exitCode = <non-zero>` (a ternary with a non-zero
//      branch counts: `exit(problems ? 1 : 0)` refuses on one path);
//   2. a call to a same-file RELAY — a function whose own exit prints its PARAMETER, like
//      `block(msg)` in check-heavy-command.js. The call is the site and its argument is the
//      message; the relay's internal exit is plumbing and is not counted twice;
//   3. a call to a same-file function declared `: never` that throws instead of exiting —
//      review.ts's `refuse(head, …body)`, whose Refusal a `guarded()` wrapper prints and exits on.
// Exempt, counted and printed, never judged: PROPAGATION — an exit in a `catch` whose whole
// message is the caught error (`catch (e) { printRefusal(e); process.exit(1) }`). The refusal it
// relays was judged where it was thrown. Same exemption as gentle-ai's `%w` wraps, same cost: a
// catch that frames a foreign error with no literal text of its own escapes. Out of scope by
// construction: scripts/ (developer-facing check output, not refusals) and the PostToolUse
// dispatcher's `{decision:'block'}` feedback (advisories aggregated, not refusals; no exit code).
// Not seen, and named so the boundary is not mistaken for coverage: an exit code that is a
// variable — `process.exit(result.status)` in insaits-security-wrapper.js relays the InsAIts
// monitor's verdict, whose words live in a .py file this walk does not read.
//
// THE MESSAGE of a site: the string fragments of every console.log/error/warn and
// process.stderr/stdout.write in the statements before it — walking back up to 12 statements and
// out through enclosing blocks, stopping at another exit, return or throw — plus the site's own
// arguments, plus text composed in from same-file helpers and constants (`hatch(ps, cmd)`,
// `decide()` → `fileMessage()`, `ASK_WAY_OUT`), with every runtime value written `<x>`.
//
// CLASSIFICATION, first match:
//   in_band     names `sisaas <verb>[ <sub>]` that EXISTS in the built CLI; or a tool from a closed
//               vocabulary (`the Write or Edit tool`, `the Write tool`, `the Edit tool`,
//               `Write/Edit`); or an env escape this same file reads (`SISAAS_ALLOW_SHELL_WRITE=1`
//               named AND `process.env.SISAAS_ALLOW_SHELL_WRITE` or a regex for it in the file); or
//               a command of git|npm|npx|pnpm|node|gh — backticked, or on its own indented line,
//               which is how every hook in this repo sets a command apart (the one widening of the
//               spec's rule, written here so nobody mistakes it for an accident);
//   human       an explicit human action ("the founder must …", "in their own terminal");
//   by_design   `// refusal:by-design <operator-knowledge|world-action|human-authority>: <reason>`
//               ending on the site's line or the line above it. Malformed, unknown-shape,
//               short-reason (< 15 chars), orphaned and contradictory markers are ERRORS and never
//               baselinable — a marker that cannot be trusted poisons the exemption it grants.
//               Contradictory = the marker's site already names a continuation in its OWN text
//               (text composed in from a shared helper is another author's claim; gentle-ai's rule);
//   out_of_band everything else — including a site with no literal message at all, which is the
//               worst kind: a refusal that says nothing.
//
// THE BASELINE (`scripts/refusals-baseline.txt`, `<file>\t<normalized message>`, byte-sorted, a
// multiset — two identical sites are two lines): out_of_band sites frozen on the day this landed.
// It may only SHRINK. A new out_of_band site fails; a baseline line matching no site fails as
// STALE (fixed or moved: delete the line, or regenerate); the line count above BASELINE_CEILING
// fails. Keyed by message, never by line number, so an edit elsewhere does not churn it — and
// editing a refusal's text re-opens the question, which is the moment it owes a way out.
//     SISAAS_REFUSALS_UPDATE=1 node scripts/check-refusals.js     (rewrites it)
//
// WHAT THIS DOES NOT PROVE: that a named continuation WORKS. A command can exist, parse, run and
// not help. Only check-refusal-journeys.js proves that, case by case. And a site whose message is
// the union of several branches (decide() in check-secret-read.js composes five messages) is
// judged on the union: one branch naming a way out satisfies all of them. Stated, not hidden.
//
// Exit 0 = every site is in-band, human, by-design, exempt or frozen | Exit 1 = otherwise

'use strict'
const fs = require('fs')
const path = require('path')
const S = require('./lib/cli-surface')

const ROOT = S.ROOT
const BASELINE = path.join(__dirname, 'refusals-baseline.txt')
const FIXTURES = path.join(__dirname, 'fixtures', 'refusals')
const SELF_TEST_ONLY = process.argv.includes('--self-test')
const UPDATE = process.env.SISAAS_REFUSALS_UPDATE === '1'

// The baseline only shrinks. It was 90 on the day it was created (2026-10-04: 90 frozen out-of-band
// sites, every one in cli/src — the hooks were brought to zero the same day). B6 (2026-10-05) burned
// it to ZERO: 86 sites now name the re-run, the listing command or the tool that resolves them, and
// four "Unknown gate" guards that could not fire (readState builds every gate from INITIAL_STATE)
// were deleted. When you remove entries, lower it to the new count in the same change. Raising it is not one of the exits — at zero, a new out-of-band refusal has no
// baseline to hide in.
const BASELINE_CEILING = 0
// The walk found 205 sites when it was written (2026-10-04); this is ~70% of that. A walk that
// suddenly sees a fraction of what it saw is broken, not clean.
const MIN_SITES = 143

const SHAPES = {
  'operator-knowledge': 'the product cannot know a value only the operator has',
  'world-action': 'the exit is an action in the world, not a command',
  'human-authority': 'the block is a human decision by design',
}
const MARKER_HINT = 'refusal:by-design'
const MARKER_RE = /^refusal:by-design\s+([a-z-]+):\s*(\S.*)$/

const HUMAN = /\b(the founder (must|can|should|signs?|decides?|reads?|runs?)|ask the founder|a human (must|signs?)|run it (yourself|manually)|in (your|their) own terminal)\b/i
const TOOLS = /\bthe Write or Edit tool\b|\bthe Write tool\b|\bthe Edit tool\b|\bWrite\/Edit\b/
// A command of git|npm|npx|pnpm|node|gh is a PROGRAM AND A SUBCOMMAND, not the word: "`node worker
// processes`" in check-heavy-command.js is a term, and reading it as a command judged that refusal
// in-band. `node` needs a flag or a path; the others a subcommand they actually have.
const PROGRAM = String.raw`(?:git (?:-C \S+ )?(?:status|diff|log|show|add|commit|checkout|restore|switch|worktree|fetch|pull|push|rev-parse|init|fsck|grep|ls-files|branch|merge|rebase|tag|config|clone|remote|check-ignore|blame|rm|mv|apply|describe|cat-file|submodule|reflog|stash list)\b` +
  String.raw`|npm (?:test|run|ci|install|i|exec|ls|view|pack|link|audit|outdated)\b|npx [a-z@][\w@/.-]*|pnpm (?:test|run|install|i|exec|add|dlx|ls)\b` +
  String.raw`|gh (?:pr|issue|run|api|repo|release|auth|workflow)\b|node (?:-[a-z-]+\b|[^\s\`'"]*[./][^\s\`'"]*))`
const PROGRAM_BACKTICK = new RegExp('`' + PROGRAM + '[^`\\n]*`')
// …or on a line of its own, which is how hooks here set a command apart — optionally after a short
// label ("   For the installed plugin:  node …/postinstall.js", "  then:  git worktree remove x").
const PROGRAM_LINE = new RegExp(String.raw`^[ \t]{2,}(?:[A-Za-z][^:\n]{0,40}:\s+)?(?:\$ )?` + PROGRAM, 'm')
const ENV_NAMED = /(?:\$env:|(?:^|[\s`'"(]))([A-Z][A-Z0-9_]{2,})\s*=\s*['"]?[\w<]/g

const PRINTERS = new Set(['console.log', 'console.error', 'console.warn', 'console.info',
  'process.stderr.write', 'process.stdout.write'])

// ═══ The analyzer ═══════════════════════════════════════════════════════════════════════════

function makeAnalyzer(ts, surface) {
  const K = ts.SyntaxKind

  const isFn = (n) => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) ||
    ts.isMethodDeclaration(n) || ts.isConstructorDeclaration(n) || ts.isGetAccessor(n) || ts.isSetAccessor(n)
  const enclosingFn = (n) => { for (let p = n.parent; p; p = p.parent) if (isFn(p)) return p; return null }
  const dotted = (e) => {
    if (ts.isIdentifier(e)) return e.text
    if (ts.isPropertyAccessExpression(e)) { const l = dotted(e.expression); return l ? `${l}.${e.name.text}` : null }
    return null
  }
  const isProcessExit = (n) => ts.isCallExpression(n) && dotted(n.expression) === 'process.exit'
  const isExitCodeSet = (n) => ts.isBinaryExpression(n) && n.operatorToken.kind === K.EqualsToken &&
    dotted(n.left) === 'process.exitCode'

  /** Can this exit-code expression be non-zero? A literal 0 cannot; a ternary can on one branch. */
  function nonZero(e) {
    if (!e) return false
    while (ts.isParenthesizedExpression(e)) e = e.expression
    if (ts.isNumericLiteral(e)) return Number(e.text) !== 0
    if (ts.isPrefixUnaryExpression(e) && e.operator === K.MinusToken) return true
    if (ts.isConditionalExpression(e)) return nonZero(e.whenTrue) || nonZero(e.whenFalse)
    return false
  }

  function analyzeFile(rel, text) {
    const sf = S.parseSource(ts, rel, text)
    const lineOf = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1

    // ── Same-file functions, by name ────────────────────────────────────────────────────────
    const fns = new Map()
    const addFn = (name, node) => { if (!fns.has(name)) fns.set(name, []); fns.get(name).push(node) }
    const visitDecls = (n) => {
      if (ts.isFunctionDeclaration(n) && n.name) addFn(n.name.text, n)
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer &&
        (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))) addFn(n.name.text, n.initializer)
      ts.forEachChild(n, visitDecls)
    }
    visitDecls(sf)
    const fnName = (f) => {
      if (f.name && ts.isIdentifier(f.name)) return f.name.text
      if (f.parent && ts.isVariableDeclaration(f.parent) && ts.isIdentifier(f.parent.name)) return f.parent.name.text
      return null
    }
    const paramNames = (f) => new Set((f.parameters || []).flatMap(p => (ts.isIdentifier(p.name) ? [p.name.text] : [])))

    // ── Env names this file actually reads ──────────────────────────────────────────────────
    const envReads = new Set()
    const visitEnv = (n) => {
      if (ts.isPropertyAccessExpression(n) && dotted(n.expression) === 'process.env') envReads.add(n.name.text)
      if (ts.isElementAccessExpression(n) && dotted(n.expression) === 'process.env' &&
        ts.isStringLiteral(n.argumentExpression)) envReads.add(n.argumentExpression.text)
      if (n.kind === K.RegularExpressionLiteral) for (const m of n.getText(sf).matchAll(/[A-Z][A-Z0-9_]{2,}/g)) envReads.add(m[0])
      ts.forEachChild(n, visitEnv)
    }
    visitEnv(sf)

    // ── Text resolution ─────────────────────────────────────────────────────────────────────
    function declarationOf(id) {
      const name = id.text
      for (let p = id.parent; p; p = p.parent) {
        if (isFn(p) && paramNames(p).has(name)) return { kind: 'param', node: p }
        if (ts.isCatchClause(p) && p.variableDeclaration && ts.isIdentifier(p.variableDeclaration.name) &&
          p.variableDeclaration.name.text === name) return { kind: 'catch', node: p }
        const stmts = ts.isBlock(p) || ts.isSourceFile(p) || ts.isModuleBlock(p) ? p.statements
          : (ts.isCaseClause(p) || ts.isDefaultClause(p)) ? p.statements : null
        if (!stmts) continue
        for (const st of stmts) {
          if (!ts.isVariableStatement(st)) continue
          for (const d of st.declarationList.declarations) {
            if (ts.isIdentifier(d.name) && d.name.text === name) return { kind: 'var', node: d, scope: p }
          }
        }
      }
      return null
    }

    /**
     * The text an expression contributes to a message. `ctx`: { bind: Map(param → text),
     * refs: Set (identifiers that were params or catch variables), own: bool (do not follow
     * helpers or constants — the site's own authored text), depth, stack: Set }.
     */
    function textOf(e, ctx) {
      if (!e) return ''
      if (ctx.depth > 6) return '<x>'
      // Syntax (a 20-operand `+` chain, a template, a ternary) does not deepen the resolution;
      // only following a name to its declaration or a call into a helper does.
      const sub = (x) => textOf(x, ctx)
      if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text
      if (ts.isNumericLiteral(e)) return e.text
      if (ts.isTemplateExpression(e)) {
        let t = e.head.text
        for (const s of e.templateSpans) t += sub(s.expression) + s.literal.text
        return t
      }
      if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) ||
        (ts.isTypeAssertionExpression && ts.isTypeAssertionExpression(e))) return sub(e.expression)
      if (ts.isBinaryExpression(e)) {
        const op = e.operatorToken.kind
        if (op === K.PlusToken) return sub(e.left) + sub(e.right)
        if (op === K.QuestionQuestionToken || op === K.BarBarToken) return sub(e.left) + ' ' + sub(e.right)
        return '<x>'
      }
      if (ts.isConditionalExpression(e)) return sub(e.whenTrue) + ' ' + sub(e.whenFalse)
      if (ts.isArrayLiteralExpression(e)) return e.elements.map(x => sub(x)).join('\n')
      if (ts.isSpreadElement(e)) return sub(e.expression)
      if (ts.isNewExpression(e)) return (e.arguments || []).map(x => sub(x)).join('\n')
      if (ts.isElementAccessExpression(e)) {
        if (ts.isNumericLiteral(e.argumentExpression) && !ctx.own) {
          const arr = resolveArray(e.expression, ctx)
          if (arr) return sub(arr.elements[Number(e.argumentExpression.text)])
        }
        noteRefs(e, ctx)
        return '<x>'
      }
      if (ts.isPropertyAccessExpression(e)) { noteRefs(e, ctx); return '<x>' }
      if (ts.isIdentifier(e)) {
        if (ctx.bind && ctx.bind.has(e.text)) return ctx.bind.get(e.text)
        const d = declarationOf(e)
        if (!d) return '<x>'
        if (d.kind === 'param' && !ctx.own) {
          // A parameter of a named same-file function is whatever its callers in this file pass:
          // `resolveBase(…, 'sisaas review assess')` makes `${cmd} --base <commit>` a command.
          ctx.refs.add(e.text)
          const fromCalls = paramFromCallSites(d.node, e.text, ctx)
          return fromCalls === null ? '<x>' : fromCalls
        }
        if (d.kind === 'param' || d.kind === 'catch') { ctx.refs.add(e.text); return '<x>' }
        if (ctx.own || !d.node.initializer || ctx.stack.has(d.node)) return '<x>'
        const inner = { ...ctx, depth: ctx.depth + 1, stack: new Set([...ctx.stack, d.node]) }
        let t = textOf(d.node.initializer, inner)
        // `let out = '…'; out += '…'` — the appends are the message too.
        const body = d.scope
        const visitAppend = (n) => {
          if (ts.isBinaryExpression(n) && n.operatorToken.kind === K.PlusEqualsToken &&
            ts.isIdentifier(n.left) && n.left.text === e.text) t += textOf(n.right, inner)
          ts.forEachChild(n, visitAppend)
        }
        if (body) visitAppend(body)
        return t
      }
      if (ts.isCallExpression(e)) {
        const callee = dotted(e.expression)
        if (callee && /^chalk(\.|$)/.test(callee)) return e.arguments.map(x => sub(x)).join('')
        if (callee === 'String') return e.arguments.map(x => sub(x)).join('')
        // A path built at runtime still has a shape: `join(repo, 'scripts', 'postinstall.js')`.
        if (callee && /^(?:path\.)?(?:posix\.)?(?:join|resolve)$/.test(callee)) return e.arguments.map(x => sub(x)).join('/')
        if (ts.isPropertyAccessExpression(e.expression)) {
          const m = e.expression.name.text
          if (m === 'join') {
            const sep = e.arguments[0] ? sub(e.arguments[0]) : ','
            const arr = ctx.own ? null : resolveArray(e.expression.expression, ctx)
            if (arr) return arr.elements.map(x => sub(x)).join(sep === '<x>' ? '\n' : sep)
            return sub(e.expression.expression)
          }
          if (['slice', 'trim', 'trimStart', 'trimEnd', 'padEnd', 'padStart', 'toUpperCase', 'toLowerCase', 'replace'].includes(m)) {
            return sub(e.expression.expression)
          }
          noteRefs(e.expression.expression, ctx)
          return '<x>'
        }
        if (ts.isIdentifier(e.expression) && !ctx.own && fns.has(e.expression.text)) {
          return fns.get(e.expression.text).map(f => returnedText(f, e.arguments, ctx)).join('\n')
        }
        for (const a of e.arguments) noteRefs(a, ctx)
        return '<x>'
      }
      noteRefs(e, ctx)
      return '<x>'
    }

    function noteRefs(e, ctx) {
      const v = (n) => {
        if (ts.isIdentifier(n)) {
          const d = declarationOf(n)
          if (d && (d.kind === 'param' || d.kind === 'catch')) ctx.refs.add(n.text)
        }
        if (!isFn(n)) ts.forEachChild(n, v)
      }
      v(e)
    }

    /** The union of what this file's call sites pass for one parameter, or null when unknown. */
    function paramFromCallSites(f, name, ctx) {
      const fname = fnName(f)
      if (!fname || ctx.depth > 4 || ctx.stack.has(f)) return null
      const idx = (f.parameters || []).findIndex(p => ts.isIdentifier(p.name) && p.name.text === name)
      if (idx < 0 || f.parameters[idx].dotDotDotToken) return null
      const calls = []
      const v = (n) => {
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === fname) calls.push(n)
        ts.forEachChild(n, v)
      }
      v(sf)
      if (!calls.length || calls.length > 12) return null
      const inner = { ...ctx, depth: ctx.depth + 1, stack: new Set([...ctx.stack, f]), refs: new Set() }
      const vals = [...new Set(calls.map(c => (c.arguments[idx] ? textOf(c.arguments[idx], inner) : '<x>')))]
      const real = vals.filter(t => t.replace(/<x>/g, '').trim())
      return real.length ? real.join(' | ') : null
    }

    function resolveArray(e, ctx) {
      while (e && (ts.isParenthesizedExpression(e) || ts.isAsExpression(e))) e = e.expression
      if (e && ts.isArrayLiteralExpression(e)) return e
      if (e && ts.isIdentifier(e)) {
        const d = declarationOf(e)
        if (d && d.kind === 'var' && d.node.initializer && !ctx.stack.has(d.node)) {
          let init = d.node.initializer
          while (ts.isAsExpression(init) || ts.isParenthesizedExpression(init)) init = init.expression
          if (ts.isArrayLiteralExpression(init)) return init
        }
      }
      return null
    }

    /** Text a same-file helper returns, with its parameters bound to the caller's literal args. */
    function returnedText(f, args, ctx) {
      if (ctx.stack.has(f) || ctx.depth > 5) return '<x>'
      const bind = new Map()
      ;(f.parameters || []).forEach((p, i) => {
        if (!ts.isIdentifier(p.name)) return
        const a = args[i]
        const t = a ? textOf(a, { ...ctx, depth: ctx.depth + 1 }) : '<x>'
        bind.set(p.name.text, t)
      })
      const inner = { ...ctx, bind, depth: ctx.depth + 1, stack: new Set([...ctx.stack, f]), refs: new Set() }
      if (!f.body) return '<x>'
      const out = []
      if (!ts.isBlock(f.body)) out.push(textOf(f.body, inner))
      else {
        const v = (n) => {
          if (ts.isReturnStatement(n) && n.expression) out.push(textOf(n.expression, inner))
          if (!isFn(n)) ts.forEachChild(n, v)
        }
        v(f.body)
      }
      // A helper that returns a number or null contributes nothing a reader can act on, and its
      // returns would only pad the message (`${suiteBudget}` resolving to "2 <x> 2 <x> 2").
      const texts = out.filter(t => !/^[\s\d.,<x>-]*$/.test(t.replace(/<x>/g, '')))
      return texts.length ? texts.join('\n') : '<x>'
    }

    // ── Printing ────────────────────────────────────────────────────────────────────────────
    /** `const out = jsonMode ? console.error : console.log` — an alias of a printer is a printer. */
    function isPrinterAlias(id) {
      const d = declarationOf(id)
      if (!d || d.kind !== 'var' || !d.node.initializer) return false
      const isP = (x) => {
        while (ts.isParenthesizedExpression(x)) x = x.expression
        if (ts.isConditionalExpression(x)) return isP(x.whenTrue) && isP(x.whenFalse)
        const c = dotted(x)
        return !!c && PRINTERS.has(c)
      }
      return isP(d.node.initializer)
    }

    /** Every print call in a statement (callbacks included; nested declarations excluded). */
    function printCalls(n, out = []) {
      if (ts.isCallExpression(n)) {
        const c = dotted(n.expression)
        if (c && PRINTERS.has(c)) out.push({ call: n, args: n.arguments })
        else if (ts.isIdentifier(n.expression) && printerFns.has(n.expression.text)) out.push({ call: n, printer: n.expression.text })
        else if (ts.isIdentifier(n.expression) && isPrinterAlias(n.expression)) out.push({ call: n, args: n.arguments })
      }
      if (ts.isFunctionDeclaration(n)) return out
      if ((ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && n.parent && ts.isVariableDeclaration(n.parent)) return out
      ts.forEachChild(n, (c) => { printCalls(c, out) })
      return out
    }

    const printerFns = new Set()

    function printText(pc, ctx) {
      if (pc.printer) {
        const parts = pc.call.arguments.map(a => textOf(a, ctx))
        if (!ctx.own) for (const f of fns.get(pc.printer) || []) parts.push(ownPrintText(f, ctx))
        return parts.join('\n')
      }
      return pc.args.map(a => textOf(a, ctx)).join(' ')
    }

    /**
     * The literal text a printer/terminator function prints ITSELF. Its parameters read as `<x>`:
     * the caller's arguments are already part of the message, and binding them here as well
     * printed every `refuse(head, …body)` message twice.
     */
    function ownPrintText(f, ctx) {
      if (ctx.stack.has(f) || !f.body || ctx.depth > 5) return ''
      const bind = new Map()
      ;(f.parameters || []).forEach((p) => { if (ts.isIdentifier(p.name)) bind.set(p.name.text, '<x>') })
      const inner = { ...ctx, bind, depth: ctx.depth + 1, stack: new Set([...ctx.stack, f]), refs: new Set() }
      const out = []
      for (const pc of printCalls(f.body)) out.push(printText(pc, inner))
      // A `never` function's text is what it throws, or what the terminator it calls is given.
      const v = (n) => {
        if (ts.isThrowStatement(n) && n.expression) out.push(textOf(n.expression, inner))
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && terminators.has(n.expression.text)) {
          out.push(n.arguments.map(a => textOf(a, inner)).join('\n'))
          for (const g of fns.get(n.expression.text) || []) out.push(ownPrintText(g, inner))
        }
        if (!isFn(n)) ts.forEachChild(n, v)
      }
      v(f.body)
      return out.join('\n')
    }

    // ── Terminators ─────────────────────────────────────────────────────────────────────────
    const directExits = []   // { node, fn } — fn: the innermost function the exit sits in
    const visitExits = (n) => {
      if (isProcessExit(n) && nonZero(n.arguments[0])) directExits.push({ node: n, fn: enclosingFn(n) })
      if (isExitCodeSet(n) && nonZero(n.right)) directExits.push({ node: n, fn: enclosingFn(n) })
      ts.forEachChild(n, visitExits)
    }
    visitExits(sf)

    const terminators = new Map()   // name → { relay: bool, kind: 'exit'|'never' }
    for (const [name, list] of fns) {
      for (const f of list) {
        const mine = directExits.filter(x => x.fn === f)
        const never = f.type && f.type.kind === K.NeverKeyword
        if (mine.length) terminators.set(name, { kind: 'exit', fn: f, exits: mine })
        else if (never) terminators.set(name, { kind: 'never', fn: f })
      }
    }
    for (const [name, list] of fns) {
      for (const f of list) {
        if (printCalls(f.body || f).some(pc => enclosingFn(pc.call) === f)) printerFns.add(name)
      }
    }
    for (const t of terminators.keys()) printerFns.delete(t)

    // Relay: the message its exit prints IS one of its parameters — `block(msg) { write(msg);
    // exit(2) }` — not a parameter interpolated into text of its own, which is a site that
    // happens to mention a runtime value (`write(\`re-run as: X=1 ${cmd}\`)`). For a `never`
    // function, what it throws or hands on carries a parameter.
    const directParam = (e, params) => {
      for (;;) {
        while (e && (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e))) e = e.expression
        if (e && ts.isCallExpression(e) && e.arguments.length === 1 && /^(chalk(\..*)?|String)$/.test(dotted(e.expression) || '')) { e = e.arguments[0]; continue }
        break
      }
      return !!e && ts.isIdentifier(e) && params.has(e.text)
    }
    for (const [, t] of terminators) {
      const params = paramNames(t.fn)
      if (t.kind === 'exit') {
        t.relay = t.exits.some(x => walkBackPrints(x.node).some(pc => pc.call.arguments.some(a => directParam(a, params))))
      } else {
        const ctx = { refs: new Set(), depth: 0, stack: new Set(), own: false }
        const v = (n) => {
          if (ts.isThrowStatement(n) || (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && terminators.has(n.expression.text))) noteRefs(n, ctx)
          if (!isFn(n)) ts.forEachChild(n, v)
        }
        if (t.fn.body) v(t.fn.body)
        t.relay = [...ctx.refs].some(r => params.has(r))
      }
    }

    // ── Walking back from a site ────────────────────────────────────────────────────────────
    // A statement that leaves the path — an exit, a return, a throw, a terminator call, or a
    // continue/break that is not inside a loop of its own — printed for ANOTHER outcome.
    function isStop(st) {
      let stop = false
      const v = (n, ownLoop) => {
        if (stop) return
        if (isProcessExit(n) || isExitCodeSet(n) || ts.isReturnStatement(n) || ts.isThrowStatement(n)) { stop = true; return }
        if (!ownLoop && (ts.isContinueStatement(n) || ts.isBreakStatement(n))) { stop = true; return }
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && terminators.has(n.expression.text)) { stop = true; return }
        const loop = ownLoop || ts.isIterationStatement(n, false) || ts.isSwitchStatement(n)
        if (!isFn(n)) ts.forEachChild(n, (c) => v(c, loop))
      }
      v(st, false)
      return stop
    }
    function listOf(p) {
      return (ts.isBlock(p) || ts.isSourceFile(p) || ts.isModuleBlock(p) || ts.isCaseClause(p) || ts.isDefaultClause(p)) ? p.statements : null
    }

    /** Print calls before `node`: up to 12 statements back, out through enclosing blocks. */
    function walkBackPrints(node) {
      const found = []
      let budget = 12
      let cur = node
      const fn = enclosingFn(node)
      // Climb from the site to the statement that sits in a list (a block, the file, a case),
      // read back through that list, then climb out of the block and repeat — never past the
      // function the site is in.
      while (cur && cur.parent && budget > 0) {
        const list = listOf(cur.parent)
        if (!list) {
          if (cur.parent === fn || ts.isSourceFile(cur.parent)) break
          cur = cur.parent
          continue
        }
        const i = list.indexOf(cur)
        for (let k = i - 1; k >= 0 && budget > 0; k--, budget--) {
          if (isStop(list[k])) return found
          found.unshift(...printCalls(list[k]))
        }
        if (cur.parent === (fn && fn.body) || ts.isSourceFile(cur.parent)) break
        cur = cur.parent
      }
      return found
    }

    // ── Markers ─────────────────────────────────────────────────────────────────────────────
    // Comments are read from the parsed tree's trivia — the leading and trailing comment ranges
    // of every token — so a "refusal:by-design" inside a string or a template is never a marker.
    const markers = []
    const seen = new Set()
    const takeComments = (ranges) => {
      for (const r of ranges || []) {
        if (seen.has(r.pos)) continue
        seen.add(r.pos)
        const raw = text.slice(r.pos, r.end)
        if (!raw.includes(MARKER_HINT)) continue
        const body = raw.replace(/^\/\/\s*/, '').replace(/^\/\*+\s*/, '').replace(/\s*\*+\/$/, '').trim()
        const line = lineOf(r.end)
        const m = MARKER_RE.exec(body)
        markers.push(m ? { line, shape: m[1], reason: m[2].trim(), raw: body } : { line, malformed: true, raw: body })
      }
    }
    const visitTrivia = (n) => {
      takeComments(ts.getLeadingCommentRanges(text, n.getFullStart()))
      takeComments(ts.getTrailingCommentRanges(text, n.getEnd()))
      for (const c of n.getChildren(sf)) visitTrivia(c)
    }
    visitTrivia(sf)

    // ── Sites ───────────────────────────────────────────────────────────────────────────────
    const sites = []
    const problems = []
    const relayOf = (fn) => { const name = fn && fnName(fn); const t = name && terminators.get(name); return t && t.fn === fn && t.relay ? t : null }

    // A terminator call INSIDE a relay, carrying the relay's own parameters, is the relay's
    // mechanism (`bad = (why): never => refuse(…why…)`): its callers are the sites.
    const insideRelayUsingParams = (n) => {
      const f = enclosingFn(n)
      if (!relayOf(f)) return false
      const ctx = { refs: new Set(), depth: 0, stack: new Set(), own: false }
      noteRefs(n, ctx)
      const params = paramNames(f)
      return [...ctx.refs].some(r => params.has(r))
    }

    for (const x of directExits) {
      if (relayOf(x.fn) && terminators.get(fnName(x.fn)).kind === 'exit') continue   // the relay's own exit: its callers are the sites
      sites.push({ node: x.node, shape: isProcessExit(x.node) ? 'process.exit' : 'process.exitCode', fn: x.fn })
    }
    const visitCalls = (n) => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        const t = terminators.get(n.expression.text)
        if (t && (t.relay || t.kind === 'never') && !(insideRelayUsingParams(n))) {
          sites.push({ node: n, shape: `${n.expression.text}()`, callee: t })
        }
      }
      ts.forEachChild(n, visitCalls)
    }
    visitCalls(sf)

    const out = []
    for (const s of sites) {
      const line = lineOf(s.node.getStart(sf))
      const ctx = { refs: new Set(), depth: 0, stack: new Set(), own: false }
      const own = { refs: new Set(), depth: 0, stack: new Set(), own: true }
      const parts = []
      const ownParts = []
      for (const pc of walkBackPrints(s.node)) { parts.push(printText(pc, ctx)); ownParts.push(printText(pc, own)) }
      if (s.callee) {
        parts.push(s.node.arguments.map(a => textOf(a, ctx)).join('\n'))
        ownParts.push(s.node.arguments.map(a => textOf(a, own)).join('\n'))
        parts.push(ownPrintText(s.callee.fn, ctx))
      }
      const raw = parts.filter(Boolean).join('\n')
      const ownRaw = ownParts.filter(Boolean).join('\n')
      const message = normalize(raw)
      const literal = raw.replace(/<x>/g, '').trim().length > 0

      // Propagation: in a catch, the whole message is the caught error.
      let inCatch = null
      for (let p = s.node.parent; p && p !== s.fn && !isFn(p); p = p.parent) if (ts.isCatchClause(p)) { inCatch = p; break }
      const catchVar = inCatch && inCatch.variableDeclaration && ts.isIdentifier(inCatch.variableDeclaration.name)
        ? inCatch.variableDeclaration.name.text : null
      const marker = markers.find(m => m.line === line || m.line === line - 1)
      if (marker) marker.used = true

      const rec = { file: rel, line, shape: s.shape, message, raw }
      if (!literal && catchVar && ctx.refs.has(catchVar)) { rec.kind = 'propagation'; out.push(rec); continue }

      const how = classifyText(raw, envReads)
      if (marker) {
        if (marker.malformed) {
          problems.push(`${rel}:${marker.line} malformed refusal:by-design marker ("${marker.raw}") — the grammar is \`refusal:by-design <shape>: <reason>\``)
        } else if (!SHAPES[marker.shape]) {
          problems.push(`${rel}:${marker.line} refusal:by-design shape "${marker.shape}" is not in the closed vocabulary: ${Object.keys(SHAPES).join(', ')}`)
        } else if (marker.reason.length < 15) {
          problems.push(`${rel}:${marker.line} refusal:by-design reason is ${marker.reason.length} chars — say why no command can exist here (15+ chars)`)
        } else {
          const ownHow = classifyText(ownRaw, envReads)
          if (ownHow && ownHow.kind === 'in_band') {
            problems.push(`${rel}:${marker.line} contradictory refusal:by-design marker — the site's own text already names a continuation (${ownHow.how}); a marker claims none can exist`)
          }
        }
      }
      if (how) { rec.kind = how.kind; rec.how = how.how }
      else if (marker && !marker.malformed && SHAPES[marker.shape] && marker.reason.length >= 15) { rec.kind = 'by_design'; rec.how = marker.shape }
      else rec.kind = 'out_of_band'
      out.push(rec)
    }
    for (const m of markers) {
      if (!m.used) problems.push(`${rel}:${m.line} orphaned refusal:by-design marker — no refusal site on its line or the next one`)
    }
    return { sites: out, problems }
  }

  function classifyText(raw, envReads) {
    if (!raw) return null
    for (const m of S.mentionsIn(raw)) {
      const toks = m.tokens.map(t => t.w)
      const verb = toks[0]
      if (!verb || verb.startsWith('-') || verb.startsWith('<')) continue
      const top = surface.node([])
      if (!top || !top.subs.has(verb)) continue
      const vn = surface.node([verb])
      if (!vn) continue
      if (vn.subs.size === 0) return { kind: 'in_band', how: `sisaas ${verb}` }
      const sub = (toks[1] || '').split('|')[0]
      if (vn.subs.has(sub)) return { kind: 'in_band', how: `sisaas ${verb} ${sub}` }
    }
    if (TOOLS.test(raw)) return { kind: 'in_band', how: 'tool: ' + TOOLS.exec(raw)[0] }
    for (const m of raw.matchAll(ENV_NAMED)) {
      if (envReads.has(m[1])) return { kind: 'in_band', how: `env escape ${m[1]} (read by this file)` }
    }
    if (PROGRAM_BACKTICK.test(raw)) return { kind: 'in_band', how: 'command ' + PROGRAM_BACKTICK.exec(raw)[0] }
    if (PROGRAM_LINE.test(raw)) return { kind: 'in_band', how: 'command line: ' + PROGRAM_LINE.exec(raw)[0].trim() }
    if (HUMAN.test(raw)) return { kind: 'human', how: HUMAN.exec(raw)[0] }
    return null
  }

  return { analyzeFile, classifyText }
}

function normalize(raw) {
  const t = raw.replace(/\s+/g, ' ').trim()
  return t || '<silent>'
}

// ═══ Self-test ══════════════════════════════════════════════════════════════════════════════
//
// Each fixture is a small source file whose sites must classify exactly as listed — or the
// ratchet cannot fail, and its pass is a green line about nothing.
const FIXTURE_CASES = [
  { file: 'out-of-band-hook.js', sites: ['out_of_band'], problems: [] },
  { file: 'nonexistent-command.ts', sites: ['out_of_band'], problems: [] },
  { file: 'malformed-marker.js', sites: ['out_of_band'], problems: ['malformed'] },
  { file: 'contradictory-marker.js', sites: ['in_band'], problems: ['contradictory'] },
  { file: 'by-design.js', sites: ['by_design'], problems: [] },
  { file: 'in-band.ts', sites: ['in_band', 'in_band'], problems: [] },
  { file: 'human.js', sites: ['human'], problems: [] },
  { file: 'env-escape.js', sites: ['in_band', 'out_of_band'], problems: [] },
  { file: 'relay.js', sites: ['out_of_band', 'in_band'], problems: [] },
  { file: 'silent.js', sites: ['out_of_band'], problems: [], silent: true },
  { file: 'propagation.ts', sites: ['propagation', 'out_of_band', 'in_band'], problems: [] },
  { file: 'bad-markers.js', sites: ['out_of_band', 'out_of_band'], problems: ['not in the closed vocabulary', 'chars', 'orphaned'] },
]

function selfTest(analyzer) {
  const bad = []
  for (const c of FIXTURE_CASES) {
    const p = path.join(FIXTURES, c.file)
    if (!fs.existsSync(p)) { bad.push(`${c.file}: fixture missing`); continue }
    const r = analyzer.analyzeFile(`scripts/fixtures/refusals/${c.file}`, fs.readFileSync(p, 'utf8'))
    const kinds = r.sites.sort((a, b) => a.line - b.line).map(s => s.kind)
    if (JSON.stringify(kinds) !== JSON.stringify(c.sites)) {
      bad.push(`${c.file}: sites ${JSON.stringify(kinds)}, expected ${JSON.stringify(c.sites)}` +
        r.sites.map(s => `\n        ${s.line} ${s.kind} ${s.how || ''} «${s.message.slice(0, 90)}»`).join(''))
    }
    for (const want of c.problems) {
      if (!r.problems.some(pr => pr.includes(want))) bad.push(`${c.file}: expected a "${want}" problem, got ${JSON.stringify(r.problems)}`)
    }
    if (r.problems.length !== c.problems.length) bad.push(`${c.file}: ${r.problems.length} problem(s), expected ${c.problems.length}: ${JSON.stringify(r.problems)}`)
    if (c.silent && !r.sites.some(s => s.message === '<silent>')) bad.push(`${c.file}: the silent site was not recorded as <silent>`)
  }
  return bad
}

// ═══ Run ════════════════════════════════════════════════════════════════════════════════════

const ts = S.loadTypeScript()
if (!ts) {
  console.error('✗ typescript not found under cli/node_modules — run `npm ci` in cli/ first')
  process.exit(1)
}
{
  const p = S.distProblem()
  if (p) { for (const l of p) console.error(l); process.exit(1) }
}
const surface = S.createSurface()
const analyzer = makeAnalyzer(ts, surface)

const selfBad = selfTest(analyzer)
console.log('SiSaaS — refusal ratchet (every refusal names a way out, or says why none can exist)')
console.log('─'.repeat(78))
if (selfBad.length) {
  console.error('✗ SELF-TEST FAILED — the ratchet cannot fail, so its pass would mean nothing:')
  for (const b of selfBad) console.error(`    ${b}`)
  surface.cleanup()
  process.exit(1)
}
console.log(`  self-test: ${FIXTURE_CASES.length} fixture file(s) under scripts/fixtures/refusals/ classified as expected`)
if (SELF_TEST_ONLY) { surface.cleanup(); process.exit(0) }

const all = []
const problems = []
for (const rel of S.productionSources()) {
  const r = analyzer.analyzeFile(rel, fs.readFileSync(path.join(ROOT, rel), 'utf8'))
  all.push(...r.sites)
  problems.push(...r.problems)
}
surface.cleanup()

const count = (k) => all.filter(s => s.kind === k).length
const kinds = ['in_band', 'human', 'by_design', 'out_of_band', 'propagation']
console.log(`  ${all.length} refusal site(s): ` + kinds.map(k => `${count(k)} ${k.split('_').join('-')}`).join(' · '))

// `--list`: every site, how it was judged and on what text — the answer to "why is this one
// out-of-band?" without reading the walker.
if (process.argv.includes('--list')) {
  for (const s of all) {
    console.log(`\n  ${s.file}:${s.line}  ${s.kind}${s.how ? `  (${s.how})` : ''}  [${s.shape}]`)
    console.log(`      «${s.message.slice(0, 300)}${s.message.length > 300 ? '…' : ''}»`)
  }
}

let failed = false
if (problems.length) {
  failed = true
  console.error(`\n✗ ${problems.length} marker problem(s) — never baselinable:`)
  for (const p of problems) console.error(`    ${p}`)
}
if (all.length < MIN_SITES) {
  failed = true
  console.error(`\n✗ only ${all.length} site(s) found; the walk found 205 when written and the floor is ${MIN_SITES}.`)
  console.error('  The walk is broken, not clean.')
}

const keyOf = (s) => `${s.file}\t${s.message}`
const byteSort = (a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'))
const current = all.filter(s => s.kind === 'out_of_band')
const currentKeys = current.map(keyOf).sort(byteSort)

if (UPDATE) {
  if (problems.length) { console.error('\n  Baseline NOT written: fix the marker problems first.'); process.exit(1) }
  fs.writeFileSync(BASELINE, currentKeys.join('\n') + (currentKeys.length ? '\n' : ''))
  console.log(`\n  baseline written: ${currentKeys.length} entr(y/ies) → scripts/refusals-baseline.txt`)
  if (currentKeys.length > BASELINE_CEILING) console.log(`  ⚠ ${currentKeys.length} > BASELINE_CEILING ${BASELINE_CEILING} — the next normal run fails until the ceiling is ${currentKeys.length} or the count is down.`)
  process.exit(failed ? 1 : 0)
}

if (!fs.existsSync(BASELINE)) {
  console.error('\n✗ scripts/refusals-baseline.txt is missing — create it: SISAAS_REFUSALS_UPDATE=1 node scripts/check-refusals.js')
  process.exit(1)
}
const baseline = fs.readFileSync(BASELINE, 'utf8').split('\n').map(l => l.replace(/\r$/, '')).filter(Boolean)
const tally = (keys) => keys.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map())
const have = tally(currentKeys)
const frozen = tally(baseline)

const perFile = new Map()
for (const k of baseline) { const f = k.split('\t')[0]; perFile.set(f, (perFile.get(f) || 0) + 1) }
console.log(`  baseline: ${baseline.length} frozen out-of-band site(s) (ceiling ${BASELINE_CEILING}) in ${perFile.size} file(s)`)

if (baseline.length > BASELINE_CEILING) {
  failed = true
  console.error(`\n✗ the baseline holds ${baseline.length} entries; BASELINE_CEILING is ${BASELINE_CEILING}.`)
  console.error('  The baseline only shrinks; lower the ceiling when you remove entries. Raising it is not one of the exits.')
}

const fresh = []
for (const [k, n] of have) {
  const extra = n - (frozen.get(k) || 0)
  if (extra > 0) fresh.push(...current.filter(s => keyOf(s) === k).slice(-extra))
}
if (fresh.length) {
  failed = true
  console.error(`\n✗ ${fresh.length} NEW refusal(s) name no way out:\n`)
  for (const s of fresh) {
    console.error(`  ${s.file}:${s.line}  (${s.shape})`)
    console.error(`      «${s.message.slice(0, 220)}${s.message.length > 220 ? '…' : ''}»`)
  }
  console.error('\n  Name the runnable continuation in the message: a `sisaas …` command that exists, the Write or')
  console.error('  Edit tool, an env escape this hook reads, a `git`/`npm`/`node` command, or the human action.')
  console.error('  If no command can honestly exist there, mark the site (the line above it):')
  console.error('    // refusal:by-design <operator-knowledge|world-action|human-authority>: <why no command can exist>')
}
const stale = []
for (const [k, n] of frozen) {
  const gone = n - (have.get(k) || 0)
  if (gone > 0) for (let i = 0; i < gone; i++) stale.push(k)
}
if (stale.length) {
  failed = true
  const analyzedKeys = new Set(all.map(keyOf))
  console.error(`\n✗ ${stale.length} STALE baseline entr(y/ies) — frozen, and matching no out-of-band site:\n`)
  for (const k of stale) {
    const [f, msg] = k.split('\t')
    const why = analyzedKeys.has(k) ? 'now names a way out or is marked — good: delete the line' : 'fixed, reworded or moved — delete the line (and if it MOVED into a shape this walk cannot see, put it back)'
    console.error(`  ${f}\n      «${(msg || '').slice(0, 160)}»\n      ${why}`)
  }
  console.error('\n  Regenerate: SISAAS_REFUSALS_UPDATE=1 node scripts/check-refusals.js — then lower BASELINE_CEILING to the new count.')
}

if (failed) process.exit(1)
console.log('\n✓ every refusal names a way out, is by design, is propagation, or is frozen — and the frozen set did not grow.')
