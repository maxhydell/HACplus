-- HAC-only student access sessions, Vault-backed credentials, cached grades and hourly refresh.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create table if not exists public.hac_student_access (
  student_id uuid primary key,
  username text not null unique,
  access_token_sha256 text not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
alter table public.hac_student_access enable row level security;
revoke all on public.hac_student_access from anon, authenticated;
grant all on public.hac_student_access to service_role;

create or replace function public.hac_upsert_student_access(
  p_student_id uuid, p_username text, p_token_hash text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.hac_student_access(student_id, username, access_token_sha256, enabled, last_seen_at)
  values (p_student_id, upper(p_username), p_token_hash, true, now())
  on conflict (student_id) do update set username=excluded.username,
    access_token_sha256=excluded.access_token_sha256, enabled=true, last_seen_at=now();
end $$;
revoke all on function public.hac_upsert_student_access(uuid,text,text) from public, anon, authenticated;
grant execute on function public.hac_upsert_student_access(uuid,text,text) to service_role;

create or replace function public.hac_resolve_student_access(p_token_hash text)
returns table(student_id uuid, username text)
language sql security definer set search_path = '' as $$
  update public.hac_student_access a set last_seen_at=now()
  where a.access_token_sha256=p_token_hash and a.enabled=true
  returning a.student_id, a.username;
$$;
revoke all on function public.hac_resolve_student_access(text) from public, anon, authenticated;
grant execute on function public.hac_resolve_student_access(text) to service_role;

create or replace function public.hac_disable_student(p_token_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  update public.hac_student_access set enabled=false
  where access_token_sha256=p_token_hash returning student_id into v_id;
  if v_id is not null then
    perform public.hac_delete_password(v_id);
    delete from public.protected_snapshot_head where owner_id=v_id;
    delete from public.protected_snapshots where owner_id=v_id;
    delete from public.hac_student_access where student_id=v_id;
  end if;
  return v_id;
end $$;
revoke all on function public.hac_disable_student(text) from public, anon, authenticated;
grant execute on function public.hac_disable_student(text) to service_role;

create or replace function public.hac_get_cron_secret()
returns text language sql security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name='hac_hourly_cron_secret' limit 1;
$$;
revoke all on function public.hac_get_cron_secret() from public, anon, authenticated;
grant execute on function public.hac_get_cron_secret() to service_role;

select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'hac_hourly_cron_secret','HAC hourly sync authorization secret')
where not exists (select 1 from vault.secrets where name='hac_hourly_cron_secret');

select cron.unschedule(jobid) from cron.job where jobname='hacplus-hourly-sync';
select cron.schedule(
  'hacplus-hourly-sync',
  '0 * * * *',
  $job$
    select net.http_post(
      url := 'https://bxwjrorpvgvuhmbevnnq.supabase.co/functions/v1/hac-fetch',
      headers := jsonb_build_object(
        'Content-Type','application/json',
        'x-hac-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='hac_hourly_cron_secret' limit 1)
      ),
      body := '{"background_sync":true}'::jsonb,
      timeout_milliseconds := 120000
    );
  $job$
);
