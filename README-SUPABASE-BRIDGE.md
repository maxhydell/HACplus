# Protected synthetic snapshot bridge (incremental on GradeMate v2.1.0)

This is a separate, synthetic-first bridge design. It does not use the upstream school sign-in, HAC routes, credentials, cookies, APIs, or source polling. The pre-existing external hourly check is not changed or implemented here. No notification channel is configured.

## Security model

- **Public repository / signed-out client:** source only, no real IDs, grades, contact details, passwords, provider tokens, service-role key, or writer token. `.env.example` contains placeholders only. `NEXT_PUBLIC_SNAPSHOT_BRIDGE_ENABLED` defaults to `false`.
- **Owner read:** a same-origin Next.js server route reads the Supabase SSR session from an HttpOnly, Secure-in-production, SameSite=Lax cookie. It calls `auth.getUser()` (server-verified), then reads through the user's Supabase access token. RLS plus the private `bridge_owner_allowlist` table permits exactly the explicitly allowlisted Auth UUID. A wrong user and a signed-out user cannot read.
- **Owner write:** explicitly denied. `anon` and `authenticated` receive no INSERT/UPDATE/DELETE grants on snapshot tables. There is no owner write route.
- **Machine write:** `POST /functions/v1/snapshot-ingest` is a separate Supabase Edge Function. It requires a dedicated bearer secret checked in constant time, validates a strict synthetic-only payload, and connects with a dedicated PostgreSQL `snapshot_writer` login that can execute only the narrow ingest RPC. That database role has no table SELECT, no owner-read function, no RLS bypass, and no service-role membership. It returns only acceptance status; it has no read route and returns no grades. Store `SNAPSHOT_WRITER_DATABASE_URL`, `SNAPSHOT_WRITER_TOKEN`, and `SNAPSHOT_OWNER_UUID` only as Edge Function secrets. Never put them in the browser bundle or public repo. No service-role key is used by this bridge.
- **Fail closed:** missing/placeholder URL, anon key, allowlist row, owner UUID, or writer secrets means the corresponding path fails. There is no forwarded-identity header, cookie-as-identity shortcut, public/preview bypass, default deploy route, or shared store.
- **Cache/CSRF:** read responses are `private, no-store`, `Vary: Cookie`, and dynamic. Login POST requires an exact configured `APP_ORIGIN`; production must set a single HTTPS origin. Do not wildcard origins. Supabase Auth redirect allowlist must contain only the exact production origin and exact callback paths actually used. SameSite=Lax + HttpOnly cookies avoid third-party cookie dependence on iPhone. Do not use wildcard CORS. The read endpoint is GET-only; no state mutation occurs there.

## Data contract and ordering

A snapshot has an immutable `snapshot_id`, source-native UTC `source_checked_at`, optional monotonic `source_sequence`, and synthetic courses/assignments with stable IDs. Scores are decimal strings with explicit precision, or `null` with precision `null`; no precision is inferred. Weights are accepted only when explicitly supplied. Names must begin `Sample` or `Synthetic`. No student, school, username, password, contact, cookie, provider account, or source-account identifiers are accepted.

The database keeps immutable snapshot rows and a single latest head per owner. A duplicate ID or duplicate source ordering is idempotent. Older ordering is stale and rejected. A later successful hourly source check that reports identical grades is still a new snapshot when its source timestamp/sequence is newer: it advances the truthful `Last successful source check` timestamp without implying a grade change or notification. An ingestion failure never advances the head, so the previous accepted snapshot remains available.

## Local setup

Prerequisites: Node.js 20+, Supabase CLI, Docker, and the existing GradeMate app dependencies. In the full pinned checkout, add the server-side SSR dependency with `npm install @supabase/ssr` (the Edge Function imports Supabase JS through Deno npm resolution). No real account or school access is needed.

```sh
cp .env.example .env.local
# Keep the placeholders until the local Supabase stack is running.
supabase start
supabase status
supabase db reset
supabase functions serve snapshot-ingest --no-verify-jwt --env-file .env.local
node --test tests/bridge/*.test.mjs
node tests/prototype-behavior.test.mjs
node tests/prototype-layout-isolation.test.mjs
```

The test suite includes a local HTTP end-to-end harness (test-only owner cookie and machine bearer fixture), an in-memory authorization/ordering harness, and source-level migration/UI checks. These fixed test credentials are confined to tests and are not production identity mechanisms. It uses only fictional fixtures and does not connect to Supabase or a school. It verifies unauthenticated and wrong-owner reads, unauthenticated and owner writes, writer-without-read, missing configuration, duplicate delivery, stale data, last-good preservation, source timestamp truth, open/read wiring, keyboard Refresh, touch-hold refresh, RLS/grant shape, and absence of record logging.

