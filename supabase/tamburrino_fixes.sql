-- Fixes found in the Tamburrino Classic mock run (2026-11-28).
-- Run once in Supabase -> SQL Editor.

-- 1. Eliminator cuts: eliminators are per bowler, but the old rule allowed
--    only one cut per TEAM per pot, so cutting two teammates after the same
--    game failed. Make it one cut per bowler (team Baker pots, which have no
--    bowler, still get one cut per team).
alter table public.eliminator_cuts
  drop constraint if exists eliminator_cuts_side_pot_id_entry_id_key;
alter table public.eliminator_cuts
  add constraint eliminator_cuts_pot_entry_slot_key
  unique nulls not distinct (side_pot_id, entry_id, bowler_slot);

-- 2. Standings: the team handicap was added once in total instead of once
--    per game bowled, and "games played" counted every bowler's game (a trio
--    showed 9 after 3 games). Now:
--      games_played   = team games bowled (distinct game numbers)
--      handicap_total = scratch + Baker
--                       + team handicap x team games bowled
--                       + (team handicap / 3, rounded) x Baker games bowled
--    which matches how the Team Scores sheet already adds it up.
create or replace view public.standings as
with team_games as (
  select g.entry_id,
         count(distinct g.game_number) as games,
         sum(g.scratch_score) as scratch
  from games g
  group by g.entry_id
),
baker as (
  select b.entry_id,
         count(b.score) as games,
         sum(b.score) as total
  from baker_games b
  where b.score is not null
  group by b.entry_id
)
select
  e.id as entry_id,
  e.tournament_id,
  e.entry_name,
  e.locked_handicap,
  e.verification_status,
  sq.label as squad_label,
  coalesce(tg.games, 0) as games_played,
  coalesce(tg.scratch, 0::bigint) as scratch_total,
  coalesce(bk.total, 0::bigint) as baker_total,
  (coalesce(tg.scratch, 0::bigint) + coalesce(bk.total, 0::bigint))::numeric
    + coalesce(e.locked_handicap, 0::numeric) * coalesce(tg.games, 0)
    + round(coalesce(e.locked_handicap, 0::numeric) / 3) * coalesce(bk.games, 0)
    as handicap_total
from entries e
left join team_games tg on tg.entry_id = e.id
left join baker bk on bk.entry_id = e.id
left join squads sq on sq.id = e.squad_id;
