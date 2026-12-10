# Growth playbooks — channel templates

Referenced by the `growth` phase (`ss-growth`). **Do not load this file wholesale
at the start of the phase** — read only the section for a channel the founder has
explicitly confirmed in the current-state audit. Every template below must be
customized with the founder's Step 1 answers before it ships; unedited, it is
exactly the generic growth advice the phase forbids.

## Channel playbooks

### 8-week content calendar

Read this section only when the founder has confirmed the primary channel and
publishing frequency.

```markdown
## 8-Week Content Calendar

**Primary channel:** [from Marketing GTM.md]
**Publishing frequency:** [N times/week]

### Week 1 — Launch week
| Day | Content | Format | Caption theme |
|-----|---------|--------|---------------|
| Mon | Founder story video (from the `marketing` phase) | Reel/Short | Why I built this |
| Wed | Problem → Solution carousel (from the `marketing` phase) | Carousel | The pain we solve |
| Fri | Demo video (from the `marketing` phase) | Reel/Short | See it in action |

### Week 2 — Social proof
[Content that builds credibility: testimonials, user results, behind the scenes]

### Week 3 — Education
[Teach something related to the problem — not about the product]

### Week 4 — Feature spotlight
[Feature hero video from the `marketing` phase + written breakdown]

### Week 5 — Community/engagement
[Question post, poll, "what's your biggest challenge with X?"]

### Week 6 — Case study
[If you have a user result, document it as a case study]

### Week 7 — Objection handling
[Address the top 3 reasons people don't buy]

### Week 8 — Launch push
[Limited offer or milestone celebration + CTA to sign up]
```

### Ads optimization loop

Read this section only when the founder has confirmed paid budget.

#### Reading the metrics (week 1–2 after ads launch)

| Metric | Healthy | Needs attention |
|--------|---------|-----------------|
| CTR (Meta) | > 1.5% | < 0.8% |
| CTR (Google Search) | > 3% | < 2% |
| CPC | < $[based on LTV] | > 30% of LTV |
| Landing page conversion | > 3% | < 1% |
| Cost per signup | < 25% of LTV | > 50% of LTV |

#### Optimization decisions

```
CTR is low → problem is the ad creative or headline
  → Test new hook in video or new headline variation
  → Kill the lowest CTR ad after 500 impressions

CTR is good but conversion is low → problem is the landing page
  → Check heatmaps (Hotjar), see where users drop off
  → Test headline or CTA on landing page

Conversion is good but CPA is too high → scale slowly
  → Increase budget 20% every 3 days until CPA degrades
  → Duplicate best ad set with different audience

Everything is working → duplicate, don't change
  → Clone the winning ad set with 2x budget
  → Never change a winning ad
```

#### Weekly review ritual

Every Monday, 15 minutes:
1. Pause ads with CTR < 0.8% (Meta) or < 2% (Google)
2. Scale budget 20% on ads with CPA < target
3. Launch one new creative variation
4. Note what changed and why

### Community building

Read the sub-section matching the primary channel the founder confirmed from
`docs/strategy/Marketing GTM.md`.

#### If the channel is a community (Slack, Discord, Reddit, forum)

```
Week 1–2: Participate, don't promote
  → Answer 3 questions per day in the community
  → Reference your product only when directly relevant

Week 3–4: Share insights, not ads
  → Post a useful breakdown or case study (no CTA)
  → Engage with every comment

Week 5+: Build relationships
  → DM the most active members who engage with your content
  → Offer early access or a 1:1 session — not a sales pitch
```

#### If the channel is LinkedIn

```
Post rhythm: 3x/week
  → 1 educational post (teach something about the problem)
  → 1 behind-the-scenes (building in public)
  → 1 product post (feature, testimonial, or demo)

Engagement: 30 minutes/day
  → Comment on 5 posts from potential users
  → Reply to every comment on your posts within 2 hours
```

#### If the channel is SEO

Document the content plan from `docs/strategy/Marketing GTM.md` SEO section.
Add: internal linking strategy, content update schedule, backlink targets.
