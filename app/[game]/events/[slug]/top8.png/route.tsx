import { ImageResponse } from "next/og";
import { C, Frame, OG_CACHE, fit, ogFonts } from "@/lib/og";
import { NoTop8, eventTop8 } from "@/lib/og-top8";

export const runtime = "nodejs";
// rendered once a day at most; the CDN serves it (OG_CACHE) in between
export const revalidate = 86400;
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

// Square top 8 post (Instagram, Discord): same content as the link preview, stacked.
export async function GET(_req: Request, { params }: { params: Promise<{ game: string; slug: string }> }) {
  const { game, slug } = await params;
  const d = await eventTop8(game, slug, 240);
  if (!d.found) return new Response("Not found", { status: 404 });

  return new ImageResponse(
    (
      <Frame kicker={`${d.game} · ${d.tier}`} url>
        <div style={{ display: "flex", fontFamily: "Display", fontSize: d.name.length > 34 ? 58 : d.name.length > 24 ? 70 : 84, lineHeight: 1, textTransform: "uppercase" }}>{fit(d.name, 60)}</div>
        <div style={{ display: "flex", fontSize: 26, color: C.off, marginTop: 12 }}>{d.facts}</div>
        {d.top.length ? (
          <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 8, marginTop: 28, justifyContent: "flex-end" }}>
            {d.top.map((r, i) =>
              r.first ? (
                <div key={i} style={{ display: "flex", alignItems: "center", background: C.champion, color: C.black, borderRadius: 14, padding: "0 24px", height: 156, gap: 20, overflow: "hidden" }}>
                  <span style={{ fontFamily: "Display", fontSize: 44, width: 70 }}>{r.place}</span>
                  <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
                    <span style={{ fontFamily: "Display", fontSize: 56, lineHeight: 1, textTransform: "uppercase" }}>{fit(r.player, 26)}</span>
                    <span style={{ fontFamily: "Condensed", fontSize: 28, marginTop: 6 }}>{fit(r.deck, 40)}</span>
                  </div>
                  {d.winnerArt && <img src={d.winnerArt} width={100} height={140} style={{ borderRadius: 6 }} />}
                </div>
              ) : (
                <div key={i} style={{ display: "flex", alignItems: "center", background: C.rule, borderRadius: 10, padding: "0 24px", height: 78, gap: 20, fontSize: 32 }}>
                  <span style={{ fontFamily: "Condensed", color: C.off, width: 70 }}>{r.place}</span>
                  <span style={{ display: "flex", flex: 1 }}>{fit(r.player, 30)}</span>
                  <span style={{ fontFamily: "Condensed", color: C.off }}>{fit(r.deck, 30)}</span>
                </div>
              ),
            )}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "center", gap: 24 }}>
            <NoTop8 d={d} size={48} />
            {d.upcoming && <div style={{ display: "flex", fontSize: 32, color: C.off }}>Top 8 and decklists on endstep.wiki after the event.</div>}
          </div>
        )}
      </Frame>
    ),
    {
      width: 1080,
      height: 1080,
      fonts: await ogFonts(),
      headers: { "content-disposition": `inline; filename="${slug}-top8.png"`, ...OG_CACHE },
    },
  );
}
