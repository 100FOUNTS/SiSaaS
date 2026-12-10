// Fixture for check-refusals.js — a valid by-design marker. Never executed.
'use strict';
function check(x) {
  if (!x) {
    console.error('The disk is full. Free some space, then retry.');
    // refusal:by-design world-action: the exit is freeing disk space, an act no command performs
    process.exit(1);
  }
}
module.exports = { check };
