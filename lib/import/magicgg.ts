// Magic premier event coverage from magic.gg: discovery, polite cached fetching, parsing, and the
// endstep-bot revisions built from it. Shared by scripts/import/mtg-magicgg.ts (dry-run SQL files)
// and netlify/functions/sync-magicgg.mts (the scheduled sync).
//
// Fetching: at most one request every 3 seconds, honest User-Agent, every page cached in
// .scrape/mtg/<path>.html. A cached page is never fetched again, except
//   - the current event's live pages (event page, standings, decklist index) while it runs, once per run
//   - the two discovery listings, since new events can't be found any other way: magic.gg/events
//     once it is older than LISTING_MAX_AGE (6h), magic.gg/events/event-archive once a day.
// Every row carries the magic.gg page it came from (source_url on the revision, coverage_url on events).
//
// Ids come from source keys (keyId), so re-runs write revisions for the same rows. Rows that already
// match the database are left out, so a re-run with nothing new writes nothing.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { normalise, slugify, uniqueSlug } from "./core.ts";
import { skipReason } from "./scryfall.ts";
import { COUNTRY } from "../../scripts/import/countries.ts";
import { deckColors, commonColors, type CardInfo } from "../mtg.ts";

export const BASE = "https://magic.gg";
export const MAGICGG_UA = "EndstepBot/0.1 (+https://endstep.wiki/bot; endstep.wiki Magic results wiki)";
export const BOT = "b0000000-0000-4000-8000-000000000001";
export const GAP_MS = 3000;
export const LISTING_MAX_AGE = 6 * 3600e3;
/** an event counts as live from its start date until this many days after its end date */
export const LIVE_DAYS = 3;

/** Pro Tours and Worlds 2025-2026, by magic.gg event slug: known even if discovery finds nothing */
export const SEED_EVENTS = [
  "pro-tour-aetherdrift", "pro-tour-final-fantasy", "pro-tour-edge-of-eternities", "magic-world-championship-31",
  "pro-tour-lorwyn-eclipsed", "pro-tour-secrets-of-strixhaven", "pro-tour-magic-the-gathering-marvel-super-heroes", "magic-world-championship-32",
];

const FORMAT: Record<string, string> = {
  standard: "standard", pioneer: "pioneer", modern: "modern", legacy: "legacy", vintage: "vintage", pauper: "pauper",
  commander: "commander", limited: "draft", draft: "draft", "booster draft": "draft", sealed: "sealed", "team limited": "team_limited",
};
const LIMITED = new Set(["draft", "sealed", "team_limited"]);
const SECTION: Record<string, string> = { "main-deck": "Main", "side-board": "Sideboard", "command-zone": "Commander", companion: "Companion" };
const COUNTRY_EXTRA: Record<string, string> = { usa: "US", "united states": "US", england: "GB", scotland: "GB", wales: "GB", "chinese taipei": "TW", czechia: "CZ", korea: "KR", "south korea": "KR" };

export type Rev = { kind: string; id: string; data: Record<string, unknown>; summary: string; source: string };
export type Standing = { rank: number; points: number | null; first: string; last: string; name: string; prize: number | null };
export type DeckLine = { qty: number; name: string; card_id: string | null };
export type Deck = { player: string; archetype: string; format: string | null; sections: { section: string; cards: DeckLine[] }[]; url: string };
export type Match = { round: number; n: number; a: string; b: string | null; result: "a" | "b" | "draw" | "bye" | null; score: string | null; url: string; inferred?: boolean };

// ---------- fetching ----------

export class BudgetExceeded extends Error {}

/** Polite magic.gg reader: cache first, one request per GAP_MS, a cap on network requests per run. */
export class Fetcher {
  fetched = 0;
  private last = 0;
  private fresh = new Set<string>(); // fetched during this run
  readonly cache: string; readonly maxPages: number; readonly offline: boolean; readonly log: (s: string) => void;
  constructor(cache = ".scrape/mtg", maxPages = Infinity, offline = false, log: (s: string) => void = () => {}) {
    this.cache = cache; this.maxPages = maxPages; this.offline = offline; this.log = log;
  }

  private file(path: string) { return `${this.cache}/${path.replace(/^\/+/, "")}.html`; }

  /** live: refetch once per run even if cached. maxAge: refetch when the cached copy is older. */
  async page(path: string, opts: { live?: boolean; maxAge?: number } = {}): Promise<string | null> {
    path = path.replace(/^\/+/, "");
    const file = this.file(path);
    if (existsSync(file)) {
      const stale = (opts.live && !this.fresh.has(path)) || (opts.maxAge != null && Date.now() - statSync(file).mtimeMs > opts.maxAge);
      if (!stale || this.offline) return readFileSync(file, "utf8");
    }
    if (this.offline) return null;
    if (this.fetched >= this.maxPages) throw new BudgetExceeded(`page budget of ${this.maxPages} used`);
    const wait = this.last + GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.last = Date.now();
    this.fetched++;
    this.fresh.add(path);
    this.log(`fetch ${BASE}/${path}`);
    const r = await fetch(`${BASE}/${path}`, { headers: { "user-agent": MAGICGG_UA, accept: "text/html" } });
    if (r.status === 404) return null;
    // 403/429/5xx: stop the run rather than keep knocking
    if (!r.ok) throw new Error(`magic.gg ${path}: ${r.status}`);
    const html = await r.text();
    mkdirSync(file.replace(/\/[^/]+$/, ""), { recursive: true });
    writeFileSync(file, html);
    return html;
  }

