// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { artKey, artLayout, canonicalPrinting, cropStyle, scanForSize } from "./art-core.ts";
import { flagSrc } from "./flags.ts";

const L = "https://legendstory-production-s3-public.s3.amazonaws.com/media/cards/large/";

test("canonicalPrinting picks a standard, regular-art printing", () => {
  const arakni = [
    { image_url: `${L}DYN113.webp`, foiling: "S", rarity: "M", art_variations: [] },
    { image_url: `${L}DYN113-RF.webp`, foiling: "R", rarity: "M", art_variations: [] },
    { image_url: `${L}HER074-CF.webp`, foiling: "C", rarity: "P", art_variations: [] },
    { image_url: `${L}HNT263-MV.webp`, foiling: "C", rarity: "V", art_variations: [] },
    { image_url: `${L}HNT263-MV_BACK.webp`, foiling: "C", rarity: "V", art_variations: ["FA"] },
  ];
  assert.equal(canonicalPrinting(arakni)?.image_url, `${L}DYN113.webp`);
  // only promos: still a face, never a card back
  const promos = [{ image_url: `${L}X_BACK.webp`, rarity: "P" }, { image_url: `${L}JA_HER126-RF.webp`, rarity: "P", foiling: "R" }];
  assert.equal(canonicalPrinting(promos)?.image_url, `${L}JA_HER126-RF.webp`);
  // Pokémon printings carry no foiling: first one wins
  assert.equal(canonicalPrinting([{ image_url: "https://images.pokemontcg.io/sv2/86_hires.png", rarity: "Double Rare" }])?.image_url, "https://images.pokemontcg.io/sv2/86_hires.png");
  assert.equal(canonicalPrinting([]), null);
  assert.equal(canonicalPrinting(null), null);
});

test("artKey and artLayout", () => {
  assert.equal(artKey(`${L}U-CRU076.webp`), "U-CRU076");
  assert.equal(artKey(`${L}DYN113.webp?x=1`), "DYN113");
  assert.equal(artLayout(`${L}DYN113.webp`), "fab");
  assert.equal(artLayout("https://images.pokemontcg.io/sv2/86.png"), "ptcg");
  assert.equal(artLayout("https://cards.scryfall.io/large/front/a.jpg"), null);
  assert.equal(artLayout("/art/fab/x.webp"), null);
  assert.equal(artLayout(null), null);
});

test("scanForSize uses the small scan for small faces", () => {
  assert.equal(scanForSize(`${L}DYN113.webp`, 24), `${L.replace("large", "small")}DYN113.webp`);
  assert.equal(scanForSize(`${L}DYN113.webp`, 56), `${L}DYN113.webp`);
  assert.equal(scanForSize("https://images.pokemontcg.io/sv2/86_hires.png", 24), "https://images.pokemontcg.io/sv2/86.png");
});

test("cropStyle maps the art box onto the square", () => {
  const c = cropStyle("fab", 48);
  assert.equal(c.width, 100); // 48 / 0.48
  assert.equal(c.style.width, "208.33%");
  assert.equal(c.style.left, "-54.17%");
  assert.ok(c.height > c.width);
});

test("flagSrc", () => {
  assert.equal(flagSrc("GB"), "/flags/gb.svg");
  assert.equal(flagSrc("es"), "/flags/es.png"); // heavy coat of arms: PNG render
  assert.equal(flagSrc("ZZ"), null);
  assert.equal(flagSrc(null), null);
});
