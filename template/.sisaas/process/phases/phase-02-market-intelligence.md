# `market` — Market Intelligence

## Purpose

Research the market with non-negotiable minimums. Without this, `viability` has no evidential foundation.

## Session inputs
`docs/strategy/Idea Description.md`

## Non-negotiable minimums

### Competitors
- **5 direct** — same problem, same user, similar solution
- **3 indirect** — same problem, different solution
- Per competitor: name, URL, pricing model, what they do well, what they DON'T do, funding status
- **3 real user complaints** from App Store reviews, G2, Capterra, Reddit — these are opportunity signals

### Paid media intelligence
- Top 3 direct competitors checked in Meta Ad Library + Google Ads Transparency Center
- For each: active ads (yes/no), primary message angle, target audience signals, spend tier (Low/Med/High)
- If competitors are actively spending on paid ads → this is a willingness-to-pay signal: document it as evidence for `viability`'s Business Model criterion

### Market size (TAM/SAM/SOM)
- TAM: total addressable market — cite source or methodology
- SAM: apply geographic and segment filter — show the math
- SOM: realistic first-year target — state the assumption
- Rough estimates acceptable. No numbers = `viability` blocked.

### Market trend
- Growing / stable / contracting — with evidence (reports, funding activity, search trends)

### Positioning conclusion
- Compete vs alliance opportunity
- What to adopt from competitors
- What to avoid

## Research strategy
Use `dispatching-parallel-agents` to parallelize:
- Agent A: direct competitors 1–3
- Agent B: direct competitors 4–5 + indirect 1–3
- Agent C: TAM/SAM/SOM + trend research

## Output
`docs/strategy/Market Intelligence.md`

## Gate
5 direct competitors ✅ · 3 indirect ✅ · TAM/SAM/SOM with source ✅ · 3 real user complaints ✅ · Market trend with evidence ✅ · Funding status of main competitors ✅ · Positioning conclusion ✅ · Paid media intelligence (top 3 competitors, spend tier) ✅

## Skills to activate
Primary: `ss-market-research`, `dispatching-parallel-agents`, `agent-browser`, `obsidian-markdown`
Conditional: `seo-dataforseo`, `seo-competitor-pages`, `defuddle`
