import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const main = await readFile(new URL('../../static-frontend/src/main.js', import.meta.url), 'utf8');
const config = await readFile(new URL('../../static-frontend/src/config.js', import.meta.url), 'utf8');
const vite = await readFile(new URL('../../static-frontend/vite.config.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../../static-frontend/index.html', import.meta.url), 'utf8');
test('production entry is a neutral sign-in screen; no synthetic dashboard fallback', () => {
  assert.match(main, /function renderLogin/);
  assert.match(main, /School account access only/);
  assert.match(main, /if \(!configReady\(\)\) \{ renderLogin/);
  assert.doesNotMatch(main, /initialSnapshot|createMockSnapshot|Sample Student|synthetic-grade-model/);
  assert.match(html, /Grade Dashboard/);
});
test('Microsoft Entra is the only OAuth provider and uses Supabase PKCE', () => {
  assert.match(main, /provider: 'azure'/);
  assert.match(main, /flowType: 'pkce'/);
  assert.doesNotMatch(main, /provider: 'google'|signInWithPassword|signInWithOtp|magic.?link/i);
  assert.match(config, /entraProviderConfigured/);
});
test('exact owner binding is checked before any protected snapshot query', () => {
  assert.match(main, /rpc\('bridge_is_owner'/);
  assert.match(main, /from\('protected_snapshot_head'\)/);
  assert.match(main, /from\('protected_snapshots'\)/);
  assert.match(main, /cache-control.*no-store/);
});
test('provider tokens are stripped from persisted browser session and no secret is bundled', () => {
  assert.match(main, /delete parsed\.provider_token/);
  assert.match(main, /delete parsed\.provider_refresh_token/);
  assert.doesNotMatch(main, /service_role|SNAPSHOT_WRITER_TOKEN|SUPABASE_SERVICE_ROLE_KEY/);
});
test('static subpath is explicit and rejects wildcard/traversal-like base paths', () => {
  assert.match(vite, /VITE_BASE_PATH/);
  assert.match(vite, /base\.includes\('\.\.'\)/);
  assert.match(config, /callbackUrl === new URL\(c\.basePath/);
});
test('refresh is manual and mobile hold remains passive and approximately 1.5 seconds', () => {
  assert.match(main, /addEventListener\('click', refresh\)/);
  assert.match(main, /setTimeout\(\(\) => \{ holdTimer = null; holdStartY = null; refresh\(\); \}, 1500\)/);
  assert.match(main, /\{ passive: true \}/);
  assert.doesNotMatch(main, /setInterval|preventDefault\(/);
});
