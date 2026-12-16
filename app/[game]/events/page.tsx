import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Events", description: "Flesh and Blood tournament results: World Championships, Pro Tours, Nationals, Callings, Battle Hardened and more." };

export default async function Events({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const supabase = await supabaseServer();
  const { data } = await supabase
    .from("events")
    .select("slug, name, tier, format, start_date, city, country, player_count, tiers(label), formats(label)")
    .eq("game_id", game)
    .is("deleted_at", null)
    .order("start_date", { ascending: false, nullsFirst: false })
    .limit(200);

  return (
    <>
      <h1>Events</h1>
      <p><Link href="/edit/event/new">Add event</Link></p>
      <div className="table-wrap">
      <table>
        <thead><tr><th>Date</th><th>Event</th><th>Tier</th><th>Format</th><th>Players</th></tr></thead>
        <tbody>
          {data?.map((e: any) => (
            <tr key={e.slug}>
              <td>{e.start_date}</td>
              <td><Link href={`/${game}/events/${e.slug}`}>{e.name}</Link></td>
              <td>{e.tiers?.label ?? e.tier}</td>
              <td>{e.formats?.label ?? e.format ?? ""}</td>
              <td>{e.player_count ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      {!data?.length && <p className="meta">No events yet.</p>}
    </>
  );
}
