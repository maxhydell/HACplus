# HAC+ Premium — Stripe LIVE setup

## Stripe catalog (LIVE mode — do not recreate)

- Account: `acct_1Q8h7wLJ3VgJZd9k`
- Product: HAC+ Premium — `prod_VqTXBfAYmlcIiK`
- Monthly: USD 1.99 / month — `price_1Uop7ZLJ3VgJZd9k9ZfeyDt8`
- Annual: USD 11.99 / year — `price_1Uop7aLJ3VgJZd9k5DpHK8E5`
- Trial: 14 days, offered only when the server-side student record has no prior subscription and no prior trial.
- Payment method is collected at Checkout. If no payment method is present at trial end, Stripe cancels the subscription.

## Supabase Edge Function secrets

Set these in Supabase Dashboard → Project Settings → Edge Functions → Secrets. Never commit actual secret values.

- `STRIPE_SECRET_KEY` — Stripe LIVE secret key (`sk_live_...`)
- `STRIPE_WEBHOOK_SECRET` — signing secret for the LIVE webhook endpoint (`whsec_...`)
- `STRIPE_PRICE_MONTHLY` — `price_1Uop7ZLJ3VgJZd9k9ZfeyDt8`
- `STRIPE_PRICE_ANNUAL` — `price_1Uop7aLJ3VgJZd9k5DpHK8E5`
- `HACPLUS_APP_URL` — `https://maxhydell.github.io/HACplus`

Supabase project: `bxwjrorpvgvuhmbevnnq`. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically to Edge Functions.

## Webhook endpoint (LIVE — do not create a duplicate)

- Endpoint ID: `we_1Uop7fLJ3VgJZd9kiP7cFwTN`
- Endpoint URL: `https://bxwjrorpvgvuhmbevnnq.supabase.co/functions/v1/hacplus-stripe-webhook`
- Events: `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed`

The endpoint verifies the Stripe signature, rejects non-live events, records event IDs for idempotency, and writes subscription state using the Supabase service role only.

## Edge Functions

- `hacplus-billing`: validates the HAC+ student access token, creates Checkout sessions, reports server-verified entitlements and trial eligibility, blocks duplicate active subscriptions, and creates Customer Portal sessions. `verify_jwt = false` because it validates the opaque HAC+ token itself.
- `hacplus-stripe-webhook`: verifies and processes Stripe subscription events. `verify_jwt = false` because Stripe sends no Supabase JWT; the Stripe signature is the authentication.

## Access rules

- Subscription/customer/event tables have RLS enabled.
- Browser roles `anon` and `authenticated` have no direct table privileges.
- Only server-side service-role functions can write subscription state.
- Premium access is granted only for `active` or `trialing` status.

## Promo codes

Codes are entered in HAC+ (not Stripe Checkout) and validated server-side against the selected plan, then applied as Stripe coupons with matching IDs. Monthly codes discount for 1 month; yearly codes discount for 12 months; full price after that.

- Monthly: `HAC20` (20%), `HAC50` (50%), `FREEHAC` (100%)
- Yearly: `HACPLUS20` (20%), `HACPLUS50` (50%), `HACPLUSFREE` (100%)
