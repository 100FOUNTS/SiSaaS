// COMPLIANT by explaining. This route's whole job is to notice whether eight pages changed;
// on a normal day it writes nothing and that is the correct outcome.
// no row floor: this is a change monitor, not an ingest — zero changes is the healthy case,
// and any floor above zero would make a quiet week look like a broken parser.
import { createClient } from "@/lib/supabase/admin";

export async function GET() {
  const admin = createClient();
  const changed = await diffAgainstStoredHashes(admin);
  return Response.json({ data: { checked: 8, changed }, error: null });
}
