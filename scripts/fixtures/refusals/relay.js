// Fixture for check-refusals.js — a relay like check-heavy-command.js's `block(msg)`: each CALL
// is a site and carries the message; the relay's own exit is not counted twice. Never executed.
'use strict';
function block(msg) { process.stderr.write(msg); process.exit(2); }

function guard(a, b) {
  if (a) block('stuck — nothing here says how to get out\n');
  if (b) block('Too many runs. Run only your own file instead:\n   npx vitest run "path/to/your.test.ts"\n');
}
module.exports = { guard };
