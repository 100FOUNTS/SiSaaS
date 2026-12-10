---
name: ss-seo
description: >
  SEO technical check on any live codebase: titles, OG tags, sitemap,
  robots.txt, llms.txt, structured data. Runs inside `marketing` before launch
  content is finalized. Trigger: "SEO audit", "check SEO", "sitemap", "llms.txt".
model: sonnet
standalone: true
---

# Skill: SS SEO

> Split from `ss-security-seo` on 2026-08-23 — the agents (`ss-security` /
> `ss-seo`) were separated long before the skill was, and the two halves load
> together for no reason: the SEO pass inside `marketing` never needs RLS
> policies, the `security` phase never needs schema markup.

## Trigger conditions

Activate this skill when:
- Auditing SEO on any project (SiSaaS or not)
- Setting up sitemap, robots.txt, or structured data
- Running the SEO pass inside the SiSaaS `marketing` phase

**Standalone mode:** Works on any project. No `state.json` required.
Point at an existing codebase → get an SEO checklist with findings.

## Patterns and rules

### SEO foundations
- Every page needs a unique `<title>` and `<meta name="description">`
- OG tags required: `og:title`, `og:description`, `og:image`, `og:url`
- `sitemap.xml` generated dynamically and submitted to Search Console
- `robots.txt` must disallow: `/admin`, `/api`, `/dashboard`, `/settings`
- `llms.txt` at root — AI search visibility (2026 standard)

### Structured data
- Homepage: `WebSite` + `Organization` schema
- Product/pricing page: `Product` or `SoftwareApplication` schema
- Blog posts: `Article` schema
- Validate with Google Rich Results Test before shipping

## Code examples

### llms.txt format
```
# [Product Name]
> [One sentence description]

[Product Name] is a [category] that [value proposition].

## Features
- [feature 1]
- [feature 2]

## Docs
- [link to documentation]
- [link to API reference]
```

## Anti-patterns

- ❌ Same `<title>` on every page — kills SEO differentiation
- ❌ No `llms.txt` — invisible to AI-powered search in 2026
- ❌ Sitemap with hardcoded URLs — generate dynamically to stay current
