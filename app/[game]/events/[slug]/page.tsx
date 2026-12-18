import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import { gameConfig, cap } from "@/lib/games";
import { supabaseServer } from "@/lib/supabase/server";
import { placementLabel } from "@/lib/types";
import { prizeFor } from "@/lib/prize";
import { money } from "@/lib/country";
import { JsonLd, SITE, crumbs, ldPlace } from "@/lib/seo";
import { eventSummary } from "@/lib/eventSummary";
import LinksPanel from "@/components/LinksPanel";

export const dynamic = "force-dynamic";

type Params = Promise<{ game: string; slug: string }>;

const ROUND_SELECT =
  "id, round, table_no, player_a, player_b, winner, result, " +
  "pa:players!matches_player_a_fkey(slug, name), pb:players!matches_player_b_fkey(slug, name), " +
  "ha:archetypes!matches_archetype_a_fkey(slug, name), hb:archetypes!matches_archetype_b_fkey(slug, name)";

const cutLabel = (fromEnd: number) => ["Final", "Semis", "Quarters"][fromEnd] ?? "Top cut";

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

export default async function EventPage({ params, searchParams }: { params: Params; searchParams: Promise<{ round?: string }> }) {
  const { game, slug } = await params;
  const { round: roundParam } = await searchParams;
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

  // field breakdown: only when we have the full field, not just a top 8
  const withHero = (results ?? []).filter((r: any) => r.archetype_id && r.archetypes) as any[];
  type Row = { name: string; slug: string; n: number; top8: number; best: any };
  const field = new Map<string, Row>();
  for (const r of withHero) {
    const f = field.get(r.archetype_id) ?? { name: r.archetypes.name, slug: r.archetypes.slug, n: 0, top8: 0, best: null };
    f.n++;
    if (r.placement != null && r.placement <= 8) f.top8++;
    if (r.placement != null && (f.best == null || r.placement < f.best.placement)) f.best = r;
    field.set(r.archetype_id, f);
  }
  const fieldRows = withHero.length > 8 ? [...field.values()].sort((a, b) => b.n - a.n || b.top8 - a.top8 || a.name.localeCompare(b.name)) : [];
  const fieldTop8 = fieldRows.reduce((t, f) => t + f.top8, 0);
  const pct = (x: number) => `${(100 * x).toFixed(x < 0.1 ? 1 : 0)}%`;

  // rounds: which rounds exist (cheap), then just the picked round's pairings
  const [{ data: swissLast }, { data: cutRows }] = await Promise.all([
    supabase.from("matches").select("round").eq("event_id", event.id).eq("stage", "swiss").is("deleted_at", null).not("round", "is", null).order("round", { ascending: false }).limit(1),
    supabase.from("matches").select("round").eq("event_id", event.id).eq("stage", "top_cut").is("deleted_at", null).not("round", "is", null).limit(64),
  ]);
  const swissMax = swissLast?.[0]?.round ?? 0;
  const cutRounds = [...new Set((cutRows ?? []).map((m: any) => m.round as number))].sort((a, b) => a - b);
  const rounds: { n: number; label: string }[] = [
    ...Array.from({ length: swissMax }, (_, i) => ({ n: i + 1, label: `R${i + 1}` })),
    ...cutRounds.map((n, i) => ({ n, label: cutLabel(cutRounds.length - 1 - i) })),
  ];
  const wanted = Number(roundParam);
  const round = rounds.find((r) => r.n === wanted) ?? rounds[rounds.length - 1];
  const { data: pairings } = round
    ? await supabase.from("matches").select(ROUND_SELECT).eq("event_id", event.id).eq("round", round.n).is("deleted_at", null)
      .order("table_no", { ascending: true, nullsFirst: false }).order("id")
    : { data: [] as any[] };

  const { data: vods } = await supabase.from("videos").select("id, title, thumbnail_url").eq("event_id", event.id).is("deleted_at", null).order("published_at");

  const showPrize = (results ?? []).some((r: any) => prizeFor(r.prize_usd, r.placement, event.prize_payouts) > 0);

  const winner = (results ?? []).find((r: any) => r.placement === 1) as any;
  const summary = await eventSummary(supabase, event as any, (results ?? []) as any[]);
  const url = `${SITE}/${game}/events/${event.slug}`;
  const ldPerson = (p: any) => ({ "@type": "Person", name: p.name, url: `${SITE}/players/${p.slug}` });
  const top8 = (results ?? []).filter((r: any) => r.placement != null && r.placement <= 8 && r.players);
  return (
    <div className="grid">
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "SportsEvent", name: event.name, url,
        description: summary?.description ?? undefined,
        sport: gameConfig(game).name,
        startDate: event.start_date ?? undefined, endDate: event.end_date ?? event.start_date ?? undefined,
        eventAttendanceMode: `https://schema.org/${event.is_online ? "Online" : "Offline"}EventAttendanceMode`,
        eventStatus: "https://schema.org/EventScheduled",
        location: event.is_online
          ? { "@type": "VirtualLocation", url: event.info_url ?? url }
          : ldPlace(event.city, event.country, event.venue),
        ...(event.organiser ? { organizer: { "@type": "Organization", name: event.organiser } } : {}),
        image: `${SITE}/${game}/events/${event.slug}/opengraph-image`,
        ...(top8.length ? { competitor: top8.map((r: any) => ldPerson(r.players)) } : {}),
        ...(winner?.players ? { winner: ldPerson(winner.players) } : {}),
      }} />
      <JsonLd data={crumbs([[gameConfig(game).name, `/${game}`], ["Events", `/${game}/events`], [event.name, `/${game}/events/${event.slug}`]])} />
      <div>
        <h1>{event.name}</h1>
        <p className="meta">
          <Link href={`/${game}/series/${event.tier}`} className="tag tier">{event.tiers?.label ?? event.tier}</Link> {event.format && <span className="tag format">{event.formats?.label ?? event.format}</span>}{" "}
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
        {(results ?? []).some((r: any) => r.placement != null && r.placement <= 8) && <p className="meta">Share the top 8: <a href={`/${game}/events/${event.slug}/top8.png`} download>image</a></p>}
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

        {fieldRows.length > 0 && (
          <>
            <h2>Field breakdown</h2>
            <p className="meta">{withHero.length} players with a known {gameConfig(game).unit}. Conversion is top 8 share over field share, shown from 4 players.</p>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Playing</th><th className="num">Players</th><th className="num">Field</th><th className="num">Top 8</th><th className="num">Top 8 share</th><th className="num">Conversion</th><th>Best finish</th></tr></thead>
                <tbody>
                  {fieldRows.map((f) => {
                    const share = f.n / withHero.length, topShare = fieldTop8 ? f.top8 / fieldTop8 : 0;
                    return (
                      <tr key={f.slug}>
                        <td><Link href={`/${game}/archetypes/${f.slug}`}>{f.name}</Link></td>
                        <td className="num">{f.n}</td>
                        <td className="num">{pct(share)}</td>
                        <td className="num">{f.top8 || "-"}</td>
                        <td className="num">{f.top8 ? pct(topShare) : "-"}</td>
                        <td className="num">{f.n >= 4 && fieldTop8 ? `${(topShare / share).toFixed(1)}x` : ""}</td>
                        <td>{f.best ? placementLabel(f.best.placement, f.best.placement_label) : "-"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {round && (
          <>
            <h2 id="rounds">Rounds</h2>
            <nav className="chips rounds" aria-label="Round">
              {rounds.map((r) => (
                <Link key={r.n} href={`/${game}/events/${slug}?round=${r.n}#rounds`} scroll={false} className={r.n === round.n ? "chip on" : "chip"}>{r.label}</Link>
              ))}
            </nav>
            <div className="table-wrap">
              <table className="pairings">
                <thead><tr><th>Player</th><th>Playing</th><th className="result">Result</th><th>Player</th><th>Playing</th></tr></thead>
                <tbody>
                  {[...(pairings ?? [])].sort((x: any, y: any) => Number(x.result === "bye" || !x.player_b) - Number(y.result === "bye" || !y.player_b)).map((m: any) => {
                    const bye = m.result === "bye" || !m.player_b;
                    const who = (p: any, id: string | null) => p ? <Link href={`/players/${p.slug}`}>{m.winner && m.winner === id ? <strong>{p.name}</strong> : p.name}</Link> : "-";
                    const hero = (h: any) => h ? <Link href={`/${game}/archetypes/${h.slug}`}>{h.name}</Link> : "";
                    const score = m.result === "a" ? "1-0" : m.result === "b" ? "0-1" : m.result === "draw" ? "Draw" : "-";
                    return (
                      <tr key={m.id}>
                        <td>{who(m.pa, m.player_a)}</td>
                        <td>{hero(m.ha)}</td>
                        <td className="result">{bye ? "Bye" : m.pa && m.pb ? <Link href={`/players/${m.pa.slug}/vs/${m.pb.slug}`}>{score}</Link> : score}</td>
                        <td>{bye ? <span className="meta">Bye</span> : who(m.pb, m.player_b)}</td>
                        <td>{bye ? "" : hero(m.hb)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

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
