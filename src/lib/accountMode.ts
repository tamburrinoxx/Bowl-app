/**
 * What someone uses Pinfall for. Stored two ways:
 *  - profiles.role: "bowler" for bowlers, "host" for directors (and both),
 *    which is what decides the host menus;
 *  - the account's metadata (account_mode), to tell "director" from "both".
 * Creating tournaments isn't gated by this in the database; it only shapes
 * which menus and home page someone gets.
 */
export type AccountMode = "bowler" | "director" | "both";

export const ACCOUNT_MODES: { value: AccountMode; title: string; body: string }[] = [
  {
    value: "bowler",
    title: "Bowler",
    body: "Keep score, track your games and averages, and have a profile you can enter tournaments with.",
  },
  {
    value: "director",
    title: "Tournament director",
    body: "Run tournaments: signups, check-in, lanes, scores, side action, brackets and payouts.",
  },
  {
    value: "both",
    title: "Both",
    body: "Bowl and run tournaments, with everything from both.",
  },
];

export function roleFor(mode: AccountMode): "bowler" | "host" {
  return mode === "bowler" ? "bowler" : "host";
}

/** Best guess for accounts made before the choice existed. */
export function modeOf(role: string | null | undefined, meta: unknown): AccountMode {
  const m = (meta as { account_mode?: string } | null)?.account_mode;
  if (m === "bowler" || m === "director" || m === "both") return m;
  return role === "host" || role === "admin" ? "both" : "bowler";
}

/** Where someone lands after signing in. */
export function homeFor(mode: AccountMode): string {
  return mode === "director" ? "/host/tournaments" : "/profile";
}
