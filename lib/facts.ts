// "Did you know" facts worked out from Endstep's own data. Every fact links to the page that proves it.
// Generators return nothing when the data is too thin for the fact to be worth saying (thresholds below).
// Pure data in, facts out: no Next.js imports, so scripts/facts-check.ts can run it against live data.
import type { SupabaseClient } from "@supabase/supabase-js";
import { gameConfig, cap } from "@/lib/games";
import { prizeFor } from "@/lib/prize";
import { countryName, money } from "@/lib/country";
import { MIN_MATCHES, MAX_RD } from "@/lib/ratings-bar";
import { countAbove, hasFullStandings, ratingsGoingIn } from "@/lib/facts-util";

export type FactScope = "game" | "player" | "hero" | "event";
export type Fact = {
  /** stable id within its scope, used for share image URLs */
  key: string;
  /** the generator that made it */
  kind: string;
  scope: FactScope;
  category: string;
  text: string;
  href: string;
  /** 1 to 5, higher is picked more often */
  weight: number;
};

type Db = SupabaseClient;
type Ev = { id: string; slug: string; name: string; tier: string; start_date: string; player_count: number | null; country: string | null; prize_payouts: unknown };
type Res = { id?: string; player_id: string; event_id: string; archetype_id: string | null; placement: number | null; wins: number | null; losses: number | null; draws: number | null; prize_usd: number | null };
type Arch = { id: string; slug: string; name: string };
type Person = { id: string; slug: string; name: string; country: string | null };

