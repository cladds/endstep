// Pro Tour and World Championship results from magic.gg coverage, as endstep-bot revisions.
//
//   node --experimental-strip-types scripts/import/mtg-magicgg.ts <out-dir> [<event-slug> ...] [--offline]
//
// With no slugs, imports every Pro Tour and Worlds of 2025-2026 (EVENTS below). Per event it reads
// the event page (magic.gg/events/<slug>), then the articles it links to: final standings, round N
// results, and the decklist articles with their magic.gg/decklists/* pages.
//
// magic.gg robots.txt allows everything (`User-agent: * Disallow:`). Pages are fetched at most one
// every 3 seconds with an honest User-Agent and cached in .scrape/mtg/ (git-ignored), so re-runs
// re-parse without fetching. WotC Fan Content Policy applies to what we publish (lib/games.ts).
//
// Output (apply in order, needs migration 20261222100000_mtg):
//   01-archetypes.sql  per-format archetypes named by coverage, source_key mtg:<format>:<slug>
//   02-events.sql      events, source_key magicgg:event:<slug>
//   03-players.sql     new players, source_key magicgg:player:<normalised name>
//   04-results.sql     standings + constructed decklist, source_key magicgg:<slug>:standing:<name>
//   05-matches.sql     Swiss round results, source_key magicgg:<slug>:match:<round>:<n>
//   report.json, sample.json
// Ids are derived from the source keys, so re-running writes revisions for the same rows.
// Players are matched on their magicgg source_key. A same-name player (by name or alias) is only
// reused when they are the one namesake who already has Magic results; any other namesake (a FaB or
// Pokémon player) gets a separate new player, listed in report.json player_review for a moderator.
// Results carry the deck's colours (results.colors, migration 20261222100500_mtg_preview) and new
// archetypes the colours most of their decks share (attributes.colors).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { normalise, slugify, uniqueSlug } from "../../lib/import/core.ts";
import { COUNTRY } from "./countries.ts";
import { deckColors, commonColors, type CardInfo } from "../../lib/mtg.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only
const BOT = "b0000000-0000-4000-8000-000000000001";
const BASE = "https://magic.gg";
const UA = "EndstepBot/0.1 (+https://endstep.wiki/bot)";
const CACHE = ".scrape/mtg";
const GAP_MS = 3000;

// Pro Tours and Worlds, 2025-2026, by magic.gg event slug
const EVENTS = [
  "pro-tour-aetherdrift", "pro-tour-final-fantasy", "pro-tour-edge-of-eternities", "magic-world-championship-31",
  "pro-tour-lorwyn-eclipsed", "pro-tour-secrets-of-strixhaven", "pro-tour-magic-the-gathering-marvel-super-heroes", "magic-world-championship-32",
];

const FORMAT: Record<string, string> = {
  standard: "standard", pioneer: "pioneer", modern: "modern", legacy: "legacy", vintage: "vintage", pauper: "pauper",
  commander: "commander", limited: "draft", draft: "draft", "booster draft": "draft", sealed: "sealed",
};
const LIMITED = new Set(["draft", "sealed", "team_limited"]);
const SECTION: Record<string, string> = { "main-deck": "Main", "side-board": "Sideboard", "command-zone": "Commander", companion: "Companion" };

type Rev = { kind: string; id: string; data: Record<string, unknown>; summary: string; source: string };
type Standing = { rank: number; points: number | null; first: string; last: string; name: string; prize: number | null };
type Deck = { player: string; archetype: string; format: string | null; sections: { section: string; cards: { qty: number; name: string; card_id: string | null }[] }[]; url: string };
type Match = { round: number; n: number; a: string; b: string | null; result: "a" | "b" | "draw" | "bye" | null; score: string | null; url: string; inferred?: boolean };

// ---------- fetching ----------

