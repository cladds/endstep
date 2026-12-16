import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";
import { flag, countryName } from "@/lib/country";

export const dynamic = "force-dynamic";
export const metadata = { title: "Teams" };

export default async function Teams() {
  const supabase = await supabaseServer();
  const { data: teams } = await supabase
    .from("teams")
    .select("id, slug, name, short_name, country, logo_url, disbanded_on, team_members(left_on, deleted_at)")
    .is("deleted_at", null)
    .order("name");

  return (
    <>
      <h1>Teams</h1>
      <p className="meta">Teams, testing groups and sponsored squads. <Link href="/edit/team/new">Add a team</Link></p>
      {teams?.length ? (
        <div className="team-grid">
          {teams.map((t: any) => {
            const active = (t.team_members ?? []).filter((m: any) => !m.left_on && !m.deleted_at).length;
            return (
              <Link key={t.id} href={`/teams/${t.slug}`} className="team-card">
                {t.logo_url ? <img src={t.logo_url} alt="" loading="lazy" /> : <span className="team-tag">{t.short_name ?? t.name.slice(0, 3)}</span>}
                <span className="team-name">{t.name}</span>
                <span className="meta">{flag(t.country)} {countryName(t.country)}{t.disbanded_on ? " · disbanded" : ` · ${active} active`}</span>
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
