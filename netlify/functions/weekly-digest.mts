import { createClient } from "@supabase/supabase-js";
import { logged } from "../lib/sync-log.mts";

// Mondays: a staff digest posted to Discord. What came in this week, which jobs failed, what needs a
// human. Does nothing until DISCORD_DIGEST_WEBHOOK is set (Discord channel > Integrations > Webhooks).
// Runs from GitHub Actions (scripts/sync/run.ts calls this with no request). Netlify no longer
// schedules it, so refuse web requests: otherwise anyone could start a sync by URL.
export default async (req?: Request) => {
  if (req) return new Response("Not found", { status: 404 });
  const hook = process.env.DISCORD_DIGEST_WEBHOOK;
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  return logged(supabase, "weekly-digest", async () => {
    if (!hook) return { summary: "skipped: DISCORD_DIGEST_WEBHOOK not set" };
    const since = new Date(Date.now() - 7 * 864e5).toISOString();
    const count = async (table: string, extra?: (q: any) => any) => {
      let q = supabase.from(table).select("*", { count: "exact", head: true }).gte("created_at", since);
      if (extra) q = extra(q);
      return (await q).count ?? 0;
    };
    const [events, results, players, decks, edits, pending] = await Promise.all([
      count("events"), count("results"), count("players"), count("results", (q) => q.not("deck", "is", null)),
      count("revisions", (q) => q.neq("author_id", "b0000000-0000-4000-8000-000000000001")),
      supabase.from("revisions").select("*", { count: "exact", head: true }).eq("status", "pending").then((r) => r.count ?? 0),
    ]);
    const [{ data: runs }, { data: health }, { data: misses }, { data: clicks }] = await Promise.all([
      supabase.from("sync_runs").select("job, ok, summary, started_at").gte("started_at", since),
      supabase.rpc("data_health"),
      supabase.from("search_log").select("term").eq("results", 0).gte("created_at", since).limit(5000),
      supabase.from("outbound_clicks").select("market").gte("created_at", since).limit(20000),
    ]);
    const failed = (runs ?? []).filter((r) => r.ok === false);
    const missTop = Object.entries((misses ?? []).reduce((m: Record<string, number>, r) => ((m[r.term] = (m[r.term] ?? 0) + 1), m), {}))
      .sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t, n]) => `${t} (${n})`);
    const lines = [
      `**Endstep weekly digest**`,
      `New this week: ${events} events, ${results} results (${decks} with decklists), ${players} players. ${edits} community edits, ${pending} waiting for review.`,
      `Buy-link clicks: ${clicks?.length ?? 0}.`,
      failed.length ? `**Job failures (${failed.length}):** ${[...new Set(failed.map((r) => `${r.job}: ${r.summary}`))].slice(0, 5).join("; ")}` : `All data jobs ran cleanly (${runs?.length ?? 0} runs).`,
      `**Needs a look:** ${(health ?? []).filter((h: any) => h.n > 0).map((h: any) => `${h.check_name}: ${h.n}`).join(" · ") || "nothing"}`,
      missTop.length ? `**Searches that found nothing:** ${missTop.join(", ")}` : "",
      `Details: https://endstep.wiki/stats`,
    ].filter(Boolean);
    const r = await fetch(hook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: lines.join("\n").slice(0, 1900) }) });
    if (!r.ok) throw new Error(`discord ${r.status}`);
    return { summary: "posted", stats: { events, results, players, pending, failed: failed.length } };
  });
};

