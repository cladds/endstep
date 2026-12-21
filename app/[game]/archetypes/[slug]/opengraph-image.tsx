import { ImageResponse } from "next/og";
import { createClient } from "@supabase/supabase-js";
import { cardImage } from "@/lib/cards";
import { gameConfig, cap } from "@/lib/games";
import { C, Frame, OG_CACHE, OG_SIZE, art, fit, ogFonts } from "@/lib/og";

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
  const { data: a } = await supabase.from("archetypes").select("id, name, cards(printings)").eq("game_id", game).eq("slug", slug).maybeSingle();
  const since = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  const top8 = (q: any) => q.eq("events.game_id", game).gte("events.start_date", since).lte("placement", 8).is("deleted_at", null);
  const [mine, all, wins] = await Promise.all([
    a ? top8(supabase.from("results").select("id, events!inner(game_id, start_date)", { count: "exact", head: true }).eq("archetype_id", a.id)) : { count: 0 },
    top8(supabase.from("results").select("id, events!inner(game_id, start_date)", { count: "exact", head: true })),
    a ? top8(supabase.from("results").select("id, events!inner(game_id, start_date)", { count: "exact", head: true }).eq("archetype_id", a.id).eq("placement", 1)) : { count: 0 },
  ]);
  const share = all.count ? (100 * (mine.count ?? 0)) / all.count : 0;
  const img = await art(cardImage((a as any)?.cards?.printings), 420);
  const stats: [string, string][] = [["Top 8s", String(mine.count ?? 0)], ["Wins", String(wins.count ?? 0)], ["Top 8 share", `${share.toFixed(1)}%`]];

  return new ImageResponse(
    (
      <Frame kicker={`${c.name} · ${cap(c.unit)}`}>
        <div style={{ display: "flex", flex: 1, gap: 40 }}>
          <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
            <div style={{ display: "flex", fontFamily: "Display", fontSize: (a?.name.length ?? 0) > 22 ? 68 : 92, lineHeight: 1, textTransform: "uppercase" }}>{fit(a?.name ?? "", 40)}</div>
            <div style={{ display: "flex", fontSize: 26, color: C.off, marginTop: 14 }}>{`Last 90 days, ${(all.count ?? 0).toLocaleString("en-GB")} top 8 finishes counted`}</div>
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
