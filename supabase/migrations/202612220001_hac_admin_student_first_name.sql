-- Keep the student's first name for the private admin directory.
alter table public.hac_student_access
  add column if not exists first_name text;
update public.hac_student_access a
set first_name = nullif(split_part(btrim(s.payload->'demographics'->>'name'), ' ', 1), '')
from public.protected_snapshot_head h
join public.protected_snapshots s on s.snapshot_id = h.snapshot_id
where h.owner_id = a.student_id
  and coalesce(btrim(s.payload->'demographics'->>'name'), '') <> ''
  and (a.first_name is null or btrim(a.first_name) = '');
