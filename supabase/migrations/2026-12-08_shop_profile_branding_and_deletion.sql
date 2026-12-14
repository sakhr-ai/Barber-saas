begin;

alter table public.shops add column if not exists loyalty_logo_path text;
alter table public.shops add column if not exists loyalty_icon text not null default 'scissors';

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.shops'::regclass and conname = 'shops_loyalty_icon_check') then
    alter table public.shops add constraint shops_loyalty_icon_check
      check (loyalty_icon in ('scissors', 'sparkles', 'star', 'crown'));
  end if;
end;
$$;

create or replace function public.delete_shop_for_current_user(target_shop uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.has_shop_role(target_shop, array['owner']::public.shop_role[]) then
    raise exception 'Only a shop owner can delete this shop';
  end if;
  delete from public.loyalty_events where shop_id = target_shop;
  delete from public.loyalty_cards where shop_id = target_shop;
  delete from public.queue_entries where shop_id = target_shop;
  delete from public.customers where shop_id = target_shop;
  delete from public.barbers where shop_id = target_shop;
  delete from public.shop_members where shop_id = target_shop;
  delete from public.shops where id = target_shop;
end;
$$;

revoke all on function public.delete_shop_for_current_user(uuid) from public;
grant execute on function public.delete_shop_for_current_user(uuid) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('shop-logos', 'shop-logos', true, 1048576, array['image/png', 'image/jpeg', 'image/webp']),
  ('user-avatars', 'user-avatars', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can view shop logos" on storage.objects;
create policy "Public can view shop logos" on storage.objects for select to public using (bucket_id = 'shop-logos');
drop policy if exists "Owners can upload shop logos" on storage.objects;
create policy "Owners can upload shop logos" on storage.objects for insert to authenticated with check (
  bucket_id = 'shop-logos' and exists (select 1 from public.shop_members sm where sm.shop_id::text = (storage.foldername(name))[1] and sm.user_id = (select auth.uid()) and sm.role = 'owner')
);
drop policy if exists "Owners can update shop logos" on storage.objects;
create policy "Owners can update shop logos" on storage.objects for update to authenticated using (
  bucket_id = 'shop-logos' and exists (select 1 from public.shop_members sm where sm.shop_id::text = (storage.foldername(name))[1] and sm.user_id = (select auth.uid()) and sm.role = 'owner')
) with check (
  bucket_id = 'shop-logos' and exists (select 1 from public.shop_members sm where sm.shop_id::text = (storage.foldername(name))[1] and sm.user_id = (select auth.uid()) and sm.role = 'owner')
);
drop policy if exists "Owners can delete shop logos" on storage.objects;
create policy "Owners can delete shop logos" on storage.objects for delete to authenticated using (
  bucket_id = 'shop-logos' and exists (select 1 from public.shop_members sm where sm.shop_id::text = (storage.foldername(name))[1] and sm.user_id = (select auth.uid()) and sm.role = 'owner')
);

drop policy if exists "Public can view user avatars" on storage.objects;
create policy "Public can view user avatars" on storage.objects for select to public using (bucket_id = 'user-avatars');
drop policy if exists "Users can upload their avatar" on storage.objects;
create policy "Users can upload their avatar" on storage.objects for insert to authenticated with check (bucket_id = 'user-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "Users can delete their avatar" on storage.objects;
create policy "Users can delete their avatar" on storage.objects for delete to authenticated using (bucket_id = 'user-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;
