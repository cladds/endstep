import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { supabasePublic } from "@/lib/supabase/public";

import { matchesFor, side, record } from "@/lib/h2h";
import { JsonLd, SITE, crumbs } from "@/lib/seo";
import { fmtDate } from "@/lib/format";
import Flag from "@/components/Flag";
import { must } from "@/lib/must";

export const revalidate = 604800; // 7 days: these change only when a new event lands; edits purge straight away (lib/purge.ts)
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

type Params = Promise<{ slug: string; other: string }>;

async function load(slug: string, other: string) {
  const supabase = supabasePublic();
  const { data: ps } = await must(supabase.from("players").select("id, slug, name, country").in("slug", [slug, other]).is("deleted_at", null), "players");
  const a = ps?.find((p) => p.slug === slug), b = ps?.find((p) => p.slug === other);
  if (!a || !b || a.id === b.id) return null;
  const matches = await matchesFor(supabase, a.id, b.id);
  return { a, b, matches, rec: record(matches.map((m) => side(m, a.id))) };
}

export async function generateMetadata({ params }: { params: Params }) {
  const { slug, other } = await params;
  const d = await load(slug, other);
  if (!d) return { title: "Head to head" };
  const title = `${d.a.name} vs ${d.b.name} head to head`;
  const description = d.matches.length
    ? `${d.a.name} and ${d.b.name} have played ${d.matches.length} tournament ${d.matches.length === 1 ? "match" : "matches"}. ${d.a.name} leads ${d.rec.text}.`.replace(/leads (\d+)-\1(-\d+)?\./, "They are level.")
    : `Head-to-head record between ${d.a.name} and ${d.b.name}.`;
  return { title, description, alternates: { canonical: `/players/${slug}/vs/${other}` }, robots: d.matches.length ? undefined : { index: false } };
}

export default async function VsPage({ params }: { params: Params }) {
  const { slug, other } = await params;
  const d = await load(slug, other);
  if (!d) notFound();
  const { a, b, matches, rec } = d;

  const person = (p: { slug: string; name: string }) => ({ "@type": "Person", name: p.name, url: `${SITE}/players/${p.slug}` });
  const path = `/players/${a.slug}/vs/${b.slug}`;
  return (
    <>
      <JsonLd data={{ "@context": "https://schema.org", "@type": "WebPage", name: `${a.name} vs ${b.name}`, url: `${SITE}${path}`, about: [person(a), person(b)] }} />
      <JsonLd data={crumbs([["Players", "/players"], [a.name, `/players/${a.slug}`], [`vs ${b.name}`, path]])} />
      <p className="kicker">Head to head</p>
      <h1>
        <Link href={`/players/${a.slug}`}><Flag code={a.country} /> {a.name}</Link> vs <Link href={`/players/${b.slug}`}><Flag code={b.country} /> {b.name}</Link>
      </h1>
      <div className="stats">
        <div className="stat"><span className="stat-num">{rec.w}</span><span className="label">{a.name} wins</span></div>
        <div className="stat"><span className="stat-num">{rec.l}</span><span className="label">{b.name} wins</span></div>
        {rec.d > 0 && <div className="stat"><span className="stat-num">{rec.d}</span><span className="label">Draws</span></div>}
        <div className="stat"><span className="stat-num">{matches.length}</span><span className="label">Matches</span></div>
      </div>

      {matches.length ? (
        <div className="table-wrap"><table>
          <thead><tr><th>Date</th><th>Event</th><th>Round</th><th>{a.name}</th><th>{b.name}</th><th>Winner</th></tr></thead>
          <tbody>{matches.map((m) => {
            const s = side(m, a.id);
            return (
              <tr key={m.id}>
                <td className="meta">{fmtDate(m.events.start_date)}</td>
                <td><Link href={`/${m.events.game_id}/events/${m.events.slug}`}>{m.events.name}</Link></td>
                <td className="meta">{m.stage === "top_cut" ? "Top cut" : `Round ${m.round}`}</td>
                <td>{s.hero?.name}</td>
                <td>{s.oppHero?.name}</td>
                <td><strong>{s.outcome === "W" ? a.name : s.outcome === "L" ? b.name : "Draw"}</strong></td>
              </tr>
            );
          })}</tbody>
        </table></div>
      ) : <p className="meta">No matches on record between these two yet. Round-by-round data only covers major Flesh and Blood events.</p>}
    </>
  );
}
