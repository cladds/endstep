import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import { supabaseServer } from "@/lib/supabase/server";
import { placementLabel } from "@/lib/types";
import LinksPanel from "@/components/LinksPanel";

export const dynamic = "force-dynamic";

type Params = Promise<{ slug: string }>;

export default async function PlayerPage({ params }: { params: Params }) {
  const { slug } = await params;
  const supabase = await supabaseServer();

  const { data: p } = await supabase.from("players").select("*").eq("slug", slug).is("deleted_at", null).maybeSingle();
  if (!p) notFound();

  const { data: results } = await supabase
    .from("results")
    .select("id, placement, placement_label, prize_usd, archetypes(slug, name, game_id), events!inner(slug, name, start_date, tier, game_id)")
    .eq("player_id", p.id)
    .is("deleted_at", null)
    .order("events(start_date)", { ascending: false });

  const tops = results?.filter((r: any) => r.placement != null && r.placement <= 8).length ?? 0;
  const wins = results?.filter((r: any) => r.placement === 1).length ?? 0;

  return (
    <div className="grid">
      <div>
        <h1>{p.name}</h1>
        <p className="meta">
          {p.real_name && `${p.real_name} · `}{p.country}
          {` · ${wins} ${wins === 1 ? "win" : "wins"} · ${tops} top 8${tops === 1 ? "" : "s"}`}
        </p>
        <p><Link href={`/edit/player/${p.id}`}>Edit</Link></p>
        {p.body_md && <section className="panel"><ReactMarkdown>{p.body_md}</ReactMarkdown></section>}
        <section className="panel">
          <h2>Results</h2>
          <table>
            <thead><tr><th>Date</th><th>Event</th><th>Place</th><th>Playing</th></tr></thead>
            <tbody>
              {results?.map((r: any) => (
                <tr key={r.id}>
                  <td>{r.events.start_date}</td>
                  <td><Link href={`/${r.events.game_id}/events/${r.events.slug}`}>{r.events.name}</Link></td>
                  <td>{placementLabel(r.placement, r.placement_label)}</td>
                  <td>{r.archetypes && <Link href={`/${r.archetypes.game_id}/archetypes/${r.archetypes.slug}`}>{r.archetypes.name}</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
      <LinksPanel kind="player" id={p.id} />
    </div>
  );
}
