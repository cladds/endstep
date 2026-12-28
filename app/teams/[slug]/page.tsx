import Link from "@/components/Link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import { supabasePublic } from "@/lib/supabase/public";
import {countryName } from "@/lib/country";
import { placementLabel } from "@/lib/types";
import LinksPanel from "@/components/LinksPanel";
import { JsonLd, SITE, crumbs } from "@/lib/seo";
import { fmtDate } from "@/lib/format";
import { unitFor } from "@/lib/games";
import Flag from "@/components/Flag";
import HeroFace from "@/components/HeroFace";
import { must } from "@/lib/must";

export const revalidate = 604800; // 7 days: these change only when a new event lands; edits purge straight away (lib/purge.ts)
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { slug } = await params;
  const supabase = supabasePublic();
  const { data } = await must(supabase.from("teams").select("name").eq("slug", slug).maybeSingle(), "team");
  return { title: data?.name ?? "Team" };
}

const ROLE: Record<string, string> = { player: "Player", captain: "Captain", coach: "Coach", manager: "Manager", content: "Content creator", other: "Other" };

export default async function TeamPage({ params }: { params: Params }) {
  const { slug } = await params;
  const supabase = supabasePublic();
  const { data: t } = await must(supabase.from("teams").select("*").eq("slug", slug).is("deleted_at", null).maybeSingle(), "team");
  if (!t) notFound();

  const { data: members } = await must(supabase
    .from("team_members")
    .select("id, role, joined_on, left_on, player_id, players(slug, name, country)")
    .eq("team_id", t.id)
    .is("deleted_at", null)
    .order("joined_on", { ascending: true, nullsFirst: true }), "team members");
  const current = (members ?? []).filter((m: any) => !m.left_on);
  const former = (members ?? []).filter((m: any) => m.left_on);

  // results members earned while on the team
  const ids = (members ?? []).map((m: any) => m.player_id);
  const { data: rows } = ids.length ? await must(supabase
    .from("results")
    .select("id, player_id, placement, placement_label, players(slug, name), archetypes(slug, name, game_id, cards(printings)), events!inner(slug, name, start_date, game_id, deleted_at)")
    .in("player_id", ids)
    .is("deleted_at", null)
    .is("events.deleted_at", null)
    .lte("placement", 8), "team results") : { data: [] as any[] };
  const during = (rows ?? []).filter((r: any) => (members ?? []).some((m: any) =>
    m.player_id === r.player_id && (!m.joined_on || r.events.start_date >= m.joined_on) && (!m.left_on || r.events.start_date <= m.left_on)))
    .sort((a: any, b: any) => b.events.start_date.localeCompare(a.events.start_date));
  const wins = during.filter((r: any) => r.placement === 1).length;

  const roster = (list: any[], showLeft: boolean) => (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Player</th><th>Role</th><th>Joined</th>{showLeft && <th>Left</th>}</tr></thead>
        <tbody>
          {list.map((m) => (
            <tr key={m.id}>
              <td><Flag code={m.players?.country} /> <Link href={`/players/${m.players?.slug}`}>{m.players?.name}</Link></td>
              <td>{ROLE[m.role] ?? m.role}</td>
              <td className="meta">{fmtDate(m.joined_on)}</td>
              {showLeft && <td className="meta">{fmtDate(m.left_on)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="grid">
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "SportsTeam", name: t.name, url: `${SITE}/teams/${t.slug}`,
        ...(t.logo_url ? { logo: t.logo_url } : {}), ...(t.founded_on ? { foundingDate: t.founded_on } : {}),
        ...(current.length ? { athlete: current.filter((m: any) => m.players).map((m: any) => ({ "@type": "Person", name: m.players.name, url: `${SITE}/players/${m.players.slug}` })) } : {}),
      }} />
      <JsonLd data={crumbs([["Teams", "/teams"], [t.name, `/teams/${t.slug}`]])} />
      <div>
        <p className="kicker"><Flag code={t.country} /> {countryName(t.country) || "Team"}</p>
        <h1>{t.name}</h1>
        <p className="meta">
          <Link href={`/edit/team/${t.id}`}>Edit</Link> · <Link href={`/edit/team_member/new?team_id=${t.id}`}>Add a member</Link>
        </p>
        <div className="stats">
          <div className="stat"><span className="stat-num">{current.length}</span><span className="label">Active members</span></div>
          <div className={wins ? "stat stat-gold" : "stat"}><span className="stat-num">{wins}</span><span className="label">Wins as a team</span></div>
          <div className="stat"><span className="stat-num">{during.length}</span><span className="label">Top 8s as a team</span></div>
        </div>
        {t.body_md && <section className="panel"><ReactMarkdown>{t.body_md}</ReactMarkdown></section>}

        <h2>Roster</h2>
        {current.length ? roster(current, false) : <p className="meta">No active members listed.</p>}
        {former.length > 0 && (<><h2>Former members</h2>{roster(former, true)}</>)}

        {during.length > 0 && (
          <>
            <h2>Top 8s while on the team</h2>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Date</th><th>Event</th><th>Place</th><th>Player</th><th>{unitFor(during.map((r: any) => r.events.game_id))}</th></tr></thead>
                <tbody>
                  {during.slice(0, 50).map((r: any) => (
                    <tr key={r.id} className={r.placement === 1 ? "row-win" : undefined}>
                      <td className="meta">{fmtDate(r.events.start_date)}</td>
                      <td><Link href={`/${r.events.game_id}/events/${r.events.slug}`}>{r.events.name}</Link></td>
                      <td><strong>{placementLabel(r.placement, r.placement_label)}</strong></td>
                      <td><Link href={`/players/${r.players?.slug}`}>{r.players?.name}</Link></td>
                      <td>{r.archetypes && <Link href={`/${r.archetypes.game_id}/archetypes/${r.archetypes.slug}`} className="hero-chip"><HeroFace hero={r.archetypes} size={24} /><span>{r.archetypes.name}</span></Link>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
      <div>
        <aside className="infobox">
          {t.logo_url && <img src={t.logo_url} alt="" className="infobox-photo" />}
          <h3>{t.name}</h3>
          <dl>
            {t.short_name && <div><dt>Tag</dt><dd>{t.short_name}</dd></div>}
            {t.country && <div><dt>Location</dt><dd><Flag code={t.country} /> {countryName(t.country)}</dd></div>}
            {t.founded_on && <div><dt>Founded</dt><dd>{fmtDate(t.founded_on)}</dd></div>}
            {t.disbanded_on && <div><dt>Disbanded</dt><dd>{fmtDate(t.disbanded_on)}</dd></div>}
          </dl>
        </aside>
        <LinksPanel kind="team" id={t.id} />
      </div>
    </div>
  );
}
