import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { supabasePublic } from "@/lib/supabase/public";
import { placementLabel } from "@/lib/types";
import {countryName, money } from "@/lib/country";
import { cardImage } from "@/lib/cards";
import { validYear, wrappedFor } from "@/lib/wrapped";
import { fmtDate } from "@/lib/format";
import Flag from "@/components/Flag";
import { must } from "@/lib/must";

export const revalidate = 604800; // 7 days: these change only when a new event lands; edits purge straight away (lib/purge.ts)
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

type Params = Promise<{ slug: string; year: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { slug, year } = await params;
  if (!validYear(year)) return { title: "Wrapped" };
  const supabase = supabasePublic();
  const { data: p } = await must(supabase.from("players").select("name").eq("slug", slug).is("deleted_at", null).maybeSingle(), "player");
  if (!p) return { title: "Wrapped" };
  const title = `${p.name}: ${year} Wrapped`;
  const description = `${p.name}'s ${year} on Endstep: events played, top 8s, wins, match record and most played.`;
  const image = { url: `/players/${slug}/wrapped/${year}/card.png`, width: 1080, height: 1350, alt: title };
  return {
    title, description,
    alternates: { canonical: `/players/${slug}/wrapped/${year}` },
    openGraph: { title, description, images: [image] },
    twitter: { card: "summary_large_image", images: [image.url] },
  };
}

