// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { faqBest, faqCount, faqJsonLd, faqMajors, faqMethod, faqMostPlayed, listJoin, pct } from "./meta-faq.ts";

const range = "22 Sep to 21 Dec 2026";

test("helpers", () => {
  assert.equal(listJoin([]), "");
  assert.equal(listJoin(["A"]), "A");
  assert.equal(listJoin(["A", "B"]), "A and B");
  assert.equal(listJoin(["A", "B", "C"]), "A, B and C");
  assert.equal(pct(14, 86), "16.3%");
  assert.equal(pct(1, 0), "0.0%");
});

test("best: top three by top 8s, with sample size and dates", () => {
  const f = faqBest({
    game: "Flesh and Blood", units: "heroes", format: "Classic Constructed", tiers: "major events", range, top8s: 86,
    rows: [{ name: "Kayo", top8: 14, wins: 3 }, { name: "Fang", top8: 12, wins: 0 }, { name: "Arakni", top8: 9, wins: 1 }, { name: "Dash", top8: 2, wins: 0 }],
  })!;
  assert.equal(f.q, "What are the best Flesh and Blood heroes right now?");
  assert.equal(f.a, "Kayo, with 14 of 86 Classic Constructed top 8s at major events from 22 Sep to 21 Dec 2026 (16.3%) and 3 wins. Then Fang with 12 (14.0%) and Arakni with 9 (10.5%).");
  assert.ok(!f.a.includes("—"));
});

test("best: win rate sentence only when given, and null with no top 8s", () => {
  const f = faqBest({
    game: "Flesh and Blood", units: "heroes", format: "Classic Constructed", tiers: "major events", range, top8s: 8,
    rows: [{ name: "Kayo", top8: 8, wins: 1 }], winRate: { name: "Fang", pct: 56.14, n: 210 },
  })!;
  assert.match(f.a, /^Kayo, with 8 of 8 Classic Constructed top 8s at major events from 22 Sep to 21 Dec 2026 \(100\.0%\) and 1 win\./);
  assert.match(f.a, /at least 30 paper matches in that time, Fang has the best win rate: 56\.1% over 210 matches\.$/);
  assert.equal(faqBest({ game: "x", units: "decks", format: "Standard", tiers: "all events", range, top8s: 0, rows: [] }), null);
});

test("most played: every placing or top 8s, ties named together", () => {
  const f = faqMostPlayed({ unit: "hero", format: "Silver Age", range, total: 1255, allPlacings: true, rows: [{ name: "Kayo", n: 200 }, { name: "Fang", n: 150 }] })!;
  assert.equal(f.q, "What is the most played hero in Silver Age?");
  assert.equal(f.a, "Kayo, with 200 of the 1,255 Silver Age results we have from 22 Sep to 21 Dec 2026 (15.9%). Next is Fang with 150. That counts every recorded placing, not only top 8s.");
  const t = faqMostPlayed({ unit: "deck", format: "Standard", range, total: 16, allPlacings: false, rows: [{ name: "A", n: 4 }, { name: "B", n: 4 }] })!;
  assert.equal(t.a, "A and B, level on 4 each of the 16 Standard top 8 finishes we have from 22 Sep to 21 Dec 2026.");
  assert.equal(faqMostPlayed({ unit: "deck", format: "Standard", range, total: 0, allPlacings: false, rows: [] }), null);
});

test("majors: leader, next two, what counts", () => {
  const f = faqMajors({ unit: "hero", year: 2026, tiers: "World Championship, Pro Tour and Calling events", events: 40, rows: [{ name: "Kayo", wins: 7 }, { name: "Fang", wins: 5 }, { name: "Arakni", wins: 4 }, { name: "Dash", wins: 1 }] })!;
  assert.equal(f.q, "Which hero has won the most majors this year?");
  assert.equal(f.a, "Kayo, with 7 majors won in 2026. Next are Fang with 5 and Arakni with 4. Out of 40 major wins on record in 2026, all formats. Majors are World Championship, Pro Tour and Calling events.");
  const tie = faqMajors({ unit: "deck", year: 2026, tiers: "Regionals", events: 2, rows: [{ name: "A", wins: 1 }, { name: "B", wins: 1 }] })!;
  assert.match(tie.a, /^A and B, with 1 major each in 2026\. Out of 2 major wins/);
  assert.equal(faqMajors({ unit: "deck", year: 2026, tiers: "x", events: 0, rows: [] }), null);
});

test("count and method", () => {
  const c = faqCount({ units: "heroes", format: "Classic Constructed", tiers: "major events", range, inTop8: 31, inResults: 44, allPlacings: true })!;
  assert.equal(c.a, "31 heroes made a top 8 in Classic Constructed at major events from 22 Sep to 21 Dec 2026. 44 show up in recorded results at any placing.");
  const m = faqMethod({ unit: "hero", asOf: "21 Dec 2026" });
  assert.match(m.a, /paper tournament matches only/);
  assert.match(m.a, /as of 21 Dec 2026\.$/);
  const ld = faqJsonLd([c, m]) as any;
  assert.equal(ld["@type"], "FAQPage");
  assert.equal(ld.mainEntity[1].acceptedAnswer.text, m.a);
});
