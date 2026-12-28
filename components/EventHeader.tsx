import Link from "@/components/Link";
import HeroFace, { type FaceHero } from "@/components/HeroFace";
import Flag from "@/components/Flag";
import { countryName, money } from "@/lib/country";
import { fmtDateRange, fmtNum } from "@/lib/format";

type Winner = { wins: number | null; losses: number | null; draws: number | null; players: { slug: string; name: string; country: string | null } | null; archetypes: { slug: string; name: string } | null } | null;

// Event page header: a black scoreboard band with the tags, title, date and place, the big numbers,
// and the champion's plate in yellow.
export default function EventHeader({ game, event, rounds, winner, winnerFace }: {
  game: string; event: any; rounds: number; winner: Winner; winnerFace: FaceHero | null;
}) {
  const place = event.is_online ? "Online" : [event.city, event.country ? countryName(event.country) : null].filter(Boolean).join(", ");
  const nums: [string, string][] = [];
  if (event.player_count) nums.push(["Players", fmtNum(event.player_count)]);
  if (event.prize_pool) nums.push(["Prize pool", money(Number(event.prize_pool))]);
  if (rounds > 0) nums.push(["Swiss rounds", String(rounds)]);
  const rec = winner && winner.wins != null ? `${winner.wins}-${winner.losses ?? 0}${winner.draws ? `-${winner.draws}` : ""}` : null;
  return (
    <header className={`ev-head${winner?.players ? " has-winner" : ""}`}>
      <div className="ev-head-main">
        <div className="ev-kicker">
          <Link href={`/${game}/series/${event.tier}`} className="tag tier">{event.tiers?.label ?? event.tier}</Link>
          {event.format && <span className="tag format">{event.formats?.label ?? event.format}</span>}
          {event.is_verified && <span className="ev-checked">Checked against the official record</span>}
        </div>
        <h1>{event.name}</h1>
        <p className="ev-where">
          <span>{fmtDateRange(event.start_date, event.end_date)}</span>
          {place && <span>{!event.is_online && <Flag code={event.country} size={16} />} {place}</span>}
        </p>
        {nums.length > 0 && (
          <dl className="ev-nums">
            {nums.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
        )}
      </div>
      {winner?.players && (
        <Link href={`/players/${winner.players.slug}`} className="ev-winner">
          <span className="ev-winner-k">Champion</span>
          <span className="ev-winner-row">
            {(winnerFace || winner.archetypes) && <HeroFace hero={winnerFace ?? winner.archetypes} size={56} />}
            <span className="ev-winner-id">
              <span className="ev-winner-name">{winner.players.name} <Flag code={winner.players.country} size={16} /></span>
              {winner.archetypes && <span className="ev-winner-hero">{winner.archetypes.name}</span>}
            </span>
          </span>
          {rec && <span className="ev-winner-rec">{rec} Swiss</span>}
        </Link>
      )}
    </header>
  );
}
