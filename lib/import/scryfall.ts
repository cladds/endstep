// Magic: The Gathering card and set rows from Scryfall bulk data. Pure functions plus the fetch
// helpers both the script and the sync function use.
//
// Scryfall terms (https://scryfall.com/docs/api): send a User-Agent and an Accept header, keep
// requests at least 100ms apart, prefer bulk files over paging the API, don't paywall the data and
// don't simply republish it. Images are hotlinked from cards.scryfall.io (never rehosted), uncropped,
// with the artist credit kept; the site credits Scryfall on every MTG page (lib/games.ts notices).
//
// One cards row per Oracle card (id = oracle_id), using the oracle_cards bulk file's chosen printing
// for the image. Decklists match cards by name.

export const SCRYFALL_API = "https://api.scryfall.com";
export const SCRYFALL_HEADERS = {
  "user-agent": "EndstepBot/0.1 (+https://endstep.wiki/bot)",
  accept: "application/json;q=0.9,*/*;q=0.8",
};

/** our format id -> Scryfall legalities key */
export const MTG_FORMATS: Record<string, string> = {
  standard: "standard", pioneer: "pioneer", modern: "modern", legacy: "legacy",
  vintage: "vintage", pauper: "pauper", commander: "commander", cedh: "commander",
};
const STATUS: Record<string, string> = { legal: "legal", not_legal: "not_legal", banned: "banned", restricted: "restricted" };

/** Layouts that aren't cards you register in a deck. */
const SKIP_LAYOUTS = new Set(["token", "double_faced_token", "emblem", "art_series", "vanguard", "planar", "scheme", "reversible_card_token"]);

export type Skip = "layout" | "memorabilia" | "digital_only" | "no_oracle_id";

/** Why a Scryfall card is left out, or null to keep it. */
export function skipReason(c: any): Skip | null {
  if (SKIP_LAYOUTS.has(c.layout)) return "layout";
  if (c.set_type === "memorabilia" || c.set_type === "token") return "memorabilia";
  if (!oracleId(c)) return "no_oracle_id";
  // Arena-only cards (Alchemy rebalances etc.) unless legal somewhere we track
  const games: string[] = c.games ?? [];
  const legalSomewhere = Object.values(MTG_FORMATS).some((k) => c.legalities?.[k] && c.legalities[k] !== "not_legal");
  if (!games.includes("paper") && !games.includes("mtgo") && !legalSomewhere) return "digital_only";
  return null;
}

/** reversible_card puts oracle_id on the faces */
const oracleId = (c: any): string | null => c.oracle_id ?? c.card_faces?.[0]?.oracle_id ?? null;

const faces = (c: any): any[] => (c.card_faces?.length ? c.card_faces : [c]);
const joinFaces = (c: any, key: string, sep = " // ") => {
  const v = faces(c).map((f) => f[key] ?? "").filter((x: string) => x !== "");
  return v.length ? v.join(sep) : (c[key] ?? null);
};
const imageOf = (c: any, size = "normal"): string | null => c.image_uris?.[size] ?? c.card_faces?.[0]?.image_uris?.[size] ?? null;
const backImage = (c: any): string | null => c.card_faces?.[1]?.image_uris?.normal ?? null;

/** "Legendary Creature — Elf Druid // Land" -> ["Legendary", "Creature", "Elf", "Druid", "Land"] */
export function typeWords(typeLine: string | null | undefined): string[] {
  if (!typeLine) return [];
  return [...new Set(typeLine.split(/\s+/).filter((w) => w && w !== "—" && w !== "//"))];
}

export function mtgLegality(c: any): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [ours, theirs] of Object.entries(MTG_FORMATS)) {
    const s = c.legalities?.[theirs];
    if (s) out[ours] = STATUS[s] ?? "not_legal";
  }
  return out;
}

