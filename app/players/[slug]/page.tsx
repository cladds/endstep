import Link from "next/link";
import DidYouKnow from "@/components/DidYouKnow";
import { unitFor } from "@/lib/games";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import { supabasePublic } from "@/lib/supabase/public";
import { placementLabel } from "@/lib/types";
import { flag, countryName, money } from "@/lib/country";
import { cardImage } from "@/lib/cards";
import { prizeFor } from "@/lib/prize";
import { JsonLd, SITE, crumbs } from "@/lib/seo";
import LinksPanel from "@/components/LinksPanel";
import PlayerInfobox from "@/components/PlayerInfobox";
import PlayerClaimBits, { ClaimPendingNote } from "@/components/PlayerClaimBits";
import { badgesFor } from "@/lib/badges";
import { matchesFor, rivals, side, record } from "@/lib/h2h";
import { thisYear } from "@/lib/wrapped";
import { fmtDate } from "@/lib/format";

export const revalidate = 3600;
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { slug } = await params;
  const supabase = supabasePublic();
  const { data: s } = await supabase.from("player_stats").select("name, country, results, wins, top8s, winnings").eq("slug", slug).maybeSingle();
  if (!s) return { title: "Player" };
  const bits = [s.wins ? `${s.wins} ${s.wins === 1 ? "win" : "wins"}` : null, s.top8s ? `${s.top8s} top 8${s.top8s === 1 ? "" : "s"}` : null, Number(s.winnings) > 0 ? `${money(Number(s.winnings))} in winnings` : null].filter(Boolean);
  const description = `${s.name}${s.country ? ` (${countryName(s.country)})` : ""}: Flesh and Blood tournament results${bits.length ? `, ${bits.join(", ")}` : ""}. Heroes played, decklists and event history.`;
  return { title: s.name, description, alternates: { canonical: `/players/${slug}` }, openGraph: { title: s.name, description, type: "profile" } };
}

