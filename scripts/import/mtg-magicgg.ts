// Magic premier event results from magic.gg coverage, as endstep-bot revision SQL files (dry run / backfill).
//
//   node --experimental-strip-types scripts/import/mtg-magicgg.ts <out-dir> [<event-slug> ...] [--offline]
//
// With no slugs, imports the seed list (Pro Tours and Worlds 2025-2026, SEED_EVENTS). The scheduled
// sync (netlify/functions/sync-magicgg.mts) finds newer events by itself; this script is for backfills
// and checking a run before it goes live. Parsing, fetching rules and row building live in
// lib/import/magicgg.ts: one request per 3 seconds, honest User-Agent, pages cached in .scrape/mtg/.
//
// Output (apply in order, needs migrations 20261222100000_mtg and 20261222100500_mtg_preview):
//   01-archetypes.sql  per-format archetypes named by coverage, source_key mtg:<format>:<slug>
//   02-events.sql      events, source_key magicgg:event:<slug>
//   03-players.sql     new players, source_key magicgg:player:<normalised name>
//   04-results.sql     standings + constructed decklist, source_key magicgg:<slug>:standing:<name>
//   05-matches.sql     Swiss round results, source_key magicgg:<slug>:match:<round>:<n>
//   report.json, sample.json
// Rows already in the database unchanged are left out. Card ids are Scryfall oracle ids, matched by
// name against the cached oracle_cards bulk file (scripts/import/scryfall-cards.ts) with the same skip
// rules as the card sync, so they match what sync-mtg-cards stores.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  BOT, Fetcher, SEED_EVENTS, buildRevisions, cardIndex, isLive, loadEventPages, parseArchive, scryfallCardRows,
  type DbState, type EventPages, type Rev,
} from "../../lib/import/magicgg.ts";
import { parseBulk } from "../../lib/import/scryfall.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only
const CACHE = ".scrape/mtg";

