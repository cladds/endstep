import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { gameConfig } from "@/lib/games";
import { countryName } from "@/lib/country";
import { JsonLd, SITE, crumbs } from "@/lib/seo";
import Flag from "@/components/Flag";
import Sparkline from "@/components/Sparkline";
import { safe } from "@/lib/summary";
import { TREND_DAYS, cutoffDate, rankMoves, ranksFrom, sparkSeries } from "@/lib/ratings-trend";

// leaderboard bar, mirrored in scripts/compute-ratings.ts and RatingBadge.tsx
export { MIN_MATCHES, MAX_RD } from "@/lib/ratings-bar";
import { MIN_MATCHES, MAX_RD } from "@/lib/ratings-bar";
import { fmtDate } from "@/lib/format";
import { must } from "@/lib/must";
const SHOWN = 100;
const TILES = 24;

// public read only, so the page can be cached without cookies
const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

type Row = {
  player_id: string; rating: number; rd: number; matches: number; peak_rating: number | null; last_played: string | null;
  rank_30d_ago?: number | null;
  players: { slug: string; name: string; country: string | null } | null;
};
type Hist = { player_id: string; rating: number; played_on: string | null; rd?: number };

const COLS = "player_id, rating, rd, matches, peak_rating, last_played, players(slug, name, country)";

/** Every page of a ranged query. Throws on error so safe() can fall back. */
async function pages<T>(q: (from: number, to: number) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await q(off, off + 999);
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    const got = (data ?? []) as T[];
    rows.push(...got);
    if (got.length < 1000) return rows;
  }
}

/** Listed players for a game, best first, and whether rank_30d_ago is stored. Null when the table isn't there yet. */
async function listed(game: string): Promise<{ rows: Row[]; stored: boolean } | null> {
  const supabase = db();
  const run = (cols: string) => pages<Row>((a, b) => supabase.from("player_ratings").select(cols)
    .eq("game_id", game).gte("matches", MIN_MATCHES).lte("rd", MAX_RD)
    .order("rating", { ascending: false }).order("player_id").range(a, b));
  try {
    return { rows: await run(`${COLS}, rank_30d_ago`), stored: true };
  } catch (e) {
    // 42703: column missing, migration 20261223160000 not applied yet
    // anything else (a timeout) throws: ISR keeps the last good page rather than caching "coming soon"
    if ((e as { code?: string }).code !== "42703") throw e;
    return { rows: await run(COLS), stored: false };
  }
}

/**
 * Fallback while rank_30d_ago isn't stored: each listed player's rating TREND_DAYS ago.
 * Players who haven't played since then keep their rating; the rest take their last
 * rating_history row before the cutoff, if its ± was under the bar. Missing = not listed then.
 * (Match counts then aren't in rating_history, so this can let in a few players who were short of matches.)
 */
async function ratingsThen(game: string, rows: Row[], cutoff: string): Promise<Map<string, number>> {
  const then = new Map<string, number>();
  const moved: string[] = [];
  for (const r of rows) {
    if (r.last_played && r.last_played > cutoff) moved.push(r.player_id);
    else then.set(r.player_id, Number(r.rating));
  }
  const supabase = db();
  const chunks: string[][] = [];
  for (let i = 0; i < moved.length; i += 80) chunks.push(moved.slice(i, i + 80));
  const got = await Promise.all(chunks.map((ids) => pages<Hist>((a, b) => supabase.from("rating_history")
    .select("player_id, rating, rd, played_on").eq("game_id", game).in("player_id", ids).lte("played_on", cutoff)
    .order("played_on", { ascending: false }).range(a, b))));
  const seen = new Set<string>();
  for (const h of got.flat()) {
    if (seen.has(h.player_id)) continue;
    seen.add(h.player_id);
    if (Number(h.rd) <= MAX_RD) then.set(h.player_id, Number(h.rating));
  }
  return then;
}

