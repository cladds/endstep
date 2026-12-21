import { test } from "node:test";
import assert from "node:assert/strict";
import { cutoffDate, rankMoves, ranksFrom, sparkGeometry, sparkSeries } from "./ratings-trend.ts";

test("cutoffDate is 30 days back", () => {
  assert.equal(cutoffDate(new Date("2026-12-21T12:00:00Z")), "2026-11-21");
});

test("rankMoves: up, down, same and new", () => {
  // board now: A, B, C, D. 30 days ago: B 1st, A 2nd, C not listed, D 3rd
  assert.deepEqual(rankMoves([2, 1, null, 3]), [1, -1, null, -1]);
  assert.deepEqual(rankMoves([1, 2, 3]), [0, 0, 0]);
});

test("rankMoves renumbers global ranks inside a country board", () => {
  // country board now: X (was global 40), Y (was global 12)
  assert.deepEqual(rankMoves([40, 12]), [1, -1]);
});

test("ranksFrom orders by rating and skips nulls", () => {
  assert.deepEqual(ranksFrom([1500, null, 1700, 1600]), [3, null, 1, 2]);
});

test("sparkSeries keeps the latest points in date order", () => {
  const h = [
    { rating: "1600.00", played_on: "2026-03-01" },
    { rating: "1500.00", played_on: "2026-01-01" },
    { rating: "1700.00", played_on: "2026-05-01" },
  ];
  assert.deepEqual(sparkSeries(h, 2), [1600, 1700]);
  assert.deepEqual(sparkSeries(h), [1500, 1600, 1700]);
});

test("sparkGeometry marks the peak and handles flat lines", () => {
  const g = sparkGeometry([1, 3, 2], 64, 18)!;
  assert.equal(g.peakAt, 1);
  assert.deepEqual(g.peak, [32, 2]);
  assert.equal(sparkGeometry([5], 64, 18), null);
  assert.equal(sparkGeometry([5, 5], 64, 18)!.points, "2,9 62,9");
});
