"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { squadPill } from "@/lib/squadColors";
import { laneForGame, type LaneMovement } from "@/lib/lanes";

type Entry = {
  id: string;
  entry_name: string;
  squad_id: string | null;
  lane: number | null;
  locked_handicap: number | null;
};

type Squad = { id: string; label: string };
type GameRow = {
  id: string;
  entry_id: string;
  bowler_slot: number | null;
  game_number: number;
  scratch_score: number;
};

export default function TeamEntryPanel({
  tournamentId,
  entries,
  gamesPerSquad,
  bakerGames,
  movement,
}: {
  tournamentId: string;
  entries: Entry[];
  gamesPerSquad: number;
  bakerGames: number;
  movement: LaneMovement;
}) {
  const supabase = useMemo(
    () =>
      createBrowserClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
      ),
    []
  );

  const [squads, setSquads] = useState<Squad[]>([]);
  const [squadId, setSquadId] = useState<string>("all");
  const [roster, setRoster] = useState<Record<string, { slot: number; name: string }[]>>({});
  const [games, setGames] = useState<Record<string, GameRow>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const ids = useMemo(() => entries.map((e) => e.id), [entries]);

  const load = useCallback(async () => {
    const { data: sq } = await supabase
      .from("squads")
      .select("id,label,starts_at")
      .eq("tournament_id", tournamentId)
      .order("starts_at", { nullsFirst: false });
    const sqList = (sq ?? []) as Squad[];
    setSquads(sqList);

    if (!ids.length) return;
    const [{ data: rb }, { data: gm }, { data: bk }] = await Promise.all([
      supabase.from("entry_bowlers").select("entry_id,position,name").in("entry_id", ids),
      supabase
        .from("games")
        .select("id,entry_id,bowler_slot,game_number,scratch_score")
        .in("entry_id", ids),
      supabase.from("baker_games").select("entry_id,game_number,score").in("entry_id", ids),
    ]);

    const rmap: Record<string, { slot: number; name: string }[]> = {};
    for (const r of (rb ?? []) as { entry_id: string; position: number; name: string | null }[]) {
      (rmap[r.entry_id] ||= []).push({ slot: r.position, name: r.name ?? `Bowler ${r.position}` });
    }
    setRoster(rmap);

    const gmap: Record<string, GameRow> = {};
    const d: Record<string, string> = {};
    for (const g of (gm ?? []) as GameRow[]) {
      const k = `g:${g.entry_id}:${g.bowler_slot ?? 1}:${g.game_number}`;
      gmap[k] = g;
      d[k] = String(g.scratch_score);
    }
    for (const b of (bk ?? []) as { entry_id: string; game_number: number; score: number }[]) {
      d[`b:${b.entry_id}:${b.game_number}`] = String(b.score);
    }
    setGames(gmap);
    setDrafts(d);
  }, [supabase, ids, tournamentId]);

  useEffect(() => {
    load();
  }, [load]);

  async function saveAll(): Promise<boolean> {
    setSaving(true);
    setMsg(null);
    const inserts: Record<string, unknown>[] = [];
    const bakerRows: Record<string, unknown>[] = [];
    let updates = 0;

    for (const [k, v] of Object.entries(drafts)) {
      const n = Number(v);
      if (!v.trim() || Number.isNaN(n) || n < 0 || n > 300) continue;
      const parts = k.split(":");
      if (parts[0] === "b") {
        bakerRows.push({
          // The Baker table's access rule checks the tournament, so it must be sent.
          tournament_id: tournamentId,
          entry_id: parts[1],
          game_number: Number(parts[2]),
          score: n,
        });
      } else {
        const hit = games[k];
        if (hit) {
          if (hit.scratch_score !== n) {
            const { error } = await supabase.from("games").update({ scratch_score: n }).eq("id", hit.id);
            if (error) { setSaving(false); setMsg(`NOT SAVED: ${error.message}`); return false; }
            updates++;
          }
        } else {
          inserts.push({
            entry_id: parts[1],
            bowler_slot: Number(parts[2]),
            game_number: Number(parts[3]),
            scratch_score: n,
          });
        }
      }
    }

    // Report what actually failed: a silent error here would leave the host
    // believing scores were saved when they weren't.
    const errors: string[] = [];
    if (inserts.length) {
      const { error } = await supabase.from("games").insert(inserts);
      if (error) errors.push(`individual games: ${error.message}`);
    }
    if (bakerRows.length) {
      const { error } = await supabase
        .from("baker_games")
        .upsert(bakerRows, { onConflict: "entry_id,game_number" });
      if (error) errors.push(`Baker games: ${error.message}`);
    }
    await load();
    setSaving(false);
    setMsg(
      errors.length
        ? `NOT SAVED: ${errors.join("; ")}`
        : `Saved ${inserts.length + updates} individual, ${bakerRows.length} Baker`,
    );
    return errors.length === 0;
  }

  const iCols = Array.from({ length: gamesPerSquad }, (_, i) => i + 1);
  const bCols = Array.from({ length: bakerGames }, (_, i) => i + 1);

  // Lanes only change between games when the tournament moves teams. When it
  // does, a small game picker says which game's lanes to look up; otherwise
  // every game is on the starting lane and there's nothing to pick.
  const moves = !!movement.move && movement.style !== "none";
  const bakerSlot = gamesPerSquad + 1;
  const [laneGame, setLaneGame] = useState(1);
  const [laneQuery, setLaneQuery] = useState("");
  const laneOf = useCallback(
    (e: Entry) => laneForGame(e.lane, moves ? laneGame : 1, movement),
    [laneGame, movement, moves],
  );

  const shown = useMemo(() => {
    const list = squadId === "all" ? entries : entries.filter((e) => e.squad_id === squadId);
    return [...list].sort(
      (a, b) =>
        (laneOf(a) ?? 9999) - (laneOf(b) ?? 9999) || a.entry_name.localeCompare(b.entry_name)
    );
  }, [entries, squadId, laneOf]);

  const laneNum = Number(laneQuery);
  const onLane = laneQuery.trim() && laneNum > 0 ? shown.filter((e) => laneOf(e) === laneNum) : null;
  const lanesInUse = [...new Set(shown.map(laneOf).filter((l): l is number => l != null))].sort((a, b) => a - b);
  const nextLane = onLane ? lanesInUse.find((l) => l > laneNum) ?? null : null;

  function filled(e: Entry) {
    const r = roster[e.id] ?? [];
    let n = 0;
    for (const b of r) for (const g of iCols) if (drafts[`g:${e.id}:${b.slot}:${g}`]?.trim()) n++;
    for (const g of bCols) if (drafts[`b:${e.id}:${g}`]?.trim()) n++;
    return n;
  }
  const needed = (e: Entry) => (roster[e.id]?.length ?? 3) * gamesPerSquad + bakerGames;
  const doneCount = shown.filter((e) => filled(e) >= needed(e)).length;

  function totals(e: Entry) {
    const r = roster[e.id] ?? [];
    let scratch = 0;
    for (const b of r)
      for (const g of iCols) scratch += Number(drafts[`g:${e.id}:${b.slot}:${g}`] || 0);
    for (const g of bCols) scratch += Number(drafts[`b:${e.id}:${g}`] || 0);
    const H = Math.round(Number(e.locked_handicap ?? 0));
    // Handicap for the games bowled so far, not the whole day: a team game
    // counts once anyone on the team has a score in it.
    const teamGamesBowled = iCols.filter((g) => r.some((b) => drafts[`g:${e.id}:${b.slot}:${g}`]?.trim())).length;
    const bakerBowled = bCols.filter((g) => drafts[`b:${e.id}:${g}`]?.trim()).length;
    const hcpPins = teamGamesBowled * H + bakerBowled * Math.round(H / 3);
    return { scratch, hcpPins, total: scratch + hcpPins };
  }

  const set = (k: string, v: string) => setDrafts((p) => ({ ...p, [k]: v }));
  const box =
    "w-11 rounded border border-white/30 bg-[var(--input-well)] px-1 py-1 text-center text-sm font-semibold text-white tabular-nums";
  const bigBox =
    "h-11 w-16 rounded-lg border border-white/30 bg-black/40 text-center text-lg font-semibold text-white tabular-nums focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40";
  const pill = (on: boolean) =>
    `rounded-full px-3 py-1.5 text-sm ${on ? "bg-accent font-bold text-black" : "bg-white/5"}`;
  const [hideDone, setHideDone] = useState(false);
  const vis = hideDone ? shown.filter((e) => filled(e) < needed(e)) : shown;

  const laneRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const cardInputs = () => [...(cardRef.current?.querySelectorAll<HTMLInputElement>("input") ?? [])];
  /** Put the cursor in the card's first empty box. */
  function focusCard() {
    requestAnimationFrame(() => {
      const ins = cardInputs();
      (ins.find((i) => !i.value.trim()) ?? ins[0])?.focus();
    });
  }
  function openLane(lane: string) {
    setLaneQuery(lane);
    focusCard();
  }
  async function saveLane(goNext: boolean) {
    const ok = await saveAll();
    if (!ok) return;
    if (goNext && nextLane != null) openLane(String(nextLane));
    else laneRef.current?.focus();
  }
  /** In the card, Enter moves to the next box like Tab; on the last box it saves and opens the next lane. */
  function cardKeys(ev: React.KeyboardEvent) {
    if (ev.key !== "Enter" || !(ev.target instanceof HTMLInputElement)) return;
    ev.preventDefault();
    const ins = cardInputs();
    const i = ins.indexOf(ev.target);
    if (i >= 0 && i < ins.length - 1) ins[i + 1].focus();
    else saveLane(true);
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {squads.length > 1 && <button onClick={() => setSquadId("all")} className={pill(squadId === "all")}>All</button>}
        {squads.length > 1 && squads.map((s, i) => (<button key={s.id} onClick={() => setSquadId(s.id)} className={pill(squadId === s.id)} style={squadPill(i, squadId === s.id)}>{s.label}</button>))}
        {!onLane && <button onClick={() => setHideDone((v) => !v)} className={pill(hideDone)}>Hide done</button>}
        <span className="ml-auto text-sm opacity-70">{doneCount} of {shown.length} complete</span>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-black/25 px-3 py-2.5">
        <label className="flex items-center gap-2">
          <span className="text-sm font-semibold uppercase tracking-wide">Lane</span>
          <input
            ref={laneRef}
            inputMode="numeric"
            value={laneQuery}
            onChange={(ev) => setLaneQuery(ev.target.value.replace(/[^0-9]/g, ""))}
            onKeyDown={(ev) => {
              if (ev.key === "Enter") { ev.preventDefault(); focusCard(); }
              if (ev.key === "Escape") setLaneQuery("");
            }}
            placeholder="#"
            className="glass-input font-score h-11 w-20 px-2 text-center text-xl text-white"
          />
        </label>
        {moves && (
          <span className="flex items-center gap-1">
            <span className="text-ink-soft text-xs">lanes for</span>
            {[...iCols, ...(bakerGames ? [bakerSlot] : [])].map((g) => (
              <button key={g} type="button" onClick={() => setLaneGame(g)} className={pill(laneGame === g)}>
                {g === bakerSlot ? "Baker" : `G${g}`}
              </button>
            ))}
          </span>
        )}
        {laneQuery && (
          <button type="button" onClick={() => setLaneQuery("")} className="text-ink-soft text-sm hover:text-white">
            Show all teams
          </button>
        )}
        <span className="text-ink-soft ml-auto text-xs">
          {onLane
            ? onLane.length
              ? "Enter moves box to box · Enter on the last box saves and opens the next lane"
              : `Nobody on lane ${laneNum}${lanesInUse.length ? ` · lanes in use ${lanesInUse[0]}–${lanesInUse[lanesInUse.length - 1]}` : ""}`
            : "Type a lane and press Enter to open that team's card"}
        </span>
      </div>

      {onLane ? (
        <div ref={cardRef} onKeyDown={cardKeys} className="space-y-4">
          {onLane.map((e) => {
            const r = [...(roster[e.id] ?? [])].sort((a, b) => a.slot - b.slot);
            const t = totals(e);
            const si = squads.findIndex((q) => q.id === e.squad_id);
            return (
              <div key={e.id} className="rounded-2xl border border-white/15 bg-white/[0.04] p-5">
                <div className="mb-4 flex flex-wrap items-baseline gap-3">
                  <span className="font-score text-ink-soft text-xl">Lane {laneOf(e)}</span>
                  <span className="font-display text-2xl">{e.entry_name}</span>
                  {si >= 0 && squads.length > 1 && (
                    <span className="rounded-full px-2.5 py-0.5 text-xs" style={squadPill(si, false)}>{squads[si].label}</span>
                  )}
                  <span className="ml-auto text-right tabular-nums">
                    <span className="text-ink-soft text-sm">{t.scratch} + {t.hcpPins} hdcp = </span>
                    <span className="font-score text-2xl">{t.total}</span>
                  </span>
                </div>
                <table className="border-separate border-spacing-x-2 border-spacing-y-1.5">
                  <thead>
                    <tr className="text-ink-soft text-xs uppercase tracking-wide">
                      <th />
                      {iCols.map((g) => <th key={g} className="font-semibold">G{g}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {r.map((b) => (
                      <tr key={b.slot}>
                        <td className="w-44 pr-3 text-base font-semibold">{b.name}</td>
                        {iCols.map((g) => (
                          <td key={g}>
                            <input
                              inputMode="numeric"
                              aria-label={`${b.name} game ${g}`}
                              className={bigBox}
                              value={drafts[`g:${e.id}:${b.slot}:${g}`] ?? ""}
                              onChange={(ev) => set(`g:${e.id}:${b.slot}:${g}`, ev.target.value)}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {bakerGames > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="w-44 pl-2 pr-3 text-base font-semibold uppercase">Baker</span>
                    {bCols.map((g) => (
                      <input
                        key={g}
                        inputMode="numeric"
                        aria-label={`Baker game ${g}`}
                        placeholder={`B${g}`}
                        className={bigBox}
                        value={drafts[`b:${e.id}:${g}`] ?? ""}
                        onChange={(ev) => set(`b:${e.id}:${g}`, ev.target.value)}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {onLane.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => saveLane(false)}
                disabled={saving}
                className="rounded-xl border border-white/25 px-5 py-2.5 font-semibold disabled:opacity-40"
              >
                {saving ? "Saving..." : `Save lane ${laneNum}`}
              </button>
              <button
                onClick={() => saveLane(true)}
                disabled={saving || nextLane == null}
                className="rounded-xl bg-[var(--flame)] px-5 py-2.5 font-semibold text-[var(--on-flame)] disabled:opacity-40"
              >
                {nextLane != null ? `Save & next lane (${nextLane}) →` : "Last lane"}
              </button>
              {msg && <span className={`text-sm ${msg.startsWith("NOT SAVED") ? "font-semibold text-red-400" : "opacity-70"}`}>{msg}</span>}
            </div>
          )}
        </div>
      ) : (
        <>
          <div>
            {vis.map((e, idx) => {
              const r = [...(roster[e.id] ?? [])].sort((a, b) => a.slot - b.slot);
              const t = totals(e);
              const done = filled(e) >= needed(e);
              return (
                <div key={e.id} className={`my-2 overflow-x-auto rounded-lg border-l-4 px-3 py-2.5 ${idx % 2 ? "border-l-accent/60 bg-white/[0.05]" : "border-l-white/25 bg-white/[0.02]"} ${done ? "opacity-50" : ""}`}>
                  <div className="flex w-max min-w-full flex-col gap-2">
                    {/* Line 1: team name and every bowler's individual games */}
                    <div className="flex items-center gap-3">
                      <div className="w-36 shrink-0 truncate text-sm" title={e.entry_name}>
                        <button type="button" onClick={() => openLane(String(laneOf(e) ?? ""))} disabled={laneOf(e) == null}
                          className="font-score mr-2 text-white underline decoration-white/30 underline-offset-2 hover:decoration-white" title="Open this lane's card">
                          {laneOf(e) ?? "—"}
                        </button>
                        <span className="font-semibold">{e.entry_name}</span>
                      </div>
                      {r.map((b) => (
                        <div key={b.slot} className="flex shrink-0 items-center gap-1">
                          <span className="w-20 truncate text-xs font-medium text-white" title={b.name}>{b.name}</span>
                          {iCols.map((g) => (
                            <input key={g} inputMode="numeric" className={box} value={drafts[`g:${e.id}:${b.slot}:${g}`] ?? ""} onChange={(ev) => set(`g:${e.id}:${b.slot}:${g}`, ev.target.value)} />
                          ))}
                        </div>
                      ))}
                    </div>
                    {/* Line 2: Baker games under the individual games, then totals */}
                    <div className="flex items-center gap-3">
                      <div className="w-36 shrink-0" />
                      <div className="flex shrink-0 items-center gap-1">
                        <span className="w-20 text-xs font-semibold uppercase text-white">Baker</span>
                        {bCols.map((g) => (
                          <input key={g} inputMode="numeric" className={box} value={drafts[`b:${e.id}:${g}`] ?? ""} onChange={(ev) => set(`b:${e.id}:${g}`, ev.target.value)} />
                        ))}
                      </div>
                      <div className="ml-auto shrink-0 whitespace-nowrap pl-4 text-right text-sm tabular-nums">
                        <span className="text-white">{t.scratch}+{t.hcpPins}</span> <b>{t.total}</b>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="sticky bottom-0 mt-3 flex items-center gap-3 py-2">
            <button onClick={() => saveAll()} disabled={saving} className="rounded-xl bg-[var(--flame)] px-5 py-2 font-semibold text-[var(--on-flame)] disabled:opacity-40">{saving ? "Saving..." : "Save all scores"}</button>
            {msg && <span className={`text-sm ${msg.startsWith("NOT SAVED") ? "font-semibold text-red-400" : "opacity-70"}`}>{msg}</span>}
          </div>
        </>
      )}
    </div>
  );
}
