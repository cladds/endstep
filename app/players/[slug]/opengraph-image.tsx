import { ImageResponse } from "next/og";
import { createClient } from "@supabase/supabase-js";
import { cardImage } from "@/lib/cards";
import { flag, money } from "@/lib/country";
import { C, Frame, OG_CACHE, OG_SIZE, art, fit, ogFonts } from "@/lib/og";
import { must } from "@/lib/must";

export const runtime = "nodejs";
// rendered once a day at most; the CDN serves it (OG_CACHE) in between
export const revalidate = 86400;
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Player record on Endstep";

// Share image for a player: name, headline numbers, most played hero or deck.
export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data: s } = await must(supabase.from("player_stats").select("name, country, results, wins, top8s, winnings, main_archetype_id").eq("slug", slug).maybeSingle(), "player");
  const { data: main } = s?.main_archetype_id
    ? await supabase.from("archetypes").select("name, cards(printings)").eq("id", s.main_archetype_id).maybeSingle()
    : { data: null };
  const img = await art(cardImage((main as any)?.cards?.printings));
  const stats: [string, string][] = [
    ["Events", String(s?.results ?? 0)], ["Wins", String(s?.wins ?? 0)], ["Top 8s", String(s?.top8s ?? 0)],
    ...(Number(s?.winnings) > 0 ? [["Winnings", money(Number(s!.winnings))] as [string, string]] : []),
  ];

  return new ImageResponse(
    (
      <Frame kicker="Player">
        <div style={{ display: "flex", flex: 1, gap: 40 }}>
          <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
            <div style={{ display: "flex", fontFamily: "Display", fontSize: (s?.name.length ?? 0) > 18 ? 72 : 96, lineHeight: 1, textTransform: "uppercase" }}>{fit(s?.name ?? "Player", 26)}</div>
            {s?.country && <div style={{ display: "flex", fontSize: 30, color: C.off, marginTop: 12 }}>{`${flag(s.country)} ${s.country}`}</div>}
            <div style={{ display: "flex", gap: 14, marginTop: "auto" }}>
              {stats.map(([label, v]) => (
                <div key={label} style={{ display: "flex", flexDirection: "column", background: label === "Wins" && v !== "0" ? C.champion : C.rule, color: label === "Wins" && v !== "0" ? C.black : C.white, borderRadius: 14, padding: "16px 22px", minWidth: 150 }}>
                  <span style={{ fontFamily: "Display", fontSize: 54, lineHeight: 1 }}>{v}</span>
                  <span style={{ fontFamily: "Condensed", fontSize: 20, letterSpacing: 2, marginTop: 6, textTransform: "uppercase" }}>{label}</span>
                </div>
              ))}
            </div>
          </div>
          {img && (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
              <img src={img} width={250} height={349} style={{ borderRadius: 12 }} />
              <span style={{ fontFamily: "Condensed", fontSize: 22, color: C.off }}>{`Most played: ${fit(((main as any)?.name ?? "").split(",")[0], 20)}`}</span>
            </div>
          )}
        </div>
      </Frame>
    ),
    { ...size, fonts: await ogFonts(), headers: OG_CACHE },
  );
}
