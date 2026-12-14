-- Deleting barbers/customers from Settings, and a colour theme per shop.
-- Run once in the Supabase SQL Editor (needs PostgreSQL 15 or newer, which new Supabase projects use).
begin;

-- Shop colour theme.
alter table public.shops
  add column if not exists theme text not null default 'green';
alter table public.shops drop constraint if exists shops_theme_check;
alter table public.shops
  add constraint shops_theme_check check (theme in ('green', 'blue', 'yellow', 'pink', 'purple'));

-- Deleting a barber must only clear barber_id on past visits (it used to try to clear shop_id too, which fails).
alter table public.queue_entries drop constraint queue_entries_shop_id_barber_id_fkey;
alter table public.queue_entries
  add constraint queue_entries_shop_id_barber_id_fkey
  foreign key (shop_id, barber_id) references public.barbers(shop_id, id) on delete set null (barber_id);

-- Delete a customer together with their loyalty card and visits. Owners and managers only.
create or replace function public.delete_customer_for_current_user(target_customer uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_shop uuid;
begin
  select c.shop_id into target_shop from public.customers c where c.id = target_customer;
  if target_shop is null then raise exception 'NOT_FOUND'; end if;
  if not public.has_shop_role(target_shop, array['owner', 'manager']::public.shop_role[]) then
    raise exception 'FORBIDDEN';
  end if;

  delete from public.loyalty_cards lc where lc.shop_id = target_shop and lc.customer_id = target_customer;
  delete from public.queue_entries q where q.shop_id = target_shop and q.customer_id = target_customer;
  delete from public.customers c where c.shop_id = target_shop and c.id = target_customer;
end;
$$;

revoke all on function public.delete_customer_for_current_user(uuid) from public, anon;
grant execute on function public.delete_customer_for_current_user(uuid) to authenticated;

commit;