async function api<T>(path: string, offline: boolean): Promise<T[]> {
  if (offline) return [];
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    // Range paging needs a stable order or rows slip between pages
    const ordered = /[?&]order=/.test(path) ? path : `${path}${path.includes("?") ? "&" : "?"}order=id`;
    const r = await fetch(`${SUPABASE}/rest/v1/${ordered}`, { headers: { apikey: ANON, Range: `${from}-${from + 999}` } });
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    const rows = (await r.json()) as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

function sqlFile(rows: Rev[]) {
  if (!rows.length) return "-- nothing to insert\n";
  const chunks: string[] = [];
  for (let i = 0; i < rows.length; i += 500) {
    chunks.push(`insert into revisions (entity_kind, entity_id, data, summary, source_url, author_id) values\n` + rows.slice(i, i + 500).map((r) =>
      `('${r.kind}', '${r.id}', '${JSON.stringify(r.data).replace(/'/g, "''")}'::jsonb, '${r.summary.replace(/'/g, "''")}', '${r.source.replace(/'/g, "''")}', '${BOT}')`).join(",\n") + ";");
  }
  return `begin;\nselect set_config('request.jwt.claims', '{"role": "service_role"}', true);\n${chunks.join("\n")}\ncommit;\n`;
}

async function main() {
  const args = process.argv.slice(2);
  const offline = args.includes("--offline");
  const [outDir, ...rest] = args.filter((a) => !a.startsWith("--"));
  if (!outDir) throw new Error("usage: mtg-magicgg.ts <out-dir> [<event-slug> ...] [--offline]");
  const slugs = rest.length ? rest : SEED_EVENTS;
  mkdirSync(outDir, { recursive: true });

  const bulk = `${CACHE}/scryfall/oracle-cards.jsonl.gz`;
  const cards = existsSync(bulk) ? cardIndex(scryfallCardRows(parseBulk(gunzipSync(readFileSync(bulk)).toString("utf8")))) : null;
  const archivePath = `${CACHE}/events/event-archive.html`;
  const meta = new Map((existsSync(archivePath) ? parseArchive(readFileSync(archivePath, "utf8")) : []).map((d) => [d.slug, d]));
  const today = new Date().toISOString().slice(0, 10);

  const f = new Fetcher(CACHE, Infinity, offline, (s) => console.error(s));
  const pages: EventPages[] = [];
  const missing: string[] = [];
  for (const slug of slugs) {
    const m = meta.get(slug) ?? null;
    const p = await loadEventPages(f, slug, m, !!m && isLive(m, today));
    if (p) pages.push(p); else missing.push(slug);
  }

  const players = await api<DbState["players"][number]>("players?select=id,name,slug,source_key&deleted_at=is.null", offline);
  // soft-deleted players still hold their slug (players_slug_key is unconditional)
  const deletedSlugs = (await api<{ slug: string }>("players?select=id,slug&deleted_at=not.is.null", offline)).map((p) => p.slug);
  const aliases = await api<{ player_id: string; alias: string }>("player_aliases?select=player_id,alias&order=player_id,alias", offline);
  const events = await api<Record<string, any>>("events?select=*&game_id=eq.mtg", offline);
  // by event id: a results-to-events join filtered on game scans every result and times out
  const mtgPlayerIds = new Set<string>();
  for (let i = 0; i < events.length; i += 80)
    for (const r of await api<{ player_id: string }>(`results?select=player_id&deleted_at=is.null&event_id=in.(${events.slice(i, i + 80).map((e) => e.id).join(",")})`, offline)) mtgPlayerIds.add(r.player_id);
  // archetypes.source_key arrives with the mtg migration; before it there are no MTG archetypes anyway
  const archetypes = await api<DbState["archetypes"][number]>("archetypes?select=id,slug,source_key&game_id=eq.mtg", offline)
    .catch((e) => { if (/42703/.test(String(e))) return []; throw e; });
  const results = new Map((await api<Record<string, any>>("results?select=*&source_key=gte.magicgg:&source_key=lt.magicgg;", offline)).map((r) => [r.source_key, r]));
  const matches = new Map((await api<Record<string, any>>("matches?select=*&source_key=gte.magicgg:&source_key=lt.magicgg;", offline)).map((r) => [r.source_key, r]));

  const built = buildRevisions(pages, { players, deletedSlugs, aliases, mtgPlayerIds, events, archetypes, results, matches }, cards, "Import");
  for (const slug of missing) built.report.events.push({ slug, error: "event page not found" });

  // the other games each namesake plays, so a reviewer can tell people apart
  const review = built.report.review;
  const nsIds = [...new Set(review.flatMap((r) => r.namesakes.map((x) => x.id)))];
  const gamesOf = new Map<string, Set<string>>();
  for (let i = 0; i < nsIds.length && !offline; i += 80) {
    for (const r of await api<{ player_id: string; events: { game_id: string } }>(`results?select=player_id,events!inner(game_id)&deleted_at=is.null&player_id=in.(${nsIds.slice(i, i + 80).join(",")})`, offline))
      gamesOf.set(r.player_id, (gamesOf.get(r.player_id) ?? new Set()).add(r.events.game_id));
  }
  for (const r of review) for (const x of r.namesakes) x.games = [...(gamesOf.get(x.id) ?? [])].sort();
  const { review: _r, ...report } = built.report;
  const player_review = { linked: review.filter((r) => r.action === "linked").length, kept_separate: review.filter((r) => r.action === "new").length, rows: review };

  writeFileSync(`${outDir}/01-archetypes.sql`, sqlFile(built.archetypes));
  writeFileSync(`${outDir}/02-events.sql`, sqlFile(built.events));
  writeFileSync(`${outDir}/03-players.sql`, sqlFile(built.players));
  writeFileSync(`${outDir}/04-results.sql`, sqlFile(built.results));
  writeFileSync(`${outDir}/05-matches.sql`, sqlFile(built.matches));
  const totals = { archetypes: built.archetypes.length, events: built.events.length, players: built.players.length, results: built.results.length, matches: built.matches.length };
  writeFileSync(`${outDir}/report.json`, JSON.stringify({ totals, ...report, player_review }, null, 2));
  writeFileSync(`${outDir}/sample.json`, JSON.stringify(built.sample, null, 2));
  console.log(JSON.stringify({ totals, fetched: f.fetched, events: report.events, possible_duplicates: report.possible_duplicates.length, unknown_countries: report.unknown_countries }, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
