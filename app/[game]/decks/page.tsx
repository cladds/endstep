import Link from "next/link";
import { gameConfig } from "@/lib/games";
import { supabasePublic } from "@/lib/supabase/public";
import { placementLabel } from "@/lib/types";
import HeroFace from "@/components/HeroFace";
import Flag from "@/components/Flag";
import { fmtDate, fmtNum } from "@/lib/format";
import AutoSubmitForm from "@/components/AutoSubmitForm";
import LinkedDecks from "./LinkedDecks";

// reads searchParams so it renders per request; next.config.ts gives it CDN cache headers
export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const c = gameConfig(game);
  return { title: `${c.name} decklists`, description: c.listsOn ? `Top 8 decklists from ${c.name} events, linked to ${c.listsOn}.` : `Winning and top 8 decklists from ${c.name} events, with buy links.` };
}

const EVENTS_PER_PAGE = 10;
const SHOWN = 8; // lists shown per event before "+n more"
const PER_HERO = 3; // lists shown per hero in the hero view
const TOP_HEROES = 30; // heroes with full blocks in the hero view
type Search = { view?: string; hero?: string; format?: string; tier?: string; top?: string; q?: string; page?: string };

const LIST_FIELDS = "id, placement, placement_label, players!inner(slug, name, country), archetypes(id, slug, name, cards(printings))";

