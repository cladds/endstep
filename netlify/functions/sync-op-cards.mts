import { createClient } from "@supabase/supabase-js";
import { OPTCG_API, OPTCG_UA, opCardRows, setNameMap, type OptcgCard, type OptcgDeck, type OptcgSet } from "../../lib/import/op-cards.ts";
import { leaderArchetype } from "../../lib/import/op-leaders.ts";
import { logged } from "../lib/sync-log.mts";

// DRAFT, no schedule yet. One Piece cards and sets from optcgapi.com (facts only: no rules text,
// images or prices), then one leader archetype per new Leader card as endstep-bot revisions.
// Run it with: node --experimental-strip-types scripts/sync/run.ts op-cards
//
// Without a schedule Netlify would expose this as a public HTTP endpoint, so HTTP calls are refused.
// When it gets `export const config: Config = { schedule: "@daily" }`, drop the guard below.
const BOT = "b0000000-0000-4000-8000-000000000001";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default async (req?: Request) => {
  if (req) return new Response("Not found", { status: 404 });
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  return logged(supabase, "sync-op-cards", async () => {
    const get = async <T,>(endpoint: string): Promise<T> => {
      const r = await fetch(`${OPTCG_API}/${endpoint}/`, { headers: { "user-agent": OPTCG_UA } });
      if (!r.ok) throw new Error(`optcgapi ${endpoint}: ${r.status}`);
      await sleep(2000);
      return r.json() as Promise<T>;
    };
    const sets = await get<OptcgSet[]>("allSets");
    const decks = await get<OptcgDeck[]>("allDecks");
    const raw = [...await get<OptcgCard[]>("allSetCards"), ...await get<OptcgCard[]>("allSTCards")];
    const { cards, sets: setRows } = opCardRows(raw, setNameMap(sets, decks));
    if (cards.length < 1000) throw new Error(`only ${cards.length} cards from optcgapi, refusing to sync`);

    for (let i = 0; i < cards.length; i += 500) {
      const { error } = await supabase.from("cards").upsert(cards.slice(i, i + 500), { onConflict: "game_id,id" });
      if (error) throw new Error(`cards: ${error.message}`);
    }
    const { error: setErr } = await supabase.from("sets").upsert(setRows, { onConflict: "game_id,id" });
    if (setErr) throw new Error(`sets: ${setErr.message}`);

    // new leaders become archetypes through revisions, so they show in history and can be reverted
    const { data: have } = await supabase.from("archetypes").select("id, card_id").eq("game_id", "op");
    const known = new Set((have ?? []).flatMap((a) => [a.id, a.card_id].filter(Boolean)));
    const fresh = cards.filter((c) => c.type_text === "Leader").map((c) => leaderArchetype(c)).filter((a) => !known.has(a.id) && !known.has(a.card_id));
    if (fresh.length) {
      const { error } = await supabase.from("revisions").insert(fresh.map((a) => ({
        entity_kind: "archetype", entity_id: a.id, data: a, summary: "Import: leader from card data",
        source_url: `${OPTCG_API}/sets/card/${a.card_id}/`, author_id: BOT,
      })));
      if (error) throw new Error(`leader revisions: ${error.message}`);
    }
    return {
      summary: `${cards.length} cards, ${setRows.length} sets, ${fresh.length} new leaders`,
      stats: { cards: cards.length, sets: setRows.length, new_leaders: fresh.map((a) => a.card_id) },
    };
  });
};
