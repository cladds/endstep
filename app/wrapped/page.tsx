import Link from "@/components/Link";
import { createClient } from "@supabase/supabase-js";

import { thisYear, topOfYear } from "@/lib/wrapped";
import WrappedSearch from "@/components/WrappedSearch";
import Flag from "@/components/Flag";

export const revalidate = 604800; // 7 days: these change only when a new event lands; edits purge straight away (lib/purge.ts)

const YEAR = thisYear();

export const metadata = {
  title: `Endstep Wrapped ${YEAR}`,
  description: `Your ${YEAR} in Flesh and Blood: events, top 8s, wins, match record and nemesis, with a card to share.`,
  alternates: { canonical: "/wrapped" },
};

export default async function WrappedLanding() {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const top = await topOfYear(supabase, YEAR, 10);
  return (
    <div>
      <p className="kicker">Season recap</p>
      <h1>Endstep Wrapped {YEAR}</h1>
      <WrappedSearch year={YEAR} />

      {top.length > 0 && (
        <>
          <h2>Most top 8s in {YEAR}</h2>
          <div className="table-wrap"><table>
            <thead><tr><th>#</th><th>Player</th><th>Top 8s</th><th>Wins</th><th></th></tr></thead>
            <tbody>{top.map((p, i) => (
              <tr key={p.slug}>
                <td className="meta">{i + 1}</td>
                <td><Flag code={p.country} /> <Link href={`/players/${p.slug}`}>{p.name}</Link></td>
                <td><strong>{p.tops}</strong></td>
                <td>{p.wins || ""}</td>
                <td><Link href={`/players/${p.slug}/wrapped/${YEAR}`}>Wrapped</Link></td>
              </tr>
            ))}</tbody>
          </table></div>
        </>
      )}
    </div>
  );
}