For a local Supabase integration run, copy the local URL and anon key from `supabase status` into `.env.local`, set `NEXT_PUBLIC_SNAPSHOT_BRIDGE_ENABLED=true`, and set `APP_ORIGIN=http://127.0.0.1:3000`. In local Supabase Studio, create one fictional owner Auth user (public signup remains disabled), then insert only that local user's UUID into `bridge_owner_allowlist` with `enabled=true`. Configure the same UUID plus a throwaway local writer token and a private connection URL for the dedicated `snapshot_writer` role as Edge Function secrets. The migration creates that login role without a password; set its local password out of band (for example with `\password snapshot_writer` in a local `psql` session) and never store it in source control. Build the private connection URL with that role and password. The role receives only schema usage and EXECUTE on the ingest RPC. Start the app with its normal dev command and sign in at `/prototype/sign-in`. The owner read path is `/api/prototype-snapshot/latest`.

Machine writer POST (local or production):

```sh
curl --fail-with-body -X POST "$SUPABASE_URL/functions/v1/snapshot-ingest" \
  -H "Authorization: Bearer $SNAPSHOT_WRITER_TOKEN" \
  -H 'Content-Type: application/json' \
  --data '{"snapshot_id":"synthetic-check-001","source_checked_at":"2026-12-18T12:00:00.000Z","courses":[{"id":"course-sample-1","name":"Sample Biology","grade":{"value":"91.25","precision":2},"assignments":[{"id":"assignment-sample-1","name":"Sample Lab","category":"Labs","score":{"earned":"18.5","possible":"20","precision":1}}]}]}'
```

The command above is a documented synthetic example, not a real import. The function accepts no user-driven/manual import UI. An authorized machine process would call this endpoint after its independently scheduled hourly source check; this patch does not create, alter, or run that scheduler.

## UI behavior

On enabled protected mode, opening the dashboard makes one same-origin latest-snapshot read. The Refresh button is a normal keyboard-operable button. On touch devices, pulling down at the top by the gesture threshold and holding for about 1.5 seconds shows a spinner and performs one read of that same latest snapshot. The handler does not call `preventDefault`, so native scrolling remains available. Existing keyboard navigation remains native; reduced-motion CSS is retained. A failed read leaves the last accepted snapshot and source timestamp visible with stale status. The source timestamp is never replaced with app retry time.

Future generic Web Push is only a design note: require explicit per-device opt-in, store per-device subscriptions privately, send no grade/score/course details in an alert, and do not imply real-time updates. Detection is limited by the existing hourly check. No push code, subscriptions, keys, or notifications are enabled now.

## GitHub Pages and deployment limits

GitHub Pages is static hosting only. It cannot run the Next.js same-origin server route, hold HttpOnly server sessions, verify a private owner session, run Supabase Edge Functions, or safely store service-role/writer secrets. A static export on Pages must therefore remain signed-out synthetic demo only; it must not be pointed at protected grade data. Do not work around this with browser-side service keys, public RLS, forwarded identity headers, or direct browser writer calls.

No frontend host is selected or promised here. Production requires a separately supported server runtime for the Next.js app or a dedicated same-origin bridge runtime, plus Supabase Auth/DB/Edge Function configuration. Keep local/dev access default-deny until all gates below are satisfied.

## Production gates (all required)

1. Choose and verify a server-capable HTTPS frontend/runtime; do not use GitHub Pages for protected mode.
2. Set one exact `APP_ORIGIN`; configure exact Supabase Auth Site URL and redirect allowlist entries. No wildcard origins or preview deployments.
3. Disable public Auth signup; invite exactly one owner through an out-of-band process. Verify the Auth user and insert exactly that UUID into `bridge_owner_allowlist`. Do not commit it.
4. Apply migration and inspect grants/RLS in the target project. Confirm anon has no access, authenticated has SELECT only, and only the dedicated `snapshot_writer` role can execute the ingest RPC.
5. Set `SUPABASE_URL` and `SUPABASE_ANON_KEY` only in the server runtime. Privately set a strong password for the dedicated `snapshot_writer` PostgreSQL role and provide its pooled/direct connection URL, the writer bearer token, and owner UUID only as Supabase Edge Function secrets. The writer role must have no table privileges and no service-role membership. Never expose writer secrets in `NEXT_PUBLIC_*`.
6. Set function JWT verification according to the deployed Supabase gateway configuration; this function has its own bearer authentication and must not accept anonymous unauthenticated writes. Test invalid/missing token rejection and constant-time token comparison. Confirm the database login can execute only the RPC and cannot SELECT either snapshot table or allowlist.
7. Verify owner login, wrong-owner denial, owner write denial, machine read denial, duplicate/stale rejection, immutable rows, and last-good behavior against the target project before enabling the UI flag.
8. Verify no CDN/browser cache stores protected reads, no credentials or payloads appear in logs, no preview host can access the backend, and no wildcard CORS exists.
9. Independently verify the existing hourly source checker and its authorization before connecting it to the writer endpoint. This patch does not touch that checker or automate school access.
10. Keep notifications disabled. Any future Web Push needs a separate review and explicit per-device opt-in.
