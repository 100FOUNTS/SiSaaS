# SiSaaS — Engineering Playbook

> Battle-tested patterns and lessons learned in production.
> Complements `conventions.md` (how to write) and `stacks.md` (what to use).
> Used mainly by ss-implementer, ss-security, ss-seo, and ss-deploy.

---

## 1. Next.js App Router architecture

### Golden rule: Server vs Client
```
Page / Layout → Server Component (async, direct await)
Interactivity  → "use client"
Mutations      → Server Actions (actions.ts)
Async queries  → Server Component with Promise.all
```

### Always parallelize fetches
```typescript
// ✅ Correct — a single RTT for N queries
const [user, posts, config] = await Promise.all([
  getUserProfile(supabase, userId),
  getPosts(supabase, userId),
  getAppConfig(supabase),
]);

// ❌ Wrong — N sequential RTTs
const user   = await getUserProfile(supabase, userId);
const posts  = await getPosts(supabase, userId);
```

### Mandatory route groups
```
app/
  (auth)/     → signin, signup, reset-password
  (private)/  → dashboard, profile, settings
  (public)/   → landing, pricing, about
  (admin)/    → admin panel
  api/        → API routes
```

### loading.tsx for every route that fetches data
Skeleton that replicates the final layout. Avoids CLS and improves perceived speed.

```typescript
// src/app/(private)/dashboard/loading.tsx
import { Skeleton } from "@/components/ui/skeleton";
export default function DashboardLoading() {
  return (
    <main className="min-h-screen pt-20">
      <Skeleton className="h-8 w-48 mb-4" />
      <Skeleton className="h-64 w-full" />
    </main>
  );
}
```

