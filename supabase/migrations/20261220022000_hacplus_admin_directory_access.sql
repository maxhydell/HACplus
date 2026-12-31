grant select on public.hac_student_access to authenticated;
drop policy if exists "admins can view student access directory" on public.hac_student_access;
create policy "admins can view student access directory" on public.hac_student_access
for select to authenticated using (public.hacplus_is_admin());

create or replace function public.hacplus_audit_admin_change()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  actor text := lower(coalesce(auth.jwt()->>'email','system'));
  target_email text;
begin
  target_email := case when tg_op = 'DELETE' then old.email else new.email end;
  insert into public.hacplus_events(event_type,actor_email,page_path,metadata)
  values ('admin_action',actor,'/HACplus/admin/',jsonb_build_object('action',lower(tg_op),'target_email',target_email));
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
drop trigger if exists hacplus_admin_audit_trigger on public.hacplus_admins;
create trigger hacplus_admin_audit_trigger
after insert or update or delete on public.hacplus_admins
for each row execute function public.hacplus_audit_admin_change();
