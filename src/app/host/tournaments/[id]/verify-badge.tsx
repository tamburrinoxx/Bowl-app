"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { VerificationStatus } from "@/types";

// Status tags: solid and distinct. The actions beside them are neutral
// outlined buttons, so a tag never looks like something to click.
const STYLES: Record<VerificationStatus, string> = {
  verified: "bg-success/20 text-success ring-1 ring-success/50",
  pending: "bg-white/10 text-ink-soft ring-1 ring-white/20",
  flagged: "bg-warning/20 text-warning ring-1 ring-warning/50",
};
const LABEL: Record<VerificationStatus, string> = {
  verified: "✓ Verified",
  pending: "Pending",
  flagged: "⚑ Flagged",
};
const ACTION =
  "rounded-full border border-white/20 px-2.5 py-1 text-xs font-medium text-ink hover:border-white/40 hover:bg-white/5";

export default function VerifyBadge({
  entryId,
  status,
}: {
  entryId: string;
  status: VerificationStatus;
}) {
  const supabase = createClient();
  const [current, setCurrent] = useState(status);
  const [busy, setBusy] = useState(false);

  async function setStatus(next: VerificationStatus) {
    setBusy(true);
    const { error } = await supabase
      .from("entries")
      .update({ verification_status: next })
      .eq("id", entryId);
    setBusy(false);
    if (!error) setCurrent(next);
  }

  return (
    <div className="flex items-center gap-3">
      <span
        className={`text-xs font-semibold uppercase px-3 py-1.5 rounded-full ${STYLES[current]}`}
      >
        {LABEL[current]}
      </span>
      {current !== "verified" && (
        <button
          disabled={busy}
          onClick={() => setStatus("verified")}
          className={`${ACTION} disabled:opacity-40`}
        >
          Verify
        </button>
      )}
      {current !== "flagged" && (
        <button
          disabled={busy}
          onClick={() => setStatus("flagged")}
          className={`${ACTION} disabled:opacity-40`}
        >
          Flag
        </button>
      )}
    </div>
  );
}
