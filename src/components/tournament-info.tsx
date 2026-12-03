import { createClient } from "@/lib/supabase/server";

type Opening = { squad_id: string; label: string; starts_at: string | null; cap: number; taken: number };
type Pot = { name: string; buy_in: number; participant: string | null; allow_multiple: boolean | null };

const money = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
// The house's local time. Squad start times are stored as real instants.
const TZ = "America/New_York";

/**
 * The tournament's key details, built from its settings so it's always up to
 * date: when and where, format, squads (with spots left), entry and side
 * action. Open on the sign-up page; folded to one line on later pages.
 */
export default async function TournamentInfo({
  tournamentId,
  collapsed = false,
}: {
  tournamentId: string;
  collapsed?: boolean;
}) {
  const supabase = await createClient();
  const [{ data: t }, { data: openings }, { data: pots }] = await Promise.all([
    supabase
      .from("tournaments")
      .select(
        "name,starts_at,center_name,city,state,entry_size,format,handicap_base,handicap_percent,games_per_squad,baker_games,entry_fee,scratch_fee",
      )
      .eq("id", tournamentId)
      .maybeSingle(),
    supabase.rpc("squad_openings", { p_tournament: tournamentId }),
    supabase
      .from("side_pots")
      .select("name,buy_in,participant,allow_multiple")
      .eq("tournament_id", tournamentId)
      .order("sort_order"),
  ]);
  if (!t) return null;

  const size = Number(t.entry_size ?? 1);
  const teamWord = size === 1 ? "Singles" : size === 2 ? "Doubles" : size === 3 ? "Trios" : `${size}-person teams`;
  const pct = Number(t.handicap_percent ?? 0);
  const handicap =
    t.format === "handicap"
      ? `Handicap, ${Math.round((pct > 1 ? pct : pct * 100))}% of ${t.handicap_base}`
      : "Scratch";
  const games = `${t.games_per_squad ?? 3} games${t.baker_games ? ` + ${t.baker_games} Baker games` : ""}`;
  // The tournament date is stored as a calendar day, so read it without shifting zones.
  const day = t.starts_at
    ? new Date(t.starts_at).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
    : null;
  const where = [t.center_name, [t.city, t.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
  const squads = ((openings ?? []) as Opening[]).map((o) => ({
    label: o.label,
    time: o.starts_at ? new Date(o.starts_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ }) : null,
    left: Math.max(0, Number(o.cap) - Number(o.taken)),
    cap: Number(o.cap),
  }));
  const potList = (pots as Pot[]) ?? [];
  const entry = t.entry_fee
    ? `${money(Number(t.entry_fee))} per ${size === 1 ? "bowler" : "team"}${t.scratch_fee ? ` · +${money(Number(t.scratch_fee))} scratch division` : ""}`
    : null;

  const summary = [day, where].filter(Boolean).join(" · ");

  const rows: [string, React.ReactNode][] = [
    ...(day ? ([["When", day]] as [string, React.ReactNode][]) : []),
    ...(where ? ([["Where", where]] as [string, React.ReactNode][]) : []),
    ["Format", `${teamWord} · ${handicap} · ${games}`],
    ...(squads.length
      ? ([[
          "Squads",
          <span key="s" className="flex flex-col">
            {squads.map((s) => (
              <span key={s.label}>
                {s.label}
                {s.time ? ` · ${s.time}` : ""}
                <span className="text-ink-soft"> · {s.left} of {s.cap} spots left</span>
              </span>
            ))}
          </span>,
        ]] as [string, React.ReactNode][])
      : []),
    ...(entry ? ([["Entry", entry]] as [string, React.ReactNode][]) : []),
    ...(potList.length
      ? ([[
          "Side action",
          <span key="p" className="flex flex-col">
            {potList.map((p) => (
              <span key={p.name}>
                {p.name} · {money(Number(p.buy_in))}
                {p.allow_multiple ? " each" : ""}
                {p.participant === "team" ? <span className="text-team text-xs font-bold"> TEAM</span> : null}
              </span>
            ))}
            <span className="text-ink-soft text-xs">Paid at the desk on the day.</span>
          </span>,
        ]] as [string, React.ReactNode][])
      : []),
  ];

  return (
    <details open={!collapsed} className="glass-panel group mb-5 !py-3">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <span className="text-accent text-xs uppercase tracking-[0.15em]">Tournament info</span>
        <span className="text-ink-soft truncate font-normal">{summary}</span>
        <span className="text-ink-soft ml-auto text-xs group-open:hidden">Show</span>
        <span className="text-ink-soft ml-auto hidden text-xs group-open:inline">Hide</span>
      </summary>
      <dl className="mt-3 grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-soft text-xs font-semibold uppercase tracking-wide">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
