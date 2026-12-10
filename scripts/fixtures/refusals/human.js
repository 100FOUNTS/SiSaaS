// Fixture for check-refusals.js — the way out is an explicit human action. Never executed.
'use strict';
function guard(cmd) {
  if (/rm -rf/.test(cmd)) {
    process.stderr.write('If this is really needed, the founder must run it in their own terminal.\n');
    process.exit(2);
  }
}
module.exports = { guard };
