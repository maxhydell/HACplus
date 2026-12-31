create table if not exists public.hac_student_login_limits (
  username_hash text primary key check (length(username_hash) = 64),
  window_started_at timestamptz not null default now(),
  attempts integer not null default 0 check (attempts >= 0)
);
alter table public.hac_student_login_limits enable row level security;
revoke all on public.hac_student_login_limits from public, anon, authenticated;

create or replace function public.hac_check_student_login_rate(p_key text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempts integer;
begin
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  insert into public.hac_student_login_limits(username_hash, window_started_at, attempts)
  values (p_key, now(), 1)
  on conflict (username_hash) do update
    set window_started_at = case
          when public.hac_student_login_limits.window_started_at < now() - interval '15 minutes' then now()
          else public.hac_student_login_limits.window_started_at end,
        attempts = case
          when public.hac_student_login_limits.window_started_at < now() - interval '15 minutes' then 1
          else public.hac_student_login_limits.attempts + 1 end
  returning attempts into v_attempts;
  return v_attempts <= 5;
end;
$$;
revoke all on function public.hac_check_student_login_rate(text) from public, anon, authenticated;
grant execute on function public.hac_check_student_login_rate(text) to service_role;
