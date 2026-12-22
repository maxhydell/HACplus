# HAC+ Fix Board

Branch: `hacplus-static-review`  
Production data project: `bxwjrorpvgvuhmbevnnq`  
Last updated: 2026-12-22

Status key: **DONE IN CODE** = implementation committed but still needs a passing build/browser check; **IN PROGRESS** = partial implementation; **BLOCKED / NOT DONE** = must not be represented as working.

## 1. Community service
- [x] Restore Volunteer Hours and Paid Hours from HAC demographics fields: `Comm Service Hours - Volunteer` and `Comm Service Hours - Paid`.
- [x] Fix frontend numeric parsing so the numeric prefix is read correctly.
- [x] Fix the original HAC demographics parser to stop volunteer/paid-hours extraction at the numeric value, excluding trailing Lottery Results / page scripts; corrected an over-escaped numeric regex and deployed `hac-fetch` v43. The existing regression test covers both totals.
- [x] Replace prompt-based goal setting with an in-app goal dialog, presets (75 FMS / 100 FAS / 150 Competitive Commitment), and custom goal entry.
- [x] Keep the 100-hour default and progress toward the volunteer-hour goal.
- [x] Fix goal-save to rerender the existing Attendance tab instead of navigating Home.
- [x] Add a Remove goal action that clears the custom goal and restores the 100-hour default.
- [ ] Verify the actual volunteer and paid totals against a fresh authenticated HAC sync (requires live browser session). The v43 parser fix addresses the confirmed zero-on-refresh bug; the actual account values still need a live sync.
- [ ] Verify progress delta after a second HAC sync; HAC only exposes totals, not individual hour-entry timestamps.

## 2. Account information
- [x] Display `Academy` instead of the raw House/Team field.

## 3. Settings appearance and behavior
- [x] Redesign all `.hac-toggle` switches as compact, animated, accessible blue iOS-style controls, including focus and reduced-motion states.
- [x] Restyle the Font selector to match the dark HAC+ theme.
- [x] Replace the oversized toggle geometry with a globally scoped compact switch that applies to Settings rows and nested settings controls.
- [x] Add seven premium font families (Inter, Manrope, DM Sans, Space Grotesk, Outfit, Nunito, Lora); system default remains free.
- [x] Gate premium font selection, accent-color editing, and custom grade-color editing behind Premium entitlement.
- [x] When Premium entitlement is inactive or expires, reset premium-only font, accent, and grade-color preferences to their default values and persist the reset.
- [x] Move the Premium label beside the Font style heading, remove Premium suffixes from individual font choices, improve selector sizing/contrast, and add a Grade colors reset-to-default button.
- [x] Persist accent color on both live color-picker input and final change events.
- [x] Keep theme selection on the Themes screen and add a Reset theme to default action.
- [x] Apply theme palette tokens to the full page canvas/background, not only cards and overlays.
- [x] Stop notification toggles from rerendering/navigating away after a click.
- [x] Keep a settings subpage history stack so Back returns to the page that opened it.
- [ ] Implement actual Face ID/passkey registration and verified unlock. The switch is intentionally left off and the Security page explains that secure enrollment is not yet available; no fake biometric protection is enabled.
- [ ] Verify every toggle across every Settings subsection on mobile and desktop; automated CSS/code changes are committed, visual confirmation remains pending.

## 4. Billing and Premium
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

## 5. Grades and course list
- [x] Make the course detail hero use the exact HAC-reported course average, matching the course-list source of truth; stop recomputing a separate 70/30 quarter estimate for the headline.
- [ ] Verify every course list/detail average against the same fresh HAC snapshot, including the reported Calculus 93 vs 96 discrepancy.
- [x] Hide the hold-to-delete affordance until its course row is deliberately revealed.
- [ ] Review the supplied course screen recording for the transient delete affordance. The referenced recording was not available in the current attachment context, so visual verification remains pending.
- [ ] Confirm the HAC source average selector remains populated and no fallback calculation silently overrides it.

## 6. Referrals
- [x] Replace the placeholder copy glyph with a proper inline copy icon.
- [x] Make the referral progress track use the full width of its card.
- [x] Capture `?ref=` before sign-in and retain it in local storage through the HAC+ session.
- [x] Add an optional referral-code field to the sign-in screen for users who do not arrive through a share link.
- [x] Create referral-code, referral-attribution, and Premium-grant tables with RLS enabled and no direct client policies; server-side function resolves HAC+ session tokens, prevents self-referrals, and only accepts recently created accounts.
- [x] Connect referral share links and code entry to the referral Edge Function; live end-to-end attribution still needs browser testing.
- [x] Issue server-side 30-day Premium grants to qualifying referred accounts and 90-day grants to referrers at each multiple of three; billing status now honors active grants.
- [x] Replace preview progress with live referral counts, milestone progress, and earned reward-day totals from the server.

## 7. Premium feature access
- [x] Gate Predict, add-predicted, and edit-predicted entry points so non-members see a Premium/free-trial prompt rather than entering prediction mode.
- [x] Audit the active app controls: Predict, add-predicted, and edit-predicted are all gated. Other listed Premium benefits do not currently have active interactive entry points in this build; audit again when implemented.
- [x] Add server-issued referral Premium grants to the billing entitlement response; continue auditing any future premium-only backend endpoints.
- [ ] Verify active members and eligible trial members receive all features immediately.

## 8. Release and QA
- [ ] Wait for the latest GitHub Pages workflow to finish; successive pushes can cancel earlier runs.
- [ ] Fix any build/test failures and rerun until the latest commit passes.
- [ ] Browser-test all changed paths on desktop and mobile; no live browser interaction has been performed in this pass.
- [ ] Confirm the deployed Pages asset version matches the final commit before calling the work live.

## Known constraints
- HAC's demographics page supplies aggregate volunteer/paid totals, not individual service-hour records or entry timestamps.
- Face ID cannot be truthfully marked complete without implementing server-verified WebAuthn/passkey challenges and account recovery.
- Referral rewards now have persistence, new-account attribution checks, anti-self-referral checks, and server-side Premium grant issuance in production; end-to-end flow still requires browser testing.
