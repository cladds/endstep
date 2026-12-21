// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cardmarketList, deckPrice, entryLine, fabName, isBasic, MAX_URL, massEntryLines, massEntryUrl, massEntryUrls, mtgName, opNumber, priceKey, ptcgName, ptcgPrinting,
  type BuySection,
} from "./buy.ts";

const lines = (url: string) => decodeURIComponent(new URL(url).searchParams.get("c")!).split("||");
const line = (url: string) => new URL(url).searchParams.get("productline");

test("product line names match TCGplayer Mass Entry", () => {
  const deck: BuySection[] = [{ section: "Main", cards: [{ qty: 1, name: "X" }] }];
  assert.equal(line(massEntryUrl("fab", deck)!), "Flesh & Blood TCG");
  assert.equal(line(massEntryUrl("mtg", deck)!), "Magic");
  assert.equal(line(massEntryUrl("ygo", deck)!), "YuGiOh");
  assert.equal(line(massEntryUrl("op", deck)!), "One Piece Card Game");
  assert.equal(line(massEntryUrl("ptcg", [{ section: "P", cards: [{ qty: 1, name: "X", printing: "SVI 1" }] }])!), "Pokemon");
});

test("FaB: pitch capitalised, split cards drop the pitch", () => {
  assert.equal(fabName("Arcane Polarity (red)"), "Arcane Polarity (Red)");
  assert.equal(fabName("Sink Below (BLUE)"), "Sink Below (Blue)");
  assert.equal(fabName("Briar"), "Briar");
  assert.equal(fabName("Arcane Seeds // Life (red)"), "Arcane Seeds // Life");
  assert.equal(entryLine("fab", { qty: 2, name: "Snatch (yellow)" }), "2 Snatch (Yellow)");
});

test("MTG: split keeps both halves, DFC and adventure use the front face", () => {
  assert.equal(mtgName("Fire // Ice", "split"), "Fire // Ice");
  assert.equal(mtgName("Delver of Secrets // Insectile Aberration", "transform"), "Delver of Secrets");
  assert.equal(mtgName("Brazen Borrower // Petty Theft", "adventure"), "Brazen Borrower");
  assert.equal(mtgName("Fable of the Mirror-Breaker // Reflection of Kiki-Jiki", null), "Fable of the Mirror-Breaker // Reflection of Kiki-Jiki");
  assert.equal(entryLine("mtg", { qty: 4, name: "Lightning Bolt" }), "4 Lightning Bolt");
  assert.ok(isBasic("mtg", "Island") && isBasic("mtg", "Snow-Covered Forest") && !isBasic("mtg", "Island Sanctuary"));
});

test("Pokémon: set code and number, promo aliases, missing printings skipped", () => {
  assert.deepEqual(ptcgPrinting("OBF 125"), { set: "OBF", number: "125" });
  assert.deepEqual(ptcgPrinting("PR-SV 149"), { set: "SVP", number: "149" });
  assert.deepEqual(ptcgPrinting("SVI 007"), { set: "SVI", number: "7" });
  assert.deepEqual(ptcgPrinting("SIT TG05"), { set: "SIT", number: "TG05" });
  assert.equal(ptcgPrinting(null), null);
  // names as TCGplayer lists them (checked with Mass Entry's validator, Dec 2026)
  assert.equal(entryLine("ptcg", { qty: 4, name: "Charizard ex", printing: "OBF 125", printed_total: 197 }), "4 Charizard ex - 125/197 [OBF]");
  assert.equal(entryLine("ptcg", { qty: 3, name: "Charmander", printing: "MEW 4", printed_total: 165 }), "3 Charmander - 004/165 [MEW]");
  assert.equal(entryLine("ptcg", { qty: 1, name: "Pecharunt", printing: "PR-SV 149", printed_total: 200 }), "1 Pecharunt - 149 [SVP]");
  assert.equal(entryLine("ptcg", { qty: 6, name: "Basic {R} Energy", printing: "SVE 2" }), "6 Basic Fire Energy - 002 [SVE]");
  assert.equal(ptcgName("Darkness Energy", "SVE", "7"), "Basic Darkness Energy - 007");
  // a TCGplayer product id wins: exact, whatever the product is called
  assert.equal(entryLine("ptcg", { qty: 2, name: "Charizard ex", printing: "OBF 125", tcgplayer_id: "509879" }), "2-509879");
  assert.equal(entryLine("ptcg", { qty: 4, name: "Charizard ex" }), null);
  const deck: BuySection[] = [
    { section: "Pokémon", cards: [{ qty: 3, name: "Charmander", printing: "MEW 4" }, { qty: 1, name: "Mystery", printing: null }] },
    { section: "Energy", cards: [{ qty: 6, name: "Basic {R} Energy", printing: "SVE 2" }] },
  ];
  const all = massEntryLines("ptcg", deck);
  assert.deepEqual(all.lines, ["3 Charmander - 004 [MEW]", "6 Basic Fire Energy - 002 [SVE]"]);
  assert.deepEqual(all.skipped, [{ name: "Mystery", qty: 1, reason: "no_printing" }]);
  assert.deepEqual(massEntryLines("ptcg", deck, { skipBasics: true }).lines, ["3 Charmander - 004 [MEW]"]);
  const ids: BuySection[] = [{ section: "P", cards: [{ qty: 2, name: "A", printing: "OBF 125", tcgplayer_id: "509879" }, { qty: 1, name: "A", printing: "OBF 125", tcgplayer_id: "509879" }] }];
  assert.deepEqual(massEntryLines("ptcg", ids).lines, ["3-509879"]);
  assert.ok(isBasic("ptcg", "Basic {D} Energy") && isBasic("ptcg", "Darkness Energy") && !isBasic("ptcg", "Double Turbo Energy"));
});

