# Tooling by phase — MCPs, skills and CLIs

> What each phase actually needs, what it costs, and when it gets installed.
> `.sisaas/mcp-configs/sisaas-mcps.json` holds the configurations; this file holds the
> decisions.

---

## The cost rule

Three buckets, and the boundary is **whether a founder can start today without
paying**:

| Bucket | What goes in it | When it is installed |
|---|---|---|
| **Fixed** | Free outright, or a recurring free tier big enough for real use | `preflight` |
| **Optional — recommended** | Paid, but with a free tier you can work inside first | When its phase arrives and the founder decides |
| **Excluded from the default set** | No recurring free tier. A trial credit is not a tier | Never automatic. Named with its price so the decision is informed, never silently assumed |

**Why the third bucket exists at all:** a harness that cannot run until someone
funds an account is not a harness, it is a sales page. Every phase that would use
paid data has a degraded path, and taking it is a recorded decision — not a
failure.

---

## Harness 1 — phases 0 to 10

These phases research, decide and write. They touch almost no infrastructure, so
the tooling is thin on purpose.

### Fixed set — everything here is free

| Phase | What it needs | Tool | Kind | Cost |
|---|---|---|---|---|
| **0** | repo, PRs | `gh` + `github` | CLI + MCP | free |
| **0** | verify the contracts | `check-skill-contract.js` · `check-mcp-contract.js` | CLI | free |
| **1** | read the founder's material | `Read` (PDF and images natively) | built-in | free |
| **1** | material in Drive or Notion | user-scope connectors | MCP | free |
| **1** | pages the founder points at | `defuddle` → `agent-browser` | skill | free |
| **1** | an existing codebase | `/ss-audit` | skill | free |
| **2** | search | `WebSearch` + `tavily` | built-in + MCP | free · 1k credits/mo |
| **2** | **read competitor pages** | **Jina Reader via `WebFetch`** | built-in | **free** |
| **2** | pages that block scraping | `agent-browser` | skill | free |
| **3** | — | `writing-plans` · `brainstorming` | skills | free |
| **4** | library docs, correct versions | `context7` | MCP | free · 1k calls/mo ⚠️ |
| **4.5** | design system | `frontend-design` · `brand-identity` · `accessibility` | skills | free |
| **5–6** | structure | `ss-backlog` · `writing-plans` | skills | free |
| **7** | regulatory research | `WebSearch` · `defuddle` · `agent-browser` | built-in + skills | free |
| **8** | **SEO on your own site** | **`seo-google`** | skill | **free** |
| **8** | copy, GTM | `copywriting` · `seo-plan` | skills | free |
| **9–10** | — | nothing external | | |

**`definition`, `backlog`, `business`, `refinement` and `viability` need no external tooling at all.** They consume what
earlier phases produced. Adding a server for them would be tools looking for a
job.

### Optional — recommended when the phase justifies it

| Tool | Phase | Cost | What it buys | Without it |
|---|---|---|---|---|
| `dataforseo` | 2, 8 | **$50 minimum prepaid** | competitor SERP positions, their backlinks, volumes for keywords you do not rank for | `seo-google` covers your own site for free and from a better source. The competitive comparison becomes a recorded gap |
| `figma` | 4.5 | **paid Figma seat** | reading a design system that already exists | `design` builds tokens from the brand, which is the normal path anyway |

Both are **excluded from the default set** under the cost rule: neither has a
recurring free tier. DataForSEO's $1 trial credit is a sample, not a tier.

They stay documented rather than deleted because when they *are* justified,
nothing free replaces them — and that is exactly the fact a founder needs before
deciding.

---

## Replacing Firecrawl

Firecrawl was Tier 1, then Tier 2, then dropped. What replaced it is better and
free.

**Jina Reader — no install, no key, no account:**

```
WebFetch  https://r.jina.ai/https://competitor.com/pricing
```

Prepend `r.jina.ai/` to any URL and it comes back as clean markdown. Verified
working with plain `WebFetch` and no credentials.

**The order to try, for `market` and `legal`:**

```
1. WebFetch directly              simplest, works on most pages
2. r.jina.ai/<url>                when the page is JS-heavy or the markup is noise
3. agent-browser                  when the site blocks fetching (Meta Ad Library returns 403)
4. Known Gaps                     when none of the above yields signal — a valid gate state
```

**Considered and not adopted:** `Crawl4AI` (Apache-2.0, free, wraps Playwright,
excellent) — it needs a Python install and a runtime to manage, and steps 1–3
above already cover what phases 2 and 7 actually do. Reach for it if a project
makes crawling *at volume* central, which is a stack decision for `architecture` and not
a harness default.

---

## Harness 2 — phase 11 onward

Two lists, because the second one **cannot be known before `architecture` decides the
stack**.

### Fixed — installed at the Transition Gate

