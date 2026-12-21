// Limitless (play.limitlesstcg.com) tournament API: tournaments run on the Limitless platform.
// No key needed; limit is 50 requests per 5 minutes, so we wait 6.5s between calls and obey
// the ratelimit header. Raw responses are cached in .scrape/limitless/ so reruns cost nothing.
// Optional LIMITLESS_API_KEY (sent as X-Access-Key, never logged): the gap then follows the
// ratelimit-policy header (window / quota) instead of the anonymous 6.5s.
//
//   node --experimental-strip-types scripts/import/sources/limitless.ts list [--min-players 64] [--pages 4]
//   node --experimental-strip-types scripts/import/sources/limitless.ts fetch <tournament-id>...
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { LIMITLESS_UA } from "../../../lib/import/limitless.ts";

const BASE = "https://play.limitlesstcg.com/api";
const CACHE = ".scrape/limitless";
const KEY = process.env.LIMITLESS_API_KEY || "";
mkdirSync(CACHE, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let last = 0, gap = 6500;
export const stats = { requests: 0, cached: 0 };
export async function get<T>(path: string, cacheAs?: string): Promise<T> {
  const file = cacheAs ? `${CACHE}/${cacheAs}.json` : null;
  if (file && existsSync(file)) { stats.cached++; return JSON.parse(readFileSync(file, "utf8")); }
  const wait = last + gap - Date.now();
  if (wait > 0) await sleep(wait);
  last = Date.now();
  stats.requests++;
  const r = await fetch(`${BASE}${path}`, { headers: { "user-agent": LIMITLESS_UA, ...(KEY ? { "x-access-key": KEY } : {}) } });
  const remaining = Number(r.headers.get("ratelimit")?.match(/r=(\d+)/)?.[1] ?? 99);
  // "50-in-5min"; q=50; w=300 -> one call per w/q seconds, plus 8% slack
  const q = Number(r.headers.get("ratelimit-policy")?.match(/q=(\d+)/)?.[1]), w = Number(r.headers.get("ratelimit-policy")?.match(/w=(\d+)/)?.[1]);
  if (KEY && q && w) gap = Math.ceil((w / q) * 1080);
  if (r.status === 429 || remaining < 2) await sleep(Number(r.headers.get("ratelimit")?.match(/t=(\d+)/)?.[1] ?? 300) * 1000 + 1000);
  if (r.status === 429) return get<T>(path, cacheAs);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  const data = (await r.json()) as T;
  if (file) writeFileSync(file, JSON.stringify(data));
  return data;
}

export type LTournament = { id: string; game: string; format: string; name: string; date: string; players: number; organizerId: number };
export type LStanding = {
  player: string; name: string; country: string | null; placing: number | null;
  record: { wins: number; losses: number; ties: number };
  decklist?: Record<string, { count: number; name: string; set?: string; number?: string }[]>;
  deck?: { id: string; name: string; icons: string[] };
  drop: number | null;
};
export type LPairing = { round: number; phase: number; table?: number; match?: string; player1: string; player2?: string; winner: string | number };

export async function tournament(id: string) {
  const details = await get<Record<string, any>>(`/tournaments/${id}/details`, `${id}-details`);
  const standings = await get<LStanding[]>(`/tournaments/${id}/standings`, `${id}-standings`);
  const pairings = await get<LPairing[]>(`/tournaments/${id}/pairings`, `${id}-pairings`);
  return { details, standings, pairings };
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const opt = (k: string, d: number) => { const i = rest.indexOf(k); return i >= 0 ? Number(rest[i + 1]) : d; };
  if (cmd === "list") {
    const out: LTournament[] = [];
    for (let page = 1; page <= opt("--pages", 4); page++) out.push(...await get<LTournament[]>(`/tournaments?game=PTCG&limit=50&page=${page}`));
    const big = out.filter((t) => t.players >= opt("--min-players", 64));
    writeFileSync(`${CACHE}/list.json`, JSON.stringify(big, null, 2));
    console.log(`${out.length} tournaments, ${big.length} with ${opt("--min-players", 64)}+ players -> ${CACHE}/list.json`);
  } else if (cmd === "fetch") {
    for (const id of rest) {
      const t = await tournament(id);
      console.log(id, t.details.name, `online=${t.details.isOnline}`, `${t.standings.length} standings, ${t.pairings.length} pairings`);
    }
  } else console.log("usage: limitless.ts list | fetch <id>...");
}
if (process.argv[1]?.endsWith("limitless.ts")) main().catch((e) => { console.error(e); process.exit(1); });
