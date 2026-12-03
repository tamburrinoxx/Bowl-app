-- Tournament flyer: the host uploads an image or PDF; bowlers see it on the
-- signup page. Run once in Supabase -> SQL Editor. Safe to run again.

alter table public.tournaments
  add column if not exists flyer_url text;

-- Storage area for flyers: anyone can view; only images/PDFs up to 10 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'flyers', 'flyers', true, 10485760,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf']
)
on conflict (id) do nothing;

-- Files live under <host user id>/..., and only that host can add, replace
-- or delete them.
drop policy if exists flyers_public_read on storage.objects;
create policy flyers_public_read on storage.objects
  for select to public
  using (bucket_id = 'flyers');

drop policy if exists flyers_owner_insert on storage.objects;
create policy flyers_owner_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'flyers' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists flyers_owner_update on storage.objects;
create policy flyers_owner_update on storage.objects
  for update to authenticated
  using (bucket_id = 'flyers' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists flyers_owner_delete on storage.objects;
create policy flyers_owner_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'flyers' and (storage.foldername(name))[1] = auth.uid()::text);
