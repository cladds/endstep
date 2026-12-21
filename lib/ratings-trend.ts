// Movement on the ratings board: rank change against 30 days ago and sparkline points.
// Pure functions, shared by RatingsBoard, RatingBadge and scripts/compute-ratings.ts.

export const TREND_DAYS = 30;
export const SPARK_POINTS = 12;

/** The date TREND_DAYS before `now`, as YYYY-MM-DD. */
export function cutoffDate(now: Date = new Date(), days = TREND_DAYS): string {
  return new Date(now.getTime() - days * 86400000).toISOString().slice(0, 10);
}

/**
 * Rank change for each row of a board, best first. `old` is a sortable key from 30 days ago
 * (a global rank, lower is better), null when the row wasn't on the board then.
 * Old ranks are re-numbered inside this board, so a country page compares country ranks.
 * Returns places gained (positive = up), or null for a new entry.
 */
export function rankMoves(old: (number | null)[]): (number | null)[] {
  const was = old
    .map((o, i) => ({ o, i }))
    .filter((x): x is { o: number; i: number } => x.o != null)
    .sort((a, b) => a.o - b.o || a.i - b.i);
  const before = new Map(was.map((x, k) => [x.i, k + 1]));
  return old.map((_, i) => (before.has(i) ? before.get(i)! - (i + 1) : null));
}

/** Global ranks from ratings (higher is better); null ratings stay unranked. */
export function ranksFrom(ratings: (number | null)[]): (number | null)[] {
  const order = ratings
    .map((r, i) => ({ r, i }))
    .filter((x): x is { r: number; i: number } => x.r != null)
    .sort((a, b) => b.r - a.r || a.i - b.i);
  const out: (number | null)[] = ratings.map(() => null);
  order.forEach((x, k) => { out[x.i] = k + 1; });
  return out;
}

/** The last n ratings in date order, for a sparkline. */
export function sparkSeries(hist: { rating: number | string; played_on: string | null }[], n = SPARK_POINTS): number[] {
  return [...hist]
    .sort((a, b) => (a.played_on ?? "").localeCompare(b.played_on ?? ""))
    .slice(-n)
    .map((h) => Number(h.rating));
}

/** Polyline points for a sparkline in a w×h box with `pad` inset, plus the peak and last positions. */
export function sparkGeometry(values: number[], w: number, h: number, pad = 2) {
  if (values.length < 2) return null;
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1;
  const x = (i: number) => pad + (i * (w - 2 * pad)) / (values.length - 1);
  const y = (v: number) => (hi === lo ? h / 2 : pad + ((hi - v) * (h - 2 * pad)) / span);
  const pts = values.map((v, i) => [Number(x(i).toFixed(1)), Number(y(v).toFixed(1))] as const);
  const peakAt = values.lastIndexOf(hi);
  return { points: pts.map((p) => p.join(",")).join(" "), peak: pts[peakAt], last: pts[pts.length - 1], peakAt };
}
