import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  BudgetExceeded, Fetcher, LISTING_MAX_AGE, SEED_EVENTS, buildRevisions, cardIndex, inWindow, isLive, loadEventPages, mergeDiscovered,
  parseArchive, parseEventsPage, scryfallCardRows, type CardRow, type Cards, type DbState, type Discovered, type EventPages, type Rev,
} from "../../lib/import/magicgg.ts";
import { parseBulk } from "../../lib/import/scryfall.ts";
import { logged } from "../lib/sync-log.mts";

// Magic premier events from magic.gg coverage (Pro Tour, Worlds, Spotlight Series, Regional
// Championships with standings on magic.gg, Arena Championship). Each run:
//   1. discovers events from magic.gg/events and the event archive (plus the seed list)
//   2. keeps those that started in the last MAGICGG_LOOKBACK_DAYS (default 120)
//   3. skips finished events we already have results for, without fetching anything
//   4. reads the rest (live events: fresh standings each run) within a page budget
//   5. writes endstep-bot revisions with the magic.gg page as source_url, ids from source keys,
//      only for rows that differ from the database, then refreshes search and Magic summaries
// Fetching rules (3s apart, honest UA, .scrape/mtg cache) are in lib/import/magicgg.ts.
//
// Env: MAGICGG_IMPORT=off      kill switch, the job does nothing and says "disabled"
//      MAGICGG_LOOKBACK_DAYS   default 120
//      MAGICGG_MAX_PAGES       network requests per run, default 120 (6 minutes at 3s)
//      MAGICGG_CACHE           default .scrape/mtg
//      MAGICGG_DRY_RUN=1       (run.ts --dry-run) read with the public anon key, print, write nothing
// Not scheduled on Netlify: run from scripts/sync/run.ts (job "sync-magicgg"). Deployed unscheduled
// functions are reachable over HTTP, so any request is refused.
const BOT = "b0000000-0000-4000-8000-000000000001";
// public project URL and publishable key (as in scripts/import/fabtcg-coverage.ts), for dry runs only
const PUBLIC_URL = "https://obvrbaratzkcctwjnoop.supabase.co";
const PUBLIC_ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp";

type Out = { summary: string; stats?: Record<string, unknown> };

/** every row of a query, 1000 at a time */
async function all<T>(q: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string; code?: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from, from + 999);
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    out.push(...((data ?? []) as T[]));
    if ((data ?? []).length < 1000) return out;
  }
}

async function discover(f: Fetcher, log: (s: string) => void): Promise<Discovered[]> {
  const lists: Discovered[][] = [];
  // the archive (3 MB, past events with their type) once a day; the events page (current and featured) every run
  for (const [path, parse, maxAge] of [["events/event-archive", parseArchive, 24 * 3600e3], ["events", parseEventsPage, LISTING_MAX_AGE]] as const) {
    try {
      const html = await f.page(path, { maxAge });
      lists.push(html ? parse(html) : []);
    } catch (e) {
      if (e instanceof BudgetExceeded) throw e;
      log(`discovery: ${path} failed (${e instanceof Error ? e.message : e})`);
      lists.push([]);
    }
  }
  const seed = SEED_EVENTS.map((slug): Discovered => ({ slug, title: slug, type: null, tier: null, start: null, end: null, location: null, format: null, url: `https://magic.gg/events/${slug}`, source: "seed" }));
  return mergeDiscovered(...lists, seed);
}

