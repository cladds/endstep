// Limitless (limitlesstcg.com and its sister sites): HTML parsers and per-site rules, shared by the
// local crawl scripts and the scheduled sync-limitless function. Pure functions, no I/O.

export const LIMITLESS_UA = "endstep-wiki/1.0 (+https://endstep.wiki)";

const decode = (s: string) => s.replace(/&#0?39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
const attr = (tag: string, k: string) => { const m = tag.match(new RegExp(`data-${k}="([^"]*)"`)); return m ? decode(m[1]) : null; };

export type WebStanding = { rank: number; name: string; playerId: string | null; country: string | null; deck: string | null; deckId: string | null; listId: string | null; icons: string[] };
export type WebListing = { id: string; date: string; country: string | null; name: string; format: string | null; players: number | null };
export type WebTournament = WebListing & { standings: WebStanding[] };
export type WebUpcoming = { id: string; date: string; country: string | null; name: string; format: string | null; info: string | null };

/** /tournaments and /tournaments?show=all: completed events */
export function parseList(html: string): WebListing[] {
  return [...html.matchAll(/<tr data-date="[^>]*>[\s\S]*?href="\/tournaments\/(\d+)"/g)].map((m) => ({
    id: m[1], date: attr(m[0], "date")!, country: attr(m[0], "country"), name: attr(m[0], "name")!,
    format: attr(m[0], "format"), players: Number(attr(m[0], "players")) || null,
  }));
}

/** /tournaments/upcoming: same row attributes, plus an official info link in the last cell */
export function parseUpcoming(html: string): WebUpcoming[] {
  return [...html.matchAll(/<tr data-date="[\s\S]*?<\/tr>/g)].map((m) => ({
    id: m[0].match(/href="\/tournaments\/(\d+)"/)?.[1] ?? "", date: attr(m[0], "date")!, country: attr(m[0], "country"),
    name: attr(m[0], "name")!, format: attr(m[0], "format"),
    info: m[0].match(/<a href="(https?:\/\/[^"]+)"/)?.[1] ?? null,
  })).filter((t) => t.id);
}

/** /tournaments/<id>: the standings table */
export function parseStandings(html: string): WebStanding[] {
  const start = html.indexOf('<table class="data-table');
  if (start < 0) return [];
  const table = html.slice(start, html.indexOf("</table>", start));
  return [...table.matchAll(/<tr data-rank="[\s\S]*?<\/tr>/g)].map((m) => {
    const row = m[0];
    return {
      rank: Number(attr(row, "rank")), name: attr(row, "name")!, country: attr(row, "country") || null, deck: attr(row, "deck") || null,
      playerId: row.match(/href="\/players\/(\d+)"/)?.[1] ?? null,
      deckId: row.match(/href="\/decks\/(\d+)/)?.[1] ?? null,
      listId: row.match(/href="\/decks\/list\/(\d+)"/)?.[1] ?? null,
      icons: [...row.matchAll(/<img class="pokemon"[^>]*alt="([^"]+)"/g)].map((x) => x[1]),
    };
  });
}

export type LimitlessSite = { game: string; tier: (name: string) => string; format: (f: string | null) => string };
export const LIMITLESS_SITES: Record<string, LimitlessSite> = {
  "limitlesstcg.com": {
    game: "ptcg",
    tier: (n) =>
      /world championship/i.test(n) ? "world_championship" :
      /players cup|online|limitless/i.test(n) ? "online" :
      /international|^(NA|EU|LA|OC|MS)IC\b/i.test(n) ? "international" :
      /championships? \d{4}|nationals/i.test(n) ? "national" :
      /regional|^champions league|^cl .*(open league)?$/i.test(n) && !/ extra$/i.test(n) ? "regional" :
      /special|^cl .*extra$|open|cup|spe$/i.test(n) ? "special_event" :
      /league cup/i.test(n) ? "league_cup" : "other",
    // Limitless marks Japanese events "standard-jp" / "expanded-jp"
    format: (f) => (f?.startsWith("standard") ? "standard" : f?.startsWith("expanded") ? "expanded" : f === "glc" ? "glc" : "other"),
  },
};

export const country2 = (c: string | null | undefined) => (c && /^[A-Z]{2}$/.test(c) ? c : null);

/** City from a Limitless event name: "Regional Sydney" -> "Sydney", "NAIC 2027, Chicago" -> "Chicago",
 *  "Champions League Aichi" -> "Aichi", "Regional San Diego, CA" -> "San Diego, CA". */
export function cityFromName(name: string) {
  const s = name
    .replace(/\b(19|20)\d{2}(\s*[–-]\s*\d{2})?\b/g, "")
    .replace(/^\s*(regional( championships?)?|international( championships?)?|special event|world championships?|champions league|(na|eu|la|oc|ms)ic|latin america international|north america international|europe international|oceania international)\s*,?\s*/i, "")
    .replace(/\s*(championships?|regional|open|cup|special event|expanded|extra|standard)\s*$/i, "")
    .replace(/^[\s,]+|[\s,]+$/g, "").replace(/\s{2,}/g, " ");
  return s || null;
}

/** Event name with the year ("Regional Sydney" -> "Regional Sydney 2027") and the city part. */
export function eventNaming(name: string, date: string) {
  const year = date.slice(0, 4);
  return { year, name: name.includes(year) ? name : `${name} ${year}`, city: cityFromName(name) };
}
