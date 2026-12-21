// Display formatting shared by every page. Dates are UK style ("13 Dec 2026").
// Keep ISO dates for JSON-LD, ICS, URLs and data attributes; use these only for text people read.

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type D = string | null | undefined;

// "2026-12-13" or a full timestamp -> [2026, 12, 13], read straight from the string so time zones never shift the day
function parts(d: D): [number, number, number] | null {
  const m = d ? /^(\d{4})-(\d{2})-(\d{2})/.exec(d) : null;
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** "13 Dec 2026". Empty string for a missing or unreadable date. */
export function fmtDate(d: D): string {
  const p = parts(d);
  return p ? `${p[2]} ${MON[p[1] - 1]} ${p[0]}` : "";
}

/** "13 Dec", for lists where the year is obvious. */
export function fmtDay(d: D): string {
  const p = parts(d);
  return p ? `${p[2]} ${MON[p[1] - 1]}` : "";
}

/** "Dec 2026" */
export function fmtMonth(d: D): string {
  const p = parts(d);
  return p ? `${MON[p[1] - 1]} ${p[0]}` : "";
}

/** "11-13 Dec 2026", "30 Nov-2 Dec 2026", "30 Dec 2026-1 Jan 2027", or one date when start and end match. */
export function fmtDateRange(start: D, end?: D): string {
  const a = parts(start), b = parts(end);
  if (!a) return "";
  if (!b || (a[0] === b[0] && a[1] === b[1] && a[2] === b[2])) return fmtDate(start);
  if (a[0] !== b[0]) return `${fmtDate(start)}-${fmtDate(end)}`;
  if (a[1] !== b[1]) return `${fmtDay(start)}-${fmtDate(end)}`;
  return `${a[2]}-${fmtDate(end)}`;
}

/** 12345 -> "12,345" */
export const fmtNum = (n: number | null | undefined): string => (n == null ? "" : n.toLocaleString("en-GB"));
