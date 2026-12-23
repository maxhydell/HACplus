create table if not exists public.hac_student_preferences (
  owner_id uuid primary key,
  hidden_courses jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  constraint hac_student_preferences_hidden_courses_array check (jsonb_typeof(hidden_courses) = 'array')
);
alter table public.hac_student_preferences enable row level security;
revoke all on table public.hac_student_preferences from anon, authenticated;
grant select, insert, update, delete on table public.hac_student_preferences to service_role;
