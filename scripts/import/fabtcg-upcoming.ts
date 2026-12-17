// Upcoming FaB premier events from fabtcg.com/organised-play (collected in the browser and dumped to
// .scrape/fab-upcoming.json as [{ url, title, info: "Jan 29-31, 2027 / Venue / Registration ..." }]).
//
//   node --experimental-strip-types scripts/import/fabtcg-upcoming.ts <out-dir>
//
// Creates events with date, venue and the official page as info_url. Events already in the database
// (matched by official URL or name) get their date and link updated instead.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { slugify, uniqueSlug, normalise } from "../../lib/import/core.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only
const BOT = "b0000000-0000-4000-8000-000000000001";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "Dec 18-20, 2026" | "Mar 30 - Apr 2, 2027" -> [start, end] ISO dates */
function dates(s: string): [string, string] | null {
  const m = s.match(/([A-Za-z]{3})\w*\s+(\d{1,2})\s*-\s*(?:([A-Za-z]{3})\w*\s+)?(\d{1,2}),\s*(\d{4})/);
  if (!m) return null;
  const mo1 = MONTHS.indexOf(m[1].toLowerCase()), mo2 = m[3] ? MONTHS.indexOf(m[3].toLowerCase()) : mo1;
  const y2 = Number(m[5]), y1 = mo1 > mo2 ? y2 - 1 : y2;
  const iso = (y: number, mo: number, d: string) => `${y}-${String(mo + 1).padStart(2, "0")}-${d.padStart(2, "0")}`;
  return [iso(y1, mo1, m[2]), iso(y2, mo2, m[4])];
}
const title = (s: string) => s.toLowerCase().replace(/(^|[\s/:(-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());

async function main() {
  const outDir = process.argv[2];
  if (!outDir) throw new Error("usage: fabtcg-upcoming.ts <out-dir>");
  mkdirSync(outDir, { recursive: true });
  const list: { url: string; title: string; info: string }[] = JSON.parse(readFileSync(".scrape/fab-upcoming.json", "utf8"));
  const r = await fetch(`${SUPABASE}/rest/v1/events?select=*&game_id=eq.fab&deleted_at=is.null&start_date=gte.2026-06-01`, { headers: { apikey: ANON } });
  const events: Record<string, any>[] = await r.json();
  const slugs = new Set<string>((await (await fetch(`${SUPABASE}/rest/v1/events?select=slug&game_id=eq.fab`, { headers: { apikey: ANON, Range: "0-9999" } })).json()).map((e: any) => e.slug));
  const today = new Date().toISOString().slice(0, 10);
  const rows: string[] = [];
  for (const e of list) {
    const d = dates(e.info);
    if (!d || d[0] <= today) continue;
    const [, venue] = e.info.split(" / ");
    const year = d[0].slice(0, 4);
    // "OUTBREAK WORLD PREMIERE: PHILADELPHIA" -> "World Premiere: Philadelphia 2027"
    let name = title(e.title).replace(/^.*?(World Premiere)/i, "$1").replace(/^Usa /, "USA ");
    if (!name.includes(year)) name = `${name} ${year}`;
    const tier = /national championship/i.test(e.title) ? "nationals" : /pro tour/i.test(e.title) ? "pro_tour" : /world championship/i.test(e.title) ? "world_championship" : "calling";
    const city = title(e.title.split(":").at(-1)!.trim());
    const old = events.find((x) => x.coverage_url?.replace(/#.*/, "") === e.url || x.info_url === e.url || normalise(x.name) === normalise(name));
    const row: Record<string, any> = {
      ...(old ? Object.fromEntries(Object.entries(old).filter(([k]) => k !== "created_at" && k !== "updated_at")) : {}),
      id: old?.id ?? randomUUID(), game_id: "fab", slug: old?.slug ?? uniqueSlug(slugify(name), slugs), name: old?.name ?? name, tier: old?.tier ?? tier,
      season: year, start_date: d[0], end_date: d[1], city: old?.city ?? city, venue: venue?.trim() || old?.venue || null,
      info_url: e.url, coverage_url: old?.coverage_url ?? e.url, deleted_at: null,
    };
    if (old && old.start_date === row.start_date && old.info_url === row.info_url) continue;
    rows.push(`('event', '${row.id}', '${JSON.stringify(row).replace(/'/g, "''")}'::jsonb, '${old ? "Import: upcoming event dates and link" : "Import: upcoming event"}', '${e.url}', '${BOT}')`);
    console.log(old ? "update" : "new   ", d[0], name, "|", venue);
  }
  writeFileSync(`${outDir}/fab-upcoming.sql`, rows.length
    ? `begin;\nselect set_config('request.jwt.claims', '{"role": "service_role"}', true);\ninsert into revisions (entity_kind, entity_id, data, summary, source_url, author_id) values\n${rows.join(",\n")};\ncommit;\n`
    : "-- nothing\n");
  console.log(`${rows.length} event revisions`);
}
main().catch((e) => { console.error(e); process.exit(1); });
