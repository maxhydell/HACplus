import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const main = readFileSync(new URL('../../static-frontend/src/main.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../static-frontend/src/style.css', import.meta.url), 'utf8');
const html = main.slice(main.indexOf('function renderLogin'), main.indexOf('function renderDashboard'));

test('signed-out screen is HACplus branded and district-first', () => {
  assert.match(html, /HACPLUS/);
  assert.match(html, /St\. Johns County School District/);
  assert.ok(html.indexOf('district-block') < html.indexOf('hacplus-continue'));
});
test('district expansion exposes exactly one supported option', () => {
  const options = [...html.matchAll(/<option\b/g)];
  assert.equal(options.length, 1);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-controls="district-choice"/);
  assert.match(html, /Currently the only supported district/);
});
test('district interaction is local-only and never starts discovery', () => {
  assert.match(html, /district selection never[\s\S]*?network requests/);
  assert.doesNotMatch(html, /fetch\(|\.from\(|\.rpc\(|signInWithOAuth/);
});
test('sign-in remains the existing Microsoft-only Supabase PKCE flow', () => {
  assert.match(main, /signInWithOAuth\(\{ provider: 'azure'/);
  assert.match(main, /redirectTo: callback\(\)/);
  assert.match(main, /flowType: 'pkce'/);
  assert.match(main, /configReady\(\)/);
});
test('signed-out markup contains no password entry or non-Microsoft method', () => {
  assert.doesNotMatch(html, /type=["']password|email|Google|Apple|magic link/i);
  assert.match(html, /Microsoft’s official sign-in page/);
});
test('mobile and desktop layouts have explicit responsive rules', () => {
  assert.match(css, /\.login-screen\{[^}]*min-height:100svh/);
  assert.match(css, /@media\(min-width:700px\)/);
  assert.match(css, /@media\(max-width:360px\)/);
});
test('keyboard focus is visible on every login control', () => {
  assert.match(css, /\.login-card button:focus-visible,\.login-card select:focus-visible/);
  assert.match(css, /outline:3px solid/);
  assert.match(html, /type="button" id="change-district"/);
  assert.match(html, /<select id="district-choice"/);
});
test("design uses only the original HACplus Bridge mark", () => {
  const bridgeMark = '<img class="hacplus-bridge-mark" src="${base}hacplus-bridge-mark.svg" alt="" width="28" height="28">';
  const withoutBridgeMark = html.replace(bridgeMark, "");

  assert.match(html, new RegExp(bridgeMark.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(withoutBridgeMark, /<img|<svg/i);
  assert.doesNotMatch(html, /https?:\/\//i);
  assert.doesNotMatch(css.slice(css.indexOf('/* HACplus signed-out screen')), /url\(/i);
});
