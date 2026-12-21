import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";

// Public pages are cached (ISR) for up to an hour. When an edit goes live, drop the cached copy of
// the page it shows on so readers see it straight away. Best effort: a miss only means waiting.
export async function purgeEntity(supabase: SupabaseClient, kind: string, d: Record<string, any>) {
  try {
    const paths: string[] = [];
    const eventPath = async (eventId: string) => {
      const { data: e } = await supabase.from("events").select("slug, game_id").eq("id", eventId).maybeSingle();
      if (e) paths.push(`/${e.game_id}/events/${e.slug}`);
    };
    const slugOf = async (table: string, id: string) =>
      (await supabase.from(table).select("slug").eq("id", id).maybeSingle()).data?.slug as string | undefined;
    if (kind === "player" && d.slug) paths.push(`/players/${d.slug}`);
    if (kind === "team" && d.slug) paths.push(`/teams/${d.slug}`);
    if (kind === "archetype" && d.slug && d.game_id) paths.push(`/${d.game_id}/archetypes/${d.slug}`);
    if (kind === "event" && d.slug && d.game_id) paths.push(`/${d.game_id}/events/${d.slug}`);
    if (kind === "format_change" && d.game_id) paths.push(`/${d.game_id}/meta`, `/${d.game_id}`);
    if ((kind === "result" || kind === "match") && d.event_id) await eventPath(d.event_id);
    if (kind === "result" && d.id && d.event_id) {
      const { data: e } = await supabase.from("events").select("game_id").eq("id", d.event_id).maybeSingle();
      if (e) paths.push(`/${e.game_id}/decks/${d.id}`);
    }
    if ((kind === "result" || kind === "team_member") && d.player_id) {
      const s = await slugOf("players", d.player_id);
      if (s) paths.push(`/players/${s}`);
    }
    if (kind === "team_member" && d.team_id) {
      const s = await slugOf("teams", d.team_id);
      if (s) paths.push(`/teams/${s}`);
    }
    for (const p of paths) revalidatePath(p);
  } catch {
    // cache expiry catches it within the hour
  }
}
