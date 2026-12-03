"use client";

import { ACCOUNT_MODES, type AccountMode } from "@/lib/accountMode";

/** Three cards: Bowler, Tournament director, Both. */
export default function AccountModePicker({
  value,
  onChange,
  compact = false,
}: {
  value: AccountMode | null;
  onChange: (m: AccountMode) => void;
  compact?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label="What will you use Pinfall for?" className="space-y-2">
      {ACCOUNT_MODES.map((m) => {
        const on = value === m.value;
        return (
          <button
            key={m.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(m.value)}
            className={`flex w-full items-start gap-3 rounded-2xl border p-3 text-left transition-colors ${
              on ? "border-accent bg-accent/10" : "border-white/15 hover:border-white/30"
            }`}
          >
            <span
              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                on ? "border-accent" : "border-white/30"
              }`}
            >
              {on && <span className="bg-accent h-2.5 w-2.5 rounded-full" />}
            </span>
            <span>
              <span className={`block font-semibold ${on ? "text-accent" : "text-ink"}`}>{m.title}</span>
              {!compact && <span className="text-ink-soft mt-0.5 block text-xs">{m.body}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
