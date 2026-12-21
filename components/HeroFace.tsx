import { artLayout, cropStyle, heroScan, scanForSize, storedFace } from "@/lib/art";

// Square face crop of an archetype's (hero's) art, used next to every hero name.
// Stable interface for other components. Source order:
//   1. our stored crop (Flesh and Blood, scripts/art/crop-archetypes.ts, lib/art.ts)
//   2. a CSS crop of the hotlinked scan's art box (Pokémon, or FaB before crops are uploaded)
//   3. any other image as-is, cover-fitted
//   4. a flat placeholder with the first letter
// `image_url` may be a full card scan (what most callers pass) or a ready-made crop.
export type FaceHero = { name: string; slug?: string; cards?: { printings?: any } | null; image_url?: string | null };

export default function HeroFace({ hero, size = 24, className = "" }: { hero: FaceHero | null | undefined; size?: number; className?: string }) {
  const box = { width: size, height: size };
  const scan = heroScan(hero);
  const stored = storedFace(scan, size) ?? storedFace(hero?.image_url, size);
  /* eslint-disable @next/next/no-img-element */
  if (stored) return <img className={`hero-face ${className}`} src={stored} alt="" width={size} height={size} loading="lazy" decoding="async" style={box} />;
  const layout = artLayout(scan);
  if (scan && layout) {
    const c = cropStyle(layout, size);
    return (
      <span className={`hero-face hf-crop ${className}`} style={box} aria-hidden="true">
        <img src={scanForSize(scan, size)} alt="" width={c.width} height={c.height} loading="lazy" decoding="async" style={c.style} />
      </span>
    );
  }
  if (scan) return <img className={`hero-face ${className}`} src={scan} alt="" width={size} height={size} loading="lazy" decoding="async" style={box} />;
  return <span className={`hero-face hero-face-empty ${className}`} style={{ ...box, fontSize: Math.max(10, Math.round(size * 0.45)) }} aria-hidden="true">{hero?.name?.[0] ?? ""}</span>;
}
