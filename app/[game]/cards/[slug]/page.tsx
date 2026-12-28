import { cache } from "react";
import PokemonText from "@/components/PokemonText";
import { ManaCost, MtgText } from "@/components/Mana";
import { MTG_RARITY, formatRank } from "@/lib/mtg";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { supabasePublic } from "@/lib/supabase/public";
import { cardImage, cardHref, cardSlug, pitchWord } from "@/lib/cards";
import { searchName } from "@/lib/affiliate";
import { placementLabel } from "@/lib/types";
import { JsonLd, SITE, crumbs } from "@/lib/seo";
import { gameConfig } from "@/lib/games";
import { fmtDate, fmtNum } from "@/lib/format";
import HeroFace from "@/components/HeroFace";
import { PRICE_CREDIT, cardPrice, fmtEur, type PriceRow } from "@/lib/prices";
import { must } from "@/lib/must";

export const revalidate = 86400;
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];
type Params = Promise<{ game: string; slug: string }>;
const STATUS: Record<string, string> = { legal: "Legal", banned: "Banned", suspended: "Suspended", living_legend: "Living Legend", not_legal: "Not legal", restricted: "Restricted" };
const RARITY: Record<string, string> = { C: "Common", R: "Rare", S: "Super Rare", M: "Majestic", L: "Legendary", F: "Fabled", T: "Token", P: "Promo", B: "Basic", V: "Marvel", E: "Expansion Slot" };

// metadata and page both call this: cache() makes it one set of queries per render
const load = cache(async (game: string, slug: string) => {
  const supabase = supabasePublic();
  let card: any = null, siblings: any[] = [];
  if (game === "fab") {
    const base = slug.replace(/-(red|yellow|blue)$/, "");
    const { data } = await must(supabase.from("cards").select("*").eq("game_id", game).ilike("name", base.split("-").join("%")).limit(30), "card");
    siblings = (data ?? []).filter((c) => cardSlug(game, { ...c, pitch: null }) === base).sort((a, b) => (a.pitch ?? 0) - (b.pitch ?? 0));
    card = siblings.find((c) => cardSlug(game, c) === slug) ?? null;
  } else if (game === "mtg") {
    // Magic ids are Scryfall oracle ids (uuids): the slug starts with the whole id
    const id = slug.slice(0, 36);
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) {
      const { data } = await must(supabase.from("cards").select("*").eq("game_id", game).eq("id", id).maybeSingle(), "card");
      card = data;
    }
  } else {
    const id = slug.split("-").slice(0, 2).join("-");
    // slugs are lowercased; ids are mostly lowercase, some "bw11-RC1", "xyp-XY67a", "OP01-016". Exact
    // candidates use the primary key (ilike scanned every card, and crawlers ask for thousands of these)
    const [set, local = ""] = [id.slice(0, id.indexOf("-")), id.slice(id.indexOf("-") + 1)];
    const up = local.toUpperCase();
    const ids = [...new Set([id, `${set}-${up}`, `${set}-${up.replace(/[A-Z]$/, (c) => c.toLowerCase())}`, id.toUpperCase()])];
    const { data } = await must(supabase.from("cards").select("*").eq("game_id", game).in("id", ids).limit(1), "card");
    card = data?.[0] ?? null;
  }
  return { supabase, card, siblings };
});

export async function generateMetadata({ params }: { params: Params }) {
  const { game, slug } = await params;
  const { card } = await load(game, slug);
  if (!card) return { title: "Card" };
  const colour = pitchWord(card.pitch);
  const title = `${card.name}${colour ? ` (${colour})` : ""}`;
  return {
    title, alternates: { canonical: cardHref(game, card) },
    description: `${title}: ${card.type_text ?? "card"}. Card text, legality, printings, prices and the tournament decklists that play it.`,
    openGraph: cardImage(card.printings) ? { images: [cardImage(card.printings)!] } : undefined,
  };
}

