import { supabasePublic } from "@/lib/supabase/public";
import { ics, icsResponse, ICS_SELECT, toIcs } from "@/lib/ics";
import { gameConfig } from "@/lib/games";
import { must } from "@/lib/must";

export async function GET(_req: Request, { params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const supabase = supabasePublic();
  const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const { data } = await must(supabase.from("events").select(ICS_SELECT)
    .eq("game_id", game).is("deleted_at", null).gte("start_date", since).order("start_date").limit(1000), "events");
  if (!data) return new Response("Not found", { status: 404 });
  return icsResponse(ics(`Endstep: ${gameConfig(game).name || game} events`, toIcs(data)), `endstep-${game}-events.ics`);
}
