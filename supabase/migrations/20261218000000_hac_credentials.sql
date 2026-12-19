create table public.hac_credentials (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  vault_secret_id uuid,
  status text not null default 'ok' check (status in ('ok','invalid','locked')),
  updated_at timestamptz not null default now()
);
alter table public.hac_credentials enable row level security;
revoke all on public.hac_credentials from anon, authenticated;

create or replace function public.hac_save_password(p_user uuid, p_username text, p_password text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select vault_secret_id into v_id from public.hac_credentials where user_id = p_user;
  if v_id is null then
    v_id := vault.create_secret(p_password, 'hac_password_' || p_user::text, 'HAC password');
  else
    perform vault.update_secret(v_id, p_password);
  end if;
  insert into public.hac_credentials (user_id, username, vault_secret_id, status)
  values (p_user, p_username, v_id, 'ok')
  on conflict (user_id) do update
    set username = excluded.username, vault_secret_id = excluded.vault_secret_id,
        status = 'ok', updated_at = now();
end $$;

create or replace function public.hac_read_password(p_user uuid)
returns table (username text, password text, status text)
language sql security definer set search_path = '' as $$
  select c.username, s.decrypted_secret, c.status
  from public.hac_credentials c
  join vault.decrypted_secrets s on s.id = c.vault_secret_id
  where c.user_id = p_user;
$$;

create or replace function public.hac_set_status(p_user uuid, p_status text)
returns void language sql security definer set search_path = '' as $$
  update public.hac_credentials set status = p_status, updated_at = now() where user_id = p_user;
$$;

create or replace function public.hac_delete_password(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select vault_secret_id into v_id from public.hac_credentials where user_id = p_user;
  delete from public.hac_credentials where user_id = p_user;
  if v_id is not null then delete from vault.secrets where id = v_id; end if;
end $$;

revoke all on function public.hac_save_password(uuid,text,text) from public, anon, authenticated;
revoke all on function public.hac_read_password(uuid) from public, anon, authenticated;
revoke all on function public.hac_set_status(uuid,text) from public, anon, authenticated;
revoke all on function public.hac_delete_password(uuid) from public, anon, authenticated;
grant execute on function public.hac_save_password(uuid,text,text) to service_role;
grant execute on function public.hac_read_password(uuid) to service_role;
grant execute on function public.hac_set_status(uuid,text) to service_role;
grant execute on function public.hac_delete_password(uuid) to service_role;
