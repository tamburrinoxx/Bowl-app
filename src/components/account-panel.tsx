"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import AccountModePicker from "@/components/account-mode-picker";
import ShareAppButton from "@/components/share-app-button";
import { ACCOUNT_MODES, modeOf, roleFor, type AccountMode } from "@/lib/accountMode";

/**
 * Profile panel: invite others to Pinfall, and switch what you use it for
 * (bowler, tournament director, or both).
 */
export default function AccountPanel({ className = "" }: { className?: string }) {
  const supabase = createClient();
  const [userId, setUserId] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [mode, setModeState] = useState<AccountMode | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return;
      setUserId(auth.user.id);
      const { data } = await supabase.from("profiles").select("role,full_name").eq("id", auth.user.id).maybeSingle();
      setName((data?.full_name as string | null) ?? null);
      setModeState(modeOf(data?.role as string | null, auth.user.user_metadata));
    })();
    // The client isn't a stable dependency; load once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function choose(next: AccountMode) {
    if (!userId || next === mode) return;
    setBusy(true);
    setMsg(null);
    const { error } = await supabase.from("profiles").update({ role: roleFor(next) }).eq("id", userId);
    if (!error) await supabase.auth.updateUser({ data: { account_mode: next } });
    setBusy(false);
    if (error) {
      setMsg(`Not saved: ${error.message}`);
      return;
    }
    setModeState(next);
    setEditing(false);
    setMsg("Saved. Your menus update now.");
    // The sidebar reads the account type on load.
    setTimeout(() => location.reload(), 600);
  }

  const current = ACCOUNT_MODES.find((m) => m.value === mode);

  return (
    <section className={`glass-panel ${className}`}>
      <p className="text-ink-soft mb-2 text-xs font-semibold uppercase tracking-wide">Invite friends</p>
      <ShareAppButton fromName={name} />
      <p className="text-ink-soft mt-2 text-xs">
        Sends a link to create an account. They choose bowler, tournament director, or both.
      </p>

      <div className="mt-5 border-t border-white/10 pt-4">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-ink-soft text-xs font-semibold uppercase tracking-wide">Account type</p>
          {!editing && mode && (
            <button type="button" onClick={() => setEditing(true)} className="text-accent text-xs underline">
              Change
            </button>
          )}
        </div>
        {editing ? (
          <div className="mt-2">
            <AccountModePicker value={mode} onChange={choose} compact />
            <button type="button" onClick={() => setEditing(false)} disabled={busy} className="text-ink-soft mt-2 text-xs">
              Cancel
            </button>
          </div>
        ) : (
          <p className="mt-1 font-semibold">{current?.title ?? "…"}</p>
        )}
        {msg && <p className={`mt-2 text-xs ${msg.startsWith("Not") ? "text-red-400" : "text-ink-soft"}`}>{msg}</p>}
      </div>
    </section>
  );
}
