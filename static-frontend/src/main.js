import { createClient } from '@supabase/supabase-js';
import { config, configReady } from './config.js';
import { mountHacSync, toSnapshot } from './hacSync.js';
import './style.css';
import { mountAcademicWorkspace } from './academicWorkspace.js';

const root = document.querySelector('#app');
const base = config.basePath;
const referralAtEntry = new URLSearchParams(location.search).get('ref');
if (referralAtEntry && /^HAC[A-Z0-9]{6,10}$/i.test(referralAtEntry)) {
  localStorage.setItem('hacplus.pending-referral.v1', referralAtEntry.toUpperCase());
}
function trackHacAnalytics(event_type, metadata = {}) {
  if (!config.supabaseUrl || !config.supabaseAnonKey) return;
  fetch(`${config.supabaseUrl}/functions/v1/site-analytics`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: config.supabaseAnonKey },
    body: JSON.stringify({ event_type, page_path: location.pathname, ...metadata }),
    credentials: 'omit',
    keepalive: true
  }).catch(() => {});
}
window.addEventListener('hacplus:refresh-complete', event => {
  trackHacAnalytics(event.detail?.ok ? 'student_refresh_success' : 'student_refresh_failed', {
    code: event.detail?.ok ? 'OK' : 'REFRESH_FAILED'
  });
});
const visitKey = `hacplus.pageview.${location.pathname}`;
if (location.pathname === base && !sessionStorage.getItem(visitKey)) {
  sessionStorage.setItem(visitKey, '1');
  fetch(`${config.supabaseUrl}/functions/v1/site-analytics`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: config.supabaseAnonKey },
    body: JSON.stringify({ event_type: 'page_view', page_path: location.pathname, referrer: document.referrer }),
    credentials: 'omit',
    keepalive: true
  }).catch(() => {});
}
const callback = () => new URL(base, location.origin).toString();
const metric = (v) => v && typeof v === 'object' ? (v.provenance === 'missing' ? null : v.value) : v;
const safeText = (s) => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let supabase;
let busy = false;
let currentSnapshot = null;
let pullStartY = null;
let pullDistance = 0;
let pullIndicator = null;
let pullRefreshing = false;
const STUDENT_TOKEN_KEY = 'hacplus.student-session.v1';
function studentAccessToken() {
  let token = localStorage.getItem(STUDENT_TOKEN_KEY);
  if (!token) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    token = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(STUDENT_TOKEN_KEY, token);
  }
  return token;
}

