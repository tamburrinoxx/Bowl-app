import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Entry, StandingsRow, Tournament } from "@/types";
import { Fragment } from "react";
import Link from "next/link";
import { NavBar } from "@/components/nav-bar";
import { PhaseStrip } from "@/components/phase-strip";
import { formatMoney } from "@/lib/payouts";
import AddEntryPanel from "./add-entry-panel";
import PayoutsPanel from "./payouts-panel";
import SidePotsPanel from "./side-pots-panel";
import TickerSwitch from "./ticker-switch";
import EliminatorPanel from "./eliminator-panel";
import SquadsPanel from "./squads-panel";
import BakerPanel from "./baker-panel";
import CollapseSection from "./collapse-section";
import CheckInPanel from "./check-in-panel";
import SideResultsPanel from "./side-results-panel";
import PotRecap from "./pot-recap";
import ScoreEntryPanel from "./score-entry-panel";
import TeamEntryPanel from "./team-entry-panel";
import Reorderable from "./reorderable";
import StatusSwitch from "./status-switch";
import TestCopyPanel from "./test-copy-panel";
import LaneMoveSetting from "./lane-move-setting";
import SideActionSignupSwitch from "./side-action-signup-switch";
import FlyerPanel from "./flyer-panel";
import ShortLinkSetting from "./short-link-setting";
import { squadPill } from "@/lib/squadColors";

