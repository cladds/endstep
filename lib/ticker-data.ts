// Data for the ticker strip. Two small indexed reads (events by start_date, winners by event and
// placement), cached 5 minutes and shared by every page. The layout wraps it in safe() with a time cap.
import { unstable_cache } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import { gameConfig } from "@/lib/games";
import { TICKER_TIERS, addDays, pickTicker, type TickerEvent } from "@/lib/ticker";

export type TickerWinner = { event_id: string; player: { slug: string; name: string; country: string | null } | null; hero: { slug: string; name: string } | null };
export type TickerScope = {
  /** game id, or "all" */
  scope: string;
  live: TickerEvent[];
  next: TickerEvent | null;
  last: { event: TickerEvent; winner: TickerWinner }[];
};
export type TickerData = { today: string; scopes: TickerScope[] };

const tiersFor = (game: string) => TICKER_TIERS[game] ?? gameConfig(game).top.tiers;

async function load(games: string[], active: string[]): Promise<TickerData> {
  const today = new Date().toISOString().slice(0, 10);
  const db = supabasePublic();
  const tiers = [...new Set(games.flatMap(tiersFor))];
  // a window round today: recent results behind, the next big event ahead
  const { data, error } = await db.from("events")
    .select("id, slug, name, game_id, tier, start_date, end_date, city, country")
    .is("deleted_at", null).in("game_id", games).in("tier", tiers)
    .gte("start_date", addDays(today, -45)).lte("start_date", addDays(today, 240))
    .order("start_date", { ascending: true }).limit(800);
  if (error) throw new Error(`ticker events: ${error.message}`);
  const events = ((data ?? []) as TickerEvent[]).filter((e) => e.start_date && tiersFor(e.game_id).includes(e.tier));

  const picks = [
    ...games.map((g) => ({ scope: g, ...pickTicker(events, today, g) })),
    { scope: "all", ...pickTicker(events, today, null, active) },
  ];
  // winners for the few most recent finished events in each scope
  const want = [...new Set(picks.flatMap((p) => p.recent.slice(0, 4).map((e) => e.id)))];
  const winners = new Map<string, TickerWinner>();
  if (want.length) {
    const { data: rs, error: re } = await db.from("results")
      .select("event_id, players(slug, name, country), archetypes(slug, name)")
      .in("event_id", want).eq("placement", 1).is("deleted_at", null);
    if (re) throw new Error(`ticker winners: ${re.message}`);
    for (const r of (rs ?? []) as any[]) if (r.players && !winners.has(r.event_id)) winners.set(r.event_id, { event_id: r.event_id, player: r.players, hero: r.archetypes });
  }

  const scopes: TickerScope[] = picks.map((p) => {
    const done = p.recent.filter((e) => winners.has(e.id));
    // all games: the latest winner from each game, newest first, two at most
    const last = p.scope === "all"
      ? active.map((g) => done.find((e) => e.game_id === g)).filter((e): e is TickerEvent => !!e)
        .sort((a, b) => b.start_date.localeCompare(a.start_date)).slice(0, 2)
      : done.slice(0, 1);
    return { scope: p.scope, live: p.live, next: p.next, last: last.map((event) => ({ event, winner: winners.get(event.id)! })) };
  });
  return { today, scopes };
}

/** Ticker for every game plus "all", cached 5 minutes. Throws on a failed read: callers wrap it in safe(). */
export const tickerData = unstable_cache(load, ["ticker-strip"], { revalidate: 300 });
