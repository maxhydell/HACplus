create table if not exists public.hacplus_stripe_customers (
  student_id uuid primary key references public.hac_student_access(student_id) on delete cascade,
  stripe_customer_id text not null unique,
  trial_used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hacplus_stripe_customer_id_format check (stripe_customer_id ~ '^cus_[A-Za-z0-9]+$')
);

create table if not exists public.hacplus_subscriptions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.hac_student_access(student_id) on delete cascade,
  stripe_subscription_id text not null unique,
  stripe_customer_id text not null,
  stripe_price_id text not null,
  billing_interval text not null check (billing_interval in ('month','year')),
  status text not null check (status in ('incomplete','incomplete_expired','trialing','active','past_due','canceled','unpaid','paused')),
  current_period_start timestamptz,
  current_period_end timestamptz,
  trial_start timestamptz,
  trial_end timestamptz,
  cancel_at_period_end boolean not null default false,
  canceled_at timestamptz,
  ended_at timestamptz,
  latest_invoice_id text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists hacplus_subscriptions_student_updated_idx
  on public.hacplus_subscriptions(student_id, updated_at desc);
create index if not exists hacplus_subscriptions_customer_idx
  on public.hacplus_subscriptions(stripe_customer_id);

create table if not exists public.hacplus_stripe_events (
  stripe_event_id text primary key,
  event_type text not null,
  processed_at timestamptz not null default now()
);

alter table public.hacplus_stripe_customers enable row level security;
alter table public.hacplus_subscriptions enable row level security;
alter table public.hacplus_stripe_events enable row level security;

revoke all on public.hacplus_stripe_customers from anon, authenticated;
revoke all on public.hacplus_subscriptions from anon, authenticated;
revoke all on public.hacplus_stripe_events from anon, authenticated;
grant all on public.hacplus_stripe_customers to service_role;
grant all on public.hacplus_subscriptions to service_role;
grant all on public.hacplus_stripe_events to service_role;

comment on table public.hacplus_stripe_customers is 'Server-only Stripe customer mapping for HAC+ student access tokens.';
comment on table public.hacplus_subscriptions is 'Server-verified Stripe subscription state; never write from the browser.';
comment on table public.hacplus_stripe_events is 'Stripe webhook idempotency ledger; server-only.';