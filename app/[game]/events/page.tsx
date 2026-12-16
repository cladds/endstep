import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Events({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const supabase = await supabaseServer();
  const { data } = await supabase
    .from("events")
    .select("slug, name, tier, format, start_date, city, country, player_count")
    .eq("game_id", game)
    .is("deleted_at", null)
    .order("start_date", { ascending: false })
    .limit(200);

  return (
    <>
      <h1>Events</h1>
      <p><Link href="/edit/event/new">Add event</Link></p>
      <table>
        <thead><tr><th>Date</th><th>Event</th><th>Tier</th><th>Format</th><th>Players</th></tr></thead>
        <tbody>
          {data?.map((e) => (
            <tr key={e.slug}>
              <td>{e.start_date}</td>
              <td><Link href={`/${game}/events/${e.slug}`}>{e.name}</Link></td>
              <td>{e.tier}</td>
              <td>{e.format}</td>
              <td>{e.player_count ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
