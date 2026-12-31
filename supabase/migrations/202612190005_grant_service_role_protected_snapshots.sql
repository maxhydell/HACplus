-- The HAC Edge Function uses the service_role client to publish private grade snapshots.
-- Grant only the operations required by publishSnapshot and cached snapshot reads.
grant select, insert, update on table public.protected_snapshots to service_role;
grant select, insert, update on table public.protected_snapshot_head to service_role;
