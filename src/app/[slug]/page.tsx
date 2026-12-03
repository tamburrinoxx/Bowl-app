import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { tournamentMetadata } from "@/lib/tournamentMeta";

export const revalidate = 0;

async function findTournament(slug: string) {
  const clean = slug.toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(clean)) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("tournaments").select("id").eq("slug", clean).maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}

/** Link previews for the short link look like the tournament's signup page. */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const id = await findTournament(slug);
  return id ? tournamentMetadata(id, "signup") : {};
}

/** pinfallbowling.com/<short name> → that tournament's signup page. */
export default async function ShortLinkPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const id = await findTournament(slug);
  if (!id) notFound();
  redirect(`/t/${id}/signup`);
}
