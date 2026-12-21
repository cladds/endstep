// Pure helpers for hero art, shared by lib/art.ts, the crop script and tests. No JSON imports here:
// scripts run under plain node with --experimental-strip-types.
type Printing = {
  image_url?: string | null;
  foiling?: string | null;
  rarity?: string | null;
  art_variations?: string[] | null;
  edition?: string | null;
};

export type ArtEntry = { k: string; h: string }; // k = "fab/arakni-huntsman", h = content hash
export type ArtManifest = { v: 1; faces: Record<string, ArtEntry> };

export const FACE_SIZES = [96, 192] as const;
export const BANNER = { w: 900, h: 300 } as const;

const LSS_HOST = "legendstory-production-s3-public.s3.amazonaws.com";

/** Which game's art box a card scan uses, from its host. Null = unknown layout, no crop. */
export function artLayout(url: string | null | undefined): "fab" | "ptcg" | null {
  if (!url) return null;
  try {
    const h = new URL(url).hostname;
    if (h === LSS_HOST || h.endsWith("fabtcg.com")) return "fab";
    if (h === "images.pokemontcg.io" || h === "assets.tcgdex.net") return "ptcg";
  } catch { /* relative or bad url */ }
  return null;
}

/** Crop rectangles as fractions of the full card scan. Measured on 546x762 LSS scans and 734x1021 Pokémon scans. */
export const ART_BOX = {
  fab: { aspect: 546 / 762, face: { x: 0.26, y: 0.13, w: 0.48 }, banner: { x: 0.12, y: 0.175, w: 0.76 } },
  ptcg: { aspect: 734 / 1021, face: { x: 0.25, y: 0.15, w: 0.5 }, banner: { x: 0.06, y: 0.17, w: 0.88 } },
} as const;

/**
 * Smallest hotlinked scan that still fills a face of `size` CSS px at 2x: LSS serves cards/small
 * (about 12 KB) next to cards/large (about 70 KB); pokemontcg.io serves 86.png next to 86_hires.png.
 */
export function scanForSize(url: string, size: number): string {
  // LSS small is about 150 px wide (72 px of face); pokemontcg.io's plain png is 245 px wide (122 px of face)
  if (size <= 40 && artLayout(url) === "fab") return url.replace("/media/cards/large/", "/media/cards/small/");
  if (size <= 120 && /images\.pokemontcg\.io\/.+_hires\.png$/.test(url)) return url.replace(/_hires\.png$/, ".png");
  return url;
}

/** Inline style that turns a full scan inside a size x size box into a square crop of its art box. */
export function cropStyle(layout: "fab" | "ptcg", size: number) {
  const { aspect, face } = ART_BOX[layout];
  const w = size / face.w;
  return {
    width: Math.round(w), height: Math.round(w / aspect),
    style: { width: `${+(100 / face.w).toFixed(2)}%`, left: `${-+(face.x / face.w * 100).toFixed(2)}%`, top: `${-+(face.y / (face.w * aspect) * 100).toFixed(2)}%` },
  };
}

/**
 * The one printing used for a hero's art: a standard (non-foil) printing with the regular art, not a
 * promo, Marvel or alt-art, and not a card back. Falls back to the first printing with an image.
 */
export function canonicalPrinting<P extends Printing>(printings: P[] | null | undefined): P | null {
  const withImg = (printings ?? []).filter((p) => p?.image_url && !/_BACK\./i.test(p.image_url));
  if (!withImg.length) return null;
  const plain = (p: P) => !(p.art_variations?.length) && !["P", "V"].includes(p.rarity ?? "") && !/\/[A-Z]{2}_/.test(p.image_url!);
  return withImg.find((p) => plain(p) && (p.foiling ?? "S") === "S")
    ?? withImg.find(plain)
    ?? withImg[0];
}

/** Manifest key for a card scan URL: its file name without extension ("DYN113", "U-CRU076"). */
export function artKey(url: string): string {
  const path = url.split("?")[0];
  return path.slice(path.lastIndexOf("/") + 1).replace(/\.[a-z0-9]+$/i, "");
}

