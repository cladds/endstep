import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { unstable_cache } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import { countryName, money } from "@/lib/country";
import Flag from "@/components/Flag";
import HeroFace from "@/components/HeroFace";
import { fmtDate } from "@/lib/format";
import { gameConfig } from "@/lib/games";
import { gamesList, safe } from "@/lib/summary";

// reads searchParams so it renders per request; next.config.ts gives it CDN cache headers
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const c = gameConfig(game);
  return {
    title: `${c.name} players: wins, top 8s and results`,
    description: `${c.name} players ranked by wins, top 8s or results, filterable by country.`,
    alternates: { canonical: `/${game}/players` },
  };
}

const PER_PAGE = 50;
const CHUNK = 250; // player ids per .in() read: Node fetch fails on URLs much past 10 KB
type Stat = { player_id: string; results: number; wins: number; top8s: number; winnings: number | null; last_played: string | null; main_archetype_id: string | null };
type Col = "wins" | "top8s" | "results" | "last_played";
const SORTS: Record<string, { label: string; order: [Col, boolean][] }> = {
  wins: { label: "Wins", order: [["wins", false], ["top8s", false], ["results", false]] },
  top8s: { label: "Top 8s", order: [["top8s", false], ["wins", false], ["results", false]] },
  results: { label: "Results", order: [["results", false], ["top8s", false]] },
  recent: { label: "Recently played", order: [["last_played", false], ["wins", false]] },
};
const STAT_COLS = "player_id, results, wins, top8s, winnings, last_played, main_archetype_id";

type Search = { q?: string; country?: string; sort?: string; page?: string };
type Person = { id: string; slug: string; name: string; country: string | null };

const db = () => supabasePublic();
const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** Every row of a read, 1000 at a time keyed on id (no offset scans). q gets the last id seen. Throws on error. */
async function byId<T extends { id: string }>(q: (after: string) => PromiseLike<{ data: unknown; error: { message: string } | null }>, max = Infinity): Promise<T[]> {
  const rows: T[] = [];
  for (let after = ""; rows.length < max;) {
    const { data, error } = await q(after);
    if (error) throw new Error(error.message);
    const got = (data ?? []) as T[];
    rows.push(...got);
    if (got.length < 1000) break;
    after = got[got.length - 1].id;
  }
  return rows;
}
const after = (q: any, id: string) => (id ? q.gt("id", id) : q).order("id").limit(1000);

// countries anyone is listed under, for the filter; one read per day
const countryList = unstable_cache(async () => {
  const rows = await byId<{ id: string; country: string }>((id) => after(db().from("players").select("id, country")
    .is("deleted_at", null).not("country", "is", null), id));
  return [...new Set(rows.map((r) => r.country))].sort((a, b) => countryName(a).localeCompare(countryName(b)));
}, ["player-countries"], { revalidate: 86400 });

// winnings column only for games with any prize data (Pokémon has none yet)
const hasWinnings = unstable_cache(async (game: string) => {
  const { data, error } = await db().from("player_game_stats").select("player_id").eq("game_id", game).not("winnings", "is", null).limit(1);
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}, ["game-has-winnings"], { revalidate: 3600 });

// players in this game, for /players filters (exact, hourly): the page read itself then needs no count
const gameCount = unstable_cache(async (game: string) => {
  const { count, error } = await db().from("player_game_stats").select("player_id", { count: "exact", head: true }).eq("game_id", game).gt("results", 0);
  if (error) throw new Error(error.message);
  return count ?? 0;
}, ["game-player-count"], { revalidate: 3600 });

// Name or country filter. player_game_stats has no FK to players, so find the players first, then
// their stats in this game (primary key lookups, a few reads at a time). Cached per filter so
// sorting and paging don't repeat it.
const filtered = unstable_cache(async (game: string, q: string, country: string) => {
  const supabase = db();
  const found = await byId<Person>((id) => {
    let pq = supabase.from("players").select("id, slug, name, country").is("deleted_at", null);
    if (q) pq = pq.ilike("name", `%${q}%`);
    if (country) pq = pq.eq("country", country);
    return after(pq, id);
  }, q ? 1000 : 20000);
  const stats: Stat[] = [];
  for (const batch of chunks(chunks(found.map((p) => p.id), CHUNK), 4)) {
    const got = await Promise.all(batch.map(async (ids) => {
      const { data, error } = await supabase.from("player_game_stats").select(STAT_COLS).eq("game_id", game).gt("results", 0).in("player_id", ids);
      if (error) throw new Error(error.message);
      return (data ?? []) as Stat[];
    }));
    stats.push(...got.flat());
  }
  const inGame = new Set(stats.map((s) => s.player_id));
  return { stats, people: found.filter((p) => inGame.has(p.id)) };
}, ["players-filtered"], { revalidate: 900 });

const cmp = (order: [Col, boolean][]) => (a: Stat, b: Stat) => {
  for (const [col, asc] of order) {
    const x = a[col], y = b[col];
    if (x === y) continue;
    if (x == null) return 1;
    if (y == null) return -1;
    return (x < y ? -1 : 1) * (asc ? 1 : -1);
  }
  return a.player_id < b.player_id ? -1 : 1;
};

