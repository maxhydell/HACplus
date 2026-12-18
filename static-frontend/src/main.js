import { createClient } from '@supabase/supabase-js';
import { config, configReady } from './config.js';
import './style.css';

const root = document.querySelector('#app');
const base = config.basePath;
const callback = () => new URL(base, location.origin).toString();
const metric = (v) => v && typeof v === 'object' ? (v.provenance === 'missing' ? null : v.value) : v;
const safeText = (s) => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let supabase;
let busy = false;
let currentSnapshot = null;
let holdTimer = null;
let holdStartY = null;

function renderLogin(message = '') {
  root.innerHTML = `<main class="login-screen">
    <section class="login-card" aria-labelledby="login-title">
      <p class="login-kicker"><img class="hacplus-bridge-mark" src="${base}hacplus-bridge-mark.svg" alt="" width="28" height="28"> HACPLUS <span aria-hidden="true">/</span> SCHOOL ACCESS</p>
      <h1 id="login-title">Your school, in one place.</h1>
      <p class="login-intro">Choose your district to continue to your authorized grade dashboard.</p>
      <div class="district-block">
        <div class="district-label-row"><label for="district-choice">District</label><span class="district-supported">SUPPORTED</span></div>
        <div class="district-picker" id="district-picker">
          <span class="district-name" id="district-name">St. Johns County School District</span>
          <button type="button" id="change-district" class="change-district" aria-expanded="false" aria-controls="district-choice">Change district</button>
          <select id="district-choice" class="district-choice" aria-label="Supported district" hidden>
            <option value="st-johns" selected>St. Johns County School District</option>
          </select>
        </div>
        <p class="district-note" id="district-note">Currently the only supported district.</p>
      </div>
      <div class="continue-block">
        <p class="continue-label">DISTRICT ACCOUNT</p>
        <button id="signin" class="hacplus-continue" ${!supabase || busy ? 'disabled' : ''}><span>Continue with Microsoft</span><span class="continue-arrow" aria-hidden="true">↗</span></button>
        <p class="continue-caption">Continue securely with your school Microsoft account.</p>
      </div>
      <p class="status login-status" role="status" aria-live="polite">${safeText(message || (supabase ? 'School account access only.' : 'Sign-in is not configured.'))}</p>
      <p class="login-security">You’ll continue to Microsoft’s official sign-in page. HACplus never asks for your school password here.</p>
      <p class="login-foot">Private access · Read-only grades</p>
    </section>
  </main>`;
  document.querySelector('#signin')?.addEventListener('click', signIn);
  const change = document.querySelector('#change-district');
  const picker = document.querySelector('#district-choice');
  change?.addEventListener('click', () => {
    const expanded = change.getAttribute('aria-expanded') === 'true';
    change.setAttribute('aria-expanded', String(!expanded));
    picker.hidden = expanded;
    document.querySelector('#district-picker')?.classList.toggle('expanded', !expanded);
    if (!expanded) picker.focus();
    else change.focus();
  });
  picker?.addEventListener('change', () => {
    // The single supported option is informational; district selection never
    // triggers account discovery, network requests, or tenant changes.
    document.querySelector('#district-name').textContent = 'St. Johns County School District';
  });
}
function renderDashboard(snapshot, stale = false) {
  const focusedId = document.activeElement?.id || '';
  const courses = snapshot.courses || [];
  const averageValues = courses.map(c => metric(c.grade?.value) == null ? null : Number(metric(c.grade?.value))).filter(Number.isFinite);
  const average = averageValues.length ? (averageValues.reduce((x,y)=>x+y,0)/averageValues.length).toFixed(1) : '—';
  const first = courses[0];
  const assignmentRows = courses.map(c => `<article class="course-card"><div class="course-head"><div><p class="eyebrow">COURSE</p><h2>${safeText(c.name)}</h2></div><strong class="grade">${metric(c.grade?.value) == null ? '—' : `${safeText(metric(c.grade.value))}%`}</strong></div><div class="assignment-list">${(c.assignments || []).map(a => `<div class="assignment-row"><span>${safeText(a.name)}</span><span>${a.score ? (a.score.earned && typeof a.score.earned === 'object' ? `${safeText(metric(a.score.earned) ?? 'Missing')} / ${safeText(metric(a.score.possible) ?? 'Missing')}` : `${safeText(a.score.earned)} / ${safeText(a.score.possible)}`) : 'Missing'}</span></div>`).join('')}</div></article>`).join('');
  root.innerHTML = `<main class="dashboard-shell"><aside class="side"><div class="brand"><span class="mark small">G</span><b>GradeMate</b></div><p class="side-label">WORKSPACE</p><a class="nav active" href="#overview">Overview</a><a class="nav" href="#courses">Courses</a><div class="side-foot">Private owner view</div></aside><section class="main"><header class="topbar"><div><p class="eyebrow">PERSONAL GRADE DASHBOARD</p><h1>Your progress, at a glance.</h1></div><button id="signout" class="quiet">Sign out</button></header><div class="content"><div class="banner"><div><b>Protected snapshot</b><p>${stale ? 'Refresh failed; last successfully loaded snapshot retained.' : 'Read-only view of the latest authorized snapshot.'}</p></div><button id="refresh" ${busy ? 'disabled' : ''} aria-busy="${busy}">${busy ? '<span class="spinner" aria-hidden="true"></span> Refreshing…' : 'Refresh'}</button></div><p class="checked">Last source check: ${safeText(snapshot.source_checked_at || 'Unavailable')}</p><section class="stats"><article><span>Current average</span><strong>${average}${average === '—' ? '' : '%'}</strong><small>Across courses with numeric grades</small></article><article><span>Active courses</span><strong>${courses.length}</strong><small>Latest accepted snapshot</small></article><article><span>Snapshot</span><strong>${courses.length ? 'Available' : 'Empty'}</strong><small>Source timestamp preserved</small></article></section><div class="section-heading"><div><h2>Course grades</h2><p>Assignments and scores in the current snapshot</p></div></div><section id="courses" class="course-grid">${assignmentRows || '<p class="muted">No published courses.</p>'}</section><section class="whatif"><div class="section-heading"><div><h2>What-if estimate</h2><p>Explore a hypothetical score without changing saved grades.</p></div><span class="estimate-tag">ESTIMATE ONLY</span></div><p class="muted">Choose a course and enter a hypothetical score. This calculation is local to this page and is never saved.</p><div class="scenario-grid"><label>Course<select id="scenario-course">${courses.map((c,i)=>`<option value="${i}">${safeText(c.name)}</option>`).join('')}</select></label><label>Scenario action<select id="scenario-replace"><option value="">Add hypothetical assignment</option>${(first?.assignments || []).map(a=>`<option value="${safeText(a.id)}">Replace: ${safeText(a.name)}</option>`).join('')}</select></label><label>Assignment title<input id="scenario-title" maxlength="100" value="Hypothetical assignment"></label><label>Category<select id="scenario-category">${Object.keys(first?.weights || {}).map(k=>`<option>${safeText(k)}</option>`).join('')}</select></label><label>Points earned<input id="scenario-earned" type="number" min="0" step="any" value="18.5"></label><label>Points possible<input id="scenario-possible" type="number" min="0.01" step="any" value="20"></label></div><div class="scenario-actions"><button id="calculate-estimate" ${courses.length ? '' : 'disabled'}>Calculate estimate</button><span id="estimate-result" role="status" aria-live="polite"></span></div></section><p id="dashboard-status" class="status" role="status" aria-live="polite">${stale ? 'Refresh failed. Existing snapshot retained.' : ''}</p></div></section></main>`;
  document.querySelector('#refresh')?.addEventListener('click', refresh);
  document.querySelector('#signout')?.addEventListener('click', signOut);
  document.querySelector('#scenario-course')?.addEventListener('change', (e) => {
    const selected = courses[Number(e.target.value)];
    const category = document.querySelector('#scenario-category');
    const replace = document.querySelector('#scenario-replace');
    category.innerHTML = Object.keys(selected?.weights || {}).map(k => `<option>${safeText(k)}</option>`).join('');
    replace.innerHTML = `<option value="">Add hypothetical assignment</option>${(selected?.assignments || []).map(a=>`<option value="${safeText(a.id)}">Replace: ${safeText(a.name)}</option>`).join('')}`;
  });
  document.querySelector('#calculate-estimate')?.addEventListener('click', () => {
    const course = courses[Number(document.querySelector('#scenario-course')?.value || 0)];
    const earned = Number(document.querySelector('#scenario-earned')?.value), possible = Number(document.querySelector('#scenario-possible')?.value);
    const category = document.querySelector('#scenario-category')?.value || '';
    const title = document.querySelector('#scenario-title')?.value?.trim() || '';
    const replacementId = document.querySelector('#scenario-replace')?.value || '';
    const out = document.querySelector('#estimate-result');
    const weights = course?.weights;
    const totalWeight = weights && Object.values(weights).reduce((n,v)=>n+Number(v),0);
    if (!course || !weights || Math.abs(totalWeight - 1) > 0.000001 || !Object.hasOwn(weights, category)) { out.textContent = 'Estimate unavailable: complete category weights are not configured.'; return; }
    if (!title || !Number.isFinite(earned) || !Number.isFinite(possible) || possible <= 0 || earned < 0 || earned > possible) { out.textContent = 'Enter a title and valid points (earned must be between 0 and possible).'; return; }
    const replacement = replacementId ? course.assignments.find(a=>a.id === replacementId) : null;
    if (replacementId && !replacement) { out.textContent = 'The assignment selected for replacement was not found.'; return; }
    const buckets = {};
    const val = v => { const raw = metric(v); return raw == null ? null : Number(raw); };
    for (const a of course.assignments || []) {
      const e = a.score && typeof a.score === 'object' ? val(a.score.earned) : val(a.earned);
      const p = a.score && typeof a.score === 'object' ? val(a.score.possible) : val(a.possible);
      if (e !== null && p !== null && Number.isFinite(e) && Number.isFinite(p) && p > 0) {
        const b = buckets[a.category] || (buckets[a.category] = { earned: 0, possible: 0 });
        b.earned += e; b.possible += p;
      }
    }
    if (replacement) {
      const e = replacement.score && typeof replacement.score === 'object' ? val(replacement.score.earned) : val(replacement.earned);
      const p = replacement.score && typeof replacement.score === 'object' ? val(replacement.score.possible) : val(replacement.possible);
      if (e !== null && p !== null && p > 0 && buckets[replacement.category]) {
        buckets[replacement.category].earned -= e; buckets[replacement.category].possible -= p;
      }
    }
    const target = buckets[category] || (buckets[category] = { earned: 0, possible: 0 });
    target.earned += earned; target.possible += possible;
    let estimate = 0;
    for (const [name, weight] of Object.entries(weights)) {
      const b = buckets[name];
      if (!b || b.possible <= 0) { out.textContent = `Estimate unavailable: not enough recorded work in ${name}.`; return; }
      estimate += (b.earned / b.possible) * 100 * Number(weight);
    }
    out.textContent = `Estimated course grade: ~${estimate.toFixed(2)}%. ${replacement ? `Replaces ${replacement.name}` : `Adds ${title}`} (${earned} / ${possible}) in ${category}. Estimate only; original records are unchanged.`;
  });
  if (focusedId) document.getElementById(focusedId)?.focus({ preventScroll: true });
}
async function signIn() {
  if (!supabase || busy) return;
  busy = true; renderLogin('Redirecting to Microsoft…');
  try {
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'azure', options: {
      redirectTo: callback(), scopes: 'openid profile email', queryParams: { prompt: 'select_account' }
    }});
    if (error) throw error;
  } catch { busy = false; renderLogin('Microsoft sign-in could not be started. Check the private provider configuration.'); }
}
let authEpoch = 0;
let inFlight = null;
let activeUserId = null;
let lastError = '';
function stillCurrent(epoch, userId) { return epoch === authEpoch && activeUserId === userId; }
async function signOut() {
  authEpoch += 1; // invalidate all outstanding reads before changing the auth state
  activeUserId = null; currentSnapshot = null; busy = false; inFlight = null;
  renderLogin('You have signed out.');
  if (supabase) await supabase.auth.signOut().catch(() => undefined);
}
async function loadLatest(epoch = authEpoch, expectedUserId = null) {
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (epoch !== authEpoch) return;
  if (authError || !user || (expectedUserId && user.id !== expectedUserId)) {
    authEpoch += 1; activeUserId = null; currentSnapshot = null; busy = false;
    await supabase.auth.signOut().catch(() => undefined);
    renderLogin('Microsoft sign-in could not be verified.'); return;
  }
  activeUserId = user.id;
  const userId = user.id;
  const { data: isOwner, error: ownerError } = await supabase.rpc('bridge_is_owner', { candidate: userId });
  if (!stillCurrent(epoch, userId)) return;
  if (ownerError || isOwner !== true) {
    authEpoch += 1; activeUserId = null; currentSnapshot = null; busy = false;
    await supabase.auth.signOut().catch(() => undefined);
    renderLogin('This Microsoft account is not authorized for this dashboard.'); return;
  }
  const { data: head, error: headError } = await supabase.from('protected_snapshot_head')
    .select('snapshot_id,source_checked_at,source_sequence').eq('owner_id', userId).maybeSingle();
  if (!stillCurrent(epoch, userId)) return;
  if (headError) throw headError;
  if (!head) { currentSnapshot = null; renderDashboard({ courses: [], source_checked_at: 'No snapshot published' }); return; }
  const { data: record, error } = await supabase.from('protected_snapshots')
    .select('snapshot_id,owner_id,source_checked_at,source_sequence,payload').eq('snapshot_id', head.snapshot_id).maybeSingle();
  if (!stillCurrent(epoch, userId)) return;
  if (error || !record || record.owner_id !== userId) throw error || new Error('Snapshot unavailable');
  const payload = record.payload;
  if (!payload || !Array.isArray(payload.courses)) throw new Error('Snapshot invalid');
  if (!stillCurrent(epoch, userId)) return;
  currentSnapshot = { ...payload, source_checked_at: record.source_checked_at, snapshot_id: record.snapshot_id };
  renderDashboard(currentSnapshot);
}
function updateRefreshControl() {
  const button = document.querySelector('#refresh');
  if (!button) return;
  button.disabled = busy;
  button.setAttribute('aria-busy', String(busy));
  button.innerHTML = busy ? '<span class="spinner" aria-hidden="true"></span> Refreshing…' : 'Refresh';
}
async function refresh() {
  if (busy || !supabase || !activeUserId) return;
  busy = true;
  const epoch = authEpoch, userId = activeUserId;
  const refreshHadFocus = document.activeElement?.id === 'refresh';
  updateRefreshControl(); // mutate in place; do not replace focused control
  try {
    await loadLatest(epoch, userId);
    lastError = '';
  } catch {
    if (stillCurrent(epoch, userId)) {
      lastError = 'Refresh failed. Existing snapshot retained.';
      if (currentSnapshot) { const status = document.querySelector('#dashboard-status'); if (status) status.textContent = lastError; }
    }
  } finally {
    // A sign-out may have invalidated this request. Never re-render protected DOM here.
    if (stillCurrent(epoch, userId)) {
      busy = false;
      updateRefreshControl();
      const status = document.querySelector('#dashboard-status');
      if (status) status.textContent = lastError;
      // Snapshot rendering may replace the focused button. Restore only when
      // focus was on Refresh before the request, the same authorized view is
      // still mounted, and the user has not moved focus to another element.
      if (refreshHadFocus && activeUserId === userId &&
          document.querySelector('#refresh') && document.activeElement === document.body) {
        document.querySelector('#refresh').focus();
      }
    }
  }
}
function scheduleSessionTransition(sessionNow, reason) {
  // Supabase requires onAuthStateChange callbacks to remain synchronous. Defer
  // all SDK calls until after the callback stack has unwound.
  const epoch = authEpoch;
  queueMicrotask(() => {
    if (reason === 'SIGNED_OUT' || !sessionNow) {
      authEpoch += 1; activeUserId = null; currentSnapshot = null; busy = false; inFlight = null;
      renderLogin(); return;
    }
    if (epoch !== authEpoch || !sessionNow.user?.id) return;
    const key = `${sessionNow.user.id}:${sessionNow.access_token || ''}`;
    if (inFlight?.key === key) return;
    const requestEpoch = authEpoch;
    const promise = loadLatest(requestEpoch, sessionNow.user.id)
      .catch(async () => {
        if (requestEpoch !== authEpoch) return;
        authEpoch += 1; activeUserId = null; currentSnapshot = null;
        renderLogin('This account could not be authorized or its snapshot could not be loaded.');
        await supabase.auth.signOut().catch(() => undefined);
      })
      .finally(() => { if (inFlight?.key === key) inFlight = null; });
    inFlight = { key, promise };
  });
}
function startPull(e) { if (window.scrollY === 0 && e.touches.length === 1) holdStartY = e.touches[0].clientY; }
function movePull(e) {
  if (holdStartY === null || window.scrollY !== 0 || e.touches.length !== 1 || e.touches[0].clientY - holdStartY < 64 || holdTimer) return;
  holdTimer = setTimeout(() => { holdTimer = null; holdStartY = null; refresh(); }, 1500);
}
function endPull() { if (holdTimer) clearTimeout(holdTimer); holdTimer = null; holdStartY = null; }
document.addEventListener('touchstart', startPull, { passive: true });
document.addEventListener('touchmove', movePull, { passive: true });
document.addEventListener('touchend', endPull, { passive: true });
document.addEventListener('touchcancel', endPull, { passive: true });

