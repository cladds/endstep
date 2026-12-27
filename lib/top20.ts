// The Endstep Top 20 of a season: a points ranking from major finishes, a match win rate bonus and a
// small end-of-season rating tiebreak, plus the generated case for each player and the countdown dates.
// Pure, relative imports only, so lib/top20.test.ts runs under plain node.
import { a, t, aPct, count, hash, eventName, finishVerb, isMainEvent, num, pick, shortHero, surname, the, upper, type Part, type Sentence } from "./story.ts";

/** Points for winning each tier. Other games fall back by position in their major list. */
export const TIER_POINTS: Record<string, number> = {
  world_championship: 100, pro_tour: 70, nationals: 32, calling: 30, battle_hardened: 12, showdown: 8,
};
const FALLBACK_POINTS = [100, 70, 32, 30, 12, 8];
/** Share of the winner's points for each finish: [best placing in the band, share]. */
export const PLACE_SHARE: [number, number][] = [[1, 1], [2, 0.7], [4, 0.5], [8, 0.35], [16, 0.15], [32, 0.07]];
/** Match bonus: points per percentage point above (or below) 50%, for players with enough recorded matches. */
export const MATCH_MIN = 20;
export const MATCH_WEIGHT = 0.5;
/** Rating tiebreak: points per 100 rating above 1500 at the end of the season. */
export const RATING_BASE = 1500;
export const RATING_WEIGHT = 0.5;
export const TOP_N = 20;

export const tierPoints = (tier: string, tiers: string[]) =>
  TIER_POINTS[tier] ?? FALLBACK_POINTS[tiers.indexOf(tier)] ?? 0;

export function placeShare(p: number | null): number {
  if (p == null || p < 1) return 0;
  for (const [cut, share] of PLACE_SHARE) if (p <= cut) return share;
  return 0;
}

export const finishPoints = (tier: string, placement: number | null, tiers: string[]) =>
  Math.round(tierPoints(tier, tiers) * placeShare(placement) * 10) / 10;

export const matchPoints = (w: number, l: number) =>
  w + l >= MATCH_MIN ? Math.round(((100 * w) / (w + l) - 50) * MATCH_WEIGHT * 10) / 10 : 0;

export const ratingPoints = (r: number | null) => (r == null ? 0 : Math.round(((r - RATING_BASE) / 100) * RATING_WEIGHT * 10) / 10);

export type TopPlayer = { id: string; slug: string; name: string; country: string | null };
export type TopEvent = { id: string; slug: string; name: string; start_date: string; tier: string; player_count: number | null };
export type TopResult = { placement: number; player: TopPlayer; hero: { slug: string; name: string } | null; event: TopEvent };
export type TopMatch = { player_a: string; player_b: string | null; winner: string | null; stage: string };

export type Finish = { event: TopEvent; placement: number; hero: TopResult["hero"]; points: number };
export type Ranked = {
  rank: number; player: TopPlayer; total: number;
  finishPts: number; matchPts: number; ratingPts: number;
  tops: number; wins: number; finishes: Finish[]; best: Finish | null;
  hero: { slug: string; name: string; n: number } | null;
  matches: { w: number; l: number; d: number; pct: number | null; cutW: number; cutL: number };
  rating: number | null;
};

/** Finish points for every player with a top-32 result at a major main event. */
export function finishTotals(results: TopResult[], tiers: string[]) {
  const by = new Map<string, { player: TopPlayer; finishes: Finish[] }>();
  for (const r of results) {
    if (!tiers.includes(r.event.tier) || !isMainEvent(r.event.name)) continue;
    const points = finishPoints(r.event.tier, r.placement, tiers);
    if (!points) continue;
    const x = by.get(r.player.id) ?? { player: r.player, finishes: [] };
    x.finishes.push({ event: r.event, placement: r.placement, hero: r.hero, points });
    by.set(r.player.id, x);
  }
  return [...by.values()].map((x) => ({ ...x, points: Math.round(x.finishes.reduce((s, f) => s + f.points, 0) * 10) / 10 }))
    .sort((a, b) => b.points - a.points);
}

