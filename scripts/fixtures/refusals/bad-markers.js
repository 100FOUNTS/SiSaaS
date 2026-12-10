// Fixture for check-refusals.js — three markers that must each be an error: an unknown shape, a
// reason too short to say anything, and a marker attached to no site. Never executed.
'use strict';
function a(x) {
  if (!x) {
    console.error('stuck one');
    // refusal:by-design because-reasons: trust me on this one, really
    process.exit(1);
  }
}

function b(x) {
  if (!x) {
    console.error('stuck two');
    // refusal:by-design world-action: too short
    process.exit(1);
  }
}

// refusal:by-design world-action: attached to nothing at all, which is an error
function c() { return 1; }

module.exports = { a, b, c };