/** Rating history for the shown players, for the sparklines. */
async function histories(game: string, ids: string[]): Promise<Map<string, Hist[]>> {
  const supabase = db();
  const rows = await pages<Hist>((a, b) => supabase.from("rating_history").select("player_id, rating, played_on")
    .eq("game_id", game).in("player_id", ids).order("played_on").range(a, b));
  const by = new Map<string, Hist[]>();
  for (const h of rows) by.set(h.player_id, [...(by.get(h.player_id) ?? []), h]);
  return by;
}

export async function ratingsMetadata(game: string, country?: string) {
  const c = gameConfig(game);
  const where = country ? `${countryName(country)} ` : "";
  return {
    title: `${where}${c.name} ratings`,
    description: `${where}${c.name} player ratings: Glicko-2, worked out from round-by-round results at sanctioned paper events.`,
    alternates: { canonical: `/${game}/ratings${country ? `/${country.toLowerCase()}` : ""}` },
  };
}

function Move({ n }: { n: number | null | undefined }) {
  if (n === undefined) return null;
  if (n === null) return <span className="rk-move rk-new">New</span>;
  if (n === 0) return <span className="rk-move rk-same" aria-label="No change">=</span>;
  return n > 0
    ? <span className="rk-move rk-up" aria-label={`Up ${n}`}>▲{n}</span>
    : <span className="rk-move rk-down" aria-label={`Down ${-n}`}>▼{-n}</span>;
}