// ---------- wording ----------

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthYear = (d: string) => `${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const longDate = (d: string) => `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const num = (n: number) => n.toLocaleString("en-US");
const pct = (a: number, b: number) => Math.round((100 * a) / b);
const and = (xs: string[]) => (xs.length <= 1 ? xs[0] ?? "" : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const record = (w: number, l: number, d?: number | null) => (d ? `${w}-${l}-${d}` : `${w}-${l}`);
const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10 < 4 ? n % 10 : 0]}`;

// singular and plural for a tier, read naturally in a sentence
const TIER_WORDS: Record<string, [string, string]> = {
  world_championship: ["World Championship", "World Championships"],
  pro_tour: ["Pro Tour", "Pro Tours"],
  calling: ["Calling", "Callings"],
  battle_hardened: ["Battle Hardened", "Battle Hardened events"],
  nationals: ["National Championship", "National Championships"],
  national: ["National Championship", "National Championships"],
  showdown: ["Showdown", "Showdowns"],
  international: ["International Championship", "International Championships"],
  regional: ["Regional", "Regionals"],
  special_event: ["Special Event", "Special Events"],
};
const tierWord = (t: string, many = false) => (TIER_WORDS[t] ?? [t.replace(/_/g, " "), `${t.replace(/_/g, " ")} events`])[many ? 1 : 0];
const article = (w: string) => (/^[aeiou]/i.test(w) ? "an" : "a");

// tiers that get their own facts, biggest regular series first
const FEATURE_TIERS: Record<string, string[]> = {
  fab: ["calling", "pro_tour", "battle_hardened"],
  ptcg: ["regional", "international"],
};
const featureTiers = (game: string) => FEATURE_TIERS[game] ?? gameConfig(game).top.tiers;

// side events ("Calling Lille (Blitz)") are not the event itself
const isSide = (name: string) => /\(/.test(name);
// some Road to Nationals events sit in the nationals tier; they are not majors
const isMajor = (tiers: Iterable<string>, e: { tier: string; name: string }) => [...tiers].includes(e.tier) && !/road to nationals/i.test(e.name);
const poss = (name: string) => (/s$/i.test(name) ? `${name}'` : `${name}'s`);
const THE = new Set(["US", "GB", "NL", "PH", "AE", "DO", "BS", "CZ"]);
/** "the United States", "Japan" */
const country = (code: string, start = false) => (THE.has(code.toUpperCase()) ? `${start ? "The" : "the"} ${countryName(code)}` : countryName(code));
const today = () => new Date().toISOString().slice(0, 10);

// ---------- data access ----------

// one page, retried: big joined reads now and then hit the statement timeout
async function range(make: () => any, from: number) {
  for (let i = 0; ; i++) {
    const r = await make().range(from, from + 999);
    if (!r.error) return r;
    if (i >= 2) throw new Error(r.error.message);
    await new Promise((ok) => setTimeout(ok, 500 * (i + 1)));
  }
}

async function all<T>(make: () => any): Promise<T[]> {
  // pages of 1000 in waves of 4, no row counts: counting a joined 30k-row query on every page timed out
  const out: T[] = [];
  for (let from = 0; ; from += 4000) {
    const pages = await Promise.all([0, 1, 2, 3].map((i) => range(make, from + i * 1000)));
    for (const r of pages) out.push(...((r.data ?? []) as T[]));
    if (pages.some((r) => (r.data ?? []).length < 1000)) return out;
  }
}

/** Reads every row of a query. With a key column it pages by that key (key > last), else by offset. */
export type Reader = <T>(make: () => any, key?: string) => Promise<T[]>;
const fastRead: Reader = <T>(make: () => any, key?: string) => all<T>(() => (key ? make().order(key) : make()));
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** One page of 1000 at a time with a pause between pages, never a row count: for jobs on the small database. */
export function gentleReader(pauseMs = 150): Reader {
  return async <T>(make: () => any, key?: string): Promise<T[]> => {
    const out: T[] = [];
    let last: unknown = null;
    for (let from = 0; ; from += 1000) {
      const r = key
        ? await range(() => { const q = make().order(key); return last == null ? q : q.gt(key, last); }, 0)
        : await range(make, from);
      const rows = (r.data ?? []) as T[];
      out.push(...rows);
      if (rows.length < 1000) return out;
      if (key) last = (rows[rows.length - 1] as Record<string, unknown>)[key];
      await sleep(pauseMs);
    }
  };
}

/** Every player (id, slug, name, country), for jobs that build facts for a whole game. */
export async function loadPeople(db: Db, read: Reader = fastRead): Promise<Map<string, Person>> {
  const rows = await read<Person>(() => db.from("players").select("id, slug, name, country"), "id");
  return new Map(rows.map((p) => [p.id, p]));
}

async function people(db: Db, ids: string[]): Promise<Map<string, Person>> {
  const out = new Map<string, Person>();
  const u = [...new Set(ids)];
  for (let i = 0; i < u.length; i += 150) {
    const { data, error } = await db.from("players").select("id, slug, name, country").in("id", u.slice(i, i + 150));
    if (error) throw new Error(error.message);
    for (const p of (data ?? []) as Person[]) out.set(p.id, p);
  }
  return out;
}

/** Drop second imports of one event: same tier and name, starting within a week. Keeps the larger copy. */
function dedupe<T extends { tier: string; name: string; start_date: string }>(evs: T[], size: (e: T) => number = () => 0): T[] {
  const kept = new Map<string, T[]>();
  for (const e of [...evs].sort((a, b) => size(b) - size(a))) {
    const k = `${e.tier}|${e.name.toLowerCase()}`, list = kept.get(k) ?? [];
    if (!list.some((x) => Math.abs(days(x.start_date, e.start_date)) <= 7)) kept.set(k, [...list, e]);
  }
  return [...kept.values()].flat();
}

type Tally<K> = Map<K, number>;
const bump = <K>(m: Tally<K>, k: K, by = 1) => m.set(k, (m.get(k) ?? 0) + by);
/** Highest count and everyone on it. */
function leaders<K>(m: Tally<K>): { ids: K[]; n: number } | null {
  let n = 0;
  for (const v of m.values()) n = Math.max(n, v);
  if (!n) return null;
  return { ids: [...m.entries()].filter(([, v]) => v === n).map(([k]) => k), n };
}

// ---------- game scope ----------

type Draft = { key: string; kind: string; category: string; weight: number; need?: string[]; build: (p: Map<string, Person>) => { text: string; href: string } | null };

type Match = { id: string; event_id: string; stage: string; round: number | null; player_a: string; player_b: string | null; archetype_a: string | null; archetype_b: string | null; winner: string | null; result: string | null };
type Rating = { game_id: string; player_id: string; rating: number; rd: number; matches: number; peak_rating: number | null; peak_on: string | null };
type RatingRow = { player_id: string; event_id: string; rating: number; rd: number; played_on: string };

/** Everything per-subject facts need, loaded once per game (loadGame with full) and indexed in memory. */
type Full = {
  people: Map<string, Person>;
  ratings: Map<string, Rating>;
  /** established ratings (on the rating list), high to low */
  ranked: number[];
  /** live results at live dated events, by player and by archetype */
  resByPlayer: Map<string, Res[]>;
  resByArch: Map<string, Res[]>;
  /** live matches with two players, by player, by event, and by archetype where both archetypes are known */
  mByPlayer: Map<string, Match[]>;
  mByEvent: Map<string, Match[]>;
  mByArch: Map<string, Match[]>;
  /** rating_history by event, and by player newest first */
  histByEvent: Map<string, RatingRow[]>;
  histByPlayer: Map<string, RatingRow[]>;
  memo: Map<string, number>;
};

export type GameData = {
  game: string; events: Ev[]; ev: Map<string, Ev>; results: Res[]; byEvent: Map<string, Res[]>;
  arch: Map<string, Arch>; major: Set<string>;
  /** events where one hero was most of the field (hero showcase events): left out of hero facts */
  mono: Set<string>;
  /** every live event dated today or earlier, side events and second imports included */
  raw: Map<string, Ev>;
  /** set when loaded with { full: true } */
  full?: Full;
};

const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };

export type LoadOpts = {
  /** how to page through tables; the job passes gentleReader() */
  read?: Reader;
  /** also load matches, ratings, rating history and players, for player, hero and event facts */
  full?: boolean;
  /** players already loaded (loadPeople), shared across games */
  people?: Map<string, Person>;
};

export async function loadGame(db: Db, game: string, opts: LoadOpts = {}): Promise<GameData> {
  const t = today();
  const read = opts.read ?? fastRead;
  // one table at a time: the job runs this against a small database
  const events = await read<Ev>(() => db.from("events").select("id, slug, name, tier, start_date, player_count, country, prize_payouts")
    .eq("game_id", game).is("deleted_at", null).not("start_date", "is", null).lte("start_date", t), "id");
  const results = await read<Res>(() => db.from("results").select("id, player_id, event_id, archetype_id, placement, wins, losses, draws, prize_usd, events!inner(game_id, deleted_at)")
    .is("deleted_at", null).eq("events.game_id", game).is("events.deleted_at", null), "id");
  const archs = await read<Arch>(() => db.from("archetypes").select("id, slug, name").eq("game_id", game).is("deleted_at", null), "id");
  for (const r of results) delete (r as { events?: unknown }).events;
  const byEvent = new Map<string, Res[]>();
  for (const r of results) push(byEvent, r.event_id, r);
  // main events with results; where an event was imported twice, keep the copy with more results
  const main = dedupe(events.filter((e) => !isSide(e.name) && byEvent.has(e.id)), (e) => byEvent.get(e.id)!.length)
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  const ev = new Map(main.map((e) => [e.id, e]));
  // hero showcase events (Bravo-only Battle Hardened events in 2022-23): named after the hero most of
  // the field played, or nearly every recorded player on one hero. A real lockout tops out at 6 of 8.
  const archName = new Map(archs.map((a) => [a.id, a.name.split(",")[0].toLowerCase()]));
  const mono = new Set<string>();
  for (const e of main) {
    const known = byEvent.get(e.id)!.filter((r) => r.archetype_id);
    const m: Tally<string> = new Map();
    for (const r of known) bump(m, r.archetype_id!);
    const l = leaders(m);
    if (!l || known.length < 4) continue;
    const named = l.n > 0.6 * known.length && l.ids.some((id) => e.name.toLowerCase().includes(archName.get(id) ?? "\u0000"));
    if (named || (known.length >= 5 && l.n >= 0.85 * known.length)) mono.add(e.id);
  }
  const tiers = gameConfig(game).major.tiers;
  const d: GameData = {
    game, events: main, ev, results: results.filter((r) => ev.has(r.event_id)), byEvent, mono, raw: new Map(events.map((e) => [e.id, e])),
    arch: new Map(archs.map((a) => [a.id, a])), major: new Set(main.filter((e) => isMajor(tiers, e)).map((e) => e.id)),
  };
  if (opts.full) d.full = await loadFull(db, d, read, opts.people);
  return d;
}

async function loadFull(db: Db, d: GameData, read: Reader, known?: Map<string, Person>): Promise<Full> {
  const { game } = d;
  const matches = await read<Match>(() => db.from("matches").select("id, event_id, stage, round, player_a, player_b, archetype_a, archetype_b, winner, result, events!inner(game_id, deleted_at)")
    .is("deleted_at", null).not("player_b", "is", null).eq("events.game_id", game).is("events.deleted_at", null), "id");
  for (const m of matches) delete (m as { events?: unknown }).events;
  const ratingRows = await read<Rating>(() => db.from("player_ratings").select("game_id, player_id, rating, rd, matches, peak_rating, peak_on").eq("game_id", game), "player_id");
  const history = await read<RatingRow>(() => db.from("rating_history").select("player_id, event_id, rating, rd, played_on").eq("game_id", game)
    .order("player_id").order("event_id"));

  const f: Full = {
    people: known ?? new Map(), ratings: new Map(ratingRows.map((r) => [r.player_id, r])),
    ranked: ratingRows.filter((r) => r.matches >= MIN_MATCHES && Number(r.rd) <= MAX_RD).map((r) => Number(r.rating)).sort((a, b) => b - a),
    resByPlayer: new Map(), resByArch: new Map(), mByPlayer: new Map(), mByEvent: new Map(), mByArch: new Map(),
    histByEvent: new Map(), histByPlayer: new Map(), memo: new Map(),
  };
  for (const r of d.byEvent.values()) for (const x of r) {
    if (!d.raw.has(x.event_id)) continue;
    push(f.resByPlayer, x.player_id, x);
    if (x.archetype_id) push(f.resByArch, x.archetype_id, x);
  }
  for (const m of matches) {
    push(f.mByEvent, m.event_id, m);
    push(f.mByPlayer, m.player_a, m);
    if (m.player_b && m.player_b !== m.player_a) push(f.mByPlayer, m.player_b, m);
    if (m.archetype_a && m.archetype_b) {
      push(f.mByArch, m.archetype_a, m);
      if (m.archetype_b !== m.archetype_a) push(f.mByArch, m.archetype_b, m);
    }
  }
  for (const h of history) { push(f.histByEvent, h.event_id, h); push(f.histByPlayer, h.player_id, h); }
  for (const l of f.histByPlayer.values()) l.sort((a, b) => b.played_on.localeCompare(a.played_on));
  // players not in the shared map (none when the job passes loadPeople())
  const missing = new Set<string>();
  for (const id of f.resByPlayer.keys()) if (!f.people.has(id)) missing.add(id);
  for (const id of f.mByPlayer.keys()) if (!f.people.has(id)) missing.add(id);
  if (missing.size) for (const [id, p] of await people(db, [...missing])) f.people.set(id, p);
  return f;
}

function gameDrafts(d: GameData): Draft[] {
  const { game, ev, major } = d;
  const c = gameConfig(game);
  const unit = c.unit, units = c.units;
  const P = "Players", H = cap(units), E = "Events", C = "Countries";
  const out: Draft[] = [];
  const evLink = (e: Ev) => `/${game}/events/${e.slug}`;
  const hero = (id: string) => d.arch.get(id);
  const heroLink = (a: Arch) => `/${game}/archetypes/${a.slug}`;
  const series = (t: string) => `/${game}/series/${t}`;
  const year = today().slice(0, 4);
  const winners = d.results.filter((r) => r.placement === 1);
  const majorRes = d.results.filter((r) => major.has(r.event_id));
  const majorWins = majorRes.filter((r) => r.placement === 1);

  // a record held by one player, or shared by two
  const held = (key: string, kind: string, cat: string, weight: number, m: Tally<string>, min: number, solo: (name: string, n: number) => string, shared: (names: string, n: number) => string, href: (p: Person) => string, sharedHref: string) => {
    const l = leaders(m);
    if (!l || l.n < min || l.ids.length > 2) return;
    out.push({ key, kind, category: cat, weight, need: l.ids, build: (ps) => {
      const who = l.ids.map((id) => ps.get(id)).filter(Boolean) as Person[];
      if (who.length !== l.ids.length) return null;
      return who.length === 1 ? { text: solo(who[0].name, l.n), href: href(who[0]) } : { text: shared(and(who.map((p) => p.name)), l.n), href: sharedHref };
    } });
  };

  for (const t of featureTiers(game)) {
    const evs = d.events.filter((e) => e.tier === t);
    if (evs.length < 3) continue;
    const one = tierWord(t), many = tierWord(t, true);
    const tierRes = d.results.filter((r) => ev.get(r.event_id)!.tier === t);
    const tierWins = tierRes.filter((r) => r.placement === 1);

    // most wins at this tier
    const wins: Tally<string> = new Map();
    for (const r of tierWins) bump(wins, r.player_id);
    held(`most-wins-${t}`, "most-tier-wins", P, 4, wins, 2,
      (n, k) => `${n} has won ${k} ${many}, more than anyone else.`,
      (n, k) => `${n} share the record for most ${many} won, with ${k} each.`,
      () => series(t), series(t));

    // most top 8s at this tier
    const tops: Tally<string> = new Map();
    for (const r of tierRes) if (r.placement != null && r.placement <= 8) bump(tops, r.player_id);
    held(`most-top8-${t}`, "most-tier-top8", P, 4, tops, 3,
      (n, k) => `${n} has made the top 8 at ${k} ${many}, more than anyone else.`,
      (n, k) => `${n} share the record for most ${one} top 8s, with ${k} each.`,
      (p) => `/players/${p.slug}`, series(t));

    // biggest field
    const sized = evs.filter((e) => e.player_count);
    if (sized.length >= 3) {
      const big = sized.reduce((a, b) => (b.player_count! > a.player_count! ? b : a));
      out.push({ key: `biggest-${t}`, kind: "biggest-event", category: E, weight: 3, build: () => ({
        text: `The biggest ${one} on record had ${num(big.player_count!)} players: ${big.name}, ${monthYear(big.start_date)}.`, href: evLink(big),
      }) });
    }

    // different winning heroes this year
    const thisYear = evs.filter((e) => e.start_date.startsWith(year));
    const yearWins = tierWins.filter((r) => ev.get(r.event_id)!.start_date.startsWith(year) && r.archetype_id);
    const distinct = new Set(yearWins.map((r) => r.archetype_id));
    if (distinct.size >= 3 && thisYear.length >= 4) {
      out.push({ key: `winning-${unit}s-${t}-${year}`, kind: "distinct-winners-year", category: H, weight: 3, build: () => ({
        text: `${distinct.size} different ${units} have won ${article(one)} ${one} in ${year}, across ${yearWins.length} ${yearWins.length === 1 ? one : many} with a known winning ${unit}.`, href: series(t),
      }) });
    }

    // countries with a winner
    const ctry: Tally<string> = new Map();
    out.push({ key: `winner-countries-${t}`, kind: "winner-countries", category: C, weight: 3, need: tierWins.map((r) => r.player_id), build: (ps) => {
      for (const r of tierWins) { const cc = ps.get(r.player_id)?.country; if (cc) bump(ctry, cc); }
      const l = leaders(ctry);
      if (!l || ctry.size < 3 || l.ids.length > 1) return null;
      return { text: `${one} winners have come from ${ctry.size} countries. ${country(l.ids[0], true)} has the most, with ${l.n}.`, href: series(t) };
    } });

    // country with the most top 8s
    const topC: Tally<string> = new Map();
    const tierTops = tierRes.filter((r) => r.placement != null && r.placement <= 8);
    out.push({ key: `country-top8-${t}`, kind: "country-most-top8", category: C, weight: 2, need: tierTops.map((r) => r.player_id), build: (ps) => {
      for (const r of tierTops) { const cc = ps.get(r.player_id)?.country; if (cc) bump(topC, cc); }
      const l = leaders(topC);
      if (!l || l.n < 10 || l.ids.length > 1) return null;
      const second = [...topC.values()].sort((a, b) => b - a)[1] ?? 0;
      return { text: `Players from ${country(l.ids[0])} have made ${num(l.n)} ${one} top 8s, more than any other country (next best: ${num(second)}).`, href: series(t) };
    } });

    // hero streak: the same hero winning consecutive editions
    // editions with a winner on record, in date order; an unknown winning hero breaks a run
    const winHero = evs.filter((e) => !d.mono.has(e.id) && tierWins.some((r) => r.event_id === e.id))
      .map((e) => ({ e, h: tierWins.find((r) => r.event_id === e.id)?.archetype_id ?? null }));
    let best = { n: 0, from: 0, to: 0 };
    for (let i = 0, j = 0; i < winHero.length; i = j) {
      j = i;
      while (j < winHero.length && winHero[j].h === winHero[i].h) j++;
      if (winHero[i].h && j - i > best.n) best = { n: j - i, from: i, to: j - 1 };
    }
    if (best.n >= 3) {
      const a = hero(winHero[best.from].h!), A = winHero[best.from].e, B = winHero[best.to].e;
      if (a) out.push({ key: `streak-${t}`, kind: "hero-tier-streak", category: H, weight: 4, build: () => ({
        text: `${a.name} won ${best.n} ${many} in a row, from ${A.name} to ${B.name}.`, href: heroLink(a),
      }) });
    }

    // undefeated through the Swiss
    const clean = tierRes.filter((r) => r.wins != null && r.wins >= 5 && r.losses === 0)
      .sort((a, b) => ev.get(a.event_id)!.start_date.localeCompare(ev.get(b.event_id)!.start_date));
    if (clean.length) {
      const last = clean[clean.length - 1], e = ev.get(last.event_id)!;
      out.push({ key: `undefeated-swiss-${t}`, kind: "undefeated-swiss", category: P, weight: 3, need: [last.player_id], build: (ps) => {
        const p = ps.get(last.player_id);
        if (!p) return null;
        const rec = record(last.wins!, 0, last.draws);
        return clean.length === 1
          ? { text: `Only one player has finished ${article(one)} ${one} Swiss without a loss: ${p.name}, ${rec} at ${e.name}.`, href: evLink(e) }
          : { text: `${clean.length} players have finished ${article(one)} ${one} Swiss without a loss. The latest is ${p.name}, ${rec} at ${e.name}.`, href: evLink(e) };
      } });
    }

    // most Swiss losses for a winner
    const lossy = tierWins.filter((r) => r.wins != null && r.losses != null);
    if (lossy.length >= 5) {
      const max = Math.max(...lossy.map((r) => r.losses!));
      const w = lossy.filter((r) => r.losses === max).sort((a, b) => ev.get(b.event_id)!.start_date.localeCompare(ev.get(a.event_id)!.start_date))[0];
      const e = ev.get(w.event_id)!;
      if (max >= 2) out.push({ key: `lossiest-winner-${t}`, kind: "most-losses-winner", category: P, weight: 3, need: [w.player_id], build: (ps) => {
        const p = ps.get(w.player_id);
        return p ? { text: `${p.name} won ${e.name} after going ${record(w.wins!, w.losses!, w.draws)} in the Swiss. No ${one} winner has lost more Swiss rounds.`, href: evLink(e) } : null;
      } });
    }
  }

  // hero with the most major wins
  const heroWins: Tally<string> = new Map();
  for (const r of majorWins) if (r.archetype_id && !d.mono.has(r.event_id)) bump(heroWins, r.archetype_id);
  const hw = leaders(heroWins);
  if (hw && hw.n >= 3 && hw.ids.length === 1) {
    const a = hero(hw.ids[0]);
    const second = [...heroWins.values()].sort((x, y) => y - x)[1] ?? 0;
    if (a) out.push({ key: `${unit}-most-major-wins`, kind: "hero-most-major-wins", category: H, weight: 4, build: () => ({
      text: `${a.name} has won ${hw.n} major events, more than any other ${unit}. The next best has ${second}.`, href: heroLink(a),
    }) });
  }

  // longest gap between a hero's major wins
  const winDates = new Map<string, Ev[]>();
  for (const r of majorWins) if (r.archetype_id && !d.mono.has(r.event_id)) winDates.set(r.archetype_id, [...(winDates.get(r.archetype_id) ?? []), ev.get(r.event_id)!]);
  let gap = { n: 0, h: "", a: null as Ev | null, b: null as Ev | null };
  for (const [h, es] of winDates) {
    es.sort((x, y) => x.start_date.localeCompare(y.start_date));
    for (let i = 1; i < es.length; i++) {
      const g = days(es[i - 1].start_date, es[i].start_date);
      if (g > gap.n) gap = { n: g, h, a: es[i - 1], b: es[i] };
    }
  }
  if (gap.n >= 365 && gap.a && gap.b) {
    const a = hero(gap.h), A = gap.a, B = gap.b;
    if (a) out.push({ key: `${unit}-longest-gap`, kind: "hero-longest-gap", category: H, weight: 3, build: () => ({
      text: `${a.name} went ${num(gap.n)} days between major wins, from ${A.name} to ${B.name}, the longest gap for any ${unit}.`, href: heroLink(a),
    }) });
  }

  // fastest major win after a hero's first recorded appearance
  const firstSeen = new Map<string, string>();
  for (const e of d.events) for (const r of d.byEvent.get(e.id) ?? []) if (r.archetype_id && !firstSeen.has(r.archetype_id)) firstSeen.set(r.archetype_id, e.start_date);
  const dataStart = d.events[0]?.start_date;
  let fast = { n: Infinity, h: "", e: null as Ev | null };
  for (const [h, es] of winDates) {
    const seen = firstSeen.get(h);
    if (!seen || !dataStart || days(dataStart, seen) < 365) continue; // around when records start, "first seen" means little
    const g = days(seen, es[0].start_date);
    if (g < fast.n) fast = { n: g, h, e: es[0] };
  }
  if (fast.e && fast.n <= 60) {
    const a = hero(fast.h), e = fast.e;
    if (a) out.push({ key: `${unit}-fastest-major-win`, kind: "hero-fastest-win", category: H, weight: 3, build: () => ({
      text: fast.n === 0
        ? `${a.name} won ${e.name} at its first recorded event, the fastest major win for any new ${unit}.`
        : `${a.name} won ${e.name} ${fast.n} days after its first recorded event, the fastest major win for any new ${unit}.`,
      href: evLink(e),
    }) });
  }

  // player: major wins in the most countries
  const wonIn = new Map<string, Set<string>>();
  for (const r of majorWins) { const cc = ev.get(r.event_id)!.country; if (cc) wonIn.set(r.player_id, (wonIn.get(r.player_id) ?? new Set()).add(cc)); }
  const wonInN: Tally<string> = new Map([...wonIn].map(([k, s]) => [k, s.size]));
  held("major-wins-most-countries", "player-most-countries-won", P, 3, wonInN, 3,
    (n, k) => `${n} has won major events in ${k} different countries, more than anyone else.`,
    (n, k) => `${n} have both won major events in ${k} different countries, more than anyone else.`,
    (p) => `/players/${p.slug}`, `/${game}/records`);

  // player: major top 8s with the most different heroes
  const topHeroes = new Map<string, Set<string>>();
  for (const r of majorRes) if (r.placement != null && r.placement <= 8 && r.archetype_id) topHeroes.set(r.player_id, (topHeroes.get(r.player_id) ?? new Set()).add(r.archetype_id));
  held(`major-top8-most-${unit}s`, "player-most-heroes-top8", P, 3, new Map([...topHeroes].map(([k, s]) => [k, s.size])), 4,
    (n, k) => `${n} has reached a major top 8 with ${k} different ${units}, more than anyone else.`,
    (n, k) => `${n} have both reached major top 8s with ${k} different ${units}, more than anyone else.`,
    (p) => `/players/${p.slug}`, `/${game}/records`);

  // player: most second places at majors without a major win
  const seconds: Tally<string> = new Map();
  const wonMajor = new Set(majorWins.map((r) => r.player_id));
  for (const r of majorRes) if (r.placement === 2 && !wonMajor.has(r.player_id)) bump(seconds, r.player_id);
  held("most-finals-no-win", "most-finals-no-win", P, 1, seconds, 3,
    (n, k) => `${n} has finished second at ${k} major events and is still looking for a first major win.`,
    (n, k) => `${n} have each finished second at ${k} major events without winning one.`,
    (p) => `/players/${p.slug}`, `/${game}/records`);

  // player: longest span between major top 8s
  const span = new Map<string, [Ev, Ev]>();
  for (const r of majorRes) {
    if (r.placement == null || r.placement > 8) continue;
    const e = ev.get(r.event_id)!, s = span.get(r.player_id);
    if (!s) span.set(r.player_id, [e, e]);
    else { if (e.start_date < s[0].start_date) s[0] = e; if (e.start_date > s[1].start_date) s[1] = e; }
  }
  let longest = { id: "", n: 0 };
  for (const [id, [a, b]] of span) { const n = days(a.start_date, b.start_date); if (n > longest.n) longest = { id, n }; }
  if (longest.n >= 4 * 365) {
    const [A, B] = span.get(longest.id)!;
    out.push({ key: "longest-top8-span", kind: "player-longest-span", category: P, weight: 3, need: [longest.id], build: (ps) => {
      const p = ps.get(longest.id);
      return p ? { text: `${p.name} made major top 8s ${Math.floor(longest.n / 365.25)} years apart: ${A.name} and ${B.name}. No one has a longer span.`, href: `/players/${p.slug}` } : null;
    } });
  }

  // player: most recorded results this year
  const busy: Tally<string> = new Map();
  for (const r of d.results) if (ev.get(r.event_id)!.start_date.startsWith(year)) bump(busy, r.player_id);
  held(`most-events-${year}`, "most-events-year", P, 2, busy, 10,
    (n, k) => `${n} has ${k} recorded results in ${year}, more than anyone else.`,
    (n, k) => `${n} have ${k} recorded results each in ${year}, more than anyone else.`,
    (p) => `/players/${p.slug}`, `/${game}/records`);

  // mirror finals
  const mirrors = d.events.filter((e) => major.has(e.id) && !d.mono.has(e.id)).map((e) => {
    const rs = d.byEvent.get(e.id) ?? [];
    const w = rs.filter((r) => r.placement === 1), s = rs.filter((r) => r.placement === 2);
    return w.length === 1 && s.length === 1 && w[0].archetype_id && w[0].archetype_id === s[0].archetype_id ? { e, h: w[0].archetype_id } : null;
  }).filter(Boolean) as { e: Ev; h: string }[];
  if (mirrors.length >= 3) {
    const last = mirrors[mirrors.length - 1], a = hero(last.h);
    if (a) out.push({ key: "mirror-finals", kind: "mirror-finals", category: E, weight: 2, build: () => ({
      text: `${mirrors.length} major finals have been mirror matches. The latest was ${a.name} against ${a.name} at ${last.e.name}.`, href: evLink(last.e),
    }) });
  }

  // one hero filling a major top 8
  let lock = { n: 0, e: null as Ev | null, h: "" };
  for (const e of d.events) {
    if (!major.has(e.id) || d.mono.has(e.id)) continue;
    const top = (d.byEvent.get(e.id) ?? []).filter((r) => r.placement != null && r.placement <= 8);
    if (top.length !== 8) continue;
    const m: Tally<string> = new Map();
    for (const r of top) if (r.archetype_id) bump(m, r.archetype_id);
    for (const [h, n] of m) if (n >= lock.n) lock = { n, e, h }; // ties go to the later event
  }
  if (lock.n >= 4 && lock.e) {
    const a = hero(lock.h), e = lock.e;
    if (a) out.push({ key: "top8-lockout", kind: "hero-top8-lockout", category: H, weight: 3, build: () => ({
      text: `${lock.n} of the top 8 at ${e.name} played ${a.name}. No major top 8 has had more of one ${unit}.`, href: evLink(e),
    }) });
  }

  // prize money
  let bigPrize = { usd: 0, r: null as Res | null };
  const earned: Tally<string> = new Map();
  for (const r of d.results) {
    const usd = prizeFor(r.prize_usd, r.placement, ev.get(r.event_id)!.prize_payouts as any);
    if (!usd) continue;
    bump(earned, r.player_id, usd);
    if (usd > bigPrize.usd) bigPrize = { usd, r };
  }
  if (bigPrize.r && bigPrize.usd >= 1000) {
    const r = bigPrize.r, e = ev.get(r.event_id)!;
    out.push({ key: "biggest-prize", kind: "biggest-prize", category: E, weight: 2, need: [r.player_id], build: (ps) => {
      const p = ps.get(r.player_id);
      return p ? { text: `The biggest single prize on record is ${money(bigPrize.usd)}, won by ${p.name} at ${e.name}.`, href: evLink(e) } : null;
    } });
  }
  held("top-earner", "top-earner", P, 2, earned, 10000,
    (n, k) => `${n} has won ${money(k)} in prize money on record, more than anyone else.`,
    (n, k) => `${n} have each won ${money(k)} in prize money on record.`,
    (p) => `/players/${p.slug}`, `/${game}/records`);

  return out;
}

async function matchupDrafts(db: Db, d: GameData): Promise<Draft[]> {
  const out: Draft[] = [];
  const { game } = d;

  // matchups, all time (each pair comes back twice, once from each side)
  const { data: mu, error } = await db.rpc("hero_matchups", { p_game: game, p_format: null, p_since: null }).or("wins.gte.50,losses.gte.50");
  if (error) throw new Error(error.message);
  const pairs = ((mu ?? []) as { x: string; y: string; wins: number; losses: number; draws: number }[]).filter((p) => p.x < p.y);
  if (pairs.length) {
    const most = pairs.reduce((a, b) => (b.wins + b.losses + b.draws > a.wins + a.losses + a.draws ? b : a));
    const A = d.arch.get(most.x), B = d.arch.get(most.y);
    if (A && B) {
      const [lead, trail, w, l] = most.wins >= most.losses ? [A, B, most.wins, most.losses] : [B, A, most.losses, most.wins];
      out.push({ key: "most-played-matchup", kind: "matchup-most-played", category: "Matchups", weight: 3, build: () => ({
        text: `The most played matchup on record is ${A.name} against ${B.name}: ${num(most.wins + most.losses + most.draws)} matches. ${lead.name} leads ${w}-${l}${w === l ? " (level)" : ""}.`.replace(` leads ${w}-${l} (level)`, ` and ${trail.name} are level at ${w}-${l}`),
        href: `/${game}/matchups?period=all`,
      }) });
    }
    const big = pairs.filter((p) => p.wins + p.losses >= 100).map((p) => {
      const [x, y, w, l] = p.wins >= p.losses ? [p.x, p.y, p.wins, p.losses] : [p.y, p.x, p.losses, p.wins];
      return { x, y, w, l, rate: w / (w + l) };
    });
    if (big.length) {
      const top = big.reduce((a, b) => (b.rate > a.rate ? b : a));
      const X = d.arch.get(top.x), Y = d.arch.get(top.y);
      if (X && Y && top.rate >= 0.6) out.push({ key: "most-lopsided-matchup", kind: "matchup-most-lopsided", category: "Matchups", weight: 3, build: () => ({
        text: `${X.name} beats ${Y.name} ${pct(top.w, top.w + top.l)}% of the time (${top.w}-${top.l}), the most one-sided matchup with 100 or more matches.`,
        href: `/${game}/archetypes/${X.slug}`,
      }) });
    }
  }

  return out;
}

async function roundOneDrafts(db: Db, d: GameData): Promise<Draft[]> {
  const out: Draft[] = [];
  const { game, ev } = d;
  // major winners who lost their first match
  const majorWins = d.results.filter((r) => r.placement === 1 && d.major.has(r.event_id));
  const r1: { player_a: string; player_b: string | null; winner: string | null; result: string | null; event_id: string }[] = [];
  if (d.full) {
    for (const w of majorWins) for (const m of d.full.mByEvent.get(w.event_id) ?? []) if (m.round === 1 && m.stage === "swiss" && (m.player_a === w.player_id || m.player_b === w.player_id)) r1.push(m);
  } else for (let i = 0; i < majorWins.length; i += 40) {
    const chunk = majorWins.slice(i, i + 40);
    const ps = [...new Set(chunk.map((r) => r.player_id))].join(","), es = [...new Set(chunk.map((r) => r.event_id))];
    const { data, error } = await db.from("matches").select("player_a, player_b, winner, result, event_id")
      .eq("round", 1).eq("stage", "swiss").is("deleted_at", null).in("event_id", es).or(`player_a.in.(${ps}),player_b.in.(${ps})`);
    if (error) throw new Error(error.message);
    r1.push(...((data ?? []) as typeof r1));
  }
  const lost: Res[] = [];
  let withData = 0;
  for (const w of majorWins) {
    const m = r1.find((m) => m.event_id === w.event_id && (m.player_a === w.player_id || m.player_b === w.player_id));
    if (!m || !m.player_b || m.result === "bye") continue;
    withData++;
    if (m.winner && m.winner !== w.player_id) lost.push(w);
  }
  if (lost.length >= 2 && withData >= 10) {
    const last = lost.sort((a, b) => ev.get(a.event_id)!.start_date.localeCompare(ev.get(b.event_id)!.start_date))[lost.length - 1];
    const e = ev.get(last.event_id)!;
    out.push({ key: "round-one-losers", kind: "round-one-comeback", category: "Players", weight: 4, need: [last.player_id], build: (ps) => {
      const p = ps.get(last.player_id);
      return p ? { text: `${lost.length} of ${withData} major winners with round-by-round results lost their first match. The latest is ${p.name}, who went on to win ${e.name}.`, href: `/${game}/events/${e.slug}#rounds` } : null;
    } });
  }

  return out;
}

