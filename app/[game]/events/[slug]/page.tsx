import { cache } from "react";
import DidYouKnow from "@/components/DidYouKnow";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import { gameConfig, cap } from "@/lib/games";
import { supabasePublic } from "@/lib/supabase/public";
import { placementLabel } from "@/lib/types";
import { prizeFor } from "@/lib/prize";
import { money } from "@/lib/country";
import { JsonLd, SITE, crumbs, ldPlace } from "@/lib/seo";
import { eventSummary } from "@/lib/eventSummary";
import LinksPanel from "@/components/LinksPanel";
import EventRounds from "@/components/EventRounds";
import { ROUND_SELECT } from "@/lib/round-select";
import { fmtDate, fmtNum } from "@/lib/format";
import { safe } from "@/lib/summary";
import EventHeader from "@/components/EventHeader";
import EventCallouts, { upsetCallout, mostPlayedCallout, type Callout } from "@/components/EventCallouts";
import Bracket, { type CutRow, type PlaceRow } from "@/components/Bracket";
import HeroFace, { type FaceHero } from "@/components/HeroFace";
import Flag from "@/components/Flag";
import { bracketFromMatches, placingGroups } from "@/lib/bracket";
import { factsFor } from "@/lib/facts-cache";
import { must } from "@/lib/must";

export const revalidate = 86400; // 1 day; edits purge straight away (lib/purge.ts)
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

type Params = Promise<{ game: string; slug: string }>;


// metadata and page share these: one event, one results read and one summary per render
const loadEvent = cache(async (game: string, slug: string) =>
  (await must(supabasePublic().from("events").select("*, tiers(label), formats(label)").eq("game_id", game).eq("slug", slug).is("deleted_at", null).maybeSingle(), "event")).data);
