'use strict';
// Shared static inspection for shell guards.
// This is bounded static inspection, never script execution: 64 KiB per local file,
// at most 16 files per call, package scripts plus one referenced file, no file-to-file
// recursion. Dynamic generation, variables and deeper nesting remain unseen.
const fs = require('fs');
const path = require('path');

// Locate operators outside shell quotes/comments; prose mentioning <<EOF must not
// hide the executable lines following it.
function heredocs(line) {
  const tags = [];
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '\\' && quote !== "'") { i++; continue; }
    if (quote) { if (c === quote) quote = null; continue; }
    if (c === "'" || c === '"') { quote = c; continue; }
    if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) break;
    if (line.slice(i, i + 2) !== '<<' || line[i + 2] === '<') continue;
    const m = /^<<(-?)\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\2/.exec(line.slice(i));
    if (m) { tags.push(m); i += m[0].length - 1; }
  }
  return tags;
}

// Expandable heredoc text executes only substitutions, never its plain prose.
function substitutions(text) {
  const out = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') { i++; continue; }
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1);
      out.push(text.slice(i + 1, end < 0 ? text.length : end));
      i = end < 0 ? text.length : end;
    } else if (text.slice(i, i + 2) === '$(') {
      const start = i + 2;
      let depth = 1;
      let quote = null;
      let j = start;
      for (; j < text.length; j++) {
        const c = text[j];
        if (c === '\\' && quote !== "'") { j++; continue; }
        if (quote) { if (c === quote) quote = null; continue; }
        if (c === "'" || c === '"') { quote = c; continue; }
        if (c === '(') depth++;
        if (c === ')' && --depth === 0) break;
      }
      out.push(text.slice(start, j));
      i = j;
    }
  }
  return out;
}

// A heredoc is input data. Keep its consumer and any body that an interpreter runs
// or that carries shell substitution. Multiple documents and <<- tabs are supported.
function executableText(text, ps) {
  if (ps) return text;
  const lines = String(text).split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    out.push(line);
    const tags = heredocs(line);
    for (const m of tags) {
      const body = [];
      while (++i < lines.length && (m[1] ? lines[i].replace(/^\t*/, '') : lines[i]) !== m[3]) body.push(lines[i]);
      const runs = /(?:^|[\s|;&(])(?:bash|sh|zsh|dash|ksh|ash|node|deno|bun|python3?|ruby|perl|eval)\b/.test(line);
      if (runs) out.push(...body);
      else if (!m[2]) out.push(...substitutions(body.join('\n')));
      // Delimiters are syntax, not executable commands.
    }
  }
  return out.join('\n');
}

// Join comma-separated ArgumentList elements even when whitespace made separate
// tokens. Quotes have already been consumed by each hook's dialect tokenizer.
function argumentList(w, k, inline) {
  let value = inline || w[++k] || '';
  while ((value.endsWith(',') || (w[k + 1] || '').startsWith(',')) && k + 1 < w.length) value += w[++k];
  return { value, end: k };
}