async function ratingDrafts(db: Db, d: GameData): Promise<Draft[]> {
  const out: Draft[] = [];
  const { game } = d;
  const c = gameConfig(game);
  const loaded = d.full ? [...d.full.ratings.values()] : null;
  const { data: peak } = loaded
    ? { data: loaded.filter((r) => r.peak_rating != null).sort((a, b) => Number(b.peak_rating) - Number(a.peak_rating)).slice(0, 2) }
    : await db.from("player_ratings").select("player_id, peak_rating, peak_on").eq("game_id", game).not("peak_rating", "is", null)
      .order("peak_rating", { ascending: false }).limit(2);
  const pk = (peak ?? []) as { player_id: string; peak_rating: number; peak_on: string | null }[];
  if (pk.length && pk[0].peak_on && (pk.length < 2 || Number(pk[0].peak_rating) > Number(pk[1].peak_rating))) {
    out.push({ key: "peak-rating", kind: "rating-peak", category: "Ratings", weight: 3, need: [pk[0].player_id], build: (ps) => {
      const p = ps.get(pk[0].player_id);
      return p ? { text: `${p.name} holds the highest peak Endstep rating in ${c.name}: ${Math.round(Number(pk[0].peak_rating))}, reached on ${longDate(pk[0].peak_on!)}.`, href: `/players/${p.slug}` } : null;
    } });
  }
  const { data: busy } = loaded
    ? { data: [...loaded].sort((a, b) => b.matches - a.matches).slice(0, 2) }
    : await db.from("player_ratings").select("player_id, matches").eq("game_id", game).order("matches", { ascending: false }).limit(2);
  const bz = (busy ?? []) as { player_id: string; matches: number }[];
  if (bz.length && bz[0].matches >= 100 && (bz.length < 2 || bz[0].matches > bz[1].matches)) {
    out.push({ key: "most-matches", kind: "most-matches", category: "Ratings", weight: 2, need: [bz[0].player_id], build: (ps) => {
      const p = ps.get(bz[0].player_id);
      return p ? { text: `${p.name} has played ${num(bz[0].matches)} recorded matches, more than anyone else in ${c.name}.`, href: `/players/${p.slug}` } : null;
    } });
  }
  return out;
}

