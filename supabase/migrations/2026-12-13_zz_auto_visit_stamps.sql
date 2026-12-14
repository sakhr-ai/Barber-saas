-- Automatically award one loyalty stamp when service is completed.
-- Staff can later scan the card to increase that visit's total, up to the shop limit.
begin;

alter table public.shops
  add column if not exists loyalty_max_stamps_per_visit integer not null default 2
  check (loyalty_max_stamps_per_visit between 1 and 3);
alter table public.loyalty_events add column if not exists reason text;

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
  set status = 'completed', completed_at = now(), updated_at = now()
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

create or replace function public.award_visit_stamps(
  target_entry uuid, target_card uuid, stamp_count integer, award_reason text default null
)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  entry_row public.queue_entries%rowtype;
  card_row public.loyalty_cards%rowtype;
  award_row public.loyalty_events%rowtype;
  stamp_goal integer;
  max_stamps integer;
  current_visit_stamps integer := 0;
  added_stamps integer;
  remaining_stamps integer;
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
  where id = target_card and shop_id = entry_row.shop_id and customer_id = entry_row.customer_id
  for update;
  if not found then raise exception 'This card does not belong to the visit customer'; end if;
  select loyalty_stamp_goal, loyalty_max_stamps_per_visit into stamp_goal, max_stamps
  from public.shops where id = entry_row.shop_id;
  if stamp_count is null or stamp_count < 1 or stamp_count > max_stamps then
    raise exception 'Stamp count must be between 1 and %', max_stamps;
  end if;
  if clean_reason is not null and char_length(clean_reason) > 240 then
    raise exception 'Reason must be 240 characters or fewer';
  end if;

  select * into award_row from public.loyalty_events
  where queue_entry_id = entry_row.id and event_type = 'stamp_awarded'
  for update;
  if found then
    if award_row.card_id <> card_row.id then
      raise exception 'This visit was already credited to another loyalty card';
    end if;
    current_visit_stamps := award_row.stamp_delta;
  end if;
  if stamp_count < current_visit_stamps then
    raise exception 'This visit already has % stamps. Choose that number or more.', current_visit_stamps;
  end if;
  added_stamps := stamp_count - current_visit_stamps;
  if added_stamps = 0 then return card_row.stamps; end if;
  if stamp_count > 1 and clean_reason is null then
    raise exception 'Enter a reason for awarding multiple stamps';
  end if;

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

-- Bring existing completed visits into the new one-stamp-per-visit policy once.
with inserted_awards as (
  insert into public.loyalty_events(shop_id, card_id, queue_entry_id, event_type, stamp_delta)
  select entry.shop_id, card.id, entry.id, 'stamp_awarded', 1
  from public.queue_entries as entry
  join public.loyalty_cards as card
    on card.shop_id = entry.shop_id and card.customer_id = entry.customer_id
  where entry.status = 'completed'
    and not exists (
      select 1 from public.loyalty_events as event
      where event.queue_entry_id = entry.id and event.event_type = 'stamp_awarded'
    )
  on conflict (queue_entry_id, event_type) do nothing
  returning card_id, stamp_delta
), added_by_card as (
  select card_id, sum(stamp_delta)::integer as amount
  from inserted_awards group by card_id
)
update public.loyalty_cards as card
set stamps = card.stamps + added.amount,
    reward_available = card.stamps + added.amount >= shop.loyalty_stamp_goal,
    updated_at = now()
from added_by_card as added, public.shops as shop
where card.id = added.card_id and shop.id = card.shop_id;

notify pgrst, 'reload schema';
commit;
