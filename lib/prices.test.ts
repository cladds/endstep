// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardPrice, cardmarketHref, fmtEur, matchProducts, normName, parseCmName, priceRows, type PriceRow } from "./prices.ts";

test("parseCmName: pitch suffixes, typos and none", () => {
  assert.deepEqual(parseCmName("Snatch (Red)"), { base: "snatch", pitch: 1 });
  assert.deepEqual(parseCmName("Snatch (Yelllow)"), { base: "snatch", pitch: 2 });
  assert.deepEqual(parseCmName("Snatch (Bleu)"), { base: "snatch", pitch: 3 });
  assert.deepEqual(parseCmName("Snatch (2)"), { base: "snatch", pitch: 2 });
  assert.deepEqual(parseCmName("Command and Conquer"), { base: "command and conquer", pitch: null });
  assert.deepEqual(parseCmName("Odd (Promo)"), { base: "odd (promo)", pitch: null });
  assert.equal(normName("Potion of Déjà  Vu"), "potion of deja vu");
  assert.equal(normName("Fyendal’s Spring Tunic"), "fyendal's spring tunic");
});

test("matchProducts: name and pitch, conservative", () => {
  const cards = [
    { id: "sr", name: "Snatch", pitch: 1 }, { id: "sy", name: "Snatch", pitch: 2 },
    { id: "cc", name: "Command and Conquer", pitch: 1 }, { id: "t", name: "Fyendal's Spring Tunic", pitch: null },
  ];
  const r = matchProducts([
    { idProduct: 1, name: "Snatch (Red)" }, { idProduct: 2, name: "Snatch (Yellow)" },
    { idProduct: 3, name: "Snatch (Blue)" },          // we have no blue Snatch
    { idProduct: 4, name: "Snatch" },                 // two of ours, no pitch: ambiguous
    { idProduct: 5, name: "Command and Conquer" },    // one of ours: matches whatever its pitch
    { idProduct: 6, name: "Fyendal’s Spring Tunic" },
    { idProduct: 7, name: "Dorinthea // Bravo" },
  ], cards);
  assert.deepEqual([...r.matched], [[1, "sr"], [2, "sy"], [5, "cc"], [6, "t"]]);
  assert.deepEqual(r.unmatched.map((p) => p.idProduct), [3, 7]);
  assert.deepEqual(r.ambiguous, [{ product: { idProduct: 4, name: "Snatch" }, cards: ["sr", "sy"] }]);
});

test("priceRows: matched only, foil split, zeros dropped", () => {
  const rows = priceRows([
    { idProduct: 1, trend: 2.567, avg: 4.49, low: 0.99, avg7: 1.87, avg30: 3.39, "trend-foil": 0, "avg-foil": null, "low-foil": null },
    { idProduct: 2, trend: 1, avg: 1, low: 1, "trend-foil": 9, "avg-foil": 8, "low-foil": 7, "avg30-foil": 6 },
    { idProduct: 99, trend: 5 },
  ], new Map([[1, "a"], [2, "b"]]), "2026-12-26");
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], { cardmarket_id: 1, foil: false, card_id: "a", game_id: "fab", trend: 2.57, avg: 4.49, low: 0.99, avg7: 1.87, avg30: 3.39, currency: "EUR", updated_on: "2026-12-26" });
  assert.deepEqual(rows.map((r) => [r.cardmarket_id, r.foil]), [[1, false], [2, false], [2, true]]);
  assert.equal(rows[2].trend, 9);
});

test("cardPrice: cheapest per foil state, trend then avg30", () => {
  const row = (id: number, foil: boolean, trend: number | null, avg30: number | null = null): PriceRow =>
    ({ cardmarket_id: id, foil, card_id: "c", game_id: "fab", trend, avg: null, low: null, avg7: null, avg30, currency: "EUR", updated_on: "2026-12-26" });
  assert.deepEqual(cardPrice([row(1, false, 5), row(2, false, 3), row(3, false, null, 2), row(4, true, 40), row(5, false, null)]), [
    { foil: false, eur: 2, cardmarket_id: 3, printings: 3, updated_on: "2026-12-26" },
    { foil: true, eur: 40, cardmarket_id: 4, printings: 1, updated_on: "2026-12-26" },
  ]);
  assert.deepEqual(cardPrice([]), []);
});

test("fmtEur and cardmarketHref", () => {
  assert.equal(fmtEur(0.5), "€0.50");
  assert.equal(fmtEur(1234.4), "€1,234");
  assert.equal(cardmarketHref("Snatch (Red)", "/fab/cards/snatch-red"), "/go?m=cardmarket&q=Snatch%20(Red)&g=fab&from=/fab/cards/snatch-red");
});
