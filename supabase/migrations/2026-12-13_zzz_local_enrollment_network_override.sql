-- Allow repeat network sign-ups only when the local development API opts in.
-- The original IP claim remains in place for production requests.
begin;

drop function if exists public.enroll_public_loyalty_customer(text, text, text, boolean, text);
drop function if exists public.enroll_public_loyalty_customer(text, text, text, boolean, text, boolean);

create function public.enroll_public_loyalty_customer(
  target_slug text,
  input_customer_name text,
  input_customer_email text,
  input_allow_marketing boolean,
  input_ip_hash text,
  input_allow_repeat_network boolean default false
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

  insert into public.customer_qr_enrollment_ip_claims(shop_id, ip_hash)
  values (selected_shop.id, input_ip_hash)
  on conflict (shop_id, ip_hash) do nothing;
  if not found and not coalesce(input_allow_repeat_network, false) then
    raise exception 'IP_ALREADY_USED';
  end if;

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

revoke all on function public.enroll_public_loyalty_customer(text, text, text, boolean, text, boolean) from public, anon, authenticated;
alter function public.enroll_public_loyalty_customer(text, text, text, boolean, text, boolean) owner to postgres;
grant execute on function public.enroll_public_loyalty_customer(text, text, text, boolean, text, boolean) to service_role;

notify pgrst, 'reload schema';
commit;
