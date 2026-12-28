import Link from "@/components/Link";
import { supabasePublic } from "@/lib/supabase/public";
import { must } from "@/lib/must";

// reads searchParams so it renders per request; next.config.ts gives it CDN cache headers
export const dynamic = "force-dynamic";
export const metadata = { title: "Search", robots: { index: false } };

type Hit = { kind: string; game_id: string | null; url: string; title: string; subtitle: string };
const GROUPS: [string, string][] = [["player", "Players"], ["archetype", "Heroes and decks"], ["event", "Events"], ["team", "Teams"]];

export default async function Search({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const term = q.trim().slice(0, 100);
  const supabase = supabasePublic();
  let hits: Hit[] = [];
  if (term.length >= 2) {
    const [{ data }, { data: off }] = await Promise.all([
      must(supabase.rpc("search", { q: term, game: null, n: 50 }), "search"),
      must(supabase.from("games").select("id").eq("is_active", false), "hidden games"),
    ]);
    // games not launched yet (hidden preview) stay out of results
    const hidden = new Set((off ?? []).map((g) => g.id));
    hits = ((data ?? []) as Hit[]).filter((h) => !h.game_id || !hidden.has(h.game_id));
    await supabase.rpc("log_search", { term, results: hits.length });
  }

  return (
    <>
      <h1>Search</h1>
      <form className="home-search" style={{ maxWidth: 640 }}>
        <input name="q" defaultValue={q} placeholder="Player, hero, event or team" aria-label="Search" autoFocus />
        <button type="submit">Search</button>
      </form>
      {term.length >= 2 && !hits.length && (
        <p className="meta">Nothing matches "{term}". Missing a player or event? <Link href="/edit/player/new">Add it</Link>.</p>
      )}
      {hits.length > 0 && (
        <div className="search-groups">
          {GROUPS.map(([kind, label]) => {
            const list = hits.filter((h) => h.kind === kind);
            return list.length ? (
              <section key={kind} className="panel">
                <h3>{label}</h3>
                <ul>{list.map((h) => <li key={h.url}><Link href={h.url}>{h.title}</Link> <span className="meta">{h.subtitle}</span></li>)}</ul>
              </section>
            ) : null;
          })}
        </div>
      )}
    </>
  );
}
