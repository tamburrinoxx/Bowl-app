"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const SITE = "pinfallbowling.com";
// Top-level pages the app already uses; a short link can't take their name.
const RESERVED = new Set([
  "admin", "api", "host", "login", "logout", "profile", "t", "signup", "join", "tournaments",
  "settings", "about", "help", "privacy", "terms", "favicon", "manifest", "robots", "sitemap",
]);

/**
 * Host: a short, readable signup link for this tournament,
 * e.g. pinfallbowling.com/tamburrino.
 */
export default function ShortLinkSetting({
  tournamentId,
  slug,
}: {
  tournamentId: string;
  slug: string | null | undefined;
}) {
  const supabase = createClient();
  const router = useRouter();
  const [value, setValue] = useState(slug ?? "");
  const [saved, setSaved] = useState(slug ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const clean = value.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");

  async function save() {
    setMsg(null);
    if (clean && (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(clean) || RESERVED.has(clean))) {
      setMsg(RESERVED.has(clean) ? "That name is used by the app. Pick another." : "Use 2–41 letters, numbers or dashes.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.from("tournaments").update({ slug: clean || null }).eq("id", tournamentId);
    setBusy(false);
    if (error) {
      setMsg(/duplicate|unique/i.test(error.message) ? "Another tournament already uses that link." : `Not saved: ${error.message}`);
      return;
    }
    setValue(clean);
    setSaved(clean);
    setMsg(clean ? "Saved." : "Short link removed.");
    router.refresh();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(`https://${SITE}/${saved}`);
      setMsg("Copied.");
    } catch {}
  }

  return (
    <div className="rounded-xl bg-black/25 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide">Short signup link</span>
        <span className="text-ink-soft text-sm">{SITE}/</span>
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && save()}
          placeholder="tamburrino"
          className="glass-input w-40 px-2 py-1 text-sm text-ink"
        />
        <button
          type="button"
          onClick={save}
          disabled={busy || clean === saved}
          className="rounded-full bg-accent px-3 py-1 text-sm font-bold text-black"
        >
          Save
        </button>
        {saved && (
          <button type="button" onClick={copy} className="text-accent text-sm underline">
            Copy {SITE}/{saved}
          </button>
        )}
      </div>
      {msg && <p className={`mt-1 text-xs ${/Not|Use|used|Another/.test(msg) ? "text-red-400" : "text-ink-soft"}`}>{msg}</p>}
    </div>
  );
}
