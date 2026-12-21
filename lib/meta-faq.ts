// Text for the meta page FAQ, built from summary numbers. Pure, no "@/" imports, so
// lib/meta-faq.test.ts runs under node. Dates arrive already formatted. Each builder returns null when
// the data can't back an answer, and the page leaves that question out.

export type FaqItem = { q: string; a: string };
type Named = { name: string };

const num = (n: number) => n.toLocaleString("en-GB");
export const pct = (n: number, d: number) => `${d ? ((100 * n) / d).toFixed(1) : "0.0"}%`;

/** "A", "A and B", "A, B and C" */
export function listJoin(xs: string[]): string {
  if (xs.length < 2) return xs[0] ?? "";
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;

/** "What are the best <game> <units> right now?" from top 8 share, plus the best paper win rate if one qualifies. */
export function faqBest(i: {
  game: string; units: string; format: string; tiers: string; range: string; top8s: number;
  rows: (Named & { top8: number; wins: number })[];
  winRate?: (Named & { pct: number; n: number }) | null; minMatches?: number;
}): FaqItem | null {
  const rows = i.rows.filter((r) => r.top8 > 0).slice(0, 3);
  if (!rows.length || !i.top8s) return null;
  const [lead, ...rest] = rows;
  let a = `Going by ${i.format} top 8s at ${i.tiers} from ${i.range}: ${lead.name} with ${num(lead.top8)} of ${num(i.top8s)} (${pct(lead.top8, i.top8s)})`;
  if (lead.wins) a += ` and ${plural(lead.wins, "win", "wins")}`;
  if (rest.length) a += `, then ${listJoin(rest.map((r) => `${r.name} with ${num(r.top8)} (${pct(r.top8, i.top8s)})`))}`;
  a += ".";
  if (i.winRate) a += ` Of the ${i.units} with at least ${i.minMatches ?? 30} paper matches in that time, ${i.winRate.name} has the best win rate: ${i.winRate.pct.toFixed(1)}% over ${num(i.winRate.n)} matches.`;
  return { q: `What are the best ${i.game} ${i.units} right now?`, a };
}

/** "What is the most played <unit> in <format>?" by recorded results (every placing when we have them). */
export function faqMostPlayed(i: {
  unit: string; format: string; range: string; total: number; allPlacings: boolean;
  rows: (Named & { n: number })[];
}): FaqItem | null {
  const rows = i.rows.filter((r) => r.n > 0);
  if (!rows.length || !i.total) return null;
  const top = rows.filter((r) => r.n === rows[0].n);
  const what = i.allPlacings ? `${i.format} results` : `${i.format} top 8 finishes`;
  const lead = top.length > 1
    ? `${listJoin(top.map((r) => r.name))}, level on ${num(top[0].n)} each of the ${num(i.total)} ${what} we have from ${i.range}.`
    : `${top[0].name}, with ${num(top[0].n)} of the ${num(i.total)} ${what} we have from ${i.range} (${pct(top[0].n, i.total)}).`;
  const next = rows[top.length];
  let a = lead;
  if (next) a += ` Next is ${next.name} with ${num(next.n)}.`;
  if (i.allPlacings) a += " That counts every recorded placing, not only top 8s.";
  return { q: `What is the most played ${i.unit} in ${i.format}?`, a };
}

/** "Which <unit> has won the most majors this year?" from wins at major tiers, every format. */
export function faqMajors(i: { unit: string; year: number; tiers: string; rows: (Named & { wins: number })[]; events: number }): FaqItem | null {
  const rows = i.rows.filter((r) => r.wins > 0);
  const q = `Which ${i.unit} has won the most majors this year?`;
  if (!rows.length) return null;
  const top = rows.filter((r) => r.wins === rows[0].wins);
  const w = plural(top[0].wins, "major", "majors");
  let a = top.length > 1
    ? `${listJoin(top.map((r) => r.name))}, with ${w} each in ${i.year}.`
    : `${top[0].name}, with ${w} won in ${i.year}.`;
  const next = rows.slice(top.length, top.length + 2);
  if (next.length) a += ` Next ${next.length > 1 ? "are" : "is"} ${listJoin(next.map((r) => `${r.name} with ${num(r.wins)}`))}.`;
  a += ` Counted over ${plural(i.events, "major win", "major wins")} on record in ${i.year}, every format. Majors here means ${i.tiers}.`;
  return { q, a };
}

/** "How many <units> are in the <format> meta?" */
export function faqCount(i: { units: string; format: string; tiers: string; range: string; inTop8: number; inResults: number; allPlacings: boolean }): FaqItem | null {
  if (!i.inTop8 && !i.inResults) return null;
  let a = `${num(i.inTop8)} ${i.units} made a top 8 in ${i.format} at ${i.tiers} from ${i.range}.`;
  if (i.allPlacings && i.inResults > i.inTop8) a += ` ${num(i.inResults)} show up in recorded results at any placing.`;
  return { q: `How many ${i.units} are in the ${i.format} meta?`, a };
}

/** "How is this calculated?" */
export function faqMethod(i: { unit: string; asOf: string; hours?: number }): FaqItem {
  const a = [
    "From the tournament results on Endstep, each linked to where it was published.",
    `A ${i.unit}'s share is its top 8 finishes divided by all top 8 finishes in the same format, dates and event tiers. Change compares that share with the period before.`,
    "The trend chart uses every recorded placing when full standings make up most of the period, and top 8s otherwise.",
    "Win rates count paper tournament matches only. Online events, mirror matches and draws are left out.",
    `The numbers refresh every ${i.hours ?? 6} hours. These answers are as of ${i.asOf}.`,
  ].join(" ");
  return { q: "How is this calculated?", a };
}

/** schema.org FAQPage for the items shown. */
export const faqJsonLd = (items: FaqItem[]) => ({
  "@context": "https://schema.org", "@type": "FAQPage",
  mainEntity: items.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })),
});
