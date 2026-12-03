import { cashingSpots, distributePayouts } from "@/lib/payouts";
import { bracketPayout } from "@/lib/bracketPots";

/**
 * Winners and money for every kind of side pot.
 *
 * Kept apart from the UI so the same rules drive the host panel, the public
 * page and any payout sheet later — a pot should never be worth one number in
 * one place and a different number somewhere else.
 */

export interface Buyer {
  entryId: string;
  name: string;
  handicap: number;
  quantity: number;
}

export interface GameScore {
  entry_id: string;
  game_number: number;
  scratch_score: number;
}

export interface PotWin {
  entryId: string;
  name: string;
  amount: number;
  detail: string;
}

const total = (buyers: Buyer[]) => buyers.reduce((s, b) => s + b.quantity, 0);

function scoreOf(s: GameScore, buyers: Buyer[], useHandicap: boolean): number {
  const b = buyers.find((x) => x.entryId === s.entry_id);
  return s.scratch_score + (useHandicap ? (b?.handicap ?? 0) : 0);
}

/** Top score in every game, fund split evenly across the games. */
/** Where dollars that don't split evenly across a high game pot's games go. */
export type Leftover = "early_games" | "kept";

/**
 * Split a high game fund across its games. "early_games": the odd dollars go
 * one each to game 1, 2, ... so the whole pot is paid. "kept": every game gets
 * the same whole-dollar share and the odd dollars are kept aside.
 */
export function gamePools(fund: number, games: number, leftover: Leftover = "early_games") {
  const n = Math.max(1, games);
  const share = Math.floor(fund / n);
  const remainder = fund - share * n;
  const pools = Array.from({ length: n }, (_, i) => share + (leftover === "early_games" && i < remainder ? 1 : 0));
  return { pools, kept: leftover === "kept" ? remainder : 0, share, remainder };
}

/** A tie splits a pool to the dollar; any odd dollar goes to the first name. */
export function splitTie(pool: number, ways: number): number[] {
  const n = Math.max(1, ways);
  const each = Math.floor(pool / n);
  return Array.from({ length: n }, (_, i) => each + (i === 0 ? pool - each * n : 0));
}

/** Default eliminator payout: 1 place for every 6 entries. */
export const ELIMINATOR_RATIO = 6;

/** How many places an eliminator pays: 1 per `ratio` entries, at least 1. */
export function eliminatorPlaces(entries: number, ratio: number): number {
  return cashingSpots(entries, ratio || ELIMINATOR_RATIO);
}

/**
 * Eliminator prize shares for the top `places`, on the same curve as the
 * tournament payouts: the last one standing gets the most, stepping down by
 * place, rounded to $5 and adding up to the fund.
 */
export function eliminatorShares(fund: number, places: number): number[] {
  const n = Math.max(1, Math.floor(places));
  if (n === 1) return [fund];
  return distributePayouts(fund, n).map((r) => r.amount);
}

export function highGameWins(
  buyers: Buyer[],
  scores: GameScore[],
  buyIn: number,
  games: number,
  useHandicap: boolean,
  leftover: Leftover = "early_games",
): PotWin[] {
  const fund = total(buyers) * buyIn;
  const { pools } = gamePools(fund, games, leftover);
  const wins: PotWin[] = [];

  for (let n = 1; n <= games; n++) {
    const pool = pools[n - 1] ?? 0;
    const inGame = scores
      .filter((s) => s.game_number === n && buyers.some((b) => b.entryId === s.entry_id))
      .map((s) => ({ id: s.entry_id, val: scoreOf(s, buyers, useHandicap) }));
    if (!inGame.length) continue;

    const top = Math.max(...inGame.map((x) => x.val));
    const leaders = inGame.filter((x) => x.val === top);
    const amounts = splitTie(pool, leaders.length);

    for (const [i, l] of leaders.entries()) {
      wins.push({
        entryId: l.id,
        name: buyers.find((b) => b.entryId === l.id)?.name ?? "—",
        amount: amounts[i],
        detail: `Game ${n} high (${top})${leaders.length > 1 ? ", split" : ""}`,
      });
    }
  }
  return wins;
}

