---
name: ss-clean-arch
description: >
  Defines the universal folder structure and dependency rules for any SiSaaS
  project using Hexagonal (Ports & Adapters) + Clean Architecture. Use this
  skill whenever a new file needs to be created, a project is being scaffolded,
  Architecture.md is being written, or there is any question about where code
  belongs. Also use it when you see Supabase calls inside React components,
  business logic inside Edge Functions, or duplicate hooks across web and mobile
  — those are signs the architecture is violated. Works for web-only,
  mobile-only, and web+mobile monorepos, with any stack.
model: sonnet
standalone: true
---

# Skill: SS Clean Architecture

> **`architecture` reads only up to `## Dependency rules`, plus
> "## `architecture` — what Architecture.md must include". Everything from `## Code patterns`
> down — including "## `implementation` — where does this file go?" and the placement decision
> tree — is `implementation` material; loading it while writing `Architecture.md` is paying for
> implementation guidance four phases early.**

## The rule that makes everything else work

> Dependencies point inward. The inner layers define interfaces (ports).
> The outer layers implement them (adapters).

```
presentation → application → domain ← infrastructure
```

This matters because it means swapping Supabase for Prisma only touches
`infrastructure/db/` — the domain and all its use-cases are untouched.
The same use-cases run on web and mobile. The same hooks work in both apps.

## The second rule — Scope Rule: scope determines placement

The dependency rule above says which direction imports may point. It says nothing
about **where a given file goes**, which is the decision made dozens of times a day
and the one that rots a codebase fastest.

> **Code used by 2+ features lives in a shared location.**
> **Code used by exactly 1 feature lives inside that feature.**
> **No exceptions.**

The two rules are complementary, not alternatives: the dependency rule is about
*direction*, the scope rule is about *location*. A file can obey one and violate
the other.

**Why this one matters:** it is **mechanically checkable**. "Is this properly
decoupled?" needs judgement. "How many features import this?" is a `grep`. That
makes it a rule an agent cannot quietly reinterpret at 2am, which is the same
reason SiSaaS prefers hooks over reminders.

### How to apply it — in this architecture's own vocabulary

The structures below are layered, not feature-foldered, so "shared" and "local" are
not directory names here — they are **rungs on a ladder**, and the rule decides which
rung a file sits on:

| Structure | Local (1 consumer) | Shared (2+ consumers) |
|---|---|---|
| Monorepo, across apps | inside the one app that uses it (`apps/web/src/…`) | `packages/` — hooks, ui-tokens, application logic |
| Monorepo, inside one app | colocated with its route segment (`app/checkout/…`) | that app's `components/` |
| Web-only, across routes | colocated with its route segment | `src/components/` · `src/hooks/` |

| Situation | Placement |
|---|---|
| A second route (or app) needs something that lives inside another route (or app) | **Move it up one rung** — never import across siblings |
| Something on a shared rung has only one consumer left | **Move it down** next to that consumer |
| Unsure whether a second consumer will appear | Keep it **local**. Move it up when the second consumer actually exists, not before |

**The anti-pattern it kills:** a `components/` directory that is a dumping ground.
Both structures legitimately have one — it is the app's shared rung — but every file
in it must answer "which 2+ routes consume this?". A file in `components/` with one
consumer belongs next to that consumer; a file nobody can claim belongs to no one and
rots there. The directory is not the problem; unowned contents are.

**Sibling imports are the smell.** `app/checkout/` importing from `app/catalog/` —
or `apps/mobile/` importing from `apps/web/` — means one of two things: that code
belongs one rung up, or those are one unit wearing two names. Both are worth fixing
when you see it — the import is cheap to write and expensive to untangle later.

> Speculative sharing is the other failure mode: promoting something a rung
> because a second consumer *might* appear produces the same dumping ground by a
> different route. Two real consumers, or it stays local.

## Universal structure (web + mobile monorepo)

```
apps/
├── web/                        # Next.js — UI only
│   └── src/
│       ├── app/                # App Router: pages, layouts, API routes
│       ├── components/         # React components (web-specific)
│       └── lib/container.ts    # Wiring: connects ports to adapters
└── mobile/                     # Expo — UI only
    ├── app/                    # Expo Router screens
    ├── components/             # React Native components (mobile-specific)
    └── lib/container.ts        # Wiring for mobile (may differ from web)

packages/
├── domain/                     # Zero external dependencies — never changes
│   ├── entities/               # Rich business objects with behavior
│   ├── value-objects/          # Immutable self-validating types
│   └── ports/                  # Interfaces the domain needs from outside
├── application/                # Orchestrates domain — no framework imports
│   ├── use-cases/              # One file = one use case
│   └── dtos/                   # Input/output contracts
├── infrastructure/             # Implements ports — only layer that changes per stack
│   ├── db/                     # Database adapter (Supabase / Prisma / Drizzle)
│   ├── auth/                   # Auth adapter (Supabase Auth / Clerk / Better Auth)
│   ├── payments/               # Payment adapter (Stripe / LemonSqueezy)
│   ├── email/                  # Email adapter (Resend / SendGrid / Brevo)
│   └── storage/                # Storage adapter (Supabase Storage / S3)
├── hooks/                      # Shared React hooks — identical logic on web and mobile
└── ui-tokens/                  # Single source of truth for colors, spacing, typography
    ├── colors.ts               # Consumed by Tailwind (web) and NativeWind (mobile)
    ├── spacing.ts
    └── typography.ts
```

## Web-only structure

```
src/
├── app/                        # Next.js App Router
├── components/                 # UI only
├── domain/                     # entities, value-objects, ports
├── application/                # use-cases, dtos
├── infrastructure/             # db, auth, payments, email
├── hooks/                      # data-fetching hooks
└── lib/container.ts            # Wiring
```

