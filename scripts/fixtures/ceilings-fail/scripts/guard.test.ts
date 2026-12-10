// A fixture for check-ceilings.js. Every line below is deliberate; the check must reject this
// directory, and it must reject it for THREE different reasons, not one.

// CEILING(tool-cannot-see): what GitHub does with a quoted scalar needs a real workflow run.
// ↑ LEGITIMATE. Must stay green, or the check would be refusing everything and its red would
//   prove nothing.

// CEILING(blocked-by:INF-02): the file belongs to a story that is still in flight.
// ↑ LEGITIMATE TODAY. The blocking story is in_progress, so the reason still holds.

// CEILING(blocked-by:INF-01): waiting for a story that was sealed a while ago.
// ↑ EXPIRED. INF-01 is done, so this reason evaporated and nobody noticed — the exact shape that
//   went unseen for hours on the field run until someone asked.

// CEILING(blocked-by:INF-99): waiting on a story id nobody ever created.
// ↑ BLOCKED ON NOTHING. A typo here is permanent and invisible without this rule.

// CEILING(needs-a-type-pass): closing this would mean resolving types, which is real work.
// ↑ NOT A CATEGORY. This is an estimate wearing the word "ceiling", and it is the whole reason
//   this check exists: a cost is a reason to schedule something, never a reason to stop.

// this file also mentions the ceiling of a room, in prose, and that must NOT be read as a marker.

export const FIXTURE = true;
