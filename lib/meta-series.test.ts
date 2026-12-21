// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { minSample, bucketOf, bucketRange, buildTrend, change, datePos, fmtPts, niceMax, pickMetric, unitFor, type DailyRow } from "./meta-series.ts";

test("unit follows the period", () => {
  assert.equal(unitFor(30), "day");
  assert.equal(unitFor(90), "week");
  assert.equal(unitFor(180), "month");
  assert.equal(unitFor(365), "month");
  assert.equal(unitFor(0), "month");
});

test("weeks start on Monday, months on the first", () => {
  assert.equal(bucketOf("2026-12-21", "week"), "2026-12-21"); // a Monday
  assert.equal(bucketOf("2026-12-27", "week"), "2026-12-21"); // the Sunday after
  assert.equal(bucketOf("2026-12-20", "week"), "2026-12-14");
  assert.equal(bucketOf("2027-01-01", "week"), "2026-12-28"); // across the year end
  assert.equal(bucketOf("2026-12-20", "month"), "2026-12-01");
  assert.equal(bucketOf("2026-12-20", "day"), "2026-12-20");
});

test("bucket ranges have no gaps", () => {
  assert.deepEqual(bucketRange("2026-12-01", "2026-12-20", "week"), ["2026-11-30", "2026-12-07", "2026-12-14"]);
  assert.deepEqual(bucketRange("2026-11-15", "2027-02-03", "month"), ["2026-11-01", "2026-12-01", "2027-01-01", "2027-02-01"]);
  assert.equal(bucketRange("2026-11-22", "2026-12-21", "day").length, 30);
  assert.deepEqual(bucketRange("2026-12-21", "2026-12-20", "day"), []);
});

const rows: DailyRow[] = [
  { day: "2026-12-05", archetype_id: "a", results: 30, top8s: 3 },
  { day: "2026-12-05", archetype_id: "b", results: 10, top8s: 5 },
  { day: "2026-12-06", archetype_id: null, results: 50, top8s: 0 },
  { day: "2026-12-19", archetype_id: "a", results: 20, top8s: 2 },
  { day: "2026-12-19", archetype_id: "b", results: 20, top8s: 6 },
  { day: "2026-12-19", archetype_id: "c", results: 10, top8s: 0 },
];

test("metric is results when full standings dominate, top 8s otherwise", () => {
  assert.equal(pickMetric(rows), "results");
  assert.equal(pickMetric(rows.map((r) => ({ ...r, results: r.top8s }))), "top8s");
  assert.equal(pickMetric([]), "top8s");
});

test("weekly shares, rows with no archetype left out, empty weeks null", () => {
  const t = buildTrend(rows, { since: "2026-11-30", until: "2026-12-21", unit: "week", metric: "results" });
  assert.deepEqual(t.keys, ["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"]);
  assert.deepEqual(t.totals, [40, 0, 50, 0]);
  assert.equal(t.total, 90);
  assert.deepEqual(t.series.map((s) => s.id), ["a", "b", "c"]);
  const a = t.series[0];
  assert.deepEqual(a.values, [75, null, 40, null]);
  assert.deepEqual(a.counts, [30, 0, 20, 0]);
  assert.ok(Math.abs(a.share - 55.555) < 0.01);
  const b = t.series[1];
  assert.deepEqual(b.values, [25, null, 40, null]);
});

test("buckets under the minimum sample get no point", () => {
  const t = buildTrend(rows, { since: "2026-11-30", until: "2026-12-21", unit: "week", metric: "results", min: 45 });
  assert.deepEqual(t.series[0].values, [null, null, 40, null]);
  assert.deepEqual(t.totals, [40, 0, 50, 0]);
  assert.equal(minSample("results"), 32);
  assert.equal(minSample("top8s"), 8);
});

test("top 8 metric skips zero rows and sorts by total", () => {
  const t = buildTrend(rows, { since: "2026-11-30", until: "2026-12-21", unit: "week", metric: "top8s" });
  assert.deepEqual(t.series.map((s) => [s.id, s.total]), [["b", 11], ["a", 5]]);
  assert.deepEqual(t.totals, [8, 0, 8, 0]);
});

test("all time starts at the first row", () => {
  const t = buildTrend(rows, { since: null, until: "2026-12-21", unit: "month", metric: "results" });
  assert.deepEqual(t.keys, ["2026-12-01"]);
});

test("rows outside the window are ignored", () => {
  const t = buildTrend([...rows, { day: "2026-10-01", archetype_id: "z", results: 99, top8s: 8 }], { since: "2026-11-30", until: "2026-12-21", unit: "week", metric: "results" });
  assert.equal(t.series.some((s) => s.id === "z"), false);
});

test("change is last point with data minus first", () => {
  assert.deepEqual(change([null, 10, null, 13.2, null]), { first: 10, last: 13.2, delta: 13.2 - 10 });
  assert.deepEqual(change([null, 5]), { first: 5, last: 5, delta: null });
  assert.deepEqual(change([null, null]), { first: null, last: null, delta: null });
  assert.equal(fmtPts(3.24), "+3.2 pts");
  assert.equal(fmtPts(-0.44), "-0.4 pts");
  assert.equal(fmtPts(0.01), "0.0 pts");
});

test("axis tops and date positions", () => {
  assert.equal(niceMax(0), 5);
  assert.equal(niceMax(12.3), 15);
  assert.equal(niceMax(15), 20);
  assert.equal(niceMax(43), 50);
  assert.equal(datePos("2026-12-07", ["2026-11-30", "2026-12-07", "2026-12-14"]), 0.5);
  assert.equal(datePos("2026-11-30", ["2026-11-30"]), 0);
});
