// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  puzzleNumber, msToNext, clock, hash, shuffle, pickDaily, pickUnlimited, parseTypeLine, numTile, setTile,
  compareCards, compareChamps, artCrop, shareText, addResult, emptyStats, liveStreak, fold, validSave, validStats, type CardFacts, type ChampFacts,
} from "./daily.ts";

test("puzzle number and reset at 00:00 UTC", () => {
  assert.equal(puzzleNumber(Date.parse("2026-12-23T00:00:00Z")), 1);
  assert.equal(puzzleNumber(Date.parse("2026-12-23T23:59:59Z")), 1);
  assert.equal(puzzleNumber(Date.parse("2026-12-24T00:00:00Z")), 2);
  assert.equal(msToNext(Date.parse("2026-12-23T23:00:00Z")), 3600e3);
  assert.equal(clock(3723e3), "01:02:03");
});

test("seeded shuffle is stable and a permutation", () => {
  const xs = ["a", "b", "c", "d", "e", "f"];
  assert.deepEqual(shuffle(xs, 42), shuffle(xs, 42));
  assert.deepEqual([...shuffle(xs, 42)].sort(), xs);
  assert.notEqual(hash("x"), hash("y"));
});

test("daily pick: same for everyone, no repeats in a cycle, salt changes it", () => {
  const pool = Array.from({ length: 50 }, (_, i) => `c${i}`);
  const days = Array.from({ length: 50 }, (_, i) => pickDaily(pool, "s1", "card", i + 1));
  assert.equal(new Set(days).size, 50);
  // row order from the database doesn't matter
  assert.equal(pickDaily([...pool].reverse(), "s1", "card", 7), days[6]);
  const other = Array.from({ length: 50 }, (_, i) => pickDaily(pool, "s2", "card", i + 1));
  assert.notDeepEqual(other, days);
  assert.notDeepEqual(Array.from({ length: 10 }, (_, i) => pickDaily(pool, "s1", "art", i + 1)), days.slice(0, 10));
  assert.equal(pickDaily([], "s1", "card", 1), null);
  assert.equal(pickUnlimited(pool, "s1", "tok"), pickUnlimited(pool, "s1", "tok"));
});

test("type lines", () => {
  assert.deepEqual(parseTypeLine("Generic Action - Attack"), { classes: ["Generic"], talents: [], type: "Action", subtypes: ["Attack"] });
  assert.deepEqual(parseTypeLine("Lightning Ranger / Wizard Action - Arrow Attack"),
    { classes: ["Ranger", "Wizard"], talents: ["Lightning"], type: "Action", subtypes: ["Arrow", "Attack"] });
  assert.deepEqual(parseTypeLine("Generic Defense Reaction"), { classes: ["Generic"], talents: [], type: "Defense Reaction", subtypes: [] });
  assert.deepEqual(parseTypeLine("Shadow Brute Instant"), { classes: ["Brute"], talents: ["Shadow"], type: "Instant", subtypes: [] });
});

test("tiles", () => {
  assert.deepEqual(numTile("2", "4"), { v: "2", s: "miss", d: "up" });
  assert.deepEqual(numTile(5, 3), { v: "5", s: "miss", d: "down" });
  assert.deepEqual(numTile("3", "3"), { v: "3", s: "hit" });
  assert.deepEqual(numTile(null, null), { v: "-", s: "hit" });
  assert.deepEqual(numTile("X", "2"), { v: "X", s: "miss" });
  assert.equal(setTile(["Ranger", "Wizard"], ["Wizard"]).s, "near");
  assert.equal(setTile([], []).s, "hit");
  assert.equal(setTile(["Ninja"], ["Warrior"]).s, "miss");
});

const card = (o: Partial<CardFacts>): CardFacts => ({ id: "x", name: "X", pitch: 1, cost: "2", power: "6", defense: "3", classes: ["Generic"], talents: [],
  type: "Action", subtypes: ["Attack"], set: "ARC", setIdx: 6, rarity: "M", ...o });
