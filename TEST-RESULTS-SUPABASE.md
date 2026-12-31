# Supabase bridge test results

Executed locally against fictional fixtures only (Node.js test harness; no Supabase project or external service connected).

- `node --test tests/bridge/*.test.mjs` — 14 passed, 0 failed.
- `node tests/prototype-behavior.test.mjs` — 8 passed.
- `node tests/prototype-layout-isolation.test.mjs` — 6 passed.
- `git diff --check` — passed.

Coverage includes HTTP-level owner read and machine POST routes in a test-only local harness; signed-out and wrong-owner read denial; signed-out and owner write denial; writer read denial; missing config fail-closed behavior; strict synthetic fixture validation; duplicate idempotence; stale rejection; a later unchanged-grade hourly check advancing the source-checked timestamp; preserving the accepted head on errors; source timestamp display; app-open read wiring; accessible keyboard Refresh; 1.5-second touch hold without cancelling native scroll; reduced-motion styles; RLS/grant and dedicated writer-role privilege assertions; and absence of credential/payload logging statements.

Not performed: Supabase CLI migration execution, real Supabase Auth/session test, real Postgres RLS test, Edge Function deployment, Next.js production build, browser/device render, production configuration, or any live source integration. Those remain deployment gates, not verified outcomes.
