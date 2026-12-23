-- PostgREST resolves RPC arguments by name. Recreate the same Vault function
-- with p_user, matching the deployed hac-fetch caller.
drop function if exists public.hac_student_save_password(uuid,text,text);
create function public.hac_student_save_password(p_user uuid,p_username text,p_password text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select vault_secret_id into v_id from public.hac_student_credentials where student_id=p_user;
  if v_id is null then
    v_id := vault.create_secret(p_password,'hac_student_password_'||p_user::text,'HAC student password');
  else
    perform vault.update_secret(v_id,p_password);
  end if;
  insert into public.hac_student_credentials(student_id,username,vault_secret_id,status)
  values(p_user,upper(p_username),v_id,'ok')
  on conflict(student_id) do update set username=excluded.username,vault_secret_id=excluded.vault_secret_id,status='ok',updated_at=now();
end $$;
revoke all on function public.hac_student_save_password(uuid,text,text) from public,anon,authenticated;
grant execute on function public.hac_student_save_password(uuid,text,text) to service_role;