test("compareCards", () => {
  const a = card({}), g = card({ pitch: 3, cost: "0", classes: ["Generic", "Ninja"], set: "WTR", setIdx: 4, rarity: "C", subtypes: [] });
  const t = compareCards(g, a);
  assert.equal(t.length, 10);
  assert.deepEqual(t.map((x) => x.s), ["near", "hit", "hit", "miss", "miss", "miss", "hit", "hit", "miss", "miss"]);
  assert.equal(t[4].d, "down");
  assert.equal(t[4].v, "3 Blue");
  assert.equal(t[5].d, "up");
  assert.equal(t[8].d, "up");
  assert.ok(compareCards(a, a).every((x) => x.s === "hit"));
});

const champ = (o: Partial<ChampFacts>): ChampFacts => ({ id: "p", name: "P", country: "GB", region: "Europe", hero: "Dorinthea", heroClass: ["Warrior"],
  year: 2023, tier: "calling", tierLabel: "The Calling", top8s: 4, wins: 2, ...o });
test("compareChamps", () => {
  const t = compareChamps(champ({ country: "DE", hero: "Boltyn", year: 2021, tier: "pro_tour", tierLabel: "Pro Tour", top8s: 9, wins: 2 }), champ({}));
  assert.deepEqual(t.map((x) => x.s), ["near", "near", "miss", "miss", "miss", "hit"]);
  assert.equal(t[2].d, "up");
  assert.equal(t[4].d, "down");
  assert.equal(t[0].flag, "DE");
});

test("art crop widens and stays inside the art", () => {
  const sizes = [0, 1, 2, 3, 4, 5].map((s) => parseFloat(artCrop(3, s).size));
  for (let i = 1; i < sizes.length; i++) assert.ok(sizes[i] < sizes[i - 1]);
  assert.equal(artCrop(3, 5).size, "125% 217.391%");
  assert.deepEqual(artCrop(9, 2), artCrop(9, 2));
});

test("share text", () => {
  assert.equal(shareText({ n: 3, mode: "card", rows: [["miss", "near"], ["hit", "hit"]], won: true, url: "https://endstep.wiki/fab/daily/card" }),
    "Endstep Daily #3 Card 2/8\n⬛🟨\n🟩🟩\nhttps://endstep.wiki/fab/daily/card");
  assert.equal(shareText({ n: 4, mode: "art", rows: [["miss"], ["miss"]], won: false, url: "u" }), "Endstep Daily #4 Art X/6\n⬛⬛\nu");
});

test("stats and streaks", () => {
  let s = emptyStats(8);
  s = addResult(s, 1, true, 3);
  s = addResult(s, 2, true, 5);
  assert.deepEqual([s.played, s.won, s.streak, s.best, s.hist[2], s.hist[4]], [2, 2, 2, 2, 1, 1]);
  assert.equal(addResult(s, 2, true, 1), s);
  s = addResult(s, 4, true, 1);
  assert.equal(s.streak, 1);
  s = addResult(s, 5, false, 8);
  assert.deepEqual([s.streak, s.best, s.played, s.won], [0, 2, 4, 3]);
  assert.equal(liveStreak({ ...s, streak: 3, last: 5 }, 7), 0);
  assert.equal(liveStreak({ ...s, streak: 3, last: 6 }, 7), 3);
});

test("fold", () => {
  assert.equal(fold("Command and Conquer (Red)"), "command and conquer red");
  assert.equal(fold("Ægis Ēnigma"), "gis enigma");
});

test("saved games are checked before they are drawn", () => {
  const row = { id: "x", label: "X", tiles: [{ v: "1", s: "miss" }] };
  const open = { n: 6, rows: [row], done: false, won: false, answer: null };
  assert.equal(validSave(open, "card"), true);
  assert.equal(validSave({ ...open, done: true, answer: { name: "X", href: "/x" } }, "card"), true);
  assert.equal(validSave({ ...open, done: true, answer: { name: "X", href: "/x" } }, "champion"), false);
  for (const bad of [null, 5, "x", [], {}, { ...open, rows: null }, { ...open, rows: [{}] }, { ...open, rows: [{ ...row, tiles: [null] }] }, { ...open, done: true }, { ...open, rows: Array(8).fill(row) }])
    assert.equal(validSave(bad, "card"), false);
  assert.equal(validStats(emptyStats(8), 8), true);
  assert.equal(validStats({ ...emptyStats(8), hist: null }, 8), false);
  assert.equal(validStats(emptyStats(6), 8), false);
});
