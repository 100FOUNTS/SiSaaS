// Fixture for check-refusals.js — a by-design marker on a site whose own text names a
// continuation: the two claims cannot both be true. Never executed.
'use strict';
function check(x) {
  if (!x) {
    console.error('blocked — run sisaas status to see why');
    // refusal:by-design human-authority: a maintainer must decide this, no command can exist
    process.exit(1);
  }
}
module.exports = { check };
