-- Run only against a disposable Supabase/Postgres QA project with a dedicated test owner.
-- Invoke many concurrent sessions: pgbench -n -c 16 -j 8 -T 10 -f this-file DATABASE_URL
-- Each client uses a unique snapshot id and increasing source_sequence/time.
\set seq random(1, 1000000000)
select public.accept_protected_snapshot(
  :'test_owner'::uuid,
  'Synthetic-race-' || :seq,
  '2026-12-18 00:00:00+00'::timestamptz + (:seq || ' seconds')::interval,
  :seq::bigint,
  '{"courses":[{"name":"Synthetic QA","grade":{"value":"91.25","precision":2},"assignments":[]}]}'::jsonb,
  repeat('a',64)
);
-- After the run, assert head.source_sequence = max(accepted source_sequence) in the
-- immutable rows for that owner. Run with test_owner set by a disposable QA role only.
