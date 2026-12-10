#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const { isIPv4 } = require('node:net');
let recordBlock = () => {};
try { ({ recordBlock } = require('./lib/record-block.js')); } catch { /* Logging is optional. */ }

// Parse URL candidates as a unit so local-looking text in a public URL's path
// or hostname stays allowed. Also recognize bare hosts typed into an address bar
// or supplied as a literal in JavaScript. No DNS or JavaScript execution.
const TARGET = /(?:[a-z][a-z\d+.-]*:)?\/\/(?:[^\s"'\x60<>()[\]{},;]|\[[a-f\d:.]+\])+|(?:[a-z\d][a-z\d_.-]*|\[::1\])/gi;

function isLocal(host) {
  host = host.toLowerCase().replace(/\.$/, '');
  return host === 'localhost' || host.endsWith('.localhost') ||
    host === '[::1]' || host === '0.0.0.0' || (host.startsWith('127.') && isIPv4(host));
}

function targetsLocal(text) {
  for (const [candidate] of text.matchAll(TARGET)) {
    if (!candidate.includes('//')) {
      if (isLocal(candidate)) return true;
      continue;
    }
    try {
      const url = new URL(candidate.startsWith('//') ? 'http:' + candidate : candidate);
      if (isLocal(url.hostname)) return true;
    } catch { /* Not a URL. */ }
  }
  return false;
}

try {
  const event = JSON.parse(fs.readFileSync(0, 'utf8'));
  const pending = [event.tool_input];
  while (pending.length) {
    const value = pending.pop();
    if (typeof value === 'string' && targetsLocal(value)) {
      // Never print URLs or input values, which can carry signing tokens.
      process.stderr.write('Browser automation cannot target a local address. A human must open it in their browser and sign in the panel.\n');
      // No target: the URL can carry the panel's token.
      recordBlock({ hook: 'check-local-browser', tool: event.tool_name, reason: 'Browser automation cannot target a local address', target: '', cwd: event.cwd });
      process.exitCode = 2;
      break;
    }
    if (value && typeof value === 'object') {
      for (const child of Object.values(value)) pending.push(child);
    }
  }
} catch { /* Invalid hook input must not break the session. */ }
