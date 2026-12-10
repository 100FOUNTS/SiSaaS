#!/usr/bin/env node
// PostToolUse sub-hook (runs inside post-write-dispatch) — NUL byte detector
//
// Why this exists (2026-08-28, the dogfood project, INTAKE-01). A `\u0000` escape typed into an
// Edit/Write tool parameter is JSON-decoded on the way in, so what reaches the file is a
// LITERAL NUL byte. The file still compiles, the diff looks normal, and `grep` quietly
// reclassifies the file as binary — "Binary file … matches", no line, no context.
//
// It happened twice in one story. The implementer caught the first one in source code with a
// byte scan and fixed it (`String.fromCharCode(0)` at runtime). The second one it did not
// catch: it wrote the incident up in `.sisaas/progress/current.md` and embedded a real NUL
// inside the very sentence describing the bug, then reported the problem as fixed. The
// reviewer found it at offset 88288 of the committed file. Nobody finds this by reading —
// which is precisely the class of defect a deterministic check is for.
//
// Runs after the write, reports through the dispatcher's `feedback` channel, so the agent is
// told on its next turn and can fix it before committing. No extra process: the dispatcher
// already runs in one Node process for all PostToolUse sub-hooks.
//
// Binary formats are skipped by extension — a NUL in a PNG is a pixel, not a defect.
//
// The same class, one character wider (2026-10-04). Twice in one sprint an agent typed a BOM escape
// into a regex and the Edit/Write tool decoded it into a LITERAL, invisible U+FEFF in the source —
// in wave 1, and in `cli/src/commands/keys.ts` in wave 2a — and both were noticed by luck. The first
// repository scan then found three more, already committed, of the same shape. Measured the same
// day by writing each form once through the tool: only the four-hex-digit escape is decoded; the
// braced form, `String.fromCharCode(…)` and a doubled backslash reach the file as typed. So the
// detector also reports, in any written text file: U+FEFF anywhere but offset 0, the zero-width
// characters (U+200B/C/D, U+2060), the bidi controls (U+202A–202E, U+2066–2069 — the "trojan
// source" class, where what a reviewer reads is not what the compiler runs), and U+00A0 in a code
// file (markdown prose may carry one). Each is named by file:line:column and code point, with the
// spellings that survive. This file compares CODE POINTS throughout: an escape typed into it would
// be the very defect it detects.

'use strict';
const { isSkipped, findGuardProject } = require('./lib/guard-mode.js');

const fs = require('fs');
const path = require('path');

const BINARY_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.webp', '.avif', '.bmp',
  '.pdf', '.zip', '.gz', '.tar', '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.mp3', '.mp4', '.mov', '.wav', '.webm', '.node', '.wasm', '.exe', '.dll',
]);

/** Byte offsets of every NUL in the buffer, capped — one is already the whole message. */
function nulOffsets(buf, cap = 5) {
  const out = [];
  let i = -1;
  while ((i = buf.indexOf(0, i + 1)) >= 0) {
    out.push(i);
    if (out.length >= cap) break;
  }
  return out;
}

// A no-break space is prose in markdown and a hazard in code: whitespace to a reader, not to every
// parser (Python and shells reject it; in a string it changes the value).
const NBSP_CODE = /\.(ts|tsx|js|jsx|mts|mjs|cjs|cts|py|go|rs|java|cs|swift|kt|rb|php|vue|svelte|astro|dart|c|cpp|h|hpp|sh|ps1)$/i;

const NAMES = {
  0xFEFF: 'ZERO WIDTH NO-BREAK SPACE (a BOM past the start of the file)',
  0x200B: 'ZERO WIDTH SPACE', 0x200C: 'ZERO WIDTH NON-JOINER', 0x200D: 'ZERO WIDTH JOINER', 0x2060: 'WORD JOINER',
  0x202A: 'LEFT-TO-RIGHT EMBEDDING', 0x202B: 'RIGHT-TO-LEFT EMBEDDING', 0x202C: 'POP DIRECTIONAL FORMATTING',
  0x202D: 'LEFT-TO-RIGHT OVERRIDE', 0x202E: 'RIGHT-TO-LEFT OVERRIDE',
  0x2066: 'LEFT-TO-RIGHT ISOLATE', 0x2067: 'RIGHT-TO-LEFT ISOLATE', 0x2068: 'FIRST STRONG ISOLATE',
  0x2069: 'POP DIRECTIONAL ISOLATE', 0x00A0: 'NO-BREAK SPACE',
};

/**
 * The invisible characters in `text`, as `{ line, col, cp, code, name }` (1-based, capped). `name`
 * is the file's name — it decides the no-break-space rule. scripts/check-nul-bytes.js runs the
 * repository scan through this same function, so write-time feedback and the repo check cannot drift.
 */
