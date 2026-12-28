import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { gameConfig, cap } from "@/lib/games";
import { countryName } from "@/lib/country";
import { JsonLd, SITE, crumbs, ldPlace } from "@/lib/seo";
import { fmtDate, fmtDay, fmtNum } from "@/lib/format";
import { storedFaceBySlug } from "@/lib/art";
import { isSeason, loadSeason, seasonYears, today } from "@/lib/season-data";
import { summarizeSeason, tierShort, type SeasonEvent, type SeasonHero, type SeasonResult } from "@/lib/season";
import Flag from "@/components/Flag";
import HeroFace from "@/components/HeroFace";
import SeasonNav from "@/components/SeasonNav";

export const revalidate = 86400; // 1 day
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

type Params = Promise<{ game: string; year: string }>;

const NATIONAL = new Set(["nationals", "national"]);

async function data(game: string, year: string) {
  // anything that isn't a 4-digit year with majors is a 404 before any season read
  if (!(await isSeason(game, year))) return null;
  const y = Number(year);
  const s = await loadSeason(game, y);
  const sum = summarizeSeason(s.events, s.results, { tiers: s.tiers, today: today() });
  return { y, s, sum };
}

export async function generateMetadata({ params }: { params: Params }) {
  const { game, year } = await params;
  const d = await data(game, year);
  if (!d) return { title: "Season" };
  const c = gameConfig(game);
  const worlds = d.sum.byTier(c.champions[0]?.tier ?? "world_championship")[0];
  const lead = worlds?.winner?.player ? ` ${c.champions[0].label.replace(/s$/, "")} ${worlds.winner.player.name}${worlds.winner.hero ? ` on ${worlds.winner.hero.name.split(",")[0]}` : ""}.` : "";
  return {
    title: { absolute: `${c.name} ${year} season: champions and results | Endstep` },
    description: `Every ${c.name} major of ${year}: ${d.sum.winners.length} winners, the ${c.unit} each played, the most top 8s and the biggest fields.${lead}`,
    alternates: { canonical: `/${game}/${year}` },
    robots: d.sum.winners.length ? undefined : { index: false },
  };
}

