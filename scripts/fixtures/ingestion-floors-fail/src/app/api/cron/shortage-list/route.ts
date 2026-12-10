// THE VIOLATION. Reduced from a real route that sat at 10 rows out of 916 for days while
// reporting success on every run. It parses, it writes, it counts — and it has nothing to
// compare the count against, so a source that changes shape reads exactly like a healthy one.
import { createClient } from "@/lib/supabase/admin";

export async function GET() {
  const admin = createClient();
  const rows = await parseShortageList(await fetchSource());
  const { error } = await admin.from("catalog_availability").upsert(rows, { onConflict: "item_code" });
  if (error) throw new Error(`upsert failed: ${error.message}`);
  return Response.json({ data: { upserted: rows.length }, error: null });
}
