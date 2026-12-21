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
  assert.match(main, /passwordInput\\.value = ''/);
  assert.match(main, /student_login: true/);
  assert.doesNotMatch(main, /localStorage\\.setItem\\([^,]*(?:password|credential)/i);
  assert.doesNotMatch(sync, /type="password"|name="password"/i);
});
test('student access tokens are hashed server-side and credentials use Supabase Vault', () => {
  assert.match(edge, /hac_upsert_student_access/);
  assert.match(edge, /hac_student_save_password/);
  assert.match(edge, /hac_student_read_password/);
  assert.match(edge, /hac_student_set_status/);
  assert.match(edge, /sha256\\(accessToken\\)/);
});
test('hourly background sync is secret-gated and only runs for opted-in student sessions', () => {
  assert.match(edge, /background_sync === true/);
  assert.match(edge, /x-hac-cron-secret/);
  assert.match(edge, /hac_get_cron_secret/);
  assert.match(edge, /hac_student_access/);
  assert.match(edge, /publishSnapshot/);
});
test('the scheduled HAC refresh is configured for the start of every hour', () => {
  assert.match(hourly, /cron\\.schedule\\(\\s*'hacplus-hourly-sync',\\s*'0 \\* \\* \\* \*'/);
  assert.match(hourly, /body := '\\{\\"background_sync\\":true\\}'::jsonb/);
  assert.match(hourly, /x-hac-cron-secret/);
});
test('return visits render local cached grades before the server request', () => {
  const boot = main.slice(main.indexOf('async function boot()'));
  assert.ok(boot.indexOf('renderDashboard(local)') < boot.indexOf('fetch('));
  assert.match(boot, /cached_snapshot: true/);
});
test('forget-account action deletes credentials and snapshots server-side', () => {
  assert.match(sync, /forget_student: true/);
  assert.match(sync, /Forget this account/);
});
test('snapshot bridge keeps per-owner transaction lock and protected writer checks', () => {
  const lock = sql.indexOf('pg_advisory_xact_lock');
  const select = sql.indexOf('select * into current_head');
  const insert = sql.indexOf('insert into public.protected_snapshots');
  assert.ok(lock >= 0 && lock < select && select < insert);
  assert.match(writer, /NORMALIZED_CONTRACT_ENABLED/);
});
