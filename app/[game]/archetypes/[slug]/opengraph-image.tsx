import { ImageResponse } from "next/og";
import { createClient } from "@supabase/supabase-js";
import { cardImage } from "@/lib/cards";
import { gameConfig, cap } from "@/lib/games";
import { C, Frame, OG_CACHE, OG_SIZE, art, fit, ogFonts } from "@/lib/og";
import { archetypeShare, safe, tally } from "@/lib/summary";
import { must } from "@/lib/must";

export const runtime = "nodejs";
// rendered once a day at most; the CDN serves it (OG_CACHE) in between
export const revalidate = 86400;
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Hero or deck results on Endstep";

// Share image for a hero or deck: art, top 8s and wins in the last 90 days, and its share of top 8s.
export default async function Image({ params }: { params: Promise<{ game: string; slug: string }> }) {
  const { game, slug } = await params;
  const c = gameConfig(game);
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data: a } = await must(supabase.from("archetypes").select("id, name, cards(printings)").eq("game_id", game).eq("slug", slug).maybeSingle(), "hero");
  const since = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  // precomputed (archetype_daily): one small read instead of three counts over the game's results
  const recent = await safe(() => archetypeShare(supabase, game, { since }), [], "hero og");
  const t = tally(recent), m = a ? tally(recent, a.id) : { top8s: 0, wins: 0 };
  const mine = { count: m.top8s }, all = { count: t.top8s }, wins = { count: m.wins };
  const share = all.count ? (100 * (mine.count ?? 0)) / all.count : 0;
  const img = await art(cardImage((a as any)?.cards?.printings), 420);
  const stats: [string, string][] = [["Top 8s", String(mine.count ?? 0)], ["Wins", String(wins.count ?? 0)], ["Top 8 share", `${share.toFixed(1)}%`]];

  return new ImageResponse(
    (
      <Frame kicker={`${c.name} · ${cap(c.unit)}`}>
        <div style={{ display: "flex", flex: 1, gap: 40 }}>
          <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
            <div style={{ display: "flex", fontFamily: "Display", fontSize: (a?.name.length ?? 0) > 22 ? 68 : 92, lineHeight: 1, textTransform: "uppercase" }}>{fit(a?.name ?? "", 40)}</div>
            <div style={{ display: "flex", fontSize: 26, color: C.off, marginTop: 14 }}>{`Last 90 days, out of ${(all.count ?? 0).toLocaleString("en-GB")} top 8s`}</div>
            <div style={{ display: "flex", gap: 14, marginTop: "auto" }}>
              {stats.map(([label, v], i) => (
                <div key={label} style={{ display: "flex", flexDirection: "column", background: i === 2 ? C.red : C.rule, borderRadius: 14, padding: "16px 22px", minWidth: 170 }}>
                  <span style={{ fontFamily: "Display", fontSize: 56, lineHeight: 1 }}>{v}</span>
                  <span style={{ fontFamily: "Condensed", fontSize: 20, letterSpacing: 2, marginTop: 6, textTransform: "uppercase" }}>{label}</span>
                </div>
              ))}
            </div>
          </div>
          {img && <img src={img} width={250} height={349} style={{ borderRadius: 12 }} />}
        </div>
      </Frame>
    ),
    { ...size, fonts: await ogFonts(), headers: OG_CACHE },
  );
}