function localScripts(commands, cwd, tokenize) {
  const found = [];
  let budget = 16;
  const read = file => {
    if (--budget < 0) return null;
    try {
      const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
      try {
        const stat = fs.fstatSync(fd);
        if (!stat.isFile() || stat.size > 65536) return null;
        const buf = Buffer.alloc(65537);
        const n = fs.readSync(fd, buf, 0, buf.length, 0);
        return n <= 65536 ? buf.subarray(0, n).toString('utf8') : null;
      } finally { fs.closeSync(fd); }
    } catch { return null; }
  };
  const verb = s => String(s || '').replace(/\\/g, '/').split('/').pop().replace(/\.(exe|cmd)$/, '').toLowerCase();
  const inspect = (cmds, base, packages) => {
    for (const entry of cmds) {
      const w = (entry.words || entry).slice();
      // Environment prefixes and transparent launchers do not turn an executed
      // file into data, nor let the source-write hatch waive a frozen path.
      while (w.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])
        || ['env', 'command', 'exec', 'nohup'].includes(verb(w[0])))) w.shift();
      if (!w.length) continue;
      const v = verb(w[0]);
      if (['cd', 'set-location', 'sl', 'chdir'].includes(v)) {
        const dir = w.slice(1).find(a => !a.startsWith('-'));
        if (dir) base = path.resolve(base, dir);
        continue;
      }
      if (packages && ['npm', 'pnpm', 'yarn'].includes(v)) {
        const args = w.slice(1);
        const name = args[0] === 'run' || args[0] === 'run-script' ? args[1] : v !== 'npm' ? args[0] : null;
        if (!name || name.startsWith('-')) continue;
        const raw = read(path.join(base, 'package.json'));
        try {
          const scripts = JSON.parse(raw).scripts;
          if (!scripts || !Object.hasOwn(scripts, name) || typeof scripts[name] !== 'string') continue;
          const text = scripts[name];
          found.push({ text, base, js: false });
          inspect(tokenize(executableText(text, false), false), base, false);
        } catch { /* absent or invalid package manifest */ }
        continue;
      }
      let file;
      let js = false;
      if (['bash', 'sh', 'zsh', 'dash', 'ksh', 'node', 'nodejs'].includes(v)) {
        if (w.slice(1).some(a => /^-(?:[a-z]*c[a-z]*|e|p)$|^--(?:eval|print)$/.test(a))) continue;
        file = w.slice(1).find(a => !a.startsWith('-'));
        js = v === 'node' || v === 'nodejs';
      } else if (/^\.{1,2}[\\/]/.test(w[0] || '')) { file = w[0]; js = /\.[cm]?js$/.test(file); }
      if (!file || /[$*?]/.test(file)) continue;
      const text = read(path.resolve(base, file));
      if (text !== null) found.push({ text, base, js });
    }
  };
  inspect(commands, cwd, true);
  return found;
}
// Split executable shell text into argv-like groups without treating quoted data as syntax.
function shellWords(text, ps) {
  const out = [];
  if (!text) return out;
  let words = [];
  let cur = null;
  const flush = () => { if (cur !== null) { words.push(cur); cur = null; } };
  const end = () => { flush(); if (words.length) out.push(words); words = []; };
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const c = text[i];
    if (c === "'") {
      const j = text.indexOf("'", i + 1);
      const e = j < 0 ? n : j;
      cur = (cur || '') + text.slice(i + 1, e);
      i = e;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let v = '';
      while (j < n && text[j] !== '"') {
        if (ps && text[j] === '`' && j + 1 < n) { v += text[j + 1]; j += 2; continue; }
        if (!ps && text[j] === '\\' && '"\\$`'.includes(text[j + 1] || '')) { v += text[j + 1]; j += 2; continue; }
        v += text[j];
        j++;
      }
      cur = (cur || '') + v;
      i = j;
      continue;
    }
    if (c === '#' && cur === null) { const j = text.indexOf('\n', i); i = (j < 0 ? n : j) - 1; continue; }
    if (c === '$' && text[i + 1] === '{') { const j = text.indexOf('}', i); const e = j < 0 ? n - 1 : j; cur = (cur || '') + text.slice(i, e + 1); i = e; continue; }
    if (ps && c === '`') {
      if (text[i + 1] === '\n' || (text[i + 1] === '\r' && text[i + 2] === '\n')) { flush(); i += text[i + 1] === '\r' ? 2 : 1; continue; }
      if (i + 1 < n) { cur = (cur || '') + text[i + 1]; i++; continue; }
    }
    if (!ps && c === '\\') {
      const d = text[i + 1];
      if (d === '\n' || (d === '\r' && text[i + 2] === '\n')) { flush(); i += d === '\r' ? 2 : 1; continue; }
      if (d !== undefined && ' \t"\';&|()<>'.includes(d)) { cur = (cur || '') + d; i++; continue; }
    }
    if (c === ' ' || c === '\t' || c === '\r') { flush(); continue; }
    if (c === '\n' || c === ';' || c === '|' || c === '&' || c === '(' || c === ')' || c === '{' || c === '}') { end(); continue; }
    cur = (cur || '') + c;
  }
  end();

  return out;
}

module.exports = { executableText, argumentList, localScripts, shellWords };
