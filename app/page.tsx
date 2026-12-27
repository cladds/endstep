import Link from "next/link";
import { unstable_cache } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import { cardImage } from "@/lib/cards";
import Flag from "@/components/Flag";
import { PREMIER } from "@/components/GameHub";
import { fmtDate, fmtDay } from "@/lib/format";
import { archetypeShare, gameStats, gamesList, latestWinners, safe, type ShareRow } from "@/lib/summary";
import { gameConfig } from "@/lib/games";
import HeroFace from "@/components/HeroFace";

export const revalidate = 3600; // 1 hour

export const metadata = {
  title: { absolute: "Endstep: TCG tournament results, decklists and player records" },
  description: "Tournament results for Flesh and Blood and Pokémon TCG: standings, top 8 decklists, meta, prize money and player records, each linked to its source.",
  alternates: { canonical: "/" },
};

const n = (x: number | null | undefined) => (x ?? 0).toLocaleString("en-GB");
const DAY = 864e5;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

// One game's tile: counts (game_stats), latest premier winner with art, and the top three archetypes of
// its busiest format over 90 days (archetype_share). Cached per game and day; each part fails on its own.
const tileData = unstable_cache(async (game: string, today: string) => {
  const db = supabasePublic();
  const since = iso(Date.parse(today) - 90 * DAY);
  const [stats, champ, share] = await Promise.all([
    safe(() => gameStats(db, game), null, "game stats"),
    safe(() => latestWinners(db, [game], PREMIER[game] ?? ["world_championship"], { until: today, limit: 1, art: true }), [], "home champion"),
    safe(() => archetypeShare(db, game, { since }), [] as ShareRow[], "home meta"),
  ]);
  const t8 = new Map<string, number>();
  for (const r of share) if (r.archetype_id && r.top8s) t8.set(r.format, (t8.get(r.format) ?? 0) + r.top8s);
  const format = [...t8.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const rows = share.filter((r) => r.format === format && r.archetype_id && r.top8s).sort((a, b) => b.top8s - a.top8s || b.wins - a.wins).slice(0, 3);
  const [{ data: heroes }, { data: f }] = await Promise.all([
    rows.length ? db.from("archetypes").select("id, slug, name, cards(printings)").in("id", rows.map((r) => r.archetype_id!)) : Promise.resolve({ data: [] as any[] }),
    format ? db.from("formats").select("label").eq("game_id", game).eq("id", format).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const name = new Map(((heroes ?? []) as any[]).map((h) => [h.id, h.name as string]));
  const img = new Map(((heroes ?? []) as any[]).map((h) => [h.id, cardImage(h.cards?.printings)]));
  const total = format ? t8.get(format)! : 0;
  return {
    events: stats?.events ?? 0, results: stats?.results ?? 0, champ: (champ[0] ?? null) as any,
    format: f?.label ?? format ?? null,
    top: rows.filter((r) => name.has(r.archetype_id!)).map((r) => ({ name: name.get(r.archetype_id!)!, img: img.get(r.archetype_id!) ?? null, pct: (100 * r.top8s) / total })),
  };
}, ["home-tile"], { revalidate: 1800 });


// Cross-game front page. Each game has its own hub at /<game>.
export default async function Home() {
  const supabase = supabasePublic();
  const today = new Date().toISOString().slice(0, 10);
  const list = await safe(gamesList, [], "games list");
  const withData = new Set<string>();

  const perGame = await Promise.all(list.map(async (g) => {
    // hidden games (still being checked) aren't listed here, though their pages work by URL
    if (!g.is_active) return { ...g, events: 0, results: 0, champ: null, format: null, top: [] as { name: string; img: string | null; pct: number }[] };
    const t = await safe(() => tileData(g.id, today), { events: 0, results: 0, champ: null, format: null, top: [] }, "home tile");
    if (t.events > 0) withData.add(g.id);
    return { ...g, ...t };
  }));

  const live = list.filter((g) => withData.has(g.id)).map((g) => g.id);
  const [winners, { data: upcoming }, { data: videos }] = await Promise.all([
    safe(() => latestWinners(supabase, live, [...new Set(Object.values(PREMIER).flat())], { until: today, limit: 10, art: true }), [], "home winners"),
    supabase.from("events").select("slug, name, start_date, game_id, country, info_url")
      .in("game_id", live).is("deleted_at", null).gt("start_date", today).order("start_date").limit(8),
    supabase.from("videos").select("id, title, thumbnail_url, game_id, published_at").eq("kind", "coverage").is("deleted_at", null)
      .order("published_at", { ascending: false }).limit(4),
  ]);
  const name = new Map(list.map((g) => [g.id, g.id === "ptcg" ? "Pokémon" : g.name]));

  return (
    <>
      <section className="home-top">
        <div className="home-top-main">
          <h1>Trading card game results</h1>
          <form action="/search" className="home-search">
            <input name="q" placeholder="Player, event, hero or deck" aria-label="Search" />
            <button type="submit">Search</button>
          </form>
        </div>
      </section>


      <div className="home-grid">
        <div>
          <ul className="game-tiles">
            {/* games not launched yet aren't linked from here: their pages work by URL as a hidden preview */}
            {perGame.filter((g) => g.is_active).map((g) => (
              <li key={g.id}>
                <Link href={`/${g.id}`} className={g.events ? "game-tile" : "game-tile soon"}>
                  <span className="game-name">{g.name}</span>
                  {g.events ? (
                    <>
                      <span className="meta">{n(g.events)} events · {n(g.results)} results</span>
                      {g.champ && (
                        <span className={cardImage(g.champ.archetypes?.cards?.printings) ? "gt-champ" : "gt-champ no-art"}>
                          {cardImage(g.champ.archetypes?.cards?.printings) ? <img src={cardImage(g.champ.archetypes.cards.printings)!} alt="" loading="lazy" /> : null}
                          <span>
                            <span className="gt-k">Latest winner</span>
                            <strong>{g.champ.players?.name ?? "Unknown"}</strong>
                            {g.champ.archetypes && <span className="gt-hero">{g.champ.archetypes.name}</span>}
                            <span className="gt-event">{g.champ.events.name}</span>
                          </span>
                        </span>
                      )}
                      {g.top.length > 0 && (
                        <span className="gt-top">
                          <span className="gt-k">Top {gameConfig(g.id).units} · {g.format} · 90 days</span>
                          <ol>
                            {g.top.map((h, i) => <li key={h.name}><span className="gt-rank">{i + 1}</span><span className="gt-name"><HeroFace hero={{ name: h.name, image_url: h.img }} size={20} />{h.name}</span><b>{h.pct.toFixed(0)}%</b></li>)}
                          </ol>
                        </span>
                      )}
                    </>
                  ) : <span className="meta">Coming soon</span>}
                </Link>
              </li>
            ))}
          </ul>

          <h2>Recent winners</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th className="hide-sm">Date</th><th>Event</th><th>Winner</th><th>Playing</th></tr></thead>
              <tbody>
                {(winners ?? []).map((w: any, i) => (
                  <tr key={i}>
                    <td className="meta hide-sm" style={{ whiteSpace: "nowrap" }}>{fmtDate(w.events.start_date)}</td>
                    <td><span className="tag game">{name.get(w.events.game_id)}</span> <Link href={`/${w.events.game_id}/events/${w.events.slug}`}>{w.events.name}</Link></td>
                    <td><Flag code={w.players?.country} /> {w.players ? <Link href={`/players/${w.players.slug}`}>{w.players.name}</Link> : "Unknown"}</td>
                    <td>{w.archetypes ? <span className="with-face"><HeroFace hero={w.archetypes} size={24} /><Link href={`/${w.events.game_id}/archetypes/${w.archetypes.slug}`}>{w.archetypes.name}</Link></span> : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {videos && videos.length > 0 && (
            <>
              <h2>Latest coverage</h2>
              <div className="video-grid">
                {videos.map((v) => (
                  <Link key={v.id} href={`/${v.game_id}/watch?v=${v.id}`} className="video-card">
                    {v.thumbnail_url && <img src={v.thumbnail_url} alt="" loading="lazy" />}
                    <span>{v.title}</span>
                  </Link>
                ))}
              </div>
            </>
          )}
        </div>

        <aside>
          {upcoming && upcoming.length > 0 && (
            <section className="panel">
              <h3>Coming up</h3>
              <ul className="next-up">
                {upcoming.map((e) => (
                  <li key={`${e.game_id}-${e.slug}`}>
                    <span className="date">{fmtDay(e.start_date)}</span>
                    <span><Link href={`/${e.game_id}/events/${e.slug}`}>{e.name}</Link> <span className="meta">{name.get(e.game_id)}</span></span>
                  </li>
                ))}
              </ul>
            </section>
          )}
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
