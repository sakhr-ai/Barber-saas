-- Customer sign-up becomes email-only, with a 6-digit email verification code.
-- Run this whole file once in the Supabase SQL Editor (after 2026-12-08_customer_qr_portal.sql).
begin;

create table if not exists public.customer_email_verifications (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  email text not null,
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  verified_at timestamptz
);

create index if not exists customer_email_verifications_email_idx
  on public.customer_email_verifications(shop_id, email, created_at desc);
create index if not exists customer_email_verifications_ip_idx
  on public.customer_email_verifications(shop_id, ip_hash, created_at desc);

alter table public.customer_email_verifications enable row level security;
revoke all on public.customer_email_verifications from public, anon, authenticated;

-- 1) Store a new code (the server emails it). Returns the shop name for the email.
create or replace function public.create_customer_email_code(
  target_slug text,
  input_email text,
  input_code_hash text,
  input_ip_hash text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  selected_shop public.shops%rowtype;
  normalized_email text;
begin
  if target_slug is null or char_length(target_slug) > 100 then raise exception 'INVALID_SHOP'; end if;
  if input_email is null or char_length(trim(input_email)) > 254
     or trim(input_email) !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'INVALID_EMAIL';
  end if;
  if input_code_hash is null or input_code_hash !~ '^[0-9a-f]{64}$' then raise exception 'INVALID_REQUEST'; end if;
  if input_ip_hash is null or input_ip_hash !~ '^[0-9a-f]{64}$' then raise exception 'INVALID_REQUEST'; end if;
  normalized_email := lower(trim(input_email));

  select * into selected_shop from public.shops s where s.slug = target_slug;
  if not found then raise exception 'SHOP_NOT_FOUND'; end if;

  if exists (
    select 1 from public.customers c
    where c.shop_id = selected_shop.id and lower(btrim(c.email)) = normalized_email
  ) then raise exception 'DUPLICATE_EMAIL'; end if;

  delete from public.customer_email_verifications v where v.created_at < now() - interval '1 day';

  -- At most 3 codes per email and 10 per network every 10 minutes.
  if (select count(*) from public.customer_email_verifications v
      where v.shop_id = selected_shop.id and v.email = normalized_email
        and v.created_at > now() - interval '10 minutes') >= 3 then
    raise exception 'RATE_LIMITED';
  end if;
  if (select count(*) from public.customer_email_verifications v
      where v.shop_id = selected_shop.id and v.ip_hash = input_ip_hash
        and v.created_at > now() - interval '10 minutes') >= 10 then
    raise exception 'RATE_LIMITED';
  end if;

  insert into public.customer_email_verifications(shop_id, email, code_hash, ip_hash, expires_at)
  values (selected_shop.id, normalized_email, input_code_hash, input_ip_hash, now() + interval '10 minutes');

  return selected_shop.name;
end;
$$;

-- 2) Check a code. Returns OK, INVALID, EXPIRED or LOCKED (never raises, so
--    the failed-attempt counter is saved).
create or replace function public.verify_customer_email_code(
  target_slug text,
  input_email text,
  input_code_hash text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  selected_shop_id uuid;
  normalized_email text;
  pending public.customer_email_verifications%rowtype;
begin
  if input_code_hash is null or input_code_hash !~ '^[0-9a-f]{64}$' then return 'INVALID'; end if;
  normalized_email := lower(trim(coalesce(input_email, '')));

  select s.id into selected_shop_id from public.shops s where s.slug = target_slug;
  if selected_shop_id is null then return 'EXPIRED'; end if;

  select * into pending from public.customer_email_verifications v
  where v.shop_id = selected_shop_id and v.email = normalized_email
    and v.verified_at is null and v.expires_at > now()
  order by v.created_at desc
  limit 1
  for update;
  if not found then return 'EXPIRED'; end if;

  if pending.attempts >= 5 then return 'LOCKED'; end if;

  if pending.code_hash = input_code_hash then
    update public.customer_email_verifications v set verified_at = now() where v.id = pending.id;
    return 'OK';
  end if;

  update public.customer_email_verifications v set attempts = v.attempts + 1 where v.id = pending.id;
  if pending.attempts + 1 >= 5 then return 'LOCKED'; end if;
  return 'INVALID';
end;
$$;

-- 3) Enrollment is now email-only and requires a verified email.
drop function if exists public.enroll_public_loyalty_customer(text, text, text, text, boolean, text);

