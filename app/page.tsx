import Link from "next/link";
import { supabasePublic } from "@/lib/supabase/public";
import { cardImage } from "@/lib/cards";
import { flag } from "@/lib/country";
import { PREMIER } from "@/components/GameHub";

export const revalidate = 600;

export const metadata = {
  title: { absolute: "Endstep: TCG tournament results, decklists and player records" },
  description: "Tournament results for Flesh and Blood and Pokémon TCG: standings, top 8 decklists, meta, prize money and player records, each linked to its source.",
  alternates: { canonical: "/" },
};

const n = (x: number | null | undefined) => (x ?? 0).toLocaleString("en-GB");

// Cross-game front page. Each game has its own hub at /<game>.
export default async function Home() {
  const supabase = supabasePublic();
  const today = new Date().toISOString().slice(0, 10);
  const { data: games } = await supabase.from("games").select("id, name, archetype_label, is_active").order("is_active", { ascending: false }).order("name");
  const list = games ?? [];
  const withData = new Set<string>();

  const perGame = await Promise.all(list.map(async (g) => {
    const [ev, res, champ] = await Promise.all([
      supabase.from("events").select("*", { count: "exact", head: true }).eq("game_id", g.id).is("deleted_at", null),
      supabase.from("results").select("id, events!inner(game_id)", { count: "exact", head: true }).eq("events.game_id", g.id).is("deleted_at", null),
      supabase.from("results")
        .select("players(slug, name, country), archetypes(slug, name, cards(printings)), events!inner(slug, name, start_date, game_id, tier, deleted_at)")
        .eq("placement", 1).eq("events.game_id", g.id).is("deleted_at", null).is("events.deleted_at", null)
        .in("events.tier", PREMIER[g.id] ?? ["world_championship"]).lte("events.start_date", today)
        .order("events(start_date)", { ascending: false }).limit(1).maybeSingle(),
    ]);
    // hidden games (still being checked) show as coming soon here, though their pages work by URL
    if (!g.is_active) return { ...g, events: 0, results: 0, champ: null };
    if ((ev.count ?? 0) > 0) withData.add(g.id);
    return { ...g, events: ev.count ?? 0, results: res.count ?? 0, champ: champ.data as any };
  }));

  const live = list.filter((g) => withData.has(g.id)).map((g) => g.id);
  const [{ data: winners }, { data: upcoming }, { data: videos }] = await Promise.all([
    supabase.from("results")
      .select("players(slug, name, country), archetypes(slug, name), events!inner(slug, name, start_date, game_id, tier, player_count, deleted_at)")
      .eq("placement", 1).in("events.game_id", live).is("deleted_at", null).is("events.deleted_at", null)
      .in("events.tier", [...new Set(Object.values(PREMIER).flat())]).lte("events.start_date", today)
      .order("events(start_date)", { ascending: false }).limit(10),
    supabase.from("events").select("slug, name, start_date, game_id, country, info_url")
      .in("game_id", live).is("deleted_at", null).gt("start_date", today).order("start_date").limit(8),
    supabase.from("videos").select("id, title, thumbnail_url, game_id, published_at").eq("kind", "coverage").is("deleted_at", null)
      .order("published_at", { ascending: false }).limit(4),
  ]);
  const name = new Map(list.map((g) => [g.id, g.id === "ptcg" ? "Pokémon" : g.name]));
  const totalEvents = perGame.reduce((a, g) => a + g.events, 0);

  return (
    <>
      <section className="home-hero">
        <h1>Trading card game results</h1>
        <p>Standings, decklists, prize money and player records from {n(totalEvents)} events. Every result links to where it was published.</p>
        <form action="/search" className="home-search">
          <input name="q" placeholder="Search players, events, heroes and decks" aria-label="Search" />
          <button type="submit">Search</button>
        </form>
      </section>

      <ul className="game-tiles">
        {perGame.map((g) => (
          <li key={g.id}>
            <Link href={`/${g.id}`} className={g.events ? "game-tile" : "game-tile soon"}>
              <span className="game-name">{g.name}</span>
              {g.events ? (
                <>
                  <span className="meta">{n(g.events)} events · {n(g.results)} results</span>
                  {g.champ && (
                    <span className="game-champ">
                      {`Latest winner: `}<strong>{g.champ.players?.name}</strong>{`${g.champ.archetypes ? ` with ${g.champ.archetypes.name}` : ""}, ${g.champ.events.name}`}
                    </span>
                  )}
                </>
              ) : <span className="meta">Coming soon</span>}
            </Link>
          </li>
        ))}
      </ul>

      <div className="home-grid">
        <div>
          <h2>Recent winners</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th className="hide-sm">Date</th><th>Event</th><th>Winner</th><th>Playing</th></tr></thead>
              <tbody>
                {(winners ?? []).map((w: any, i) => (
                  <tr key={i}>
                    <td className="meta hide-sm" style={{ whiteSpace: "nowrap" }}>{w.events.start_date}</td>
                    <td><span className="tag game">{name.get(w.events.game_id)}</span> <Link href={`/${w.events.game_id}/events/${w.events.slug}`}>{w.events.name}</Link></td>
                    <td>{flag(w.players?.country)} {w.players ? <Link href={`/players/${w.players.slug}`}>{w.players.name}</Link> : "Unknown"}</td>
                    <td>{w.archetypes ? <Link href={`/${w.events.game_id}/archetypes/${w.archetypes.slug}`}>{w.archetypes.name}</Link> : ""}</td>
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
                    <span className="date">{new Date(e.start_date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
                    <span><Link href={`/${e.game_id}/events/${e.slug}`}>{e.name}</Link> <span className="meta">{name.get(e.game_id)}</span></span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="panel">
            <h3>Missing a result?</h3>
            <p>Sign in with Discord to add or fix one. Include a link to where it was published. Your first few edits are checked by a moderator.</p>
            <Link href="/login" className="btn">Sign in</Link>
          </section>
        </aside>
      </div>
    </>
  );
}
