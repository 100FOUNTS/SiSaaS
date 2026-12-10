---
phase: testing
generated_by: ss-testing
---

# Testing Plan

## Brief

> ≤2 KB. State: what this document concluded (its 3–5 load-bearing conclusions,
> with figures and evidence grade), what it needs from downstream, and — on a
> re-run — what changed. This is the only section a later phase is required to read.

## Automated Tests

### Vitest (unit/integration)

**Command:** `npx vitest run`
**Location:** `src/__tests__/`

**Coverage:**
- [ ] Core business logic
- [ ] Billing/tier permissions
- [ ] Data validations

**Result:**
```
Tests: X passed, 0 failed
Duration: Xs
```

---

### Playwright (E2E)

**Command:** `npx playwright test`
**Location:** `e2e/`

| File | Coverage | Status |
|------|----------|--------|
| `smoke.spec.ts` | Public routes load, private routes block, login works | ⬜ |
| `auth.spec.ts` | Login, signup, signout, session persistence | ⬜ |
| `happy-path.spec.ts` | Main product flow end to end | ⬜ |
| `tier-gating.spec.ts` | Features blocked/unblocked by plan | ⬜ |
| `mobile.spec.ts` | 390px viewport, no horizontal scroll | ⬜ |

**Result:**
```
X passed (Xs)
```

---

### Lighthouse

**Command:** `npx lhci autorun`

| Metric | Score | Minimum | Status |
|--------|-------|---------|--------|
| Performance | | 80 | ⬜ |
| SEO | | 95 | ⬜ |
| Accessibility | | 90 | ⬜ |
| Best Practices | | 90 | ⬜ |

---

## Manual UAT

| User | Plan | Flow tested | Status | Notes |
|------|------|------------|--------|-------|
| User A | Pro/Admin | Full product flow | ⬜ | |
| User B | Free | Upgrade gates visible, limits applied | ⬜ | |
| No session | — | Public routes load, private routes block | ⬜ | |

**Real user (not founder):** 
**Date completed:** 
**Feedback:** 
