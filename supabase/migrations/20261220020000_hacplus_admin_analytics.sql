-- HAC+ administration, allowlist, and privacy-conscious product analytics.
create table if not exists public.hacplus_admins (
  email text primary key check (email = lower(btrim(email)) and position('@' in email) > 1),
  role text not null default 'admin' check (role in ('owner','admin','analyst')),
  enabled boolean not null default true,
  added_by text,
  created_at timestamptz not null default now()
);
insert into public.hacplus_admins(email,role,added_by)
values ('maxhydell@gmail.com','owner','bootstrap')
on conflict (email) do update set role='owner',enabled=true;

create or replace function public.hacplus_is_admin()
returns boolean
language sql stable security definer
set search_path = public, auth
as $$
  select exists (
    select 1 from public.hacplus_admins a
    where a.email = lower(coalesce(auth.jwt()->>'email',''))
      and a.enabled = true
  );
$$;
revoke all on function public.hacplus_is_admin() from public;
grant execute on function public.hacplus_is_admin() to authenticated;

alter table public.hacplus_admins enable row level security;
revoke all on public.hacplus_admins from anon, authenticated;
grant select,insert,update,delete on public.hacplus_admins to authenticated;
drop policy if exists "admins can view admin allowlist" on public.hacplus_admins;
create policy "admins can view admin allowlist" on public.hacplus_admins
for select to authenticated using (public.hacplus_is_admin());
drop policy if exists "admins can add admin allowlist entries" on public.hacplus_admins;
create policy "admins can add admin allowlist entries" on public.hacplus_admins
for insert to authenticated with check (public.hacplus_is_admin());
drop policy if exists "admins can update admin allowlist entries" on public.hacplus_admins;
create policy "admins can update admin allowlist entries" on public.hacplus_admins
for update to authenticated using (public.hacplus_is_admin()) with check (public.hacplus_is_admin());
drop policy if exists "admins can remove admin allowlist entries" on public.hacplus_admins;
create policy "admins can remove admin allowlist entries" on public.hacplus_admins
for delete to authenticated using (public.hacplus_is_admin());

create table if not exists public.hacplus_events (
  id bigint generated always as identity primary key,
  event_type text not null check (event_type in ('page_view','student_login_success','student_login_failed','student_refresh_success','student_refresh_failed','admin_signin','admin_action')),
  student_id uuid,
  actor_email text,
  ip_address inet,
  user_agent text,
  page_path text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists hacplus_events_created_at_idx on public.hacplus_events(created_at desc);
create index if not exists hacplus_events_type_created_idx on public.hacplus_events(event_type,created_at desc);
create index if not exists hacplus_events_student_idx on public.hacplus_events(student_id,created_at desc);
alter table public.hacplus_events enable row level security;
revoke all on public.hacplus_events from anon, authenticated;
grant select on public.hacplus_events to authenticated;
drop policy if exists "admins can view analytics events" on public.hacplus_events;
create policy "admins can view analytics events" on public.hacplus_events
for select to authenticated using (public.hacplus_is_admin());

-- Service-role only ingestion. IPs are used for abuse/security analytics, not exposed publicly.
create or replace function public.hacplus_record_event(
  p_event_type text,
  p_student_id uuid default null,
  p_actor_email text default null,
  p_ip_address text default null,
  p_user_agent text default null,
  p_page_path text default null,
  p_metadata jsonb default '{}'::jsonb
) returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if p_event_type not in ('page_view','student_login_success','student_login_failed','student_refresh_success','student_refresh_failed','admin_signin','admin_action') then
    raise exception 'Unsupported event type';
  end if;
  insert into public.hacplus_events(event_type,student_id,actor_email,ip_address,user_agent,page_path,metadata)
  values (
    p_event_type,p_student_id,
    case when p_actor_email is null then null else lower(left(p_actor_email,254)) end,
    case when p_ip_address ~ '^[0-9a-fA-F:.]+$' then p_ip_address::inet else null end,
    left(p_user_agent,512),left(p_page_path,300),coalesce(p_metadata,'{}'::jsonb)
  );
end;
$$;
revoke all on function public.hacplus_record_event(text,uuid,text,text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.hacplus_record_event(text,uuid,text,text,text,text,jsonb) to service_role;
