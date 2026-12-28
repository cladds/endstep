import Link from "@/components/Link";
import HeroFace, { type FaceHero } from "@/components/HeroFace";

export type Trophy = {
  id: string;
  archetypes: (FaceHero & { name: string }) | null;
  events: { slug: string; name: string; start_date: string | null; game_id: string };
};

/** Major wins, newest first: hero face, event name, year. */
export default function Trophies({ wins, max = 6 }: { wins: Trophy[]; max?: number }) {
  if (!wins.length) return null;
  const more = wins.length - max;
  return (
    <div className="trophies">
      <span className="ph-k">Major titles <b>{wins.length}</b></span>
      <ul>
        {wins.slice(0, max).map((w) => (
          <li key={w.id}>
            <Link href={`/${w.events.game_id}/events/${w.events.slug}`} title={w.archetypes?.name ?? undefined}>
              <HeroFace hero={w.archetypes} size={28} />
              <span className="tr-name">{w.events.name}</span>
            </Link>
          </li>
        ))}
        {more > 0 && <li className="tr-more"><a href="#results">+{more} more</a></li>}
      </ul>
    </div>
  );
}