let last = 0;
async function page(path: string): Promise<string | null> {
  const file = `${CACHE}/${path.replace(/^\/+/, "")}.html`;
  if (existsSync(file)) return readFileSync(file, "utf8");
  const wait = last + GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  const r = await fetch(`${BASE}/${path.replace(/^\/+/, "")}`, { headers: { "user-agent": UA, accept: "text/html" } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  const html = await r.text();
  mkdirSync(file.replace(/\/[^/]+$/, ""), { recursive: true });
  writeFileSync(file, html);
  return html;
}

async function api<T>(path: string, offline: boolean): Promise<T[]> {
  if (offline) return [];
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const r = await fetch(`${SUPABASE}/rest/v1/${path}`, { headers: { apikey: ANON, Range: `${from}-${from + 999}` } });
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    const rows = (await r.json()) as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

// ---------- parsing (pure) ----------

const decode = (s: string) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const text = (s: string) => decode(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const nuxt = (html: string, key: string) => { const m = html.match(new RegExp(`${key}:"((?:[^"\\\\]|\\\\.)*)"`)); return m ? JSON.parse(`"${m[1]}"`) as string : null; };
const links = (html: string) => [...new Set([...html.replace(/\\u002F/g, "/").matchAll(/(?:news|decklists)\/[a-z0-9-]+/g)].map((m) => m[0]))];
/** normalise() plus letters NFD leaves alone (Sarıoğlu, Łukasz, Søren) */
const norm = (s: string) => normalise(s).replace(/ı/g, "i").replace(/ł/g, "l").replace(/ø/g, "o").replace(/æ/g, "ae").replace(/ß/g, "ss").replace(/đ/g, "d");
const cleanTitle = (s: string) => s.replace(/[®™]/g, "").replace(/\s+/g, " ").trim();

/** every table in an article body: rows of cell texts (th and td) */
export function tables(html: string): string[][][] {
  const body = html.slice(Math.max(0, html.indexOf('id="article-body"')));
  return [...body.matchAll(/<table[\s\S]*?<\/table>/g)].map((t) =>
    [...t[0].matchAll(/<tr[\s\S]*?<\/tr>|<tbody>\s*(?:<th[\s\S]*?<\/th>\s*)+/g)].map((r) => [...r[0].matchAll(/<t[hd](?:\s[^>]*)?>([\s\S]*?)<\/t[hd]>/g)].map((c) => text(c[1]))));
}

const money = (s: string) => { const m = s.replace(/,/g, "").match(/\$\s*([\d.]+)/); return m ? Number(m[1]) : null; };

export function parseStandings(html: string): Standing[] {
  for (const t of tables(html)) {
    const hi = t.findIndex((r) => r.some((c) => /^rank$/i.test(c)));
    if (hi < 0) continue;
    const h = t[hi].map((c) => c.toLowerCase());
    const col = (re: RegExp) => h.findIndex((c) => re.test(c));
    const [rank, pts, first, lastN, name, prize] = [col(/^rank$/), col(/points/), col(/first/), col(/last/), col(/^(name|player)$/), col(/prize/)];
    return t.slice(hi + 1).filter((r) => /^\d+$/.test(r[rank] ?? "")).map((r) => {
      const f = first >= 0 ? r[first] : "", l = lastN >= 0 ? r[lastN] : "";
      let full = first >= 0 ? `${f} ${l}`.trim() : r[name] ?? "";
      if (first < 0 && full.includes(",")) full = full.split(",").reverse().map((x) => x.trim()).join(" ");
      return { rank: Number(r[rank]), points: pts >= 0 && r[pts] !== "" ? Number(r[pts]) : null, first: f, last: l, name: full, prize: prize >= 0 ? money(r[prize] ?? "") : null };
    }).filter((s) => s.name);
  }
  return [];
}

/** "Last, First" -> "First Last" */
const flip = (s: string) => (s.includes(",") ? `${s.slice(s.indexOf(",") + 1).trim()} ${s.slice(0, s.indexOf(",")).trim()}` : s.trim());

export function parseRound(html: string, round: number, url: string): Match[] {
  const out: Match[] = [];
  for (const t of tables(html)) for (const r of t) {
    if (r.length < 4 || !/^vs\.?$/i.test(r[1])) continue;
    const [a, , b, res] = r;
    const bye = /^bye$/i.test(b) || /\bbye\b/i.test(res);
    let result: Match["result"] = null, score: string | null = null;
    const won = res.match(/^(.*?)\s+won\s+(\d+-\d+(?:-\d+)?)$/i);
    const draw = res.match(/^(\d+-\d+(?:-\d+)?)\s+draw$/i);
    if (bye) result = "bye";
    else if (draw) { result = "draw"; score = draw[1]; }
    else if (won) { score = won[2]; result = winnerSide(won[1], a, b); }
    out.push({ round, n: out.length + 1, a: flip(a), b: bye ? null : flip(b), result, score, url });
  }
  return out;
}

/** Which side the "X won" name is. The won-name is sometimes a longer or garbled form of the player name. */
function winnerSide(w: string, a: string, b: string): "a" | "b" | null {
  const n = (s: string) => norm(s).replace(/\s*,\s*/g, ",");
  if (n(w) === n(a)) return "a";
  if (n(w) === n(b)) return "b";
  const lastOf = (s: string) => n(s).split(",")[0], firstOf = (s: string) => (n(s).split(",")[1] ?? "").trim();
  const la = lastOf(w) === lastOf(a), lb = lastOf(w) === lastOf(b);
  if (la !== lb) return la ? "a" : "b";
  const fa = firstOf(a) && (firstOf(w).startsWith(firstOf(a)) || firstOf(a).startsWith(firstOf(w)));
  const fb = firstOf(b) && (firstOf(w).startsWith(firstOf(b)) || firstOf(b).startsWith(firstOf(w)));
  if (fa !== fb && firstOf(w)) return fa ? "a" : "b";
  return null;
}

export function parseDecklists(html: string, url: string, cardId: (name: string) => string | null): Deck[] {
  return [...html.matchAll(/<deck-list\s([^>]*)>([\s\S]*?)<\/deck-list>/g)].map((m) => {
    const attr = (k: string) => { const a = m[1].match(new RegExp(`${k}="([^"]*)"`)); return a ? decode(a[1]).trim() : ""; };
    const sections = [...m[2].matchAll(/<([a-z-]+)>([\s\S]*?)<\/\1>/g)].map((s) => ({
      section: SECTION[s[1]] ?? s[1],
      cards: s[2].split("\n").map((l) => decode(l).trim().match(/^(\d+)\s+(.+)$/)).filter((x): x is RegExpMatchArray => !!x)
        .map((x) => ({ qty: Number(x[1]), name: x[2], card_id: cardId(x[2]) })),
    })).filter((s) => s.cards.length);
    return { player: attr("deck-title"), archetype: attr("subtitle"), format: FORMAT[attr("format").toLowerCase()] ?? null, sections, url };
  });
}

/** "July 17–19, 2026" / "Nov 6-8, 2026" / "October 30–November 1, 2026" -> [start, end] */
export function parseDates(s: string | null, startIso: string | null): [string | null, string | null] {
  const start = startIso?.slice(0, 10) ?? null;
  if (!s) return [start, start];
  const m = s.replace(/–|—/g, "-").match(/^([A-Za-z]+)\.?\s+(\d+)\s*-\s*(?:([A-Za-z]+)\.?\s+)?(\d+),\s*(\d{4})$/);
  if (!m) return [start, start];
  const mon = (x: string) => new Date(`${x} 1, 2000`).getMonth() + 1;
  const iso = (mo: number, d: number) => `${m[5]}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return [start ?? iso(mon(m[1]), Number(m[2])), iso(mon(m[3] ?? m[1]), Number(m[4]))];
}

/**
 * Fill results the coverage left unreadable (winner written as "?, ??") from final standings points:
 * a player whose other Swiss matches are all known must have scored the rest in the missing one.
 */
export function inferUnknown(matches: Match[], sides: (readonly [string | null, string | null])[], points: Map<string, number>) {
  const pts = (m: Match, side: "a" | "b") => (m.result === "draw" ? 1 : m.result === side || (side === "a" && m.result === "bye") ? 3 : 0);
  for (let changed = true; changed;) {
    changed = false;
    for (const [i, m] of matches.entries()) {
      if (m.result != null || !m.b) continue;
      for (const side of ["a", "b"] as const) {
        const pid = sides[i][side === "a" ? 0 : 1];
        if (!pid || !points.has(pid)) continue;
        const mineIdx: [number, "a" | "b"][] = matches.flatMap((_, j): [number, "a" | "b"][] => (sides[j][0] === pid ? [[j, "a"]] : sides[j][1] === pid ? [[j, "b"]] : []));
        if (mineIdx.some(([j]) => j !== i && matches[j].result == null)) continue;
        const rest = points.get(pid)! - mineIdx.filter(([j]) => j !== i).reduce((n: number, [j, sd]) => n + pts(matches[j], sd), 0);
        const other = side === "a" ? "b" : "a";
        m.result = rest === 3 ? side : rest === 0 ? other : rest === 1 ? "draw" : null;
        if (m.result) { m.inferred = true; changed = true; break; }
      }
    }
  }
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

/** card name -> Scryfall oracle id, from the bulk file scryfall-cards.ts caches (empty if absent),
 *  plus oracle id -> the type, cost and colours deck colours are worked out from */
const cardInfo = new Map<string, CardInfo>();
function cardIndex(): (name: string) => string | null {
  const file = `${CACHE}/scryfall/oracle-cards.jsonl.gz`;
  const idx = new Map<string, string>();
  if (existsSync(file)) {
    for (const line of gunzipSync(readFileSync(file)).toString("utf8").split("\n")) {
      if (!line.trim()) continue;
      const c = JSON.parse(line);
      const id = c.oracle_id ?? c.card_faces?.[0]?.oracle_id;
      if (!id || ["token", "double_faced_token", "emblem", "art_series"].includes(c.layout)) continue;
      if (!cardInfo.has(id)) cardInfo.set(id, { type_text: c.type_line ?? c.card_faces?.map((f: any) => f.type_line).join(" // ") ?? null, cost: c.mana_cost ?? c.card_faces?.[0]?.mana_cost ?? null,
        attributes: { cmc: c.cmc ?? null, colors: c.colors ?? c.card_faces?.[0]?.colors ?? [], color_identity: c.color_identity ?? [], produced_mana: c.produced_mana ?? [] } });
      const k = normalise(c.name);
      if (!idx.has(k)) idx.set(k, id);
      const front = normalise(c.name.split(" // ")[0]);
      if (!idx.has(front)) idx.set(front, id);
    }
  }
  return (name) => idx.get(normalise(name)) ?? idx.get(normalise(name.split(/\s*\/\/?\s*/)[0])) ?? null;
}

// ---------- main ----------

async function main() {
  const args = process.argv.slice(2);
  const offline = args.includes("--offline");
  const [outDir, ...rest] = args.filter((a) => !a.startsWith("--"));
  if (!outDir) throw new Error("usage: mtg-magicgg.ts <out-dir> [<event-slug> ...] [--offline]");
  const slugs = rest.length ? rest : EVENTS;
  mkdirSync(outDir, { recursive: true });

  const cardId = cardIndex();
  const allPlayers = await api<{ id: string; name: string; slug: string; source_key: string | null }>("players?select=id,name,slug,source_key&deleted_at=is.null", offline);
  const byKey = new Map(allPlayers.filter((p) => p.source_key).map((p) => [p.source_key!, p]));
  // Same-name players, by name and by alias. Players aren't per game, so a namesake is usually
  // someone else (a FaB or Pokémon player): only a namesake who already has Magic results, and is the
  // only one, counts as the same person. Everyone else becomes a new player, listed for review.
  const byName = new Map<string, typeof allPlayers>();
  const addName = (k: string, p: (typeof allPlayers)[number]) => { const l = byName.get(k) ?? []; if (!l.includes(p)) byName.set(k, [...l, p]); };
  for (const p of allPlayers) addName(norm(p.name), p);
  const pById = new Map(allPlayers.map((p) => [p.id, p]));
  for (const a of await api<{ player_id: string; alias: string }>("player_aliases?select=player_id,alias", offline)) { const p = pById.get(a.player_id); if (p) addName(norm(a.alias), p); }
  const mtgPlayerIds = new Set((await api<{ player_id: string }>("results?select=player_id,events!inner(game_id)&events.game_id=eq.mtg&deleted_at=is.null", offline)).map((r) => r.player_id));
  const pSlugs = new Set(allPlayers.map((p) => p.slug));
  const mtgEvents = await api<Record<string, any>>("events?select=*&game_id=eq.mtg", offline);
  const eventByKey = new Map(mtgEvents.filter((e) => e.source_key).map((e) => [e.source_key, e]));
  const eSlugs = new Set(mtgEvents.map((e) => e.slug));
  // archetypes.source_key arrives with the mtg migration; before it there are no MTG archetypes anyway
  const mtgArch = await api<{ id: string; slug: string; source_key: string | null }>("archetypes?select=id,slug,source_key&game_id=eq.mtg", offline)
    .catch((e) => { if (/42703/.test(String(e))) return []; throw e; });
  const archByKey = new Map(mtgArch.filter((a) => a.source_key).map((a) => [a.source_key!, a]));
  const aSlugs = new Set(mtgArch.map((a) => a.slug));
  const oldResults = new Map((await api<Record<string, any>>("results?select=*&source_key=gte.magicgg:&source_key=lt.magicgg;", offline)).map((r) => [r.source_key, r]));

  const archRevs: Rev[] = [], eventRevs: Rev[] = [], playerRevs: Rev[] = [], resultRevs: Rev[] = [], matchRevs: Rev[] = [];
  const newPlayers = new Map<string, string>(); // source key -> id created this run
  const report: Record<string, any> = { events: [] as any[], possible_duplicates: [] as string[], unknown_countries: [] as string[] };
  // per namesake: what we did and why, with the other player's games filled in at the end
  const review: { name: string; action: "new" | "linked"; new_slug: string | null; namesakes: { id: string; slug: string; games?: string[] }[]; reason: string; event: string }[] = [];
  const archDeckColors = new Map<string, string[]>(); // archetype id -> colours of each of its decks
  const newArchRows = new Map<string, Record<string, any>>();
  const colorsOf = (d: Deck) => (cardInfo.size ? deckColors(d.sections, (l) => (l.card_id ? cardInfo.get(l.card_id) : null)) : null);
  const sample: Record<string, any> = {};

  for (const slug of slugs) {
    const evUrl = `${BASE}/events/${slug}`;
    const evHtml = await page(`events/${slug}`);
    if (!evHtml) { report.events.push({ slug, error: "event page not found" }); continue; }
    const title = cleanTitle(decode(evHtml.match(/<title>([^<]*)<\/title>/)?.[1] ?? slug));
    // coverage links sit in hrefs and, escaped, in the page's Nuxt data (resultsDayOneLinks, link:"...")
    const hrefs = links(evHtml);
    const standingsPath = hrefs.find((h) => /^news\/.*final-standings$/.test(h));
    const prefix = standingsPath?.replace(/^news\//, "").replace(/-final-standings$/, "") ?? slug;
    const mine = hrefs.filter((h) => h.split("/")[1].startsWith(prefix));
    const roundPaths = mine.filter((h) => /^news\/.*-round-\d+-results$/.test(h)).sort((a, b) => Number(a.match(/(\d+)-results$/)![1]) - Number(b.match(/(\d+)-results$/)![1]));
    const deckArticles = mine.filter((h) => /^news\/.*-decklists$/.test(h));
    const deckPages = new Set(mine.filter((h) => h.startsWith("decklists/")));
    for (const a of deckArticles) {
      const html = await page(a);
      for (const h of links(html ?? "")) if (h.startsWith("decklists/") && h.split("/")[1].startsWith(prefix)) deckPages.add(h);
    }

    const standings = standingsPath ? parseStandings((await page(standingsPath)) ?? "") : [];
    const matches: Match[] = [];
    for (const p of roundPaths) matches.push(...parseRound((await page(p)) ?? "", Number(p.match(/(\d+)-results$/)![1]), `${BASE}/${p}`));
    const decks: Deck[] = [];
    for (const p of [...deckPages].sort()) decks.push(...parseDecklists((await page(p)) ?? "", `${BASE}/${p}`, cardId));

    const evRep: Record<string, any> = { slug, title, standings: standings.length, rounds: roundPaths.length, matches: matches.length,
      unknown_results: 0, inferred_results: 0, decklist_pages: deckPages.size, decks: decks.length, limited_decks: 0,
      unmatched_cards: {} as Record<string, number>, decks_without_player: [] as string[], match_players_unmapped: [] as string[], archetypes: 0 };
    report.events.push(evRep);
    if (!standings.length) { evRep.error = "no final standings"; continue; }

    // ---------- event ----------
    const constructed = decks.filter((d) => d.format && !LIMITED.has(d.format));
    evRep.limited_decks = decks.length - constructed.length;
    const fmtCount = new Map<string, number>();
    for (const d of constructed) fmtCount.set(d.format!, (fmtCount.get(d.format!) ?? 0) + 1);
    const format = [...fmtCount].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    if (fmtCount.size > 1) evRep.formats = Object.fromEntries(fmtCount);
    const [start, end] = parseDates(nuxt(evHtml, "eventsTime"), nuxt(evHtml, "eventStartDate"));
    const location = nuxt(evHtml, "eventLocation");
    const [city, countryName] = location ? [location.split(",")[0].trim(), location.split(",").slice(1).join(",").trim()] : [null, null];
    const country = countryName ? COUNTRY[normalise(countryName)] ?? (countryName === "USA" || /united states/i.test(countryName) ? "US" : null) : null;
    if (countryName && !country) report.unknown_countries.push(countryName);
    const tier = /world[- ]championship/i.test(`${slug} ${title}`) ? "world_championship" : "pro_tour";
    const eKey = `magicgg:event:${slug}`;
    const old = eventByKey.get(eKey);
    const eventId = old?.id ?? keyId(eKey);
    const prizeRows = standings.filter((s) => s.prize != null);
    const payouts: { from: number; to: number; usd: number }[] = [];
    for (const s of prizeRows) {
      const lastBand = payouts.at(-1);
      if (lastBand && lastBand.usd === s.prize && lastBand.to === s.rank - 1) lastBand.to = s.rank; else payouts.push({ from: s.rank, to: s.rank, usd: s.prize! });
    }
    const { created_at: _c, updated_at: _u, ...oldRow } = old ?? {};
    const event = {
      ...oldRow, id: eventId, game_id: "mtg", slug: old?.slug ?? uniqueSlug(slugify(title), eSlugs), name: old?.name ?? title, tier, format,
      season: start?.slice(0, 4) ?? null, start_date: start, end_date: end, city, country, venue: old?.venue ?? null, organiser: "Wizards of the Coast",
      player_count: standings.length, prize_pool: payouts.length ? payouts.reduce((n, b) => n + b.usd * (b.to - b.from + 1), 0) : null,
      prize_payouts: payouts.length ? payouts : null, is_verified: old?.is_verified ?? false, body_md: old?.body_md ?? "", deleted_at: null,
      source_key: eKey, coverage_url: evUrl, is_online: false,
    };
    eventRevs.push({ kind: "event", id: eventId, data: event, source: evUrl, summary: old ? "Import: event update from magic.gg coverage" : "Import: event from magic.gg coverage" });
    if (!sample.event) sample.event = event;

    // ---------- archetypes ----------
    const archOfDeck = new Map<Deck, string>();
    for (const d of constructed) {
      if (!d.archetype) continue;
      const aKey = `mtg:${d.format}:${slugify(d.archetype)}`;
      let a = archByKey.get(aKey);
      if (!a) {
        const id = keyId(aKey), aslug = uniqueSlug(`${d.format}-${slugify(d.archetype)}`, aSlugs);
        a = { id, slug: aslug, source_key: aKey };
        archByKey.set(aKey, a);
        const row = { id, game_id: "mtg", slug: aslug, name: d.archetype, format: d.format, parent_id: null, card_id: null, attributes: {}, body_md: "", source_key: aKey, deleted_at: null };
        archRevs.push({ kind: "archetype", id, data: row, source: d.url, summary: "Import: archetype named in magic.gg coverage" });
        newArchRows.set(id, row);
        evRep.archetypes++;
        if (!sample.archetype) sample.archetype = row;
      }
      archOfDeck.set(d, a.id);
      const dc = colorsOf(d);
      if (dc != null) archDeckColors.set(a.id, [...(archDeckColors.get(a.id) ?? []), dc]);
    }

    // ---------- players ----------
    const playerOf = new Map<string, string>(); // normalised name -> player id
    const ensurePlayer = (name: string) => {
      const n = norm(name);
      if (playerOf.has(n)) return playerOf.get(n)!;
      const pKey = `magicgg:player:${n}`;
      let id = byKey.get(pKey)?.id ?? newPlayers.get(pKey);
      const namesakes = id ? [] : (byName.get(n) ?? []).filter((p) => p.source_key !== pKey);
      const sameGame = namesakes.filter((p) => mtgPlayerIds.has(p.id));
      if (!id && sameGame.length === 1) {
        // strong evidence: the only namesake already plays Magic on Endstep
        id = sameGame[0].id;
        newPlayers.set(pKey, id);
        review.push({ name, action: "linked", new_slug: null, namesakes: namesakes.map((p) => ({ id: p.id, slug: p.slug })), reason: "only namesake with Magic results", event: slug });
      }
      if (!id) {
        id = keyId(pKey);
        newPlayers.set(pKey, id);
        const pslug = uniqueSlug(slugify(name), pSlugs);
        if (namesakes.length) {
          report.possible_duplicates.push(`${name} -> ${namesakes.map((p) => p.slug).join(", ")}`);
          review.push({ name, action: "new", new_slug: pslug, namesakes: namesakes.map((p) => ({ id: p.id, slug: p.slug })),
            reason: sameGame.length > 1 ? "several namesakes with Magic results" : "namesake has no Magic results", event: slug });
        }
        const row = { id, slug: pslug, name, country: null, source_key: pKey, deleted_at: null };
        playerRevs.push({ kind: "player", id, data: row, source: `${BASE}/${standingsPath}`,
          summary: namesakes.length ? `Import: new player from magic.gg standings, same name as ${namesakes.map((p) => p.slug).join(", ")} (kept separate)` : "Import: new player from magic.gg standings" });
        if (!sample.player) sample.player = row;
      }
      playerOf.set(n, id);
      return id;
    };
    for (const s of standings) ensurePlayer(s.name);

    // round names can be shorter or longer than the standings name ("Alex" / "Alexander")
    const lookup = (raw: string) => {
      const name = raw.replace(/\?/g, ""); // "Se?k-un Khóo" is "Sek-un Kho" in the standings
      const n = norm(name);
      if (playerOf.has(n)) return playerOf.get(n)!;
      const parts = n.split(" "), lastN = parts.at(-1)!, first = parts[0];
      const one = (hit: Standing[]) => (hit.length === 1 ? playerOf.get(norm(hit[0].name))! : null);
      const toks = (x: string) => new Set(norm(x).split(/[\s-]+/));
      const mine = toks(name);
      const sub = (a: Set<string>, b: Set<string>) => [...a].every((t) => b.has(t));
      // same first name, last name equal or cut short ("Alex Kans" / "Alexander Kans", "Stefans" / "Stefansson")
      const lastOf = (x: Standing) => norm(x.last || x.name.split(" ").at(-1)!), firstOf = (x: Standing) => norm(x.first || x.name).split(" ")[0];
      return one(standings.filter((x) => lastOf(x) === lastN && (firstOf(x).startsWith(first) || first.startsWith(firstOf(x)))))
        // family name first ("Horie Toru"), or a middle name on one side only
        ?? one(standings.filter((x) => { const t = toks(x.name); return Math.min(t.size, mine.size) >= 2 && (sub(t, mine) || sub(mine, t)); }))
        ?? one(standings.filter((x) => firstOf(x) === first && Math.min(lastOf(x).length, lastN.length) >= 3 && (lastOf(x).startsWith(lastN) || lastN.startsWith(lastOf(x)))));
    };

    // someone in the round results but not the final standings (dropped, or listed differently) gets
    // a player and a placement-less result; garbled names ("Se?k-un") are skipped and reported
    const offStandings = new Map<string, string>(); // player id -> name
    const resolve = (name: string) => {
      const id = lookup(name);
      if (id || /\?/.test(name)) return id;
      const nid = ensurePlayer(name);
      offStandings.set(nid, name);
      return nid;
    };
    const sides = matches.map((m) => [resolve(m.a), m.b ? resolve(m.b) : null] as const);
    inferUnknown(matches, sides, new Map(standings.filter((x) => x.points != null).map((x) => [playerOf.get(norm(x.name))!, x.points!])));

    // decklist names are matched to players the same way
    const deckOf = new Map<string, Deck>(); // player id -> constructed deck
    for (const d of constructed) {
      const pid = lookup(d.player);
      if (!pid) evRep.decks_without_player.push(d.player);
      else if (!deckOf.has(pid)) deckOf.set(pid, d);
    }
    const archOf = (pid: string | null) => { const d = pid ? deckOf.get(pid) : undefined; return d ? archOfDeck.get(d) ?? null : null; };

    // ---------- matches and records ----------
    const rec = new Map<string, { w: number; l: number; d: number }>();
    const bump = (id: string, k: "w" | "l" | "d") => { const r = rec.get(id) ?? { w: 0, l: 0, d: 0 }; r[k]++; rec.set(id, r); };
    matches.forEach((m, i) => {
      const [a, b] = sides[i];
      if (!a || (m.b && !b)) { evRep.match_players_unmapped.push(!a ? m.a : m.b!); return; }
      if (m.result === "a" || m.result === "bye") { bump(a, "w"); if (b) bump(b, "l"); }
      else if (m.result === "b") { bump(b!, "w"); bump(a, "l"); }
      else if (m.result === "draw") { bump(a, "d"); bump(b!, "d"); }
      const mKey = `magicgg:${slug}:match:${m.round}:${m.n}`;
      const row = { id: keyId(mKey), event_id: eventId, stage: "swiss", round: m.round, table_no: null, player_a: a, player_b: b,
        archetype_a: archOf(a), archetype_b: archOf(b),
        winner: m.result === "a" || m.result === "bye" ? a : m.result === "b" ? b : null, result: m.result, score: m.score, vod_url: null, source_key: mKey, deleted_at: null };
      matchRevs.push({ kind: "match", id: row.id, data: row, source: m.url, summary: "Import: round result from magic.gg coverage" });
      if (!sample.match) sample.match = row;
    });
    evRep.match_players_unmapped = [...new Set(evRep.match_players_unmapped)];
    const rounds = Math.max(0, ...matches.map((m) => m.round));

    // ---------- results ----------
    for (const d of constructed) for (const s of d.sections) for (const c of s.cards) if (!c.card_id) evRep.unmatched_cards[c.name] = (evRep.unmatched_cards[c.name] ?? 0) + 1;
    for (const s of standings) {
      const n = norm(s.name), pid = playerOf.get(n)!, d = deckOf.get(pid);
      const r = rec.get(pid);
      const fromPoints = s.points != null && rounds ? { w: Math.floor(s.points / 3), d: s.points % 3, l: rounds - Math.floor(s.points / 3) - (s.points % 3) } : null;
      const record = r ?? fromPoints;
      const rKey = `magicgg:${slug}:standing:${n}`;
      const prev = oldResults.get(rKey);
      const { created_at: _rc, updated_at: _ru, ...prevRow } = prev ?? {};
      const row = { ...prevRow, id: prev?.id ?? keyId(rKey), event_id: eventId, player_id: pid, archetype_id: archOf(pid),
        placement: s.rank, placement_label: null, wins: record?.w ?? null, losses: record?.l ?? null, draws: record?.d ?? null,
        prize_usd: s.prize, decklist_url: d?.url ?? null, deck: d ? d.sections : null, colors: d ? colorsOf(d) : null, source_key: rKey, deleted_at: null };
      resultRevs.push({ kind: "result", id: row.id, data: row, source: `${BASE}/${standingsPath}`, summary: "Import: standing from magic.gg coverage" });
      if (s.rank === 9) sample.result_9th = { ...row, deck: d ? "(decklist)" : null };
      if (s.rank === 1) sample.winner_result = { ...row, deck: d ? `${d.sections.map((x) => `${x.section}: ${x.cards.length} cards`).join(", ")}` : null };
    }
    for (const [pid, name] of offStandings) {
      const r = rec.get(pid), rKey = `magicgg:${slug}:standing:${norm(name)}`;
      const row = { id: oldResults.get(rKey)?.id ?? keyId(rKey), event_id: eventId, player_id: pid, archetype_id: archOf(pid), placement: null, placement_label: null,
        wins: r?.w ?? null, losses: r?.l ?? null, draws: r?.d ?? null, prize_usd: null, decklist_url: deckOf.get(pid)?.url ?? null, deck: deckOf.get(pid)?.sections ?? null, colors: deckOf.get(pid) ? colorsOf(deckOf.get(pid)!) : null,
        source_key: rKey, deleted_at: null };
      resultRevs.push({ kind: "result", id: row.id, data: row, source: matches[0].url, summary: "Import: played rounds but not in magic.gg final standings" });
    }
    evRep.not_in_standings = [...offStandings.values()];
    evRep.unknown_results = matches.filter((m) => m.result == null).length;
    evRep.inferred_results = matches.filter((m) => m.inferred).length;
    // Swiss points rebuilt from the round results should equal the final standings' points
    evRep.points_mismatch = standings.filter((x) => { const r = rec.get(playerOf.get(norm(x.name))!); return x.points != null && r && r.w * 3 + r.d !== x.points; }).map((x) => x.name);
    evRep.unknown_result_examples = matches.filter((m) => m.result == null).slice(0, 4).map((m) => `R${m.round}: ${m.a} vs ${m.b}`);
    evRep.unmatched_cards = Object.keys(evRep.unmatched_cards).length ? evRep.unmatched_cards : 0;
  }

  // an archetype's colours: what most of its decks are (Izzet Affinity with a black splash is still Izzet)
  for (const [id, row] of newArchRows) { const cs = archDeckColors.get(id); if (cs?.length) row.attributes = { ...row.attributes, colors: commonColors(cs) }; }

  // the other games each namesake plays, so a reviewer can tell people apart
  const nsIds = [...new Set(review.flatMap((r) => r.namesakes.map((x) => x.id)))];
  const gamesOf = new Map<string, Set<string>>();
  for (let i = 0; i < nsIds.length && !offline; i += 80) {
    for (const r of await api<{ player_id: string; events: { game_id: string } }>(`results?select=player_id,events!inner(game_id)&deleted_at=is.null&player_id=in.(${nsIds.slice(i, i + 80).join(",")})`, offline))
      gamesOf.set(r.player_id, (gamesOf.get(r.player_id) ?? new Set()).add(r.events.game_id));
  }
  for (const r of review) for (const x of r.namesakes) x.games = [...(gamesOf.get(x.id) ?? [])].sort();
  report.player_review = { linked: review.filter((r) => r.action === "linked").length, kept_separate: review.filter((r) => r.action === "new").length, rows: review };

  writeFileSync(`${outDir}/01-archetypes.sql`, sqlFile(archRevs));
  writeFileSync(`${outDir}/02-events.sql`, sqlFile(eventRevs));
  writeFileSync(`${outDir}/03-players.sql`, sqlFile(playerRevs));
  writeFileSync(`${outDir}/04-results.sql`, sqlFile(resultRevs));
  writeFileSync(`${outDir}/05-matches.sql`, sqlFile(matchRevs));
  const totals = { archetypes: archRevs.length, events: eventRevs.length, players: playerRevs.length, results: resultRevs.length, matches: matchRevs.length };
  writeFileSync(`${outDir}/report.json`, JSON.stringify({ totals, ...report }, null, 2));
  writeFileSync(`${outDir}/sample.json`, JSON.stringify(sample, null, 2));
  console.log(JSON.stringify({ totals, events: report.events, possible_duplicates: report.possible_duplicates.length, unknown_countries: report.unknown_countries }, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
