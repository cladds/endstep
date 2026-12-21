import { ImageResponse } from "next/og";
import { C, Frame, OG_CACHE, OG_SIZE, ogFonts } from "@/lib/og";
import { gameConfig } from "@/lib/games";
import { cachedGameFacts } from "@/lib/facts-cache";

export const runtime = "nodejs";
// rendered once a day at most; the CDN serves it (OG_CACHE) in between
export const revalidate = 86400;
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

// Share image for one game fact: /fab/facts/most-wins-calling/card.png (n is the fact's key).
export async function GET(_req: Request, { params }: { params: Promise<{ game: string; n: string }> }) {
  const { game, n } = await params;
  const facts = await cachedGameFacts(game).catch(() => []);
  const f = facts.find((x) => x.key === n);
  if (!f) return new Response("Not found", { status: 404 });
  const size = f.text.length > 150 ? 46 : f.text.length > 110 ? 54 : f.text.length > 70 ? 64 : 76;

  return new ImageResponse(
    (
      <Frame kicker={`${gameConfig(game).name} · ${f.category}`} url>
        <div style={{ display: "flex", fontFamily: "Condensed", fontSize: 26, letterSpacing: 3, color: C.red, textTransform: "uppercase" }}>Did you know</div>
        <div style={{ display: "flex", flex: 1, alignItems: "center" }}>
          <div style={{ display: "flex", fontFamily: "Display", fontSize: size, lineHeight: 1.05, textTransform: "uppercase" }}>{f.text}</div>
        </div>
        <div style={{ display: "flex", fontSize: 22, color: C.off }}>{`endstep.wiki${f.href.split("#")[0].split("?")[0]}`}</div>
      </Frame>
    ),
    { ...OG_SIZE, fonts: await ogFonts(), headers: OG_CACHE },
  );
}
