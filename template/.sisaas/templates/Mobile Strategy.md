---
phase: architecture
generated_by: ss-architecture
---

# Mobile Strategy

> Generated in `architecture` when the MVP requires a native mobile app or a formal mobile decision.

## Brief

> ≤2 KB. State: what this document concluded (its 3–5 load-bearing conclusions,
> with figures and evidence grade), what it needs from downstream, and — on a
> re-run — what changed. This is the only section a later phase is required to read.

## Decision

**Mobile approach:** <!-- PWA / React Native / Expo / Native iOS+Android / Web-only (no native) -->
**Rationale:** <!-- Why this approach over the alternatives -->

## Approach comparison

| Option | Build cost | Time to market | UX quality | Distribution | Chosen? |
|--------|-----------|---------------|-----------|-------------|---------|
| PWA | Low | Fast | Good | Web | |
| React Native / Expo | Medium | Medium | Native-like | App stores | |
| Native (Swift + Kotlin) | High | Slow | Best | App stores | |
| Web-only MVP | Lowest | Fastest | Web | Web | |

## If PWA

- [ ] Service Worker configured
- [ ] Web App Manifest with icons and theme color
- [ ] `display: standalone` in manifest
- [ ] Install prompt handled
- [ ] Offline fallback page
- [ ] Push notifications via Web Push API + VAPID key

## If React Native / Expo

**Framework:** Expo (managed workflow recommended unless native modules required)

**Timeline relative to web launch:**
- Web MVP: Month [N]
- Mobile beta: Month [N+X]
- App store launch: Month [N+Y]

**App store requirements:**
- [ ] Apple Developer Account ($99/year) — review takes 1–7 days
- [ ] Google Play Console ($25 one-time) — review takes 3–7 days
- [ ] Privacy policy URL required by both stores
- [ ] App icons: 1024×1024 (iOS) + adaptive icon (Android)

**Key decisions:**
- Navigation: Expo Router (file-based) vs React Navigation
- State: same as web (Zustand) or separate
- Auth: same Supabase session shared via SecureStore
- Push: Firebase FCM + Expo Notifications

## Feature parity with web MVP

| Feature | Web | Mobile | Notes |
|---------|-----|--------|-------|
| Auth | ✅ | | |
| Core feature | ✅ | | |
| Billing | ✅ | ⚠️ | In-app purchase rules apply |
| Push notifications | — | ✅ | Mobile advantage |

## App store billing note

Apple takes 30% (15% for small developers) on in-app purchases. Consider web-only billing for subscriptions to avoid this, linking to a web checkout from the app.
