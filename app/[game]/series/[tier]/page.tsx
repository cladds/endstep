import { cache } from "react";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { gameConfig, cap } from "@/lib/games";
import {countryName } from "@/lib/country";
import { JsonLd, SITE, crumbs, ldPlace } from "@/lib/seo";
import { fmtDate, fmtNum } from "@/lib/format";
import Flag from "@/components/Flag";
import HeroFace from "@/components/HeroFace";
import { must } from "@/lib/must";

export const revalidate = 86400; // 1 day; edits purge straight away (lib/purge.ts)
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

type Params = Promise<{ game: string; tier: string }>;

// public read only, so the page can be cached without cookies
const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
// "The Calling" -> "Calling", for "Calling winners"
const short = (label: string) => label.replace(/^The /, "");

// metadata and page share one load per render
const load = cache(async (game: string, tier: string) => {
  const supabase = db();
  const { data: t } = await must(supabase.from("tiers").select("id, label").eq("game_id", game).eq("id", tier).maybeSingle(), "tier");
  if (!t) return null;
  // each event with its winner embedded (results_event_placement), not every winner joined to its event
  const events: any[] = [], winners: any[] = [];
  for (let off = 0; ; off += 1000) {
    const { data } = await must(supabase.from("events")
      .select("id, slug, name, start_date, city, country, player_count, formats(label), results(id, event_id, has_deck:deck->0, players(slug, name, country), archetypes(slug, name, cards(printings)))")
      .eq("game_id", game).eq("tier", tier).is("deleted_at", null)
      .eq("results.placement", 1).is("results.deleted_at", null)
      .order("start_date", { ascending: false, nullsFirst: false }).order("id").range(off, off + 999), "series events");
    for (const { results, ...e } of (data ?? []) as any[]) {
      events.push(e);
      if (results?.[0]) winners.push(results[0]);
    }
    if (!data || data.length < 1000) break;
  }
  return { t, events, winners };
});

