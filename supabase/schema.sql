-- BarberOS / Barber SaaS schema
-- Run in a NEW Supabase project via SQL Editor.
-- This creates the database structure and RLS policies only.
-- It does not configure Auth providers, Stripe webhooks, Realtime publication,
-- legal consent text, or production secrets.

begin;

create extension if not exists pgcrypto;

create type public.shop_role as enum ('owner', 'manager', 'barber');
create type public.queue_status as enum ('waiting', 'in_chair', 'completed', 'cancelled');
create type public.subscription_state as enum ('trialing', 'active', 'past_due', 'canceled', 'incomplete', 'unpaid');

create table public.shops (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 100),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  timezone text not null default 'Europe/Berlin',
  currency char(3) not null default 'EUR',
  loyalty_stamp_goal integer not null default 10 check (loyalty_stamp_goal between 2 and 30),
  loyalty_max_stamps_per_visit integer not null default 2 check (loyalty_max_stamps_per_visit between 1 and 3),
  customer_queue_enabled boolean not null default false,
  loyalty_logo_path text,
  loyalty_icon text not null default 'scissors' check (loyalty_icon in ('scissors', 'sparkles', 'star', 'crown')),
  wallet_latitude double precision,
  wallet_longitude double precision,
  wallet_relevant_text text,
  constraint shops_wallet_location_pair check ((wallet_latitude is null) = (wallet_longitude is null)),
  constraint shops_wallet_latitude_check check (wallet_latitude is null or wallet_latitude between -90 and 90),
  constraint shops_wallet_longitude_check check (wallet_longitude is null or wallet_longitude between -180 and 180),
  constraint shops_wallet_relevant_text_check check (wallet_relevant_text is null or char_length(trim(wallet_relevant_text)) between 1 and 80),
  theme text not null default 'graphite' check (
    theme in ('graphite', 'green', 'blue', 'purple', 'burgundy', 'pink', 'yellow', 'sky', 'sand')
    or theme ~ '^#[0-9a-fA-F]{6}$'
  ),
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  subscription_status public.subscription_state not null default 'trialing',
  subscription_current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, slug)
);

create table public.shop_members (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.shop_role not null default 'barber',
  created_at timestamptz not null default now(),
  unique (shop_id, user_id),
  unique (shop_id, id)
);

create index shop_members_user_idx on public.shop_members(user_id, shop_id);

create table public.barbers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  display_name text not null check (char_length(trim(display_name)) between 1 and 80),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (shop_id, id),
  unique (shop_id, user_id)
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  auth_user_id uuid references auth.users(id) on delete set null,
  full_name text not null check (char_length(trim(full_name)) between 1 and 120),
  phone text,
  email text,
  marketing_consent boolean not null default false,
  marketing_consent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, id),
  constraint customers_marketing_consent_check check (
    (marketing_consent = false) or marketing_consent_at is not null
  )
);

create index customers_shop_created_idx on public.customers(shop_id, created_at desc);
create index customers_auth_user_idx on public.customers(auth_user_id);
create unique index customers_shop_email_normalized_uidx
  on public.customers (shop_id, lower(btrim(email)))
  where email is not null and btrim(email) <> '';
create unique index customers_shop_phone_normalized_uidx
  on public.customers (shop_id, regexp_replace(phone, '[^0-9]', '', 'g'))
  where phone is not null and regexp_replace(phone, '[^0-9]', '', 'g') <> '';

create table public.queue_entries (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  customer_id uuid not null,
  barber_id uuid,
  service_name text not null check (char_length(trim(service_name)) between 1 and 100),
  estimated_minutes integer not null default 30 check (estimated_minutes between 5 and 240),
  status public.queue_status not null default 'waiting',
  position integer not null check (position > 0),
  customer_self_check_in boolean not null default false,
  scheduled_for timestamptz,
  started_at timestamptz,
  started_by uuid references auth.users(id) on delete set null,
  completed_at timestamptz,
  completed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (shop_id, customer_id) references public.customers(shop_id, id) on delete restrict,
  foreign key (shop_id, barber_id) references public.barbers(shop_id, id) on delete set null,
  unique (shop_id, id)
);

create index queue_shop_status_position_idx on public.queue_entries(shop_id, status, position);
create index queue_barber_status_idx on public.queue_entries(shop_id, barber_id, status);

create table public.loyalty_cards (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  customer_id uuid not null,
  public_token uuid not null default gen_random_uuid() unique,
  stamps integer not null default 0 check (stamps >= 0),
  reward_available boolean not null default false,
  reward_redeemed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (shop_id, customer_id) references public.customers(shop_id, id) on delete cascade,
  unique (shop_id, customer_id),
  unique (shop_id, id)
);

