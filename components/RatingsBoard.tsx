import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { gameConfig } from "@/lib/games";
import { flag, countryName } from "@/lib/country";
import { JsonLd, SITE, crumbs } from "@/lib/seo";

// leaderboard bar, mirrored in scripts/compute-ratings.ts and RatingBadge.tsx
export { MIN_MATCHES, MAX_RD } from "@/lib/ratings-bar";
import { MIN_MATCHES, MAX_RD } from "@/lib/ratings-bar";
import { fmtDate } from "@/lib/format";
const SHOWN = 100;
const CHIPS = 16;

// public read only, so the page can be cached without cookies
const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

type Row = {
  player_id: string; rating: number; rd: number; matches: number; peak_rating: number | null; last_played: string | null;
  players: { slug: string; name: string; country: string | null } | null;
};

/** Listed players for a game, best first. Null when the table isn't there yet. */
async function listed(game: string): Promise<Row[] | null> {
  const supabase = db();
  const rows: Row[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await supabase.from("player_ratings")
      .select("player_id, rating, rd, matches, peak_rating, last_played, players(slug, name, country)")
      .eq("game_id", game).gte("matches", MIN_MATCHES).lte("rd", MAX_RD)
      .order("rating", { ascending: false }).order("player_id").range(off, off + 999);
    if (error) return null;
    rows.push(...((data ?? []) as unknown as Row[]));
    if (!data || data.length < 1000) break;
  }
  return rows;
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

export default async function RatingsBoard({ game, country }: { game: string; country?: string }) {
  const c = gameConfig(game);
  const { data: g } = await db().from("games").select("id").eq("id", game).maybeSingle();
  if (!g) notFound();
  const cc = country?.toUpperCase();
  if (cc && !/^[A-Z]{2}$/.test(cc)) notFound();

  const rows = await listed(game);
  const base = `/${game}/ratings`;
  const head = (
    <>
      <JsonLd data={crumbs([[c.name, `/${game}`], ["Ratings", base], ...(cc ? [[countryName(cc), `${base}/${cc.toLowerCase()}`] as [string, string]] : [])])} />
      <p className="kicker">{c.name}</p>
      <h1>{cc ? `${flag(cc)} ${countryName(cc)} ratings` : "Ratings"}</h1>
    </>
  );
  if (!rows || !rows.length) return <>{head}<p className="meta">Ratings are coming soon.</p></>;

  const counts = new Map<string, number>();
  for (const r of rows) if (r.players?.country) counts.set(r.players.country, (counts.get(r.players.country) ?? 0) + 1);
  const chips = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, CHIPS).map(([k]) => k);
  if (cc && !chips.includes(cc) && counts.has(cc)) chips.push(cc);
  const shown = (cc ? rows.filter((r) => r.players?.country === cc) : rows).slice(0, SHOWN);
  if (cc && !shown.length) notFound();

  return (
    <>
      {head}
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "WebPage", name: `${cc ? `${countryName(cc)} ` : ""}${c.name} ratings`, url: `${SITE}${base}${cc ? `/${cc.toLowerCase()}` : ""}`,
        mainEntity: { "@type": "ItemList", name: "Endstep rating", itemListElement: shown.slice(0, 25).map((r, i) => ({
          "@type": "ListItem", position: i + 1, name: r.players?.name ?? "Unknown", ...(r.players ? { url: `${SITE}/players/${r.players.slug}` } : {}),
        })) },
      }} />
      <p className="meta">
        The Endstep rating is Glicko-2 from every round-by-round result we hold: official paper events with published pairings,
        mostly from September 2025 on. Each event is one rating period: wins against strong players move you most, draws count as half,
        byes count for nothing. The ± is the rating deviation, how sure the number is; it shrinks as you play and grows while you sit out.
        Listed players have {MIN_MATCHES}+ matches and ± {MAX_RD} or less. {rows.length.toLocaleString()} players listed.
      </p>
      <nav className="chips" aria-label="Country">
        <Link href={base} className={`chip${cc ? "" : " on"}`}>All</Link>
        {chips.map((k) => (
          <Link key={k} href={`${base}/${k.toLowerCase()}`} className={`chip${k === cc ? " on" : ""}`} title={countryName(k)}>{flag(k)} {k}</Link>
        ))}
      </nav>
      <div className="table-wrap">
        <table>
          <thead><tr><th className="num">#</th><th>Player</th><th className="num">Rating</th><th className="num">±</th><th className="num">Matches</th><th className="num">Peak</th><th>Last played</th></tr></thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={r.player_id} className={i === 0 ? "row-win" : undefined}>
                <td className="num">{i + 1}</td>
                <td>{r.players ? <>{flag(r.players.country)} <Link href={`/players/${r.players.slug}`}>{r.players.name}</Link></> : <span className="meta">Unknown</span>}</td>
                <td className="num"><strong>{Math.round(r.rating)}</strong></td>
                <td className="num meta">±{Math.round(r.rd)}</td>
                <td className="num">{r.matches}</td>
                <td className="num">{r.peak_rating != null ? Math.round(r.peak_rating) : ""}</td>
                <td className="meta">{fmtDate(r.last_played)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
