import Link from "next/link";
import MetaTabs, { type MetaGroup } from "@/components/MetaTabs";
import { supabaseServer } from "@/lib/supabase/server";
import { cardImage } from "@/lib/cards";

// Premier tiers per game: these feed "latest champion" on the game hub.
export const PREMIER: Record<string, string[]> = {
  fab: ["world_championship", "pro_tour", "nationals", "calling", "battle_hardened", "showdown"],
  ptcg: ["world_championship", "international", "national", "regional"],
};
const INTRO: Record<string, string> = {
  fab: "Results from Callings, Battle Hardened, Pro Tours, Nationals and Worlds: who placed, which hero they played, and their decklists.",
  ptcg: "Results from Regionals, Internationals and Worlds: who placed, which deck they played, and their decklists.",
};

// A game's landing page: latest champion, next events, meta, recent events. Used at /<game>.
export default async function GameHub({ game: GAME, name, label }: { game: string; name: string; label: string }) {
  const plural = label === "Hero" ? "heroes" : `${label.toLowerCase()}s`;
  const supabase = await supabaseServer();
  const since = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  const count = (table: string) =>
    supabase.from(table).select("*", { count: "exact", head: true }).is("deleted_at", null).eq("game_id", GAME);
  const countResults = (decks = false) => {
    let q = supabase.from("results").select("id, events!inner(game_id)", { count: "exact", head: true }).is("deleted_at", null).eq("events.game_id", GAME);
    if (decks) q = q.not("deck", "is", null);
    return q;
  };

  const [events, champs, recent, nEvents, nResults, nPlayers, nHeroes] = await Promise.all([
    supabase.from("events")
      .select("slug, name, tier, format, start_date, city, country, tiers(label), formats(label)")
      .eq("game_id", GAME).is("deleted_at", null)
      .order("start_date", { ascending: false, nullsFirst: false }).limit(8),
    supabase.from("results")
      .select("placement, players(slug, name, country), archetypes(slug, name, cards(printings)), events!inner(slug, name, start_date, game_id, tier, deleted_at, tiers(label))")
      .eq("placement", 1).eq("events.game_id", GAME).is("deleted_at", null).is("events.deleted_at", null)
      .in("events.tier", PREMIER[GAME] ?? ["world_championship"])
      .order("events(start_date)", { ascending: false }).limit(4),
    supabase.from("results")
      .select("placement, archetypes(slug, name), events!inner(start_date, game_id, format, formats(label))")
      .eq("events.game_id", GAME).gte("events.start_date", since).lte("placement", 8)
      .is("deleted_at", null).limit(5000),
    count("events"), countResults(), countResults(true), count("archetypes"),
  ]);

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
  for (const r of (recent.data ?? []) as any[]) {
    const f = r.events?.format;
    if (!r.archetypes || !f) continue;
    const g = byFormat.get(f) ?? { label: r.events.formats?.label ?? f, heroes: new Map(), n: 0 };
    const h = g.heroes.get(r.archetypes.slug) ?? { ...r.archetypes, top8: 0, wins: 0 };
    h.top8++; g.n++; if (r.placement === 1) h.wins++;
    g.heroes.set(h.slug, h); byFormat.set(f, g);
  }
  const metaGroups: MetaGroup[] = [...byFormat.entries()]
    .filter(([, g]) => g.n >= 8)
    .sort((a, b) => b[1].n - a[1].n)
    .map(([id, g]) => ({ id, label: g.label, short: SHORT[id] ?? g.label,
      heroes: [...g.heroes.values()].sort((a, b) => b.top8 - a.top8 || b.wins - a.wins).slice(0, 8) }));
  const champions = (champs.data ?? []) as any[];
  const [latest, ...earlier] = champions;

  const stats = [
    ["Events", nEvents.count],
    ["Results", nResults.count],
    ["Decklists", nPlayers.count],
    [label === "Hero" ? "Heroes" : "Decks", nHeroes.count],
  ] as const;

  return (
    <>
      <section className="home-hero">
        <h1>{name}</h1>
        <p>{INTRO[GAME] ?? `Tournament results with the ${label.toLowerCase()} each player brought.`}</p>
        <form action="/search" className="home-search">
          <input name="q" placeholder={`Search a player, ${label.toLowerCase()} or event`} aria-label="Search" />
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
              <span className="meta">{latest.events.name} · {latest.events.start_date}</span>
            </Link>
          ) : (
            <section className="champion-card empty">
              <span className="label">Latest champion</span>
              <span className="champion-name">No winners yet</span>
              <span className="meta">The most recent event winner shows up here once results are in.</span>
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
              <p><Link href={`/${GAME}/archetypes`}>All {nHeroes.count ?? 0} heroes &rarr;</Link></p>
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
                      <td>{e.start_date ?? "-"}</td>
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
          <p><Link href={`/${GAME}/events`}>All events &rarr;</Link></p>
        </div>

        <aside>
          {nextUp && nextUp.length > 0 && (
            <section className="panel">
              <h3>Next up</h3>
              <ul className="next-up">
                {nextUp.map((e) => (
                  <li key={e.slug}>
                    <span className="date">{new Date(e.start_date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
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
              <p className="meta">No top 8s from the last 90 days yet. <Link href={`/${GAME}/archetypes`}>Browse all {nHeroes.count ?? 0} {plural}</Link>.</p>
            )}
          </section>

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

