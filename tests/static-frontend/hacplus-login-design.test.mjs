import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const main = readFileSync(new URL('../../static-frontend/src/main.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../static-frontend/src/style.css', import.meta.url), 'utf8');
const login = main.slice(main.indexOf('function renderPrivateLogin'), main.indexOf('function renderHacLoading'));
test('first and only sign-in screen uses HAC S# and school password', () => {
  assert.match(login, /Sign in with HAC/);
  assert.match(login, /HAC username \(S#\)/);
  assert.match(login, /HAC school password/);
  assert.doesNotMatch(login, /Microsoft|private access|email address/i);
});
test('successful HAC login enters a branded loading state', () => {
  assert.match(main, /function renderHacLoading/);
  assert.match(main, /renderHacLoading\(\)/);
  assert.match(css, /\.hac-loading-screen/);
  assert.match(css, /\.hac-loading-indicator/);
});
test('student credentials go to the HAC edge route with a device token', () => {
  assert.match(main, /student_login: true/);
  assert.match(main, /access_token: studentAccessToken\(\)/);
  assert.match(main, /passwordInput\.value = ''/);
  assert.match(main, /credentials: 'omit'/);
});
test('no Microsoft or separate private-account sign-in is invoked by boot', () => {
  const boot = main.slice(main.indexOf('async function boot()'));
  assert.match(boot, /renderPrivateLogin\(\)/);
  assert.doesNotMatch(boot, /signInWithOAuth|auth\.getSession|auth\.onAuthStateChange/);
});
test('login layout retains responsive HACplus styling and focus visibility', () => {
  assert.match(css, /\.login-screen/);
  assert.match(css, /\.login-card button:focus-visible/);
  assert.match(css, /@media \(max-width: 420px\)/);
});
