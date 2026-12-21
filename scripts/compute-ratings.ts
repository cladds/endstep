// Endstep rating: Glicko-2 over round-by-round matches, one rating period per event in date order.
//
//   node --experimental-strip-types scripts/compute-ratings.ts [game=fab] [out-dir]
//
// Reads matches and events with the public key, writes SQL for player_ratings and rating_history
// (service role, see supabase/migrations/20261221120000_player_ratings.sql) and prints the top 25.
// Writes nothing to the database itself.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fresh, idle, rate, type Game, type Rating } from "../lib/glicko2.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only
const TAU = 0.5;
// leaderboard bar, mirrored in components/RatingsBoard.tsx and RatingBadge.tsx
import { MIN_MATCHES, MAX_RD } from "../lib/ratings-bar.ts";
import { cutoffDate } from "../lib/ratings-trend.ts";

const game = process.argv[2] ?? "fab";
const out = process.argv[3] ?? "/Users/spencerfagan/.claude/jobs/7118a75c/tmp/ratings";
if (!/^[a-z0-9_]+$/.test(game)) throw new Error(`bad game id: ${game}`);

type M = { event_id: string; player_a: string; player_b: string | null; result: string | null; events: { start_date: string | null } };
type Ev = { id: string; start_date: string | null };

async function page<T>(path: string, from: number, size: number): Promise<{ rows: T[]; total: number }> {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`${SUPABASE}/rest/v1/${path}`, { headers: { apikey: ANON, Range: `${from}-${from + size - 1}`, Prefer: "count=exact" } });
    if (r.ok) {
      const total = Number(r.headers.get("content-range")?.split("/")[1] ?? 0);
      return { rows: (await r.json()) as T[], total };
    }
    if (attempt >= 3) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    await new Promise((res) => setTimeout(res, 1000 * (attempt + 1)));
  }
}

/** Every row of a query, pages fetched a few at a time. */
async function all<T>(path: string): Promise<T[]> {
  const size = 1000;
  const first = await page<T>(path, 0, size);
  const rows = [...first.rows];
  const offsets: number[] = [];
  for (let o = size; o < first.total; o += size) offsets.push(o);
  for (let i = 0; i < offsets.length; i += 8) {
    const got = await Promise.all(offsets.slice(i, i + 8).map((o) => page<T>(path, o, size)));
    for (const g of got) rows.push(...g.rows);
  }
  if (rows.length !== first.total) console.warn(`warning: ${path.split("?")[0]} expected ${first.total}, got ${rows.length}`);
  return rows;
}

const t0 = Date.now();
const matches = await all<M>(
  `matches?select=event_id,player_a,player_b,result,events!inner(start_date,is_online)` +
  `&events.game_id=eq.${game}&events.is_online=is.false&events.deleted_at=is.null&deleted_at=is.null&order=id`);
