// Live "Sync from HAC" panel (school credentials).
// Display-only: results are shown on this page and are never written to the saved snapshot.
// The HAC password is cleared from the DOM before any network call and is never stored in the browser.

const FUNCTION_PATH = '/functions/v1/hac-fetch';

const ERROR_TEXT = Object.freeze({
  INVALID_CREDENTIALS: 'HAC rejected that username or password. Nothing was saved. Check it on the HAC site first; repeated wrong attempts can lock your account.',
  ACCOUNT_LOCKED: 'HAC says this account is locked. Unlock it with your school, then try again.',
  CAPTCHA_REQUIRED: 'HAC is asking for a CAPTCHA, which HACplus cannot complete. Sign in on the HAC site yourself, then try again later.',
  CREDENTIALS_NEED_UPDATE: 'Your saved HAC password was rejected earlier, so it was not tried again. Enter your password to continue.',
  NO_CREDENTIALS: 'No saved HAC password. Enter your username and password.',
  UNAUTHORIZED: 'Your HACplus session expired. Sign out and sign in again.',
  FORBIDDEN: 'This HACplus account is not allowed to use HAC sync.',
  UNEXPECTED_LOGIN_PAGE: 'HAC’s sign-in page did not look as expected, so nothing was done. Tell the developer.',
  SESSION_EXPIRED: 'HAC did not accept the session. Try again in a moment.',
  UPSTREAM_ERROR: 'Could not reach HAC. Try again in a moment.',
  BAD_REQUEST: 'Enter your HAC username and password.',
  NETWORK: 'Network error reaching HACplus. Check your connection and try again.'
});

export function errorMessage(code, detail) {
  const text = ERROR_TEXT[code] || 'HAC sync failed. Nothing was saved.';
  // The server's detail strings are fixed, non-sensitive sentences; show them for this one code.
  return code === 'UNEXPECTED_LOGIN_PAGE' && typeof detail === 'string' && detail.length < 200
    ? `${text} (${detail})`
    : text;
}

// One-line summary of the login-page check (field names only; no values are ever returned).
export function describeDiagnose(d) {
  if (!d || typeof d !== 'object') return 'No details returned.';
  const forms = Array.isArray(d.forms) ? d.forms : [];
  const parts = forms.map(f =>
    `[${String(f.method || '').toUpperCase()} ${f.action || '(same page)'}: ${
      (Array.isArray(f.inputs) ? f.inputs : []).map(i => i.name || i.type || i.tag).join(', ')}]`);
  return `HAC login page: HTTP ${d.status}, CAPTCHA: ${d.captcha ? 'yes' : 'no'}, forms: ${parts.join(' ') || 'none found'}`;
}

// HAC Measure {raw, value, kind} -> the dashboard's {value, provenance} metric.
// Nothing is inferred: HAC does not say whether a displayed number is rounded, so numbers are
// labelled "as_displayed", blanks are "missing", and non-numeric codes are kept verbatim.
export function toMetric(m, { allowCode = false } = {}) {
  if (!m || typeof m !== 'object' || m.kind === 'blank') return { value: null, provenance: 'missing' };
  if (m.kind === 'numeric' && Number.isFinite(m.value)) return { value: m.value, provenance: 'as_displayed' };
  if (m.kind === 'code' && allowCode && typeof m.raw === 'string' && m.raw) {
    return { value: m.raw, provenance: 'as_displayed' };
  }
  return { value: null, provenance: 'missing' };
}

