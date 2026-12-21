import { createClient } from "@supabase/supabase-js";
import { YGO_CARDINFO, YGO_CARDSETS, YGO_DBVER, ygoCardRow, ygoSetRows } from "../../lib/import/ygo.ts";
import { logged } from "../lib/sync-log.mts";

// DRAFT, no schedule yet (ygo is inactive). Yu-Gi-Oh! cards and sets from the YGOPRODeck API.
// Three calls at most per run: checkDBVer, and only when the version moved, the full cardinfo and
// cardsets. Their terms ask for local storage and no image hotlinking: image URLs stay in
// attributes.images and are never rendered; copied images (when that exists) keep their
// printings[].image_url and copied flag across syncs.
const UA = { "user-agent": "EndstepBot/0.1 (+https://endstep.wiki/bot)" };

export default async (req?: Request) => {
  // Without a schedule Netlify would expose this as a public endpoint that writes with the service
  // role. Refuse HTTP calls; scripts/sync/run.ts calls it with no request. Drop this guard when the
  // schedule is added (scheduled functions are not publicly invokable).
  if (req) return new Response("Not found", { status: 404 });
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  return logged(supabase, "sync-ygo-cards", async () => {
    const ver = ((await (await fetch(YGO_DBVER, { headers: UA })).json()) as any[])[0] ?? {};
    const { data: last } = await supabase.from("sync_runs").select("stats").eq("job", "sync-ygo-cards").eq("ok", true)
      .order("started_at", { ascending: false }).limit(1).maybeSingle();
    if (last?.stats?.db_version && last.stats.db_version === ver.database_version) {
      return { summary: `YGOPRODeck db ${ver.database_version} unchanged`, stats: { db_version: ver.database_version, cards: 0 } };
    }

    const info = (await (await fetch(YGO_CARDINFO, { headers: UA })).json()) as { data: any[] };
    const sets = ygoSetRows((await (await fetch(YGO_CARDSETS, { headers: UA })).json()) as any[]);

    // carry copied images over so a sync never undoes the Storage copy
    const kept = new Map<string, { images: any[]; urls: Map<string, string> }>();
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from("cards").select("id, printings, attributes").eq("game_id", "ygo").range(from, from + 999);
      if (error) throw new Error(`read cards: ${error.message}`);
      for (const c of data ?? []) {
        const images = (c.attributes?.images ?? []).filter((i: any) => i.copied);
        if (images.length) kept.set(c.id, { images, urls: new Map((c.printings ?? []).filter((p: any) => p.image_url).map((p: any) => [p.id, p.image_url])) });
      }
      if ((data ?? []).length < 1000) break;
    }
    const rows = info.data.map((c) => {
      const row = ygoCardRow(c);
      const k = kept.get(row.id);
      if (k) {
        row.attributes.images = row.attributes.images.map((i: any) => k.images.find((x) => x.id === i.id) ?? i);
        row.printings = row.printings.map((p: any) => ({ ...p, image_url: k.urls.get(p.id) ?? k.urls.values().next().value ?? null }));
      }
      return row;
    });

    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await supabase.from("cards").upsert(rows.slice(i, i + 500), { onConflict: "game_id,id" });
      if (error) throw new Error(`cards ${i}: ${error.message}`);
    }
    for (let i = 0; i < sets.length; i += 500) {
      const { error } = await supabase.from("sets").upsert(sets.slice(i, i + 500), { onConflict: "game_id,id" });
      if (error) throw new Error(`sets ${i}: ${error.message}`);
    }
    return { summary: `${rows.length} cards, ${sets.length} sets upserted (db ${ver.database_version})`, stats: { db_version: ver.database_version, cards: rows.length, sets: sets.length } };
  });
};

// No `export const config` on purpose: add { schedule: "@daily" } when ygo goes live.