console.log(`${matches.length.toLocaleString()} matches fetched in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

// group into events, oldest first; byes and broken rows left out
const byEvent = new Map<string, { ev: Ev; ms: M[] }>();
let byes = 0, draws = 0, undated = 0, broken = 0;
for (const m of matches) {
  if (!m.player_b || m.result === "bye") { byes++; continue; }
  if (m.player_a === m.player_b || !["a", "b", "draw"].includes(m.result ?? "")) { broken++; continue; }
  if (!m.events.start_date) { undated++; continue; }
  if (m.result === "draw") draws++;
  const e = byEvent.get(m.event_id) ?? { ev: { id: m.event_id, start_date: m.events.start_date }, ms: [] };
  e.ms.push(m);
  byEvent.set(m.event_id, e);
}
const periods = [...byEvent.values()].sort((a, b) => a.ev.start_date!.localeCompare(b.ev.start_date!) || a.ev.id.localeCompare(b.ev.id));

type P = Rating & { last: number; matches: number; lastEvent: string; lastPlayed: string; peak: number | null; peakOn: string | null };
const players = new Map<string, P>();
const history: { player: string; event: string; rating: number; rd: number; on: string }[] = [];
let predicted = 0, decided = 0, logLoss = 0;

// leaderboard as it stood 30 days ago (rank_30d_ago, see migration 20261223160000): state after the
// last event on or before the cutoff, with RD grown up to that period
const cutoff = cutoffDate();
let snapshot: { at: number; players: Map<string, P> } | null = null;

/** Rating going into period k, with RD grown for every period sat out. */
const current = (id: string, k: number): P => {
  const p = players.get(id);
  if (!p) return { ...fresh(), last: k - 1, matches: 0, lastEvent: "", lastPlayed: "", peak: null, peakOn: null };
  return { ...p, ...idle(p, k - p.last - 1) };
};

periods.forEach(({ ev, ms }, k) => {
  if (!snapshot && ev.start_date! > cutoff) snapshot = { at: k - 1, players: new Map(players) };
  const ids = new Set(ms.flatMap((m) => [m.player_a, m.player_b!]));
  const pre = new Map([...ids].map((id) => [id, current(id, k)]));
  const games = new Map<string, Game[]>();
  const push = (id: string, opp: string, score: number) => {
    const list = games.get(id) ?? [];
    list.push({ opp: pre.get(opp)!, score });
    games.set(id, list);
  };
  for (const m of ms) {
    const s = m.result === "a" ? 1 : m.result === "b" ? 0 : 0.5;
    push(m.player_a, m.player_b!, s);
    push(m.player_b!, m.player_a, 1 - s);
    // out-of-sample check: did the higher pre-event rating win?
    const a = pre.get(m.player_a)!, b = pre.get(m.player_b!)!;
    if (s !== 0.5 && a.matches >= MIN_MATCHES && b.matches >= MIN_MATCHES) {
      const pa = 1 / (1 + 10 ** ((b.rating - a.rating) / 400));
      decided++;
      if ((pa > 0.5) === (s === 1)) predicted++;
      logLoss -= Math.log(s === 1 ? pa : 1 - pa);
    }
  }
  for (const id of ids) {
    const p = pre.get(id)!, gs = games.get(id)!;
    const r = rate(p, gs, TAU);
    const n = p.matches + gs.length;
    const listed = n >= MIN_MATCHES && r.rd <= MAX_RD;
    const peakUp = listed && (p.peak == null || r.rating > p.peak);
    players.set(id, { ...r, last: k, matches: n, lastEvent: ev.id, lastPlayed: ev.start_date!,
      peak: peakUp ? r.rating : p.peak, peakOn: peakUp ? ev.start_date : p.peakOn });
    history.push({ player: id, event: ev.id, rating: r.rating, rd: r.rd, on: ev.start_date! });
  }
});

// bring everyone's RD up to the latest period
const K = periods.length;
const final = [...players.entries()].map(([id, p]) => ({ id, ...p, ...idle(p, K - 1 - p.last) }));
const board = final.filter((p) => p.matches >= MIN_MATCHES && p.rd <= MAX_RD).sort((a, b) => b.rating - a.rating);
const snap = (snapshot ?? { at: K - 1, players }) as { at: number; players: Map<string, P> };
const rankThen = new Map(
  [...snap.players.entries()].map(([id, p]) => ({ id, ...p, ...idle(p, Math.max(0, snap.at - p.last)) }))
    .filter((p) => p.matches >= MIN_MATCHES && p.rd <= MAX_RD)
    .sort((a, b) => b.rating - a.rating)
    .map((p, i) => [p.id, i + 1] as const));

// SQL
mkdirSync(out, { recursive: true });
const q = (s: string | null) => (s == null ? "null" : `'${s.replace(/'/g, "''")}'`);
const n2 = (x: number | null) => (x == null ? "null" : x.toFixed(2));
const head = `select set_config('request.jwt.claims', '{"role": "service_role"}', true);\n`;
const CHUNK = 1000;
const stamp = new Date().toISOString();

const ratingRows = final.map((p) =>
  `(${q(game)}, ${q(p.id)}, ${n2(p.rating)}, ${n2(p.rd)}, ${p.vol.toFixed(6)}, ${p.matches}, ${q(p.lastEvent)}, ${q(p.lastPlayed)}, ${n2(p.peak)}, ${q(p.peakOn)}, ${rankThen.get(p.id) ?? "null"}, ${q(stamp)})`);
const ratingSql: string[] = [];
for (let i = 0; i < ratingRows.length; i += CHUNK) ratingSql.push(
  `insert into player_ratings (game_id, player_id, rating, rd, volatility, matches, last_event_id, last_played, peak_rating, peak_on, rank_30d_ago, updated_at) values\n` +
  ratingRows.slice(i, i + CHUNK).join(",\n") +
  `\non conflict (game_id, player_id) do update set rating = excluded.rating, rd = excluded.rd, volatility = excluded.volatility, matches = excluded.matches,` +
  ` last_event_id = excluded.last_event_id, last_played = excluded.last_played, peak_rating = excluded.peak_rating, peak_on = excluded.peak_on, rank_30d_ago = excluded.rank_30d_ago, updated_at = excluded.updated_at;`);
