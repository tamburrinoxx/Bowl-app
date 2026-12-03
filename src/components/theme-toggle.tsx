"use client";

import { useEffect, useState } from "react";

export const THEME_KEY = "pinfall-theme";
type Theme = "dark" | "light";

/**
 * Light / dark switch. The choice is remembered on this device; the layout's
 * head script applies it before the page paints, so there's no flash.
 */
export default function ThemeToggle({ className = "" }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>("dark");

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "light" ? "light" : "dark");
  }, []);

  function pick(next: Theme) {
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {}
  }

  const opt = (t: Theme, label: string) => (
    <button
      type="button"
      onClick={() => pick(t)}
      aria-pressed={theme === t}
      className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${
        theme === t ? "bg-ink text-canvas" : "text-ink-soft hover:text-ink"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div
      role="group"
      aria-label="Color theme"
      className={`flex gap-1 rounded-xl border border-white/10 p-1 ${className}`}
    >
      {opt("light", "☀ Light")}
      {opt("dark", "☾ Dark")}
    </div>
  );
}
