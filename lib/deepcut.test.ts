// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { candidates, pickPrompts, score, factText, extremes, deepShare, addDeep, emptyDeepStats, family, validRun, type DeepData, type Top } from "./deepcut.ts";

// 12 Calling wins over 9 heroes; Dorinthea most often
const heroes = ["dori", "dori", "dori", "dori", "bravo", "katsu", "kano", "briar", "oldhim", "lexi", "chane", "viserai"];
const tops: Top[] = heroes.map((h, i) => ({ p: `p${i}`, h, t: "calling", y: 2022, pl: 1, c: i % 2 ? "GB" : "US" }));
const data: DeepData = {
  tops, usage: { a: 50, b: 1 }, sets: {}, region: { GB: "Europe", US: "Americas" }, heroName: Object.fromEntries(heroes.map((h) => [h, h])),
  cards: Array.from({ length: 10 }, (_, i) => ({ id: "abcdefghij"[i], name: `Card ${i}`, pitch: 1, power: "6", cost: "1", classes: ["Generic"], talents: [], type: "Action", subtypes: ["Attack"], set: "X", ga: true })),
};

test("candidates need 8+ answers and a spread", () => {
  const all = candidates(data);
  const won = all.find((p) => p.id === "hero-won-calling");
  assert.ok(won);
  assert.equal(won.text, "Name a hero that won a Calling");
  assert.equal(won.answers.dori, 4);
  assert.equal(Object.keys(won.answers).length, 9);
  // 10 cards but only 2 have decklists: not enough spread
  assert.equal(all.find((p) => p.id === "card-ga-6"), undefined);
});

test("scores: common low, rare high, wrong zero", () => {
  const a = { dori: 4, bravo: 1, unused: 0 };
  assert.equal(score(a, "dori"), 10);
  assert.equal(score(a, "bravo"), 55);
  assert.equal(score(a, "unused"), 100);
  assert.equal(score(a, "nope"), 0);
  assert.deepEqual(extremes(a), { common: "dori", rare: "bravo" });
  assert.equal(factText({ id: "x", cat: "hero", text: "", answers: a, fact: "{w} of {total} Calling wins ({pct})" }, "dori"), "4 of 5 Calling wins (80%)");
});

test("daily prompts: stable, seeded, no family twice", () => {
  const all = candidates(data);
  assert.deepEqual(pickPrompts(all, "s", 3), pickPrompts(all, "s", 3));
  const fams = pickPrompts(all, "s", 3).map((p) => family(p.id));
  assert.equal(new Set(fams).size, fams.length);
  assert.equal(family("card-Ninja-Instant"), "card-Ninja");
});

test("share and stats", () => {
  assert.equal(deepShare(3, [100, 55, 0, 10, 80, 90, 40], "u"), "Endstep Deep Cut #3 375/700\n🟩🟨⬛🟥🟩🟩🟨\nu");
  let s = addDeep(emptyDeepStats(), 1, 300);
  s = addDeep(s, 2, 500);
  assert.deepEqual(s, { played: 2, best: 500, sum: 800, streak: 2, last: 2 });
  assert.equal(addDeep(s, 2, 700), s);
  assert.equal(addDeep(s, 4, 100).streak, 1);
});

test("saved runs are checked before they are drawn", () => {
  const e = { id: "a", label: "A", href: null, fact: null };
  const r = { valid: true, score: 40, answer: e, common: e, rare: null, count: 3 };
  assert.equal(validRun({ n: 6, phase: "intro", results: [], started: null }), true);
  assert.equal(validRun({ n: 6, phase: "prompt", results: [r], started: 1 }), true);
  assert.equal(validRun({ n: 6, phase: "reveal", results: [r], started: null }), true);
  for (const bad of [null, [], {}, { n: 6, phase: "reveal", results: [], started: null }, { n: 6, phase: "prompt", results: [], started: null },
    { n: 6, phase: "zzz", results: [r] }, { n: 6, phase: "done", results: [{ score: 1 }] }, { n: 6, phase: "done", results: Array(8).fill(r) }])
    assert.equal(validRun(bad), false);
});