function renderLogin(message = '') {
  root.innerHTML = `<main class="login-screen">
    <section class="login-card" aria-labelledby="login-title">
      <p class="login-kicker"><img class="hacplus-bridge-mark" src="${base}hacplus-bridge-mark.svg" alt="" width="28" height="28"> <span class="hac-brand-word">HAC<span class="hac-brand-plus">+</span></span> <span aria-hidden="true">/</span> SCHOOL ACCESS</p>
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
      <div class="hac-referral-entry">
        <label for="hac-referral-code">Referral code <span>(optional)</span></label>
        <input id="hac-referral-code" type="text" maxlength="13" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Enter a friend's HAC+ code" value="${safeText(localStorage.getItem('hacplus.pending-referral.v1') || '')}">
        <small>If someone invited you, enter their code before continuing.</small>
      </div>
      <div class="continue-block">
        <p class="continue-label">DISTRICT ACCOUNT</p>
        <button id="signin" class="hacplus-continue" ${!supabase || busy ? 'disabled' : ''}><span>Continue with Microsoft</span><span class="continue-arrow" aria-hidden="true">↗</span></button>
        <p class="continue-caption">Continue securely with your school Microsoft account.</p>
      </div>
      <p class="status login-status" role="status" aria-live="polite">${safeText(message || (supabase ? 'School account access only.' : 'Sign-in is not configured.'))}</p>
      <p class="login-security">You’ll continue to Microsoft’s official sign-in page. HACplus never asks for your school password here.</p>
      <p class="login-security-links"><a href="${config.basePath}about/">About</a> · <a href="${config.basePath}privacy/">Privacy</a> · <a href="${config.basePath}contact/">Contact</a></p>
      <p class="login-security-links"><a href="${config.basePath}about/">About</a> · <a href="${config.basePath}privacy/">Privacy</a> · <a href="${config.basePath}contact/">Contact</a></p>
      <p class="login-foot">Private access · Read-only grades</p>
    </section>
  </main>`;
  document.querySelector('#signin')?.addEventListener('click', signIn);
  document.querySelector('#hac-referral-code')?.addEventListener('input', event => {
    const value = String(event.target.value || '').trim().toUpperCase();
    if (/^HAC[A-Z0-9]{6,10}$/.test(value)) localStorage.setItem('hacplus.pending-referral.v1', value);
    else localStorage.removeItem('hacplus.pending-referral.v1');
  });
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
  const activeElement = document.activeElement;
  const focusedId = activeElement?.id || '';
  const focusCourseIndex = activeElement?.matches('.hac-grade-course > summary')
    ? activeElement.parentElement?.dataset.courseIndex
    : null;
  const focusWhatIfSummary = activeElement?.matches('.hac-grade-whatif > summary') ?? false;
  const wasWhatIfOpen = root.querySelector('.hac-grade-whatif')?.open ?? false;
  const openCourses = new Set(
    [...root.querySelectorAll('.hac-grade-course[open]')]
      .map(el => el.dataset.courseIndex)
  );

  const courses = Array.isArray(snapshot.courses) ? snapshot.courses : [];
  const safe = value => safeText(value == null ? '' : String(value));
  const numeric = value => {
    const result = metric(value);
    return result == null || result === '' || !Number.isFinite(Number(result))
      ? null
      : String(result);
  };
  const provenanceLabel = value => {
    if (!value || value.provenance === 'missing' || value.value == null) return 'Omitted';
    if (value.provenance === 'rounded') return 'Rounded as shown';
    if (value.provenance === 'exact') return 'Exact';
    if (value.provenance === 'as_displayed') return 'As shown in HAC';
    return 'Not specified';
  };
  const gradeDisplay = grade => {
    if (!grade || grade.provenance === 'missing' || grade.value == null) {
      return { value: '—', label: 'Grade omitted' };
    }
    const n = Number(grade.value);
    return {
      value: Number.isFinite(n) ? n.toFixed(1) + '%' : safe(grade.value) + '%',
      label: provenanceLabel(grade)
    };
  };
  const scoreValue = value => {
    if (value && typeof value === 'object') {
      if (value.provenance === 'missing' || value.value == null) return 'Omitted';
      return safe(value.value);
    }
    return numeric(value) ?? 'Omitted';
  };
  const scoreDisplay = score => {
    if (!score || typeof score !== 'object') return 'Score omitted';
    const earned = scoreValue(score.earned);
    const possible = scoreValue(score.possible);
    const earnedMissing = earned === 'Omitted';
    const possibleMissing = possible === 'Omitted';
    if (earnedMissing && possibleMissing) return 'Earned omitted · Possible omitted';
    if (earnedMissing) return `Earned omitted · Possible ${possible}`;
    if (possibleMissing) return `Earned ${earned} · Possible omitted`;
    return `${earned} / ${possible}`;
  };
  const timeValue = snapshot.source_checked_at;
  const parsedTime = typeof timeValue === 'string' ? Date.parse(timeValue) : NaN;
  const validTime = Number.isFinite(parsedTime);
  const timeMachine = validTime ? new Date(parsedTime).toISOString() : '';
  const timeLabel = validTime
    ? new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short'
      }).format(new Date(parsedTime))
    : 'Unavailable';

  const firstMeaningful = courses.findIndex(c =>
    c && c.grade && c.grade.provenance !== 'missing' && c.grade.value != null
  );
  const firstOpen = firstMeaningful >= 0 ? firstMeaningful : 0;

  const courseMarkup = courses.map((course, index) => {
    const grade = gradeDisplay(course?.grade);
    if (typeof grade.value === 'number') grade.value = (Math.round((grade.value + Number.EPSILON) * 10) / 10).toFixed(1) + '%';
    const assignments = Array.isArray(course?.assignments) ? course.assignments : [];
    const isOpen = openCourses.has(String(index)) || (!root.querySelector('.hac-grade-course') && index === firstOpen);
    const assignmentMarkup = assignments.map(assignment => `
      <li class="hac-grade-assignment">
        <div class="hac-grade-assignment-copy">
          <span class="hac-grade-assignment-name">${safe(assignment?.name || 'Untitled assignment')}</span>
          ${assignment?.category ? `<span class="hac-grade-category">${safe(assignment.category)}</span>` : ''}
          ${assignment?.dateDue || assignment?.dateAssigned ? `<time class="hac-grade-assignment-date">${safe(assignment.dateDue || assignment.dateAssigned)}</time>` : ''}
        </div>
        <div class="hac-grade-score">
          <span class="hac-grade-score-value">${scoreDisplay(assignment?.score)}</span>
          ${assignment?.score?.earned && typeof assignment.score.earned === 'object'
            ? `<span class="hac-grade-precision">${provenanceLabel(assignment.score.earned)}</span>` : ''}
        </div>
      </li>`).join('');

    return `
      <details class="hac-grade-course" data-course-index="${index}" ${isOpen ? 'open' : ''}>
        <summary class="hac-grade-course-summary">
          <span class="hac-grade-course-heading">
            <span class="hac-grade-course-name">${safe(String(course?.name || 'Unnamed course').replace(/^\s*\d+\s*-\s*\d+\s*/, '').trim())}</span>
            <span class="hac-grade-course-meta">${assignments.length} ${assignments.length === 1 ? 'assignment' : 'assignments'}</span>
          </span>
          <span class="hac-grade-course-grade">
            <strong>${grade.value}</strong>
            <span>${safe(grade.label)}</span>
          </span>
          <span class="hac-grade-chevron" aria-hidden="true">⌄</span>
        </summary>
        <div class="hac-grade-course-body">
          <h3 class="hac-grade-assignment-heading">Assignments</h3>
          ${assignments.length
            ? `<ul class="hac-grade-assignment-list">${assignmentMarkup}</ul>`
            : '<p class="hac-grade-empty">No assignments in this snapshot.</p>'}
        </div>
      </details>`;
  }).join('');

  const recentAssignments = courses.flatMap(course => (course?.assignments || []).map(assignment => ({ course: String(course?.name || 'Unnamed course').replace(/^\\s*\\d+\\s*-\\s*\\d+\\s*/, '').trim(), ...assignment })))
    .filter(assignment => assignment.dateDue || assignment.dateAssigned)
    .sort((a, b) => String(b.dateDue || b.dateAssigned || '').localeCompare(String(a.dateDue || a.dateAssigned || '')))
    .slice(0, 12);
  const recentMarkup = recentAssignments.map(assignment => {
    const date = assignment.dateDue || assignment.dateAssigned || '';
    const score = scoreDisplay(assignment.score);
    return `<li class="hac-grade-recent-item">
      <div class="hac-grade-recent-copy">
        <strong>${safe(assignment.name || 'Untitled assignment')}</strong>
        <span>${safe(assignment.course)} · ${safe(assignment.category || 'Assignment')}</span>
        <time>${safe(date)}</time>
      </div>
      <span class="hac-grade-recent-score">${safe(score)}</span>
    </li>`;
  }).join('');

  const first = courses[0];
  const scenarioOptions = courses.map((course, index) =>
    `<option value="${index}">${safe(course?.name || 'Unnamed course')}</option>`
  ).join('');
  const firstWeights = first?.weights && typeof first.weights === 'object' ? first.weights : {};
  const categoryOptions = Object.keys(firstWeights).map(key =>
    `<option value="${safe(key)}">${safe(key)}</option>`
  ).join('');
  const replacementOptions = (first?.assignments || []).map(assignment =>
    `<option value="${safe(assignment?.id || '')}">Replace: ${safe(assignment?.name || 'Untitled assignment')}</option>`
  ).join('');

  root.innerHTML = `
    <main class="hac-grade-shell">
      <header class="hac-grade-header">
        <a class="hac-grade-brand" href="#overview" aria-label="HACplus dashboard">
          <span class="hac-brand-word">HAC<span class="hac-brand-plus">+</span></span>
        </a>
        <button id="signout" class="hac-grade-button hac-grade-button-quiet" type="button">Sign out</button>
      </header>

      <div class="hac-grade-content" id="overview">
        <section class="hac-grade-hero" aria-labelledby="hac-grade-title">
          <div class="hac-grade-hero-copy">
            <p class="hac-grade-eyebrow">SCHOOL GRADES</p>
            <h1 id="hac-grade-title">Your grades</h1>
            <p class="hac-grade-intro">Your assignments and grades from Home Access Center.</p>
          </div>
          <img class="hac-grade-signal" src="${base}hacplus-grades-signal.svg" alt="" width="54" height="54">
        </section>

        <section class="hac-grade-snapshot" aria-label="HAC status">
          <div class="hac-grade-snapshot-copy">
            <strong>HAC grades</strong>
            <p>${stale ? 'HAC could not refresh. Your last successfully loaded grades remain visible.' : 'Grades shown from your school HAC account.'}</p>
          </div>
          <span class="hac-grade-estimate-tag">LIVE RECORDS</span>
        </section>

        <p class="hac-grade-checked">
          <span>Last HAC update</span>
          ${validTime
            ? `<time datetime="${safe(timeMachine)}">${safe(timeLabel)}</time>`
            : '<span>Not yet synced</span>'}
        </p>

        <section class="hac-grade-course-section hac-grade-recent-section" id="recently-graded" aria-labelledby="hac-grade-recent-title">
          <div class="hac-grade-section-heading">
            <div>
              <p class="hac-grade-eyebrow">LATEST RESULTS</p>
              <h2 id="hac-grade-recent-title">Recently Graded</h2>
              <p>Your newest graded assignments across all courses.</p>
            </div>
          </div>
          <ul class="hac-grade-recent-list">
            ${recentMarkup || '<li class="hac-grade-empty">No dated assignments are available yet.</li>'}
          </ul>
        </section>

        <section class="hac-grade-course-section" id="courses" aria-labelledby="hac-grade-courses-title">
          <div class="hac-grade-section-heading">
            <div>
              <p class="hac-grade-eyebrow">YOUR RECORDS</p>
              <h2 id="hac-grade-courses-title">Courses</h2>
              <p>Open a course to view its latest grade and assignments.</p>
            </div>
            <span class="hac-grade-course-count">${courses.length} ${courses.length === 1 ? 'course' : 'courses'}</span>
          </div>
          <div class="hac-grade-course-list">
            ${courseMarkup || '<p class="hac-grade-empty">No published courses.</p>'}
          </div>
        </section>

        <details class="hac-grade-whatif"${wasWhatIfOpen ? ' open' : ''}>
          <summary class="hac-grade-whatif-summary">
            <span>
              <strong>What-if estimate</strong>
              <small>Explore a hypothetical score without changing saved grades.</small>
            </span>
            <span class="hac-grade-estimate-tag">ESTIMATE ONLY</span>
          </summary>
          <div class="hac-grade-whatif-body">
            <p class="hac-grade-muted">This calculation is local to this page and is never saved or sent anywhere.</p>
            <div class="hac-grade-scenario-grid">
              <label>Course
                <select id="scenario-course">${scenarioOptions}</select>
              </label>
              <label>Scenario action
                <select id="scenario-replace">
                  <option value="">Add hypothetical assignment</option>
                  ${replacementOptions}
                </select>
              </label>
              <label>Assignment title
                <input id="scenario-title" maxlength="100" value="Hypothetical assignment">
              </label>
              <label>Category
                <select id="scenario-category" ${categoryOptions ? '' : 'disabled'}>${categoryOptions}</select>
              </label>
              <label>Points earned
                <input id="scenario-earned" type="number" min="0" step="any" value="18.5">
              </label>
              <label>Points possible
                <input id="scenario-possible" type="number" min="0.01" step="any" value="20">
              </label>
            </div>
            <div class="hac-grade-scenario-actions">
              <button id="calculate-estimate" class="hac-grade-button hac-grade-button-primary" type="button" ${courses.length ? '' : 'disabled'}>Calculate estimate</button>
              <span id="estimate-result" role="status" aria-live="polite"></span>
            </div>
            ${courses.some(c => !c?.weights)
              ? '<p class="hac-grade-weight-note">Some courses do not include category weights. Estimates for those courses are unavailable.</p>'
              : ''}
          </div>
        </details>

        <div id="hac-sync-mount"></div>
        <p id="dashboard-status" class="hac-grade-status" role="status" aria-live="polite">
          ${stale ? 'Refresh failed. Existing snapshot retained.' : ''}
        </p>
        <footer class="hac-grade-footer">Private · Read-only · Grades supplied by Home Access Center.<br><small><a href="${config.basePath}about/">About</a> · <a href="${config.basePath}privacy/">Privacy</a> · <a href="${config.basePath}contact/">Contact</a></small><small class="hac-grade-footer-links"><a href="${config.basePath}about/">About</a> · <a href="${config.basePath}privacy/">Privacy</a> · <a href="${config.basePath}contact/">Contact</a></small></footer>
      </div>
    </main>`;

  mountHacSync(root.querySelector('#hac-sync-mount'), {
    config,
    isCurrent: () => true,
    onResult: liveSnapshot => { currentSnapshot = liveSnapshot; renderDashboard(liveSnapshot); }
  });

  const refreshButton = root.querySelector('#refresh');
  const signoutButton = root.querySelector('#signout');
  refreshButton?.addEventListener('click', refresh);
  signoutButton?.addEventListener('click', signOut);

  root.querySelector('#scenario-course')?.addEventListener('change', e => {
    const index = Number(e.target.value);
    const selected = Number.isSafeInteger(index) && index >= 0 && index < courses.length
      ? courses[index]
      : null;
    const category = root.querySelector('#scenario-category');
    const replace = root.querySelector('#scenario-replace');
    const weights = selected?.weights && typeof selected.weights === 'object' ? selected.weights : {};
    category.innerHTML = Object.keys(weights).map(key =>
      `<option value="${safe(key)}">${safe(key)}</option>`
    ).join('');
    category.disabled = !Object.keys(weights).length;
    replace.innerHTML = `<option value="">Add hypothetical assignment</option>${
      (selected?.assignments || []).map(assignment =>
        `<option value="${safe(assignment?.id || '')}">Replace: ${safe(assignment?.name || 'Untitled assignment')}</option>`
      ).join('')
    }`;
  });

  root.querySelector('#calculate-estimate')?.addEventListener('click', () => {
    const courseSelect = root.querySelector('#scenario-course');
    const courseIndex = Number(courseSelect?.value || 0);
    const course = Number.isSafeInteger(courseIndex) && courseIndex >= 0 && courseIndex < courses.length
      ? courses[courseIndex]
      : null;
    const earned = Number(root.querySelector('#scenario-earned')?.value);
    const possible = Number(root.querySelector('#scenario-possible')?.value);
    const category = root.querySelector('#scenario-category')?.value || '';
    const title = root.querySelector('#scenario-title')?.value?.trim() || '';
    const replacementId = root.querySelector('#scenario-replace')?.value || '';
    const out = root.querySelector('#estimate-result');
    const weights = course?.weights;
    const totalWeight = weights && Object.values(weights).reduce((n, v) => n + Number(v), 0);

    if (!course || !weights || Math.abs(totalWeight - 1) > 0.000001 || !Object.hasOwn(weights, category)) {
      out.textContent = 'Estimate unavailable: complete category weights are not configured.';
      return;
    }
    if (!title || !Number.isFinite(earned) || !Number.isFinite(possible) || possible <= 0 || earned < 0 || earned > possible) {
      out.textContent = 'Enter a title and valid points (earned must be between 0 and possible).';
      return;
    }

    const replacement = replacementId ? course.assignments.find(a => a.id === replacementId) : null;
    if (replacementId && !replacement) {
      out.textContent = 'The assignment selected for replacement was not found.';
      return;
    }

    const buckets = {};
    const val = value => {
      const raw = metric(value);
      return raw == null ? null : Number(raw);
    };

    for (const assignment of course.assignments || []) {
      const e = assignment.score && typeof assignment.score === 'object'
        ? val(assignment.score.earned)
        : val(assignment.earned);
      const p = assignment.score && typeof assignment.score === 'object'
        ? val(assignment.score.possible)
        : val(assignment.possible);

      if (e !== null && p !== null && Number.isFinite(e) && Number.isFinite(p) && p > 0) {
        const b = buckets[assignment.category] || (buckets[assignment.category] = { earned: 0, possible: 0 });
        b.earned += e;
        b.possible += p;
      }
    }

    if (replacement) {
      const e = replacement.score && typeof replacement.score === 'object'
        ? val(replacement.score.earned)
        : val(replacement.earned);
      const p = replacement.score && typeof replacement.score === 'object'
        ? val(replacement.score.possible)
        : val(replacement.possible);

      if (e !== null && p !== null && p > 0 && buckets[replacement.category]) {
        buckets[replacement.category].earned -= e;
        buckets[replacement.category].possible -= p;
      }
    }

    const target = buckets[category] || (buckets[category] = { earned: 0, possible: 0 });
    target.earned += earned;
    target.possible += possible;

    let estimate = 0;
    for (const [name, weight] of Object.entries(weights)) {
      const b = buckets[name];
      if (!b || b.possible <= 0) {
        out.textContent = `Estimate unavailable: not enough recorded work in ${name}.`;
        return;
      }
      estimate += (b.earned / b.possible) * 100 * Number(weight);
    }

    out.textContent = `Estimated course grade: ~${estimate.toFixed(1)}%. ${
      replacement ? `Replaces ${replacement.name}` : `Adds ${title}`
    } (${earned} / ${possible}) in ${category}. Estimate only; original records are unchanged.`;
  });

  mountAcademicWorkspace(root, snapshot, config);

  if (focusCourseIndex !== null) {
    root.querySelector(
      `.hac-grade-course[data-course-index="${focusCourseIndex}"] > summary`
    )?.focus({ preventScroll: true });
  } else if (focusWhatIfSummary) {
    root.querySelector('.hac-grade-whatif > summary')?.focus({ preventScroll: true });
  } else if (focusedId) {
    root.querySelector(`#${CSS.escape(focusedId)}`)?.focus({ preventScroll: true });
  }
}
function renderPrivateLogin(message = '') {
  root.innerHTML = `<main class="login-screen">
    <section class="login-card" aria-labelledby="login-title">
      <p class="login-kicker"><img class="hacplus-bridge-mark" src="${base}hacplus-bridge-mark.svg" alt="" width="28" height="28"> <span class="hac-brand-word">HAC<span class="hac-brand-plus">+</span></span> <span aria-hidden="true">/</span> SCHOOL ACCESS</p>
      <h1 id="login-title">Sign in with HAC.</h1>
      <p class="login-intro">Use your St. Johns County school credentials. Your S# is your HAC username.</p>
      <form id="private-login-form" method="post" novalidate>
        <div class="private-field"><label for="private-email">HAC username (S#)</label><input id="private-email" name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="32" required></div>
        <div class="private-field"><label for="private-password">HAC school password</label><input id="private-password" name="password" type="password" autocomplete="current-password" maxlength="256" required></div>
        <button id="private-signin" class="hacplus-continue" type="submit" ${!supabase || busy ? 'disabled' : ''}>Sign in to HACplus</button>
      </form>
      <p class="status login-status" id="private-login-status" role="status" aria-live="polite">${safeText(message || (supabase ? 'Sign in directly with Home Access Center.' : 'HACplus connection is not configured.'))}</p>
      <p class="login-security">Your password is encrypted in Supabase Vault so HACplus can refresh your grades hourly. Choose “Forget this account” to remove it.</p>
      <p class="login-security-links"><a href="${config.basePath}about/">About</a> · <a href="${config.basePath}privacy/">Privacy</a> · <a href="${config.basePath}contact/">Contact</a></p>
      <p class="login-security-links"><a href="${config.basePath}about/">About</a> · <a href="${config.basePath}privacy/">Privacy</a> · <a href="${config.basePath}contact/">Contact</a></p>
      <p class="login-foot">St. Johns County · Live read-only grades</p>
    </section>
  </main>`;
  root.querySelector('#private-login-form')?.addEventListener('submit', signInPrivate);
}
function renderHacLoading(message = 'Connecting securely to Home Access Center…') {
  root.innerHTML = `<main class="hac-loading-screen" aria-busy="true" aria-live="polite">
    <section class="hac-loading-layout" aria-label="Loading your grade dashboard">
      <header class="hac-loading-header">
        <span class="hac-loading-brand"><img src="${base}hacplus-bridge-mark.svg" alt="" width="30" height="30"><strong class="hac-brand-word">HAC<span class="hac-brand-plus">+</span></strong></span>
        <span class="hac-loading-secure"><span class="hac-loading-secure-dot"></span> SECURE SCHOOL CONNECTION</span>
      </header>
      <div class="hac-loading-intro">
        <span class="hac-loading-eyebrow">YOUR SCHOOL RECORDS</span>
        <h1>Getting your grades<span class="hac-loading-ellipsis" aria-hidden="true">...</span></h1>
        <p>We're connecting to St. Johns County Home Access Center and preparing your dashboard.</p>
      </div>
      <div class="hac-loading-progress" role="progressbar" aria-label="Connecting to Home Access Center">
        <span></span>
      </div>
      <section class="hac-loading-preview" aria-label="HACplus app preview">
        <div class="hac-loading-preview-heading"><span>YOUR SCHOOL, AT A GLANCE</span><span class="hac-preview-live"><i></i> PREVIEW</span></div>
        <div class="hac-loading-phones" aria-hidden="true">
          <div class="hac-preview-phone hac-preview-phone-back">
            <div class="hac-preview-notch"></div>
            <div class="hac-preview-screen">
              <div class="hac-preview-top"><b>HAC<span>plus</span></b><i>•••</i></div>
              <small>GOOD AFTERNOON</small><strong class="hac-preview-welcome">Your school<br>at a glance.</strong>
              <div class="hac-preview-gpa"><small>OVERALL GPA</small><b>3.86</b><span>↑ On track</span></div>
              <div class="hac-preview-mini-title">COURSES</div>
              <div class="hac-preview-course"><i></i><span>AP Calculus AB</span><b>92.7%</b></div>
              <div class="hac-preview-course"><i></i><span>AP Statistics</span><b>97.1%</b></div>
              <div class="hac-preview-course"><i></i><span>Environmental Sci.</span><b>88.8%</b></div>
            </div>
          </div>
          <div class="hac-preview-phone hac-preview-phone-main">
            <div class="hac-preview-notch"></div>
            <div class="hac-preview-screen">
              <div class="hac-preview-top"><b>HAC<span>plus</span></b><i>•••</i></div>
              <small>COURSE DETAILS</small><strong class="hac-preview-page-title">AP Calculus AB</strong>
              <div class="hac-preview-grade"><b>92.7%</b><span>Current grade</span></div>
              <div class="hac-preview-mini-title">ASSIGNMENTS <span>VIEW ALL</span></div>
              <div class="hac-preview-assignment"><i class="graded"></i><span><b>Limits Quiz</b><small>Quiz · Dec 18</small></span><strong>18/20</strong></div>
              <div class="hac-preview-assignment"><i class="graded"></i><span><b>Derivative Practice</b><small>Classwork · Dec 17</small></span><strong>24/25</strong></div>
              <div class="hac-preview-assignment"><i class="upcoming"></i><span><b>Applications Review</b><small>Homework · Due soon</small></span><strong>—</strong></div>
              <div class="hac-preview-tabs"><i>⌂</i><i>▤</i><i>◷</i><i>⚙</i></div>
            </div>
          </div>
          <div class="hac-preview-phone hac-preview-phone-front">
            <div class="hac-preview-notch"></div>
            <div class="hac-preview-screen">
              <div class="hac-preview-top"><b>HAC<span>plus</span></b><i>•••</i></div>
              <small>RECENT ACTIVITY</small><strong class="hac-preview-page-title">Recently graded</strong>
              <div class="hac-preview-activity"><span class="hac-preview-check">✓</span><span><b>Statistics Test</b><small>AP Statistics</small></span><strong>96%</strong></div>
              <div class="hac-preview-activity"><span class="hac-preview-check">✓</span><span><b>Lab Report</b><small>Environmental Sci.</small></span><strong>94%</strong></div>
              <div class="hac-preview-activity"><span class="hac-preview-check">✓</span><span><b>Marketing Project</b><small>International Marketing</small></span><strong>98%</strong></div>
              <div class="hac-preview-mini-title">UP NEXT</div>
              <div class="hac-preview-next"><b>Chapter 6 Review</b><small>Due tomorrow</small></div>
            </div>
          </div>
        </div>
      </section>
      <p class="hac-loading-status"><span class="hac-loading-spinner" aria-hidden="true"></span><span>${safeText(message)}</span></p>
    </section>
  </main>`;
}
async function signInPrivate(event) {
  event.preventDefault();
  if (!supabase || busy) return;
  const username = root.querySelector('#private-email')?.value.trim() || '';
  const passwordInput = root.querySelector('#private-password');
  const password = passwordInput?.value || '';
  if (passwordInput) passwordInput.value = '';
  if (!username || !password) {
    root.querySelector('#private-login-status').textContent = 'Enter your HAC S# and school password.';
    return;
  }
  busy = true;
  const button = root.querySelector('#private-signin');
  const status = root.querySelector('#private-login-status');
  if (button) button.disabled = true;
  renderHacLoading();
  let loginEventTracked = false;
  try {
    const response = await fetch(`${config.supabaseUrl}/functions/v1/hac-fetch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: config.supabaseAnonKey, Authorization: `Bearer ${config.supabaseAnonKey}` },
      body: JSON.stringify({ student_login: true, username, password, access_token: studentAccessToken(), recent_limit: 500 }),
      cache: 'no-store', credentials: 'omit'
    });
    let result;
    try { result = await response.json(); } catch { throw new Error(`HACplus returned an unreadable response (HTTP ${response.status}).`); }
    if (!response.ok || !result?.ok) {
      const code = result?.error?.code || 'UPSTREAM_ERROR';
      trackHacAnalytics('student_login_failed', { code });
      loginEventTracked = true;
      const messages = {
        BAD_REQUEST: 'Enter a valid St. Johns HAC S# and password.',
        INVALID_CREDENTIALS: 'HAC did not accept that S# or password. Check them and try again.',
        ACCOUNT_LOCKED: 'HAC reports this account is locked. Contact your school.',
        CAPTCHA_REQUIRED: 'HAC requires additional verification. Sign in on the school HAC website first.',
        RATE_LIMITED: 'Too many sign-in attempts. Wait 15 minutes before trying again.',
        UNEXPECTED_LOGIN_PAGE: 'The HAC login page changed and needs an integration update.',
        UPSTREAM_ERROR: 'Could not complete the HAC connection. Try again shortly.'
      };
      throw new Error(messages[code] || `HAC sign-in failed (HTTP ${response.status}).`);
    }
    trackHacAnalytics('student_login_success', { code: 'OK' });
    loginEventTracked = true;
    localStorage.setItem(STUDENT_TOKEN_KEY, studentAccessToken());
    currentSnapshot = toSnapshot(result);
    localStorage.setItem('hacplus.snapshot.v1', JSON.stringify(currentSnapshot));
    busy = false;
    renderDashboard(currentSnapshot);
  } catch (error) {
    if (!loginEventTracked) trackHacAnalytics('student_login_failed', { code: 'NETWORK' });
    busy = false;
    renderPrivateLogin(error?.message || 'Could not connect to HACplus. Try again.');
  }
}
function privateModeActive() {
  return config.privateLoginConfigured === true &&
    config.privateTestPath === config.basePath &&
    location.pathname === config.basePath &&
    location.origin === config.privateAppOrigin &&
    location.protocol === 'https:' &&
    Boolean(config.supabaseUrl.startsWith('https://') && config.supabaseAnonKey && config.privateAppOrigin);
}

async function signIn() {
  if (!supabase || busy || privateModeActive()) return;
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
  const passwordField = document.querySelector('#private-password');
  if (passwordField) passwordField.value = '';
  localStorage.removeItem(STUDENT_TOKEN_KEY);
  localStorage.removeItem('hacplus.snapshot.v1');
  authEpoch += 1;
  activeUserId = null; currentSnapshot = null; busy = false; inFlight = null;
  renderPrivateLogin('Signed out on this device. Hourly checks continue until you choose “Forget this account”.');
}

async function loadLatest(epoch = authEpoch, expectedUserId = null) {
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (epoch !== authEpoch) return;
  // A temporary auth/network lookup failure is a refresh failure, not a sign-out.
  if (authError) throw authError;
  if (!user || (expectedUserId && user.id !== expectedUserId)) {
    throw new Error('Your existing session could not be verified during this refresh. Your saved dashboard remains available.');
  }
  activeUserId = user.id;
  const userId = user.id;
  const { data: isOwner, error: ownerError } = await supabase.rpc('bridge_is_owner', { candidate: userId });
  if (!stillCurrent(epoch, userId)) return;
  if (ownerError) throw ownerError;
  if (isOwner !== true) throw new Error('This account could not be verified for the dashboard. Your last saved grades are being kept on screen.');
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
  if (busy) return;
  root.querySelector('#hac-sync-go')?.click();
}

function scheduleSessionTransition(sessionNow, reason) {
  // Supabase requires onAuthStateChange callbacks to remain synchronous. Defer
  // all SDK calls until after the callback stack has unwound.
  const epoch = authEpoch;
  queueMicrotask(() => {
    if (reason === 'SIGNED_OUT' || !sessionNow) {
      authEpoch += 1; activeUserId = null; currentSnapshot = null; busy = false; inFlight = null;
      if (privateModeActive()) renderPrivateLogin(); else renderLogin(); return;
    }
    if (epoch !== authEpoch || !sessionNow.user?.id) return;
    const key = `${sessionNow.user.id}:${sessionNow.access_token || ''}`;
    if (inFlight?.key === key) return;
    const requestEpoch = authEpoch;
    const promise = loadLatest(requestEpoch, sessionNow.user.id)
      .catch(error => {
        if (requestEpoch !== authEpoch) return;
        console.warn('[HAC+] Background snapshot refresh failed; retaining the current session and dashboard.', error);
        if (currentSnapshot && Array.isArray(currentSnapshot.courses)) {
          renderDashboard(currentSnapshot, true);
          const status = root.querySelector('#dashboard-status');
          if (status) status.textContent = 'Could not refresh right now. Your last successfully loaded grades are still available.';
        } else if (privateModeActive()) {
          renderPrivateLogin('Could not refresh your saved grades. Your sign-in is being kept; try again shortly.');
        } else {
          renderLogin('Could not refresh your dashboard. Please try again shortly.');
        }
      })
      .finally(() => { if (inFlight?.key === key) inFlight = null; });
    inFlight = { key, promise };
  });
}
function ensurePullIndicator() {
  if (pullIndicator?.isConnected) return pullIndicator;
  pullIndicator = document.createElement('div');
  pullIndicator.className = 'hac-pull-indicator';
  pullIndicator.setAttribute('role', 'status');
  pullIndicator.setAttribute('aria-live', 'polite');
  pullIndicator.innerHTML = '<span class="hac-pull-ring" aria-hidden="true"></span><span class="hac-pull-label">Pull to refresh</span>';
  document.body.append(pullIndicator);
  return pullIndicator;
}
function updatePullIndicator(distance) {
  const indicator = ensurePullIndicator();
  const progress = Math.min(1, distance / 88);
  indicator.style.setProperty('--pull-progress', String(progress));
  indicator.style.top = `calc(env(safe-area-inset-top) + ${Math.max(8, Math.min(distance - 42, 76))}px)`;
  indicator.classList.add('visible');
  indicator.classList.toggle('ready', distance >= 88);
  indicator.querySelector('.hac-pull-label').textContent = distance >= 88 ? 'Release to refresh' : 'Pull to refresh';
}
function startPull(e) {
  if (pullRefreshing || window.scrollY > 0 || e.touches.length !== 1) return;
  pullStartY = e.touches[0].clientY;
  pullDistance = 0;
}
function movePull(e) {
  if (pullStartY === null || pullRefreshing || window.scrollY > 0 || e.touches.length !== 1) return;
  const delta = e.touches[0].clientY - pullStartY;
  if (delta <= 0) return;
  pullDistance = Math.min(delta, 150);
  if (pullDistance > 8) {
    e.preventDefault();
    updatePullIndicator(pullDistance);
  }
}
function endPull() {
  const shouldRefresh = pullStartY !== null && pullDistance >= 88 && !pullRefreshing;
  pullStartY = null;
  if (shouldRefresh) {
    pullRefreshing = true;
    const indicator = ensurePullIndicator();
    indicator.classList.add('visible', 'refreshing');
    indicator.classList.remove('ready');
    indicator.querySelector('.hac-pull-label').textContent = 'Refreshing HAC…';
    refresh();
  } else if (!pullRefreshing) {
    pullIndicator?.classList.remove('visible', 'ready');
  }
  pullDistance = 0;
}
document.addEventListener('touchstart', startPull, { passive: true });
document.addEventListener('touchmove', movePull, { passive: false });
document.addEventListener('touchend', endPull, { passive: true });
document.addEventListener('touchcancel', endPull, { passive: true });
window.addEventListener('hacplus:refresh-complete', e => {
  const indicator = ensurePullIndicator();
  if (!pullRefreshing) return;
  indicator.classList.remove('refreshing');
  indicator.classList.add('complete');
  indicator.querySelector('.hac-pull-label').textContent = e.detail?.ok ? 'HAC refresh complete' : (e.detail?.message || 'HAC refresh failed');
  pullRefreshing = false;
  window.setTimeout(() => indicator.classList.remove('visible', 'complete'), 1900);
});

async function boot() {
  if (!config.supabaseUrl.startsWith('https://') || !config.supabaseAnonKey) {
    renderPrivateLogin('HACplus connection is not configured. Please contact the dashboard administrator.');
    return;
  }
  supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
  const token = localStorage.getItem(STUDENT_TOKEN_KEY);
  let showedCache = false;
  if (token) {
    try {
      const local = JSON.parse(localStorage.getItem('hacplus.snapshot.v1') || 'null');
      if (local && Array.isArray(local.courses)) {
        currentSnapshot = local;
        renderDashboard(local);
        showedCache = true;
      }
    } catch { localStorage.removeItem('hacplus.snapshot.v1'); }
    try {
      const response = await fetch(`${config.supabaseUrl}/functions/v1/hac-fetch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: config.supabaseAnonKey, Authorization: `Bearer ${config.supabaseAnonKey}` },
        body: JSON.stringify({ cached_snapshot: true, access_token: token }),
        cache: 'no-store', credentials: 'omit'
      });
      const data = await response.json();
      if (data?.ok && data.cached) {
        currentSnapshot = toSnapshot(data);
        localStorage.setItem('hacplus.snapshot.v1', JSON.stringify(currentSnapshot));
        renderDashboard(currentSnapshot);
        return;
      }
      if (!data?.ok) {
        // Do not discard a valid local session or cached grades because a
        // background lookup failed, timed out, or returned a temporary error.
        if (showedCache) renderDashboard(currentSnapshot, true);
      }
    } catch {
      if (showedCache) renderDashboard(currentSnapshot, true);
      else renderPrivateLogin('Could not refresh your saved grades. Your sign-in is being kept; try again shortly.');
    }
    if (showedCache) return;
  }
  renderPrivateLogin(token ? 'Could not load your saved grades yet. Your sign-in is being kept; try again shortly.' : '');
}
boot();
