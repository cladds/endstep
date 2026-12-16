import { NextResponse } from "next/server";
import { marketUrl, wrapAffiliate, type Market } from "@/lib/affiliate";

// /go?m=tcgplayer&q=Card+Name&from=/fab/events/slug
// Counts the click (Netlify function logs for now, table later) and redirects with tracking.
const MARKETS = new Set<Market>(["tcgplayer", "cardmarket", "cardnexus"]);

export async function GET(req: Request) {
  const url = new URL(req.url);
  const m = url.searchParams.get("m") as Market | null;
  const q = url.searchParams.get("q")?.slice(0, 200) ?? "";
  if (!m || !MARKETS.has(m) || !q) return NextResponse.redirect(new URL("/", url.origin));

  console.log(JSON.stringify({ evt: "outbound", market: m, q, from: url.searchParams.get("from") }));
  return NextResponse.redirect(wrapAffiliate(m, marketUrl(m, q)), 302);
}