/** Every game-wide fact. Loads all results for the game unless given them: run offline (refresh-facts job), never on request. */
export async function gameFacts(db: Db, game: string, data?: GameData): Promise<Fact[]> {
  const d = data ?? await loadGame(db, game);
  // a slow or failed side query costs its own facts, not the page
  const safe = (name: string, p: Promise<Draft[]>) => p.catch((e) => { console.error(`facts: ${name} for ${game}: ${e.message}`); return [] as Draft[]; });
  const extra = await Promise.all([safe("matchups", matchupDrafts(db, d)), safe("round one", roundOneDrafts(db, d)), safe("ratings", ratingDrafts(db, d))]);
  const drafts = [...gameDrafts(d), ...extra.flat()];
  const ps = d.full?.people ?? await people(db, drafts.flatMap((x) => x.need ?? []));
  const out: Fact[] = [];
  for (const x of drafts) {
    const b = x.build(ps);
    if (b) out.push({ key: x.key, kind: x.kind, scope: "game", category: x.category, weight: x.weight, ...b });
  }
  return out;
}

// ---------- per-subject sources ----------
// Player, hero and event facts are worked out from a source: either a few queries for one subject
// (the *Db functions, used by lib/announce.ts and scripts/facts-check.ts) or a game loaded once with
// loadGame(..., { full: true }) (the *Mem functions, used by the refresh-facts job). Same wording either way.

