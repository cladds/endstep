// Outbound buy links. Every marketplace link goes through /go so clicks are counted
// and the affiliate wrapper can change without touching pages.
// Bases come from env so nothing is hardcoded. Unset = plain link, no tracking.

export type Market = "tcgplayer" | "cardmarket" | "cardnexus";

// Marketplace category per game, for search links
const TCG_CAT: Record<string, string> = { fab: "flesh-and-blood-tcg", ptcg: "pokemon" };
const CM_GAME: Record<string, string> = { fab: "FleshAndBlood", ptcg: "Pokemon" };
const SEARCH: Record<Market, (q: string, g: string) => string> = {
  tcgplayer: (q, g) => `https://www.tcgplayer.com/search/${TCG_CAT[g] ?? "all"}/product?q=${encodeURIComponent(q)}`,
  cardmarket: (q, g) => `https://www.cardmarket.com/en/${CM_GAME[g] ?? "FleshAndBlood"}/Products/Search?searchString=${encodeURIComponent(q)}`,
  cardnexus: (q) => `https://cardnexus.com/search?q=${encodeURIComponent(q)}`,
};

export function marketUrl(market: Market, query: string, game = "fab") {
  return SEARCH[market](query, game);
}

// Wrap a destination in the market's affiliate tracking. Called server side only, from /go.
export function wrapAffiliate(market: Market, dest: string) {
  switch (market) {
    case "tcgplayer": {
      // Impact deep link: our partner id 8466201, the programme's deep-linkable text link 1830156, programme 21018.
      // Affiliate ids are public in every link, so this isn't a secret; env can override.
      const base = process.env.TCGPLAYER_IMPACT_BASE ?? "https://partner.tcgplayer.com/c/8466201/1830156/21018";
      return base ? `${base}?u=${encodeURIComponent(dest)}` : dest;
    }
    case "cardnexus": {
      const base = process.env.CARDNEXUS_IMPACT_BASE;
      return base ? `${base}?u=${encodeURIComponent(dest)}` : dest;
    }
    case "cardmarket": {
      // Cardmarket's programme is a user referral scheme. Verify the param name when signed up.
      const ref = process.env.CARDMARKET_REFERRER;
      if (!ref) return dest;
      const u = new URL(dest);
      u.searchParams.set("referrer", ref);
      return u.toString();
    }
  }
}

// Pick markets by visitor region: EU and UK see Cardmarket first, everyone else TCGplayer.
export function marketsFor(country: string | null): Market[] {
  const eu = new Set(["GB", "IE", "DE", "FR", "ES", "IT", "NL", "BE", "AT", "PT", "PL", "SE", "DK", "FI", "CZ", "GR", "HU", "RO", "SK", "SI", "HR", "BG", "LT", "LV", "EE", "LU", "MT", "CY", "NO", "CH"]);
  return country && eu.has(country) ? ["cardmarket", "tcgplayer", "cardnexus"] : ["tcgplayer", "cardmarket", "cardnexus"];
}

export const MARKET_LABEL: Record<Market, string> = {
  tcgplayer: "TCGplayer",
  cardmarket: "Cardmarket",
  cardnexus: "CardNexus",
};

// Direct product or cart links are allowed only on the markets' own domains.
const HOSTS: Record<Market, RegExp> = {
  tcgplayer: /(^|\.)tcgplayer\.com$/,
  cardmarket: /(^|\.)cardmarket\.com$/,
  cardnexus: /(^|\.)cardnexus\.com$/,
};
export function safeMarketUrl(market: Market, raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && HOSTS[market].test(u.hostname) ? u.toString() : null;
  } catch { return null; }
}

// TCGplayer mass entry: the whole deck in one cart-building link.
export function tcgplayerMassEntry(cards: { qty: number; name: string }[]): string {
  const c = cards.map((x) => `${x.qty} ${x.name}`).join("||");
  return `https://www.tcgplayer.com/massentry?productline=Flesh%20and%20Blood%20TCG&c=${encodeURIComponent(c)}`;
}

// "Annihilate the Armed (red)" -> "Annihilate the Armed (Red)", as marketplaces list them
// Product names as TCGplayer writes them ("Feeding Frenzy (Red)"), for mass entry and copied lists.
export function marketCardName(name: string): string {
  return name.replace(/\((red|yellow|blue)\)$/i, (_, c: string) => `(${c[0].toUpperCase()}${c.slice(1).toLowerCase()})`);
}

// TCGplayer's search finds nothing when the pitch is in brackets, so search links use the bare name;
// its results list each pitch as its own product.
export function searchName(name: string): string {
  return name.replace(/\s*\((red|yellow|blue)\)$/i, "");
}
