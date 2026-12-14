-- The shop colour now paints the sidebar only. Allow the preset names or any #rrggbb colour.
-- Run once in the Supabase SQL Editor (after 2026-12-12_shop_setup.sql).
begin;

alter table public.shops drop constraint if exists shops_theme_check;
alter table public.shops add constraint shops_theme_check check (
  theme in ('graphite', 'green', 'blue', 'purple', 'burgundy', 'pink', 'yellow', 'sky', 'sand')
  or theme ~ '^#[0-9a-fA-F]{6}$'
);
alter table public.shops alter column theme set default 'graphite';

commit;
