import { ImageResponse } from "next/og";
import { C, Frame, OG_CACHE, OG_SIZE, fit, ogFonts } from "@/lib/og";
import { NoTop8, eventTop8, short } from "@/lib/og-top8";

export const runtime = "nodejs";
// rendered once a day at most; the CDN serves it (OG_CACHE) in between
export const revalidate = 86400;
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Event results on Endstep";

// Share image for an event: winner with card art, the top 8, and the top 8's deck split.
// The square post version lives at ./top8.png.
export default async function Image({ params }: { params: Promise<{ game: string; slug: string }> }) {
  const { game, slug } = await params;
  const d = await eventTop8(game, slug);
  const winner = d.top.find((r) => r.first);
  const split = new Map<string, number>();
  for (const r of d.top) if (r.deck) split.set(short(r.deck), (split.get(short(r.deck)) ?? 0) + 1);
  const bars = [...split.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const rest = d.top.filter((r) => r !== winner);

  return new ImageResponse(
    (
      <Frame kicker={`${d.game} · ${d.tier}`} url>
        <div style={{ display: "flex", fontFamily: "Display", fontSize: d.name.length > 30 ? 60 : 76, lineHeight: 1, textTransform: "uppercase" }}>{fit(d.name, 44)}</div>
        <div style={{ display: "flex", fontSize: 24, color: C.off, marginTop: 10 }}>{d.facts}</div>
        <div style={{ display: "flex", flex: 1, gap: 28, marginTop: 28 }}>
          {winner ? (
            <div style={{ display: "flex", background: C.champion, color: C.black, borderRadius: 16, padding: "22px 26px", width: 560, gap: 20, overflow: "hidden", alignItems: "center" }}>
              <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
                <span style={{ fontFamily: "Condensed", fontSize: 20, letterSpacing: 2 }}>CHAMPION</span>
                <span style={{ fontFamily: "Display", fontSize: 54, lineHeight: 1, marginTop: 8, textTransform: "uppercase" }}>{fit(winner.player, 22)}</span>
                <span style={{ fontFamily: "Condensed", fontSize: 28, marginTop: 10 }}>{fit(winner.deck, 32)}</span>
              </div>
              {d.winnerArt && <img src={d.winnerArt} width={196} height={274} style={{ borderRadius: 10 }} />}
            </div>
          ) : d.top.length ? null : (
            <div style={{ display: "flex", alignItems: "center" }}><NoTop8 d={d} /></div>
          )}
          {rest.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 4 }}>
              {rest.slice(0, 7).map((r, i) => (
                <div key={i} style={{ display: "flex", fontSize: 22, gap: 12 }}>
                  <span style={{ fontFamily: "Condensed", color: C.off, width: 54 }}>{r.place}</span>
                  <span style={{ display: "flex", flex: 1 }}>{fit(r.player, 20)}</span>
                  <span style={{ color: C.off }}>{fit(short(r.deck), 20)}</span>
                </div>
              ))}
              {bars.length > 1 && (
                <div style={{ display: "flex", gap: 6, marginTop: "auto", height: 30 }}>
                  {bars.map(([name, n], i) => (
                    <div key={name} style={{ display: "flex", alignItems: "center", flex: n + 1, background: i === 0 ? C.red : C.rule, borderRadius: 6, padding: "0 10px", fontSize: 16, overflow: "hidden", whiteSpace: "nowrap" }}>{`${fit(name, 12)} ${n}`}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </Frame>
    ),
    { ...size, fonts: await ogFonts(), headers: OG_CACHE },
  );
}
