// Outbound buy links. Every marketplace link goes through /go so clicks are counted
// and the affiliate wrapper can change without touching pages.
// Bases come from env so nothing is hardcoded. Unset = plain link, no tracking.

export type Market = "tcgplayer" | "cardmarket" | "cardnexus";

const SEARCH: Record<Market, (q: string) => string> = {
  tcgplayer: (q) => `https://www.tcgplayer.com/search/flesh-and-blood-tcg/product?q=${encodeURIComponent(q)}`,
  cardmarket: (q) => `https://www.cardmarket.com/en/FleshAndBlood/Products/Search?searchString=${encodeURIComponent(q)}`,
  cardnexus: (q) => `https://cardnexus.com/search?q=${encodeURIComponent(q)}`,
};

export function marketUrl(market: Market, query: string) {
  return SEARCH[market](query);
}

// Wrap a destination in the market's affiliate tracking. Called server side only, from /go.
export function wrapAffiliate(market: Market, dest: string) {
  switch (market) {
    case "tcgplayer": {
      // Impact deep link base, e.g. https://partner.tcgplayer.com/c/XXXX/YYYY/ZZZZ
      const base = process.env.TCGPLAYER_IMPACT_BASE;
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