/** One leaderboard on total series, paying 1 in N of the buyers. */
export function highSeriesWins(
  buyers: Buyer[],
  scores: GameScore[],
  buyIn: number,
  ratio: number,
  useHandicap: boolean,
): PotWin[] {
  const fund = total(buyers) * buyIn;
  const spots = cashingSpots(total(buyers), ratio || 5);
  const amounts = distributePayouts(fund, spots);

  const ranked = buyers
    .map((b) => {
      const mine = scores.filter((s) => s.entry_id === b.entryId);
      const t = mine.reduce((sum, g) => sum + scoreOf(g, buyers, useHandicap), 0);
      return { b, total: t };
    })
    .filter((r) => r.total > 0)
    .sort((x, y) => y.total - x.total);

  return ranked.slice(0, spots).map((r, i) => ({
    entryId: r.b.entryId,
    name: r.b.name,
    amount: amounts[i]?.amount ?? 0,
    detail: `${i + 1}${i === 0 ? "st" : i === 1 ? "nd" : i === 2 ? "rd" : "th"} series (${r.total})`,
  }));
}

/**
 * Bottom finishers are cut after every game until one is left. The cut size is
 * derived so the field lands on a single survivor within the games available.
 */
export function eliminatorWins(
  buyers: Buyer[],
  scores: GameScore[],
  buyIn: number,
  games: number,
  useHandicap: boolean,
): PotWin[] {
  const fund = total(buyers) * buyIn;
  let alive = buyers.map((b) => b.entryId);
  if (alive.length < 2 || games < 1) return [];

  const cut = Math.max(1, Math.ceil((alive.length - 1) / games));

  for (let n = 1; n <= games && alive.length > 1; n++) {
    const played = scores
      .filter((s) => s.game_number === n && alive.includes(s.entry_id))
      .map((s) => ({ id: s.entry_id, val: scoreOf(s, buyers, useHandicap) }));

    if (played.length < alive.length) return [];

    played.sort((a, b) => b.val - a.val);
    const keep = Math.max(1, played.length - cut);
    alive = played.slice(0, keep).map((p) => p.id);
  }

  if (alive.length !== 1) return [];
  const winner = buyers.find((b) => b.entryId === alive[0]);
  if (!winner) return [];

  return [{ entryId: winner.entryId, name: winner.name, amount: fund, detail: "Last one standing" }];
}

/**
 * Eliminator payouts from the cuts the host actually made. Decided once every
 * player still alive has a score in the final game. Finishing order: still
 * alive (by total), then those cut later before those cut earlier (by total).
 * Pays 1 place per `ratio` entries (eliminatorPlaces), shared with eliminatorShares.
 */
export function eliminatorPlaceWins(
  buyers: Buyer[],
  scores: GameScore[],
  cuts: Map<string, number>,
  buyIn: number,
  games: number,
  useHandicap: boolean,
  ratio: number,
): PotWin[] {
  const fund = total(buyers) * buyIn;
  if (buyers.length < 2 || games < 1) return [];
  const places = eliminatorPlaces(buyers.length, ratio);
  const rows = buyers.map((b) => {
    const cutAfter = cuts.get(b.entryId) ?? null;
    const mine = scores.filter(
      (s) => s.entry_id === b.entryId && s.game_number <= games && (cutAfter === null || s.game_number <= cutAfter),
    );
    return {
      b,
      cutAfter,
      total: mine.reduce((t, s) => t + scoreOf(s, buyers, useHandicap), 0),
      hasFinal: mine.some((s) => s.game_number === games),
    };
  });
  const alive = rows.filter((r) => r.cutAfter === null);
  if (!alive.length || alive.some((r) => !r.hasFinal)) return [];
  // An eliminator is only decided once its cuts have been made: a cut after
  // every game before the last (unless the field is already down to the
  // places being paid). Otherwise it would just be "highest total".
  const cutGames = new Set([...cuts.values()]);
  const cutEveryGame = Array.from({ length: games - 1 }, (_, i) => i + 1).every((g) => cutGames.has(g));
  if (!cutEveryGame && alive.length > Math.max(1, places)) return [];

  rows.sort((x, y) => {
    if ((x.cutAfter === null) !== (y.cutAfter === null)) return x.cutAfter === null ? -1 : 1;
    if (x.cutAfter !== y.cutAfter) return (y.cutAfter ?? 0) - (x.cutAfter ?? 0);
    return y.total - x.total;
  });
  const n = Math.min(Math.max(1, places), rows.length);
  const shares = eliminatorShares(fund, n);
  return rows.slice(0, n).map((r, i) => ({
    entryId: r.b.entryId,
    name: r.b.name,
    amount: shares[i],
    detail: n === 1 ? "Last one standing" : `Eliminator ${ordinal(i + 1)} place`,
  }));
}

