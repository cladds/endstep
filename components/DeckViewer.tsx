"use client";
import { useState } from "react";

export type ViewCard = { qty: number; name: string; img: string | null; pitch: number | null; cost: string | null; kind: string; tcg: string; cm: string };
export type ViewSection = { section: string; cards: ViewCard[] };

const PITCH = ["", "pitch-red", "pitch-yellow", "pitch-blue"];

// Decklist with two views: card images (default) and a compact list with hover previews.
export default function DeckViewer({ sections }: { sections: ViewSection[] }) {
  const [view, setView] = useState<"cards" | "list">("cards");
  const [hover, setHover] = useState<{ img: string; y: number } | null>(null);
  return (
    <div className="deck-viewer">
      <div className="chips view-toggle" role="tablist">
        {(["cards", "list"] as const).map((v) => (
          <button key={v} role="tab" aria-selected={view === v} className={view === v ? "chip on" : "chip"} onClick={() => setView(v)}>{v === "cards" ? "Cards" : "List"}</button>
        ))}
      </div>
      {sections.map((s) => (
        <section key={s.section}>
          <h2>{s.section} <span className="meta">({s.cards.reduce((n, c) => n + c.qty, 0)})</span></h2>
          {view === "cards" ? (
            <ul className="card-grid">
              {s.cards.map((c) => (
                <li key={c.name} className={c.pitch ? PITCH[c.pitch] : undefined}>
                  <a href={c.tcg} target="_blank" rel="sponsored nofollow noopener" data-umami-event="buy-card" data-umami-event-market="tcgplayer" title={`${c.name} on TCGplayer`}>
                    {c.img ? <img src={c.img} alt={c.name} loading="lazy" /> : <span className="card-missing">{c.name}</span>}
                    <span className="card-qty">{c.qty}</span>
                  </a>
                  <span className="card-cap">{c.name}</span>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="deck-list" onMouseLeave={() => setHover(null)}>
              {s.cards.map((c) => (
                <li key={c.name} className={c.pitch ? PITCH[c.pitch] : undefined}
                  onMouseEnter={(e) => c.img && setHover({ img: c.img, y: (e.currentTarget as HTMLElement).getBoundingClientRect().top })}>
                  <span className="deck-qty">{c.qty}</span>
                  <span className="deck-name">{c.name}{c.cost ? <span className="meta"> · cost {c.cost}</span> : null}</span>
                  <span className="deck-buy">
                    <a data-umami-event="buy-card" data-umami-event-market="tcgplayer" href={c.tcg} rel="sponsored nofollow noopener" target="_blank">TCGplayer</a>
                    <a data-umami-event="buy-card" data-umami-event-market="cardmarket" href={c.cm} rel="sponsored nofollow noopener" target="_blank">Cardmarket</a>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
      {view === "list" && hover && <img className="card-hover" src={hover.img} alt="" style={{ top: Math.max(80, Math.min(hover.y - 120, (typeof window !== "undefined" ? window.innerHeight : 800) - 380)) }} />}
    </div>
  );
}