export default async function RatingsBoard({ game, country }: { game: string; country?: string }) {
  const c = gameConfig(game);
  const { data: g } = await must(db().from("games").select("id").eq("id", game).maybeSingle(), "game");
  if (!g) notFound();
  const cc = country?.toUpperCase();
  if (cc && !/^[A-Z]{2}$/.test(cc)) notFound();

  const got = await listed(game);
  const rows = got?.rows ?? null;
  const base = `/${game}/ratings`;
  const head = (
    <>
      <JsonLd data={crumbs([[c.name, `/${game}`], ["Ratings", base], ...(cc ? [[countryName(cc), `${base}/${cc.toLowerCase()}`] as [string, string]] : [])])} />
      <p className="kicker">{cc ? <Link href={base}>{c.name} ratings</Link> : c.name}</p>
      <h1 className="rk-title">{cc ? <><Flag code={cc} size={34} /> {countryName(cc)}</> : "Ratings"}</h1>
    </>
  );
  if (!rows || !rows.length) return <>{head}<p className="meta">Ratings are coming soon.</p></>;

  const counts = new Map<string, { n: number; top: Row }>();
  for (const r of rows) {
    const k = r.players?.country;
    if (!k) continue;
    const t = counts.get(k);
    if (t) t.n++; else counts.set(k, { n: 1, top: r });
  }
  const view = cc ? rows.filter((r) => r.players?.country === cc) : rows;
  if (cc && !view.length) notFound();
  const shown = view.slice(0, SHOWN);

  // rank change against TREND_DAYS ago: stored by compute-ratings, or worked out from rating_history
  let old: (number | null)[] | null = null;
  if (got!.stored) old = view.map((r) => r.rank_30d_ago ?? null);
  else {
    const then = await safe(() => ratingsThen(game, rows, cutoffDate()), null, "ratings 30d");
    if (then) {
      const globalOld = ranksFrom(rows.map((r) => then.get(r.player_id) ?? null));
      const at = new Map(rows.map((r, i) => [r.player_id, globalOld[i]]));
      old = view.map((r) => at.get(r.player_id) ?? null);
    }
  }
  const moves = old && old.some((o) => o != null) ? rankMoves(old) : null;
  const hist = await safe(() => histories(game, shown.map((r) => r.player_id)), new Map<string, Hist[]>(), "ratings history");
  const spark = (id: string) => sparkSeries(hist.get(id) ?? []);

  const tiles = [...counts.entries()].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0])).slice(0, TILES);
  if (cc && !tiles.some(([k]) => k === cc) && counts.has(cc)) tiles.push([cc, counts.get(cc)!]);

  const name = (r: Row) => r.players ? <Link href={`/players/${r.players.slug}`}>{r.players.name}</Link> : <span className="meta">Unknown</span>;

  return (
    <>
      {head}
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "WebPage", name: `${cc ? `${countryName(cc)} ` : ""}${c.name} ratings`, url: `${SITE}${base}${cc ? `/${cc.toLowerCase()}` : ""}`,
        mainEntity: { "@type": "ItemList", name: "Endstep rating", itemListElement: shown.slice(0, 25).map((r, i) => ({
          "@type": "ListItem", position: i + 1, name: r.players?.name ?? "Unknown", ...(r.players ? { url: `${SITE}/players/${r.players.slug}` } : {}),
        })) },
      }} />

      <ol className="rk-podium">
        {shown.slice(0, 3).map((r, i) => (
          <li key={r.player_id} className={`rk-plate rk-plate-${i + 1}`}>
            <span className="rk-plate-n">{i + 1}</span>
            <span className="rk-plate-who">
              <span className="rk-plate-name">{r.players?.country && <Flag code={r.players.country} size={18} />} {name(r)}</span>
              <span className="rk-plate-sub">±{Math.round(r.rd)} · {r.matches} matches{moves ? <> · <Move n={moves[i]} /></> : null}</span>
            </span>
            <span className="rk-plate-num">{Math.round(r.rating)}</span>
            <Sparkline values={spark(r.player_id)} width={120} height={28} className="rk-plate-spark" />
          </li>
        ))}
      </ol>

      <div className="table-wrap rk-table">
        <table>
          <thead><tr>
            <th className="num">#</th>{moves && <th className="rk-mv-h" title={`Places moved in the last ${TREND_DAYS} days`}>{TREND_DAYS}d</th>}
            <th>Player</th><th className="num">Rating</th><th className="hide-sm">Trend</th>
            <th className="num hide-sm">Peak</th><th className="num hide-sm">±</th><th className="num hide-sm">Matches</th><th className="hide-sm">Last played</th>
          </tr></thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={r.player_id} className={i === 0 ? "row-win" : undefined}>
                <td className="num rk-n">{i + 1}</td>
                {moves && <td className="rk-mv"><Move n={moves[i]} /></td>}
                <td className="rk-who">{r.players?.country && <Flag code={r.players.country} />} {name(r)}</td>
                <td className="num rk-rating">{Math.round(r.rating)}</td>
                <td className="hide-sm"><Sparkline values={spark(r.player_id)} /></td>
                <td className="num hide-sm">{r.peak_rating != null ? Math.round(r.peak_rating) : ""}</td>
                <td className="num meta hide-sm">±{Math.round(r.rd)}</td>
                <td className="num hide-sm">{r.matches}</td>
                <td className="meta hide-sm">{fmtDate(r.last_played)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="meta rk-note">
        Glicko-2, updated after each paper event. Listed with {MIN_MATCHES}+ matches and ±{MAX_RD} or less:
        {" "}{view.length.toLocaleString()} {cc ? `of ${rows.length.toLocaleString()} ` : ""}players.
        {" "}<Link href={`/${game}/ratings/how-it-works`}>How ratings work</Link>
      </p>

      {tiles.length > 1 && (
        <>
          <h2>By country</h2>
          <ul className="rk-countries">
            {cc && (
              <li><Link href={base} className="rk-ctile"><span className="rk-ctile-name">All countries</span><span className="rk-ctile-n">{rows.length.toLocaleString()}</span></Link></li>
            )}
            {tiles.map(([k, t]) => (
              <li key={k}>
                <Link href={`${base}/${k.toLowerCase()}`} className={`rk-ctile${k === cc ? " on" : ""}`} aria-current={k === cc ? "page" : undefined}>
                  <Flag code={k} size={22} />
                  <span className="rk-ctile-name">{countryName(k)}</span>
                  <span className="rk-ctile-n">{t.n}</span>
                  <span className="rk-ctile-top">{t.top.players?.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
