grant select, update on public.queue_entries to authenticated;
grant execute on function public.has_shop_role(uuid, public.shop_role[]) to authenticated;

alter table public.queue_entries enable row level security;

drop policy if exists "Staff can update queue entries" on public.queue_entries;
create policy "Staff can update queue entries" on public.queue_entries
for update to authenticated
using (public.has_shop_role(shop_id, array['owner','manager','barber']::public.shop_role[]))
with check (public.has_shop_role(shop_id, array['owner','manager','barber']::public.shop_role[]));
