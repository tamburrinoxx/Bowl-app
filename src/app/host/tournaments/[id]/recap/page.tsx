import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { squadPill, squadText } from "@/lib/squadColors";
import PrintButton from "./print-button";

export const revalidate = 0;

type Entry = {
  id: string;
  entry_name: string;
  lane: number | null;
  paid: boolean | null;
  squad_id: string | null;
  scratch_division: boolean | null;
};
type Bowler = { entry_id: string; position: number; name: string | null };
type Pot = {
  id: string;
  name: string;
  pot_type: string;
  buy_in: number;
  scoring: string;
  participant: string | null;
};
type Buy = {
  side_pot_id: string;
  entry_id: string;
  bowler_slot: number | null;
  quantity: number;
  paid: boolean | null;
};

const money = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

/**
 * Everything each team and bowler is in, and what's paid, on one sheet to
 * check against the desk's paper or read back to a captain. A second section
 * lists every pot's players and count, to cross-check from the other side.
 */
export default async function RecapPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ squad?: string }>;
}) {
  const { id } = await params;
  const { squad: squadFilter } = await searchParams;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: tournament } = await supabase
    .from("tournaments")
    .select("id,name,host_id,entry_fee,scratch_fee")
    .eq("id", id)
    .single();
  // Payments and side action are the host's business only.
  if (!tournament || tournament.host_id !== user.id) redirect("/host/tournaments");

  const [{ data: entryData }, { data: squadData }, { data: potData }] = await Promise.all([
    supabase
      .from("entries")
      .select("id,entry_name,lane,paid,squad_id,scratch_division")
      .eq("tournament_id", id),
    supabase.from("squads").select("id,label,starts_at").eq("tournament_id", id).order("starts_at"),
    supabase
      .from("side_pots")
      .select("id,name,pot_type,buy_in,scoring,participant")
      .eq("tournament_id", id)
      .order("sort_order"),
  ]);
  const allEntries = (entryData as Entry[]) ?? [];
  const squads = (squadData as { id: string; label: string }[]) ?? [];
  const pots = (potData as Pot[]) ?? [];
  const ids = allEntries.length ? allEntries.map((e) => e.id) : ["none"];

  const [{ data: bowlerData }, { data: buyData }] = await Promise.all([
    supabase.from("entry_bowlers").select("entry_id,position,name").in("entry_id", ids),
    supabase
      .from("side_pot_entries")
      .select("side_pot_id,entry_id,bowler_slot,quantity,paid")
      .in("side_pot_id", pots.length ? pots.map((p) => p.id) : ["none"]),
  ]);
  const bowlers = (bowlerData as Bowler[]) ?? [];
  const buys = ((buyData as Buy[]) ?? []).filter((b) => b.quantity > 0);

  const squadIndex = new Map(squads.map((s, i) => [s.id, i]));
  const squadLabel = new Map(squads.map((s) => [s.id, s.label]));
  const potById = new Map(pots.map((p) => [p.id, p]));
  const entryFee = Number(tournament.entry_fee ?? 0);
  const scratchFee = Number(tournament.scratch_fee ?? 0);

  const entries = allEntries
    .filter((e) => !squadFilter || e.squad_id === squadFilter)
    .sort(
      (a, b) =>
        (squadIndex.get(a.squad_id ?? "") ?? 99) - (squadIndex.get(b.squad_id ?? "") ?? 99) ||
        (a.lane ?? 9999) - (b.lane ?? 9999) ||
        a.entry_name.localeCompare(b.entry_name),
    );
  const inView = new Set(entries.map((e) => e.id));

  const bowlerName = (entryId: string, slot: number | null) =>
    bowlers.find((b) => b.entry_id === entryId && b.position === slot)?.name ?? `Bowler ${slot ?? ""}`;
  const cost = (b: Buy) => Number(potById.get(b.side_pot_id)?.buy_in ?? 0) * b.quantity;
  const potLabel = (b: Buy) => {
    const p = potById.get(b.side_pot_id);
    if (!p) return "Unknown pot";
    return b.quantity > 1 ? `${p.name} ×${b.quantity}` : p.name;
  };

  // Totals for the whole view, to tie out against the cash box.
  let grandTotal = 0;
  let grandPaid = 0;
  for (const e of entries) {
    const fee = entryFee + (e.scratch_division ? scratchFee : 0);
    grandTotal += fee;
    if (e.paid) grandPaid += fee;
  }
  for (const b of buys) {
    if (!inView.has(b.entry_id)) continue;
    grandTotal += cost(b);
    if (b.paid) grandPaid += cost(b);
  }

  const paidMark = (paid: boolean | null | undefined) =>
    paid ? (
      <span className="text-money font-semibold">✓ paid</span>
    ) : (
      <span className="text-warning font-semibold">due</span>
    );

  return (
    <main className="recap mx-auto w-full max-w-5xl px-4 pb-24 pt-6">
      <div className="no-print flex flex-wrap items-center gap-3">
        <Link href={`/host/tournaments/${id}/roster`} className="text-sm underline opacity-60">
          Back to roster
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <PrintButton />
        </div>
      </div>

      <h1 className="font-display mt-3 text-3xl">{tournament.name} — Side action recap</h1>
      <p className="text-ink-soft mt-1 text-sm">
        {squadFilter ? squadLabel.get(squadFilter) : "All squads"} · {entries.length} entries ·{" "}
        <span className="text-ink">{money(grandTotal)} taken in</span> ·{" "}
        <span className="text-money">{money(grandPaid)} paid</span>
        {grandTotal > grandPaid && (
          <>
            {" "}· <span className="text-warning">{money(grandTotal - grandPaid)} still due</span>
          </>
        )}
      </p>

      {squads.length > 1 && (
        <div className="no-print mt-4 flex flex-wrap gap-2">
          <Link
            href={`/host/tournaments/${id}/recap`}
            className={`rounded-full px-3 py-1.5 text-sm ${!squadFilter ? "bg-accent font-bold text-black" : "bg-white/10"}`}
          >
            All
          </Link>
          {squads.map((s, i) => (
            <Link
              key={s.id}
              href={`/host/tournaments/${id}/recap?squad=${s.id}`}
              className="rounded-full px-3 py-1.5 text-sm"
              style={squadPill(i, squadFilter === s.id)}
            >
              {s.label}
            </Link>
          ))}
        </div>
      )}

      <nav className="no-print text-ink-soft mt-4 flex gap-4 text-sm">
        <a href="#by-team" className="underline">By team</a>
        <a href="#by-pot" className="underline">By pot</a>
      </nav>

      <h2 id="by-team" className="font-display mt-8 text-2xl">By team</h2>
      <div className="mt-3 space-y-4">
        {entries.map((e) => {
          const fee = entryFee + (e.scratch_division ? scratchFee : 0);
          const mine = buys.filter((b) => b.entry_id === e.id);
          const teamBuys = mine.filter((b) => b.bowler_slot == null);
          const slots = [
            ...new Set([
              ...bowlers.filter((b) => b.entry_id === e.id).map((b) => b.position),
              ...mine.filter((b) => b.bowler_slot != null).map((b) => b.bowler_slot as number),
            ]),
          ].sort((a, b) => a - b);
          const total = fee + mine.reduce((t, b) => t + cost(b), 0);
          const due = (e.paid ? 0 : fee) + mine.filter((b) => !b.paid).reduce((t, b) => t + cost(b), 0);
          const si = squadIndex.get(e.squad_id ?? "");
          return (
            <section key={e.id} className="recap-card glass-panel p-0 overflow-hidden">
              <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-white/10 px-4 py-3">
                <span className="font-score text-ink-soft">Lane {e.lane ?? "—"}</span>
                <span className="text-lg font-bold">{e.entry_name}</span>
                {e.squad_id && (
                  <span className="text-xs" style={si != null ? squadText(si) : undefined}>
                    {squadLabel.get(e.squad_id)}
                  </span>
                )}
                <span className="ml-auto text-sm">
                  {due ? (
                    <span className="text-warning font-semibold">{money(due)} due of {money(total)}</span>
                  ) : (
                    <span className="text-money font-semibold">✓ {money(total)} paid</span>
                  )}
                </span>
              </header>
              <table className="zebra w-full text-sm">
                <tbody>
                  <tr>
                    <td className="w-48 px-4 py-1.5 font-semibold">Team</td>
                    <td className="px-4 py-1.5">
                      Entry{e.scratch_division && scratchFee ? " + scratch division" : ""}
                      {teamBuys.map((b, i) => (
                        <span key={i}> · {potLabel(b)}</span>
                      ))}
                    </td>
                    <td className="w-48 px-4 py-1.5 text-right">
                      <span className="block">
                        {money(fee)} entry {paidMark(e.paid)}
                      </span>
                      {teamBuys.map((b, i) => (
                        <span key={i} className="block">
                          {money(cost(b))} {paidMark(b.paid)}
                        </span>
                      ))}
                    </td>
                  </tr>
                  {slots.map((slot) => {
                    const theirs = mine.filter((b) => b.bowler_slot === slot);
                    const sub = theirs.reduce((t, b) => t + cost(b), 0);
                    const subDue = theirs.filter((b) => !b.paid).reduce((t, b) => t + cost(b), 0);
                    return (
                      <tr key={slot}>
                        <td className="px-4 py-1.5">{bowlerName(e.id, slot)}</td>
                        <td className="px-4 py-1.5">
                          {theirs.length ? (
                            theirs.map((b, i) => (
                              <span key={i} className={b.paid ? "" : "text-warning"}>
                                {i ? " · " : ""}
                                {potLabel(b)}
                              </span>
                            ))
                          ) : (
                            <span className="text-ink-soft">No side action</span>
                          )}
                        </td>
                        <td className="px-4 py-1.5 text-right">
                          {sub ? (
                            subDue ? (
                              <span className="text-warning font-semibold">
                                {money(subDue)} due{subDue !== sub ? ` of ${money(sub)}` : ""}
                              </span>
                            ) : (
                              <span className="text-money font-semibold">✓ {money(sub)}</span>
                            )
                          ) : (
                            <span className="text-ink-soft">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          );
        })}
      </div>

      <h2 id="by-pot" className="font-display mt-10 text-2xl">By pot</h2>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        {pots.map((p) => {
          const inPot = buys
            .filter((b) => b.side_pot_id === p.id && inView.has(b.entry_id))
            .map((b) => {
              const e = allEntries.find((x) => x.id === b.entry_id);
              return {
                who: p.participant === "team" ? (e?.entry_name ?? "Team") : bowlerName(b.entry_id, b.bowler_slot),
                team: p.participant === "team" ? "" : (e?.entry_name ?? ""),
                qty: b.quantity,
                paid: !!b.paid,
              };
            })
            .sort((a, b) => a.who.localeCompare(b.who));
          const count = inPot.reduce((t, x) => t + x.qty, 0);
          const unpaid = inPot.filter((x) => !x.paid).length;
          return (
            <section key={p.id} className="recap-card glass-panel">
              <h3 className="flex flex-wrap items-baseline gap-2 text-lg font-bold">
                {p.name}
                <span className="text-ink-soft text-xs font-normal uppercase">
                  {p.participant === "team" ? "teams · Baker" : "bowlers"} · {p.scoring}
                </span>
              </h3>
              <p className="text-ink-soft mt-1 text-sm">
                {count} {count === 1 ? "entry" : "entries"} at {money(Number(p.buy_in))} ={" "}
                <span className="text-money font-semibold">{money(count * Number(p.buy_in))}</span>
                {unpaid ? <span className="text-warning"> · {unpaid} unpaid</span> : null}
              </p>
              {inPot.length ? (
                <ol className="mt-2 columns-1 text-sm sm:columns-2">
                  {inPot.map((x, i) => (
                    <li key={i} className="break-inside-avoid py-0.5">
                      <span className={x.paid ? "" : "text-warning"}>{x.who}</span>
                      {x.qty > 1 && <span className="font-semibold"> ×{x.qty}</span>}
                      {x.team && <span className="text-ink-soft text-xs"> · {x.team}</span>}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-ink-soft mt-2 text-sm">Nobody in this pot.</p>
              )}
            </section>
          );
        })}
      </div>
    </main>
  );
}
