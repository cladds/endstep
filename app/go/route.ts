import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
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
  const g = url.searchParams.get("g") ?? "fab";
  const dest = u ? safeMarketUrl(m, u) : q ? marketUrl(m, q, g) : null;
  if (!dest) return NextResponse.redirect(new URL("/", url.origin));

  const from = url.searchParams.get("from");
  const kind = from === "footer" ? "footer" : u && /massentry/i.test(u) ? "deck" : from?.includes("/decks/") ? "card" : "other";
  // Only count clicks from real browsers. Crawlers that ignore robots.txt request every buy link on a
  // page within minutes; they send no Sec-Fetch-User header (set by browsers on a user click) or a bot UA.
  const ua = req.headers.get("user-agent") ?? "";
  const human = req.headers.get("sec-fetch-user") === "?1" && !/bot|crawl|spider|slurp|preview|fetch|python|curl|wget|headless/i.test(ua);
  if (human) {
    const supabase = await supabaseServer();
    await supabase.rpc("log_click", { market: m, kind, from_path: from, query: q || null });
  }
  console.log(JSON.stringify({ evt: "outbound", market: m, q: q || undefined, direct: !!u, from: url.searchParams.get("from"), human }));
  // tag the visit; also stops the host carrying our own query string over to a destination without one
  const tagged = new URL(dest);
  tagged.searchParams.set("utm_source", "endstep");
  return NextResponse.redirect(wrapAffiliate(m, tagged.href), 302);
}
