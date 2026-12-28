import Link from "@/components/Link";
import DidYouKnow from "@/components/DidYouKnow";
import HeroFace from "@/components/HeroFace";
import MetaTabs, { type MetaGroup } from "@/components/MetaTabs";
import { supabasePublic } from "@/lib/supabase/public";
import { cardImage } from "@/lib/cards";
import { GAMES, gameConfig, cap } from "@/lib/games";
import { fmtDate, fmtDay, fmtNum } from "@/lib/format";
import { archetypeShare, latestWinners, safe, type GameStats } from "@/lib/summary";
import { seasonYears } from "@/lib/season-data";
import { must } from "@/lib/must";

// Premier tiers per game: these feed "latest champion" on the game hub and homepage.
export const PREMIER: Record<string, string[]> = Object.fromEntries(Object.entries(GAMES).map(([id, c]) => [id, c.major.tiers]));

// A game's landing page: latest champion, next events, meta, recent events. Used at /<game>.
export default async function GameHub({ game: GAME, name, label, summary }: { game: string; name: string; label: string; summary: GameStats | null }) {
  const plural = gameConfig(GAME).units;
  const supabase = supabasePublic();
  const since = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  // numbers come precomputed (summary, from game_stats) and the meta from archetype_daily; each part
  // fails on its own rather than failing the page
  const today = new Date().toISOString().slice(0, 10);
  const [events, champs, share, formatRows, windowEvents] = await Promise.all([
    must(supabase.from("events")
      .select("slug, name, tier, format, start_date, city, country, tiers(label), formats(label)")
      .eq("game_id", GAME).is("deleted_at", null).lte("start_date", new Date().toISOString().slice(0, 10))
      .order("start_date", { ascending: false, nullsFirst: false }).limit(8), "hub events"),
    safe(() => latestWinners(supabase, [GAME], PREMIER[GAME] ?? ["world_championship"], { limit: 4, art: true }), [], "hub champions"),
    safe(() => archetypeShare(supabase, GAME, { since }), [], "hub meta"),
    supabase.from("formats").select("id, label").eq("game_id", GAME),
    // events per format in the same 90 days, for the format table (indexed on game and date)
    supabase.from("events").select("format").eq("game_id", GAME).is("deleted_at", null).gte("start_date", since).lte("start_date", today).limit(2000),
  ]);
  // latest season with majors, for the season hub link
  const season = (await safe(() => seasonYears(GAME), [] as number[], "season years"))[0];
  const shareIds = [...new Set(share.filter((r) => r.archetype_id && r.top8s > 0).map((r) => r.archetype_id!))];
  const { data: shareHeroes } = shareIds.length ? await supabase.from("archetypes").select("id, slug, name, cards(printings)").in("id", shareIds) : { data: [] };
  const heroById = new Map((shareHeroes ?? []).map((h) => [h.id, h]));
  const formatLabel = new Map((formatRows.data ?? []).map((f) => [f.id, f.label]));

  const { data: nextUp } = await supabase.from("events").select("slug, name, start_date, venue, info_url")
    .eq("game_id", GAME).is("deleted_at", null).gt("start_date", new Date().toISOString().slice(0, 10)).order("start_date").limit(4);

  // gallery: Classic Constructed legal heroes, rotating daily
  const { data: ccHeroes } = GAME !== "fab" ? { data: [] } : await supabase
    .from("archetype_legality")
    .select("archetypes!inner(slug, name, deleted_at, cards(printings))")
    .eq("game_id", GAME).eq("format_id", "cc").eq("status", "legal")
    .is("archetypes.deleted_at", null);
  const pool = ((ccHeroes ?? []) as any[]).map((r) => r.archetypes).sort((a, b) => a.slug.localeCompare(b.slug));
  const day = Math.floor(Date.now() / 864e5);
  const gallery = Array.from({ length: Math.min(6, pool.length) }, (_, i) => pool[(day * 7 + i * 5) % pool.length])
    .filter((h, i, arr) => arr.indexOf(h) === i);

  // hero share of top 8s, last 90 days, per format (formats don't share a meta)
  const SHORT: Record<string, string> = { cc: "CC", silver_age: "Silver Age", blitz: "Blitz", ll: "LL", commoner: "Commoner", upf: "UPF", draft: "Draft", sealed: "Sealed" };
  const byFormat = new Map<string, { label: string; heroes: Map<string, { slug: string; name: string; top8: number; wins: number }>; n: number }>();
  for (const r of share) {
    const f = r.format, hero = r.archetype_id ? heroById.get(r.archetype_id) : null;
    if (!hero || !f || !r.top8s) continue;
    const g = byFormat.get(f) ?? { label: formatLabel.get(f) ?? f, heroes: new Map(), n: 0 };
    const h = g.heroes.get(hero.slug) ?? { slug: hero.slug, name: hero.name, top8: 0, wins: 0 };
    h.top8 += r.top8s; g.n += r.top8s; h.wins += r.wins;
    g.heroes.set(h.slug, h); byFormat.set(f, g);
  }
  const metaGroups: MetaGroup[] = [...byFormat.entries()]
    .filter(([, g]) => g.n >= 8)
    .sort((a, b) => b[1].n - a[1].n)
    .map(([id, g]) => ({ id, label: g.label, short: SHORT[id] ?? g.label,
      heroes: [...g.heroes.values()].sort((a, b) => b.top8 - a.top8 || b.wins - a.wins).slice(0, 8) }));
  // format table: results, events, top archetype by share of top 8s, archetypes seen, 90 days
  const eventsBy = new Map<string, number>();
  for (const e of windowEvents.data ?? []) if (e.format) eventsBy.set(e.format, (eventsBy.get(e.format) ?? 0) + 1);
  const fmtTable = [...new Set(share.map((r) => r.format))].filter((f) => f && f !== "other").map((f) => {
    const rs = share.filter((r) => r.format === f && r.archetype_id);
    const top8s = rs.reduce((n, r) => n + r.top8s, 0);
    const lead = [...rs].sort((a, b) => b.top8s - a.top8s || b.wins - a.wins)[0];
    return {
      id: f, label: formatLabel.get(f) ?? f, events: eventsBy.get(f) ?? 0,
      results: share.filter((r) => r.format === f).reduce((n, r) => n + r.results, 0),
      seen: new Set(rs.filter((r) => r.results > 0).map((r) => r.archetype_id)).size,
      lead: lead && lead.top8s ? { hero: heroById.get(lead.archetype_id!), pct: (100 * lead.top8s) / top8s } : null,
    };
  }).filter((f) => f.results > 0).sort((a, b) => b.results - a.results);
  const champions = champs as any[];
  const [latest, ...earlier] = champions;

  const stats = [
    ["Events", summary?.events],
    ["Results", summary?.results],
    // games whose lists live elsewhere (Pokémon links to Limitless) have none stored: show players instead of a 0
    summary?.decklists ? ["Decklists", summary.decklists] : ["Players", (summary as any)?.players],
    [cap(gameConfig(GAME).units), summary?.archetypes],
  ] as const;

  return (
    <>
      <section className="home-hero">
        <h1>{name}</h1>
        <form action="/search" className="home-search">
          <input name="q" placeholder={`Player, ${gameConfig(GAME).unit} or event`} aria-label="Search" />
          <button type="submit">Search</button>
        </form>
      </section>

      <div className="stats home-stats">
        {stats.map(([label, n]) => (
          <div key={label} className="stat">
            <span className="stat-num">{(n ?? 0).toLocaleString("en-GB")}</span>
            <span className="label">{label}</span>
          </div>
        ))}
      </div>

      <div className="home-grid">
        <div>
          {latest ? (
            <Link href={`/${GAME}/events/${latest.events.slug}`} className="champion-card">
              {cardImage(latest.archetypes?.cards?.printings) && (
                <img className="champion-art" src={cardImage(latest.archetypes.cards.printings)!} alt={latest.archetypes.name} />
              )}
              <span className="label">Latest champion · {latest.events.tiers?.label ?? "Event"}</span>
              <span className="champion-name">{latest.players?.name ?? "Unknown"}</span>
              <span className="champion-hero">{latest.archetypes?.name ?? `${label} unknown`}</span>
              <span className="meta">{latest.events.name} · {fmtDate(latest.events.start_date)}</span>
            </Link>
          ) : (
            <section className="champion-card empty">
              <span className="label">Latest champion</span>
              <span className="champion-name">No winners yet</span>
              <span className="meta">The latest major winner shows here once results are in.</span>
            </section>
          )}

          {earlier.length > 0 && (
            <div className="mini-champs">
              {earlier.map((c, i) => (
                <Link key={i} href={`/${GAME}/events/${c.events.slug}`} className="panel">
                  <span className="place champion">1st</span>{" "}
                  <strong>{c.players?.name}</strong> <span className="meta">{c.archetypes?.name}</span>
                  <br /><span className="meta">{c.events.name}</span>
                </Link>
              ))}
            </div>
          )}

          {fmtTable.length > 0 && (
            <>
              <h2>Formats · 90 days</h2>
              <div className="table-wrap">
                <table className="fmt-table">
                  <thead><tr><th>Format</th><th className="num">Events</th><th className="num hide-sm">Results</th><th>Top {gameConfig(GAME).unit}</th><th className="num hide-sm">{cap(plural)} seen</th><th></th></tr></thead>
                  <tbody>
                    {fmtTable.map((f) => (
                      <tr key={f.id}>
                        <td><Link href={`/${GAME}/meta?format=${f.id}`}>{f.label}</Link></td>
                        <td className="num">{fmtNum(f.events)}</td>
                        <td className="num hide-sm">{fmtNum(f.results)}</td>
                        <td>{f.lead?.hero ? <><Link href={`/${GAME}/archetypes/${f.lead.hero.slug}`} className="hero-chip"><HeroFace hero={f.lead.hero as any} size={24} /><span>{f.lead.hero.name}</span></Link><br /><span className="meta">{f.lead.pct.toFixed(1)}% of top 8s</span></> : <span className="meta">-</span>}</td>
                        <td className="num hide-sm">{fmtNum(f.seen)}</td>
                        <td><Link href={`/${GAME}/decks?format=${f.id}`} className="dr-view">Decklists</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {gallery.length > 0 && (
            <>
              <h2>Classic Constructed heroes</h2>
              <div className="hero-gallery">
                {gallery.map((h) => (
                  <Link key={h.slug} href={`/${GAME}/archetypes/${h.slug}`} className="hero-card">
                    {cardImage(h.cards?.printings) && <img src={cardImage(h.cards.printings)!} alt="" loading="lazy" />}
                    <span>{h.name}</span>
                  </Link>
                ))}
              </div>
              <p><Link href={`/${GAME}/archetypes`}>All {summary?.archetypes ?? 0} heroes &rarr;</Link></p>
            </>
          )}

          <h2>Latest events</h2>
          {events.data?.length ? (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Date</th><th>Event</th><th>Tier</th><th>Location</th></tr></thead>
                <tbody>
                  {(events.data as any[]).map((e) => (
                    <tr key={e.slug}>
                      <td>{fmtDate(e.start_date) || "-"}</td>
                      <td><Link href={`/${GAME}/events/${e.slug}`}>{e.name}</Link></td>
                      <td><span className="tag tier">{e.tiers?.label ?? e.tier}</span></td>
                      <td>{[e.city, e.country].filter(Boolean).join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="meta">No events yet. <Link href="/edit/event/new">Add the first one.</Link></p>
          )}
          <p><Link href={`/${GAME}/events`}>All events &rarr;</Link>{season && <> · <Link href={`/${GAME}/${season}`}>{season} season &rarr;</Link></>}</p>
        </div>

        <aside>
          <DidYouKnow scope="game" id={GAME} game={GAME} count={2} />
          {nextUp && nextUp.length > 0 && (
            <section className="panel">
              <h3>Next up</h3>
              <ul className="next-up">
                {nextUp.map((e) => (
                  <li key={e.slug}>
                    <span className="date">{fmtDay(e.start_date)}</span>
                    <span><Link href={`/${GAME}/events/${e.slug}`}>{e.name}</Link>{e.venue && <span className="meta"> · {e.venue}</span>}</span>
                  </li>
                ))}
              </ul>
              <p><Link href={`/${GAME}/events`}>Full calendar &rarr;</Link></p>
            </section>
          )}
          <section className="panel">
            <h3>{label} meta · 90 days</h3>
            {metaGroups.length ? (
              <MetaTabs game={GAME} groups={metaGroups} />
            ) : (
              <p className="meta">No top 8s from the last 90 days yet. <Link href={`/${GAME}/archetypes`}>All {summary?.archetypes ?? 0} {plural}</Link>.</p>
            )}
          </section>

          <section className="panel">
            <h3>Missing a result?</h3>
            <p>Sign in with Discord to add or fix it. Link to where it was published. A moderator checks your first few edits.</p>
            <Link href="/login" className="btn">Sign in</Link>
          </section>
        </aside>
      </div>
    </>
  );
}

