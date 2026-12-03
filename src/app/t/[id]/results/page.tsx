import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import TournamentInfo from "@/components/tournament-info";
import PotRecap from "@/app/host/tournaments/[id]/pot-recap";
import { tournamentMetadata } from "@/lib/tournamentMeta";

export const revalidate = 0;

type Row = {
  entry_id: string;
  entry_name: string;
  squad_label: string | null;
  games_played: number;
  scratch_total: number;
  baker_total: number;
  handicap_total: number;
};

const money = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

/** Step 5 for bowlers: final standings with prize money, then side action winners. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return tournamentMetadata(id, "results");
}

export default async function ResultsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const [{ data: t }, { data: standings }, { data: payouts }] = await Promise.all([
    supabase.from("tournaments").select("id,name,status,games_per_squad,baker_games").eq("id", id).maybeSingle(),
    supabase.from("standings").select("*").eq("tournament_id", id).order("handicap_total", { ascending: false }),
    supabase.from("tournament_payouts").select("position,amount").eq("tournament_id", id).order("position"),
  ]);

  if (!t) {
    return (
      <main className="mx-auto max-w-lg px-4 py-16 text-center">
        <p className="text-ink-soft">Tournament not found.</p>
      </main>
    );
  }

  const rows = ((standings as Row[]) ?? []).filter((r) => Number(r.games_played) > 0 || Number(r.baker_total) > 0);
  const payFor = new Map(((payouts as { position: number; amount: number }[]) ?? []).map((p) => [p.position, Number(p.amount)]));
  const done = t.status === "completed";

  return (
    <main className="mx-auto min-h-screen w-full max-w-3xl px-4 pb-24 pt-6 sm:px-6">
      <p className="text-accent text-xs font-semibold uppercase tracking-[0.2em]">Results &amp; payouts</p>
      <h1 className="font-display mb-5 text-4xl leading-tight">{t.name}</h1>

      <TournamentInfo tournamentId={id} collapsed />

      {!done && (
        <p className="bg-warning/15 text-warning mb-5 rounded-xl px-4 py-3 text-sm font-semibold">
          These aren&apos;t final yet. Results are confirmed once the tournament is marked completed.{" "}
          <Link href={`/t/${id}`} className="underline">Live standings →</Link>
        </p>
      )}

      <section className="glass-panel mb-6">
        <h2 className="font-display mb-3 text-2xl">Final standings</h2>
        {rows.length ? (
          <table className="zebra w-full text-sm">
            <thead>
              <tr className="text-ink-soft text-left text-xs uppercase">
                <th className="py-2 pr-2">Place</th>
                <th className="py-2 pr-2">Team</th>
                <th className="py-2 pr-2 text-right">Scratch</th>
                <th className="py-2 pr-2 text-right">Total</th>
                <th className="py-2 text-right">Won</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const won = payFor.get(i + 1);
                return (
                  <tr key={r.entry_id} className={won ? "font-semibold" : ""}>
                    <td className="font-score py-2 pr-2">{i + 1}</td>
                    <td className="py-2 pr-2">
                      {r.entry_name}
                      {r.squad_label && <span className="text-ink-soft text-xs"> · {r.squad_label}</span>}
                    </td>
                    <td className="font-score py-2 pr-2 text-right">{Number(r.scratch_total) + Number(r.baker_total)}</td>
                    <td className="font-score py-2 pr-2 text-right">{Math.round(Number(r.handicap_total))}</td>
                    <td className={`font-score py-2 text-right ${won ? "text-money" : "text-ink-soft"}`}>
                      {won ? money(won) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="text-ink-soft text-sm">No scores yet.</p>
        )}
      </section>

      <section className="glass-panel">
        <h2 className="font-display mb-3 text-2xl">Side action winners</h2>
        <PotRecap tournamentId={id} gamesPerSquad={t.games_per_squad ?? 3} bakerGames={t.baker_games ?? 0} publicView />
      </section>
    </main>
  );
}