### `cacheComponents: true` (PPR) — Next.js 16+
Replaces `experimental: { ppr: true }` from Next.js 15. Design with this in mind from the start:
- All async data must be in `<Suspense>`
- Don't use route segment configs (`dynamic`, `revalidate`) — they're incompatible
- Use `connection()` from `next/server` to force dynamic rendering
- CSP: `unsafe-inline` without `strict-dynamic` (incompatible with PPR's static shell)

---

## 2. Supabase — Database patterns

### When to use a trigger vs an Edge Function vs the client

| Criterion | Trigger | Edge Function | Client |
|----------|---------|---------------|---------|
| Is it a system invariant? | ✅ | ❌ | ❌ |
| Does it need external services (FCM, Stripe, AI)? | ❌ | ✅ | ❌ |
| Can it fail without breaking the business? | ❌ | ✅ | ✅ |
| Does it have race conditions? | ✅ | ❌ | ❌ |
| Is it UI logic? | ❌ | ❌ | ✅ |

**Triggers are mandatory for:**
- `updated_at = now()` on every table
- Auditing / audit_log
- Quota validation (BEFORE INSERT, raises an exception)
- Denormalized counters
- Derived state changes

**Edge Functions for:**
- Push notifications (FCM, APNs)
- Payments (Stripe, Paddle)
- AI / OpenAI / Anthropic
- Scheduled crons

### RLS always on
```sql
ALTER TABLE public.mi_tabla ENABLE ROW LEVEL SECURITY;

-- Public read
CREATE POLICY "public_read" ON public.mi_tabla FOR SELECT USING (true);

-- Write restricted to the owner
CREATE POLICY "owner_write" ON public.mi_tabla
  FOR ALL USING (auth.uid() = user_id);
```

### search_path='' on SECURITY DEFINER functions
```sql
CREATE OR REPLACE FUNCTION public.mi_funcion()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''  -- ← ALWAYS, to prevent search path attacks
AS $$ ... $$;
```

### SECURITY DEFINER RPC when RLS blocks legitimate lookups
When a query needs to access rows that RLS hides from the current user, or when there are **circular RLS references** (table A filters by table B, which filters by table A), create a `SECURITY DEFINER` function.

**Typical cases:**
- A search that must include archived/inactive rows the user can't see directly
- Complex JOINs with crossing RLS that produce "infinite recursion detected in policy"

```sql
CREATE OR REPLACE FUNCTION public.search_items(
  search_term text,
  exclude_id  uuid DEFAULT NULL
)
RETURNS SETOF items
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT * FROM public.items
  WHERE title ILIKE '%' || search_term || '%'
    AND (exclude_id IS NULL OR id != exclude_id)
  ORDER BY created_at DESC
  LIMIT 10;
$$;

GRANT EXECUTE ON FUNCTION public.search_items TO authenticated;
```

**Rule:** read-only, with validated parameters. Don't use SECURITY DEFINER for mutations except for system invariants.

### REPLICA IDENTITY FULL for tables with Realtime + restrictive RLS
```sql
-- Without this, Supabase Realtime silently drops UPDATE events
-- for rows that no longer pass the RLS check (e.g. archived rows)
ALTER TABLE public.mi_tabla REPLICA IDENTITY FULL;
```

### Minimum indexes for production
```sql
-- Always index foreign keys
CREATE INDEX ON tabla (user_id);
CREATE INDEX ON tabla (entity_id);

-- PostGIS for coordinates
CREATE INDEX ON tabla USING gist (coordinates);

-- Full text / search
CREATE INDEX ON tabla USING gin (search_vector);
```

### Limits table — never hardcode tier limits in code
Per-plan limits live in the DB. A business change should never require a deploy.

```sql
CREATE TABLE public.plan_limits (
  plan_name             text PRIMARY KEY,
  items_per_month       integer NOT NULL,
  ai_requests_per_month integer NOT NULL,
  storage_mb            integer NOT NULL
);
```

---

## 3. Supabase Edge Functions — Critical rules

### Never verify a JWT by comparing strings manually
```typescript
// ❌ NEVER — fragile, causes silent 401s in crons
if (auth !== `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`) {
  return new Response("Unauthorized", { status: 401 });
}

// ✅ Correct — verify_jwt: true on deploy → Supabase validates automatically
```

### verify_jwt depending on the function type

| Function type | `verify_jwt` | Auth pattern |
|-----------------|-------------|--------------|
| Called by a user | `true` | `supabaseAdmin.auth.getUser(token)` |
| Called by a cron (pg_cron) | `true` | Cron sends the service role JWT |
| Called by a trigger (pg_net) | `false` | No auth (internal network) |
| External webhook (Stripe, etc.) | `false` | Validate the provider's signature |

### Crons — the correct pg_cron pattern
```sql
SELECT cron.schedule(
  'mi-cron-daily',
  '0 2 * * *',
  $$
    SELECT net.http_post(
      url     := 'https://<ref>.supabase.co/functions/v1/mi-cron',
      headers := jsonb_build_object(
        'Content-Type',  'application/json',
        'Authorization', public.get_cron_auth_header()
      ),
      body    := '{}'::jsonb,
      timeout_milliseconds := 55000
    );
  $$
);

-- Helper for the service role JWT
CREATE OR REPLACE FUNCTION public.get_cron_auth_header()
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$ SELECT 'Bearer ' || current_setting('app.service_role_key', true) $$;
```

### Fire-and-forget from an Edge Function
```typescript
// Invoke another Edge Function without blocking the response
EdgeRuntime.waitUntil(
  supabaseAdmin.functions.invoke("mi-funcion-secundaria", {
    body: { id: resourceId },
  }).catch((e: Error) => console.error("[fn] invoke failed:", e.message))
);
```

### Shared code between Edge Functions
```
supabase/functions/
  _shared/
    utils.ts      ← imported as "../_shared/utils.ts"
  funcion-a/
    index.ts
  funcion-b/
    index.ts
```

### Mandatory secrets in the Supabase Dashboard
- Secrets for external services: push notifications, AI, payments
- Auto-provided: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`

---

## 4. Data Access Layer (DAL)

### Why it's mandatory from day 1
Without a DAL, every component makes its own queries. When a table field changes, you have to update N files. With a DAL, there's a single place to update.

### Minimum structure
```
src/lib/data-access/
  users.ts     → getUserProfile, checkIsAdmin, getUserPlan
  items.ts     → getItemById, getItemsByUser
  config.ts    → getAppConfig, getPlanLimits
```

### Pattern — always pass the client as a parameter
```typescript
// ✅ Correct — works with both server client and browser client
export async function getUserProfile(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<User | null> {
  const { data } = await supabase
    .from("users")
    .select("id, name, plan, created_at")
    .eq("id", userId)
    .single();
  return data ?? null;
}

// ❌ Wrong — creates the client inside, not reusable
export async function getUserProfile(userId: string) {
  const supabase = createSupabaseClient(); // ← never do this
}
```

---

## 5. Centralizing constants — from day 1

### Mandatory modules
```
src/lib/
  routes.ts        → ROUTES.HOME, ROUTES.DASHBOARD, ROUTES.SETTINGS
  plan-config.ts   → PLANS, can(), monthlyPrice, yearlyPrice
  pricing-config.ts → prices in cents + helpers for displaying in the UI
  design-tokens.ts → hex colors for markers, charts, badges
  db-tables.ts     → DB.USERS, DB.ITEMS (table names as constants)
  messages.ts      → MESSAGES.AUTH, MESSAGES.PLAN, MESSAGES.ERROR
  upload-config.ts → UPLOAD_LIMITS.AVATAR, UPLOAD_LIMITS.FILE
  env.ts           → Zod validation of every env var at startup

src/utils/
  date-utils.ts    → getRelativeTime, formatDate, formatDateTime
```

### Why — a concrete example
```typescript
// ❌ Not centralized — 3 files, 3 different values
// ComponentA.tsx: "/dashboard"
// ComponentB.tsx: "/app/dashboard"   ← different
// middleware.ts:   "dashboard"        ← different

// ✅ Centralized
// src/lib/routes.ts
export const ROUTES = { DASHBOARD: "/dashboard" } as const;
```

### Prices always in cents, helpers for the UI
```typescript
// pricing-config.ts
export const PLANS = {
  PRO:  { monthly_cents: 1900, yearly_cents: 15000 },
  MAX:  { monthly_cents: 4900, yearly_cents: 39000 },
} as const;

export const monthlyDollars = (plan: keyof typeof PLANS) =>
  PLANS[plan].monthly_cents / 100;
```

---

## 6. UI Components — Reusable from the start

### Components you always end up needing
```
src/components/ui/
  spinner.tsx       → <Spinner size="xs|sm|md|lg" color="brand|white|current" />
  empty-state.tsx   → <EmptyState icon={X} title="..." description="..." action={...} />
  plan-badge.tsx    → <PlanBadge plan="free|pro|max" />
  confirm-dialog.tsx → <ConfirmDialog open={x} onConfirm={fn} loading={x} title="..." />
  settings-section.tsx → <SettingsSection icon={X} title="..." variant="danger">
```

### Onboarding modal — first-visit pattern
```typescript
// OnboardingModal.tsx
const [show, setShow] = useState(false);

useEffect(() => {
  // Mark it on mount, not on "complete" — if the user closes the tab on slide 1, they'd never see it again
  if (typeof window === "undefined") return;
  const seen = localStorage.getItem("onboarding_seen");
  if (!seen && !session) {
    setShow(true);
    localStorage.setItem("onboarding_seen", "1");
  }
}, [session]);
```

**Rules:**
1. `localStorage` on mount — never wait for it to complete or be skipped
2. Automatic skip for authenticated users (they already know the app)
3. Bottom sheet on mobile / centered dialog on desktop (`max-w-sm`)
4. `z-[99999]` — above cookie banners and other overlays
5. Swipe left/right between slides (not just buttons)
6. Scene-first: large illustration first, secondary copy after

### UI rules

1. **Skeletons, not giant spinners** — For lists and main content, use a skeleton that replicates the final layout.
2. **Spinners only for micro-interactions** — On buttons with `isPending` or small areas.
3. **Optimistic UI** — On mutation, update local state immediately and revert if it fails.
4. **`router.refresh()`** — The correct App Router pattern for invalidating the server cache.
5. **`window.location.reload()`** — Only legitimate for: an offline page, a blocked-permissions modal.

### Tailwind v4 — Correct syntax
```typescript
// ✅ v4
className="text-(--brand-color) border-(--brand-color-20)"

// ❌ v3 legacy
className="text-[var(--brand-color)] border-[var(--brand-color-20)]"
```

---

## 7. Performance

### Supabase queries
```typescript
// ✅ Aggregate in the DB, not in JS
supabase.from("events").select("count").eq("user_id", id)

// ✅ Explicit select() — never select("*") in production unless you need everything
supabase.from("users").select("id, name, plan, created_at")

// ✅ Pagination with range for long lists
supabase.from("items").select("*").range(offset, offset + PAGE_SIZE)
```

### React cache() in Server Components
```typescript
import { cache } from "react";

// Runs ONLY ONCE even if several Server Components call it in the same render
const getUserData = cache(async (userId: string) => {
  const supabase = createSupabaseServerClient();
  return getUserProfile(supabase, userId);
});
```

### Analytics — never in the critical path
```typescript
// ❌ Synchronous — blocks LCP and TTI
posthog.init(token, { ... });

// ✅ Lazy with requestIdleCallback
const initAnalytics = () => {
  import("posthog-js").then(({ default: posthog }) => {
    posthog.init(process.env.NEXT_PUBLIC_POSTHOG_TOKEN!, { ... });
  });
};
if (typeof window !== "undefined") {
  "requestIdleCallback" in window
    ? requestIdleCallback(initAnalytics)
    : setTimeout(initAnalytics, 1000);
}
```

Applies to PostHog, Hotjar, Amplitude, and any analytics tool.

### Splash screen for heavy-loading components
```typescript
// For maps, heavy charts, iframes — avoid a blank screen
const [ready, setReady] = useState(false);
return (
  <>
    <HeavyComponent onReady={() => setReady(true)} />
    {!ready && <LoadingPlaceholder />}
  </>
);
```

---

## 8. Security

### Environment variables — Zod validation at startup
```typescript
// src/lib/env.ts — fails at startup, not at runtime at 3am
import { z } from "zod";
const schema = z.object({
  STRIPE_SECRET_KEY:     z.string().min(1),
  STRIPE_WEBHOOK_SECRET: z.string().min(1),
  NEXT_PUBLIC_SITE_URL:  z.string().url(),
});
export const env = schema.parse(process.env);
```

### CSP — configure it from day 1

**`strict-dynamic` + nonce is INCOMPATIBLE with `cacheComponents: true` (PPR).**
PPR generates the static shell at build time — no request, no nonce. Use `unsafe-inline` + host allowlisting.

```typescript
// next.config.ts — correct CSP with PPR
const scriptSrc = isDev
  ? `script-src 'self' 'unsafe-inline' 'unsafe-eval'`
  : `script-src 'self' 'unsafe-inline' ${THEME_HASH} https://js.stripe.com`;

// Deterministic inline scripts → SHA-256 hash
const THEME_HASH = "'sha256-<hash>'";
// Compute it: echo -n 'the script' | openssl dgst -sha256 -binary | base64
```

**Real pain point:** Forgetting to add a domain to `connect-src` breaks external calls in production with no visible error in the UI — only in DevTools Network.

### API Routes — always validate with Zod
```typescript
// src/app/api/mi-route/route.ts
import { z } from "zod";
const schema = z.object({
  item_id: z.string().uuid(),
  action: z.enum(["create", "update", "delete"]),
});

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) return Response.json({ error: "Invalid" }, { status: 400 });
}
```

### Rate limiting on AI routes
Log to an `ai_requests` table with `user_id` and check the quota before calling the provider. Never leave an AI route without usage control.

### Stripe — initialize inside the handler, never at module level
```typescript
// ❌ Module level — crashes the build (env var is undefined at build time)
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY ?? "", { ... });

