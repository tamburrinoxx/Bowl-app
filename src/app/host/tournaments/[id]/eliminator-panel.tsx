"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatMoney } from "@/lib/payouts";
import { ELIMINATOR_RATIO, eliminatorPlaces, eliminatorShares } from "@/lib/sidePots";
import { squadPill } from "@/lib/squadColors";

type Pot = { id: string; name: string; buy_in: number; scoring: string; participant: string | null; payout_ratio: number | null; published_game: number | null };
type Row = {
  entryId: string;
  name: string;
  scores: Record<number, number>;
  total: number;
  cutAfter: number | null;
};

export default function EliminatorPanel({
  tournamentId,
  gamesPerSquad,
  bakerGames,
  readOnly = false,
}: {
  tournamentId: string;
  gamesPerSquad: number;
  bakerGames: number;
  /** Bowlers' view: standings, cuts and prizes, without the host's controls. */
  readOnly?: boolean;
}) {
  const supabase = createClient();
  const [pot, setPot] = useState<Pot | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [buyerCount, setBuyerCount] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [elimGames, setElimGames] = useState(String(gamesPerSquad));
  const [cutCount, setCutCount] = useState("");
  const [sortGame, setSortGame] = useState<number | null>(null);

  const [pots, setPots] = useState<Pot[]>([]);
  const [potId, setPotId] = useState<string | null>(null);
  const [squads, setSquads] = useState<{ id: string; label: string }[]>([]);
  const [squadId, setSquadId] = useState<string>("all");

  const load = useCallback(async () => {
    const { data: potData } = await supabase
      .from("side_pots")
      .select("id, name, buy_in, scoring, participant, payout_ratio, published_game")
      .eq("tournament_id", tournamentId)
      .eq("pot_type", "eliminator")
      .order("sort_order");
    const list = (potData as Pot[]) ?? [];
    setPots(list);

    const { data: sqData } = await supabase
      .from("squads")
      .select("id,label,starts_at")
      .eq("tournament_id", tournamentId)
      .order("starts_at", { nullsFirst: false });
    setSquads((sqData ?? []) as { id: string; label: string }[]);
    const p = list.find((x) => x.id === potId) ?? list[0];
    setPot(p ?? null);
    if (!p) {
      setRows([]);
      setBuyerCount(0);
      return;
    }

    const { data: buys } = await supabase
      .from("side_pot_entries")
      .select("entry_id, bowler_slot")
      .eq("side_pot_id", p.id);
    const buyRows = (buys as { entry_id: string; bowler_slot: number | null }[]) ?? [];
    setBuyerCount(buyRows.length);
    if (!buyRows.length) {
      setRows([]);
      return;
    }

    const ids = [...new Set(buyRows.map((b) => b.entry_id))];

    // A team pot is played on the Baker games: one row per team, keyed
    // "entry:team", cut as a whole team. Otherwise one row per bowler.
    const isTeam = p.participant === "team";
    const [{ data: ents }, { data: eb }, { data: games }, { data: cuts }] = await Promise.all([
      supabase.from("entries").select("id, entry_name, squad_id, locked_handicap").in("id", ids),
      supabase.from("entry_bowlers").select("entry_id, position, name, handicap").in("entry_id", ids),
      isTeam
        ? supabase.from("baker_games").select("entry_id, game_number, score").in("entry_id", ids)
        : supabase.from("games").select("entry_id, bowler_slot, game_number, scratch_score").in("entry_id", ids),
      supabase.from("eliminator_cuts").select("entry_id, bowler_slot, cut_after_game").eq("side_pot_id", p.id),
    ]);
    const slotKey = (entryId: string, slot: number | null) =>
      isTeam ? `${entryId}:team` : `${entryId}:${slot ?? 1}`;

    const nameOf = new Map<string, string>();
    const hcpOf = new Map<string, number>();
    for (const b of (eb as { entry_id: string; position: number; name: string | null; handicap: number | null }[]) ?? []) {
      const k = `${b.entry_id}:${b.position}`;
      nameOf.set(k, b.name ?? `Bowler ${b.position}`);
      hcpOf.set(k, Number(b.handicap ?? 0));
    }

    const cutMap: Record<string, number> = {};
    for (const c of (cuts as { entry_id: string; bowler_slot: number | null; cut_after_game: number }[]) ?? []) {
      cutMap[slotKey(c.entry_id, c.bowler_slot)] = c.cut_after_game;
    }

    const entRows = (ents as { id: string; entry_name: string; squad_id: string | null; locked_handicap: number | null }[]) ?? [];
    // A Baker game is one team game, so it gets a third of the team's
    // three-game handicap, matching the pot results table.
    for (const e of entRows) hcpOf.set(`${e.id}:team`, Math.round(Number(e.locked_handicap ?? 0) / 3));

    const useH = p.scoring === "handicap";
    const byKey: Record<string, Record<number, number>> = {};
    for (const g of (games as { entry_id: string; bowler_slot?: number | null; game_number: number; scratch_score?: number; score?: number }[]) ?? []) {
      const k = slotKey(g.entry_id, g.bowler_slot ?? null);
      const raw = Number(isTeam ? g.score : g.scratch_score);
      (byKey[k] ||= {})[g.game_number] = raw + (useH ? hcpOf.get(k) ?? 0 : 0);
    }

    const squadOf = new Map(entRows.map((e) => [e.id, e.squad_id]));
    const teamOf = new Map(
      entRows.map((e) => [e.id, e.entry_name])
    );

    const out: Row[] = buyRows
      .filter((b) => squadId === "all" || squadOf.get(b.entry_id) === squadId)
      .map((b) => {
      const k = slotKey(b.entry_id, b.bowler_slot);
      const sc = byKey[k] ?? {};
      const cutAfter = cutMap[k] ?? null;
      const counted = Object.entries(sc)
        .filter(([n]) => cutAfter === null || Number(n) <= cutAfter)
        .reduce((s, [, v]) => s + v, 0);
      return {
        entryId: k,
        name: (isTeam ? teamOf.get(b.entry_id) : nameOf.get(k) ?? teamOf.get(b.entry_id)) ?? "Bowler",
        scores: sc,
        total: counted,
        cutAfter,
      };
    });

    setBuyerCount(out.length);
    setRows(out);
  }, [supabase, tournamentId, potId, squadId]);

  useEffect(() => { load(); }, [load]);

  // A team pot runs over the Baker games; a bowler pot over the individual games.
  const potKey = pot?.id ?? "";
  const potIsTeam = pot?.participant === "team";
  useEffect(() => {
    if (!potKey) return;
    setElimGames(String(potIsTeam ? Math.max(1, bakerGames) : gamesPerSquad));
    setSortGame(null);
  }, [potKey, potIsTeam, bakerGames, gamesPerSquad]);

  const alive = rows.filter((r) => r.cutAfter === null);
  const lastCut = Math.max(0, ...rows.map((r) => r.cutAfter ?? 0));
  const nextGame = Math.min(Math.max(1, Number(elimGames) || 1), lastCut + 1);
  const gameCount = Math.max(1, Number(elimGames) || 1);
  const perGameCut = Math.floor(buyerCount / gameCount);
  const fund = buyerCount * Number(pot?.buy_in ?? 0);
  // Set when the pot is added (Side Action) and editable here; saved on the pot.
  // Pays 1 place per N entries (set when the pot is added, editable here).
  const ratio = Number(pot?.payout_ratio) || ELIMINATOR_RATIO;
  const placeCount = eliminatorPlaces(buyerCount, ratio);
  async function saveRatio(n: number) {
    if (!pot) return;
    setBusy(true);
    const { error } = await supabase.from("side_pots").update({ payout_ratio: n }).eq("id", pot.id);
    setBusy(false);
    if (error) { setMsg(error.message); return; }
    setPot({ ...pot, payout_ratio: n });
    setPots((list) => list.map((x) => (x.id === pot.id ? { ...x, payout_ratio: n } : x)));
  }

  // What bowlers can see: results through this game (0 = nothing yet).
  const published = Math.max(0, Number(pot?.published_game ?? 0));
  const finalDone = lastCut >= gameCount - 1 && alive.length > 0 && alive.every((r) => r.scores[gameCount] != null);
  const publishTarget = finalDone ? gameCount : lastCut;
  async function savePublished(n: number) {
    if (!pot) return;
    setBusy(true);
    const { error } = await supabase.from("side_pots").update({ published_game: n }).eq("id", pot.id);
    setBusy(false);
    if (error) { setMsg(error.message); return; }
    setPot({ ...pot, published_game: n });
    setPots((list) => list.map((x) => (x.id === pot.id ? { ...x, published_game: n } : x)));
    setMsg(n >= gameCount ? "Final results are showing to bowlers." : n ? `Bowlers now see results through game ${n}.` : "Hidden from bowlers.");
  }

  async function runCut() {
    if (!pot) return;
    const ranked = [...alive].sort((a, b) => {
      const av = a.scores[nextGame] ?? -1;
      const bv = b.scores[nextGame] ?? -1;
      return bv - av;
    });
    if (ranked.some((r) => (r.scores[nextGame] ?? -1) < 0)) {
      setMsg(`Every live ${potIsTeam ? "team needs a Baker" : "bowler needs a"} game ${nextGame} score first.`);
      return;
    }
    const howMany = Number(cutCount) || perGameCut;
    if (howMany < 1 || howMany >= ranked.length) {
      setMsg(`Enter a number between 1 and ${ranked.length - 1}.`);
      return;
    }
    const drop = ranked.slice(ranked.length - howMany);
    const names = drop.map((d) => d.name).join(", ");
    if (!confirm(`Cut these ${drop.length} after game ${nextGame}?\n\n${names}`)) return;

    setBusy(true);
    const { error } = await supabase.from("eliminator_cuts").insert(
      drop.map((d) => ({
        tournament_id: tournamentId,
        side_pot_id: pot.id,
        entry_id: d.entryId.split(":")[0],
        bowler_slot: potIsTeam ? null : Number(d.entryId.split(":")[1]),
        cut_after_game: nextGame,
      })),
    );
    setBusy(false);
    if (error) { setMsg(error.message); return; }
    setMsg(`Cut ${drop.length} after game ${nextGame}.`);
    load();
  }

  async function undoLastCut() {
    if (!pot) return;
    const last = Math.max(0, ...rows.map((r) => r.cutAfter ?? 0));
    if (!last) { setMsg("No cuts to undo."); return; }
    setBusy(true);
    const { error } = await supabase
      .from("eliminator_cuts").delete().eq("side_pot_id", pot.id).eq("cut_after_game", last);
    setBusy(false);
    if (error) { setMsg(error.message); return; }
    if (published >= last) await savePublished(last - 1);
    setMsg(`Undid the game ${last} cut.${published >= last ? " Bowlers no longer see it." : ""}`);
    load();
  }

  if (!pot) {
    return readOnly ? null : <p className="text-ink-soft text-sm">No eliminator pot on this tournament.</p>;
  }

  const cols = Array.from({ length: gameCount }, (_, i) => i + 1);
  const activeGame = sortGame ?? nextGame;
  const sortedRows = [...rows].sort((x, y) => {
    if (x.cutAfter === null && y.cutAfter !== null) return -1;
    if (x.cutAfter !== null && y.cutAfter === null) return 1;
    if (x.cutAfter !== y.cutAfter) return (y.cutAfter ?? 0) - (x.cutAfter ?? 0);
    const xv = x.scores[activeGame];
    const yv = y.scores[activeGame];
    if (xv != null || yv != null) return (yv ?? -1) - (xv ?? -1);
    return y.total - x.total;
  });
  // Prizes follow the finishing order (still alive by total, then those cut
  // later before those cut earlier), the same order the payout recap uses.
  const shares = eliminatorShares(fund, Math.min(placeCount, Math.max(1, rows.length)));
  const finishing = [...rows].sort((x, y) => {
    if ((x.cutAfter === null) !== (y.cutAfter === null)) return x.cutAfter === null ? -1 : 1;
    if (x.cutAfter !== y.cutAfter) return (y.cutAfter ?? 0) - (x.cutAfter ?? 0);
    return y.total - x.total;
  });
  const prizeOf = new Map(finishing.slice(0, shares.length).map((r, i) => [r.entryId, shares[i]]));

  // Bowlers see the pot as of the last published game: later cuts and scores
  // stay hidden, and prize money only shows once the final game is published.
  const pubCols = Array.from({ length: Math.min(published, gameCount) }, (_, i) => i + 1);
  const viewRows: Row[] = rows.map((r) => {
    const cutAfter = r.cutAfter !== null && r.cutAfter <= published ? r.cutAfter : null;
    const upTo = cutAfter ?? published;
    const scores: Record<number, number> = {};
    for (const [n, v] of Object.entries(r.scores)) if (Number(n) <= published) scores[Number(n)] = v;
    const total = Object.entries(scores).filter(([n]) => Number(n) <= upTo).reduce((t, [, v]) => t + v, 0);
    return { ...r, cutAfter, scores, total };
  });
  const viewFinishing = [...viewRows].sort((x, y) => {
    if ((x.cutAfter === null) !== (y.cutAfter === null)) return x.cutAfter === null ? -1 : 1;
    if (x.cutAfter !== y.cutAfter) return (y.cutAfter ?? 0) - (x.cutAfter ?? 0);
    return y.total - x.total;
  });
  const showPrizes = !readOnly || published >= gameCount;
  const shownRows = readOnly ? viewFinishing : sortedRows;
  const shownCols = readOnly ? pubCols : cols;
  const shownAlive = readOnly ? viewRows.filter((r) => r.cutAfter === null).length : alive.length;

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
        <div className="mb-3 flex flex-wrap gap-2">
          {pots.map((x) => (
            <button
              key={x.id}
              type="button"
              onClick={() => setPotId(x.id)}
              className={`rounded-full px-3 py-1.5 text-sm ${
                pot.id === x.id ? "bg-accent font-bold text-black" : "bg-white/10"
              }`}
            >
              {x.name}
            </button>
          ))}
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <span className="text-ink-soft text-sm">
          {shownAlive} alive of {buyerCount} · fund {formatMoney(fund)}
          {readOnly
            ? ` · pays ${placeCount} ${placeCount === 1 ? "place" : "places"} (1 in ${ratio})${
                published >= gameCount ? " · final" : published ? ` · after game ${published}` : ""
              }`
            : ` · cutting ${perGameCut} per game`}
        </span>
        {!readOnly && (<>
        <label className="text-ink-soft flex flex-col text-xs">
          Games
          <input value={elimGames} onChange={(e) => setElimGames(e.target.value)}
            inputMode="numeric" className="glass-input mt-1 w-16 px-2 py-1 text-ink" />
        </label>
        <label className="text-ink-soft flex flex-col text-xs">
          Cut how many
          <input value={cutCount} onChange={(e) => setCutCount(e.target.value)}
            inputMode="numeric" placeholder={String(perGameCut)}
            className="glass-input mt-1 w-20 px-2 py-1 text-ink" />
        </label>
        <label className="text-ink-soft flex flex-col text-xs">
          Pays 1 in
          <span className="flex items-center gap-2">
            <select
              value={ratio}
              disabled={busy}
              onChange={(e) => saveRatio(Number(e.target.value))}
              className="glass-input mt-1 px-2 py-1 text-ink"
            >
              {[2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20].map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
            <span className="text-ink-soft mt-1 whitespace-nowrap">
              = {placeCount} {placeCount === 1 ? "place" : "places"}
            </span>
          </span>
        </label>
        <button onClick={runCut} disabled={busy || alive.length <= 1}
          className="rounded bg-accent px-3 py-2 text-sm font-bold text-black disabled:opacity-40">
          Cut after game {nextGame}
        </button>
        <button onClick={undoLastCut} disabled={busy}
          className="rounded border border-white/20 px-3 py-2 text-sm text-white/70">
          Undo last cut
        </button>
        <span className="ml-auto flex items-center gap-2 rounded-xl bg-black/25 px-3 py-1.5 text-xs">
          <span className="text-ink-soft">
            Bowlers see:{" "}
            <b className="text-ink">
              {published >= gameCount ? "final results" : published ? `through game ${published}` : "nothing yet"}
            </b>
          </span>
          <button
            onClick={() => savePublished(publishTarget)}
            disabled={busy || publishTarget <= published}
            className="rounded-full bg-[var(--flame)] px-3 py-1 text-xs font-bold text-[var(--on-flame)] disabled:opacity-40"
            title="Publish the latest cut (or the final results) to the bowlers' pages"
          >
            {publishTarget <= published
              ? "Bowlers are up to date"
              : publishTarget >= gameCount && finalDone
                ? "Show bowlers final results →"
                : `Show bowlers game ${publishTarget} →`}
          </button>
          {published > 0 && (
            <button onClick={() => savePublished(0)} disabled={busy} className="text-ink-soft underline">
              Hide
            </button>
          )}
        </span>
        </>)}
      </div>

      {readOnly && published === 0 && (
        <p className="text-ink-soft rounded-xl bg-white/5 p-4 text-sm">
          {buyerCount} {potIsTeam ? "teams" : "bowlers"} in. Results show here after the first cut.
        </p>
      )}

      {!(readOnly && published === 0) && (<>
      <div className="text-ink-soft mb-1 flex items-center gap-2 px-3 text-[10px] uppercase">
        <span className="w-6" />
        <span className="min-w-0 flex-1">{potIsTeam ? "Team" : "Bowler"}</span>
        {shownCols.map((n) => (
          <button key={n} onClick={() => setSortGame(n)}
            className={`w-11 text-center ${activeGame === n ? "text-accent" : ""}`}>
            G{n}
          </button>
        ))}
        <span className="w-14 text-right">Total</span>
        {showPrizes && <span className="w-16 text-right">Prize</span>}
      </div>

      <div className="space-y-1">
        {/* Host: sorted by the game being cut. Bowlers: finishing order, so the
            place numbers line up with the prize money. */}
        {shownRows.map((r, i) => {
          const out = r.cutAfter !== null;
          const paid = prizeOf.get(r.entryId) ?? 0;
          return (
            <div key={r.entryId}
              className={`flex items-center gap-2 rounded-xl px-3 py-1.5 ${out ? "bg-white/[0.03]" : "bg-white/5"}`}>
              <span className="text-ink-soft w-6 text-sm">{out ? "" : i + 1}</span>
              <span className={`min-w-0 flex-1 truncate text-sm ${out ? "text-ink-soft/50" : "text-ink"}`}>
                {r.name}
              </span>
              {shownCols.map((n) => (
                <span key={n}
                  className={`font-score w-11 text-center text-[13px] ${(() => {
                    const usedGame = n <= lastCut;
                    if (out) return n > (r.cutAfter ?? 0) ? "text-ink-soft/20" : "text-ink-soft/40";
                    if (usedGame) return "text-ink-soft/50";
                    if (n === nextGame) return "text-accent";
                    return "text-ink-soft/30";
                  })()}`}>
                  {r.scores[n] ?? "-"}
                </span>
              ))}
              <span className={`font-score w-14 text-right ${out ? "text-ink-soft/50" : "text-accent"}`}>
                {r.total}
              </span>
              {showPrizes ? (
                <span className={`font-score w-16 text-right text-sm ${out ? "text-ink-soft/50" : "text-money"}`}>
                  {out ? "elim" : paid > 0 ? formatMoney(paid) : ""}
                </span>
              ) : (
                out && <span className="text-ink-soft/50 w-16 text-right text-sm">elim</span>
              )}
            </div>
          );
        })}
      </div>
      </>)}
      {msg && <p className="text-ink-soft mt-2 text-sm">{msg}</p>}
    </div>
  );
}
