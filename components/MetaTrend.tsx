import MetaTrendIsland, { type IslandMarker, type IslandSeries } from "@/components/MetaTrendIsland";
import { change, datePos, niceMax, type Trend } from "@/lib/meta-series";
import type { FormatChange } from "@/lib/meta-trend";
import { fmtDate } from "@/lib/format";

export type ArchInfo = { name: string; slug: string; img: string | null };

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const KIND: Record<string, string> = { ban: "Ban", unban: "Unban", suspend: "Suspended", release: "New set", rotation: "Rotation" };
// 12 line styles: red, ink, gold, slate, grey solid, then the same dashed, then dotted
const PALETTE = 12;

/** X axis labels: month starts for weekly buckets, every 7th day for daily, months (or Januaries) for monthly. */
function xLabels(keys: string[], unit: Trend["unit"]): { pos: number; text: string }[] {
  const n = keys.length, out: { pos: number; text: string }[] = [];
  const at = (i: number) => (n > 1 ? i / (n - 1) : 0.5);
  keys.forEach((k, i) => {
    const m = Number(k.slice(5, 7)), d = Number(k.slice(8, 10)), y = k.slice(0, 4);
    if (unit === "day") { if ((n - 1 - i) % 7 === 0) out.push({ pos: at(i), text: `${d} ${MON[m - 1]}` }); }
    else if (unit === "week") { if (i > 0 && k.slice(5, 7) !== keys[i - 1].slice(5, 7)) out.push({ pos: at(i), text: m === 1 ? `Jan ${y}` : MON[m - 1] }); }
    // up to ~18 months: every month (every other past 12), January carrying the year; longer: each January
    else if (n <= 18) { if (n <= 12 || i % 2 === (n - 1) % 2) out.push({ pos: at(i), text: m === 1 || i === 0 ? `${MON[m - 1]} ${y}` : MON[m - 1] }); }
    else if (m === 1 || (i === 0 && n < 24)) out.push({ pos: at(i), text: m === 1 ? y : `${MON[m - 1]} ${y}` });
  });
  // all time over many years: every other January
  return unit === "month" && out.length > 8 ? out.filter((_, i) => i % 2 === (out.length - 1) % 2) : out;
}

// Server-rendered trend chart: flat straight lines, hairline grid, dotted format-change markers.
// The SVG stretches to its box (preserveAspectRatio none) with non-scaling strokes, so lines stay
// crisp at any width; labels are HTML laid over it.
export default function MetaTrend({ game, trend, info, changes, on, compact, unitWord, label }: {
  game: string; trend: Trend; info: Map<string, ArchInfo>; changes: FormatChange[];
  /** series shown at first; default the top five */
  on?: string[]; compact?: boolean; unitWord: string; label: string;
}) {
  const { keys } = trend;
  const n = keys.length;
  const cands = trend.series.filter((s) => info.has(s.id) && s.total > 0).slice(0, PALETTE);
  if (n < 2 || !cands.length) return null;
  const first = on?.length ? on.filter((id) => cands.some((s) => s.id === id)) : cands.slice(0, 5).map((s) => s.id);
  const top = niceMax(Math.max(0, ...cands.filter((s) => !compact || first.includes(s.id)).flatMap((s) => s.values.map((v) => v ?? 0))));
  const step = top <= 20 ? 5 : top <= 50 ? 10 : 20;
  const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);
  const x = (i: number) => (1000 * i) / (n - 1);
  const y = (v: number) => 100 - (100 * v) / top;
  const metricWord = trend.metric === "results" ? "results" : "top 8s";

  const marks = changes
    .map((c) => ({ c, pos: datePos(c.effective_on, keys) }))
    .filter(({ pos }) => pos >= -0.001 && pos <= 1.05)
    .map(({ c, pos }) => ({ c, pos: Math.min(1, Math.max(0, pos)) }));
  // labels on two rows when they'd collide
  const rows: number[] = [];
  let last = [-1, -1];
  for (const { pos } of marks) {
    const r = pos - last[0] >= 0.09 ? 0 : pos - last[1] >= 0.09 ? 1 : 0;
    rows.push(r); last[r] = pos;
  }

  const series: IslandSeries[] = cands.map((s, i) => {
    const a = info.get(s.id)!, d = change(s.values);
    return { id: s.id, name: a.name, slug: a.slug, img: a.img, c: i, values: s.values.map((v) => (v == null ? null : Math.round(v * 10) / 10)), now: Math.round(s.share * 10) / 10, delta: d.delta };
  });
  const markers: IslandMarker[] = marks.map(({ c, pos }) => ({
    kind: c.kind, label: KIND[c.kind] ?? c.kind, title: c.title, effective: c.effective_on, announced: c.announced_on, url: c.url, pos, cards: c.cards,
  }));
  const summary = series.filter((s) => first.includes(s.id)).map((s) => `${s.name} ${s.now == null ? "no data" : `${s.now.toFixed(1)}%`}`).join(", ");

  return (
    <figure className={`mtrend${compact ? " compact" : ""}`}>
      <MetaTrendIsland game={game} unitWord={unitWord} metricWord={metricWord} bucket={trend.unit} keys={keys} totals={trend.totals}
        series={series} markers={markers} on={first} compact={compact}>
        <div className={`mt-plot${marks.length ? " has-marks" : ""}`} role="img" aria-label={`${label}. Latest: ${summary}.`}>
          <div className="mt-y" aria-hidden="true">
            {ticks.map((t) => <span key={t} style={{ bottom: `${(100 * t) / top}%` }}>{t}%</span>)}
          </div>
          <div className="mt-area">
            <svg className="mt-svg" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
              {ticks.map((t) => <line key={t} x1="0" x2="1000" y1={y(t)} y2={y(t)} className={t === 0 ? "mt-base" : "mt-grid"} vectorEffect="non-scaling-stroke" />)}
              {marks.map(({ c, pos }, i) => <line key={i} x1={1000 * pos} x2={1000 * pos} y1="0" y2="100" className={`mt-mark k-${c.kind}`} vectorEffect="non-scaling-stroke" />)}
              {[...series].reverse().map((s) => {
                const p = s.values.map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(2)}`)).filter(Boolean);
                return (
                  <g key={s.id} data-s={s.id} className={`mt-c${s.c}`} style={first.includes(s.id) ? undefined : { display: "none" }}>
                    {p.length > 1 && <polyline points={p.join(" ")} vectorEffect="non-scaling-stroke" />}
                    {n <= 60 && <path className="mt-pt" d={p.map((q) => `M${q}h0`).join("")} vectorEffect="non-scaling-stroke" />}
                  </g>
                );
              })}
            </svg>
            {marks.length > 0 && (
              <div className="mt-marks">
                {marks.map(({ c, pos }, i) => (
                  <button key={i} type="button" data-m={i} className={`mt-mlabel k-${c.kind} r${rows[i]}${pos > 0.85 ? " end" : ""}`} style={{ left: `${(100 * pos).toFixed(2)}%` }}
                    aria-label={`${KIND[c.kind] ?? c.kind}: ${c.title}, ${fmtDate(c.effective_on)}`}>
                    {KIND[c.kind] ?? c.kind}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="mt-x" aria-hidden="true">
            {xLabels(keys, trend.unit).map((l, i) => <span key={l.pos} className={i % 2 ? "odd" : undefined} style={{ left: `${(100 * l.pos).toFixed(2)}%` }}>{l.text}</span>)}
          </div>
        </div>
      </MetaTrendIsland>
    </figure>
  );
}