const needFull = (d: GameData): Full => {
  if (!d.full) throw new Error("facts: load the game with { full: true } for player, hero and event facts");
  return d.full;
};
const resolved = <T>(x: T) => Promise.resolve(x);

// ---------- player scope ----------

/** Events with full standings on record, not just the top 8. */
async function fullStandings(db: Db, evs: { id: string; player_count: number | null }[]): Promise<Set<string>> {
  const out = new Set<string>();
  const ids = [...new Set(evs.map((e) => e.id))];
  const pc = new Map(evs.map((e) => [e.id, e.player_count]));
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from("events").select("id, results(count)").in("id", ids.slice(i, i + 100));
    if (error) throw new Error(error.message);
    for (const e of (data ?? []) as { id: string; results: { count: number }[] }[]) {
      if (hasFullStandings(e.results[0]?.count ?? 0, pc.get(e.id) ?? null)) out.add(e.id);
    }
  }
  return out;
}

type PRes = Res & { events: Ev & { game_id: string }; archetypes: Arch | null };
type PMatch = { event_id: string; stage: string; round: number | null; player_a: string; player_b: string | null; winner: string | null; result: string | null; events: { game_id: string; slug: string; name: string; start_date: string | null } };
type PlayerSrc = {
  me: Person | null; res: PRes[]; ms: PMatch[];
  ratings: { game_id: string; rating: number; rd: number; matches: number; peak_rating: number | null; peak_on: string | null }[];
  fullStandings: (evs: { id: string; player_count: number | null }[]) => Promise<Set<string>>;
  names: (ids: string[]) => Promise<Map<string, Person>>;
  /** players on the rating list rated above this rating */
  above: (game: string, rating: number) => Promise<number | null>;
};

async function playerDb(db: Db, playerId: string): Promise<PlayerSrc> {
  const [{ data: me }, res, { data: mrows }, { data: ratings }] = await Promise.all([
    db.from("players").select("id, slug, name, country").eq("id", playerId).maybeSingle(),
    all<PRes>(() => db.from("results").select("player_id, event_id, archetype_id, placement, wins, losses, draws, prize_usd, events!inner(id, slug, name, tier, start_date, player_count, country, prize_payouts, game_id, deleted_at), archetypes(id, slug, name)")
      .eq("player_id", playerId).is("deleted_at", null).is("events.deleted_at", null).order("id")),
    db.from("matches").select("event_id, stage, round, player_a, player_b, winner, result, events!inner(game_id, slug, name, start_date)")
      .is("deleted_at", null).not("player_b", "is", null).or(`player_a.eq.${playerId},player_b.eq.${playerId}`).limit(3000),
    db.from("player_ratings").select("game_id, rating, rd, matches, peak_rating, peak_on").eq("player_id", playerId),
  ]);
  return {
    me: me as Person | null, res, ms: (mrows ?? []) as unknown as PMatch[], ratings: (ratings ?? []) as PlayerSrc["ratings"],
    fullStandings: (evs) => fullStandings(db, evs),
    names: (ids) => people(db, ids),
    above: async (game, rating) => {
      const { count } = await db.from("player_ratings").select("player_id", { count: "exact", head: true }).eq("game_id", game)
        .gte("matches", MIN_MATCHES).lte("rd", MAX_RD).gt("rating", rating);
      return count;
    },
  };
}

function playerMem(d: GameData, playerId: string): PlayerSrc {
  const f = needFull(d);
  const res: PRes[] = [];
  for (const r of f.resByPlayer.get(playerId) ?? []) {
    const e = d.raw.get(r.event_id);
    if (e) res.push({ ...r, events: { ...e, game_id: d.game }, archetypes: (r.archetype_id && d.arch.get(r.archetype_id)) || null });
  }
  const ms: PMatch[] = [];
  for (const m of f.mByPlayer.get(playerId) ?? []) {
    const e = d.raw.get(m.event_id);
    if (e) ms.push({ ...m, events: { game_id: d.game, slug: e.slug, name: e.name, start_date: e.start_date } });
  }
  const rt = f.ratings.get(playerId);
  return {
    me: f.people.get(playerId) ?? null, res, ms, ratings: rt ? [rt] : [],
    fullStandings: (evs) => resolved(new Set(evs.filter((e) => hasFullStandings(d.byEvent.get(e.id)?.length ?? 0, e.player_count)).map((e) => e.id))),
    names: () => resolved(f.people),
    above: (_game, rating) => resolved(countAbove(f.ranked, Number(rating))),
  };
}

/** Facts about one player. Pass a game loaded with { full: true } to work them out without queries (that game only). */
export async function playerFacts(db: Db, playerId: string, data?: GameData): Promise<Fact[]> {
  const src = data ? playerMem(data, playerId) : await playerDb(db, playerId);
  if (!src.me) return [];
  const P = src.me;
  const out: Fact[] = [];
  const add = (f: Omit<Fact, "scope">) => out.push({ ...f, scope: "player" });
  const self = `/players/${P.slug}`;
  const rs = src.res.filter((r) => r.events.start_date && !isSide(r.events.name)).sort((a, b) => a.events.start_date.localeCompare(b.events.start_date));
  const ms = src.ms;
  const games = [...new Set(rs.map((r) => r.events.game_id))];

  for (const game of games) {
    const c = gameConfig(game);
    const g = rs.filter((r) => r.events.game_id === game);
    const gm = g.filter((r) => isMajor(c.major.tiers, r.events));
    const evLink = (e: { slug: string }) => `/${game}/events/${e.slug}`;
    const sfx = games.length > 1 ? `-${game}` : "";

    // first major win
    const firstWin = gm.find((r) => r.placement === 1);
    if (firstWin) {
      const wins = gm.filter((r) => r.placement === 1).length;
      add({ key: `first-major-win${sfx}`, kind: "first-major-win", category: "Wins", weight: 3, href: evLink(firstWin.events),
        text: `${poss(P.name)} first major win was ${firstWin.events.name} in ${monthYear(firstWin.events.start_date)}${firstWin.archetypes ? `, playing ${firstWin.archetypes.name}` : ""}.${wins > 1 ? ` ${wins} major wins so far.` : ""}` });
    }

    // top 8 streak at majors, only where full standings are on record (a missed top 8 at a
    // top-8-only event would not show, so the streak would look longer than it was)
    const full = await src.fullStandings(gm.map((r) => r.events));
    let run = 0, best = { n: 0, a: null as PRes | null, b: null as PRes | null }, start: PRes | null = null;
    for (const r of gm.filter((r) => full.has(r.event_id))) {
      if (r.placement == null) continue;
      if (r.placement <= 8) { if (!run) start = r; run++; if (run > best.n) best = { n: run, a: start, b: r }; } else run = 0;
    }
    if (best.n >= 3 && best.a && best.b) {
      add({ key: `top8-streak${sfx}`, kind: "top8-streak", category: "Results", weight: 4, href: self,
        text: `${P.name} made the top 8 at ${best.n} major events in a row with full standings, from ${best.a.events.name} to ${best.b.events.name}.` });
    }

    // most played hero
    const heroes: Tally<string> = new Map();
    for (const r of g) if (r.archetypes) bump(heroes, r.archetypes.id);
    const withHero = g.filter((r) => r.archetypes).length;
    const hl = leaders(heroes);
    if (hl && hl.n >= 3 && hl.ids.length === 1 && withHero >= 5) {
      const a = g.find((r) => r.archetypes?.id === hl.ids[0])!.archetypes!;
      add({ key: `most-played${sfx}`, kind: "most-played-hero", category: "Results", weight: 2, href: `/${game}/archetypes/${a.slug}`,
        text: `${P.name} has played ${a.name} at ${hl.n} of ${withHero} recorded events with a known ${c.unit}.` });
    }

    // winning with different heroes
    const wonWith = [...new Map(g.filter((r) => r.placement === 1 && r.archetypes).map((r) => [r.archetypes!.id, r.archetypes!.name])).values()];
    if (wonWith.length >= 2) {
      add({ key: `won-with${sfx}`, kind: "won-with-heroes", category: "Wins", weight: 3, href: self,
        text: `${P.name} has won events with ${wonWith.length} different ${c.units}${wonWith.length <= 4 ? `: ${and(wonWith)}` : ""}.` });
    }

    // undefeated Swiss runs
    const clean = g.filter((r) => r.wins != null && r.wins >= 5 && r.losses === 0);
    if (clean.length) {
      const last = clean[clean.length - 1];
      add({ key: `undefeated-swiss${sfx}`, kind: "undefeated-swiss", category: "Results", weight: 3, href: evLink(last.events),
        text: clean.length === 1
          ? `${P.name} went through the Swiss at ${last.events.name} without a loss (${record(last.wins!, 0, last.draws)}).`
          : `${P.name} has finished the Swiss without a loss ${clean.length} times, most recently at ${last.events.name} (${record(last.wins!, 0, last.draws)}).` });
    }

    // biggest field they made top 8 in
    const bigTop = g.filter((r) => r.placement != null && r.placement <= 8 && r.events.player_count).sort((a, b) => b.events.player_count! - a.events.player_count!)[0];
    if (bigTop && bigTop.events.player_count! >= 100) {
      add({ key: `biggest-top8${sfx}`, kind: "biggest-field-top8", category: "Results", weight: 2, href: evLink(bigTop.events),
        text: bigTop.placement === 1
          ? `${poss(P.name)} biggest win came at ${bigTop.events.name}, out of ${num(bigTop.events.player_count!)} players.`
          : `${poss(P.name)} biggest top 8 came at ${bigTop.events.name}: ${ordinal(bigTop.placement!)} of ${num(bigTop.events.player_count!)} players.` });
    }

    // countries played in
    const ctry = new Set(g.map((r) => r.events.country).filter(Boolean));
    if (ctry.size >= 4) {
      add({ key: `countries${sfx}`, kind: "countries-played", category: "Results", weight: 1, href: self,
        text: `${P.name} has recorded results in ${ctry.size} countries.` });
    }

    // matches
    const gms = ms.filter((m) => m.events.game_id === game && m.result !== "bye");
    const W = gms.filter((m) => m.winner === playerId).length, Dr = gms.filter((m) => !m.winner).length, L = gms.length - W - Dr;
    if (gms.length >= 30) {
      add({ key: `match-record${sfx}`, kind: "match-win-rate", category: "Matches", weight: 2, href: self,
        text: `${P.name} has won ${pct(W, gms.length)}% of ${num(gms.length)} recorded matches (${record(W, L, Dr)}).` });
    }
    const tc = gms.filter((m) => m.stage === "top_cut");
    const tW = tc.filter((m) => m.winner === playerId).length;
    if (tc.length >= 4) {
      add({ key: `top-cut-record${sfx}`, kind: "top-cut-record", category: "Matches", weight: 2, href: self,
        text: `${P.name} is ${record(tW, tc.length - tW)} in top cut matches on record.` });
    }

    // rivals
    const opp = new Map<string, { w: number; l: number; d: number }>();
    for (const m of gms) {
      const o = m.player_a === playerId ? m.player_b! : m.player_a;
      const t = opp.get(o) ?? { w: 0, l: 0, d: 0 };
      if (m.winner === playerId) t.w++; else if (m.winner) t.l++; else t.d++;
      opp.set(o, t);
    }
    const met = [...opp].filter(([, t]) => t.w + t.l + t.d >= 3);
    if (met.length) {
      const n = (t: { w: number; l: number; d: number }) => t.w + t.l + t.d;
      // "more than any other opponent" only when no one else is level
      const top = Math.max(...met.map(([, t]) => n(t)));
      const most = met.filter(([, t]) => n(t) === top).length === 1 ? met.find(([, t]) => n(t) === top)! : ["", { w: 0, l: 0, d: 0 }] as const;
      const nem = met.filter(([, t]) => t.l > t.w).sort((a, b) => b[1].l - a[1].l || a[1].w - b[1].w || a[0].localeCompare(b[0]))[0];
      const best = met.filter(([, t]) => t.w > t.l && t.l > 0).sort((a, b) => b[1].w - b[1].l - (a[1].w - a[1].l) || a[0].localeCompare(b[0]))[0];
      const names = await src.names([most[0], nem?.[0], best?.[0]].filter(Boolean) as string[]);
      const rival = (id: string, t: { w: number; l: number; d: number }, kind: string, key: string, text: (o: string, rec: string) => string, weight: number) => {
        const o = names.get(id);
        if (o) add({ key: `${key}${sfx}`, kind, category: "Rivals", weight, href: `${self}/vs/${o.slug}`, text: text(o.name, record(t.w, t.l, t.d)) });
      };
      if (most[0]) rival(most[0], most[1], "rival-most-played", "rival", (o, rec) => `${P.name} has met ${o} ${n(most[1])} times, more than any other opponent, and is ${rec} against them.`, 3);
      if (nem && nem[0] !== most[0]) rival(nem[0], nem[1], "rival-nemesis", "nemesis", (o, rec) => `${P.name} is ${rec} against ${o}, who has the better of them.`, 2);
      if (best && best[0] !== most[0]) rival(best[0], best[1], "rival-best", "best-rival", (o, rec) => `${P.name} is ${rec} against ${o}.`, 2);
    }

    // lost round 1, won the event
    const won = new Set(g.filter((r) => r.placement === 1).map((r) => r.event_id));
    const comeback = gms.filter((m) => m.round === 1 && m.stage === "swiss" && won.has(m.event_id) && m.winner && m.winner !== playerId)
      .sort((a, b) => (b.events.start_date ?? "").localeCompare(a.events.start_date ?? ""));
    if (comeback.length) {
      const e = comeback[0].events;
      add({ key: `comeback${sfx}`, kind: "round-one-comeback", category: "Wins", weight: 4, href: `/${game}/events/${e.slug}#rounds`,
        text: comeback.length === 1 ? `${P.name} lost round 1 at ${e.name} and went on to win the event.` : `${P.name} has lost round 1 and still won the event ${comeback.length} times, most recently at ${e.name}.` });
    }

    // rating
    const rt = src.ratings.find((x) => x.game_id === game);
    if (rt?.peak_rating && rt.peak_on) {
      add({ key: `peak-rating${sfx}`, kind: "peak-rating", category: "Rating", weight: 2, href: `/${game}/ratings`,
        text: `${poss(P.name)} peak Endstep rating is ${Math.round(Number(rt.peak_rating))}, reached on ${longDate(rt.peak_on)}.` });
    }
    if (rt && rt.matches >= MIN_MATCHES && Number(rt.rd) <= MAX_RD) {
      const count = await src.above(game, rt.rating);
      if (count != null && count < 100) {
        add({ key: `rating-rank${sfx}`, kind: "rating-rank", category: "Rating", weight: 3, href: `/${game}/ratings`,
          text: `${P.name} is ranked ${ordinal(count + 1)} on the ${c.name} Endstep rating list, at ${Math.round(Number(rt.rating))}.` });
      }
    }
  }
  return out;
}

