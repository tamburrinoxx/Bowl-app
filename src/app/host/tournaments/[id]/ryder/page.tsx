import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import RyderPanel from "../ryder-panel";

export default async function HostRyderPage({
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
    .from("tournaments").select("id, name, host_id").eq("id", id).single();

  if (tournament && tournament.host_id !== user.id) redirect("/host/tournaments");

  if (!tournament) {
    return (
      <main className="min-h-screen px-5 py-8 pb-24 sm:px-6 sm:py-12">
        <p className="text-ink-soft">Tournament not found.</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen px-5 py-8 pb-24 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-4xl">
        <Link href={`/host/tournaments/${id}`} className="text-accent text-sm">
          &larr; {tournament.name}
        </Link>
        <h1 className="font-display text-ink mb-6 mt-2 text-3xl">Ryder Cup</h1>

        <div className="glass-panel">
          <RyderPanel tournamentId={id} />
        </div>

        <p className="text-ink-soft mt-4 text-sm">
          Public TV display:{" "}
          <Link href={`/t/${id}/ryder`} className="text-accent">
            /t/{id}/ryder
          </Link>
        </p>
      </div>
    </main>
  );
}
