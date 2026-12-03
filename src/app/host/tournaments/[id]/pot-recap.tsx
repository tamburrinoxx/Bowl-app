"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatMoney } from "@/lib/payouts";
import {
  highGameWins,
  highSeriesWins,
  eliminatorPlaceWins,
  bracketWins,
  rollUp,
  type Buyer,
  type GameScore,
  type PotWin,
} from "@/lib/sidePots";

export default function PotRecap({
  tournamentId,
  gamesPerSquad,
  bakerGames,
  publicView = false,
}: {
  tournamentId: string;
  gamesPerSquad: number;
  bakerGames: number;
  /** Bowlers' view: eliminators count only once their final results are published. */
  publicView?: boolean;
}) {
  const supabase = createClient();
  const [wins, setWins] = useState<PotWin[]>([]);
  const [openPots, setOpenPots] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data: potData } = await supabase
      .from("side_pots")
      .select("id, name, pot_type, buy_in, scoring, payout_ratio, bracket_size, participant, places_paid, leftover_to, published_game")
      .eq("tournament_id", tournamentId)
      .order("sort_order");

    const pots = (potData as PotRow[]) ?? [];
    if (!pots.length) {
      setLoading(false);
      return;
    }

    const { data: buyData } = await supabase
      .from("side_pot_entries")
      .select("side_pot_id, entry_id, bowler_slot, quantity")
      .in("side_pot_id", pots.map((p) => p.id));
    const buys = (buyData as BuyRow[]) ?? [];

    const { data: entryData } = await supabase
      .from("entries")
      .select("id, entry_name, locked_handicap")
      .eq("tournament_id", tournamentId);
    const entries = (entryData as EntryRow[]) ?? [];
    const ids = entries.length ? entries.map((e) => e.id) : ["none"];

    const [{ data: bowlerData }, { data: gameData }, { data: bakerData }, { data: matchData }, { data: cutData }] =
      await Promise.all([
        supabase.from("entry_bowlers").select("entry_id, position, name, handicap").in("entry_id", ids),
        supabase.from("games").select("entry_id, bowler_slot, game_number, scratch_score").in("entry_id", ids),
        supabase.from("baker_games").select("entry_id, game_number, score").in("entry_id", ids),
        supabase
          .from("tournament_matches")
          .select("side_pot_id, bracket_group, round_number, entry_a, entry_b, winner_entry_id, status, slot_a, slot_b, winner_slot")
          .eq("tournament_id", tournamentId)
          .not("side_pot_id", "is", null),
        supabase
          .from("eliminator_cuts")
          .select("side_pot_id, entry_id, bowler_slot, cut_after_game")
          .in("side_pot_id", pots.filter((p) => p.pot_type === "eliminator").map((p) => p.id).concat("00000000-0000-0000-0000-000000000000")),
      ]);
    const cutRows = (cutData as { side_pot_id: string; entry_id: string; bowler_slot: number | null; cut_after_game: number }[]) ?? [];

    // Same identities the pot tables and brackets use: a bowler is
    // "entry:slot" with their own handicap; a team pot plays the Baker games
    // as "T:entry" with a third of the team handicap.
    const names: Record<string, string> = {};
    const hdcp: Record<string, number> = {};
    for (const e of entries) {
      names[`T:${e.id}`] = e.entry_name;
      hdcp[`T:${e.id}`] = Math.round(Number(e.locked_handicap ?? 0) / 3);
    }
    for (const b of (bowlerData as BowlerRow[]) ?? []) {
      const k = `${b.entry_id}:${b.position}`;
      names[k] = b.name ?? `Bowler ${b.position}`;
      hdcp[k] = Number(b.handicap ?? 0);
    }
    const teamName = (entryId: string) => names[`T:${entryId}`] ?? "-";

    const scores: GameScore[] = [
      ...((gameData as GameRow[]) ?? []).map((g) => ({
        entry_id: `${g.entry_id}:${g.bowler_slot ?? 1}`,
        game_number: g.game_number,
        scratch_score: g.scratch_score,
      })),
      ...((bakerData as { entry_id: string; game_number: number; score: number }[]) ?? []).map((g) => ({
        entry_id: `T:${g.entry_id}`,
        game_number: g.game_number,
        scratch_score: g.score,
      })),
    ];

    const allWins: PotWin[] = [];
    const stillOpen: string[] = [];

    for (const pot of pots) {
      const buyers: Buyer[] = buys
        .filter((b) => b.side_pot_id === pot.id)
        .map((b) => {
          const key = pot.participant === "team" ? `T:${b.entry_id}` : `${b.entry_id}:${b.bowler_slot ?? 1}`;
          return {
            entryId: key,
            name: names[key] ?? teamName(b.entry_id),
            handicap: hdcp[key] ?? 0,
            quantity: b.quantity,
          };
        });

      if (!buyers.length) continue;
      const hc = pot.scoring === "handicap";
      const fee = Number(pot.buy_in);
      // Team pots are played on the Baker games, bowler pots on the individual games.
      const games = pot.participant === "team" ? Math.max(1, bakerGames) : gamesPerSquad;
      let potWins: PotWin[] = [];

      if (pot.pot_type === "high_game") {
        potWins = highGameWins(buyers, scores, fee, games, hc, pot.leftover_to === "kept" ? "kept" : "early_games");
      } else if (pot.pot_type === "high_series") {
        potWins = highSeriesWins(buyers, scores, fee, pot.payout_ratio, hc);
      } else if (pot.pot_type === "eliminator" && publicView && Number(pot.published_game ?? 0) < games) {
        potWins = [];
      } else if (pot.pot_type === "eliminator") {
        // Paid from the cuts actually made, to the number of places chosen for this pot.
        const cuts = new Map(
          cutRows
            .filter((c) => c.side_pot_id === pot.id)
            .map((c) => [
              pot.participant === "team" ? `T:${c.entry_id}` : `${c.entry_id}:${c.bowler_slot ?? 1}`,
              c.cut_after_game,
            ]),
        );
        potWins = eliminatorPlaceWins(buyers, scores, cuts, fee, games, hc, Number(pot.payout_ratio) || 6);
      } else if (pot.pot_type === "brackets") {
        // Matches store the team and the bowler's seat separately; join them
        // into the same "entry:seat" id the names are keyed by.
        const seat = (id: string | null, slot: number | null) => (id ? `${id}:${slot ?? 1}` : null);
        const mine = ((matchData ?? []) as MatchRow[])
          .filter((m) => m.side_pot_id === pot.id)
          .map((m) => ({
            ...m,
            entry_a: seat(m.entry_a, m.slot_a),
            entry_b: seat(m.entry_b, m.slot_b),
            winner_entry_id: seat(m.winner_entry_id, m.winner_slot),
          }));
        potWins = bracketWins(mine, names, fee, pot.bracket_size || 8);
      }

      if (!potWins.length) stillOpen.push(pot.name);
      allWins.push(...potWins);
    }

    setWins(allWins);
    setOpenPots(stillOpen);
    setLoading(false);
  }, [supabase, tournamentId, gamesPerSquad, bakerGames]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return <p className="text-ink-soft text-sm">Working out the pots...</p>;
  }

  const rows = rollUp(wins);
  const owed = rows.reduce((s, r) => s + r.amount, 0);

  if (!rows.length) {
    return (
      <p className="text-ink-soft rounded-2xl bg-white/5 p-5 text-sm">
        {openPots.length
          ? "Nothing decided yet. Those pots still need scores."
          : "No side pots on this tournament."}
      </p>
    );
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <p className="text-ink-soft text-xs font-medium uppercase tracking-wide">
          {rows.length} to pay
        </p>
        <p className="font-score text-money text-lg">{formatMoney(owed)} total</p>
      </div>

      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.entryId} className="rounded-2xl bg-white/5 px-4 py-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-ink font-medium">{r.name}</span>
              <span className="font-score text-money text-lg">
                {formatMoney(r.amount)}
              </span>
            </div>
            <p className="text-ink-soft mt-1 text-xs">{r.lines.join(" and ")}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

interface PotRow {
  id: string;
  name: string;
  pot_type: string;
  buy_in: number;
  scoring: string;
  payout_ratio: number;
  bracket_size: number;
  participant: string | null;
  places_paid: number | null;
  leftover_to: string | null;
  published_game: number | null;
}

interface BuyRow {
  side_pot_id: string;
  entry_id: string;
  bowler_slot: number | null;
  quantity: number;
}

interface BowlerRow {
  entry_id: string;
  position: number;
  name: string | null;
  handicap: number | null;
}

interface GameRow {
  entry_id: string;
  bowler_slot: number | null;
  game_number: number;
  scratch_score: number;
}

interface EntryRow {
  id: string;
  entry_name: string;
  locked_handicap: number | null;
}

interface MatchRow {
  side_pot_id: string;
  bracket_group: number | null;
  round_number: number;
  entry_a: string | null;
  entry_b: string | null;
  winner_entry_id: string | null;
  status: string;
  slot_a: number | null;
  slot_b: number | null;
  winner_slot: number | null;
}
