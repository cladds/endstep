// Data and pieces shared by the event share images: the 1200x630 link preview and the 1080x1080 top 8 post.
import { createClient } from "@supabase/supabase-js";
import { cardImage } from "@/lib/cards";
import { gameConfig } from "@/lib/games";
import { placementLabel } from "@/lib/types";
import { C, art } from "@/lib/og";
import { fmtDate } from "@/lib/format";
import { must } from "@/lib/must";

// "Levia, Shadowborn Abomination" -> "Levia" in the tight spots
export const short = (n?: string | null) => (n ?? "").split(",")[0];

export async function eventTop8(game: string, slug: string, artWidth = 360) {
  const c = gameConfig(game);
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data: e } = await must(supabase.from("events").select("id, name, start_date, player_count, city, country, tiers(label)").eq("game_id", game).eq("slug", slug).is("deleted_at", null).maybeSingle(), "event");
  const { data: rows } = e
    ? await must(supabase.from("results").select("placement, placement_label, players(name), archetypes(name, cards(printings))").eq("event_id", e.id).is("deleted_at", null).lte("placement", 8).order("placement").limit(8), "event results")
    : { data: [] };
  const top = ((rows ?? []) as any[]).map((r) => ({
    place: placementLabel(r.placement, r.placement_label),
    first: r.placement === 1,
    player: (r.players?.name ?? "") as string,
    deck: (r.archetypes?.name ?? "") as string,
    printings: r.archetypes?.cards?.printings,
  }));
  const winner = top.find((r) => r.first);
  const today = new Date().toISOString().slice(0, 10);
  return {
    found: !!e,
    game: c.name,
    name: (e?.name ?? "Event") as string,
    tier: ((e?.tiers as any)?.label ?? "Event") as string,
    facts: [fmtDate(e?.start_date), [e?.city, e?.country].filter(Boolean).join(", ") || null, e?.player_count ? `${e.player_count.toLocaleString("en-GB")} players` : null].filter(Boolean).join("  ·  "),
    upcoming: !top.length && !!e?.start_date && e.start_date >= today,
    top,
    winnerArt: winner ? await art(cardImage(winner.printings), artWidth) : null,
  };
}

export type EventTop8 = Awaited<ReturnType<typeof eventTop8>>;

/** Big status pill for events without a top 8. */
export function NoTop8({ d, size = 30 }: { d: EventTop8; size?: number }) {
  return d.upcoming ? (
    <div style={{ display: "flex", alignSelf: "flex-start", background: C.red, color: C.white, borderRadius: 12, padding: "10px 26px", fontFamily: "Display", fontSize: size * 2, lineHeight: 1 }}>UPCOMING</div>
  ) : (
    <div style={{ display: "flex", fontSize: size, color: C.off }}>Results to come</div>
  );
}
