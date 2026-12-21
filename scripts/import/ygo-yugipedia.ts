// Yu-Gi-Oh! TCG champions from Yugipedia (yugipedia.com), as endstep-bot revisions.
//
//   node --experimental-strip-types scripts/import/ygo-yugipedia.ts <out-dir> [--offline]
//
// Reads two pages through the MediaWiki API (action=parse, wikitext):
//   "Yu-Gi-Oh! Championship Series"  TCG events table: date, location, winner, deck type, attendance, ref
//   "World Championship"             one table per year: place, name, country, deck (top 4 or top 8)
// Team YCS rows (several winners in one cell) are skipped, as in migration 20261222120000_yugioh.
// The OCG section (YCS Japan) is skipped: the formats table is TCG only for now.
//
// LICENCE: Yugipedia text is CC BY-SA 4.0 (Yugipedia:Licensing, and siteinfo rightsinfo). Every
// revision's source_url is the permalink of the page revision read (index.php?oldid=<revid>), so
// attribution survives; the facts themselves (who won, with what) are not copyrightable. Pages that
// show these rows must credit Yugipedia (lib/games.ts notices).
// robots.txt: `User-agent: * Allow: /` with Content-Signal search=yes, ai-train=no, use=reference.
// It disallows AI crawlers by name; EndstepBot is not one and does no AI training. Requests are one
// every 3 s with an honest UA and cached in .scrape/ygo/yugipedia/, so reruns do not refetch.
//
// Keys (ids derive from them, so reruns hit the same rows):
//   event    yugipedia:ycs:<date>:<location slug>  /  yugipedia:worlds:<year>
//   player   yugipedia:player:<normalised name>
//   result   <event key>:result:<normalised name>
//   deck     konami:deck:<sorted words>  (same key as the held Konami coverage importer, so the two
//            converge on one archetype row per deck type; families from the local YGOPRODeck copy)
// Players are matched on their yugipedia source_key. A same-name player is only reused when they are
// the one namesake who already has Yu-Gi-Oh! results; any other namesake (a FaB or Pokémon player)
// gets a separate new player, listed in report.json player_review for a moderator.
//
// Output (apply in order, needs migrations 20261222100000_mtg then 20261222120000_yugioh):
//   01-archetypes.sql  02-events.sql  03-players.sql  04-results.sql  report.json  sample.json
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { normalise, parsePlacement, slugify, uniqueSlug } from "../../lib/import/core.ts";
import { COUNTRY } from "./countries.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only
const BOT = "b0000000-0000-4000-8000-000000000001";
const WIKI = "https://yugipedia.com";
const UA = "EndstepBot/0.1 (+https://endstep.wiki/bot)";
const CACHE = ".scrape/ygo/yugipedia";
const GAP_MS = 3000;
const YCS_PAGE = "Yu-Gi-Oh! Championship Series";
const WORLDS_PAGE = "World Championship";

// spellings on Yugipedia that countries.ts doesn't have
const COUNTRY_EXTRA: Record<string, string> = { "china (hong kong)": "HK", "usa": "US", "england": "GB", "scotland": "GB", "wales": "GB", "the netherlands": "NL" };

type Rev = { kind: string; id: string; data: Record<string, unknown>; summary: string; source: string };
type Page = { title: string; revid: number; wikitext: string };
export type YcsRow = { date: string; page: string | null; location: string; winner: string; deck: string; attendance: number | null; ref: string | null; online: boolean; team: boolean; division: "advanced" | "genesys" };
export type WorldsRow = { year: number; place: string; name: string; country: string; deck: string };

// ---------- fetching ----------