  cached(path: string) { return existsSync(this.file(path)); }
}

// ---------- parsing helpers (pure) ----------

export const decode = (s: string) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const text = (s: string) => decode(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
/** a string field from the page's Nuxt data, e.g. eventsTime:"July 17–19, 2026" */
export const nuxt = (html: string, key: string) => { const m = html.match(new RegExp(`${key}:"((?:[^"\\\\]|\\\\.)*)"`)); return m ? JSON.parse(`"${m[1]}"`) as string : null; };
/** coverage paths (news/..., decklists/...) linked from a page, in hrefs or escaped in Nuxt data */
export const links = (html: string) => [...new Set([...html.replace(/\\u002F/g, "/").matchAll(/(?:news|decklists)\/[a-z0-9-]+/g)].map((m) => m[0]))];
/** normalise() plus letters NFD leaves alone (Sarıoğlu, Łukasz, Søren) */
export const norm = (s: string) => normalise(s).replace(/ı/g, "i").replace(/ł/g, "l").replace(/ø/g, "o").replace(/æ/g, "ae").replace(/ß/g, "ss").replace(/đ/g, "d");
export const cleanTitle = (s: string) => decode(s).replace(/[®™]/g, "").replace(/\s+/g, " ").trim();

/** Nuxt 2 state (window.__NUXT__ = (function(a,b,...){return {...}}(args))) as plain data, without running it. */
export function nuxtData(html: string): any {
  const at = html.indexOf("window.__NUXT__=(function(");
  if (at < 0) return null;
  const s = html.slice(at, html.indexOf("</script>", at));
  const pOpen = s.indexOf("(function(") + 10, pClose = s.indexOf(")", pOpen);
  const params = s.slice(pOpen, pClose).split(",");
  let i = s.indexOf("{", pClose);
  const bodyStart = i;
  for (let depth = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'") { i = skipString(s, i); continue; }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) break;
  }
  const body = s.slice(bodyStart + 1, i);
  const argp = new Lit(s, i + 2, {});
  const args: unknown[] = [];
  while (argp.i < s.length && s[argp.i] !== ")") { args.push(argp.value()); if (s[argp.i] === ",") argp.i++; }
  const vars: Record<string, unknown> = {};
  params.forEach((p, k) => (vars[p] = args[k]));
  const ret = body.indexOf("return {");
  return ret < 0 ? null : new Lit(body, ret + 7, vars).value();
}
function skipString(s: string, p: number) { const q = s[p]; for (p++; s[p] !== q && p < s.length; p++) if (s[p] === "\\") p++; return p; }
/** JS literal reader: objects, arrays, strings, numbers, true/false/null, void 0, the function's parameters, Object.create(null, ...). */
class Lit {
  readonly s: string; i: number; readonly vars: Record<string, unknown>;
  constructor(s: string, i: number, vars: Record<string, unknown>) { this.s = s; this.i = i; this.vars = vars; }
  value(): any {
    const s = this.s, c = s[this.i];
    if (c === '"' || c === "'") {
      const e = skipString(s, this.i), raw = s.slice(this.i + 1, e);
      this.i = e + 1;
      return JSON.parse(`"${c === "'" ? raw.replace(/\\'/g, "'").replace(/"/g, '\\"') : raw}"`);
    }
    if (c === "{") {
      this.i++;
      const o: Record<string, unknown> = {};
      while (s[this.i] !== "}") { const k = this.key(); this.i++; o[k] = this.value(); if (s[this.i] === ",") this.i++; }
      this.i++;
      return o;
    }
    if (c === "[") {
      this.i++;
      const a: unknown[] = [];
      while (s[this.i] !== "]") { a.push(this.value()); if (s[this.i] === ",") this.i++; }
      this.i++;
      return a;
    }
    const re = /void 0|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|-?\.\d+|[A-Za-z_$][\w$]*/y;
    re.lastIndex = this.i;
    const m = re.exec(s);
    if (!m) throw new Error(`nuxt data: unexpected ${JSON.stringify(s.slice(this.i, this.i + 30))}`);
    this.i += m[0].length;
    const t = m[0];
    if (t === "void 0" || t === "undefined") return undefined;
    if (t === "true") return true;
    if (t === "false") return false;
    if (t === "null") return null;
    if (/^[-\d.]/.test(t)) return Number(t);
    if (t === "Object" && s.startsWith(".create(null", this.i)) {
      this.i += 12;
      const o: Record<string, unknown> = {};
      if (s[this.i] === ",") { this.i++; const d = this.value(); for (const k in d) o[k] = d[k]?.value; }
      this.i++;
      return o;
    }
    if (t === "Array" && s[this.i] === "(") { const n = /\((\d+)\)/y; n.lastIndex = this.i; const x = n.exec(s)!; this.i += x[0].length; return new Array(Number(x[1])); }
    return this.vars[t];
  }
  key(): string {
    const c = this.s[this.i];
    if (c === '"' || c === "'") return this.value();
    const re = /[\w$]+/y;
    re.lastIndex = this.i;
    const m = re.exec(this.s);
    if (!m) throw new Error(`nuxt data: bad key at ${JSON.stringify(this.s.slice(this.i, this.i + 30))}`);
    this.i += m[0].length;
    return m[0];
  }
}

// ---------- discovery ----------

export type Discovered = {
  slug: string; title: string; type: string | null; tier: string | null; start: string | null; end: string | null;
  location: string | null; format: string | null; url: string; source: "archive" | "events" | "seed";
};

/** Our tier for a magic.gg event, or null for events we don't import (qualifiers, showcases, other). */
export function tierOf(type: string | null, slug: string, title: string): string | null {
  const t = `${slug} ${title}`;
  if (/qualifier|showcase|invitational/i.test(t)) return null;
  if (/world[- ]championship/i.test(t)) return "world_championship";
  if (/^pro[- ]tour/i.test(slug) || type === "Pro Tour") return "pro_tour";
  if (/spotlight/i.test(t) || type === "Spotlight Series") return "spotlight";
  if (/^arena[- ]championship[- ]\d+/i.test(slug)) return "arena_championship";
  if (type === "Regional Championship") return "regional_championship";
  return null;
}

const eventSlug = (url: string | null | undefined) => url?.match(/^(?:https?:\/\/magic\.gg)?\/events\/([a-z0-9-]+)\/?$/)?.[1] ?? null;

/** magic.gg/events/event-archive: every past event, with type, dates, location and format */
export function parseArchive(html: string): Discovered[] {
  const c = nuxtData(html)?.apollo?.defaultClient ?? {};
  const out: Discovered[] = [];
  for (const k of Object.keys(c)) {
    if (!/^\$ROOT_QUERY\.eventArchiveCollection\(.*\)\.items\.\d+$/.test(k)) continue;
    const v = c[k] ?? {};
    const slug = eventSlug(v.url);
    if (!slug) continue; // old coverage on magic.wizards.com
    const type = (c[v.eventType?.id] ?? c[`${k}.eventType`])?.typeTitle ?? null;
    const title = cleanTitle(v.title ?? slug);
    const [start, end] = parseDates(v.dateRange ?? null, null);
    out.push({ slug, title, type, tier: tierOf(type, slug, title), start, end, location: v.location ?? null, format: v.format ?? null, url: `${BASE}/events/${slug}`, source: "archive" });
  }
  return out;
}

/** magic.gg/events: featured, current and upcoming events (no event type, so the tier comes from the name) */
export function parseEventsPage(html: string): Discovered[] {
  const out = new Map<string, Discovered>();
  const walk = (o: any) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) { o.forEach(walk); return; }
    const slug = (typeof o.slug === "string" && o.eventStartDate ? o.slug : null) ?? (o.eventStartDate ? eventSlug(o.externalLink) : null);
    if (slug && !out.has(slug)) {
      const title = cleanTitle(o.eventTitle ?? o.metaTitle ?? slug);
      const [start, end] = parseDates(o.eventsTime ?? null, o.eventStartDate ?? null);
      out.set(slug, { slug, title, type: null, tier: tierOf(null, slug, title), start, end, location: o.eventLocation ?? null, format: null, url: `${BASE}/events/${slug}`, source: "events" });
    }
    for (const k in o) if (k !== "coverages") walk(o[k]);
  };
  walk(nuxtData(html)?.data);
  return [...out.values()];
}