create function public.enroll_public_loyalty_customer(
  target_slug text,
  input_customer_name text,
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
begin
  if target_slug is null or char_length(target_slug) > 100 then raise exception 'INVALID_SHOP'; end if;
  if input_customer_name is null or char_length(trim(input_customer_name)) not between 1 and 120 then raise exception 'INVALID_NAME'; end if;
  if input_customer_email is null or char_length(trim(input_customer_email)) > 254
     or trim(input_customer_email) !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'INVALID_EMAIL';
  end if;
  if input_ip_hash is null or input_ip_hash !~ '^[0-9a-f]{64}$' then raise exception 'INVALID_REQUEST'; end if;
  normalized_email := lower(trim(input_customer_email));

  select * into selected_shop from public.shops s where s.slug = target_slug;
  if not found then raise exception 'SHOP_NOT_FOUND'; end if;

  if exists (
    select 1 from public.customers c where c.shop_id = selected_shop.id and lower(btrim(c.email)) = normalized_email
  ) then raise exception 'DUPLICATE_EMAIL'; end if;

  if not exists (
    select 1 from public.customer_email_verifications v
    where v.shop_id = selected_shop.id and v.email = normalized_email
      and v.verified_at is not null and v.verified_at > now() - interval '15 minutes'
  ) then raise exception 'EMAIL_NOT_VERIFIED'; end if;

  delete from public.customer_qr_enrollment_attempts a
  where a.shop_id = selected_shop.id and a.attempted_at < now() - interval '24 hours';

  select count(*) into recent_attempts from public.customer_qr_enrollment_attempts a
  where a.shop_id = selected_shop.id and a.ip_hash = input_ip_hash
    and a.attempted_at > now() - interval '10 minutes';
  if recent_attempts >= 15 then raise exception 'RATE_LIMITED'; end if;

  insert into public.customer_qr_enrollment_attempts(shop_id, ip_hash)
  values (selected_shop.id, input_ip_hash);

  -- One card per network per shop. To remove this rule, delete the next 4 lines.
  insert into public.customer_qr_enrollment_ip_claims(shop_id, ip_hash)
  values (selected_shop.id, input_ip_hash)
  on conflict (shop_id, ip_hash) do nothing;
  if not found then raise exception 'IP_ALREADY_USED'; end if;

  insert into public.customers(shop_id, full_name, phone, email, marketing_consent, marketing_consent_at)
  values (
    selected_shop.id,
    trim(input_customer_name),
    null,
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

  delete from public.customer_email_verifications v
  where v.shop_id = selected_shop.id and v.email = normalized_email;

  return query
  select new_card_token, selected_shop.name, trim(input_customer_name), new_stamps,
    selected_shop.loyalty_stamp_goal, selected_shop.loyalty_icon, selected_shop.loyalty_logo_path,
    (select count(*) from public.queue_entries q where q.shop_id = selected_shop.id and q.status = 'waiting'),
    (select count(*) from public.queue_entries q where q.shop_id = selected_shop.id and q.status = 'in_chair');
end;
$$;

revoke all on function public.create_customer_email_code(text, text, text, text) from public, anon, authenticated;
revoke all on function public.verify_customer_email_code(text, text, text) from public, anon, authenticated;
revoke all on function public.enroll_public_loyalty_customer(text, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.create_customer_email_code(text, text, text, text) to service_role;
grant execute on function public.verify_customer_email_code(text, text, text) to service_role;
grant execute on function public.enroll_public_loyalty_customer(text, text, text, boolean, text) to service_role;

commit;
