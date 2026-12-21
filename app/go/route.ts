import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { marketUrl, safeMarketUrl, wrapAffiliate, type Market } from "@/lib/affiliate";
import { supabasePublic } from "@/lib/supabase/public";
import { loadBuyDeck } from "@/lib/buy-data";
import { massEntryUrl } from "@/lib/buy";

// Outbound marketplace links. /go?m=tcgplayer&q=Card+Name or /go?m=tcgplayer&u=https://www.tcgplayer.com/...
// or /go?m=tcgplayer&deck=<result id> (Mass Entry for that decklist, so list pages needn't load decks).
// Logs the click and redirects through the affiliate wrapper.
const MARKETS = new Set<Market>(["tcgplayer", "cardmarket", "cardnexus"]);

export async function GET(req: Request) {
  const url = new URL(req.url);
  const m = url.searchParams.get("m") as Market | null;
  if (!m || !MARKETS.has(m)) return NextResponse.redirect(new URL("/", url.origin));
  const u = url.searchParams.get("u");
  const q = url.searchParams.get("q")?.slice(0, 200) ?? "";
  const g = url.searchParams.get("g") ?? "fab";
  const deckId = m === "tcgplayer" ? url.searchParams.get("deck") : null;
  const built = deckId ? await loadBuyDeck(supabasePublic(), deckId) : null;
  const deckUrl = built ? massEntryUrl(built.game, built.deck) : null;
  const dest = deckUrl ?? (u ? safeMarketUrl(m, u) : q ? marketUrl(m, q, g) : null);
  if (!dest) return NextResponse.redirect(new URL("/", url.origin));

  const from = url.searchParams.get("from");
  const kind = from === "footer" ? "footer" : deckUrl || (u && /massentry/i.test(u)) ? "deck" : from?.includes("/decks/") ? "card" : "other";
  // Only count clicks from real browsers. Crawlers that ignore robots.txt request every buy link on a
  // page within minutes; they send no Sec-Fetch-User header (set by browsers on a user click) or a bot UA.
  const ua = req.headers.get("user-agent") ?? "";
  const human = req.headers.get("sec-fetch-user") === "?1" && !/bot|crawl|spider|slurp|preview|fetch|python|curl|wget|headless/i.test(ua);
  if (human) {
    const supabase = await supabaseServer();
    await supabase.rpc("log_click", { market: m, kind, from_path: from, query: q || null });
  }
  console.log(JSON.stringify({ evt: "outbound", market: m, q: q || undefined, direct: !!u, from: url.searchParams.get("from"), human }));
  // tag the visit; also stops the host carrying our own query string over to a destination without one.
  // Appended as text: re-serialising with searchParams would turn Mass Entry's %20 into "+" and its raw "||" into %7C%7C.
  const [base, hash] = dest.split("#", 2);
  const tagged = /[?&]utm_source=/.test(base) ? dest : `${base}${base.includes("?") ? "&" : "?"}utm_source=endstep${hash ? `#${hash}` : ""}`;
  return NextResponse.redirect(wrapAffiliate(m, tagged), 302);
}