export default async function HostTournamentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ squad?: string }>;
}) {
  const { id } = await params;
  const { squad: activeSquad } = await searchParams;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: tournament } = await supabase
    .from("tournaments")
    .select("*")
    .eq("id", id)
    .single<Tournament>();

  // Host pages carry rosters, money owed and payouts, so only the host who
  // owns this tournament may see them.
  if (!tournament || tournament.host_id !== user.id) {
    redirect("/host/tournaments");
  }

  const { data: allEntries } = await supabase
    .from("entries")
    .select("*")
    .eq("tournament_id", id)
    .returns<Entry[]>();

  const { data: squads } = await supabase
    .from("squads")
    .select("id, label")
    .eq("tournament_id", id)
    .order("starts_at");

  const entries = activeSquad
    ? (allEntries ?? []).filter((e) => e.squad_id === activeSquad)
    : allEntries;

  const { data: standings } = await supabase
    .from("standings")
    .select("*")
    .eq("tournament_id", id)
    .order("handicap_total", { ascending: false })
    .returns<StandingsRow[]>();

  const { data: payouts } = await supabase
    .from("tournament_payouts")
    .select("position, amount")
    .eq("tournament_id", id)
    .order("position");

  const paidSpots = payouts?.length ?? 0;
  const payoutFor = new Map(
    (payouts ?? []).map((p) => [p.position, Number(p.amount)]),
  );

  if (!tournament) {
    return (
      <main className="min-h-screen flex items-center justify-center">
        <p className="text-ink-soft">Tournament not found.</p>
      </main>
    );
  }

  return (
    <>
      <NavBar
        crumbs={[
          { label: "Tournaments", href: "/host/tournaments" },
          { label: tournament.name },
        ]}
        backHref="/host/tournaments"
        links={[
          { label: "Entries", href: "#entries" },
          { label: "Side Action", href: "#side" },
          { label: "Results", href: "#results" },
          { label: "Payouts", href: "#payouts" },
          { label: "Standings", href: "#standings" },
          { label: "Brackets", href: `/host/tournaments/${tournament.id}/brackets` },
          { label: "Lane card", href: `/host/tournaments/${tournament.id}/qr` },
          { label: "Public view", href: `/t/${tournament.id}` },
        ]}
      />
    <main className="min-h-screen px-5 py-8 pb-24 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-5xl">
        <PhaseStrip status={tournament.status} />

        <div className="glass-panel mb-6 flex items-baseline justify-between">
          <div>
            <p className="font-score text-accent text-xs font-semibold tracking-wide mb-1 uppercase">
              {tournament.center_name ?? "Host Dashboard"}
            </p>
            <h1 className="font-display text-4xl md:text-5xl text-ink">{tournament.name}</h1>
          </div>
          <span className="text-xs font-semibold uppercase rounded-full bg-white/8 px-4 py-1.5 text-ink-soft">
            {tournament.status.replace("_", " ")}
          </span>
        </div>

        <Link
          href={`/t/${tournament.id}`}
          target="_blank"
          className="glass-panel mb-6 flex items-center justify-between hover:bg-white/8 transition-colors"
        >
          <p className="text-ink-soft text-sm">
            Public live-standings page — share this link with bowlers
          </p>
          <span className="text-accent text-sm font-medium shrink-0 ml-4">Open →</span>
        </Link>

        {(squads?.length ?? 0) > 0 && (
          <div className="mb-6 flex flex-wrap gap-2">
            <a href={`/host/tournaments/${id}`}
              className={`squad-tab rounded-full px-4 py-1.5 text-sm font-bold ${
                !activeSquad ? "bg-accent text-black" : "border border-white/20 text-white/70"
              }`}>All</a>
            {(squads ?? []).map((sq, i) => (
              <a key={sq.id} href={`/host/tournaments/${id}?squad=${sq.id}`}
                style={squadPill(i, activeSquad === sq.id)}
                className={`squad-tab rounded-full px-4 py-1.5 text-sm font-bold ${
                  activeSquad === sq.id ? "bg-accent text-black" : "border border-white/20 text-white/70"
                }`}>{sq.label}</a>
            ))}
          </div>
        )}

        {/* Add Entry is pinned first, above the sections that can be dragged
            into a custom order, so it's always the first thing on the page. */}
        <CollapseSection title="Add Entry">
          <AddEntryPanel
            tournamentId={tournament.id}
            eventType={tournament.event_type}
            handicapBase={tournament.handicap_base}
            handicapPercent={tournament.handicap_percent}
            entrySize={tournament.entry_size ?? 1}
            squads={squads ?? []}
            activeSquad={activeSquad}
          />
        </CollapseSection>

        <Reorderable storageKey={`host-sections-${tournament.id}`}>
        <CollapseSection key="status" title="Status" id="status">
          <StatusSwitch tournamentId={tournament.id} status={tournament.status} />
          <TickerSwitch tournamentId={tournament.id} showTicker={tournament.show_ticker ?? true} />
        </CollapseSection>

        <CollapseSection key="practice" title={tournament.is_private ? "Practice copy" : "Practice run"}>
          <TestCopyPanel tournamentId={tournament.id} isPractice={!!tournament.is_private} />
        </CollapseSection>


        {tournament.is_ryder && (
          <CollapseSection key="ryder" title="Ryder Cup">
            <Link
              href={`/host/tournaments/${tournament.id}/ryder`}
              className="inline-block rounded bg-accent px-4 py-2 font-bold text-black"
            >
              Open Ryder Cup
            </Link>
          </CollapseSection>
        )}

        <CollapseSection key="signups" title="Team Signups">
          <div className="flex flex-col gap-3">
            <Link
              href={`/host/tournaments/${tournament.id}/signups`}
              className="inline-block rounded bg-accent px-4 py-2 text-center font-bold text-black"
            >
              View submitted teams
            </Link>
            <Link
              href={`/host/tournaments/${tournament.id}/roster`}
              className="inline-block rounded border border-white/25 px-4 py-2 text-center font-semibold"
            >
              Roster &amp; side action
            </Link>
            <p className="text-xs opacity-60">
              Public signup link: /t/{tournament.id}/signup
            </p>
            <ShortLinkSetting
              tournamentId={tournament.id}
              slug={(tournament as { slug?: string | null }).slug}
            />
            <FlyerPanel
              tournamentId={tournament.id}
              name={tournament.name}
              flyerUrl={tournament.flyer_url}
            />
          </div>
        </CollapseSection>

        {tournament.uses_squads && (
        <CollapseSection key="squads" title="Squads">
          <SquadsPanel tournamentId={tournament.id} entries={entries ?? []} />
        </CollapseSection>
        )}

        <CollapseSection key="entries" title="Lanes &amp; Check-In" id="entries">
          <LaneMoveSetting
            tournamentId={tournament.id}
            style={tournament.lane_move_style}
            move={tournament.lane_move}
          />
          <CheckInPanel
            tournamentId={tournament.id}
            entries={entries ?? []}
            entryFee={tournament.entry_fee}
            scratchFee={(tournament as { scratch_fee?: number | null }).scratch_fee ?? 0}
            locked={tournament.check_in_locked ?? false}
          />
        </CollapseSection>


        <CollapseSection key="teamscores" title="Team Scores">
          <TeamEntryPanel
            tournamentId={tournament.id}
            entries={(entries ?? []) as never}
            gamesPerSquad={tournament.games_per_squad ?? 3}
            bakerGames={tournament.baker_games ?? 6}
            movement={{
              laneStart: tournament.lane_start ?? 1,
              laneCount: tournament.lane_count ?? 0,
              move: tournament.lane_move ?? 0,
              style: tournament.lane_move_style ?? "none",
            }}
          />
        </CollapseSection>

        {!tournament.baker_games && (
        <CollapseSection key="enterscores" title="Enter Scores">
          <ScoreEntryPanel
            entries={entries ?? []}
            gamesPerSquad={tournament.games_per_squad}
          />
        </CollapseSection>
        )}

        <section key="sideaction" className="glass-panel mb-6">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 id="side" className="font-display text-xl text-ink">Side Action</h2>
            <Link
              href={`/host/tournaments/${tournament.id}/brackets`}
              className="text-accent text-sm hover:brightness-110"
            >
              Run brackets →
            </Link>
          </div>
          <SideActionSignupSwitch
            tournamentId={tournament.id}
            open={tournament.side_action_open ?? null}
          />
          <SidePotsPanel tournamentId={tournament.id} />
        </section>

        <CollapseSection key="baker" title="Baker Games">
          <BakerPanel
            tournamentId={tournament.id}
            entries={entries ?? []}
            bakerGames={tournament.baker_games ?? 0}
          />
        </CollapseSection>

        <CollapseSection key="standings" title="Standings" id="standings">
          <div className="overflow-x-auto rounded-2xl bg-white/5">
            <table className="zebra w-full text-sm">
              <thead>
                <tr className="text-left text-ink-soft uppercase text-xs">
                  <th className="px-4 py-3">Pos</th>
                  <th className="px-4 py-3">Entry</th>
                  <th className="px-4 py-3 text-right">Games</th>
                  <th className="px-4 py-3 text-right">Scratch</th>
                  <th className="px-4 py-3 text-right">Baker</th>
                  <th className="px-4 py-3 text-right">Hdcp</th>
                  <th className="px-4 py-3 text-right text-accent">Total</th>
                  <th className="px-4 py-3 text-right">Winnings</th>
                </tr>
              </thead>
              <tbody>
                {standings?.map((row, i) => (
                  <Fragment key={row.entry_id}>
                  {paidSpots > 0 && i === paidSpots && (
                    <tr>
                      <td colSpan={7} className="px-4 py-1">
                        <div className="flex items-center gap-3">
                          <div className="bg-accent/60 h-px flex-1" />
                          <span className="text-accent text-xs font-semibold uppercase">
                            Cash line — top {paidSpots} paid
                          </span>
                          <div className="bg-accent/60 h-px flex-1" />
                        </div>
                      </td>
                    </tr>
                  )}
                  <tr className="border-t border-white/10">
                    <td className="px-4 py-3 text-ink">{i + 1}</td>
                    <td className="px-4 py-3 text-ink font-medium">{row.entry_name}</td>
                    <td className="px-4 py-3 text-right font-score text-ink">
                      {row.games_played}
                    </td>
                    <td className="px-4 py-3 text-right font-score text-ink">
                      {row.scratch_total}
                    </td>
                    <td className="px-4 py-3 text-right font-score text-ink">
                      {row.baker_total || 0}
                    </td>
                    <td className="px-4 py-3 text-right font-score text-ink">
                      {row.locked_handicap ?? 0}
                    </td>
                    <td className="px-4 py-3 text-right font-score text-accent font-bold">
                      {row.handicap_total}
                    </td>
                    <td className={`px-4 py-3 text-right font-score ${payoutFor.has(i + 1) ? "text-money" : "text-ink-soft"}`}>
                      {payoutFor.has(i + 1) ? formatMoney(payoutFor.get(i + 1) ?? 0) : "—"}
                    </td>
                  </tr>
                  </Fragment>
                ))}
                {!standings?.length && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-ink-soft">
                      No entries yet — add one above to start scoring.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CollapseSection>
        <CollapseSection key="eliminator" title="Eliminator">
          <EliminatorPanel
            tournamentId={tournament.id}
            gamesPerSquad={tournament.games_per_squad}
            bakerGames={tournament.baker_games ?? 0}
          />
        </CollapseSection>

        <CollapseSection key="results" title="Side Action Results" id="results">
          <div className="mb-8 rounded-2xl bg-white/[0.03] p-5">
            <p className="font-display text-ink mb-3 text-lg">Payout recap</p>
            <PotRecap
              tournamentId={tournament.id}
              gamesPerSquad={tournament.games_per_squad}
              bakerGames={tournament.baker_games ?? 0}
            />
          </div>
          <SideResultsPanel
            bakerGames={tournament.baker_games ?? 6}
            tournamentId={tournament.id}
            gamesPerSquad={tournament.games_per_squad}
          />
        </CollapseSection>

        <CollapseSection key="payouts" title="Payouts" id="payouts">
          <PayoutsPanel
            tournamentId={tournament.id}
            entryCount={entries?.length ?? 0}
            entryFee={tournament.entry_fee}
            prizeFund={tournament.prize_fund}
            cashersRatio={tournament.cashers_ratio ?? 5}
          />
        </CollapseSection>
        </Reorderable>

      </div>
    </main>
    </>
  );
}
