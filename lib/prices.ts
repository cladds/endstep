// Flesh and Blood card prices from Cardmarket's public daily files (written OK from Cardmarket).
// Pure functions, no I/O: the sync job (netlify/functions/sync-fab-prices.mts) and card pages share them.
//
//   productList/products_singles_16.json  { products: [{ idProduct, name, idExpansion, idMetacard, ... }] }
//   priceGuide/price_guide_16.json        { createdAt, priceGuides: [{ idProduct, avg, low, trend, avg1, avg7, avg30, "avg-foil", ... }] }
//
// The product list has no set codes, collector numbers or URLs, and our printings (the-fab-cube) carry no
// Cardmarket id, so products match our cards by name and pitch only: "Snatch (Red)" -> Snatch, pitch 1.
// A name without a pitch suffix matches only when we have exactly one card of that name. Anything else
// (double-sided "A // B" products, names we lack, two of our cards for one key) stays unmatched, so a
// wrong price never shows. Prices are per card, so pages show the cheapest printing ("from"), not per printing.

export type CmProduct = { idProduct: number; name: string; idExpansion?: number | null; idMetacard?: number | null };
export type CmGuide = Record<string, number | null | undefined> & { idProduct: number };
export type OurCard = { id: string; name: string; pitch: number | null };
export type PriceRow = {
  cardmarket_id: number; foil: boolean; card_id: string; game_id: string;
  trend: number | null; avg: number | null; low: number | null; avg7: number | null; avg30: number | null;
  currency: string; updated_on: string | null;
};

const PITCH: Record<string, number> = { red: 1, yellow: 2, yelllow: 2, blue: 3, bleu: 3 };

/** Lowercase, no accents, straight apostrophes, single spaces: "Potion of Déjà Vu" -> "potion of deja vu" */
export function normName(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\u2018\u2019`]/g, "'")
    .toLowerCase().replace(/\s+/g, " ").trim();
}

/** "Snatch (Red)" -> { base: "snatch", pitch: 1 }; "Command and Conquer" -> { base: "command and conquer", pitch: null } */
export function parseCmName(name: string): { base: string; pitch: number | null } {
  const m = name.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  const p = m ? PITCH[m[2].trim().toLowerCase()] ?? (/^[123]$/.test(m[2].trim()) ? Number(m[2].trim()) : undefined) : undefined;
  return p ? { base: normName(m![1]), pitch: p } : { base: normName(name), pitch: null };
}

export type MatchResult = {
  matched: Map<number, string>;            // idProduct -> cards.id
  unmatched: CmProduct[];                  // no card of that name (and pitch)
  ambiguous: { product: CmProduct; cards: string[] }[];
};

export function matchProducts(products: CmProduct[], cards: OurCard[]): MatchResult {
  const byName = new Map<string, OurCard[]>();
  for (const c of cards) {
    const k = normName(c.name);
    byName.set(k, [...(byName.get(k) ?? []), c]);
  }
  const out: MatchResult = { matched: new Map(), unmatched: [], ambiguous: [] };
  for (const p of products) {
    const { base, pitch } = parseCmName(p.name);
    const named = byName.get(base) ?? [];
    const hits = pitch == null ? named : named.filter((c) => c.pitch === pitch);
    if (hits.length === 1) out.matched.set(p.idProduct, hits[0].id);
    else if (hits.length === 0) out.unmatched.push(p);
    else out.ambiguous.push({ product: p, cards: hits.map((c) => c.id) });
  }
  return out;
}

/** Cardmarket uses 0 for "no data" on some fields; keep real prices only. */
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null);

/** One row per matched product and foil state that has at least one price. */
export function priceRows(guides: CmGuide[], matched: Map<number, string>, updatedOn: string | null, game = "fab"): PriceRow[] {
  const rows: PriceRow[] = [];
  for (const g of guides) {
    const card = matched.get(g.idProduct);
    if (!card) continue;
    for (const foil of [false, true]) {
      const f = (k: string) => num(g[foil ? `${k}-foil` : k]);
      const row: PriceRow = {
        cardmarket_id: g.idProduct, foil, card_id: card, game_id: game,
        trend: f("trend"), avg: f("avg"), low: f("low"), avg7: f("avg7"), avg30: f("avg30"),
        currency: "EUR", updated_on: updatedOn,
      };
      if (row.trend != null || row.avg != null || row.low != null) rows.push(row);
    }
  }
  return rows;
}

/** The price a page shows for a row: the trend, else the 30-day average. */
export const shownPrice = (r: Pick<PriceRow, "trend" | "avg30">) => r.trend ?? r.avg30 ?? null;

export type CardPrice = { foil: boolean; eur: number; cardmarket_id: number; printings: number; updated_on: string | null };

/**
 * Cheapest price for one card (a cards row is one name and pitch), non-foil then foil.
 * `printings` counts the Cardmarket products priced for that foil state.
 */
export function cardPrice(rows: PriceRow[]): CardPrice[] {
  const out: CardPrice[] = [];
  for (const foil of [false, true]) {
    const priced = rows.filter((r) => r.foil === foil && shownPrice(r) != null);
    if (!priced.length) continue;
    const best = priced.reduce((a, b) => (shownPrice(b)! < shownPrice(a)! ? b : a));
    out.push({ foil, eur: shownPrice(best)!, cardmarket_id: best.cardmarket_id, printings: priced.length, updated_on: best.updated_on });
  }
  return out;
}

export const fmtEur = (n: number) => `€${n >= 100 ? Math.round(n).toLocaleString("en-GB") : n.toFixed(2)}`;

/**
 * Where a Cardmarket price links. The product list has no URL or slug, so this is Cardmarket's search for
 * the card name, through /go (counts the click; lib/affiliate.ts wrapAffiliate adds the referrer when set).
 * Change this one function if a product URL or another referral format comes later.
 */
export function cardmarketHref(name: string, from: string, game = "fab"): string {
  return `/go?m=cardmarket&q=${encodeURIComponent(name)}&g=${game}&from=${from}`;
}

export const PRICE_CREDIT = { label: "Prices from Cardmarket", url: "https://www.cardmarket.com/en/FleshAndBlood" };
