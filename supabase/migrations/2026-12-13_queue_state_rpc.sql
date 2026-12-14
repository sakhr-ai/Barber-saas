-- Route queue state changes through role-checked functions rather than direct table updates.
begin;

drop policy if exists "Staff can update queue entries" on public.queue_entries;
revoke update on public.queue_entries from authenticated;

drop policy if exists "Staff can create queue entries" on public.queue_entries;
create policy "Staff can create waiting queue entries"
on public.queue_entries
for insert to authenticated
with check (
  public.has_shop_role(shop_id, array['owner','manager','barber']::public.shop_role[])
  and status = 'waiting'
  and started_at is null
  and completed_at is null
);

create or replace function public.start_queue_entry(target_entry uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  entry_row public.queue_entries%rowtype;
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

  update public.queue_entries
  set status = 'in_chair', started_at = now(), updated_at = now()
  where id = target_entry;
end;
$$;

revoke all on function public.start_queue_entry(uuid) from public, anon;
alter function public.start_queue_entry(uuid) owner to postgres;
grant execute on function public.start_queue_entry(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
