-- HAC-only student credentials must not reference auth.users.
create table if not exists public.hac_student_credentials (
  student_id uuid primary key references public.hac_student_access(student_id) on delete cascade,
  username text not null,
  vault_secret_id uuid not null,
  status text not null default 'ok' check (status in ('ok','invalid','locked')),
  updated_at timestamptz not null default now()
);
alter table public.hac_student_credentials enable row level security;
revoke all on public.hac_student_credentials from anon, authenticated;
grant all on public.hac_student_credentials to service_role;

create or replace function public.hac_student_save_password(p_student uuid,p_username text,p_password text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select vault_secret_id into v_id from public.hac_student_credentials where student_id=p_student;
  if v_id is null then
    v_id := vault.create_secret(p_password,'hac_student_password_'||p_student::text,'HAC student password');
  else
    perform vault.update_secret(v_id,p_password);
  end if;
  insert into public.hac_student_credentials(student_id,username,vault_secret_id,status)
  values(p_student,upper(p_username),v_id,'ok')
  on conflict(student_id) do update set username=excluded.username,vault_secret_id=excluded.vault_secret_id,status='ok',updated_at=now();
end $$;
revoke all on function public.hac_student_save_password(uuid,text,text) from public,anon,authenticated;
grant execute on function public.hac_student_save_password(uuid,text,text) to service_role;

create or replace function public.hac_student_read_password(p_student uuid)
returns table(username text,password text,status text)
language sql security definer set search_path = '' as $$
  select c.username,s.decrypted_secret,c.status
  from public.hac_student_credentials c
  join vault.decrypted_secrets s on s.id=c.vault_secret_id
  where c.student_id=p_student;
$$;
revoke all on function public.hac_student_read_password(uuid) from public,anon,authenticated;
grant execute on function public.hac_student_read_password(uuid) to service_role;

create or replace function public.hac_student_delete_password(p_student uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select vault_secret_id into v_id from public.hac_student_credentials where student_id=p_student;
  delete from public.hac_student_credentials where student_id=p_student;
  if v_id is not null then delete from vault.secrets where id=v_id; end if;
end $$;
revoke all on function public.hac_student_delete_password(uuid) from public,anon,authenticated;
grant execute on function public.hac_student_delete_password(uuid) to service_role;

create or replace function public.hac_student_set_status(p_student uuid,p_status text)
returns void language sql security definer set search_path = '' as $$
  update public.hac_student_credentials set status=p_status,updated_at=now() where student_id=p_student;
$$;
revoke all on function public.hac_student_set_status(uuid,text) from public,anon,authenticated;
grant execute on function public.hac_student_set_status(uuid,text) to service_role;

-- Override the earlier cleanup wrapper now that HAC-only credentials have their own Vault table.
create or replace function public.hac_disable_student(p_token_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  update public.hac_student_access set enabled=false
  where access_token_sha256=p_token_hash returning student_id into v_id;
  if v_id is not null then
    perform public.hac_student_delete_password(v_id);
    delete from public.protected_snapshot_head where owner_id=v_id;
    delete from public.protected_snapshots where owner_id=v_id;
    delete from public.hac_student_access where student_id=v_id;
  end if;
  return v_id;
end $$;
revoke all on function public.hac_disable_student(text) from public,anon,authenticated;
grant execute on function public.hac_disable_student(text) to service_role;
