alter table public.shops
  add column if not exists loyalty_stamp_goal integer not null default 10;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.shops'::regclass
      and conname = 'shops_loyalty_stamp_goal_check'
  ) then
    alter table public.shops
      add constraint shops_loyalty_stamp_goal_check
      check (loyalty_stamp_goal between 2 and 30);
  end if;
end;
$$;
