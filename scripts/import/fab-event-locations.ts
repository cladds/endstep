// Fill events.city and events.country for FaB events, as endstep-bot revisions. Only fills nulls.
//
//   node --experimental-strip-types scripts/import/fab-event-locations.ts <out-dir> [event-state.json]
//
// Sources, in order: a known city in the event name ("Calling: Hamburg 2025" -> Hamburg, DE), a known
// city in the coverage_url page slug (".../2026/calling-shenzhen/" for "Friday $5k Classic Constructed"),
// then a country named in the name or URL ("Austria National Championship 2022" -> AT, city left empty).
// Pro Quest names ("Pro Quest: London 2026 (store)") name the Pro Tour they qualify for, not where they
// are, and "Road to Auckland $10k" names the target event, so those city words are ignored.
//
// event-state.json (from merge-duplicate-events.ts) overlays rows that script changes, so snapshots here
// don't undo a merge. Without it, run this only after the merge SQL is applied.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { normalise } from "../../lib/import/core.ts";
import { COUNTRY } from "./countries.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only
const BOT = "b0000000-0000-4000-8000-000000000001";
type Row = Record<string, any>;
async function api(path: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const r = await fetch(`${SUPABASE}/rest/v1/${path}&order=id`, { headers: { apikey: ANON, Range: `${from}-${from + 999}` } });
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    const page = (await r.json()) as Row[]; out.push(...page);
    if (page.length < 1000) return out;
  }
}
const strip = ({ created_at: _c, updated_at: _u, ...row }: Row) => row;
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

// Every FaB host city seen in event names and coverage URLs: display name, ISO country, extra spellings.
const CITIES: [string, string, ...string[]][] = [
  ["Akihabara", "JP"], ["Amsterdam", "NL"], ["Antwerp", "BE"], ["Athens", "GR"], ["Atlanta", "US"], ["Auckland", "NZ"], ["Austin", "US"],
  ["Bali", "ID"], ["Baltimore", "US"], ["Bangkok", "TH"], ["Barcelona", "ES"], ["Beijing", "CN"], ["Bilbao", "ES"], ["Birmingham", "GB"],
  ["Bologna", "IT"], ["Brisbane", "AU"], ["Bucharest", "RO"], ["Bydgoszcz", "PL"], ["Charleroi", "BE"], ["Charlotte", "US"], ["Chicago", "US"],
  ["Christchurch", "NZ"], ["Cincinnati", "US"], ["Columbus", "US"], ["Copenhagen", "DK"], ["Dallas–Fort Worth", "US", "dallas fort worth", "dallas fort-worth"],
  ["Dallas", "US"], ["Dandenong", "AU"], ["Darmstadt", "DE"], ["Denver", "US"], ["Detroit", "US"], ["Dublin", "IE"], ["Edinburgh", "GB", "edinburg"],
  ["Eindhoven", "NL"], ["Florence", "IT"], ["Frankston", "AU"], ["Gdańsk", "PL", "gdansk"], ["Geneva", "CH"], ["Guadalajara", "MX"],
  ["Hamburg", "DE"], ["Hannover", "DE"], ["Hartford", "US"], ["Hiroshima", "JP"], ["Hong Kong", "HK", "hk"], ["Houston", "US"], ["Hsinchu", "TW"],
  ["Indianapolis", "US"], ["Jakarta", "ID"], ["Kansas City", "US"], ["Kaohsiung", "TW"], ["Kiel", "DE"], ["Kobe", "JP"], ["Kraków", "PL", "krakow"],
  ["Kuala Lumpur", "MY"], ["Kyoto", "JP"], ["Las Vegas", "US"], ["Leeds", "GB"], ["Lille", "FR"], ["Lisbon", "PT"], ["Liverpool", "GB"],
  ["London", "GB"], ["Los Angeles", "US"], ["Louisville", "US"], ["Lyon", "FR"], ["Mainz", "DE"], ["Manila", "PH"], ["Melbourne", "AU"],
  ["Memphis", "US"], ["Metropole Ruhr", "DE"], ["Mexico City", "MX"], ["Milan", "IT"], ["Milwaukee", "US"], ["Minneapolis", "US"],
  ["Montréal", "CA", "montreal"], ["Nelson", "NZ"], ["Oslo", "NO"], ["Hoboken", "US"], ["New Jersey", "US"], ["Orlando", "US"], ["Osaka", "JP", "大阪", "なんば"], ["Paris", "FR"],
  ["Philadelphia", "US"], ["Phuket", "TH"], ["Pittsburgh", "US"], ["Portland", "US"], ["Prague", "CZ"], ["Richmond", "US"],
  ["Rio de Janeiro", "BR", "rio de janiero"], ["Rochester", "US"], ["Rotterdam", "NL"], ["Sacramento", "US"], ["Salt Lake City", "US"],
  ["San Diego", "US"], ["San Francisco", "US"], ["Santa Clara", "US"], ["São Paulo", "BR", "sao paulo"], ["Seattle-Tacoma", "US", "seattle tacoma"],
  ["Seattle", "US"], ["Seoul", "KR"], ["Shanghai", "CN"], ["Shenzhen", "CN"], ["Shibuya", "JP"], ["Shinjuku", "JP"], ["Shizuoka", "JP"],
  ["Singapore", "SG"], ["Sonoma", "US"], ["Stockholm", "SE"], ["Sydney", "AU"], ["Syracuse", "US"], ["Tacoma", "US"], ["Taichung", "TW"],
  ["Taipei", "TW"], ["Tampa Bay", "US"], ["Tokyo", "JP", "東京"], ["Toronto", "CA"], ["Toulouse", "FR"], ["Utrecht", "NL"], ["Valencia", "ES"],
  ["Vienna", "AT"], ["Wakefield", "GB"], ["Warsaw", "PL"], ["Washington D.C.", "US", "washington d c", "washington dc"],
  ["Wellington", "NZ"], ["Whangarei", "NZ"], ["Yokohama", "JP"], ["Zhongli", "TW"], ["Shilin", "TW"], ["Cardiff", "GB"],
];
// hand-checked events whose names and URLs don't say where
const KNOWN: Record<string, [string | null, string]> = {
  "world-championship-2022": ["Cardiff", "GB"],          // FaB World Championship 2022, Cardiff, Wales
  "world-championship-2022-blitz": ["Cardiff", "GB"],
};