// ✅ Inside the handler — only at runtime
export async function POST(req: Request) {
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { ... });
}
```

---

## 9. Mobile-first and PWA

### Mandatory safe areas
```css
/* globals.css */
--safe-top:    env(safe-area-inset-top, 0px);
--safe-bottom: env(safe-area-inset-bottom, 0px);
--nav-total:   calc(64px + env(safe-area-inset-bottom, 0px));
```

### Minimum font size on inputs — iOS Safari
```css
input, select, textarea { font-size: 16px; } /* prevents automatic zoom on iOS */
```

### h-dvh, not h-screen
```typescript
className="h-dvh"   // ✅ respects the browser bar on mobile
className="h-screen" // ❌ the browser bar eats into the space on iOS
```

### PWA Icons — iOS (critical checklist)
1. No query params on `apple-touch-icon` — iOS silently rejects them
2. Include `apple-touch-icon-precomposed` in addition to `apple-touch-icon`
3. Remove `apple-mobile-web-app-capable` — it's legacy and interferes on iOS 26
4. No `Cache-Control: no-store` on icon assets — iOS can't cache them
5. If Vercel bot protection blocks the icon → serve it from a CDN (Supabase Storage, Cloudflare R2)

```html
<!-- ❌ -->
<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2" />
<meta name="apple-mobile-web-app-capable" content="yes" />