export default async function GamePlayers({ params, searchParams }: { params: Promise<{ game: string }>; searchParams: Promise<Search> }) {
  const { game } = await params;
  const sp = await searchParams;
  const games = await safe(gamesList, [], "games");
  if (games.length && !games.some((g) => g.id === game)) notFound();
  const c = gameConfig(game);
  const q = sp.q?.trim().replace(/[%_,()]/g, "") ?? "";
  const country = sp.country && /^[A-Z]{2}$/.test(sp.country) ? sp.country : "";
  const sort = sp.sort && sp.sort in SORTS ? sp.sort : "wins";
  const page = Math.max(1, Number(sp.page) || 1);
  const supabase = db();
  const from = (page - 1) * PER_PAGE;

  let stats: Stat[];
  let count: number;
  const people = new Map<string, Person>();
  if (q || country) {
    const f = await filtered(game, q.toLowerCase(), country);
    for (const p of f.people) people.set(p.id, p);
    const all = [...f.stats].sort(cmp(SORTS[sort].order));
    count = all.length;
    stats = all.slice(from, from + PER_PAGE);
  } else {
    let sq = supabase.from("player_game_stats").select(STAT_COLS).eq("game_id", game).gt("results", 0);
    for (const [col, asc] of SORTS[sort].order) sq = sq.order(col, { ascending: asc, nullsFirst: false });
    const [{ data, error }, n] = await Promise.all([sq.order("player_id").range(from, from + PER_PAGE - 1), gameCount(game)]);
    // throw rather than let the CDN cache an empty table
    if (error) throw new Error(`players: ${error.message}`);
    stats = (data ?? []) as Stat[];
    count = n;
    const { data: ps, error: pErr } = stats.length
      ? await supabase.from("players").select("id, slug, name, country").in("id", stats.map((s) => s.player_id)).is("deleted_at", null)
      : { data: [], error: null };
    if (pErr) throw new Error(`players: ${pErr.message}`);
    for (const p of (ps ?? []) as Person[]) people.set(p.id, p);
  }

  const heroIds = [...new Set(stats.map((s) => s.main_archetype_id).filter(Boolean))] as string[];
  const [{ data: heroes }, countries, showWinnings] = await Promise.all([
    heroIds.length
      ? supabase.from("archetypes").select("id, slug, name, game_id, cards(printings)").in("id", heroIds)
      : Promise.resolve({ data: [] as any[] }),
    safe(countryList, [] as string[], "player countries"),
    safe(() => hasWinnings(game), true, "has winnings"),
  ]);
  const heroById = new Map((heroes ?? []).map((h: any) => [h.id, h]));
  const pagesN = Math.ceil(count / PER_PAGE);
  const href = (over: Partial<Search>) => {
    const u = new URLSearchParams();
    const v = { q, country, sort: sort === "wins" ? "" : sort, page: "", ...over };
    for (const [k, val] of Object.entries(v)) if (val) u.set(k, String(val));
    const s = u.toString();
    return `/${game}/players${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <h1>Players</h1>
      <p className="meta"><Link href="/edit/player/new">Add a player</Link></p>

      <form className="filters">
        <input name="q" defaultValue={q} placeholder="Player name" aria-label="Player name" />
        <select name="country" defaultValue={country} aria-label="Country">
          <option value="">All countries</option>
          {countries.map((k) => <option key={k} value={k}>{countryName(k)}</option>)}
        </select>
        <select name="sort" defaultValue={sort} aria-label="Sort by">
          {Object.entries(SORTS).map(([k, s]) => <option key={k} value={k}>Sort: {s.label}</option>)}
        </select>
        <button type="submit">Show</button>
      </form>

      <div className="table-wrap">
        <table className="players-table">
          <thead>
            <tr>
              <th className="num">#</th><th>Player</th><th>Main {c.unit}</th>
              <th className="num">Wins</th><th className="num">Top 8s</th><th className="num">Results</th>
              {showWinnings && <th className="num">Winnings</th>}
              <th>Last played</th>
            </tr>
          </thead>
          <tbody>
            {stats.map((s, i) => {
              const p = people.get(s.player_id);
              if (!p) return null;
              const h: any = s.main_archetype_id ? heroById.get(s.main_archetype_id) : null;
              return (
                <tr key={s.player_id}>
                  <td className="num meta">{from + i + 1}</td>
                  <td>
                    <Flag code={p.country} />{" "}
                    <Link href={`/players/${p.slug}`}><strong>{p.name}</strong></Link>
                  </td>
                  <td>
                    {h && (
                      <Link href={`/${h.game_id}/archetypes/${h.slug}`} className="hero-chip">
                        <HeroFace hero={h} size={28} /><span>{h.name}</span>
                      </Link>
                    )}
                  </td>
                  <td className="num">{s.wins ? <span className="win-count">{s.wins}</span> : "0"}</td>
                  <td className="num">{s.top8s}</td>
                  <td className="num">{s.results}</td>
                  {showWinnings && <td className="num">{money(s.winnings)}</td>}
                  <td className="meta">{fmtDate(s.last_played)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!stats.length && <p className="meta">No {c.name} players match.</p>}

      {pagesN > 1 && (
        <p className="pager">
          {page > 1 && <Link href={href({ page: String(page - 1) })}>&larr; Previous</Link>}
          <span className="meta">Page {page} of {pagesN}</span>
          {page < pagesN && <Link href={href({ page: String(page + 1) })}>Next &rarr;</Link>}
        </p>
      )}
    </>
  );
}