export default async function CardPage({ params }: { params: Params }) {
  const { game, slug } = await params;
  const { supabase, card, siblings } = await load(game, slug);
  if (!card) notFound();
  const [{ data: formats }, { data: usage }, { data: decks }, { data: sets }, { data: priceRows }] = await Promise.all([
    must(supabase.from("formats").select("id, label").eq("game_id", game), "formats"),
    must(supabase.rpc("card_usage", { g: game, cid: card.id }), "card usage"),
    must(supabase.rpc("card_decks", { g: game, cid: card.id, n: 15 }), "card decks"),
    must(supabase.from("sets").select("id, name").eq("game_id", game), "sets"),
    // Cardmarket prices (FaB only). Errors (table not there yet) leave data null: no price shown
    game === "fab"
      ? supabase.from("cardmarket_prices").select("*").eq("game_id", game).eq("card_id", card.id)
      : Promise.resolve({ data: null }),
  ]);
  const prices = cardPrice((priceRows ?? []) as PriceRow[]);
  const setName = new Map((sets ?? []).map((s) => [s.id, s.name]));
  const fmtLabel = new Map((formats ?? []).map((f) => [f.id, f.label]));
  const printings: any[] = card.printings ?? [];
  const img = cardImage(printings);
  const colour = pitchWord(card.pitch);
  const from = cardHref(game, card);
  const name = searchName(card.name);
  const totalDecks = usage?.[0]?.total ?? 0;
  const usedSlugs = (usage ?? []).map((u: any) => u.archetype_slug).filter(Boolean);
  const { data: usedHeroes } = usedSlugs.length && game !== "mtg"
    ? await supabase.from("archetypes").select("slug, name, cards(printings)").eq("game_id", game).in("slug", usedSlugs)
    : { data: [] as any[] };
  const heroBySlug = new Map((usedHeroes ?? []).map((h: any) => [h.slug, h]));
  const mtg = game === "mtg";
  const at = card.attributes ?? {};
  const faces: any[] | null = mtg && Array.isArray(at.faces) && at.faces.length > 1 && at.layout !== "split" ? at.faces : null;
  const stats = mtg ? [["Mana value", at.cmc], ["Power", faces ? null : card.power], ["Toughness", faces ? null : at.toughness], ["Loyalty", faces ? null : at.loyalty], ["Defense", faces ? null : at.battle_defense]]
    .filter(([, v]) => v != null && v !== "") : [["Cost", card.cost], ["Pitch", card.pitch], ["Power", card.power], ["Defense", card.defense], [game === "fab" ? "Life" : "HP", card.health], ["Intellect", card.intelligence]]
    .filter(([, v]) => v != null && v !== "");

  return (
    <div className="grid">
      <div>
        <p className="kicker">{card.type_text}</p>
        <h1>{card.name}{colour && <span className={`pitch-dot pitch-${colour}`} title={colour} />}</h1>
        {mtg && !faces && card.cost && <p className="mana-head"><ManaCost cost={card.cost} /></p>}
        {siblings.length > 1 && (
          <p className="chips">{siblings.map((s) => <Link key={s.id} href={cardHref(game, s)} className={s.id === card.id ? "chip on" : "chip"}>{pitchWord(s.pitch) ?? "Base"}</Link>)}</p>
        )}
        {stats.length > 0 && <div className="stats card-stats">{stats.map(([k, v]) => <div key={k as string}><strong>{v as string}</strong><span>{k}</span></div>)}</div>}
        {faces ? faces.map((f) => (
          <section key={f.name} className="mtg-face">
            <h3>{f.name} <ManaCost cost={f.mana_cost} /></h3>
            <p className="kicker">{f.type_line}{f.power != null ? ` · ${f.power}/${f.toughness}` : ""}{f.loyalty != null ? ` · Loyalty ${f.loyalty}` : ""}</p>
            <MtgText text={f.oracle_text} />
          </section>
        )) : card.functional_text && (mtg ? <MtgText text={card.functional_text} /> : game === "ptcg" ? <PokemonText text={card.functional_text} /> : <p className="card-text">{card.functional_text}</p>)}

        <h2>Played in</h2>
        {totalDecks ? (
          <>
            <p className="meta">{fmtNum(totalDecks)} tournament decklist{totalDecks === 1 ? "" : "s"} on Endstep {totalDecks === 1 ? "runs" : "run"} this card.</p>
            <ul className="meta-bars">
              {usage!.map((u: any) => (
                <li key={u.archetype_slug ?? "none"}>
                  {u.archetype_slug ? <Link href={`/${game}/archetypes/${u.archetype_slug}`} className="hero-chip"><HeroFace hero={heroBySlug.get(u.archetype_slug) ?? { name: u.archetype_name }} size={24} /><span>{u.archetype_name}</span></Link> : <span>Unknown</span>}
                  <span className="bar"><span style={{ width: `${(100 * u.decks) / usage![0].decks}%` }} /></span>
                  <span className="meta">{u.decks} deck{u.decks === 1 ? "" : "s"}</span>
                </li>
              ))}
            </ul>
            <h3>Recent lists</h3>
            <div className="table-wrap"><table>
              <thead><tr><th>Date</th><th>Event</th><th>Player</th><th>Deck</th><th className="num">Copies</th></tr></thead>
              <tbody>{decks?.map((d: any) => (
                <tr key={d.result_id}>
                  <td className="meta">{fmtDate(d.start_date)}</td>
                  <td><Link href={`/${game}/events/${d.event_slug}`}>{d.event_name}</Link> <span className="meta">{placementLabel(d.placement, null)}</span></td>
                  <td>{d.player_slug ? <Link href={`/players/${d.player_slug}`}>{d.player_name}</Link> : d.player_name}</td>
                  <td><Link href={`/${game}/decks/${d.result_id}`}>{d.archetype_name ?? "Decklist"}</Link></td>
                  <td className="num">{d.qty}</td>
                </tr>))}</tbody>
            </table></div>
          </>
        ) : <p className="meta">No tournament decklists with this card yet.</p>}

        <h2>Printings</h2>
        {mtg ? (
          <div className="table-wrap"><table>
            <thead><tr><th>Set</th><th>Number</th><th>Rarity</th><th>Artist</th><th>Buy</th></tr></thead>
            <tbody>{printings.map((p, i) => (
              <tr key={`${p.id}-${i}`}>
                <td><Link href={`/${game}/sets/${encodeURIComponent(p.set_id)}`}>{setName.get(p.set_id) ?? p.set_name ?? p.set_id}</Link> <span className="meta">{p.set_id}</span></td>
                <td className="meta">{p.number}</td>
                <td className="meta">{MTG_RARITY[p.rarity] ?? p.rarity}</td>
                <td className="meta">{p.artist}</td>
                <td>{p.tcgplayer_id
                  ? <a href={`/go?m=tcgplayer&u=${encodeURIComponent(`https://www.tcgplayer.com/product/${p.tcgplayer_id}`)}&from=${from}`} rel="sponsored nofollow noopener" target="_blank" data-umami-event="buy-card" data-umami-event-market="tcgplayer">TCGplayer</a>
                  : <span className="meta">-</span>}
                  {p.scryfall_url && <> · <a href={p.scryfall_url} rel="noopener" target="_blank">Scryfall</a></>}</td>
              </tr>))}</tbody>
          </table></div>
        ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Set</th><th>Number</th><th>Rarity</th><th>Buy</th></tr></thead>
          <tbody>{printings.map((p, i) => (
            <tr key={`${p.id}-${i}`}>
              <td><Link href={`/${game}/sets/${encodeURIComponent(p.set_id)}`}>{setName.get(p.set_id) ?? p.set_name ?? p.set_id}</Link></td>
              <td className="meta">{p.id}{p.foiling && p.foiling !== "S" ? ` · ${p.foiling === "R" ? "Rainbow foil" : p.foiling === "C" ? "Cold foil" : p.foiling === "G" ? "Gold foil" : p.foiling}` : ""}</td>
              <td className="meta">{RARITY[p.rarity] ?? p.rarity}</td>
              <td>{p.tcgplayer_url
                ? <a href={`/go?m=tcgplayer&u=${encodeURIComponent(p.tcgplayer_url)}&from=${from}`} rel="sponsored nofollow noopener" target="_blank" data-umami-event="buy-card" data-umami-event-market="tcgplayer">TCGplayer</a>
                : <span className="meta">-</span>}</td>
            </tr>))}</tbody>
        </table></div>
        )}
      </div>

      <div>
        {img && <img src={img} alt={card.name} className="deck-hero" />}
        {mtg && img && <p className="card-credit">{printings.find((p) => p.image_url)?.artist ? `Illustrated by ${printings.find((p) => p.image_url)!.artist}. ` : ""}Image from Scryfall. Card ©Wizards of the Coast.</p>}
        <aside className="panel buy-box">
          <h3>Buy this card</h3>
          <p><a className="btn" href={`/go?m=tcgplayer&q=${encodeURIComponent(name)}&g=${game}&from=${from}`} rel="sponsored nofollow noopener" target="_blank" data-umami-event="buy-card" data-umami-event-market="tcgplayer">TCGplayer</a></p>
          {/* TCGplayer is the only buy link for now; Cardmarket prices show as plain text */}
          {prices.length > 0 && <p>Cardmarket{prices.map((p) => <span key={String(p.foil)} className="cm-price">{p.foil ? "Foil from " : "From "}<strong>{fmtEur(p.eur)}</strong></span>)}</p>}
          {prices.length > 0 && <p className="meta cm-credit">{PRICE_CREDIT.label}{prices[0].updated_on ? `, ${fmtDate(prices[0].updated_on)}` : ""}. Trend price of the cheapest printing.</p>}
          <p className="meta" style={{ fontSize: 13 }}>Endstep may earn a commission. <Link href="/disclosure">Affiliate links</Link></p>
        </aside>
        {card.legality && Object.keys(card.legality).length > 0 && (
          <aside className="panel">
            <h3>Legality</h3>
            <table><tbody>{Object.entries(card.legality as Record<string, string>).sort(([a], [b]) => (mtg ? formatRank(a) - formatRank(b) : 0)).map(([f, s]) => (
              <tr key={f}><td>{fmtLabel.get(f) ?? f}</td><td className={`legal-${s}`}>{STATUS[s] ?? s}</td></tr>))}</tbody></table>
          </aside>
        )}
      </div>
      <JsonLd data={{ "@context": "https://schema.org", "@type": "Thing", name: card.name, description: card.functional_text ?? card.type_text ?? undefined, image: img ?? undefined, url: `${SITE}${from}` }} />
      <JsonLd data={crumbs([[gameConfig(game).name, `/${game}`], ["Cards", `/${game}/cards`], [card.name, from]])} />
    </div>
  );
}
