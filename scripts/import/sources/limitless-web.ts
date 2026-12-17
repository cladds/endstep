// Paper tournaments from Limitless's public site (limitlesstcg.com for Pokémon, and the same layout on
// its other game sites). robots.txt allows crawling; we send an honest user agent, wait 4s between
// pages and cache every page in .scrape/limitless-web/<host>/ so reruns cost nothing.
//
//   node --experimental-strip-types scripts/import/sources/limitless-web.ts crawl [host] [--limit N]
//   -> .scrape/limitless-web/<host>/tournaments.json  [{ id, date, country, name, format, players, standings: [...] }]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const UA = "endstep-wiki/1.0 (+https://endstep.wiki)";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const decode = (s: string) => s.replace(/&#0?39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
const attr = (tag: string, k: string) => { const m = tag.match(new RegExp(`data-${k}="([^"]*)"`)); return m ? decode(m[1]) : null; };

let last = 0;
async function page(host: string, path: string, dir: string) {
  const file = `${dir}/${path.replace(/[^a-z0-9]+/gi, "_")}.html`;
  if (existsSync(file)) return readFileSync(file, "utf8");
  const wait = last + 4000 - Date.now();
  if (wait > 0) await sleep(wait);
  last = Date.now();
  const r = await fetch(`https://${host}${path}`, { headers: { "user-agent": UA } });
  if (r.status === 429 || r.status === 503) { await sleep(300000); return page(host, path, dir); }
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  const html = await r.text();
  writeFileSync(file, html);
  return html;
}

export type WebStanding = { rank: number; name: string; playerId: string | null; country: string | null; deck: string | null; deckId: string | null; listId: string | null; icons: string[] };
export type WebTournament = { id: string; date: string; country: string | null; name: string; format: string | null; players: number | null; standings: WebStanding[] };

export function parseList(html: string) {
  return [...html.matchAll(/<tr data-date="[^>]*>[\s\S]*?href="\/tournaments\/(\d+)"/g)].map((m) => ({
    id: m[1], date: attr(m[0], "date")!, country: attr(m[0], "country"), name: attr(m[0], "name")!,
    format: attr(m[0], "format"), players: Number(attr(m[0], "players")) || null,
  }));
}

/** /tournaments/upcoming: same row attributes, plus an official info link in the last cell */
export function parseUpcoming(html: string) {
  return [...html.matchAll(/<tr data-date="[\s\S]*?<\/tr>/g)].map((m) => ({
    id: m[0].match(/href="\/tournaments\/(\d+)"/)?.[1] ?? null, date: attr(m[0], "date")!, country: attr(m[0], "country"),
    name: attr(m[0], "name")!, format: attr(m[0], "format"),
    info: m[0].match(/<a href="(https?:\/\/[^"]+)"/)?.[1] ?? null,
  })).filter((t) => t.id);
}

export function parseStandings(html: string): WebStanding[] {
  const table = html.slice(html.indexOf('<table class="data-table'), html.indexOf("</table>", html.indexOf('<table class="data-table')));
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

async function main() {
  const [cmd, hostArg, ...rest] = process.argv.slice(2);
  const host = hostArg && !hostArg.startsWith("--") ? hostArg : "limitlesstcg.com";
  const limit = rest.includes("--limit") ? Number(rest[rest.indexOf("--limit") + 1]) : Infinity;
  const dir = `.scrape/limitless-web/${host}`;
  mkdirSync(dir, { recursive: true });
  if (cmd === "upcoming") {
    // always fresh: drop the cached copy first
    const file = `${dir}/_tournaments_upcoming.html`;
    if (existsSync(file)) writeFileSync(file, "");
    const html = await (await fetch(`https://${host}/tournaments/upcoming`, { headers: { "user-agent": UA } })).text();
    const list = parseUpcoming(html);
    writeFileSync(`${dir}/upcoming.json`, JSON.stringify(list, null, 2));
    console.log(`${list.length} upcoming tournaments -> ${dir}/upcoming.json`);
    return;
  }
  if (cmd !== "crawl") { console.log("usage: limitless-web.ts crawl|upcoming [host] [--limit N]"); return; }
  const list = parseList(await page(host, "/tournaments?show=all", dir)).slice(0, limit);
  console.log(`${list.length} tournaments on ${host}`);
  const out: WebTournament[] = [];
  for (const [i, t] of list.entries()) {
    try {
      out.push({ ...t, standings: parseStandings(await page(host, `/tournaments/${t.id}`, dir)) });
    } catch (e) { console.log("skip", t.id, (e as Error).message); }
    if (i % 25 === 0) { console.log(`${i + 1}/${list.length} ${t.date} ${t.name}`); writeFileSync(`${dir}/tournaments.json`, JSON.stringify(out)); }
  }
  writeFileSync(`${dir}/tournaments.json`, JSON.stringify(out));
  console.log(`done: ${out.length} tournaments, ${out.reduce((a, t) => a + t.standings.length, 0)} standings`);
}
if (process.argv[1]?.endsWith("limitless-web.ts")) main().catch((e) => { console.error(e); process.exit(1); });