create table public.loyalty_events (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  card_id uuid not null,
  queue_entry_id uuid,
  event_type text not null check (event_type in ('stamp_awarded', 'reward_redeemed', 'manual_adjustment')),
  stamp_delta integer not null default 0,
  reason text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (shop_id, card_id) references public.loyalty_cards(shop_id, id) on delete cascade,
  foreign key (shop_id, queue_entry_id) references public.queue_entries(shop_id, id) on delete set null,
  unique (queue_entry_id, event_type)
);

create index loyalty_events_card_idx on public.loyalty_events(shop_id, card_id, created_at desc);

create table public.billing_webhook_events (
  stripe_event_id text primary key,
  event_type text not null,
  processed_at timestamptz not null default now()
);

-- Shared helpers avoid recursive membership-policy lookups.
create or replace function public.is_shop_member(target_shop uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.shop_members sm
    where sm.shop_id = target_shop and sm.user_id = (select auth.uid())
  );
$$;

create or replace function public.has_shop_role(target_shop uuid, allowed_roles public.shop_role[])
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.shop_members sm
    where sm.shop_id = target_shop
      and sm.user_id = (select auth.uid())
      and sm.role = any(allowed_roles)
  );
$$;

revoke all on function public.is_shop_member(uuid) from public;
revoke all on function public.has_shop_role(uuid, public.shop_role[]) from public;
grant execute on function public.is_shop_member(uuid) to authenticated;
grant execute on function public.has_shop_role(uuid, public.shop_role[]) to authenticated;

