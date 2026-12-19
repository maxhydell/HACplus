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
    assignments: (Array.isArray(course?.assignments) ? course.assignments : []).map((a, ai) => ({
      id: `hac-${ci}-${ai}`,
      name: String(a?.name || ''),
      category: String(a?.category || ''),
      dateDue: String(a?.dateDue?.raw || a?.dateDue?.iso || ''),
      dateAssigned: String(a?.dateAssigned?.raw || a?.dateAssigned?.iso || ''),
      score: {
        earned: toMetric(a?.score, { allowCode: true }),
        possible: toMetric(a?.totalPoints, { allowCode: true })
      }
    }))
  }));
  return {
    courses,
    source_checked_at: typeof result?.fetched_at === 'string' ? result.fetched_at : '',
    live: true,
    savedPassword: result?.saved_password === true,
    warnings: Array.isArray(result?.warnings) ? result.warnings : []
  };
}

export function mountHacSync(container, { config, getClient, isCurrent, onResult }) {
  if (!container) return;
  container.innerHTML = `
    <details class="hac-sync">
      <summary class="hac-sync-summary">
        <span><strong>Sync from HAC</strong><small>Load live grades once. Display only; your saved snapshot is not changed.</small></span>
        <span class="hac-grade-estimate-tag">SCHOOL LOGIN</span>
      </summary>
      <form class="hac-sync-body" id="hac-sync-form" method="post" novalidate>
        <p class="hac-grade-muted">This is your <strong>school</strong> HAC login. It is sent over HTTPS to your own Supabase project, used for a single sign-in, and cleared from this page immediately. It is not your HACplus password.</p>
        <div class="hac-sync-grid">
          <label>HAC username
            <input id="hac-username" name="hac-username" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="128">
          </label>
          <label>HAC password
            <input id="hac-password" name="hac-password" type="password" autocomplete="off" maxlength="256">
          </label>
        </div>
        <label class="hac-sync-check">
          <input id="hac-remember" type="checkbox"> Remember my HAC password (encrypted on the server)
        </label>
        <div class="hac-sync-actions">
          <button id="hac-sync-go" class="hac-grade-button hac-grade-button-primary" type="submit">Sync from HAC</button>
          <button id="hac-sync-saved" class="hac-grade-button hac-grade-button-quiet" type="button">Use saved password</button>
          <button id="hac-sync-forget" class="hac-grade-button hac-grade-button-quiet" type="button">Forget saved password</button>
          <button id="hac-sync-check" class="hac-grade-button hac-grade-button-quiet" type="button">Check HAC login page (no password)</button>
        </div>
        <p id="hac-sync-status" class="hac-sync-status" role="status" aria-live="polite"></p>
      </form>
    </details>`;

  const form = container.querySelector('#hac-sync-form');
  const status = container.querySelector('#hac-sync-status');
  const buttons = [...container.querySelectorAll('button')];
  let working = false; // one request at a time; there are no automatic retries

  const setWorking = (on, message = '') => {
    working = on;
    buttons.forEach(b => { b.disabled = on; });
    status.textContent = message;
  };

  async function call(body) {
    const client = getClient();
    const { data } = client ? await client.auth.getSession() : { data: {} };
    const token = data?.session?.access_token;
    if (!token) return { ok: false, error: { code: 'UNAUTHORIZED' } };
    let res;
    try {
      res = await fetch(`${config.supabaseUrl}${FUNCTION_PATH}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          apikey: config.supabaseAnonKey
        },
        body: JSON.stringify(body),
        cache: 'no-store',
        credentials: 'omit'
      });
    } catch {
      return { ok: false, error: { code: 'NETWORK' } };
    }
    try { return await res.json(); } catch { return { ok: false, error: { code: 'UPSTREAM_ERROR' } }; }
  }

  async function run(body, workingText) {
    if (working) return;
    setWorking(true, workingText);
    const result = await call(body); // the password input was already cleared before this call
    if (typeof isCurrent === 'function' && !isCurrent()) return; // signed out meanwhile: drop result
    if (!result?.ok) {
      setWorking(false, errorMessage(result?.error?.code, result?.error?.message));
      return;
    }
    if (result.diagnose) {
      setWorking(false, describeDiagnose(result.diagnose));
      return;
    }
    if (result.forgotten) {
      setWorking(false, 'Saved HAC password removed.');
      return;
    }
    onResult(toSnapshot(result));
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const username = container.querySelector('#hac-username').value.trim();
    const passwordInput = container.querySelector('#hac-password');
    const password = passwordInput.value;
    const remember = container.querySelector('#hac-remember').checked;
    passwordInput.value = ''; // clear before any network operation
    if (!username || !password) { status.textContent = errorMessage('BAD_REQUEST'); return; }
    run({ username, password, save_password: remember, recent_limit: 100 }, 'Signing in to HAC…');
  });
  container.querySelector('#hac-sync-saved').addEventListener('click', () => {
    run({ recent_limit: 100 }, 'Using saved HAC password…');
  });
  container.querySelector('#hac-sync-check').addEventListener('click', () => {
    run({ diagnose: true }, 'Checking the HAC login page…');
  });
  container.querySelector('#hac-sync-forget').addEventListener('click', () => {
    run({ forget_password: true }, 'Removing saved password…');
  });
}
