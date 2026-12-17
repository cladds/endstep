import type { SupabaseClient } from "@supabase/supabase-js";

// Wraps a scheduled job: records start, finish, success and a summary in sync_runs.
export async function logged(supabase: SupabaseClient, job: string, run: () => Promise<{ summary: string; stats?: Record<string, unknown> }>) {
  const { data } = await supabase.from("sync_runs").insert({ job }).select("id").single();
  try {
    const { summary, stats } = await run();
    if (data) await supabase.from("sync_runs").update({ finished_at: new Date().toISOString(), ok: true, summary, stats: stats ?? {} }).eq("id", data.id);
    return new Response(summary);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (data) await supabase.from("sync_runs").update({ finished_at: new Date().toISOString(), ok: false, summary: msg.slice(0, 500) }).eq("id", data.id);
    throw e;
  }
}
