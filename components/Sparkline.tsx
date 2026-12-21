import { sparkGeometry } from "@/lib/ratings-trend";

// Straight-line rating trend: no fill, last point a small square, peak in champion yellow.
export default function Sparkline({ values, width = 64, height = 18, label, className = "" }: {
  values: number[]; width?: number; height?: number; label?: string; className?: string;
}) {
  const g = sparkGeometry(values, width, height, 3);
  if (!g) return <span className={`spark spark-empty ${className}`} style={{ width, height }} aria-hidden="true" />;
  const sq = (p: readonly [number, number], s: number, cls: string) =>
    <rect className={cls} x={p[0] - s / 2} y={p[1] - s / 2} width={s} height={s} />;
  const peakIsLast = g.peakAt === values.length - 1;
  return (
    <svg className={`spark ${className}`} width={width} height={height} viewBox={`0 0 ${width} ${height}`}
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <polyline className="spark-line" points={g.points} fill="none" />
      {!peakIsLast && sq(g.peak, 4, "spark-peak")}
      {sq(g.last, 4, peakIsLast ? "spark-peak" : "spark-last")}
    </svg>
  );
}
