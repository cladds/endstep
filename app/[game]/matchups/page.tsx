import Link from "next/link";
import { notFound } from "next/navigation";
import { unstable_cache } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import { gameConfig } from "@/lib/games";
import { JsonLd, SITE, crumbs } from "@/lib/seo";
import HeroFace from "@/components/HeroFace";

// reads searchParams (format, period), so it renders per request; next.config.ts lets the CDN cache
// each URL for an hour, and the slow matchup RPC is cached across requests here
export const dynamic = "force-dynamic";

const matchupCells = unstable_cache(
  async (game: string, format: string | null, since: string | null) => {
    const { data, error } = await supabasePublic().rpc("hero_matchups", { p_game: game, p_format: format, p_since: since });
    if (error) throw new Error(error.message);
    return (data ?? []) as { x: string; y: string; wins: number; losses: number; draws: number }[];
  },
  ["hero_matchups"],
  { revalidate: 3600 },
);

type Params = Promise<{ game: string }>;
type Search = Promise<{ format?: string; period?: string }>;
const PERIODS: [string, string, number | null][] = [["90d", "90 days", 90], ["6m", "6 months", 182], ["1y", "12 months", 365], ["all", "All time", null]];
const MIN_N = 20; // below this a cell is shown greyed out
const HEROES = 16;

export async function generateMetadata({ params }: { params: Params }) {
  const { game } = await params;
  const g = gameConfig(game);
  return {
    title: `${g.name} matchup chart`,
    description: `${g.name} ${g.unit} matchup win rates from paper tournament matches, not online play. Filter by format and period, with the number of matches behind every figure.`,
    alternates: { canonical: `/${game}/matchups` },
  };
}

const tone = (pct: number) => (pct >= 58 ? "mu-good2" : pct >= 52 ? "mu-good" : pct > 48 ? "mu-even" : pct > 42 ? "mu-bad" : "mu-bad2");

