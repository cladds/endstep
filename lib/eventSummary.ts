// Plain, data-only sentences summarising an event: who won, their record at this tier, how the
// top 8 split and how the winning deck had been doing. Used on event pages and their metadata.
import type { SupabaseClient } from "@supabase/supabase-js";
import { gameConfig } from "@/lib/games";

type Ev = { id: string; game_id: string; name: string; tier: string; start_date: string | null; player_count: number | null; tiers?: { label: string } | null };
type Res = { placement: number | null; players?: { slug: string; name: string } | null; archetypes?: { id?: string; slug: string; name: string } | null; player_id?: string | null; archetype_id?: string | null };

const WORDS = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
const ordinal = (n: number) => { if (WORDS[n]) return WORDS[n]; const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const short = (game: string, name: string) => (game === "fab" ? name.split(",")[0] : name);

export type EventSummary = { lines: string[]; description: string };

export async function eventSummary(supabase: SupabaseClient, event: Ev, results: Res[]): Promise<EventSummary | null> {
  const winner = results.find((r) => r.placement === 1);
  if (!winner?.players) return null;
  const c = gameConfig(event.game_id);
  const tierLabel = (event.tiers?.label ?? event.tier).replace(/^the\s+/i, ""); // "The Calling" -> "their second Calling win"
  const day = event.start_date ?? new Date().toISOString().slice(0, 10);
  const from = new Date(Date.parse(day) - 90 * 864e5).toISOString().slice(0, 10);

  const winsAtTier = winner.player_id
    ? supabase.from("results").select("id, events!inner(game_id, tier, start_date, deleted_at)", { count: "exact", head: true })
        .eq("player_id", winner.player_id).eq("placement", 1).is("deleted_at", null)
        .eq("events.game_id", event.game_id).eq("events.tier", event.tier).lte("events.start_date", day).is("events.deleted_at", null)
    : Promise.resolve({ count: null });
  const top8In = (archetypeId?: string, winsOnly = false) => {
    let q = supabase.from("results").select("id, events!inner(game_id, start_date, deleted_at)", { count: "exact", head: true })
      .lte("placement", winsOnly ? 1 : 8).is("deleted_at", null)
      .eq("events.game_id", event.game_id).gte("events.start_date", from).lt("events.start_date", day).is("events.deleted_at", null);
    if (archetypeId) q = q.eq("archetype_id", archetypeId);
    return q;
  };
  const aid = winner.archetype_id ?? winner.archetypes?.id ?? undefined;
  const [tierWins, allTop8, deckTop8, deckWins] = await Promise.all([
    winsAtTier, top8In(), aid ? top8In(aid) : Promise.resolve({ count: null }), aid ? top8In(aid, true) : Promise.resolve({ count: null }),
  ]);

  const lines: string[] = [];
  const deck = winner.archetypes?.name;
  lines.push(`${winner.players.name} won ${event.name}${deck ? ` playing ${deck}` : ""}${event.player_count ? `, from a field of ${event.player_count.toLocaleString("en-GB")} players` : ""}.`);

  const n = tierWins.count ?? 0;
  if (n >= 1) lines.push(n === 1 ? `It was their first ${tierLabel} win.` : `It was their ${ordinal(n)} ${tierLabel} win.`);

  const top = results.filter((r) => r.placement != null && r.placement <= 8 && r.archetypes);
  let split: string | null = null;
  if (top.length === 8) {
    const counts = new Map<string, number>();
    for (const r of top) { const k = short(event.game_id, r.archetypes!.name); counts.set(k, (counts.get(k) ?? 0) + 1); }
    const parts = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, v]) => (v > 1 ? `${k} ×${v}` : k));
    split = `The top 8 had ${counts.size} different ${counts.size === 1 ? c.unit : c.units}: ${parts.join(", ")}.`;
    lines.push(split);
  }

  const y = allTop8.count ?? 0, x = deckTop8.count ?? 0, w = deckWins.count ?? 0;
  if (deck && y >= 20) {
    lines.push(`In the 90 days before this event, ${short(event.game_id, deck)} made ${x} of ${y} top 8s (${((100 * x) / y).toFixed(1)}%) and won ${w} ${w === 1 ? "event" : "events"}.`);
  }

  return { lines, description: [lines[0], split].filter(Boolean).join(" ") };
}