/** The full ranking: finish points, match bonus and rating tiebreak, best first. */
export function rankSeason(input: {
  results: TopResult[]; tiers: string[];
  matches?: TopMatch[]; ratings?: Map<string, number>;
  n?: number;
}): Ranked[] {
  const base = finishTotals(input.results, input.tiers);
  const rec = new Map<string, Ranked["matches"]>();
  for (const m of input.matches ?? []) {
    if (!m.player_b) continue;
    for (const me of [m.player_a, m.player_b]) {
      const r = rec.get(me) ?? { w: 0, l: 0, d: 0, pct: null, cutW: 0, cutL: 0 };
      const cut = m.stage === "top_cut";
      if (m.winner === me) { r.w++; if (cut) r.cutW++; }
      else if (m.winner) { r.l++; if (cut) r.cutL++; }
      else r.d++;
      rec.set(me, r);
    }
  }
  const ranked = base.map((x) => {
    const m = rec.get(x.player.id) ?? { w: 0, l: 0, d: 0, pct: null, cutW: 0, cutL: 0 };
    m.pct = m.w + m.l ? Math.round((100 * m.w) / (m.w + m.l)) : null;
    const rating = input.ratings?.get(x.player.id) ?? null;
    const matchPts = matchPoints(m.w, m.l), ratingPts = ratingPoints(rating);
    const finishes = [...x.finishes].sort((a, b) => b.points - a.points || a.placement - b.placement || a.event.start_date.localeCompare(b.event.start_date));
    const tops = finishes.filter((f) => f.placement <= 8);
    const heroes = new Map<string, { slug: string; name: string; n: number }>();
    for (const f of tops.length ? tops : finishes) {
      if (!f.hero) continue;
      const k = shortHero(f.hero.name);
      const h = heroes.get(k) ?? { ...f.hero, n: 0 };
      h.n++; heroes.set(k, h);
    }
    return {
      rank: 0, player: x.player, total: Math.round((x.points + matchPts + ratingPts) * 10) / 10,
      finishPts: x.points, matchPts, ratingPts,
      tops: tops.length, wins: tops.filter((f) => f.placement === 1).length,
      finishes, best: finishes[0] ?? null,
      hero: [...heroes.values()].sort((a, b) => b.n - a.n)[0] ?? null,
      matches: m, rating,
    };
  });
  ranked.sort((a, b) => b.total - a.total || b.wins - a.wins || b.tops - a.tops || a.player.name.localeCompare(b.player.name));
  return ranked.slice(0, input.n ?? TOP_N).map((r, i) => ({ ...r, rank: i + 1 }));
}

/**
 * Locked orders, best first, by player slug. Once a countdown starts the list must not move when a late
 * result lands, so paste the order here (scripts print it; see the report) before the start date.
 */
export const FROZEN: Record<string, string[]> = {};

/** The locked order for a season, or the computed one. Players in the lock keep their computed stats. */
export function applyFrozen(ranked: Ranked[], slugs: string[] | undefined): Ranked[] {
  if (!slugs?.length) return ranked.slice(0, TOP_N).map((r, i) => ({ ...r, rank: i + 1 }));
  const by = new Map(ranked.map((r) => [r.player.slug, r]));
  return slugs.map((s) => by.get(s)).filter((r): r is Ranked => !!r).map((r, i) => ({ ...r, rank: i + 1 }));
}

// ---- the countdown ------------------------------------------------------------------------------

/** Countdown start per season: #20 shows on this date, one more each day, #1 last. Seasons not listed are fully revealed. */
export const REVEAL_START: Record<string, string> = { "fab/2026": "2027-01-05" };

