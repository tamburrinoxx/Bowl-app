-- Security fixes and new settings (2026-12-03). Run once in Supabase -> SQL Editor.
-- Safe to run again.

-- 1. Private profile details. Anyone could read every account's email and
--    phone through the public API. Keep names, Bowl IDs, home center, role and
--    handedness readable (rosters and lookups use them); hide email, phone and
--    USBC number from everyone except through server-side functions.
revoke select on public.profiles from anon, authenticated;
grant select (id, full_name, home_center, role, created_at, updated_at, bowl_id, handedness)
  on public.profiles to anon, authenticated;

-- 2. No promoting yourself to admin. People pick bowler or host (director)
--    for themselves; admin can only be set here, by the owner.
drop policy if exists profiles_self_update on public.profiles;
create policy profiles_self_update on public.profiles
  for update
  using (auth.uid() = id)
  with check (auth.uid() = id and role in ('bowler', 'host'));
drop policy if exists profiles_self_insert on public.profiles;
create policy profiles_self_insert on public.profiles
  for insert
  with check (auth.uid() = id and role in ('bowler', 'host'));

-- 3. Oil pattern sheets: only the host who uploaded a file can replace it
--    (any signed-in user could before). Files live under <user id>/...
drop policy if exists oil_patterns_host_update on storage.objects;
create policy oil_patterns_host_update on storage.objects
  for update to authenticated
  using (bucket_id = 'oil-patterns' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists oil_patterns_host_upload on storage.objects;
create policy oil_patterns_host_upload on storage.objects
  for insert to authenticated
  with check (bucket_id = 'oil-patterns' and (storage.foldername(name))[1] = auth.uid()::text);

-- 4. Payout rules per side pot, chosen when the pot is added and editable:
--    places_paid  - eliminators: 1 = winner takes all, 2 = top two, ...
--    leftover_to  - high game: dollars that don't split evenly across the
--                   games go to the earliest games, or are kept aside.
alter table public.side_pots
  add column if not exists places_paid integer not null default 1;
alter table public.side_pots
  add column if not exists leftover_to text not null default 'early_games';
alter table public.side_pots drop constraint if exists side_pots_leftover_to_check;
alter table public.side_pots
  add constraint side_pots_leftover_to_check check (leftover_to in ('early_games', 'kept'));
alter table public.side_pots drop constraint if exists side_pots_places_paid_check;
alter table public.side_pots
  add constraint side_pots_places_paid_check check (places_paid between 1 and 20);

-- 5. Record when a team confirmed its averages. The signup form won't submit
--    without the box ticked, so every signup saved from now on is stamped.
alter table public.team_signups
  add column if not exists averages_attested_at timestamptz;
create or replace function public.stamp_signup_attested()
returns trigger language plpgsql as $$
begin
  new.averages_attested_at := coalesce(new.averages_attested_at, now());
  return new;
end;
$$;
drop trigger if exists trg_signup_attested on public.team_signups;
create trigger trg_signup_attested
  before insert on public.team_signups
  for each row execute function public.stamp_signup_attested();

-- 6. Short links: pinfallbowling.com/<slug> goes to a tournament's signup page.
alter table public.tournaments add column if not exists slug text;
alter table public.tournaments drop constraint if exists tournaments_slug_format;
alter table public.tournaments
  add constraint tournaments_slug_format check (slug is null or slug ~ '^[a-z0-9][a-z0-9-]{1,40}$');
create unique index if not exists tournaments_slug_key on public.tournaments (slug) where slug is not null;