// ---------- hero scope ----------

type HMatch = { archetype_a: string; archetype_b: string; player_a: string; winner: string | null };
type HeroSrc = {
  H: (Arch & { game_id: string }) | null;
  res: (PRes & { players: Person | null })[];
  /** this hero's matches with both heroes known, no byes filtered yet */
  hm: HMatch[];
  arches: (ids: string[]) => Promise<Map<string, Arch>>;
  /** live results with a known hero at major-tier events dated in (from, to] */
  majorResults: (from: string, to: string) => Promise<number | null>;
};

async function heroDb(db: Db, archetypeId: string): Promise<HeroSrc> {
  const { data: a } = await db.from("archetypes").select("id, slug, name, game_id").eq("id", archetypeId).maybeSingle();
  if (!a) return { H: null, res: [], hm: [], arches: async () => new Map(), majorResults: async () => null };
  const game = a.game_id as string, major = [...gameConfig(game).major.tiers];
  const [res, hm] = await Promise.all([
    all<PRes & { players: Person | null }>(() => db.from("results").select("player_id, event_id, archetype_id, placement, wins, losses, draws, prize_usd, events!inner(id, slug, name, tier, start_date, player_count, country, prize_payouts, game_id, deleted_at), players(id, slug, name, country)")
      .eq("archetype_id", archetypeId).is("deleted_at", null).is("events.deleted_at", null).order("id")),
    // this hero's matches, counted here rather than by the game-wide hero_matchups RPC (same rules:
    // both heroes known, no byes, mirrors kept apart)
    all<HMatch>(() => db.from("matches")
      .select("id, archetype_a, archetype_b, player_a, winner, events!inner(deleted_at)")
      .is("deleted_at", null).is("events.deleted_at", null).not("player_b", "is", null).not("archetype_a", "is", null).not("archetype_b", "is", null)
      .or(`archetype_a.eq.${archetypeId},archetype_b.eq.${archetypeId}`).order("id")),
  ]);
  return {
    H: a as Arch & { game_id: string }, res, hm,
    arches: async (ids) => {
      const { data } = await db.from("archetypes").select("id, slug, name").in("id", ids);
      return new Map(((data ?? []) as Arch[]).map((x) => [x.id, x]));
    },
    majorResults: async (from, to) => {
      const { count } = await db.from("results").select("id, events!inner(game_id, tier, start_date, deleted_at)", { count: "exact", head: true })
        .is("deleted_at", null).not("archetype_id", "is", null).eq("events.game_id", game).in("events.tier", major).is("events.deleted_at", null)
        .gt("events.start_date", from).lte("events.start_date", to);
      return count;
    },
  };
}

function heroMem(d: GameData, archetypeId: string): HeroSrc {
  const f = needFull(d);
  const a = d.arch.get(archetypeId);
  if (!a) return { H: null, res: [], hm: [], arches: () => resolved(new Map()), majorResults: () => resolved(null) };
  const major = gameConfig(d.game).major.tiers;
  const res: HeroSrc["res"] = [];
  for (const r of f.resByArch.get(archetypeId) ?? []) {
    const e = d.raw.get(r.event_id);
    if (e) res.push({ ...r, events: { ...e, game_id: d.game }, archetypes: a, players: f.people.get(r.player_id) ?? null });
  }
  return {
    H: { ...a, game_id: d.game }, res, hm: (f.mByArch.get(archetypeId) ?? []) as HMatch[],
    arches: () => resolved(d.arch),
    majorResults: (from, to) => {
      const k = `major-results|${from}|${to}`;
      if (!f.memo.has(k)) {
        let n = 0;
        for (const [id, rs] of d.byEvent) {
          const e = d.raw.get(id);
          if (!e || !major.includes(e.tier) || !(e.start_date > from && e.start_date <= to)) continue;
          for (const r of rs) if (r.archetype_id) n++;
        }
        f.memo.set(k, n);
      }
      return resolved(f.memo.get(k)!);
    },
  };
}

