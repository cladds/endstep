import { NextResponse } from "next/server";
import { marketUrl, safeMarketUrl, wrapAffiliate, type Market } from "@/lib/affiliate";

// Outbound marketplace links. /go?m=tcgplayer&q=Card+Name or /go?m=tcgplayer&u=https://www.tcgplayer.com/...
// Logs the click and redirects through the affiliate wrapper.
const MARKETS = new Set<Market>(["tcgplayer", "cardmarket", "cardnexus"]);

export async function GET(req: Request) {
  const url = new URL(req.url);
  const m = url.searchParams.get("m") as Market | null;
  if (!m || !MARKETS.has(m)) return NextResponse.redirect(new URL("/", url.origin));
  const u = url.searchParams.get("u");
  const q = url.searchParams.get("q")?.slice(0, 200) ?? "";
  const dest = u ? safeMarketUrl(m, u) : q ? marketUrl(m, q) : null;
  if (!dest) return NextResponse.redirect(new URL("/", url.origin));

  console.log(JSON.stringify({ evt: "outbound", market: m, q: q || undefined, direct: !!u, from: url.searchParams.get("from") }));
  // tag the visit; also stops the host carrying our own query string over to a destination without one
  const tagged = new URL(dest);
  tagged.searchParams.set("utm_source", "endstep");
  return NextResponse.redirect(wrapAffiliate(m, tagged.href), 302);
}
