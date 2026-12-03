"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * Host switch for the QR side action sign-up. While it's on, bowlers can
 * pick their own pots from the public page; turn it off before game 1.
 */
export default function SideActionSignupSwitch({
  tournamentId,
  open,
}: {
  tournamentId: string;
  open: boolean | null;
}) {
  const supabase = createClient();
  const router = useRouter();
  const [on, setOn] = useState(!!open);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // null means the database column doesn't exist yet (setup not run).
  const ready = open !== null && open !== undefined;

  async function toggle() {
    setBusy(true);
    setMsg(null);
    const next = !on;
    const { error } = await supabase
      .from("tournaments")
      .update({ side_action_open: next })
      .eq("id", tournamentId);
    setBusy(false);
    if (error) {
      setMsg(
        /side_action_open/.test(error.message)
          ? "Not set up yet: the database step for QR sign-up still needs to run."
          : `Not saved: ${error.message}`,
      );
      return;
    }
    setOn(next);
    router.refresh();
  }

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-black/25 px-3 py-2 text-sm">
      <span className="text-xs font-semibold uppercase tracking-wide">QR side action sign-up</span>
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-pressed={on}
        className={`rounded-full px-3 py-1 text-sm font-bold ${on ? "bg-accent text-black" : "border border-white/25"}`}
      >
        {on ? "Open" : "Closed"}
      </button>
      <span className="text-ink-soft text-xs">
        {on
          ? "Bowlers can scan, pick their pots and bring the money. Close it before game 1."
          : "Open it to let bowlers pick their own side action from a QR code."}
      </span>
      <Link href={`/host/tournaments/${tournamentId}/qr?for=side-action`} className="text-accent ml-auto text-xs underline">
        QR code sheet →
      </Link>
      <Link href={`/t/${tournamentId}/side-action?preview=1`} className="text-accent text-xs underline">
        Preview the page →
      </Link>
      {!ready && !msg && (
        <span className="text-warning w-full text-xs">The database step for QR sign-up hasn&apos;t been run yet.</span>
      )}
      {msg && <span className="w-full text-xs text-red-400">{msg}</span>}
    </div>
  );
}
