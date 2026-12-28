import Link from "@/components/Link";
import DidYouKnow from "@/components/DidYouKnow";
import { unitFor, gameConfig } from "@/lib/games";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import { supabasePublic } from "@/lib/supabase/public";
import { placementLabel } from "@/lib/types";
import { countryName, money } from "@/lib/country";
import { prizeFor } from "@/lib/prize";
import { JsonLd, SITE, crumbs } from "@/lib/seo";
import LinksPanel from "@/components/LinksPanel";
import PlayerInfobox from "@/components/PlayerInfobox";
import PlayerHeader from "@/components/PlayerHeader";
import { gamesList, safe } from "@/lib/summary";
import { sparkSeries } from "@/lib/ratings-trend";
import PlayerClaimBits, { ClaimPendingNote } from "@/components/PlayerClaimBits";
import { badgesFor } from "@/lib/badges";
import { matchesFor, rivals, side, record } from "@/lib/h2h";
import { thisYear } from "@/lib/wrapped";
import { fmtDate } from "@/lib/format";
import Flag from "@/components/Flag";
import HeroFace from "@/components/HeroFace";
import { storedFaceBySlug } from "@/lib/art";
import { MIN_MATCHES, MAX_RD } from "@/lib/ratings-bar";
import CareerStory from "@/components/CareerStory";
import { careerStory } from "@/lib/career";
import { chunk, finishFromMatches, formatSplit, heroRecord, opponentIds, ratedMeets, roundsByEvent, seasonLines } from "@/lib/player-stats";
import { must } from "@/lib/must";

const TWO_DAY = new Set(["calling", "pro_tour", "world_championship", "nationals"]);

export const revalidate = 604800; // 7 days: these change only when a new event lands; edits purge straight away (lib/purge.ts)
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { slug } = await params;
  const supabase = supabasePublic();
  const { data: s } = await must(supabase.from("player_stats").select("id, name, country, results, wins, top8s, winnings").eq("slug", slug).maybeSingle(), "player");
  if (!s) return { title: "Player" };
  // name the games they actually play, most results first (one indexed read by player_id)
  const { data: played } = await must(supabase.from("player_game_stats").select("game_id, results").eq("player_id", s.id).order("results", { ascending: false }), "player games");
  const live = new Set((await gamesList()).filter((g) => g.is_active).map((g) => g.id));
  const gameIds = (played ?? []).map((g) => g.game_id as string).filter((g) => live.has(g));
  const gameNames = gameIds.map((g) => gameConfig(g).name).join(" and ");
  const bits = [s.wins ? `${s.wins} ${s.wins === 1 ? "win" : "wins"}` : null, s.top8s ? `${s.top8s} top 8${s.top8s === 1 ? "" : "s"}` : null, Number(s.winnings) > 0 ? `${money(Number(s.winnings))} in winnings` : null].filter(Boolean);
  const description = `${s.name}${s.country ? ` (${countryName(s.country)})` : ""}: ${gameNames ? `${gameNames} tournament` : "Tournament"} results${bits.length ? `, ${bits.join(", ")}` : ""}. ${unitFor(gameIds, true)} played, decklists and event history.`;
  return { title: s.name, description, alternates: { canonical: `/players/${slug}` }, openGraph: { title: s.name, description, type: "profile" },
    // thin profiles (one or two results, no top 8) stay out of search: matches the sitemap rule
    ...(gameIds.length && (s.top8s > 0 || s.results >= 3) ? {} : { robots: { index: false, follow: true } }) };
}

