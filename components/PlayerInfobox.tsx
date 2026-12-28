import Link from "@/components/Link";
import Flag from "@/components/Flag";
import { countryName, region, money, yearsActive } from "@/lib/country";
import { fmtDate } from "@/lib/format";

type Team = { id: string; role: string; joined_on: string | null; left_on: string | null; teams: { slug: string; name: string } | null };

export default function PlayerInfobox(props: {
  name: string; realName?: string | null; country?: string | null; aliases: string[];
  playerId: string; born?: string | null; status?: string | null; teams: Team[];
  years: number[]; winnings: number;
}) {
  // photo and top heroes live in the page header (PlayerHeader)
  const rows: [string, React.ReactNode][] = [];
  const current = props.teams.find((t) => !t.left_on);
  if (props.realName) rows.push(["Name", props.realName]);
  if (props.born) rows.push(["Born", fmtDate(props.born)]);
  if (props.country) rows.push(["Nationality", <><Flag code={props.country} /> {countryName(props.country)}</>]);
  if (props.country) rows.push(["Region", region(props.country)]);
  if (props.status && props.status !== "active") rows.push(["Status", props.status[0].toUpperCase() + props.status.slice(1)]);
  if (current?.teams) rows.push(["Team", <Link href={`/teams/${current.teams.slug}`}>{current.teams.name}</Link>]);
  if (props.years.length) rows.push(["Years active", yearsActive(props.years)]);
  if (props.aliases.length) rows.push(["Also listed as", props.aliases.join(", ")]);
  if (props.winnings > 0) rows.push(["Approx. total winnings", money(props.winnings)]);

  return (
    <aside className="infobox">
      <h3>{props.name}</h3>
      <dl>
        {rows.map(([k, v]) => (<div key={k}><dt>{k}</dt><dd>{v}</dd></div>))}
      </dl>
      <h4>History</h4>
      {props.teams.length ? (
        <ul className="infobox-history">
          {props.teams.map((t) => (
            <li key={t.id}>
              <span className="meta">{fmtDate(t.joined_on) || "?"} to {fmtDate(t.left_on) || "now"}</span>
              {t.teams && <Link href={`/teams/${t.teams.slug}`}>{t.teams.name}</Link>}
            </li>
          ))}
        </ul>
      ) : <p className="meta infobox-note">No teams listed.</p>}
      <p className="meta infobox-note">
        <Link href={`/edit/team_member/new?player_id=${props.playerId}`}>+ Add to a team</Link>
      </p>
    </aside>
  );
}
