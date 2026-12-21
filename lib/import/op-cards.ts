// One Piece Card Game cards and sets from optcgapi.com (free JSON, no key, no stated licence).
// Pure functions, no I/O. Shared by scripts/import/op-cards.ts and netlify/functions/sync-op-cards.mts.
//
// Bandai owns the card text and images, so we keep facts only: id, name, colours, type, cost, power,
// counter, life, attribute, traits, set and rarity. No rules text, no image URLs (optcgapi says nothing
// about hotlinking), no prices (optcgapi's come from TCGplayer).

export const OPTCG_API = "https://optcgapi.com/api";
export const OPTCG_UA = "EndstepBot/0.1 (+https://endstep.wiki/bot)";

/** Shape of one optcgapi card row (allSetCards / allSTCards / sets/{id}) */
export type OptcgCard = {
  card_set_id: string;          // "OP18-031", "ST10-002", "P-055"
  card_image_id: string;        // "OP18-031", or "OP18-031_p1" for a variant printing
  card_name: string;            // variants carry a suffix: "Perona (Box Topper)", "Monkey.D.Luffy (001) (Parallel)"
  card_type: string;            // Leader | Character | Event | Stage
  card_color: string;           // "Green", "Blue Purple" (printed order)
  card_cost: string | null;
  card_power: string | null;
  counter_amount: number | null;
  life: string | null;
  attribute: string | null;
  sub_types: string | null;     // traits, space-joined by the API (ambiguous for multi-word traits)
  rarity: string | null;
  set_id: string;               // "OP-18", "OP14-EB04", "ST-10"
  set_name: string;
  card_text?: string | null;    // not stored
  card_image?: string | null;   // not stored
};
export type OptcgSet = { set_id: string; set_name: string };
export type OptcgDeck = { structure_deck_id: string; structure_deck_name: string };

const CARD_ID = /^[A-Z]+\d*-\d{3}$/;
export const isCardId = (s: string) => CARD_ID.test(s);

/** "OP-18" -> "OP18", "ST-01" -> "ST01", "PRB-01" -> "PRB01"; combined codes like "OP14-EB04" stay as they are */
export const setCode = (id: string) => id.replace(/^([A-Z]+)-(\d+)$/, "$1$2");

/** "OP18-031" -> "OP18", "P-055" -> "P" */
export const cardSet = (id: string) => id.split("-")[0];

/** Bandai's colour order (the colour wheel on the card back and in the official card list) */
export const COLOUR_ORDER = ["Red", "Green", "Blue", "Purple", "Black", "Yellow"];
/** "Blue Green" -> ["Green", "Blue"]: canonical order, so names read the same whatever the source wrote */
export const colours = (c: string | null | undefined) =>
  [...new Set((c ?? "").split(/[\s/]+/).filter(Boolean).map((x) => x[0].toUpperCase() + x.slice(1).toLowerCase()))]
    .sort((a, b) => (COLOUR_ORDER.indexOf(a) + 1 || 99) - (COLOUR_ORDER.indexOf(b) + 1 || 99));

/** Variant label from the name suffix: "Perona (Box Topper)" -> "Box Topper"; base printings -> null */
function variantOf(c: OptcgCard): string | null {
  if (c.card_image_id === c.card_set_id) return null;
  return c.card_name.match(/\(([^()]*)\)\s*$/)?.[1]?.trim() || "Variant";
}