/** Facts about one hero (archetype). Pass its game loaded with { full: true } to work them out without queries. */
export async function heroFacts(db: Db, archetypeId: string, data?: GameData): Promise<Fact[]> {
  const src = data ? heroMem(data, archetypeId) : await heroDb(db, archetypeId);
  if (!src.H) return [];
  const H = src.H, game = H.game_id, c = gameConfig(game), major = [...c.major.tiers];
  const self = `/${game}/archetypes/${H.slug}`;
  const out: Fact[] = [];
  const add = (f: Omit<Fact, "scope">) => out.push({ ...f, scope: "hero" });
  const t = today();
  const { res, hm } = src;

  let mirrors = 0;
  const vs = new Map<string, { y: string; wins: number; losses: number; draws: number }>();
  for (const m of hm) {
    if (m.archetype_a === m.archetype_b) { mirrors++; continue; }
    const mine = m.archetype_a === archetypeId, y = mine ? m.archetype_b : m.archetype_a;
    const c = vs.get(y) ?? { y, wins: 0, losses: 0, draws: 0 };
    if (!m.winner) c.draws++; else if ((m.winner === m.player_a) === mine) c.wins++; else c.losses++;
    vs.set(y, c);
  }
  const rs = res.filter((r) => r.events.start_date && r.events.start_date <= t && !isSide(r.events.name)).sort((x, y) => x.events.start_date.localeCompare(y.events.start_date));
  const majorEvs = new Set(dedupe(rs.filter((r) => isMajor(major, r.events)).map((r) => r.events)).map((e) => e.id));
  const majors = rs.filter((r) => majorEvs.has(r.event_id));

  // matchups
  const cells = [...vs.values()].filter((m) => m.wins + m.losses >= 30);
  if (cells.length >= 2) {
    const rate = (m: { wins: number; losses: number }) => m.wins / (m.wins + m.losses);
    const best = cells.reduce((x, y) => (rate(y) > rate(x) ? y : x)), worst = cells.reduce((x, y) => (rate(y) < rate(x) ? y : x));
    const nm = await src.arches([best.y, worst.y]);
    const B = nm.get(best.y), W = nm.get(worst.y);
    if (B && rate(best) > 0.5) add({ key: "best-matchup", kind: "best-matchup", category: "Matchups", weight: 4, href: self,
      text: `${poss(H.name)} best matchup with 30 or more matches is ${B.name}: ${pct(best.wins, best.wins + best.losses)}% wins (${best.wins}-${best.losses}).` });
    if (W && rate(worst) < 0.5) add({ key: "worst-matchup", kind: "worst-matchup", category: "Matchups", weight: 4, href: self,
      text: `${poss(H.name)} hardest matchup with 30 or more matches is ${W.name}: ${pct(worst.wins, worst.wins + worst.losses)}% wins (${worst.wins}-${worst.losses}).` });
  }

  // mirror rate
  if (hm.length >= 100 && mirrors > 0) {
    add({ key: "mirror-rate", kind: "mirror-rate", category: "Matchups", weight: 2, href: self,
      text: `${pct(mirrors, hm.length)}% of ${poss(H.name)} recorded matches are mirrors: ${num(mirrors)} of ${num(hm.length)}.` });
  }

  // first and latest major win
  const wins = majors.filter((r) => r.placement === 1);
  if (wins.length) {
    const f = wins[0];
    add({ key: "first-major-win", kind: "hero-first-win", category: "Wins", weight: 3, href: `/${game}/events/${f.events.slug}`,
      text: `${poss(H.name)} first major win came at ${f.events.name} in ${monthYear(f.events.start_date)}${f.players ? `, played by ${f.players.name}` : ""}. It has ${wins.length} major ${wins.length === 1 ? "win" : "wins"} on record.` });
    const l = wins[wins.length - 1];
    if (wins.length >= 2) add({ key: "latest-major-win", kind: "hero-latest-win", category: "Wins", weight: 1, href: `/${game}/events/${l.events.slug}`,
      text: `${poss(H.name)} most recent major win: ${l.players?.name ?? "unknown"} at ${l.events.name}, ${longDate(l.events.start_date)}.` });
  }

  // best pilot
  const pw: Tally<string> = new Map(), pt: Tally<string> = new Map();
  for (const r of majors) { if (r.placement === 1) bump(pw, r.player_id); if (r.placement != null && r.placement <= 8) bump(pt, r.player_id); }
  const lw = leaders(pw), lt = leaders(pt);
  const pilot = (id: string) => majors.find((r) => r.player_id === id)?.players;
  if (lw && lw.n >= 2 && lw.ids.length === 1) {
    const p = pilot(lw.ids[0]);
    if (p) add({ key: "top-pilot-wins", kind: "hero-top-pilot", category: "Players", weight: 3, href: `/players/${p.slug}`,
      text: `${p.name} has won ${lw.n} major events with ${H.name}, more than any other player.` });
  } else if (lt && lt.n >= 3 && lt.ids.length === 1) {
    const p = pilot(lt.ids[0]);
    if (p) add({ key: "top-pilot-top8", kind: "hero-top-pilot", category: "Players", weight: 3, href: `/players/${p.slug}`,
      text: `${p.name} has made ${lt.n} major top 8s with ${H.name}, more than any other player.` });
  }

  // share of major results, last 4 months against the 4 before
  const d0 = new Date(Date.parse(t) - 120 * 86400000).toISOString().slice(0, 10), d1 = new Date(Date.parse(t) - 240 * 86400000).toISOString().slice(0, 10);
  const [now, before] = await Promise.all([src.majorResults(d0, t), src.majorResults(d1, d0)]);
  const mine = (from: string, to: string) => majors.filter((r) => r.events.start_date > from && r.events.start_date <= to).length;
  const a1 = mine(d0, t), a0 = mine(d1, d0);
  if (now && before && now >= 200 && before >= 200 && a1 + a0 >= 20) {
    const s1 = (100 * a1) / now, s0 = (100 * a0) / before;
    if (Math.abs(s1 - s0) >= 1) add({ key: "share-trend", kind: "share-trend", category: "Meta", weight: 3, href: `/${game}/meta`,
      text: `${H.name} made up ${s1.toFixed(1)}% of recorded major results in the last 4 months, ${s1 > s0 ? "up" : "down"} from ${s0.toFixed(1)}% in the 4 months before.` });
  }
  return out;
}

// ---------- event scope ----------

type ERes = Res & { players: Person | null; archetypes: Arch | null };
type EMatch = { stage: string; round: number | null; player_a: string; player_b: string | null; winner: string | null; result: string | null };
type EventSrc = {
  E: (Ev & { game_id: string }) | null;
  res: ERes[]; ms: EMatch[];
  /** rating after this event, high to low */
  post: { player_id: string; rating: number }[];
  /** the player's earlier major wins in this game, second imports counted once */
  prevMajorWins: (playerId: string, before: string) => Promise<number>;
  /** earlier main-event winners at this tier, with their country */
  priorTierWinners: (tier: string, before: string) => Promise<{ country: string | null }[]>;
  /** date of the hero's first recorded event */
  heroDebut: (archetypeId: string) => Promise<string | null>;
  /** major events the hero won before this date */
  heroPrevWins: (archetypeId: string, before: string) => Promise<number>;
  /** rating_history rows before a date, newest first for each player */
  history: (ids: string[], before: string) => Promise<RatingRow[]>;
};

async function eventDb(db: Db, eventId: string): Promise<EventSrc> {
  const none: EventSrc = { E: null, res: [], ms: [], post: [], prevMajorWins: async () => 0, priorTierWinners: async () => [], heroDebut: async () => null, heroPrevWins: async () => 0, history: async () => [] };
  const { data: e } = await db.from("events").select("id, slug, name, tier, start_date, player_count, country, prize_payouts, game_id").eq("id", eventId).is("deleted_at", null).maybeSingle();
  if (!e || !e.start_date) return none;
  const E = e as Ev & { game_id: string };
  const game = E.game_id, major = [...gameConfig(game).major.tiers];
  const [res, { data: mrows }, { data: post }] = await Promise.all([
    all<ERes>(() => db.from("results").select("player_id, event_id, archetype_id, placement, wins, losses, draws, prize_usd, players(id, slug, name, country), archetypes(id, slug, name)")
      .eq("event_id", eventId).is("deleted_at", null).order("id")),
    db.from("matches").select("stage, round, player_a, player_b, winner, result").eq("event_id", eventId).is("deleted_at", null).limit(5000),
    db.from("rating_history").select("player_id, rating").eq("event_id", eventId).order("rating", { ascending: false }).limit(1000),
  ]);
  return {
    E, res, ms: (mrows ?? []) as EMatch[], post: (post ?? []) as EventSrc["post"],
    prevMajorWins: async (playerId, before) => {
      const { data: prev } = await db.from("results").select("event_id, events!inner(name, tier, start_date, game_id, deleted_at)").eq("player_id", playerId).eq("placement", 1)
        .is("deleted_at", null).eq("events.game_id", game).in("events.tier", major).is("events.deleted_at", null).lt("events.start_date", before);
      return dedupe(((prev ?? []) as any[]).filter((r) => !isSide(r.events.name) && isMajor(major, r.events)).map((r) => r.events)).length;
    },
    priorTierWinners: async (tier, before) => {
      const { data: prior } = await db.from("results").select("event_id, players(country), events!inner(name, tier, start_date, game_id, deleted_at)").eq("placement", 1)
        .is("deleted_at", null).eq("events.game_id", game).eq("events.tier", tier).is("events.deleted_at", null).lt("events.start_date", before);
      return ((prior ?? []) as any[]).filter((r) => !isSide(r.events.name)).map((r) => ({ country: r.players?.country ?? null }));
    },
    heroDebut: async (archetypeId) => {
      const { data: seen } = await db.from("events").select("start_date, name, results!inner(archetype_id)").eq("game_id", game).is("deleted_at", null).eq("results.archetype_id", archetypeId).not("start_date", "is", null).order("start_date").limit(1);
      return ((seen ?? [])[0] as { start_date: string } | undefined)?.start_date ?? null;
    },
    heroPrevWins: async (archetypeId, before) => {
      const { data: won } = await db.from("events").select("start_date, name, results!inner(archetype_id, placement)").eq("game_id", game).is("deleted_at", null).in("tier", major).eq("results.archetype_id", archetypeId).eq("results.placement", 1)
        .lt("start_date", before).limit(50);
      return ((won ?? []) as { name: string }[]).filter((x) => !isSide(x.name) && !/road to nationals/i.test(x.name)).length;
    },
    history: async (ids, before) => {
      const out: RatingRow[] = [];
      for (let i = 0; i < ids.length; i += 25) {
        const { data } = await db.from("rating_history").select("player_id, rating, rd, played_on").eq("game_id", game).in("player_id", ids.slice(i, i + 25))
          .lt("played_on", before).order("played_on", { ascending: false }).limit(1000);
        out.push(...((data ?? []) as RatingRow[]));
      }
      return out;
    },
  };
}

