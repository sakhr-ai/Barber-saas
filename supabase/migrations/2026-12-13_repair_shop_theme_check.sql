-- Repair shop theme constraints on databases that still have the older preset-only check.
begin;

alter table public.shops
  add column if not exists theme text not null default 'graphite';

alter table public.shops drop constraint if exists shops_theme_check;
alter table public.shops add constraint shops_theme_check check (
  theme in ('graphite', 'green', 'blue', 'purple', 'burgundy', 'pink', 'yellow', 'sky', 'sand')
  or theme ~ '^#[0-9a-fA-F]{6}$'
);
alter table public.shops alter column theme set default 'graphite';

notify pgrst, 'reload schema';
commit;
