-- Private snapshot bridge. Apply in a private Supabase project only after reviewing grants.
-- snapshot_writer is a dedicated machine login role, not a browser/authenticated role.
do $$ begin
  create role snapshot_writer login noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
exception when duplicate_object then null;
end $$;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to snapshot_writer, authenticated;
grant usage on schema public to snapshot_writer;

create table if not exists public.bridge_owner_allowlist (
  user_id uuid primary key,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
revoke all on public.bridge_owner_allowlist from public, anon, authenticated, snapshot_writer;
create unique index if not exists bridge_owner_single_enabled on public.bridge_owner_allowlist ((enabled)) where enabled = true;

create or replace function private.bridge_is_owner_impl(candidate uuid)
returns boolean language sql stable security definer
set search_path = '' as $$
  select exists (select 1 from public.bridge_owner_allowlist a
    where candidate = auth.uid() and a.user_id = candidate and a.enabled = true);
$$;
revoke all on function private.bridge_is_owner_impl(uuid) from public, anon, authenticated, snapshot_writer;
grant execute on function private.bridge_is_owner_impl(uuid) to authenticated;
-- Safe PostgREST RPC wrapper: invoker rights; implementation is narrowly scoped above.
create or replace function public.bridge_is_owner(candidate uuid)
returns boolean language sql stable security invoker
set search_path = '' as $$ select private.bridge_is_owner_impl(candidate); $$;
revoke all on function public.bridge_is_owner(uuid) from public, anon;
grant execute on function public.bridge_is_owner(uuid) to authenticated;

create table if not exists public.protected_snapshots (
  snapshot_id text primary key check (snapshot_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$'),
  owner_id uuid not null,
  source_checked_at timestamptz not null,
  source_sequence bigint,
  payload jsonb not null,
  payload_sha256 text not null,
  inserted_at timestamptz not null default now(),
  unique (owner_id, source_checked_at),
  check (jsonb_typeof(payload) = 'object')
);
create table if not exists public.protected_snapshot_head (
  owner_id uuid primary key,
  snapshot_id text not null unique references public.protected_snapshots(snapshot_id),
  source_checked_at timestamptz not null,
  source_sequence bigint
);

alter table public.protected_snapshots enable row level security;
alter table public.protected_snapshot_head enable row level security;
revoke all on public.protected_snapshots, public.protected_snapshot_head from public, anon, authenticated, snapshot_writer;
grant select on public.protected_snapshots, public.protected_snapshot_head to authenticated;
drop policy if exists snapshot_owner_read on public.protected_snapshots;
create policy snapshot_owner_read on public.protected_snapshots for select to authenticated
  using (owner_id = (select auth.uid()) and public.bridge_is_owner((select auth.uid())));
drop policy if exists snapshot_head_owner_read on public.protected_snapshot_head;
create policy snapshot_head_owner_read on public.protected_snapshot_head for select to authenticated
  using (owner_id = (select auth.uid()) and public.bridge_is_owner((select auth.uid())));

-- Browser roles are read-only; machine role receives no direct table privileges.
revoke insert, update, delete, truncate, references, trigger on public.protected_snapshots from anon, authenticated, snapshot_writer;
revoke insert, update, delete, truncate, references, trigger on public.protected_snapshot_head from anon, authenticated, snapshot_writer;

create or replace function private.accept_protected_snapshot_impl(
  p_owner_id uuid, p_snapshot_id text, p_source_checked_at timestamptz,
  p_source_sequence bigint, p_payload jsonb, p_payload_sha256 text
) returns text language plpgsql security definer
set search_path = '' as $$
declare current_head public.protected_snapshot_head%rowtype;
begin
  if not exists(select 1 from public.bridge_owner_allowlist a where a.user_id = p_owner_id and a.enabled = true) then return 'owner_not_allowlisted'; end if;
  -- Serialize per owner BEFORE reading the head. This also serializes the first insert
  -- when no head row exists yet, preventing older concurrent writes from winning.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner_id::text, 730241));
  if exists(select 1 from public.protected_snapshots where snapshot_id = p_snapshot_id) then return 'duplicate_id'; end if;
  select * into current_head from public.protected_snapshot_head where owner_id = p_owner_id for update;
  if found then
    if p_source_checked_at = current_head.source_checked_at then return 'duplicate'; end if;
    if p_source_checked_at < current_head.source_checked_at then return 'stale'; end if;
    if (p_source_sequence is null) <> (current_head.source_sequence is null) then return 'ordering_mode_mismatch'; end if;
    if p_source_sequence is not null then
      if p_source_sequence = current_head.source_sequence then return 'duplicate'; end if;
      if p_source_sequence < current_head.source_sequence then return 'stale'; end if;
    end if;
  end if;
  insert into public.protected_snapshots(snapshot_id,owner_id,source_checked_at,source_sequence,payload,payload_sha256)
    values(p_snapshot_id,p_owner_id,p_source_checked_at,p_source_sequence,p_payload,p_payload_sha256);
  insert into public.protected_snapshot_head(owner_id,snapshot_id,source_checked_at,source_sequence)
    values(p_owner_id,p_snapshot_id,p_source_checked_at,p_source_sequence)
  on conflict(owner_id) do update set snapshot_id=excluded.snapshot_id,
    source_checked_at=excluded.source_checked_at, source_sequence=excluded.source_sequence;
  return 'accepted';
exception when unique_violation then return 'duplicate';
end;
$$;
revoke all on function private.accept_protected_snapshot_impl(uuid,text,timestamptz,bigint,jsonb,text) from public, anon, authenticated, service_role;
grant execute on function private.accept_protected_snapshot_impl(uuid,text,timestamptz,bigint,jsonb,text) to snapshot_writer;
-- Invoker wrapper only; the machine login has EXECUTE but no direct table access.
create or replace function public.accept_protected_snapshot(
  p_owner_id uuid, p_snapshot_id text, p_source_checked_at timestamptz,
  p_source_sequence bigint, p_payload jsonb, p_payload_sha256 text
) returns text language sql security invoker set search_path = '' as $$
  select private.accept_protected_snapshot_impl(p_owner_id,p_snapshot_id,p_source_checked_at,p_source_sequence,p_payload,p_payload_sha256);
$$;
revoke all on function public.accept_protected_snapshot(uuid,text,timestamptz,bigint,jsonb,text) from public, anon, authenticated, service_role;
grant execute on function public.accept_protected_snapshot(uuid,text,timestamptz,bigint,jsonb,text) to snapshot_writer;

create or replace function private.reject_snapshot_mutation_impl() returns trigger
language plpgsql security definer set search_path = '' as $$
begin raise exception 'snapshot rows are immutable'; end; $$;
revoke all on function private.reject_snapshot_mutation_impl() from public, anon, authenticated, snapshot_writer;
drop trigger if exists protected_snapshots_immutable on public.protected_snapshots;
create trigger protected_snapshots_immutable before update or delete on public.protected_snapshots
  for each row execute function private.reject_snapshot_mutation_impl();

-- MANUAL PRIVATE SETUP ONLY: add one verified Auth UUID; never commit it.
-- Disable public signup and bind only the intended Entra tenant/account out of band.
