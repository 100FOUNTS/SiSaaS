// NEGATIVE CONTROL for check-db-write-errors.js. Nothing here is a violation, and the check must
// not name this file.
//
// Every fixture in this directory proves its check can say NO. Until 2026-09-10 not one proved it
// does not say no to the innocent — and that is the half that failed in the wild. the field run's
// `a data-store module` writes through a parenthesised type assertion, destructures
// its error and throws four lines later, and the check reported it as a discarded write. The
// project's CI stayed red on a compliant line.
//
// A guard that names a compliant line is worse than one that misses a violation: it teaches its
// readers that its output needs triage, and the next real finding gets triaged away with it.
//
// `project-checks.js` declares this path as `mustNotName`, so the fixture run now asserts BOTH
// directions: the two real violations in `src/app/api/cron/occupations/route.ts` are reported, and
// nothing in this file is.

type Row = { id: string; value: number };

interface FakeClient {
  from: (t: string) => {
    upsert: (row: unknown, opts: { onConflict: string }) => Promise<{ error: unknown }>;
    update: (patch: unknown) => { eq: (c: string, v: string) => Promise<{ error: unknown }> };
  };
}

/**
 * The exact shape that produced the false positive: the receiver is a parenthesised assertion
 * whose type literal contains semicolons at brace depth 2, so no character-count lookbehind and no
 * "is there a semicolon" rule can find the statement boundary. Only a depth-aware scan can.
 */
export async function upsertThroughAnAssertion(client: unknown, row: Row): Promise<void> {
  const { error } = await (client as unknown as {
    from: (t: string) => {
      upsert: (r: unknown, opts: { onConflict: string }) => Promise<{ error: unknown }>;
    };
  })
    .from("rows")
    .upsert(row, { onConflict: "id" });

  if (error) {
    throw new Error(`upsert into rows failed: ${String(error)}`);
  }
}

/** The ordinary compliant form, so a regression that breaks the simple case is caught too. */
export async function updateTheOrdinaryWay(client: FakeClient, row: Row): Promise<void> {
  const { error } = await client.from("rows").update({ value: row.value }).eq("id", row.id);
  if (error) throw new Error(`update of rows failed: ${String(error)}`);
}

/**
 * A destructured error belonging to a DIFFERENT statement must NOT excuse the write that follows.
 * This is the false negative the depth-aware scan has to keep refusing to create, so the write
 * below IS a violation — it lives in `route.ts` rather than here, where the fixture asserts it is
 * reported. Kept as a comment so the intent survives next to its counter-example:
 *
 *     const { error } = await somethingElse();
 *     await admin.from("rows").update({ value: 1 });   // still a violation
 */
export const NOTE = "see route.ts for the violating counterpart";