<!-- ✅ -->
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
<link rel="apple-touch-icon-precomposed" sizes="180x180" href="/apple-touch-icon.png" />
```

---

## 10. SEO

### Metadata on every public route
```typescript
export const metadata: Metadata = {
  title: "...",
  description: "...",
  alternates: { canonical: "https://dominio.com/ruta" },
  openGraph: {
    url: "https://dominio.com/ruta",    // ← mandatory
    type: "website",                    // ← mandatory
    siteName: "NombreApp",              // ← mandatory
    locale: "es_AR",                    // ← mandatory
    title: "...",
    description: "...",
    images: [{ url: "/og.jpg", width: 1200, height: 630, alt: "..." }],
  },
  twitter: { card: "summary_large_image", title: "...", description: "...", images: ["..."] },
};
```

### A child `generateMetadata` completely overwrites the root layout's `openGraph`
When a child page returns `openGraph: { ... }`, Next.js **replaces** the whole object — it does not merge it. `og:url`, `og:type`, `siteName`, and `locale` disappear if they aren't explicitly declared in every `generateMetadata`.

### OG image — JPEG (RGB), never RGBA PNG
Instagram and most mobile crawlers silently ignore OG images with an alpha channel.
```bash
# Convert with ImageMagick — flatten collapses alpha onto a solid background
magick og-image.png -background "#0f172a" -flatten -quality 85 og-image.jpg
```
Bonus: JPEG weighs ~60% less than the equivalent PNG.

### OG image — serve from a CDN if Vercel bot protection is active
Facebook/Instagram's mobile crawlers can be blocked by Vercel bot protection. Supabase Storage CDN and Cloudflare R2 have no bot protection.

```typescript
// ❌ Can be blocked by Vercel
images: [{ url: "/og-image.jpg", ... }]