export default async function PlayerPage({ params }: { params: Params }) {
  const { slug } = await params;
  const supabase = supabasePublic();

  const { data: p } = await supabase.from("players").select("*").eq("slug", slug).is("deleted_at", null).maybeSingle();
  if (!p) notFound();

  const { data: rows } = await supabase
    .from("results")
    .select("id, placement, placement_label, wins, losses, draws, prize_usd, decklist_url, has_deck:deck->0, archetypes(id, slug, name, game_id, cards(printings)), events!inner(slug, name, start_date, tier, game_id, deleted_at, prize_payouts, tiers(label), formats(label))")
    .eq("player_id", p.id)
    .is("deleted_at", null)
    .is("events.deleted_at", null);
  const results: any[] = (rows ?? []).sort((a: any, b: any) => (b.events.start_date ?? "").localeCompare(a.events.start_date ?? ""));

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
  const ldCrumbs = <JsonLd data={crumbs([["Players", "/players"], [p.name, `/players/${p.slug}`]])} />;
  return (
    <div className="grid">
      {ld}
      {ldCrumbs}
      <div>
        <p className="kicker">{flag(p.country)} {countryName(p.country) || "Player"}</p>
        <h1>{p.name}{p.claimed_by && <span className="verified" title="Verified: this player has claimed their profile" aria-label="Verified">✓</span>}</h1>
        <p className="meta">
          {p.real_name && `${p.real_name} · `}
          {first ? `First result on record: ${fmtDate(first.events.start_date)}` : "No results on record yet"}
          <PlayerClaimBits playerId={p.id} slug={p.slug} claimedBy={p.claimed_by} />
        </p>
        <ClaimPendingNote playerId={p.id} claimedBy={p.claimed_by} />

        <div className="stats">
          <div className={wins ? "stat stat-gold" : "stat"}><span className="stat-num">{wins}</span><span className="label">Wins</span></div>
          <div className="stat"><span className="stat-num">{tops}</span><span className="label">Top 8s</span></div>
          <div className="stat"><span className="stat-num">{results.length}</span><span className="label">Results</span></div>
          {winnings > 0 && <div className="stat"><span className="stat-num">{money(winnings)}</span><span className="label">Winnings</span></div>}
          {best && <div className="stat"><span className="stat-num">{placementLabel(best.placement, best.placement_label)}</span><span className="label">Best finish</span></div>}
        </div>

        {badges.length > 0 && (
          <ul className="badges" aria-label="Achievements">
            {badges.map((b) => <li key={b.id} className={`badge badge-${b.tone}`}>{b.label}{b.count && b.count > 1 ? <span className="badge-n">×{b.count}</span> : null}</li>)}
          </ul>
        )}
        {playedThisYear && <p className="meta">Their {season} in one page: <Link href={`/players/${p.slug}/wrapped/${season}`}>{season} Wrapped</Link></p>}

        {p.body_md && <section className="panel"><ReactMarkdown>{p.body_md}</ReactMarkdown></section>}

        <DidYouKnow scope="player" id={p.id} />

        {heroes.length > 0 && (
          <>
            <h2>{unitFor(unitGames, true)} played</h2>
            <div className="hero-gallery">
              {heroes.slice(0, 6).map(({ hero, n, wins, tops }) => {
                const img = cardImage(hero.cards?.printings);
                return (
                  <Link key={hero.id} href={`/${hero.game_id}/archetypes/${hero.slug}`} className="hero-card">
                    {img && <img src={img} alt="" loading="lazy" />}
                    <span>{hero.name}</span>
                    <span className="meta">{n} {n === 1 ? "result" : "results"}{tops ? ` · ${tops} top 8` : ""}{wins ? ` · ${wins} ${wins === 1 ? "win" : "wins"}` : ""}</span>
                  </Link>
                );
              })}
            </div>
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
                <thead><tr><th>Most played opponents</th><th>Record</th><th>Last met</th><th></th></tr></thead>
                <tbody>{rivalList.map((r) => (
                  <tr key={r.id}>
                    <td><Link href={`/players/${r.slug}`}>{r.name}</Link></td>
                    <td>{r.w}-{r.l}{r.d ? `-${r.d}` : ""}</td>
                    <td className="meta">{fmtDate(r.last)}</td>
                    <td><Link href={`/players/${p.slug}/vs/${r.slug}`}>Head to head</Link></td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
            <details className="panel">
              <summary>Every match ({matches.length})</summary>
              <div className="table-wrap"><table>
                <thead><tr><th>Date</th><th>Event</th><th>Round</th><th>Opponent</th><th>Their {unitFor(unitGames).toLowerCase()}</th><th></th></tr></thead>
                <tbody>{matches.map((m, i) => {
                  const s = mine[i];
                  return (
                    <tr key={m.id}>
                      <td className="meta">{fmtDate(m.events.start_date)}</td>
                      <td><Link href={`/${m.events.game_id}/events/${m.events.slug}`}>{m.events.name}</Link></td>
                      <td className="meta">{m.stage === "top_cut" ? "Top cut" : `R${m.round}`}</td>
                      <td>{s.opp ? <Link href={`/players/${p.slug}/vs/${s.opp.slug}`}>{s.opp.name}</Link> : "-"}</td>
                      <td className="meta">{s.oppHero?.name}</td>
                      <td><strong className={s.outcome === "W" ? "legal-legal" : s.outcome === "L" ? "legal-banned" : "meta"}>{s.outcome}</strong></td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
            </details>
          </>
        )}

        <h2>Results</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th className="hide-sm">Date</th><th>Event</th><th>Place</th><th>{unitFor(unitGames)}</th><th>Record</th><th>Deck</th></tr></thead>
            <tbody>
              {results.map((r) => (
                <tr key={r.id} className={r.placement === 1 ? "row-win" : undefined}>
                  <td className="meta hide-sm">{fmtDate(r.events.start_date)}</td>
                  <td>
                    <Link href={`/${r.events.game_id}/events/${r.events.slug}`}>{r.events.name}</Link>
                    <br /><span className="meta">{r.events.tiers?.label ?? r.events.tier}{r.events.formats?.label ? ` · ${r.events.formats.label}` : ""}</span>
                  </td>
                  <td><strong>{placementLabel(r.placement, r.placement_label)}</strong></td>
                  <td>{r.archetypes && <Link href={`/${r.archetypes.game_id}/archetypes/${r.archetypes.slug}`}>{r.archetypes.name}</Link>}</td>
                  <td>{r.wins != null ? `${r.wins}-${r.losses ?? 0}${r.draws ? `-${r.draws}` : ""}` : ""}</td>
                  <td>{r.has_deck ? <Link href={`/${r.events.game_id}/decks/${r.id}`}>Decklist</Link> : r.decklist_url && <a href={r.decklist_url} target="_blank" rel="noopener nofollow">Official list</a>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!results.length && <p className="meta">No results yet.</p>}
      </div>
      <div>
        <PlayerInfobox playerId={p.id} photo={p.photo_url} born={p.born_on} status={p.status} teams={(teamRows ?? []) as any}
          name={p.name} realName={p.real_name} country={p.country} aliases={aliases}
          years={years} winnings={winnings} signature={heroes.slice(0, 3).map((h) => h.hero)} />
        <LinksPanel kind="player" id={p.id} />
      </div>
    </div>
  );
}
