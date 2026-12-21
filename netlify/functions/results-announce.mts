import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { GAMES } from "../../lib/games.ts";
import { discordPayload, embedSize, EMBED_LIMIT, loadPostEvent, type DiscordPayload, type PostEvent } from "../../lib/announce.ts";
import { logged } from "../lib/sync-log.mts";

// Posts "X won Y" to a Discord channel for each major event that finished in the last 7 days and has
// a winner, at most once per event per channel (event_announcements). Major = gameConfig(game).major.
// Does nothing until DISCORD_RESULTS_WEBHOOK is set (Discord channel > Integrations > Webhooks).
// The embed image is our top8.png, which Discord fetches from the CDN.
//
// Not scheduled on Netlify: run from scripts/sync/run.ts (job "results-announce", optionally with
// --dry-run to print the payloads and write nothing). Deployed unscheduled functions are reachable
// over HTTP, so any request is refused; run.ts calls the handler with no arguments.

export const CHANNEL = "discord-results";
const MAX_POSTS = 10; // per run, so switching it on after a busy week doesn't flood the channel

export type AnnounceOpts = { db: SupabaseClient; days?: number; games?: string[]; dryRun?: boolean; hook?: string; limit?: number; log?: (s: string) => void };
export type Announced = { event: PostEvent; payload: DiscordPayload; posted: boolean; message_id?: string; error?: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Major events in the window with a 1st place, not yet announced on this channel. Oldest first. */
export async function dueEvents(db: SupabaseClient, days = 7, games = Object.keys(GAMES), log = console.log): Promise<string[]> {
  const today = isoDay(Date.now()), since = isoDay(Date.now() - days * 864e5);
  const ids: { id: string; at: string }[] = [];
  for (const game of games) {
    const tiers = GAMES[game]?.major.tiers;
    if (!tiers) continue;
    // start up to two weeks before the window so long events that ended inside it are caught
    const { data, error } = await db.from("events").select("id, name, start_date, end_date, results!inner(placement)")
      .eq("game_id", game).in("tier", tiers).is("deleted_at", null).eq("results.placement", 1).is("results.deleted_at", null)
      .gte("start_date", isoDay(Date.parse(since) - 14 * 864e5)).lte("start_date", today).order("start_date").limit(500);
    if (error) throw new Error(`events ${game}: ${error.message}`);
    for (const e of (data ?? []) as any[]) {
      const end = e.end_date ?? e.start_date;
      // side events ("(Sealed)") and Road to Nationals sit in major tiers but aren't worth a post
      if (end < since || end > today || /\(|road to nationals/i.test(e.name)) continue;
      ids.push({ id: e.id, at: end });
    }
  }
  if (!ids.length) return [];
  const { data: done, error } = await db.from("event_announcements").select("event_id").eq("channel", CHANNEL).in("event_id", ids.map((x) => x.id));
  if (error) log(`event_announcements not readable (${error.message}); treating nothing as announced`);
  const seen = new Set(((done ?? []) as { event_id: string }[]).map((r) => r.event_id));
  return ids.filter((x) => !seen.has(x.id)).sort((a, b) => a.at.localeCompare(b.at)).map((x) => x.id);
}

/** POST to a Discord webhook, waiting out rate limits (5 per 2s per webhook) and retrying 429s and 5xx. */
export async function postWebhook(hook: string, payload: DiscordPayload, tries = 4): Promise<{ id?: string }> {
  const url = hook + (hook.includes("?") ? "&" : "?") + "wait=true";
  for (let i = 0; ; i++) {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    if (r.headers.get("x-ratelimit-remaining") === "0") await sleep(1000 * Number(r.headers.get("x-ratelimit-reset-after") ?? 2));
    if (r.ok) return ((await r.json().catch(() => ({}))) as { id?: string });
    if (i + 1 >= tries || (r.status !== 429 && r.status < 500)) throw new Error(`discord ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const body = (await r.json().catch(() => ({}))) as { retry_after?: number };
    await sleep(1000 * (body.retry_after ?? (Number(r.headers.get("retry-after")) || 1)) + 500 * 2 ** i);
  }
}

/** The whole job, minus logging. Dry run reads only and returns the payloads. */
export async function announce({ db, days = 7, games, dryRun = false, hook, limit = MAX_POSTS, log = console.log }: AnnounceOpts): Promise<Announced[]> {
  const out: Announced[] = [];
  for (const id of (await dueEvents(db, days, games, log)).slice(0, limit)) {
    const event = await loadPostEvent(db, id);
    if (!event) continue;
    const payload = discordPayload(event);
    if (embedSize(payload) > EMBED_LIMIT) { out.push({ event, payload, posted: false, error: "embed over 6000 characters" }); continue; }
    if (dryRun || !hook) { out.push({ event, payload, posted: false }); continue; }
    // claim the row first: the primary key stops a second run posting the same event twice
    const { error: claim } = await db.from("event_announcements").insert({ event_id: id, channel: CHANNEL });
    if (claim) { out.push({ event, payload, posted: false, error: `claim: ${claim.message}` }); continue; }
    try {
      const msg = await postWebhook(hook, payload);
      await db.from("event_announcements").update({ posted_at: new Date().toISOString(), message_id: msg.id ?? null }).eq("event_id", id).eq("channel", CHANNEL);
      out.push({ event, payload, posted: true, message_id: msg.id });
    } catch (e) {
      await db.from("event_announcements").delete().eq("event_id", id).eq("channel", CHANNEL).is("posted_at", null);
      out.push({ event, payload, posted: false, error: e instanceof Error ? e.message : String(e) });
    }
    await sleep(500); // stay under 5 per 2 seconds without leaning on the headers
  }
  return out;
}

export default async (req?: Request) => {
  if (req) return new Response("Not found", { status: 404 });
  const dryRun = process.env.RESULTS_ANNOUNCE_DRY_RUN === "1";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? (dryRun ? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY : undefined);
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key!, { auth: { persistSession: false } });
  const hook = process.env.DISCORD_RESULTS_WEBHOOK;
  // live games only: hidden previews (Magic for now) must not be announced in public
  const { data: active } = await db.from("games").select("id").eq("is_active", true);
  const games = (active ?? []).map((g) => g.id as string);
  if (!games.length) return new Response("no active games");

  if (dryRun) {
    const res = await announce({ db, dryRun: true, games });
    console.log(JSON.stringify(res.map((r) => r.payload), null, 2));
    return new Response(`dry run: ${res.length} events would be posted`);
  }
  return logged(db, "results-announce", async () => {
    if (!hook) return { summary: "skipped: DISCORD_RESULTS_WEBHOOK not set" };
    const res = await announce({ db, hook, games });
    const posted = res.filter((r) => r.posted), failed = res.filter((r) => r.error);
    if (failed.length && !posted.length) throw new Error(failed.map((r) => `${r.event.slug}: ${r.error}`).join("; ").slice(0, 400));
    return {
      summary: `${posted.length} posted${failed.length ? `, ${failed.length} failed (${failed.map((r) => r.event.slug).join(", ")})` : ""}`,
      stats: { posted: posted.map((r) => r.event.slug), failed: failed.map((r) => ({ slug: r.event.slug, error: r.error })) },
    };
  });
};
