import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { logged } from "../lib/sync-log.mts";

// DRAFT, no schedule yet. Turns new results into alerts for followers:
//   "<player> made top 8 at <event>" (or "won"), "<hero> won <event>", "<event> starts tomorrow".
// Run it after result imports: node --experimental-strip-types scripts/sync/run.ts limitless notify-follows
// Writes only to notifications (service role). dedupe_key makes reruns safe.
//
// Without a schedule Netlify would expose this as a public HTTP endpoint, so HTTP calls are refused.
// When it gets `export const config: Config = { schedule: ... }`, drop the guard below.
const FRESH_DAYS = 14; // older events are backfills: no alerts for those
const CHUNK = 200;

type Note = { user_id: string; kind: string; dedupe_key: string; payload: Record<string, unknown> };

const chunks = <T,>(xs: T[], n = CHUNK) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
const day = (offset: number) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);

async function followers(supabase: SupabaseClient, kind: string, ids: string[]) {
  const out = new Map<string, string[]>();
  for (const part of chunks([...new Set(ids)])) {
    const { data, error } = await supabase.from("follows").select("user_id, target_id").eq("kind", kind).in("target_id", part);
    if (error) throw new Error(`follows: ${error.message}`);
    for (const f of data ?? []) out.set(f.target_id, [...(out.get(f.target_id) ?? []), f.user_id]);
  }
  return out;
}

export default async (req?: Request) => {
  if (req) return new Response("Not found", { status: 404 });
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  return logged(supabase, "notify-follows", async () => {
    // results added since the last clean run (two days on the first run)
    const { data: last } = await supabase.from("sync_runs").select("started_at").eq("job", "notify-follows").eq("ok", true)
      .order("started_at", { ascending: false }).limit(1).maybeSingle();
    const since = last?.started_at ?? new Date(Date.now() - 2 * 864e5).toISOString();

    const { data: rows, error } = await supabase.from("results")
      .select("id, placement, player_id, archetype_id, players(name), archetypes(name, slug), events!inner(id, name, slug, game_id, start_date, deleted_at)")
      .gte("created_at", since).is("deleted_at", null).is("events.deleted_at", null)
      .gte("events.start_date", day(-FRESH_DAYS)).lte("placement", 8).limit(5000);
    if (error) throw new Error(`results: ${error.message}`);
    const results = (rows ?? []) as any[];

    const notes: Note[] = [];
    const href = (e: any) => `/${e.game_id}/events/${e.slug}`;

    const byPlayer = await followers(supabase, "player", results.map((r) => r.player_id));
    for (const r of results) {
      const who = byPlayer.get(r.player_id);
      if (!who || !r.players) continue;
      const text = r.placement === 1 ? `${r.players.name} won ${r.events.name}` : `${r.players.name} made top 8 at ${r.events.name}`;
      for (const user_id of who) notes.push({ user_id, kind: "player_result", dedupe_key: `top8:${r.id}`, payload: { text, href: href(r.events), result_id: r.id, player_id: r.player_id, event_id: r.events.id, placement: r.placement } });
    }

    const winners = results.filter((r) => r.placement === 1 && r.archetype_id && r.archetypes);
    const byHero = await followers(supabase, "archetype", winners.map((r) => r.archetype_id));
    for (const r of winners) {
      for (const user_id of byHero.get(r.archetype_id) ?? []) {
        notes.push({ user_id, kind: "archetype_win", dedupe_key: `win:${r.id}`, payload: { text: `${r.archetypes.name} won ${r.events.name}`, href: href(r.events), result_id: r.id, archetype_id: r.archetype_id, event_id: r.events.id } });
      }
    }

    const { data: soon, error: soonErr } = await supabase.from("events").select("id, name, slug, game_id").eq("start_date", day(1)).is("deleted_at", null);
    if (soonErr) throw new Error(`events: ${soonErr.message}`);
    const byEvent = await followers(supabase, "event", (soon ?? []).map((e) => e.id));
    for (const e of soon ?? []) {
      for (const user_id of byEvent.get(e.id) ?? []) {
        notes.push({ user_id, kind: "event_soon", dedupe_key: `starts:${e.id}`, payload: { text: `${e.name} starts tomorrow`, href: href(e), event_id: e.id } });
      }
    }

    for (const part of chunks(notes, 500)) {
      const { error: insErr } = await supabase.from("notifications").upsert(part, { onConflict: "user_id,dedupe_key", ignoreDuplicates: true });
      if (insErr) throw new Error(`notifications: ${insErr.message}`);
    }

    // keep the table small: read alerts older than 90 days go
    await supabase.from("notifications").delete().not("read_at", "is", null).lt("created_at", new Date(Date.now() - 90 * 864e5).toISOString());

    const users = new Set(notes.map((n) => n.user_id)).size;
    return { summary: `${notes.length} alerts for ${users} users from ${results.length} new top 8 results, ${soon?.length ?? 0} events tomorrow`, stats: { alerts: notes.length, users, results: results.length } };
  });
};
