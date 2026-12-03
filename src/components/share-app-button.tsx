"use client";

import { useState } from "react";

const SITE = "https://pinfallbowling.com";

/**
 * Share Pinfall with someone: opens the phone's share sheet (texts,
 * Messenger…) where available, otherwise copies the invite link. The link
 * opens straight to "Create account".
 */
export default function ShareAppButton({ fromName }: { fromName?: string | null }) {
  const [note, setNote] = useState<string | null>(null);

  async function share() {
    // A shared link should always point at the live site, even from a local copy.
    const origin = window.location.hostname === "localhost" ? SITE : window.location.origin;
    const url = `${origin}/login?join=1`;
    const text = `${fromName ? `${fromName} invited you to Pinfall. ` : ""}Keep score and track your bowling, run tournaments, or both.`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Join me on Pinfall", text, url });
        return;
      }
    } catch (e) {
      // Closing the share sheet isn't an error worth showing.
      if ((e as Error)?.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      setNote("Invite link copied. Paste it into a text or message.");
    } catch {
      setNote(url);
    }
    setTimeout(() => setNote(null), 5000);
  }

  return (
    <div>
      <button
        type="button"
        onClick={share}
        className="pill-button bg-accent text-on-accent w-full px-5 py-2.5 text-sm hover:brightness-110"
      >
        Share Pinfall
      </button>
      {note && <p className="text-ink-soft mt-2 break-all text-center text-xs">{note}</p>}
    </div>
  );
}
