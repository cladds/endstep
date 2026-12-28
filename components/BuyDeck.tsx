import Link from "@/components/Link";
import CopyList from "@/components/CopyList";
import { cardmarketList, cardmarketWants, fmtUsd, goUrl, isBasic, massEntryLines, massEntryUrls, PRICE_SOURCE, type BuySection, type DeckPrice } from "@/lib/buy";
import { fmtDate } from "@/lib/format";

// Buy box on deck pages: TCGplayer Mass Entry (whole deck in one cart), the list for a Cardmarket
// wants list, a plain copy, and an estimated price where a source allows showing one.
export default function BuyDeck({ game, deck, from, price }: { game: string; deck: BuySection[]; from: string; price: DeckPrice | null }) {
  const urls = massEntryUrls(game, deck);
  const hasBasics = deck.some((s) => s.cards.some((c) => isBasic(game, c.name)));
  const noBasics = hasBasics ? massEntryUrls(game, deck, { skipBasics: true }) : [];
  const missing = massEntryLines(game, deck).skipped.filter((s) => s.reason === "no_printing");
  const plain = deck.map((s) => `${s.section}\n${s.cards.map((c) => `${c.qty} ${c.name}`).join("\n")}`).join("\n\n");
  const src = PRICE_SOURCE[game];
  const ev = (market: string, extra?: Record<string, string>) => ({
    "data-umami-event": "buy-deck", "data-umami-event-market": market, "data-umami-event-game": game,
    ...Object.fromEntries(Object.entries(extra ?? {}).map(([k, v]) => [`data-umami-event-${k}`, v])),
  });

  return (
    <aside className="panel buy-box" id="buy">
      <h3>Build this deck</h3>
      {price && src && (
        <p className="buy-price">
          About <strong>{fmtUsd(price.usd)}</strong> on TCGplayer
          <span className="meta"> (prices from <a href={src.url} target="_blank" rel="noopener">{src.label}</a>{price.updated ? `, ${fmtDate(price.updated)}` : ""}
          {price.priced < price.total ? `; ${price.priced} of ${price.total} cards priced` : ""})</span>
        </p>
      )}
      {urls.map((u, i) => (
        <p key={u}>
          <a className="btn" href={goUrl("tcgplayer", u, from)} rel="sponsored nofollow noopener" target="_blank" {...ev("tcgplayer", urls.length > 1 ? { part: String(i + 1) } : undefined)}>
            {urls.length > 1 ? `Buy on TCGplayer, part ${i + 1} of ${urls.length}` : "Buy this deck on TCGplayer"}
          </a>
        </p>
      ))}
      {noBasics.length === 1 && urls.length === 1 && (
        <p className="meta"><a href={goUrl("tcgplayer", noBasics[0], from)} rel="sponsored nofollow noopener" target="_blank" {...ev("tcgplayer", { basics: "skip" })}>
          Without basic {game === "mtg" ? "lands" : "energy"}
        </a></p>
      )}
      {missing.length > 0 && <p className="meta">Not in the TCGplayer cart (no set code): {missing.map((m) => m.name).join(", ")}.</p>}
      <p className="buy-row">
        <CopyList text={cardmarketList(game, deck)} label="Copy for Cardmarket" event="copy-deck-cardmarket" />
        <a className="btn secondary" href={goUrl("cardmarket", cardmarketWants(game), from)} rel="sponsored nofollow noopener" target="_blank" {...ev("cardmarket")}>Cardmarket wants</a>
      </p>
      <p><CopyList text={plain} label="Copy list" event="copy-deck" /></p>
      <p className="meta buy-note">
        Paste the Cardmarket copy into a new wants list. Endstep may earn a commission from these links. <Link href="/disclosure">Affiliate links</Link>
      </p>
    </aside>
  );
}
