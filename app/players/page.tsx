import Link from "next/link";
import { supabasePublic } from "@/lib/supabase/public";
import { flag, countryName, money } from "@/lib/country";
import { cardImage } from "@/lib/cards";
import { fmtDate } from "@/lib/format";
import { unitFor } from "@/lib/games";

// reads searchParams so it renders per request; next.config.ts gives it CDN cache headers
export const dynamic = "force-dynamic";
export const metadata = { title: "TCG players: wins, top 8s and results", description: "Flesh and Blood and Pokémon players ranked by wins, top 8s or results, filterable by country." };

const PER_PAGE = 50;
const SORTS = {
  wins: { label: "Wins", order: [["wins", false], ["top8s", false], ["results", false]] },
  top8s: { label: "Top 8s", order: [["top8s", false], ["wins", false], ["results", false]] },
  results: { label: "Results", order: [["results", false], ["top8s", false]] },
  recent: { label: "Recently played", order: [["last_played", false], ["wins", false]] },
  name: { label: "Name", order: [["name", true]] },
} as const;
type SortKey = keyof typeof SORTS;

type Search = { q?: string; country?: string; sort?: string; page?: string };

export default async function Players({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const country = sp.country && /^[A-Z]{2}$/.test(sp.country) ? sp.country : "";
  const sort: SortKey = sp.sort && sp.sort in SORTS ? (sp.sort as SortKey) : "wins";
  const page = Math.max(1, Number(sp.page) || 1);
  const supabase = supabasePublic();

  let query = supabase.from("player_stats").select("*", { count: "exact" }).gt("results", 0);
  if (q) query = query.ilike("name", `%${q}%`);
  if (country) query = query.eq("country", country);
  for (const [col, asc] of SORTS[sort].order) query = query.order(col, { ascending: asc, nullsFirst: false });
  const { data: players, count } = await query.range((page - 1) * PER_PAGE, page * PER_PAGE - 1);

  const heroIds = [...new Set((players ?? []).map((p) => p.main_archetype_id).filter(Boolean))];
  const [{ data: heroes }, { data: countryRows }] = await Promise.all([
    heroIds.length
      ? supabase.from("archetypes").select("id, slug, name, game_id, cards(printings)").in("id", heroIds)
      : Promise.resolve({ data: [] as any[] }),
    supabase.from("players").select("country").is("deleted_at", null).not("country", "is", null),
  ]);
  const heroById = new Map((heroes ?? []).map((h: any) => [h.id, h]));
  const countries = [...new Set((countryRows ?? []).map((r) => r.country as string))]
    .sort((a, b) => countryName(a).localeCompare(countryName(b)));
  const showWinnings = (players ?? []).some((p) => p.winnings);
  const pages = Math.ceil((count ?? 0) / PER_PAGE);
  const href = (over: Partial<Search>) => {
    const u = new URLSearchParams();
    const v = { q, country, sort: sort === "wins" ? "" : sort, page: "", ...over };
    for (const [k, val] of Object.entries(v)) if (val) u.set(k, String(val));
    const s = u.toString();
    return `/players${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <h1>Players</h1>
      <p className="meta"><Link href="/edit/player/new">Add a player</Link></p>

      <form className="filters">
        <input name="q" defaultValue={q} placeholder="Player name" aria-label="Player name" />
        <select name="country" defaultValue={country} aria-label="Country">
          <option value="">All countries</option>
          {countries.map((c) => <option key={c} value={c}>{flag(c)} {countryName(c)}</option>)}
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
              <th className="num">#</th><th>Player</th><th>Main {unitFor((heroes ?? []).map((h: any) => h.game_id)).toLowerCase()}</th>
              <th className="num">Wins</th><th className="num">Top 8s</th><th className="num">Results</th>
              {showWinnings && <th className="num">Winnings</th>}
              <th>Last played</th>
            </tr>
          </thead>
          <tbody>
            {players?.map((p, i) => {
              const h: any = heroById.get(p.main_archetype_id);
              const img = h ? cardImage(h.cards?.printings) : null;
              return (
                <tr key={p.id}>
                  <td className="num meta">{(page - 1) * PER_PAGE + i + 1}</td>
                  <td>
                    <span className="flag" title={countryName(p.country)}>{flag(p.country)}</span>{" "}
                    <Link href={`/players/${p.slug}`}><strong>{p.name}</strong></Link>
                  </td>
                  <td>
                    {h && (
                      <Link href={`/${h.game_id}/archetypes/${h.slug}`} className="hero-chip">
                        {img && <img src={img} alt="" loading="lazy" />}<span>{h.name}</span>
                      </Link>
                    )}
                  </td>
                  <td className="num">{p.wins ? <span className="win-count">{p.wins}</span> : "0"}</td>
                  <td className="num">{p.top8s}</td>
                  <td className="num">{p.results}</td>
                  {showWinnings && <td className="num">{money(p.winnings)}</td>}
                  <td className="meta">{fmtDate(p.last_played)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!players?.length && <p className="meta">No players match.</p>}

      {pages > 1 && (
        <p className="pager">
          {page > 1 && <Link href={href({ page: String(page - 1) })}>&larr; Previous</Link>}
          <span className="meta">Page {page} of {pages}</span>
          {page < pages && <Link href={href({ page: String(page + 1) })}>Next &rarr;</Link>}
        </p>
      )}
    </>
  );
}
