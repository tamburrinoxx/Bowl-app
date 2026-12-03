import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";

/**
 * Link previews (texts, Facebook, group chats) for a tournament's pages:
 * the tournament's own name, date, place and flyer instead of the generic
 * Pinfall card.
 */
export async function tournamentMetadata(
  tournamentId: string,
  kind: "signup" | "live" | "side-action" | "results",
): Promise<Metadata> {
  const supabase = await createClient();
  const { data: t } = await supabase
    .from("tournaments")
    .select("name,starts_at,center_name,city,state,entry_size,format,entry_fee")
    .eq("id", tournamentId)
    .maybeSingle();
  if (!t) return {};

  // Read separately so a missing flyer column can't break the preview.
  const { data: f } = await supabase.from("tournaments").select("flyer_url").eq("id", tournamentId).maybeSingle();
  const flyer = (f as { flyer_url?: string | null } | null)?.flyer_url ?? null;
  const image = flyer && !/\.pdf($|\?)/i.test(flyer) ? flyer : "/pinfall-og.png";

  const size = Number(t.entry_size ?? 1);
  const teamWord = size === 1 ? "Singles" : size === 2 ? "Doubles" : size === 3 ? "Trios" : `${size}-person teams`;
  const day = t.starts_at
    ? new Date(t.starts_at).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
    : null;
  const where = [t.center_name, [t.city, t.state].filter(Boolean).join(", ")].filter(Boolean).join(", ");
  const fee = t.entry_fee ? `$${Number(t.entry_fee)} per ${size === 1 ? "bowler" : "team"}` : null;
  const facts = [day, where, `${teamWord} ${t.format === "handicap" ? "handicap" : "scratch"}`, fee].filter(Boolean).join(" · ");

  const lead = {
    signup: { title: `Sign up: ${t.name}`, cta: "See the flyer and sign up your team." },
    live: { title: `${t.name}: live standings`, cta: "Live scores and standings." },
    "side-action": { title: `${t.name}: side action sign-up`, cta: "Pick your side pots, then pay at the desk." },
    results: { title: `${t.name}: results`, cta: "Final standings and payouts." },
  }[kind];
  const description = `${facts}. ${lead.cta}`;

  return {
    title: lead.title,
    description,
    openGraph: { title: lead.title, description, images: [image], type: "website", siteName: t.name },
    twitter: { card: "summary_large_image", title: lead.title, description, images: [image] },
  };
}
