import { test } from "node:test";
import assert from "node:assert/strict";
import { tokenize, pip, sortColors, colorName, typeGroup, groupDeck, manaCurve, costValue, deckColors, commonColors, zoneOf, type CardInfo } from "./mtg.ts";

// a small Modern deck, as the magic.gg importer writes it
const CARDS: Record<string, CardInfo> = {
  bolt: { type_text: "Instant", cost: "{R}", attributes: { cmc: 1, colors: ["R"] } },
  ragavan: { type_text: "Legendary Creature — Monkey Pirate", cost: "{R}", attributes: { cmc: 1, colors: ["R"] } },
  murktide: { type_text: "Creature — Dragon", cost: "{5}{U}{U}", attributes: { cmc: 7, colors: ["U"] } },
  expressive: { type_text: "Sorcery", cost: "{2}{R}", attributes: { cmc: 3, colors: ["R"] } },
  steam: { type_text: "Land — Island Mountain", cost: null, attributes: { cmc: 0, colors: [], color_identity: ["U", "R"] } },
  arbor: { type_text: "Land Creature — Forest Dryad", cost: null, attributes: { cmc: 0, colors: ["G"] } },
  mdfc: { type_text: "Sorcery // Land", cost: "{2}{G}", attributes: { cmc: 3, colors: ["G"] } },
  wurm: { type_text: "Artifact Creature — Wurm", cost: "{7}", attributes: { cmc: 7, colors: [] } },
  sheoldred: { type_text: "Legendary Creature — Phyrexian Praetor", cost: "{2}{B}{B}", attributes: { cmc: 4, colors: ["B"], color_identity: ["B"] } },
  mystic: { type_text: "Instant", cost: "{1}{U}", attributes: { cmc: 2, colors: ["U"] } },
};
const DECK = [
  { section: "Main", cards: [
    { qty: 4, name: "Lightning Bolt", card_id: "bolt" }, { qty: 4, name: "Ragavan, Nimble Pilferer", card_id: "ragavan" },
    { qty: 3, name: "Murktide Regent", card_id: "murktide" }, { qty: 4, name: "Expressive Iteration", card_id: "expressive" },
    { qty: 4, name: "Steam Vents", card_id: "steam" }, { qty: 1, name: "Mystery Card", card_id: null },
  ] },
  { section: "Sideboard", cards: [{ qty: 2, name: "Mystical Dispute", card_id: "mystic" }] },
];
const look = (l: { card_id?: string | null }) => (l.card_id ? CARDS[l.card_id] : null);

test("tokenize oracle text", () => {
  assert.deepEqual(tokenize("{T}: Add {G}."), [{ t: "sym", v: "T" }, { t: "text", v: ": Add " }, { t: "sym", v: "G" }, { t: "text", v: "." }]);
  assert.deepEqual(tokenize("{2/W}{u/p}"), [{ t: "sym", v: "2/W" }, { t: "sym", v: "U/P" }]);
  assert.deepEqual(tokenize("no symbols { here }"), [{ t: "text", v: "no symbols { here }" }]);
  assert.deepEqual(tokenize(null), []);
});

test("pip kinds", () => {
  assert.deepEqual(pip("U"), { colors: ["U"], kind: "color", label: "U", title: "Blue mana" });
  assert.equal(pip("10").kind, "generic");
  assert.equal(pip("X").label, "X");
  assert.equal(pip("T").kind, "tap");
  assert.equal(pip("C").kind, "colorless");
  assert.deepEqual(pip("W/U").colors, ["W", "U"]);
  assert.equal(pip("W/U").kind, "hybrid");
  assert.equal(pip("2/W").kind, "hybrid");
  assert.equal(pip("2/W").title, "2 generic or White mana");
  assert.equal(pip("U/P").kind, "phyrexian");
  assert.equal(pip("G/U/P").kind, "hybrid");
  assert.equal(pip("CHAOS").kind, "other");
});

test("colours", () => {
  assert.equal(sortColors(["R", "U"]), "UR");
  assert.equal(sortColors("gwu"), "WUG");
  assert.equal(sortColors(null), "");
  assert.equal(colorName("RU"), "Izzet");
  assert.equal(colorName("B"), "Mono-black");
  assert.equal(colorName(""), "Colourless");
  assert.equal(colorName("WUBRG"), "Five-colour");
  assert.equal(commonColors(["UR", "UR", "R", "UBR"]), "UR");
  assert.equal(commonColors(["UR", "R"]), "R");
  assert.equal(commonColors([]), "");
});

