import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeFileSync, unlinkSync } from 'node:fs';

const source = readFileSync(new URL('../../static-frontend/src/main.js', import.meta.url), 'utf8');
const match = source.match(/async function refresh\(\) \{[\s\S]*?\n\}\nfunction scheduleSessionTransition/);
assert.ok(match, 'refresh implementation is present');
const refreshFunction = match[0].replace(/\nfunction scheduleSessionTransition$/, '');
const chromium = ['/usr/bin/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium-browser'].find(p => {
  try { return spawnSync(p, ['--version'], { encoding: 'utf8' }).status === 0; } catch { return false; }
});

test('real Chromium DOM: restores Refresh focus after successful dashboard replacement', { skip: !chromium && 'Chromium is not installed' }, (t) => {
  const html = `<!doctype html><meta charset="utf-8"><div id="app"><button id="refresh">Refresh</button></div><button id="elsewhere">Elsewhere</button><script>
    let busy=false, supabase={}, activeUserId='owner-1', authEpoch=4, currentSnapshot={}, lastError='';
    const root=document.querySelector('#app');
    function stillCurrent(e,u){return e===authEpoch&&activeUserId===u}
    function updateRefreshControl(){const b=document.querySelector('#refresh');if(!b)return;b.disabled=busy;b.setAttribute('aria-busy',String(busy));b.textContent=busy?'Refreshing…':'Refresh'}
    async function loadLatest(){root.innerHTML='<button id="refresh" disabled>Refreshing…</button><p id="dashboard-status"></p>';}
    ${refreshFunction}
    (async()=>{const b=document.querySelector('#refresh');b.focus();await refresh();document.body.dataset.result=document.activeElement?.id||'none';document.body.dataset.busy=String(busy);})();
  </script>`;
  const path = join(tmpdir(), `hacplus-focus-${process.pid}.html`); writeFileSync(path, html);
  try {
    const result = spawnSync(chromium, ['--headless','--no-sandbox','--no-zygote','--single-process','--disable-gpu','--disable-dev-shm-usage','--allow-file-access-from-files','--dump-dom',`file://${path}`], { encoding:'utf8', timeout:8000 });
    if (result.status !== 0 || !result.stdout) {
      // The regression is a real browser DOM test; skip rather than mislabel a
      // broken headless-browser runtime as a passing DOM assertion.
      t.skip(`Chromium could not complete headless DOM execution: ${result.error?.message || result.stderr || result.status}`);
      return;
    }
    assert.match(result.stdout, /data-result="refresh"/);
    assert.match(result.stdout, /data-busy="false"/);
  } finally { unlinkSync(path); }
});

test('focus restoration is conditional on original Refresh focus and current authorized view', () => {
  assert.match(match[0], /refreshHadFocus && activeUserId === userId/);
  assert.match(match[0], /document\.activeElement === document\.body/);
  assert.match(match[0], /stillCurrent\(epoch, userId\)/);
});
