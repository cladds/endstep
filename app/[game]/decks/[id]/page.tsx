import { cache } from "react";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { supabasePublic } from "@/lib/supabase/public";
import { placementLabel } from "@/lib/types";
import { cardImage, cardHref } from "@/lib/cards";

import { searchName } from "@/lib/affiliate";
import BuyDeck from "@/components/BuyDeck";
import { deckPrice, priceKey, PRICE_SOURCE, type BuySection } from "@/lib/buy";
import { enrichForBuy, loadPrices } from "@/lib/buy-data";
import DeckReactions from "@/components/DeckReactions";
import DeckViewer, { type ViewSection } from "@/components/DeckViewer";
import { JsonLd, SITE, crumbs } from "@/lib/seo";
import { gameConfig } from "@/lib/games";
import { fmtDate } from "@/lib/format";
import { groupDeck, manaCurve, deckColors, colorName, type CardInfo } from "@/lib/mtg";
import { ColorPips } from "@/components/Mana";
import Flag from "@/components/Flag";
import { must } from "@/lib/must";

export const revalidate = 604800; // 7 days: these change only when a new event lands; edits purge straight away (lib/purge.ts)
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

type Params = Promise<{ game: string; id: string }>;
type Line = { qty: number; name: string; card_id?: string | null; printing?: string | null };
type Section = { section: string; cards: Line[] };

const PITCH: Record<number, string> = { 1: "pitch-red", 2: "pitch-yellow", 3: "pitch-blue" };

// metadata and page share one read per render
const load = cache(async (id: string) => {
  const supabase = supabasePublic();
  const { data } = await must(supabase
    .from("results")
    .select("*, players(slug, name, country), archetypes(slug, name, game_id, cards(printings)), events(slug, name, start_date, game_id, formats(label))")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle(), "deck");
  return { supabase, r: data as any };
});

