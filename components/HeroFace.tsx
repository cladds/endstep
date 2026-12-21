import { cardImage } from "@/lib/cards";

// Square face crop of an archetype's (hero's) art, used next to every hero name.
// Stable interface for other components; the art agent may change how the image is sourced.
export type FaceHero = { name: string; slug?: string; cards?: { printings?: any } | null; image_url?: string | null };

export default function HeroFace({ hero, size = 24, className = "" }: { hero: FaceHero | null | undefined; size?: number; className?: string }) {
  const src = hero?.image_url ?? cardImage(hero?.cards?.printings ?? null);
  const style = { width: size, height: size };
  if (!src) return <span className={`hero-face hero-face-empty ${className}`} style={style} aria-hidden="true">{hero?.name?.[0] ?? ""}</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={`hero-face ${className}`} src={src} alt="" width={size} height={size} loading="lazy" decoding="async" style={style} />;
}
