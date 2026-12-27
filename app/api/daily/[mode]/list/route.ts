import { NextResponse } from "next/server";
import { cardData, champData, cardLabel } from "@/lib/daily-data";
import { isMode } from "@/lib/daily";

// Autocomplete names for a mode, and nothing that hints at the answer. Same for everyone; CDN cached.
// card: [id, "Name (red)"] for every card and pitch. art: names (any pitch of the art counts). champion: [slug, name].
export async function GET(_req: Request, { params }: { params: Promise<{ mode: string }> }) {
  const { mode } = await params;
  if (!isMode(mode)) return NextResponse.json({ error: "unknown mode" }, { status: 404 });
  let list: [string, string][];
  if (mode === "champion") {
    const { champs } = await champData();
    const seen = new Map<string, number>();
    for (const c of champs) seen.set(c.name, (seen.get(c.name) ?? 0) + 1);
    list = champs.map((c) => [c.id, (seen.get(c.name) ?? 0) > 1 ? `${c.name} (${c.country ?? c.slug})` : c.name]);
  } else {
    const { cards } = await cardData();
    if (mode === "art") list = [...new Set(cards.map((c) => c.name))].sort().map((n) => [n, n]);
    else list = cards.map((c): [string, string] => [c.id, cardLabel(c)]).sort((a, b) => a[1].localeCompare(b[1]));
  }
  return NextResponse.json(list, {
    headers: { "cache-control": "public, max-age=3600", "netlify-cdn-cache-control": "public, durable, s-maxage=86400, stale-while-revalidate=86400" },
  });
}
