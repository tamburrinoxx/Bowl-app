"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Row = Record<string, unknown>;

/** Drop the columns the database fills in itself, so a row can be inserted again. */
function strip(row: Row, ...extra: string[]): Row {
  const out: Row = { ...row };
  for (const k of ["id", "created_at", ...extra]) delete out[k];
  return out;
}

const FIRST = ["Alex", "Sam", "Jordan", "Casey", "Riley", "Morgan", "Taylor", "Jamie", "Drew", "Quinn", "Reese", "Avery"];
const LAST = ["Pinwell", "Strike", "Gutterson", "Spareman", "Hook", "Lane", "Rack", "Turkey", "Split", "Ballard", "Frame", "Kingpin"];

/**
 * Makes a private practice copy of this tournament for a dry run: every
 * setting, squad, side pot, payout and stage, the real teams (unlinked from
 * their profiles, so practice scores never reach anyone's career), plus
 * made-up teams to fill the field. Scores, pot sales and brackets are not
 * copied: entering those is the point of the practice run.
 */
export default function TestCopyPanel({
  tournamentId,
  isPractice,
}: {
  tournamentId: string;
  isPractice: boolean;
}) {
  const supabase = createClient();
  const router = useRouter();
  const [includeReal, setIncludeReal] = useState(true);
  const [extraTeams, setExtraTeams] = useState("9");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [squadList, setSquadList] = useState<{ id: string; label: string }[]>([]);
  // "" spreads the made-up teams across every squad; a squad id puts them all there.
  const [fillSquad, setFillSquad] = useState("");

  useEffect(() => {
    if (isPractice) return;
    supabase
      .from("squads").select("id,label").eq("tournament_id", tournamentId).order("starts_at")
      .then(({ data }) => setSquadList((data as { id: string; label: string }[]) ?? []));
    // Load once per tournament; the client isn't a stable dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tournamentId, isPractice]);

  if (isPractice) {
    return (
      <p className="text-ink-soft text-sm">
        This is a practice copy. It isn&apos;t listed publicly and signups are closed. Delete it
        from <Link href="/host/tournaments" className="text-accent">Your tournaments</Link> when
        you&apos;re done.
      </p>
    );
  }

  async function makeCopy() {
    setBusy(true);
    setMsg(null);
    let newId: string | null = null;
    try {
      const { data: t, error: tErr } = await supabase
        .from("tournaments").select("*").eq("id", tournamentId).single();
      if (tErr || !t) throw new Error(tErr?.message ?? "Couldn't read the tournament.");
      const src = t as Row;

      const [squads, pots, payouts, stages, entries] = await Promise.all([
        supabase.from("squads").select("*").eq("tournament_id", tournamentId).order("starts_at"),
        supabase.from("side_pots").select("*").eq("tournament_id", tournamentId),
        supabase.from("tournament_payouts").select("*").eq("tournament_id", tournamentId),
        supabase.from("tournament_stages").select("*").eq("tournament_id", tournamentId),
        supabase.from("entries").select("*").eq("tournament_id", tournamentId),
      ]);
      for (const r of [squads, pots, payouts, stages, entries]) if (r.error) throw new Error(r.error.message);

      const { data: copy, error: cErr } = await supabase
        .from("tournaments")
        .insert({
          ...strip(src, "join_code"),
          name: `PRACTICE · ${src.name as string}`,
          status: "draft",
          is_private: true,
          signups_open: false,
          check_in_locked: false,
        })
        .select("id")
        .single();
      if (cErr || !copy) throw new Error(cErr?.message ?? "Couldn't create the copy.");
      newId = (copy as { id: string }).id;
      const copyId = newId;
      const withT = (rows: Row[] | null) => (rows ?? []).map((r) => ({ ...strip(r), tournament_id: copyId }));

      // Squads first, keeping a map so entries land in the matching new squad.
      const squadMap = new Map<string, string>();
      const oldSquads = (squads.data ?? []) as Row[];
      if (oldSquads.length) {
        const { data: made, error } = await supabase.from("squads").insert(withT(oldSquads)).select("id");
        if (error) throw new Error(`squads: ${error.message}`);
        (made ?? []).forEach((m, i) => squadMap.set(oldSquads[i].id as string, (m as { id: string }).id));
      }

      for (const [label, rows, table] of [
        ["side pots", pots.data, "side_pots"],
        ["payouts", payouts.data, "tournament_payouts"],
        ["stages", stages.data, "tournament_stages"],
      ] as const) {
        if (rows?.length) {
          const { error } = await supabase.from(table).insert(withT(rows as Row[]));
          if (error) throw new Error(`${label}: ${error.message}`);
        }
      }

      const size = Math.max(1, Number(src.entry_size) || 1);
      const base = Number(src.handicap_base) || 220;
      const pct = Number(src.handicap_percent) || 0.9;
      const hcp = (avg: number, n: number) => Math.max(0, Math.floor((base * n - avg) * pct));
      const squadIds = fillSquad && squadMap.has(fillSquad)
        ? [squadMap.get(fillSquad)!]
        : [...squadMap.values()];
      const entryType = size === 1 ? "single" : size === 2 ? "doubles" : "team";

      type NewEntry = { entry: Row; bowlers: Row[]; real: boolean };
      const toMake: NewEntry[] = [];

      if (includeReal) {
        const real = (entries.data ?? []) as Row[];
        const { data: rb, error } = real.length
          ? await supabase.from("entry_bowlers").select("*").in("entry_id", real.map((e) => e.id as string))
          : { data: [], error: null };
        if (error) throw new Error(`bowlers: ${error.message}`);
        for (const e of real) {
          toMake.push({
            real: true,
            entry: {
              ...strip(e, "verified_by"),
              tournament_id: copyId,
              squad_id: e.squad_id ? (squadMap.get(e.squad_id as string) ?? null) : null,
              lane: null,
              lane_locked: false,
              paid: false,
              verification_status: "pending",
            },
            bowlers: ((rb ?? []) as Row[])
              .filter((b) => b.entry_id === e.id)
              // Unlinked from real profiles so practice scores stay out of careers.
              .map((b) => ({ ...strip(b, "entry_id"), bowler_id: null })),
          });
        }
      }

      const extra = Math.max(0, Math.min(40, Math.floor(Number(extraTeams) || 0)));
      for (let i = 0; i < extra; i++) {
        const bowlers = Array.from({ length: size }, (_, j) => {
          const avg = 160 + Math.floor(Math.random() * 66);
          return {
            position: j + 1,
            name: `${FIRST[(i + j * 5) % FIRST.length]} ${LAST[(i * 3 + j) % LAST.length]}`,
            average: avg,
            handicap: hcp(avg, 1),
            bowler_id: null,
          };
        });
        const teamAvg = bowlers.reduce((s, b) => s + b.average, 0);
        toMake.push({
          real: false,
          entry: {
            tournament_id: copyId,
            entry_name: size === 1 ? bowlers[0].name : `Practice Team ${i + 1}`,
            entry_type: entryType,
            squad_id: squadIds.length ? squadIds[i % squadIds.length] : null,
            locked_average: teamAvg,
            locked_handicap: hcp(teamAvg, size),
          },
          bowlers,
        });
      }

      // Real and made-up teams carry different columns, so each is its own
      // batch, and any column a row leaves out takes the database default.
      for (const batch of [toMake.filter((m) => m.real), toMake.filter((m) => !m.real)]) {
        if (!batch.length) continue;
        const { data: made, error } = await supabase
          .from("entries").insert(batch.map((m) => m.entry), { defaultToNull: false }).select("id");
        if (error) throw new Error(`entries: ${error.message}`);
        const bowlerRows = (made ?? []).flatMap((m, i) =>
          batch[i].bowlers.map((b) => ({ ...b, entry_id: (m as { id: string }).id })),
        );
        if (bowlerRows.length) {
          const { error: bErr } = await supabase
            .from("entry_bowlers").insert(bowlerRows, { defaultToNull: false });
          if (bErr) throw new Error(`bowlers: ${bErr.message}`);
        }
      }

      router.push(`/host/tournaments/${copyId}`);
    } catch (e) {
      // Don't leave a half-made copy behind; deleting the tournament takes
      // its squads, pots and entries with it.
      let cleaned = true;
      if (newId) {
        const { error } = await supabase.from("tournaments").delete().eq("id", newId);
        cleaned = !error;
      }
      setMsg(
        `Practice copy failed: ${e instanceof Error ? e.message : String(e)}.` +
          (newId && !cleaned ? " A partial copy was left behind; delete it from Your tournaments." : " Nothing was left behind."),
      );
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-ink-soft text-sm">
        Make a private practice copy for a dry run: every setting, squad, side pot and payout, with
        no scores. The real tournament isn&apos;t touched. The copy isn&apos;t listed publicly, signups
        are closed, and copied bowlers are unlinked from their profiles so practice scores never
        reach their careers.
      </p>
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <label className="text-ink flex items-center gap-2">
          <input type="checkbox" checked={includeReal} onChange={(e) => setIncludeReal(e.target.checked)} />
          Include the real teams
        </label>
        <label className="text-ink flex items-center gap-2">
          Add
          <input
            type="number"
            min={0}
            max={40}
            value={extraTeams}
            onChange={(e) => setExtraTeams(e.target.value)}
            className="glass-input font-score w-16 px-2 py-1 text-center text-ink"
          />
          made-up teams
        </label>
        {squadList.length > 1 && (
          <label className="text-ink flex items-center gap-2">
            into
            <select
              value={fillSquad}
              onChange={(e) => setFillSquad(e.target.value)}
              className="glass-input px-2 py-1 text-ink"
            >
              <option value="">every squad, evenly</option>
              {squadList.map((q) => (
                <option key={q.id} value={q.id}>{q.label}</option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          onClick={makeCopy}
          disabled={busy}
          className="rounded bg-accent px-4 py-2 font-bold text-black disabled:opacity-40"
        >
          {busy ? "Copying…" : "Make practice copy"}
        </button>
      </div>
      {msg && <p className="text-sm text-red-400">{msg}</p>}
    </div>
  );
}
