import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";
import { cardImage } from "@/lib/cards";

export const dynamic = "force-dynamic";

const GAME = "fab";

export default async function Home() {
  const supabase = await supabaseServer();
  const since = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  const count = (table: string) =>
    supabase.from(table).select("*", { count: "exact", head: true }).is("deleted_at", null);

  const [events, champs, recent, nEvents, nResults, nPlayers, nHeroes] = await Promise.all([
    supabase.from("events")
      .select("slug, name, tier, format, start_date, city, country, tiers(label), formats(label)")
      .eq("game_id", GAME).is("deleted_at", null)
      .order("start_date", { ascending: false, nullsFirst: false }).limit(8),
    supabase.from("results")
      .select("placement, players(slug, name, country), archetypes(slug, name, cards(printings)), events!inner(slug, name, start_date, game_id, tiers(label))")
      .eq("placement", 1).eq("events.game_id", GAME).is("deleted_at", null)
      .order("start_date", { referencedTable: "events", ascending: false }).limit(4),
    supabase.from("results")
      .select("placement, archetypes(slug, name), events!inner(start_date, game_id)")
      .eq("events.game_id", GAME).gte("events.start_date", since).lte("placement", 8)
      .is("deleted_at", null).limit(5000),
    count("events"), count("results"), count("players"), count("archetypes"),
  ]);

  // gallery: Classic Constructed legal heroes, rotating daily
  const { data: ccHeroes } = await supabase
    .from("archetype_legality")
    .select("archetypes!inner(slug, name, deleted_at, cards(printings))")
    .eq("game_id", GAME).eq("format_id", "cc").eq("status", "legal")
    .is("archetypes.deleted_at", null);
  const pool = ((ccHeroes ?? []) as any[]).map((r) => r.archetypes).sort((a, b) => a.slug.localeCompare(b.slug));
  const day = Math.floor(Date.now() / 864e5);
  const gallery = Array.from({ length: Math.min(6, pool.length) }, (_, i) => pool[(day * 7 + i * 5) % pool.length])
    .filter((h, i, arr) => arr.indexOf(h) === i);

  // hero share of top 8s, last 90 days
  const share = new Map<string, { slug: string; name: string; top8: number; wins: number }>();
  for (const r of (recent.data ?? []) as any[]) {
    if (!r.archetypes) continue;
    const h = share.get(r.archetypes.slug) ?? { ...r.archetypes, top8: 0, wins: 0 };
    h.top8++; if (r.placement === 1) h.wins++;
    share.set(h.slug, h);
  }
  const meta = [...share.values()].sort((a, b) => b.top8 - a.top8 || b.wins - a.wins).slice(0, 8);
  const metaMax = meta[0]?.top8 ?? 1;
  const champions = (champs.data ?? []) as any[];
  const [latest, ...earlier] = champions;

  const stats = [
    ["Events", nEvents.count],
    ["Results", nResults.count],
    ["Players", nPlayers.count],
    ["Heroes", nHeroes.count],
  ] as const;

  return (
    <>
      <section className="home-hero">
        <span className="kicker">Flesh and Blood results wiki</span>
        <h1>Who made the cut.<br /><span className="red">What they played.</span></h1>
        <p>Every top 8, every hero, every champion. Built by players, sourced to the official record.</p>
        <form action="/search" className="home-search">
          <input name="q" placeholder="Search a player, hero or event" aria-label="Search" />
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
              <span className="champion-hero">{latest.archetypes?.name ?? "Hero unknown"}</span>
              <span className="meta">{latest.events.name} · {latest.events.start_date}</span>
            </Link>
          ) : (
            <section className="champion-card empty">
              <span className="label">Latest champion</span>
              <span className="champion-name">Could be your event</span>
              <span className="meta">No winners recorded yet. Add a Calling, Battle Hardened or your local Armory and it lands here.</span>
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
                <thead><tr><th>Date</th><th>Event</th><th>Tier</th><th>Where</th></tr></thead>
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
          <section className="panel">
            <h3>Hero meta · 90 days</h3>
            {meta.length ? (
              <ol className="meta-bars">
                {meta.map((h) => (
                  <li key={h.slug}>
                    <Link href={`/${GAME}/archetypes/${h.slug}`}>{h.name}</Link>
                    <span className="bar"><span style={{ width: `${(h.top8 / metaMax) * 100}%` }} /></span>
                    <span className="meta">{h.top8} top 8{h.top8 === 1 ? "" : "s"}{h.wins ? ` · ${h.wins} win${h.wins === 1 ? "" : "s"}` : ""}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="meta">Fills in as top 8s are added. <Link href={`/${GAME}/archetypes`}>Browse all {nHeroes.count ?? 0} heroes</Link>.</p>
            )}
          </section>

          <section className="panel">
            <h3>Help build it</h3>
            <ol className="steps">
              <li><strong>Sign in with Discord.</strong> No new account to make.</li>
              <li><strong>Add a result</strong> with a link to where it was published.</li>
              <li><strong>Earn trust.</strong> After 10 accepted edits yours go live instantly and you can paste whole top cuts.</li>
            </ol>
            <Link href="/login" className="btn">Start editing</Link>
          </section>
        </aside>
      </div>
    </>
  );
}