export async function generateMetadata({ params }: { params: Params }) {
  const { id } = await params;
  const { r } = await load(id);
  if (!r) return { title: "Decklist" };
  return {
    title: `${r.archetypes?.name ?? "Deck"} decklist by ${r.players?.name}, ${r.events?.name}`,
    description: `${placementLabel(r.placement, r.placement_label)} at ${r.events?.name} with ${r.archetypes?.name}. Full decklist and card prices.`,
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
    ? await must(supabase.from("cards").select(`id, name, pitch, cost, type_text, types, printings${game === "mtg" ? ", attributes" : ""}`).eq("game_id", game).in("id", ids), "deck cards")
    : { data: [] as any[] };
  const byId = new Map((cards ?? []).map((c: any) => [c.id, c]));
  const printing = (l: Line) => {
    const c: any = l.card_id ? byId.get(l.card_id) : null;
    return c?.printings?.find((p: any) => p.id === l.printing) ?? c?.printings?.at(-1) ?? null;
  };

  const all = deck.flatMap((s) => s.cards);
  const mainCount = deck.filter((s) => !/hero|weapon|equipment/i.test(s.section)).reduce((n, s) => n + s.cards.reduce((m, c) => m + c.qty, 0), 0);
  // buy box: names as TCGplayer lists them (MTG front faces, FaB single-pitch cards without a colour)
  const buyDeck: BuySection[] = deck.length ? await enrichForBuy(supabase, game, deck) : [];
  const priceKeys = PRICE_SOURCE[game] ? [...new Set(all.map((c) => priceKey(game, c)).filter(Boolean))] as string[] : [];
  const price = priceKeys.length ? deckPrice(game, buyDeck, await loadPrices(supabase, game, priceKeys)) : null;
  const heroImg = cardImage(r.archetypes?.cards?.printings);
  const from = `/${game}/decks/${id}`;

  const mtg = game === "mtg";
  const kindOf = (card: any) => {
    const t: string = card?.type_text ?? "";
    // FaB type lines look like "Draconic Ninja Action - Attack" or "Generic Defense Reaction"
    return /attack reaction/i.test(t) ? "Attack reaction" : /defen[cs]e reaction/i.test(t) ? "Defense reaction" : /instant/i.test(t) ? "Instant"
      : /action/i.test(t) && /attack/i.test(t) ? "Attack action" : /action/i.test(t) ? "Non-attack action" : /block/i.test(t) ? "Block"
      : /equipment|weapon|hero/i.test(t) ? "Gear" : t ? "Other" : "Unknown";
  };
  const toView = (c: Line) => {
    const card: any = c.card_id ? byId.get(c.card_id) : null;
      const p = printing(c);
      const tcg = p?.tcgplayer_url as string | undefined;
      return {
        qty: c.qty, name: c.name, img: p?.image_url ?? cardImage(card?.printings), pitch: card?.pitch ?? null, cost: card?.cost ?? null, kind: kindOf(card),
        tcg: tcg ? `/go?m=tcgplayer&u=${encodeURIComponent(tcg)}&from=${from}` : `/go?m=tcgplayer&q=${encodeURIComponent(searchName(c.name))}&g=${game}&from=${from}`,
        href: card ? cardHref(game, card) : null,
        cm: `/go?m=cardmarket&q=${encodeURIComponent(c.name.replace(/\s*\((red|yellow|blue)\)$/i, ""))}&g=${game}&from=${from}`,
        ...(mtg ? { mana: card?.cost ?? null } : {}),
      };
  };
  // Magic: main deck grouped by card type under one heading, then sideboard; other games keep their sections
  const info = (l: Line): CardInfo | null => (l.card_id ? (byId.get(l.card_id) as CardInfo | undefined) ?? null : null);
  const grouped = mtg ? groupDeck(deck, info) : [];
  const mtgMain = grouped.filter((g) => g.zone === "main").reduce((n, g) => n + g.count, 0);
  const mtgSide = grouped.filter((g) => g.zone === "side").reduce((n, g) => n + g.count, 0);
  const view: ViewSection[] = mtg
    ? grouped.map((g, i) => ({
        section: g.zone === "command" ? "Command zone" : g.zone === "side" ? "Sideboard" : g.group!,
        sub: g.zone === "main",
        heading: g.zone === "main" && grouped.findIndex((x) => x.zone === "main") === i ? `Mainboard (${mtgMain})` : undefined,
        cards: g.lines.map(toView),
      }))
    : deck.map((s) => ({ section: s.section, cards: s.cards.map(toView) }));
  const curveMtg = mtg ? manaCurve(deck, info) : [];
  const curveMtgMax = Math.max(1, ...curveMtg.map((b) => b.n));
  const colors = mtg ? (r.colors ?? deckColors(deck, info)) : null;
  // breakdown of the main deck (not hero, weapons, equipment)
  const main = view.filter((s) => !/hero|weapon|equipment/i.test(s.section)).flatMap((s) => s.cards);
  const tally = (key: (c: (typeof main)[number]) => string | null) => {
    const m = new Map<string, number>();
    for (const c of main) { const k = key(c); if (k) m.set(k, (m.get(k) ?? 0) + c.qty); }
    return [...m.entries()];
  };
  const pitchSplit = ([1, 2, 3] as const).map((n) => main.filter((c) => c.pitch === n).reduce((a, c) => a + c.qty, 0));
  const kinds = tally((c) => c.kind).sort((a, b) => b[1] - a[1]);
  const curve = tally((c) => (c.cost && /^\d+$/.test(c.cost) ? (Number(c.cost) >= 4 ? "4+" : c.cost) : null)).sort((a, b) => a[0].localeCompare(b[0]));
  const curveMax = Math.max(1, ...curve.map((x) => x[1]));

  const deckName = `${r.archetypes?.name ?? "Deck"} by ${r.players?.name}, ${r.events?.name}`;
  return (
    <div className="grid">
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "CreativeWork", name: deckName, url: `${SITE}${from}`,
        genre: "Decklist", image: heroImg ?? undefined, dateCreated: r.events?.start_date ?? undefined,
        ...(r.players ? { author: { "@type": "Person", name: r.players.name, url: `${SITE}/players/${r.players.slug}` } } : {}),
        ...(r.archetypes ? { about: { "@type": "Thing", name: r.archetypes.name, url: `${SITE}/${game}/archetypes/${r.archetypes.slug}` } } : {}),
        ...(r.events ? { isPartOf: { "@type": "SportsEvent", name: r.events.name, url: `${SITE}/${game}/events/${r.events.slug}`, startDate: r.events.start_date ?? undefined } } : {}),
        ...(all.length ? { hasPart: { "@type": "ItemList", numberOfItems: all.length, itemListElement: view.flatMap((s) => s.cards).map((c, i) => ({
          "@type": "ListItem", position: i + 1, name: `${c.qty} ${c.name}`, ...(c.href ? { url: `${SITE}${c.href}` } : {}),
        })) } } : {}),
      }} />
      <JsonLd data={crumbs([[gameConfig(game).name, `/${game}`], ["Decks", `/${game}/decks`], [deckName, from]])} />
      <div>
        <p className="kicker">{placementLabel(r.placement, r.placement_label)} · {r.events?.formats?.label ?? "Decklist"}</p>
        <h1>{r.archetypes?.name ?? "Decklist"}{colors != null && <ColorPips colors={colors} />}</h1>
        <p className="meta">
          <Flag code={r.players?.country} /> <Link href={`/players/${r.players?.slug}`}>{r.players?.name}</Link>
          {" · "}<Link href={`/${game}/events/${r.events?.slug}`}>{r.events?.name}</Link>
          {" · "}{fmtDate(r.events?.start_date)}
          {r.decklist_url && <> · <a href={r.decklist_url} target="_blank" rel="noopener nofollow">Official list</a></>}
        </p>

        {deck.length ? (
          <>
            <p className="meta">{mtg ? `${mtgMain} main deck${mtgSide ? `, ${mtgSide} sideboard` : ""}.` : game === "fab" ? `${mainCount} cards in the deck, plus hero, weapons and equipment.` : `${mainCount} cards.`}</p>
            <DeckViewer sections={view} />
          </>
        ) : (
          <p className="meta">
            No card list for this deck yet.{" "}
            {r.decklist_url && <a href={r.decklist_url} target="_blank" rel="noopener nofollow">The official list is here.</a>}
          </p>
        )}
      </div>

      <div>
        {heroImg && <img src={heroImg} alt={r.archetypes?.name} className="deck-hero" />}
        {deck.length > 0 && <BuyDeck game={game} deck={buyDeck} from={from} price={price} />}
        {mtg && grouped.length > 0 && (
          <aside className="panel deck-stats">
            <h3>Breakdown</h3>
            {colors != null && <p className="deck-colors"><ColorPips colors={colors} label={false} /> {colorName(colors)}</p>}
            {curveMtg.length > 0 && (<>
              <p className="stat-label">Mana curve</p>
              <div className="curve mtg-curve" aria-label="Mana curve, lands left out">
                {curveMtg.map((b) => (
                  <div key={b.label}><span className={b.n ? "curve-bar" : "curve-bar zero"} style={{ height: `${(b.n / curveMtgMax) * 64}px` }} /><span className="curve-n">{b.n || ""}</span><span className="meta">{b.label}</span></div>
                ))}
              </div>
            </>)}
            <p className="stat-label">Card types</p>
            <table><tbody>{grouped.filter((g) => g.zone === "main").map((g) => <tr key={g.group}><td>{g.group}</td><td className="num">{g.count}</td></tr>)}</tbody></table>
          </aside>
        )}
        {main.length > 0 && game === "fab" && (
          <aside className="panel deck-stats">
            <h3>Breakdown</h3>
            <p className="stat-label">Pitch</p>
            <div className="pitch-split" aria-label="Pitch split">
              {pitchSplit.map((n, i) => n ? <span key={i} className={["pitch-red", "pitch-yellow", "pitch-blue"][i]} style={{ flex: n }}>{n}</span> : null)}
            </div>
            {curve.length > 0 && (<>
              <p className="stat-label">Cost</p>
              <div className="curve" aria-label="Cost curve">
                {curve.map(([k, n]) => (
                  <div key={k}><span className="curve-bar" style={{ height: `${(n / curveMax) * 64}px` }} /><span className="curve-n">{n}</span><span className="meta">{k}</span></div>
                ))}
              </div>
            </>)}
            <p className="stat-label">Card types</p>
            <table><tbody>{kinds.map(([k, n]) => <tr key={k}><td>{k}</td><td className="num">{n}</td></tr>)}</tbody></table>
          </aside>
        )}
        <DeckReactions resultId={r.id} path={`/${game}/decks/${r.id}`} />
      </div>
    </div>
  );
}
