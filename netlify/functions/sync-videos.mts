import { createClient } from "@supabase/supabase-js";
import { logged } from "../lib/sync-log.mts";

// Every 6 hours (was hourly; cut to save Netlify credits): read each channel's public YouTube feed (latest 15 uploads, no API key), upsert videos,
// and link event coverage to our event by name and date.
const STOP = new Set(["day", "top", "flesh", "and", "blood", "the", "of", "fabtcg", "fleshandblood", "live", "stream", "round", "finals", "final", "swiss", "calling", "pro", "tour", "battle", "hardened", "showdown", "sunday", "championship", "championships", "national", "nationals", "world", "skirmish", "worlds"]);
const words = (s: string) => new Set(s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N} ]+/gu, " ").split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w)));
const unescape = (s: string) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

export function kindOf(title: string) {
  if (/🔴|\bday \d\b|top \d+|\bround \d+|\bfinals?\b|livestream|coverage/i.test(title)) return "coverage";
  if ((title.match(/#\w+/g) ?? []).length >= 2 || title.length < 40 && /#/.test(title)) return "short";
  return "video";
}

// Runs from GitHub Actions (scripts/sync/run.ts calls this with no request). Netlify no longer
// schedules it, so refuse web requests: otherwise anyone could start a sync by URL.
export default async (req?: Request) => {
  if (req) return new Response("Not found", { status: 404 });
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  return logged(supabase, "sync-videos", async () => {
  const { data: channels, error } = await supabase.from("video_channels").select("*").eq("is_active", true).eq("platform", "youtube");
  if (error) throw error;
  let n = 0, linked = 0;

  for (const ch of channels ?? []) {
    const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${ch.id}`);
    if (!res.ok) { console.log(`feed ${ch.id}: ${res.status}`); continue; }
    const xml = await res.text();
    const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => m[1]);

    for (const e of entries) {
      const id = e.match(/<yt:videoId>(.*?)</)?.[1];
      const title = unescape(e.match(/<title>(.*?)</)?.[1] ?? "");
      const published = e.match(/<published>(.*?)</)?.[1];
      if (!id || !published) continue;
      const kind = kindOf(title);

      // link coverage to an event of this game held within 4 days before publishing
      let event_id: string | null = null;
      if (kind === "coverage") {
        const day = published.slice(0, 10);
        const from = new Date(Date.parse(day) - 4 * 864e5).toISOString().slice(0, 10);
        const { data: evs } = await supabase.from("events").select("id, name, start_date").eq("game_id", ch.game_id).is("deleted_at", null).gte("start_date", from).lte("start_date", day);
        const t = words(title);
        let best = 0;
        for (const ev of evs ?? []) {
          const w = words(ev.name);
          let hit = 0; for (const x of w) if (t.has(x)) hit++;
          // same-weekend events share a city: prefer the one whose type is named in the title
          const tier = /calling|showdown|pro tour|battle hardened|national|world|skirmish/i.exec(ev.name)?.[0];
          const score = hit / Math.max(1, w.size) + (hit && tier && new RegExp(tier, "i").test(title) ? 0.25 : 0);
          if (score > best && score >= 0.5) { best = score; event_id = ev.id; }
        }
        if (event_id) linked++;
      }

      const { error: upErr } = await supabase.from("videos").upsert({
        id, game_id: ch.game_id, platform: "youtube", channel_id: ch.id, title, published_at: published, kind,
        url: `https://www.youtube.com/watch?v=${id}`, thumbnail_url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        updated_at: new Date().toISOString(),
        ...(event_id ? { event_id } : {}),
      }, { onConflict: "id" });
      if (upErr) throw upErr;
      n++;
    }
  }
  return { summary: `synced ${n} videos, ${linked} linked to events`, stats: { videos: n, linked } };
  });
};

