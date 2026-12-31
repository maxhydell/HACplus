-- Persist recently viewed grades alongside hidden courses for each HAC student.
alter table public.hac_student_preferences
  add column if not exists seen_grades jsonb not null default '[]'::jsonb;
