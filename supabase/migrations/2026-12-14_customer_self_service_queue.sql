  begin;

  alter table public.shops
    add column if not exists customer_queue_enabled boolean not null default false;

  -- Queue starts remain role checked. Barbers claim unassigned customer check-ins when they start;
  -- owners/managers assign those entries to the least occupied active barber.
  create or replace function public.start_queue_entry(target_entry uuid)
  returns void
  language plpgsql security definer set search_path = ''
  as $$
  declare
    entry_row public.queue_entries%rowtype;
    assigned_barber_id uuid;
  begin
    if auth.uid() is null then raise exception 'Authentication required'; end if;
    select * into entry_row from public.queue_entries where id = target_entry for update;
    if not found then raise exception 'Queue entry not found'; end if;
    if not public.has_shop_role(entry_row.shop_id, array['owner','manager','barber']::public.shop_role[]) then
      raise exception 'Not authorized for this shop';
    end if;
    if entry_row.status <> 'waiting' then raise exception 'Only a waiting visit can be started'; end if;

    if public.has_shop_role(entry_row.shop_id, array['barber']::public.shop_role[]) then
      select b.id into assigned_barber_id from public.barbers b
      where b.shop_id = entry_row.shop_id and b.user_id = auth.uid() and b.is_active;
      if assigned_barber_id is null then raise exception 'No active barber profile is linked to this account'; end if;
      update public.queue_entries set barber_id = assigned_barber_id
      where id = target_entry and (barber_id is null or barber_id = assigned_barber_id);
      if not found then raise exception 'This visit is assigned to another barber'; end if;
    elsif entry_row.barber_id is null then
      select b.id into assigned_barber_id from public.barbers b
      where b.shop_id = entry_row.shop_id and b.is_active
      order by (select count(*) from public.queue_entries active where active.shop_id = b.shop_id and active.barber_id = b.id and active.status = 'in_chair'), b.display_name, b.id
      limit 1;
      if assigned_barber_id is null then raise exception 'No active barber is available'; end if;
      update public.queue_entries set barber_id = assigned_barber_id where id = target_entry;
    end if;

    update public.queue_entries set status = 'in_chair', started_at = now(), updated_at = now() where id = target_entry;
  end;
  $$;
  revoke all on function public.start_queue_entry(uuid) from public, anon;
  alter function public.start_queue_entry(uuid) owner to postgres;
  grant execute on function public.start_queue_entry(uuid) to authenticated;

  drop function if exists public.get_public_loyalty_card(uuid);
  create function public.get_public_loyalty_card(target_token uuid)
  returns table (
    shop_name text, customer_name text, stamps integer, stamp_goal integer,
    loyalty_icon text, loyalty_logo_path text, wallet_latitude double precision,
    wallet_longitude double precision, wallet_relevant_text text, waiting_count bigint,
    in_service_count bigint, customer_queue_enabled boolean,
    customer_queue_status text, customer_queue_position integer
  )
  language sql stable security definer set search_path = ''
  as $$
    select s.name, c.full_name, lc.stamps, s.loyalty_stamp_goal,
      s.loyalty_icon, s.loyalty_logo_path, s.wallet_latitude, s.wallet_longitude, s.wallet_relevant_text,
      (select count(*) from public.queue_entries q where q.shop_id = s.id and q.status = 'waiting'),
      (select count(*) from public.queue_entries q where q.shop_id = s.id and q.status = 'in_chair'),
      s.customer_queue_enabled, own_entry.status::text,
      case when own_entry.status = 'waiting' then (
        select count(*)::integer from public.queue_entries ahead
        where ahead.shop_id = s.id and ahead.status = 'waiting' and ahead.position <= own_entry.position
      ) else null end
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
  revoke all on function public.get_public_loyalty_card(uuid) from public;
  alter function public.get_public_loyalty_card(uuid) owner to postgres;
  grant execute on function public.get_public_loyalty_card(uuid) to anon, authenticated;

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
      select coalesce(max(q.position), 0) + 1 into next_position from public.queue_entries q
      where q.shop_id = card_row.shop_id and q.status = 'waiting';
      insert into public.queue_entries(shop_id, customer_id, barber_id, service_name, estimated_minutes, position)
      values (card_row.shop_id, card_row.customer_id, null, 'Service to be confirmed', 30, next_position)
      returning * into entry_row;
    end if;

    return query select entry_row.status::text,
      case when entry_row.status = 'waiting' then (
        select count(*)::integer from public.queue_entries q
        where q.shop_id = card_row.shop_id and q.status = 'waiting' and q.position <= entry_row.position
      ) else null end,
      (select count(*) from public.queue_entries q where q.shop_id = card_row.shop_id and q.status = 'waiting'),
      (select count(*) from public.queue_entries q where q.shop_id = card_row.shop_id and q.status = 'in_chair');
  end;
  $$;
  revoke all on function public.join_public_shop_queue(uuid) from public;
  alter function public.join_public_shop_queue(uuid) owner to postgres;
  grant execute on function public.join_public_shop_queue(uuid) to anon, authenticated;

  commit;
