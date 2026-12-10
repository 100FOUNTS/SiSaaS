// Fixture for check-refusals.js — an env escape counts only when THIS file reads the name it
// tells you to set. Never executed.
'use strict';
if (process.env.FIXTURE_ALLOW_THING === '1') process.exit(0);

function guard(cmd) {
  if (cmd.includes('x')) {
    process.stderr.write(`Blocked. If this is deliberate, re-run as:\n    FIXTURE_ALLOW_THING=1 ${cmd}\n`);
    process.exit(2);
  }
  if (cmd.includes('y')) {
    process.stderr.write(`Blocked. If this is deliberate, re-run as:\n    FIXTURE_NOBODY_READS=1 ${cmd}\n`);
    process.exit(2);
  }
}
module.exports = { guard };
