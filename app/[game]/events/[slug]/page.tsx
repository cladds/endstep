import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import { gameConfig, cap } from "@/lib/games";
import { supabaseServer } from "@/lib/supabase/server";
import { placementLabel } from "@/lib/types";
import { prizeFor } from "@/lib/prize";
import { money } from "@/lib/country";
import { JsonLd, SITE, crumbs } from "@/lib/seo";
import { eventSummary } from "@/lib/eventSummary";
import LinksPanel from "@/components/LinksPanel";

export const dynamic = "force-dynamic";

type Params = Promise<{ game: string; slug: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { game, slug } = await params;
  const supabase = await supabaseServer();
  const { data: e } = await supabase.from("events").select("id, game_id, name, tier, start_date, city, country, player_count, tiers(label), formats(label)").eq("game_id", game).eq("slug", slug).maybeSingle();
  if (!e) return { title: "Event" };
  const where = [e.city, e.country].filter(Boolean).join(", ");
  const { data: rs } = await supabase.from("results").select("placement, player_id, archetype_id, players(slug, name), archetypes(slug, name)").eq("event_id", e.id).is("deleted_at", null).lte("placement", 8);
  const sum = await eventSummary(supabase, e as any, (rs ?? []) as any[]);
  const description = sum?.description ?? `Results, top 8, decklists and prize payouts for ${e.name}${e.start_date ? `, ${e.start_date}` : ""}${where ? ` in ${where}` : ""}.${e.player_count ? ` ${e.player_count} players.` : ""}`;
  return { title: e.name, description, alternates: { canonical: `/${game}/events/${slug}` }, openGraph: { title: e.name, description } };
}

