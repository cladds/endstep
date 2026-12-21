// Card price rows for card_prices, from sources whose terms allow showing prices. Pure functions.
//
// - Magic: Scryfall bulk card objects, prices.usd (TCGplayer market price, refreshed daily).
//   Scryfall: bulk prices are "dangerously stale after 24 hours", fine "to provide a general estimate
//   of card value", not for a storefront. We show an estimate with the date and credit Scryfall.
// - Pokémon: TCGdex card objects (MIT, free API), pricing.tcgplayer marketPrice and pricing.cardmarket trend.
// - Yu-Gi-Oh!: YGOPRODeck cardinfo, card_prices[0].tcgplayer_price (lowest across printings). Their
//   terms ask for local storage and 20 req/s at most; prices are not restricted.
// - Flesh and Blood and One Piece: no open source with display rights (the-fab-cube has no prices;
//   optcgapi relays TCGplayer prices with no licence), so no rows and no price shown.

export type PriceRow = { game_id: string; key: string; usd: number | null; eur: number | null; tcgplayer_id: string | null; source: string; source_updated_at: string | null; synced_at: string };

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

/** Scryfall card -> row keyed by oracle id (our MTG cards.id). Non-foil first, then foil, then etched. */
export function scryfallPrice(c: any, updatedAt: string | null, now = new Date().toISOString()): PriceRow | null {
  const key = c.oracle_id ?? c.card_faces?.[0]?.oracle_id;
  const usd = num(c.prices?.usd) ?? num(c.prices?.usd_foil) ?? num(c.prices?.usd_etched);
  const eur = num(c.prices?.eur) ?? num(c.prices?.eur_foil);
  if (!key || (usd == null && eur == null)) return null;
  return { game_id: "mtg", key, usd, eur, tcgplayer_id: c.tcgplayer_id ? String(c.tcgplayer_id) : null, source: "scryfall", source_updated_at: updatedAt, synced_at: now };
}

/** YGOPRODeck card -> row keyed by the card's passcode id (our YGO cards.id). */
export function ygoPrice(c: any, now = new Date().toISOString()): PriceRow | null {
  const p = c.card_prices?.[0];
  const usd = num(p?.tcgplayer_price), eur = num(p?.cardmarket_price);
  if (c.id == null || (usd == null && eur == null)) return null;
  return { game_id: "ygo", key: String(c.id), usd, eur, tcgplayer_id: null, source: "ygoprodeck", source_updated_at: null, synced_at: now };
}

const TCGP_VARIANTS = ["normal", "holofoil", "reverse-holofoil", "1st-edition", "1st-edition-holofoil", "unlimited", "unlimited-holofoil"];

/** TCGdex card -> row keyed by our Pokémon printing key ("OBF 125"). Market price of the plainest variant on offer. */
export function tcgdexPrice(c: any, key: string, now = new Date().toISOString()): PriceRow | null {
  const t = c?.pricing?.tcgplayer ?? {};
  const variants = [...TCGP_VARIANTS, ...Object.keys(t)].map((k) => t[k]).filter((v) => v && typeof v === "object");
  const usd = variants.map((v) => num(v.marketPrice) ?? num(v.midPrice)).find((v) => v != null) ?? null;
  // one TCGplayer product per card; variants (normal, holo, reverse) are printings within it
  const pid = variants.map((v) => v.productId).find((v) => v != null);
  const cm = c?.pricing?.cardmarket ?? {};
  const eur = num(cm.trend) ?? num(cm.avg);
  if (usd == null && eur == null) return null;
  return { game_id: "ptcg", key, usd, eur, tcgplayer_id: pid != null ? String(pid) : null, source: "tcgdex", source_updated_at: t.updated ?? cm.updated ?? null, synced_at: now };
}

/** Pokémon printing keys ("OBF 125") from decklists, grouped by set code. */
export function ptcgKeysBySet(keys: Iterable<string>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const k of keys) {
    const [set, number] = k.split(" ");
    if (!set || !number) continue;
    out.set(set, [...(out.get(set) ?? []), number]);
  }
  return out;
}

/** "006" and "6" are the same TCGdex localId */
export const sameLocalId = (a: string, b: string) => a.replace(/^0+(?=\d)/, "").toUpperCase() === b.replace(/^0+(?=\d)/, "").toUpperCase();