function invisibleIn(text, name, cap = 50) {
  const out = [];
  const nbsp = NBSP_CODE.test(String(name || ''));
  let line = 1;
  let col = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 10) { line++; col = 0; continue; }
    col++;
    const hit = (c === 0xFEFF && i > 0) || c === 0x200B || c === 0x200C || c === 0x200D || c === 0x2060
      || (c >= 0x202A && c <= 0x202E) || (c >= 0x2066 && c <= 0x2069) || (c === 0xA0 && nbsp);
    if (!hit) continue;
    out.push({ line, col, cp: c, code: 'U+' + c.toString(16).toUpperCase().padStart(4, '0'), name: NAMES[c] });
    if (out.length >= cap) break;
  }
  return out;
}

function invisibleFeedback(rel, hits) {
  const BS = String.fromCharCode(92);       // a backslash, built: see the header
  const hex = hits[0].code.slice(2);
  const nbsp = hits.some(h => h.cp === 0xA0);
  return `Invisible character${hits.length > 1 ? 's' : ''} written to ${rel}:\n` +
    hits.slice(0, 5).map(h => `  ${rel}:${h.line}:${h.col}  ${h.code} ${h.name}`).join('\n') +
    (hits.length > 5 ? `\n  … and ${hits.length - 5} more` : '') + '\n' +
    `An escape typed into an Edit/Write parameter as ${BS}u${hex} is JSON-decoded into the character ` +
    'itself before it reaches the file (measured 2026-10-04: the four-hex-digit form is decoded; the ' +
    'braced form, String.fromCharCode and a doubled backslash arrive as typed). Nobody sees it in a diff, ' +
    'and it changes what the code means: a regex matching a character nobody can see, an identifier that ' +
    'is not the one it looks like, a bidi control reordering what a reviewer reads (trojan source).\n' +
    `Fix it now, before any commit: compare code points (c === 0x${hex}), build it at runtime ` +
    `(String.fromCharCode(0x${hex})), or write the braced escape — '${BS}u{${hex}}' in a string, ` +
    `/${BS}u{${hex}}/u in a regex (the \`u\` flag is required: without it that regex matches the text ` +
    `"u{${hex}}").${nbsp ? ' In markup, a no-break space is &nbsp;.' : ''} Then re-scan: node -e "const s=require('fs')` +
    `.readFileSync('${rel}','utf8');let b=0;for(let i=0;i<s.length;i++){const k=s.charCodeAt(i);if((k===0xFEFF&&i)` +
    `||(k>=0x200B&&k<=0x200D)||k===0x2060||(k>=0x202A&&k<=0x202E)||(k>=0x2066&&k<=0x2069)${nbsp ? '||k===0xA0' : ''})b=1}process.exit(b)"`;
}

function run(event) {
  const tool = event.tool_name || event.tool || '';
  if (!/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(tool)) return;

  const input = event.tool_input || event.input || {};
  const file = input.file_path || input.notebook_path;
  if (!file || typeof file !== 'string') return;
  const cwd = event.cwd || process.cwd();
  const root = findGuardProject(path.dirname(path.resolve(cwd, file))) || findGuardProject(cwd);
  if (isSkipped('check-nul-bytes', root)) return;
  if (BINARY_EXT.has(path.extname(file).toLowerCase())) return;

  let buf;
  try { buf = fs.readFileSync(file); } catch { return; }
  const offsets = nulOffsets(buf);
  const hits = invisibleIn(buf.toString('utf8'), file);
  if (!offsets.length && !hits.length) return;

  const rel = path.relative(process.cwd(), file).replace(/\\/g, '/') || file;
  const parts = [];
  if (offsets.length) {
    parts.push(
      `NUL byte written to ${rel} at offset ${offsets.join(', ')}.\n` +
      'A `\\u0000` escape in a tool parameter is JSON-decoded into a real NUL byte before it ' +
      'reaches the file. The file still compiles and the diff looks fine, but grep now treats ' +
      'it as binary ("Binary file … matches") and the byte ships.\n' +
      'Fix it now, before any commit: write the escape as text (backslash, u, four zeros) when ' +
      'you mean to describe it, or build the byte at runtime with String.fromCharCode(0) when ' +
      'you mean to use it. Then re-scan: node -e "process.exit(require(\'fs\').readFileSync(' +
      `'${rel}').includes(0) ? 1 : 0)"`);
  }
  if (hits.length) parts.push(invisibleFeedback(rel, hits));
  return { feedback: parts.join('\n\n') };
}

module.exports = { run, invisibleIn };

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
