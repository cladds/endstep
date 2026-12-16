import Link from "next/link";
import { flag, countryName, region, money, yearsActive } from "@/lib/country";
import { cardImage } from "@/lib/cards";

type Hero = { id: string; slug: string; name: string; game_id: string; cards?: { printings?: any[] } | null };

export default function PlayerInfobox(props: {
  name: string; realName?: string | null; country?: string | null; aliases: string[];
  years: number[]; winnings: number; signature: Hero[];
}) {
  const rows: [string, React.ReactNode][] = [];
  if (props.realName) rows.push(["Name", props.realName]);
  if (props.country) rows.push(["Nationality", <>{flag(props.country)} {countryName(props.country)}</>]);
  if (props.country) rows.push(["Region", region(props.country)]);
  if (props.years.length) rows.push(["Years active", yearsActive(props.years)]);
  if (props.aliases.length) rows.push(["Also listed as", props.aliases.join(", ")]);
  if (props.winnings > 0) rows.push(["Approx. total winnings", money(props.winnings)]);

  return (
    <aside className="infobox">
      <h3>{props.name}</h3>
      <dl>
        {rows.map(([k, v]) => (<div key={k}><dt>{k}</dt><dd>{v}</dd></div>))}
      </dl>
      {props.signature.length > 0 && (
        <>
          <h4>Signature heroes</h4>
          <div className="infobox-heroes">
            {props.signature.map((h) => {
              const img = cardImage(h.cards?.printings);
              return (
                <Link key={h.id} href={`/${h.game_id}/archetypes/${h.slug}`} title={h.name}>
                  {img ? <img src={img} alt={h.name} loading="lazy" /> : h.name}
                </Link>
              );
            })}
          </div>
        </>
      )}
    </aside>
  );
}
