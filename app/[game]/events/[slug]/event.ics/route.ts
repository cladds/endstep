import { supabaseServer } from "@/lib/supabase/server";
import { ics, icsResponse, ICS_SELECT, toIcs } from "@/lib/ics";

export async function GET(_req: Request, { params }: { params: Promise<{ game: string; slug: string }> }) {
  const { game, slug } = await params;
  const supabase = await supabaseServer();
  const { data } = await supabase.from("events").select(ICS_SELECT)
    .eq("game_id", game).eq("slug", slug).is("deleted_at", null).maybeSingle();
  if (!data?.start_date) return new Response("Not found", { status: 404 });
  return icsResponse(ics(data.name, toIcs([data])), `${slug}.ics`);
}