/** Archive first (it has types), then the events page, then the seed list. */
export function mergeDiscovered(...lists: Discovered[][]): Discovered[] {
  const by = new Map<string, Discovered>();
  for (const list of lists) for (const d of list) {
    const o = by.get(d.slug);
    if (!o) by.set(d.slug, d);
    else by.set(d.slug, { ...o, start: o.start ?? d.start, end: o.end ?? d.end, location: o.location ?? d.location, tier: o.tier ?? d.tier });
  }
  return [...by.values()];
}

/** Events to look at: premier tiers that started within the lookback window (or are on the seed list with dates). */
export function inWindow(list: Discovered[], today: string, lookbackDays: number): Discovered[] {
  const since = new Date(Date.parse(today) - lookbackDays * 864e5).toISOString().slice(0, 10);
  return list.filter((d) => d.tier && d.start && d.start <= today && (d.end ?? d.start) >= since)
    .sort((a, b) => a.start!.localeCompare(b.start!));
}

export const isLive = (d: { start: string | null; end: string | null }, today: string) =>
  !!d.start && d.start <= today && new Date(Date.parse(d.end ?? d.start) + LIVE_DAYS * 864e5).toISOString().slice(0, 10) >= today;

// ---------- coverage pages ----------

/** every table in an article body: rows of cell texts (th and td) */
export function tables(html: string): string[][][] {
  const body = html.slice(Math.max(0, html.indexOf('id="article-body"')));
  return [...body.matchAll(/<table[\s\S]*?<\/table>/g)].map((t) =>
    [...t[0].matchAll(/<tr[\s\S]*?<\/tr>|<tbody>\s*(?:<th[\s\S]*?<\/th>\s*)+/g)].map((r) => [...r[0].matchAll(/<t[hd](?:\s[^>]*)?>([\s\S]*?)<\/t[hd]>/g)].map((c) => text(c[1]))));
}

