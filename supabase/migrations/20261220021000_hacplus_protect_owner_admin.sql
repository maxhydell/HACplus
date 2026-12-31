create or replace function public.hacplus_protect_owner_admin()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' and old.role = 'owner' then
    raise exception 'The HAC+ owner administrator cannot be removed';
  end if;
  if tg_op = 'UPDATE' and old.role = 'owner' and (new.role <> 'owner' or new.enabled = false or new.email <> old.email) then
    raise exception 'The HAC+ owner administrator cannot be demoted or disabled';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
drop trigger if exists hacplus_protect_owner_admin_trigger on public.hacplus_admins;
create trigger hacplus_protect_owner_admin_trigger
before update or delete on public.hacplus_admins
for each row execute function public.hacplus_protect_owner_admin();