function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export interface BracketMatch {
  bracket_group: number | null;
  round_number: number;
  entry_a: string | null;
  entry_b: string | null;
  winner_entry_id: string | null;
  status: string;
}

/** First and second in each completed bracket group. */
export function bracketWins(
  matches: BracketMatch[],
  names: Record<string, string>,
  buyIn: number,
  bracketSize: number,
): PotWin[] {
  const pay = bracketPayout(buyIn, bracketSize);
  const groups = [...new Set(matches.map((m) => m.bracket_group))];
  const wins: PotWin[] = [];

  for (const g of groups) {
    const inGroup = matches.filter((m) => m.bracket_group === g);
    if (!inGroup.length) continue;
    const lastRound = Math.max(...inGroup.map((m) => m.round_number));
    const final = inGroup.find((m) => m.round_number === lastRound);
    if (final?.status !== "complete" || !final.winner_entry_id) continue;

    const loser = final.entry_a === final.winner_entry_id ? final.entry_b : final.entry_a;

    wins.push({
      entryId: final.winner_entry_id,
      name: names[final.winner_entry_id] ?? "—",
      amount: pay.winner,
      detail: `Bracket ${g} winner`,
    });
    if (loser) {
      wins.push({
        entryId: loser,
        name: names[loser] ?? "—",
        amount: pay.runnerUp,
        detail: `Bracket ${g} runner-up`,
      });
    }
  }
  return wins;
}

/** Roll every pot's wins into one line per bowler. */
export function rollUp(wins: PotWin[]) {
  const byEntry = new Map<string, { name: string; amount: number; lines: string[] }>();
  for (const w of wins) {
    const cur = byEntry.get(w.entryId) ?? { name: w.name, amount: 0, lines: [] };
    cur.amount += w.amount;
    cur.lines.push(`${w.detail} $${w.amount}`);
    byEntry.set(w.entryId, cur);
  }
  return [...byEntry.entries()]
    .map(([entryId, v]) => ({ entryId, ...v }))
    .sort((a, b) => b.amount - a.amount);
}


// --- Individual side action -------------------------------------------------
// Expands each team entry into one "buyer" per linked bowler, so the existing
// high-game / eliminator / bracket math can run per bowler. The synthetic id is
// `${entry_id}:${slot}` and the matching per-bowler scores use the same id.

export interface BowlerLink {
  entry_id: string;
  bowler_slot: number | null;
  bowler_id: string | null;
  name: string;
  handicap: number | null;
}

export interface BowlerGame {
  entry_id: string;
  bowler_slot: number | null;
  bowler_id: string | null;
  game_number: number;
  scratch_score: number;
}

const bowlerKey = (entryId: string, slot: number | null, bid: string | null) =>
  `${entryId}:${slot ?? bid ?? "solo"}`;

/** Turn team buyers + bowler links into per-bowler buyers. Each bowler inherits
 *  the team's buy quantity so a team that bought 2 brackets enters each member. */
export function expandToBowlers(
  buyers: Buyer[],
  links: BowlerLink[],
): Buyer[] {
  const out: Buyer[] = [];
  for (const b of buyers) {
    const mine = links.filter((l) => l.entry_id === b.entryId);
    if (mine.length === 0) {
      out.push(b);
      continue;
    }
    for (const l of mine) {
      out.push({
        entryId: bowlerKey(l.entry_id, l.bowler_slot, l.bowler_id),
        name: l.name,
        handicap: l.handicap ?? 0,
        quantity: b.quantity,
      });
    }
  }
  return out;
}

/** Per-bowler game scores reshaped to the synthetic buyer id. */
export function expandScores(games: BowlerGame[]): GameScore[] {
  return games.map((g) => ({
    entry_id: bowlerKey(g.entry_id, g.bowler_slot, g.bowler_id),
    game_number: g.game_number,
    scratch_score: g.scratch_score,
  }));
}
