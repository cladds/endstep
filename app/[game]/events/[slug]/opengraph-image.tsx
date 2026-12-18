import { ImageResponse } from "next/og";
import { createClient } from "@supabase/supabase-js";
import { cardImage } from "@/lib/cards";
import { gameConfig } from "@/lib/games";
import { placementLabel } from "@/lib/types";
import { C, Frame, OG_CACHE, OG_SIZE, art, fit, ogFonts } from "@/lib/og";

export const runtime = "nodejs";
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Event results on Endstep";

// Share image for an event: winner with card art, the top 8, and the top 8's deck split.
export default async function Image({ params }: { params: Promise<{ game: string; slug: string }> }) {
  const { game, slug } = await params;
  const c = gameConfig(game);
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data: e } = await supabase.from("events").select("id, name, start_date, player_count, city, country, tiers(label)").eq("game_id", game).eq("slug", slug).is("deleted_at", null).maybeSingle();
  const { data: rows } = e
    ? await supabase.from("results").select("placement, placement_label, players(name), archetypes(name, cards(printings))").eq("event_id", e.id).is("deleted_at", null).lte("placement", 8).order("placement").limit(8)
    : { data: [] };
  const top = (rows ?? []) as any[];
  const winner = top.find((r) => r.placement === 1);
  const img = await art(cardImage(winner?.archetypes?.cards?.printings));
  // "Levia, Shadowborn Abomination" -> "Levia" in the tight spots
  const short = (n?: string | null) => (n ?? "").split(",")[0];
  const split = new Map<string, number>();
  for (const r of top) if (r.archetypes?.name) split.set(short(r.archetypes.name), (split.get(short(r.archetypes.name)) ?? 0) + 1);
  const bars = [...split.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const facts = [e?.start_date, e?.player_count ? `${e.player_count.toLocaleString("en-GB")} players` : null, [e?.city, e?.country].filter(Boolean).join(", ") || null].filter(Boolean).join("  ·  ");

  return new ImageResponse(
    (
      <Frame kicker={`${c.name} · ${(e?.tiers as any)?.label ?? "Event"}`}>
        <div style={{ display: "flex", fontFamily: "Display", fontSize: (e?.name.length ?? 0) > 30 ? 60 : 76, lineHeight: 1, textTransform: "uppercase" }}>{fit(e?.name ?? "Event", 44)}</div>
        <div style={{ display: "flex", fontSize: 24, color: C.off, marginTop: 10 }}>{facts}</div>
        <div style={{ display: "flex", flex: 1, gap: 28, marginTop: 28 }}>
          {winner ? (
            <div style={{ display: "flex", background: C.champion, color: C.black, borderRadius: 16, padding: "22px 26px", width: 560, gap: 20, overflow: "hidden", alignItems: "center" }}>
              <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
                <span style={{ fontFamily: "Condensed", fontSize: 20, letterSpacing: 2 }}>CHAMPION</span>
                <span style={{ fontFamily: "Display", fontSize: 54, lineHeight: 1, marginTop: 8, textTransform: "uppercase" }}>{fit(winner.players?.name ?? "", 22)}</span>
                <span style={{ fontFamily: "Condensed", fontSize: 28, marginTop: 10 }}>{fit(winner.archetypes?.name ?? "", 32)}</span>
              </div>
              {img && <img src={img} width={196} height={274} style={{ borderRadius: 10 }} />}
            </div>
          ) : (
            <div style={{ display: "flex", alignItems: "center", fontSize: 30, color: C.off }}>Results to come</div>
          )}
          {top.length > 1 && (
            <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 4 }}>
              {top.slice(1, 8).map((r, i) => (
                <div key={i} style={{ display: "flex", fontSize: 22, gap: 12 }}>
                  <span style={{ fontFamily: "Condensed", color: C.off, width: 54 }}>{placementLabel(r.placement, r.placement_label)}</span>
                  <span style={{ display: "flex", flex: 1 }}>{fit(r.players?.name ?? "", 20)}</span>
                  <span style={{ color: C.off }}>{fit(short(r.archetypes?.name), 20)}</span>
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
