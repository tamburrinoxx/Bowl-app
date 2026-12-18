import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SignupsList from "./signups-list";
import AutoRefresh from "./auto-refresh";

export const revalidate = 0;

export default async function HostSignupsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: tournament } = await supabase
    .from("tournaments")
    .select("id,name,signups_open,host_id")
    .eq("id", id)
    .single();

  // Captains' emails and bowlers' phones: the host's business only.
  if (!tournament || tournament.host_id !== user.id) redirect("/host/tournaments");

  const { data: squads } = await supabase
    .from("squads")
    .select("id,label,starts_at,max_entries")
    .eq("tournament_id", id)
    .order("starts_at", { nullsFirst: false });

  const { data: signups } = await supabase
    .from("team_signups")
    .select(
      "id,squad_id,entry_id,team_name,captain_email,waitlisted,scratch_division,created_at,averages_attested_at," +
        "team_signup_bowlers(id,slot,bowler_name,phone,reported_average,verified_average,handicap)"
    )
    .eq("tournament_id", id)
    .order("created_at");

  // Teams you added yourself (host page "Add entry") have no online signup;
  // show them too so the squad counts are real.
  const linked = new Set(((signups ?? []) as unknown as { entry_id: string | null }[]).map((s) => s.entry_id).filter(Boolean));
  const { data: entries } = await supabase
    .from("entries")
    .select("id,entry_name,squad_id,locked_handicap,created_at,entry_bowlers(name,position,average,handicap)")
    .eq("tournament_id", id)
    .order("created_at");
  const added = (entries ?? []).filter((e) => !linked.has(e.id));

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-8">
      <Link href={`/host/tournaments/${id}`} className="text-sm underline opacity-60">
        Back to tournament
      </Link>
      <header className="mb-6 mt-3">
        <h1 className="text-2xl font-semibold">Team signups</h1>
        <p className="mt-1 text-sm opacity-60">
          {tournament?.name}
          {tournament?.signups_open ? " — signups open" : " — signups closed"}
        </p>
        <p className="mt-2 text-xs opacity-50">
          Tap any average to correct it after checking bowl.com.
        </p>
      </header>

      <AutoRefresh />
      <SignupsList
        squads={squads ?? []}
        signups={(signups ?? []) as never}
        added={added as never}
      />
    </main>
  );
}
