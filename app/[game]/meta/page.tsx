import { JsonLd, crumbs } from "@/lib/seo";
import Link from "next/link";
import { supabasePublic } from "@/lib/supabase/public";
import { cardImage } from "@/lib/cards";
import { gameConfig, cap } from "@/lib/games";
import { fmtNum } from "@/lib/format";

// reads searchParams so it renders per request; next.config.ts gives it CDN cache headers
export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const c = gameConfig(game);
  return { title: `${c.name} meta: top ${c.units} by format`, description: `Which ${c.name} ${c.units} are making top 8s and winning events, by format and event tier.` };
}

const PERIODS: Record<string, { label: string; days: number }> = {
  "30": { label: "Last 30 days", days: 30 }, "90": { label: "Last 90 days", days: 90 },
  "180": { label: "Last 6 months", days: 180 }, "365": { label: "Last year", days: 365 }, all: { label: "All time", days: 0 },
};

type Search = { format?: string; period?: string; tiers?: string };
type Row = { placement: number | null; archetypes: { id: string; slug: string; name: string; cards: { printings: any[] } | null } | null; events: { start_date: string } };

export default async function Meta({ params, searchParams }: { params: Promise<{ game: string }>; searchParams: Promise<Search> }) {
  const { game } = await params;
  const sp = await searchParams;
  const c = gameConfig(game);
  const TIER_SETS: Record<string, { label: string; tiers: string[] | null }> = { major: c.major, top: c.top, all: { label: "All events", tiers: null } };
  const supabase = supabasePublic();
  const [{ data: allFormats }, { data: used }] = await Promise.all([
    supabase.from("formats").select("id, label").eq("game_id", game),
    supabase.from("events").select("format").eq("game_id", game).is("deleted_at", null).limit(10000),
  ]);
  // only formats that have events, most played first; the first four show, the rest sit behind "More"
  const uses = new Map<string, number>();
  for (const e of used ?? []) if (e.format) uses.set(e.format, (uses.get(e.format) ?? 0) + 1);
  const formats = (allFormats ?? []).filter((f) => uses.has(f.id) && f.id !== "other").sort((a, b) => uses.get(b.id)! - uses.get(a.id)!);
  const format = sp.format && (allFormats ?? []).some((f) => f.id === sp.format) ? sp.format : formats[0]?.id ?? "other";
  const shown = formats.slice(0, 4), extra = formats.slice(4);
  if (!shown.some((f) => f.id === format)) { const f = extra.find((x) => x.id === format); if (f) shown.push(f); }
  const period = sp.period && sp.period in PERIODS ? sp.period : "90";
  const tierKey = sp.tiers && sp.tiers in TIER_SETS ? sp.tiers : "major";
  const days = PERIODS[period].days;
  const since = days ? new Date(Date.now() - days * 864e5).toISOString().slice(0, 10) : null;
  const prevSince = days ? new Date(Date.now() - 2 * days * 864e5).toISOString().slice(0, 10) : null;

  const fetchRows = async (from: string | null, to: string | null) => {
    const out: Row[] = [];
    for (let off = 0; ; off += 1000) {
      let q = supabase.from("results")
        .select("placement, archetypes(id, slug, name, cards(printings)), events!inner(start_date, format, tier, game_id, deleted_at)")
        .is("deleted_at", null).lte("placement", 8).not("archetype_id", "is", null)
        .eq("events.game_id", game).eq("events.format", format).is("events.deleted_at", null);
      if (TIER_SETS[tierKey].tiers) q = q.in("events.tier", TIER_SETS[tierKey].tiers!);
      if (from) q = q.gte("events.start_date", from);
      if (to) q = q.lt("events.start_date", to);
      const { data } = await q.range(off, off + 999);
      out.push(...((data ?? []) as any[]));
      if (!data || data.length < 1000) return out;
    }
  };
  const [rows, prev] = await Promise.all([fetchRows(since, null), since ? fetchRows(prevSince, since) : Promise.resolve([] as Row[])]);

  const tally = (rs: Row[]) => {
    const m = new Map<string, { hero: NonNullable<Row["archetypes"]>; top8: number; wins: number }>();
    for (const r of rs) {
      if (!r.archetypes) continue;
      const t = m.get(r.archetypes.id) ?? { hero: r.archetypes, top8: 0, wins: 0 };
      t.top8++; if (r.placement === 1) t.wins++;
      m.set(r.archetypes.id, t);
    }
    return m;
  };
  // paper win rate (non-mirror, draws excluded) from round-by-round matches, same format and period
  const { data: mu } = await supabase.rpc("hero_matchups", { p_game: game, p_format: format, p_since: since });
  const wr = new Map<string, { w: number; l: number }>();
  for (const m of (mu ?? []) as { x: string; wins: number; losses: number }[]) {
    const t = wr.get(m.x) ?? { w: 0, l: 0 }; t.w += m.wins; t.l += m.losses; wr.set(m.x, t);
  }
  // 95% Wilson interval half-width, in points
  const ci = (w: number, n: number) => { const p = w / n, z = 1.96; return (100 * z * Math.sqrt((p * (1 - p) + z * z / (4 * n)) / n)) / (1 + z * z / n); };
  const hasMatches = wr.size > 0;

  const now = tally(rows), before = tally(prev);
  const total = rows.length || 1, prevTotal = prev.length || 1;
  const list = [...now.values()].sort((a, b) => b.top8 - a.top8 || b.wins - a.wins);
  const max = list[0]?.top8 ?? 1;
  const winsTotal = rows.filter((r) => r.placement === 1).length;
  const href = (over: Partial<Search>) => {
    const u = new URLSearchParams({ format, period, tiers: tierKey, ...over } as Record<string, string>);
    return `/${game}/meta?${u}`;
  };

  return (
    <>
      <JsonLd data={crumbs([[c.name, `/${game}`], ["Meta", `/${game}/meta`]])} />
      <h1>Meta</h1>
      <p className="meta">From {fmtNum(rows.length)} top 8s and {fmtNum(winsTotal)} wins.</p>

      <div className="filters">
        <span>Format</span>
        <div className="chips">
          {shown.map((f) => <Link key={f.id} href={href({ format: f.id })} className={f.id === format ? "chip on" : "chip"}>{f.label}</Link>)}
          {extra.some((f) => !shown.includes(f)) && (
            <details>
              <summary className="chip">More formats</summary>
              <span>{extra.filter((f) => !shown.includes(f)).map((f) => <Link key={f.id} href={href({ format: f.id })} className="chip">{f.label}</Link>)}</span>
            </details>
          )}
        </div>
        <span>Period</span>
        <div className="chips">
          {Object.entries(PERIODS).map(([k, p]) => <Link key={k} href={href({ period: k })} className={k === period ? "chip on" : "chip"}>{p.label}</Link>)}
        </div>
        <span>Events</span>
        <div className="chips">
          {Object.entries(TIER_SETS).map(([k, t]) => <Link key={k} href={href({ tiers: k })} className={k === tierKey ? "chip on" : "chip"}>{t.label}</Link>)}
        </div>
      </div>

      {list.length ? (
        <div className="table-wrap">
          <table className="meta-table">
            <thead><tr><th>{cap(c.unit)}</th><th>Share of top 8s</th><th className="num">Top 8s</th><th className="num">Wins</th>{hasMatches && <th className="num" title="Paper tournament matches, mirrors and draws left out. Greyed under 30 matches.">Win rate</th>}{since && <th className="num">Change</th>}</tr></thead>
            <tbody>
              {list.map(({ hero, top8, wins }) => {
                const share = (100 * top8) / total;
                const was = before.get(hero.id);
                const change = since ? share - (100 * (was?.top8 ?? 0)) / prevTotal : 0;
                const img = cardImage(hero.cards?.printings);
                return (
                  <tr key={hero.id}>
                    <td><Link href={`/${game}/archetypes/${hero.slug}`} className="hero-chip">{img && <img src={img} alt="" loading="lazy" />}<span>{hero.name}</span></Link></td>
                    <td style={{ minWidth: 180 }}>
                      <span className="bar"><span style={{ width: `${(100 * top8) / max}%` }} /></span>
                      <span className="meta">{share.toFixed(1)}%</span>
                    </td>
                    <td className="num">{top8}</td>
                    <td className="num">{wins ? <span className="win-count">{wins}</span> : 0}</td>
                    {hasMatches && (() => {
                      const t = wr.get(hero.id); const n = t ? t.w + t.l : 0;
                      return <td className="num" title={n ? `${t!.w}-${t!.l} in ${n} matches, ±${ci(t!.w, n).toFixed(1)} points` : "No matches on record"} style={n < 30 ? { color: "var(--mu-low)" } : undefined}>
                        {n ? <>{((100 * t!.w) / n).toFixed(1)}%<br /><span className="meta" style={{ fontSize: 11 }}>{n}</span></> : "-"}
                      </td>;
                    })()}
                    {since && (was ? <td className={`num ${change > 0.5 ? "up" : change < -0.5 ? "down" : "meta"}`}>{change > 0 ? "+" : ""}{change.toFixed(1)} pts</td> : <td className="num"><span className="new-tag">New</span></td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="meta">No top 8 results in this view yet. Try a longer period or all events.</p>
      )}
      {since && <p className="meta">Change compares share of top 8s with the {PERIODS[period].label.toLowerCase().replace("last ", "previous ")}.</p>}
    </>
  );
}
