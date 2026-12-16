import Link from "next/link";
import { notFound } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { placementLabel } from "@/lib/types";
import { cardImage } from "@/lib/cards";
import { flag } from "@/lib/country";
import { tcgplayerMassEntry, marketCardName } from "@/lib/affiliate";
import CopyList from "@/components/CopyList";

export const dynamic = "force-dynamic";

type Params = Promise<{ game: string; id: string }>;
type Line = { qty: number; name: string; card_id?: string | null; printing?: string | null };
type Section = { section: string; cards: Line[] };

const PITCH: Record<number, string> = { 1: "pitch-red", 2: "pitch-yellow", 3: "pitch-blue" };

async function load(id: string) {
  const supabase = await supabaseServer();
  const { data } = await supabase
    .from("results")
    .select("id, placement, placement_label, decklist_url, deck, players(slug, name, country), archetypes(slug, name, game_id, cards(printings)), events(slug, name, start_date, game_id, formats(label))")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  return { supabase, r: data as any };
}

export async function generateMetadata({ params }: { params: Params }) {
  const { id } = await params;
  const { r } = await load(id);
  if (!r) return { title: "Decklist" };
  return {
    title: `${r.players?.name} - ${r.archetypes?.name ?? "Deck"} - ${r.events?.name}`,
    description: `${placementLabel(r.placement, r.placement_label)} at ${r.events?.name} with ${r.archetypes?.name}. Full decklist with card prices on TCGplayer.`,
    alternates: { canonical: `/${r.events?.game_id ?? "fab"}/decks/${id}` },
    openGraph: cardImage(r.archetypes?.cards?.printings) ? { images: [cardImage(r.archetypes?.cards?.printings)!] } : undefined,
  };
}

export default async function DeckPage({ params }: { params: Params }) {
  const { game, id } = await params;
  const { supabase, r } = await load(id);
  if (!r) notFound();
  const deck: Section[] = Array.isArray(r.deck) ? r.deck : [];

  const ids = [...new Set(deck.flatMap((s) => s.cards.map((c) => c.card_id)).filter(Boolean))] as string[];
  const { data: cards } = ids.length
    ? await supabase.from("cards").select("id, name, pitch, type_text, printings").eq("game_id", game).in("id", ids)
    : { data: [] as any[] };
  const byId = new Map((cards ?? []).map((c: any) => [c.id, c]));
  const printing = (l: Line) => {
    const c: any = l.card_id ? byId.get(l.card_id) : null;
    return c?.printings?.find((p: any) => p.id === l.printing) ?? c?.printings?.at(-1) ?? null;
  };

  const all = deck.flatMap((s) => s.cards);
  const mainCount = deck.filter((s) => !/hero|weapon|equipment/i.test(s.section)).reduce((n, s) => n + s.cards.reduce((m, c) => m + c.qty, 0), 0);
  const text = deck.map((s) => `${s.section}\n${s.cards.map((c) => `${c.qty} ${marketCardName(c.name)}`).join("\n")}`).join("\n\n");
  const mass = tcgplayerMassEntry(all.map((c) => ({ qty: c.qty, name: marketCardName(c.name) })));
  const heroImg = cardImage(r.archetypes?.cards?.printings);
  const from = `/${game}/decks/${id}`;

  return (
    <div className="grid">
      <div>
        <p className="kicker">{placementLabel(r.placement, r.placement_label)} · {r.events?.formats?.label ?? "Decklist"}</p>
        <h1>{r.archetypes?.name ?? "Decklist"}</h1>
        <p className="meta">
          {flag(r.players?.country)} <Link href={`/players/${r.players?.slug}`}>{r.players?.name}</Link>
          {" · "}<Link href={`/${game}/events/${r.events?.slug}`}>{r.events?.name}</Link>
          {" · "}{r.events?.start_date}
          {r.decklist_url && <> · <a href={r.decklist_url} target="_blank" rel="noopener nofollow">Official list</a></>}
        </p>

        {deck.length ? (
          <>
            <p className="meta">{mainCount} cards in the deck, plus hero, weapons and equipment.</p>
            {deck.map((s) => (
              <section key={s.section}>
                <h2>{s.section} <span className="meta">({s.cards.reduce((n, c) => n + c.qty, 0)})</span></h2>
                <ul className="deck-list">
                  {s.cards.map((c) => {
                    const card: any = c.card_id ? byId.get(c.card_id) : null;
                    const p = printing(c);
                    const tcg = p?.tcgplayer_url as string | undefined;
                    return (
                      <li key={`${s.section}-${c.name}`} className={card?.pitch ? PITCH[card.pitch] : undefined}>
                        {p?.image_url && <img src={p.image_url} alt="" loading="lazy" />}
                        <span className="deck-qty">{c.qty}</span>
                        <span className="deck-name">{c.name}</span>
                        <span className="deck-buy">
                          <a data-umami-event="buy-card" data-umami-event-market="tcgplayer" href={tcg ? `/go?m=tcgplayer&u=${encodeURIComponent(tcg)}&from=${from}` : `/go?m=tcgplayer&q=${encodeURIComponent(marketCardName(c.name))}&from=${from}`} rel="sponsored nofollow noopener" target="_blank">TCGplayer</a>
                          <a data-umami-event="buy-card" data-umami-event-market="cardmarket" href={`/go?m=cardmarket&q=${encodeURIComponent(c.name.replace(/\s*\((red|yellow|blue)\)$/i, ""))}&from=${from}`} rel="sponsored nofollow noopener" target="_blank">Cardmarket</a>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </>
        ) : (
          <p className="meta">
            We don't have this card list yet.{" "}
            {r.decklist_url && <a href={r.decklist_url} target="_blank" rel="noopener nofollow">See it on the official site.</a>}
          </p>
        )}
      </div>

      <div>
        {heroImg && <img src={heroImg} alt={r.archetypes?.name} className="deck-hero" />}
        {deck.length > 0 && (
          <aside className="panel buy-box">
            <h3>Build this deck</h3>
            <p><a className="btn" data-umami-event="buy-deck" data-umami-event-market="tcgplayer" href={`/go?m=tcgplayer&u=${encodeURIComponent(mass)}&from=${from}`} rel="sponsored nofollow noopener" target="_blank">Buy the deck on TCGplayer</a></p>
            <p><CopyList text={text} /></p>
            <p className="meta" style={{ fontSize: 13 }}>
              Paste the copied list into a Cardmarket wants list. Endstep may earn a commission from marketplace links. <Link href="/disclosure">Affiliate links</Link>
            </p>
          </aside>
        )}
      </div>
    </div>
  );
}