-- Create a shop and its first owner atomically after Supabase Auth sign-in.
create or replace function public.create_shop_for_current_user(shop_name text, shop_slug text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare new_shop_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if char_length(trim(shop_name)) not between 2 and 100 then raise exception 'Invalid shop name'; end if;
  if shop_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then raise exception 'Invalid shop slug'; end if;

  insert into public.shops(name, slug) values (trim(shop_name), shop_slug)
  returning id into new_shop_id;

  insert into public.shop_members(shop_id, user_id, role)
  values (new_shop_id, auth.uid(), 'owner');

  return new_shop_id;
end;
$$;

revoke all on function public.create_shop_for_current_user(text, text) from public;
grant execute on function public.create_shop_for_current_user(text, text) to authenticated;

create or replace function public.delete_shop_for_current_user(target_shop uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.has_shop_role(target_shop, array['owner']::public.shop_role[]) then
    raise exception 'Only a shop owner can delete this shop';
  end if;
  delete from public.loyalty_events where shop_id = target_shop;
  delete from public.loyalty_cards where shop_id = target_shop;
  delete from public.queue_entries where shop_id = target_shop;
  delete from public.customers where shop_id = target_shop;
  delete from public.barbers where shop_id = target_shop;
  delete from public.shop_members where shop_id = target_shop;
  delete from public.shops where id = target_shop;
end;
$$;

revoke all on function public.delete_shop_for_current_user(uuid) from public;
grant execute on function public.delete_shop_for_current_user(uuid) to authenticated;

-- Start a waiting queue entry through a role-checked RPC.
create or replace function public.start_queue_entry(target_entry uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  entry_row public.queue_entries%rowtype;
  assigned_barber_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;

  select * into entry_row
  from public.queue_entries
  where id = target_entry
  for update;

  if not found then raise exception 'Queue entry not found'; end if;
  if not public.has_shop_role(entry_row.shop_id, array['owner','manager','barber']::public.shop_role[]) then
    raise exception 'Not authorized for this shop';
  end if;
  if entry_row.status <> 'waiting' then raise exception 'Only a waiting visit can be started'; end if;

  -- Barbers can take their own entries or unassigned customer check-ins.
  if public.has_shop_role(entry_row.shop_id, array['barber']::public.shop_role[]) then
    select b.id into assigned_barber_id from public.barbers b
    where b.shop_id = entry_row.shop_id and b.user_id = auth.uid() and b.is_active;
    if assigned_barber_id is null then raise exception 'No active barber profile is linked to this account'; end if;
    update public.queue_entries
    set barber_id = assigned_barber_id
    where id = target_entry and (barber_id is null or barber_id = assigned_barber_id);
    if not found then raise exception 'This visit is assigned to another barber'; end if;
  elsif entry_row.barber_id is null then
    select b.id into assigned_barber_id from public.barbers b
    where b.shop_id = entry_row.shop_id and b.is_active
    order by (select count(*) from public.queue_entries active where active.shop_id = b.shop_id and active.barber_id = b.id and active.status = 'in_chair'), b.display_name, b.id
    limit 1;
    if assigned_barber_id is null then raise exception 'No active barber is available'; end if;
    update public.queue_entries q set barber_id = assigned_barber_id where q.id = target_entry;
  end if;

  update public.queue_entries
  set status = 'in_chair', started_at = now(), started_by = auth.uid(), updated_at = now()
  where id = target_entry;
end;
$$;

revoke all on function public.start_queue_entry(uuid) from public, anon;
alter function public.start_queue_entry(uuid) owner to postgres;
grant execute on function public.start_queue_entry(uuid) to authenticated;

-- Completing service automatically records one stamp for customers with a loyalty card.
create or replace function public.complete_queue_entry(target_entry uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  entry_row public.queue_entries%rowtype;
  card_row public.loyalty_cards%rowtype;
  stamp_goal integer;
begin
  select * into entry_row
  from public.queue_entries
  where id = target_entry
  for update;

  if not found then raise exception 'Queue entry not found'; end if;
  if not public.has_shop_role(entry_row.shop_id, array['owner','manager','barber']::public.shop_role[]) then
    raise exception 'Not authorized for this shop';
  end if;
  if entry_row.status = 'completed' then return; end if;
  if entry_row.status <> 'in_chair' then raise exception 'Only an active service can be completed'; end if;

  update public.queue_entries
  set status = 'completed', completed_at = now(), completed_by = auth.uid(), updated_at = now()
  where id = target_entry;

  select * into card_row from public.loyalty_cards
  where shop_id = entry_row.shop_id and customer_id = entry_row.customer_id
  for update;
  if found and not exists (
    select 1 from public.loyalty_events
    where queue_entry_id = entry_row.id and event_type = 'stamp_awarded'
  ) then
    select loyalty_stamp_goal into stamp_goal from public.shops where id = entry_row.shop_id;
    insert into public.loyalty_events(shop_id, card_id, queue_entry_id, event_type, stamp_delta, created_by)
    values (entry_row.shop_id, card_row.id, entry_row.id, 'stamp_awarded', 1, auth.uid());
    update public.loyalty_cards
    set stamps = stamps + 1, reward_available = stamps + 1 >= stamp_goal, updated_at = now()
    where id = card_row.id;
  end if;
end;
$$;

revoke all on function public.complete_queue_entry(uuid) from public;
alter function public.complete_queue_entry(uuid) owner to postgres;
grant execute on function public.complete_queue_entry(uuid) to authenticated;

create or replace function public.undo_queue_entry_transition(target_entry uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  entry_row public.queue_entries%rowtype;
  card_row public.loyalty_cards%rowtype;
  stamp_event public.loyalty_events%rowtype;
  stamp_goal integer;
  active_barber_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into entry_row from public.queue_entries where id = target_entry for update;
  if not found then raise exception 'Queue entry not found'; end if;
  if not public.has_shop_role(entry_row.shop_id, array['owner','manager','barber']::public.shop_role[]) then
    raise exception 'Not authorized for this shop';
  end if;

  if public.has_shop_role(entry_row.shop_id, array['barber']::public.shop_role[]) then
    select b.id into active_barber_id from public.barbers b
    where b.shop_id = entry_row.shop_id and b.user_id = auth.uid() and b.is_active;
    if active_barber_id is null or entry_row.barber_id is distinct from active_barber_id then
      raise exception 'A barber can only undo a visit assigned to them';
    end if;
    if entry_row.status = 'in_chair' and entry_row.started_by is distinct from auth.uid() then
      raise exception 'A barber can only undo their own start action';
    end if;
    if entry_row.status = 'completed' and entry_row.completed_by is distinct from auth.uid() then
      raise exception 'A barber can only undo their own completion';
    end if;
  end if;

  if entry_row.status = 'in_chair' then
    if entry_row.started_at is null or entry_row.started_at < now() - interval '30 seconds' then
      raise exception 'UNDO_WINDOW_EXPIRED';
    end if;
    update public.queue_entries
    set status = 'waiting', started_at = null, started_by = null,
      barber_id = case when customer_self_check_in then null else barber_id end,
      updated_at = now()
    where id = target_entry;
    return 'waiting';
  end if;

  if entry_row.status <> 'completed' then raise exception 'Only a recent start or completion can be undone'; end if;
  if entry_row.completed_at is null or entry_row.completed_at < now() - interval '30 seconds' then
    raise exception 'UNDO_WINDOW_EXPIRED';
  end if;

  select * into card_row from public.loyalty_cards
  where shop_id = entry_row.shop_id and customer_id = entry_row.customer_id for update;
  if found then
    select loyalty_stamp_goal into stamp_goal from public.shops where id = entry_row.shop_id;
    select * into stamp_event from public.loyalty_events
    where queue_entry_id = entry_row.id and event_type = 'stamp_awarded' for update;
    if found then
      if stamp_event.reason is not null or stamp_event.stamp_delta <> 1 then
        raise exception 'LOYALTY_ACTIVITY_CHANGED';
      end if;
      if exists (
        select 1 from public.loyalty_events later_event
        where later_event.card_id = card_row.id
          and later_event.created_at > entry_row.completed_at
          and (
            later_event.event_type <> 'stamp_awarded'
            or later_event.queue_entry_id is distinct from entry_row.id
            or later_event.reason is not null
            or later_event.stamp_delta <> 1
          )
      ) then
        raise exception 'LOYALTY_ACTIVITY_CHANGED';
      end if;
      if card_row.stamps < stamp_event.stamp_delta then raise exception 'LOYALTY_ACTIVITY_CHANGED'; end if;
      update public.loyalty_cards
      set stamps = stamps - stamp_event.stamp_delta,
        reward_available = stamps - stamp_event.stamp_delta >= stamp_goal,
        updated_at = now()
      where id = card_row.id;
      delete from public.loyalty_events where id = stamp_event.id;
    end if;
  end if;

  update public.queue_entries
  set status = 'in_chair', completed_at = null, completed_by = null, updated_at = now()
  where id = target_entry;
  return 'in_chair';
end;
$$;

revoke all on function public.undo_queue_entry_transition(uuid) from public, anon;
alter function public.undo_queue_entry_transition(uuid) owner to postgres;
grant execute on function public.undo_queue_entry_transition(uuid) to authenticated;

-- Set the total stamps for one visit; this can add bonus stamps to the automatic stamp.
create or replace function public.award_visit_stamps(target_entry uuid, target_card uuid, stamp_count integer, award_reason text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  entry_row public.queue_entries%rowtype;
  card_row public.loyalty_cards%rowtype;
  stamp_goal integer;
  max_stamps integer;
  current_visit_stamps integer := 0;
  added_stamps integer;
  remaining_stamps integer;
  award_row public.loyalty_events%rowtype;
  clean_reason text := nullif(trim(award_reason), '');
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into entry_row from public.queue_entries where id = target_entry for update;
  if not found then raise exception 'Visit not found'; end if;
  if not public.has_shop_role(entry_row.shop_id, array['owner','manager','barber']::public.shop_role[]) then
    raise exception 'Not authorized for this shop';
  end if;
  if entry_row.status <> 'completed' then raise exception 'Complete the visit before awarding stamps'; end if;

  select * into card_row from public.loyalty_cards
    where id = target_card and shop_id = entry_row.shop_id and customer_id = entry_row.customer_id for update;
  if not found then raise exception 'This card does not belong to the visit customer'; end if;
  select loyalty_stamp_goal, loyalty_max_stamps_per_visit into stamp_goal, max_stamps
    from public.shops where id = entry_row.shop_id;
  if stamp_count is null or stamp_count < 1 or stamp_count > max_stamps then
    raise exception 'Stamp count must be between 1 and %', max_stamps;
  end if;
  if clean_reason is not null and char_length(clean_reason) > 240 then raise exception 'Reason must be 240 characters or fewer'; end if;
  select * into award_row from public.loyalty_events
  where queue_entry_id = entry_row.id and event_type = 'stamp_awarded'
  for update;
  if found then
    if award_row.card_id <> card_row.id then raise exception 'This visit was already credited to another loyalty card'; end if;
    current_visit_stamps := award_row.stamp_delta;
  end if;
  if stamp_count < current_visit_stamps then
    raise exception 'This visit already has % stamps. Choose that number or more.', current_visit_stamps;
  end if;
  added_stamps := stamp_count - current_visit_stamps;
  if added_stamps = 0 then return card_row.stamps; end if;
  if stamp_count > 1 and clean_reason is null then raise exception 'Enter a reason for awarding multiple stamps'; end if;

  if current_visit_stamps > 0 then
    update public.loyalty_events
    set stamp_delta = stamp_count, reason = clean_reason, created_by = auth.uid()
    where id = award_row.id;
  else
    insert into public.loyalty_events(shop_id, card_id, queue_entry_id, event_type, stamp_delta, reason, created_by)
    values (entry_row.shop_id, card_row.id, entry_row.id, 'stamp_awarded', stamp_count, clean_reason, auth.uid());
  end if;
  update public.loyalty_cards
    set stamps = stamps + added_stamps,
        reward_available = stamps + added_stamps >= stamp_goal,
        updated_at = now()
    where id = card_row.id returning stamps into remaining_stamps;
  return remaining_stamps;
end;
$$;

revoke all on function public.award_visit_stamps(uuid, uuid, integer, text) from public, anon;
alter function public.award_visit_stamps(uuid, uuid, integer, text) owner to postgres;
grant execute on function public.award_visit_stamps(uuid, uuid, integer, text) to authenticated;

create or replace function public.redeem_loyalty_reward(target_card uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  card_row public.loyalty_cards%rowtype;
  stamp_goal integer;
  remaining_stamps integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into card_row from public.loyalty_cards where id = target_card for update;
  if not found then raise exception 'Loyalty card not found'; end if;
  if not public.has_shop_role(card_row.shop_id, array['owner','manager','barber']::public.shop_role[]) then
    raise exception 'Not authorized for this shop';
  end if;
  select loyalty_stamp_goal into stamp_goal from public.shops where id = card_row.shop_id;
  if card_row.stamps < stamp_goal then raise exception 'This card has no reward ready'; end if;
  remaining_stamps := card_row.stamps - stamp_goal;
  update public.loyalty_cards set stamps = remaining_stamps,
    reward_available = remaining_stamps >= stamp_goal,
    reward_redeemed_at = now(), updated_at = now() where id = card_row.id;
  insert into public.loyalty_events(shop_id, card_id, event_type, stamp_delta, created_by)
    values (card_row.shop_id, card_row.id, 'reward_redeemed', -stamp_goal, auth.uid());
end;
$$;

revoke all on function public.redeem_loyalty_reward(uuid) from public, anon;
alter function public.redeem_loyalty_reward(uuid) owner to postgres;
grant execute on function public.redeem_loyalty_reward(uuid) to authenticated;

create or replace function public.set_shop_max_stamps_per_visit(target_shop uuid, max_stamps integer)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.has_shop_role(target_shop, array['owner']::public.shop_role[]) then raise exception 'Only the shop owner can change this setting'; end if;
  if max_stamps is null or max_stamps < 1 or max_stamps > 3 then raise exception 'Maximum stamps per visit must be between 1 and 3'; end if;
  update public.shops set loyalty_max_stamps_per_visit = max_stamps where id = target_shop;
  return max_stamps;
end;
$$;
revoke all on function public.set_shop_max_stamps_per_visit(uuid, integer) from public, anon;
alter function public.set_shop_max_stamps_per_visit(uuid, integer) owner to postgres;
grant execute on function public.set_shop_max_stamps_per_visit(uuid, integer) to authenticated;

-- Generic updated_at trigger.
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at = now(); return new; end; $$;

create trigger shops_updated_at before update on public.shops
for each row execute function public.set_updated_at();
create trigger customers_updated_at before update on public.customers
for each row execute function public.set_updated_at();
create trigger queue_entries_updated_at before update on public.queue_entries
for each row execute function public.set_updated_at();
create trigger loyalty_cards_updated_at before update on public.loyalty_cards
for each row execute function public.set_updated_at();

-- Enable RLS on every tenant-owned table.
alter table public.shops enable row level security;
alter table public.shop_members enable row level security;
alter table public.barbers enable row level security;
alter table public.customers enable row level security;
alter table public.queue_entries enable row level security;
alter table public.loyalty_cards enable row level security;
alter table public.loyalty_events enable row level security;
alter table public.billing_webhook_events enable row level security;

create policy "Members can read their shops" on public.shops
for select to authenticated using (public.is_shop_member(id));
create policy "Owners can update their shops" on public.shops
for update to authenticated using (public.has_shop_role(id, array['owner']::public.shop_role[]))
with check (public.has_shop_role(id, array['owner']::public.shop_role[]));

create policy "Members can read shop membership" on public.shop_members
for select to authenticated using (public.is_shop_member(shop_id));
create policy "Owners can manage shop membership" on public.shop_members
for all to authenticated
using (public.has_shop_role(shop_id, array['owner']::public.shop_role[]))
with check (public.has_shop_role(shop_id, array['owner']::public.shop_role[]));

create policy "Members can read barbers" on public.barbers
for select to authenticated using (public.is_shop_member(shop_id));
create policy "Managers can manage barbers" on public.barbers
for all to authenticated
using (public.has_shop_role(shop_id, array['owner','manager']::public.shop_role[]))
with check (public.has_shop_role(shop_id, array['owner','manager']::public.shop_role[]));

create policy "Staff can read customers" on public.customers
for select to authenticated using (public.has_shop_role(shop_id, array['owner','manager','barber']::public.shop_role[]));
create policy "Staff can create customers" on public.customers
for insert to authenticated with check (public.has_shop_role(shop_id, array['owner','manager','barber']::public.shop_role[]));
create policy "Managers can update customers" on public.customers
for update to authenticated
using (public.has_shop_role(shop_id, array['owner','manager']::public.shop_role[]))
with check (public.has_shop_role(shop_id, array['owner','manager']::public.shop_role[]));

create policy "Staff can read queue" on public.queue_entries
for select to authenticated using (public.has_shop_role(shop_id, array['owner','manager','barber']::public.shop_role[]));
create policy "Staff can create queue entries" on public.queue_entries
for insert to authenticated with check (
  public.has_shop_role(shop_id, array['owner','manager','barber']::public.shop_role[])
  and status = 'waiting'
  and started_at is null
  and completed_at is null
);

create policy "Staff can read loyalty cards" on public.loyalty_cards
for select to authenticated using (public.is_shop_member(shop_id));
create policy "Staff can read loyalty events" on public.loyalty_events
for select to authenticated using (public.is_shop_member(shop_id));

-- Table privileges let authenticated requests reach RLS; these grants do not bypass the policies above.
grant usage on schema public to authenticated;
grant select, update on public.shops to authenticated;
grant select, insert, update, delete on public.shop_members to authenticated;
grant select, insert, update, delete on public.barbers to authenticated;
grant select, insert, update on public.customers to authenticated;
grant select, insert on public.queue_entries to authenticated;
grant select on public.loyalty_cards to authenticated;
grant select on public.loyalty_events to authenticated;

-- No client-facing policies on billing_webhook_events.
-- No anon policies: public QR/card endpoints must be implemented as narrow server-side
-- handlers/RPCs that return only safe card fields and validate unguessable public_token.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('shop-logos', 'shop-logos', true, 1048576, array['image/png', 'image/jpeg', 'image/webp']),
  ('user-avatars', 'user-avatars', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "Public can view shop logos" on storage.objects for select to public using (bucket_id = 'shop-logos');
create policy "Owners can upload shop logos" on storage.objects for insert to authenticated with check (
  bucket_id = 'shop-logos' and exists (select 1 from public.shop_members sm where sm.shop_id::text = (storage.foldername(name))[1] and sm.user_id = (select auth.uid()) and sm.role = 'owner')
);
create policy "Owners can update shop logos" on storage.objects for update to authenticated using (
  bucket_id = 'shop-logos' and exists (select 1 from public.shop_members sm where sm.shop_id::text = (storage.foldername(name))[1] and sm.user_id = (select auth.uid()) and sm.role = 'owner')
) with check (
  bucket_id = 'shop-logos' and exists (select 1 from public.shop_members sm where sm.shop_id::text = (storage.foldername(name))[1] and sm.user_id = (select auth.uid()) and sm.role = 'owner')
);
create policy "Owners can delete shop logos" on storage.objects for delete to authenticated using (
  bucket_id = 'shop-logos' and exists (select 1 from public.shop_members sm where sm.shop_id::text = (storage.foldername(name))[1] and sm.user_id = (select auth.uid()) and sm.role = 'owner')
);
create policy "Public can view user avatars" on storage.objects for select to public using (bucket_id = 'user-avatars');
create policy "Users can upload their avatar" on storage.objects for insert to authenticated with check (bucket_id = 'user-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Users can delete their avatar" on storage.objects for delete to authenticated using (bucket_id = 'user-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

create table public.customer_qr_enrollment_attempts (
  shop_id uuid not null references public.shops(id) on delete cascade,
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  attempted_at timestamptz not null default now()
);
create index customer_qr_enrollment_attempts_lookup_idx
  on public.customer_qr_enrollment_attempts(shop_id, ip_hash, attempted_at desc);
alter table public.customer_qr_enrollment_attempts enable row level security;
revoke all on public.customer_qr_enrollment_attempts from public, anon, authenticated;

create table public.customer_qr_enrollment_ip_claims (
  shop_id uuid not null references public.shops(id) on delete cascade,
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  primary key (shop_id, ip_hash)
);
alter table public.customer_qr_enrollment_ip_claims enable row level security;
revoke all on public.customer_qr_enrollment_ip_claims from public, anon, authenticated;

create or replace function public.get_public_shop_status(target_slug text)
returns table (shop_name text, stamp_goal integer, loyalty_icon text, loyalty_logo_path text, waiting_count bigint, in_service_count bigint)
language sql stable security definer set search_path = ''
as $$
  select s.name, s.loyalty_stamp_goal, s.loyalty_icon, s.loyalty_logo_path,
    count(q.id) filter (where q.status = 'waiting'),
    count(q.id) filter (where q.status = 'in_chair')
  from public.shops s
  left join public.queue_entries q on q.shop_id = s.id and q.status in ('waiting', 'in_chair')
  where s.slug = target_slug
  group by s.id;
$$;

drop function if exists public.get_public_loyalty_card(uuid);
create function public.get_public_loyalty_card(target_token uuid)
returns table (shop_name text, customer_name text, stamps integer, stamp_goal integer, loyalty_icon text, loyalty_logo_path text, wallet_latitude double precision, wallet_longitude double precision, wallet_relevant_text text, waiting_count bigint, in_service_count bigint, customer_queue_enabled boolean, customer_queue_status text, customer_queue_position integer)
language sql stable security definer set search_path = ''
as $$
  select s.name, c.full_name, lc.stamps, s.loyalty_stamp_goal,
    s.loyalty_icon, s.loyalty_logo_path, s.wallet_latitude, s.wallet_longitude, s.wallet_relevant_text,
    (select count(*) from public.queue_entries q where q.shop_id = s.id and q.status = 'waiting'),
    (select count(*) from public.queue_entries q where q.shop_id = s.id and q.status = 'in_chair'),
    s.customer_queue_enabled,
    own_entry.status::text,
    case when own_entry.status = 'waiting' then (select count(*)::integer from public.queue_entries ahead where ahead.shop_id = s.id and ahead.status = 'waiting' and ahead.position <= own_entry.position) else null end
  from public.loyalty_cards lc
  join public.customers c on c.shop_id = lc.shop_id and c.id = lc.customer_id
  join public.shops s on s.id = lc.shop_id
  left join lateral (
    select q.status, q.position from public.queue_entries q
    where q.shop_id = s.id and q.customer_id = c.id and q.status in ('waiting', 'in_chair')
    order by case q.status when 'in_chair' then 0 else 1 end, q.created_at desc limit 1
  ) own_entry on true
  where lc.public_token = target_token;
$$;

create or replace function public.join_public_shop_queue(target_token uuid)
returns table (queue_status text, queue_position integer, waiting_count bigint, in_service_count bigint)
language plpgsql security definer set search_path = ''
as $$
declare
  card_row public.loyalty_cards%rowtype;
  shop_row public.shops%rowtype;
  entry_row public.queue_entries%rowtype;
  next_position integer;
begin
  select lc.* into card_row from public.loyalty_cards lc where lc.public_token = target_token for update;
  if not found then raise exception 'CARD_NOT_FOUND'; end if;
  select s.* into shop_row from public.shops s where s.id = card_row.shop_id for update;
  if not found or not shop_row.customer_queue_enabled then raise exception 'QUEUE_DISABLED'; end if;

  select q.* into entry_row from public.queue_entries q
  where q.shop_id = card_row.shop_id and q.customer_id = card_row.customer_id and q.status in ('waiting', 'in_chair')
  order by case q.status when 'in_chair' then 0 else 1 end, q.created_at desc limit 1;
  if not found then
    select coalesce(max(q.position), 0) + 1 into next_position from public.queue_entries q where q.shop_id = card_row.shop_id and q.status = 'waiting';
    insert into public.queue_entries(shop_id, customer_id, barber_id, service_name, estimated_minutes, position, customer_self_check_in)
    values (card_row.shop_id, card_row.customer_id, null, 'Service to be confirmed', 30, next_position, true)
    returning * into entry_row;
  end if;

  return query select entry_row.status::text,
    case when entry_row.status = 'waiting' then (select count(*)::integer from public.queue_entries q where q.shop_id = card_row.shop_id and q.status = 'waiting' and q.position <= entry_row.position) else null end,
    (select count(*) from public.queue_entries q where q.shop_id = card_row.shop_id and q.status = 'waiting'),
    (select count(*) from public.queue_entries q where q.shop_id = card_row.shop_id and q.status = 'in_chair');
end;
$$;

create or replace function public.enroll_public_loyalty_customer(
  target_slug text, input_customer_name text, input_customer_phone text,
  input_customer_email text, input_allow_marketing boolean, input_ip_hash text
)
returns table (public_token uuid, shop_name text, customer_name text, stamps integer, stamp_goal integer, loyalty_icon text, loyalty_logo_path text, waiting_count bigint, in_service_count bigint)
language plpgsql security definer set search_path = ''
as $$
declare
  selected_shop public.shops%rowtype;
  new_customer_id uuid;
  new_card_token uuid;
  new_stamps integer;
  recent_attempts bigint;
  normalized_email text;
  normalized_phone text;
begin
  if target_slug is null or char_length(target_slug) > 100 then raise exception 'INVALID_SHOP'; end if;
  if input_customer_name is null or char_length(trim(input_customer_name)) not between 1 and 120 then raise exception 'INVALID_NAME'; end if;
  if input_customer_phone is not null and char_length(trim(input_customer_phone)) > 40 then raise exception 'INVALID_PHONE'; end if;
  if input_customer_email is not null and (char_length(trim(input_customer_email)) > 254 or trim(input_customer_email) !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then raise exception 'INVALID_EMAIL'; end if;
  if input_ip_hash is null or input_ip_hash !~ '^[0-9a-f]{64}$' then raise exception 'INVALID_REQUEST'; end if;
  normalized_email := nullif(lower(trim(input_customer_email)), '');
  normalized_phone := nullif(regexp_replace(coalesce(input_customer_phone, ''), '[^0-9]', '', 'g'), '');
  if normalized_email is null and normalized_phone is null then raise exception 'CONTACT_REQUIRED'; end if;
  if normalized_phone is not null and char_length(normalized_phone) < 7 then raise exception 'INVALID_PHONE'; end if;

  select * into selected_shop from public.shops s where s.slug = target_slug;
  if not found then raise exception 'SHOP_NOT_FOUND'; end if;

  if normalized_email is not null and exists (
    select 1 from public.customers c where c.shop_id = selected_shop.id and lower(btrim(c.email)) = normalized_email
  ) then raise exception 'DUPLICATE_EMAIL'; end if;
  if normalized_phone is not null and exists (
    select 1 from public.customers c
    where c.shop_id = selected_shop.id
      and regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g') = normalized_phone
  ) then raise exception 'DUPLICATE_PHONE'; end if;

  delete from public.customer_qr_enrollment_attempts a
  where a.shop_id = selected_shop.id and a.attempted_at < now() - interval '24 hours';
  select count(*) into recent_attempts from public.customer_qr_enrollment_attempts a
  where a.shop_id = selected_shop.id and a.ip_hash = input_ip_hash and a.attempted_at > now() - interval '10 minutes';
  if recent_attempts >= 15 then raise exception 'RATE_LIMITED'; end if;
  insert into public.customer_qr_enrollment_attempts(shop_id, ip_hash) values (selected_shop.id, input_ip_hash);
  insert into public.customer_qr_enrollment_ip_claims(shop_id, ip_hash)
  values (selected_shop.id, input_ip_hash)
  on conflict (shop_id, ip_hash) do nothing;
  if not found then raise exception 'IP_ALREADY_USED'; end if;

  insert into public.customers(shop_id, full_name, phone, email, marketing_consent, marketing_consent_at)
  values (selected_shop.id, trim(input_customer_name), nullif(trim(input_customer_phone), ''), nullif(lower(trim(input_customer_email)), ''),
    coalesce(input_allow_marketing, false), case when coalesce(input_allow_marketing, false) then now() else null end)
  on conflict do nothing
  returning id into new_customer_id;
  if not found then raise exception 'DUPLICATE_CONTACT'; end if;

  insert into public.loyalty_cards as inserted_card(shop_id, customer_id) values (selected_shop.id, new_customer_id)
  returning inserted_card.public_token, inserted_card.stamps into new_card_token, new_stamps;

  return query select new_card_token, selected_shop.name, trim(input_customer_name), new_stamps,
    selected_shop.loyalty_stamp_goal, selected_shop.loyalty_icon, selected_shop.loyalty_logo_path,
    (select count(*) from public.queue_entries q where q.shop_id = selected_shop.id and q.status = 'waiting'),
    (select count(*) from public.queue_entries q where q.shop_id = selected_shop.id and q.status = 'in_chair');
end;
$$;

revoke all on function public.get_public_shop_status(text) from public;
revoke all on function public.get_public_loyalty_card(uuid) from public;
revoke all on function public.join_public_shop_queue(uuid) from public;
revoke all on function public.enroll_public_loyalty_customer(text, text, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.get_public_shop_status(text) to anon, authenticated;
grant execute on function public.get_public_loyalty_card(uuid) to anon, authenticated;
grant execute on function public.join_public_shop_queue(uuid) to anon, authenticated;
grant execute on function public.enroll_public_loyalty_customer(text, text, text, text, boolean, text) to service_role;

commit;
