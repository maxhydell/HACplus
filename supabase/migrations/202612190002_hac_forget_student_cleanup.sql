-- Forgetting a student removes the encrypted password, access token and cached grade records.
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
revoke all on function public.hac_disable_student(text) from public, anon, authenticated;
grant execute on function public.hac_disable_student(text) to service_role;
