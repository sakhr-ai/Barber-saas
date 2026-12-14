-- Link each shop barber profile to its optional Supabase Auth account.
begin;

alter table public.barbers
  add column if not exists user_id uuid references auth.users(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'barbers_shop_user_unique'
      and conrelid = 'public.barbers'::regclass
  ) then
    alter table public.barbers
      add constraint barbers_shop_user_unique unique (shop_id, user_id);
  end if;
end;
$$;

commit;