## Dependency rules

| Layer | Can import | Cannot import |
|---|---|---|
| `domain/` | nothing external (zod, date-fns OK) | application, infrastructure, any framework |
| `application/` | `domain/` | infrastructure, Next.js, Expo, any framework |
| `infrastructure/` | `domain/ports/`, stack SDK | application, presentation |
| `packages/hooks/` | `application/use-cases/`, `infrastructure/` | UI primitives |
| `apps/web/` | `hooks/`, `ui-tokens/`, `application/` via container | `infrastructure/` directly |
| `apps/mobile/` | `hooks/`, `ui-tokens/`, `application/` via container | `infrastructure/` directly |

## Code patterns

### Port — define what the domain needs, not how it's done
```ts
// packages/domain/ports/IUserRepo.ts
export interface IUserRepo {
  findById(id: string): Promise<User | null>
  findByEmail(email: Email): Promise<User | null>
  save(user: User): Promise<void>
}
```

### Adapter — infrastructure implements the port
```ts
// packages/infrastructure/db/SupabaseUserRepo.ts
import type { IUserRepo } from '@domain/ports/IUserRepo'

export class SupabaseUserRepo implements IUserRepo {
  async findById(id: string) { /* supabase-js calls here */ }
  async findByEmail(email: Email) { /* supabase-js calls here */ }
  async save(user: User) { /* supabase-js calls here */ }
}
// Only this file knows supabase-js exists
```

### Use case — pure orchestration, zero framework imports
```ts
// packages/application/use-cases/RegisterUser.ts
export class RegisterUser {
  constructor(
    private users: IUserRepo,
    private email: IEmailService,
  ) {}

  async execute(input: RegisterUserInput): Promise<User> {
    const existing = await this.users.findByEmail(input.email)
    if (existing) throw new UserAlreadyExistsError()
    const user = User.create(input)
    await this.users.save(user)
    await this.email.sendWelcome(user)
    return user
  }
}
// No Next.js, no Expo, no Supabase — test this with pure mocks
```

### Wiring — connect ports to adapters in one place
```ts
// apps/web/src/lib/container.ts
import { SupabaseUserRepo } from '@infrastructure/db/SupabaseUserRepo'
import { ResendEmailService } from '@infrastructure/email/ResendEmailService'
import { RegisterUser } from '@application/use-cases/RegisterUser'

export const registerUser = new RegisterUser(
  new SupabaseUserRepo(),
  new ResendEmailService(),
)
// Pages import from here, never from infrastructure directly
```

### Shared hook — same logic on web and mobile
```ts
// packages/hooks/useUser.ts
export function useUser(id: string) {
  // Uses application use-cases — identical on web and mobile
  return { user, loading, error }
}

// apps/web/components/Profile.tsx  →  <div>...</div>
// apps/mobile/components/Profile.tsx  →  <View>...</View>
// Same hook, different render — zero duplication of logic
```

### Edge Function — thin adapter, not a use-case
```ts
// supabase/functions/register-user/index.ts
import { registerUser } from '../../packages/application/wiring'

Deno.serve(async (req) => {
  const input = await req.json()
  const user = await registerUser.execute(input)  // delegate immediately
  return new Response(JSON.stringify(user))
})
// Edge functions are HTTP adapters. Business logic lives in application/
```

## What changes per stack — and ONLY this

| You swap | Only touch |
|---|---|
| Supabase → Prisma | `infrastructure/db/` |
| Supabase Auth → Clerk | `infrastructure/auth/` |
| Resend → SendGrid | `infrastructure/email/` |
| Stripe → LemonSqueezy | `infrastructure/payments/` |
| Next.js → Remix | `apps/web/` |
| Expo → bare React Native | `apps/mobile/` |

`domain/`, `application/`, and `hooks/` are untouched in every case.

## `architecture` — what Architecture.md must include

- Monorepo type: web-only / mobile-only / web+mobile
- Package list with one-line purpose each
- Dependency diagram (text is fine)
- List of ports `implementation` must define in `domain/ports/`
- List of adapters `implementation` must implement in `infrastructure/`

## `implementation` — where does this file go?

Answer these questions before creating any file:

```
Pure business rule with no external calls?        → domain/entities/ or domain/value-objects/
Interface for an external dependency?             → domain/ports/
Orchestrates domain, calls ports, no framework?   → application/use-cases/
Calls a DB, API, email, storage service?          → infrastructure/<category>/
Connects ports to adapters (wiring only)?         → apps/*/lib/container.ts
React hook that fetches or mutates data?          → packages/hooks/
UI component, screen, or layout?
  Web  →  apps/web/src/components/ or apps/web/src/app/
  Mobile  →  apps/mobile/components/ or apps/mobile/app/
Color, spacing, or font value?                    → packages/ui-tokens/
```

If none of these fit → stop and clarify before creating.

## Anti-patterns

- ❌ `supabase.from()` inside a React component or Next.js page — belongs in `infrastructure/db/`
- ❌ `apps/web/` importing from `infrastructure/` directly — use container.ts
- ❌ Business logic inside a Supabase Edge Function — edge functions are adapters
- ❌ TypeScript interfaces that mirror DB column names used as domain entities
- ❌ A use-case importing `next/headers`, `expo-router`, or any framework module
- ❌ `domain/` importing any framework or infrastructure package
- ❌ The same hook duplicated in `apps/web/` and `apps/mobile/` — move it to `packages/hooks/`
- ❌ `implementation` creating a file without first answering the decision tree above
