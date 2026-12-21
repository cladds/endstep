// Whole-deck buy links and deck prices. Pure functions, no I/O, so node:test can run them.
//
// TCGplayer Mass Entry (checked against tcgplayer.com's own Mass Entry code, Dec 2026):
//   https://www.tcgplayer.com/massentry?productline=<name>&c=<line>||<line>||...
// - productline must equal the Mass Entry product line *name* (case-insensitive): "Flesh & Blood TCG",
//   "Magic", "Pokemon", "YuGiOh", "One Piece Card Game". Anything else silently falls back to Magic.
// - each line is "<qty> <name>", optionally " [<set code>]" and then " <card number>".
// - TCGplayer encodes each line and joins with a raw "||"; we do the same.
// - Pokémon lines must carry a set code, and TCGplayer's Pokémon product names include the number:
//   "Charizard ex - 125/197 [OBF]", "Charmander - 004/165 [MEW]", promos "Pecharunt - 149 [SVP]",
//   "Basic Fire Energy - 002 [SVE]". Some products break the pattern ("Dusknoir" in PRE), so when the
//   price sync has TCGdex's TCGplayer product id we send "<qty>-<product id>" instead, which is exact.
// Nothing documents a length limit, so long lists are split under MAX_URL (the Impact wrapper encodes
// the URL again, and some proxies stop at 8 KB).

export type BuyLine = {
  qty: number; name: string; card_id?: string | null; printing?: string | null;
  /** MTG: Scryfall layout, so DFCs use the front face */
  layout?: string | null;
  /** FaB: the card exists in one pitch only, so TCGplayer's product has no colour ("Skyzyk", not "Skyzyk (Red)") */
  one_pitch?: boolean;
  /** Pokémon: the set's printed total, for "125/197" */
  printed_total?: number | null;
  /** Pokémon: TCGplayer product id (from TCGdex via card_prices) */
  tcgplayer_id?: string | null;
};
export type BuySection = { section: string; cards: BuyLine[] };
export type BuyOptions = { skipBasics?: boolean };

export const PRODUCT_LINE: Record<string, string> = {
  fab: "Flesh & Blood TCG", mtg: "Magic", ptcg: "Pokemon", ygo: "YuGiOh", op: "One Piece Card Game",
};
export const MAX_URL = 6000;
const MASS_ENTRY = "https://www.tcgplayer.com/massentry";

/** Limitless promo codes -> TCGplayer Mass Entry set codes */
const PTCG_SET_ALIAS: Record<string, string> = { "PR-SV": "SVP", "PR-SW": "SWSD", "PR-ME": "MEP" };

/** MTG layouts whose TCGplayer product is named after the front face only */
const FRONT_FACE_LAYOUTS = new Set(["transform", "modal_dfc", "adventure", "flip", "meld", "prepare", "reversible_card"]);

const PTCG_BASIC = /^(basic\s+(\{[A-Z]\}|\w+)\s+energy|(grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy)\s+energy)$/i;
const MTG_BASIC = /^(snow-covered\s+)?(plains|island|swamp|mountain|forest|wastes)$/i;

/** Basic energy or basic land, which players usually own already. */
export function isBasic(game: string, name: string): boolean {
  if (game === "ptcg") return PTCG_BASIC.test(name.trim());
  if (game === "mtg") return MTG_BASIC.test(name.trim());
  return false;
}

/**
 * "Feeding Frenzy (red)" -> "Feeding Frenzy (Red)". TCGplayer drops the colour when a card has one pitch
 * only ("Skyzyk") and on split cards ("Arcane Seeds // Life"). Cards in two pitches keep it ("Flourish (Yellow)").
 */
export function fabName(name: string, onePitch = false): string {
  const n = name.trim();
  if (onePitch || n.includes(" // ")) return n.replace(/\s*\((red|yellow|blue)\)$/i, "");
  return n.replace(/\((red|yellow|blue)\)$/i, (_, c: string) => `(${c[0].toUpperCase()}${c.slice(1).toLowerCase()})`);
}

/** MTG: split cards keep "Fire // Ice"; DFCs, adventures and flip cards use the front face. Unknown layout keeps the name. */
export function mtgName(name: string, layout?: string | null): string {
  const n = name.trim();
  if (!n.includes(" // ")) return n;
  return layout && FRONT_FACE_LAYOUTS.has(layout) ? n.split(" // ")[0] : n;
}

