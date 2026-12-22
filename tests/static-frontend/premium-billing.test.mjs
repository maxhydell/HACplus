import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const workspace = readFileSync(new URL('static-frontend/src/academicWorkspace.js', root), 'utf8');
const billing = readFileSync(new URL('supabase/functions/hacplus-billing/index.ts', root), 'utf8');
const webhook = readFileSync(new URL('supabase/functions/hacplus-stripe-webhook/index.ts', root), 'utf8');
const migration = readFileSync(new URL('supabase/migrations/20261220000000_hacplus_stripe_subscriptions.sql', root), 'utf8');

test('Premium page calls the server billing function for status, checkout, and in-app billing data', () => {
  assert.match(workspace, /functions\/v1\/hacplus-billing/);
  assert.match(workspace, /billingRequest\('status'\)/);
  assert.match(workspace, /billingRequest\('checkout'/);
  assert.match(workspace, /billingRequest\('billing_data'/);
  assert.match(workspace, /data-premium-checkout/);
  assert.match(workspace, /data-premium-portal/);
  assert.match(workspace, /data-billing-action/);
  assert.match(workspace, /data-billing-change/);
  assert.match(workspace, /billingRequest\('billing_data'\)/);
  assert.match(workspace, /set_default_payment_method/);
  assert.match(billing, /billing_data/);
  assert.match(billing, /change_plan/);
  assert.match(billing, /set_default_payment_method/);
  assert.match(billing, /invoice_pdf/);
  assert.match(workspace, /data-billing-pdf/);
  assert.match(workspace, /Download PDF/);
  assert.doesNotMatch(workspace, /data-premium-placeholder/);
});

test('billing function resolves the opaque HAC+ access token server-side', () => {
  assert.match(billing, /hac_resolve_student_access/);
  assert.match(billing, /STRIPE_SECRET_KEY/);
  assert.match(billing, /STRIPE_PRICE_MONTHLY/);
  assert.match(billing, /STRIPE_PRICE_ANNUAL/);
  assert.match(billing, /subscription_data\[trial_period_days\]/);
  assert.match(billing, /payment_method_collection/);
  assert.match(billing, /promoCodes/);
  assert.match(billing, /HAC20/);
  assert.match(billing, /FREEHAC/);
  assert.match(billing, /HACPLUSFREE/);
  assert.match(billing, /discounts\[0\]\[coupon\]/);
  assert.match(workspace, /data-premium-promo/);
  assert.match(workspace, /promo_code/);
  assert.match(workspace, /data-premium-promo-error/);
  assert.match(billing, /missing_payment_method/);
  assert.match(billing, /hacplus_stripe_customers/);
  assert.match(billing, /hacplus_subscriptions/);
});

test('webhook verifies Stripe signatures and records events idempotently', () => {
  assert.match(webhook, /stripe-signature/);
  assert.match(webhook, /STRIPE_WEBHOOK_SECRET/);
  assert.match(webhook, /hacplus_stripe_events/);
  assert.match(webhook, /customer\.subscription\./);
  assert.match(webhook, /invoice\.payment_failed/);
});

test('subscription tables are server-only and protected by row-level security', () => {
  assert.match(migration, /hacplus_stripe_customers/);
  assert.match(migration, /hacplus_subscriptions/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/i);
  assert.match(migration, /REVOKE ALL/i);
});

test('Stripe Checkout and Portal return to the real HAC+ single-page app route', () => {
  assert.match(billing, /ui_mode:"embedded"/);
  assert.match(billing, /return_url:\`\$\{appUrl\(\)\}\/\?checkout=success/);
  assert.match(billing, /client_secret:session\.client_secret/);
  assert.match(billing, /async function stripeGet/);
  assert.match(billing, /subscriptions\?customer=/);
  assert.doesNotMatch(billing, /cancel_url:\`\$\{appUrl\(\)\}\/\?checkout=cancelled/);
  assert.match(billing, /return_url:\`\$\{appUrl\(\)\}\/\?billing=return/);
  assert.match(workspace, /checkoutReturn/);
  assert.match(workspace, /data-settings-page="premium"/);
});

test('webhook signature verification awaits the HMAC result and requires live events', () => {
  assert.match(webhook, /await crypto\.subtle\.verify/);
  assert.doesNotMatch(webhook, /signatures\.some/);
  assert.match(webhook, /event\.livemode!==true/);
});

test('billing blocks duplicate active subscriptions and reports trial eligibility', () => {
  assert.match(billing, /already have an active Premium subscription/);
  assert.match(billing, /trial_eligible/);
  assert.match(workspace, /result\.trial_eligible/);
});


test('student billing center is reachable from settings and keeps subscription management inside HAC+', () => {
  assert.match(workspace, /data-settings-page="billing"/);
  assert.match(workspace, /billing:heading\('ACCOUNT BILLING','Billing center'/);
  assert.match(workspace, /data-premium-portal/);
  assert.match(workspace, /data-billing-action/);
  assert.match(workspace, /data-billing-change/);
  assert.match(workspace, /billingRequest\('billing_data'\)/);
  assert.match(workspace, /set_default_payment_method/);
  assert.match(billing, /billing_data/);
  assert.match(billing, /change_plan/);
  assert.match(billing, /set_default_payment_method/);
  assert.match(workspace, /data-billing-empty/);
  assert.match(workspace, /key === 'premium' \|\| key === 'billing'/);
});

test('admin billing center summarizes paid, trial, past-due, and estimated MRR without changing billing APIs', () => {
  const admin = readFileSync(new URL('static-frontend/admin/admin.js', root), 'utf8');
  assert.match(admin, /Billing control center/);
  assert.match(admin, /ESTIMATED GROSS MRR/);
  assert.match(admin, /PAST DUE/);
  assert.match(admin, /hacplus-admin-billing/);
  assert.match(admin, /cancel_now/);
  assert.match(admin, /extend_trial/);
});

test('referral rewards use server-owned codes, new-account attribution, and server-issued grants', () => {
  const referrals = readFileSync(new URL('supabase/functions/hacplus-referrals/index.ts', root), 'utf8');
  const billing = readFileSync(new URL('supabase/functions/hacplus-billing/index.ts', root), 'utf8');
  const main = readFileSync(new URL('static-frontend/src/main.js', root), 'utf8');
  assert.match(referrals, /hac_resolve_student_access/);
  assert.match(referrals, /hacplus_referral_codes/);
  assert.match(referrals, /hacplus_referrals/);
  assert.match(referrals, /hacplus_premium_grants/);
  assert.match(referrals, /owner\.student_id!==studentId/);
  assert.match(referrals, /7\*86400000/);
  assert.match(referrals, /grantDays\(admin,studentId,"referral_friend".*30\)/);
  assert.match(referrals, /grantDays\(admin,String\(owner\.student_id\),"referral_milestone".*90\)/);
  assert.match(workspace, /functions\/v1\/hacplus-referrals/);
  assert.match(workspace, /data-referral-progress-fill/);
  assert.match(workspace, /data-referral-code/);
  assert.match(main, /hacplus.pending-referral.v1/);
  assert.match(main, /hac-referral-code/);
  assert.match(billing, /hacplus_premium_grants/);
  assert.match(billing, /grantActive/);
  assert.match(workspace, /memberPanel\.hidden=!hasSubscription&&!isPremium/);
  assert.match(workspace, /Premium reward active/);
  assert.match(workspace, /result\.premium_grant&&\(!subscription\|\|!\['active','trialing'\]\.includes\(subscription\.status\)\)/);
});

test('community goal save rerenders the correct Home view and all prediction entry points are Premium-gated', () => {
  assert.match(workspace, /serviceGoal=next;write\(SERVICE_GOAL_KEY,serviceGoal\);panel\.querySelector\('\[data-service-goal-dialog\]'\)\?\.remove\(\);show\(activeTab\)/);
  assert.match(workspace, /data-goal-remove/);
  assert.match(workspace, /data-reset-theme/);
  assert.match(workspace, /Premium fonts/);
  assert.match(workspace, /Custom grade colors/);
  assert.match(workspace, /if\(b\.hasAttribute\('data-add-predicted'\)\)\{if\(!isPremiumMember\(\)\)\{showPremiumUpsell\('Grade prediction'\)/);
  assert.match(workspace, /if\(b\.dataset\.editGrade\)\{if\(!isPremiumMember\(\)\)\{showPremiumUpsell\('Grade prediction'\)/);
});
