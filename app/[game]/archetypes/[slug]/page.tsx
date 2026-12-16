import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import { supabaseServer } from "@/lib/supabase/server";
import { placementLabel } from "@/lib/types";
import LinksPanel from "@/components/LinksPanel";
import AdSlot from "@/components/AdSlot";
import BuyLinks from "@/components/BuyLinks";

export const dynamic = "force-dynamic";

type Params = Promise<{ game: string; slug: string }>;

export default async function ArchetypePage({ params }: { params: Params }) {
  const { game, slug } = await params;
  const supabase = await supabaseServer();

  const { data: a } = await supabase
    .from("archetypes")
    .select("*")
    .eq("game_id", game)
    .eq("slug", slug)
    .is("deleted_at", null)
    .maybeSingle();
  if (!a) notFound();

  const { data: results } = await supabase
    .from("results")
    .select("id, placement, placement_label, players(slug, name), events!inner(slug, name, start_date, tier)")
    .eq("archetype_id", a.id)
    .is("deleted_at", null)
    .order("placement", { ascending: true })
    .limit(100);

  const { data: legality } = await supabase
    .from("archetype_legality")
    .select("status, formats(id, label), legality_statuses(label, sort)")
    .eq("archetype_id", a.id);
  // a missing lookup row must never break the page: fall back to the raw status id
  const formats = (legality ?? [])
    .filter((l: any) => l.formats && l.status !== "not_legal")
    .map((l: any) => ({ ...l, legality_statuses: l.legality_statuses ?? { label: l.status, sort: 99 } }))
    .sort((x: any, y: any) => x.legality_statuses.sort - y.legality_statuses.sort);

  return (
    <div className="grid">
      <div>
        <h1>{a.name}</h1>
        {formats.length > 0 && (
          <p className="meta" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {formats.map((l: any) => (
              <span key={l.formats.id} className={`tag${l.status === "legal" ? " format" : ""}`}>
                {l.formats.label}{l.status === "legal" ? "" : `: ${l.legality_statuses.label}`}
              </span>
            ))}
          </p>
        )}
        <p><Link href={`/edit/archetype/${a.id}`}>Edit</Link></p>
        {a.body_md && <section className="panel"><ReactMarkdown>{a.body_md}</ReactMarkdown></section>}
        <section className="panel">
          <h2>Results</h2>
          <table>
            <thead><tr><th>Date</th><th>Event</th><th>Place</th><th>Player</th></tr></thead>
            <tbody>
              {results?.map((r: any) => (
                <tr key={r.id}>
                  <td>{r.events.start_date}</td>
                  <td><Link href={`/${game}/events/${r.events.slug}`}>{r.events.name}</Link></td>
                  <td>{placementLabel(r.placement, r.placement_label)}</td>
                  <td>{r.players && <Link href={`/players/${r.players.slug}`}>{r.players.name}</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
      <div>
        <BuyLinks query={a.name} from={`/${game}/archetypes/${slug}`} />
        <LinksPanel kind="archetype" id={a.id} />
        <AdSlot id="hero-side" size="rectangle" />
      </div>
    </div>
  );
}
