"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { buildGroups, bracketPayout } from "@/lib/bracketPots";
import { generateBracket, type SeededEntry } from "@/lib/brackets";
import { formatMoney } from "@/lib/payouts";
import { BracketTree } from "@/components/bracket-tree";
import { squadPill } from "@/lib/squadColors";

interface Pot {
  id: string;
  name: string;
  buy_in: number;
  bracket_size: number;
  scoring: string;
  game_numbers: number[];
}

interface Match {
  id: string;
  side_pot_id: string | null;
  bracket_group: number | null;
  round_number: number;
  match_number: number;
  entry_a: string | null;
  entry_b: string | null;
  seed_a: number | null;
  seed_b: number | null;
  score_a: number | null;
  score_b: number | null;
  winner_entry_id: string | null;
  status: string;
}

export default function BracketsRunner({
  tournamentId,
  gamesPerSquad,
}: {
  tournamentId: string;
  gamesPerSquad: number;
}) {
  const supabase = createClient();

  const [pots, setPots] = useState<Pot[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [buys, setBuys] = useState<Record<string, { entryId: string; quantity: number }[]>>({});
  const [active, setActive] = useState<string | null>(null);
  const [squads, setSquads] = useState<{ id: string; label: string }[]>([]);
  const [squadId, setSquadId] = useState<string>("all");
  const [squadOf, setSquadOf] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);
  const [scores, setScores] = useState<Record<string, { a: string; b: string }>>({});
  const [handicaps, setHandicaps] = useState<Record<string, number>>({});
  const [gameScores, setGameScores] = useState<
    { entry_id: string; game_number: number; scratch_score: number }[]
  >([]);
  const [picks, setPicks] = useState<number[]>([]);

  const load = useCallback(async () => {
    const { data: potData } = await supabase
      .from("side_pots")
      .select("id, name, buy_in, bracket_size, scoring, game_numbers")
      .eq("tournament_id", tournamentId)
      .eq("pot_type", "brackets")
      .order("sort_order");

    const potList = (potData as Pot[]) ?? [];
    setPots(potList);
    if (potList.length && !active) setActive(potList[0].id);
    if (!potList.length) return;

    const { data: buyData } = await supabase
      .from("side_pot_entries")
      .select("side_pot_id, entry_id, bowler_slot, quantity")
      .in("side_pot_id", potList.map((p) => p.id));

    const grouped: Record<string, { entryId: string; quantity: number }[]> = {};
    for (const b of (buyData as { side_pot_id: string; entry_id: string; bowler_slot: number | null; quantity: number }[]) ?? []) {
      (grouped[b.side_pot_id] ??= []).push({ entryId: `${b.entry_id}:${b.bowler_slot ?? 1}`, quantity: b.quantity });
    }
    setBuys(grouped);

    const { data: entryData } = await supabase
      .from("entries")
      .select("id, entry_name, squad_id")
      .eq("tournament_id", tournamentId);

    const entryRows = (entryData as { id: string; entry_name: string; squad_id: string | null }[]) ?? [];
    const entryIds = entryRows.map((e) => e.id);
    const teamOf: Record<string, string> = {};
    for (const e of entryRows) teamOf[e.id] = e.entry_name;
    const sq: Record<string, string | null> = {};
    for (const e of entryRows) sq[e.id] = e.squad_id;
    setSquadOf(sq);
    const { data: sqData } = await supabase
      .from("squads")
      .select("id,label,starts_at")
      .eq("tournament_id", tournamentId)
      .order("starts_at", { nullsFirst: false });
    setSquads((sqData ?? []) as { id: string; label: string }[]);

    const { data: eb } = await supabase
      .from("entry_bowlers")
      .select("entry_id, position, name, handicap")
      .in("entry_id", entryIds);

    const map: Record<string, string> = {};
    const hdcp: Record<string, number> = {};
    for (const b of (eb as {
      entry_id: string;
      position: number;
      name: string | null;
      handicap: number | null;
    }[]) ?? []) {
      const key = `${b.entry_id}:${b.position}`;
      const team = (teamOf[b.entry_id] ?? "").replace(/^MOCK /, "");
      map[key] = b.name ?? `Bowler ${b.position}`;
      hdcp[key] = Number(b.handicap ?? 0);
    }
    setNames(map);
    setHandicaps(hdcp);

    const { data: gs } = await supabase
      .from("games")
      .select("entry_id, bowler_slot, game_number, scratch_score")
      .in("entry_id", entryIds);
    setGameScores(
      ((gs as {
        entry_id: string;
        bowler_slot: number | null;
        game_number: number;
        scratch_score: number;
      }[]) ?? []).map((g) => ({
        entry_id: `${g.entry_id}:${g.bowler_slot ?? 1}`,
        game_number: g.game_number,
        scratch_score: g.scratch_score,
      })),
    );
    const { data: matchData } = await supabase
      .from("tournament_matches")
      .select("*")
      .eq("tournament_id", tournamentId)
      .not("side_pot_id", "is", null)
      .order("bracket_group")
      .order("round_number")
      .order("match_number");

    setMatches((((matchData as (Match & { slot_a: number | null; slot_b: number | null; winner_slot: number | null })[]) ?? []).map((m) => ({ ...m, entry_a: m.entry_a ? `${m.entry_a}:${m.slot_a ?? 1}` : null, entry_b: m.entry_b ? `${m.entry_b}:${m.slot_b ?? 1}` : null, winner_entry_id: m.winner_entry_id ? `${m.winner_entry_id}:${m.winner_slot ?? 1}` : null }))));
  }, [supabase, tournamentId, active]);

  useEffect(() => {
    load();
  }, [load]);

  async function clearBrackets(pot: Pot) {
    if (!window.confirm(`Delete all brackets for ${pot.name}?`)) return;
    setBusy(true);
    setMessage(null);
    setIsError(false);
    const { error } = await supabase
      .from("tournament_matches")
      .delete()
      .eq("tournament_id", tournamentId)
      .eq("side_pot_id", pot.id);
    setBusy(false);
    if (error) {
      setIsError(true);
      setMessage(error.message);
      return;
    }
    await load();
    setMessage(`Cleared ${pot.name} — generate again when ready.`);
  }

  async function generate(pot: Pot) {
    setBusy(true);
    setMessage(null);
    setIsError(false);

    const potBuys = (buys[pot.id] ?? []).filter((b) => squadId === "all" || squadOf[b.entryId.split(":")[0]] === squadId);
    const plan = buildGroups(potBuys, pot.bracket_size || 8);

    if (!plan.groups.length) {
      setBusy(false);
      setIsError(true);
      setMessage(
        `Not enough to fill a bracket — ${plan.leftover} slots bought, need ${pot.bracket_size || 8} different bowlers.`,
      );
      return;
    }

    const base = Math.max(0, ...matches.filter((m) => m.side_pot_id === pot.id).map((m) => m.bracket_group ?? 0));
    for (let g = 0; g < plan.groups.length; g++) {
      const seeded: SeededEntry[] = plan.groups[g].map((entryId, i) => ({
        entry_id: entryId,
        entry_name: names[entryId] ?? "—",
        seed: i + 1,
      }));

      const generated = generateBracket(seeded);

      const { data: inserted, error } = await supabase
        .from("tournament_matches")
        .insert(
          generated.map((m) => ({
            tournament_id: tournamentId,
            side_pot_id: pot.id,
            bracket_group: base + g + 1,
            round_number: m.round_number,
            match_number: m.match_number,
            entry_a: m.entry_a ? m.entry_a.split(":")[0] : null,
            slot_a: m.entry_a ? Number(m.entry_a.split(":")[1]) : null,
            entry_b: m.entry_b ? m.entry_b.split(":")[0] : null,
            slot_b: m.entry_b ? Number(m.entry_b.split(":")[1]) : null,
            seed_a: m.seed_a,
            seed_b: m.seed_b,
            winner_entry_id: m.winner_entry_id ? m.winner_entry_id.split(":")[0] : null,
            winner_slot: m.winner_entry_id ? Number(m.winner_entry_id.split(":")[1]) : null,
            status: m.status,
          })),
        )
        .select("id, round_number, match_number");

      if (error || !inserted) {
        setBusy(false);
        setIsError(true);
        setMessage(error?.message ?? "Could not create brackets.");
        return;
      }

      const idFor = new Map(
        (inserted as { id: string; round_number: number; match_number: number }[]).map(
          (r) => [`${r.round_number}-${r.match_number}`, r.id],
        ),
      );
      const keyToPos = new Map(
        generated.map((m) => [m.key, `${m.round_number}-${m.match_number}`]),
      );

      for (const m of generated) {
        if (!m.next_key) continue;
        const selfId = idFor.get(`${m.round_number}-${m.match_number}`);
        const nextId = idFor.get(keyToPos.get(m.next_key) ?? "");
        if (!selfId || !nextId) continue;
        await supabase
          .from("tournament_matches")
          .update({ next_match_id: nextId, next_slot: m.next_slot })
          .eq("id", selfId);
      }
    }

    setBusy(false);
    setMessage(
      `${plan.groups.length} brackets created.${plan.leftover ? ` ${plan.leftover} slots couldn't be seated — refund those.` : ""}`,
    );
    await load();
  }

  function scoreFor(entryId: string, gameNumber: number, useHandicap: boolean) {
    const g = gameScores.find(
      (x) => x.entry_id === entryId && x.game_number === gameNumber,
    );
    if (!g) return null;
    return g.scratch_score + (useHandicap ? (handicaps[entryId] ?? 0) : 0);
  }

  async function savePicks(pot: Pot, next: number[]) {
    setPicks(next);
    await supabase.from("side_pots").update({ game_numbers: next }).eq("id", pot.id);
  }

  /**
   * Resolve the bracket from scores already on the tournament grid. Runs round
   * by round because round 2's pairings don't exist until round 1 is decided
   * and the database trigger has advanced the winners.
   */
  async function pullScores(pot: Pot, roundCount: number) {
    const chosen = picks.length ? picks : pot.game_numbers;
    if (chosen.length < roundCount) {
      setIsError(true);
      setMessage(`Pick a game for all ${roundCount} rounds first.`);
      return;
    }

    setBusy(true);
    setMessage(null);
    setIsError(false);

    const useHandicap = pot.scoring === "handicap";
    let resolved = 0;
    let missing = 0;

    for (let r = 1; r <= roundCount; r++) {
      const { data: fresh } = await supabase
        .from("tournament_matches")
        .select("*")
        .eq("tournament_id", tournamentId)
        .eq("side_pot_id", pot.id)
        .eq("round_number", r);

      const gameNumber = chosen[r - 1];

      for (const m of (fresh as (Match & { slot_a: number | null; slot_b: number | null })[]) ?? []) {
        if (m.status === "complete" || !m.entry_a || !m.entry_b) continue;
        const keyA = `${m.entry_a}:${m.slot_a ?? 1}`;
        const keyB = `${m.entry_b}:${m.slot_b ?? 1}`;
        const a = scoreFor(keyA, gameNumber, useHandicap);
        const b = scoreFor(keyB, gameNumber, useHandicap);
        if (a === null || b === null || a === b) {
          missing++;
          continue;
        }
        await supabase
          .from("tournament_matches")
          .update({
            score_a: a,
            score_b: b,
            winner_entry_id: a > b ? m.entry_a : m.entry_b,
            winner_slot: a > b ? (m.slot_a ?? 1) : (m.slot_b ?? 1),
            status: "complete",
          })
          .eq("id", m.id);
        resolved++;
      }
    }

    setBusy(false);
    setMessage(
      `${resolved} matches resolved.${missing ? ` ${missing} still need a score or a tiebreak.` : ""}`,
    );
    if (missing) setIsError(true);
    await load();
  }

  async function saveResult(m: Match) {
    const s = scores[m.id];
    if (!s || s.a === "" || s.b === "") return;
    const a = Number(s.a);
    const b = Number(s.b);
    if (a < 50 || a > 300 || b < 50 || b > 300) {
      setIsError(true);
      setMessage("Scores must be between 50 and 300 — check that entry.");
      return;
    }
    if (a === b) {
      setIsError(true);
      setMessage("Ties can't advance — roll off or adjust.");
      return;
    }

    setBusy(true);
    setIsError(false);
    const { error } = await supabase
      .from("tournament_matches")
      .update({
        score_a: a,
        score_b: b,
        winner_entry_id: (a > b ? m.entry_a : m.entry_b)!.split(":")[0],
        winner_slot: Number((a > b ? m.entry_a : m.entry_b)!.split(":")[1]),
        status: "complete",
      })
      .eq("id", m.id);
    setBusy(false);

    if (error) {
      setIsError(true);
      setMessage(error.message);
      return;
    }
    await load();
  }

  if (!pots.length) {
    return (
      <p className="text-ink-soft glass-panel text-sm">
        No bracket pot on this tournament. Add one under Side Action.
      </p>
    );
  }

  const pot = pots.find((p) => p.id === active) ?? pots[0];
  const mine = matches.filter((m) => m.side_pot_id === pot.id);
  const groups = [...new Set(mine.map((m) => m.bracket_group))].sort(
    (a, b) => (a ?? 0) - (b ?? 0),
  );
  const potBuys = (buys[pot.id] ?? []).filter((b) => squadId === "all" || squadOf[b.entryId.split(":")[0]] === squadId);
  const slots = potBuys.reduce((s, b) => s + b.quantity, 0);

  return (
    <div>
      {squads.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {squads.map((q, i) => (
            <button
              key={q.id}
              type="button"
              onClick={() => setSquadId(q.id)}
              style={squadPill(i, squadId === q.id)}
              className={`rounded-full px-3 py-1.5 text-sm ${
                squadId === q.id ? "bg-accent font-bold text-black" : "bg-white/10"
              }`}
            >
              {q.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSquadId("all")}
            className={`rounded-full px-3 py-1.5 text-sm ${
              squadId === "all" ? "bg-accent font-bold text-black" : "bg-white/10"
            }`}
          >
            All squads
          </button>
        </div>
      )}
      {pots.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {pots.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setActive(p.id)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold uppercase ${
                p.id === pot.id ? "bg-accent text-on-accent" : "bg-white/5 text-ink-soft hover:bg-white/8"
              }`}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}

      <div className="glass-panel mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-ink font-medium">{pot.name}</p>
          <p className="text-ink-soft text-xs">
            {slots} slots sold · {formatMoney(slots * Number(pot.buy_in))} ·{" "}
            {groups.length} bracket{groups.length === 1 ? "" : "s"} live
          </p>
        </div>
        {groups.length === 0 && (
          <button
            type="button"
            onClick={() => generate(pot)}
            disabled={busy}
            className="pill-button bg-flame text-on-flame px-6 py-2.5 hover:brightness-110 disabled:opacity-50"
          >
            {busy ? "Generating…" : "Generate brackets"}
          </button>
        )}
        {groups.length > 0 && (
          <button
            type="button"
            onClick={() => clearBrackets(pot)}
            disabled={busy}
            className="pill-button border border-white/20 px-6 py-2.5 text-sm hover:bg-white/5 disabled:opacity-50"
          >
            {busy ? "Working…" : "Clear & regenerate"}
          </button>
        )}
      </div>

      <BracketControls
        pot={pot}
        gamesPerSquad={gamesPerSquad}
        picks={picks.length ? picks : pot.game_numbers}
        onPick={(next) => savePicks(pot, next)}
        onPull={(rounds) => pullScores(pot, rounds)}
        plan={buildGroups(potBuys, pot.bracket_size || 8)}
        names={names}
        buyIn={Number(pot.buy_in)}
        hasBrackets={groups.length > 0}
        busy={busy}
      />

      {message && (
        <p className={`mb-4 text-sm ${isError ? "text-red-400" : "text-accent"}`}>{message}</p>
      )}

      <PayoutRecap
        matches={mine}
        groups={groups}
        names={names}
        buyIn={Number(pot.buy_in)}
        bracketSize={pot.bracket_size || 8}
      />

      <div className="space-y-6">
        {groups.map((g) => {
          const inGroup = mine.filter((m) => m.bracket_group === g);
          const rounds = [...new Set(inGroup.map((m) => m.round_number))].sort((a, b) => a - b);
          const lastRound = Math.max(...rounds);
          const finalMatch = inGroup.find((m) => m.round_number === lastRound);
          const champ = finalMatch?.winner_entry_id;
          // Runner-up is whoever lost the final — the other side of that match.
          const runnerUp =
            finalMatch && champ
              ? finalMatch.entry_a === champ
                ? finalMatch.entry_b
                : finalMatch.entry_a
              : null;
          const pay = bracketPayout(Number(pot.buy_in), pot.bracket_size || 8);

          return (
            <div key={g} className="glass-panel">
              <div className="mb-5 flex flex-wrap items-baseline justify-between gap-3">
                <p className="font-display text-ink text-lg">Bracket {g}</p>
                <p className="text-ink-soft font-score text-xs">
                  Winner {formatMoney(pay.winner)} · Runner-up {formatMoney(pay.runnerUp)}
                </p>
              </div>

              <BracketTree
                matches={inGroup}
                names={names}
                winnerPay={pay.winner}
                runnerUpPay={pay.runnerUp}
                renderScore={(m, side) => {
                  const done = m.status === "complete";
                  const ready = m.entry_a && m.entry_b;
                  const sc = scores[m.id] ?? { a: "", b: "" };
                  const val = side === "a" ? m.score_a : m.score_b;
                  if (done) {
                    return (
                      <span
                        className={`font-score text-xs ${m.winner_entry_id === (side === "a" ? m.entry_a : m.entry_b) ? "text-accent" : "text-ink-soft"}`}
                      >
                        {val}
                      </span>
                    );
                  }
                  if (!ready) return <span className="text-ink-soft text-xs">–</span>;
                  return (
                    <span className="flex items-center gap-1">
                      <input
                        type="number"
                        min={0}
                        max={300}
                        inputMode="numeric"
                        value={sc[side]}
                        onChange={(e) =>
                          setScores((p) => ({ ...p, [m.id]: { ...sc, [side]: e.target.value } }))
                        }
                        className="glass-input font-score w-11 px-1 py-0.5 text-center text-[13px] text-ink"
                      />
                      {side === "b" && (
                        <button
                          type="button"
                          onClick={() => saveResult(m as unknown as Match)}
                          disabled={busy || sc.a === "" || sc.b === ""}
                          className="bg-accent text-on-accent rounded px-1.5 py-0.5 text-[13px] font-semibold uppercase disabled:opacity-30"
                        >
                          ok
                        </button>
                      )}
                    </span>
                  );
                }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BracketControls({
  pot,
  gamesPerSquad,
  picks,
  onPick,
  onPull,
  plan,
  names,
  buyIn,
  hasBrackets,
  busy,
}: {
  pot: Pot;
  gamesPerSquad: number;
  picks: number[];
  onPick: (next: number[]) => void;
  onPull: (rounds: number) => void;
  plan: ReturnType<typeof buildGroups>;
  names: Record<string, string>;
  buyIn: number;
  hasBrackets: boolean;
  busy: boolean;
}) {
  const rounds = Math.round(Math.log2(pot.bracket_size || 8));
  const chosen = Array.from({ length: rounds }, (_, i) => picks[i] ?? 0);
  const complete = chosen.every((n) => n > 0);

  return (
    <div className="glass-panel mb-6">
      <p className="text-ink-soft mb-3 text-xs font-medium uppercase tracking-wide">
        Which game feeds each round
      </p>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        {chosen.map((val, i) => (
          <label key={i} className="block">
            <span className="text-ink-soft mb-1.5 block text-xs">
              {i + 1 === rounds ? "Final" : `Round ${i + 1}`}
            </span>
            <select
              value={val}
              onChange={(e) => {
                const next = [...chosen];
                next[i] = Number(e.target.value);
                onPick(next);
              }}
              className="glass-input px-4 py-2.5 text-ink"
            >
              <option value={0}>—</option>
              {Array.from({ length: gamesPerSquad }, (_, g) => g + 1).map((g) => (
                <option key={g} value={g}>
                  Game {g}
                </option>
              ))}
            </select>
          </label>
        ))}
        <span className="text-ink-soft pb-3 text-xs uppercase">{pot.scoring}</span>
        {hasBrackets && (
          <button
            type="button"
            disabled={busy || !complete}
            onClick={() => onPull(rounds)}
            className="pill-button bg-flame text-on-flame px-6 py-2.5 text-sm hover:brightness-110 disabled:opacity-40"
          >
            {busy ? "Pulling…" : "Pull scores"}
          </button>
        )}
      </div>

      {plan.refunds.length > 0 && (
        <div className="rounded-2xl bg-white/5 p-4">
          <p className="text-ink-soft mb-2 text-xs font-medium uppercase tracking-wide">
            Refunds owed
          </p>
          <div className="space-y-1">
            {plan.refunds.map((r) => (
              <div key={r.entryId} className="flex items-center justify-between text-sm">
                <span className="text-ink">
                  {names[r.entryId] ?? "—"}
                  <span className="text-ink-soft ml-2 text-xs">
                    bought {r.bought}, in {r.seated}
                  </span>
                </span>
                <span className="font-score text-red-400">${r.owed * buyIn}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Money recap across every bracket in the pot.
 *
 * A bowler in six brackets can't tally their own position from six trees, so
 * this rolls it up: what they've locked in, and what's still live.
 */
function PayoutRecap({
  matches,
  groups,
  names,
  buyIn,
  bracketSize,
}: {
  matches: Match[];
  groups: (number | null)[];
  names: Record<string, string>;
  buyIn: number;
  bracketSize: number;
}) {
  const pay = bracketPayout(buyIn, bracketSize);
  const tally = new Map<string, { won: number; alive: number; potential: number }>();

  const bump = (
    id: string,
    patch: Partial<{ won: number; alive: number; potential: number }>,
  ) => {
    const cur = tally.get(id) ?? { won: 0, alive: 0, potential: 0 };
    tally.set(id, {
      won: cur.won + (patch.won ?? 0),
      alive: cur.alive + (patch.alive ?? 0),
      potential: cur.potential + (patch.potential ?? 0),
    });
  };

  for (const g of groups) {
    const inGroup = matches.filter((m) => m.bracket_group === g);
    if (!inGroup.length) continue;
    const lastRound = Math.max(...inGroup.map((m) => m.round_number));
    const final = inGroup.find((m) => m.round_number === lastRound);

    if (final?.status === "complete" && final.winner_entry_id) {
      const loser = final.entry_a === final.winner_entry_id ? final.entry_b : final.entry_a;
      bump(final.winner_entry_id, { won: pay.winner });
      if (loser) bump(loser, { won: pay.runnerUp });
      continue;
    }

    const everyone = new Set<string>();
    for (const m of inGroup) {
      if (m.entry_a) everyone.add(m.entry_a);
      if (m.entry_b) everyone.add(m.entry_b);
    }
    for (const id of everyone) {
      const lost = inGroup.some(
        (m) =>
          m.status === "complete" &&
          (m.entry_a === id || m.entry_b === id) &&
          m.winner_entry_id !== id,
      );
      if (!lost) bump(id, { alive: 1, potential: pay.winner });
    }
  }

  const rows = [...tally.entries()]
    .map(([id, v]) => ({ id, ...v }))
    .filter((r) => r.won > 0 || r.alive > 0)
    .sort((a, b) => b.won - a.won || b.potential - a.potential);

  if (!rows.length) return null;

  const paidOut = rows.reduce((s, r) => s + r.won, 0);

  return (
    <div className="glass-panel mb-6">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <p className="font-display text-ink text-lg">Who&apos;s winning</p>
        <p className="font-score text-money text-xs">{formatMoney(paidOut)} decided</p>
      </div>

      <div className="space-y-1.5">
        {rows.map((r) => (
          <div
            key={r.id}
            className={`flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5 ${
              r.won > 0 ? "bg-accent/10" : "bg-white/[0.04]"
            }`}
          >
            <span className="min-w-0">
              <span className={`block truncate text-sm ${r.won > 0 ? "text-accent font-medium" : "text-ink"}`}>
                {names[r.id] ?? "—"}
              </span>
              {r.alive > 0 && (
                <span className="text-ink-soft text-[13px]">
                  still alive in {r.alive} bracket{r.alive === 1 ? "" : "s"}
                </span>
              )}
            </span>
            <span className="shrink-0 text-right">
              <span className={`font-score block text-base leading-none ${r.won > 0 ? "text-money" : "text-ink-soft"}`}>
                {r.won > 0 ? formatMoney(r.won) : "—"}
              </span>
              {r.potential > 0 && (
                <span className="text-ink-soft block text-[13px]">
                  up to {formatMoney(r.won + r.potential)}
                </span>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
