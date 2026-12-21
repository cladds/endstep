import { createClient } from "@supabase/supabase-js";
import { gunzipSync } from "node:zlib";
import { SCRYFALL_API, SCRYFALL_HEADERS, mtgCardRow, mtgSetRow, oracleBulkUrl, parseBulk, skipReason, sleep } from "../../lib/import/scryfall.ts";
import { logged } from "../lib/sync-log.mts";

// Magic cards and sets from Scryfall's oracle_cards bulk file (~25 MB gzipped, ~34k cards).
// Not scheduled on Netlify: the download and 69 upserts outrun a scheduled function's time limit.
// Run it from scripts/sync/run.ts (job "mtg-cards", e.g. in the GitHub Actions sync workflow).
// Scryfall: User-Agent + Accept headers, requests >= 100ms apart, bulk data over API paging,
// images hotlinked from cards.scryfall.io, credit shown on MTG pages.
// Deployed unscheduled functions are reachable over HTTP, so any request is refused; run.ts calls
// the handler with no arguments. Remove the guard if this ever gets a Netlify schedule.
export default async (req?: Request) => {
  if (req) return new Response("Not found", { status: 404 });
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  return logged(supabase, "sync-mtg-cards", async () => {
    const meta = await oracleBulkUrl();
    await sleep(150);
    const r = await fetch(meta.url, { headers: SCRYFALL_HEADERS });
    if (!r.ok) throw new Error(`scryfall bulk: ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    const raw = meta.url.endsWith(".gz") ? gunzipSync(buf) : buf;
    const rows = parseBulk(raw.toString("utf8")).filter((c) => !skipReason(c)).map(mtgCardRow);

    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await supabase.from("cards").upsert(rows.slice(i, i + 500), { onConflict: "game_id,id" });
      if (error) throw new Error(`cards ${i}: ${error.message}`);
    }

    await sleep(150);
    const sr = await fetch(`${SCRYFALL_API}/sets`, { headers: SCRYFALL_HEADERS });
    if (!sr.ok) throw new Error(`scryfall sets: ${sr.status}`);
    const sets = (((await sr.json()) as any).data as any[]).map(mtgSetRow).filter((s): s is NonNullable<typeof s> => s != null);
    const { error } = await supabase.from("sets").upsert(sets, { onConflict: "game_id,id" });
    if (error) throw new Error(`sets: ${error.message}`);

    return { summary: `${rows.length} cards, ${sets.length} sets from Scryfall (${meta.updated_at})`, stats: { cards: rows.length, sets: sets.length, bulk_updated_at: meta.updated_at } };
  });
};
