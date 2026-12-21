// One Piece Championship 26-27 event shells (Regionals, Treasure Cups, Finals) from the official
// schedule pages on en.onepiece-cardgame.com, as endstep-bot event revisions.
//
//   node --experimental-strip-types scripts/import/op-official-events.ts <out-dir> [--refresh]
//
// Facts only (name, dates, city, country, organiser, tier) with the official page as info_url and
// source_url. The site's footer forbids reproducing its text and images, so nothing else is kept.
// robots.txt on en.onepiece-cardgame.com returned 404 on 2026-12-21 (no rules). Pages are fetched
// one every 3 seconds and cached in .scrape/op/official/; --refresh re-fetches.
//
// Keys: op:official:<tier>:<start date>:<city slug> -> event id (stable across reruns). Events
// already on the wiki (same key, or same tier + start date + city) are left alone.
// World Championship 26-27 has no published date yet, so it is not created.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { normalise, slugify, uniqueSlug } from "../../lib/import/core.ts";
import { parseSchedule, type OpOfficialEvent } from "../../lib/import/op-official.ts";
import { keyId } from "../../lib/import/op-leaders.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only
const BOT = "b0000000-0000-4000-8000-000000000001";
const SITE = "https://en.onepiece-cardgame.com";
const UA = "EndstepBot/0.1 (+https://endstep.wiki/bot)";
const CACHE = ".scrape/op/official";
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

type Page = { file: string; path: string; tier: "regional" | "treasure_cup" | "finals" };
const PAGES: Page[] = [
  { file: "regional-season1-26-27", path: "/events/regional-season1-26-27.html", tier: "regional" },
  { file: "regional-season2-26-27", path: "/events/regional-season2-26-27.html", tier: "regional" },
  { file: "26-27_Finals_Season_1", path: "/events/26-27_Finals_Season_1.html", tier: "finals" },
  { file: "26-27_Finals_Season_2", path: "/events/26-27_Finals_Season_2.html", tier: "finals" },
  { file: "treasure-cup-march-2026", path: "/events/2026/treasure_cup_march/", tier: "treasure_cup" },
  { file: "treasure-cup-may-2026", path: "/events/treasure-cup-may-2026.html", tier: "treasure_cup" },
  { file: "treasure-cup-august-2026", path: "/events/treasure-cup-august-2026.html", tier: "treasure_cup" },
  { file: "treasure-cup-dec-2026", path: "/events/treasure-cup-dec-2026.html", tier: "treasure_cup" },
];

let fetched = 0;
async function page(p: Page, refresh: boolean): Promise<string> {
  const file = `${CACHE}/${p.file}.html`;
  if (!refresh && existsSync(file)) return readFileSync(file, "utf8");
  if (fetched++) await new Promise((r) => setTimeout(r, 3000));
  const r = await fetch(SITE + p.path, { headers: { "user-agent": UA } });
  if (!r.ok) throw new Error(`${p.path}: ${r.status}`);
  const html = await r.text();
  writeFileSync(file, html);
  return html;
}

const REGION_SHORT: Record<string, string> = { "North America": "North America", Europe: "Europe", Oceania: "Oceania", "Latin America": "Latin America" };

function naming(tier: Page["tier"], e: OpOfficialEvent) {
  const year = e.start.slice(0, 4), month = MONTH[Number(e.start.slice(5, 7)) - 1];
  if (tier === "finals") return `Championship Finals ${REGION_SHORT[e.region] ?? e.region} ${year}`;
  const label = tier === "regional" ? "Regional" : "Treasure Cup";
  return `${label} ${e.city ?? "TBA"} ${month} ${year}`;
}

async function main() {
  const [outDir, ...rest] = process.argv.slice(2);
  if (!outDir) throw new Error("usage: op-official-events.ts <out-dir> [--refresh]");
  const refresh = rest.includes("--refresh");
  mkdirSync(outDir, { recursive: true });
  mkdirSync(CACHE, { recursive: true });

  const r = await fetch(`${SUPABASE}/rest/v1/events?select=id,slug,name,tier,start_date,city,source_key&game_id=eq.op`, { headers: { apikey: ANON, Range: "0-9999" } });
  const existing: { id: string; slug: string; name: string; tier: string; start_date: string; city: string | null; source_key: string | null }[] = r.ok ? await r.json() : [];
  const slugs = new Set(existing.map((e) => e.slug));
  const today = new Date().toISOString().slice(0, 10);

  const rows: string[] = [];
  const report = { pages: PAGES.length, fetched: 0, parsed: 0, new: 0, upcoming: 0, already: 0, duplicates_in_pages: 0, unplaced: [] as string[], by_tier: {} as Record<string, number>, events: [] as string[] };
  const seen = new Set<string>();
  for (const p of PAGES) {
    const events = parseSchedule(await page(p, refresh));
    report.parsed += events.length;
    for (const e of events) {
      if (!e.city) report.unplaced.push(`${p.file}: ${e.start} ${e.organiser} | ${e.venueText}`);
      const key = `op:official:${p.tier}:${e.start}:${slugify(e.city ?? e.venueText ?? "tba")}`;
      if (seen.has(key)) { report.duplicates_in_pages++; continue; }
      seen.add(key);
      const old = existing.find((x) => x.source_key === key ||
        (x.tier === p.tier && x.start_date === e.start && x.city && e.city && normalise(x.city) === normalise(e.city)));
      if (old) { report.already++; continue; }
      const name = naming(p.tier, e);
      const id = keyId(key);
      const url = SITE + p.path;
      const data = {
        id, game_id: "op", slug: uniqueSlug(slugify(name), slugs), name, tier: p.tier, format: "standard", season: e.start.slice(0, 4),
        start_date: e.start, end_date: e.end, city: e.city, country: e.country, venue: e.venue, organiser: e.organiser,
        is_online: false, info_url: url, source_key: key, deleted_at: null,
      };
      rows.push(`('event', '${id}', '${JSON.stringify(data).replace(/'/g, "''")}'::jsonb, 'Import: official event schedule', '${url}', '${BOT}')`);
      report.new++;
      if (e.start >= today) report.upcoming++;
      report.by_tier[p.tier] = (report.by_tier[p.tier] ?? 0) + 1;
      report.events.push(`${e.start} ${p.tier.padEnd(12)} ${name} | ${e.city ?? "?"}, ${e.country ?? "?"} | ${e.organiser ?? "?"}`);
    }
  }
  report.fetched = fetched;
  writeFileSync(`${outDir}/op-official-events.sql`, rows.length
    ? `-- needs the 'finals' tier from 20261222130000_one_piece_official.sql\nbegin;\nselect set_config('request.jwt.claims', '{"role": "service_role"}', true);\ninsert into revisions (entity_kind, entity_id, data, summary, source_url, author_id) values\n${rows.join(",\n")};\ncommit;\n`
    : "-- nothing\n");
  writeFileSync(`${outDir}/op-official-events-report.json`, JSON.stringify(report, null, 2));
  console.log(report.events.join("\n"));
  console.log(JSON.stringify({ ...report, events: undefined }, null, 2));
}
main().catch((e) => { console.error(e); process.exit(1); });
