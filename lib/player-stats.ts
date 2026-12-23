// Player page breakdowns built from rows the page already loads (results, matches, rating history).
// Pure, relative imports only, so lib/player-stats.test.ts runs under plain node.
import { record, side, type Match } from "./h2h.ts";
import { roundLabel } from "./bracket.ts";

type Hero = { slug: string; name: string };
type Opp = { slug: string; name: string; country: string | null };

export type Round = { id: string; label: string; short: string; swiss: number | null; opp: Opp | null; oppHero: Hero | null; outcome: "W" | "L" | "D" };

/**
 * Top-cut round names from the player's final placing: 1st/2nd went out in (or won) the final,
 * 3rd-4th the semis, 5th-8th the quarters. Earlier cut matches step back from there. Unknown
 * placing: plain "Top cut".
 */
export function cutLabels(n: number, placement: number | null | undefined): string[] {
  const last = placement == null ? null : placement <= 2 ? 0 : placement <= 4 ? 1 : placement <= 8 ? 2 : placement <= 16 ? 3 : placement <= 32 ? 4 : null;
  return Array.from({ length: n }, (_, i) => (last == null ? "Top cut" : roundLabel(last + (n - 1 - i))));
}

const SHORT: Record<string, string> = { Final: "Final", Semifinals: "SF", Quarterfinals: "QF", "Top cut": "Cut" };

/** The player's rounds at each event, keyed by event slug: Swiss in order, then the top cut. */
export function roundsByEvent(matches: Match[], me: string, placementBySlug: Map<string, number | null>): Map<string, Round[]> {
  const by = new Map<string, Match[]>();
  for (const m of matches) by.set(m.events.slug, [...(by.get(m.events.slug) ?? []), m]);
  const out = new Map<string, Round[]>();
  for (const [slug, ms] of by) {
    const swiss = ms.filter((m) => m.stage !== "top_cut").sort((a, b) => (a.round ?? 0) - (b.round ?? 0));
    const cut = ms.filter((m) => m.stage === "top_cut").sort((a, b) => (a.round ?? 0) - (b.round ?? 0));
    const labels = cutLabels(cut.length, placementBySlug.get(slug));
    const row = (m: Match, label: string): Round => {
      const s = side(m, me);
      return { id: m.id, label, short: SHORT[label] ?? label.replace(/^Round of /, "Top "), swiss: m.stage === "top_cut" ? null : m.round, opp: s.opp, oppHero: s.oppHero, outcome: s.outcome };
    };
    out.set(slug, [...swiss.map((m) => row(m, m.round != null ? `R${m.round}` : "Swiss")), ...cut.map((m, i) => row(m, labels[i]))]);
  }
  return out;
}

/**
 * A finish for a result with no placing (Callings and Showdowns publish standings for Day 2 only):
 * the record from the player's matches, and day1 when the event's Swiss went past their last round.
 */
export function finishFromMatches(rounds: Round[], lastSwissRound: number | null | undefined) {
  if (!rounds.length) return null;
  const r = record(rounds);
  const mine = Math.max(0, ...rounds.map((x) => x.swiss ?? 0));
  return { record: r.text, day1: lastSwissRound != null && mine > 0 && lastSwissRound > mine };
}

export type HeroLine = { game: string; hero: Hero; n: number; w: number; l: number; d: number; pct: number | null };

/** Record against each opponent hero, most matches first. Matches with no opponent hero are left out. */
export function heroRecord(matches: Match[], me: string): HeroLine[] {
  const by = new Map<string, HeroLine>();
  for (const m of matches) {
    const s = side(m, me);
    if (!s.oppHero) continue;
    const k = `${m.events.game_id}/${s.oppHero.slug}`;
    const h = by.get(k) ?? { game: m.events.game_id, hero: s.oppHero, n: 0, w: 0, l: 0, d: 0, pct: null };
    h.n++;
    if (s.outcome === "W") h.w++; else if (s.outcome === "L") h.l++; else h.d++;
    by.set(k, h);
  }
  return [...by.values()]
    .map((h) => ({ ...h, pct: h.w + h.l ? Math.round((100 * h.w) / (h.w + h.l)) : null }))
    .sort((a, b) => b.n - a.n || b.w - a.w || a.hero.name.localeCompare(b.hero.name));
}

export type RatedMeet = { opp: Opp; oppId: string; rating: number; event: Match["events"] };

/**
 * The highest-rated opponents beaten and the lowest-rated opponents lost to, one line per opponent
 * (their most recent such match). `ratings` holds only listed ratings, keyed `${game_id}/${player_id}`.
 */