export default async function WrappedPage({ params }: { params: Params }) {
  const { slug, year } = await params;
  if (!validYear(year)) notFound();
  const supabase = supabasePublic();
  const w = await wrappedFor(supabase, slug, Number(year));
  if (!w) notFound();
  const { player: p } = w;
  const evLink = (e: any) => <Link href={`/${e.game_id}/events/${e.slug}`}>{e.name}</Link>;
  const img = cardImage(w.main?.printings);
  const card = `/players/${p.slug}/wrapped/${year}/card.png`;

  return (
    <div className="wrapped">
      <p className="kicker">Endstep Wrapped {year}</p>
      <h1>{p.name}{p.country && <> <Flag code={p.country} /></>}</h1>
      <p className="meta"><Link href={`/players/${p.slug}`}>Back to {p.name}&apos;s profile</Link></p>

      {!w.events ? (
        <p>No results on record for {p.name} in {year} yet.</p>
      ) : (
        <>
          <p className="wrapped-lead">
            {w.events} {w.events === 1 ? "event" : "events"} in {year}.
            {w.tops > 0 && <> {w.tops} top {w.tops === 1 ? "8" : "8s"}.</>}
            {w.wins > 0 && <> {w.wins} {w.wins === 1 ? "win" : "wins"}.</>}
          </p>

          <div className="stats">
            <div className="stat"><span className="stat-num">{w.events}</span><span className="label">Events</span></div>
            <div className="stat"><span className="stat-num">{w.tops}</span><span className="label">Top 8s</span></div>
            <div className={w.wins ? "stat stat-gold" : "stat"}><span className="stat-num">{w.wins}</span><span className="label">Wins</span></div>
            {w.matchCount > 0 && <div className="stat"><span className="stat-num">{w.record.text}</span><span className="label">Match record</span></div>}
            {w.winnings > 0 && <div className="stat"><span className="stat-num">{money(w.winnings)}</span><span className="label">Winnings</span></div>}
          </div>

          <div className="wrapped-grid">
            {w.best && (
              <section className="panel">
                <p className="stat-label">Best finish</p>
                <p className="wrapped-big">{placementLabel(w.best.placement, w.best.placement_label)}</p>
                <p>{evLink(w.best.events)}{w.best.events.player_count ? <span className="meta"> of {w.best.events.player_count.toLocaleString("en-GB")} players</span> : null}</p>
              </section>
            )}
            {w.main && (
              <section className="panel wrapped-hero">
                {img && <img src={img} alt="" loading="lazy" />}
                <div>
                  <p className="stat-label">Most played {w.unit}</p>
                  <p className="wrapped-big"><Link href={`/${w.main.game}/archetypes/${w.main.slug}`}>{w.main.name.split(",")[0]}</Link></p>
                  <p className="meta">{w.main.n} of {w.events} {w.events === 1 ? "event" : "events"}</p>
                </div>
              </section>
            )}
            {w.matchCount > 0 && (
              <section className="panel">
                <p className="stat-label">Matches</p>
                <p className="wrapped-big">{w.record.text}</p>
                <p className="meta">{w.matchCount} recorded {w.matchCount === 1 ? "match" : "matches"}{w.record.pct != null && <>, {w.record.pct}% won</>}</p>
              </section>
            )}
            {w.biggest && (
              <section className="panel">
                <p className="stat-label">Biggest win</p>
                <p className="wrapped-big">{w.biggest.stage[0].toUpperCase() + w.biggest.stage.slice(1)}</p>
                <p>
                  {w.biggest.opp ? <>Beat <Link href={`/players/${w.biggest.opp.slug}`}>{w.biggest.opp.name}</Link> at </> : "At "}
                  {evLink(w.biggest.m.events)}
                </p>
              </section>
            )}
            {w.mostFaced && (
              <section className="panel">
                <p className="stat-label">Most faced</p>
                <p className="wrapped-big"><Link href={`/players/${w.mostFaced.slug}`}>{w.mostFaced.name}</Link></p>
                <p className="meta">
                  {w.mostFaced.w + w.mostFaced.l + w.mostFaced.d} times, {w.mostFaced.w}-{w.mostFaced.l}{w.mostFaced.d ? `-${w.mostFaced.d}` : ""}.{" "}
                  <Link href={`/players/${p.slug}/vs/${w.mostFaced.slug}`}>Head to head</Link>
                </p>
              </section>
            )}
            {w.nemesis && (
              <section className="panel">
                <p className="stat-label">Nemesis</p>
                <p className="wrapped-big"><Link href={`/players/${w.nemesis.slug}`}>{w.nemesis.name}</Link></p>
                <p className="meta">
                  {w.nemesis.w}-{w.nemesis.l}{w.nemesis.d ? `-${w.nemesis.d}` : ""} against them. Next year, maybe.{" "}
                  <Link href={`/players/${p.slug}/vs/${w.nemesis.slug}`}>Head to head</Link>
                </p>
              </section>
            )}
            {w.countries.length > 0 && (
              <section className="panel">
                <p className="stat-label">Countries visited</p>
                <p className="wrapped-big">{w.countries.length}</p>
                <p>{w.countries.map((c, i) => <span key={c}>{i > 0 && ", "}<Flag code={c} /> {countryName(c)}</span>)}</p>
              </section>
            )}
          </div>

          <h2>Events</h2>
          <div className="table-wrap"><table>
            <thead><tr><th>Date</th><th>Event</th><th>Place</th><th>{w.unit[0].toUpperCase() + w.unit.slice(1)}</th></tr></thead>
            <tbody>{w.results.map((r) => (
              <tr key={r.id} className={r.placement === 1 ? "row-win" : undefined}>
                <td className="meta">{fmtDate(r.events.start_date)}</td>
                <td>{evLink(r.events)}</td>
                <td><strong>{placementLabel(r.placement, r.placement_label)}</strong></td>
                <td>{r.archetypes?.name}</td>
              </tr>
            ))}</tbody>
          </table></div>

          <h2>Share</h2>
          <p><a href={card} target="_blank" rel="noopener">Download your {year} card</a> <span className="meta">1080 × 1350, sized for Instagram.</span></p>
          <a href={card} target="_blank" rel="noopener"><img className="wrapped-card" src={card} alt={`${p.name}'s ${year} on Endstep`} width={360} height={450} /></a>
        </>
      )}
      <p className="meta"><Link href="/wrapped">Look up another player</Link></p>
    </div>
  );
}
