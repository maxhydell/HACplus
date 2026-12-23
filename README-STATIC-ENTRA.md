# Static Microsoft Entra frontend (cumulative v2.4)

This is a separate Vite app for GitHub Pages. It does not export or host Next.js route handlers. The existing synthetic `/prototype` route remains in the v2.1 source tree and is not the production Pages entry point. Pages shows a neutral Microsoft sign-in screen until the private configuration gates are deliberately set.

## Build

Pin Node.js 22.x and npm 10.x. Set `VITE_BASE_PATH` to the exact repository subpath (for example `/grade-mate/`), `VITE_APP_ORIGIN` to the Pages origin, `VITE_OAUTH_CALLBACK_URL` to that exact origin plus repository path, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_ENTRA_PROVIDER_CONFIGURED=true` only after an administrator independently verifies the exact Entra tenant and Supabase Azure provider setup. No tenant fallback is allowed. Do not set production gates in this source package by default.

Run `npm ci` then `npm run build` from `static-frontend/`. `vite.config.js` rejects non-absolute, traversal-like, or non-trailing-slash base paths. The lockfile is intentionally not fabricated: dependency registry access was unavailable during this patch build, so `package-lock.json` could not be generated or validated. Before production, generate and commit it using the pinned Node/npm toolchain, then require `npm ci` and a clean `npm run build` in CI. The dependency versions in `package.json` are exact pins.

## Authentication and session

Only Supabase Azure OAuth (`provider: azure`) with PKCE is exposed. Supabase Auth handles the callback at the exact static root path. The SDK's PKCE verifier storage entry is retained verbatim (including its non-JSON string format); only Microsoft `provider_token` and `provider_refresh_token` fields are stripped from persisted session JSON. A short-lived Supabase end-user session is retained in browser storage as requested. No grade payload is stored in localStorage or IndexedDB. No password, Google, email OTP, magic-link, or generic tenant flow exists.

The auth state callback is synchronous. It queues SDK work after callback return and deduplicates the boot-session and `SIGNED_IN` transitions. An auth epoch invalidates pending reads on sign-out/account changes; every awaited read is checked before protected content can render. Refresh updates its existing button in place, restores focus after a successful view update, and always clears its spinner while the same authorized session remains active.

## Data contracts

The current ingest writer accepts only names prefixed `Sample` or `Synthetic`; it is a QA/test writer, not a production school-data connector. Do not remove that guard or send real data to it.

A separate `normalized-v1` contract exists but is disabled unless the private Edge Function environment variable `NORMALIZED_CONTRACT_ENABLED=true` is explicitly set. It requires explicit `exact`, `rounded`, or `missing` provenance and precision for each grade/score value. `missing` must carry `value: null` and `precision: null`; exactness is never inferred from decimal formatting. Assignment scores contain independent `earned` and `possible` provenance values. This contract is a schema design only; it has not been connected to any real source and must remain disabled until independently reviewed.

## Database safety

The migration serializes every write per owner with a transaction-scoped advisory lock before reading the head row, including first writes when no head row exists. Security-definer implementations are in the non-exposed `private` schema; public PostgREST wrappers are security-invoker and have narrow grants. `snapshot_writer` is a dedicated machine login role, not a browser role, and receives function execution only, no direct table read/write grants. The Edge Function still requires a private machine token and database connection string; neither belongs in browser assets.

A concurrent-first-write `pgbench` script is included under `tests/postgres/`. It was not run because no Postgres server/client was available in this environment. Regex/source tests do not prove database lock behavior.

## Verification boundaries

The test suite includes source/regex acceptance tests, synthetic model tests, and a local mocked HTTP harness. These are not a live browser OAuth session. No Postgres race test, Supabase Auth/RLS project, Microsoft Entra tenant, GitHub Pages deployment, or production school source was exercised. No account, provider, secret, deployment, external write, or live data transfer was performed.
