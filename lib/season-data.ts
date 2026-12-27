// Reads for the season hub (/[game]/[year]) and its Top 20. Every read is filtered to one game's
// majors in one calendar year, top 32 placings only, so a season is a handful of requests.
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import { gameConfig } from "@/lib/games";
import { seasonYearsFrom, type SeasonEvent, type SeasonResult } from "@/lib/season";
import { FROZEN, applyFrozen, rankSeason, type TopMatch, type TopResult } from "@/lib/top20";
import { chunk } from "@/lib/player-stats";
import { isMainEvent } from "@/lib/story";

export const today = () => new Date().toISOString().slice(0, 10);

async function pages<T>(q: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await q(off, off + 999);
    // throw rather than return a short list, so a failed read never gets cached as a thin season
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return out;
  }
}

/** Years with a major main event, newest first. One small read per game, cached a day. */
export const seasonYears = unstable_cache(async (game: string): Promise<number[]> => {
  const tiers = gameConfig(game).major.tiers;
  const rows = await pages<{ name: string; start_date: string | null }>((a, b) => supabasePublic().from("events").select("name, start_date")
    .eq("game_id", game).in("tier", tiers).is("deleted_at", null).not("start_date", "is", null).order("id").range(a, b));
  return seasonYearsFrom(rows, today());
}, ["season-years"], { revalidate: 86400 });

/** True for a 4-digit year this game has majors in. */
export async function isSeason(game: string, year: string): Promise<boolean> {
  if (!/^\d{4}$/.test(year)) return false;
  return (await seasonYears(game)).includes(Number(year));
}

/** A season's major events and their top 32 placings. Metadata and page share one load per render. */
export const loadSeason = cache(async (game: string, year: number) => {
  const db = supabasePublic();
  const tiers = gameConfig(game).major.tiers;
  const from = `${year}-01-01`, to = `${year}-12-31`;
  const ev = await pages<any>((a, b) => db.from("events").select("id, slug, name, start_date, tier, city, country, player_count, formats(label)")
    .eq("game_id", game).in("tier", tiers).is("deleted_at", null).gte("start_date", from).lte("start_date", to).order("id").range(a, b));
  // top 32 placings by event id, 60 events a request: joining results to events on date and tier times out
  const rs = (await Promise.all(chunk(ev.map((e) => e.id as string), 60).map((ids) => pages<any>((a, b) => db.from("results")
    .select("placement, event_id, players(id, slug, name, country), archetypes(slug, name)")
    .in("event_id", ids).is("deleted_at", null).not("placement", "is", null).lte("placement", 32).order("id").range(a, b))))).flat();
  const events: SeasonEvent[] = ev.map((e) => ({ id: e.id, slug: e.slug, name: e.name, start_date: e.start_date, tier: e.tier, city: e.city, country: e.country, player_count: e.player_count, format: e.formats?.label ?? null }));
  const results: SeasonResult[] = rs.map((r) => ({ event_id: r.event_id, placement: r.placement, player: r.players, hero: r.archetypes }));
  return { events, results, tiers };
});

/** How many players get match and rating reads: the top of the finish-points table, with room to move. */
const POOL = 45;

/** The Top 20: finish points from the season load, then matches and ratings for the leading players only. */
export const loadTop20 = cache(async (game: string, year: number) => {
  const s = await loadSeason(game, year);
  const byId = new Map(s.events.map((e) => [e.id, e]));
  const results: TopResult[] = s.results.filter((r) => r.player && byId.has(r.event_id))
    .map((r) => ({ placement: r.placement, player: r.player!, hero: r.hero, event: byId.get(r.event_id)! }));
  // a locked order (FROZEN) keeps its players in the pool even if late results push them down
  const frozen = FROZEN[`${game}/${year}`];
  const lockedIds = frozen ? results.filter((r) => frozen.includes(r.player.slug)).map((r) => r.player.id) : [];
  const pool = [...new Set([...rankSeason({ results, tiers: s.tiers, n: POOL }).map((r) => r.player.id), ...lockedIds])];
  if (!pool.length) return { ranked: [], tiers: s.tiers };
  const db = supabasePublic();
  const from = `${year}-01-01`, to = `${year}-12-31`;
  const ids = new Set(pool);
  // main events only; one read per side of the match (player_a, player_b), 60 events a request
  const main = s.events.filter((e) => isMainEvent(e.name)).map((e) => e.id);
  const [matches, hist] = await Promise.all([
    gameConfig(game).matches
      ? Promise.all((["player_a", "player_b"] as const).flatMap((col) => chunk(main, 60).map((evs) => pages<any>((a, b) => db.from("matches")
        .select("id, player_a, player_b, winner, stage")
        .is("deleted_at", null).not("player_b", "is", null).in(col, pool).in("event_id", evs).order("id").range(a, b))))).then((x) => x.flat())
      : Promise.resolve([] as any[]),
    pages<{ player_id: string; rating: number; played_on: string }>((a, b) => db.from("rating_history").select("player_id, rating, played_on")
      .eq("game_id", game).in("player_id", pool).gte("played_on", from).lte("played_on", to).order("played_on").order("player_id").range(a, b)),
  ]);
  // a match between two pool players comes back twice
  const seen = new Set<string>();
  const ms: TopMatch[] = [];
  for (const m of matches) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    ms.push({ player_a: m.player_a, player_b: m.player_b, winner: m.winner, stage: m.stage });
  }
  const ratings = new Map<string, number>();
  for (const h of hist) if (ids.has(h.player_id)) ratings.set(h.player_id, Number(h.rating)); // ordered by date: the last one stays
  const all = rankSeason({ results, tiers: s.tiers, matches: ms, ratings, n: pool.length });
  return { ranked: applyFrozen(all, frozen), tiers: s.tiers };
});
