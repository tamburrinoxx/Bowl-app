-- Side action sign-up by QR code.
--
-- Bowlers scan a QR code, pick their own name, tick the side pots they want,
-- and bring the money to the desk. Their picks land as unpaid side pot
-- entries that the host marks paid when the cash comes in.
--
-- Public visitors never write to the tables directly: everything goes through
-- the functions below (security definer), which only allow
--   * tournaments where the host has switched side action sign-up on,
--   * a real team and bowler in that tournament,
--   * pots that belong to that tournament,
--   * unpaid entries (anything the host has marked paid is locked).
-- Run once in Supabase -> SQL Editor. Safe to run again.

alter table public.tournaments
  add column if not exists side_action_open boolean not null default false;

-- Everything the sign-up page needs to show: the pots, squads, teams and
-- bowler names (names are already public on the roster page).
create or replace function public.side_action_form(p_tournament uuid)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object(
    'tournament', (
      select json_build_object('id', t.id, 'name', t.name, 'open', t.side_action_open)
      from tournaments t
      where t.id = p_tournament
    ),
    'pots', coalesce((
      select json_agg(json_build_object(
        'id', p.id,
        'name', p.name,
        'pot_type', p.pot_type,
        'buy_in', p.buy_in,
        'scoring', p.scoring,
        'participant', coalesce(p.participant, 'bowler'),
        'allow_multiple', coalesce(p.allow_multiple, false)
      ) order by p.sort_order, p.created_at)
      from side_pots p
      where p.tournament_id = p_tournament
    ), '[]'::json),
    'squads', coalesce((
      select json_agg(json_build_object('id', s.id, 'label', s.label) order by s.starts_at nulls last)
      from squads s
      where s.tournament_id = p_tournament
    ), '[]'::json),
    'teams', coalesce((
      select json_agg(json_build_object(
        'id', e.id,
        'name', e.entry_name,
        'squad_id', e.squad_id,
        'bowlers', coalesce((
          select json_agg(json_build_object('slot', b.position, 'name', b.name) order by b.position)
          from entry_bowlers b
          where b.entry_id = e.id
        ), '[]'::json)
      ) order by e.entry_name)
      from entries e
      where e.tournament_id = p_tournament
    ), '[]'::json)
  );
$$;

-- One bowler's current picks (their own pots plus their team's pots).
create or replace function public.side_action_mine(p_tournament uuid, p_entry uuid, p_slot int)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(json_agg(json_build_object(
    'pot_id', x.side_pot_id,
    'qty', x.quantity,
    'paid', coalesce(x.paid, false),
    'team', x.bowler_slot is null
  )), '[]'::json)
  from side_pot_entries x
  join side_pots p on p.id = x.side_pot_id and p.tournament_id = p_tournament
  join entries e on e.id = x.entry_id and e.tournament_id = p_tournament
  where x.entry_id = p_entry
    and (x.bowler_slot = p_slot or x.bowler_slot is null);
$$;

-- Save a bowler's picks. p_picks is a JSON array of {pot_id, qty}; qty 0
-- removes an unpaid pick. Paid entries are never changed here.
create or replace function public.submit_side_action(
  p_tournament uuid,
  p_entry uuid,
  p_slot int,
  p_picks jsonb
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_open boolean;
  v_pick jsonb;
  v_pot side_pots%rowtype;
  v_existing side_pot_entries%rowtype;
  v_slot int;
  v_qty int;
begin
  select side_action_open into v_open from tournaments where id = p_tournament;
  if not coalesce(v_open, false) then
    raise exception 'Side action sign-up is closed. See the desk.';
  end if;
  if not exists (select 1 from entries where id = p_entry and tournament_id = p_tournament) then
    raise exception 'Team not found.';
  end if;
  if not exists (select 1 from entry_bowlers where entry_id = p_entry and position = p_slot) then
    raise exception 'Bowler not found.';
  end if;

  for v_pick in select * from jsonb_array_elements(coalesce(p_picks, '[]'::jsonb)) loop
    select * into v_pot
    from side_pots
    where id = (v_pick->>'pot_id')::uuid and tournament_id = p_tournament;
    if not found then
      continue;
    end if;

    -- Team pots (Baker) belong to the whole team, not one bowler.
    v_slot := case when coalesce(v_pot.participant, 'bowler') = 'team' then null else p_slot end;
    v_qty := greatest(0, least(
      case when coalesce(v_pot.allow_multiple, false) then 20 else 1 end,
      coalesce((v_pick->>'qty')::int, 0)
    ));

    select * into v_existing
    from side_pot_entries
    where side_pot_id = v_pot.id
      and entry_id = p_entry
      and bowler_slot is not distinct from v_slot
    limit 1;

    if found then
      if coalesce(v_existing.paid, false) then
        continue; -- paid at the desk: locked
      end if;
      if v_qty = 0 then
        delete from side_pot_entries where id = v_existing.id;
      else
        update side_pot_entries set quantity = v_qty where id = v_existing.id;
      end if;
    elsif v_qty > 0 then
      insert into side_pot_entries (side_pot_id, entry_id, bowler_slot, quantity, paid)
      values (v_pot.id, p_entry, v_slot, v_qty, false);
    end if;
  end loop;

  return public.side_action_mine(p_tournament, p_entry, p_slot);
end;
$$;

grant execute on function public.side_action_form(uuid) to anon, authenticated;
grant execute on function public.side_action_mine(uuid, uuid, int) to anon, authenticated;
grant execute on function public.submit_side_action(uuid, uuid, int, jsonb) to anon, authenticated;
