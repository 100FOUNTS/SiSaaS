# SiSaaS — Project Conventions

> This file defines the conventions for code generated within a SiSaaS project.
> The ss-implementer and ss-reviewer both reference this file.
> Customize per project in `architecture`.

## File naming

- Components: `PascalCase.tsx` (e.g., `UserCard.tsx`)
- Utilities and hooks: `camelCase.ts` (e.g., `useAuth.ts`, `formatDate.ts`)
- API routes: `route.ts` inside the appropriate `app/api/` folder
- Test files: same name as the file being tested + `.test.ts` suffix
- Spec files: inside `specs/[story-id]/` — `requirements.md`, `design.md`, `tasks.md`

## TypeScript

- Strict mode enabled: `"strict": true` in tsconfig.json
- No `any` — use `unknown` and type guard if the type is truly unknown
- Explicit return types on all exported functions
- Prefer `interface` over `type` for object shapes
- Use `satisfies` operator for typed object literals

## Component structure (Next.js App Router)

```typescript
// 1. Imports (external → internal → types)
import { useState } from 'react'
import { ComponentName } from '@/components/...'
import type { SomeType } from '@/types'

// 2. Types
interface Props { ... }

// 3. Component
export function ComponentName({ prop }: Props) {
  // 4. Hooks
  // 5. Derived state
  // 6. Handlers
  // 7. Render
}
```

## State management

- Server state: React Query or SWR — never fetch in useEffect
- Client-only state: useState or Zustand for cross-component state
- Never store derived state — compute it from source state

## Error handling

- Throw at boundaries, catch at the top — not in every function
- User-facing errors: display a message, never expose stack traces
- Server errors: log to Sentry, return generic message to client
- Type errors: prefer exhaustive checks over runtime throws

## Database (Supabase)

- RLS enabled on every table with user data — no exceptions
- Use typed client: `createClient<Database>(...)` — always with generated types
- Migrations are immutable once applied — never edit a committed migration
- Queries: use Supabase client, never raw SQL in application code

## Import order

1. External packages (react, next, etc.)
2. Internal aliases (`@/lib`, `@/components`, `@/types`)
3. Relative imports (`./`, `../`)
4. Type imports (always last, use `import type`)

## Git commits

Format: `type(scope): description`

Types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`

Examples:
- `feat(auth): add email verification on signup`
- `fix(billing): correct proration calculation on plan downgrade`
- `test(core): add E2E test for main product flow`

## Testing

- Test files live next to the code they test: `component.test.ts` beside `component.ts`
- E2E tests live in `e2e/` at project root
- Each EARS requirement maps to exactly one test assertion
- Test names: `it('should [expected behavior] when [condition]')`
- No `describe` nesting beyond 2 levels

## API responses

```typescript
// Success
{ data: T, error: null }

// Error
{ data: null, error: { message: string, code?: string } }
```

Never mix success and error shapes in the same response.
