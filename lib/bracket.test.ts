// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { bracketFromMatches, placingGroups, matchWinner, roundLabel } from "./bracket.ts";

const m = (id: string, round: number, a: string, b: string, w: string) => ({ id, round, player_a: a, player_b: b, winner: w, result: w === a ? "a" : "b" });

test("round labels count from the final", () => {
  assert.equal(roundLabel(0), "Final");
  assert.equal(roundLabel(2), "Quarterfinals");
  assert.equal(roundLabel(3), "Round of 16");
});

test("top 8 matches become a tree, pairs feeding the next round", () => {
  // stored out of order on purpose
  const ms = [
    m("q3", 9, "e", "f", "e"), m("q1", 9, "a", "b", "a"), m("q4", 9, "g", "h", "h"), m("q2", 9, "c", "d", "d"),
    m("s2", 10, "e", "h", "h"), m("s1", 10, "d", "a", "a"),
    m("f", 11, "h", "a", "a"),
  ];
  const b = bracketFromMatches(ms)!;
  assert.equal(b.tree, true);
  assert.equal(b.size, 8);
  assert.deepEqual(b.rounds.map((r) => r.label), ["Quarterfinals", "Semifinals", "Final"]);
  assert.deepEqual(b.rounds[1].matches.map((x) => x.id), ["s2", "s1"]);
  assert.deepEqual(b.rounds[0].matches.map((x) => x.id), ["q3", "q4", "q2", "q1"]);
});

test("a top 4 is two semis and a final", () => {
  const b = bracketFromMatches([m("s1", 1, "a", "b", "a"), m("s2", 1, "c", "d", "c"), m("f", 2, "a", "c", "c")])!;
  assert.equal(b.tree, true);
  assert.equal(b.size, 4);
  assert.deepEqual(b.rounds.map((r) => r.label), ["Semifinals", "Final"]);
});

test("broken data keeps rounds as stored, no tree", () => {
  const b = bracketFromMatches([m("s1", 1, "a", "b", "a"), m("s2", 1, "c", "d", "c"), m("f", 2, "a", "z", "z")])!;
  assert.equal(b.tree, false);
  assert.equal(b.rounds.length, 2);
  assert.equal(bracketFromMatches([]), null);
});

test("winner falls back to the result column", () => {
  assert.equal(matchWinner({ id: "x", round: 1, player_a: "a", player_b: "b", winner: null, result: "b" }), "b");
  assert.equal(matchWinner({ id: "x", round: 1, player_a: "a", player_b: "b", winner: null, result: "draw" }), null);
});

test("placings group by the round each player went out in", () => {
  const rows = [1, 2, 3, 4, 5, 5, 5, 5, 9].map((placement, i) => ({ placement, i }));
  const g = placingGroups(rows);
  assert.deepEqual(g.map((x) => x.label), ["Quarterfinals", "Semifinals", "Final"]);
  assert.deepEqual(g[2].rows.map((r) => r.placement), [1, 2]);
  assert.equal(g[0].rows.length, 4);
  assert.deepEqual(placingGroups([{ placement: 2 }, { placement: 3 }]), []);
});
