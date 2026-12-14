begin;

alter table public.shops
  add column if not exists wallet_latitude double precision,
  add column if not exists wallet_longitude double precision,
  add column if not exists wallet_relevant_text text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.shops'::regclass and conname = 'shops_wallet_location_pair') then
    alter table public.shops add constraint shops_wallet_location_pair
      check ((wallet_latitude is null) = (wallet_longitude is null));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.shops'::regclass and conname = 'shops_wallet_latitude_check') then
    alter table public.shops add constraint shops_wallet_latitude_check
      check (wallet_latitude is null or wallet_latitude between -90 and 90);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.shops'::regclass and conname = 'shops_wallet_longitude_check') then
    alter table public.shops add constraint shops_wallet_longitude_check
      check (wallet_longitude is null or wallet_longitude between -180 and 180);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.shops'::regclass and conname = 'shops_wallet_relevant_text_check') then
    alter table public.shops add constraint shops_wallet_relevant_text_check
      check (wallet_relevant_text is null or char_length(trim(wallet_relevant_text)) between 1 and 80);
  end if;
end;
$$;

drop function if exists public.get_public_loyalty_card(uuid);

create function public.get_public_loyalty_card(target_token uuid)
returns table (
  shop_name text,
  customer_name text,
  stamps integer,
  stamp_goal integer,
  loyalty_icon text,
  loyalty_logo_path text,
  wallet_latitude double precision,
  wallet_longitude double precision,
  wallet_relevant_text text,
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
    s.wallet_latitude, s.wallet_longitude, s.wallet_relevant_text,
    (select count(*) from public.queue_entries q where q.shop_id = s.id and q.status = 'waiting'),
    (select count(*) from public.queue_entries q where q.shop_id = s.id and q.status = 'in_chair')
  from public.loyalty_cards lc
  join public.customers c on c.shop_id = lc.shop_id and c.id = lc.customer_id
  join public.shops s on s.id = lc.shop_id
  where lc.public_token = target_token;
$$;

revoke all on function public.get_public_loyalty_card(uuid) from public;
grant execute on function public.get_public_loyalty_card(uuid) to anon, authenticated;

commit;
