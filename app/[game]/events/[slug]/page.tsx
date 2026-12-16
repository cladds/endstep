import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import { supabaseServer } from "@/lib/supabase/server";
import { placementLabel } from "@/lib/types";
import { prizeFor } from "@/lib/prize";
import { money } from "@/lib/country";
import LinksPanel from "@/components/LinksPanel";

export const dynamic = "force-dynamic";

type Params = Promise<{ game: string; slug: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { game, slug } = await params;
  const supabase = await supabaseServer();
  const { data } = await supabase.from("events").select("name").eq("game_id", game).eq("slug", slug).maybeSingle();
  return { title: data?.name ?? "Event" };
}

export default async function EventPage({ params }: { params: Params }) {
  const { game, slug } = await params;
  const supabase = await supabaseServer();

  const { data: event } = await supabase
    .from("events")
    .select("*, tiers(label), formats(label)")
    .eq("game_id", game)
    .eq("slug", slug)
    .is("deleted_at", null)
    .maybeSingle();
  if (!event) notFound();

  const { data: results } = await supabase
    .from("results")
    .select("id, placement, placement_label, wins, losses, draws, prize_usd, decklist_url, has_deck:deck->0, players(slug, name, country), archetypes(slug, name)")
    .eq("event_id", event.id)
    .is("deleted_at", null)
    .order("placement", { ascending: true, nullsFirst: false });

  const showPrize = (results ?? []).some((r: any) => prizeFor(r.prize_usd, r.placement, event.prize_payouts) > 0);

  return (
    <div className="grid">
      <div>
        <h1>{event.name}</h1>
        <p className="meta">
          <span className="tag tier">{event.tiers?.label ?? event.tier}</span> {event.format && <span className="tag format">{event.formats?.label ?? event.format}</span>}{" "}
          {event.start_date} {[event.city, event.country].filter(Boolean).join(", ")}
          {event.player_count ? ` · ${event.player_count} players` : ""}
          {event.is_verified ? " · checked against the official record" : ""}
        </p>
        <p><Link href={`/edit/event/${event.id}`}>Edit event</Link> · <Link href={`/edit/result/new?event=${event.id}`}>Add result</Link> · <Link href={`/${game}/events/${slug}/import`}>Import results</Link></p>

        <h2>Standings</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Place</th><th>Player</th><th>Playing</th><th>Record</th>{showPrize && <th className="num">Prize</th>}<th>Deck</th></tr></thead>
            <tbody>
              {results?.map((r: any) => (
                <tr key={r.id}>
                  <td><span className={r.placement === 1 ? "place champion" : "place"}>{placementLabel(r.placement, r.placement_label)}</span></td>
                  <td>{r.players ? <Link href={`/players/${r.players.slug}`}>{r.players.name}</Link> : "-"}</td>
                  <td>{r.archetypes ? <Link href={`/${game}/archetypes/${r.archetypes.slug}`}>{r.archetypes.name}</Link> : "-"}</td>
                  <td>{r.wins != null ? `${r.wins}-${r.losses ?? 0}${r.draws ? `-${r.draws}` : ""}` : "-"}</td>
                  {showPrize && <td className="num">{money(prizeFor(r.prize_usd, r.placement, event.prize_payouts))}</td>}
                  <td>{r.has_deck ? <Link href={`/${game}/decks/${r.id}`}>Decklist</Link> : r.decklist_url ? <a href={r.decklist_url} target="_blank" rel="noopener nofollow">Official list</a> : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!results?.length && <p className="meta">No results yet.</p>}

        {event.body_md && <section className="panel"><ReactMarkdown>{event.body_md}</ReactMarkdown></section>}
      </div>
      <div>
        <LinksPanel kind="event" id={event.id} />
      </div>
    </div>
  );
}