export async function generateMetadata({ params }: { params: Params }) {
  const { game, tier } = await params;
  const d = await load(game, tier);
  if (!d) return { title: "Series" };
  const c = gameConfig(game);
  const won = new Set(d.winners.map((w) => w.event_id)), today = new Date().toISOString().slice(0, 10);
  const n = d.events.filter((e) => won.has(e.id) && !/\(/.test(e.name) && e.start_date && e.start_date <= today).length;
  const label = short(d.t.label);
  return {
    title: { absolute: `${label} winners | ${c.name} | Endstep` },
    description: `${n} ${c.name} ${label} ${n === 1 ? "edition" : "editions"} with results: winners, the ${c.unit} each played, player counts, and the players, ${c.units} and countries with the most titles.`,
    alternates: { canonical: `/${game}/series/${tier}` },
    robots: n ? undefined : { index: false },
  };
}

type Tally = { key: string; n: number; label: React.ReactNode; years: Set<string> };
const top = (m: Map<string, Tally>, k = 10) => [...m.values()].sort((a, b) => b.n - a.n || String(a.key).localeCompare(String(b.key))).slice(0, k);

export default async function SeriesPage({ params }: { params: Params }) {
  const { game, tier } = await params;
  const d = await load(game, tier);
  if (!d) notFound();
  const c = gameConfig(game);
  const label = short(d.t.label);
  const today = new Date().toISOString().slice(0, 10);

  // side events ("Calling Lille (Blitz)") stay off the roll, as on the champions page
  const winnerOf = new Map(d.winners.map((w) => [w.event_id, w]));
  const main = d.events.filter((e) => !/\(/.test(e.name));
  const past = main.filter((e) => e.start_date && e.start_date <= today);
  const upcoming = main.filter((e) => e.start_date && e.start_date > today).reverse().slice(0, 5);
  const editions = past.filter((e) => winnerOf.has(e.id));
  const pending = past.length - editions.length;

  const players = new Map<string, Tally>(), heroes = new Map<string, Tally>(), countries = new Map<string, Tally>();
  const bump = (m: Map<string, Tally>, key: string, label: React.ReactNode, year: string) => {
    const t = m.get(key) ?? { key, n: 0, label, years: new Set<string>() };
    t.n++; if (year) t.years.add(year); m.set(key, t);
  };
  for (const e of editions) {
    const w = winnerOf.get(e.id), year = e.start_date?.slice(0, 4) ?? "";
    if (w.players) bump(players, w.players.slug, <><Flag code={w.players.country} /> <Link href={`/players/${w.players.slug}`}>{w.players.name}</Link></>, year);
    if (w.archetypes) bump(heroes, w.archetypes.slug, <Link href={`/${game}/archetypes/${w.archetypes.slug}`} className="hero-chip"><HeroFace hero={w.archetypes} size={24} /><span>{w.archetypes.name}</span></Link>, year);
    if (w.players?.country) bump(countries, w.players.country, <><Flag code={w.players.country} /> {countryName(w.players.country)}</>, year);
  }
  const champs = top(players, 1000);
  const totalPlayers = editions.reduce((s, e) => s + (e.player_count ?? 0), 0);
  const counted = editions.filter((e) => e.player_count);
  const path = `/${game}/series/${tier}`;

  // nationals run in every country each season: group by year, one row per country
  const seasons: [string, any[]][] = tier === "nationals"
    ? [...editions.filter((e) => !/road to nationals/i.test(e.name)).reduce((m, e) => { const y = e.start_date.slice(0, 4); m.set(y, [...(m.get(y) ?? []), e]); return m; }, new Map<string, any[]>())]
      .map(([y, l]) => [y, l.sort((a: any, b: any) => (countryName(a.country) ?? a.name).localeCompare(countryName(b.country) ?? b.name))] as [string, any[]])
    : [];
  const table = (rows: any[], byCountry: boolean, counts = rows.some((e) => e.player_count)) => (
          <div className="table-wrap">
            <table>
              <thead><tr><th className="hide-sm">Date</th><th>{byCountry ? "Country" : "Event"}</th>{!byCountry && <th className="hide-sm">Place</th>}<th>Champion</th><th>{cap(c.unit)}</th>{counts && <th className="num">Players</th>}</tr></thead>
              <tbody>
                {rows.map((e) => {
                  const w = winnerOf.get(e.id);
                  return (
                    <tr key={e.id}>
                      <td className="meta hide-sm">{fmtDate(e.start_date)}</td>
                      <td>{byCountry && e.country && <><Flag code={e.country} /> </>}<Link href={`/${game}/events/${e.slug}`}>{byCountry && e.country ? countryName(e.country) : e.name}</Link>{!byCountry && e.formats?.label && <span className="meta"> · {e.formats.label}</span>}</td>
                      {!byCountry && <td className="hide-sm">{e.city || e.country ? <><Flag code={e.country} /> {e.city ?? countryName(e.country)}</> : <span className="meta">-</span>}</td>}
                      <td><strong>{w.players ? <><Flag code={w.players.country} /> <Link href={`/players/${w.players.slug}`}>{w.players.name}</Link></> : "-"}</strong></td>
                      <td>{w.archetypes ? <Link href={`/${game}/archetypes/${w.archetypes.slug}`} className="hero-chip"><HeroFace hero={w.archetypes} size={24} /><span>{w.archetypes.name}</span></Link> : "-"}{w.has_deck && <> · <Link href={`/${game}/decks/${w.id}`}>List</Link></>}</td>
                      {counts && <td className="num">{fmtNum(e.player_count)}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
  );

  const yearsText = (t: Tally) => [...t.years].sort().join(", ");
  const tallyList = (title: string, list: Tally[]) => list.length > 0 && (
    <aside className="infobox">
      <h3>{title}</h3>
      <ul className="infobox-history">
        {list.map((t) => <li key={t.key}><span>{t.label}</span><span className="meta">{t.n} {t.n === 1 ? "title" : "titles"}</span></li>)}
      </ul>
    </aside>
  );

  return (
    <div className="grid">
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "CollectionPage", name: `${label} winners`, url: `${SITE}${path}`,
        about: { "@type": "SportsEvent", name: `${c.name} ${d.t.label}`, sport: c.name },
        mainEntity: {
          "@type": "ItemList", name: `${d.t.label} editions`, numberOfItems: editions.length,
          itemListElement: editions.slice(0, 100).map((e, i) => {
            const w = winnerOf.get(e.id);
            return {
              "@type": "ListItem", position: i + 1,
              item: {
                "@type": "SportsEvent", name: e.name, url: `${SITE}/${game}/events/${e.slug}`, sport: c.name, startDate: e.start_date,
                location: ldPlace(e.city, e.country),
                ...(w?.players ? { winner: { "@type": "Person", name: w.players.name, url: `${SITE}/players/${w.players.slug}` } } : {}),
              },
            };
          }),
        },
      }} />
      <JsonLd data={crumbs([[c.name, `/${game}`], ["Champions", `/${game}/champions`], [d.t.label, path]])} />
      <div>
        <p className="kicker">{c.name}</p>
        <h1>{d.t.label}</h1>
        <p className="meta">
          {pending > 0 && `${pending} ${pending === 1 ? "edition has" : "editions have"} no winner on record yet. `}
          <Link href={`/${game}/events?tier=${tier}`}>All {label} events</Link> · <Link href="/edit/result/new">Add a result</Link>
        </p>

        <div className="stats">
          <div className="stat"><span className="stat-num">{editions.length}</span><span className="label">Editions</span></div>
          <div className="stat stat-gold"><span className="stat-num">{players.size}</span><span className="label">Champions</span></div>
          <div className="stat"><span className="stat-num">{heroes.size}</span><span className="label">Winning {c.units}</span></div>
          {countries.size > 0 && <div className="stat"><span className="stat-num">{countries.size}</span><span className="label">Countries</span></div>}
          {counted.length > 0 && <div className="stat"><span className="stat-num">{Math.round(totalPlayers / counted.length)}</span><span className="label">Avg players</span></div>}
        </div>

        {upcoming.length > 0 && (
          <p className="upcoming-note">
            <strong>Next</strong> ·{" "}
            {upcoming.map((e, i) => <span key={e.id}>{i > 0 && " · "}<Link href={`/${game}/events/${e.slug}`}>{e.name}</Link> <span className="meta">{fmtDate(e.start_date)}</span></span>)}
          </p>
        )}

        {seasons.length > 0 && (
          <>
            <nav className="chips">{seasons.map(([y]) => <a key={y} href={`#season-${y}`} className="chip">{y}</a>)}</nav>
            {seasons.map(([y, list]) => {
              const won = new Map<string, Tally>();
              for (const e of list) { const w = winnerOf.get(e.id); if (w.archetypes) bump(won, w.archetypes.slug, <Link href={`/${game}/archetypes/${w.archetypes.slug}`} className="hero-chip"><HeroFace hero={w.archetypes} size={24} /><span>{w.archetypes.name}</span></Link>, y); }
              return (
                <section key={y} id={`season-${y}`}>
                  <h2>{y} <span className="meta">({list.length} {list.length === 1 ? "country" : "countries"})</span></h2>
                  {won.size > 0 && <p className="season-heroes">{top(won, 6).map((t) => <span key={t.key}>{t.label} <span className="meta">×{t.n}</span></span>)}</p>}
                  {table(list, true)}
                </section>
              );
            })}
          </>
        )}

        {!seasons.length && <h2>Editions</h2>}
        {seasons.length ? null : editions.length ? (
          table(editions, false)
        ) : <p className="meta">No winners on record yet.</p>}

        {champs.length > 0 && (
          <>
            <h2>Champions</h2>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Player</th><th className="num">Titles</th><th>Years</th></tr></thead>
                <tbody>
                  {champs.map((t) => <tr key={t.key} className={t.n > 1 ? "row-win" : undefined}><td>{t.label}</td><td className="num">{t.n}</td><td className="meta">{yearsText(t)}</td></tr>)}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
      <div>
        {tallyList("Most titles", top(players, 10).filter((t) => t.n > 1))}
        {tallyList(`Most wins by ${c.unit}`, top(heroes))}
        {tallyList("Most wins by country", top(countries))}
        <aside className="panel">
          <h3>More</h3>
          <ul>
            <li><Link href={`/${game}/champions`}>Roll of honour</Link></li>
            <li><Link href={`/${game}/records`}>Records</Link></li>
          </ul>
        </aside>
      </div>
    </div>
  );
}
