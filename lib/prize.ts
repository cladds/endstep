// Prize payouts on events: [{ from, to, usd }]. An explicit prize on the result wins.
export type Payout = { from: number; to: number; usd: number };

export function prizeFor(prize: number | string | null | undefined, place: number | null, payouts: Payout[] | null | undefined): number {
  if (prize != null && prize !== "") return Number(prize) || 0;
  if (place == null || !Array.isArray(payouts)) return 0;
  return payouts.find((b) => place >= b.from && place <= b.to)?.usd ?? 0;
}

/** "1:10000, 2:4000, 3-4:2500, 5-8:1250" <-> payouts */
export function parsePayouts(text: string): Payout[] | null {
  const out: Payout[] = [];
  for (const part of text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:\s*-\s*(\d+))?\s*[:=]\s*\$?([\d,.]+)$/);
    if (!m) throw new Error(`Can't read prize "${part}". Use place:amount, e.g. 1:10000, 3-4:2500`);
    out.push({ from: Number(m[1]), to: Number(m[2] ?? m[1]), usd: Number(m[3].replace(/,/g, "")) });
  }
  return out.length ? out : null;
}

export function formatPayouts(p: Payout[] | null | undefined): string {
  return Array.isArray(p) ? p.map((b) => `${b.from === b.to ? b.from : `${b.from}-${b.to}`}:${b.usd}`).join(", ") : "";
}