// Pages of 1000 (the API's row cap; big events have more). An error throws, so ISR keeps the last good
// page instead of caching an empty one.
const loadResults = cache(async (eventId: string) => {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabasePublic().from("results")
      .select("id, placement, placement_label, wins, losses, draws, prize_usd, decklist_url, has_deck:deck->0, player_id, archetype_id, players(slug, name, country, claimed_by), archetypes(slug, name)")
      .eq("event_id", eventId).is("deleted_at", null)
      .order("placement", { ascending: true, nullsFirst: false }).order("id").range(from, from + 999);
    if (error) throw new Error(`event results: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
});
const loadSummary = cache(async (game: string, slug: string) => {
  const e = await loadEvent(game, slug);
  if (!e) return null;
  return safe(async () => eventSummary(supabasePublic(), e as any, (await loadResults(e.id)) as any[]), null, "event summary");
});

const cutLabel = (fromEnd: number) => ["Final", "Semis", "Quarters"][fromEnd] ?? "Top cut";
// top-cut matches with names and decks: a handful of rows per event, read once for the rounds list and the bracket
const CUT_SELECT = "id, round, player_a, player_b, winner, result, score, archetype_a, archetype_b, " +
  "pa:players!matches_player_a_fkey(slug, name, country), pb:players!matches_player_b_fkey(slug, name, country), " +
  "ha:archetypes!matches_archetype_a_fkey(id, slug, name), hb:archetypes!matches_archetype_b_fkey(id, slug, name)";

export async function generateMetadata({ params }: { params: Params }) {
  const { game, slug } = await params;
  const e = await loadEvent(game, slug);
  if (!e) return { title: "Event" };
  const where = [e.city, e.country].filter(Boolean).join(", ");
  const sum = await loadSummary(game, slug);
  const description = sum?.description ?? `Results, top 8, decklists and prize payouts for ${e.name}${e.start_date ? `, ${fmtDate(e.start_date)}` : ""}${where ? ` in ${where}` : ""}.${e.player_count ? ` ${fmtNum(e.player_count)} players.` : ""}`;
  const title = `${e.name} results and decklists`;
  return { title, description, alternates: { canonical: `/${game}/events/${slug}` }, openGraph: { title, description } };
}

export default async function EventPage({ params }: { params: Params }) {
  const { game, slug } = await params;
  const supabase = supabasePublic();

  const event = await loadEvent(game, slug);
  if (!event) notFound();
  const results = await loadResults(event.id);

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
    must(supabase.from("matches").select("round").eq("event_id", event.id).eq("stage", "swiss").is("deleted_at", null).not("round", "is", null).order("round", { ascending: false }).limit(1), "event rounds"),
    must(supabase.from("matches").select(CUT_SELECT).eq("event_id", event.id).eq("stage", "top_cut").is("deleted_at", null).not("round", "is", null).order("round").limit(64), "event top cut"),
  ]);
  const swissMax = swissLast?.[0]?.round ?? 0;
  const cutRounds = [...new Set((cutRows ?? []).map((m: any) => m.round as number))].sort((a, b) => a - b);
  const rounds: { n: number; label: string }[] = [
    ...Array.from({ length: swissMax }, (_, i) => ({ n: i + 1, label: `R${i + 1}` })),
    ...cutRounds.map((n, i) => ({ n, label: cutLabel(cutRounds.length - 1 - i) })),
  ];
  // last round server-side; EventRounds loads others (and old ?round= links) in the browser
  const round = rounds[rounds.length - 1];
  const { data: pairings } = round
    ? await must(supabase.from("matches").select(ROUND_SELECT).eq("event_id", event.id).eq("round", round.n).is("deleted_at", null)
      .order("table_no", { ascending: true, nullsFirst: false }).order("id"), "event pairings")
    : { data: [] as any[] };

  const { data: vods } = await supabase.from("videos").select("id, title, thumbnail_url").eq("event_id", event.id).is("deleted_at", null).order("published_at");

  const showPrize = (results ?? []).some((r: any) => prizeFor(r.prize_usd, r.placement, event.prize_payouts) > 0);

  const winner = (results ?? []).find((r: any) => r.placement === 1) as any;

  // top cut: the real bracket when the matches are in, else the placings; cut line under the last seat
  const matchBracket = bracketFromMatches(((cutRows ?? []) as unknown) as CutRow[]);
  const placings = matchBracket ? [] : placingGroups((results ?? []).filter((r: any) => r.placement != null && r.placement <= 8) as unknown as PlaceRow[]);
  const cut = matchBracket?.tree ? matchBracket.size : 8;
  const hasTop = (results ?? []).some((r: any) => r.placement != null && r.placement <= cut);
  const cutAt = hasTop ? (results ?? []).findIndex((r: any) => r.placement == null || r.placement > cut) : -1;

  // faces for the top cut only: one keyed read, never the whole field
  const faceIds = [...new Set([
    ...(results ?? []).filter((r: any) => r.placement != null && r.placement <= cut).map((r: any) => r.archetype_id),
    ...((cutRows ?? []) as any[]).flatMap((m) => [m.archetype_a, m.archetype_b]),
  ].filter(Boolean))] as string[];
  const [faceRows, eventFacts] = await Promise.all([
    faceIds.length
      ? safe(async () => (await supabase.from("archetypes").select("id, slug, name, cards(printings)").in("id", faceIds)).data ?? [], [] as any[], "event faces")
      : Promise.resolve([] as any[]),
    factsFor("event", event.id),
  ]);
  const faces = new Map<string, FaceHero>((faceRows as any[]).map((a) => [a.id, a]));

  const unitWord = gameConfig(game).unit;
  const callouts: Callout[] = [];
  const fieldSize = event.player_count ?? (results?.length || 0);
  if (fieldSize > 8) callouts.push({ label: "Field", num: fmtNum(fieldSize), text: event.prize_pool ? `players for ${money(Number(event.prize_pool))}` : "players" });
  if (topHeroes.length) callouts.push({ label: `${cap(gameConfig(game).units)} in the top 8`, num: String(topHeroes.length), text: topHeroes[0].n > 1 ? `${topHeroes[0].name} put ${topHeroes[0].n} players in` : `no ${unitWord} twice`, href: topHeroes[0].n > 1 ? `/${game}/archetypes/${topHeroes[0].slug}` : undefined });
  // most played: the offline fact counts the whole field; the loaded results stop at 1,000 rows
  const most = mostPlayedCallout(eventFacts, unitWord);
  if (most) callouts.push(most);
  else if (fieldRows.length && (results?.length ?? 0) < 1000) callouts.push({ label: "Most played", num: pct(fieldRows[0].n / withHero.length), text: `${fieldRows[0].name}, ${fieldRows[0].n} of ${fmtNum(withHero.length)}`, href: `/${game}/archetypes/${fieldRows[0].slug}` });
  const upset = upsetCallout(eventFacts);
  if (upset) callouts.push(upset);
  const summary = await loadSummary(game, slug);
  const url = `${SITE}/${game}/events/${event.slug}`;
  const ldPerson = (p: any) => ({ "@type": "Person", name: p.name, url: `${SITE}/players/${p.slug}` });
  const top8 = (results ?? []).filter((r: any) => r.placement != null && r.placement <= 8 && r.players);
  return (
    <>
    <EventHeader game={game} event={event} rounds={swissMax} winner={winner ?? null} winnerFace={winner?.archetype_id ? faces.get(winner.archetype_id) ?? null : null} />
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
        <EventCallouts items={callouts} />
        {summary && <div className="event-summary">{summary.lines.map((l, i) => <p key={i}>{l}</p>)}</div>}
        {event.start_date && event.start_date > new Date().toISOString().slice(0, 10) && (
          <p className="upcoming-note">
            <strong>Upcoming</strong> · starts in {((d) => `${d} ${d === 1 ? "day" : "days"}`)(Math.round((new Date(event.start_date).getTime() - Date.now()) / 864e5) + 1)}.
            {event.info_url && <> <a href={event.info_url} target="_blank" rel="noopener">Official event info &rarr;</a></>}{" "}<a href={`/${game}/events/${event.slug}/event.ics`}>Add to calendar</a>. Results go up here after the event.
          </p>
        )}
        <p><Link href={`/edit/event/${event.id}`}>Edit event</Link> · <Link href={`/edit/result/new?event=${event.id}`}>Add result</Link> · <Link href={`/${game}/events/${slug}/import`}>Import results</Link> · <Link href={`/${game}/events/${slug}/upload`}>Upload a TCG+ CSV</Link></p>

        {(matchBracket || placings.length > 0) && (
          <section className="ev-bracket">
            <div className="ev-sec-head">
              <h2>Top {matchBracket?.tree ? cut : 8}</h2>
              {!matchBracket && <span className="ev-src">Placings</span>}
              <a className="ev-share" href={`/${game}/events/${event.slug}/top8.png`} download>Share image</a>
            </div>
            <Bracket game={game} matches={matchBracket as any} placings={placings} faces={faces} />
          </section>
        )}

        <DidYouKnow scope="event" id={event.id} skip={["field-most-played", "rating-upset"]} />

        <h2>Standings</h2>
        {!matchBracket && !placings.length && (results ?? []).some((r: any) => r.placement != null && r.placement <= 8) && <p className="meta">Share the top 8: <a href={`/${game}/events/${event.slug}/top8.png`} download>image</a></p>}
        <div className="table-wrap">
          <table className="standings">
            <thead><tr><th>Place</th><th>Player</th><th>Playing</th><th>Record</th>{showPrize && <th className="num">Prize</th>}<th>Deck</th></tr></thead>
            <tbody>
              {results?.map((r: any, i: number) => {
                const inTop = hasTop && r.placement != null && r.placement <= cut;
                return (
                <tr key={r.id} className={[inTop ? "top-row" : "", i === cutAt && i > 0 ? "cut-row" : ""].filter(Boolean).join(" ") || undefined}>
                  <td><span className={r.placement === 1 ? "place champion" : inTop ? "place top" : "place"}>{placementLabel(r.placement, r.placement_label)}</span></td>
                  <td>{r.players ? <>{inTop && <Flag code={r.players.country} size={14} />}{inTop && " "}<Link href={`/players/${r.players.slug}`}>{r.players.name}</Link>{r.players.claimed_by && <span className="verified" title="Verified player" aria-label="Verified">✓</span>}</> : "-"}</td>
                  <td>{r.archetypes ? <Link className={inTop ? "with-face" : undefined} href={`/${game}/archetypes/${r.archetypes.slug}`}>{inTop && <HeroFace hero={faces.get(r.archetype_id) ?? r.archetypes} size={20} />}{r.archetypes.name}</Link> : "-"}</td>
                  <td>{r.wins != null ? `${r.wins}-${r.losses ?? 0}${r.draws ? `-${r.draws}` : ""}` : "-"}</td>
                  {showPrize && <td className="num">{money(prizeFor(r.prize_usd, r.placement, event.prize_payouts))}</td>}
                  <td>{r.has_deck ? <Link href={`/${game}/decks/${r.id}`}>Decklist</Link> : r.decklist_url ? <a href={r.decklist_url} target="_blank" rel="noopener nofollow">Official list</a> : ""}{i === cutAt && i > 0 && <span className="cut-label">Top {cut} cut</span>}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!results?.length && <p className="meta">No results yet.</p>}

        {fieldRows.length > 0 && (
          <>
            <h2>Field breakdown</h2>
            <p className="meta">{withHero.length} players with a known {gameConfig(game).unit}. Conversion: top 8 share divided by field share.</p>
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
            <EventRounds game={game} eventId={event.id} rounds={rounds} initialRound={round.n} initialPairings={pairings ?? []} />
          </>
        )}

        {event.body_md && <section className="panel"><ReactMarkdown>{event.body_md}</ReactMarkdown></section>}
      </div>
      <div>
        {topHeroes.length > 0 && (
          <aside className="infobox">
            <h3>Top 8 {gameConfig(game).units}</h3>
            <ul className="infobox-history ev-top-heroes">
              {topHeroes.map((h) => {
                const id = top.find((r: any) => r.archetypes.slug === h.slug)?.archetype_id;
                return <li key={h.slug}><Link href={`/${game}/archetypes/${h.slug}`}><HeroFace hero={(id && faces.get(id)) || h} size={20} />{h.name}</Link><span className="ev-n">{h.n}</span></li>;
              })}
            </ul>
          </aside>
        )}
        {(sideEvents.length > 0 || editions.length > 0) && (
          <aside className="panel">
            {sideEvents.length > 0 && (<><h3>Side events</h3><ul>{sideEvents.map((e: any) => <li key={e.id}><Link href={`/${game}/events/${e.slug}`}>{e.name}</Link></li>)}</ul></>)}
            {editions.length > 0 && (<><h3>Other years</h3><ul>{editions.map((e: any) => <li key={e.id}><Link href={`/${game}/events/${e.slug}`}>{e.name}</Link> <span className="meta">{fmtDate(e.start_date)}</span></li>)}</ul></>)}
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
    </>
  );
}
