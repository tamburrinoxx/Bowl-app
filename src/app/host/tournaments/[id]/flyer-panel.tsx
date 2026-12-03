"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import FlyerView from "@/components/flyer-view";

const MAX_BYTES = 10 * 1024 * 1024;
const OK_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf"];

/**
 * Host: upload, replace or remove the tournament flyer that bowlers see at
 * the top of the signup page.
 */
export default function FlyerPanel({
  tournamentId,
  name,
  flyerUrl,
}: {
  tournamentId: string;
  name: string;
  flyerUrl: string | null | undefined;
}) {
  const supabase = createClient();
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(flyerUrl ?? null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // undefined means the database column isn't there yet (setup not run).
  const ready = flyerUrl !== undefined;
  // The preview only matters to the host now and then; keep it tucked away
  // (remembered on this device). Bowlers always see it on the signup page.
  const [showPreview, setShowPreview] = useState(false);
  useEffect(() => {
    try {
      setShowPreview(localStorage.getItem("flyer-preview") === "show");
    } catch {}
  }, []);
  function togglePreview() {
    setShowPreview((v) => {
      const next = !v;
      try {
        localStorage.setItem("flyer-preview", next ? "show" : "hide");
      } catch {}
      return next;
    });
  }

  async function upload(file: File) {
    setMsg(null);
    if (!OK_TYPES.includes(file.type)) {
      setMsg("Use an image (PNG, JPG, WEBP) or a PDF.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setMsg("That file is over 10 MB. Try a smaller image or PDF.");
      return;
    }
    setBusy(true);
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      setBusy(false);
      setMsg("Sign in again to upload.");
      return;
    }
    const ext = (file.name.split(".").pop() || (file.type === "application/pdf" ? "pdf" : "jpg")).toLowerCase();
    // Under the host's own folder: the storage rules only let them write there.
    const path = `${auth.user.id}/${tournamentId}/flyer-${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage.from("flyers").upload(path, file, {
      contentType: file.type,
      upsert: false,
    });
    if (upErr) {
      setBusy(false);
      setMsg(`Upload failed: ${upErr.message}`);
      return;
    }
    const { data: pub } = supabase.storage.from("flyers").getPublicUrl(path);
    const { error } = await supabase.from("tournaments").update({ flyer_url: pub.publicUrl }).eq("id", tournamentId);
    setBusy(false);
    if (error) {
      setMsg(`Uploaded, but not attached to the tournament: ${error.message}`);
      return;
    }
    setUrl(pub.publicUrl);
    setMsg("Flyer saved. Bowlers now see it on the signup page.");
    router.refresh();
  }

  async function remove() {
    setBusy(true);
    setMsg(null);
    const { error } = await supabase.from("tournaments").update({ flyer_url: null }).eq("id", tournamentId);
    setBusy(false);
    if (error) {
      setMsg(`Not removed: ${error.message}`);
      return;
    }
    setUrl(null);
    setMsg("Flyer removed from the signup page.");
    router.refresh();
  }

  return (
    <div className="rounded-xl bg-black/25 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs font-semibold uppercase tracking-wide">Tournament flyer</span>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload(f);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          disabled={busy || !ready}
          onClick={() => fileRef.current?.click()}
          className="rounded-full bg-accent px-4 py-1.5 text-sm font-bold text-black"
        >
          {busy ? "Uploading…" : url ? "Replace flyer" : "Upload flyer"}
        </button>
        {url ? (
          <>
            <span className="text-money text-sm font-semibold">✓ Flyer is on the signup page</span>
            <button type="button" onClick={togglePreview} className="text-ink-soft text-sm underline hover:text-ink">
              {showPreview ? "Hide" : "Show"}
            </button>
            <Link href={`/t/${tournamentId}/signup`} target="_blank" className="text-accent text-sm underline">
              See signup page →
            </Link>
            <button type="button" disabled={busy} onClick={remove} className="text-ink-soft ml-auto text-sm hover:text-red-400">
              Remove
            </button>
          </>
        ) : (
          <span className="text-ink-soft text-xs">Image or PDF, up to 10 MB. Shown at the top of the signup page.</span>
        )}
      </div>
      {!ready && (
        <p className="text-warning mt-2 text-xs">The database step for flyers hasn&apos;t been run yet.</p>
      )}
      {msg && (
        <p className={`mt-2 text-xs ${/failed|Not |over 10|Use an|not attached|Sign in/.test(msg) ? "text-red-400" : "text-ink-soft"}`}>{msg}</p>
      )}
      {url && showPreview && (
        <div className="mx-auto mt-3 max-w-sm">
          <FlyerView url={url} name={name} />
        </div>
      )}
    </div>
  );
}