// Maps the hac-fetch response to the snapshot shape renderDashboard() already understands.
// Category weights are not supplied by HAC sync, so `weights` is omitted (what-if stays unavailable).
export function toSnapshot(result) {
  const courses = (Array.isArray(result?.courses) ? result.courses : []).map((course, ci) => ({
    name: String(course?.name || ''),
    grade: toMetric(course?.average),
    ...(course?.weights && typeof course.weights === 'object' ? { weights: course.weights } : {}),
    ...(course?.categorySummary && typeof course.categorySummary === 'object' ? { categorySummary: course.categorySummary } : {}),
    assignments: (Array.isArray(course?.assignments) ? course.assignments : []).map((a, ai) => ({
      id: `hac-${ci}-${ai}`,
      name: String(a?.name || ''),
      category: String(a?.category || ''),
      dateDue: String(a?.dateDue?.raw || a?.dateDue?.iso || ''),
      dateAssigned: String(a?.dateAssigned?.raw || a?.dateAssigned?.iso || ''),
      score: {
        earned: toMetric(a?.score, { allowCode: true }),
        possible: toMetric(a?.totalPoints, { allowCode: true })
      },
      percentage: toMetric(a?.percentage),
      weightedScore: toMetric(a?.weightedScore, { allowCode: true }),
      weightedTotalPoints: toMetric(a?.weightedTotalPoints, { allowCode: true }),
      weight: toMetric(a?.weight)
    }))
  }));
  return {
    courses,
    student_name: typeof result?.student_name === 'string' ? result.student_name : (typeof result?.demographics?.name === 'string' ? result.demographics.name : ''),
    demographics: result?.demographics && typeof result.demographics === 'object' ? result.demographics : null,
    student: result?.demographics && typeof result.demographics === 'object' ? { name: result.demographics.name || '', student_number: result.demographics.studentId || '' } : null,
    source_checked_at: typeof result?.fetched_at === 'string' ? result.fetched_at : '',
    live: true,
    savedPassword: result?.saved_password === true,
    warnings: Array.isArray(result?.warnings) ? result.warnings : [],
    transcript: result?.transcript && typeof result.transcript === 'object' ? result.transcript : null,
    attendance: Array.isArray(result?.attendance) ? result.attendance : []
  };
}

