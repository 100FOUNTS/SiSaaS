# `security` — Security Audit

## Purpose

Systematic pre-deploy security audit. No security item can remain red. Document every check with actual command output.

> SEO audit moved to `marketing` (`ss-seo`, `docs/strategy/SEO Audit.md`) — see `phase-08-marketing-gtm.md`.
> This agent can also run from `implementation` onwards, alongside InsAIts, for early
> detection on stories touching auth, payments, or file uploads.

## Session inputs
`docs/operations/Architecture.md` · `docs/operations/Security Audit.md` (template) · `docs/operations/playbook.md`

## Audit execution order

Run in phases — parallel where noted — then deduplicate findings before reporting:

1. **Reconnaissance** — read `docs/operations/Architecture.md`, map attack surface: auth routes, payment routes, file uploads, external APIs
2. **Static analysis** (parallel) — secret detection + dependency scan + CI/CD config review
3. **Runtime checks** (parallel) — HTTP headers + route protection + injection + rate limiting + CORS
4. **Data layer** — RLS verification + sensitive column audit
5. **Supply chain** — lock file integrity + dependency confusion check
6. **Report** — deduplicate overlapping findings, rank by severity, output `docs/operations/Security Audit.md`

Never report the same finding twice. Severity order: Critical → High → Medium → Low.

## Security checks

### HTTP headers
`curl -skI https://localhost:3000/` — required: X-Frame-Options, X-Content-Type-Options, Referrer-Policy, HSTS, CSP, Permissions-Policy.

### Route protection
`/admin` and `/dashboard` must return 307 or 403 without auth.

### Injection
SQL injection in search field → normal result. XSS in text field → escaped, not executed.

### Rate limiting
11 rapid requests → request 11+ must return 429.

### CORS
Request from `https://evil.com` must be rejected.

### Secret detection — by provider
Scan the full codebase (including `.env.example`, CI configs, build output). Flag any match:

| Provider | Patterns to detect |
|----------|--------------------|
| AWS | `AKIA[0-9A-Z]{16}`, `aws_secret_access_key` |
| GCP | `AIza[0-9A-Za-z\-_]{35}`, service account JSON keys |
| GitHub | `ghp_[a-zA-Z0-9]{36}`, `ghs_`, `github_pat_` |
| OpenAI | `sk-[a-zA-Z0-9]{48}`, `sk-proj-` |
| Stripe | `sk_live_[0-9a-zA-Z]{24}`, `rk_live_` |
| Private keys | `-----BEGIN (RSA\|EC\|OPENSSH) PRIVATE KEY-----` |
| JWT secrets | hardcoded strings assigned to `JWT_SECRET`, `SECRET_KEY`, `SESSION_SECRET` |
| Generic | passwords/tokens/secrets assigned inline in source files |

Check: client bundle (`dist/`, `.next/static/`), git history (`git log -S "sk_live"`), environment variable files checked into version control.

### Supply chain security
- **Lock file integrity**: `package-lock.json` or `yarn.lock` must be committed and match `package.json`. No missing lock file.
- **Dependency confusion**: internal package names must not be publishable on npm without a scope (`@org/name` pattern). Check any package with a short generic name.
- **Typosquatting**: for the 5 most critical dependencies (auth, payments, ORM), verify exact package name against npm registry — flag if a similar-named package exists with recent suspicious activity.
- **Audit**: `npm audit --audit-level=high` — see SCA section for handling unfixed CVEs.

### CI/CD security (GitHub Actions)
- Workflows must not use `pull_request_target` with untrusted code checkout — this allows arbitrary code execution.
- `GITHUB_TOKEN` permissions must be scoped to minimum required (`contents: read` not `write` unless needed).
- Secrets must be injected via `${{ secrets.NAME }}` — never hardcoded in workflow YAML.
- Third-party actions must be pinned to a full commit SHA (`uses: actions/checkout@a5ac7e5`) not a mutable tag.
- Self-hosted runners must not be used on public repositories.

### SCA — dependency CVEs
`npm audit --audit-level=high` — process results:
- **Critical/High with a fix available**: update immediately, re-run tests.
- **Critical/High with NO fix**: assess exploitability — is the vulnerable code path reachable from the app? If yes: workaround required (disable feature, add input sanitization, or replace package). If no: document the decision with reasoning.
- **Medium/Low**: document and accept — do not block the gate.
- Never mark a Critical CVE as "accepted" without a written exploitability assessment.

### Security checklist
RLS on all user data tables · No secrets in client bundle · API spending caps · Webhook signature verification · CORS restricted · Upload MIME validated · No secrets in logs · Lighthouse Accessibility ≥90

## Evidence rule
Every check must show actual command output — not "passed" without proof.

## Output
`docs/operations/Security Audit.md` — each check with command + output + status

## Gate
All security items green ✅ · Lighthouse Accessibility ≥90 ✅

## Security tools
Use the tools defined in `.sisaas/process/stacks.md → section 20 (Security)`. Do not hardcode specific tool names in findings — reference the stack catalog.

### Domain security audit
Run the domain security audit tool from `.sisaas/process/stacks.md → Security Scanning`. Check all items in the pre-launch checklist defined there.

### Dependency audit
```bash
npm audit --audit-level=high
```
Also run the supply chain scanner from `.sisaas/process/stacks.md → Security Scanning` against the codebase.

### Code vulnerability scan
Run the code vulnerability scanner from `.sisaas/process/stacks.md → Security Scanning` on the full codebase. Document findings with actual command output.

## Skills to activate
Primary: `security-review`, `agent-browser`, `ss-security`
Conditional: `systematic-debugging`*, `code-review`*
MCPs: Semgrep — see `.sisaas/process/tooling-by-phase.md`
