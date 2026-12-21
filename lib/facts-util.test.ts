// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { chunks, countAbove, hasFullStandings, isMissingTable, ratingsGoingIn, suffixKey } from "./facts-util.ts";

test("countAbove counts strictly higher ratings in a high-to-low list", () => {
  const xs = [2000, 1900, 1900, 1800, 1500];
  assert.equal(countAbove(xs, 2100), 0);
  assert.equal(countAbove(xs, 2000), 0);
  assert.equal(countAbove(xs, 1900), 1);
  assert.equal(countAbove(xs, 1899), 3);
  assert.equal(countAbove(xs, 1000), 5);
  assert.equal(countAbove([], 1500), 0);
});

test("full standings need more than a top 8 and half the field", () => {
  assert.equal(hasFullStandings(8, null), false);
  assert.equal(hasFullStandings(15, null), false);
  assert.equal(hasFullStandings(16, null), true);
  assert.equal(hasFullStandings(50, 100), true);
  assert.equal(hasFullStandings(49, 100), false);
  assert.equal(hasFullStandings(9, 12), true);
});

test("ratings going in: newest established rating, NaN when the last day is ambiguous", () => {
  const pre = ratingsGoingIn([
    { player_id: "a", rating: 1700, rd: 80, played_on: "2026-05-02" },
    { player_id: "a", rating: 1650, rd: 80, played_on: "2026-04-01" },
    { player_id: "b", rating: 1600, rd: 200, played_on: "2026-05-01" },
    { player_id: "c", rating: 1550, rd: 90, played_on: "2026-05-01" },
    { player_id: "c", rating: 1540, rd: 90, played_on: "2026-05-01" },
    { player_id: "d", rating: 1500, rd: 90, played_on: "2026-05-01" },
    { player_id: "d", rating: 1500, rd: 90, played_on: "2026-05-01" },
  ]);
  assert.equal(pre.get("a"), 1700);
  assert.ok(Number.isNaN(pre.get("b")));
  assert.ok(Number.isNaN(pre.get("c")));
  assert.equal(pre.get("d"), 1500);
  assert.equal(pre.has("e"), false);
});

test("suffixKey adds the game once, only for players in more than one game", () => {
  assert.equal(suffixKey("rival", "fab", false), "rival");
  assert.equal(suffixKey("rival", "fab", true), "rival-fab");
  assert.equal(suffixKey("rival-fab", "fab", true), "rival-fab");
});

test("chunks splits into runs", () => {
  assert.deepEqual(chunks([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunks([], 500), []);
});

test("isMissingTable knows PostgREST and Postgres codes", () => {
  assert.equal(isMissingTable({ code: "PGRST205", message: "Could not find the table 'public.facts' in the schema cache" }), true);
  assert.equal(isMissingTable({ code: "42P01", message: 'relation "facts" does not exist' }), true);
  assert.equal(isMissingTable({ code: "57014", message: "canceling statement due to statement timeout" }), false);
  assert.equal(isMissingTable(null), false);
});
