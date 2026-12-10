// Fixture for check-refusals.js — a marker attempt that does not parse. Never executed.
'use strict';
function check(x) {
  if (!x) {
    console.error('stuck, and nothing says how to get out');
    // refusal:by-design somebody said this is fine
    process.exit(1);
  }
}
module.exports = { check };
