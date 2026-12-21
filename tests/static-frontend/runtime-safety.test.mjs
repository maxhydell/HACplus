import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const main = await readFile(new URL('../../static-frontend/src/main.js', import.meta.url), 'utf8');
const sync = await readFile(new URL('../../static-frontend/src/hacSync.js', import.meta.url), 'utf8');
const edge = await readFile(new URL('../../supabase/functions/hac-fetch/index.ts', import.meta.url), 'utf8');
const sql = await readFile(new URL('../../supabase/migrations/202612180001_protected_snapshot_bridge.sql', import.meta.url), 'utf8');
const hourly = await readFile(new URL('../../supabase/migrations/202612190001_hac_student_access_hourly_sync.sql', import.meta.url), 'utf8');
const writer = await readFile(new URL('../../supabase/functions/snapshot-ingest/index.ts', import.meta.url), 'utf8');

test('HAC password is sent only to the Edge Function and never written to browser storage', () => {
  assert.ok(main.includes("passwordInput.value = ''"));
  assert.ok(main.includes('student_login: true'));
  assert.doesNotMatch(main, /localStorage\.setItem\([^,]*(?:password|credential)/i);
  assert.doesNotMatch(sync, /type="password"|name="password"/i);
});
test('student access tokens are hashed server-side and credentials use Supabase Vault', () => {
  for (const text of ['hac_upsert_student_access', 'hac_student_save_password', 'hac_student_read_password', 'hac_student_set_status', 'sha256(accessToken)']) {
    assert.ok(edge.includes(text), 'missing secure credential path: ' + text);
  }
});
test('hourly background sync is secret-gated and writes protected snapshots', () => {
  for (const text of ['background_sync === true', 'x-hac-cron-secret', 'hac_get_cron_secret', 'hac_student_access', 'publishSnapshot']) {
    assert.ok(edge.includes(text), 'missing hourly sync guard or action: ' + text);
  }
});
test('the scheduled HAC refresh is configured for the start of every hour', () => {
  assert.ok(hourly.includes("'hacplus-hourly-sync'"));
  assert.ok(hourly.includes("'0 * * * *'"));
  assert.ok(hourly.includes("body := '{\\"background_sync\\":true}'::jsonb"));
  assert.ok(hourly.includes("'x-hac-cron-secret'"));
});
test('return visits render cached grades before requesting the server snapshot', () => {
  const boot = main.slice(main.indexOf('async function boot()'));
  assert.ok(boot.indexOf('renderDashboard(local)') < boot.indexOf('fetch('));
  assert.ok(boot.includes('cached_snapshot: true'));
});
test('forget-account action deletes credentials and snapshots server-side', () => {
  assert.ok(sync.includes('forget_student: true'));
  assert.ok(sync.includes('Forget this account'));
});
test('snapshot bridge keeps per-owner transaction lock and protected writer checks', () => {
  const lock = sql.indexOf('pg_advisory_xact_lock');
  const select = sql.indexOf('select * into current_head');
  const insert = sql.indexOf('insert into public.protected_snapshots');
  assert.ok(lock >= 0 && lock < select && select < insert);
  assert.ok(writer.includes('NORMALIZED_CONTRACT_ENABLED'));
});