// ✅ CDN — crawlers always reach it
images: [{ url: "https://<cdn-url>/og-image.jpg", ... }]
```

**The dynamic `opengraph-image.tsx` route can also be blocked** for mobile crawlers. A pre-generated static file in `/public` (or a CDN) is more robust.

### Sitemap — Google 2025+ rules
```typescript
// src/app/sitemap.ts
export default function sitemap(): MetadataRoute.Sitemap {
  // Do NOT use new Date() here — it stamps "changed today" on every CI run, and a
  // sitemap that claims daily changes it cannot back up teaches the crawler to ignore
  // lastModified entirely.
  //
  // Set CONTENT_LAST_MODIFIED in CI when content actually changes; the fallback lives
  // in the project's own constants file (see §5), never inline here.
  const BUILD_DATE = new Date(process.env.CONTENT_LAST_MODIFIED ?? CONTENT_LAST_MODIFIED);

  // Omit priority and changeFrequency — Google has ignored them since 2023
  return [
    { url: BASE_URL, lastModified: BUILD_DATE },
  ];
}
```

> An earlier version of this playbook hardcoded `new Date('2026-01-01')` with a comment
> saying to bump it manually. That is the same failure this document exists to prevent,
> one level up: a value that was correct when written, copied into every project, going
> stale in silence with nobody owning the update.

**Critical trap:** a static `public/sitemap.xml` takes priority over `sitemap.ts` — Vercel serves static files first. Delete the `.xml` if it exists. Same problem with `public/site.webmanifest` vs `manifest.ts`.

### robots.ts — explicit rules for AI crawlers
```typescript
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: ['GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'Googlebot-Extended'],
        allow: ['/'],
        disallow: ['/auth/', '/api/', '/admin/'],
      },
      { userAgent: '*', allow: ['/'], disallow: ['/auth/', '/api/', '/admin/'] },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    // ❌ Do NOT add host: — deprecated Yandex extension, ignored by Google
  };
}
```

### llms.txt — keep it synced with real features
`public/llms.txt` is the robots.txt equivalent for LLMs. An outdated `llms.txt` makes ChatGPT/Perplexity give incorrect information about the product.

---

## 11. Managing technical debt

### Documentation system, organized by topic
```
docs/tech-debt/
  FINALIZADOS/        → everything resolved (move it here, don't delete it)
  nombre-problema.md  → problem description + resolution plan
```

### Identify debt early
A pattern repeated 3+ times → it's technical debt. Document the file and line when you find it — don't wait until it's 20 files.

---

## 12. Commits and git

### Conventional Commits
```
feat(scope): short description

- Detail 1
- Detail 2
- Fix: specific problem solved
```

**If there's known technical debt**, mention it in the commit body. Makes it easier to find later with `git log --grep`.

---

## 13. Common errors — lessons learned

### 1. Edge Function cron → silent 401
**Problem:** The cron showed "succeeded" in pg_cron, but the function returned 401.
**Cause:** Manual JWT check via string comparison failed due to a subtle runtime difference.
**Solution:** `verify_jwt: true` + remove the manual check. Supabase validates automatically.

### 2. The function exists but is never called
**Problem:** An Edge Function was correctly implemented, but the function that was supposed to invoke it never did.
**Solution:** Always trace the full flow end-to-end. "The function exists" ≠ "the function is called".

### 3. CSP — forgetting a domain
**Problem:** A feature stopped working in production. Error invisible in the UI, visible only in DevTools Network.
**Solution:** Whenever you add any external provider (API, CDN, webhook), immediately add its domain to `connect-src`.

### 4. Supabase Realtime doesn't receive UPDATE events for archived rows
**Problem:** When a resource's status changed, connected clients never received the event.
**Cause:** Realtime evaluates the NEW row against RLS. Inactive/archived rows fail the check → the event is silently dropped.
**Solution:** `ALTER TABLE public.mi_tabla REPLICA IDENTITY FULL;`

### 5. `h-screen` on mobile — clipped content
**Problem:** Content was clipped by the browser bar in Safari iOS.
**Solution:** `h-dvh` (dynamic viewport height) instead of `h-screen`.

### 6. Duplicated constants with different values
**Problem:** The same value (coordinates, price, URL) defined in multiple files with variations. Changing one doesn't change the others.
**Solution:** A single source of truth in `src/lib/`. One place to change.

### 7. Prices in different units across different files
**Problem:** Dollars in the pricing component, cents in the payments module. A single change required editing 2+ files in different units.
**Solution:** Everything in cents in `pricing-config.ts`. `toDollars()` helpers only for UI display.

### 8. iOS Safari automatic zoom on inputs
**Problem:** Tapping an input triggers automatic zoom on iOS.
**Solution:** Minimum `font-size: 16px` on all inputs/selects/textareas.

### 9. Stripe initialized at module level → build crash
**Problem:** `const stripe = new Stripe(env.STRIPE_SECRET_KEY, ...)` at module level. Next.js evaluates the module at build time → the env var is `undefined` → crash.
**Solution:** Initialize inside the handler, never at module level.

### 10. Route segment configs incompatible with `cacheComponents`
**Problem:** `export const dynamic = "force-dynamic"` with `cacheComponents: true` → build fails.
**Solution:** Use `await connection()` from `next/server` instead of segment configs.

### 11. `headers()` in the root layout breaks PPR
**Problem:** Calling `headers()` in the root layout with `cacheComponents: true` causes cascading errors.
**Solution:** Don't call `headers()` in the root layout. Use `unsafe-inline` in the CSP.

### 12. Analytics in the critical path blocks LCP
**Problem:** An analytics tool initialized synchronously on every page load. Degraded LCP and TTI.
**Solution:** `requestIdleCallback` (or `setTimeout(1000)` as a fallback). Never synchronously.

### 13. RGBA PNG OG image rejected by Instagram and mobile crawlers
**Problem:** The link preview didn't show up on Instagram or WhatsApp. No error, just a missing image.
**Cause:** PNG with an alpha channel (RGBA). Instagram and most mobile crawlers silently ignore them.
**Solution:** Convert to JPEG (RGB, no alpha), flattening onto a background color.

### 14. Vercel bot protection blocks `opengraph-image.tsx` for mobile crawlers
**Problem:** The OG image generated correctly on desktop, but Facebook/Instagram mobile never loaded it.
**Cause:** Vercel bot protection blocks certain User-Agents on dynamic routes.
**Solution:** Replace it with a pre-generated static file in `/public` or serve it from a CDN.

### 15. A child `generateMetadata` overwrites the root layout's `openGraph`
**Problem:** `og:url`, `og:type`, `siteName`, and `locale` weren't showing up in the `<head>`.
**Cause:** `openGraph: { ... }` in a child page replaces the parent's entire object — it doesn't merge.
**Solution:** Declare every field in each `generateMetadata` that returns an `openGraph` object.

### 16. PWA apple-touch-icon rejected — query params
**Problem:** The home screen icon didn't show up on iOS even though it was declared in the `<head>`.
**Cause:** `href="/apple-touch-icon.png?v=2"` — iOS silently rejects URLs with query strings.
**Solution:** A clean URL without versioning. To bust the cache, change the file name instead.

### 17. Vercel bot protection blocks apple-touch-icon
**Problem:** iOS requested `/apple-touch-icon.png` but Vercel returned 403.
**Solution:** Serve the icon from a CDN (Supabase Storage, Cloudflare R2).

### 18. `public/sitemap.xml` shadows `sitemap.ts`
**Problem:** The dynamic sitemap never updated. Vercel served the static file with priority.
**Solution:** Delete `public/sitemap.xml`. Same principle for `public/site.webmanifest` vs `manifest.ts`.

---

## 14. Pre-launch checklist

### Database
- [ ] RLS enabled on ALL tables
- [ ] `search_path=''` on ALL SECURITY DEFINER functions
- [ ] Indexes on all foreign keys
- [ ] `REPLICA IDENTITY FULL` on tables with Realtime + restrictive RLS
- [ ] Plan limits table seeded with the correct values

### Edge Functions
- [ ] `verify_jwt: true` on user-facing functions
- [ ] `verify_jwt: false` on functions called by pg_net/external webhooks
- [ ] Cron schedules active (`SELECT * FROM cron.job`)
- [ ] Logs verified — status_code 200 on all functions

### Frontend
- [ ] `loading.tsx` on every route that fetches data
- [ ] CSP with every external domain in `connect-src`
- [ ] `NEXT_PUBLIC_*` variables configured in Vercel (Production + Preview)
- [ ] Metadata + OG on every public route
- [ ] Every `generateMetadata` explicitly declares `og:url`, `og:type`, `siteName`, `locale`
- [ ] OG image is JPEG (RGB, no alpha) — not RGBA PNG
- [ ] OG image served from a CDN if Vercel bot protection is active
- [ ] `sitemap.ts` covers every public route; the static `public/sitemap.xml` removed
- [ ] `public/site.webmanifest` removed if `manifest.ts` exists
- [ ] `robots.ts` with explicit rules for GPTBot, ClaudeBot, PerplexityBot
- [ ] `public/llms.txt` updated with the product's real features
- [ ] Analytics loaded with `requestIdleCallback`, not synchronously

### Security
- [ ] Zod validation on every API route
- [ ] Rate limiting on AI routes
- [ ] Webhook signature validation (Stripe, etc.)
- [ ] No secrets in client-side code

### Mobile / PWA
- [ ] `viewport-fit=cover` in `layout.tsx`
- [ ] Font size ≥ 16px on inputs/selects/textareas
- [ ] Safe areas CSS variables in `globals.css`
- [ ] `h-dvh` instead of `h-screen` where applicable
- [ ] `apple-touch-icon` URL without query params
- [ ] `apple-touch-icon-precomposed` included
- [ ] `apple-mobile-web-app-capable` removed from the `<head>`
- [ ] No `Cache-Control: no-store` on icon assets
- [ ] Icon assets served from a CDN if Vercel bot protection is active

---

## 15. Recommended folder structure

```
src/
  app/
    (auth)/
    (private)/
    (public)/
    (admin)/
    api/
  components/
    ui/           → primitives (Button, Card, Spinner, EmptyState...)
    layout/       → AppBar, Footer, Sidebar, BottomNav
    [feature]/    → components specific to each feature
  hooks/
    useRequireAuth.ts
    usePlan.ts
  lib/
    data-access/  → DAL (users.ts, items.ts, config.ts)
    routes.ts
    plan-config.ts
    pricing-config.ts
    design-tokens.ts
    db-tables.ts
    messages.ts
    env.ts        → Zod validation of every env var
    constants.ts  → URLs, user-agents, timeouts
  stores/         → Zustand (client-side global state)
  utils/
    date-utils.ts
    format.ts
  middleware.ts   → auth guards, PUBLIC_PATHS whitelist

docs/
  tech-debt/
    FINALIZADOS/

supabase/
  functions/
    _shared/      → code shared between Edge Functions
    [funcion]/
      index.ts
  migrations/     → naming: YYYYMMDD_descripcion.sql
```

---

## 16. Monorepo: Next.js + Expo (npm workspaces + Turborepo)

### Structure proven in production
```
root/
├── apps/web/          ← Next.js
├── apps/mobile/       ← Expo SDK 55+
├── packages/shared/   ← portable logic (~85% of the total)
├── package.json       ← workspaces: ["apps/*", "packages/*"]
├── turbo.json
└── vercel.json        ← rootDirectory: "apps/web"
```

### Critical monorepo gotchas

**1. `packageManager` is required by Turborepo**
```json
// root package.json — without this turbo fails with "Missing packageManager"
{ "packageManager": "npm@11.9.0" }
```

**2. Turbopack in a monorepo — point it at the root**
```typescript
// apps/web/next.config.ts
turbopack: {
  root: path.join(__dirname, '../..'), // monorepo root, not apps/web/
}
// Without this: "Cannot find next/package.json from apps/web/src/app"
```

**3. `.env.local` goes in `apps/web/`, not in the root**

**4. `workspace:*` is pnpm syntax — with npm use `"*"`**
```json
{ "@myapp/shared": "*" }     // ✅ npm
{ "@myapp/shared": "workspace:*" }  // ❌ pnpm only
```

**5. `.npmrc` — don't use pnpm flags with npm**
```ini
# ❌ Causes warnings in npm — remove:
shamefully-hoist=true
strict-peer-dependencies=false
```

**6. turbo.json — declare server-side env vars**
```json
{
  "globalEnv": [
    "SUPABASE_SERVICE_ROLE_KEY",
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET"
  ]
}
```
Only vars without the `NEXT_PUBLIC_` prefix — Turborepo detects the public ones automatically.

### Cross-platform native binaries (Windows → Vercel Linux)
The `package-lock.json` generated on Windows only includes Windows binaries. Vercel runs on Linux → the build fails.

```json
// apps/web/package.json
"optionalDependencies": {
  "lightningcss-linux-x64-gnu": "1.31.1",
  "@tailwindcss/oxide-linux-x64-gnu": "4.2.1",
  "@img/sharp-linux-x64": "0.34.5"
}
```

| Package | Linux binary |
|---------|--------------|
| `lightningcss` (Tailwind v4) | `lightningcss-linux-x64-gnu` |
| `@tailwindcss/oxide` | `@tailwindcss/oxide-linux-x64-gnu` |
| `sharp` v0.33+ | `@img/sharp-linux-x64` + `@img/sharp-libvips-linux-x64` |
| `rollup` | `@rollup/rollup-linux-x64-gnu` |

### Environment variables in Preview deployments
Env vars configured only for "Production" in Vercel don't apply to Preview. Check **Preview** on each var + **Redeploy** (they don't apply retroactively).

**`NEXT_PUBLIC_SITE_URL` in preview:** use the branch's stable URL, not the deployment-specific URL.

---

## 17. React Native / Expo — Golden rules

### Web APIs that don't exist in React Native

| Web API | RN replacement |
|---------|-------------|
| `FileReader` | `expo-file-system.readAsStringAsync(uri, { encoding: 'Base64' })` |
| `navigator.geolocation` | `expo-location.getCurrentPositionAsync()` |
| `localStorage` | `AsyncStorage` (@react-native-async-storage/async-storage) |
| Cookies / SSR auth | `expo-secure-store` + LargeSecureStore chunking |
| `signInWithOAuth()` alone | `expo-web-browser.openAuthSessionAsync()` + `exchangeCodeForSession()` |

### LargeSecureStore — mandatory for Supabase
`expo-secure-store` has a 2048-byte limit per key. Supabase's JWT always exceeds it.

```typescript
class LargeSecureStore {
  async setItem(key: string, value: string) {
    const chunks = Math.ceil(value.length / 1800);
    for (let i = 0; i < chunks; i++) {
      await SecureStore.setItemAsync(`${key}_${i}`, value.slice(i * 1800, (i + 1) * 1800));
    }
    await SecureStore.setItemAsync(`${key}_count`, String(chunks));
  }
}
```

### OAuth on mobile — the correct flow
```typescript
// 1. skipBrowserRedirect: true is mandatory
const { data } = await supabase.auth.signInWithOAuth({
  provider: 'google',
  options: { redirectTo: Linking.createURL('/auth/callback'), skipBrowserRedirect: true }
});
// 2. Native browser (ASWebAuthenticationSession on iOS)
const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
// 3. Exchange the code
if (result.type === 'success') {
  const code = new URL(result.url).searchParams.get('code');
  await supabase.auth.exchangeCodeForSession(code);
}
```

### Apple Sign In — required if Google Sign In is present on iOS
App Store Review rejects apps that offer Google Sign In without also offering Apple Sign In.

### TanStack Query — persistence on mobile
Without persistence, the app shows a blank screen on every launch until the network responds.

```typescript
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';

const persister = createAsyncStoragePersister({ storage: AsyncStorage });
const queryClient = new QueryClient({
  defaultOptions: { queries: { gcTime: 1000 * 60 * 60 * 24 } } // gcTime >= maxAge
});
```

### EAS — don't use Expo Go for apps with native modules
MapLibre, expo-notifications, expo-camera require an EAS Dev Build, not Expo Go.

```bash
eas login
eas build:configure
eas build --profile development --platform ios
```

### packages/shared — what belongs and what doesn't

**Belongs in shared:**
- `types/` — database.types.ts + domain types
- `api/data-access/` — Supabase queries (supabase as a parameter)
- `api/hooks/` — TanStack hooks (supabase as a parameter)
- `lib/` — pure logic: format, pricing, validation (Zod)

**Does not belong in shared:**
- Files with `"use server"` / `"use client"` / imports from `next/`
- `expo-*` packages
- UI components (HTML vs View/Text — 0% shareable without Tamagui)

**Portability rule:** a function is portable if it receives `supabase` as a parameter instead of creating it internally.

---

## 18. Mutation Testing

Mutation testing verifies that your test suite actually catches bugs — not just
that it passes. The tool injects intentional faults into production code (changing
`>=` to `>`, `&&` to `||`, etc.) and checks if your tests detect them.
A test that "survives" a mutation is a test that wouldn't catch a real bug.

### Tools by stack

| Stack | Tool | Install | Run |
|---|---|---|---|
| TypeScript / JavaScript | Stryker | `npm i -D @stryker-mutator/core` | `npx stryker run` |
| Python | mutmut | `pip install mutmut` | `mutmut run && mutmut results` |
| Go | go-mutesting | `go install ...go-mutesting@latest` | `go-mutesting ./...` |

### Thresholds

| Score | Meaning |
|---|---|
| ≥ 80% | Acceptable — proceed to reviewer |
| 60–79% | Fix surviving mutations on critical paths at minimum |
| < 60% | Unacceptable — add tests before proceeding |
| 100% | Required for auth, billing, and permission logic |

### Equivalent mutations — when to skip a test

Not every surviving mutation represents a missing test. Skip if:
- The mutation changes a log message that's never asserted
- The mutation reorders independent operations with no observable difference
- The mutation affects auto-generated code (ORM boilerplate, types)

Document in `specs/[story-id]/mutation-notes.md`:
```
Mutation: changed log message at src/auth.ts:42
Reason: log messages are not asserted — this is an equivalent mutation
```

### Common surviving mutations and their fixes

**Off-by-one (`>` → `>=`):**
```typescript
// Mutation changes: if (items.length > 0) → if (items.length >= 0)
// Fix: add test for empty array AND single-item array
it('should return empty when no items', () => {
  expect(filter([])).toEqual([])
})
it('should return single item when exactly one', () => {
  expect(filter([item])).toHaveLength(1)
})
```

**Logic inversion (`&&` → `||`):**
```typescript
// Mutation changes: if (isAdmin && isActive) → if (isAdmin || isActive)
// Fix: add test for active non-admin (should fail) and inactive admin (should fail)
it('should deny active non-admin', () => { ... })
it('should deny inactive admin', () => { ... })
```

**Missing error path:**
```typescript
// Mutation removes the throw — no test exercises the error case
// Fix: add test that triggers the error condition
it('should throw when input is null', () => {
  expect(() => process(null)).toThrow()
})
```

---

## 19. Odoo 19 — Modules and deployment

### Structure of a custom module

```
my_module/
  __init__.py
  __manifest__.py      ← module metadata
  models/
    __init__.py
    my_model.py
  views/
    my_model_views.xml
  security/
    ir.model.access.csv
  data/
    default_data.xml
```

### Model — key patterns

```python
from odoo import models, fields, api
from odoo.exceptions import ValidationError

class MyModel(models.Model):
    _name = "my.model"
    _description = "My Model"
    _order = "create_date desc"

    name = fields.Char(required=True)
    active = fields.Boolean(default=True)
    company_id = fields.Many2one("res.company", default=lambda s: s.env.company)

    @api.constrains("name")
    def _check_name(self):
        for rec in self:
            if len(rec.name) < 3:
                raise ValidationError("Name must be at least 3 characters")
```

### RPC from Next.js

```typescript
// lib/odoo-client.ts
export async function odooCall<T>(
  model: string,
  method: string,
  args: unknown[] = [],
  kwargs: Record<string, unknown> = {}
): Promise<T> {
  const res = await fetch(`${process.env.ODOO_URL}/web/dataset/call_kw`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0", method: "call",
      params: { model, method, args, kwargs },
    }),
  })
  const data = await res.json()
  if (data.error) throw new Error(data.error.data.message)
  return data.result
}
```

### Deployment on Hetzner with Docker

```yaml
services:
  odoo:
    image: odoo:19
    volumes:
      - ./custom_addons:/mnt/extra-addons
      - odoo_data:/var/lib/odoo
    environment:
      - HOST=db
      - USER=odoo
      - PASSWORD=${ODOO_DB_PASSWORD}
    ports:
      - "8069:8069"
    depends_on: [db]
  db:
    image: postgres:16
    environment:
      - POSTGRES_DB=postgres
      - POSTGRES_USER=odoo
      - POSTGRES_PASSWORD=${ODOO_DB_PASSWORD}
    volumes:
      - pg_data:/var/lib/postgresql/data
