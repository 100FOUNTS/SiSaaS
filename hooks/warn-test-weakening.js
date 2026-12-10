#!/usr/bin/env node
// PostToolUse sub-hook (runs inside post-write-dispatch) — a pre-existing test, weakened
//
// Why this exists (2026-10-04). An implementer whose change turns a test red has two ways back to
// green, and only one of them is a fix. Deleting an assertion, or adding `.skip(` / `.only(`, makes
// the suite pass with the defect still in it — and nothing about the green says which way it went.
// `sisaas review assess` (adopted from gentle-ai v4.0.0) lists every weakened pre-existing test in
// `tests_touched` and forces a review over it — but only after the commit, only when a review is
// due, and to the REVIEWER. The cheapest moment is the write itself, said to the agent that made
// it, while putting the test back is still one Edit away.
//
// Advisory, never a block: a spec can legitimately change the behaviour a test pins, and the write
// has already happened. What it removes is the silence. So it must be silent everywhere its own
// sentence would be false — a NEW test file was not "pre-existing", a strengthened test was not
// "weakened", and an advisory that fires where it lies is the one people learn to skip
// (check-marker-ids.js learned that the same day).
//
// "Pre-existing" = tracked at HEAD. One `git cat-file -p HEAD:./<name>` (argument array, run from
// the file's own directory, so a project nested inside a larger repository resolves correctly)
// both proves the file is tracked and returns the blob — a second `cat-file -e` would only cost
// another process.
//
// Silent on any error: no git, no HEAD, an unreadable file. A recorder must never break a write.

'use strict';
const { isSkipped } = require('./lib/guard-mode.js');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// ── The same vocabulary as cli/src/lib/risk.ts (isTestPath, ASSERTION, GHERKIN_THEN, SKIP) ──────
// Duplicated because a hook is a standalone script with no build step and cannot import the CLI.
// If you change one, change the other: the advisory and `review assess` must agree on what a test
// is and what weakening one means, or the reviewer and the implementer argue about two definitions.

const DOC_EXT = new Set(['.md', '.txt', '.rst', '.adoc']);
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);

function isTestPath(rel) {
  const p = rel.replace(/\\/g, '/');
  const b = path.posix.basename(p).toLowerCase();
  if (/\.(test|spec)\./.test(b)) return true;
  if (b.endsWith('_test.go') || /^test_.*\.py$/.test(b) || b.endsWith('_test.py') || b.endsWith('.feature')) return true;
  const ext = path.posix.extname(p).toLowerCase();
  if (DOC_EXT.has(ext) || IMAGE_EXT.has(ext)) return false;
  return p.split('/').slice(0, -1).map(s => s.toLowerCase()).some(s => s === '__tests__' || s === 'test' || s === 'tests');
}

