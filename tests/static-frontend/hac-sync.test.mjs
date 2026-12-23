import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { toMetric, toSnapshot, errorMessage, describeDiagnose } from '../../static-frontend/src/hacSync.js';

const src = await readFile(new URL('../../static-frontend/src/hacSync.js', import.meta.url), 'utf8');

// All values below are fictional.
const fake = {
  ok: true,
  fetched_at: '2026-12-19T12:00:00.000Z',
  saved_password: false,
  warnings: [],
  courses: [
    {
      name: 'Fictional Course', average: { raw: '91.5', value: 91.5, kind: 'numeric' }, assignmentCount: 3,
      weights: { formative: 30, summative: 70 },
      categorySummary: {
        formative: { average: { raw: '97.06%', value: 97.06, kind: 'numeric' }, weight: { raw: '30.00', value: 30, kind: 'numeric' } },
        summative: { average: { raw: '97.14%', value: 97.14, kind: 'numeric' }, weight: { raw: '70.00', value: 70, kind: 'numeric' } }
      },
      assignments: [
        { name: 'A', category: 'Tests', score: { raw: '18', value: 18, kind: 'numeric' }, totalPoints: { raw: '20', value: 20, kind: 'numeric' }, weightedScore: { raw: '9', value: 9, kind: 'numeric' }, weightedTotalPoints: { raw: '10', value: 10, kind: 'numeric' }, weight: { raw: '0.5', value: 0.5, kind: 'numeric' } },
        { name: 'B', category: 'Quizzes', score: { raw: 'M', value: null, kind: 'code' }, totalPoints: { raw: '10', value: 10, kind: 'numeric' } },
        { name: 'C', category: 'Homework', score: { raw: '', value: null, kind: 'blank' }, totalPoints: { raw: '', value: null, kind: 'blank' } }
      ]
    },
    { name: 'No Grade Yet', average: { raw: '', value: null, kind: 'blank' }, assignmentCount: 0, assignments: [] }
  ]
};

test('numbers are labelled as displayed; exact vs rounded is never inferred', () => {
  const m = toMetric({ raw: '91.5', value: 91.5, kind: 'numeric' });
  assert.deepEqual(m, { value: 91.5, provenance: 'as_displayed' });
  assert.notEqual(m.provenance, 'exact');
  assert.notEqual(m.provenance, 'rounded');
});

test('blank stays missing and is not turned into zero', () => {
  assert.deepEqual(toMetric({ raw: '', value: null, kind: 'blank' }), { value: null, provenance: 'missing' });
  assert.deepEqual(toMetric(undefined), { value: null, provenance: 'missing' });
});

test('codes are kept verbatim for scores but never used as a course grade', () => {
  const code = { raw: 'M', value: null, kind: 'code' };
  assert.deepEqual(toMetric(code, { allowCode: true }), { value: 'M', provenance: 'as_displayed' });
  assert.deepEqual(toMetric(code), { value: null, provenance: 'missing' });
});

test('snapshot mapping keeps missing grades missing and invents no weights', () => {
  const s = toSnapshot(fake);
  assert.equal(s.live, true);
  assert.equal(s.source_checked_at, '2026-12-19T12:00:00.000Z');
  assert.equal(s.courses[0].grade.value, 91.5);
  assert.equal(s.courses[1].grade.provenance, 'missing');
  assert.deepEqual(s.courses[0].weights, { formative: 30, summative: 70 });
  assert.equal(s.courses[0].categorySummary.formative.average.value, 97.06);
  assert.equal(s.courses[0].categorySummary.summative.average.value, 97.14);
  assert.equal(s.courses[0].assignments[0].weightedScore.value, 9);
  assert.equal(s.courses[0].assignments[0].weightedTotalPoints.value, 10);
  assert.equal(s.courses[0].assignments[0].weight.value, 0.5);
  assert.equal(s.courses[0].assignments[1].score.earned.value, 'M');
  assert.equal(s.courses[0].assignments[2].score.earned.provenance, 'missing');
  assert.equal(new Set(s.courses[0].assignments.map(a => a.id)).size, 3);
});

test('every typed error code has a plain message and unknown codes are safe', () => {
  for (const c of ['INVALID_CREDENTIALS', 'ACCOUNT_LOCKED', 'CAPTCHA_REQUIRED', 'CREDENTIALS_NEED_UPDATE', 'NO_CREDENTIALS', 'UNAUTHORIZED', 'FORBIDDEN', 'UNEXPECTED_LOGIN_PAGE', 'UPSTREAM_ERROR', 'NETWORK']) {
    assert.match(errorMessage(c), /\w/);
  }
  assert.match(errorMessage('SOMETHING_NEW'), /Nothing was saved/);
});

test('student sign-in clears the HAC password and does not persist it in browser storage', async () => {
  const main = await readFile(new URL('../../static-frontend/src/main.js', import.meta.url), 'utf8');
  assert.ok(main.indexOf("passwordInput.value = ''") < main.indexOf("student_login: true"));
  assert.ok(main.includes("student_login: true"));
  assert.ok(main.includes("credentials: 'omit'"));
  assert.ok(!main.includes("localStorage.setItem('password'"));
  assert.ok(!main.includes('localStorage.setItem("password"'));
});

test('unexpected-login-page error shows the fixed server detail; other errors do not echo server text', () => {
  assert.match(errorMessage('UNEXPECTED_LOGIN_PAGE', 'Login form has no verification fields.'), /no verification fields/);
  assert.doesNotMatch(errorMessage('INVALID_CREDENTIALS', 'anything'), /anything/);
});

test('diagnose summary lists field names only', () => {
  const text = describeDiagnose({ status: 200, captcha: false, forms: [{ method: 'post', action: '/x', inputs: [{ tag: 'input', name: 'A.User', type: 'text' }, { tag: 'input', name: '', type: 'password' }] }] });
  assert.match(text, /POST \/x: A\.User, password/);
  assert.match(text, /CAPTCHA: no/);
});