/** "Monkey.D.Luffy (001) (Parallel)" -> "Monkey.D.Luffy"; "Dracule Mihawk - OP14-020" -> "Dracule Mihawk" */
export function cleanCardName(name: string): string {
  return name
    .replace(/\s+-\s+[A-Z]+\d*-\d{3}\s*$/, "")
    .replace(/(\s*\([^()]*\))+\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

const num = (v: string | number | null | undefined) => {
  if (v == null || v === "" || v === "NULL" || v === "-") return null;
  return String(v);
};

export type CardRow = {
  game_id: "op"; id: string; name: string; cost: string | null; power: string | null; health: string | null;
  type_text: string; types: string[]; functional_text: null; printings: unknown[]; legality: Record<string, string>;
  attributes: Record<string, unknown>; synced_at: string;
};
export type SetRow = {
  game_id: "op"; id: string; name: string; series: string | null; released_on: string | null; card_count: number;
  logo_url: null; symbol_url: null; url: null; attributes: Record<string, unknown>; synced_at: string;
};

/**
 * One card row per card id, with every printing (base, parallel, reprint in another set) in `printings`.
 * Name and stats come from the base printing when there is one.
 */
export function opCardRows(raw: OptcgCard[], setNames: Record<string, string> = {}): { cards: CardRow[]; sets: SetRow[]; skipped: string[] } {
  const now = new Date().toISOString();
  const byId = new Map<string, OptcgCard[]>();
  const skipped: string[] = [];
  for (const c of raw) {
    // a few promo rows carry the variant suffix in the id too ("P-030_r1")
    const id = c.card_set_id?.trim().replace(/_[a-z]\d+$/, "");
    if (!id || !isCardId(id)) { skipped.push(String(c.card_set_id)); continue; }
    (byId.get(id) ?? byId.set(id, []).get(id)!).push(c);
  }

  const setCards = new Map<string, Set<string>>();
  const cards: CardRow[] = [];
  for (const [id, rows] of byId) {
    const base = rows.find((r) => r.card_image_id === id && r.card_set_id === id) ?? rows[0];
    const cols = colours(base.card_color);
    const traits = (base.sub_types ?? "").trim() || null;
    const seen = new Set<string>();
    const printings = rows.filter((r) => {
      const k = `${r.card_image_id}|${r.set_id}`;
      return !seen.has(k) && seen.add(k);
    }).map((r) => ({
      id: r.card_image_id, set_id: setCode(r.set_id), set_name: r.set_name ?? setNames[setCode(r.set_id)] ?? null,
      number: id, rarity: r.rarity ?? null, variant: variantOf(r), image_url: null,
    }));
    for (const p of printings) (setCards.get(p.set_id) ?? setCards.set(p.set_id, new Set()).get(p.set_id)!).add(id);
    cards.push({
      game_id: "op", id, name: cleanCardName(base.card_name), cost: num(base.card_cost), power: num(base.card_power),
      health: null, type_text: base.card_type, types: [base.card_type, ...cols].filter(Boolean), functional_text: null,
      printings, legality: {},
      attributes: {
        colors: cols, card_type: base.card_type, cost: num(base.card_cost), power: num(base.card_power),
        counter: base.counter_amount || null, life: num(base.life), attribute: num(base.attribute), traits,
        rarity: base.rarity ?? null, set_code: cardSet(id), number: id.split("-")[1],
      },
      synced_at: now,
    });
  }

  const names = new Map<string, string>(Object.entries(setNames));
  for (const c of raw) if (c.set_id && c.set_name && !names.has(setCode(c.set_id))) names.set(setCode(c.set_id), c.set_name);
  const sets: SetRow[] = [...setCards].map(([id, ids]) => ({
    game_id: "op", id, name: names.get(id) ?? id,
    series: /^ST/.test(id) ? "Starter Deck" : /^EB/.test(id) ? "Extra Booster" : /^PRB/.test(id) ? "Premium Booster" : /^OP/.test(id) ? "Booster" : null,
    released_on: null, card_count: ids.size, logo_url: null, symbol_url: null, url: null,
    attributes: { source: "optcgapi.com" }, synced_at: now,
  }));
  return { cards, sets, skipped: [...new Set(skipped)] };
}

/** set code -> name, from /allSets and /allDecks */
export function setNameMap(sets: OptcgSet[], decks: OptcgDeck[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of sets) out[setCode(s.set_id)] = s.set_name;
  for (const d of decks) out[setCode(d.structure_deck_id)] = d.structure_deck_name;
  return out;
}