| Tool | Phase | Kind | Cost |
|---|---|---|---|
| `github` | 11, 14 | MCP | free |
| `playwright` | 12, 14 | MCP | free |
| `semgrep` **CLI** | 13 + CI | CLI | free |
| `semgrep` MCP | 13 | MCP | free |
| `sentry` | 14, 16 | MCP | free · 5k errors/mo |
| `posthog` | 16 | MCP | free · 1M events/mo |
| `accessibility` · `posthog-instrumentation` | 11 | skills | free |
| `systematic-debugging` · `verification-before-completion` | 12 | skills | free |
| `security-review` · `seo-technical` | 13 | skills | free |

### Stack-dependent — decided in `architecture`, installed at `implementation`

`architecture` records the stack. That decision determines this list, and **nothing
before `architecture` can**. Installing it earlier means guessing.

| If the stack includes | Install |
|---|---|
| Supabase | `supabase` MCP · `supabase-postgres-best-practices` |
| Next.js on Vercel | `vercel-react-best-practices` |
| Stripe | `stripe` (user-scope connector) · `stripe-payments` skill |
| n8n | the four `n8n-*` skills |
| Odoo | `odoo-19` · `odoo-development` |
| Python / FastAPI | `fastapi-python` |
| Go | `golang-backend-development` |
| Custom CI/CD or IaC | `devops-engineer` |
| An existing codebase | `legacy-modernizer` |

### The discovery step — `implementation`, before the first story

The table above is what is known. **A stack can name something not on it**, and
the answer then is to look rather than improvise:

1. Run `/find-skills` with the stack from `Architecture.md`
2. Search for an **official** MCP server for each major stack component — first
   party beats community, and a maintained community server beats an abandoned
   official one. `@modelcontextprotocol/server-github` was archived for over a
   year while this repo still pointed at it; being official is not the same as
   being alive
3. Apply the cost rule: free or free-tier → install now; paid → present it with
   its price and let the founder decide; no free tier → name it and move on
4. Add whatever you install to `sisaas-mcps.json` **and** declare it in the agent
   that uses it, then run `node .sisaas/scripts/check-mcp-contract.js`. A server added to
   one side only is the drift that check exists to catch

**Do not install speculatively.** Every active server costs tool-selection
quality, and three to six is the working range. A server for a capability this
project will never call makes the agent slightly worse at choosing among the ones
it does call.

---

## Skills internas de SiSaaS

No se instalan: viajan dentro del plugin. Por eso no están en
`skills-manifest.json`, que es el contrato de las **externas**.

### Comandos globales — funcionan antes de que el proyecto exista

| Comando | Qué hace |
|---|---|
| `/ss-new <nombre>` | inicializa un proyecto |
| `/ss-run [N]` | corre la fase actual o una específica |
| `/ss-status` | fases, gates, herramientas salteadas, claves faltantes |
| `/ss-learn` | patrones entre proyectos, propuestas de mejora al harness |

### Por fase

| Skill | Fase |
|---|---|
| `ss-discover` | antes de `preflight` — descubrimiento de consultoría |
| `ss-audit` | cualquiera — onboarding de un código existente |
| `ss-market-research` | 2 |
| `ss-architecture` · `ss-clean-arch` | 4 |
| `ss-backlog` | 5 |
| `ss-sdd` | 11 |
| `ss-security` | `security` |
| `ss-seo` | `marketing` |
| `ss-solution-design` · `ss-harness-apply` | Harness 2 |
| `ss-learn` | después de `deploy` |

---

## Dónde está cada cosa

Esta era la parte que más había derivado: tres archivos decían qué necesita cada
fase, y dos estaban viejos. Ahora hay una fuente por pregunta:

| Pregunta | Fuente | Verificada por |
|---|---|---|
| ¿Qué skills externas existen y de dónde salen? | `skills-manifest.json` | `check-skill-contract.js` |
| ¿Qué servidores MCP hay, con qué costo? | `.sisaas/mcp-configs/sisaas-mcps.json` | `check-mcp-contract.js` |
| ¿Qué necesita cada fase, y cuándo se instala? | **este archivo** | — |
| ¿Qué skills declara un agente? | el propio agente, en `## Skills to activate` | `check-skill-contract.js` |

**Ningún otro archivo debe listar skills o MCPs por fase.** `skill-registry.md` y
`skills-mcps.md` hacían exactamente eso y terminaron anunciando seis skills
eliminadas, servidores sin configurar, y nombres que no existen en ningún lado —
sin que nada lo detectara, porque una lista en prosa no tiene checker.

---

## What this costs, end to end

**$0.** Every fixed tool in both harnesses is free or has a free tier a real
project stays inside.

The only money is `dataforseo` for competitive SEO and a Figma seat for importing
an existing design system — both optional, both with a documented path that does
not need them.

Worth watching: **`context7` cut its free tier ~83% in January 2026**, to 1,000
calls per month. Its failure mode is quiet — the agent stops getting real
documentation and starts guessing at APIs. If `implementation` is long and code begins
referencing methods that do not exist, check that quota before debugging the
model.
