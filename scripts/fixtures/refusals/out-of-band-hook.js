#!/usr/bin/env node
// Fixture for check-refusals.js — a hook refusal that names no way out. Never executed.
'use strict';
let raw = '';
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('end', () => {
  if (raw.includes('danger')) {
    process.stderr.write('\n⛔  BLOCKED — this looked dangerous, so it was refused.\n');
    process.exit(2);
  }
  process.exit(0);
});
