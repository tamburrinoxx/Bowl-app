import SideActionForm from "./side-action-form";
import TournamentInfo from "@/components/tournament-info";
import { tournamentMetadata } from "@/lib/tournamentMeta";

export const revalidate = 0;

/** Public page bowlers reach from the side action QR code. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return tournamentMetadata(id, "side-action");
}

export default async function SideActionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <main className="mx-auto min-h-screen w-full max-w-lg px-4 pb-28 pt-6">
      <TournamentInfo tournamentId={id} collapsed />
      <SideActionForm tournamentId={id} />
    </main>
  );
}
