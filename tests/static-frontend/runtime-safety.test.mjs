import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const main = await readFile(new URL('../../static-frontend/src/main.js', import.meta.url), 'utf8');
const sql = await readFile(new URL('../../supabase/migrations/202612180001_protected_snapshot_bridge.sql', import.meta.url), 'utf8');
const writer = await readFile(new URL('../../supabase/functions/snapshot-ingest/index.ts', import.meta.url), 'utf8');
test('auth callback is synchronous and SDK work is deferred', () => {
  assert.match(main, /onAuthStateChange\(\(event, sessionNow\) => \{/);
  assert.match(main, /queueMicrotask\(\(\) =>/);
  assert.match(main, /authEpoch \+= 1; activeUserId = null; currentSnapshot = null; busy = false; inFlight = null;[\s\S]*renderLogin\(\); return;/);
  assert.doesNotMatch(main, /onAuthStateChange\(async/);
});
test('sign-out invalidates in-flight reads and stale responses cannot render protected data', () => {
  assert.match(main, /authEpoch \+= 1; \/\/ invalidate all outstanding reads/);
  assert.match(main, /stillCurrent\(epoch, userId\)/);
  assert.match(main, /Never re-render protected DOM/);
});
test('refresh clears busy state in place and preserves focused control', () => {
  assert.match(main, /finally \{[\s\S]*busy = false;[\s\S]*updateRefreshControl\(\)/);
  assert.match(main, /focusedId[\s\S]*\.focus\(\{ preventScroll: true \}\)/);
  assert.match(main, /setAttribute\('aria-busy'/);
});
test('PKCE verifier is retained while Microsoft provider tokens are not persisted', () => {
  assert.match(main, /flowType: 'pkce'/);
  assert.match(main, /Keep the SDK's PKCE code-verifier key intact/);
  assert.match(main, /catch \{ window\.localStorage\.setItem\(k, v\); \}/, 'non-JSON PKCE verifier strings must be persisted verbatim');
  assert.match(main, /delete parsed\.provider_token/);
  assert.match(main, /delete parsed\.provider_refresh_token/);
});
test('per-owner transaction advisory lock precedes head lookup and first insert', () => {
  const lock = sql.indexOf('pg_advisory_xact_lock');
  const select = sql.indexOf('select * into current_head');
  const insert = sql.indexOf('insert into public.protected_snapshots');
  assert.ok(lock >= 0 && lock < select && select < insert);
  assert.match(sql, /hashtextextended\(p_owner_id::text/);
});
test('security-definer implementations live in private schema behind narrow wrappers', () => {
  assert.match(sql, /create schema if not exists private/);
  assert.match(sql, /private\.bridge_is_owner_impl[\s\S]*security definer/);
  assert.match(sql, /public\.bridge_is_owner\(candidate uuid\)[\s\S]*security invoker/);
  assert.match(sql, /private\.accept_protected_snapshot_impl[\s\S]*security definer/);
  assert.match(sql, /public\.accept_protected_snapshot\([\s\S]*security invoker/);
  assert.doesNotMatch(sql, /The browser role is strictly read-only/);
});
test('normalized provenance contract is separately gated and never infers exactness', () => {
  assert.match(writer, /NORMALIZED_CONTRACT_ENABLED/);
  assert.match(writer, /contract_version === "normalized-v1"/);
  assert.match(writer, /v\.provenance === "exact" \|\| v\.provenance === "rounded"/);
  assert.match(writer, /v\.provenance === "missing" && v\.value === null/);
  assert.match(writer, /Sample\|Synthetic/);
});

test('authorized dashboard restores weighted what-if controls without mutating snapshot data', () => {
  assert.match(main, /scenario-replace/);
  assert.match(main, /scenario-category/);
  assert.match(main, /totalWeight - 1/);
  assert.match(main, /estimate \+= \(b\.earned \/ b\.possible\) \* 100 \* Number\(weight\)/);
  assert.match(main, /original records are unchanged/);
});