export function ratedMeets(matches: Match[], me: string, ratings: Map<string, number>, n = 5) {
  const pick = (outcome: "W" | "L") => {
    const seen = new Map<string, RatedMeet>();
    const newestFirst = [...matches].sort((a, b) => (b.events.start_date ?? "").localeCompare(a.events.start_date ?? ""));
    for (const m of newestFirst) {
      const s = side(m, me);
      if (s.outcome !== outcome || !s.oppId || !s.opp || seen.has(s.oppId)) continue;
      const rating = ratings.get(`${m.events.game_id}/${s.oppId}`);
      if (rating == null) continue;
      seen.set(s.oppId, { opp: s.opp, oppId: s.oppId, rating, event: m.events });
    }
    return [...seen.values()];
  };
  return {
    wins: pick("W").sort((a, b) => b.rating - a.rating).slice(0, n),
    losses: pick("L").sort((a, b) => a.rating - b.rating).slice(0, n),
  };
}

/** Opponent ids, for the one ratings read. */
export const opponentIds = (matches: Match[], me: string): string[] =>
  [...new Set(matches.map((m) => side(m, me).oppId).filter((x): x is string => !!x))];

export const chunk = <T,>(xs: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(xs.length / size) }, (_, i) => xs.slice(i * size, (i + 1) * size));

/** What the split and season helpers need from a result row. */
export type ResultLite = {
  placement: number | null;
  prize: number;
  events: { slug: string; game_id: string; start_date: string | null; formats?: { label: string } | null };
};

type Tally = { events: number; tops: number; wins: number; w: number; l: number; d: number; pct: number | null; text: string };

function tally(rs: ResultLite[], ms: Match[], me: string): Tally {
  const r = record(ms.map((m) => side(m, me)));
  return {
    events: rs.length,
    tops: rs.filter((x) => x.placement != null && x.placement <= 8).length,
    wins: rs.filter((x) => x.placement === 1).length,
    w: r.w, l: r.l, d: r.d, pct: ms.length ? r.pct : null, text: ms.length ? r.text : "",
  };
}

export type FormatLine = Tally & { game: string; label: string };

/** Per format: events, top 8s, wins and match record from matches at events in that format. Most events first. */
export function formatSplit(results: ResultLite[], matches: Match[], me: string): FormatLine[] {
  const fmtOf = new Map<string, string>();
  const rs = new Map<string, ResultLite[]>();
  for (const r of results) {
    const label = r.events.formats?.label;
    if (!label) continue;
    const k = `${r.events.game_id}/${label}`;
    fmtOf.set(r.events.slug, k);
    rs.set(k, [...(rs.get(k) ?? []), r]);
  }
  const ms = new Map<string, Match[]>();
  for (const m of matches) {
    const k = fmtOf.get(m.events.slug);
    if (k) ms.set(k, [...(ms.get(k) ?? []), m]);
  }
  return [...rs.entries()]
    .map(([k, list]) => ({ ...tally(list, ms.get(k) ?? [], me), game: list[0].events.game_id, label: list[0].events.formats!.label }))
    .sort((a, b) => b.events - a.events || b.tops - a.tops || a.label.localeCompare(b.label));
}

export type SeasonLine = Tally & { year: number; winnings: number; rating: number | null };

/**
 * One line per year with a result or a match, newest first. `hist` is one game's rating history;
 * the rating is the last one on or before 31 Dec of that year (carried over a year with no rated events).
 */
export function seasonLines(results: ResultLite[], matches: Match[], me: string, hist: { rating: number | string; played_on: string | null }[] = []): SeasonLine[] {
  const yearOf = (d: string | null | undefined) => (d && /^\d{4}/.test(d) ? Number(d.slice(0, 4)) : null);
  const years = new Set<number>();
  for (const r of results) { const y = yearOf(r.events.start_date); if (y) years.add(y); }
  for (const m of matches) { const y = yearOf(m.events.start_date); if (y) years.add(y); }
  const h = hist.filter((x) => x.played_on).sort((a, b) => a.played_on!.localeCompare(b.played_on!));
  return [...years].sort((a, b) => b - a).map((year) => {
    const rs = results.filter((r) => yearOf(r.events.start_date) === year);
    const ms = matches.filter((m) => yearOf(m.events.start_date) === year);
    const end = `${year}-12-31`;
    const last = h.filter((x) => x.played_on! <= end).at(-1);
    return {
      year, ...tally(rs, ms, me),
      winnings: rs.reduce((s, r) => s + r.prize, 0),
      rating: last ? Math.round(Number(last.rating)) : null,
    };
  });
}