async function loadDb(db: SupabaseClient, eventIds: string[]): Promise<DbState> {
  const players = await all<DbState["players"][number]>((a, b) => db.from("players").select("id, name, slug, source_key").is("deleted_at", null).order("id").range(a, b));
  const deletedSlugs = (await all<{ slug: string }>((a, b) => db.from("players").select("slug").not("deleted_at", "is", null).order("id").range(a, b))).map((p) => p.slug);
  const aliases = await all<{ player_id: string; alias: string }>((a, b) => db.from("player_aliases").select("player_id, alias").order("player_id").range(a, b));
  const events = await all<Record<string, any>>((a, b) => db.from("events").select("*").eq("game_id", "mtg").order("id").range(a, b));
  // players with Magic results, by event (a join filtered on events.game_id times out on results)
  const mtgPlayerIds = new Set<string>();
  const evIds = events.map((e) => e.id as string);
  for (let i = 0; i < evIds.length; i += 100) {
    for (const r of await all<{ player_id: string }>((a, b) => db.from("results").select("player_id").in("event_id", evIds.slice(i, i + 100)).is("deleted_at", null).order("id").range(a, b))) mtgPlayerIds.add(r.player_id);
  }
  // archetypes.source_key arrives with the mtg migration
  const archetypes = await all<DbState["archetypes"][number]>((a, b) => db.from("archetypes").select("id, slug, source_key").eq("game_id", "mtg").order("id").range(a, b))
    .catch((e) => { if (e.code === "42703") return []; throw e; });
  const results = new Map<string, Record<string, any>>(), matches = new Map<string, Record<string, any>>();
  for (const id of eventIds) {
    for (const r of await all<Record<string, any>>((a, b) => db.from("results").select("*").eq("event_id", id).order("id").range(a, b))) if (r.source_key) results.set(r.source_key, r);
    for (const m of await all<Record<string, any>>((a, b) => db.from("matches").select("*").eq("event_id", id).order("id").range(a, b))) if (m.source_key) matches.set(m.source_key, m);
  }
  return { players, deletedSlugs, aliases, mtgPlayerIds, events, archetypes, results, matches };
}

/** Magic cards as sync-mtg-cards stored them; a dry run before the cards load falls back to the cached Scryfall bulk file. */
async function loadCards(db: SupabaseClient, dryRun: boolean, cache: string, log: (s: string) => void): Promise<Cards | null> {
  const rows = await all<CardRow>((a, b) => db.from("cards")
    .select("id, name, type_text, cost, cmc:attributes->cmc, colors:attributes->colors, color_identity:attributes->color_identity, produced_mana:attributes->produced_mana")
    .eq("game_id", "mtg").order("id").range(a, b));
  if (rows.length) return cardIndex(rows);
  if (!dryRun) return null;
  const { existsSync, readFileSync } = await import("node:fs");
  const { gunzipSync } = await import("node:zlib");
  const bulk = `${cache}/scryfall/oracle-cards.jsonl.gz`;
  if (!existsSync(bulk)) { log("dry run: no Magic cards in the database and no cached Scryfall bulk file; card ids will be empty"); return null; }
  log("dry run: no Magic cards in the database yet; matching card names against the cached Scryfall bulk file");
  return cardIndex(scryfallCardRows(parseBulk(gunzipSync(readFileSync(bulk)).toString("utf8"))));
}

async function insert(db: SupabaseClient, revs: Rev[]) {
  for (let i = 0; i < revs.length; i += 400) {
    const { error } = await db.from("revisions").insert(revs.slice(i, i + 400).map((r) => ({
      entity_kind: r.kind, entity_id: r.id, data: r.data, summary: r.summary, source_url: r.source, author_id: BOT,
    })));
    if (error) throw new Error(`revisions (${revs[i].kind}): ${error.message}`);
  }
}