export function mtgCardRow(c: any) {
  const set = String(c.set ?? "").toUpperCase();
  const printing = {
    id: c.id, set_id: set, set_name: c.set_name ?? null, number: c.collector_number ?? null, rarity: c.rarity ?? null,
    image_url: imageOf(c), image_back_url: backImage(c), artist: c.artist ?? null,
    // purchase_uris carry Scryfall's own affiliate ids, so keep the product ids and build our links
    scryfall_url: c.scryfall_uri ?? null, tcgplayer_id: c.tcgplayer_id ?? null, cardmarket_id: c.cardmarket_id ?? null, released: c.released_at ?? null,
  };
  const loyalty = joinFaces(c, "loyalty"), battle = joinFaces(c, "defense");
  return {
    game_id: "mtg", id: oracleId(c)!, name: c.name,
    pitch: null, cost: joinFaces(c, "mana_cost") || null,
    power: joinFaces(c, "power"), defense: joinFaces(c, "toughness"), health: loyalty ?? battle, intelligence: null,
    type_text: c.type_line ?? joinFaces(c, "type_line"), types: typeWords(c.type_line ?? joinFaces(c, "type_line")),
    keywords: c.keywords ?? [], functional_text: joinFaces(c, "oracle_text", "\n//\n"),
    printings: [printing], legality: mtgLegality(c),
    attributes: {
      source: "scryfall", scryfall_id: c.id, layout: c.layout, cmc: c.cmc ?? null, colors: c.colors ?? faces(c)[0]?.colors ?? [],
      color_identity: c.color_identity ?? [], produced_mana: c.produced_mana ?? [], toughness: joinFaces(c, "toughness"), loyalty, battle_defense: battle,
      set_code: set, number: c.collector_number ?? null, edhrec_rank: c.edhrec_rank ?? null, game_changer: c.game_changer ?? false,
      reserved: c.reserved ?? false, games: c.games ?? [],
      faces: c.card_faces?.length ? c.card_faces.map((f: any) => ({ name: f.name, mana_cost: f.mana_cost ?? null, type_line: f.type_line ?? null,
        oracle_text: f.oracle_text ?? null, power: f.power ?? null, toughness: f.toughness ?? null, loyalty: f.loyalty ?? null,
        image_url: f.image_uris?.normal ?? null })) : null,
    },
    synced_at: new Date().toISOString(),
  };
}

const SKIP_SET_TYPES = new Set(["token", "memorabilia", "alchemy", "minigame"]);

export function mtgSetRow(s: any) {
  if (SKIP_SET_TYPES.has(s.set_type) || s.digital) return null;
  return {
    game_id: "mtg", id: String(s.code).toUpperCase(), name: s.name, series: s.set_type ?? null, released_on: s.released_at ?? null,
    card_count: s.card_count ?? null, logo_url: null, symbol_url: s.icon_svg_uri ?? null, url: s.scryfall_uri ?? null,
    attributes: { scryfall_id: s.id, set_type: s.set_type, parent_set_code: s.parent_set_code ?? null, block: s.block ?? null },
    synced_at: new Date().toISOString(),
  };
}

/** The oracle_cards bulk file's download URL (jsonl.gz now, plain json before late 2026). */
export async function oracleBulkUrl(): Promise<{ url: string; updated_at: string; size: number | null }> {
  const r = await fetch(`${SCRYFALL_API}/bulk-data/oracle-cards`, { headers: SCRYFALL_HEADERS });
  if (!r.ok) throw new Error(`scryfall bulk-data: ${r.status}`);
  const b: any = await r.json();
  const url = b.jsonl_download_uri ?? b.download_uri;
  if (!url) throw new Error("scryfall bulk-data: no download uri");
  return { url, updated_at: b.updated_at, size: b.compressed_size ?? b.size ?? null };
}

/** Card objects from a bulk file body: JSON array or JSON lines. */
export function parseBulk(text: string): any[] {
  const t = text.trimStart();
  if (t.startsWith("[")) return JSON.parse(t);
  return t.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