/** The start date for a season, from TOP20_REVEAL (JSON, same shape as REVEAL_START) or the config above. */
export function revealStart(game: string, year: number, env?: string | null): string | null {
  let map: Record<string, string> = REVEAL_START;
  if (env) { try { map = { ...REVEAL_START, ...JSON.parse(env) }; } catch { /* bad env: keep the config */ } }
  const d = map[`${game}/${year}`];
  return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
}

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** The day an entry is revealed: #20 on the start date, #1 nineteen days later. Null: already public. */
export const revealOn = (start: string | null, rank: number, n = TOP_N) => (start ? addDays(start, n - rank) : null);
export const isRevealed = (start: string | null, rank: number, today: string, n = TOP_N) => {
  const d = revealOn(start, rank, n);
  return !d || today >= d;
};

// ---- the case for each player -------------------------------------------------------------------

/** "the France National Championship 2025", "Calling Lyon 2025", linked */
const ev = (game: string, e: TopEvent): Part[] => [t(the(e.name)), a(eventName(e.name), `/${game}/events/${e.slug}`)];

/** Two or three sentences on a player's season: best results, signature hero, match record. */
export function caseFor(r: Ranked, game: string, year: number): Sentence[] {
  const seed = (k: string) => `${year}/${r.player.slug}/${k}`;
  const sur = upper(surname(r.player.name));
  const out: Sentence[] = [];
  // lead with a win when one of the two best finishes is a win
  const [x1, x2] = r.finishes;
  const [f1, f2] = x2 && x2.placement === 1 && x1.placement !== 1 && x2.placement <= 8 ? [x2, x1] : [x1, x2];
  const verb = (f: Finish) => finishVerb(f.placement);
  if (f1 && f2 && f2.placement <= 8) {
    // "won A and B", "made the top 4 at A and the top 8 at B", "won A and reached the final of B"
    const v1 = verb(f1), v2 = verb(f2);
    const join = v1 === v2 ? " and " : v1.startsWith("made ") && v2.startsWith("made ") ? ` and ${v2.slice(5)} ` : ` and ${v2} `;
    out.push([t(`${r.player.name} ${v1} `), ...ev(game, f1.event), t(join), ...ev(game, f2.event), t(".")]);
  } else if (f1) {
    out.push([t(`${r.player.name} ${verb(f1)} `), ...ev(game, f1.event), t(".")]);
  }
  let usedSur = false;
  if (r.tops >= 2 || r.hero) {
    const h = r.hero;
    const heroPart: Part[] = h && h.n >= 2
      ? [t(", "), t(h.n === r.tops ? (h.n === 2 ? "both" : "all of them") : h.n / r.tops > 0.5 ? "most of them" : `${num(h.n)} of them`), t(" on "), a(shortHero(h.name), `/${game}/archetypes/${h.slug}`)]
      : [];
    const tops = count(r.tops, "major top 8");
    if (r.tops >= 2) {
      // the second and third sentences don't both start from the surname
      usedSur = hash(seed("tops")) % 3 !== 0;
      out.push(pick(seed("tops"), [
        [t(`That was ${tops} in ${year}`), ...heroPart, t(".")],
        [t(`${sur} made ${tops} across the year`), ...heroPart, t(".")],
        [t(`${sur} finished the year with ${tops}`), ...heroPart, t(".")],
      ]));
    } else if (h && f1?.hero) {
      usedSur = true;
      out.push([t(`${sur} played `), a(shortHero(f1.hero.name), `/${game}/archetypes/${f1.hero.slug}`), t(" there.")]);
    }
  }
  const m = r.matches;
  if (m.w + m.l >= MATCH_MIN) {
    const rec = `${m.w}-${m.l}${m.d ? `-${m.d}` : ""}`;
    const cut = m.cutW + m.cutL >= 3 ? `${m.cutW}-${m.cutL}` : null;
    const options: Sentence[] = [
      [t(`In recorded major matches ${sur} went ${rec}, ${aPct(m.pct!)} win rate${cut ? `, and ${cut} in top cuts` : ""}.`)],
      [t(`The match record at majors was ${rec} (${m.pct}%)${cut ? `, with ${cut} in top cut matches` : ""}.`)],
    ];
    out.push(usedSur ? options[1] : pick(seed("matches"), options));
  } else if (r.rating != null) {
    out.push([t(`The year ended with a rating of ${Math.round(r.rating)}.`)]);
  }
  return out.slice(0, 3);
}
