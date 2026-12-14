-- First-login setup for new shop owners: language choice + "setup finished" flag.
-- Run once in the Supabase SQL Editor (after 2026-12-11_delete_people_and_theme.sql).
begin;

alter table public.shops add column if not exists language text not null default 'en';
alter table public.shops drop constraint if exists shops_language_check;
alter table public.shops add constraint shops_language_check check (language in ('en', 'de', 'ar'));

-- Shops that already exist count as set up; shops created from now on start with the setup flow.
alter table public.shops add column if not exists setup_completed boolean not null default true;
alter table public.shops alter column setup_completed set default false;

commit;
