# `preflight` — Pre-flight

## Purpose

Detect and install any missing skills and MCPs before project work begins. This phase is stack-agnostic — always identical regardless of the final product architecture.

## What to verify and install

### Skills — Set A (Research)
Check if installed, install if missing. Reference: `.sisaas/process/tooling-by-phase.md`.

```bash
# Verify custom skills
ls ~/.claude/skills/ | grep ss-

# Install if missing
sisaas skills install

# Verify built-in skills are available
/find-skills brainstorming
```

### MCPs — Tier 1 (configure as needed)
Tier 1: Tavily · Context7 · Firecrawl · DataForSEO · GitHub · Supabase
Tier 2 (activate only when their phase begins): Playwright · Sequential-thinking

Pre-configured server definitions live in `.sisaas/mcp-configs/sisaas-mcps.json`. To connect one:
1. Copy the entries you need into `.mcp.json` at the project root.
2. Keep keys OUT of `.mcp.json` — it is committed. Write `"${TAVILY_API_KEY}"` there, put the value in `.env.local` (gitignored), and export it in the environment Claude Code starts from. `.sisaas/scripts/check-mcp-secrets.js` fails a literal key in CI and pre-commit.
3. Restart/reload Claude Code — MCP servers connect at session start.
4. Run `/mcp` to verify connected status.

Missing keys are not blockers — add the tool to `state.json.skipped_tools` and proceed in degraded mode (`agent-browser`/WebSearch as fallback).

### Git & GitHub
- `git config user.name` and `user.email` configured
- GitHub repository created and remote connected
- `.gitignore` includes: `.env*`, `node_modules/`, `.next/`, `dist/`

## What does NOT happen in this phase
- No project questions
- No competitor research
- No stack decisions
- No document generation beyond `docs/operations/Environment Setup.md`

## Output
`docs/operations/Environment Setup.md` — status of each skill, MCP, and git item (✅ / ❌)

## Gate
All Set A skills present ✅ · All Tier 1 MCPs connected ✅ · git configured ✅
Any ❌ must be resolved before `intake` starts.

## Skills to activate
Primary: `obsidian-markdown`
Conditional: `find-skills` (if skills are missing), `fewer-permission-prompts` (first session)
