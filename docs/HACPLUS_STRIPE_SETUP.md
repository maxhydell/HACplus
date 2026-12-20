# HAC+ Premium — Stripe test-mode setup

## Stripe catalog

- Account: HAC+ (test mode only)
- Product: HAC+ Premium
- Product ID: `prod_VqTGxjidPVDulN`
- Monthly: USD 1.99 / month — `price_1UomK5LJ3VgJZd9kDQk3zn4F`
- Annual: USD 11.99 / year — `price_1UomSFLJ3VgJZd9kXPA2ojGz`
- Trial: 14 days, offered only when the server-side student record has no prior subscription and no prior trial.
- Payment method is collected at Checkout. If no payment method is present at trial end, Stripe cancels the subscription.

## Supabase Edge Function secrets

Set these in Supabase Dashboard → Project Settings → Edge Functions → Secrets. Never commit actual secret values.

- `STRIPE_SECRET_KEY` — Stripe test secret key (`sk_test_...`)
- `STRIPE_WEBHOOK_SECRET` — signing secret for the test webhook destination (`whsec_...`)
- `STRIPE_PRICE_MONTHLY` — `price_1UomK5LJ3VgJZd9kDQk3zn4F`
- `STRIPE_PRICE_ANNUAL` — `price_1UomSFLJ3VgJZd9kXPA2ojGz`
- `HACPLUS_APP_URL` — canonical deployed HAC+ app origin; checkout returns to `/premium`.

Supabase project: `bxwjrorpvgvuhmbevnnq`

## Webhook endpoint

Created and active in Stripe test mode:

- Destination ID: `we_1Uon5OLJ3VgJZd9k1IbRepXU`
- API version: `2024-09-30.acacia`
- Status: Active

Endpoint URL:

`https://bxwjrorpvgvuhmbevnnq.supabase.co/functions/v1/hacplus-stripe-webhook`

Select snapshot events:

- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.payment_failed`

The endpoint verifies the Stripe signature, records event IDs for idempotency, and writes subscription state using the Supabase service role only.

## Stripe branding

- Public-facing checkout brand color: `#243246` (HAC+ navy)
- Accent color: `#A9C9C0` (HAC+ mint)
- HAC+ icon uploaded and selected for hosted checkout; logo preference disabled so the new icon is used rather than the prior account logo.

## Edge Functions

- `hacplus-billing`: validates the HAC+ student access token, creates Checkout sessions, reports server-verified entitlements, and creates Customer Portal sessions.
- `hacplus-stripe-webhook`: verifies and processes Stripe subscription events.
- `hac-fetch`: student login / data function; JWT gateway verification is disabled because its student-login branch uses its own credential validation and access-token scheme. Other privileged paths perform their own authorization.

## Access rules

- Subscription/customer/event tables have RLS enabled.
- Browser roles `anon` and `authenticated` have no direct table privileges.
- Only server-side service-role functions can write subscription state.
- Premium access is granted only for `active` or `trialing` status.
- Stripe test mode remains enabled; do not switch to live keys or live mode until the complete end-to-end test suite passes.