let last = 0;
async function wiki(title: string, offline: boolean): Promise<Page> {
  const file = `${CACHE}/${title.replace(/[^A-Za-z0-9]+/g, "_")}.json`;
  if (!existsSync(file)) {
    if (offline) throw new Error(`${title}: not cached and --offline`);
    const wait = last + GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const url = `${WIKI}/api.php?action=parse&redirects=1&prop=wikitext|revid&format=json&page=${encodeURIComponent(title)}`;
    const r = await fetch(url, { headers: { "user-agent": UA } });
    if (!r.ok) throw new Error(`${title}: ${r.status}`);
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(file, await r.text());
  }
  const d = JSON.parse(readFileSync(file, "utf8"));
  if (!d.parse) throw new Error(`${title}: ${JSON.stringify(d.error ?? d).slice(0, 200)}`);
  return { title: d.parse.title, revid: d.parse.revid, wikitext: d.parse.wikitext["*"] };
}

async function api<T>(path: string, offline: boolean): Promise<T[]> {
  if (offline) return [];
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const p = /[?&]order=/.test(path) ? path : path + (path.includes("?") ? "&" : "?") + "order=id";
    const r = await fetch(`${SUPABASE}/rest/v1/${p}`, { headers: { apikey: ANON, Range: `${from}-${from + 999}` } });
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    const rows = (await r.json()) as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

// ---------- parsing (pure) ----------

const refOf = (s: string) => s.match(/<ref[^>]*>\s*\[?(https?:\/\/[^\s\]<]+)/)?.[1] ?? null;
/** wikitext cell -> plain text: links to their label, no refs, quotes, bold/italics or html */
export function plain(s: string): string {
  return s
    .replace(/<ref[^>]*\/>|<ref[^>]*>[\s\S]*?<\/ref>/g, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/\[https?:\/\/\S+\s+([^\]]*)\]/g, "$1")
    .replace(/<[^>]+>/g, "").replace(/'''?|"/g, "").replace(/&nbsp;/g, " ")
    .replace(/[ \t]+/g, " ").trim();
}
/** drop a leading `attr="x" |` (data-sort-value etc.) */
const cellText = (s: string) => s.replace(/^\s*[a-z-]+="[^"]*"\s*\|(?!\|)/i, "");

/** the first wikitable after `from`: rows of raw cells */
function table(text: string, from = 0): string[][] {
  const start = text.indexOf("{|", from);
  if (start < 0) return [];
  const end = text.indexOf("\n|}", start);
  const body = text.slice(start, end < 0 ? undefined : end);
  return body.split(/\n\|-[^\n]*/).slice(1).map((row) => {
    const lines = row.split("\n").filter((l) => /^\s*[|!]/.test(l) && !/^\s*\|\+/.test(l));
    if (lines.some((l) => /^\s*!/.test(l))) return [];
    return lines.flatMap((l) => l.replace(/^\s*\|/, "").split("||")).map((c) => c.trim());
  }).filter((r) => r.length);
}

export function parseYcs(text: string): YcsRow[] {
  const from = text.indexOf("===Events===");
  const ocg = text.indexOf("==''OCG''==");
  return table(text.slice(0, ocg < 0 ? undefined : ocg), from).filter((r) => r.length >= 5).flatMap((r): YcsRow[] => {
    const [date, loc, winner, deck, att, ref] = r;
    const page = loc.match(/\[\[([^|\]]+)/)?.[1]?.trim() ?? null;
    const lines = (s: string) => plain(cellText(s)).split("\n").map((x) => x.trim()).filter(Boolean);
    const ws = lines(winner), ds = lines(deck), as = lines(att).map((x) => Number(x.match(/\d[\d,]*/)?.[0]?.replace(/,/g, "")) || null);
    const base = { date: plain(date), page, location: plain(loc).replace(/\s*\([^)]*\)\s*$/, ""), ref: refOf(ref ?? ""), online: /remote duel/i.test(page ?? loc) };
    // YCS 300 style: one winner per division, "(Genesys ...)" after the second name
    if (ws.length === 2 && /\(genesys/i.test(ws[1]) && !/teams?\b/i.test(att))
      return ws.map((w, i) => ({ ...base, winner: w.replace(/\s*\(.*\)\s*$/, ""), deck: ds[i] ?? "", attendance: as[i] ?? null,
        division: /\(genesys/i.test(w) ? "genesys" as const : "advanced" as const, team: false }));
    return [{ ...base, winner: ws.join("\n"), deck: ds.join(" / "), attendance: as[0] ?? null, division: "advanced", team: ws.length > 1 || /teams?\b/i.test(att) }];
  });
}

export function parseWorlds(text: string): WorldsRow[] {
  const out: WorldsRow[] = [];
  for (const m of text.matchAll(/^===\s*Yu-Gi-Oh! World Championship (\d{4})\s*===/gm)) {
    const year = Number(m[1]);
    const next = text.indexOf("\n==", m.index! + m[0].length);
    for (const r of table(text.slice(0, next < 0 ? undefined : next), m.index)) {
      if (r.length < 3) continue;
      const [place, name, country, deck = ""] = r.map((c) => plain(c));
      if (name) out.push({ year, place, name, country, deck });
    }
  }
  return out;
}

/** "Yu-Gi-Oh! Championship Series Bologna 2026" -> "YCS Bologna 2026" */
export const ycsName = (page: string | null, location: string, date: string) =>
  page ? page.replace(/Yu-Gi-Oh! Championship Series/, "YCS").replace(/\s+/g, " ").trim() : `YCS ${location} ${date.slice(0, 4)}`;
/** Worlds names: "King Hang, Shum" -> "King Hang Shum" (comma order is not consistent, so keep it) */
const cleanName = (s: string) => s.replace(/\s*,\s*/g, " ").replace(/\s+/g, " ").trim();

// ---------- deck types (same keys as the held Konami importer) ----------
const deckKey = (s: string) => normalise(s).replace(/[^a-z0-9 ]+/g, " ").split(" ").filter(Boolean).sort().join("-");
/** greedy split into YGOPRODeck card archetypes: "Fiendsmith Ryzeal" -> ["Fiendsmith", "Ryzeal"] */
function families(deck: string, known: string[]) {
  const out: string[] = [];
  let rest = ` ${normalise(deck)} `;
  for (const k of known) {
    const n = ` ${normalise(k)} `;
    if (rest.includes(n)) { out.push(k); rest = rest.replace(n, " "); }
  }
  return { families: out, leftover: rest.trim() };
}

function keyId(key: string) {
  const h = createHash("md5").update(key).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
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

// ---------- main ----------

async function main() {
  const args = process.argv.slice(2);
  const offline = args.includes("--offline");
  const [outDir] = args.filter((a) => !a.startsWith("--"));
  if (!outDir) throw new Error("usage: ygo-yugipedia.ts <out-dir> [--offline]");
  mkdirSync(outDir, { recursive: true });

  const ycsPage = await wiki(YCS_PAGE, offline);
  const worldsPage = await wiki(WORLDS_PAGE, offline);
  const permalink = (p: Page) => `${WIKI}/index.php?oldid=${p.revid}`;

  // card archetype names from the YGOPRODeck copy ygoprodeck-cards.ts caches (empty if absent)
  let known: string[] = [];
  if (existsSync(".scrape/ygo/cardinfo.json")) {
    const data = JSON.parse(readFileSync(".scrape/ygo/cardinfo.json", "utf8")).data as any[];
    known = [...new Set(data.map((c) => c.archetype).filter(Boolean) as string[])].sort((a, b) => b.length - a.length);
  }

  const allPlayers = await api<{ id: string; name: string; slug: string; source_key: string | null }>("players?select=id,name,slug,source_key&deleted_at=is.null", offline);
  const byKey = new Map(allPlayers.filter((p) => p.source_key).map((p) => [p.source_key!, p]));
  const byName = new Map<string, typeof allPlayers>();
  const addName = (k: string, p: (typeof allPlayers)[number]) => { const l = byName.get(k) ?? []; if (!l.includes(p)) byName.set(k, [...l, p]); };
  for (const p of allPlayers) addName(normalise(p.name), p);
  const pById = new Map(allPlayers.map((p) => [p.id, p]));
  for (const a of await api<{ player_id: string; alias: string }>("player_aliases?select=player_id,alias&order=player_id,alias", offline)) { const p = pById.get(a.player_id); if (p) addName(normalise(a.alias), p); }
  const ygoPlayerIds = new Set((await api<{ player_id: string }>("results?select=player_id,events!inner(game_id)&events.game_id=eq.ygo&deleted_at=is.null", offline)).map((r) => r.player_id));
  const pSlugs = new Set(allPlayers.map((p) => p.slug));
  const ygoEvents = await api<Record<string, any>>("events?select=*&game_id=eq.ygo", offline);
  const eventByKey = new Map(ygoEvents.filter((e) => e.source_key).map((e) => [e.source_key, e]));
  const eSlugs = new Set(ygoEvents.map((e) => e.slug));
  // archetypes.source_key arrives with the mtg migration; before it there are no ygo archetypes anyway
  const ygoArch = await api<{ id: string; slug: string; source_key: string | null }>("archetypes?select=id,slug,source_key&game_id=eq.ygo", offline)
    .catch((e) => { if (/42703/.test(String(e))) return []; throw e; });
  const archByKey = new Map(ygoArch.filter((a) => a.source_key).map((a) => [a.source_key!, a.id]));
  const aSlugs = new Set(ygoArch.map((a) => a.slug));

  const archRevs: Rev[] = [], eventRevs: Rev[] = [], playerRevs: Rev[] = [], resultRevs: Rev[] = [];
  const report: Record<string, any> = { skipped_team_rows: [] as string[], skipped_rows: [] as string[], unknown_countries: [] as string[],
    deck_leftovers: {} as Record<string, string>, comma_names: [] as string[] };
  const review: { name: string; action: "new" | "linked"; new_slug: string | null; namesakes: { id: string; slug: string; games?: string[] }[]; reason: string; event: string }[] = [];
  const sample: Record<string, any> = {};

  const archetype = (deck: string, source: string) => {
    if (!deck) return null;
    const sk = `konami:deck:${deckKey(deck)}`;
    let id = archByKey.get(sk);
    if (!id) {
      id = keyId(sk);
      archByKey.set(sk, id);
      const f = families(deck, known);
      if (f.leftover) report.deck_leftovers[deck] = f.leftover;
      const row = { id, game_id: "ygo", slug: uniqueSlug(slugify(deck), aSlugs), name: deck, format: null, parent_id: null, card_id: null,
        attributes: { families: f.families }, body_md: "", source_key: sk, deleted_at: null };
      archRevs.push({ kind: "archetype", id, data: row, source, summary: "Import: deck type named on Yugipedia" });
      if (!sample.archetype) sample.archetype = row;
    }
    return id;
  };

  const newPlayers = new Map<string, string>();
  const player = (name: string, country: string | null, source: string, event: string) => {
    const n = normalise(name);
    const pKey = `yugipedia:player:${n}`;
    let id = byKey.get(pKey)?.id ?? newPlayers.get(pKey);
    if (id) return id;
    const namesakes = (byName.get(n) ?? []).filter((p) => p.source_key !== pKey);
    const sameGame = namesakes.filter((p) => ygoPlayerIds.has(p.id));
    if (sameGame.length === 1) {
      id = sameGame[0].id;
      newPlayers.set(pKey, id);
      review.push({ name, action: "linked", new_slug: null, namesakes: namesakes.map((p) => ({ id: p.id, slug: p.slug })), reason: "only namesake with Yu-Gi-Oh! results", event });
      return id;
    }
    id = keyId(pKey);
    newPlayers.set(pKey, id);
    const slug = uniqueSlug(slugify(name), pSlugs);
    if (namesakes.length) review.push({ name, action: "new", new_slug: slug, namesakes: namesakes.map((p) => ({ id: p.id, slug: p.slug })),
      reason: sameGame.length > 1 ? "several namesakes with Yu-Gi-Oh! results" : "namesake has no Yu-Gi-Oh! results", event });
    const row = { id, slug, name, country, source_key: pKey, deleted_at: null };
    playerRevs.push({ kind: "player", id, data: row, source,
      summary: namesakes.length ? `Import: new player from Yugipedia, same name as ${namesakes.map((p) => p.slug).join(", ")} (kept separate)` : "Import: new player from Yugipedia" });
    if (!sample.player) sample.player = row;
    return id;
  };

  const event = (key: string, fields: Record<string, unknown>, source: string, summary: string) => {
    const old = eventByKey.get(key);
    const { created_at: _c, updated_at: _u, ...oldRow } = old ?? {};
    const name = String(fields.name);
    const row = { ...oldRow, ...fields, id: old?.id ?? keyId(key), game_id: "ygo", slug: old?.slug ?? uniqueSlug(slugify(name), eSlugs), name: old?.name ?? name,
      venue: old?.venue ?? null, organiser: "Konami", is_verified: old?.is_verified ?? false, body_md: old?.body_md ?? "", deleted_at: null, source_key: key };
    eventRevs.push({ kind: "event", id: row.id, data: row, source, summary: old ? `${summary} (update)` : summary });
    return row;
  };

  const result = (eKey: string, eventId: string, pid: string, name: string, placement: number | null, label: string | null, archId: string | null, source: string) => {
    const rKey = `${eKey}:result:${normalise(name)}`;
    const row = { id: keyId(rKey), event_id: eventId, player_id: pid, archetype_id: archId, placement, placement_label: label,
      wins: null, losses: null, draws: null, prize_usd: null, decklist_url: null, deck: null, source_key: rKey, deleted_at: null };
    resultRevs.push({ kind: "result", id: row.id, data: row, source, summary: "Import: placing from Yugipedia" });
    return row;
  };

  // ---------- YCS winners ----------
  const ycs = parseYcs(ycsPage.wikitext);
  const ycsSrc = permalink(ycsPage);
  const seenEv = new Set<string>();
  for (const r of ycs) {
    if (r.team) { report.skipped_team_rows.push(`${r.date} ${r.location}`); continue; }
    if (/^cancell?ed$/i.test(r.winner)) { report.skipped_rows.push(`${r.date} ${r.location}: cancelled`); continue; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || !r.winner) { report.skipped_rows.push(`${r.date} ${r.location}: ${!r.winner ? "no winner" : "bad date"}`); continue; }
    const genesys = r.division === "genesys";
    const eKey = `yugipedia:ycs:${r.date}:${slugify(r.location)}${genesys ? ":genesys" : ""}`;
    if (seenEv.has(eKey)) { report.skipped_rows.push(`${r.date} ${r.location}: duplicate row`); continue; }
    seenEv.add(eKey);
    // Sealed YCS (Battle Pack, 2012-2013): no constructed format and no deck type
    const sealed = /sealed/i.test(r.deck);
    if (sealed) report.sealed = [...(report.sealed ?? []), `${r.date} ${r.location}`];
    const name = ycsName(r.page, r.location, r.date) + (genesys ? " (Genesys)" : "");
    const ev = event(eKey, { name, tier: "ycs", format: sealed ? null : r.division, season: r.date.slice(0, 4), start_date: r.date, end_date: null,
      city: r.online ? null : r.location, country: null, player_count: r.attendance, prize_pool: null, prize_payouts: null,
      coverage_url: r.ref, is_online: r.online }, ycsSrc, "Import: YCS from Yugipedia");
    if (!sample.ycs_event) sample.ycs_event = ev;
    const pid = player(r.winner, null, ycsSrc, name);
    const res = result(eKey, ev.id, pid, r.winner, 1, null, sealed ? null : archetype(r.deck, ycsSrc), ycsSrc);
    if (!sample.ycs_result) sample.ycs_result = res;
  }

  // ---------- World Championship top cuts ----------
  const worlds = parseWorlds(worldsPage.wikitext);
  const wSrc = permalink(worldsPage);
  const wEvents = new Map<number, any>();
  for (const r of worlds) {
    const eKey = `yugipedia:worlds:${r.year}`;
    let ev = wEvents.get(r.year);
    if (!ev) {
      const size = worlds.filter((x) => x.year === r.year).length;
      ev = event(eKey, { name: `World Championship ${r.year}`, tier: "world_championship", format: null, season: String(r.year), start_date: null, end_date: null,
        city: null, country: null, player_count: null, prize_pool: null, prize_payouts: null, coverage_url: null, is_online: false }, wSrc,
        `Import: World Championship from Yugipedia (top ${size})`);
      wEvents.set(r.year, ev);
      if (!sample.worlds_event) sample.worlds_event = ev;
    }
    if (r.name.includes(",")) report.comma_names.push(`${r.year}: ${r.name}`);
    const name = cleanName(r.name);
    const cKey = normalise(r.country);
    const country = r.country ? COUNTRY[cKey] ?? COUNTRY_EXTRA[cKey] ?? null : null;
    if (r.country && !country) report.unknown_countries.push(r.country);
    const pid = player(name, country, wSrc, `World Championship ${r.year}`);
    const { placement, label } = parsePlacement(r.place);
    const res = result(eKey, ev.id, pid, name, placement, label, archetype(r.deck, wSrc), wSrc);
    if (r.year === 2025 && placement === 1) sample.worlds_winner = res;
  }

  // the other games each namesake plays, so a reviewer can tell people apart
  const nsIds = [...new Set(review.flatMap((r) => r.namesakes.map((x) => x.id)))];
  const gamesOf = new Map<string, Set<string>>();
  for (let i = 0; i < nsIds.length && !offline; i += 80) {
    for (const r of await api<{ player_id: string; events: { game_id: string } }>(`results?select=player_id,events!inner(game_id)&deleted_at=is.null&player_id=in.(${nsIds.slice(i, i + 80).join(",")})`, offline))
      gamesOf.set(r.player_id, (gamesOf.get(r.player_id) ?? new Set()).add(r.events.game_id));
  }
  for (const r of review) for (const x of r.namesakes) x.games = [...(gamesOf.get(x.id) ?? [])].sort();
  report.player_review = { linked: review.filter((r) => r.action === "linked").length, kept_separate: review.filter((r) => r.action === "new").length, rows: review };
  report.unknown_countries = [...new Set(report.unknown_countries)];
  report.sources = { ycs: ycsSrc, worlds: wSrc, licence: "CC BY-SA 4.0 (https://yugipedia.com/wiki/Yugipedia:Licensing)" };

  writeFileSync(`${outDir}/01-archetypes.sql`, sqlFile(archRevs));
  writeFileSync(`${outDir}/02-events.sql`, sqlFile(eventRevs));
  writeFileSync(`${outDir}/03-players.sql`, sqlFile(playerRevs));
  writeFileSync(`${outDir}/04-results.sql`, sqlFile(resultRevs));
  const totals = { archetypes: archRevs.length, events: eventRevs.length, ycs_events: seenEv.size, worlds_events: wEvents.size,
    players: playerRevs.length, results: resultRevs.length, ycs_rows: ycs.length, worlds_rows: worlds.length };
  writeFileSync(`${outDir}/report.json`, JSON.stringify({ totals, ...report }, null, 2));
  writeFileSync(`${outDir}/sample.json`, JSON.stringify(sample, null, 2));
  console.log(JSON.stringify({ totals, skipped_team_rows: report.skipped_team_rows.length, skipped_rows: report.skipped_rows,
    unknown_countries: report.unknown_countries, player_review: { linked: report.player_review.linked, kept_separate: report.player_review.kept_separate } }, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
