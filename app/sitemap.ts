import type { MetadataRoute } from "next";
import { createClient } from "@supabase/supabase-js";
import { cardHref } from "@/lib/cards";

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://endstep.wiki";
export const revalidate = 86400;

// public read only, no cookies needed
const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

async function all<T>(table: string, cols: string, decksOnly = false): Promise<T[]> {
  const out: T[] = [];
  for (let off = 0; ; off += 1000) {
    let q = db().from(table).select(cols).is("deleted_at", null).order("id");
    if (decksOnly) q = q.not("deck", "is", null);
    const { data } = await q.range(off, off + 999);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return out;
  }
}

// cards and sets have no deleted_at; only list games that are live
async function live<T>(table: string, cols: string, games: string[]): Promise<T[]> {
  const out: T[] = [];
  for (let off = 0; ; off += 1000) {
    const { data } = await db().from(table).select(cols).in("game_id", games).order("game_id").order("id").range(off, off + 999);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return out;
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { data: activeGames } = await db().from("games").select("id").eq("is_active", true);
  const games = (activeGames ?? []).map((g) => g.id);
  const [events, players, heroes, teams, decks] = await Promise.all([
    all<{ slug: string; game_id: string; updated_at: string }>("events", "slug, game_id, updated_at"),
    all<{ slug: string; updated_at: string }>("players", "slug, updated_at"),
    all<{ slug: string; game_id: string; updated_at: string }>("archetypes", "slug, game_id, updated_at"),
    all<{ slug: string; updated_at: string }>("teams", "slug, updated_at"),
    all<{ id: string; updated_at: string; events: { game_id: string } | null }>("results", "id, updated_at, events(game_id)", true),
  ]);
  // games not launched yet (hidden preview) stay out of the sitemap
  const on = new Set(games);
  const [cards, sets] = await Promise.all([
    live<{ game_id: string; id: string; name: string; pitch: number | null }>("cards", "game_id, id, name, pitch", games),
    live<{ game_id: string; id: string }>("sets", "game_id, id", games),
  ]);
  // series portals for tiers with a recorded winner, and a records page per game
  const { data: tiers } = await db().from("tiers").select("game_id, id").in("game_id", games).neq("id", "other");
  // tiers with a recorded winner come precomputed (game_stats); one count per tier if that read fails
  const { data: won, error: wonErr } = await db().from("game_stats").select("game_id, winner_tiers").in("game_id", games);
  const hasWinner = wonErr ? null : new Set((won ?? []).flatMap((g) => (g.winner_tiers ?? []).map((t: string) => `${g.game_id}/${t}`)));
  const series = (await Promise.all((tiers ?? []).map(async (t) => {
    if (hasWinner) return hasWinner.has(`${t.game_id}/${t.id}`) ? [`/${t.game_id}/series/${t.id}`] : [];
    const { count } = await db().from("results").select("id, events!inner(game_id, tier)", { count: "exact", head: true })
      .eq("placement", 1).is("deleted_at", null).eq("events.game_id", t.game_id).eq("events.tier", t.id);
    return count ? [`/${t.game_id}/series/${t.id}`] : [];
  }))).flat();
  const fixed = ["", "/fab", "/fab/events", "/fab/archetypes", "/fab/decks", "/fab/meta", "/fab/matchups", "/fab/champions", "/fab/watch", "/fab/cards", "/fab/sets", "/players", "/teams", "/events", "/about", "/news", "/news/fab", "/news/ptcg", "/fab/ratings"]
    .map((p) => ({ url: `${SITE}${p}`, changeFrequency: "daily" as const, priority: p === "" ? 1 : 0.8 }));
  const portals = [...series, ...games.map((g) => `/${g}/records`)].map((p) => ({ url: `${SITE}${p}`, changeFrequency: "weekly" as const, priority: 0.7 }));
  return [
    ...fixed,
    ...portals,
    ...events.filter((e) => on.has(e.game_id)).map((e) => ({ url: `${SITE}/${e.game_id}/events/${e.slug}`, lastModified: e.updated_at, priority: 0.6 })),
    ...heroes.filter((h) => on.has(h.game_id)).map((h) => ({ url: `${SITE}/${h.game_id}/archetypes/${h.slug}`, lastModified: h.updated_at, priority: 0.7 })),
    ...players.map((p) => ({ url: `${SITE}/players/${p.slug}`, lastModified: p.updated_at, priority: 0.5 })),
    ...decks.filter((d) => on.has(d.events?.game_id ?? "fab")).map((d) => ({ url: `${SITE}/${d.events?.game_id ?? "fab"}/decks/${d.id}`, lastModified: d.updated_at, priority: 0.6 })),
    ...cards.map((c) => ({ url: `${SITE}${cardHref(c.game_id, c)}`, priority: 0.4 })),
    ...sets.map((x) => ({ url: `${SITE}/${x.game_id}/sets/${encodeURIComponent(x.id)}`, priority: 0.4 })),
    ...teams.map((t) => ({ url: `${SITE}/teams/${t.slug}`, lastModified: t.updated_at, priority: 0.5 })),
  ];
}
