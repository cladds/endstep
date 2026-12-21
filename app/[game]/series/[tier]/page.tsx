import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { gameConfig, cap } from "@/lib/games";
import { flag, countryName } from "@/lib/country";
import { JsonLd, SITE, crumbs, ldPlace } from "@/lib/seo";

export const revalidate = 3600;
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

type Params = Promise<{ game: string; tier: string }>;

// public read only, so the page can be cached without cookies
const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
// "The Calling" -> "Calling", for "Every Calling winner"
const short = (label: string) => label.replace(/^The /, "");

async function load(game: string, tier: string) {
  const supabase = db();
  const { data: t } = await supabase.from("tiers").select("id, label").eq("game_id", game).eq("id", tier).maybeSingle();
  if (!t) return null;
  const events: any[] = [];
  for (let off = 0; ; off += 1000) {
    const { data } = await supabase.from("events")
      .select("id, slug, name, start_date, city, country, player_count, formats(label)")
      .eq("game_id", game).eq("tier", tier).is("deleted_at", null)
      .order("start_date", { ascending: false, nullsFirst: false }).order("id").range(off, off + 999);
    events.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const winners: any[] = [];
  for (let off = 0; ; off += 1000) {
    const { data } = await supabase.from("results")
      .select("id, event_id, has_deck:deck->0, players(slug, name, country), archetypes(slug, name), events!inner(game_id, tier, deleted_at)")
      .eq("placement", 1).is("deleted_at", null)
      .eq("events.game_id", game).eq("events.tier", tier).is("events.deleted_at", null)
      .order("id").range(off, off + 999);
    winners.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return { t, events, winners };
}

export async function generateMetadata({ params }: { params: Params }) {
  const { game, tier } = await params;
  const d = await load(game, tier);
  if (!d) return { title: "Series" };
  const c = gameConfig(game);
  const won = new Set(d.winners.map((w) => w.event_id)), today = new Date().toISOString().slice(0, 10);
  const n = d.events.filter((e) => won.has(e.id) && !/\(/.test(e.name) && e.start_date && e.start_date <= today).length;
  const label = short(d.t.label);
  return {
    title: { absolute: `Every ${label} winner | ${c.name} | Endstep` },
    description: `${n} ${c.name} ${label} ${n === 1 ? "edition" : "editions"} with results: every winner, the ${c.unit} they played, player counts, and the players, ${c.units} and countries with the most titles.`,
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
    if (w.players) bump(players, w.players.slug, <>{flag(w.players.country)} <Link href={`/players/${w.players.slug}`}>{w.players.name}</Link></>, year);
    if (w.archetypes) bump(heroes, w.archetypes.slug, <Link href={`/${game}/archetypes/${w.archetypes.slug}`}>{w.archetypes.name}</Link>, year);
    if (w.players?.country) bump(countries, w.players.country, <>{flag(w.players.country)} {countryName(w.players.country)}</>, year);
  }
  const champs = top(players, 1000);
  const totalPlayers = editions.reduce((s, e) => s + (e.player_count ?? 0), 0);
  const counted = editions.filter((e) => e.player_count);
  const path = `/${game}/series/${tier}`;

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
        "@context": "https://schema.org", "@type": "CollectionPage", name: `Every ${label} winner`, url: `${SITE}${path}`,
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
          Every {label} with a recorded winner, newest first.
          {pending > 0 && ` ${pending} more ${pending === 1 ? "edition has" : "editions have"} no winner recorded yet.`}{" "}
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
            {upcoming.map((e, i) => <span key={e.id}>{i > 0 && " · "}<Link href={`/${game}/events/${e.slug}`}>{e.name}</Link> <span className="meta">{e.start_date}</span></span>)}
          </p>
        )}

        <h2>Editions</h2>
        {editions.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th className="hide-sm">Date</th><th>Event</th><th className="hide-sm">Place</th><th>Champion</th><th>{cap(c.unit)}</th><th className="num">Players</th></tr></thead>
              <tbody>
                {editions.map((e) => {
                  const w = winnerOf.get(e.id);
                  return (
                    <tr key={e.id}>
                      <td className="meta hide-sm">{e.start_date}</td>
                      <td><Link href={`/${game}/events/${e.slug}`}>{e.name}</Link>{e.formats?.label && <span className="meta"> · {e.formats.label}</span>}</td>
                      <td className="hide-sm">{e.city || e.country ? <>{flag(e.country)} {e.city ?? countryName(e.country)}</> : <span className="meta">-</span>}</td>
                      <td><strong>{w.players ? <>{flag(w.players.country)} <Link href={`/players/${w.players.slug}`}>{w.players.name}</Link></> : "-"}</strong></td>
                      <td>{w.archetypes ? <Link href={`/${game}/archetypes/${w.archetypes.slug}`}>{w.archetypes.name}</Link> : "-"}{w.has_deck && <> · <Link href={`/${game}/decks/${w.id}`}>List</Link></>}</td>
                      <td className="num">{e.player_count ?? ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="meta">No winners recorded yet.</p>}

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
            <li><Link href={`/${game}/champions`}>Roll of Honour</Link></li>
            <li><Link href={`/${game}/records`}>Records</Link></li>
          </ul>
        </aside>
      </div>
    </div>
  );
}
