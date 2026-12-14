grant usage on schema public to authenticated;

grant select, update on public.shops to authenticated;
grant select, insert, update, delete on public.shop_members to authenticated;
grant select, insert, update, delete on public.barbers to authenticated;
grant select, insert, update on public.customers to authenticated;
grant select, insert, update on public.queue_entries to authenticated;
grant select on public.loyalty_cards to authenticated;
grant select on public.loyalty_events to authenticated;