async function boot() {
  if (!configReady()) { renderLogin('School sign-in is not configured. Contact the dashboard administrator.'); return; }
  supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true,
      // Keep the SDK's PKCE code-verifier key intact. Strip only Microsoft provider tokens.
      storage: { getItem: (k) => window.localStorage.getItem(k), removeItem: (k) => window.localStorage.removeItem(k),
        setItem: (k, v) => { try { const parsed = JSON.parse(v); if (parsed && typeof parsed === 'object') { delete parsed.provider_token; delete parsed.provider_refresh_token; } window.localStorage.setItem(k, JSON.stringify(parsed)); } catch { window.localStorage.setItem(k, v); } } } },
    global: { headers: { 'cache-control': 'no-store' }, fetch: (url, options = {}) => fetch(url, { ...options, cache: 'no-store', headers: { ...(options.headers || {}), 'cache-control': 'no-store' } }) }
  });
  renderLogin();
  // Register the synchronous listener before boot lookup to avoid missing a sign-in.
  supabase.auth.onAuthStateChange((event, sessionNow) => {
    if (event === 'SIGNED_OUT') {
      // Invalidate pending requests synchronously, before any promise can restore DOM.
      authEpoch += 1; activeUserId = null; currentSnapshot = null; busy = false; inFlight = null;
      renderLogin(); return;
    }
    if (event === 'SIGNED_IN') {
      // A newly signed-in identity supersedes all work for the previous identity.
      authEpoch += 1; activeUserId = null; currentSnapshot = null; busy = false; inFlight = null;
      renderLogin('Verifying your Microsoft account…');
      scheduleSessionTransition(sessionNow, event);
    }
  });
  const { data: { session } } = await supabase.auth.getSession();
  if (session) scheduleSessionTransition(session, 'BOOT');
}
boot();