export default async function Decks({ params, searchParams }: { params: Promise<{ game: string }>; searchParams: Promise<Search> }) {
  const { game } = await params;
  const sp = await searchParams;
  const c = gameConfig(game);
  // lists stored elsewhere (we keep only the link): a lighter events-first view that links out
  if (c.listsOn) return <LinkedDecks game={game} sp={sp} host={c.listsOn} />;
  const page = Math.max(1, Number(sp.page) || 1);
  const q = sp.q?.trim().replace(/[%_,()]/g, "") ?? "";
  const byHero = sp.view === "hero";
  const supabase = supabasePublic();

  const [{ data: heroes }, { data: formats }, { data: tiers }, { data: withLists }] = await Promise.all([
    supabase.from("archetypes").select("id, slug, name").eq("game_id", game).is("deleted_at", null).order("name"),
    supabase.from("formats").select("id, label").eq("game_id", game).order("label"),
    supabase.from("tiers").select("id, label, sort").eq("game_id", game).order("sort"),
    // events that have lists, so we only offer format and tier chips that return something
    supabase.from("events").select("format, tier, results!inner()").eq("game_id", game).is("deleted_at", null)
      .not("results.deck", "is", null).is("results.deleted_at", null),
  ]);
  const hero = heroes?.find((h) => h.slug === sp.hero);
  const format = formats?.find((f) => f.id === sp.format)?.id;
  const tier = tiers?.find((t) => t.id === sp.tier)?.id;
  // top=1 winners, top=8 top 8 (top=1 is also what the old "Winners only" box sent)
  const top = sp.top === "1" || sp.top === "8" ? Number(sp.top) : null;
  const usedFormats = new Set((withLists ?? []).map((e: any) => e.format));
  const usedTiers = new Set((withLists ?? []).map((e: any) => e.tier));
  // if that lookup fails (timeout), offer every chip rather than pretend there are no lists
  const known = withLists != null;
  let anyLists = !known || withLists.length > 0;
  const filtered = !!(hero || format || tier || top || q);

  const href = (over: Partial<Search>) => {
    const u = new URLSearchParams(Object.entries({ view: byHero ? "hero" : undefined, hero: hero?.slug, format, tier, top: top ? String(top) : undefined, q, ...over }).filter(([, v]) => v) as [string, string][]);
    return `/${game}/decks${u.size ? `?${u}` : ""}`;
  };

  // by event: page through events that have matching lists, lists nested in placement order
  let events: any[] = [];
  let hasOlder = false;
  let failed = false; // a query errored (usually a statement timeout), so say that instead of "no lists"
  // by hero: every matching list, grouped by hero
  let heroGroups: { hero: any; lists: any[]; wins: number }[] = [];
  let otherHeroes: { hero: any; lists: any[]; wins: number }[] = [];

  if (!byHero) {
    let eq = supabase.from("events")
      .select(`slug, name, start_date, country, player_count, tiers(label), formats(label), results!inner(${LIST_FIELDS})`)
      .eq("game_id", game).is("deleted_at", null)
      .not("results.deck", "is", null).is("results.deleted_at", null);
    if (hero) eq = eq.eq("results.archetype_id", hero.id);
    if (format) eq = eq.eq("format", format);
    if (tier) eq = eq.eq("tier", tier);
    if (top) eq = eq.lte("results.placement", top);
    if (q) eq = eq.ilike("results.players.name", `%${q}%`);
    // no exact count: on this join it runs past the statement timeout. Fetch one extra event to know if there is an older page.
    const { data, error } = await eq
      .order("start_date", { ascending: false, nullsFirst: false })
      .order("placement", { referencedTable: "results", ascending: true, nullsFirst: false })
      .range((page - 1) * EVENTS_PER_PAGE, page * EVENTS_PER_PAGE);
    failed = !!error;
    events = (data ?? []).slice(0, EVENTS_PER_PAGE);
    hasOlder = (data ?? []).length > EVENTS_PER_PAGE;
  } else {
    // same events-first query as the event view (cheaper than ordering results by a joined date), flattened to lists
    const rows: any[] = [];
    for (let from = 0; from < 5000; from += 1000) {
      let rq = supabase.from("events")
        .select("slug, name, start_date, results!inner(id, placement, placement_label, archetype_id, players!inner(slug, name, country))")
        .eq("game_id", game).is("deleted_at", null)
        .not("results.deck", "is", null).is("results.deleted_at", null).not("results.archetype_id", "is", null);
      if (hero) rq = rq.eq("results.archetype_id", hero.id);
      if (format) rq = rq.eq("format", format);
      if (tier) rq = rq.eq("tier", tier);
      if (top) rq = rq.lte("results.placement", top);
      if (q) rq = rq.ilike("results.players.name", `%${q}%`);
      const { data, error } = await rq.order("slug").range(from, from + 999);
      if (error) { failed = true; break; }
      for (const e of data ?? []) for (const r of e.results as any[]) rows.push({ ...r, events: { slug: e.slug, name: e.name, start_date: e.start_date } });
      if ((data ?? []).length < 1000) break;
    }
    rows.sort((a, b) => (b.events.start_date ?? "").localeCompare(a.events.start_date ?? "") || (a.placement ?? 999) - (b.placement ?? 999));
    const groups = new Map<string, any[]>();
    for (const r of rows) groups.set(r.archetype_id, [...(groups.get(r.archetype_id) ?? []), r]);
    const names = new Map((heroes ?? []).map((h) => [h.id, h]));
    const all = [...groups.entries()]
      .map(([id, lists]) => ({ hero: names.get(id) as any, lists, wins: lists.filter((r) => r.placement === 1).length }))
      .filter((g) => g.hero)
      .sort((a, b) => b.lists.length - a.lists.length || b.wins - a.wins || a.hero.name.localeCompare(b.hero.name));
    // full blocks for the most played; the long tail as one line of links
    heroGroups = all.slice(0, TOP_HEROES);
    otherHeroes = all.slice(TOP_HEROES);
    const ids = heroGroups.map((g) => g.hero.id);
    const { data: arts } = ids.length ? await supabase.from("archetypes").select("id, cards(printings)").in("id", ids) : { data: [] };
    const art = new Map((arts ?? []).map((a: any) => [a.id, a.cards]));
    heroGroups = heroGroups.map((g) => ({ ...g, hero: { ...g.hero, cards: art.get(g.hero.id) } }));
  }

  // lookup failed and an unfiltered view came back empty: treat it as no lists rather than offer filters for nothing
  if (!known && !filtered && !failed && !events.length && !heroGroups.length) anyLists = false;

  // public vote totals for the lists on this page (event view only)
  const ids = events.flatMap((e) => e.results.map((r: any) => r.id));
  const { data: rx } = ids.length ? await supabase.from("deck_reactions").select("result_id, ups, downs, fun, toxic, budget, spicy, beginner").in("result_id", ids) : { data: [] };
  const votes = new Map((rx ?? []).map((v: any) => [v.result_id, v]));
  const TAG: [string, string][] = [["fun", "Fun"], ["toxic", "Toxic"], ["budget", "Budget"], ["spicy", "Spicy"], ["beginner", "Beginner friendly"]];
  const summary = (v: any) => {
    if (!v) return null;
    const n = v.ups + v.downs;
    const tag = TAG.filter(([k]) => v[k] >= 3 && v[k] / Math.max(n, 1) > 0.5).map(([, l]) => l)[0];
    return [n ? `👍 ${Math.round((100 * v.ups) / n)}% of ${n}` : null, tag].filter(Boolean).join(" · ") || null;
  };

  const Place = ({ r }: { r: any }) => <span className={`place${r.placement === 1 ? " champion" : ""}`}>{placementLabel(r.placement, r.placement_label)}</span>;
  const Art = ({ a, size = 32 }: { a: any; size?: number }) => <HeroFace hero={a ?? { name: "?" }} size={size} />;
  const Player = ({ p }: { p: any }) => <Link href={`/players/${p?.slug}`} className="dr-player"><Flag code={p?.country} /> {p?.name}</Link>;
  const lists = (n: number) => `${n} ${n === 1 ? "list" : "lists"}`;

  // whole-deck TCGplayer cart; /go builds the Mass Entry link from the result id
  const BuyLink = ({ id }: { id: string }) => (
    <a className="dr-buy" href={`/go?m=tcgplayer&deck=${id}&from=${encodeURIComponent(`/${game}/decks`)}`} rel="sponsored nofollow noopener" target="_blank"
      data-umami-event="buy-deck" data-umami-event-market="tcgplayer" data-umami-event-placement="deck-list">Buy</a>
  );
  // a list inside an event: place, art, hero, player, votes, view
  const EventRow = ({ r }: { r: any }) => {
    const s = summary(votes.get(r.id));
    return (
      <li>
        <Place r={r} />
        <Art a={r.archetypes} />
        <span className="dr-main">
          <Link href={`/${game}/decks/${r.id}`} className="dr-hero">{r.archetypes?.name ?? `Unknown ${c.unit}`}</Link>
          <Player p={r.players} />
        </span>
        <span className="deck-votes hide-sm">{s}</span>
        <span className="dr-actions"><Link href={`/${game}/decks/${r.id}`} className="dr-view">View</Link><BuyLink id={r.id} /></span>
      </li>
    );
  };
  // a list inside a hero: place, player, event and date, view
  const HeroRow = ({ r }: { r: any }) => (
    <li>
      <Place r={r} />
      <span className="dr-main">
        <Player p={r.players} />
        <span className="meta"><Link href={`/${game}/events/${r.events.slug}`}>{r.events.name}</Link> · {fmtDate(r.events.start_date)}</span>
      </span>
      <span className="dr-actions"><Link href={`/${game}/decks/${r.id}`} className="dr-view">View</Link><BuyLink id={r.id} /></span>
    </li>
  );

  const shownFormats = (formats ?? []).filter((f) => !known || usedFormats.has(f.id) || f.id === format);
  const shownTiers = (tiers ?? []).filter((t) => !known || usedTiers.has(t.id) || t.id === tier);
  const chip = (on: boolean) => (on ? "chip on" : "chip");

  return (
    <>
      <h1>Decklists</h1>

      {anyLists && (
        <div className="filters deck-filters">
          <span>View</span>
          <div className="chips">
            <Link href={href({ view: undefined, page: undefined })} className={chip(!byHero)}>By event</Link>
            <Link href={href({ view: "hero", page: undefined })} className={chip(byHero)}>By {c.unit}</Link>
          </div>
          {shownFormats.length > 1 && <>
            <span>Format</span>
            <div className="chips">
              <Link href={href({ format: undefined, page: undefined })} className={chip(!format)}>All</Link>
              {shownFormats.map((f) => <Link key={f.id} href={href({ format: f.id, page: undefined })} className={chip(f.id === format)}>{f.label}</Link>)}
            </div>
          </>}
          {shownTiers.length > 1 && <>
            <span>Tier</span>
            <div className="chips">
              <Link href={href({ tier: undefined, page: undefined })} className={chip(!tier)}>All</Link>
              {shownTiers.map((t) => <Link key={t.id} href={href({ tier: t.id, page: undefined })} className={chip(t.id === tier)}>{t.label}</Link>)}
            </div>
          </>}
          <span>Finish</span>
          <div className="chips">
            <Link href={href({ top: undefined, page: undefined })} className={chip(!top)}>All</Link>
            <Link href={href({ top: "8", page: undefined })} className={chip(top === 8)}>Top 8</Link>
            <Link href={href({ top: "1", page: undefined })} className={chip(top === 1)}>Winners</Link>
          </div>
          <span>Search</span>
          <AutoSubmitForm action={`/${game}/decks`} className="deck-find">
            {byHero && <input type="hidden" name="view" value="hero" />}
            {format && <input type="hidden" name="format" value={format} />}
            {tier && <input type="hidden" name="tier" value={tier} />}
            {top && <input type="hidden" name="top" value={String(top)} />}
            <select name="hero" defaultValue={hero?.slug ?? ""} aria-label={c.unit}>
              <option value="">Any {c.unit}</option>
              {heroes?.map((h) => <option key={h.id} value={h.slug}>{h.name}</option>)}
            </select>
            <input type="search" name="q" defaultValue={q} placeholder="Player" aria-label="Player" />
            <noscript><button type="submit">Go</button></noscript>
          </AutoSubmitForm>
          {filtered && <><span /><Link href={href({ hero: undefined, format: undefined, tier: undefined, top: undefined, q: undefined, page: undefined })} className="meta">Clear filters</Link></>}
        </div>
      )}

      {!byHero && events.map((e) => {
        const rows: any[] = e.results;
        return (
          <section key={e.slug} className="deck-event">
            <header>
              <h2><Link href={`/${game}/events/${e.slug}`}>{e.name}</Link></h2>
              <p className="meta">
                <span>{fmtDate(e.start_date)}</span>
                {e.country && <span><Flag code={e.country} /></span>}
                {e.tiers?.label && <span className="tag tier">{e.tiers.label}</span>}
                {e.formats?.label && <span className="tag format">{e.formats.label}</span>}
                {e.player_count ? <span>{fmtNum(e.player_count)} players</span> : null}
              </p>
            </header>
            <ol className="deck-rows">{rows.slice(0, SHOWN).map((r) => <EventRow key={r.id} r={r} />)}</ol>
            {rows.length > SHOWN && (
              <details className="deck-more">
                <summary>+{rows.length - SHOWN} more {rows.length - SHOWN === 1 ? "list" : "lists"}</summary>
                <ol className="deck-rows">{rows.slice(SHOWN).map((r) => <EventRow key={r.id} r={r} />)}</ol>
              </details>
            )}
          </section>
        );
      })}

      {byHero && heroGroups.map(({ hero: h, lists: rows, wins }) => (
        <section key={h.id} className="deck-event">
          <header className="deck-hero-head">
            <Art a={h} size={48} />
            <span>
              <h2><Link href={`/${game}/archetypes/${h.slug}`}>{h.name}</Link></h2>
              <p className="meta">
                <span>{lists(rows.length)}</span>
                {wins > 0 && <span>{wins} {wins === 1 ? "win" : "wins"}</span>}
                <span>Latest {fmtDate(rows[0].events.start_date)}</span>
              </p>
            </span>
          </header>
          <ol className="deck-rows by-hero">{rows.slice(0, PER_HERO).map((r) => <HeroRow key={r.id} r={r} />)}</ol>
          {rows.length > PER_HERO && (
            <details className="deck-more">
              <summary>+{rows.length - PER_HERO} more {rows.length - PER_HERO === 1 ? "list" : "lists"}</summary>
              <ol className="deck-rows by-hero">{rows.slice(PER_HERO, 50).map((r) => <HeroRow key={r.id} r={r} />)}</ol>
              {rows.length > 50 && <p className="meta"><Link href={href({ view: undefined, hero: h.slug, page: undefined })}>All {rows.length} lists</Link></p>}
            </details>
          )}
        </section>
      ))}

      {byHero && otherHeroes.length > 0 && (
        <section className="deck-event">
          <header><h2>More {c.units}</h2></header>
          <p className="deck-others">
            {otherHeroes.map(({ hero: h, lists: rows }) => (
              <Link key={h.id} href={href({ view: undefined, hero: h.slug, page: undefined })}>{h.name} <span className="meta">{rows.length}</span></Link>
            ))}
          </p>
        </section>
      )}

      {(byHero ? !heroGroups.length : !events.length) && (!anyLists
        ? <p className="meta">No {c.name} decklists yet. When an event publishes lists, they show up here.</p>
        : <p className="meta">{failed ? "Couldn't load decklists just now. Try again in a minute." : "No decklists match these filters."}</p>)}

      {!byHero && (page > 1 || hasOlder) && (
        <nav className="pager">
          {page > 1 && <Link href={href({ page: String(page - 1) })}>&larr; Newer</Link>}
          <span className="meta">Page {page}</span>
          {hasOlder && <Link href={href({ page: String(page + 1) })}>Older &rarr;</Link>}
        </nav>
      )}
    </>
  );
}