const ASSERTION = new RegExp([
  /\bself\.assert\w*\s*\(/.source,
  /^[ \t]*assert[ \t]+(?!\()/.source,     // python bare `assert x == y`
  /\bassert[\w.]*\s*\(/.source,            // assert( assertEquals( assert.equal(
  /\bexpect\s*\(/.source,
  /\.should\b/.source,
  /\bt\.(?:Errorf?|Fatalf?)\s*\(/.source,
].join('|'), 'gm');
const GHERKIN_THEN = /^[ \t]*Then[ \t]/gm;

// risk.ts counts these as one SKIP pattern; split here only so the message can NAME what was added.
const SKIP_KINDS = [
  ['.skip', /\.skip\s*\(/g],
  ['.only', /\.only\s*\(/g],
  ['.todo', /\.todo\s*\(/g],
  ['.skipIf', /\.skipIf\s*\(/g],
  ['xit/xdescribe/xtest', /\bx(?:it|describe|test)\s*\(/g],
  ['@pytest.mark.skip', /@pytest\.mark\.skip/g],
  ['t.Skip', /\bt\.Skip(?:f|Now)?\s*\(/g],
  ['@Disabled', /@Disabled\b/g],
  ['@Ignore', /@Ignore\b/g],
];

/**
 * The test's text with its comments removed, before anything is counted (R1-08, 2026-10-05).
 * `// expect(2).toBe(2)` is the commonest way to turn a red test green, and the regex counted the
 * commented line as an assertion still — 2 → 2, silent. THE RULE, which cli/src/lib/risk.ts must
 * apply too (the other half of R1-08, its own round): drop `/* … *\/` blocks; drop every line whose
 * first non-blank character is `#` (a JS `#private` member at line start is never an assertion);
 * and cut every line at `//` unless a `:` precedes it (`http://` is a string, not a comment). The
 * same cut applies to the HEAD text and the new text, so a `//` inside a string counts the same on
 * both sides and cannot fake a weakening. Applied to assertions and skip markers alike: a
 * commented-out `.skip(` is not a skip.
 */
//
// R4-04 (2026-10-05): the regex version did not know about strings — `const sep = "//"` cut the
// rest of its line, and a `"/*"` … `"*/"` pair swallowed the assertions between them. It is now
// the string-aware lexer whose SOURCE OF TRUTH is cli/src/lib/risk.ts stripComments (that file
// documents every case); this is a line-for-line JS copy, because a hook has no build step. Change
// both or neither. Strings, template literals and regex literals are kept verbatim; only comments
// go; every uncertain case resolves toward NOT stripping; newlines are preserved.
const REGEX_AFTER = new Set('(,=:[!&|?{};+-*%<>~^'.split(''));
const REGEX_AFTER_WORD = /(?:^|[^\w$])(?:return|typeof|case|do|else|in|of|void|yield|await|delete|throw|new)$/;
function stripComments(text) {
  let out = '';
  let i = 0;
  let lineStart = true;
  let lastSig = '';
  const n = text.length;
  while (i < n) {
    const c = text[i];
    const d = text[i + 1];
    if (c === '\n') { out += c; i++; lineStart = true; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { out += c; i++; continue; }
    if (lineStart && c === '#') {
      while (i < n && text[i] !== '\n') i++;
      continue;
    }
    lineStart = false;
    if ((c === '"' || c === "'") && d === c && text[i + 2] === c) {
      const close = text.indexOf(c + c + c, i + 3);
      const end = close < 0 ? n : close + 3;
      out += text.slice(i, end); i = end; lastSig = c; continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < n && text[j] !== c && (c === '`' || text[j] !== '\n')) j += text[j] === '\\' ? 2 : 1;
      const end = j < n && text[j] === c ? j + 1 : Math.min(j, n);
      out += text.slice(i, end); i = end; lastSig = c; continue;
    }
    if (c === '/' && d === '*') {
      const close = text.indexOf('*/', i + 2);
      const end = close < 0 ? n : close + 2;
      out += ' ' + text.slice(i, end).replace(/[^\n]/g, ''); i = end; continue;
    }
    if (c === '/' && d === '/') {
      if (lastSig === ':' && out.endsWith(':')) { out += '//'; i += 2; continue; }
      while (i < n && text[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && (lastSig === '' || REGEX_AFTER.has(lastSig) || REGEX_AFTER_WORD.test(out.trimEnd()))) {
      let j = i + 1, inClass = false;
      while (j < n && text[j] !== '\n') {
        if (text[j] === '\\') { j += 2; continue; }
        if (text[j] === '[') inClass = true;
        else if (text[j] === ']') inClass = false;
        else if (text[j] === '/' && !inClass) break;
        j++;
      }
      if (j < n && text[j] === '/') { out += text.slice(i, j + 1); i = j + 1; lastSig = '/'; continue; }
    }
    out += c; i++; lastSig = c;
  }
  return out;
}

// R4-08 (2026-10-05): count-level rewrites. An assertion moved INTO a string
// (`"expect(x).toBe(3)"`) is still counted by ASSERTION, which does not lex strings — so blank
// every string's CONTENTS before counting: a real `expect(x).toBe('literal')` keeps its assertion,
// a hidden `"expect(…)"` loses it. An assertion disabled by `if (false)` / `if (0)` / `if False:`,
// or neutered by a trailing `|| true` / `or True` / `or 1`, counts as removed. Both the HEAD text
// and the new text go through this, so a `//` or `if (false)` already present cannot fake a change.
// cli/src/lib/risk.ts applies the same (Wave B).
const DISABLED_ASSERTION = new RegExp([
  String.raw`\bif\s*\(\s*(?:false|0)\s*\)\s*(?:\{[^}]*)?(?:expect\s*\(|\bassert)`,
  String.raw`^[ \t]*if\s+False\s*:`,
  String.raw`\bexpect\s*\([^;\n]*\|\|\s*(?:true|1)\b`,
  String.raw`^[ \t]*assert\b[^\n]*\b(?:or)\s+(?:True|1)\b`,
].join('|'), 'gm');
function blankStrings(text) {
  return text.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, (m) => m[0] + m[0]);   // quote + quote: empty string, assertion text gone
}

// A tautology asserts nothing about the code (A2, 2026-10-05): replacing `expect(add(1, 2)).toBe(3)`
// with `expect(true).toBe(true)` kept the count level and the advisory silent. An assertion whose
// SUBJECT is a constant — `expect(<literal>)…`, `assert True`, `assert(true)`, `assert.ok(true)`,
// `self.assertTrue(True)` — or that compares a literal with itself (`assert.equal(1, 1)`,
// `self.assertEqual(1, 1)`) counts as removed. THE RULE cli/src/lib/risk.ts must apply too (its own
// round, Wave B): count ASSERTION, then subtract TAUTOLOGY, both on the comment-stripped text.
const LIT = String.raw`(?:true|false|True|False|null|None|undefined|-?\d+(?:\.\d+)?|'[^'\n]*'|"[^"\n]*")`;
const TAUTOLOGY = new RegExp([
  String.raw`\bexpect\s*\(\s*` + LIT + String.raw`\s*\)`,
  String.raw`^[ \t]*assert[ \t]+` + LIT + String.raw`[ \t]*(?:,.*)?$`,
  String.raw`\b(?:self\.)?assert(?:True|False|IsTrue|IsFalse|\.ok|\.isTrue|\.isFalse|\.isOk)?\s*\(\s*` + LIT + String.raw`\s*[,)]`,
  String.raw`\b(?:self\.)?assert(?:\.(?:equal|strictEqual|deepEqual|deepStrictEqual)|Equals?)\s*\(\s*(` + LIT + String.raw`)\s*,\s*\1\s*[,)]`,
].join('|'), 'gm');

function countAssertions(text, rel) {
  const code = blankStrings(stripComments(text));
  const n = Math.max(0, (code.match(ASSERTION) || []).length
    - (code.match(TAUTOLOGY) || []).length
    - (code.match(DISABLED_ASSERTION) || []).length);
  return rel.toLowerCase().endsWith('.feature') ? n + (text.match(GHERKIN_THEN) || []).length : n;
}

// ── The project, resolved from the FILE (same walk as check-transition-gate.js) ────────────────

function isFixtureState(statePath) {
  try {
    return Object.prototype.hasOwnProperty.call(
      JSON.parse(fs.readFileSync(statePath, 'utf-8')), '_fixture');
  } catch { return false; }
}

function findProjectRoot(abs) {
  let dir = path.dirname(abs);
  for (let i = 0; i < 40 && dir; i++) {
    const v2 = path.join(dir, '.sisaas', 'state.json');
    const candidate = fs.existsSync(v2) ? v2 : path.join(dir, 'state.json');
    if (fs.existsSync(candidate) && !isFixtureState(candidate)) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/** The file's content at HEAD, or null when it is not tracked there (or there is no git, or no HEAD). */
function headText(abs) {
  try {
    return execFileSync('git', ['cat-file', '-p', `HEAD:./${path.basename(abs)}`], {
      cwd: path.dirname(abs), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000, maxBuffer: 32 * 1024 * 1024, windowsHide: true,
    });
  } catch { return null; }
}

// Adoption #12: historic objects and repo-local TMPDIR pass locally but disappear in
// shallow, clean generated-product CI. Reuse this advisory's test/comment vocabulary;
// inspect new tests too. This is a literal heuristic, not shell execution or data-flow analysis.
// Bash writes are not inspected: only Write/Edit/MultiEdit reach this content check.
function portabilityFeedback(text, rel, root) {
  const code = stripComments(text);
  const reasons = [];
  const sha = '[a-fA-F0-9]{40}(?![a-fA-F0-9])';
  const shellGit = new RegExp('\\bgit\\s+(?:show|checkout)\\s+[\\\'"]?' + sha);
  const argvGit = new RegExp('[\\\'"]git[\\\'"]\\s*,\\s*\\[\\s*[\\\'"](?:show|checkout)[\\\'"]\\s*,\\s*[\\\'"]' + sha);
  if (shellGit.test(code) || argvGit.test(code)) {
    reasons.push('a literal historic git commit may be absent in shallow clones; use the Edit tool to replace it with a checked-in fixture or create the required history in a temporary test repository');
  }
  // Assignments, object env entries, and shell env prefixes. Only recognizable local paths:
  // external absolute paths and os.tmpdir() stay quiet; dynamic aliases are beyond this heuristic.
  const assignments = /\bTMPDIR\s*['"]?\s*[:=]\s*([^\n;]+)/g;
  for (const match of code.matchAll(assignments)) {
    const value = match[1].trim();
    const literal = /^["'`]?([^"'`\s,)]+)/.exec(value);
    const target = literal && literal[1];
    const localLiteral = target && (target.startsWith('./') || target === '.' || (/^["'`]/.test(value) && !path.isAbsolute(target) && !target.startsWith('$') && !target.startsWith('..')) ||
      (path.isAbsolute(target) && !path.relative(root, target).startsWith('..') &&
        !path.isAbsolute(path.relative(root, target))));
    if (localLiteral || /^(?:path\.(?:join|resolve)\s*\(\s*)?(?:process\.cwd\s*\(\s*\)|__dirname|\$\{?(?:PWD|cwd|repoRoot|root)\b)/.test(value)) {
      reasons.push('TMPDIR inside the repository depends on checkout layout and can break clean CI; use the Edit tool to create a temporary directory under os.tmpdir() (or the platform temporary directory) instead');
      break;
    }
  }
  return reasons.length ? { feedback: `Test portability advisory: ${rel}: ${reasons.join('; ')}. Advisory only; exit 0.` } : undefined;
}

function run(event) {
  try {
    const tool = event.tool_name || event.tool || '';
    if (!/^(Write|Edit|MultiEdit)$/.test(tool)) return;
    const input = event.tool_input || event.input || {};
    const file = input.file_path;
    if (!file || typeof file !== 'string') return;

    const abs = path.resolve(typeof event.cwd === 'string' && event.cwd ? event.cwd : process.cwd(), file);
    const root = findProjectRoot(abs);
    if (isSkipped('warn-test-weakening', root)) return;
    if (!root) return;                                   // not a SiSaaS project
    const rel = path.relative(root, abs).replace(/\\/g, '/');
    if (rel.startsWith('..') || !isTestPath(rel)) return;
    if (!fs.existsSync(abs)) return;

    const after = fs.readFileSync(abs, 'utf8');
    const portable = portabilityFeedback(after, rel, root);
    const before = headText(abs);
    if (before === null) return portable;                         // a new test file is not a pre-existing one
    const aBefore = countAssertions(before, rel);
    const aAfter = countAssertions(after, rel);
    const added = [];
    for (const [label, re] of SKIP_KINDS) {
      const d = (stripComments(after).match(re) || []).length - (stripComments(before).match(re) || []).length;
      if (d > 0) added.push(d === 1 ? `+ ${label}` : `+ ${d} × ${label}`);
    }
    if (aAfter >= aBefore && added.length === 0) return portable;   // unchanged or strengthened

    const detail = [aAfter < aBefore ? `assertions ${aBefore} → ${aAfter}` : null, ...added].filter(Boolean).join(', ');
    return {
      feedback: (portable ? portable.feedback + '\n' : '') +
        `You weakened a pre-existing test: ${rel} (${detail}). If it went red under your change, the ` +
        'test may be right and your premise wrong: restore it with the Edit tool ' +
        `(\`git diff -- ${rel}\` shows what you changed) and report the failure to the leader. If the ` +
        'spec deliberately changed the behaviour it pins, say so in your report — `sisaas review ' +
        'assess` lists every weakened pre-existing test for the reviewer either way.',
    };
  } catch {
    return;                                              // a recorder never breaks a write
  }
}

module.exports = { run };

if (require.main === module) {
  let raw = '';
  process.stdin.on('data', c => { raw += c; });
  process.stdin.on('end', () => {
    let r;
    try { r = run(JSON.parse(raw)); } catch { process.exit(0); }
    if (r && r.feedback) process.stderr.write(r.feedback + '\n');
    process.exit(0);
  });
}
