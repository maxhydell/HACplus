import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('admin dashboard exposes personalized campaign link controls', () => {
  const admin = read('../../static-frontend/admin/admin.js');
  assert.match(admin, /Personalized Premium links/);
  assert.match(admin, /offer_create/);
  assert.match(admin, /offer_toggle/);
  assert.match(admin, /app\/\?offer=/);
});
test('campaign offers are applied to embedded Premium checkout', () => {
  const billing = read('../../supabase/functions/hacplus-billing/index.ts');
  const workspace = read('../../static-frontend/src/academicWorkspace.js');
  const webhook = read('../../supabase/functions/hacplus-stripe-webhook/index.ts');
  assert.match(billing, /hac_reserve_campaign_offer/);
  assert.match(billing, /subscription_data\[trial_period_days\]/);
  assert.match(billing, /discounts\[0\]\[coupon\]/);
  assert.match(workspace, /offer_slug/);
  assert.match(webhook, /hac_complete_campaign_offer/);
});
test('personalized landing page resolves offer details without exposing Stripe identifiers', () => {
  const page = read('../../static-frontend/app/app.js');
  const endpoint = read('../../supabase/functions/hacplus-offer/index.ts');
  assert.match(page, /campaignSlug/);
  assert.match(page, /hacplus-offer/);
  assert.match(page, /Prepared for/);
  assert.match(endpoint, /display_name/);
  assert.doesNotMatch(endpoint, /stripe_coupon_id/);
});
test('iPhone installation guidance is device-specific and uses the app manifest', () => {
  const page = read('../../static-frontend/app/app.js');
  const html = read('../../static-frontend/app/index.html');
  const rootHtml = read('../../static-frontend/index.html');
  const manifest = read('../../static-frontend/public/site.webmanifest');
  assert.match(page, /iPhone\|iPod/);
  assert.match(page, /Add to Home Screen/);
  assert.match(html, /site\.webmanifest/);
  assert.match(rootHtml, /site\.webmanifest/);
  assert.match(manifest, /"display": "standalone"/);
});
test('campaign database objects are service-role-only with RLS enabled', () => {
  const migration = read('../../supabase/migrations/20261222000000_hacplus_personal_campaign_links.sql');
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on public\.hacplus_campaign_links from anon, authenticated/i);
  assert.match(migration, /hac_reserve_campaign_offer/);
  assert.match(migration, /hac_complete_campaign_offer/);
});
