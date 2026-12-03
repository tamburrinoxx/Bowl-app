"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const STYLES = [
  { value: "none", label: "Stay on the same pair" },
  { value: "shift", label: "Everyone shifts the same way" },
  { value: "split", label: "Odd pairs down, even pairs up" },
];

/**
 * How teams move between games, editable after the tournament is created.
 * Team Scores uses it to show which lane each team is on for each game.
 */
export default function LaneMoveSetting({
  tournamentId,
  style,
  move,
}: {
  tournamentId: string;
  style: string | null;
  move: number | null;
}) {
  const supabase = createClient();
  const router = useRouter();
  const [curStyle, setCurStyle] = useState(style && move ? style : "none");
  const [curMove, setCurMove] = useState(String(move || 2));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function save(nextStyle: string, nextMove: string) {
    setBusy(true);
    setMsg(null);
    const n = Math.max(1, Math.min(40, Number(nextMove) || 2));
    const { error } = await supabase
      .from("tournaments")
      .update({ lane_move_style: nextStyle, lane_move: nextStyle === "none" ? 0 : n })
      .eq("id", tournamentId);
    setBusy(false);
    if (error) {
      setMsg(`Not saved: ${error.message}`);
      return;
    }
    setMsg("Saved.");
    router.refresh();
  }

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-black/25 px-3 py-2 text-sm">
      <span className="text-ink-soft text-xs font-semibold uppercase tracking-wide">Lane movement</span>
      <select
        value={curStyle}
        disabled={busy}
        onChange={(e) => {
          setCurStyle(e.target.value);
          save(e.target.value, curMove);
        }}
        className="glass-input px-3 py-1.5 text-sm text-ink"
      >
        {STYLES.map((s) => (
          <option key={s.value} value={s.value}>{s.label}</option>
        ))}
      </select>
      {curStyle !== "none" && (
        <label className="flex items-center gap-2">
          <input
            inputMode="numeric"
            value={curMove}
            disabled={busy}
            onChange={(e) => setCurMove(e.target.value.replace(/[^0-9]/g, ""))}
            onBlur={() => save(curStyle, curMove)}
            className="glass-input font-score w-14 px-2 py-1 text-center text-ink"
          />
          <span className="text-ink-soft">lanes each game</span>
        </label>
      )}
      <span className="text-ink-soft text-xs">
        {curStyle === "none"
          ? "Teams bowl every game, Baker included, on their starting lane."
          : "Team Scores shows each team's lane for the game you're entering."}
      </span>
      {msg && (
        <span className={`text-xs ${msg.startsWith("Not saved") ? "text-red-400" : "text-ink-soft"}`}>{msg}</span>
      )}
    </div>
  );
}