/** Pokémon sets whose TCGplayer names carry the number without a total */
const PTCG_NO_TOTAL = new Set(["SVP", "MEP", "SWSD", "SVE", "MEE"]);
const ENERGY: Record<string, string> = { G: "Grass", R: "Fire", W: "Water", L: "Lightning", P: "Psychic", F: "Fighting", D: "Darkness", M: "Metal", Y: "Fairy" };

/** TCGplayer's Pokémon product name: "Charizard ex - 125/197", "Pecharunt - 149", "Basic Fire Energy - 002" */
export function ptcgName(name: string, set: string, number: string, printedTotal?: number | null): string {
  let n = name.trim().replace(/^Basic \{([A-Z])\} Energy$/, (m, t: string) => (ENERGY[t] ? `Basic ${ENERGY[t]} Energy` : m));
  if (/^(grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy) energy$/i.test(n)) n = `Basic ${n}`;
  if (!/^\d+$/.test(number)) return `${n} - ${number}`;
  const pad = (x: number | string) => String(x).padStart(3, "0");
  return printedTotal && !PTCG_NO_TOTAL.has(set) ? `${n} - ${pad(number)}/${pad(printedTotal)}` : `${n} - ${pad(number)}`;
}

/** Pokémon printing "OBF 125" / "PR-SV 149" -> { set: "OBF", number: "125" } */
export function ptcgPrinting(printing: string | null | undefined): { set: string; number: string } | null {
  const m = printing?.trim().match(/^([A-Za-z0-9-]+)\s+([A-Za-z]*\d+[A-Za-z]*)$/);
  if (!m) return null;
  const set = m[1].toUpperCase();
  return { set: PTCG_SET_ALIAS[set] ?? set, number: m[2].replace(/^0+(?=\d)/, "") };
}

/** One Piece card number from card_id or printing: "OP01-016", "ST10-002", "P-055" */
export function opNumber(line: BuyLine): string | null {
  for (const v of [line.card_id, line.printing]) {
    const s = v?.trim().replace(/\s+/, "-").toUpperCase();
    const m = s?.match(/^([A-Z]+\d*)-(\d{1,3})$/);
    if (m) return `${m[1]}-${m[2].padStart(3, "0")}`;
  }
  return null;
}
/** TCGplayer's One Piece set code for a card number: "OP01-016" -> "OP01", promos "P-055" -> "OP-PR" */
const opSet = (num: string) => { const s = num.split("-")[0]; return s === "P" ? "OP-PR" : s; };

/** The Mass Entry line for one deck line, or null when TCGplayer can't take it (Pokémon without a printing). */
export function entryLine(game: string, line: BuyLine): string | null {
  const qty = Math.max(1, Math.floor(Number(line.qty) || 1));
  switch (game) {
    case "fab": return `${qty} ${fabName(line.name, line.one_pitch)}`;
    case "mtg": return `${qty} ${mtgName(line.name, line.layout)}`;
    case "ptcg": {
      if (line.tcgplayer_id && /^\d+$/.test(line.tcgplayer_id)) return `${qty}-${line.tcgplayer_id}`;
      const p = ptcgPrinting(line.printing);
      return p ? `${qty} ${ptcgName(line.name, p.set, p.number, line.printed_total)} [${p.set}]` : null;
    }
    case "op": {
      const num = opNumber(line);
      return num ? `${qty} ${line.name.trim()} [${opSet(num)}] ${num}` : `${qty} ${line.name.trim()}`;
    }
    default: return `${qty} ${line.name.trim()}`;
  }
}

/** Mass Entry lines for a deck, same entries merged, plus the cards left out and why. */
export function massEntryLines(game: string, deck: BuySection[], opts: BuyOptions = {}) {
  const qty = new Map<string, number>();
  const skipped: { name: string; qty: number; reason: "basic" | "no_printing" }[] = [];
  for (const s of deck ?? []) for (const c of s.cards ?? []) {
    if (!c?.name) continue;
    if (opts.skipBasics && isBasic(game, c.name)) { skipped.push({ name: c.name, qty: c.qty, reason: "basic" }); continue; }
    const e = entryLine(game, { ...c, qty: 1 });
    if (!e) { skipped.push({ name: c.name, qty: c.qty, reason: "no_printing" }); continue; }
    const key = e.slice(1); // drop the "1", keep " name" or "-productid"
    qty.set(key, (qty.get(key) ?? 0) + Math.max(1, Math.floor(Number(c.qty) || 1)));
  }
  return { lines: [...qty].map(([k, n]) => `${n}${k}`), skipped };
}

const build = (game: string, lines: string[]) =>
  `${MASS_ENTRY}?productline=${encodeURIComponent(PRODUCT_LINE[game] ?? "Magic")}&c=${lines.map(encodeURIComponent).join("||")}`;

