// What the ticker strip under the header shows: events running today, else the next big one, plus the
// latest result. Pure, no "@/" imports, so lib/ticker.test.ts runs under node. Data: lib/ticker-data.ts.

export type TickerEvent = {
  id: string; slug: string; name: string; game_id: string; tier: string;
  start_date: string; end_date: string | null; city: string | null; country: string | null;
};
export type TickerPick = { live: TickerEvent[]; next: TickerEvent | null; recent: TickerEvent[] };

/** Tiers worth a place in the strip, per game. Unknown games fall back to the tiers passed in. */
export const TICKER_TIERS: Record<string, string[]> = {
  fab: ["world_championship", "pro_tour", "nationals", "calling"],
  ptcg: ["world_championship", "international", "national", "regional"],
  mtg: ["world_championship", "pro_tour", "spotlight"],
  ygo: ["world_championship", "wcq", "ycs"],
};

const DAY = 864e5;
const toDay = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);
export const addDays = (d: string, n: number) => new Date(toDay(d) + n * DAY).toISOString().slice(0, 10);
/** Whole days from a to b (b later is positive). */
export const daysBetween = (a: string, b: string) => Math.round((toDay(b) - toDay(a)) / DAY);

/** Last day of an event. No end date: the start day (Pokémon regionals list one date). */
export const lastDay = (e: Pick<TickerEvent, "start_date" | "end_date">) => (e.end_date && e.end_date > e.start_date ? e.end_date : e.start_date);

/** Running today (UTC date), from the start to the listed end. Capped at 5 days so a bad end date can't stick. */
export const isLive = (e: TickerEvent, today: string) => e.start_date <= today && today <= lastDay(e) && today <= addDays(e.start_date, 4);

/** "Day 2" for a multi-day event that is on, else null. */
export const dayOf = (e: TickerEvent, today: string) => {
  const span = daysBetween(e.start_date, lastDay(e));
  const n = daysBetween(e.start_date, today) + 1;
  return span > 0 && n >= 1 && n <= span + 1 ? n : null;
};

/**
 * Pick for one scope. events: any order, already limited to ticker tiers. game: one game's id, or
 * null for all games (games then limits which ones count). Side events ("Calling X (Blitz)") are left out.
 */
export function pickTicker(events: TickerEvent[], today: string, game: string | null, games?: string[]): TickerPick {
  const mine = events.filter((e) => (game ? e.game_id === game : !games || games.includes(e.game_id)) && !/\(/.test(e.name));
  const byStart = [...mine].sort((a, b) => a.start_date.localeCompare(b.start_date) || a.name.localeCompare(b.name));
  const live = byStart.filter((e) => isLive(e, today));
  const next = byStart.find((e) => e.start_date > today) ?? null;
  const recent = byStart.filter((e) => lastDay(e) < today && !live.includes(e)).reverse();
  return { live: live.slice(0, 2), next, recent };
}

/** "Tomorrow", "In 3 days". Null on or after the start day. */
export function countdownText(start: string, today: string): string | null {
  const n = daysBetween(today, start);
  if (n <= 0) return null;
  return n === 1 ? "Tomorrow" : `In ${n} days`;
}