function eventMem(d: GameData, eventId: string): EventSrc {
  const f = needFull(d);
  const e = d.raw.get(eventId);
  const major = gameConfig(d.game).major.tiers;
  const res: ERes[] = (d.byEvent.get(eventId) ?? []).map((r) => ({ ...r, players: f.people.get(r.player_id) ?? null, archetypes: (r.archetype_id && d.arch.get(r.archetype_id)) || null }));
  const winsAt = (pred: (e: Ev) => boolean) => {
    const out: { r: Res; e: Ev }[] = [];
    for (const [id, rs] of d.byEvent) {
      const x = d.raw.get(id);
      if (x && pred(x)) for (const r of rs) if (r.placement === 1) out.push({ r, e: x });
    }
    return out;
  };
  return {
    E: e ? { ...e, game_id: d.game } : null, res, ms: f.mByEvent.get(eventId) ?? [],
    post: [...(f.histByEvent.get(eventId) ?? [])].sort((a, b) => Number(b.rating) - Number(a.rating)),
    prevMajorWins: (playerId, before) => resolved(dedupe((f.resByPlayer.get(playerId) ?? [])
      .filter((r) => r.placement === 1).map((r) => d.raw.get(r.event_id)!)
      .filter((x) => x.start_date < before && !isSide(x.name) && isMajor(major, x))).length),
    priorTierWinners: (tier, before) => resolved(winsAt((x) => x.tier === tier && x.start_date < before && !isSide(x.name))
      .map(({ r }) => ({ country: f.people.get(r.player_id)?.country ?? null }))),
    heroDebut: (archetypeId) => {
      let first: string | null = null;
      for (const r of f.resByArch.get(archetypeId) ?? []) { const s = d.raw.get(r.event_id)!.start_date; if (!first || s < first) first = s; }
      return resolved(first);
    },
    heroPrevWins: (archetypeId, before) => resolved(new Set((f.resByArch.get(archetypeId) ?? []).filter((r) => {
      if (r.placement !== 1) return false;
      const x = d.raw.get(r.event_id)!;
      return major.includes(x.tier) && x.start_date < before && !isSide(x.name) && !/road to nationals/i.test(x.name);
    }).map((r) => r.event_id)).size),
    history: (ids, before) => resolved(ids.flatMap((id) => (f.histByPlayer.get(id) ?? []).filter((h) => h.played_on < before))),
  };
}

/** Facts about one event. Pass its game loaded with { full: true } to work them out without queries. */
export async function eventFacts(db: Db, eventId: string, data?: GameData): Promise<Fact[]> {
  const src = data ? eventMem(data, eventId) : await eventDb(db, eventId);
  if (!src.E || !src.E.start_date) return [];
  const E = src.E;
  const game = E.game_id, c = gameConfig(game), major = [...c.major.tiers], big = isMajor(major, E);
  const self = `/${game}/events/${E.slug}`;
  const out: Fact[] = [];
  const add = (f: Omit<Fact, "scope">) => out.push({ ...f, scope: "event" });

  const res = src.res;
  const ms = src.ms.filter((m) => m.player_b && m.result !== "bye");
  const byPlayer = new Map(res.map((r) => [r.player_id, r]));
  const name = (id: string) => byPlayer.get(id)?.players?.name;
  const w = res.find((r) => r.placement === 1);
  const one = tierWord(E.tier);

  if (w?.players) {
    const W = w.players;
    // winner's major wins before this one
    if (big) {
      const n = await src.prevMajorWins(w.player_id, E.start_date);
      add({ key: "winner-major-count", kind: "winner-nth-major", category: "Winner", weight: n === 0 ? 3 : n >= 2 ? 3 : 2, href: `/players/${W.slug}`,
        text: n === 0 ? `This was ${poss(W.name)} first major win.` : `This was ${poss(W.name)} ${ordinal(n + 1)} major win.` });
    }

    // first winner from their country at this tier (not nationals: each country has its own)
    if (W.country && TIER_WORDS[E.tier] && big && !/^nationals?$/.test(E.tier)) {
      const pr = await src.priorTierWinners(E.tier, E.start_date);
      if (pr.length >= 5 && !pr.some((r) => r.country === W.country)) {
        add({ key: "first-from-country", kind: "first-country-win", category: "Winner", weight: 5, href: `/${game}/series/${E.tier}`,
          text: `${W.name} is the first player from ${country(W.country)} to win ${article(one)} ${one}, after ${pr.length} earlier editions.` });
      }
    }

    // lost the first match and still won
    const first = ms.find((m) => m.round === 1 && m.stage === "swiss" && (m.player_a === w.player_id || m.player_b === w.player_id));
    if (first?.winner && first.winner !== w.player_id) {
      add({ key: "winner-lost-round-1", kind: "round-one-comeback", category: "Winner", weight: 4, href: `${self}#rounds`,
        text: `${W.name} lost round 1${name(first.winner) ? ` to ${name(first.winner)}` : ""} and still won the event.` });
    }

    // path through the top cut
    const cut = ms.filter((m) => m.stage === "top_cut" && (m.player_a === w.player_id || m.player_b === w.player_id) && m.winner === w.player_id)
      .sort((a, b) => (a.round ?? 0) - (b.round ?? 0));
    const beat = cut.map((m) => {
      const o = m.player_a === w.player_id ? m.player_b! : m.player_a, r = byPlayer.get(o);
      return r?.players ? `${r.players.name}${r.archetypes ? ` (${r.archetypes.name})` : ""}` : null;
    });
    if (cut.length >= 2 && beat.every(Boolean)) {
      add({ key: "winner-path", kind: "winner-path", category: "Winner", weight: 3, href: `${self}#rounds`,
        text: `${poss(W.name)} path through the top cut: beat ${and(beat as string[])}.` });
    }

    // newest hero to win
    if (w.archetypes && big) {
      const A = w.archetypes;
      const [debut, prevWins] = await Promise.all([src.heroDebut(A.id), src.heroPrevWins(A.id, E.start_date)]);
      const gap = debut ? days(debut, E.start_date) : null;
      if (gap != null && gap <= 90) {
        add({ key: "new-hero-win", kind: "new-hero-win", category: cap(c.unit), weight: 4, href: `/${game}/archetypes/${A.slug}`,
          text: gap === 0 ? `${A.name} won here at its first recorded event.` : `${A.name} won here ${gap} days after its first recorded event.` });
      } else if (prevWins === 0) {
        add({ key: "hero-first-major", kind: "hero-first-major", category: cap(c.unit), weight: 4, href: `/${game}/archetypes/${A.slug}`,
          text: `This was ${poss(A.name)} first major win.` });
      }
    }
  }

  // undefeated Swiss
  const clean = res.filter((r) => r.wins != null && r.wins >= 5 && r.losses === 0 && r.players);
  if (clean.length && clean.length <= 3) {
    add({ key: "undefeated-swiss", kind: "undefeated-swiss", category: "Swiss", weight: 3, href: self,
      text: clean.length === 1
        ? `${clean[0].players!.name} finished the Swiss without a loss (${record(clean[0].wins!, 0, clean[0].draws)}).`
        : `${clean.length} players finished the Swiss without a loss: ${and(clean.map((r) => `${r.players!.name} (${record(r.wins!, 0, r.draws)})`))}.` });
  }

  // most played hero in the field, and how it converted
  const known = res.filter((r) => r.archetypes);
  if (res.length >= 32 && known.length >= 0.8 * res.length && (!E.player_count || res.length >= 0.8 * E.player_count)) {
    const m: Tally<string> = new Map();
    for (const r of known) bump(m, r.archetypes!.id);
    const l = leaders(m);
    if (l && l.ids.length === 1) {
      const A = known.find((r) => r.archetypes!.id === l.ids[0])!.archetypes!;
      const top = res.filter((r) => r.placement != null && r.placement <= 8);
      const k = top.filter((r) => r.archetypes?.id === A.id).length;
      if (top.length >= 8) add({ key: "field-leader", kind: "field-most-played", category: "Field", weight: 2, href: self,
        text: `${A.name} was the most played ${c.unit} here: ${l.n} of ${known.length} players. ${k === 0 ? "None" : k} made the top 8.` });
    }
  }

  // one hero filling the top 8
  const top8 = res.filter((r) => r.placement != null && r.placement <= 8 && r.archetypes);
  if (top8.length >= 8) {
    const m: Tally<string> = new Map();
    for (const r of top8) bump(m, r.archetypes!.id);
    const l = leaders(m);
    if (l && l.n >= 4 && l.ids.length === 1) {
      const A = top8.find((r) => r.archetypes!.id === l.ids[0])!.archetypes!;
      add({ key: "top8-lockout", kind: "hero-top8-lockout", category: "Field", weight: 3, href: self, text: `${l.n} of the top 8 played ${A.name}.` });
    }
  }

  // biggest upset by rating going in
  const rated = src.post;
  if (ms.length && rated.length >= 16) {
    const favourites = new Set(rated.slice(0, 30).map((r) => r.player_id));
    const lostTo = ms.filter((m) => m.winner && favourites.has(m.winner === m.player_a ? m.player_b! : m.player_a));
    const ids = [...new Set(lostTo.flatMap((m) => [m.player_a, m.player_b!]))];
    const pre = ratingsGoingIn(await src.history(ids, E.start_date));
    let up = { gap: 0, m: null as EMatch | null };
    for (const m of lostTo) {
      const loser = m.winner === m.player_a ? m.player_b! : m.player_a;
      const rw = pre.get(m.winner!), rl = pre.get(loser);
      if (rw != null && rl != null && !isNaN(rw) && !isNaN(rl) && rl - rw > up.gap) up = { gap: rl - rw, m };
    }
    if (up.m && up.gap >= 150) {
      const m = up.m, loser = m.winner === m.player_a ? m.player_b! : m.player_a;
      const wn = name(m.winner!), ln = name(loser);
      if (wn && ln) add({ key: "biggest-upset", kind: "rating-upset", category: "Matches", weight: 4, href: `${self}#rounds`,
        text: `Biggest upset by rating: ${wn} (${Math.round(pre.get(m.winner!)!)}) beat ${ln} (${Math.round(pre.get(loser)!)}) in ${m.stage === "top_cut" ? "the top cut" : `round ${m.round}`}, a gap of ${Math.round(up.gap)} points going in.` });
    }
  }
  return out;
}

// ---------- picking ----------

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) + 1) / 4294967297;
}

/** n facts, weighted, the same all day for the same salt (so cached pages stay stable), different tomorrow. */
export function pickDaily(facts: Fact[], n: number, salt = "", date = today()): Fact[] {
  return facts.map((f) => ({ f, k: Math.pow(hash(`${date}|${salt}|${f.key}`), 1 / Math.max(f.weight, 0.1)) }))
    .sort((a, b) => b.k - a.k).slice(0, n).map((x) => x.f);
}
