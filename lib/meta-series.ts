// Meta trend series from archetype_daily rows: buckets (day, ISO week, month), share per archetype per
// bucket, and the start-to-end change. Pure, no "@/" imports, so lib/meta-series.test.ts runs under node.

export type DailyRow = { day: string; archetype_id: string | null; results: number; top8s: number };
export type Unit = "day" | "week" | "month";
export type Metric = "results" | "top8s";

export type TrendSeries = {
  id: string;
  /** share in percent per bucket, null where the bucket has no results at all */
  values: (number | null)[];
  counts: number[];
  total: number;
  /** share of the whole window, percent */
  share: number;
};
export type Trend = { unit: Unit; metric: Metric; keys: string[]; totals: number[]; total: number; series: TrendSeries[] };

const DAY = 864e5;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const ms = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);
export const addDays = (d: string, n: number) => iso(ms(d) + n * DAY);

/** Daily buckets up to a month, weekly up to ~3 months, monthly beyond (weekly over a year is too noisy). */
export function unitFor(days: number): Unit {
  if (!days || days > 120) return "month";
  return days <= 31 ? "day" : "week";
}

/** The bucket a day falls in: the day itself, the Monday of its ISO week, or the first of its month. */
export function bucketOf(day: string, unit: Unit): string {
  if (unit === "day") return day.slice(0, 10);
  if (unit === "month") return `${day.slice(0, 7)}-01`;
  const t = ms(day);
  const dow = (new Date(t).getUTCDay() + 6) % 7; // Monday 0
  return iso(t - dow * DAY);
}

/** Every bucket from the one holding `from` to the one holding `to`, inclusive, with no gaps. */
export function bucketRange(from: string, to: string, unit: Unit): string[] {
  const out: string[] = [];
  let k = bucketOf(from, unit);
  const end = bucketOf(to, unit);
  for (let guard = 0; k <= end && guard < 5000; guard++) {
    out.push(k);
    if (unit === "day") k = addDays(k, 1);
    else if (unit === "week") k = addDays(k, 7);
    else {
      const y = Number(k.slice(0, 4)), m = Number(k.slice(5, 7));
      k = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
    }
  }
  return out;
}

/** Smallest bucket worth a point: one full event's top 8, or a few events' worth of full standings. */
export const minSample = (m: Metric) => (m === "results" ? 32 : 8);

/**
 * Top 8 share when only top 8s are on record; share of every recorded placing when full standings
 * make up most of the window (at least three results per top 8), since weekly top 8 counts are small.
 */
export function pickMetric(rows: DailyRow[]): Metric {
  let r = 0, t = 0;
  for (const x of rows) if (x.archetype_id) { r += x.results; t += x.top8s; }
  return t > 0 && r >= 3 * t ? "results" : "top8s";
}

/**
 * Share per archetype per bucket over [since, until]. Rows with no archetype are left out of the
 * denominators too, matching the meta table. Buckets with fewer than `min` results in all get no point
 * (a lone skirmish would read as 0% or 100%). Series come sorted by their total, biggest first.
 */
export function buildTrend(rows: DailyRow[], opts: { since: string | null; until: string; unit: Unit; metric?: Metric; min?: number }): Trend {
  const metric = opts.metric ?? pickMetric(rows);
  const known = rows.filter((r) => r.archetype_id && r.day <= opts.until && (!opts.since || r.day >= opts.since) && r[metric] > 0);
  const first = opts.since ?? known.reduce((m, r) => (r.day < m ? r.day : m), opts.until);
  const keys = bucketRange(first, opts.until, opts.unit);
  const at = new Map(keys.map((k, i) => [k, i]));
  const totals = keys.map(() => 0);
  const by = new Map<string, number[]>();
  for (const r of known) {
    const i = at.get(bucketOf(r.day, opts.unit));
    if (i === undefined) continue;
    const n = r[metric];
    totals[i] += n;
    let c = by.get(r.archetype_id!);
    if (!c) { c = keys.map(() => 0); by.set(r.archetype_id!, c); }
    c[i] += n;
  }
  const total = totals.reduce((a, b) => a + b, 0);
  const series: TrendSeries[] = [...by.entries()].map(([id, counts]) => {
    const t = counts.reduce((a, b) => a + b, 0);
    return {
      id, counts, total: t, share: total ? (100 * t) / total : 0,
      values: counts.map((c, i) => (totals[i] && totals[i] >= (opts.min ?? 1) ? (100 * c) / totals[i] : null)),
    };
  }).sort((a, b) => b.total - a.total || a.id.localeCompare(b.id));
  return { unit: opts.unit, metric, keys, totals, total, series };
}

/** First and last points with data, and the change between them in percentage points. */
export function change(values: (number | null)[]): { first: number | null; last: number | null; delta: number | null } {
  const xs = values.filter((v): v is number => v != null);
  if (!xs.length) return { first: null, last: null, delta: null };
  const first = xs[0], last = xs[xs.length - 1];
  return { first, last, delta: xs.length > 1 ? last - first : null };
}

/** "+3.2 pts", "-0.4 pts", "0.0 pts" */
export const fmtPts = (d: number) => `${d > 0.05 ? "+" : d < -0.05 ? "-" : ""}${Math.abs(d).toFixed(1)} pts`;

/** A round axis top: the next 5 above the max (10 above 40), at least 5. */
export function niceMax(v: number): number {
  const step = v > 40 ? 10 : 5;
  return Math.max(step, Math.ceil((v + 0.0001) / step) * step);
}

/** Position of a date along the buckets, 0 at the first bucket's start and 1 at the last's. */
export function datePos(day: string, keys: string[]): number {
  if (keys.length < 2) return 0;
  const a = ms(keys[0]), b = ms(keys[keys.length - 1]);
  return (ms(day) - a) / (b - a);
}