```

Nginx: `proxy_pass` to `localhost:8069`, `proxy_read_timeout 720s`.

### Fiscal localization

| Country | Module | What it adds |
|------|--------|---------------|
| Argentina | `l10n_ar` | AFIP, A/B/C invoices, ARCA |
| Colombia | `l10n_co` | DIAN, electronic invoicing |
| Mexico | `l10n_mx` | SAT, CFDI 4.0 |
| Chile | `l10n_cl` | SII, DTE |
| Spain | `l10n_es` | AEAT, simplified invoices |

### Common errors

**1. RPC 401** — authenticate first at `/web/session/authenticate` and use the session cookie.
**2. View doesn't show up** — check that the record rule isn't filtering out the record.
**3. Many2one field doesn't load** — add the related model to `ir.model.access.csv`.

---

## 20. n8n — Workflow automation

### Design principles

- One flow = one responsibility. Don't chain 15 steps into a single flow.
- Always add an Error Trigger node to capture failures.
- Never hardcode credentials in nodes — use n8n Credentials.
- Use a Set node to clean up and rename fields between steps.

### Mandatory error handling

```
[Trigger] → [Logic] → [Success path]
                ↓
          [Error handler] → [Notify Slack/email + log to DB]
```

### Multi-tenant isolation

When n8n is part of an agency product:
- One workflow per client, or use `clientId` as a filter in every node
- Separate credentials per client in n8n Credentials
- Environment variables for webhook URLs per environment

### Webhook patterns

```
[Webhook Trigger]
  → [Validate signature]   ← Stripe, GitHub, etc.
  → [Switch: event type]
  → [Process each type]
  → [Respond to Webhook]   ← always respond in < 30 sec
