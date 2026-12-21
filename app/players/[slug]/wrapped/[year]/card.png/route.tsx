import { ImageResponse } from "next/og";
import { createClient } from "@supabase/supabase-js";
import { cardImage } from "@/lib/cards";
import { flag, money } from "@/lib/country";
import { placementLabel } from "@/lib/types";
import { MARK_PATH } from "@/components/Logo";
import { C, OG_CACHE, art, fit, ogFonts } from "@/lib/og";
import { validYear, wrappedFor } from "@/lib/wrapped";

export const runtime = "nodejs";
// rendered once a day at most; the CDN serves it (OG_CACHE) in between
export const revalidate = 86400;
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

// Portrait Wrapped card (1080x1350, Instagram): the season in big numbers.
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; year: string }> }) {
  const { slug, year } = await params;
  if (!validYear(year)) return new Response("Not found", { status: 404 });
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const w = await wrappedFor(supabase, slug, Number(year));
  if (!w) return new Response("Not found", { status: 404 });
  const img = await art(cardImage(w.main?.printings), 300);
  const name = w.player.name;

  const big: [string, string, boolean][] = [
    ["Events", String(w.events), false],
    ["Top 8s", String(w.tops), false],
    ["Wins", String(w.wins), w.wins > 0],
  ];
  const lines: [string, string][] = [
    ...(w.matchCount ? [["Match record", `${w.record.text}${w.record.pct != null ? `  ·  ${w.record.pct}%` : ""}`] as [string, string]] : []),
    ...(w.winnings > 0 ? [["Winnings", money(w.winnings)] as [string, string]] : []),
    ...(w.best ? [["Best finish", `${placementLabel(w.best.placement, w.best.placement_label)}  ·  ${fit(w.best.events.name, 30)}`] as [string, string]] : []),
    ...(w.biggest?.opp ? [["Biggest win", `${w.biggest.stage} vs ${fit(w.biggest.opp.name, 22)}`] as [string, string]] : []),
    ...(w.nemesis ? [["Nemesis", `${fit(w.nemesis.name, 24)}  ·  ${w.nemesis.w}-${w.nemesis.l}`] as [string, string]] : w.mostFaced ? [["Most faced", `${fit(w.mostFaced.name, 24)}  ·  ${w.mostFaced.w}-${w.mostFaced.l}`] as [string, string]] : []),
    ...(w.countries.length > 1 ? [["Countries", w.countries.map(flag).join(" ")] as [string, string]] : []),
  ].slice(0, 5);

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: C.black, color: C.white, padding: "56px 64px", fontFamily: "Body" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <svg width={48} height={48} viewBox="0 0 40 40"><path transform="rotate(12 20 20)" d={MARK_PATH} fill={C.red} /></svg>
            <span style={{ fontFamily: "Display", fontSize: 42, letterSpacing: 1 }}>ENDSTEP</span>
          </div>
          <span style={{ fontFamily: "Condensed", fontSize: 26, letterSpacing: 2, color: C.off }}>endstep.wiki</span>
        </div>

        <div style={{ display: "flex", marginTop: 44, alignSelf: "flex-start", background: C.red, borderRadius: 10, padding: "6px 22px", fontFamily: "Display", fontSize: 44, lineHeight: 1.1 }}>{`WRAPPED ${year}`}</div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 24, marginTop: 20 }}>
          <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
            <div style={{ display: "flex", fontFamily: "Display", fontSize: name.length > 18 ? 84 : 112, lineHeight: 0.95, textTransform: "uppercase" }}>{fit(name, 26)}</div>
            {w.main && (
              <div style={{ display: "flex", fontFamily: "Condensed", fontSize: 32, color: C.off, marginTop: 14 }}>
                {`${w.player.country ? `${flag(w.player.country)}  ` : ""}Mostly ${fit(w.main.name.split(",")[0], 24)}  ·  ${w.main.n} of ${w.events}`}
              </div>
            )}
          </div>
          {img && <img src={img} width={150} height={209} style={{ borderRadius: 10 }} />}
        </div>

        <div style={{ display: "flex", gap: 16, marginTop: 40 }}>
          {big.map(([label, v, gold]) => (
            <div key={label} style={{ display: "flex", flexDirection: "column", flex: 1, background: gold ? C.champion : C.rule, color: gold ? C.black : C.white, borderRadius: 16, padding: "22px 26px" }}>
              <span style={{ fontFamily: "Display", fontSize: 140, lineHeight: 0.9 }}>{v}</span>
              <span style={{ fontFamily: "Condensed", fontSize: 30, letterSpacing: 3, marginTop: 10, textTransform: "uppercase" }}>{label}</span>
            </div>
          ))}
        </div>

        <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "center", gap: 0, marginTop: 24 }}>
          {lines.map(([label, v], i) => (
            <div key={label} style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 20, padding: "18px 0", borderTop: i ? `2px solid ${C.rule}` : "none" }}>
              <span style={{ fontFamily: "Condensed", fontSize: 28, letterSpacing: 2, color: C.off, textTransform: "uppercase" }}>{label}</span>
              <span style={{ fontFamily: "Display", fontSize: 44, lineHeight: 1, textTransform: "uppercase" }}>{v}</span>
            </div>
          ))}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontFamily: "Condensed", fontSize: 26, color: C.off, letterSpacing: 1 }}>
          <span>Who made the cut. What they played.</span>
          <span>{`endstep.wiki/wrapped`}</span>
        </div>
      </div>
    ),
    {
      width: 1080,
      height: 1350,
      fonts: await ogFonts(),
      headers: { "content-disposition": `inline; filename="${slug}-wrapped-${year}.png"`, ...OG_CACHE },
    },
  );
}
