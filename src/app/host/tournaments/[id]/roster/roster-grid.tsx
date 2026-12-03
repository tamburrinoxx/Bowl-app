"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { squadPill } from "@/lib/squadColors";

type Entry = { id: string; entry_name: string; lane: number | null; paid: boolean | null; squad_id: string | null; locked_handicap: number | null; scratch_division: boolean };
type Squad = { id: string; label: string };
type Bowler = { id: string; entry_id: string; position: number; name: string | null; average: number | null; handicap: number | null };
type Pot = { id: string; name: string; pot_type: string; buy_in: number; scoring: string; participant: string; allow_multiple: boolean | null };
type Buy = { id: string; side_pot_id: string; entry_id: string; bowler_slot: number | null; quantity: number; paid: boolean | null };

export default function RosterGrid({
  base,
  percent,
  entryFee,
  scratchFee,
  entries,
  squads,
  bowlers,
  pots,
  buys,
}: {
  base: number;
  percent: number;
  entryFee: number;
  scratchFee: number;
  entries: Entry[];
  squads: Squad[];
  bowlers: Bowler[];
  pots: Pot[];
  buys: Buy[];
}) {
  const supabase = useMemo(
    () =>
      createBrowserClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
      ),
    []
  );
  const pct = percent > 1 ? percent / 100 : percent;

  const [rows, setRows] = useState<Bowler[]>(bowlers);
  const [ents, setEnts] = useState<Entry[]>(entries);
  const [sold, setSold] = useState<Buy[]>(buys);
  const [squadId, setSquadId] = useState<string>("all");
  // Two jobs, two views: Sign-ups shows only what each bowler is in; Payments
  // adds the paid/due tags and what's owed. Remembered on this device.
  const [mode, setModeState] = useState<"signups" | "payments">("signups");
  useEffect(() => {
    try {
      if (localStorage.getItem("roster-mode") === "payments") setModeState("payments");
    } catch {}
  }, []);
  function setMode(m: "signups" | "payments") {
    setModeState(m);
    try {
      localStorage.setItem("roster-mode", m);
    } catch {}
  }
  const pay = mode === "payments";

  // Teams start closed (one row each); clicking a team drops down its bowlers.
  const [openTeams, setOpenTeams] = useState<Set<string>>(new Set());
  const toggleTeam = (id: string) =>
    setOpenTeams((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const bowlerPots = pots.filter((p) => p.participant !== "team");
  const teamPots = pots.filter((p) => p.participant === "team");

  const shown = useMemo(() => {
    const list = squadId === "all" ? ents : ents.filter((e) => e.squad_id === squadId);
    return [...list].sort(
      (a, b) => (a.lane ?? 9999) - (b.lane ?? 9999) || a.entry_name.localeCompare(b.entry_name)
    );
  }, [ents, squadId]);

  const byEntry = useMemo(() => {
    const m = new Map<string, Bowler[]>();
    for (const b of rows) {
      const arr = m.get(b.entry_id) ?? [];
      arr.push(b);
      m.set(b.entry_id, arr);
    }
    for (const arr of m.values()) arr.sort((a, b) => a.position - b.position);
    return m;
  }, [rows]);

  function buyOf(potId: string, entryId: string, slot: number | null) {
    return sold.find(
      (s) => s.side_pot_id === potId && s.entry_id === entryId && (s.bowler_slot ?? null) === slot
    );
  }


  function bowlerOwed(entryId: string, slot: number) {
    return sold
      .filter((s) => s.entry_id === entryId && s.bowler_slot === slot)
      .reduce((sum, s) => {
        const p = pots.find((x) => x.id === s.side_pot_id);
        return sum + (p ? Number(p.buy_in) * s.quantity : 0);
      }, 0);
  }
  async function setQty(pot: Pot, entryId: string, slot: number | null, qty: number) {
    const existing = buyOf(pot.id, entryId, slot);
    if (qty <= 0) {
      if (!existing) return;
      await supabase.from("side_pot_entries").delete().eq("id", existing.id);
      setSold((p) => p.filter((s) => s.id !== existing.id));
      return;
    }
    if (existing) {
      await supabase.from("side_pot_entries").update({ quantity: qty }).eq("id", existing.id);
      setSold((p) => p.map((s) => (s.id === existing.id ? { ...s, quantity: qty } : s)));
      return;
    }
    const { data } = await supabase
      .from("side_pot_entries")
      .insert({ side_pot_id: pot.id, entry_id: entryId, bowler_slot: slot, quantity: qty, paid: false })
      .select("id,side_pot_id,entry_id,bowler_slot,quantity,paid")
      .single();
    if (data) setSold((p) => [...p, data as Buy]);
  }

  async function saveBowler(b: Bowler, name: string, avg: string) {
    const a = Number(avg);
    const bad = !avg.trim() || Number.isNaN(a);
    const hcp = bad ? Number(b.handicap ?? 0) : Math.max(0, Math.round((base - a) * pct));
    const next: Bowler = {
      ...b,
      name: name.trim() || b.name,
      average: bad ? b.average : a,
      handicap: hcp,
    };
    setRows((p) => p.map((x) => (x.id === b.id ? next : x)));
    await supabase
      .from("entry_bowlers")
      .update({ name: next.name, average: next.average, handicap: next.handicap })
      .eq("id", b.id);
    const team = (byEntry.get(b.entry_id) ?? []).map((x) => (x.id === b.id ? next : x));
    const total = team.reduce((s, x) => s + Number(x.handicap ?? 0), 0);
    await supabase.from("entries").update({ locked_handicap: total }).eq("id", b.entry_id);
    setEnts((p) => p.map((e) => (e.id === b.entry_id ? { ...e, locked_handicap: total } : e)));
  }

  const costOf = (b: Buy) => {
    const p = pots.find((x) => x.id === b.side_pot_id);
    return p ? Number(p.buy_in) * b.quantity : 0;
  };

  /** Mark one side pot buy-in paid or unpaid. */
  async function toggleBuyPaid(b: Buy) {
    const v = !b.paid;
    setSold((p) => p.map((s) => (s.id === b.id ? { ...s, paid: v } : s)));
    const { error } = await supabase.from("side_pot_entries").update({ paid: v }).eq("id", b.id);
    if (error) setSold((p) => p.map((s) => (s.id === b.id ? { ...s, paid: !v } : s)));
  }

  /** Everything this team owes, entry and every bowler's side action, paid (or back to unpaid). */
  async function setAllPaid(e: Entry, v: boolean) {
    setEnts((p) => p.map((x) => (x.id === e.id ? { ...x, paid: v } : x)));
    setSold((p) => p.map((s) => (s.entry_id === e.id ? { ...s, paid: v } : s)));
    await supabase.from("entries").update({ paid: v }).eq("id", e.id);
    const mine = sold.filter((s) => s.entry_id === e.id).map((s) => s.id);
    if (mine.length) await supabase.from("side_pot_entries").update({ paid: v }).in("id", mine);
  }

  async function togglePaid(e: Entry) {
    const v = !e.paid;
    setEnts((p) => p.map((x) => (x.id === e.id ? { ...x, paid: v } : x)));
    await supabase.from("entries").update({ paid: v }).eq("id", e.id);
  }

  async function toggleScratch(e: Entry) {
    const v = !e.scratch_division;
    setEnts((p) => p.map((x) => (x.id === e.id ? { ...x, scratch_division: v } : x)));
    await supabase.from("entries").update({ scratch_division: v }).eq("id", e.id);
  }

  async function setLane(e: Entry, lane: string) {
    const n = Number(lane);
    const v = lane.trim() === "" || Number.isNaN(n) ? null : n;
    setEnts((p) => p.map((x) => (x.id === e.id ? { ...x, lane: v } : x)));
    await supabase.from("entries").update({ lane: v }).eq("id", e.id);
  }

  // Compact on purpose: this page is a big grid, so rows are tight to fit more on screen.
  const cell = "px-1.5 py-0.5 text-[13px] leading-tight";
  const input = "rounded border border-white/20 bg-[var(--input-well)] px-1.5 py-0.5 text-[13px] text-white";
  const pill = (on: boolean) =>
    `rounded-full px-3 py-1.5 text-sm ${on ? "bg-accent font-bold text-black" : "bg-white/10"}`;

  return (
    <div className="mt-4">
      <div className="mb-2 flex flex-wrap gap-2">
        {squads.map((s, i) => (
          <button key={s.id} type="button" onClick={() => setSquadId(s.id)} className={pill(squadId === s.id)} style={squadPill(i, squadId === s.id)}>
            {s.label}
          </button>
        ))}
        <button type="button" onClick={() => setSquadId("all")} className={pill(squadId === "all")}>
          All
        </button>
        <div className="ml-auto flex items-center gap-1 text-sm">
          <button
            type="button"
            onClick={() => setOpenTeams(new Set(shown.map((x) => x.id)))}
            className="text-ink-soft rounded-full px-3 py-1 hover:text-ink"
          >
            Open all
          </button>
          <button
            type="button"
            onClick={() => setOpenTeams(new Set())}
            className="text-ink-soft rounded-full px-3 py-1 hover:text-ink"
          >
            Close all
          </button>
        </div>
        <div role="group" aria-label="View" className="flex gap-1 rounded-full border border-white/20 p-1">
          {([["signups", "Sign-ups"], ["payments", "Payments"]] as const).map(([m, label]) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={`rounded-full px-4 py-1 text-sm font-semibold ${
                mode === m ? "bg-ink text-canvas" : "text-ink-soft hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="text-ink-soft mb-2 text-xs">
        {pay
          ? "Payments: click a team to see its bowlers, tap DUE to mark an item paid, or All paid for a whole team."
          : "Sign-ups: click a team to see its bowlers, then tick the pots each bowler is in."}
      </p>

      <div className="overflow-x-auto">
        <table className="pin-checks compact w-full min-w-[900px] border-collapse text-left">
          <thead>
            <tr className="border-b border-white/20 text-[10px] uppercase leading-tight tracking-wide text-white/60">
              <th className={cell}>Bowler</th>
              <th className={cell}>Avg</th>
              <th className={cell}>Hdcp</th>
              <th className={cell}>Lane/Pos</th>
              {bowlerPots.map((p) => (
                <th key={p.id} className={`${cell} !px-0.5 text-center`}>
                  {p.name}
                  <span className="block opacity-60">${p.buy_in}</span>
                </th>
              ))}
              {pay && <th className={`${cell} text-right`}>Owed</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((e) => {
              const team = byEntry.get(e.id) ?? [];
              // Entry (plus scratch division) is one item; every pot buy-in is
              // its own item, paid separately.
              const fee = entryFee + (e.scratch_division ? scratchFee : 0);
              const mine = sold.filter((s) => s.entry_id === e.id);
              const teamItems = mine.filter((s) => s.bowler_slot == null);
              const teamDue = (e.paid ? 0 : fee) + teamItems.filter((s) => !s.paid).reduce((t, s) => t + costOf(s), 0);
              const allTotal = fee + mine.reduce((t, s) => t + costOf(s), 0);
              const allDue = (e.paid ? 0 : fee) + mine.filter((s) => !s.paid).reduce((t, s) => t + costOf(s), 0);
              const isOpen = openTeams.has(e.id);
              const bowlerPotCount = mine.filter((s) => s.bowler_slot != null).reduce((t, s) => t + s.quantity, 0);
              return (
                <Fragment key={e.id}>
                  <tr
                    className={`team-row border-t-2 border-white/25 bg-team-soft ${isOpen ? "" : "cursor-pointer hover:brightness-110"}`}
                    onClick={isOpen ? undefined : () => toggleTeam(e.id)}
                  >
                    <td className={`${cell} border-l-4 !border-l-team font-semibold`} colSpan={3}>
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          toggleTeam(e.id);
                        }}
                        aria-expanded={isOpen}
                        className="flex w-full items-center gap-1.5 py-0.5 text-left"
                        title={isOpen ? "Hide this team's bowlers" : "Show this team's bowlers"}
                      >
                        <svg
                          viewBox="0 0 16 16"
                          aria-hidden
                          className={`text-team h-4 w-4 shrink-0 transition-transform ${isOpen ? "rotate-90" : ""}`}
                        >
                          <path d="M6 3.5l5 4.5-5 4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        <span className="text-team text-[9px] font-bold uppercase tracking-wider">Team</span>
                        <span>{e.entry_name}</span>
                      </button>
                    </td>
                    <td className={cell}>
                      <input
                        defaultValue={e.lane ?? ""}
                        placeholder="Lane"
                        onBlur={(ev) => setLane(e, ev.target.value)}
                        onClick={(ev) => ev.stopPropagation()}
                        className={`${input} w-16`}
                      />
                    </td>
                    <td className={cell} colSpan={Math.max(1, bowlerPots.length)}>
                      {!isOpen ? (
                        <div className="flex items-center gap-3 whitespace-nowrap text-[12px]">
                          <span className="truncate font-medium">
                            {team.length
                              ? team.map((b) => b.name || `Bowler ${b.position}`).join("  ·  ")
                              : "No bowlers yet"}
                          </span>
                          <span className="text-ink-soft ml-auto shrink-0 text-[11px] font-normal">
                            {bowlerPotCount} side {bowlerPotCount === 1 ? "pot" : "pots"}
                            {teamItems.length ? ` + ${teamItems.length} team` : ""} · click to open
                          </span>
                        </div>
                      ) : (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 whitespace-nowrap text-[12px]">
                        {pay && (
                          <label className="flex items-center gap-1" title="Entry fee paid">
                            <input type="checkbox" checked={!!e.paid} onChange={() => togglePaid(e)} />
                            Entry ${fee} paid
                          </label>
                        )}
                        <label className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={!!e.scratch_division}
                            onChange={() => toggleScratch(e)}
                          />
                          Scratch
                        </label>
                        {teamPots.map((p) => {
                          const hit = buyOf(p.id, e.id, null);
                          return (
                            <span key={p.id} className="flex items-center gap-1">
                              <label className="flex items-center gap-1">
                                <input
                                  type="checkbox"
                                  checked={!!hit}
                                  onChange={(ev) => setQty(p, e.id, null, ev.target.checked ? 1 : 0)}
                                />
                                {p.name} ${p.buy_in}
                              </label>
                              {pay && hit && <PaidTag paid={!!hit.paid} onClick={() => toggleBuyPaid(hit)} />}
                            </span>
                          );
                        })}
                        {pay && (
                          <button
                            type="button"
                            onClick={() => setAllPaid(e, allDue > 0)}
                            className="rounded-full border border-white/20 px-2 py-px text-[11px] hover:border-white/40"
                          >
                            {allDue > 0 ? "All paid" : "Undo"}
                          </button>
                        )}
                      </div>
                      )}
                    </td>
                    {pay && (
                      <td className={`${cell} text-right font-semibold`}>
                        <Due due={teamDue} total={fee + teamItems.reduce((t, s) => t + costOf(s), 0)} />
                        <span className="text-ink-soft block whitespace-nowrap text-[10px] font-normal">
                          team {allDue ? `$${allDue} due / $${allTotal}` : `$${allTotal} paid`}
                        </span>
                      </td>
                    )}
                  </tr>
                  {isOpen && team.map((b) => (
                    <tr key={b.id} className="border-t border-white/10">
                      <td className={cell}>
                        <input
                          defaultValue={b.name ?? ""}
                          onBlur={(ev) => saveBowler(b, ev.target.value, String(b.average ?? ""))}
                          className={`${input} w-36`}
                        />
                      </td>
                      <td className={cell}>
                        <input
                          defaultValue={b.average ?? ""}
                          inputMode="numeric"
                          onBlur={(ev) => saveBowler(b, b.name ?? "", ev.target.value)}
                          className={`${input} w-14`}
                        />
                      </td>
                      <td className={`${cell} tabular-nums`}>{b.handicap ?? 0}</td>
                      <td className={`${cell} tabular-nums opacity-70`}>
                        {e.lane ?? "—"}/{b.position}
                      </td>
                      {bowlerPots.map((p) => {
                        const hit = buyOf(p.id, e.id, b.position);
                        return (
                          <td key={p.id} className={`${cell} !px-0.5 text-center`}>
                            {/* Box in the middle with a fixed slot either side, so every box
                                in a column lines up whether or not it has a paid tag. */}
                            <div className={pay ? "grid grid-cols-[2.1rem_auto_2.1rem] items-center justify-center gap-0.5" : "flex items-center justify-center"}>
                            {pay && <span aria-hidden />}
                            {p.allow_multiple ? (
                              <input
                                type="number"
                                min={0}
                                defaultValue={hit?.quantity ?? 0}
                                onBlur={(ev) => setQty(p, e.id, b.position, Number(ev.target.value))}
                                className={`${input} w-10 text-center`}
                              />
                            ) : (
                              <input
                                type="checkbox"
                                checked={!!hit}
                                onChange={(ev) => setQty(p, e.id, b.position, ev.target.checked ? 1 : 0)}
                              />
                            )}
                            {pay && (
                              <span className="flex justify-start">
                                {hit && <PaidTag paid={!!hit.paid} onClick={() => toggleBuyPaid(hit)} />}
                              </span>
                            )}
                            </div>
                          </td>
                        );
                      })}
                      {pay && (
                        <td className={`${cell} text-right font-semibold tabular-nums`}>
                          <Due
                            due={mine.filter((s) => s.bowler_slot === b.position && !s.paid).reduce((t, s) => t + costOf(s), 0)}
                            total={bowlerOwed(e.id, b.position)}
                          />
                        </td>
                      )}
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
/** A small paid / unpaid toggle for one item. */
function PaidTag({ paid, onClick }: { paid: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={paid ? "Paid — click to mark unpaid" : "Not paid — click to mark paid"}
      className={`w-[2.1rem] rounded-full py-px text-center text-[8px] font-semibold uppercase leading-tight ${
        paid ? "bg-money/20 text-money ring-1 ring-money/50" : "text-ink-soft ring-1 ring-white/25 hover:ring-white/50"
      }`}
    >
      {paid ? "✓ paid" : "due"}
    </button>
  );
}

/** What's still owed: green check when it's all in, otherwise the amount due. */
function Due({ due, total }: { due: number; total: number }) {
  if (!total) return <span className="text-ink-soft">—</span>;
  if (!due) return <span className="text-money">✓ ${total}</span>;
  return (
    <span className="text-warning">
      ${due} due{due !== total ? <span className="text-ink-soft font-normal"> of ${total}</span> : null}
    </span>
  );
}
