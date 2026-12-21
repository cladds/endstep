import { JsonLd, crumbs } from "@/lib/seo";
import Link from "next/link";
import { supabasePublic } from "@/lib/supabase/public";
import { cardImage } from "@/lib/cards";
import { gameConfig, cap } from "@/lib/games";
import { fmtDate, fmtNum } from "@/lib/format";
import { ColorPips } from "@/components/Mana";
import MetaTrend, { type ArchInfo } from "@/components/MetaTrend";
import { cachedArchetypeShare, safe, type ShareRow } from "@/lib/summary";
import { buildTrend, minSample, pickMetric, unitFor, type DailyRow } from "@/lib/meta-series";
import { cachedDailyRows, cachedFormatChanges, type FormatChange } from "@/lib/meta-trend";
import { faqBest, faqCount, faqJsonLd, faqMajors, faqMethod, faqMostPlayed, listJoin, type FaqItem } from "@/lib/meta-faq";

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
type Row = { placement: number | null; archetypes: { id: string; slug: string; name: string; cards: { printings: any[] } | null; format?: string | null; attributes?: { colors?: string } | null } | null; events: { start_date: string } };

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

  // top 8s per archetype, precomputed per day (archetype_daily) and cached; a failed read shows an empty table
  const share = (from: string | null, to: string | null) =>
    safe(() => cachedArchetypeShare(game, { since: from, until: to, format, tiers: TIER_SETS[tierKey].tiers }), [] as ShareRow[], "meta");
  const today = new Date().toISOString().slice(0, 10);
  const year = Number(today.slice(0, 4));
  // trend rows (archetype_daily, this format and tiers) and this year's major wins (every format), for the chart and FAQ
  const [allRows, allPrev, daily, yearRows, { data: tierRows }] = await Promise.all([
    share(since, null), since ? share(prevSince, since) : Promise.resolve([] as ShareRow[]),
    safe(() => cachedDailyRows(game, format, since, TIER_SETS[tierKey].tiers), [] as DailyRow[], "meta trend"),
    safe(() => cachedArchetypeShare(game, { since: `${year}-01-01`, tiers: c.major.tiers }), [] as ShareRow[], "meta majors"),
    supabase.from("tiers").select("id, label, sort").eq("game_id", game).order("sort"),
  ]);
  const unit = unitFor(days);
  const metric = pickMetric(daily);
  const trend0 = buildTrend(daily, { since, until: today, unit, metric, min: minSample(metric) });
  const sumBy = (rs: ShareRow[], k: "results" | "wins") => {
    const m = new Map<string, number>();
    for (const r of rs) if (r.archetype_id && r[k]) m.set(r.archetype_id, (m.get(r.archetype_id) ?? 0) + r[k]);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const played = sumBy(allRows, "results"), majorWins = sumBy(yearRows, "wins");
  const heroIds = [...new Set([
    ...[...allRows, ...allPrev].filter((r) => r.archetype_id && r.top8s > 0).map((r) => r.archetype_id!),
    ...trend0.series.slice(0, 16).map((s) => s.id), ...played.slice(0, 6).map(([id]) => id), ...majorWins.slice(0, 6).map(([id]) => id),
  ])];
  const { data: heroRows } = heroIds.length
    ? await supabase.from("archetypes").select(`id, slug, name, cards(printings)${game === "mtg" ? ", format, attributes" : ""}`).in("id", heroIds)
    : { data: [] };
  const heroById = new Map(((heroRows ?? []) as unknown as NonNullable<Row["archetypes"]>[]).map((h) => [h.id, h]));
  // Magic archetypes belong to a format: a Pro Tour's draft decks don't count in its constructed meta
  const inFormat = (r: ShareRow) => {
    const h = r.archetype_id ? heroById.get(r.archetype_id) : null;
    return !!h && r.top8s > 0 && (!h.format || h.format === format);
  };
  const rows = allRows.filter(inFormat), prev = allPrev.filter(inFormat);
  // the chart: Magic rows for another format's archetypes (a Pro Tour's draft decks) are left out
  const trend = game === "mtg"
    ? buildTrend(daily.filter((r) => { const h = r.archetype_id ? heroById.get(r.archetype_id) : null; return !h?.format || h.format === format; }), { since, until: today, unit, metric, min: minSample(metric) })
    : trend0;
  const info = new Map<string, ArchInfo>([...heroById.values()].map((h) => [h.id, { name: h.name, slug: h.slug, img: cardImage(h.cards?.printings) }]));
  const changes = trend.keys.length > 1
    ? await safe(() => cachedFormatChanges(game, format, trend.keys[0], today), [] as FormatChange[], "format changes")
    : [];
  const top8Count = (rs: ShareRow[]) => rs.reduce((n, r) => n + r.top8s, 0);

  const tally = (rs: ShareRow[]) => {
    const m = new Map<string, { hero: NonNullable<Row["archetypes"]>; top8: number; wins: number }>();
    for (const r of rs) {
      const t = m.get(r.archetype_id!) ?? { hero: heroById.get(r.archetype_id!)!, top8: 0, wins: 0 };
      t.top8 += r.top8s; t.wins += r.wins;
      m.set(r.archetype_id!, t);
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
  const top8s = top8Count(rows);
  const total = top8s || 1, prevTotal = top8Count(prev) || 1;
  const list = [...now.values()].sort((a, b) => b.top8 - a.top8 || b.wins - a.wins);
  const max = list[0]?.top8 ?? 1;
  const winsTotal = rows.reduce((n, r) => n + r.wins, 0);
  // FAQ, from the same numbers as the table and chart
  const fLabel = (allFormats ?? []).find((f) => f.id === format)?.label ?? format;
  const tierPhrase = tierKey === "top" ? TIER_SETS[tierKey].label : TIER_SETS[tierKey].label.toLowerCase();
  const first = since ?? daily[0]?.day ?? null;
  const range = first ? `${fmtDate(first)} to ${fmtDate(today)}` : `the start of our records to ${fmtDate(today)}`;
  const nameOf = (id: string) => heroById.get(id)?.name;
  const bestWr = [...wr.entries()].filter(([id, t]) => t.w + t.l >= 30 && heroById.has(id))
    .map(([id, t]) => ({ name: nameOf(id)!, pct: (100 * t.w) / (t.w + t.l), n: t.w + t.l })).sort((a, b) => b.pct - a.pct)[0] ?? null;
  const resultsTotal = allRows.filter((r) => r.archetype_id).reduce((n, r) => n + r.results, 0);
  const allPlacings = resultsTotal > 1.5 * top8s;
  const majorTiers = (tierRows ?? []).filter((t) => c.major.tiers.includes(t.id)).map((t) => t.label);
  const faq = [
    faqBest({ game: c.name, units: c.units, format: fLabel, tiers: tierPhrase, range, top8s, rows: list.map((t) => ({ name: t.hero.name, top8: t.top8, wins: t.wins })), winRate: bestWr }),
    faqMostPlayed({ unit: c.unit, format: fLabel, range, total: allPlacings ? resultsTotal : top8s, allPlacings,
      rows: (allPlacings ? played.filter(([id]) => nameOf(id)).map(([id, n]) => ({ name: nameOf(id)!, n })) : list.map((t) => ({ name: t.hero.name, n: t.top8 }))) }),
    faqMajors({ unit: c.unit, year, tiers: `${listJoin(majorTiers.length ? majorTiers : [c.major.label])}${majorTiers.length ? " events" : ""}`,
      events: yearRows.reduce((n, r) => n + r.wins, 0), rows: majorWins.filter(([id]) => nameOf(id)).map(([id, w]) => ({ name: nameOf(id)!, wins: w })) }),
    faqCount({ units: c.units, format: fLabel, tiers: tierPhrase, range, inTop8: now.size, inResults: new Set(allRows.filter((r) => r.archetype_id && r.results > 0).map((r) => r.archetype_id)).size, allPlacings }),
    faqMethod({ unit: c.unit, asOf: fmtDate(today) }),
  ].filter((x): x is FaqItem => !!x);

  const href = (over: Partial<Search>) => {
    const u = new URLSearchParams({ format, period, tiers: tierKey, ...over } as Record<string, string>);
    return `/${game}/meta?${u}`;
  };

  return (
    <>
      <JsonLd data={crumbs([[c.name, `/${game}`], ["Meta", `/${game}/meta`]])} />
      {faq.length > 1 && <JsonLd data={faqJsonLd(faq)} />}
      <h1>Meta</h1>
      <p className="meta">From {fmtNum(top8s)} top 8s and {fmtNum(winsTotal)} wins.</p>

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

      {trend.keys.length > 1 && trend.total > 0 && (
        <section className="mt-section">
          <h2>Share of {trend.metric === "results" ? "results" : "top 8s"}, by {unit}</h2>
          <MetaTrend game={game} trend={trend} info={info} changes={changes} unitWord={c.unit}
            label={`${fLabel} share of ${trend.metric === "results" ? "results" : "top 8s"} by ${unit}, ${PERIODS[period].label.toLowerCase()}`} />
          <p className="meta mt-caption">
            {fmtNum(trend.total)} {trend.metric === "results" ? "recorded results" : "top 8 finishes"} in {fLabel} at {tierPhrase}.
            {" "}Points need at least {minSample(trend.metric)} {trend.metric === "results" ? "results" : "top 8s"}; lines join the {unit === "day" ? "days" : unit === "week" ? "weeks" : "months"} that have them. Change compares the latest point with the first.
          </p>
          {changes.length > 0 && (
            <ul className="mt-changes">
              {changes.map((x) => (
                <li key={x.id}>
                  <span className="meta">{fmtDate(x.effective_on)}</span> <span className={`mt-kind k-${x.kind}`}>{x.kind === "release" ? "New set" : x.kind === "suspend" ? "Suspended" : cap(x.kind)}</span>{" "}
                  {x.url ? <a href={x.url} target="_blank" rel="noopener">{x.title}</a> : x.title}
                  {x.cards.length > 0 && <span className="meta">: {x.cards.slice(0, 6).map((k) => k.name).join(", ")}{x.cards.length > 6 ? ` and ${x.cards.length - 6} more` : ""}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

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
                    <td><Link href={`/${game}/archetypes/${hero.slug}`} className="hero-chip">{img && <img src={img} alt="" loading="lazy" />}<span>{hero.name}</span></Link>{hero.attributes?.colors != null && <ColorPips colors={hero.attributes.colors} />}</td>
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

      {faq.length > 1 && (
        <section className="faq">
          <h2>Questions</h2>
          {faq.map((x) => (
            <details key={x.q}>
              <summary>{x.q}</summary>
              <p>{x.a}</p>
            </details>
          ))}
        </section>
      )}
    </>
  );
}
