import { createClient } from "@supabase/supabase-js";
import { logged } from "../lib/sync-log.mts";

// Rebuilds the precomputed summaries pages read instead of aggregating results on request:
// game_stats (hubs, homepage, sitemap), archetype_daily (meta, hub meta, event summaries, hero OG),
// player_game_stats + player_tier_stats (player_stats view, /players, records) and card_usage_monthly
// (card pages, cards index). Needs migration 20261223130100_precomputed_summaries.
// Run after result imports: node --experimental-strip-types scripts/sync/run.ts refresh-summaries
// Optional SUMMARY_GAME=fab limits it to one game. No schedule here, so refuse HTTP calls.
const AREAS = ["refresh_game_stats", "refresh_archetype_daily", "refresh_player_stats", "refresh_card_usage"] as const;

export default async (req?: Request) => {
  if (req) return new Response("Not found", { status: 404 });
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const game = process.env.SUMMARY_GAME || null;
  return logged(supabase, "refresh-summaries", async () => {
    const stats: Record<string, unknown> = {};
    const failed: string[] = [];
    for (const fn of AREAS) {
      const t = Date.now();
      const { data, error } = await supabase.rpc(fn, { p_game: game });
      const area = fn.replace("refresh_", "");
      if (error?.code === "PGRST202") return { summary: "skipped: summaries migration not applied", stats: { skipped: true } };
      if (error) { failed.push(`${area}: ${error.message}`); continue; }
      stats[area] = { rows: data, ms: Date.now() - t };
    }
    if (failed.length) throw new Error(failed.join("; "));
    const parts = Object.entries(stats).map(([k, v]) => `${k} ${(v as { rows: number }).rows}`);
    return { summary: `${game ?? "all games"}: ${parts.join(", ")}`, stats };
  });
};
