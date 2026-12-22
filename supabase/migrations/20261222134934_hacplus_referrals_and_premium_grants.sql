create table if not exists public.hacplus_referral_codes (
  student_id uuid primary key references public.hac_student_access(student_id) on delete cascade,
  code text not null unique check (code ~ '^HAC[A-Z0-9]{6,10}$'),
  created_at timestamptz not null default now()
);
create table if not exists public.hacplus_referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_student_id uuid not null references public.hac_student_access(student_id) on delete cascade,
  referred_student_id uuid not null unique references public.hac_student_access(student_id) on delete cascade,
  referral_code text not null references public.hacplus_referral_codes(code),
  status text not null default 'qualified' check (status in ('pending','qualified','rejected')),
  created_at timestamptz not null default now(),
  qualified_at timestamptz,
  check (referrer_student_id <> referred_student_id)
);
create index if not exists hacplus_referrals_referrer_status_idx on public.hacplus_referrals(referrer_student_id,status,qualified_at);
create table if not exists public.hacplus_premium_grants (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.hac_student_access(student_id) on delete cascade,
  source text not null check (source in ('referral_friend','referral_milestone','admin')),
  source_key text not null,
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique(student_id,source_key),
  check (expires_at > starts_at)
);
create index if not exists hacplus_premium_grants_active_idx on public.hacplus_premium_grants(student_id,expires_at desc);
alter table public.hacplus_referral_codes enable row level security;
alter table public.hacplus_referrals enable row level security;
alter table public.hacplus_premium_grants enable row level security;
revoke all on public.hacplus_referral_codes, public.hacplus_referrals, public.hacplus_premium_grants from anon, authenticated;
grant all on public.hacplus_referral_codes, public.hacplus_referrals, public.hacplus_premium_grants to service_role;