```

**Critical traps:**
- Stripe requires a response in < 30s — use `Respond to Webhook` before processing if the job is long-running
- Idempotency: store the event ID in the DB before processing to avoid duplicates

### Common errors

**1. Webhook never arrives** — check that n8n is in production mode and the webhook is active.
**2. Flow stops without an error** — add an `If` node to check that the previous step returned data.
**3. `undefined` expressions** — use `$json.field ?? "default"` for missing fields.

---

## 21. Multi-tenant SaaS

### When to use each strategy

| Strategy | When | Pros | Cons |
|-----------|--------|------|---------|
| **Row-level (RLS)** | Standard B2B SaaS | Simple, Supabase handles it | Risk if RLS fails |
| **Schema-per-tenant** | Strict compliance | Full isolation | Costly migrations |
| **DB-per-tenant** | Enterprise, data residency | Maximum isolation | Very expensive |

**SiSaaS default: row-level with Supabase RLS.**

### Row-level isolation

```sql
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tenant_isolation" ON projects
  USING (organization_id = (auth.jwt() ->> 'organization_id')::UUID);
```

### Tenant resolution in middleware

```typescript
export function middleware(request: NextRequest) {
  const hostname = request.headers.get("host") ?? ""
  const subdomain = hostname.split(".")[0]  // acme.app.com → acme
  const headers = new Headers(request.headers)
  headers.set("x-tenant", subdomain)
  return NextResponse.next({ headers })
}
```

### Common errors

**1. RLS infinite recursion** — when one policy references another table that also has RLS. Solution: a `SECURITY DEFINER` function.
**2. Tenant bleed** — a query without `organization_id` returns data from other tenants. Always test with a tenant-B user.
**3. Shared cache** — never use a cache key without `tenantId`. All cached data must be tenant-scoped.

---

## 22. Agency / White-label

### Per-client theming (CSS variables from the DB)

```sql
CREATE TABLE tenant_branding (
  organization_id UUID PRIMARY KEY,
  primary_color   TEXT DEFAULT '#3B82F6',
  logo_url        TEXT,
  font_family     TEXT DEFAULT 'Inter'
);
```

```typescript
// layout.tsx — inject the tenant's CSS variables
export default async function RootLayout({ children }) {
  const branding = await getTenantBranding()
  return (
    <html>
      <head>
        <style>{`
          :root {
            --color-primary: ${branding.primary_color};
            --font-family: ${branding.font_family};
          }
        `}</style>
      </head>
      <body>{children}</body>
    </html>
  )
}
```

### Domain routing

Each client has their own domain. On Vercel: wildcard `*.tuapp.com` + custom domains per client.

```typescript
// middleware.ts
const isCustomDomain = !hostname.endsWith(".tuapp.com")
if (isCustomDomain) {
  // look up which tenant this domain belongs to (cache this result)
}
```

### Common errors

**1. Emails with incorrect branding** — templates must read the tenant's branding, not the default.
**2. Files mixed together in Storage** — separate Supabase Storage folders per `organization_id`.
**3. Ignored feature flags** — store features in the DB per tenant, not in code or env vars.

---

## 23. IoT / Hardware-companion

### Data ingestion (MQTT → Supabase)

```typescript
import mqtt from "mqtt"
const client = mqtt.connect("mqtt://localhost:1883")

