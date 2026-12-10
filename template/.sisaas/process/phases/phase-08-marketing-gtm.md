# `marketing` — Marketing & Go-To-Market

## Purpose

Design the complete go-to-market strategy. Everything must be specific and actionable — no generic strategies.

## Session inputs
`docs/strategy/Project Definition.md` · `docs/strategy/Market Intelligence.md`

## Required outputs (all must be specific)

### Positioning
- Beachhead market: the smallest segment to win first
- Positioning statement: for [user] who [need], [product] is [category] that [benefit], unlike [alternative]

### Messaging framework
- Primary headline + subheadline (actual draft, not a description)
- Key messages per segment

### Channel strategy
Specific tactics, not categories:
- ❌ "Social media"
- ✅ "LinkedIn outbound to [specific profile type] using [specific message sequence]"

### First 100 users plan
Numbered steps with concrete actions and owners. Not a vague strategy.

### Competitor landing analysis (prerequisite to landing page copy)
Analyze the top 3 direct competitors before writing a single word of own copy:
- Hero message, primary CTA, social proof elements per competitor
- One specific element to adopt + one specific gap to exploit per competitor
- Synthesis: what our landing must do differently

### Landing page copy (actual draft)
Headline · Subheadline · 3 value propositions · Primary CTA text · Social proof section

### Email sequences (actual content — not outline)
- Waitlist: 3 emails (confirmation, deepening, launch)
- Onboarding: 3 emails (welcome + first action, value delivery + tip, check-in + upgrade nudge)

### SEO strategy
- Target keywords: minimum 5, with search intent
- Content structure for first 3 blog posts

### Launch sequence
Pre-launch → soft launch → full launch with explicit transition criteria between stages

### Content creation stack
For product demos, social content, landing page videos, and launch materials:
- Select the budget tier that fits the project — see `.sisaas/process/stacks.md → section 24 (Content creation stack)`
- Recommend specific tools from that tier for each channel (landing page, social, YouTube, Product Hunt)
- Do not hardcode tool names in this document — reference stacks.md

### Community skills for marketing
For specialized marketing tasks, install the appropriate skills — see `.sisaas/process/tooling-by-phase.md`.

## Specificity rule
The agent cannot write "use content marketing" or "leverage social media." Every channel recommendation must name the specific platform, target profile, and tactic.

## Output
`docs/strategy/Marketing GTM.md` + `docs/strategy/SEO Audit.md`

## Gate
Competitor landing analysis (top 3) with adopt/avoid synthesis ✅ · Primary channel with specific tactic ✅ · First 100 users plan with numbered steps ✅ · Landing page headline written ✅ · ≥3 waitlist emails drafted ✅ · ≥5 SEO keywords ✅ · Launch sequence with transition criteria ✅ · SEO Audit.md green ✅

## Skills to activate
Primary: `brainstorming`, `seo-plan`, `obsidian-markdown`
Conditional: `agent-browser`, `seo-page`, `seo-content`, `seo-geo`, `brand-guidelines`

## SEO audit (`ss-seo`)

Run after target keywords and landing page copy are drafted above — the
per-page checklist verifies the pages that copy will live on.

> **What `ss-seo` may not touch, and why it has to be told.** It arrives with no
> legal context and optimises copy for its own criteria. Two kinds of wording in
> that copy are **not the author's to change**:
>
> - **Mandated verbatim wording** — a phrase `Legal Checklist.md` requires be
>   present exactly as written (a disclosure, a refund term, an AI-authorship
>   notice). Paraphrasing it is itself a departure, even when the paraphrase
>   reads better and even when it superficially matches a prohibited pattern.
> - **A prohibited claim** — which SEO *may* flag, but removal is `marketing`'s
>   call, made against the checklist rather than against a keyword target.
>
> **Mandated wording outranks a prohibition it resembles.** Real instance: a cold
> SEO pass deleted legal's own required phrase because it pattern-matched a banned
> claim variant, and called the deletion the conservative choice. Removing a claim
> is conservative when the claim is ours to make; deleting a required disclosure is
> not conservative, it is non-compliance with better grammar. When the two seem to
> collide, `ss-seo` reports the collision and changes nothing.

### Technical
Valid `sitemap.xml` · Correct `robots.txt` (disallow /admin, /api, /dashboard) · OG image returns 200 + image/png · `llms.txt` present

### Per-page (home, pricing, main feature)
Unique `<title>` · Unique `<meta description>` · OG tags (title, description, image) · JSON-LD schema · Lighthouse SEO ≥95

### Google Search Console
Property verified · `sitemap.xml` submitted

### Output
`docs/strategy/SEO Audit.md` — each check with command + output + status

### Skills to activate
Primary: `seo-technical`, `agent-browser`
Conditional: `seo-audit`*, `seo-schema`*, `seo-geo`*
