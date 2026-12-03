"use client";

import { useEffect, useMemo, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { squadPill } from "@/lib/squadColors";

type Pot = {
  id: string;
  name: string;
  pot_type: string;
  buy_in: number;
  scoring: string;
  participant: "bowler" | "team";
  allow_multiple: boolean;
};
type Team = {
  id: string;
  name: string;
  squad_id: string | null;
  bowlers: { slot: number; name: string | null }[];
};
type Form = {
  tournament: { id: string; name: string; open: boolean } | null;
  pots: Pot[];
  squads: { id: string; label: string }[];
  teams: Team[];
};
type Mine = { pot_id: string; qty: number; paid: boolean; team: boolean };

const money = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

/**
 * Bowler-facing side action sign-up: pick your name, tick your pots, see what
 * to bring to the desk. Saves through the submit_side_action database
 * function, so it only works while the host has sign-up switched on, and
 * anything already paid can't be changed here.
 */
export default function SideActionForm({ tournamentId }: { tournamentId: string }) {
  const supabase = useMemo(
    () =>
      createBrowserClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      ),
    [],
  );

  const [form, setForm] = useState<Form | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [squadId, setSquadId] = useState<string | null>(null);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [slot, setSlot] = useState<number | null>(null);
  const [mine, setMine] = useState<Mine[]>([]);
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  // ?preview=1: built from the tournament's own tables, always "open", and
  // nothing is saved. Lets the host see the bowler's screens before going live.
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    (async () => {
      if (new URLSearchParams(window.location.search).get("preview") === "1") {
        const f = await loadPreview();
        if (!f) {
          setLoadError("Preview couldn't load this tournament.");
          return;
        }
        setPreview(true);
        setForm(f);
        if (f.squads.length === 1) setSquadId(f.squads[0].id);
        return;
      }
      const { data, error: err } = await supabase.rpc("side_action_form", { p_tournament: tournamentId });
      if (err || !data) {
        setLoadError("This sign-up page isn't set up yet. Please see the desk.");
        return;
      }
      const f = data as Form;
      setForm(f);
      if (f.squads.length === 1) setSquadId(f.squads[0].id);
    })();
    // loadPreview only reads; it doesn't need to re-run on its own identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, tournamentId]);

  /** Preview: read the same things the sign-up function returns, straight from the tables. */
  async function loadPreview(): Promise<Form | null> {
    const [{ data: t }, { data: pots }, { data: squads }, { data: entries }] = await Promise.all([
      supabase.from("tournaments").select("id,name").eq("id", tournamentId).maybeSingle(),
      supabase
        .from("side_pots")
        .select("id,name,pot_type,buy_in,scoring,participant,allow_multiple")
        .eq("tournament_id", tournamentId)
        .order("sort_order"),
      supabase.from("squads").select("id,label,starts_at").eq("tournament_id", tournamentId).order("starts_at"),
      supabase.from("entries").select("id,entry_name,squad_id").eq("tournament_id", tournamentId).order("entry_name"),
    ]);
    if (!t) return null;
    const ids = ((entries as { id: string }[]) ?? []).map((e) => e.id);
    const { data: bowlers } = await supabase
      .from("entry_bowlers")
      .select("entry_id,position,name")
      .in("entry_id", ids.length ? ids : ["none"]);
    const bl = (bowlers as { entry_id: string; position: number; name: string | null }[]) ?? [];
    return {
      tournament: { id: t.id as string, name: t.name as string, open: true },
      pots: ((pots as Pot[]) ?? []).map((p) => ({
        ...p,
        participant: p.participant === "team" ? "team" : "bowler",
        allow_multiple: !!p.allow_multiple,
      })),
      squads: (squads as { id: string; label: string }[]) ?? [],
      teams: ((entries as { id: string; entry_name: string; squad_id: string | null }[]) ?? []).map((e) => ({
        id: e.id,
        name: e.entry_name,
        squad_id: e.squad_id,
        bowlers: bl
          .filter((b) => b.entry_id === e.id)
          .sort((a, b) => a.position - b.position)
          .map((b) => ({ slot: b.position, name: b.name })),
      })),
    };
  }

  const team = form?.teams.find((t) => t.id === teamId) ?? null;
  const bowler = team?.bowlers.find((b) => b.slot === slot) ?? null;
  const potById = useMemo(() => new Map((form?.pots ?? []).map((p) => [p.id, p])), [form]);
  const paidPot = (potId: string) => mine.find((m) => m.pot_id === potId && m.paid);

  async function chooseBowler(s: number) {
    if (!teamId) return;
    setSlot(s);
    setError(null);
    setDone(false);
    if (preview) {
      setMine([]);
      setPicks({});
      return;
    }
    const { data } = await supabase.rpc("side_action_mine", {
      p_tournament: tournamentId,
      p_entry: teamId,
      p_slot: s,
    });
    const list = (data as Mine[]) ?? [];
    setMine(list);
    setPicks(Object.fromEntries(list.map((m) => [m.pot_id, m.qty])));
  }

  async function submit() {
    if (!teamId || slot == null || !form) return;
    setBusy(true);
    setError(null);
    const payload = form.pots.map((p) => ({ pot_id: p.id, qty: picks[p.id] ?? 0 }));
    if (preview) {
      // Nothing is saved in preview; show the confirmation from the picks.
      setMine(
        form.pots
          .filter((p) => (picks[p.id] ?? 0) > 0)
          .map((p) => ({ pot_id: p.id, qty: picks[p.id], paid: false, team: p.participant === "team" })),
      );
      setBusy(false);
      setDone(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    const { data, error: err } = await supabase.rpc("submit_side_action", {
      p_tournament: tournamentId,
      p_entry: teamId,
      p_slot: slot,
      p_picks: payload,
    });
    setBusy(false);
    if (err) {
      setError(err.message || "That didn't save. Please try again or see the desk.");
      return;
    }
    const list = (data as Mine[]) ?? [];
    setMine(list);
    setPicks(Object.fromEntries(list.map((m) => [m.pot_id, m.qty])));
    setDone(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function startOver() {
    setTeamId(null);
    setSlot(null);
    setMine([]);
    setPicks({});
    setDone(false);
    setError(null);
  }

  if (loadError) return <Notice title="Side action">{loadError}</Notice>;
  if (!form) return <p className="text-ink-soft py-10 text-center">Loading…</p>;
  if (!form.tournament) return <Notice title="Side action">Tournament not found.</Notice>;
  if (!form.tournament.open) {
    return (
      <Notice title={form.tournament.name}>
        Side action sign-up isn&apos;t open right now. Please see the desk.
      </Notice>
    );
  }

  const header = (
    <header className="mb-5">
      {preview && (
        <p className="bg-warning/20 text-warning mb-3 rounded-lg px-3 py-2 text-xs font-semibold">
          Preview — this is what bowlers see. Nothing you pick here is saved.
        </p>
      )}
      <p className="text-accent text-xs font-semibold uppercase tracking-[0.2em]">Side action sign-up</p>
      <h1 className="font-display text-3xl leading-tight">{form.tournament.name}</h1>
    </header>
  );

  // Step 1: squad (if more than one) and team.
  if (!team) {
    const teams = form.teams.filter((t) => !squadId || t.squad_id === squadId);
    return (
      <div>
        {header}
        {form.squads.length > 1 && (
          <>
            <p className="mb-2 text-sm font-semibold">Which squad are you bowling?</p>
            <div className="mb-5 flex flex-wrap gap-2">
              {form.squads.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSquadId(s.id)}
                  className="rounded-full px-4 py-2 text-base"
                  style={squadPill(i, squadId === s.id)}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </>
        )}
        {(squadId || form.squads.length <= 1) && (
          <>
            <p className="mb-2 text-sm font-semibold">Find your team</p>
            <div className="space-y-2">
              {teams.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTeamId(t.id)}
                  className="glass-panel w-full !p-4 text-left"
                >
                  <span className="block text-lg font-bold">{t.name}</span>
                  <span className="text-ink-soft block text-sm">
                    {t.bowlers.map((b) => b.name).filter(Boolean).join(" · ")}
                  </span>
                </button>
              ))}
              {!teams.length && <p className="text-ink-soft text-sm">No teams in this squad yet.</p>}
            </div>
          </>
        )}
      </div>
    );
  }

  // Step 2: which bowler are you.
  if (!bowler) {
    return (
      <div>
        {header}
        <button type="button" onClick={startOver} className="text-ink-soft mb-4 text-sm underline">
          ← Not your team?
        </button>
        <p className="mb-1 text-lg font-bold">{team.name}</p>
        <p className="mb-3 text-sm font-semibold">Who are you?</p>
        <div className="space-y-2">
          {team.bowlers.map((b) => (
            <button
              key={b.slot}
              type="button"
              onClick={() => chooseBowler(b.slot)}
              className="glass-panel w-full !p-4 text-left text-lg font-bold"
            >
              {b.name || `Bowler ${b.slot}`}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const bowlerPots = form.pots.filter((p) => p.participant !== "team");
  const teamPots = form.pots.filter((p) => p.participant === "team");
  const lineCost = (p: Pot) => Number(p.buy_in) * (picks[p.id] ?? 0);
  const toBring = form.pots.filter((p) => !paidPot(p.id)).reduce((t, p) => t + lineCost(p), 0);
  const paidTotal = mine.filter((m) => m.paid).reduce((t, m) => t + Number(potById.get(m.pot_id)?.buy_in ?? 0) * m.qty, 0);
  // Changes apply to the latest count, so quick repeated taps all register.
  const bump = (id: string, by: number) =>
    setPicks((prev) => ({ ...prev, [id]: Math.max(0, Math.min(20, (prev[id] ?? 0) + by)) }));
  const toggle = (id: string) => setPicks((prev) => ({ ...prev, [id]: prev[id] ? 0 : 1 }));

  // Step 4: confirmation.
  if (done) {
    const unpaid = mine.filter((m) => !m.paid && m.qty > 0);
    return (
      <div>
        {header}
        <div className="glass-panel text-center">
          <p className="text-ink-soft text-sm">{bowler.name} · {team.name}</p>
          <p className="mt-2 text-sm font-semibold uppercase tracking-wide">Bring to the desk</p>
          <p className="font-score text-money text-6xl">{money(toBring)}</p>
          {paidTotal > 0 && <p className="text-ink-soft mt-1 text-sm">Already paid: {money(paidTotal)}</p>}
          <ul className="mt-4 space-y-1 text-left text-base">
            {unpaid.map((m) => {
              const p = potById.get(m.pot_id);
              if (!p) return null;
              return (
                <li key={m.pot_id} className="flex justify-between border-b border-white/10 py-1">
                  <span>
                    {p.name}
                    {m.qty > 1 ? ` ×${m.qty}` : ""}
                    {m.team ? <span className="text-team text-xs font-bold"> TEAM</span> : null}
                  </span>
                  <span className="font-score">{money(Number(p.buy_in) * m.qty)}</span>
                </li>
              );
            })}
            {!unpaid.length && <li className="text-ink-soft text-center">Nothing new to pay.</li>}
          </ul>
          <p className="text-ink-soft mt-4 text-xs">Show this screen when you pay.</p>
        </div>
        <div className="mt-4 flex gap-3">
          <button type="button" onClick={() => setDone(false)} className="flex-1 rounded-xl border border-white/25 py-3 font-semibold">
            Change my picks
          </button>
          <button type="button" onClick={startOver} className="flex-1 rounded-xl border border-white/25 py-3 font-semibold">
            Done
          </button>
        </div>
      </div>
    );
  }

  // Step 3: pick pots.
  const potRow = (p: Pot) => {
    const locked = !!paidPot(p.id);
    const qty = picks[p.id] ?? 0;
    return (
      <div key={p.id} className="flex items-center gap-3 border-b border-white/10 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-base font-bold">{p.name}</p>
          <p className="text-ink-soft text-sm">
            {money(Number(p.buy_in))}
            {p.allow_multiple ? " each" : ""} · {p.scoring}
          </p>
        </div>
        {locked ? (
          <span className="text-money text-sm font-semibold">✓ paid{qty > 1 ? ` ×${qty}` : ""}</span>
        ) : p.allow_multiple ? (
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => bump(p.id, -1)} className="h-11 w-11 rounded-full border border-white/25 text-xl" aria-label={`One less ${p.name}`}>−</button>
            <span className="font-score w-6 text-center text-xl">{qty}</span>
            <button type="button" onClick={() => bump(p.id, 1)} className="h-11 w-11 rounded-full border border-white/25 text-xl" aria-label={`One more ${p.name}`}>+</button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => toggle(p.id)}
            aria-pressed={!!qty}
            className={`h-11 min-w-[5.5rem] rounded-full px-4 text-sm font-bold ${
              qty ? "bg-accent text-black" : "border border-white/25"
            }`}
          >
            {qty ? "✓ In" : "Add"}
          </button>
        )}
      </div>
    );
  };

  return (
    <div>
      {header}
      <button type="button" onClick={() => setSlot(null)} className="text-ink-soft mb-3 text-sm underline">
        ← Not {bowler.name}?
      </button>
      <p className="text-xl font-bold">{bowler.name}</p>
      <p className="text-ink-soft mb-4 text-sm">{team.name}</p>

      {bowlerPots.length > 0 && (
        <section className="glass-panel mb-4 !py-2">
          <p className="pt-2 text-xs font-semibold uppercase tracking-wide">Your side action</p>
          {bowlerPots.map(potRow)}
        </section>
      )}
      {teamPots.length > 0 && (
        <section className="glass-panel mb-4 !py-2">
          <p className="text-team pt-2 text-xs font-semibold uppercase tracking-wide">For the whole team (Baker)</p>
          <p className="text-ink-soft text-xs">One per team. Anyone on the team can add it.</p>
          {teamPots.map(potRow)}
        </section>
      )}

      {error && <p className="mb-3 text-sm font-semibold text-red-400">{error}</p>}

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-canvas-alt px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-lg items-center gap-3">
          <div className="flex-1">
            <p className="text-ink-soft text-xs uppercase tracking-wide">Bring to the desk</p>
            <p className="font-score text-money text-2xl leading-none">{money(toBring)}</p>
          </div>
          <button
            type="button"
            onClick={submit}
            disabled={busy}
            className="rounded-xl bg-[var(--flame)] px-6 py-3 text-base font-bold text-[var(--on-flame)] disabled:opacity-40"
          >
            {busy ? "Saving…" : "Submit"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="glass-panel mt-10 text-center">
      <h1 className="font-display mb-2 text-2xl">{title}</h1>
      <p className="text-ink-soft">{children}</p>
    </div>
  );
}