client.subscribe("devices/+/telemetry")
client.on("message", async (topic, payload) => {
  const [, deviceId] = topic.split("/")
  const data = JSON.parse(payload.toString())
  await supabase.from("sensor_readings").insert({
    device_id: deviceId,
    metric: data.metric,
    value: data.value,
    time: new Date().toISOString(),  // always the server's timestamp
  })
})
```

### Offline-first — local queue on the device

```typescript
const queue: Reading[] = []

async function tryFlush() {
  if (!isConnected || queue.length === 0) return
  const batch = queue.splice(0, 50)
  try {
    await sendBatch(batch)
  } catch {
    queue.unshift(...batch)  // retry on the next cycle
  }
}
```

### Heartbeat — detecting offline devices

```sql
-- pg_cron — runs every minute
SELECT cron.schedule('check-heartbeat', '* * * * *', $$
  UPDATE devices SET status = 'offline'
  WHERE last_seen < NOW() - INTERVAL '2 minutes'
    AND status = 'online'
$$);
```

### Command queue (server → device)

```sql
CREATE TABLE device_commands (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id  UUID NOT NULL,
  command    TEXT NOT NULL,
  payload    JSONB,
  status     TEXT DEFAULT 'pending',  -- pending | sent | acked | failed
  created_at TIMESTAMPTZ DEFAULT NOW()
);
```

The device polls, executes, and ACKs by updating `status = 'acked'`.

### Common errors

**1. MQTT without auth** — always use a username/password in Mosquitto. Never expose port 1883 without auth.
**2. Blank dashboard** — always show the last known value. Store `last_reading` in the `devices` table.
**3. Device timestamp** — always use the server's timestamp on insert, not the device's (its clock may be out of sync).
**4. Realtime fan-out** — if many clients subscribe to the same channel, use specific filters by `device_id`.
