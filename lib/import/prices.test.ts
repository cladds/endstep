// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { ptcgKeysBySet, sameLocalId, scryfallPrice, tcgdexPrice, ygoPrice } from "./prices.ts";

const NOW = "2026-12-21T00:00:00.000Z";

test("scryfall: usd, then foil; keyed by oracle id", () => {
  assert.deepEqual(scryfallPrice({ oracle_id: "o1", prices: { usd: "1.234", eur: "0.9" } }, "2026-12-20", NOW),
    { game_id: "mtg", key: "o1", usd: 1.23, eur: 0.9, tcgplayer_id: null, source: "scryfall", source_updated_at: "2026-12-20", synced_at: NOW });
  assert.equal(scryfallPrice({ oracle_id: "o2", prices: { usd: null, usd_foil: "5" } }, null, NOW)?.usd, 5);
  assert.equal(scryfallPrice({ card_faces: [{ oracle_id: "o3" }], prices: { usd: "2" } }, null, NOW)?.key, "o3");
  assert.equal(scryfallPrice({ oracle_id: "o4", prices: {} }, null, NOW), null);
});

test("ygoprodeck: tcgplayer price, zero means none", () => {
  assert.equal(ygoPrice({ id: 14558127, card_prices: [{ tcgplayer_price: "12.50", cardmarket_price: "9.10" }] }, NOW)?.usd, 12.5);
  assert.equal(ygoPrice({ id: 1, card_prices: [{ tcgplayer_price: "0.00", cardmarket_price: "0.00" }] }, NOW), null);
});

test("tcgdex: plainest variant's market price", () => {
  const c = { pricing: { tcgplayer: { updated: "2026-12-21T12:30:01Z", holofoil: { marketPrice: 9.15, productId: 509879 }, normal: { marketPrice: null, midPrice: 3, productId: 509879 } }, cardmarket: { trend: 8.53 } } };
  assert.deepEqual(tcgdexPrice(c, "OBF 125", NOW), { game_id: "ptcg", key: "OBF 125", usd: 3, eur: 8.53, tcgplayer_id: "509879", source: "tcgdex", source_updated_at: "2026-12-21T12:30:01Z", synced_at: NOW });
  assert.equal(tcgdexPrice({ pricing: {} }, "X 1", NOW), null);
});

test("ptcg keys grouped by set; local ids ignore leading zeros", () => {
  assert.deepEqual([...ptcgKeysBySet(["OBF 125", "OBF 6", "SVI 191"])], [["OBF", ["125", "6"]], ["SVI", ["191"]]]);
  assert.ok(sameLocalId("006", "6") && sameLocalId("TG05", "tg05") && !sameLocalId("16", "6"));
});
