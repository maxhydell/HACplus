import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const main = readFileSync(new URL('../../static-frontend/src/main.js', import.meta.url), 'utf8');
const sync = readFileSync(new URL('../../static-frontend/src/hacSync.js', import.meta.url), 'utf8');
test('pull-down-and-hold at the top triggers the saved HAC refresh action', () => {
  assert.match(main, /function startPull/);
  assert.match(main, /function movePull/);
  assert.match(main, /setTimeout\(\(\) => \{ holdTimer = null; holdStartY = null; refresh\(\); \}, 1500\)/);
  assert.match(main, /root\.querySelector\('#hac-sync-go'\)\?\.click\(\)/);
});
test('manual refresh is a quiet one-tap action at the bottom of the dashboard', () => {
  assert.match(main, /<div id="hac-sync-mount"><\/div>/);
  assert.ok(main.indexOf('hac-grade-whatif') < main.indexOf('hac-sync-mount'));
  assert.match(sync, /class="hac-sync-quiet-button" id="hac-sync-go"/);
  assert.match(sync, /refresh_saved: true/);
});
test('refresh uses the saved Vault credential and never requests a password again', () => {
  assert.match(sync, /hacplus\.student-session\.v1/);
  assert.doesNotMatch(sync, /type="password"|name="password"/i);
});