export default async function PlayerPage({ params }: { params: Params }) {
  const { slug } = await params;
  const supabase = supabasePublic();

  const { data: p } = await must(supabase.from("players").select("*").eq("slug", slug).is("deleted_at", null).maybeSingle(), "player");
  if (!p) notFound();

  const { data: rows } = await must(supabase
    .from("results")
    .select("id, placement, placement_label, wins, losses, draws, prize_usd, decklist_url, has_deck:deck->0, archetypes(id, slug, name, game_id, cards(printings)), events!inner(id, slug, name, start_date, tier, game_id, deleted_at, prize_payouts, player_count, tiers(label), formats(label))")
    .eq("player_id", p.id)
    .is("deleted_at", null)
    .is("events.deleted_at", null), "player results");
  // hidden preview games (Magic) stay off profiles of players who have live results;
  // a preview-only player still sees their own results, and the page is noindex (see metadata)
  const live = new Set((await gamesList()).filter((g) => g.is_active).map((g) => g.id));
  const liveRows = (rows ?? []).filter((r: any) => live.has(r.events.game_id));
  const results: any[] = (liveRows.length ? liveRows : rows ?? []).sort((a: any, b: any) => (b.events.start_date ?? "").localeCompare(a.events.start_date ?? ""));

  const wins = results.filter((r) => r.placement === 1).length;
  const tops = results.filter((r) => r.placement != null && r.placement <= 8).length;
  const winnings = results.reduce((s, r) => s + prizeFor(r.prize_usd, r.placement, r.events.prize_payouts), 0);
  const best = results.filter((r) => r.placement != null).sort((a, b) => a.placement - b.placement)[0];
  const first = results.at(-1);

  // "Hero" for a Flesh and Blood player, "Archetype" for Magic, "Deck" when they play several games
  const unitGames = results.map((r) => r.events.game_id as string);
  const heroMap = new Map<string, { hero: any; n: number; wins: number; tops: number }>();
  for (const r of results) {
    if (!r.archetypes) continue;
    const h = heroMap.get(r.archetypes.id) ?? { hero: r.archetypes, n: 0, wins: 0, tops: 0 };
    h.n++;
    if (r.placement === 1) h.wins++;
    if (r.placement != null && r.placement <= 8) h.tops++;
    heroMap.set(r.archetypes.id, h);
  }
  const { data: teamRows } = await supabase
    .from("team_members")
    .select("id, role, joined_on, left_on, teams(slug, name)")
    .eq("player_id", p.id)
    .is("deleted_at", null)
    .order("joined_on", { ascending: true, nullsFirst: true });
  const { data: aliasRows } = await supabase.from("player_aliases").select("alias").eq("player_id", p.id);
  const aliases = [...new Set([
    ...(p.alternate_ids ?? "").split(",").map((s: string) => s.trim()).filter(Boolean),
    ...(aliasRows ?? []).map((a) => a.alias),
  ])].filter((a) => a !== p.name);
  const years = results.map((r) => Number(r.events.start_date?.slice(0, 4))).filter(Boolean);
  const badges = badgesFor(results, winnings);
  const season = thisYear();
  const playedThisYear = results.some((r) => r.events.start_date?.startsWith(String(season)));
  const matches = await matchesFor(supabase, p.id);
  const mine = matches.map((m) => side(m, p.id));
  const overall = record(mine);
  const rivalList = rivals(matches, p.id).slice(0, 10);
  const heroes = [...heroMap.values()].sort((a, b) => b.n - a.n || b.wins - a.wins);

  // rating trend: one indexed read (rating_history by player_id); the game with the most rated events wins
  type Hist = { game_id: string; rating: number; played_on: string | null };
  const hist = await safe(async () =>
    (await supabase.from("rating_history").select("game_id, rating, played_on").eq("player_id", p.id).order("played_on")).data as Hist[] | null,
    null, "rating history");
  const histBy = new Map<string, Hist[]>();
  for (const h of hist ?? []) histBy.set(h.game_id, [...(histBy.get(h.game_id) ?? []), h]);
  const ratingGame = [...histBy.entries()].sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? null;
  const trend = ratingGame ? sparkSeries(histBy.get(ratingGame)!) : [];
  // breakdowns from rows already loaded; the only extra read is current ratings for opponents
  const rounds = roundsByEvent(matches, p.id, new Map(results.map((r) => [r.events.slug, r.placement])));
  const vsHeroes = heroRecord(matches, p.id);
  const lite = results.map((r) => ({ placement: r.placement, prize: prizeFor(r.prize_usd, r.placement, r.events.prize_payouts), events: r.events }));
  const formats = formatSplit(lite, matches, p.id);
  const seasons = seasonLines(lite, matches, p.id, ratingGame ? histBy.get(ratingGame) : []);
  const matchGames = [...new Set(matches.map((m) => m.events.game_id))].filter((g) => gameConfig(g).matches);
  const oppIds = matchGames.length ? opponentIds(matches, p.id) : [];
  // one read of listed ratings, 250 ids a request (longer .in() lists break Node fetch)
  const ratingRows = oppIds.length ? await safe(async () => (await Promise.all(chunk(oppIds, 250).map(async (ids) =>
    (await supabase.from("player_ratings").select("game_id, player_id, rating").in("game_id", matchGames).in("player_id", ids)
      .gte("matches", MIN_MATCHES).lte("rd", MAX_RD)).data ?? []))).flat(), [] as any[], "opponent ratings") : [];
  const oppRating = new Map<string, number>(ratingRows.map((r: any) => [`${r.game_id}/${r.player_id}`, Number(r.rating)]));
  const meets = ratedMeets(matches.filter((m) => matchGames.includes(m.events.game_id)), p.id, oppRating);
  const heroCell = (game: string, h: { slug: string; name: string }) => (
    <Link href={`/${game}/archetypes/${h.slug}`} className="hero-chip">
      <HeroFace hero={{ name: h.name, slug: h.slug, image_url: storedFaceBySlug(game, h.slug, 24) }} size={24} /><span>{h.name}</span>
    </Link>
  );
  // no placing but matches (Callings and Showdowns publish Day 2 standings only): the event's last Swiss
  // round tells Day 1 from a full run. Only those events, one row each, and only when there are any.
  const unplaced = results.filter((r) => r.placement == null && !r.placement_label && rounds.has(r.events.slug)).map((r) => r.events.id);
  const lastSwiss = new Map<string, number>();
  if (unplaced.length) {
    const rows = await safe(async () => (await supabase.from("events").select("id, last:matches(round)").in("id", unplaced)
      .eq("last.stage", "swiss").is("last.deleted_at", null)
      .order("round", { referencedTable: "last", ascending: false }).limit(1, { referencedTable: "last" })).data ?? [], [] as any[], "last swiss rounds");
    for (const e of rows) if (e.last?.[0]?.round != null) lastSwiss.set(e.id, e.last[0].round);
  }
  const pctCell = (pct: number | null) => <td className="num">{pct != null ? `${pct}%` : ""}</td>;
  const majorWins = results.filter((r) => r.placement === 1 && gameConfig(r.events.game_id).major.tiers.includes(r.events.tier));
  // generated opener for notable players (3+ major top 8s or a major win), from rows already loaded
  const story = careerStory({
    name: p.name, slug: p.slug, today: new Date().toISOString().slice(0, 10),
    major: (g) => gameConfig(g).major.tiers,
    results: results.map((r) => ({ placement: r.placement, hero: r.archetypes, event: r.events })),
    rivals: rivalList,
  });
  const currentTeam = (teamRows ?? []).find((t: any) => !t.left_on)?.teams as { slug: string; name: string } | null | undefined;

  const ld = (
    <JsonLd data={{
      "@context": "https://schema.org", "@type": "ProfilePage", url: `${SITE}/players/${p.slug}`,
      mainEntity: {
        "@type": "Person", name: p.name, url: `${SITE}/players/${p.slug}`,
        ...(p.country ? { nationality: { "@type": "Country", name: countryName(p.country) } } : {}),
        image: p.photo_url ?? `${SITE}/players/${p.slug}/opengraph-image`,
        ...(aliases.length ? { alternateName: aliases } : {}),
        ...(wins ? { award: results.filter((r) => r.placement === 1).map((r) => `Winner, ${r.events.name}`) } : {}),
      },
    }} />
  );
  const ldCrumbs = <JsonLd data={crumbs([["Players", `/${results[0]?.events.game_id ?? "fab"}/players`], [p.name, `/players/${p.slug}`]])} />;
  return (
    <div className="grid">
      {ld}
      {ldCrumbs}
      <div>
        <PlayerHeader player={p} team={currentTeam ?? null} ratingGame={ratingGame} trend={trend}
          results={results} majorWins={majorWins} heroes={heroes.slice(0, 4)} heroLabel={`Top ${unitFor(unitGames, true).toLowerCase()}`}
          meta={<>
            {p.real_name && `${p.real_name} · `}
            {first ? `First result on record: ${fmtDate(first.events.start_date)}` : "No results on record yet"}
            <PlayerClaimBits playerId={p.id} slug={p.slug} claimedBy={p.claimed_by} />
          </>} />
        <ClaimPendingNote playerId={p.id} claimedBy={p.claimed_by} />
        {story && <CareerStory story={story} />}

        <div className="stats">
          <div className={wins ? "stat stat-gold" : "stat"}><span className="stat-num">{wins}</span><span className="label">Wins</span></div>
          <div className="stat"><span className="stat-num">{tops}</span><span className="label">Top 8s</span></div>
          <div className="stat"><span className="stat-num">{results.length}</span><span className="label">Results</span></div>
          {winnings > 0 && <div className="stat"><span className={money(winnings).length > 5 ? "stat-num stat-num-long" : "stat-num"}>{money(winnings)}</span><span className="label">Winnings</span></div>}
          {best && <div className="stat"><span className="stat-num">{placementLabel(best.placement, best.placement_label)}</span><span className="label">Best finish</span></div>}
        </div>

        {badges.length > 0 && (
          <ul className="badges" aria-label="Achievements">
            {badges.map((b) => <li key={b.id} className={`badge badge-${b.tone}`}>{b.label}{b.count && b.count > 1 ? <span className="badge-n">×{b.count}</span> : null}</li>)}
          </ul>
        )}
        {playedThisYear && <p className="meta"><Link href={`/players/${p.slug}/wrapped/${season}`}>{season} Wrapped</Link></p>}

        {p.body_md && <section className="panel"><ReactMarkdown>{p.body_md}</ReactMarkdown></section>}

        <DidYouKnow scope="player" id={p.id} />

        {seasons.length > 1 && (
          <>
            <h2>Seasons</h2>
            <div className="table-wrap"><table className="ps-table">
              <thead><tr><th>Year</th><th className="num">Events</th><th className="num">Top 8s</th><th className="num">Wins</th>{matches.length > 0 && <th className="num hide-sm">Matches</th>}<th className="num">Winnings</th>{ratingGame && <th className="num">Rating</th>}</tr></thead>
              <tbody>{seasons.map((y) => (
                <tr key={y.year}>
                  <td className="num ps-year">{y.year}</td>
                  <td className="num">{y.events}</td>
                  <td className="num">{y.tops}</td>
                  <td className="num">{y.wins}</td>
                  {matches.length > 0 && <td className="num meta hide-sm">{y.text}</td>}
                  <td className="num">{y.winnings > 0 ? money(y.winnings) : ""}</td>
                  {ratingGame && <td className="num">{y.rating ?? ""}</td>}
                </tr>
              ))}</tbody>
            </table></div>
          </>
        )}

        {formats.length > 1 && (
          <>
            <h2>Formats</h2>
            <div className="table-wrap"><table className="ps-table">
              <thead><tr><th>Format</th><th className="num">Events</th><th className="num">Top 8s</th><th className="num">Wins</th>{matches.length > 0 && <th className="num hide-sm">Matches</th>}{matches.length > 0 && <th className="num">Match win %</th>}</tr></thead>
              <tbody>{formats.map((f) => (
                <tr key={`${f.game}/${f.label}`}>
                  <td>{f.label}{new Set(formats.map((x) => x.game)).size > 1 && <span className="meta"> · {gameConfig(f.game).name}</span>}</td>
                  <td className="num">{f.events}</td>
                  <td className="num">{f.tops}</td>
                  <td className="num">{f.wins}</td>
                  {matches.length > 0 && <td className="num meta hide-sm">{f.text}</td>}
                  {matches.length > 0 && pctCell(f.pct)}
                </tr>
              ))}</tbody>
            </table></div>
          </>
        )}

        {matches.length > 0 && (
          <>
            <h2>Match record</h2>
            <p>
              <strong>{overall.text}</strong> in {matches.length} recorded tournament matches{overall.pct != null && <> ({overall.pct}% won, draws excluded)</>}.{" "}
              <span className="meta">From round-by-round coverage of major events.</span>
            </p>
            {rivalList.length > 0 && (
              <div className="table-wrap"><table>
                <thead><tr><th>Most played opponents</th><th>Record</th><th className="hide-sm">Last met</th><th></th></tr></thead>
                <tbody>{rivalList.map((r) => (
                  <tr key={r.id}>
                    <td><Link href={`/players/${r.slug}`}>{r.name}</Link></td>
                    <td className="nowrap">{r.w}-{r.l}{r.d ? `-${r.d}` : ""}</td>
                    <td className="meta nowrap hide-sm">{fmtDate(r.last)}</td>
                    <td className="nowrap"><Link href={`/players/${p.slug}/vs/${r.slug}`}>Head to head</Link></td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
            {(meets.wins.length > 0 || meets.losses.length > 0) && (
              <div className="ps-meets">
                {([["Best wins", meets.wins], ["Toughest losses", meets.losses]] as const).map(([title, list]) => list.length > 0 && (
                  <div className="table-wrap" key={title}><table>
                    <thead><tr><th>{title}</th><th className="num">Rating</th><th>Event</th></tr></thead>
                    <tbody>{list.map((x) => (
                      <tr key={x.oppId}>
                        <td><Flag code={x.opp.country} /> <Link href={`/players/${x.opp.slug}`}>{x.opp.name}</Link></td>
                        <td className="num">{Math.round(x.rating)}</td>
                        <td><Link href={`/${x.event.game_id}/events/${x.event.slug}`}>{x.event.name}</Link><br /><span className="meta nowrap">{fmtDate(x.event.start_date)}</span></td>
                      </tr>
                    ))}</tbody>
                  </table></div>
                ))}
              </div>
            )}
            <details className="panel">
              <summary>All matches ({matches.length})</summary>
              <div className="table-wrap"><table>
                <thead><tr><th>Date</th><th>Event</th><th className="hide-sm">Round</th><th>Opponent</th><th className="hide-sm">Their {unitFor(unitGames).toLowerCase()}</th><th></th></tr></thead>
                <tbody>{matches.map((m, i) => {
                  const s = mine[i];
                  return (
                    <tr key={m.id}>
                      <td className="meta nowrap">{fmtDate(m.events.start_date)}</td>
                      <td><Link href={`/${m.events.game_id}/events/${m.events.slug}`}>{m.events.name}</Link></td>
                      <td className="meta hide-sm">{m.stage === "top_cut" ? "Top cut" : `R${m.round}`}</td>
                      <td>{s.opp ? <Link href={`/players/${p.slug}/vs/${s.opp.slug}`}>{s.opp.name}</Link> : "-"}</td>
                      <td className="meta hide-sm">{s.oppHero?.name}</td>
                      <td><strong className={s.outcome === "W" ? "legal-legal" : s.outcome === "L" ? "legal-banned" : "meta"}>{s.outcome}</strong></td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
            </details>

            {vsHeroes.length > 0 && (() => {
              const unit = unitFor(matches.map((m) => m.events.game_id)).toLowerCase();
              const rows = (list: typeof vsHeroes) => list.map((h) => (
                <tr key={`${h.game}/${h.hero.slug}`}>
                  <td>{heroCell(h.game, h.hero)}</td>
                  <td className="num hide-sm">{h.n}</td>
                  <td className="num">{h.w}-{h.l}{h.d ? `-${h.d}` : ""}</td>
                  {pctCell(h.pct)}
                </tr>
              ));
              const head = <thead><tr><th>Opponent {unit}</th><th className="num hide-sm">Played</th><th className="num">Record</th><th className="num">Win %</th></tr></thead>;
              return (
                <>
                  <h2>Against each {unit}</h2>
                  <div className="table-wrap"><table className="ps-table">{head}<tbody>{rows(vsHeroes.slice(0, 12))}</tbody></table></div>
                  {vsHeroes.length > 12 && (
                    <details className="panel">
                      <summary>{vsHeroes.length - 12} more</summary>
                      <div className="table-wrap"><table className="ps-table">{head}<tbody>{rows(vsHeroes.slice(12))}</tbody></table></div>
                    </details>
                  )}
                </>
              );
            })()}
          </>
        )}

        <h2 id="results">Results</h2>
        <div className="table-wrap">
          <table className="res-table">
            <thead><tr><th className="hide-sm">Date</th><th>Event</th><th>Place</th><th>{unitFor(unitGames)}</th><th>Record</th><th>Deck</th></tr></thead>
            <tbody>
              {results.map((r) => {
                const rs = rounds.get(r.events.slug) ?? [];
                const fin = r.placement == null ? finishFromMatches(rs, lastSwiss.get(r.events.id)) : null;
                // no placing: the matches are the record (stored wins/losses for these rows can be off);
                // "Day 1" only where there is a Day 2 to miss
                const rec = fin ? fin.record : r.wins != null ? `${r.wins}-${r.losses ?? 0}${r.draws ? `-${r.draws}` : ""}` : "";
                const day1 = fin?.day1 && TWO_DAY.has(r.events.tier);
                return [
                <tr key={r.id} className={r.placement === 1 ? "row-win" : undefined}>
                  <td className="meta hide-sm">{fmtDate(r.events.start_date)}</td>
                  <td>
                    <Link href={`/${r.events.game_id}/events/${r.events.slug}`}>{r.events.name}</Link>
                    <br /><span className="meta">{r.events.tiers?.label ?? r.events.tier}{r.events.formats?.label ? ` · ${r.events.formats.label}` : ""}</span>
                  </td>
                  <td className="nowrap">{fin && !r.placement_label ? <span className="meta">{day1 ? "Day 1" : "-"}</span> : <strong>{placementLabel(r.placement, r.placement_label)}</strong>}</td>
                  <td>{r.archetypes && <Link href={`/${r.archetypes.game_id}/archetypes/${r.archetypes.slug}`}>{r.archetypes.name}</Link>}</td>
                  <td className="nowrap">{rs.length ? <details className="rd-toggle"><summary title="Rounds">{rec || "Rounds"}</summary></details> : rec}</td>
                  <td>{r.has_deck ? <Link href={`/${r.events.game_id}/decks/${r.id}`}>Decklist</Link> : r.decklist_url && <a href={r.decklist_url} target="_blank" rel="noopener nofollow">Official list</a>}</td>
                </tr>,
                rs.length > 0 && (
                  <tr key={`${r.id}-rounds`} className="res-rounds">
                    <td colSpan={6}>
                      <ol className="rounds">{rs.map((x) => (
                        <li key={x.id}>
                          <span className="rd-label"><span className="hide-sm">{x.label}</span><span className="show-sm">{x.short}</span></span>
                          <span className="rd-opp">{x.opp ? <><Flag code={x.opp.country} /> <Link href={`/players/${x.opp.slug}`}>{x.opp.name}</Link></> : "-"}</span>
                          <span className="rd-hero">{x.oppHero && heroCell(r.events.game_id, x.oppHero)}</span>
                          <b className={`rd-out rd-${x.outcome}`}>{x.outcome}</b>
                        </li>
                      ))}</ol>
                    </td>
                  </tr>
                ),
                ];
              })}
            </tbody>
          </table>
        </div>
        {!results.length && <p className="meta">No results yet.</p>}
      </div>
      <div>
        <PlayerInfobox playerId={p.id} born={p.born_on} status={p.status} teams={(teamRows ?? []) as any}
          name={p.name} realName={p.real_name} country={p.country} aliases={aliases}
          years={years} winnings={winnings} />
        <LinksPanel kind="player" id={p.id} />
      </div>
    </div>
  );
}
