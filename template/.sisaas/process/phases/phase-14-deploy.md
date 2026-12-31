# `deploy` — reference sections

> Reference sections only, opened by `ss-deploy`. The phase itself is defined by its agent and by
> `.sisaas/CHECKPOINTS.md`; if this file and either of them disagree, they win.

## Step 0 — Deploy platform selection

Confirm the deploy platform from `.sisaas/process/stack-default.md` or `.sisaas/process/stacks.md → section 21 (Deploy)`.

```
Uses PPR / cacheComponents / advanced Edge Functions? → Vercel Pro
No advanced features + commercial? → Cloudflare Pages (default)
VPS exists? → Coolify ($0 marginal)
```

Adjust the deploy sequence in `ss-deploy` to the selected platform.
