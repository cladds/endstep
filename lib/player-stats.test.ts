import { test } from "node:test";
import assert from "node:assert/strict";
import type { Match } from "./h2h.ts";
import { chunk, cutLabels, finishFromMatches, formatSplit, heroRecord, opponentIds, ratedMeets, roundsByEvent, seasonLines, type ResultLite } from "./player-stats.ts";

const ME = "me";
const ev = (slug: string, date: string, game = "fab") => ({ slug, name: slug.toUpperCase(), game_id: game, start_date: date });
let n = 0;
function m(o: { opp: string; win?: boolean | null; event: ReturnType<typeof ev>; round?: number; stage?: string; hero?: string; flip?: boolean }): Match {
  const oppP = { slug: o.opp, name: o.opp.toUpperCase(), country: "GB" };
  const meP = { slug: ME, name: "Me", country: "US" };
  const oppH = o.hero ? { slug: o.hero, name: o.hero[0].toUpperCase() + o.hero.slice(1) } : null;
  const a = o.flip ? o.opp : ME, b = o.flip ? ME : o.opp;
  return {
    id: `m${++n}`, stage: o.stage ?? "swiss", round: o.round ?? 1, player_a: a, player_b: b,
    winner: o.win == null ? null : o.win ? ME : o.opp, result: null,
    pa: o.flip ? oppP : meP, pb: o.flip ? meP : oppP,
    ha: o.flip ? oppH : null, hb: o.flip ? null : oppH,
    events: o.event,
  };
}

test("cutLabels steps back from the placing", () => {
  assert.deepEqual(cutLabels(3, 1), ["Quarterfinals", "Semifinals", "Final"]);
  assert.deepEqual(cutLabels(1, 6), ["Quarterfinals"]);
  assert.deepEqual(cutLabels(2, 3), ["Quarterfinals", "Semifinals"]);
  assert.deepEqual(cutLabels(2, null), ["Top cut", "Top cut"]);
  assert.deepEqual(cutLabels(0, 1), []);
});

test("roundsByEvent: swiss in order, then the cut, from my side", () => {
  const e = ev("cal", "2025-03-01");
  const ms = [
    m({ opp: "c", event: e, stage: "top_cut", round: 2, win: false, flip: true, hero: "dash" }),
    m({ opp: "b", event: e, round: 2, win: true, hero: "kano" }),
    m({ opp: "a", event: e, round: 1, win: null }),
    m({ opp: "d", event: e, stage: "top_cut", round: 1, win: true }),
  ];
  const r = roundsByEvent(ms, ME, new Map([["cal", 3]])).get("cal")!;
  assert.deepEqual(r.map((x) => [x.label, x.opp?.slug, x.outcome]), [["R1", "a", "D"], ["R2", "b", "W"], ["Quarterfinals", "d", "W"], ["Semifinals", "c", "L"]]);
  assert.equal(r[3].oppHero?.slug, "dash");
  assert.deepEqual(r.map((x) => x.short), ["R1", "R2", "QF", "SF"]);
});

test("finishFromMatches: record, and Day 1 when later Swiss rounds went on without them", () => {
  const e = ev("cal", "2025-03-01");
  const r = roundsByEvent([m({ opp: "a", event: e, round: 1, win: true }), m({ opp: "b", event: e, round: 2, win: false }), m({ opp: "c", event: e, round: 3, win: null })], ME, new Map()).get("cal")!;
  assert.deepEqual(finishFromMatches(r, 9), { record: "1-1-1", day1: true });
  assert.deepEqual(finishFromMatches(r, 3), { record: "1-1-1", day1: false });
  assert.deepEqual(finishFromMatches(r, null), { record: "1-1-1", day1: false });
  assert.equal(finishFromMatches([], 9), null);
});

test("heroRecord counts by opponent hero, most played first", () => {
  const e = ev("x", "2025-01-01");
  const ms = [
    m({ opp: "a", event: e, hero: "kano", win: true }), m({ opp: "b", event: e, hero: "kano", win: false, flip: true }),
    m({ opp: "c", event: e, hero: "kano", win: null }), m({ opp: "d", event: e, hero: "dash", win: true }), m({ opp: "e", event: e, win: true }),
  ];
  const h = heroRecord(ms, ME);
  assert.deepEqual(h.map((x) => [x.hero.slug, x.n, x.w, x.l, x.d, x.pct]), [["kano", 3, 1, 1, 1, 50], ["dash", 1, 1, 0, 0, 100]]);
});

test("ratedMeets: best wins high to low, losses low to high, one per opponent, unrated skipped", () => {
  const e1 = ev("e1", "2024-01-01"), e2 = ev("e2", "2025-01-01");
  const ms = [
    m({ opp: "a", event: e1, win: true }), m({ opp: "a", event: e2, win: true }), m({ opp: "b", event: e1, win: true }),
    m({ opp: "c", event: e1, win: true }), m({ opp: "d", event: e1, win: false }), m({ opp: "e", event: e2, win: false }),
  ];
  const rt = new Map([["fab/a", 1900], ["fab/b", 1700], ["fab/d", 1600], ["fab/e", 1400]]);
  const { wins, losses } = ratedMeets(ms, ME, rt);
  assert.deepEqual(wins.map((x) => [x.oppId, x.rating, x.event.slug]), [["a", 1900, "e2"], ["b", 1700, "e1"]]);
  assert.deepEqual(losses.map((x) => x.oppId), ["e", "d"]);
  assert.deepEqual(opponentIds(ms, ME), ["a", "b", "c", "d", "e"]);
});

test("chunk splits into fixed sizes", () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunk([], 250), []);
});

const res = (slug: string, date: string, placement: number | null, fmt?: string, prize = 0): ResultLite =>
  ({ placement, prize, events: { slug, game_id: "fab", start_date: date, formats: fmt ? { label: fmt } : null } });

test("formatSplit joins matches to formats by event", () => {
  const rs = [res("a", "2025-01-01", 1, "CC"), res("b", "2025-02-01", 12, "CC"), res("c", "2025-03-01", 5, "Blitz"), res("d", "2025-04-01", 3)];
  const ms = [m({ opp: "x", event: ev("a", "2025-01-01"), win: true }), m({ opp: "y", event: ev("b", "2025-02-01"), win: false }), m({ opp: "z", event: ev("c", "2025-03-01"), win: true })];
  const f = formatSplit(rs, ms, ME);
  assert.deepEqual(f.map((x) => [x.label, x.events, x.tops, x.wins, x.text, x.pct]), [["CC", 2, 1, 1, "1-1", 50], ["Blitz", 1, 1, 0, "1-0", 100]]);
});

test("seasonLines: newest first, winnings, rating carried to year end", () => {
  const rs = [res("a", "2023-05-01", 1, "CC", 1000), res("b", "2025-02-01", 9, "CC", 50), res("c", "2025-06-01", 2, "CC", 500)];
  const ms = [m({ opp: "x", event: ev("b", "2025-02-01"), win: true }), m({ opp: "y", event: ev("b", "2025-02-01"), win: null })];
  const hist = [{ rating: "1550.4", played_on: "2023-05-01" }, { rating: 1601, played_on: "2025-02-01" }, { rating: 1700, played_on: "2026-01-10" }];
  const s = seasonLines(rs, ms, ME, hist);
  assert.deepEqual(s.map((x) => [x.year, x.events, x.tops, x.wins, x.text, x.winnings, x.rating]), [
    [2025, 2, 1, 0, "1-0-1", 550, 1601],
    [2023, 1, 1, 1, "", 1000, 1550],
  ]);
  assert.equal(seasonLines(rs, [], ME)[0].rating, null);
});
