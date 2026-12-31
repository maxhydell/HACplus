create table if not exists public.hacplus_campaign_links (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,47}$'),
  display_name text not null check (length(btrim(display_name)) between 1 and 80),
  headline text not null check (length(btrim(headline)) between 1 and 100),
  description text not null default '' check (length(description) <= 500),
  offer_type text not null check (offer_type in ('discount','trial')),
  discount_percent integer,
  trial_days integer,
  stripe_coupon_id text,
  max_redemptions integer check (max_redemptions is null or max_redemptions between 1 and 10000),
  reserved_count integer not null default 0 check (reserved_count >= 0),
  redemption_count integer not null default 0 check (redemption_count >= 0),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  enabled boolean not null default true,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hacplus_campaign_offer_config check (
    (offer_type='discount' and discount_percent between 1 and 100 and trial_days is null and stripe_coupon_id is not null)
    or
    (offer_type='trial' and trial_days between 1 and 90 and discount_percent is null and stripe_coupon_id is null)
  ),
  constraint hacplus_campaign_expiry check (expires_at is null or expires_at > starts_at)
);
create table if not exists public.hacplus_campaign_redemptions (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.hacplus_campaign_links(id) on delete cascade,
  student_id uuid not null references public.hac_student_access(student_id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','redeemed','expired','failed')),
  stripe_checkout_session_id text,
  stripe_subscription_id text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique(offer_id,student_id)
);
create index if not exists hacplus_campaign_links_active_idx on public.hacplus_campaign_links(enabled,starts_at,expires_at);
create index if not exists hacplus_campaign_redemptions_offer_idx on public.hacplus_campaign_redemptions(offer_id,status);
alter table public.hacplus_campaign_links enable row level security;
alter table public.hacplus_campaign_redemptions enable row level security;
revoke all on public.hacplus_campaign_links from anon, authenticated;
revoke all on public.hacplus_campaign_redemptions from anon, authenticated;
grant all on public.hacplus_campaign_links to service_role;
grant all on public.hacplus_campaign_redemptions to service_role;
create or replace function public.hac_reserve_campaign_offer(p_slug text,p_student_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare offer public.hacplus_campaign_links%rowtype; existing public.hacplus_campaign_redemptions%rowtype;
begin
  select * into offer from public.hacplus_campaign_links where slug=p_slug for update;
  if not found or not offer.enabled or offer.starts_at>now() or (offer.expires_at is not null and offer.expires_at<=now()) then raise exception 'This offer is no longer available.'; end if;
  update public.hacplus_campaign_redemptions set status='expired' where offer_id=offer.id and status='pending' and created_at < now()-interval '30 minutes';
  select * into existing from public.hacplus_campaign_redemptions where offer_id=offer.id and student_id=p_student_id;
  if found then
    if existing.status='redeemed' then raise exception 'This offer has already been used on this account.'; end if;
    if existing.status='pending' then raise exception 'An offer checkout is already in progress. Please wait a few minutes and try again.'; end if;
    delete from public.hacplus_campaign_redemptions where id=existing.id;
  end if;
  if offer.max_redemptions is not null and (select count(*) from public.hacplus_campaign_redemptions where offer_id=offer.id and status in ('pending','redeemed')) >= offer.max_redemptions then raise exception 'This offer has reached its redemption limit.'; end if;
  insert into public.hacplus_campaign_redemptions(offer_id,student_id,status) values(offer.id,p_student_id,'pending');
  update public.hacplus_campaign_links set reserved_count=(select count(*) from public.hacplus_campaign_redemptions where offer_id=offer.id and status='pending'),updated_at=now() where id=offer.id;
  return jsonb_build_object('id',offer.id,'slug',offer.slug,'offer_type',offer.offer_type,'discount_percent',offer.discount_percent,'trial_days',offer.trial_days,'stripe_coupon_id',offer.stripe_coupon_id);
end $$;
create or replace function public.hac_complete_campaign_offer(p_offer_id uuid,p_student_id uuid,p_subscription_id text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare changed integer;
begin
  update public.hacplus_campaign_redemptions set status='redeemed',stripe_subscription_id=p_subscription_id,completed_at=now() where offer_id=p_offer_id and student_id=p_student_id and status='pending';
  get diagnostics changed = row_count;
  if changed=1 then
    update public.hacplus_campaign_links set redemption_count=redemption_count+1,reserved_count=greatest(0,reserved_count-1),updated_at=now() where id=p_offer_id;
    return true;
  end if;
  return false;
end $$;
revoke all on function public.hac_reserve_campaign_offer(text,uuid) from public,anon,authenticated;
revoke all on function public.hac_complete_campaign_offer(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.hac_reserve_campaign_offer(text,uuid) to service_role;
grant execute on function public.hac_complete_campaign_offer(uuid,uuid,text) to service_role;