export function mountHacSync(container, { config, isCurrent, onResult }) {
  if (!container) return;
  container.innerHTML = `
    <div class="hac-sync-quiet">
      <button class="hac-sync-quiet-button" id="hac-sync-go" type="button">↻ <span>Refresh from HAC</span></button>
      <span id="hac-sync-status" role="status" aria-live="polite"></span><button class="hac-sync-forget" id="hac-forget" type="button">Forget this account</button>
    </div>`;
  const button = container.querySelector('#hac-sync-go');
  const status = container.querySelector('#hac-sync-status');
  let working = false;
  function showCredentialUpdate() {
    if (container.querySelector('#hac-credential-update')) return;
    const form = document.createElement('form');
    form.id = 'hac-credential-update';
    form.className = 'hac-credential-update';
    form.innerHTML = '<strong>Update your HAC sign-in</strong><label for="hac-update-username">HAC username (S#)</label><input id="hac-update-username" name="username" type="text" inputmode="text" autocomplete="username" autocapitalize="characters" required maxlength="32"><label for="hac-update-password">Current HAC password</label><input id="hac-update-password" name="password" type="password" autocomplete="current-password" required maxlength="256"><button type="submit">Verify and save password</button><small>Your password is sent securely for verification and is not stored in this browser.</small>';
    container.append(form);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (working) return;
      const username = form.querySelector('[name="username"]').value.trim();
      const passwordField = form.querySelector('[name="password"]');
      const password = passwordField.value;
      passwordField.value = '';
      const token = localStorage.getItem('hacplus.student-session.v1');
      const submit = form.querySelector('button[type="submit"]');
      if (!username || !password || !token) { status.textContent = 'Enter your HAC username and password.'; return; }
      working = true;
      submit.disabled = true;
      submit.textContent = 'Verifying with HAC…';
      status.textContent = 'Verifying your updated HAC credentials…';
      try {
        const response = await fetch(`${config.supabaseUrl}${FUNCTION_PATH}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: config.supabaseAnonKey, Authorization: `Bearer ${config.supabaseAnonKey}` },
          body: JSON.stringify({ student_login: true, username, password, access_token: token }),
          cache: 'no-store', credentials: 'omit'
        });
        const result = await response.json();
        if (!response.ok || !result?.ok) {
          status.textContent = errorMessage(result?.error?.code, result?.error?.message);
          passwordField.value = '';
          submit.disabled = false;
          submit.textContent = 'Verify and save password';
          if (result?.error?.code === 'INVALID_CREDENTIALS' || result?.error?.code === 'ACCOUNT_LOCKED') status.textContent += ' Check your credentials on the HAC website before trying again.';
        } else {
          form.remove();
          status.textContent = 'HAC credentials updated. Grades refreshed successfully.';
          onResult(toSnapshot(result));
          window.dispatchEvent(new CustomEvent('hacplus:refresh-complete', { detail: { ok: true, message: 'HAC refresh complete.' } }));
        }
      } catch {
        status.textContent = errorMessage('NETWORK');
        submit.disabled = false;
        submit.textContent = 'Verify and save password';
      } finally {
        working = false;
      }
    });
  }
  container.querySelector('#hac-forget').addEventListener('click', async () => {
    if (!confirm('Forget this HAC account on this device and delete its saved password? Hourly updates will stop.')) return;
    const token = localStorage.getItem('hacplus.student-session.v1');
    try {
      await fetch(`${config.supabaseUrl}${FUNCTION_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: config.supabaseAnonKey, Authorization: `Bearer ${config.supabaseAnonKey}` },
        body: JSON.stringify({ forget_student: true, access_token: token }),
        cache: 'no-store', credentials: 'omit'
      });
    } finally {
      localStorage.removeItem('hacplus.student-session.v1');
      localStorage.removeItem('hacplus.snapshot.v1');
      location.reload();
    }
  });
  button.addEventListener('click', async () => {
    if (working) return;
    const token = localStorage.getItem('hacplus.student-session.v1');
    if (!token) { status.textContent = 'Sign in with HAC to refresh your grades.'; return; }
    working = true;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.innerHTML = '<span class="hac-refresh-spinner" aria-hidden="true"></span><span>Refreshing grades…</span>';
    status.textContent = 'Checking for updated grades…';
    const overlay = document.createElement('div');
    overlay.className = 'hac-refresh-overlay';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');
    overlay.innerHTML = '<div class="hac-refresh-overlay-card"><span class="hac-refresh-spinner hac-refresh-spinner-large" aria-hidden="true"></span><strong>Refreshing your grades</strong><span>Checking Home Access Center…</span></div>';
    document.body.append(overlay);
    try {
      const response = await fetch(`${config.supabaseUrl}${FUNCTION_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: config.supabaseAnonKey, Authorization: `Bearer ${config.supabaseAnonKey}` },
        body: JSON.stringify({ refresh_saved: true, access_token: token }),
        cache: 'no-store', credentials: 'omit'
      });
      const result = await response.json();
      if (typeof isCurrent === 'function' && !isCurrent()) return;
      if (!response.ok || !result?.ok) {
        const code = result?.error?.code;
        status.textContent = errorMessage(code, result?.error?.message);
        if (code === 'CREDENTIALS_NEED_UPDATE' || code === 'INVALID_CREDENTIALS') showCredentialUpdate();
      } else {
        onResult(toSnapshot(result));
        status.textContent = 'HAC refresh complete. Grades are up to date.';
      }
    } catch {
      status.textContent = errorMessage('NETWORK');
    } finally {
      working = false;
      button.disabled = false;
      button.removeAttribute('aria-busy');
      button.innerHTML = '↻ <span>Refresh from HAC</span>';
      overlay.remove();
      window.dispatchEvent(new CustomEvent('hacplus:refresh-complete', { detail: { ok: status.textContent.startsWith('HAC refresh complete.'), message: status.textContent } }));
    }
  });
}
