import { supabasePublic } from "@/lib/supabase/public";
import { isMissing } from "@/lib/summary";

export type NewsItem = { id: string; url: string; title: string; snippet: string | null; published_at: string; game_id: string | null; news_sources: { name: string; is_official: boolean; feed_url: string } | null };

/** Latest visible headlines, all games or one. Empty when the table isn't there yet; any other failed read throws.
 *  Fan sites repost official articles under the same title: keep the newest copy, official first. */
export async function latestNews(game?: string, limit = 60): Promise<NewsItem[]> {
  let q = supabasePublic().from("news_items")
    .select("id, url, title, snippet, published_at, game_id, news_sources(name, is_official, feed_url)")
    .eq("hidden", false).order("published_at", { ascending: false }).limit(limit + 20);
  if (game) q = q.eq("game_id", game);
  const { data, error } = await q;
  if (error) { if (isMissing(error)) return []; throw new Error(`news: ${error.message}`); }
  const rows = (data ?? []) as unknown as NewsItem[];
  const key = (x: NewsItem) => `${x.game_id}|${x.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()}`;
  const official = new Set(rows.filter((x) => x.news_sources?.is_official).map(key));
  const seen = new Set<string>();
  return rows.filter((x) => {
    const k = key(x);
    if (seen.has(k) || (official.has(k) && !x.news_sources?.is_official)) return false;
    seen.add(k);
    return true;
  }).slice(0, limit);
}
