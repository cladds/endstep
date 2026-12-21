import { createClient } from "@supabase/supabase-js";
import { GAME_KEYWORDS, NEWS_SOURCES } from "../../lib/news-sources.ts";
import { fetchFeed, parseFeed, tagGame } from "../../lib/news-feed.ts";
import { logged } from "../lib/sync-log.mts";

// News headlines from publisher and outlet feeds (lib/news-sources.ts). No Netlify schedule:
// GitHub Actions runs it every 3 hours through scripts/sync/run.ts. One request per feed, in
// sequence, conditional GET so unchanged feeds cost a 304. Items dedupe on their canonical URL.
const PER_FEED = 30;

export default async () => {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  return logged(supabase, "sync-news", async () => {
    // code is the source of truth for the list; keep the table in step, without touching fetch state
    const { error: srcErr } = await supabase.from("news_sources").upsert(
      NEWS_SOURCES.map((s) => ({ id: s.id, game_id: s.game_id, name: s.name, site_url: s.site_url, feed_url: s.feed_url, is_official: !!s.official })),
      { onConflict: "id" },
    );
    if (srcErr) throw srcErr;
    const { data: rows, error } = await supabase.from("news_sources").select("id, active, etag, last_modified");
    if (error) throw error;
    const state = new Map((rows ?? []).map((r) => [r.id as string, r]));

    let items = 0, unchanged = 0;
    const failed: string[] = [];
    for (const src of NEWS_SOURCES) {
      const st = state.get(src.id);
      if (st && !st.active) continue;
      const now = new Date().toISOString();
      try {
        const res = await fetchFeed(src.feed_url, { etag: st?.etag, last_modified: st?.last_modified });
        await supabase.from("news_sources").update({ last_status: res.status, last_fetched_at: now, ...(res.status === 200 ? { etag: res.etag, last_modified: res.last_modified } : {}) }).eq("id", src.id);
        if (res.status === 304) { unchanged++; continue; }
        if (res.status !== 200) { failed.push(`${src.id} ${res.status}`); continue; }

        const seen = new Set<string>();
        const batch = [];
        for (const it of parseFeed(res.body, res.final_url).slice(0, PER_FEED)) {
          if (seen.has(it.url) || !it.published_at) continue; // undated items would re-date every run
          seen.add(it.url);
          const game_id = tagGame(src, it, GAME_KEYWORDS);
          if (game_id === undefined) continue;
          batch.push({ source_id: src.id, game_id, url: it.url, title: it.title, snippet: it.snippet, published_at: it.published_at, fetched_at: now });
        }
        if (!batch.length) continue;
        // `hidden` is not in the payload, so a staff hide survives re-syncs
        const { error: upErr } = await supabase.from("news_items").upsert(batch, { onConflict: "url" });
        if (upErr) throw upErr;
        items += batch.length;
      } catch (e) {
        failed.push(`${src.id} ${e instanceof Error ? e.message : String(e)}`.slice(0, 120));
      }
    }
    const summary = `news: ${items} items upserted, ${unchanged} feeds unchanged${failed.length ? `, failed: ${failed.join("; ")}` : ""}`;
    return { summary, stats: { items, unchanged, failed } };
  });
};
