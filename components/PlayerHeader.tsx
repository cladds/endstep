import Link from "@/components/Link";
import Flag from "@/components/Flag";
import HeroFace, { type FaceHero } from "@/components/HeroFace";
import RatingBadge from "@/components/RatingBadge";
import FormGuide, { type FormResult } from "@/components/FormGuide";
import Trophies, { type Trophy } from "@/components/Trophies";
import ShareButton from "@/components/ShareButton";
import { countryName } from "@/lib/country";

type HeroTile = { hero: FaceHero & { id: string; slug: string; game_id: string }; n: number; wins: number; tops: number };

const initials = (name: string) => {
  const w = name.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? "") + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase() || "?";
};

/** Player plate: photo or monogram, flag, team, rating, form, titles, top heroes, compare and share. */
export default function PlayerHeader(props: {
  player: { id: string; slug: string; name: string; country: string | null; photo_url: string | null; claimed_by: string | null };
  team: { slug: string; name: string } | null;
  ratingGame: string | null; trend: number[];
  results: FormResult[]; majorWins: Trophy[]; heroes: HeroTile[]; heroLabel: string;
  meta: React.ReactNode;
}) {
  const p = props.player;
  return (
    <header className="ph">
      <div className="ph-top">
        <div className="ph-plate">
          {p.photo_url
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={p.photo_url} alt={p.name} width={120} height={120} fetchPriority="high" />
            : <span className="ph-mono" aria-hidden="true">{initials(p.name)}</span>}
        </div>
        <div className="ph-id">
          <p className="ph-kicker">
            {p.country ? <><Flag code={p.country} size={18} /> {countryName(p.country)}</> : "Player"}
            {props.team && <> · <Link href={`/teams/${props.team.slug}`}>{props.team.name}</Link></>}
          </p>
          <h1>{p.name}{p.claimed_by && <span className="verified" title="Verified: this player has claimed their profile" aria-label="Verified">✓</span>}</h1>
          <div className="meta ph-meta">{props.meta}</div>
          <div className="ph-actions">
            <Link href={`/players/${p.slug}/vs`} className="ph-btn">
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M1 4h10M8 1l3 3-3 3M13 10H3M6 7l-3 3 3 3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" /></svg>
              Compare
            </Link>
            <ShareButton path={`/players/${p.slug}`} title={`${p.name} on Endstep`} />
          </div>
        </div>
        {props.ratingGame && <RatingBadge game={props.ratingGame} playerId={p.id} trend={props.trend} />}
      </div>

      <div className="ph-strips">
        <FormGuide results={props.results} />
        <Trophies wins={props.majorWins} />
      </div>

      {props.heroes.length > 0 && (
        <div className="ph-heroes">
          <span className="ph-k">{props.heroLabel}</span>
          <ul>
            {props.heroes.map(({ hero, n, wins, tops }) => (
              <li key={hero.id}>
                <Link href={`/${hero.game_id}/archetypes/${hero.slug}`}>
                  <HeroFace hero={hero} size={48} />
                  <span className="phh-txt">
                    <span className="phh-name">{hero.name}</span>
                    <span className="phh-n"><b>{n}</b> {n === 1 ? "event" : "events"}{tops ? <> · <b>{tops}</b> T8</> : null}{wins ? <> · <b className="phh-w">{wins}</b> W</> : null}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </header>
  );
}
