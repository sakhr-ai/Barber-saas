begin;

alter table public.queue_entries
  add column if not exists customer_self_check_in boolean not null default false,
  add column if not exists started_by uuid references auth.users(id) on delete set null,
  add column if not exists completed_by uuid references auth.users(id) on delete set null;

create or replace function public.start_queue_entry(target_entry uuid)
returns void language plpgsql security definer set search_path = '' as $$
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

  update public.queue_entries
  set status = 'in_chair', started_at = now(), started_by = auth.uid(), updated_at = now()
  where id = target_entry;
end;
$$;
revoke all on function public.start_queue_entry(uuid) from public, anon;
alter function public.start_queue_entry(uuid) owner to postgres;
grant execute on function public.start_queue_entry(uuid) to authenticated;

create or replace function public.complete_queue_entry(target_entry uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  entry_row public.queue_entries%rowtype;
  card_row public.loyalty_cards%rowtype;
  stamp_goal integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into entry_row from public.queue_entries where id = target_entry for update;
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
  where shop_id = entry_row.shop_id and customer_id = entry_row.customer_id for update;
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
revoke all on function public.complete_queue_entry(uuid) from public, anon;
alter function public.complete_queue_entry(uuid) owner to postgres;
grant execute on function public.complete_queue_entry(uuid) to authenticated;

create or replace function public.undo_queue_entry_transition(target_entry uuid)
returns text language plpgsql security definer set search_path = '' as $$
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

create or replace function public.join_public_shop_queue(target_token uuid)
returns table (queue_status text, queue_position integer, waiting_count bigint, in_service_count bigint)
language plpgsql security definer set search_path = '' as $$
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
    insert into public.queue_entries(shop_id, customer_id, barber_id, service_name, estimated_minutes, position, customer_self_check_in)
    values (card_row.shop_id, card_row.customer_id, null, 'Service to be confirmed', 30, next_position, true)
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

notify pgrst, 'reload schema';
commit;
