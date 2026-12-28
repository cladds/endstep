import Link from "@/components/Link";
import type { Fact } from "@/lib/facts";

export type Callout = { label: string; num: string; text: string; href?: string };

// Big-number tiles under the event header. The upset comes from the facts table (worked out offline);
// the rest are counts the page already has in hand.
export default function EventCallouts({ items }: { items: Callout[] }) {
  if (!items.length) return null;
  return (
    <ul className="ev-callouts">
      {items.map((c) => (
        <li key={c.label}>
          <span className="ev-callout-k">{c.label}</span>
          <span className="ev-callout-num">{c.num}</span>
          <span className="ev-callout-text">{c.href ? <Link href={c.href}>{c.text}</Link> : c.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** The biggest rating upset fact as a tile: the points gap as the number, who beat whom as the line. */
export function upsetCallout(facts: Fact[]): Callout | null {
  const f = facts.find((x) => x.kind === "rating-upset");
  if (!f) return null;
  const m = /^Biggest upset by rating: (.+?) in (.+?), a gap of (\d+) points/.exec(f.text);
  if (!m) return null;
  return { label: "Biggest upset", num: `${m[3]} pts`, text: `${m[1]} in ${m[2]}`, href: f.href };
}

/** The field's most played hero or deck from the facts table: share of the field as the number. */
export function mostPlayedCallout(facts: Fact[], unit: string): Callout | null {
  const f = facts.find((x) => x.kind === "field-most-played");
  const m = f && /^(.+?) was the most played \S+ here: ([\d,]+) of ([\d,]+) players/.exec(f.text);
  if (!f || !m) return null;
  const n = Number(m[2].replace(/,/g, "")), of = Number(m[3].replace(/,/g, ""));
  if (!of) return null;
  const share = (100 * n) / of;
  return { label: "Most played", num: `${share.toFixed(share < 10 ? 1 : 0)}%`, text: `${m[1]}, ${n.toLocaleString("en-GB")} of ${of.toLocaleString("en-GB")} with a known ${unit}`, href: f.href };
}
