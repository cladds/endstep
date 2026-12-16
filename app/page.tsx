import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Home() {
  const supabase = await supabaseServer();
  const { data: events } = await supabase
    .from("events")
    .select("slug, name, game_id, tier, start_date, city, country")
    .is("deleted_at", null)
    .order("start_date", { ascending: false })
    .limit(15);

  return (
    <>
      <h1>Who made the cut, and what they played.</h1>
      <p className="meta">Community-edited results for Flesh and Blood, with more games to come.</p>
      <section className="panel">
        <h2>Latest events</h2>
        <table>
          <thead><tr><th>Date</th><th>Event</th><th>Tier</th><th>Location</th></tr></thead>
          <tbody>
            {events?.map((e) => (
              <tr key={e.slug}>
                <td>{e.start_date ?? "-"}</td>
                <td><Link href={`/${e.game_id}/events/${e.slug}`}>{e.name}</Link></td>
                <td><span className="tag tier">{e.tier}</span></td>
                <td>{[e.city, e.country].filter(Boolean).join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!events?.length && <p className="meta">No events yet. <Link href="/edit/event/new">Add the first one.</Link></p>}
      </section>
    </>
  );
}
