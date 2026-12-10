---
phase: marketing
generated_by: ss-seo
---

# SEO Audit

## Brief

> ≤2 KB. State: what this document concluded (its 3–5 load-bearing conclusions,
> with figures and evidence grade), what it needs from downstream, and — on a
> re-run — what changed. This is the only section a later phase is required to read.

## Technical SEO

| Check | Command | Result | Status |
|-------|---------|--------|--------|
| Sitemap valid | `curl https://localhost:3000/sitemap.xml \| head -20` | | ⬜ |
| robots.txt correct | `curl https://localhost:3000/robots.txt` | | ⬜ |
| OG image returns 200 | `curl -I https://localhost:3000/opengraph-image` | | ⬜ |
| llms.txt present | `curl https://localhost:3000/llms.txt` | | ⬜ |

**robots.txt disallows:** /admin ⬜ · /api ⬜ · /dashboard ⬜

---

## Per-Page SEO

| Page | Title unique | Meta desc unique | OG tags | JSON-LD | Status |
|------|-------------|-----------------|---------|---------|--------|
| Home | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ |
| Pricing | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ |
| [Main feature] | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ |

---

## Lighthouse SEO

| Page | Score | Minimum | Status |
|------|-------|---------|--------|
| Home | | 95 | ⬜ |
| Pricing | | 95 | ⬜ |

---

## Structured Data

| Schema type | Page | Valid | Status |
|-------------|------|-------|--------|
| WebSite | Home | | ⬜ |
| Organization | Home | | ⬜ |
| SoftwareApplication | Pricing | | ⬜ |

---

## Google Search Console

| Item | Status |
|------|--------|
| Property verified | ⬜ |
| sitemap.xml submitted | ⬜ |
| No coverage errors | ⬜ |

---

## Issues Found

| Severity | Page | Issue | Fix | Status |
|----------|------|-------|-----|--------|
| | | | | ⬜ |
