begin;

grant usage on schema public to authenticated;
grant select, update on public.shops to authenticated;

alter table public.shops enable row level security;
drop policy if exists "Owners can update their shops" on public.shops;
create policy "Owners can update their shops" on public.shops
for update to authenticated
using (public.has_shop_role(id, array['owner']::public.shop_role[]))
with check (public.has_shop_role(id, array['owner']::public.shop_role[]));

commit;
