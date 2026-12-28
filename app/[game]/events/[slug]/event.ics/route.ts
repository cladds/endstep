import { supabasePublic } from "@/lib/supabase/public";
import { ics, icsResponse, ICS_SELECT, toIcs } from "@/lib/ics";
import { must } from "@/lib/must";

export async function GET(_req: Request, { params }: { params: Promise<{ game: string; slug: string }> }) {
  const { game, slug } = await params;
  const supabase = supabasePublic();
  const { data } = await must(supabase.from("events").select(ICS_SELECT)
    .eq("game_id", game).eq("slug", slug).is("deleted_at", null).maybeSingle(), "event");
  if (!data?.start_date) return new Response("Not found", { status: 404 });
  return icsResponse(ics(data.name, toIcs([data])), `${slug}.ics`);
}
