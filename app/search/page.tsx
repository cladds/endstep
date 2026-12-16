import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Search" };

export default async function Search({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const term = q.trim().replace(/[%_,()]/g, "");
  const supabase = await supabaseServer();

  const [players, heroes, events] = term.length < 2 ? [null, null, null] : await Promise.all([
    supabase.from("players").select("slug, name, country").is("deleted_at", null).ilike("name", `%${term}%`).order("name").limit(20),
    supabase.from("archetypes").select("slug, name, game_id").is("deleted_at", null).ilike("name", `%${term}%`).order("name").limit(20),
    supabase.from("events").select("slug, name, game_id, start_date").is("deleted_at", null).ilike("name", `%${term}%`)
      .order("start_date", { ascending: false, nullsFirst: false }).limit(20),
  ]);
  const total = (players?.data?.length ?? 0) + (heroes?.data?.length ?? 0) + (events?.data?.length ?? 0);

  return (
    <>
      <h1>Search</h1>
      <form className="home-search" style={{ maxWidth: 640 }}>
        <input name="q" defaultValue={q} placeholder="Player, hero or event" aria-label="Search" autoFocus />
        <button type="submit">Search</button>
      </form>
      {term.length >= 2 && total === 0 && <p className="meta">Nothing matches "{term}".</p>}
      <div className="stats" style={{ alignItems: "start" }}>
        {heroes?.data?.length ? (
          <section className="panel"><h3>Heroes</h3><ul>{heroes.data.map((h) => (
            <li key={h.slug}><Link href={`/${h.game_id}/archetypes/${h.slug}`}>{h.name}</Link></li>))}</ul></section>
        ) : null}
        {players?.data?.length ? (
          <section className="panel"><h3>Players</h3><ul>{players.data.map((p) => (
            <li key={p.slug}><Link href={`/players/${p.slug}`}>{p.name}</Link> <span className="meta">{p.country}</span></li>))}</ul></section>
        ) : null}
        {events?.data?.length ? (
          <section className="panel"><h3>Events</h3><ul>{events.data.map((e) => (
            <li key={e.slug}><Link href={`/${e.game_id}/events/${e.slug}`}>{e.name}</Link> <span className="meta">{e.start_date}</span></li>))}</ul></section>
        ) : null}
      </div>
    </>
  );
}
