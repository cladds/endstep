// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { pickTicker, isLive, dayOf, countdownText, type TickerEvent } from "./ticker.ts";

const ev = (slug: string, game: string, start: string, end: string | null = null, name = slug): TickerEvent =>
  ({ id: slug, slug, name, game_id: game, tier: "calling", start_date: start, end_date: end, city: null, country: null });

test("live covers the listed days", () => {
  const e = ev("a", "fab", "2026-12-18", "2026-12-20");
  assert.equal(isLive(e, "2026-12-17"), false);
  assert.equal(isLive(e, "2026-12-18"), true);
  assert.equal(isLive(e, "2026-12-20"), true);
  assert.equal(isLive(e, "2026-12-21"), false);
  assert.equal(dayOf(e, "2026-12-19"), 2);
  assert.equal(dayOf(ev("b", "ptcg", "2026-12-19"), "2026-12-19"), null);
});

test("pick per game and for all games", () => {
  const es = [
    ev("past", "fab", "2026-12-11", "2026-12-12"), ev("portland", "fab", "2026-12-18", "2026-12-20"),
    ev("side", "fab", "2026-12-19", null, "Calling Portland (Blitz)"),
    ev("philly", "fab", "2027-01-29", "2027-01-31"), ev("sydney", "ptcg", "2027-01-16"), ev("mtgx", "mtg", "2027-01-02"),
  ];
  const fab = pickTicker(es, "2026-12-19", "fab");
  assert.deepEqual(fab.live.map((e) => e.slug), ["portland"]);
  assert.equal(fab.next?.slug, "philly");
  assert.deepEqual(fab.recent.map((e) => e.slug), ["past"]);
  const all = pickTicker(es, "2026-12-19", null, ["fab", "ptcg"]);
  assert.equal(all.next?.slug, "sydney");
  assert.deepEqual(pickTicker(es, "2026-12-23", "fab").recent.map((e) => e.slug), ["portland", "past"]);
});

test("countdown wording", () => {
  assert.equal(countdownText("2026-12-22", "2026-12-21"), "Tomorrow");
  assert.equal(countdownText("2027-01-29", "2026-12-21"), "In 39 days");
  assert.equal(countdownText("2026-12-21", "2026-12-21"), null);
});
