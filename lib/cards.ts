// Card image helpers. Images are the official LSS card scans linked from the-fab-cube data.

type Printing = { image_url?: string | null };

/** First printing with an image, preferring the most recent (last) printing. */
export function cardImage(printings: Printing[] | null | undefined): string | null {
  if (!printings?.length) return null;
  for (let i = printings.length - 1; i >= 0; i--) if (printings[i]?.image_url) return printings[i].image_url!;
  return null;
}
