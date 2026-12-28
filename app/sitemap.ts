import type { MetadataRoute } from "next";
import { createClient } from "@supabase/supabase-js";
import { cardHref } from "@/lib/cards";
import { seasonYears } from "@/lib/season-data";
import { must } from "@/lib/must";

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://endstep.wiki";

// public read only, no cookies needed
const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

type Q = (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>;
// pages of 1000 (the API cap), fetched 6 at a time; stops at the first short page
async function paged<T>(q: Q): Promise<T[]> {
  const out: T[] = [];
  for (let wave = 0; ; wave += 6) {
    const pages = await Promise.all([0, 1, 2, 3, 4, 5].map(async (i) => {
      const from = (wave + i) * 1000;
      const { data, error } = await q(from, from + 999);
      if (error) throw error;
      return (data ?? []) as T[];
    }));
    for (const p of pages) out.push(...p);
    if (pages.some((p) => p.length < 1000)) return out;
  }
}
const all = <T,>(table: string, cols: string, decksOnly = false) => paged<T>((a, b) => {
  let q = db().from(table).select(cols).is("deleted_at", null);
  if (decksOnly) q = q.not("deck", "is", null);
  return q.order("id").range(a, b) as any;
});
// cards and sets have no deleted_at; only list games that are live
const live = <T,>(table: string, cols: string, games: string[]) =>
  paged<T>((a, b) => db().from(table).select(cols).in("game_id", games).order("game_id").order("id").range(a, b) as any);

// Over 50k URLs in all, so split: /sitemap/0.xml pages, 1 players, 2 cards, 3 decks (robots.ts lists them).
// Next prebuilds these at deploy, then refreshes hourly. A slow database must never fail a deploy:
// at build time a part that errors ships empty and fills in on the first refresh.
export const revalidate = 3600;
export async function generateSitemaps() {
  return [{ id: 0 }, { id: 1 }, { id: 2 }, { id: 3 }];
}

export default async function sitemap({ id }: { id: number | Promise<number> }): Promise<MetadataRoute.Sitemap> {
  const part = Number(await id);
  try {
    return await build(part);
  } catch (e) {
    if (process.env.NEXT_PHASE === "phase-production-build") { console.warn(`sitemap ${part} skipped at build:`, (e as Error)?.message ?? e); return []; }
    throw e;
  }
}

async function build(part: number): Promise<MetadataRoute.Sitemap> {
  const { data: activeGames } = await must(db().from("games").select("id").eq("is_active", true), "sitemap games");
  const games = (activeGames ?? []).map((g) => g.id);
  // games not launched yet (hidden preview) stay out of the sitemap
  const on = new Set(games);

  if (part === 1) {
    // players with results in a live game (player_game_stats has no FK to embed, so join here)
    const [stats, players] = await Promise.all([
      // only players worth a search result (a top 8 or 3+ results); the rest stay reachable but unlisted and noindex
      paged<{ player_id: string }>((a, b) => db().from("player_game_stats").select("player_id").in("game_id", games).or("top8s.gt.0,results.gte.3").order("game_id").order("player_id").range(a, b) as any),
      all<{ id: string; slug: string; updated_at: string }>("players", "id, slug, updated_at"),
    ]);
    const ids = new Set(stats.map((r) => r.player_id));
    return players.filter((p) => ids.has(p.id)).map((p) => ({ url: `${SITE}/players/${p.slug}`, lastModified: p.updated_at, priority: 0.5 }));
  }
  if (part === 2) {
    const cards = await live<{ game_id: string; id: string; name: string; pitch: number | null }>("cards", "game_id, id, name, pitch", games);
    return cards.map((c) => ({ url: `${SITE}${cardHref(c.game_id, c)}`, priority: 0.4 }));
  }
  if (part === 3) {
    const decks = await all<{ id: string; updated_at: string; events: { game_id: string } | null }>("results", "id, updated_at, events(game_id)", true);
    return decks.filter((d) => on.has(d.events?.game_id ?? "fab")).map((d) => ({ url: `${SITE}/${d.events?.game_id ?? "fab"}/decks/${d.id}`, lastModified: d.updated_at, priority: 0.6 }));
  }

  const [events, heroes, teams, sets] = await Promise.all([
    all<{ slug: string; game_id: string; updated_at: string }>("events", "slug, game_id, updated_at"),
    all<{ slug: string; game_id: string; updated_at: string }>("archetypes", "slug, game_id, updated_at"),
    all<{ slug: string; updated_at: string }>("teams", "slug, updated_at"),
    live<{ game_id: string; id: string }>("sets", "game_id, id", games),
  ]);
  // series portals for tiers with a recorded winner, and a records page per game
  const { data: tiers } = await must(db().from("tiers").select("game_id, id").in("game_id", games).neq("id", "other"), "sitemap tiers");
  // tiers with a recorded winner come precomputed (game_stats); one count per tier if that read fails
  const { data: won, error: wonErr } = await db().from("game_stats").select("game_id, winner_tiers").in("game_id", games);
  const hasWinner = wonErr ? null : new Set((won ?? []).flatMap((g) => (g.winner_tiers ?? []).map((t: string) => `${g.game_id}/${t}`)));
  const series = (await Promise.all((tiers ?? []).map(async (t) => {
    if (hasWinner) return hasWinner.has(`${t.game_id}/${t.id}`) ? [`/${t.game_id}/series/${t.id}`] : [];
    const { count } = await must(db().from("results").select("id, events!inner(game_id, tier)", { count: "exact", head: true })
      .eq("placement", 1).is("deleted_at", null).eq("game_id", t.game_id).eq("events.tier", t.id), "sitemap winners");
    return count ? [`/${t.game_id}/series/${t.id}`] : [];
  }))).flat();
  const fixed = ["", "/fab", "/fab/events", "/fab/archetypes", "/fab/decks", "/fab/meta", "/fab/matchups", "/fab/champions", "/fab/watch", "/fab/cards", "/fab/sets", "/teams", "/events", "/about", "/news", "/news/fab", "/news/ptcg", "/fab/ratings", "/fab/daily", "/fab/daily/deepcut", "/fab/daily/card", "/fab/daily/art", "/fab/daily/champion"]
    .map((p) => ({ url: `${SITE}${p}`, changeFrequency: "daily" as const, priority: p === "" ? 1 : 0.8 }));
  // season hubs and their Top 20, one per year with majors
  const seasons = (await Promise.all(games.map(async (g) => (await seasonYears(g)).flatMap((y) => [`/${g}/${y}`, `/${g}/${y}/top-20`])))).flat();
  const portals = [...series, ...seasons, ...games.flatMap((g) => [`/${g}/records`, `/${g}/players`])].map((p) => ({ url: `${SITE}${p}`, changeFrequency: "weekly" as const, priority: 0.7 }));
  return [
    ...fixed,
    ...portals,
    ...events.filter((e) => on.has(e.game_id)).map((e) => ({ url: `${SITE}/${e.game_id}/events/${e.slug}`, lastModified: e.updated_at, priority: 0.6 })),
    ...heroes.filter((h) => on.has(h.game_id)).map((h) => ({ url: `${SITE}/${h.game_id}/archetypes/${h.slug}`, lastModified: h.updated_at, priority: 0.7 })),
    ...sets.map((x) => ({ url: `${SITE}/${x.game_id}/sets/${encodeURIComponent(x.id)}`, priority: 0.4 })),
    ...teams.map((t) => ({ url: `${SITE}/teams/${t.slug}`, lastModified: t.updated_at, priority: 0.5 })),
  ];
}
