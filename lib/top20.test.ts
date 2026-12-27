import { test } from "node:test";
import assert from "node:assert/strict";
import { applyFrozen, caseFor, finishPoints, isRevealed, matchPoints, placeShare, rankSeason, ratingPoints, revealOn, revealStart, type TopResult } from "./top20.ts";
import { summarizeSeason, seasonYearsFrom } from "./season.ts";
import { plain } from "./story.ts";

const TIERS = ["world_championship", "pro_tour", "nationals", "calling", "battle_hardened", "showdown"];
const P = (id: string, name = id.toUpperCase()) => ({ id, slug: id, name, country: "GB" });
let n = 0;
const E = (tier: string, name = `Calling: Town${++n} 2025`, date = "2025-05-01") => ({ id: `e${++n}`, slug: `e${n}`, name, start_date: date, tier, player_count: 300 });
const R = (player: ReturnType<typeof P>, event: ReturnType<typeof E>, placement: number, hero = "Arakni, Marionette"): TopResult =>
  ({ placement, player, event, hero: { slug: hero.toLowerCase().replace(/[^a-z]+/g, "-"), name: hero } });

test("points: tier order and placement shares", () => {
  assert.ok(finishPoints("world_championship", 1, TIERS) > finishPoints("pro_tour", 1, TIERS));
  assert.ok(finishPoints("pro_tour", 1, TIERS) > finishPoints("nationals", 1, TIERS));
  assert.ok(finishPoints("nationals", 1, TIERS) > finishPoints("calling", 1, TIERS));
  assert.ok(finishPoints("calling", 1, TIERS) > finishPoints("battle_hardened", 1, TIERS));
  assert.ok(finishPoints("battle_hardened", 1, TIERS) > finishPoints("showdown", 1, TIERS));
  assert.deepEqual([1, 2, 3, 8, 9, 16, 32, 33].map(placeShare), [1, 0.7, 0.5, 0.35, 0.15, 0.15, 0.07, 0]);
  assert.equal(finishPoints("calling", 5, TIERS), 10.5);
  assert.equal(finishPoints("skirmish", 1, TIERS), 0);
});

test("match bonus needs 20 matches; rating is a small tiebreak", () => {
  assert.equal(matchPoints(14, 5), 0);
  assert.equal(matchPoints(14, 6), 10);
  assert.equal(matchPoints(8, 12), -5);
  assert.equal(ratingPoints(null), 0);
  assert.equal(ratingPoints(1900), 2);
});

test("ranking adds finishes, match bonus and rating; side events don't count", () => {
  const worlds = E("world_championship", "World Championship 2025"), pt = E("pro_tour", "Pro Tour: Vegas 2025");
  const c1 = E("calling"), c2 = E("calling"), side = E("calling", "Calling: Lyon 2025 (Draft)");
  const a = P("a", "Ann Lee"), b = P("b", "Bo Chan"), c = P("c", "Cy Diaz");
  const results = [R(a, worlds, 1), R(b, pt, 1), R(b, c1, 2), R(c, c1, 1), R(c, c2, 1), R(c, side, 1)];
  const ranked = rankSeason({ results, tiers: TIERS });
  assert.deepEqual(ranked.map((r) => r.player.id), ["a", "b", "c"]);
  assert.equal(ranked[2].finishPts, 60);
  assert.equal(ranked[1].finishPts, 91);
  // a strong match record moves c past b
  const matches = Array.from({ length: 30 }, (_, i) => ({ player_a: "c", player_b: `x${i}`, winner: i < 27 ? "c" : `x${i}`, stage: i > 25 ? "top_cut" : "swiss" }));
  const withMatches = rankSeason({ results, tiers: TIERS, matches, ratings: new Map([["c", 2000]]) });
  const cRow = withMatches.find((r) => r.player.id === "c")!;
  assert.equal(cRow.matches.w, 27);
  assert.equal(cRow.matches.pct, 90);
  assert.equal(cRow.matchPts, 20);
  assert.equal(cRow.ratingPts, 2.5);
  assert.equal(cRow.total, 82.5);
  assert.deepEqual(withMatches.map((r) => r.rank), [1, 2, 3]);
});

