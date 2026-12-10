---
phase: security
generated_by: ss-security
---

# Security Audit

## Brief

> ≤2 KB. State: what this document concluded (its 3–5 load-bearing conclusions,
> with figures and evidence grade), what it needs from downstream, and — on a
> re-run — what changed. This is the only section a later phase is required to read.

## HTTP Security Headers

**Command:** `curl -skI https://localhost:3000/`

| Header | Required value | Present | Status |
|--------|---------------|---------|--------|
| X-Frame-Options | DENY | | ⬜ |
| X-Content-Type-Options | nosniff | | ⬜ |
| Referrer-Policy | strict-origin-when-cross-origin | | ⬜ |
| Strict-Transport-Security | max-age=31536000; includeSubDomains; preload | | ⬜ |
| Content-Security-Policy | [not empty] | | ⬜ |
| Permissions-Policy | [present] | | ⬜ |

**Raw output:**
```
[paste curl output here]
```

---

## Route Protection

| Route | Expected | Actual | Status |
|-------|----------|--------|--------|
| /admin | 307 or 403 | | ⬜ |
| /dashboard | 307 or 403 | | ⬜ |
| /settings | 307 or 403 | | ⬜ |

---

## Injection Tests

| Test | Expected | Result | Status |
|------|----------|--------|--------|
| SQL injection in search field | Normal result, no error | | ⬜ |
| XSS in text field | Escaped, not executed | | ⬜ |

---

## Rate Limiting

**Command:** 11 rapid requests to `/api/[endpoint]`

Request 11 returns 429: ⬜

---

## CORS

**Command:** `curl -H "Origin: https://evil.com" https://localhost:3000/api/[endpoint]`

Unauthorized origin rejected: ⬜

---

## Security Checklist

| Item | Status | Notes |
|------|--------|-------|
| RLS active on all tables with user data | ⬜ | |
| No secret in client-side code | ⬜ | |
| API keys with spending caps configured | ⬜ | |
| Webhooks verify signature | ⬜ | |
| CORS restricted to authorized domains | ⬜ | |
| User uploads: EXIF stripped, MIME validated | ⬜ | |
| Secrets not exposed in logs | ⬜ | |

---

## Issues Found

| Severity | Issue | Fix | Status |
|----------|-------|-----|--------|
| | | | ⬜ |
