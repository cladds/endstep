import type { MetadataRoute } from "next";
import { createClient } from "@supabase/supabase-js";

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://endstep.wiki";
export const revalidate = 86400;

// public read only, no cookies needed
const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

async function all<T>(table: string, cols: string, decksOnly = false): Promise<T[]> {
  const out: T[] = [];
  for (let off = 0; ; off += 1000) {
    let q = db().from(table).select(cols).is("deleted_at", null);
    if (decksOnly) q = q.not("deck", "is", null);
    const { data } = await q.range(off, off + 999);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return out;
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [events, players, heroes, teams, decks] = await Promise.all([
    all<{ slug: string; game_id: string; updated_at: string }>("events", "slug, game_id, updated_at"),
    all<{ slug: string; updated_at: string }>("players", "slug, updated_at"),
    all<{ slug: string; game_id: string; updated_at: string }>("archetypes", "slug, game_id, updated_at"),
    all<{ slug: string; updated_at: string }>("teams", "slug, updated_at"),
    all<{ id: string; updated_at: string; events: { game_id: string } | null }>("results", "id, updated_at, events(game_id)", true),
  ]);
  const fixed = ["", "/fab/events", "/fab/archetypes", "/fab/decks", "/fab/meta", "/fab/champions", "/fab/watch", "/players", "/teams", "/about"]
    .map((p) => ({ url: `${SITE}${p}`, changeFrequency: "daily" as const, priority: p === "" ? 1 : 0.8 }));
  return [
    ...fixed,
    ...events.map((e) => ({ url: `${SITE}/${e.game_id}/events/${e.slug}`, lastModified: e.updated_at, priority: 0.6 })),
    ...heroes.map((h) => ({ url: `${SITE}/${h.game_id}/archetypes/${h.slug}`, lastModified: h.updated_at, priority: 0.7 })),
    ...players.map((p) => ({ url: `${SITE}/players/${p.slug}`, lastModified: p.updated_at, priority: 0.5 })),
    ...decks.map((d) => ({ url: `${SITE}/${d.events?.game_id ?? "fab"}/decks/${d.id}`, lastModified: d.updated_at, priority: 0.6 })),
    ...teams.map((t) => ({ url: `${SITE}/teams/${t.slug}`, lastModified: t.updated_at, priority: 0.5 })),
  ];
}
