// Fixture for check-refusals.js — a refusal with no message at all (the worst kind), next to a
// `process.exit(2)` that is only text inside a string and must not be a site. Never executed.
'use strict';
function check(state) {
  const note = 'process.exit(2) inside a string is not a site';
  if (!state) process.exit(1);
  return note;
}
module.exports = { check };
