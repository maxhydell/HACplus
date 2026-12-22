# HAC+ Fix Board

Branch: `hacplus-static-review`  
Production data project: `bxwjrorpvgvuhmbevnnq`  
Last updated: 2026-12-22

Status key: **DONE IN CODE** = implementation committed but still needs a passing build/browser check; **IN PROGRESS** = partial implementation; **BLOCKED / NOT DONE** = must not be represented as working.

## 1. Community service
- [x] Restore Volunteer Hours and Paid Hours from HAC demographics fields: `Comm Service Hours - Volunteer` and `Comm Service Hours - Paid`.
- [x] Fix frontend numeric parsing so the numeric prefix is read correctly.
- [x] Replace prompt-based goal setting with an in-app goal dialog, presets (75 FMS / 100 FAS / 150 Competitive Commitment), and custom goal entry.
- [x] Keep the 100-hour default and progress toward the volunteer-hour goal.
- [ ] Verify the actual volunteer and paid totals against a fresh authenticated HAC sync (requires live browser session).
- [ ] Verify progress delta after a second HAC sync; HAC only exposes totals, not individual hour-entry timestamps.

## 2. Settings appearance and behavior
- [x] Redesign all `.hac-toggle` switches as compact, animated, accessible blue iOS-style controls, including focus and reduced-motion states.
- [x] Restyle the Font selector to match the dark HAC+ theme.
- [x] Stop notification toggles from rerendering/navigating away after a click.
- [x] Keep a settings subpage history stack so Back returns to the page that opened it.
- [ ] Implement actual Face ID/passkey registration and verified unlock. Current Face ID control remains deliberately nonfunctional until a server-verified WebAuthn challenge and recovery flow exist.
- [ ] Verify every toggle across every Settings subsection on mobile and desktop.

## 3. Billing and Premium
- [x] Add the missing server-side Stripe GET helper that caused `stripeGet is not defined`.
- [x] Reconcile subscription status directly against Stripe on status checks instead of trusting stale webhook rows only.
- [x] Use embedded Stripe Checkout session creation and return its client secret to HAC+.
- [x] Route successful checkout returns to Settings → Premium.
- [x] Remove duplicate Premium-page buttons that opened the exact same Billing Center page.
- [x] Add extra padding and overflow protection around embedded checkout and plan cards.
- [ ] Verify live billing data, payment-method listing, add-card SetupIntent, default-card updates, invoice downloads, cancel, and resume with a real browser session.
- [ ] Verify successful payment instantly changes entitlement and displays the Premium member experience (Stripe live API lookup is implemented; end-to-end confirmation still pending).
- [ ] Verify canceled-member card and monthly/yearly plan cards never overlap at narrow and wide viewport sizes.
- [ ] Verify embedded Checkout mounts correctly with the Stripe account's active API version and the configured publishable key.
- [ ] Verify the checkout success page's confetti and Premium benefits/welcome state, then provide a clear route back to Home.
- [ ] Test subscription state for active, trialing, cancel-at-period-end, canceled, past-due, and no-subscription accounts.

## 4. Grades and course list
- [x] Make the course detail hero use the exact HAC-reported course average, matching the course-list source of truth; stop recomputing a separate 70/30 quarter estimate for the headline.
- [ ] Verify every course list/detail average against the same fresh HAC snapshot, including the reported Calculus 93 vs 96 discrepancy.
- [x] Hide the hold-to-delete affordance until its course row is deliberately revealed.
- [ ] Review the supplied course screen recording for the transient delete affordance. The referenced recording was not available in the current attachment context, so visual verification remains pending.
- [ ] Confirm the HAC source average selector remains populated and no fallback calculation silently overrides it.

## 5. Referrals
- [x] Replace the placeholder copy glyph with a proper inline copy icon.
- [x] Make the referral progress track use the full width of its card.
- [ ] Build persistent referral-code attribution for users arriving with `?ref=` and retain it through HAC sign-in.
- [ ] Add a referral-code field/confirmation during first HAC sign-in for users who do not arrive through a share link.
- [ ] Implement the referral database tables, secure attribution, anti-self-referral checks, and verified qualifying-referral counts. Current database inspection found no referral tables.
- [ ] Make share links resolve to a valid new-user attribution flow and test a full referral from link open through successful sign-in.
- [ ] Apply the stated 30-day reward per qualifying referral and 90-day reward at three qualifying referrals automatically; this is not active yet.
- [ ] Replace preview copy with live progress only after the service is verified.

## 6. Premium feature access
- [x] Add an upsell gate to the Predict control so non-members see a Premium/free-trial prompt rather than entering prediction mode.
- [ ] Audit every advertised Premium feature and gate each entry point, not only Predict.
- [ ] Verify entitlements server-side for any premium-only data/action; a frontend-only lock is not security.
- [ ] Verify active members and eligible trial members receive all features immediately.

## 7. Release and QA
- [ ] Wait for the latest GitHub Pages workflow to finish; successive pushes can cancel earlier runs.
- [ ] Fix any build/test failures and rerun until the latest commit passes.
- [ ] Browser-test all changed paths on desktop and mobile; no live browser interaction has been performed in this pass.
- [ ] Confirm the deployed Pages asset version matches the final commit before calling the work live.

## Known constraints
- HAC's demographics page supplies aggregate volunteer/paid totals, not individual service-hour records or entry timestamps.
- Face ID cannot be truthfully marked complete without implementing server-verified WebAuthn/passkey challenges and account recovery.
- Referral rewards cannot be claimed as active until referral persistence, validation, and reward application exist.