export async function syncMagicgg(db: SupabaseClient, opts: { dryRun?: boolean; today?: string; log?: (s: string) => void } = {}): Promise<Out> {
  const log = opts.log ?? console.log, dryRun = !!opts.dryRun;
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const lookback = Number(process.env.MAGICGG_LOOKBACK_DAYS) || 120;
  const cache = process.env.MAGICGG_CACHE || ".scrape/mtg";

  const { data: game, error: gErr } = await db.from("games").select("id").eq("id", "mtg").maybeSingle();
  if (gErr) throw new Error(`games: ${gErr.message}`);
  if (!game) {
    if (!dryRun) return { summary: "mtg not set up", stats: { skipped: "mtg not set up" } };
    log("mtg not set up: a real run would stop here. Dry run carries on to show what it would write.");
  }

  const f = new Fetcher(cache, Number(process.env.MAGICGG_MAX_PAGES) || 120, false, log);
  const found = await discover(f, log);
  const candidates = inWindow(found, today, lookback);
  log(`discovered ${found.length} magic.gg events, ${found.filter((d) => d.tier).length} premier; ${candidates.length} started in the last ${lookback} days`);

  // finished events we already have results for need no pages at all
  const keys = candidates.map((d) => `magicgg:event:${d.slug}`);
  const { data: have, error: hErr } = await db.from("events").select("id, source_key, results(count)").in("source_key", keys);
  if (hErr) throw new Error(`events: ${hErr.message}`);
  const done = new Map((have ?? []).filter((e: any) => (e.results?.[0]?.count ?? 0) > 0).map((e: any) => [e.source_key, e.id]));
  const todo = candidates.filter((d) => isLive(d, today) || !done.has(`magicgg:event:${d.slug}`));

  const pages: EventPages[] = [], noStandings: string[] = [], notReached: string[] = [];
  let stopped: string | null = null;
  for (const d of todo) {
    if (stopped) { notReached.push(d.slug); continue; }
    try {
      const p = await loadEventPages(f, d.slug, d, isLive(d, today));
      if (!p) noStandings.push(`${d.slug} (no event page)`);
      else if (!p.standings) noStandings.push(d.slug);
      else pages.push(p);
    } catch (e) {
      if (!(e instanceof BudgetExceeded)) throw e;
      stopped = e.message;
      notReached.push(d.slug);
    }
  }
  const stats: Record<string, unknown> = {
    discovered: found.length, in_window: candidates.length, already_done: candidates.length - todo.length, fetched: f.fetched,
    with_standings: pages.map((p) => `${p.slug}${p.standings!.final ? "" : ` (after round ${p.standings!.round})`}`), no_standings: noStandings, not_reached: notReached,
  };
  if (!pages.length) return { summary: `nothing to import (${candidates.length} events in window, ${f.fetched} pages fetched${stopped ? `, ${stopped}` : ""})`, stats };

  const eventIds = (have ?? []).filter((e: any) => pages.some((p) => `magicgg:event:${p.slug}` === e.source_key)).map((e: any) => e.id);
  const state = await loadDb(db, eventIds);
  const cards = await loadCards(db, dryRun, cache, log);
  if (!cards && !dryRun) return { summary: "mtg cards not loaded: run the mtg-cards job first", stats: { ...stats, skipped: "no cards" } };
  const built = buildRevisions(pages, state, cards);
  const counts = { archetypes: built.archetypes.length, events: built.events.length, players: built.players.length, results: built.results.length, matches: built.matches.length };
  const review = built.report.review;
  Object.assign(stats, counts, { review_players: review.length, events_report: built.report.events, unknown_countries: built.report.unknown_countries });

  if (dryRun) {
    log(JSON.stringify({ would_write: counts, events: built.report.events, review_players: review }, null, 2));
    const parts = built.report.events.map((e) => `${e.slug}: ${e.error ?? `${e.writes.event ? "event, " : ""}${e.writes.results} results, ${e.writes.matches} matches, ${e.writes.players} new players`}`);
    return { summary: `dry run, would write ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", ")}; ${review.length} players to review. ${parts.join("; ")}`, stats };
  }

  // parents first: archetypes, events and players before the results and matches that point at them
  for (const revs of [built.archetypes, built.events, built.players, built.results, built.matches]) await insert(db, revs);
  const written = Object.values(counts).reduce((a, b) => a + b, 0);
  if (written) {
    for (const [fn, args] of [["refresh_search", {}], ["refresh_summaries", { p_game: "mtg" }], ["refresh_hero_matchups", { p_game: "mtg" }]] as const) {
      const { error } = await db.rpc(fn, args);
      if (error && error.code !== "PGRST202") log(`${fn}: ${error.message}`);
    }
  }
  const named = review.filter((r) => r.action === "new").map((r) => r.new_slug);
  return {
    summary: `${pages.length} events, ${counts.events} event rows, ${counts.results} results, ${counts.matches} matches, ${counts.players} new players, ${counts.archetypes} archetypes`
      + (named.length ? `; same-name players kept separate for review: ${named.join(", ")}` : "") + (stopped ? `; ${stopped}, ${notReached.length} events left for the next run` : ""),
    stats,
  };
}

export default async (req?: Request) => {
  if (req) return new Response("Not found", { status: 404 });
  if ((process.env.MAGICGG_IMPORT ?? "").toLowerCase() === "off") return new Response("disabled");
  if (process.env.MAGICGG_DRY_RUN === "1") {
    // public anon key: reads only, nothing can be written, no sync_runs row
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || PUBLIC_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || PUBLIC_ANON, { auth: { persistSession: false } });
    const out = await syncMagicgg(db, { dryRun: true, log: (s) => console.error(s) });
    return new Response(out.summary);
  }
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  return logged(db, "sync-magicgg", () => syncMagicgg(db));
};
