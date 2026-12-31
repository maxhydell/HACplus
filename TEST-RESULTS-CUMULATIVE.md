# Cumulative v2.4.0 verification results

- Static frontend source/regex tests: 14 passed, 0 failed (including a source assertion that the non-JSON PKCE verifier string is persisted verbatim).
- Existing bridge local mocked HTTP test: 1 passed, 0 failed.
- Existing synthetic prototype behavior tests: 8 passed, 0 failed.
- Total executed tests across those three suites: 23 passed, 0 failed.
- `node --check static-frontend/src/main.js`: passed.
- SQL race strategy: source assertion confirms advisory lock occurs before head lookup and insert. This is a regex/source check only, not an actual PostgreSQL race test.

Not run / not verified:
- PostgreSQL migration execution or concurrent transaction race test (`psql`/`pgbench` unavailable).
- Supabase live Auth, RLS, RPC, Edge Function, or database connection.
- Microsoft Entra tenant OAuth / PKCE in a real browser.
- Vite production build of this exact revised tree. npm registry access timed out and the dependency cache did not contain the packages. Exact dependency versions are pinned, but a reproducible `package-lock.json` could not be generated; do not claim `npm ci` reproducibility until the lockfile is generated and checked in CI.
- Live GitHub Pages asset routing, browser focus behavior, or mobile browser integration.

The local HTTP harness uses mocks. Source regex tests are not runtime tests. No real school data, credentials, account registration, external writes, or deployment were used.
