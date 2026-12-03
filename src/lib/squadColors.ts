import type { CSSProperties } from "react";

/**
 * Each squad gets its own color, by its place in the squad list (ordered by
 * start time), so Squad A and Squad B read apart at a glance on every screen.
 * The colors live in globals.css as --squad-1 … --squad-4.
 */
export function squadColor(index: number): string {
  return `var(--squad-${(Math.max(0, index) % 4) + 1})`;
}

/** A squad filter button: filled in the squad's color when picked, outlined when not. */
export function squadPill(index: number, active: boolean): CSSProperties {
  const c = squadColor(index);
  return active
    ? { background: c, color: "#0f1216", fontWeight: 700, boxShadow: "none", border: "none" }
    : {
        background: `color-mix(in srgb, ${c} 12%, transparent)`,
        color: c,
        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${c} 55%, transparent)`,
        border: "none",
      };
}

/** Squad name shown as a label (e.g. the Squad column): just the squad's color. */
export function squadText(index: number): CSSProperties {
  return { color: squadColor(index), fontWeight: 700 };
}