test("countdown: #20 on the start date, #1 nineteen days later; unknown seasons are open", () => {
  assert.equal(revealStart("fab", 2026), "2027-01-05");
  assert.equal(revealStart("fab", 2025), null);
  assert.equal(revealStart("fab", 2025, '{"fab/2025":"2026-01-02"}'), "2026-01-02");
  assert.equal(revealStart("fab", 2026, "not json"), "2027-01-05");
  assert.equal(revealOn("2027-01-05", 20), "2027-01-05");
  assert.equal(revealOn("2027-01-05", 1), "2027-01-24");
  assert.equal(isRevealed("2027-01-05", 20, "2027-01-04"), false);
  assert.equal(isRevealed("2027-01-05", 20, "2027-01-05"), true);
  assert.equal(isRevealed("2027-01-05", 1, "2027-01-23"), false);
  assert.equal(isRevealed(null, 1, "2020-01-01"), true);
});

test("the case reads cleanly", () => {
  const a = P("a", "Jacob Clements");
  const results = [
    R(a, E("pro_tour", "Pro Tour: Las Vegas 2025"), 1),
    R(a, E("calling", "Calling: Kobe 2025"), 1),
    R(a, E("calling"), 5),
    R(a, E("battle_hardened"), 3, "Kano, Dracai of Aether"),
  ];
  const matches = Array.from({ length: 40 }, (_, i) => ({ player_a: "a", player_b: `x${i}`, winner: i < 28 ? "a" : `x${i}`, stage: i % 10 === 0 ? "top_cut" : "swiss" }));
  const [r] = rankSeason({ results, tiers: TIERS, matches });
  const text = plain(caseFor(r, "fab", 2025));
  assert.match(text, /^Jacob Clements won Pro Tour Las Vegas 2025 and Calling Kobe 2025\./);
  assert.match(text, /four major top 8s/);
  assert.match(text, /most of them on Arakni/);
  assert.match(text, /28-12/);
  assert.match(text, /70%/);
  for (const bad of [/\b1 top 8s/, /  /, /—/, /\bhe\b|\bshe\b|\bhis\b|\bher\b/i]) assert.doesNotMatch(text, bad);
});

test("season summary: main events only, winners, tallies and biggest fields", () => {
  const ev = (id: string, name: string, tier: string, date: string, count: number | null = null) => ({ id, slug: id, name, start_date: date, tier, city: null, country: "GB", player_count: count, format: null });
  const events = [ev("w", "World Championship 2025", "world_championship", "2025-11-01", 500), ev("c", "Calling: Lyon 2025", "calling", "2025-03-01", 700),
    ev("s", "Calling: Lyon 2025 (Draft)", "calling", "2025-03-02", 100), ev("f", "Calling: Later 2025", "calling", "2025-12-30")];
  const pl = (id: string) => ({ id, slug: id, name: id, country: "US" });
  const results = [
    { event_id: "w", placement: 1, player: pl("a"), hero: { slug: "kano", name: "Kano" } },
    { event_id: "c", placement: 1, player: pl("a"), hero: { slug: "kano", name: "Kano" } },
    { event_id: "c", placement: 4, player: pl("b"), hero: { slug: "bravo", name: "Bravo" } },
    { event_id: "s", placement: 1, player: pl("b"), hero: { slug: "bravo", name: "Bravo" } },
  ];
  const s = summarizeSeason(events, results, { tiers: TIERS, today: "2025-12-27" });
  assert.deepEqual(s.roll.map((x) => x.event.id), ["c", "w"]);
  assert.deepEqual(s.upcoming.map((x) => x.id), ["f"]);
  assert.equal(s.byTier("world_championship")[0].winner!.player!.id, "a");
  assert.deepEqual(s.heroWins.map((h) => [h.key, h.wins]), [["kano", 2]]);
  assert.deepEqual(s.mostTops.map((p) => [p.key, p.tops]), [["a", 2], ["b", 1]]);
  assert.deepEqual(s.biggest.map((e) => e.id), ["c", "w"]);
  assert.equal(s.attendance, 1200);
  assert.deepEqual(seasonYearsFrom([{ name: "X 2024", start_date: "2024-02-01" }, { name: "Y (Draft)", start_date: "2023-01-01" }, { name: "Z", start_date: "2027-01-01" }], "2026-12-27"), [2024]);
});

test("a frozen order wins over the computed one and keeps the stats", () => {
  const a = P("a"), b = P("b"), c = P("c");
  const results = [R(a, E("pro_tour"), 1), R(b, E("calling"), 1), R(c, E("calling"), 5)];
  const ranked = rankSeason({ results, tiers: TIERS, n: 50 });
  assert.deepEqual(applyFrozen(ranked, undefined).map((r) => r.player.slug), ["a", "b", "c"]);
  const locked = applyFrozen(ranked, ["b", "a", "gone", "c"]);
  assert.deepEqual(locked.map((r) => [r.rank, r.player.slug]), [[1, "b"], [2, "a"], [3, "c"]]);
  assert.equal(locked[1].finishPts, 70);
});
