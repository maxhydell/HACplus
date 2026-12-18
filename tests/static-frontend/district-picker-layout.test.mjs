import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const cssPath = new URL('../../static-frontend/src/style.css', import.meta.url);
const css = readFileSync(cssPath, 'utf8');
const main = readFileSync(new URL('../../static-frontend/src/main.js', import.meta.url), 'utf8');
const chromium = process.env.CHROMIUM_BIN || '/usr/bin/chromium';

test('district picker wraps naturally and expands to a full-width second row at 320px and 390px in Chromium', t => {
  const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="${pathToFileURL(cssPath.pathname)}"><main class="login-screen"><section class="login-card"><div class="district-block"><div class="district-picker" id="district-picker"><span class="district-name" id="district-name">St. Johns County School District</span><button type="button" id="change-district" class="change-district" aria-expanded="false" aria-controls="district-choice">Change district</button><select id="district-choice" class="district-choice" aria-label="Supported district" hidden><option selected>St. Johns County School District</option></select></div></div></section></main><pre id="result"></pre><script>
  const b=document.querySelector('#change-district'), s=document.querySelector('#district-choice'), p=document.querySelector('#district-picker');
  b.addEventListener('click',()=>{const x=b.getAttribute('aria-expanded')==='true';b.setAttribute('aria-expanded',String(!x));s.hidden=x;p.classList.toggle('expanded',!x);if(!x)s.focus();else b.focus();});
  const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}};
  requestAnimationFrame(()=>{b.focus();b.click();const expanded={aria:b.getAttribute('aria-expanded'),focus:document.activeElement.id,picker:rect(p),name:rect(document.querySelector('#district-name')),button:rect(b),select:rect(s)};b.click();const collapsed={aria:b.getAttribute('aria-expanded'),focus:document.activeElement.id};document.querySelector('#result').textContent=JSON.stringify({expanded,collapsed});});
</script>`;
  const file = join(tmpdir(), `hacplus-picker-${process.pid}-${Date.now()}.html`);
  writeFileSync(file, html);
  try {
    for (const width of [320,390]) {
      const run = spawnSync(chromium, ['--headless','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--allow-file-access-from-files',`--window-size=${width},900`,'--dump-dom',pathToFileURL(file).href], { encoding:'utf8', timeout:20000 });
      if (run.error || run.status !== 0) { t.skip(`Chromium ${width}px probe unavailable: ${run.error?.message || run.stderr}`); return; }
      const match = run.stdout.match(/<pre id="result">(.*?)<\/pre>/s);
      assert.ok(match, run.stderr);
      const result = JSON.parse(match[1]);
      assert.equal(result.expanded.aria,'true',`${width}px expanded aria`);
      assert.equal(result.expanded.focus,'district-choice',`${width}px focus enters selector`);
      assert.ok(result.expanded.select.y >= result.expanded.name.bottom - 1,`${width}px selector is below district name`);
      assert.ok(result.expanded.select.width >= result.expanded.picker.width - 2,`${width}px selector spans picker width`);
      assert.equal(result.collapsed.aria,'false',`${width}px collapsed aria`);
      assert.equal(result.collapsed.focus,'change-district',`${width}px focus returns to toggle`);
    }
  } finally { unlinkSync(file); }
});

test('login action label explains Microsoft destination and HACplus branding remains', () => {
  const login = main.slice(main.indexOf('function renderLogin'), main.indexOf('function renderDashboard'));
  assert.match(login,/HACPLUS/);
  assert.match(login,/Continue with Microsoft/);
  assert.match(login,/Microsoft’s official sign-in page/);
});

test('static frontend ignores local install/build/env files but keeps the example template', () => {
  const ignore = readFileSync(new URL('../../static-frontend/.gitignore', import.meta.url),'utf8');
  assert.match(ignore,/node_modules\//);
  assert.match(ignore,/dist\//);
  assert.match(ignore,/\.env/);
  assert.match(ignore,/!\.env\.example/);
});