test("Yu-Gi-Oh: names as written", () => {
  assert.equal(entryLine("ygo", { qty: 3, name: 'Maxx "C"' }), '3 Maxx "C"');
  assert.equal(entryLine("ygo", { qty: 3, name: "Ash Blossom & Joyous Spring" }), "3 Ash Blossom & Joyous Spring");
});

test("One Piece: set code and card number from card id or printing", () => {
  assert.equal(opNumber({ qty: 1, name: "Nami", card_id: "OP01-016" }), "OP01-016");
  assert.equal(opNumber({ qty: 1, name: "Nami", printing: "OP01 16" }), "OP01-016");
  assert.equal(entryLine("op", { qty: 4, name: "Nami", card_id: "OP01-016" }), "4 Nami [OP01] OP01-016");
  assert.equal(entryLine("op", { qty: 1, name: "Sanji", card_id: "P-034" }), "1 Sanji [OP-PR] P-034");
  assert.equal(entryLine("op", { qty: 1, name: "Nami" }), "1 Nami");
});

test("same card in two sections is merged", () => {
  const deck: BuySection[] = [{ section: "A", cards: [{ qty: 2, name: "Snatch (red)" }] }, { section: "B", cards: [{ qty: 1, name: "Snatch (Red)" }] }];
  assert.deepEqual(massEntryLines("fab", deck).lines, ["3 Snatch (Red)"]);
});

test("URL survives the round trip: raw || between encoded lines", () => {
  const url = massEntryUrl("fab", [{ section: "M", cards: [{ qty: 2, name: "Arcane Polarity (red)" }, { qty: 1, name: "Helm of Might and Magic" }] }])!;
  assert.ok(url.startsWith("https://www.tcgplayer.com/massentry?productline=Flesh%20%26%20Blood%20TCG&c="));
  assert.ok(url.includes("||") && !url.includes(" "));
  assert.deepEqual(lines(url), ["2 Arcane Polarity (Red)", "1 Helm of Might and Magic"]);
  // what /go hands on: new URL(raw).toString() must not mangle it
  assert.equal(new URL(url).toString(), url);
});

test("a typical 80-card FaB list is one URL; a huge list splits under MAX_URL", () => {
  const fab: BuySection[] = [{ section: "Main", cards: Array.from({ length: 45 }, (_, i) => ({ qty: 2, name: `Some Long Flesh and Blood Card Name ${i} (yellow)` })) }];
  const one = massEntryUrls("fab", fab);
  assert.equal(one.length, 1);
  assert.ok(one[0].length < MAX_URL);
  const big: BuySection[] = [{ section: "Main", cards: Array.from({ length: 300 }, (_, i) => ({ qty: 1, name: `Commander Card With A Fairly Long Name Number ${i}` })) }];
  const parts = massEntryUrls("mtg", big);
  assert.ok(parts.length > 1);
  for (const p of parts) assert.ok(p.length <= MAX_URL);
  assert.equal(parts.flatMap(lines).length, 300);
  assert.deepEqual(massEntryUrls("ptcg", [{ section: "P", cards: [{ qty: 1, name: "No printing" }] }]), []);
});

test("Cardmarket list formats", () => {
  assert.equal(cardmarketList("fab", [{ section: "M", cards: [{ qty: 2, name: "Snatch (red)" }] }]), "2 Snatch (Red)");
  assert.equal(cardmarketList("op", [{ section: "M", cards: [{ qty: 4, name: "Nami", card_id: "OP01-016" }] }]), "4 Nami OP01-016");
  assert.equal(cardmarketList("ptcg", [{ section: "M", cards: [{ qty: 4, name: "Charizard ex", printing: "OBF 125" }] }]), "4 Charizard ex OBF 125");
});

test("deck price: sums qty x price, needs 80% of non-basic cards priced", () => {
  const deck: BuySection[] = [{ section: "M", cards: [
    { qty: 4, name: "Lightning Bolt", card_id: "a" }, { qty: 4, name: "Counterspell", card_id: "b" }, { qty: 10, name: "Island", card_id: "c" },
  ] }];
  const prices = new Map([["a", { usd: 1.5, updated: "2026-12-20" }], ["b", { usd: 0.25, updated: "2026-12-21" }], ["c", { usd: 0.1 }]]);
  assert.deepEqual(deckPrice("mtg", deck, prices), { usd: 8, priced: 8, total: 8, updated: "2026-12-21" });
  assert.equal(deckPrice("mtg", deck, new Map([["a", { usd: 1 }]])), null);
  assert.equal(priceKey("ptcg", { qty: 1, name: "X", printing: "PR-SV 07" }), "SVP 7");
  assert.equal(priceKey("mtg", { qty: 1, name: "X", card_id: "abc" }), "abc");
});

test("FaB: one-pitch cards lose the colour, two-pitch cards keep it", () => {
  assert.equal(entryLine("fab", { qty: 2, name: "Skyzyk (red)", one_pitch: true }), "2 Skyzyk");
  assert.equal(entryLine("fab", { qty: 2, name: "Flourish (yellow)", one_pitch: false }), "2 Flourish (Yellow)");
  assert.equal(cardmarketList("fab", [{ section: "M", cards: [{ qty: 2, name: "Skyzyk (red)", one_pitch: true }] }]), "2 Skyzyk");
});
