// Small pure helpers behind lib/facts.ts and the refresh-facts job. No "@/" imports, so the unit
// tests (lib/facts-util.test.ts) run under plain node.

/** How many numbers in a list sorted high to low are strictly above x. */
export function countAbove(sortedDesc: number[], x: number): number {
  let lo = 0, hi = sortedDesc.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedDesc[mid] > x) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** An event has full standings on record, not just the top 8: more than 8 results and at least half the field. */
export function hasFullStandings(results: number, playerCount: number | null): boolean {
  return results > 8 && (playerCount ? results >= 0.5 * playerCount : results >= 16);
}

/**
 * Each player's rating going into an event, from rating_history rows sorted newest first per player.
 * Only established ratings count (RD 150 or under), and a player whose last day before the event had
 * two different ratings (two events that day) gets NaN: the order is unknown.
 */
export function ratingsGoingIn(rows: { player_id: string; rating: number; rd: number; played_on: string }[]): Map<string, number> {
  const pre = new Map<string, number>();
  const lastDay = new Map<string, string>();
  for (const r of rows) {
    if (!pre.has(r.player_id)) { pre.set(r.player_id, Number(r.rd) <= 150 ? Number(r.rating) : NaN); lastDay.set(r.player_id, r.played_on); }
    else if (lastDay.get(r.player_id) === r.played_on && pre.get(r.player_id) !== Number(r.rating)) pre.set(r.player_id, NaN);
  }
  return pre;
}

/** Players with results in more than one game keep one key per game: "rival" becomes "rival-fab". */
export function suffixKey(key: string, game: string, multiGame: boolean): string {
  return multiGame && !key.endsWith(`-${game}`) ? `${key}-${game}` : key;
}

/** Split a list into runs of n. */
export function chunks<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/** PostgREST and Postgres errors that mean the table is not there yet (migration not applied). */
export function isMissingTable(e: { code?: string; message?: string } | null | undefined): boolean {
  if (!e) return false;
  return e.code === "PGRST205" || e.code === "42P01" || /could not find the table|does not exist/i.test(e.message ?? "");
}
