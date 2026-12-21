import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { gunzipSync } from "node:zlib";
import { SCRYFALL_HEADERS, oracleBulkUrl, parseBulk, sleep } from "../../lib/import/scryfall.ts";
import { YGO_CARDINFO } from "../../lib/import/ygo.ts";
import { ptcgKeysBySet, sameLocalId, scryfallPrice, tcgdexPrice, ygoPrice, type PriceRow } from "../../lib/import/prices.ts";
import { priceKey } from "../../lib/buy.ts";
import { logged } from "../lib/sync-log.mts";

// DRAFT, no schedule. Card prices for deck price estimates (card_prices, migration 20261223100000).
// Sources and their terms are in lib/import/prices.ts. FaB and One Piece have no allowed source yet.
//   mtg:  Scryfall oracle_cards bulk (one download, the same file sync-mtg-cards reads)
//   ygo:  YGOPRODeck cardinfo (one call)
//   ptcg: TCGdex, only printings that appear in decklists: one set lookup + one set list per set code,
//         then one call per card, 120ms apart, at most PTCG_MAX cards a run
// PRICE_GAMES=mtg,ptcg limits a run to some games.
// Deployed unscheduled functions are reachable over HTTP, so any request is refused; run.ts calls
// the handler with no arguments. Remove the guard if this ever gets a Netlify schedule.
const UA = { "user-agent": "EndstepBot/0.1 (+https://endstep.wiki/bot)" };
const TCGDEX = "https://api.tcgdex.net/v2/en";
const PTCG_MAX = 1500;
/** Sets TCGdex lists without an official abbreviation: our code -> TCGdex set id */
const TCGDEX_SET_ID: Record<string, string> = { SWSD: "swshp" };

async function upsert(supabase: SupabaseClient, rows: PriceRow[]) {
  for (let i = 0; i < rows.length; i += 1000) {
    const { error } = await supabase.from("card_prices").upsert(rows.slice(i, i + 1000), { onConflict: "game_id,key" });
    if (error) throw new Error(`card_prices ${rows[0]?.game_id} ${i}: ${error.message}`);
  }
  return rows.length;
}

async function mtg(supabase: SupabaseClient) {
  const meta = await oracleBulkUrl();
  await sleep(150);
  const r = await fetch(meta.url, { headers: SCRYFALL_HEADERS });
  if (!r.ok) throw new Error(`scryfall bulk: ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  const raw = meta.url.endsWith(".gz") ? gunzipSync(buf) : buf;
  const rows = parseBulk(raw.toString("utf8")).map((c) => scryfallPrice(c, meta.updated_at)).filter((x): x is PriceRow => !!x);
  // oracle_cards has one object per oracle id, but keep the last if a file ever repeats one
  return upsert(supabase, [...new Map(rows.map((x) => [x.key, x])).values()]);
}

async function ygo(supabase: SupabaseClient) {
  const r = await fetch(YGO_CARDINFO, { headers: UA });
  if (!r.ok) throw new Error(`ygoprodeck: ${r.status}`);
  const rows = ((await r.json()) as { data: any[] }).data.map((c) => ygoPrice(c)).filter((x): x is PriceRow => !!x);
  return upsert(supabase, rows);
}

/** Printing keys ("OBF 125") from every live Pokémon decklist */
async function ptcgDeckKeys(supabase: SupabaseClient) {
  const keys = new Set<string>();
  for (let from = 0; ; from += 500) {
    const { data, error } = await supabase.from("results").select("deck, events!inner(game_id)").eq("events.game_id", "ptcg")
      .not("deck", "is", null).is("deleted_at", null).order("id").range(from, from + 499);
    if (error) throw new Error(`ptcg decks: ${error.message}`);
    for (const r of data ?? []) for (const s of (r as any).deck ?? []) for (const c of s.cards ?? []) {
      const k = priceKey("ptcg", c);
      if (k) keys.add(k);
    }
    if ((data ?? []).length < 500) break;
  }
  return keys;
}

async function getJson(url: string) {
  await sleep(120);
  const r = await fetch(url, { headers: UA });
  return r.ok ? r.json() : null;
}

async function ptcg(supabase: SupabaseClient) {
  const bySet = ptcgKeysBySet(await ptcgDeckKeys(supabase));
  const rows: PriceRow[] = [];
  let calls = 0, unmatched = 0;
  for (const [code, numbers] of bySet) {
    const id = TCGDEX_SET_ID[code]
      ?? ((await getJson(`${TCGDEX}/sets?abbreviation.official=eq:${encodeURIComponent(code)}`)) as any[] | null)?.[0]?.id;
    const set: any = id ? await getJson(`${TCGDEX}/sets/${encodeURIComponent(id)}`) : null;
    if (!set?.cards) { unmatched += numbers.length; continue; }
    for (const n of numbers) {
      if (calls >= PTCG_MAX) break;
      const card = (set.cards as any[]).find((c) => sameLocalId(c.localId, n));
      if (!card) { unmatched++; continue; }
      calls++;
      const full = await getJson(`${TCGDEX}/cards/${encodeURIComponent(card.id)}`);
      const row = full ? tcgdexPrice(full, `${code} ${n}`) : null;
      if (row) rows.push(row); else unmatched++;
    }
  }
  return { rows: await upsert(supabase, rows), unmatched, calls };
}

export default async (req?: Request) => {
  if (req) return new Response("Not found", { status: 404 });
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const games = (process.env.PRICE_GAMES ?? "mtg,ygo,ptcg").split(",").map((g) => g.trim());
  return logged(supabase, "sync-card-prices", async () => {
    const stats: Record<string, unknown> = {};
    if (games.includes("mtg")) stats.mtg = await mtg(supabase);
    if (games.includes("ygo")) stats.ygo = await ygo(supabase);
    if (games.includes("ptcg")) stats.ptcg = await ptcg(supabase);
    return { summary: `prices: ${JSON.stringify(stats)}`, stats };
  });
};
