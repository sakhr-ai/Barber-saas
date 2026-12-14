-- Staff dashboard loyalty workflow: complete visits first, then scan and stamp.
begin;

alter table public.shops
  add column if not exists loyalty_max_stamps_per_visit integer not null default 2
  check (loyalty_max_stamps_per_visit between 1 and 3);
alter table public.loyalty_events add column if not exists reason text;

create or replace function public.complete_queue_entry(target_entry uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare entry_row public.queue_entries%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into entry_row from public.queue_entries where id = target_entry for update;
  if not found then raise exception 'Queue entry not found'; end if;
  if not public.has_shop_role(entry_row.shop_id, array['owner','manager','barber']::public.shop_role[]) then
    raise exception 'Not authorized for this shop';
  end if;
  if entry_row.status = 'completed' then return; end if;
  if entry_row.status <> 'in_chair' then raise exception 'Only an active service can be completed'; end if;
  update public.queue_entries set status = 'completed', completed_at = now(), updated_at = now() where id = target_entry;
end;
$$;
revoke all on function public.complete_queue_entry(uuid) from public, anon;
alter function public.complete_queue_entry(uuid) owner to postgres;
grant execute on function public.complete_queue_entry(uuid) to authenticated;

create or replace function public.award_visit_stamps(
  target_entry uuid, target_card uuid, stamp_count integer, award_reason text default null
)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  entry_row public.queue_entries%rowtype;
  card_row public.loyalty_cards%rowtype;
  stamp_goal integer;
  max_stamps integer;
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
    where id = target_card and shop_id = entry_row.shop_id and customer_id = entry_row.customer_id for update;
  if not found then raise exception 'This card does not belong to the visit customer'; end if;
  select loyalty_stamp_goal, loyalty_max_stamps_per_visit into stamp_goal, max_stamps from public.shops where id = entry_row.shop_id;
  if stamp_count is null or stamp_count < 1 or stamp_count > max_stamps then
    raise exception 'Stamp count must be between 1 and %', max_stamps;
  end if;
  if clean_reason is not null and char_length(clean_reason) > 240 then raise exception 'Reason must be 240 characters or fewer'; end if;
  if stamp_count > 1 and clean_reason is null then raise exception 'Enter a reason for awarding multiple stamps'; end if;
  if exists (select 1 from public.loyalty_events where queue_entry_id = entry_row.id and event_type = 'stamp_awarded') then
    raise exception 'Stamps have already been awarded for this visit';
  end if;
  insert into public.loyalty_events(shop_id, card_id, queue_entry_id, event_type, stamp_delta, reason, created_by)
    values (entry_row.shop_id, card_row.id, entry_row.id, 'stamp_awarded', stamp_count, clean_reason, auth.uid());
  update public.loyalty_cards set stamps = stamps + stamp_count,
    reward_available = stamps + stamp_count >= stamp_goal, updated_at = now()
    where id = card_row.id returning stamps into remaining_stamps;
  return remaining_stamps;
end;
$$;
revoke all on function public.award_visit_stamps(uuid, uuid, integer, text) from public, anon;
alter function public.award_visit_stamps(uuid, uuid, integer, text) owner to postgres;
grant execute on function public.award_visit_stamps(uuid, uuid, integer, text) to authenticated;

create or replace function public.redeem_loyalty_reward(target_card uuid)
returns void language plpgsql security definer set search_path = '' as $$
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
  update public.loyalty_cards set stamps = remaining_stamps, reward_available = remaining_stamps >= stamp_goal,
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
  if not public.has_shop_role(target_shop, array['owner']::public.shop_role[]) then
    raise exception 'Only the shop owner can change this setting';
  end if;
  if max_stamps is null or max_stamps < 1 or max_stamps > 3 then
    raise exception 'Maximum stamps per visit must be between 1 and 3';
  end if;
  update public.shops set loyalty_max_stamps_per_visit = max_stamps where id = target_shop;
  return max_stamps;
end;
$$;
revoke all on function public.set_shop_max_stamps_per_visit(uuid, integer) from public, anon;
alter function public.set_shop_max_stamps_per_visit(uuid, integer) owner to postgres;
grant execute on function public.set_shop_max_stamps_per_visit(uuid, integer) to authenticated;

alter function public.start_queue_entry(uuid) owner to postgres;
grant select on public.queue_entries to postgres;
grant update (status, started_at, completed_at, updated_at) on public.queue_entries to postgres;
notify pgrst, 'reload schema';
commit;