export default async function EventPage({ params }: { params: Params }) {
  const { game, slug } = await params;
  const supabase = await supabaseServer();

  const { data: event } = await supabase
    .from("events")
    .select("*, tiers(label), formats(label)")
    .eq("game_id", game)
    .eq("slug", slug)
    .is("deleted_at", null)
    .maybeSingle();
  if (!event) notFound();

  const { data: results } = await supabase
    .from("results")
    .select("id, placement, placement_label, wins, losses, draws, prize_usd, decklist_url, has_deck:deck->0, player_id, archetype_id, players(slug, name, country, claimed_by), archetypes(slug, name)")
    .eq("event_id", event.id)
    .is("deleted_at", null)
    .order("placement", { ascending: true, nullsFirst: false });

  // other years of the same event, and side events run alongside it (same importer key stem)
  const stem = typeof event.source_key === "string" ? event.source_key.split(":").slice(0, 3).join(":") : null;
  const { data: related } = stem ? await supabase.from("events")
    .select("id, slug, name, start_date, source_key").like("source_key", `${stem}:%`).is("deleted_at", null).neq("id", event.id)
    .order("start_date", { ascending: false }) : { data: [] as any[] };
  const sameRun = (k: string) => k.split(":").slice(0, 4).join(":") === String(event.source_key).split(":").slice(0, 4).join(":");
  const sideEvents = (related ?? []).filter((e: any) => sameRun(e.source_key));
  const editions = (related ?? []).filter((e: any) => !sameRun(e.source_key) && e.source_key.split(":").length === 4);

  const top = (results ?? []).filter((r: any) => r.placement != null && r.placement <= 8 && r.archetypes);
  const heroCount = new Map<string, { name: string; slug: string; n: number }>();
  for (const r of top as any[]) {
    const h = heroCount.get(r.archetypes.slug) ?? { name: r.archetypes.name, slug: r.archetypes.slug, n: 0 };
    h.n++; heroCount.set(r.archetypes.slug, h);
  }
  const topHeroes = [...heroCount.values()].sort((a, b) => b.n - a.n);

  const { data: vods } = await supabase.from("videos").select("id, title, thumbnail_url").eq("event_id", event.id).is("deleted_at", null).order("published_at");

  const showPrize = (results ?? []).some((r: any) => prizeFor(r.prize_usd, r.placement, event.prize_payouts) > 0);

  const winner = (results ?? []).find((r: any) => r.placement === 1) as any;
  const summary = await eventSummary(supabase, event as any, (results ?? []) as any[]);
  return (
    <div className="grid">
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "Event", name: event.name,
        startDate: event.start_date, endDate: event.end_date ?? event.start_date,
        eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode", eventStatus: "https://schema.org/EventScheduled",
        location: { "@type": "Place", name: [event.city, event.country].filter(Boolean).join(", ") || "TBC", address: [event.city, event.country].filter(Boolean).join(", ") || undefined },
        url: `${SITE}/${game}/events/${event.slug}`,
        image: `${SITE}/${game}/events/${event.slug}/opengraph-image`,
        ...(winner?.players ? { winner: { "@type": "Person", name: winner.players.name } } : {}),
      }} />
      <JsonLd data={crumbs([[gameConfig(game).name, `/${game}`], ["Events", `/${game}/events`], [event.name, `/${game}/events/${event.slug}`]])} />
      <div>
        <h1>{event.name}</h1>
        <p className="meta">
          <span className="tag tier">{event.tiers?.label ?? event.tier}</span> {event.format && <span className="tag format">{event.formats?.label ?? event.format}</span>}{" "}
          {event.start_date} {[event.city, event.country].filter(Boolean).join(", ")}
          {event.player_count ? ` · ${event.player_count} players` : ""}
          {event.is_verified ? " · checked against the official record" : ""}
        </p>
        {summary && <div className="event-summary">{summary.lines.map((l, i) => <p key={i}>{l}</p>)}</div>}
        {event.start_date && event.start_date > new Date().toISOString().slice(0, 10) && (
          <p className="upcoming-note">
            <strong>Upcoming</strong> · starts in {Math.round((new Date(event.start_date).getTime() - Date.now()) / 864e5) + 1} days.
            {event.info_url && <> <a href={event.info_url} target="_blank" rel="noopener">Official event info &rarr;</a></>}{" "}<a href={`/${game}/events/${event.slug}/event.ics`}>Add to calendar</a>. Results will appear here after the event.
          </p>
        )}
        <p><Link href={`/edit/event/${event.id}`}>Edit event</Link> · <Link href={`/edit/result/new?event=${event.id}`}>Add result</Link> · <Link href={`/${game}/events/${slug}/import`}>Import results</Link></p>

        <h2>Standings</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Place</th><th>Player</th><th>Playing</th><th>Record</th>{showPrize && <th className="num">Prize</th>}<th>Deck</th></tr></thead>
            <tbody>
              {results?.map((r: any) => (
                <tr key={r.id}>
                  <td><span className={r.placement === 1 ? "place champion" : "place"}>{placementLabel(r.placement, r.placement_label)}</span></td>
                  <td>{r.players ? <><Link href={`/players/${r.players.slug}`}>{r.players.name}</Link>{r.players.claimed_by && <span className="verified" title="Verified player" aria-label="Verified">✓</span>}</> : "-"}</td>
                  <td>{r.archetypes ? <Link href={`/${game}/archetypes/${r.archetypes.slug}`}>{r.archetypes.name}</Link> : "-"}</td>
                  <td>{r.wins != null ? `${r.wins}-${r.losses ?? 0}${r.draws ? `-${r.draws}` : ""}` : "-"}</td>
                  {showPrize && <td className="num">{money(prizeFor(r.prize_usd, r.placement, event.prize_payouts))}</td>}
                  <td>{r.has_deck ? <Link href={`/${game}/decks/${r.id}`}>Decklist</Link> : r.decklist_url ? <a href={r.decklist_url} target="_blank" rel="noopener nofollow">Official list</a> : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!results?.length && <p className="meta">No results yet.</p>}

        {event.body_md && <section className="panel"><ReactMarkdown>{event.body_md}</ReactMarkdown></section>}
      </div>
      <div>
        {(event.prize_pool || topHeroes.length > 0) && (
          <aside className="infobox">
            <h3>{event.name}</h3>
            <dl>
              {event.start_date && <div><dt>Date</dt><dd>{event.start_date}{event.end_date && event.end_date !== event.start_date ? ` to ${event.end_date}` : ""}</dd></div>}
              {event.player_count && <div><dt>Players</dt><dd>{event.player_count}</dd></div>}
              {event.prize_pool && <div><dt>Prize pool</dt><dd>{money(Number(event.prize_pool))}</dd></div>}
            </dl>
            {topHeroes.length > 0 && (
              <>
                <h4>Top 8 {gameConfig(game).units}</h4>
                <ul className="infobox-history">
                  {topHeroes.map((h) => <li key={h.slug}><Link href={`/${game}/archetypes/${h.slug}`}>{h.name}</Link><span className="meta">{h.n}</span></li>)}
                </ul>
              </>
            )}
          </aside>
        )}
        {(sideEvents.length > 0 || editions.length > 0) && (
          <aside className="panel">
            {sideEvents.length > 0 && (<><h3>Side events</h3><ul>{sideEvents.map((e: any) => <li key={e.id}><Link href={`/${game}/events/${e.slug}`}>{e.name}</Link></li>)}</ul></>)}
            {editions.length > 0 && (<><h3>Other years</h3><ul>{editions.map((e: any) => <li key={e.id}><Link href={`/${game}/events/${e.slug}`}>{e.name}</Link> <span className="meta">{e.start_date}</span></li>)}</ul></>)}
          </aside>
        )}
        {vods && vods.length > 0 && (
          <aside className="panel">
            <h3>Watch</h3>
            {vods.map((v: any) => (
              <Link key={v.id} href={`/${game}/watch?v=${v.id}`} className="video-card compact">
                <img src={v.thumbnail_url ?? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`} alt="" loading="lazy" />
                <span className="video-title">{v.title}</span>
              </Link>
            ))}
          </aside>
        )}
        <LinksPanel kind="event" id={event.id} />
      </div>
    </div>
  );
}