test("type groups", () => {
  assert.equal(typeGroup("Legendary Creature — Monkey Pirate"), "Creatures");
  assert.equal(typeGroup("Artifact Creature — Wurm"), "Creatures");
  assert.equal(typeGroup("Land Creature — Forest Dryad"), "Lands");
  assert.equal(typeGroup("Artifact Land"), "Lands");
  assert.equal(typeGroup("Sorcery // Land"), "Sorceries");
  assert.equal(typeGroup("Kindred Instant — Faerie"), "Instants");
  assert.equal(typeGroup("Legendary Planeswalker — Teferi"), "Planeswalkers");
  assert.equal(typeGroup("Battle — Siege"), "Battles");
  assert.equal(typeGroup("Legendary Enchantment Artifact"), "Artifacts");
  assert.equal(typeGroup("Enchantment — Aura"), "Enchantments");
  assert.equal(typeGroup(null), "Other");
  assert.equal(zoneOf("Commander"), "command");
  assert.equal(zoneOf("Sideboard"), "side");
  assert.equal(zoneOf("Companion"), "side");
  assert.equal(zoneOf("Main"), "main");
});

test("groupDeck splits the main deck by type, keeps sideboard whole", () => {
  const g = groupDeck(DECK, look);
  assert.deepEqual(g.map((x) => [x.zone, x.group, x.count]), [
    ["main", "Creatures", 7], ["main", "Instants", 4], ["main", "Sorceries", 4], ["main", "Lands", 4], ["main", "Other", 1], ["side", null, 2],
  ]);
  // creatures by mana value: Ragavan (1) before Murktide (7)
  assert.deepEqual(g[0].lines.map((l) => l.name), ["Ragavan, Nimble Pilferer", "Murktide Regent"]);
  const cmd = groupDeck([{ section: "Commander", cards: [{ qty: 1, name: "Sheoldred", card_id: "sheoldred" }] }, ...DECK], look);
  assert.equal(cmd[0].zone, "command");
});

test("mana curve leaves lands out and caps at 7+", () => {
  const c = manaCurve(DECK, look);
  assert.deepEqual(c.map((b) => b.label), ["0", "1", "2", "3", "4", "5", "6", "7+"]);
  assert.deepEqual(c.map((b) => b.n), [0, 8, 0, 4, 0, 0, 0, 3]);
  assert.deepEqual(manaCurve([{ section: "Main", cards: [{ qty: 4, name: "Steam Vents", card_id: "steam" }] }], look), []);
  // MDFC counts its front face
  assert.equal(manaCurve([{ section: "Main", cards: [{ qty: 2, name: "Turntimber", card_id: "mdfc" }] }], look)[3].n, 2);
});

test("cost values and deck colours", () => {
  assert.equal(costValue("{2}{U}{U}"), 4);
  assert.equal(costValue("{X}{R}"), 1);
  assert.equal(costValue("{2/W}{2/W}"), 4);
  assert.equal(costValue("{U/P}"), 1);
  assert.equal(deckColors(DECK, look), "UR");
  assert.equal(deckColors([{ section: "Commander", cards: [{ qty: 1, name: "Sheoldred", card_id: "sheoldred" }] }], look), "B");
  // free spell cast off-colour, and a modal card whose back is a land: neither adds a colour
  const M: Record<string, CardInfo> = {
    island: { type_text: "Basic Land — Island", attributes: { cmc: 0, colors: [], produced_mana: ["U"] } },
    mountain: { type_text: "Basic Land — Mountain", attributes: { cmc: 0, colors: [], produced_mana: ["R"] } },
    bolt: CARDS.bolt, solitude: { type_text: "Creature — Elemental Incarnation", cost: "{3}{W}{W}", attributes: { cmc: 5, colors: ["W"] } },
    fell: { type_text: "Sorcery // Land", cost: "{2}{B}{B}", attributes: { cmc: 4, colors: ["B"], produced_mana: ["B"] } },
  };
  const m = (l: { card_id?: string | null }) => (l.card_id ? M[l.card_id] : null);
  assert.equal(deckColors([{ section: "Main", cards: ["island", "mountain", "bolt", "solitude", "fell"].map((id) => ({ qty: 1, name: id, card_id: id })) }], m), "R");
  // sideboard colours don't count
  assert.equal(deckColors([{ section: "Main", cards: [{ qty: 4, name: "Lightning Bolt", card_id: "bolt" }] }, { section: "Sideboard", cards: [{ qty: 1, name: "Sheoldred", card_id: "sheoldred" }] }], look), "R");
});

test("pip classes", async () => {
  const { pipClass } = await import("./mtg.ts");
  assert.equal(pipClass(pip("U")), "ms ms-color ms-u");
  assert.equal(pipClass(pip("B/P")), "ms ms-phyrexian ms-b");
  assert.equal(pipClass(pip("W/U")), "ms ms-hybrid");
  assert.equal(pipClass(pip("3")), "ms ms-generic");
  assert.equal(pipClass(pip("T")), "ms ms-tap");
});