const money = (s: string) => { const m = s.replace(/,/g, "").match(/\$\s*([\d.]+)/); return m ? Number(m[1]) : null; };

/** final standings, or the standings after a round (same table) */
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

/** "July 17–19, 2026" / "Nov 6-8, 2026" / "October 30–November 1, 2026" / "September 20, 2026" -> [start, end] */
export function parseDates(s: string | null, startIso: string | null): [string | null, string | null] {
  const start = startIso?.slice(0, 10) ?? null;
  if (!s) return [start, start];
  const t = s.replace(/–|—/g, "-").trim();
  const mon = (x: string) => new Date(`${x} 1, 2000`).getMonth() + 1;
  const iso = (y: string, mo: number, d: number) => `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const m = t.match(/^([A-Za-z]+)\.?\s+(\d+)\s*-\s*(?:([A-Za-z]+)\.?\s+)?(\d+),\s*(\d{4})$/);
  if (m) return [start ?? iso(m[5], mon(m[1]), Number(m[2])), iso(m[5], mon(m[3] ?? m[1]), Number(m[4]))];
  const one = t.match(/^([A-Za-z]+)\.?\s+(\d+),\s*(\d{4})$/);
  if (one) { const d = iso(one[3], mon(one[1]), Number(one[2])); return [start ?? d, d]; }
  return [start, start];
}

/**
 * Fill results the coverage left unreadable (winner written as "?, ??") from standings points:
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

/** UUID derived from a source key: the same key always gives the same row id */
export function keyId(key: string) {
  const h = createHash("md5").update(key).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** The coverage an event page links to, for one event (pages also link other events' coverage). */
export function coverageLinks(evHtml: string, slug: string) {
  const hrefs = links(evHtml);
  const finalPath = hrefs.find((h) => /^news\/.*-final-standings$/.test(h)) ?? null;
  let prefix = finalPath?.replace(/^news\//, "").replace(/-final-standings$/, "") ?? null;
  if (!prefix) {
    // no final standings yet: the prefix most round pages share
    const counts = new Map<string, number>();
    for (const h of hrefs) { const m = h.match(/^news\/(.+)-round-\d+-(?:results|standings)$/); if (m) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1); }
    prefix = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? slug;
  }
  const mine = hrefs.filter((h) => h.split("/")[1].startsWith(prefix!));
  const roundNo = (h: string) => Number(h.match(/-round-(\d+)-/)![1]);
  const byRound = (a: string, b: string) => roundNo(a) - roundNo(b);
  return {
    prefix,
    finalPath: finalPath && finalPath.split("/")[1].startsWith(prefix) ? finalPath : null,
    roundResults: mine.filter((h) => /^news\/.*-round-\d+-results$/.test(h)).sort(byRound),
    roundStandings: mine.filter((h) => /^news\/.*-round-\d+-standings$/.test(h)).sort(byRound),
    deckArticles: mine.filter((h) => /^news\/.*-decklists$/.test(h)),
    deckPages: mine.filter((h) => h.startsWith("decklists/")),
    roundNo,
  };
}

/** Everything one event's import reads, as fetched pages. */
export type EventPages = {
  slug: string; url: string; html: string; meta: Discovered | null; live: boolean;
  standings: { path: string; html: string; final: boolean; round: number | null } | null;
  rounds: { round: number; path: string; html: string }[];
  deckPages: { path: string; html: string }[];
};

/**
 * Read an event's coverage through the fetcher. Live events refetch the event page, the standings and
 * the decklist index pages; round results and decklist pages are only fetched once.
 */
export async function loadEventPages(f: Fetcher, slug: string, meta: Discovered | null, live: boolean): Promise<EventPages | null> {
  const html = await f.page(`events/${slug}`, { live });
  if (!html) return null;
  const c = coverageLinks(html, slug);
  let standings: EventPages["standings"] = null;
  if (c.finalPath) {
    const s = await f.page(c.finalPath, { live });
    if (s) standings = { path: c.finalPath, html: s, final: true, round: null };
  }
  if (!standings && c.roundStandings.length) {
    const p = c.roundStandings.at(-1)!;
    const s = await f.page(p, { live });
    if (s) standings = { path: p, html: s, final: false, round: c.roundNo(p) };
  }
  if (!standings) return { slug, url: `${BASE}/events/${slug}`, html, meta, live, standings: null, rounds: [], deckPages: [] };
  const rounds: EventPages["rounds"] = [];
  for (const p of c.roundResults) { const h = await f.page(p); if (h) rounds.push({ round: c.roundNo(p), path: p, html: h }); }
  const deckPaths = new Set(c.deckPages);
  for (const a of c.deckArticles) {
    const h = await f.page(a, { live });
    for (const l of links(h ?? "")) if (l.startsWith("decklists/") && l.split("/")[1].startsWith(c.prefix)) deckPaths.add(l);
  }
  const deckPages: EventPages["deckPages"] = [];
  for (const p of [...deckPaths].sort()) { const h = await f.page(p); if (h) deckPages.push({ path: p, html: h }); }
  return { slug, url: `${BASE}/events/${slug}`, html, meta, live, standings, rounds, deckPages };
}

// ---------- cards ----------

export type CardRow = { id: string; name: string; type_text: string | null; cost: string | null; cmc?: number | null; colors?: string[] | null; color_identity?: string[] | null; produced_mana?: string[] | null };
export type Cards = { id: (name: string) => string | null; info: (id: string) => CardInfo | undefined; size: number };

/** Card name -> cards.id (Scryfall oracle id), by full name and front face, as stored by sync-mtg-cards. */
export function cardIndex(rows: CardRow[]): Cards {
  const idx = new Map<string, string>(), info = new Map<string, CardInfo>();
  for (const c of rows) {
    if (!info.has(c.id)) info.set(c.id, { type_text: c.type_text, cost: c.cost, attributes: { cmc: c.cmc ?? null, colors: c.colors ?? [], color_identity: c.color_identity ?? [], produced_mana: c.produced_mana ?? [] } });
    const k = normalise(c.name);
    if (!idx.has(k)) idx.set(k, c.id);
    const front = normalise(c.name.split(" // ")[0]);
    if (!idx.has(front)) idx.set(front, c.id);
  }
  return { id: (name) => idx.get(normalise(name)) ?? idx.get(normalise(name.split(/\s*\/\/?\s*/)[0])) ?? null, info: (id) => info.get(id), size: info.size };
}

/** Rows from Scryfall oracle_cards objects, keeping exactly the cards sync-mtg-cards stores (same skip rules, same id). */
export function scryfallCardRows(cards: any[]): CardRow[] {
  return cards.filter((c) => !skipReason(c)).map((c) => ({
    id: c.oracle_id ?? c.card_faces?.[0]?.oracle_id, name: c.name,
    type_text: c.type_line ?? c.card_faces?.map((f: any) => f.type_line).join(" // ") ?? null,
    cost: c.mana_cost ?? c.card_faces?.[0]?.mana_cost ?? null,
    cmc: c.cmc ?? null, colors: c.colors ?? c.card_faces?.[0]?.colors ?? [], color_identity: c.color_identity ?? [], produced_mana: c.produced_mana ?? [],
  }));
}

// ---------- revisions ----------

type Row = Record<string, any>;
export type DbState = {
  players: { id: string; name: string; slug: string; source_key: string | null }[];
  aliases: { player_id: string; alias: string }[];
  /** players with Magic results already */
  mtgPlayerIds: Set<string>;
  /** slugs of soft-deleted players: still taken by the unique index */
  deletedSlugs?: string[];
  /** mtg events, all of them (slugs) */
  events: Row[];
  archetypes: { id: string; slug: string; source_key: string | null }[];
  /** existing rows by source_key, for the events being imported */
  results: Map<string, Row>;
  matches: Map<string, Row>;
};

export type ReviewRow = { name: string; action: "new" | "linked"; new_slug: string | null; namesakes: { id: string; slug: string; games?: string[] }[]; reason: string; event: string };
export type Built = {
  archetypes: Rev[]; events: Rev[]; players: Rev[]; results: Rev[]; matches: Rev[];
  report: { events: Record<string, any>[]; possible_duplicates: string[]; unknown_countries: string[]; review: ReviewRow[] };
  sample: Record<string, any>;
};

/** stable JSON (sorted keys), so jsonb's key order doesn't count as a change */
const canon = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().filter((k) => (v as Row)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canon((v as Row)[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
};
/** true when the row is new or any of its fields differs from the stored row */
export const differs = (row: Row, old: Row | undefined) => !old || Object.keys(row).some((k) => canon(row[k]) !== canon(old[k]));

export function countryCode(name: string | null) {
  if (!name) return null;
  const n = normalise(name);
  return COUNTRY[n] ?? COUNTRY_EXTRA[n] ?? null;
}

/**
 * Revisions for a set of events. verb is "Import" (script) or "Sync" (scheduled job). Rows identical
 * to what the database holds are skipped.
 */
export function buildRevisions(pagesList: EventPages[], db: DbState, cards: Cards | null, verb = "Sync"): Built {
  const archRevs: Rev[] = [], eventRevs: Rev[] = [], playerRevs: Rev[] = [], resultRevs: Rev[] = [], matchRevs: Rev[] = [];
  const report: Built["report"] = { events: [], possible_duplicates: [], unknown_countries: [], review: [] };
  const sample: Record<string, any> = {};

  const byKey = new Map(db.players.filter((p) => p.source_key).map((p) => [p.source_key!, p]));
  // Same-name players, by name and by alias. Players aren't per game, so a namesake is usually
  // someone else (a FaB or Pokémon player): only a namesake who already has Magic results, and is the
  // only one, counts as the same person. Everyone else becomes a new player, listed for review.
  const byName = new Map<string, DbState["players"]>();
  const addName = (k: string, p: DbState["players"][number]) => { const l = byName.get(k) ?? []; if (!l.includes(p)) byName.set(k, [...l, p]); };
  for (const p of db.players) addName(norm(p.name), p);
  const pById = new Map(db.players.map((p) => [p.id, p]));
  for (const a of db.aliases) { const p = pById.get(a.player_id); if (p) addName(norm(a.alias), p); }
  const pSlugs = new Set([...db.players.map((p) => p.slug), ...(db.deletedSlugs ?? [])]);
  const eventByKey = new Map(db.events.filter((e) => e.source_key).map((e) => [e.source_key, e]));
  const eSlugs = new Set(db.events.map((e) => e.slug as string));
  const archByKey = new Map(db.archetypes.filter((a) => a.source_key).map((a) => [a.source_key!, a]));
  const aSlugs = new Set(db.archetypes.map((a) => a.slug));
  const newPlayers = new Map<string, string>(); // source key -> id created this run
  const archDeckColors = new Map<string, string[]>();
  const newArchRows = new Map<string, Row>();
  const colorsOf = (d: Deck) => (cards?.size ? deckColors(d.sections, (l) => (l.card_id ? cards.info(l.card_id) : null)) : null);
  const cardId = cards ? cards.id : () => null;

  for (const ev of pagesList) {
    const { slug, url: evUrl, html: evHtml, meta } = ev;
    const title = cleanTitle(meta?.title ?? evHtml.match(/<title>([^<]*)<\/title>/)?.[1] ?? slug);
    const standings = ev.standings ? parseStandings(ev.standings.html) : [];
    const standingsUrl = ev.standings ? `${BASE}/${ev.standings.path}` : evUrl;
    const matches: Match[] = [];
    for (const r of ev.rounds) matches.push(...parseRound(r.html, r.round, `${BASE}/${r.path}`));
    const decks: Deck[] = [];
    for (const p of ev.deckPages) decks.push(...parseDecklists(p.html, `${BASE}/${p.path}`, cardId));

    const evRep: Record<string, any> = { slug, title, tier: meta?.tier ?? null, live: ev.live, standings: standings.length,
      standings_final: ev.standings?.final ?? null, standings_round: ev.standings?.round ?? null, rounds: ev.rounds.length, matches: matches.length,
      unknown_results: 0, inferred_results: 0, decklist_pages: ev.deckPages.length, decks: decks.length, limited_decks: 0,
      unmatched_cards: {} as Record<string, number>, decks_without_player: [] as string[], match_players_unmapped: [] as string[], archetypes: 0,
      writes: { event: 0, players: 0, results: 0, matches: 0 } };
    report.events.push(evRep);
    if (!standings.length) { evRep.error = "no standings on magic.gg"; continue; }

    // ---------- event ----------
    const constructed = decks.filter((d) => d.format && !LIMITED.has(d.format));
    evRep.limited_decks = decks.length - constructed.length;
    const fmtCount = new Map<string, number>();
    for (const d of constructed) fmtCount.set(d.format!, (fmtCount.get(d.format!) ?? 0) + 1);
    const metaFormats = (meta?.format ?? "").split("/").map((x) => FORMAT[x.toLowerCase().replace(/\bconstructed\b/, "").trim()]).filter(Boolean);
    const format = [...fmtCount].sort((a, b) => b[1] - a[1])[0]?.[0] ?? metaFormats.find((x) => !LIMITED.has(x)) ?? metaFormats[0] ?? null;
    if (fmtCount.size > 1) evRep.formats = Object.fromEntries(fmtCount);
    // the page's date text first: its eventStartDate is sometimes left over from an earlier event
    const [tStart, tEnd] = parseDates(nuxt(evHtml, "eventsTime"), null);
    const iso = nuxt(evHtml, "eventStartDate")?.slice(0, 10) ?? null;
    const start = tStart ?? meta?.start ?? iso, end = tEnd ?? meta?.end ?? start;
    const location = nuxt(evHtml, "eventLocation") ?? meta?.location ?? null;
    const tier = meta?.tier ?? tierOf(null, slug, title) ?? "other";
    const online = tier === "arena_championship" || /^mtg arena|^magic online/i.test(location ?? "");
    const [city, countryName] = location && !online ? [location.split(",")[0].trim(), location.includes(",") ? location.split(",").slice(1).join(",").trim() : location.trim()] : [null, null];
    const country = countryCode(countryName);
    if (countryName && !country) report.unknown_countries.push(countryName);
    const eKey = `magicgg:event:${slug}`;
    const old = eventByKey.get(eKey);
    const eventId = old?.id ?? keyId(eKey);
    const payouts: { from: number; to: number; usd: number }[] = [];
    for (const s of standings.filter((x) => x.prize != null)) {
      const lastBand = payouts.at(-1);
      if (lastBand && lastBand.usd === s.prize && lastBand.to === s.rank - 1) lastBand.to = s.rank; else payouts.push({ from: s.rank, to: s.rank, usd: s.prize! });
    }
    const { created_at: _c, updated_at: _u, ...oldRow } = old ?? {};
    const event = {
      ...oldRow, id: eventId, game_id: "mtg", slug: old?.slug ?? uniqueSlug(slugify(title), eSlugs), name: old?.name ?? title, tier, format,
      season: start?.slice(0, 4) ?? null, start_date: start, end_date: end, city: city === countryName ? null : city, country, venue: old?.venue ?? null,
      organiser: tier === "regional_championship" ? old?.organiser ?? null : "Wizards of the Coast",
      player_count: standings.length, prize_pool: payouts.length ? payouts.reduce((n, b) => n + b.usd * (b.to - b.from + 1), 0) : null,
      prize_payouts: payouts.length ? payouts : null, is_verified: old?.is_verified ?? false, body_md: old?.body_md ?? "", deleted_at: null,
      source_key: eKey, coverage_url: evUrl, is_online: online,
    };
    if (differs(event, old)) {
      eventRevs.push({ kind: "event", id: eventId, data: event, source: evUrl, summary: `${verb}: ${old ? "event update" : "event"} from magic.gg coverage` });
      evRep.writes.event = 1;
    }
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
        archRevs.push({ kind: "archetype", id, data: row, source: d.url, summary: `${verb}: archetype named in magic.gg coverage` });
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
      const sameGame = namesakes.filter((p) => db.mtgPlayerIds.has(p.id));
      if (!id && sameGame.length === 1) {
        // strong evidence: the only namesake already plays Magic on Endstep
        id = sameGame[0].id;
        newPlayers.set(pKey, id);
        report.review.push({ name, action: "linked", new_slug: null, namesakes: namesakes.map((p) => ({ id: p.id, slug: p.slug })), reason: "only namesake with Magic results", event: slug });
      }
      if (!id) {
        id = keyId(pKey);
        newPlayers.set(pKey, id);
        const pslug = uniqueSlug(slugify(name), pSlugs);
        if (namesakes.length) {
          report.possible_duplicates.push(`${name} -> ${namesakes.map((p) => p.slug).join(", ")}`);
          report.review.push({ name, action: "new", new_slug: pslug, namesakes: namesakes.map((p) => ({ id: p.id, slug: p.slug })),
            reason: sameGame.length > 1 ? "several namesakes with Magic results" : "namesake has no Magic results", event: slug });
        }
        const row = { id, slug: pslug, name, country: null, source_key: pKey, deleted_at: null };
        playerRevs.push({ kind: "player", id, data: row, source: standingsUrl,
          summary: namesakes.length ? `${verb}: new player from magic.gg standings, same name as ${namesakes.map((p) => p.slug).join(", ")} (kept separate)` : `${verb}: new player from magic.gg standings` });
        evRep.writes.players++;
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

    // someone in the round results but not the standings (dropped, or listed differently) gets a
    // player and a placement-less result; garbled names ("Se?k-un") are skipped and reported
    const offStandings = new Map<string, string>(); // player id -> name
    const resolve = (name: string) => {
      const id = lookup(name);
      if (id || /\?/.test(name)) return id;
      const nid = ensurePlayer(name);
      offStandings.set(nid, name);
      return nid;
    };
    const sides = matches.map((m) => [resolve(m.a), m.b ? resolve(m.b) : null] as const);
    // interim standings only cover the rounds up to theirs
    const scored = ev.standings?.final === false ? matches.filter((m) => m.round <= ev.standings!.round!) : matches;
    inferUnknown(scored, sides.slice(0, scored.length), new Map(standings.filter((x) => x.points != null).map((x) => [playerOf.get(norm(x.name))!, x.points!])));

    // decklist names are matched to players the same way
    const deckOf = new Map<string, Deck>(); // player id -> constructed deck
    for (const d of constructed) {
      const pid = lookup(flip(d.player)); // some decklists title decks "Last, First"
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
      const prev = db.matches.get(mKey);
      const { created_at: _mc, updated_at: _mu, ...prevRow } = prev ?? {};
      const row = { ...prevRow, id: prev?.id ?? keyId(mKey), event_id: eventId, stage: "swiss", round: m.round, table_no: prev?.table_no ?? null, player_a: a, player_b: b,
        archetype_a: archOf(a), archetype_b: archOf(b),
        winner: m.result === "a" || m.result === "bye" ? a : m.result === "b" ? b : null, result: m.result, score: m.score, vod_url: prev?.vod_url ?? null, source_key: mKey, deleted_at: null };
      if (differs(row, prev)) { matchRevs.push({ kind: "match", id: row.id, data: row, source: m.url, summary: `${verb}: round result from magic.gg coverage` }); evRep.writes.matches++; }
      if (!sample.match) sample.match = row;
    });
    evRep.match_players_unmapped = [...new Set(evRep.match_players_unmapped)];
    const rounds = ev.standings?.final === false ? ev.standings.round! : Math.max(0, ...matches.map((m) => m.round));

    // ---------- results ----------
    const standingSummary = ev.standings!.final ? `${verb}: standing from magic.gg coverage` : `${verb}: standing after round ${ev.standings!.round} from magic.gg coverage (event in progress)`;
    for (const d of constructed) for (const s of d.sections) for (const c of s.cards) if (!c.card_id) evRep.unmatched_cards[c.name] = (evRep.unmatched_cards[c.name] ?? 0) + 1;
    const pushResult = (row: Row, prev: Row | undefined, source: string, summary: string) => {
      if (differs(row, prev)) { resultRevs.push({ kind: "result", id: row.id, data: row, source, summary }); evRep.writes.results++; }
    };
    for (const s of standings) {
      const n = norm(s.name), pid = playerOf.get(n)!, d = deckOf.get(pid);
      const r = rec.get(pid);
      const fromPoints = s.points != null && rounds ? { w: Math.floor(s.points / 3), d: s.points % 3, l: rounds - Math.floor(s.points / 3) - (s.points % 3) } : null;
      // while the event runs, round results can be ahead of the standings: the standings' points win
      const record = ev.standings!.final ? r ?? fromPoints : fromPoints ?? r;
      const rKey = `magicgg:${slug}:standing:${n}`;
      const prev = db.results.get(rKey);
      const { created_at: _rc, updated_at: _ru, ...prevRow } = prev ?? {};
      const row = { ...prevRow, id: prev?.id ?? keyId(rKey), event_id: eventId, player_id: pid, archetype_id: archOf(pid),
        placement: s.rank, placement_label: null, wins: record?.w ?? null, losses: record?.l ?? null, draws: record?.d ?? null,
        prize_usd: s.prize, decklist_url: d?.url ?? null, deck: d ? d.sections : null, colors: d ? colorsOf(d) : null, source_key: rKey, deleted_at: null };
      pushResult(row, prev, standingsUrl, standingSummary);
      if (s.rank === 9) sample.result_9th = { ...row, deck: d ? "(decklist)" : null };
      if (s.rank === 1) sample.winner_result = { ...row, deck: d ? `${d.sections.map((x) => `${x.section}: ${x.cards.length} cards`).join(", ")}` : null };
    }
    for (const [pid, name] of offStandings) {
      const r = rec.get(pid), rKey = `magicgg:${slug}:standing:${norm(name)}`;
      const prev = db.results.get(rKey);
      const { created_at: _rc, updated_at: _ru, ...prevRow } = prev ?? {};
      const d = deckOf.get(pid);
      const row = { ...prevRow, id: prev?.id ?? keyId(rKey), event_id: eventId, player_id: pid, archetype_id: archOf(pid), placement: null, placement_label: null,
        wins: r?.w ?? null, losses: r?.l ?? null, draws: r?.d ?? null, prize_usd: null, decklist_url: d?.url ?? null, deck: d?.sections ?? null, colors: d ? colorsOf(d) : null,
        source_key: rKey, deleted_at: null };
      pushResult(row, prev, matches[0].url, `${verb}: played rounds but not in magic.gg standings`);
    }
    evRep.not_in_standings = [...offStandings.values()];
    evRep.unknown_results = matches.filter((m) => m.result == null).length;
    evRep.inferred_results = matches.filter((m) => m.inferred).length;
    // Swiss points rebuilt from the round results should equal the final standings' points
    evRep.points_mismatch = ev.standings!.final ? standings.filter((x) => { const r = rec.get(playerOf.get(norm(x.name))!); return x.points != null && r && r.w * 3 + r.d !== x.points; }).map((x) => x.name) : [];
    evRep.unknown_result_examples = matches.filter((m) => m.result == null).slice(0, 4).map((m) => `R${m.round}: ${m.a} vs ${m.b}`);
    evRep.unmatched_cards = Object.keys(evRep.unmatched_cards).length ? evRep.unmatched_cards : 0;
  }

  // an archetype's colours: what most of its decks are (Izzet Affinity with a black splash is still Izzet)
  for (const [id, row] of newArchRows) { const cs = archDeckColors.get(id); if (cs?.length) row.attributes = { ...row.attributes, colors: commonColors(cs) }; }

  return { archetypes: archRevs, events: eventRevs, players: playerRevs, results: resultRevs, matches: matchRevs, report, sample };
}