export default async function SeasonPage({ params }: { params: Params }) {
  const { game, year } = await params;
  const d = await data(game, year);
  if (!d) notFound();
  const { y, sum } = d;
  const c = gameConfig(game);
  const years = await seasonYears(game);
  const path = `/${game}/${y}`;

  const hero = (h: SeasonHero | null, size = 24) => h
    ? <Link href={`/${game}/archetypes/${h.slug}`} className="hero-chip"><HeroFace hero={{ name: h.name, slug: h.slug, image_url: storedFaceBySlug(game, h.slug, size) }} size={size} /><span>{h.name}</span></Link>
    : <span className="meta">-</span>;
  const person = (r: SeasonResult | null) => r?.player
    ? <><Flag code={r.player.country} /> <Link href={`/players/${r.player.slug}`}>{r.player.name}</Link></>
    : <span className="meta">No winner on record</span>;
  const evLink = (e: SeasonEvent) => <Link href={`/${game}/events/${e.slug}`}>{e.name}</Link>;

  // the biggest two champion tiers get plates, nationals a country grid, the rest a table
  const [plateTiers, restTiers] = [c.champions.slice(0, 2), c.champions.slice(2)];
  const roll = sum.roll.filter((x) => !NATIONAL.has(x.event.tier));
  const nationalsTier = c.champions.find((x) => NATIONAL.has(x.tier));

  return (
    <div className="season">
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "CollectionPage", name: `${c.name} ${y} season`, url: `${SITE}${path}`,
        mainEntity: {
          "@type": "ItemList", name: `${c.name} majors in ${y}`, numberOfItems: sum.roll.length,
          itemListElement: sum.roll.slice(0, 200).map((x, i) => ({
            "@type": "ListItem", position: i + 1,
            item: {
              "@type": "SportsEvent", name: x.event.name, url: `${SITE}/${game}/events/${x.event.slug}`, sport: c.name, startDate: x.event.start_date,
              location: ldPlace(x.event.city, x.event.country),
              ...(x.winner?.player ? { winner: { "@type": "Person", name: x.winner.player.name, url: `${SITE}/players/${x.winner.player.slug}` } } : {}),
            },
          })),
        },
      }} />
      <JsonLd data={crumbs([[c.name, `/${game}`], ["Champions", `/${game}/champions`], [`${y} season`, path]])} />

      <header className="sn-band">
        <p className="sn-kicker">{c.name} season</p>
        <h1 className="sn-year">{y}</h1>
        <SeasonNav game={game} years={years} year={y} />
      </header>

      <div className="sn-strip">
        <div><b>{sum.roll.length}</b><span>Majors</span></div>
        <div><b>{new Set(sum.winners.map((x) => x.winner!.player?.id)).size}</b><span>Champions</span></div>
        <div><b>{sum.heroWins.length}</b><span>Winning {c.units}</span></div>
        {sum.attendance > 0 && <div><b>{fmtNum(sum.attendance)}</b><span>Players counted</span></div>}
      </div>

      <Link href={`${path}/top-20`} className="sn-top20">
        <span className="sn-top20-k">Endstep Top 20</span>
        <span className="sn-top20-t">The best {c.name} players of {y}</span>
      </Link>

      <div className="grid">
        <div>
          {plateTiers.map((s) => {
            const list = sum.byTier(s.tier);
            if (!list.length) return null;
            return (
              <section key={s.tier} id={s.tier}>
                <h2>{s.label}</h2>
                <div className="sn-plates">
                  {list.map(({ event, winner }) => (
                    <div key={event.id} className="sn-plate">
                      <HeroFace hero={winner!.hero ? { name: winner!.hero.name, slug: winner!.hero.slug, image_url: storedFaceBySlug(game, winner!.hero.slug, 96) } : null} size={72} />
                      <div>
                        <p className="sn-plate-ev">{evLink(event)} <span>{fmtDate(event.start_date)}</span></p>
                        <p className="sn-plate-name">{person(winner)}</p>
                        <p className="sn-plate-hero">{winner!.hero ? <Link href={`/${game}/archetypes/${winner!.hero.slug}`}>{winner!.hero.name}</Link> : null}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}

          {nationalsTier && sum.byTier(nationalsTier.tier).length > 0 && (
            <section id={nationalsTier.tier}>
              <h2>{nationalsTier.label} <span className="meta">({sum.byTier(nationalsTier.tier).length})</span></h2>
              <ul className="sn-nats">
                {[...sum.byTier(nationalsTier.tier)].sort((a, b) => (countryName(a.event.country) || a.event.name).localeCompare(countryName(b.event.country) || b.event.name)).map(({ event, winner }) => (
                  <li key={event.id}>
                    <Link href={`/${game}/events/${event.slug}`} className="sn-nat-c">{event.country ? <><Flag code={event.country} /> {countryName(event.country)}</> : event.name}</Link>
                    <span className="sn-nat-w">{winner?.player ? <Link href={`/players/${winner.player.slug}`}>{winner.player.name}</Link> : "-"}</span>
                    <span className="sn-nat-h">{winner?.hero ? <Link href={`/${game}/archetypes/${winner.hero.slug}`}>{winner.hero.name.split(",")[0]}</Link> : ""}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {restTiers.filter((s) => !NATIONAL.has(s.tier)).map((s) => {
            const list = sum.byTier(s.tier);
            if (!list.length) return null;
            return (
              <section key={s.tier} id={s.tier}>
                <h2>{s.label} <span className="meta">({list.length})</span></h2>
                <div className="table-wrap"><table>
                  <thead><tr><th className="hide-sm">Date</th><th>Event</th><th>Champion</th><th>{cap(c.unit)}</th></tr></thead>
                  <tbody>{list.map(({ event, winner }) => (
                    <tr key={event.id}>
                      <td className="meta nowrap hide-sm">{fmtDay(event.start_date)}</td>
                      <td>{evLink(event)}</td>
                      <td><strong>{person(winner)}</strong></td>
                      <td>{hero(winner?.hero ?? null)}</td>
                    </tr>
                  ))}</tbody>
                </table></div>
              </section>
            );
          })}

          <h2 id="majors">Every major</h2>
          {nationalsTier && <p className="meta">National championships are listed by country above.</p>}
          <div className="table-wrap"><table>
            <thead><tr><th className="hide-sm">Date</th><th>Event</th><th className="hide-sm">Tier</th><th>Winner</th><th className="hide-sm">{cap(c.unit)}</th><th className="num hide-sm">Players</th></tr></thead>
            <tbody>{roll.map(({ event, winner }) => (
              <tr key={event.id} className={event.tier === c.champions[0]?.tier ? "row-win" : undefined}>
                <td className="meta nowrap hide-sm">{fmtDay(event.start_date)}</td>
                <td>{evLink(event)}{event.format && <span className="meta"> · {event.format}</span>}</td>
                <td className="meta hide-sm">{tierShort(event.tier)}</td>
                <td>{winner?.player ? person(winner) : <span className="meta">-</span>}</td>
                <td className="hide-sm">{winner?.hero ? hero(winner.hero) : ""}</td>
                <td className="num hide-sm">{fmtNum(event.player_count)}</td>
              </tr>
            ))}</tbody>
          </table></div>

          {sum.upcoming.length > 0 && (
            <>
              <h2>Still to come</h2>
              <ul className="sn-upcoming">{sum.upcoming.map((e) => <li key={e.id}><span className="meta">{fmtDay(e.start_date)}</span> {evLink(e)}</li>)}</ul>
            </>
          )}
        </div>

        <div>
          {sum.heroWins.length > 0 && (
            <aside className="infobox">
              <h3>Winning {c.units}</h3>
              <ol className="sn-tally">{sum.heroWins.slice(0, 12).map((h) => (
                <li key={h.key}><span>{hero(h.item)}</span><b>{h.wins}</b></li>
              ))}</ol>
            </aside>
          )}
          {sum.mostTops.length > 0 && (
            <aside className="infobox">
              <h3>Most top 8s</h3>
              <ol className="sn-tally">{sum.mostTops.slice(0, 12).map((p) => (
                <li key={p.key}><span><Flag code={p.item.country} /> <Link href={`/players/${p.item.slug}`}>{p.item.name}</Link>{p.wins > 0 && <span className="meta"> · {p.wins} {p.wins === 1 ? "win" : "wins"}</span>}</span><b>{p.tops}</b></li>
              ))}</ol>
            </aside>
          )}
          {sum.biggest.length > 0 && (
            <aside className="infobox">
              <h3>Biggest fields</h3>
              <ol className="sn-tally">{sum.biggest.slice(0, 8).map((e) => (
                <li key={e.id}><span>{evLink(e)}</span><b>{fmtNum(e.player_count)}</b></li>
              ))}</ol>
            </aside>
          )}
          {sum.countryWins.length > 0 && (
            <aside className="infobox">
              <h3>Titles by country</h3>
              <ol className="sn-tally">{sum.countryWins.slice(0, 8).map((x) => (
                <li key={x.key}><span><Flag code={x.item} /> {countryName(x.item)}</span><b>{x.wins}</b></li>
              ))}</ol>
            </aside>
          )}
          <aside className="panel">
            <h3>More</h3>
            <ul>
              <li><Link href={`${path}/top-20`}>Top 20 players of {y}</Link></li>
              <li><Link href={`/${game}/champions`}>Roll of honour</Link></li>
              <li><Link href={`/${game}/records`}>Records</Link></li>
            </ul>
          </aside>
        </div>
      </div>
    </div>
  );
}