/** Mass Entry URLs for a deck: one, or several parts when one would pass MAX_URL. Empty when nothing can be entered. */
export function massEntryUrls(game: string, deck: BuySection[], opts: BuyOptions = {}, max = MAX_URL): string[] {
  const { lines } = massEntryLines(game, deck, opts);
  const out: string[] = [];
  let cur: string[] = [];
  for (const l of lines) {
    if (cur.length && build(game, [...cur, l]).length > max) { out.push(build(game, cur)); cur = []; }
    cur.push(l);
  }
  if (cur.length) out.push(build(game, cur));
  return out;
}

/** The deck's Mass Entry URL (first part if it had to be split), or null. */
export function massEntryUrl(game: string, deck: BuySection[], opts: BuyOptions = {}): string | null {
  return massEntryUrls(game, deck, opts)[0] ?? null;
}

/** Our outbound link: /go logs the click and adds the affiliate wrapper. */
export const goUrl = (market: "tcgplayer" | "cardmarket", dest: string, from: string) =>
  `/go?m=${market}&u=${encodeURIComponent(dest)}&from=${encodeURIComponent(from)}`;

/** Cardmarket has no URL import; its Wants page takes a pasted list. One Piece wants the card number after the name. */
export function cardmarketList(game: string, deck: BuySection[]): string {
  const rows: string[] = [];
  for (const s of deck ?? []) for (const c of s.cards ?? []) {
    if (!c?.name) continue;
    if (game === "op") { const n = opNumber(c); rows.push(`${c.qty} ${c.name.trim()}${n ? ` ${n}` : ""}`); continue; }
    if (game === "ptcg") { const p = ptcgPrinting(c.printing); rows.push(`${c.qty} ${c.name.trim()}${p ? ` ${p.set} ${p.number}` : ""}`); continue; }
    rows.push(`${c.qty} ${game === "fab" ? fabName(c.name, c.one_pitch) : game === "mtg" ? mtgName(c.name, c.layout) : c.name.trim()}`);
  }
  return rows.join("\n");
}

export const CARDMARKET_GAME: Record<string, string> = {
  fab: "FleshAndBlood", mtg: "Magic", ptcg: "Pokemon", ygo: "YuGiOh", op: "OnePiece",
};
export const cardmarketWants = (game: string) => `https://www.cardmarket.com/en/${CARDMARKET_GAME[game] ?? "FleshAndBlood"}/Wants`;

// ---------- prices ----------

/** Which source prices each game. Only sources whose terms allow showing prices; none for FaB or One Piece yet. */
export const PRICE_SOURCE: Record<string, { label: string; url: string }> = {
  mtg: { label: "Scryfall", url: "https://scryfall.com" },
  ptcg: { label: "TCGdex", url: "https://tcgdex.dev" },
  ygo: { label: "YGOPRODeck", url: "https://ygoprodeck.com" },
};

/** card_prices key for a deck line: Pokémon decklists name a printing ("OBF 125"), other games a card id. */
export function priceKey(game: string, line: BuyLine): string | null {
  if (game === "ptcg") { const p = ptcgPrinting(line.printing); return p ? `${p.set} ${p.number}` : null; }
  return line.card_id ?? null;
}

export type DeckPrice = { usd: number; priced: number; total: number; updated: string | null };

/**
 * Sum of qty x price over the deck. Basics count as priced at their price when we have one and are
 * otherwise left out of both counts. Returns null unless at least 80% of the other cards have a price.
 */
export function deckPrice(game: string, deck: BuySection[], prices: Map<string, { usd: number | null; updated?: string | null }>): DeckPrice | null {
  let usd = 0, priced = 0, total = 0, updated: string | null = null;
  for (const s of deck ?? []) for (const c of s.cards ?? []) {
    const k = priceKey(game, c);
    const p = k ? prices.get(k) : undefined;
    const basic = isBasic(game, c.name);
    if (!basic) total += c.qty;
    if (p?.usd != null) {
      usd += p.usd * c.qty;
      if (!basic) priced += c.qty;
      if (p.updated && (!updated || p.updated > updated)) updated = p.updated;
    }
  }
  if (!total || priced / total < 0.8) return null;
  return { usd: Math.round(usd * 100) / 100, priced, total, updated };
}

/** "$1,234" for big decks, "$12.50" under $100 */
export const fmtUsd = (n: number) => `$${n >= 100 ? Math.round(n).toLocaleString("en-US") : n.toFixed(2)}`;