const norm = (s: string) => ` ${normalise(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
const cjk = (a: string) => /[\u3000-\u9fff\uac00-\ud7af]/.test(a);
const cityIndex = CITIES.flatMap(([name, cc, ...alt]) => [name, ...alt].map((a) => ({ needle: cjk(a) ? a : norm(a).trimEnd() + " ", name, cc, cjk: cjk(a) })))
  .sort((a, b) => b.needle.length - a.needle.length);
const findCity = (text: string) => {
  const t = norm(text);
  for (const c of cityIndex) if (c.cjk ? text.includes(c.needle) : t.includes(c.needle)) return c;
  return null;
};
const SKIP_COUNTRY = new Set(["georgia", "jordan", "reunion", "monaco", "cuba", "england", "wales", "scotland"]);
const countryKeys = Object.keys(COUNTRY).filter((k) => !SKIP_COUNTRY.has(k)).sort((a, b) => b.length - a.length);
const findCountry = (text: string) => {
  const t = norm(text);
  if (/ (us|usa|united states) (national|nationals) /.test(t) || / usa /.test(t)) return { key: "us", cc: "US" };
  if (/ chinese taipei /.test(t)) return { key: "chinese taipei", cc: "TW" };
  for (const k of countryKeys) if (t.includes(` ${k} `)) return { key: k, cc: COUNTRY[k] };
  return null;
};
// words that name a different event, not where this one is
const cityAlt = CITIES.flatMap(([n, , ...a]) => [n, ...a]).filter((a) => !cjk(a)).map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
const scrubName = (n: string) => n
  .replace(new RegExp(`pro\\s*quest:?\\s+(${cityAlt})\\b`, "i"), " ")   // "Pro Quest: London 2026 (Store)" qualifies for PT London
  .replace(/road to (\$?10k )?auckland( \$?10k)?/i, " ")       // "Road to Auckland $10k Frankston"
  .replace(/road to nationals/i, " ");
const scrubUrl = (u: string) => {
  const path = u.replace(/^https?:\/\/[^/]+\//, "").replace(/\/$/, "").split("/");
  const last = (path.at(-1) ?? "").replace(/road-(10k-)?auckland(-10k)?/g, " ").replace(/^(nz|au|my)-/, " ");
  return { last: last.replace(/-/g, " "), all: path.join(" ").replace(/-/g, " ").replace(/road (10k )?auckland( 10k)?/g, " ") };
};

const out = process.argv[2];
if (!out) throw new Error("usage: fab-event-locations.ts <out-dir> [event-state.json]");
mkdirSync(out, { recursive: true });
const overlay: Record<string, Row> = process.argv[3] ? JSON.parse(readFileSync(process.argv[3], "utf8")) : {};

const rows = (await api("events?select=*&game_id=eq.fab&deleted_at=is.null")).map((e) => overlay[e.id] ?? strip(e));
for (const [id, r] of Object.entries(overlay)) if (!rows.some((x) => x.id === id) && !r.deleted_at) rows.push(r); // restored by the merge
const live = rows.filter((e) => !e.deleted_at);

const revs: string[] = [];
const report = { events: live.length, had_both: 0, filled_city: 0, filled_country: 0, by_source: {} as Record<string, number>,
  conflicts: [] as string[], unresolved: [] as string[], sample: [] as string[] };
for (const e of live) {
  if (e.city && e.country) { report.had_both++; continue; }
  let city: string | null = null, cc: string | null = null, src = "";
  const nm = scrubName(e.name ?? "");
  const fromName = findCity(nm);
  const url = e.coverage_url ? scrubUrl(e.coverage_url) : null;
  const fromUrl = url ? findCity(url.last) : null;
  if (KNOWN[e.slug]) { [city, cc] = KNOWN[e.slug]; src = "known"; }
  else if (fromName) { city = fromName.name; cc = fromName.cc; src = "name city"; }
  else if (fromUrl && !/^road to/i.test(e.name)) { city = fromUrl.name; cc = fromUrl.cc; src = "coverage_url city"; }
  else {
    const c = findCountry(nm) ?? (url ? findCountry(url.all) : null);
    if (c) { cc = c.cc; src = "country only"; }
  }
  // national championships: the country, plus a city only when one is named that isn't the country itself
  // ("Singapore National Championship", "Chinese Taipei", "Qualified Players - Nationals 2023 Singapore")
  if (src === "name city" && /national/i.test(nm)) {
    const c = findCountry(nm);
    if (c && c.key.includes(normalise(city!))) { city = null; cc = c.cc; src = "country only"; }
  }
  if (!cc && !city) { report.unresolved.push(`${e.slug} | ${e.name} | ${e.tier}${e.coverage_url ? ` | ${e.coverage_url}` : ""}`); continue; }
  if (e.country && cc && e.country !== cc) { report.conflicts.push(`${e.slug}: has country ${e.country}, parsed ${city ?? ""} ${cc}; left alone`); }
  const p: Row = {};
  if (!e.city && city && (!e.country || e.country === cc)) p.city = city;
  if (!e.country && cc) p.country = cc;
  if (!Object.keys(p).length) continue;
  if (p.city) report.filled_city++;
  if (p.country) report.filled_country++;
  report.by_source[src] = (report.by_source[src] ?? 0) + 1;
  if (report.sample.length < 40 && revs.length % 15 === 0) report.sample.push(`${e.name} -> ${p.city ?? e.city ?? "-"}, ${p.country ?? e.country} (${src})`);
  revs.push(`('event', '${e.id}', ${q(JSON.stringify({ ...e, ...p }))}::jsonb, ${q(`Location from ${src}: ${[p.city, p.country].filter(Boolean).join(", ")}`)}, ${e.coverage_url && src === "coverage_url city" ? q(e.coverage_url) : "null"}, '${BOT}')`);
}
const chunks: string[] = [];
for (let i = 0; i < revs.length; i += 500) chunks.push(`insert into revisions (entity_kind, entity_id, data, summary, source_url, author_id) values\n${revs.slice(i, i + 500).join(",\n")};`);
writeFileSync(`${out}/locations.sql`, revs.length ? `begin;\nselect set_config('request.jwt.claims', '{"role": "service_role"}', true);\n${chunks.join("\n")}\ncommit;\n` : "-- nothing\n");
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ...report, unresolved: report.unresolved.length, sample: undefined, conflicts: report.conflicts.length, revisions: revs.length }, null, 2));
