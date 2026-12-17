// Card image helpers. Images are the official LSS card scans linked from the-fab-cube data.

type Printing = { image_url?: string | null };

/** First printing with an image, preferring the most recent (last) printing. */
export function cardImage(printings: Printing[] | null | undefined): string | null {
  if (!printings?.length) return null;
  for (let i = printings.length - 1; i >= 0; i--) if (printings[i]?.image_url) return printings[i].image_url!;
  return null;
}

const PITCH_WORD = ["", "red", "yellow", "blue"];

/** URL slug for a card page: FaB uses name plus pitch colour ("snatch-red"); other games use the card id first ("me6-1-heracross"). */
export function cardSlug(game: string, c: { id: string; name: string; pitch?: number | null }): string {
  const base = slug(c.name);
  if (game === "fab") return c.pitch ? `${base}-${PITCH_WORD[c.pitch]}` : base;
  return `${c.id.toLowerCase()}-${base}`;
}
export const cardHref = (game: string, c: { id: string; name: string; pitch?: number | null }) => `/${game}/cards/${cardSlug(game, c)}`;
export const pitchWord = (p: number | null | undefined) => (p ? PITCH_WORD[p] : null);

function slug(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ð/g, "d").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
