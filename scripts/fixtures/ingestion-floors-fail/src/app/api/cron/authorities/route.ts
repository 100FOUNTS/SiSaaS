// COMPLIANT by declaring a floor. Five sources, so five is the floor — and note the comment
// carries the date the figure was observed, which is what lets a later reader judge staleness.
import { createClient } from "@/lib/supabase/admin";

const MIN_EXPECTED_AUTHORITIES = 5; // five assessing authorities as of 2026-09-09

export async function GET() {
  const admin = createClient();
  const rows = await parseAuthorities(await fetchSource());
  if (rows.length < MIN_EXPECTED_AUTHORITIES) {
    throw new Error(`parsed ${rows.length}, expected at least ${MIN_EXPECTED_AUTHORITIES} — source may have changed shape`);
  }
  const { error } = await admin.from("assessing_authorities").upsert(rows, { onConflict: "code" });
  if (error) throw new Error(`upsert failed: ${error.message}`);
  return Response.json({ data: { upserted: rows.length }, error: null });
}