writeFileSync(join(out, `01-player_ratings-${game}.sql`),
  `begin;\n${head}${ratingSql.join("\n")}\n-- players no longer rated (merged or deleted matches)\ndelete from player_ratings where game_id = ${q(game)} and updated_at < ${q(stamp)};\ncommit;\n`);

// history split into files small enough to paste into the SQL editor
const HIST_FILE = 10000;
const histFiles: string[] = [];
for (let f = 0; f * HIST_FILE < history.length; f++) {
  const rows = history.slice(f * HIST_FILE, (f + 1) * HIST_FILE)
    .map((h) => `(${q(game)}, ${q(h.player)}, ${q(h.event)}, ${n2(h.rating)}, ${n2(h.rd)}, ${q(h.on)})`);
  const stmts: string[] = [];
  for (let i = 0; i < rows.length; i += CHUNK) stmts.push(
    `insert into rating_history (game_id, player_id, event_id, rating, rd, played_on) values\n${rows.slice(i, i + CHUNK).join(",\n")}\n` +
    `on conflict (game_id, player_id, event_id) do update set rating = excluded.rating, rd = excluded.rd, played_on = excluded.played_on;`);
  const name = `02-rating_history-${game}-${String(f + 1).padStart(2, "0")}.sql`;
  writeFileSync(join(out, name), `begin;\n${head}${f === 0 ? `delete from rating_history where game_id = ${q(game)};\n` : ""}${stmts.join("\n")}\ncommit;\n`);
  histFiles.push(name);
}

// report
const top = board.slice(0, 25);
const who = new Map<string, { name: string; country: string | null }>();
if (top.length) {
  const r = await fetch(`${SUPABASE}/rest/v1/players?select=id,name,country&id=in.(${top.map((p) => p.id).join(",")})`, { headers: { apikey: ANON } });
  for (const p of (await r.json()) as { id: string; name: string; country: string | null }[]) who.set(p.id, p);
}
console.log(`\nTop 25 ${game} (matches >= ${MIN_MATCHES}, RD <= ${MAX_RD})`);
console.log(" #  Player                         Ctry  Rating    RD  Matches  Peak     Last");
top.forEach((p, i) => {
  const w = who.get(p.id);
  console.log(`${String(i + 1).padStart(2)}  ${(w?.name ?? p.id).slice(0, 30).padEnd(30)} ${(w?.country ?? "").padEnd(4)} ${p.rating.toFixed(0).padStart(6)} ${p.rd.toFixed(0).padStart(5)} ${String(p.matches).padStart(8)}  ${(p.peak ?? 0).toFixed(0).padStart(4)}  ${p.lastPlayed}`);
});

const stats = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), mean = s.reduce((a, b) => a + b, 0) / (s.length || 1);
  const sd = Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / (s.length || 1));
  return { mean: mean.toFixed(0), sd: sd.toFixed(0), min: s[0]?.toFixed(0), median: s[s.length >> 1]?.toFixed(0), max: s.at(-1)?.toFixed(0) };
};
const rated = final.length, enough = final.filter((p) => p.matches >= MIN_MATCHES).length;
console.log(`\nSanity`);
console.log(`  listed ${cutoff} (rank_30d_ago) ${rankThen.size.toLocaleString()}  moved ${board.filter((p, i) => rankThen.get(p.id) !== i + 1).length.toLocaleString()} of the board`);
console.log(`  rating periods (events)     ${K}  (${periods[0]?.ev.start_date} to ${periods.at(-1)?.ev.start_date})`);
console.log(`  matches rated               ${(matches.length - byes - undated - broken).toLocaleString()}  draws ${draws}, byes skipped ${byes}, undated ${undated}, broken ${broken}`);
console.log(`  players rated               ${rated.toLocaleString()}  with ${MIN_MATCHES}+ matches ${enough.toLocaleString()}  listed ${board.length.toLocaleString()}`);
console.log(`  listed rating               ${JSON.stringify(stats(board.map((p) => p.rating)))}`);
console.log(`  listed RD                   ${JSON.stringify(stats(board.map((p) => p.rd)))}`);
console.log(`  RD of ${MIN_MATCHES}+ match players     ${JSON.stringify(stats(final.filter((p) => p.matches >= MIN_MATCHES).map((p) => p.rd)))}`);
console.log(`  higher rated won            ${decided ? ((100 * predicted) / decided).toFixed(1) : "-"}% of ${decided.toLocaleString()} decided matches between ${MIN_MATCHES}+ match players (pre-event ratings), log loss ${decided ? (logLoss / decided).toFixed(3) : "-"}`);
console.log(`\nSQL in ${out}: 01-player_ratings-${game}.sql (${ratingRows.length} rows), ${histFiles.length} history files (${history.length} rows)`);
