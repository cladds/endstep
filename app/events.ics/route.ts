import { supabasePublic } from "@/lib/supabase/public";
import { ics, icsResponse, ICS_SELECT, toIcs } from "@/lib/ics";
import { must } from "@/lib/must";

// All games: events from 30 days ago onward, so recent ones keep their results link.
export async function GET() {
  const supabase = supabasePublic();
  const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const { data } = await must(supabase.from("events").select(ICS_SELECT)
    .is("deleted_at", null).gte("start_date", since).order("start_date").limit(1000), "events");
  return icsResponse(ics("Endstep: TCG events", toIcs(data ?? [])), "endstep-events.ics");
}
