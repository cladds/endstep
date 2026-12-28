import Link from "@/components/Link";
import { supabasePublic } from "@/lib/supabase/public";
import {countryName } from "@/lib/country";
import Flag from "@/components/Flag";
import { must } from "@/lib/must";

export const revalidate = 900;
export const metadata = { title: "TCG teams and testing groups", description: "Rosters for TCG teams and testing groups, and the top 8s their players made while on the team." };

export default async function Teams() {
  const supabase = supabasePublic();
  const { data: teams } = await must(supabase
    .from("teams")
    .select("id, slug, name, short_name, country, logo_url, disbanded_on, team_members(left_on, deleted_at)")
    .is("deleted_at", null)
    .order("name"), "teams");

  return (
    <>
      <h1>Teams</h1>
      <p className="meta"><Link href="/edit/team/new">Add a team</Link></p>
      {teams?.length ? (
        <div className="team-grid">
          {teams.map((t: any) => {
            const active = (t.team_members ?? []).filter((m: any) => !m.left_on && !m.deleted_at).length;
            return (
              <Link key={t.id} href={`/teams/${t.slug}`} className="team-card">
                {t.logo_url ? <img src={t.logo_url} alt="" loading="lazy" /> : <span className="team-tag">{t.short_name ?? t.name.slice(0, 3)}</span>}
                <span className="team-name">{t.name}</span>
                <span className="meta"><Flag code={t.country} /> {countryName(t.country)}{t.disbanded_on ? " · disbanded" : ` · ${active} active`}</span>
              </Link>
            );
          })}
        </div>
      ) : (
        <p className="meta">No teams yet. <Link href="/edit/team/new">Add the first one.</Link></p>
      )}
    </>
  );
}
