# `legal` — Legal & Compliance Pre-Launch

## Purpose

Review product type, regulated domain, data handled, and business model. Generate a specific legal checklist — not generic, tailored to this product.

## Session inputs
`docs/strategy/Project Definition.md` · `docs/operations/Architecture.md`

## Areas to audit (adapt to product)

### Always required
- Legal structure: entity type, directors, shareholding
- IP Assignment Deed if co-founders or contractors
- Privacy Policy aligned to jurisdiction
- Cookie Policy · Terms & Conditions

### Data & privacy
- Data retention policy · Breach notification · User consent · Cross-border data transfer rules

### Regulated domains (check which apply)
Financial services · Healthcare/medical · Immigration/visa · Education for minors · Food/beverage · Real estate

### Payments
PCI DSS considerations · Tax obligations by market (GST, VAT, sales tax)

### Employment
Contractor agreements · Employee agreements

### IP
Product name trademark search · Domain availability · Open source license compliance

### R&D Register (Australian projects)
Register eligible R&D activities from day one of development for the R&D Tax Incentive (up to 43.5% refund on R&D spending). Document: experiment conducted, hypothesis tested, result obtained.

### Compliance cost
Total estimated cost to implement legal minimum — is it absorbable with current runway?

## Legal blocker rule
No legal blocker can exist without an identified mitigation and a responsible person.

## Output
`docs/strategy/Legal Checklist.md` · `docs/strategy/R&D Register.md` (if applicable)

## Gate
Legal structure defined ✅ · Privacy Policy and T&C identified ✅ · Regulated domain audited ✅ · Compliance cost estimated ✅ · Cost absorbable ✅ · R&D Register started if applicable ✅ · No blocker without mitigation ✅

## Skills to activate
Primary: `agent-browser`, `obsidian-markdown`
Conditional: `defuddle`, `dispatching-parallel-agents`
