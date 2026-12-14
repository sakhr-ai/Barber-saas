-- 1) Platform owner (admin) accounts and 2) hide customer emails/phones from shops.
-- Run once in the Supabase SQL Editor.
begin;

-- Platform admins. Only the server (service role) reads this table.
create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from public, anon, authenticated;

-- Shop owners can no longer create shops themselves; the admin creates them.
revoke execute on function public.create_shop_for_current_user(text, text) from public, anon, authenticated;

-- Shops can see customer names and stamps, but never email or phone.
-- (The server can still read them with the service role to send verification codes.)
revoke select, insert, update on public.customers from authenticated;
grant select (id, shop_id, auth_user_id, full_name, marketing_consent, marketing_consent_at, created_at, updated_at)
  on public.customers to authenticated;
grant insert (shop_id, full_name) on public.customers to authenticated;
grant update (full_name) on public.customers to authenticated;

commit;
