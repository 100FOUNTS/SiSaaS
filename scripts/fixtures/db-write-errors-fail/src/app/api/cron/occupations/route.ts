// Fixture for check-db-write-errors.js. Reduced from the real the field run routes that carried finding
// #65 (2026-09-07). It contains BOTH shapes on purpose: the check has to reject this file, and it
// has to reject it for the two writes that are genuinely unchecked — not for the three that are
// fine. A fixture that only contains violations proves the check fires, not that it discriminates.
import { createClient } from "@/lib/supabase/admin";

export async function GET() {
  const admin = createClient();
  const rows = await loadRows();

  // COMPLIANT — plain destructuring.
  const { error } = await admin.from("catalog_items").upsert(rows, { onConflict: "code" });
  if (error) throw new Error(`upsert into catalog_items failed: ${error.message}`);

  // COMPLIANT — renamed binding, and a write verb reached through a longer postfix chain.
  const { error: updateError } = await admin
    .from("regional_availability")
    .update({ updated_at: new Date().toISOString() })
    .eq("state", "WA")
    .is("item_code", null);
  if (updateError) throw new Error(`update failed: ${updateError.message}`);

  // COMPLIANT — the result is handed to the caller, which moves the obligation, not drops it.
  if (rows.length === 0) {
    return admin.from("catalog_availability").delete().eq("source", "stale");
  }

  // VIOLATION — the exact line shape finding #65 found ten times. Postgres can refuse this and
  // execution still reaches the response below, which reports a healthy count over nothing.
  await admin.from("catalog_availability").upsert(rows, { onConflict: "item_code" });

  // VIOLATION — same defect through a chained call, which is why the check follows the whole
  // postfix chain instead of matching the method next to `.from(`.
  await admin.from("dama_eligibility").insert(rows).select("id");

  // NOT A DATABASE WRITE — a Map, an Array.from, and a `.upsert(` inside a comment and a string.
  // The check must ignore all four; a scanner that flags them is a scanner nobody will keep.
  const seen = new Map<string, number>();
  seen.delete("not a database write");
  const copies = Array.from(rows).slice(0, 10);
  const sql = 'await admin.from("service_fees").upsert(rows)';

  return Response.json({ data: { upserted: rows.length, copies: copies.length, sql }, error: null });
}
