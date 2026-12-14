begin;

-- Older shop databases may predate the optional customer marketing fields.
alter table public.customers
  add column if not exists marketing_consent boolean not null default false,
  add column if not exists marketing_consent_at timestamptz;

create unique index if not exists customers_shop_email_normalized_uidx
  on public.customers (shop_id, lower(btrim(email)))
  where email is not null and btrim(email) <> '';

create unique index if not exists customers_shop_phone_normalized_uidx
  on public.customers (shop_id, regexp_replace(phone, '[^0-9]', '', 'g'))
  where phone is not null and regexp_replace(phone, '[^0-9]', '', 'g') <> '';

create table if not exists public.customer_qr_enrollment_attempts (
  shop_id uuid not null references public.shops(id) on delete cascade,
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  attempted_at timestamptz not null default now()
);

create index if not exists customer_qr_enrollment_attempts_lookup_idx
  on public.customer_qr_enrollment_attempts(shop_id, ip_hash, attempted_at desc);

alter table public.customer_qr_enrollment_attempts enable row level security;
revoke all on public.customer_qr_enrollment_attempts from public, anon, authenticated;

create table if not exists public.customer_qr_enrollment_ip_claims (
  shop_id uuid not null references public.shops(id) on delete cascade,
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  primary key (shop_id, ip_hash)
);

alter table public.customer_qr_enrollment_ip_claims enable row level security;
revoke all on public.customer_qr_enrollment_ip_claims from public, anon, authenticated;

create or replace function public.get_public_shop_status(target_slug text)
returns table (
  shop_name text,
  stamp_goal integer,
  loyalty_icon text,
  loyalty_logo_path text,
  waiting_count bigint,
  in_service_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.name, s.loyalty_stamp_goal, s.loyalty_icon, s.loyalty_logo_path,
    count(q.id) filter (where q.status = 'waiting'),
    count(q.id) filter (where q.status = 'in_chair')
  from public.shops s
  left join public.queue_entries q on q.shop_id = s.id and q.status in ('waiting', 'in_chair')
  where s.slug = target_slug
  group by s.id;
$$;

-- The returned columns changed after an earlier draft. PostgreSQL cannot
-- change a function's OUT parameter row type with CREATE OR REPLACE.
drop function if exists public.get_public_loyalty_card(uuid);

create function public.get_public_loyalty_card(target_token uuid)
returns table (
  shop_name text,
  customer_name text,
  stamps integer,
  stamp_goal integer,
  loyalty_icon text,
  loyalty_logo_path text,
  waiting_count bigint,
  in_service_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.name, c.full_name, lc.stamps, s.loyalty_stamp_goal,
    s.loyalty_icon, s.loyalty_logo_path,
    (select count(*) from public.queue_entries q where q.shop_id = s.id and q.status = 'waiting'),
    (select count(*) from public.queue_entries q where q.shop_id = s.id and q.status = 'in_chair')
  from public.loyalty_cards lc
  join public.customers c on c.shop_id = lc.shop_id and c.id = lc.customer_id
  join public.shops s on s.id = lc.shop_id
  where lc.public_token = target_token;
$$;

create or replace function public.enroll_public_loyalty_customer(
  target_slug text,
  input_customer_name text,
  input_customer_phone text,
  input_customer_email text,
  input_allow_marketing boolean,
  input_ip_hash text
)
returns table (
  public_token uuid,
  shop_name text,
  customer_name text,
  stamps integer,
  stamp_goal integer,
  loyalty_icon text,
  loyalty_logo_path text,
  waiting_count bigint,
  in_service_count bigint
)
language plpgsql
security definer
set search_path = ''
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
  where a.shop_id = selected_shop.id and a.ip_hash = input_ip_hash
    and a.attempted_at > now() - interval '10 minutes';
  if recent_attempts >= 15 then raise exception 'RATE_LIMITED'; end if;

  insert into public.customer_qr_enrollment_attempts(shop_id, ip_hash)
  values (selected_shop.id, input_ip_hash);

  insert into public.customer_qr_enrollment_ip_claims(shop_id, ip_hash)
  values (selected_shop.id, input_ip_hash)
  on conflict (shop_id, ip_hash) do nothing;
  if not found then raise exception 'IP_ALREADY_USED'; end if;

  insert into public.customers(shop_id, full_name, phone, email, marketing_consent, marketing_consent_at)
  values (
    selected_shop.id,
    trim(input_customer_name),
    nullif(trim(input_customer_phone), ''),
    normalized_email,
    coalesce(input_allow_marketing, false),
    case when coalesce(input_allow_marketing, false) then now() else null end
  )
  on conflict do nothing
  returning id into new_customer_id;
  if not found then raise exception 'DUPLICATE_CONTACT'; end if;

  insert into public.loyalty_cards as inserted_card(shop_id, customer_id)
  values (selected_shop.id, new_customer_id)
  returning inserted_card.public_token, inserted_card.stamps into new_card_token, new_stamps;

  return query
  select new_card_token, selected_shop.name, trim(input_customer_name), new_stamps,
    selected_shop.loyalty_stamp_goal, selected_shop.loyalty_icon, selected_shop.loyalty_logo_path,
    (select count(*) from public.queue_entries q where q.shop_id = selected_shop.id and q.status = 'waiting'),
    (select count(*) from public.queue_entries q where q.shop_id = selected_shop.id and q.status = 'in_chair');
end;
$$;

revoke all on function public.get_public_shop_status(text) from public;
revoke all on function public.get_public_loyalty_card(uuid) from public;
revoke all on function public.enroll_public_loyalty_customer(text, text, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.get_public_shop_status(text) to anon, authenticated;
grant execute on function public.get_public_loyalty_card(uuid) to anon, authenticated;
grant execute on function public.enroll_public_loyalty_customer(text, text, text, text, boolean, text) to service_role;

commit;
