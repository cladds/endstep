// Hero art: square face crops and wide banners for archetypes.
//
// Flesh and Blood crops are made by scripts/art/crop-archetypes.ts and stored in Supabase Storage
// (public bucket "art"), or under public/art/ when run locally (gitignored). LSS's asset terms allow
// card images in card databases and fan sites; see docs/DATA.md "Hero art". Pokémon images are not
// copied (no image licence from TPCi): they stay hotlinked and are cropped in CSS.
//
// lib/art-manifest.json maps the basename of a card scan URL to the stored crop. It is small and
// safe to bundle in client components. NEXT_PUBLIC_ART_BASE turns stored crops on:
//   production: https://obvrbaratzkcctwjnoop.supabase.co/storage/v1/object/public/art
//   local:      /art   (after running the crop script without --upload)
// Unset, every face falls back to the CSS crop of the hotlinked scan.
import manifest from "./art-manifest.json";
import { artKey, artLayout, canonicalPrinting, type ArtEntry, type ArtManifest } from "./art-core";
export * from "./art-core";

function base(): string | null {
  const b = process.env.NEXT_PUBLIC_ART_BASE;
  return b ? b.replace(/\/$/, "") : null;
}

function entry(src: string | null | undefined, m: ArtManifest = manifest as ArtManifest): ArtEntry | null {
  if (!src || artLayout(src) !== "fab") return null;
  return m.faces[artKey(src)] ?? null;
}

/** Stored square face crop for a card scan, or null when there is none. */
export function storedFace(src: string | null | undefined, size: number, m?: ArtManifest): string | null {
  const b = base();
  const e = entry(src, m);
  if (!b || !e) return null;
  const px = size <= 48 ? 96 : 192;
  return `${b}/${e.k}-${e.h}-${px}.webp`;
}

/** Stored wide banner (BANNER.w x BANNER.h) for a card scan, or null. */
export function storedBanner(src: string | null | undefined, m?: ArtManifest): string | null {
  const b = base();
  const e = entry(src, m);
  if (!b || !e) return null;
  return `${b}/${e.k}-${e.h}-banner.webp`;
}

/** The scan to crop for a hero: the canonical printing when printings are known, else the given url. */
export function heroScan(hero: { image_url?: string | null; cards?: { printings?: any } | null } | null | undefined): string | null {
  const p = canonicalPrinting(hero?.cards?.printings ?? null);
  return p?.image_url ?? hero?.image_url ?? null;
}

let bySlug: Map<string, ArtEntry> | null = null;
/**
 * Stored face crop by archetype slug, for heroes loaded without card printings (opponents in match
 * rows). Crops are keyed `fab/<archetype slug>`, so this costs no database read. Null without one.
 */
export function storedFaceBySlug(game: string, slug: string | null | undefined, size: number): string | null {
  const b = base();
  if (!b || !slug) return null;
  bySlug ??= new Map(Object.values((manifest as ArtManifest).faces).map((e) => [e.k, e]));
  const e = bySlug.get(`${game}/${slug}`);
  return e ? `${b}/${e.k}-${e.h}-${size <= 48 ? 96 : 192}.webp` : null;
}
