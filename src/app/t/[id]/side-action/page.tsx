import SideActionForm from "./side-action-form";

export const revalidate = 0;

/** Public page bowlers reach from the side action QR code. */
export default async function SideActionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <main className="mx-auto min-h-screen w-full max-w-lg px-4 pb-28 pt-6">
      <SideActionForm tournamentId={id} />
    </main>
  );
}
