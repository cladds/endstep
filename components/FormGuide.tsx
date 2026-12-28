import Link from "@/components/Link";
import { fmtDate } from "@/lib/format";

export type FormResult = {
  id: string; placement: number | null; placement_label?: string | null;
  events: { slug: string; name: string; start_date: string | null; game_id: string };
};

const short = (p: number) => {
  const v = p % 100, s = ["th", "st", "nd", "rd"];
  return `${p}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

/** Last events as placement chips, oldest left, newest right. 1st yellow, top 8 red, the rest plain. */
export default function FormGuide({ results, max = 10 }: { results: FormResult[]; max?: number }) {
  const recent = results.filter((r) => r.placement != null).slice(0, max).reverse();
  if (recent.length < 3) return null;
  return (
    <div className="form-guide">
      <span className="ph-k">Last {recent.length}</span>
      <ol>
        {recent.map((r) => {
          const p = r.placement!;
          const tone = p === 1 ? "fg-win" : p <= 8 ? "fg-top" : "fg-out";
          return (
            <li key={r.id}>
              <Link href={`/${r.events.game_id}/events/${r.events.slug}`} className={`fg-chip ${tone}`}
                title={`${short(p)} at ${r.events.name}, ${fmtDate(r.events.start_date)}`}>{short(p)}</Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
