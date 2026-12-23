import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { logged } from "../lib/sync-log.mts";

// Daily "needs importing" ping for FaB. fabtcg.com blocks bots, so FaB results go in by hand; this
// lists big FaB events that finished 1 to 14 days ago and still look empty on the site. Reads our own
// database only, never fabtcg.com. One message per run; a daily schedule is the repeat limit.
// Does nothing until DISCORD_IMPORTS_WEBHOOK is set (Discord channel > Integrations > Webhooks).
//
// Not scheduled on Netlify: run from scripts/sync/run.ts (job "fab-imports", optionally with
// --dry-run to print the payload and write nothing). Any HTTP request is refused.

const TIERS = ["world_championship", "pro_tour", "nationals", "calling", "battle_hardened", "showdown"];
const ROUNDS_TIERS = new Set(["calling", "pro_tour", "world_championship"]);
const MIN_RESULTS = 8;
const DAYS = 14;
const SITE = "https://endstep.wiki";
const CONTENT_LIMIT = 2000; // Discord message content cap

export type Missing = { slug: string; name: string; date: string; tier: string; coverage_url: string | null; results: number; problems: string[] };

const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

/** FaB major events that ended between DAYS ago and yesterday and are missing results or rounds. Oldest first. */
export async function missingImports(db: SupabaseClient, now = Date.now()): Promise<Missing[]> {
  const since = isoDay(now - DAYS * 864e5), yesterday = isoDay(now - 864e5);
  // start up to two weeks earlier so long events that ended inside the window are caught
  const { data, error } = await db.from("events").select("id, slug, name, tier, start_date, end_date, coverage_url")
    .eq("game_id", "fab").in("tier", TIERS).is("deleted_at", null)
    .gte("start_date", isoDay(Date.parse(since) - 14 * 864e5)).lte("start_date", yesterday).order("start_date").limit(500);
  if (error) throw new Error(`events: ${error.message}`);

  const out: Missing[] = [];
  for (const e of (data ?? []) as any[]) {
    const date = e.end_date ?? e.start_date;
    if (!date || date < since || date > yesterday) continue;
    const res = await db.from("results").select("id", { count: "exact", head: true }).eq("event_id", e.id).is("deleted_at", null);
    if (res.error) throw new Error(`results ${e.slug}: ${res.error.message}`);
    const results = res.count ?? 0;
    const problems: string[] = [];
    if (results < MIN_RESULTS) problems.push(results ? `needs importing (${results} results)` : "needs importing (no results)");
    if (results > 0 && ROUNDS_TIERS.has(e.tier)) {
      const m = await db.from("matches").select("id", { count: "exact", head: true }).eq("event_id", e.id).is("deleted_at", null);
      if (m.error) throw new Error(`matches ${e.slug}: ${m.error.message}`);
      if (!m.count) problems.push("no rounds");
    }
    if (problems.length) out.push({ slug: e.slug, name: e.name, date, tier: e.tier, coverage_url: e.coverage_url ?? null, results, problems });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** One plain-text message. Links in <> so Discord doesn't unfurl a preview for each. */
export function importsPayload(list: Missing[]): { content: string; allowed_mentions: { parse: never[] } } {
  const head = `**FaB events to import** (${list.length})`;
  const lines: string[] = [];
  let used = head.length, shown = 0;
  for (const m of list) {
    const line = [`**${m.name}** (${m.date}): ${m.problems.join(", ")}`, `<${SITE}/fab/events/${m.slug}>`, m.coverage_url ? `Coverage: <${m.coverage_url}>` : ""]
      .filter(Boolean).join("\n");
    if (used + line.length + 40 > CONTENT_LIMIT) break;
    lines.push(line); used += line.length + 2; shown++;
  }
  if (shown < list.length) lines.push(`and ${list.length - shown} more`);
  return { content: [head, ...lines].join("\n\n"), allowed_mentions: { parse: [] } };
}

async function post(hook: string, payload: unknown, tries = 3) {
  for (let i = 0; ; i++) {
    const r = await fetch(hook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    if (r.ok) return;
    if (i + 1 >= tries || (r.status !== 429 && r.status < 500)) throw new Error(`discord ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const body = (await r.json().catch(() => ({}))) as { retry_after?: number };
    await new Promise((ok) => setTimeout(ok, 1000 * (body.retry_after ?? 1) + 500 * 2 ** i));
  }
}

export default async (req?: Request) => {
  if (req) return new Response("Not found", { status: 404 });
  const dryRun = process.env.FAB_IMPORTS_DRY_RUN === "1";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? (dryRun ? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY : undefined);
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key!, { auth: { persistSession: false } });
  const hook = process.env.DISCORD_IMPORTS_WEBHOOK;

  if (dryRun) {
    const list = await missingImports(db);
    if (list.length) console.log(JSON.stringify(importsPayload(list), null, 2));
    return new Response(`dry run: ${list.length} events need attention${list.length ? "" : ", nothing would be posted"}`);
  }
  return logged(db, "fab-imports", async () => {
    if (!hook) return { summary: "skipped: DISCORD_IMPORTS_WEBHOOK not set" };
    const list = await missingImports(db);
    if (!list.length) return { summary: "nothing to import" };
    await post(hook, importsPayload(list));
    return { summary: `posted ${list.length} events`, stats: { events: list.map((m) => ({ slug: m.slug, problems: m.problems })) } };
  });
};
