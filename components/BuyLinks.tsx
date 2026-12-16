import { headers } from "next/headers";
import Link from "next/link";
import { MARKET_LABEL, marketsFor } from "@/lib/affiliate";

// "Buy this" row for a card, hero or decklist. Affiliate links, disclosed.
export default async function BuyLinks({ query, from }: { query: string; from?: string }) {
  const h = await headers();
  const country = h.get("x-country") ?? h.get("x-nf-geo-country") ?? null;
  const markets = marketsFor(country);

  return (
    <div className="panel">
      <span className="label">Buy</span>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: "10px 0" }}>
        {markets.map((m) => (
          <a
            key={m}
            className="btn"
            rel="sponsored nofollow noopener"
            target="_blank"
            href={`/go?m=${m}&q=${encodeURIComponent(query)}${from ? `&from=${encodeURIComponent(from)}` : ""}`}
          >
            {MARKET_LABEL[m]}
          </a>
        ))}
      </div>
      <span className="meta" style={{ fontSize: 13 }}>
        Endstep may earn a commission from these links. <Link href="/disclosure">How we make money</Link>
      </span>
    </div>
  );
}