export default async function Matchups({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { game } = await params;
  const sp = await searchParams;
  const g = gameConfig(game);
  const supabase = supabasePublic();
  const { data: gameRow } = await supabase.from("games").select("id").eq("id", game).maybeSingle();
  if (!gameRow) notFound();

  const { data: formats } = await supabase.from("formats").select("id, label").eq("game_id", game);
  const { data: used } = await supabase.from("events").select("format").eq("game_id", game).not("player_count", "is", null).not("format", "is", null).limit(5000);
  const counts = new Map<string, number>();
  for (const e of used ?? []) counts.set(e.format, (counts.get(e.format) ?? 0) + 1);
  const fmts = (formats ?? []).filter((f) => counts.has(f.id) && f.id !== "other").sort((a, b) => counts.get(b.id)! - counts.get(a.id)!);
  const format = fmts.some((f) => f.id === sp.format) ? sp.format! : fmts[0]?.id;
  const period = PERIODS.find((p) => p[0] === sp.period) ?? PERIODS[2];
  const since = period[2] ? new Date(Date.now() - period[2] * 864e5).toISOString().slice(0, 10) : null;

  let error: Error | null = null;
  const cells = await matchupCells(game, format ?? null, since).catch((e: Error) => { error = e; return []; });

  // heroes with the most matches in this slice
  const played = new Map<string, number>();
  for (const c of cells) played.set(c.x, (played.get(c.x) ?? 0) + c.wins + c.losses + c.draws);
  const ids = [...played].sort((a, b) => b[1] - a[1]).slice(0, HEROES).map(([id]) => id);
  const { data: heroes } = ids.length ? await supabase.from("archetypes").select("id, slug, name, cards(printings)").in("id", ids) : { data: [] };
  const hero = new Map((heroes ?? []).map((h) => [h.id, h]));
  const at = new Map(cells.map((c) => [`${c.x}:${c.y}`, c]));
  const overall = (id: string) => {
    let w = 0, l = 0;
    for (const c of cells) if (c.x === id) { w += c.wins; l += c.losses; }
    return { w, l, pct: w + l ? (100 * w) / (w + l) : null };
  };
  const short = (name: string) => name.split(",")[0];
  const href = (over: Record<string, string>) => `?${new URLSearchParams({ ...(format ? { format } : {}), period: period[0], ...over })}`;

  return (
    <>
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "Dataset", name: `${g.name} matchup chart`, url: `${SITE}/${game}/matchups`,
        description: `${g.name} ${g.unit} matchup win rates from round-by-round results at sanctioned paper tournaments. Each cell gives wins, losses and draws between two ${g.units}. Mirrors and byes left out.`,
        creator: { "@type": "Organization", name: "Endstep", url: SITE },
        isAccessibleForFree: true, license: `${SITE}/terms`,
        keywords: [g.name, "matchups", "win rate", g.unit, "tournament results"],
        variableMeasured: ["wins", "losses", "draws", "win rate"],
        ...(since ? { temporalCoverage: `${since}/..` } : {}),
      }} />
      <JsonLd data={crumbs([[g.name, `/${game}`], ["Matchups", `/${game}/matchups`]])} />
      <p className="kicker">{g.name}</p>
      <h1>Matchup chart</h1>
      <p className="meta">
        Sanctioned paper events only, no online play. Read across: the row {g.unit}&apos;s win rate against the column.
        Mirrors and byes are left out and draws count for neither side. Grey cells have fewer than {MIN_N} matches.
      </p>

      {fmts.length > 0 && (
        <div className="filters"><span>Format</span><div className="chips">
          {fmts.map((f) => <Link key={f.id} href={href({ format: f.id })} className={f.id === format ? "chip on" : "chip"}>{f.label}</Link>)}
        </div></div>
      )}
      <div className="filters"><span>Period</span><div className="chips">
        {PERIODS.map(([id, label]) => <Link key={id} href={href({ period: id })} className={id === period[0] ? "chip on" : "chip"}>{label}</Link>)}
      </div></div>

      {error && <p className="meta">Matchup data is not available yet.</p>}
      {!error && ids.length < 2 && <p className="meta">Not enough matches on record for this format and period yet. Try a longer period.</p>}
      {ids.length >= 2 && (
        <div className="table-wrap">
          <table className="matchups">
            <thead>
              <tr>
                <th style={{ textTransform: "capitalize" }}>{g.unit}</th><th>Overall</th>
                {ids.map((id) => <th key={id} className="mu-col"><span>{short(hero.get(id)?.name ?? "")}</span></th>)}
              </tr>
            </thead>
            <tbody>
              {ids.map((x) => {
                const o = overall(x);
                const h = hero.get(x);
                return (
                  <tr key={x}>
                    <th scope="row">{h && <Link href={`/${game}/archetypes/${h.slug}`} className="hero-chip"><HeroFace hero={h as any} size={20} /><span>{short(h.name)}</span></Link>}</th>
                    <td className={o.pct != null ? tone(o.pct) : undefined}>{o.pct != null ? `${o.pct.toFixed(1)}%` : ""}<br /><span className="mu-n">{o.w + o.l}</span></td>
                    {ids.map((y) => {
                      if (x === y) return <td key={y} className="mu-self" />;
                      const c = at.get(`${x}:${y}`);
                      const n = c ? c.wins + c.losses : 0;
                      if (!n) return <td key={y} className="mu-none">-</td>;
                      const pct = (100 * c!.wins) / n;
                      return (
                        <td key={y} className={n < MIN_N ? "mu-low" : tone(pct)} title={`${hero.get(x)?.name} vs ${hero.get(y)?.name}: ${c!.wins}-${c!.losses}${c!.draws ? `-${c!.draws}` : ""}`}>
                          {Math.round(pct)}%<br /><span className="mu-n">{n}</span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="meta">Small number under each figure: matches played. Source: official event coverage. Wrong result? Fix it on the event page.</p>
    </>
  );
}
