# `marketing` — Launch content templates

> Read by `ss-marketing` at **Steps 7–9 only**, after the GTM strategy
> (Steps 1–6) is done. These are per-asset writing templates: 4 video scripts,
> 4 carousels, the ad copy, and the launch plan behind it. They are ~120 lines of
> format detail that the strategy steps never need, so they live here rather than
> loading with the agent on every `marketing` invocation.
>
> Brand voice, tone and palette come from `docs/strategy/Brand Guidelines.md`
> (`design`). Every template below inherits them — do not invent a second voice.

---

## Step 7 — Video scripts (`docs/strategy/Video Scripts.md`)

Generate scripts for the 4 essential launch videos.
Every script includes: hook (first 3 words), structure, CTA, and production note.

### Video 1 — Demo / Explainer (60–90 seconds)
The product in action. Show the aha moment in the first 15 seconds.
Structure: Problem → Product → Key feature → Result → CTA
Production note: screen recording + voiceover OR founder on camera. Phone is enough.

### Video 2 — Founder story (30–60 seconds)
Why I built this. Builds trust and personal connection.
Structure: I had this problem → I tried X → It didn't work → So I built [product] → CTA
Production note: founder on camera, single shot, natural lighting. Raw is good.

### Video 3 — Problem video (15–30 seconds)
The pain before the solution. For awareness ads — does NOT show the product.
Structure: Hook (relatable situation) → Amplify the pain → Open loop → CTA to learn more
Production note: can be animated text, stock footage, or founder on camera.

### Video 4 — Feature hero (15–30 seconds)
The single most differentiating feature. For conversion ads.
Structure: Hook (specific pain) → Show the feature solving it → Result → CTA
Production note: screen recording with cursor highlight. No face needed.

---

## Step 8 — Carousels (`docs/strategy/Launch Content.md`, section 1)

Generate the 4 base carousels for LinkedIn/Instagram.
Each includes: slide text, caption copy, and suggested hashtags.

### Carousel 1 — Problem → Solution (6–8 slides)
Slide 1: Hook — the problem in one line (make them stop scrolling)
Slides 2–4: Amplify the problem — specific pain points, relatable situations
Slide 5: The shift — "there's a better way"
Slides 6–7: The solution — how [product] solves it, specific
Last slide: CTA + where to find it

### Carousel 2 — How it works (5–7 slides)
Slide 1: Hook — "How [product] works in X minutes"
Slides 2–5: Step-by-step walkthrough — one feature per slide, specific
Last slide: CTA

### Carousel 3 — Before vs After (6 slides)
Slide 1: Hook — "Before [product] vs After [product]"
Slides 2–5: Contrast pairs — specific before/after for each key pain
Last slide: CTA

### Carousel 4 — Why us (5 slides)
Slide 1: Hook — the core differentiator in one line
Slides 2–4: Three reasons — each with a specific, provable claim (not "we're the best")
Last slide: CTA + social proof element

---

## Step 9 — Ad copy (`docs/strategy/Launch Content.md`, section 2)
(Conditional — only if the founder confirms paid budget is available)

### Meta Ads (Facebook/Instagram)

Generate 3 complete ad variations. Each includes:
- **Headline** (max 40 chars)
- **Primary text** (max 125 chars)
- **Description** (max 30 chars)
- **Audience note** — who to target based on the beachhead market

Variation 1: Pain-focused (call out the problem)
Variation 2: Outcome-focused (show the result)
Variation 3: Social proof-focused (if traction exists, use it)

### Google Search Ads

- 5 responsive headlines (max 30 chars each)
- 3 descriptions (max 90 chars each)
- 5 suggested negative keywords

### LinkedIn Sponsored Content (only if B2B)

- Headline + intro copy for sponsored post
- Target by: job title, company size, industry (based on ICP from `intake`)

## Step 9b — The launch plan behind the copy (same section, right after the copy)

Copy without a launch plan is how a founder burns the first budget learning what a
structure would have told them. This used to live in two third-party skills that
vanished upstream (the manifest records the autopsy); it is native now and stays native.
Write these four blocks into `Launch Content.md` section 2, after the ad copy:

**Structure — one line per platform.**
1 campaign · 2–3 ad sets split by audience (beachhead ICP · lookalike/adjacent ·
retargeting if a pixel has data) · the 3 copy variations from Step 9 inside each set.
Never one ad set with everything in it: when it underperforms, nothing says why.

**Test budget and duration.** A concrete daily figure per ad set from the confirmed
budget, and a test window of 7–14 days or ~50 conversions per set, whichever comes
first. Below that, differences between variations are noise being read as signal.

**The kill/scale rule — write the numbers down before spending.** One primary metric
per platform (Meta: cost per result · Google: conv. rate on clicks · LinkedIn: CPL),
its threshold derived from the unit economics in `docs/strategy/Project Definition.md`
(contribution per customer and target CAC — a lead may cost at most X if contribution is Y;
show the arithmetic). **Not `Business Plan.md`:** `business` runs AFTER `marketing` since the
2026-08-10 reorder, so that file does not exist yet when this step runs — it refines these
numbers later, it does not supply them, and the standing decision: a variation
beyond threshold after the test window is killed, the winner absorbs its budget.
Deciding this now is cheap; deciding it mid-spend is where budgets die.

**Tracking prerequisite — blocks spend, not copy.** Pixel/tag installed and the
conversion event named and test-fired BEFORE the first ad runs. An ad account
spending without a verified conversion event measures nothing and teaches nothing —
if tracking is not live, the plan ships marked *not cleared to spend*, same rule as
the undisclosed-budget state.

---

