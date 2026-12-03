"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

interface MyGame {
  id: string;
  game_number: number;
  scratch_score: number;
}

export default function BowlerPanel({
  tournamentId,
  gamesPerSquad,
}: {
  tournamentId: string;
  gamesPerSquad: number;
}) {
  const supabase = createClient();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [entryId, setEntryId] = useState<string | null>(null);
  const [myGames, setMyGames] = useState<MyGame[]>([]);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (cancelled) return;
      if (!user) {
        setLoading(false);
        return;
      }
      setUserId(user.id);

      const { data: tEntries } = await supabase
        .from("entries")
        .select("id")
        .eq("tournament_id", tournamentId);

      const entryIds = (tEntries ?? []).map((r) => r.id);

      let mineId: string | null = null;
      if (entryIds.length) {
        const { data: links } = await supabase
          .from("entry_bowlers")
          .select("entry_id")
          .eq("bowler_id", user.id)
          .in("entry_id", entryIds);
        mineId = links?.[0]?.entry_id ?? null;
      }

      if (cancelled) return;

      if (mineId) {
        setEntryId(mineId);
        const { data: games } = await supabase
          .from("games")
          .select("id, game_number, scratch_score")
          .eq("entry_id", mineId)
          .order("game_number");
        if (!cancelled) {
          const list = (games as MyGame[]) ?? [];
          setMyGames(list);
          const seeded: Record<number, string> = {};
          for (const g of list) seeded[g.game_number] = String(g.scratch_score);
          setDrafts(seeded);
        }
      }

      if (!cancelled) setLoading(false);
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [supabase, tournamentId]);

  async function saveAll() {
    setBusy(true);
    setMessage(null);
    setIsError(false);

    const rows = Object.entries(drafts)
      .filter(([, v]) => v !== "" && !Number.isNaN(Number(v)))
      .map(([n, v]) => ({
        entry_id: entryId,
        bowler_id: userId,
        game_number: Number(n),
        scratch_score: Number(v),
      }));

    if (!rows.length) {
      setBusy(false);
      return;
    }

    const { error } = await supabase
      .from("games")
      .upsert(rows, { onConflict: "entry_id,bowler_id,game_number" });

    setBusy(false);

    if (error) {
      setIsError(true);
      setMessage(error.message);
      return;
    }

    const { data: games } = await supabase
      .from("games")
      .select("id, game_number, scratch_score")
      .eq("entry_id", entryId)
      .order("game_number");

    setMyGames((games as MyGame[]) ?? []);
    setMessage(`Saved ${rows.length} ${rows.length === 1 ? "game" : "games"}.`);
    router.refresh();
  }

  // Bowlers can't add themselves here: entries come through the team signup
  // form or the host. Only a bowler already on the roster (and signed in)
  // sees this panel.
  if (loading || !userId || !entryId) return null;

  const scratchTotal = Object.values(drafts).reduce(
    (sum, v) => sum + (v === "" || Number.isNaN(Number(v)) ? 0 : Number(v)),
    0,
  );
  const filled = Object.values(drafts).filter((v) => v !== "").length;

  return (
    <div className="glass-panel mb-6">
      <h2 className="font-display text-ink mb-4 text-xl">Your scores</h2>

      <div className="mb-4 flex flex-wrap gap-3">
        {Array.from({ length: gamesPerSquad }, (_, i) => i + 1).map((n) => {
          const posted = myGames.some((x) => x.game_number === n);
          return (
            <label key={n} className="block">
              <span className="text-ink-soft mb-1.5 block text-center text-xs">
                Game {n}
              </span>
              <input
                type="number"
                min={0}
                max={300}
                inputMode="numeric"
                value={drafts[n] ?? ""}
                onChange={(e) =>
                  setDrafts((d) => ({ ...d, [n]: e.target.value }))
                }
                className={`glass-input font-score w-20 px-3 py-2.5 text-center text-xl text-ink ${
                  posted ? "ring-accent/40 ring-1" : ""
                }`}
              />
            </label>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={saveAll}
          disabled={busy || filled === 0}
          className="pill-button bg-flame text-on-flame px-6 py-2.5 hover:brightness-110 disabled:opacity-40"
        >
          {busy ? "Saving…" : "Save scores"}
        </button>
        {filled > 0 && (
          <p className="text-ink-soft text-sm">
            Scratch total{" "}
            <span className="font-score text-ink">{scratchTotal}</span> across{" "}
            {filled} {filled === 1 ? "game" : "games"}.
          </p>
        )}
      </div>

      {message && (
        <p
          className={`mt-3 text-sm ${isError ? "text-red-400" : "text-ink-soft"}`}
        >
          {message}
        </p>
      )}
    </div>
  );
}
